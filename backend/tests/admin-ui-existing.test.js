import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLES } from '../src/common/roles.js';
import { AuditLog } from '../src/modules/audit/audit.model.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { DeliveryLog } from '../src/modules/notifications/delivery-log.model.js';
import { Announcement } from '../src/modules/notifications/notification.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Service, Vendor } from '../src/modules/vendors/vendor.model.js';
import { api, createAdmin, seedCategories, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

let admin, staff, customer, vendor, service, booking, announcement;

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  staff = await createAdmin(ROLES.STAFF);
  customer = await signUpByPhone('Asha');
  const cats = await seedCategories();
  await tenantRun(async () => {
    const owner = await User.create({ phone: '+919911000001', name: 'Owner', roles: [ROLES.VENDOR] });
    vendor = await Vendor.create({
      owner: owner._id,
      businessName: 'Paw Clinic',
      categories: [cats.vet._id],
      address: { line1: '1 MG Road', city: 'Bengaluru' },
      location: { type: 'Point', coordinates: [77.6, 12.97] },
      status: 'active',
    });
    service = await Service.create({ vendor: vendor._id, category: cats.vet._id, name: 'Checkup', pricePaise: 50_000, durationMin: 30 });
    announcement = await Announcement.create({ title: 'Hello', body: 'World', audience: 'all', sentBy: admin.user._id, recipientCount: 2 });
    await DeliveryLog.create([
      { user: customer.user._id, type: 'announcement', announcement: announcement._id, channel: 'push', status: 'accepted', devices: 1, acceptedDevices: 1 },
      { user: customer.user._id, type: 'announcement', announcement: announcement._id, channel: 'push', status: 'skipped', reason: 'no_device' },
    ]);
    const pet = new mongoose.Types.ObjectId();
    const when = new Date(Date.now() + 86_400_000);
    booking = await Booking.create({
      code: 'BK-UI1',
      user: customer.user._id,
      pet,
      vendor: vendor._id,
      vendorOwner: owner._id,
      service: service._id,
      serviceSnapshot: { name: 'Checkup', pricePaise: 50_000, durationMin: 30, mode: 'at_store' },
      scheduledAt: when,
      endsAt: new Date(when.getTime() + 30 * 60_000),
      status: 'accepted',
      payment: { status: 'paid', amountPaise: 50_000, paymentId: 'pay_ui1' },
    });
  });
});
afterAll(stopDb);

describe('overview and dashboard', () => {
  it('reports shop counts for today and shop series over a custom range', async () => {
    const o = await admin.http.get('/admin/overview?window=7d').expect(200);
    expect(o.body.shopOrdersToday).toHaveProperty('placed');
    expect(o.body.shopReturnsToday).toHaveProperty('requested');
    const from = new Date(Date.now() - 59 * 86_400_000).toISOString();
    const a = await admin.http.get('/admin/analytics').query({ from, to: new Date().toISOString() }).expect(200);
    expect(Array.isArray(a.body.series.shopOrders)).toBe(true);
    expect(Array.isArray(a.body.shopGmv)).toBe(true);
    expect(Array.isArray(a.body.revenue)).toBe(true);
    await customer.http.get('/admin/overview').expect(403);
  });
});

describe('announcement delivery', () => {
  it('lists the log with filters and totals for one announcement', async () => {
    const log = await admin.http.get('/admin/announcements/delivery-log').query({ status: 'skipped', reason: 'no_device', announcement: String(announcement._id), page: 1 }).expect(200);
    expect(log.body.total).toBe(1);
    expect(log.body.items[0]).toMatchObject({ status: 'skipped', reason: 'no_device', channel: 'push', type: 'announcement' });
    expect(log.body.items[0].user.name).toBe('Asha');
    const totals = await admin.http.get(`/admin/announcements/${announcement._id}/delivery`).expect(200);
    expect(totals.body).toMatchObject({ logged: 2, recipientCount: 2 });
    expect(totals.body.channels.push).toMatchObject({ accepted: 1, skipped: 1, devices: 1, acceptedDevices: 1, skipReasons: { no_device: 1 } });
    await staff.http.get('/admin/announcements/delivery-log').expect(403);
    await staff.http.get(`/admin/announcements/${announcement._id}/delivery`).expect(403);
  });
});

describe('vendor edits', () => {
  it('edits vendor details and toggles a service, each needing a reason', async () => {
    await admin.http.patch(`/admin/vendors/${vendor._id}`).send({ phone: '98450' }).expect(400);
    const edited = await admin.http
      .patch(`/admin/vendors/${vendor._id}`)
      .send({ businessName: 'Paw Clinic Plus', address: { line1: '2 MG Road', city: 'Bengaluru', pincode: '560001' }, slotCapacity: 3, homeVisits: true, reason: 'Owner asked by phone' })
      .expect(200);
    expect(edited.body).toMatchObject({ businessName: 'Paw Clinic Plus', slotCapacity: 3, homeVisits: true });
    const detail = await admin.http.get(`/admin/vendors/${vendor._id}`).expect(200);
    expect(detail.body.address).toMatchObject({ line1: '2 MG Road', pincode: '560001' });

    await admin.http.patch(`/admin/vendors/${vendor._id}/services/${service._id}`).send({ active: false }).expect(400);
    const toggled = await admin.http.patch(`/admin/vendors/${vendor._id}/services/${service._id}`).send({ active: false, reason: 'Paused by clinic' }).expect(200);
    expect(toggled.body.active).toBe(false);
    const priced = await admin.http.patch(`/admin/vendors/${vendor._id}/services/${service._id}`).send({ name: 'Full checkup', pricePaise: 65_000, durationMin: 45, reason: 'Price update' }).expect(200);
    expect(priced.body).toMatchObject({ name: 'Full checkup', pricePaise: 65_000, durationMin: 45 });

    expect(await tenantRun(() => AuditLog.countDocuments({ action: { $in: ['vendor.edit', 'vendor.service_edit'] } }))).toBe(3);
    await staff.http.patch(`/admin/vendors/${vendor._id}`).send({ phone: '98450', reason: 'nope nope' }).expect(403);
    await staff.http.patch(`/admin/vendors/${vendor._id}/services/${service._id}`).send({ active: true, reason: 'nope nope' }).expect(403);
  });
});

describe('partial refund', () => {
  it('refuses more than was paid, refunds part, and needs bookings.manage', async () => {
    const url = `/admin/bookings/${booking._id}/actions`;
    await admin.http.post(url).send({ action: 'refund', amountPaise: 60_000, reason: 'Too much' }).expect(400);
    await staff.http.post(url).send({ action: 'refund', amountPaise: 10_000, reason: 'No access' }).expect(403);
    await admin.http.post(url).send({ action: 'refund', amountPaise: 20_000, reason: 'Service was late' }).expect(200);
    const saved = await admin.http.get(`/admin/bookings/${booking._id}`).expect(200);
    expect(saved.body.payment.refundId).toBeTruthy();
    expect(['refunded', 'refund_pending']).toContain(saved.body.payment.status);
  });
});

describe('audit log', () => {
  it('filters, verifies the chain and exports CSV', async () => {
    const actor = String(admin.user._id);
    const filtered = await admin.http.get('/admin/audit').query({ actor, targetId: String(vendor._id), action: 'vendor.edit' }).expect(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0]).toMatchObject({ action: 'vendor.edit', targetType: 'vendor', reason: 'Owner asked by phone' });
    expect(filtered.body.items[0].actor.name).toBeTruthy();
    const verify = await admin.http.get('/admin/audit/verify').expect(200);
    expect(verify.body).toMatchObject({ ok: true, algorithm: 'sha256' });
    expect(verify.body.checked).toBeGreaterThan(0);
    const csv = await admin.http.get('/admin/audit/export').query({ from: new Date(Date.now() - 86_400_000).toISOString(), to: new Date().toISOString() }).expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.headers['content-disposition']).toMatch(/filename="nurvia-audit-/);
    expect(csv.text).toContain('vendor.edit');
    for (const path of ['/admin/audit', '/admin/audit/verify', '/admin/audit/export']) await staff.http.get(path).expect(403);
  });
});

describe('global search', () => {
  it('returns user and pet hits the top bar links to', async () => {
    const found = await admin.http.get('/admin/search').query({ q: 'Asha' }).expect(200);
    const hit = found.body.results.find((r) => r.type === 'user');
    expect(hit).toMatchObject({ id: customer.user._id, title: 'Asha' });
  });
});

describe('staff password change', () => {
  it('returns fresh tokens and the new password signs in', async () => {
    const me = await createAdmin(ROLES.ADMIN);
    const email = me.user.email;
    const oldPassword = 'correct horse battery staple';
    const newPassword = 'a brand new long passphrase';
    await me.http.post('/auth/password').send({ currentPassword: oldPassword, newPassword: 'short' }).expect(400);
    await me.http.post('/auth/password').send({ currentPassword: 'wrong password here', newPassword }).expect(401);
    const changed = await me.http.post('/auth/password').send({ currentPassword: oldPassword, newPassword }).expect(200);
    expect(changed.body.accessToken).toBeTruthy();
    expect(changed.body.refreshToken).toBeTruthy();
    await api(changed.body.accessToken).get('/admin/session').expect(200);
    await api().post('/auth/login').send({ email, password: oldPassword }).expect(401);
    await api().post('/auth/login').send({ email, password: newPassword }).expect(200);
  });
});
