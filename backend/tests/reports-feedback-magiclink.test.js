import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../src/common/csv.js';
import { ROLES } from '../src/common/roles.js';
import { AuditLog } from '../src/modules/audit/audit.model.js';
import { MagicLinkToken } from '../src/modules/auth/auth.service.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Category } from '../src/modules/categories/category.model.js';
import { CommissionConfig, Settlement } from '../src/modules/finance/finance.model.js';
import { SubscriptionInvoice } from '../src/modules/plans/plan.model.js';
import { ReturnRequest } from '../src/modules/shop/aftercare.model.js';
import { ShopOrder } from '../src/modules/shop/shop.model.js';
import { Tenant } from '../src/modules/tenants/tenant.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Service, Vendor } from '../src/modules/vendors/vendor.model.js';
import { api, createAdmin, pdfBuffer, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

const oid = () => new mongoose.Types.ObjectId();
const ist = (s) => new Date(`${s}:00+05:30`);
const MARCH = 'from=2026-03-01&to=2026-03-31';

const csvObjects = (text) => {
  const [header, ...rows] = parseCsv(text);
  return { header, rows: rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]]))) };
};

let superAdmin, admin, staff, asha, meera;
let vAlpha, vBeta, svcGroom, svcVet, catGroom, catVet;

beforeAll(async () => {
  await startDb();
  superAdmin = await createAdmin(ROLES.SUPER_ADMIN);
  admin = await createAdmin(ROLES.ADMIN);
  staff = await createAdmin(ROLES.STAFF);
  asha = await signUpByPhone('Asha');
  meera = await signUpByPhone('Meera');

  await tenantRun(async () => {
    // Seed a suspended tenant to ensure /tenants only includes active tenants.
    await Tenant.create({ slug: 'paused-store', name: 'Paused Store', status: 'suspended' });

    catGroom = await Category.create({ kind: 'service', name: 'Grooming', slug: 'grooming' });
    catVet = await Category.create({ kind: 'service', name: 'Veterinary', slug: 'veterinary' });

    await CommissionConfig.create({
      key: 'default',
      bookingPct: 10,
      marketplacePct: 12,
      categoryOverrides: [{ category: catVet._id, pct: 15 }],
    });

    vAlpha = await Vendor.create({
      owner: oid(),
      businessName: 'Alpha Care',
      categories: [catGroom._id],
      address: { line1: '10 MG Road', city: 'Bengaluru', state: 'Karnataka' },
      location: { type: 'Point', coordinates: [77.59, 12.97] },
      status: 'active',
      seller: { status: 'approved', legalName: 'Alpha Care LLP' },
    });
    vBeta = await Vendor.create({
      owner: oid(),
      businessName: '=SUM(1,2)',
      categories: [catVet._id],
      address: { line1: '20 Link Road', city: 'Mumbai', state: 'Maharashtra' },
      location: { type: 'Point', coordinates: [72.87, 19.07] },
      status: 'active',
      seller: { status: 'approved', legalName: 'Beta Vet Pvt Ltd' },
    });

    svcGroom = await Service.create({ vendor: vAlpha._id, category: catGroom._id, name: 'Full Bath', pricePaise: 100000, durationMin: 60 });
    svcVet = await Service.create({ vendor: vBeta._id, category: catVet._id, name: 'Checkup', pricePaise: 80000, durationMin: 30 });

    // Bookings in March 2026 (IST)
    // B1: Alpha Grooming completed + paid (100000 paise -> 10% commission = 10000, vendorShare = 90000)
    await Booking.create({
      code: 'BK1',
      user: asha.user._id,
      pet: oid(),
      vendor: vAlpha._id,
      vendorOwner: vAlpha.owner,
      service: svcGroom._id,
      serviceSnapshot: { name: 'Full Bath', pricePaise: 100000, durationMin: 60 },
      scheduledAt: ist('2026-03-05T10:00'),
      endsAt: ist('2026-03-05T11:00'),
      status: 'completed',
      paymentMode: 'online',
      payment: { status: 'paid', amountPaise: 100000, paidAt: ist('2026-03-05T09:00') },
    });

    // B2: Alpha Grooming paid & cancelled -> refunded (50000 paise)
    await Booking.create({
      code: 'BK2',
      user: meera.user._id,
      pet: oid(),
      vendor: vAlpha._id,
      vendorOwner: vAlpha.owner,
      service: svcGroom._id,
      serviceSnapshot: { name: 'Full Bath', pricePaise: 50000, durationMin: 60 },
      scheduledAt: ist('2026-03-10T10:00'),
      endsAt: ist('2026-03-10T11:00'),
      status: 'cancelled',
      paymentMode: 'online',
      payment: { status: 'refunded', amountPaise: 50000, paidAt: ist('2026-03-09T10:00'), refundedAt: ist('2026-03-09T12:00') },
    });

    // B3: Beta Vet completed + paid (80000 paise -> 15% category override commission = 12000, vendorShare = 68000)
    await Booking.create({
      code: 'BK3',
      user: asha.user._id,
      pet: oid(),
      vendor: vBeta._id,
      vendorOwner: vBeta.owner,
      service: svcVet._id,
      serviceSnapshot: { name: 'Checkup', pricePaise: 80000, durationMin: 30 },
      scheduledAt: ist('2026-03-20T15:00'),
      endsAt: ist('2026-03-20T15:30'),
      status: 'completed',
      paymentMode: 'online',
      payment: { status: 'paid', amountPaise: 80000, paidAt: ist('2026-03-20T14:00') },
    });

    // B4: Outside March (April 1 IST) -> must not appear in March report
    await Booking.create({
      code: 'BK4',
      user: meera.user._id,
      pet: oid(),
      vendor: vAlpha._id,
      vendorOwner: vAlpha.owner,
      service: svcGroom._id,
      serviceSnapshot: { name: 'Full Bath', pricePaise: 99900, durationMin: 60 },
      scheduledAt: ist('2026-04-01T00:05'),
      endsAt: ist('2026-04-01T01:05'),
      status: 'completed',
      paymentMode: 'online',
      payment: { status: 'paid', amountPaise: 99900 },
    });

    // ShopOrders in March 2026 (IST)
    const addr = { name: 'Asha', phone: '+919800000001', line1: '1 Main', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
    const o1 = await ShopOrder.create({
      code: 'SO1',
      user: asha.user._id,
      address: addr,
      items: [
        { product: oid(), seller: vAlpha._id, sku: 'S1', name: 'Food', pricePaise: 30000, qty: 2 }, // 60000
        { product: oid(), seller: vAlpha._id, sku: 'S2', name: 'Toy', pricePaise: 10000, qty: 1, cancelled: true }, // 10000 cancelled
      ],
      fulfilments: [{ seller: vAlpha._id, status: 'delivered', deliveredAt: ist('2026-03-08T12:00') }],
      pricing: { subtotalPaise: 70000, totalPaise: 70000 },
      paymentMethod: 'online',
      status: 'delivered',
      payment: { status: 'paid', amountPaise: 70000, refundedPaise: 40000, refunds: [{ amountPaise: 10000, status: 'processed' }, { amountPaise: 30000, status: 'processed' }] },
    });
    await ShopOrder.collection.updateOne({ _id: o1._id }, { $set: { createdAt: ist('2026-03-06T11:00') } });
    await ReturnRequest.create({
      code: 'RR1',
      order: o1._id,
      user: asha.user._id,
      seller: vAlpha._id,
      items: [{ sku: 'S1', qty: 1, pricePaise: 30000 }],
      reason: 'damaged',
      status: 'refunded',
      refund: { amountPaise: 30000, method: 'gateway', status: 'processed', at: ist('2026-03-11T10:00') },
    });

    const o2 = await ShopOrder.create({
      code: 'SO2',
      user: meera.user._id,
      address: addr,
      items: [{ product: oid(), seller: vBeta._id, sku: 'S3', name: 'Collar', pricePaise: 25000, qty: 1 }],
      fulfilments: [{ seller: vBeta._id, status: 'delivered', deliveredAt: ist('2026-03-16T12:00') }],
      pricing: { subtotalPaise: 25000, totalPaise: 25000 },
      paymentMethod: 'cod',
      status: 'delivered',
      payment: { status: 'paid', amountPaise: 25000 },
    });
    await ShopOrder.collection.updateOne({ _id: o2._id }, { $set: { createdAt: ist('2026-03-15T12:00') } });

    // Settlements in March
    const st1 = await Settlement.create({
      code: 'ST1',
      vendor: vAlpha._id,
      periodFrom: ist('2026-03-01T00:00'),
      periodTo: ist('2026-03-15T00:00'),
      status: 'paid',
      paidAt: ist('2026-03-18T10:00'),
      lines: [],
      totals: { grossPaise: 130000, refundsPaise: 30000, commissionPaise: 13600, netPaise: 86400, lineCount: 2 },
    });
    await Settlement.collection.updateOne({ _id: st1._id }, { $set: { createdAt: ist('2026-03-16T10:00') } });

    const stVoid = await Settlement.create({
      code: 'STVOID',
      vendor: vBeta._id,
      periodFrom: ist('2026-03-01T00:00'),
      periodTo: ist('2026-03-15T00:00'),
      status: 'void',
      lines: [],
      totals: { grossPaise: 50000, refundsPaise: 0, commissionPaise: 6000, netPaise: 44000, lineCount: 1 },
    });
    await Settlement.collection.updateOne({ _id: stVoid._id }, { $set: { createdAt: ist('2026-03-17T10:00') } });

    // Subscription invoice in March on nurvia
    await SubscriptionInvoice.create({
      number: 'NUR/25-26/000099',
      issuedAt: ist('2026-03-12T10:00'),
      vendor: vAlpha._id,
      order: oid(),
      placeOfSupply: '29',
      lines: [{ description: 'Pro plan', sac: '998314', taxablePaise: 100000 }],
      taxablePaise: 100000,
      gstRatePct: 18,
      cgstPaise: 9000,
      sgstPaise: 9000,
      totalPaise: 118000,
    });
  });

  // Seed data in store-b for cross-tenant report
  await tenantRun(async () => {
    const sbOrder = await ShopOrder.create({
      code: 'SB1',
      user: oid(),
      address: { name: 'StoreB', phone: '+919800000002', line1: '2 Cross', city: 'Pune', pincode: '411001' },
      items: [{ product: oid(), seller: oid(), sku: 'SBX', name: 'Leash', pricePaise: 50000, qty: 1 }],
      pricing: { subtotalPaise: 50000, totalPaise: 50000 },
      paymentMethod: 'online',
      status: 'delivered',
      payment: { status: 'paid', amountPaise: 50000 },
    });
    await ShopOrder.collection.updateOne({ _id: sbOrder._id }, { $set: { createdAt: ist('2026-03-14T10:00') } });
  }, 'store-b');
});

afterAll(stopDb);

describe('ADM-042: remaining finance reports', () => {
  it('enforces permissions on all 4 report endpoints', async () => {
    await asha.http.get(`/admin/finance/reports/services?${MARCH}`).expect(403);
    await asha.http.get(`/admin/finance/reports/sellers?${MARCH}`).expect(403);
    await asha.http.get(`/admin/finance/reports/customers?${MARCH}`).expect(403);
    await asha.http.get(`/admin/finance/reports/tenants?${MARCH}`).expect(403);

    await staff.http.get(`/admin/finance/reports/services?${MARCH}`).expect(200);
    await staff.http.get(`/admin/finance/reports/sellers?${MARCH}`).expect(200);
    await staff.http.get(`/admin/finance/reports/customers?${MARCH}`).expect(200);
    await staff.http.get(`/admin/finance/reports/tenants?${MARCH}`).expect(403);
    await admin.http.get(`/admin/finance/reports/tenants?${MARCH}`).expect(403);
    await superAdmin.http.get(`/admin/finance/reports/tenants?${MARCH}`).expect(200);
  });

  it('GET /services groups booking revenue, refunds, and commission by vendor & category + CSV', async () => {
    const { body } = await admin.http.get(`/admin/finance/reports/services?${MARCH}`).expect(200);
    expect(body.timezone).toBe('UTC+05:30');
    expect(body.rows).toHaveLength(2);

    const alphaRow = body.rows.find((r) => r.vendor === 'Alpha Care');
    expect(alphaRow).toMatchObject({
      category: 'Grooming',
      bookings: 2,
      completedBookings: 1,
      refundedBookings: 1,
      grossRevenuePaise: 150000,
      refundsPaise: 50000,
      netRevenuePaise: 100000,
      commissionPaise: 10000,
      vendorSharePaise: 90000,
    });

    const betaRow = body.rows.find((r) => r.vendor === '=SUM(1,2)');
    expect(betaRow).toMatchObject({
      category: 'Veterinary',
      bookings: 1,
      completedBookings: 1,
      refundedBookings: 0,
      grossRevenuePaise: 80000,
      refundsPaise: 0,
      netRevenuePaise: 80000,
      commissionPaise: 12000,
      vendorSharePaise: 68000,
    });

    expect(body.totals).toMatchObject({
      groups: 2,
      bookings: 3,
      grossRevenuePaise: 230000,
      refundsPaise: 50000,
      netRevenuePaise: 180000,
      commissionPaise: 22000,
      vendorSharePaise: 158000,
    });

    const filtered = await admin.http.get(`/admin/finance/reports/services?${MARCH}&vendorId=${vBeta._id}`).expect(200);
    expect(filtered.body.rows).toHaveLength(1);

    const csv = await admin.http.get(`/admin/finance/reports/services?${MARCH}&format=csv`).expect(200);
    expect(csv.headers['content-disposition']).toContain('service-revenue-2026-03-01-to-2026-03-31.csv');
    const parsed = csvObjects(csv.text);
    const betaCsv = parsed.rows.find((r) => r['Service category'] === 'Veterinary');
    expect(betaCsv.Vendor).toBe("'=SUM(1,2)");
    expect(betaCsv['Net revenue (INR)']).toBe('800.00');
  });

  it('GET /sellers combines shop orders, returns, and non-void settlements + CSV', async () => {
    const { body } = await admin.http.get(`/admin/finance/reports/sellers?${MARCH}`).expect(200);
    expect(body.rows).toHaveLength(2);

    const alpha = body.rows.find((r) => r.seller === 'Alpha Care');
    expect(alpha).toMatchObject({
      orders: 1,
      itemsPaise: 70000,
      cancelledItemsPaise: 10000,
      returnedItemsPaise: 30000,
      netItemsPaise: 30000,
      returnRefundsPaise: 30000,
      settlementsCount: 1,
      settledGrossPaise: 130000,
      settledCommissionPaise: 13600,
      settledRefundsPaise: 30000,
      settledNetPaise: 86400,
      paidOutPaise: 86400,
    });

    const beta = body.rows.find((r) => r.seller === '=SUM(1,2)');
    expect(beta).toMatchObject({
      orders: 1,
      itemsPaise: 25000,
      netItemsPaise: 25000,
      settlementsCount: 0,
      settledNetPaise: 0,
    });

    const csv = await admin.http.get(`/admin/finance/reports/sellers?${MARCH}&format=csv`).expect(200);
    expect(csv.headers['content-disposition']).toContain('sellers-2026-03-01-to-2026-03-31.csv');
    const parsed = csvObjects(csv.text);
    expect(parsed.rows.find((r) => r.Orders === '1' && r['Net items (INR)'] === '250.00').Seller).toBe("'=SUM(1,2)");
  });

  it('GET /customers returns privacy-safe customer spend summary + CSV', async () => {
    const { body } = await admin.http.get(`/admin/finance/reports/customers?${MARCH}`).expect(200);
    expect(body.rows).toHaveLength(2);

    const ashaRow = body.rows.find((r) => String(r.userId) === String(asha.user._id));
    expect(ashaRow).toEqual({
      userId: String(asha.user._id),
      name: 'Asha',
      bookingCount: 2,
      bookingSpendPaise: 180000,
      orderCount: 1,
      orderSpendPaise: 30000,
      totalSpendPaise: 210000,
    });

    const meeraRow = body.rows.find((r) => String(r.userId) === String(meera.user._id));
    expect(meeraRow).toMatchObject({
      name: 'Meera',
      bookingCount: 0,
      bookingSpendPaise: 0,
      orderCount: 1,
      orderSpendPaise: 25000,
      totalSpendPaise: 25000,
    });

    // Privacy: no phone numbers or emails exposed
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(asha.phone);
    expect(serialized).not.toContain(meera.phone);

    const csv = await admin.http.get(`/admin/finance/reports/customers?${MARCH}&format=csv`).expect(200);
    expect(csv.headers['content-disposition']).toContain('customers-2026-03-01-to-2026-03-31.csv');
    const parsed = csvObjects(csv.text);
    expect(parsed.rows[0]).toMatchObject({ Name: 'Asha', 'Booking spend (INR)': '1800.00', 'Order spend (INR)': '300.00', 'Total spend (INR)': '2100.00' });
  });

  it('GET /tenants aggregates active tenants for TENANTS_MANAGE + CSV', async () => {
    const { body } = await superAdmin.http.get(`/admin/finance/reports/tenants?${MARCH}`).expect(200);
    expect(body.rows.map((r) => r.tenant)).toEqual(['nurvia', 'store-b']);
    expect(body.rows.find((r) => r.tenant === 'paused-store')).toBeUndefined();

    const nurvia = body.rows.find((r) => r.tenant === 'nurvia');
    expect(nurvia).toMatchObject({
      bookingsCount: 2,
      bookingsRevenuePaise: 180000,
      ordersCount: 2,
      ordersRevenuePaise: 55000,
      subscriptionInvoicesCount: 1,
      subscriptionInvoicesTotalPaise: 118000,
      totalRevenuePaise: 353000,
    });

    const storeB = body.rows.find((r) => r.tenant === 'store-b');
    expect(storeB).toMatchObject({
      bookingsCount: 0,
      ordersCount: 1,
      ordersRevenuePaise: 50000,
      totalRevenuePaise: 50000,
    });

    const csv = await superAdmin.http.get(`/admin/finance/reports/tenants?${MARCH}&format=csv`).expect(200);
    expect(csv.headers['content-disposition']).toContain('tenants-2026-03-01-to-2026-03-31.csv');
    const parsed = csvObjects(csv.text);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]['Total revenue (INR)']).toBe('3530.00');
  });
});

describe('ADM-002 / ADM-032: seller KYC file access', () => {
  it('allows owner and vendors.read staff to read seller_kyc files, forbids unrelated customers, and keeps health_record private', async () => {
    const sellerDoc = await asha.http
      .post('/files')
      .field('purpose', 'seller_kyc')
      .attach('file', pdfBuffer, 'gst.pdf')
      .expect(201);

    await asha.http.get(`/files/${sellerDoc.body._id}`).expect(200);
    await staff.http.get(`/files/${sellerDoc.body._id}`).expect(200);
    await admin.http.get(`/files/${sellerDoc.body._id}`).expect(200);
    await meera.http.get(`/files/${sellerDoc.body._id}`).expect(403);

    const healthDoc = await asha.http
      .post('/files')
      .field('purpose', 'health_record')
      .attach('file', pdfBuffer, 'rx.pdf')
      .expect(201);
    await asha.http.get(`/files/${healthDoc.body._id}`).expect(200);
    await admin.http.get(`/files/${healthDoc.body._id}`).expect(403);
  });
});

describe('ADM-050: customer feedback', () => {
  let fb1Id, fb2Id;

  it('validates and lets customers submit & list only their own feedback', async () => {
    await api().post('/support/feedback').send({ category: 'app', message: 'Great!' }).expect(401);
    await asha.http.post('/support/feedback').send({ category: 'invalid', message: 'Hello' }).expect(400);
    await asha.http.post('/support/feedback').send({ category: 'app', message: 'Hi' }).expect(400);
    await asha.http.post('/support/feedback').send({ category: 'app', rating: 6, message: 'Too high' }).expect(400);

    const r1 = await asha.http
      .post('/support/feedback')
      .send({ category: 'shop', rating: 5, message: 'Fast delivery and nice treats', contextRoute: '/shop/orders/1' })
      .expect(201);
    fb1Id = r1.body._id;
    expect(r1.body).toMatchObject({ category: 'shop', rating: 5, status: 'new', contextRoute: '/shop/orders/1' });
    expect(r1.body).not.toHaveProperty('tenant');

    const r2 = await meera.http.post('/support/feedback').send({ category: 'booking', rating: 3, message: 'Slot times could be clearer' }).expect(201);
    fb2Id = r2.body._id;

    const ashaList = await asha.http.get('/support/feedback').expect(200);
    expect(ashaList.body.total).toBe(1);
    expect(ashaList.body.items[0]._id).toBe(fb1Id);

    const meeraList = await meera.http.get('/support/feedback').expect(200);
    expect(meeraList.body.total).toBe(1);
    expect(meeraList.body.items[0]._id).toBe(fb2Id);
  });

  it('lets support staff list, filter, triage and audit feedback', async () => {
    await asha.http.get('/admin/support/feedback').expect(403);
    await asha.http.patch(`/admin/support/feedback/${fb1Id}`).send({ status: 'reviewed' }).expect(403);

    const all = await staff.http.get('/admin/support/feedback').expect(200);
    expect(all.body.total).toBe(2);

    const filtered = await staff.http.get('/admin/support/feedback?status=new&category=shop&rating=5').expect(200);
    expect(filtered.body.items).toHaveLength(1);
    expect(filtered.body.items[0].user.name).toBe('Asha');

    await staff.http.patch(`/admin/support/feedback/${fb1Id}`).send({}).expect(400);
    await staff.http.patch(`/admin/support/feedback/${oid()}`).send({ status: 'reviewed' }).expect(404);

    const triaged = await staff.http
      .patch(`/admin/support/feedback/${fb1Id}`)
      .send({ status: 'reviewed', staffNote: 'Shared with logistics team' })
      .expect(200);
    expect(triaged.body).toMatchObject({ status: 'reviewed', staffNote: 'Shared with logistics team' });
    expect(String(triaged.body.reviewedBy)).toBe(String(staff.user._id));
    expect(triaged.body.reviewedAt).toBeTruthy();

    const logs = await tenantRun(() => AuditLog.find({ action: 'feedback.review' }).lean());
    expect(logs).toHaveLength(1);
    expect(logs[0].targetType).toBe('customer_feedback');
    expect(String(logs[0].targetId)).toBe(String(fb1Id));
  });
});

describe('CUST-007: email magic-link auth', () => {
  const newEmail = () => `magic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;

  it('validates input and returns anti-enumeration response with SHA-256 stored token', async () => {
    await api().post('/auth/email/magic-link/request').send({ email: 'not-an-email' }).expect(400);
    await api().post('/auth/email/magic-link/verify').send({ token: 'short' }).expect(400);

    const email = newEmail();
    const res = await api().post('/auth/email/magic-link/request').send({ email: email.toUpperCase() }).expect(200);
    expect(res.body).toMatchObject({ sent: true, expiresInSeconds: 900 });
    expect(res.body.devToken).toBeTruthy();
    expect(res.body.devLink).toContain(encodeURIComponent(res.body.devToken));

    const stored = await tenantRun(() => MagicLinkToken.findOne({ email }).lean());
    const expectedHash = crypto.createHash('sha256').update(res.body.devToken).digest('hex');
    expect(stored.tokenHash).toBe(expectedHash);

    // Same response shape for staff email (anti-enumeration)
    const staffReq = await api().post('/auth/email/magic-link/request').send({ email: staff.user.email }).expect(200);
    expect(staffReq.body).toMatchObject({ sent: true, expiresInSeconds: 900 });
  });

  it('creates a new pet_parent account, signs in again, and enforces single-use atomically', async () => {
    const email = newEmail();
    const req1 = await api().post('/auth/email/magic-link/request').send({ email }).expect(200);
    const verify1 = await api().post('/auth/email/magic-link/verify').send({ token: req1.body.devToken, acceptTerms: true }).expect(200);
    expect(verify1.body).toMatchObject({
      isNew: true,
      user: { email, roles: [ROLES.PET_PARENT] },
      onboarding: { termsAccepted: true },
    });
    expect(verify1.body.accessToken).toBeTruthy();
    expect(verify1.body.refreshToken).toBeTruthy();

    await api(verify1.body.accessToken).get('/users/me').expect(200);

    // Replay must fail
    await api().post('/auth/email/magic-link/verify').send({ token: req1.body.devToken }).expect(401);

    // Second sign-in via GET query param
    const req2 = await api().post('/auth/email/magic-link/request').send({ email }).expect(200);
    const verify2 = await api().get(`/auth/email/magic-link/verify?token=${encodeURIComponent(req2.body.devToken)}`).expect(200);
    expect(verify2.body).toMatchObject({ isNew: false, user: { _id: verify1.body.user._id } });

    // Parallel verify race: only one succeeds
    const req3 = await api().post('/auth/email/magic-link/request').send({ email }).expect(200);
    const race = await Promise.all([0, 1].map(() => api().post('/auth/email/magic-link/verify').send({ token: req3.body.devToken })));
    expect(race.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('rejects expired tokens, staff accounts, and suspended accounts', async () => {
    const email = newEmail();
    const reqExp = await api().post('/auth/email/magic-link/request').send({ email }).expect(200);
    await tenantRun(() => MagicLinkToken.updateMany({ email }, { expiresAt: new Date(Date.now() - 1000) }));
    await api().post('/auth/email/magic-link/verify').send({ token: reqExp.body.devToken }).expect(401);

    // Staff refusal (token is consumed and returns 403)
    const reqStaff = await api().post('/auth/email/magic-link/request').send({ email: admin.user.email }).expect(200);
    const refused = await api().post('/auth/email/magic-link/verify').send({ token: reqStaff.body.devToken }).expect(403);
    expect(refused.body.error.message).toBe('Staff accounts sign in with email and password');
    await api().post('/auth/email/magic-link/verify').send({ token: reqStaff.body.devToken }).expect(401);

    // Suspended customer refusal
    const suspEmail = newEmail();
    await tenantRun(() => User.create({ email: suspEmail, status: 'suspended' }));
    const reqSusp = await api().post('/auth/email/magic-link/request').send({ email: suspEmail }).expect(200);
    await api().post('/auth/email/magic-link/verify').send({ token: reqSusp.body.devToken }).expect(403);
  });
});
