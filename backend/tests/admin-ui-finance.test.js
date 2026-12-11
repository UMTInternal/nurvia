import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLES } from '../src/common/roles.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Referral } from '../src/modules/loyalty/loyalty.model.js';
import { ShopOrder } from '../src/modules/shop/shop.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Service, Vendor } from '../src/modules/vendors/vendor.model.js';
import { createAdmin, istDate, seedCategories, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

// The admin panel's finance pages: Payments, Commissions, Settlements (+ detail), Finance reports
// and Loyalty. Every endpoint they call, the fields they read, each action once, and 403s.

let admin, staff, customer, friend, cats, vendor, service, owner;
const DAY = 86_400_000;

async function completedBooking(code, daysAgo, amountPaise) {
  return tenantRun(async () => {
    const when = new Date(Date.now() - daysAgo * DAY);
    return Booking.create({
      code,
      user: customer.user._id,
      pet: new mongoose.Types.ObjectId(),
      vendor: vendor._id,
      vendorOwner: owner._id,
      service: service._id,
      serviceSnapshot: { name: 'Checkup', pricePaise: amountPaise, durationMin: 30, mode: 'at_store' },
      scheduledAt: when,
      endsAt: new Date(when.getTime() + 30 * 60_000),
      status: 'completed',
      payment: { status: 'paid', amountPaise, paymentId: `pay_${code}`, gateway: 'razorpay', paidAt: when },
    });
  });
}
const period = () => ({ from: new Date(Date.now() - 10 * DAY).toISOString(), to: new Date().toISOString() });

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  staff = await createAdmin(ROLES.STAFF);
  customer = await signUpByPhone('Asha');
  friend = await signUpByPhone('Ravi');
  cats = await seedCategories();
  await tenantRun(async () => {
    owner = await User.create({ phone: '+919911000101', name: 'Owner', roles: [ROLES.VENDOR] });
    vendor = await Vendor.create({
      owner: owner._id,
      businessName: 'Paw Clinic',
      categories: [cats.vet._id],
      address: { line1: '1 MG Road', city: 'Bengaluru' },
      location: { type: 'Point', coordinates: [77.6, 12.97] },
      status: 'active',
      seller: { status: 'approved', bank: { accountName: 'Paw Clinic LLP', accountNumberLast4: '4321', ifsc: 'HDFC0001234' } },
    });
    service = await Service.create({ vendor: vendor._id, category: cats.vet._id, name: 'Checkup', pricePaise: 50_000, durationMin: 30 });
    await ShopOrder.create({
      code: 'OUIFIN1',
      user: customer.user._id,
      address: { name: 'Asha', phone: '+919800000001', line1: '1 Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
      items: [{ product: new mongoose.Types.ObjectId(), seller: vendor._id, sku: 'S1', name: 'Food', pricePaise: 20_000, qty: 1 }],
      pricing: { subtotalPaise: 20_000, deliveryPaise: 0, totalPaise: 20_000 },
      paymentMethod: 'online',
      status: 'placed',
      payment: { status: 'paid', amountPaise: 20_000, paymentId: 'pay_shop1', paidAt: new Date() },
    });
  });
  await completedBooking('BK-FIN1', 3, 50_000);
});
afterAll(stopDb);

describe('payments (ADM-039)', () => {
  it('lists booking and shop payments with totals and filters', async () => {
    const all = await admin.http.get('/admin/payments').expect(200);
    expect(all.body.total).toBe(2);
    expect(all.body.totals.paid).toEqual({ paise: 70_000, count: 2 });
    const booking = all.body.items.find((p) => p.kind === 'booking');
    expect(booking).toMatchObject({ code: 'BK-FIN1', amountPaise: 50_000, payment: { status: 'paid', paymentId: 'pay_BK-FIN1', gateway: 'razorpay' } });
    expect(booking.updatedAt).toBeTruthy();

    const shop = await admin.http.get('/admin/payments').query({ kind: 'shop', status: 'paid' }).expect(200);
    expect(shop.body.items.map((p) => p.code)).toEqual(['OUIFIN1']);
    const none = await admin.http.get('/admin/payments').query({ status: 'refunded' }).expect(200);
    expect(none.body.total).toBe(0);
    const ranged = await admin.http.get('/admin/payments').query({ from: new Date(Date.now() + DAY).toISOString() }).expect(200);
    expect(ranged.body.total).toBe(0);

    await customer.http.get('/admin/payments').expect(403);
  });
});

describe('commissions (ADM-040)', () => {
  it('reads defaults, saves rates with an override and a reason, and refuses without', async () => {
    const before = await admin.http.get('/admin/finance/commission').expect(200);
    expect(before.body).toMatchObject({ bookingPct: 10, marketplacePct: 12, categoryOverrides: [] });

    const categories = await admin.http.get('/admin/categories').expect(200);
    expect(categories.body.some((c) => c._id === String(cats.vet._id) && c.name && c.kind)).toBe(true);

    await admin.http.put('/admin/finance/commission').send({ bookingPct: 11, marketplacePct: 12 }).expect(400);
    await admin.http.put('/admin/finance/commission').send({ bookingPct: 51, marketplacePct: 12, reason: 'too high' }).expect(400);
    const saved = await admin.http
      .put('/admin/finance/commission')
      .send({ bookingPct: 11, marketplacePct: 12.5, categoryOverrides: [{ category: String(cats.vet._id), pct: 7.5 }], reason: 'Vet clinic promo' })
      .expect(200);
    expect(saved.body).toMatchObject({ bookingPct: 11, marketplacePct: 12.5 });
    const after = await admin.http.get('/admin/finance/commission').expect(200);
    expect(after.body.categoryOverrides).toEqual([{ category: String(cats.vet._id), pct: 7.5 }]);
    expect(after.body.updatedAt).toBeTruthy();

    await staff.http.get('/admin/finance/commission').expect(403);
    await staff.http.put('/admin/finance/commission').send({ bookingPct: 1, marketplacePct: 1, reason: 'nope' }).expect(403);
  });
});

describe('settlements (ADM-041)', () => {
  let settlementId;

  it('previews and creates a batch for one vendor', async () => {
    const vendors = await admin.http.get('/admin/vendors').query({ q: 'Paw', limit: 8 }).expect(200);
    expect(vendors.body.items[0]).toMatchObject({ _id: String(vendor._id), businessName: 'Paw Clinic' });

    await admin.http.get('/admin/finance/settlements/preview').query({ ...period() }).expect(400);
    const preview = await admin.http.get('/admin/finance/settlements/preview').query({ ...period(), vendorId: String(vendor._id) }).expect(200);
    expect(preview.body.vendor.businessName).toBe('Paw Clinic');
    expect(preview.body.lines).toHaveLength(1);
    expect(preview.body.lines[0]).toMatchObject({ kind: 'booking', code: 'BK-FIN1', collectedBy: 'nurvia', grossPaise: 50_000, commissionPct: 7.5, commissionPaise: 3750, netPaise: 46_250 });
    expect(preview.body.totals).toEqual({ grossPaise: 50_000, refundsPaise: 0, commissionPaise: 3750, netPaise: 46_250, lineCount: 1 });

    const created = await admin.http.post('/admin/finance/settlements').send({ ...period(), vendorId: String(vendor._id), note: 'December run' }).expect(201);
    expect(created.body.created).toHaveLength(1);
    expect(created.body.created[0]).toMatchObject({ vendor: String(vendor._id), totals: { netPaise: 46_250 } });
    settlementId = created.body.created[0]._id;

    // Lines already in a settlement are not offered again.
    const again = await admin.http.post('/admin/finance/settlements').send(period()).expect(201);
    expect(again.body.created).toEqual([]);
  });

  it('lists and shows a settlement with bank details and lines', async () => {
    const list = await admin.http.get('/admin/finance/settlements').query({ status: 'draft' }).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ _id: settlementId, status: 'draft', vendor: { businessName: 'Paw Clinic' }, totals: { lineCount: 1, commissionPaise: 3750, netPaise: 46_250 } });
    expect(list.body.items[0].lines).toBeUndefined();
    expect(list.body.items[0]).toHaveProperty('periodFrom');
    const byVendor = await admin.http.get('/admin/finance/settlements').query({ vendorId: String(vendor._id) }).expect(200);
    expect(byVendor.body.total).toBe(1);

    const detail = await admin.http.get(`/admin/finance/settlements/${settlementId}`).expect(200);
    expect(detail.body.vendor.seller.bank).toEqual({ accountName: 'Paw Clinic LLP', accountNumberLast4: '4321', ifsc: 'HDFC0001234' });
    expect(detail.body.lines[0]).toMatchObject({ code: 'BK-FIN1', netPaise: 46_250 });
    expect(detail.body.statusHistory[0]).toMatchObject({ status: 'draft', note: 'December run', by: { name: ROLES.SUPER_ADMIN } });
    expect(detail.body.note).toBe('December run');
  });

  it('approves, then marks paid only with a UTR', async () => {
    await admin.http.post(`/admin/finance/settlements/${settlementId}/mark_paid`).send({ payoutReference: 'UTR1' }).expect(409);
    const approved = await admin.http.post(`/admin/finance/settlements/${settlementId}/approve`).send({}).expect(200);
    expect(approved.body.status).toBe('approved');
    await admin.http.post(`/admin/finance/settlements/${settlementId}/mark_paid`).send({}).expect(400);
    const paid = await admin.http.post(`/admin/finance/settlements/${settlementId}/mark_paid`).send({ payoutReference: 'HDFCN52026120912345' }).expect(200);
    expect(paid.body).toMatchObject({ status: 'paid', payoutReference: 'HDFCN52026120912345' });
    expect(paid.body.paidAt).toBeTruthy();
    await admin.http.post(`/admin/finance/settlements/${settlementId}/void`).send({ note: 'late' }).expect(409);
  });

  it('voids with a note and frees the lines', async () => {
    await completedBooking('BK-FIN2', 2, 10_000);
    const created = await admin.http.post('/admin/finance/settlements').send({ ...period(), vendorId: String(vendor._id) }).expect(201);
    const id = created.body.created[0]._id;
    expect(created.body.created[0].totals.lineCount).toBe(1);
    await admin.http.post(`/admin/finance/settlements/${id}/void`).send({}).expect(400);
    const voided = await admin.http.post(`/admin/finance/settlements/${id}/void`).send({ note: 'Wrong period' }).expect(200);
    expect(voided.body.status).toBe('void');
    const preview = await admin.http.get('/admin/finance/settlements/preview').query({ ...period(), vendorId: String(vendor._id) }).expect(200);
    expect(preview.body.lines.map((l) => l.code)).toEqual(['BK-FIN2']);
  });

  it('is refused without finance.manage', async () => {
    await staff.http.get('/admin/finance/settlements').expect(403);
    await staff.http.get(`/admin/finance/settlements/${new mongoose.Types.ObjectId()}`).expect(403);
    await staff.http.post('/admin/finance/settlements').send(period()).expect(403);
  });
});

describe('finance reports (ADM-042)', () => {
  const range = { from: istDate(-30), to: istDate(0) };

  it('returns JSON totals and CSV for orders, settlements and GST', async () => {
    const orders = await admin.http.get('/admin/finance/reports/orders').query(range).expect(200);
    expect(orders.body.timezone).toMatch(/^UTC/);
    expect(orders.body.totals).toMatchObject({ orders: 1 });
    expect(typeof orders.body.totals.orderTotalPaise).toBe('number');
    expect(Array.isArray(orders.body.rows)).toBe(true);

    const settlements = await admin.http.get('/admin/finance/reports/settlements').query({ ...range, basis: 'paid', level: 'settlement' }).expect(200);
    expect(settlements.body.totals).toMatchObject({ settlements: 1, netPaise: 46_250, commissionPaise: 3750 });
    const lines = await admin.http.get('/admin/finance/reports/settlements').query({ ...range, level: 'line' }).expect(200);
    expect(lines.body.totals.lines).toBe(1);

    const gst = await admin.http.get('/admin/finance/reports/gst').query(range).expect(200);
    expect(gst.body.totals).toHaveProperty('goods');
    expect(gst.body.totals).toHaveProperty('planSubscriptions');
    expect(gst.body.dataQuality).toHaveProperty('linesWithoutRate');
    expect(gst.body.missingForStatutoryReturn.length).toBeGreaterThan(0);
    expect(typeof gst.body.missingForStatutoryReturn[0]).toBe('string');

    for (const report of ['orders', 'settlements', 'gst']) {
      const csv = await admin.http.get(`/admin/finance/reports/${report}`).query({ ...range, format: 'csv' }).expect(200);
      expect(csv.headers['content-type']).toMatch(/text\/csv/);
      expect(csv.headers['content-disposition']).toMatch(/filename="[^"]+\.csv"/);
      expect(csv.text.length).toBeGreaterThan(0);
    }

    await admin.http.get('/admin/finance/reports/gst').query({ from: range.to, to: range.from }).expect(400);
  });

  it('is refused without the permission', async () => {
    await customer.http.get('/admin/finance/reports/orders').query(range).expect(403);
    await staff.http.get('/admin/finance/reports/settlements').query(range).expect(403);
    await staff.http.get('/admin/finance/reports/gst').query({ ...range, format: 'csv' }).expect(403);
  });
});

describe('loyalty (ADM-045)', () => {
  it('reads and saves the program config with a reason', async () => {
    const config = await admin.http.get('/admin/loyalty/config').expect(200);
    expect(config.body).toMatchObject({ enabled: true, earnPointsPer100Rupees: 1, referrerPoints: 100, refereePoints: 50, pointValuePaise: 100, maxRedeemPct: 20, referralWindowDays: 14 });
    const body = { enabled: true, earnPointsPer100Rupees: 2, referrerPoints: 150, refereePoints: 75, pointValuePaise: 25, maxRedeemPct: 30, referralWindowDays: 30 };
    await admin.http.put('/admin/loyalty/config').send(body).expect(400);
    const saved = await admin.http.put('/admin/loyalty/config').send({ ...body, reason: 'Festive season' }).expect(200);
    expect(saved.body).toMatchObject(body);
    expect((await admin.http.get('/admin/loyalty/config').expect(200)).body.pointValuePaise).toBe(25);
  });

  it('adjusts a user\'s points and shows the ledger', async () => {
    const users = await admin.http.get('/admin/users').query({ q: 'Asha', limit: 8 }).expect(200);
    expect(users.body.items[0]).toMatchObject({ _id: String(customer.user._id), name: 'Asha' });

    await admin.http.post('/admin/loyalty/adjust').send({ userId: String(customer.user._id), points: 0, reason: 'zero' }).expect(400);
    const entry = await admin.http.post('/admin/loyalty/adjust').send({ userId: String(customer.user._id), points: 40, reason: 'Goodwill credit' }).expect(201);
    expect(entry.body).toMatchObject({ points: 40, reason: 'admin_adjust', note: 'Goodwill credit' });
    await admin.http.post('/admin/loyalty/adjust').send({ userId: String(customer.user._id), points: -100, reason: 'Too much' }).expect(400);

    const ledger = await admin.http.get('/admin/loyalty/ledger').query({ userId: String(customer.user._id) }).expect(200);
    expect(ledger.body.items).toHaveLength(1);
    expect(ledger.body.items[0]).toMatchObject({ points: 40, reason: 'admin_adjust', note: 'Goodwill credit', user: { _id: String(customer.user._id), name: 'Asha' } });
    expect(ledger.body.items[0].createdAt).toBeTruthy();
    const user = await tenantRun(() => User.findById(customer.user._id).select('loyaltyPoints').lean());
    expect(user.loyaltyPoints).toBe(40);
  });

  it('lists referrals and voids a pending one once', async () => {
    const referral = await tenantRun(() => Referral.create({ referrer: friend.user._id, referee: customer.user._id, code: 'RAVI1234' }));
    const list = await admin.http.get('/admin/loyalty/referrals').query({ status: 'pending' }).expect(200);
    expect(list.body.items[0]).toMatchObject({ _id: String(referral._id), code: 'RAVI1234', status: 'pending', referrer: { name: 'Ravi' }, referee: { name: 'Asha' } });

    await admin.http.post(`/admin/loyalty/referrals/${referral._id}/void`).send({}).expect(400);
    const voided = await admin.http.post(`/admin/loyalty/referrals/${referral._id}/void`).send({ reason: 'Same household' }).expect(200);
    expect(voided.body.status).toBe('void');
    await admin.http.post(`/admin/loyalty/referrals/${referral._id}/void`).send({ reason: 'Again' }).expect(409);
    expect((await admin.http.get('/admin/loyalty/referrals').query({ status: 'void' }).expect(200)).body.total).toBe(1);
  });

  it('is refused without marketing.manage', async () => {
    await staff.http.get('/admin/loyalty/config').expect(403);
    await staff.http.put('/admin/loyalty/config').send({}).expect(403);
    await staff.http.get('/admin/loyalty/ledger').expect(403);
    await staff.http.post('/admin/loyalty/adjust').send({ userId: String(customer.user._id), points: 5, reason: 'nope' }).expect(403);
    await staff.http.get('/admin/loyalty/referrals').expect(403);
    await staff.http.post(`/admin/loyalty/referrals/${new mongoose.Types.ObjectId()}/void`).send({ reason: 'nope' }).expect(403);
  });
});
