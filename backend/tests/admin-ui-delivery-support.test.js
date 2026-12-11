import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdmin, signUpByPhone, startDb, stopDb } from './helpers.js';

// Every endpoint the Delivery, Support inbox and Message templates admin pages call.
let admin, staff, asha;
const D = '/admin/delivery';

beforeAll(async () => {
  await startDb();
  asha = await signUpByPhone('Asha');
  admin = await createAdmin('admin');
  staff = await createAdmin('staff'); // orders.read + support.manage only
});
afterAll(stopDb);

describe('delivery admin pages', () => {
  let partnerId, rejectId, dispatchId, exceptionId, cancelId, withdrawalId, withdrawal2Id;

  it('creates, lists and reads partners', async () => {
    const created = await admin.http.post(`${D}/partners`).send({ name: 'Ravi Kumar', phone: '9876543210', city: 'Pune', vehicleType: 'bike', vehicleNumber: 'MH12AB1234' }).expect(201);
    partnerId = created.body._id;
    expect(created.body).toMatchObject({ status: 'pending', phone: '+919876543210' });
    rejectId = (await admin.http.post(`${D}/partners`).send({ name: 'Sunil Rao', phone: '9876543211', city: 'Pune' }).expect(201)).body._id;
    await admin.http.post(`${D}/partners`).send({ name: 'Dup', phone: '9876543210' }).expect(409);

    const list = await admin.http.get(`${D}/partners?status=pending&q=ravi&city=pune&availability=offline`).expect(200);
    expect(list.body).toMatchObject({ total: 1, page: 1, pages: 1 });
    expect(list.body.items[0]).toMatchObject({ name: 'Ravi Kumar', city: 'Pune', vehicleType: 'bike', availability: 'offline', completedDeliveries: 0 });

    const detail = (await admin.http.get(`${D}/partners/${partnerId}`).expect(200)).body;
    expect(detail).toMatchObject({ name: 'Ravi Kumar', walletBalancePaise: 0, cashInHandPaise: 0, activeAssignments: 0 });
  });

  it('reviews partners', async () => {
    await admin.http.post(`${D}/partners/${rejectId}/review`).send({ action: 'reject' }).expect(400);
    const rejected = await admin.http.post(`${D}/partners/${rejectId}/review`).send({ action: 'reject', note: 'Documents unclear' }).expect(200);
    expect(rejected.body).toMatchObject({ status: 'rejected', reviewNote: 'Documents unclear' });
    const approved = await admin.http.post(`${D}/partners/${partnerId}/review`).send({ action: 'approve' }).expect(200);
    expect(approved.body.status).toBe('approved');
    const detail = (await admin.http.get(`${D}/partners/${partnerId}`).expect(200)).body;
    expect(detail.reviewedBy).toHaveProperty('email');
    expect(detail.reviewedAt).toBeTruthy();
  });

  it('runs dispatch: create, assign, status, deliver', async () => {
    await admin.http.post(`${D}/dispatch`).send({}).expect(400);
    const created = await admin.http.post(`${D}/dispatch`).send({ city: 'Pune', pickupAddress: 'Shop 1', dropAddress: 'Flat 2', distanceKm: 3, feePaise: 5000, codAmountPaise: 20000 }).expect(201);
    dispatchId = created.body._id;
    expect(created.body).toMatchObject({ status: 'unassigned', feePaise: 5000, codAmountPaise: 20000 });
    expect(created.body.code).toMatch(/^DSP-/);

    await admin.http.post(`${D}/dispatch/${dispatchId}/assign`).send({ partnerId: rejectId }).expect(409);
    const assigned = await admin.http.post(`${D}/dispatch/${dispatchId}/assign`).send({ partnerId, note: 'Nearest rider' }).expect(200);
    expect(assigned.body.status).toBe('assigned');
    await admin.http.post(`${D}/dispatch/${dispatchId}/status`).send({ status: 'picked_up' }).expect(200);

    const list = await admin.http.get(`${D}/dispatch?status=picked_up&city=pune&partnerId=${partnerId}`).expect(200);
    expect(list.body.items[0]).toMatchObject({ code: created.body.code, pickupAddress: 'Shop 1', dropAddress: 'Flat 2', feePaise: 5000, codAmountPaise: 20000, status: 'picked_up' });
    expect(list.body.items[0].partner).toMatchObject({ name: 'Ravi Kumar', phone: '+919876543210' });

    const delivered = await admin.http.post(`${D}/dispatch/${dispatchId}/status`).send({ status: 'delivered', codCollectedPaise: 20000 }).expect(200);
    expect(delivered.body).toMatchObject({ status: 'delivered', codCollectedPaise: 20000 });
    expect(delivered.body.partnerBalance).toEqual({ walletBalancePaise: 5000, cashInHandPaise: 20000 });
  });

  it('handles exceptions and cancellations', async () => {
    exceptionId = (await admin.http.post(`${D}/dispatch`).send({ pickupAddress: 'Shop 3', dropAddress: 'Flat 4' }).expect(201)).body._id;
    const ex = await admin.http.post(`${D}/dispatch/${exceptionId}/status`).send({ status: 'exception', reason: 'Customer unreachable' }).expect(200);
    expect(ex.body).toMatchObject({ status: 'exception', exceptionReason: 'Customer unreachable' });
    const resolved = await admin.http.post(`${D}/dispatch/${exceptionId}/resolve-exception`).send({ resolutionNote: 'Customer called back', reassignPartnerId: partnerId }).expect(200);
    expect(resolved.body).toMatchObject({ status: 'assigned', resolutionNote: 'Customer called back' });

    cancelId = (await admin.http.post(`${D}/dispatch`).send({ pickupAddress: 'Shop 5', dropAddress: 'Flat 6' }).expect(201)).body._id;
    expect((await admin.http.post(`${D}/dispatch/${cancelId}/status`).send({ status: 'cancelled', reason: 'Order cancelled' }).expect(200)).body.status).toBe('cancelled');
  });

  it('shows earnings and the wallet ledger, and records adjustments', async () => {
    const earnings = (await admin.http.get(`${D}/earnings?city=pune`).expect(200)).body;
    expect(earnings.summary).toMatchObject({ totalPartners: 2, totalDeliveries: 1, totalEarnedPaise: 5000, totalCodCollectedPaise: 20000, totalCashInHandPaise: 20000, totalWalletBalancePaise: 5000 });
    expect(earnings.summary).toHaveProperty('partnersOverCodLimit');
    expect(earnings.summary).toHaveProperty('globalCodLimitPaise');
    const row = earnings.items.find((p) => p._id === partnerId);
    expect(row).toMatchObject({ name: 'Ravi Kumar', totalEarnedPaise: 5000, totalCodCollectedPaise: 20000, walletBalancePaise: 5000, cashInHandPaise: 20000, codLimitExceeded: false });

    await admin.http.post(`${D}/wallet-ledger/adjust`).send({ partnerId, type: 'cash_deposit', amountPaise: 99999999, note: 'Too much' }).expect(409);
    const deposit = await admin.http.post(`${D}/wallet-ledger/adjust`).send({ partnerId, type: 'cash_deposit', amountPaise: 10000, note: 'Deposited at office' }).expect(201);
    expect(deposit.body.entry).toMatchObject({ type: 'cash_deposit', amountPaise: -10000, balanceAfterPaise: 10000 });
    expect(deposit.body.partner.cashInHandPaise).toBe(10000);
    const adj = await admin.http.post(`${D}/wallet-ledger/adjust`).send({ partnerId, type: 'adjustment', amountPaise: 550, note: 'Bonus' }).expect(201);
    expect(adj.body.partner.walletBalancePaise).toBe(5550);

    const ledger = (await admin.http.get(`${D}/wallet-ledger?partnerId=${partnerId}`).expect(200)).body;
    expect(ledger.total).toBe(4);
    expect(ledger.items[0]).toMatchObject({ type: 'adjustment', amountPaise: 550, balanceAfterPaise: 5550, note: 'Bonus' });
    expect(ledger.items[0].partner).toMatchObject({ name: 'Ravi Kumar' });
    expect(ledger.items[0].by).toHaveProperty('email');
    expect((await admin.http.get(`${D}/wallet-ledger?type=earning`).expect(200)).body.items[0].assignment).toHaveProperty('code');
  });

  it('reads and updates cash controls and fees', async () => {
    const cash = (await admin.http.get(`${D}/cash-controls`).expect(200)).body;
    expect(cash).toHaveProperty('globalCodLimitPaise');
    expect(cash).toHaveProperty('maxCodOrderPaise');
    expect(cash).toHaveProperty('minWithdrawalPaise');
    const updated = await admin.http.put(`${D}/cash-controls`).send({ globalCodLimitPaise: 500000, maxCodOrderPaise: 300000, minWithdrawalPaise: 100 }).expect(200);
    expect(updated.body).toEqual({ globalCodLimitPaise: 500000, maxCodOrderPaise: 300000, minWithdrawalPaise: 100 });
    expect((await admin.http.get(`${D}/cash-controls`).expect(200)).body.minWithdrawalPaise).toBe(100);

    const fees = (await admin.http.get(`${D}/fees`).expect(200)).body;
    for (const k of ['baseFeePaise', 'perKmPaise', 'freeDeliveryAbovePaise', 'platformFeePaise', 'packagingFeePaise', 'emergencyPhone']) expect(fees).toHaveProperty(k);
    const put = await admin.http.put(`${D}/fees`).send({ baseFeePaise: 4950, perKmPaise: 1200, emergencyPhone: '1800123456' }).expect(200);
    expect(put.body).toMatchObject({ baseFeePaise: 4950, perKmPaise: 1200, emergencyPhone: '1800123456' });
  });

  it('lists withdrawals and decides them', async () => {
    withdrawalId = (await admin.http.post(`${D}/withdrawals`).send({ partnerId, amountPaise: 1000, bankLast4: '1234' }).expect(201)).body._id;
    withdrawal2Id = (await admin.http.post(`${D}/withdrawals`).send({ partnerId, amountPaise: 500 }).expect(201)).body._id;

    const list = (await admin.http.get(`${D}/withdrawals?status=pending&partnerId=${partnerId}`).expect(200)).body;
    expect(list.total).toBe(2);
    expect(list.items.find((w) => w._id === withdrawalId)).toMatchObject({ amountPaise: 1000, bankLast4: '1234', status: 'pending' });
    expect(list.items[0].partner).toMatchObject({ name: 'Ravi Kumar', walletBalancePaise: 4050 });

    expect((await admin.http.post(`${D}/withdrawals/${withdrawalId}/decision`).send({ action: 'approve' }).expect(200)).body.status).toBe('approved');
    await admin.http.post(`${D}/withdrawals/${withdrawalId}/decision`).send({ action: 'mark_paid' }).expect(400);
    const paid = await admin.http.post(`${D}/withdrawals/${withdrawalId}/decision`).send({ action: 'mark_paid', utr: 'UTR123456' }).expect(200);
    expect(paid.body).toMatchObject({ status: 'paid', utr: 'UTR123456' });
    expect((await admin.http.post(`${D}/withdrawals/${withdrawal2Id}/decision`).send({ action: 'reject', note: 'Wrong account' }).expect(200)).body.status).toBe('rejected');
    expect((await admin.http.get(`${D}/partners/${partnerId}`).expect(200)).body.walletBalancePaise).toBe(4550);
    expect((await admin.http.get(`${D}/withdrawals?status=paid`).expect(200)).body.items[0].reviewedBy).toHaveProperty('email');
  });

  it('lets staff read but not change delivery data, and blocks customers', async () => {
    for (const path of ['partners', 'dispatch', 'earnings', 'wallet-ledger', 'withdrawals']) await staff.http.get(`${D}/${path}`).expect(200);
    await staff.http.get(`${D}/cash-controls`).expect(403);
    await staff.http.get(`${D}/fees`).expect(403);
    await staff.http.put(`${D}/fees`).send({ baseFeePaise: 1 }).expect(403);
    await staff.http.put(`${D}/cash-controls`).send({ maxCodOrderPaise: 1 }).expect(403);
    await staff.http.post(`${D}/partners`).send({ name: 'Nope', phone: '9876500000' }).expect(403);
    await staff.http.post(`${D}/partners/${partnerId}/review`).send({ action: 'suspend', note: 'no' }).expect(403);
    await staff.http.post(`${D}/dispatch`).send({ pickupAddress: 'a1', dropAddress: 'b2' }).expect(403);
    await staff.http.post(`${D}/dispatch/${dispatchId}/assign`).send({ partnerId }).expect(403);
    await staff.http.post(`${D}/dispatch/${dispatchId}/status`).send({ status: 'cancelled' }).expect(403);
    await staff.http.post(`${D}/dispatch/${exceptionId}/resolve-exception`).send({ resolutionNote: 'no' }).expect(403);
    await staff.http.post(`${D}/wallet-ledger/adjust`).send({ partnerId, type: 'adjustment', amountPaise: 100, note: 'no' }).expect(403);
    await staff.http.post(`${D}/withdrawals/${withdrawalId}/decision`).send({ action: 'reject' }).expect(403);
    await asha.http.get(`${D}/partners`).expect(403);
  });
});

describe('support inbox and ticket pages', () => {
  let ticketId;

  it('lists, reads, replies, assigns and changes status', async () => {
    ticketId = (await asha.http.post('/support/tickets').send({ subject: 'Refund status', message: 'Where is my refund?' }).expect(201)).body._id;

    const list = (await staff.http.get('/admin/support/tickets?status=open&assignee=none&q=refund').expect(200)).body;
    expect(list).toMatchObject({ total: 1, page: 1, pages: 1 });
    expect(list.items[0]).toMatchObject({ _id: ticketId, subject: 'Refund status', status: 'open' });
    expect(list.items[0].user).toMatchObject({ name: 'Asha' });
    expect(list.items[0]).toHaveProperty('lastMessageAt');
    expect(list.items[0]).not.toHaveProperty('messages');
    expect((await staff.http.get(`/admin/support/tickets?user=${asha.user._id}`).expect(200)).body.total).toBe(1);

    const detail = (await staff.http.get(`/admin/support/tickets/${ticketId}`).expect(200)).body;
    expect(detail.messages[0]).toMatchObject({ from: 'customer', body: 'Where is my refund?' });
    expect(detail.messages[0]).toHaveProperty('createdAt');
    expect(detail.createdAt).toBeTruthy();

    await staff.http.post(`/admin/support/tickets/${ticketId}/replies`).send({ message: 'Looking into it' }).expect(201);
    const after = (await staff.http.get(`/admin/support/tickets/${ticketId}`).expect(200)).body;
    expect(after.status).toBe('pending');
    expect(after.messages[1]).toMatchObject({ from: 'support', body: 'Looking into it' });
    expect(after.messages[1].author).toMatchObject({ name: 'staff' });

    const me = (await staff.http.get('/admin/session').expect(200)).body.user;
    expect(String(me._id ?? me.id)).toBe(String(staff.user._id));
    await staff.http.patch(`/admin/support/tickets/${ticketId}`).send({ assignee: staff.user._id }).expect(200);
    expect((await staff.http.get(`/admin/support/tickets/${ticketId}`).expect(200)).body.assignee).toMatchObject({ name: 'staff' });
    await staff.http.patch(`/admin/support/tickets/${ticketId}`).send({ status: 'resolved' }).expect(200);
    await staff.http.patch(`/admin/support/tickets/${ticketId}`).send({ assignee: null }).expect(200);
    const final = (await staff.http.get(`/admin/support/tickets/${ticketId}`).expect(200)).body;
    expect(final.status).toBe('resolved');
    expect(final.assignee).toBeFalsy();
  });

  it('is closed to customers', async () => {
    await asha.http.get('/admin/support/tickets').expect(403);
    await asha.http.get(`/admin/support/tickets/${ticketId}`).expect(403);
    await asha.http.post(`/admin/support/tickets/${ticketId}/replies`).send({ message: 'hi' }).expect(403);
    await asha.http.patch(`/admin/support/tickets/${ticketId}`).send({ status: 'closed' }).expect(403);
  });
});

describe('message templates page', () => {
  it('lists, creates, edits and deletes templates', async () => {
    const created = await admin.http.post('/admin/message-templates').send({ key: 'order.shipped', channel: 'whatsapp', name: 'Order shipped', body: 'Your order is on its way', providerTemplateId: 'tpl_1' }).expect(201);
    expect(created.body).toMatchObject({ key: 'order.shipped', channel: 'whatsapp', active: true, providerTemplateId: 'tpl_1' });
    await admin.http.post('/admin/message-templates').send({ key: 'order.shipped', channel: 'whatsapp', name: 'Dup', body: 'x' }).expect(409);
    await admin.http.post('/admin/message-templates').send({ key: 'Bad Key', channel: 'sms', name: 'Bad', body: 'x' }).expect(400);
    await admin.http.post('/admin/message-templates').send({ key: 'otp', channel: 'sms', name: 'OTP', body: 'Code {{1}}', active: false }).expect(201);

    const all = (await admin.http.get('/admin/message-templates').expect(200)).body;
    expect(all.total).toBe(2);
    expect(all.items[0]).toHaveProperty('key');
    expect((await admin.http.get('/admin/message-templates?channel=sms&active=false').expect(200)).body.items.map((t) => t.key)).toEqual(['otp']);
    expect((await admin.http.get('/admin/message-templates?active=true').expect(200)).body.total).toBe(1);

    const patched = await admin.http.patch(`/admin/message-templates/${created.body._id}`).send({ name: 'Shipped', body: 'On its way', providerTemplateId: null, active: false }).expect(200);
    expect(patched.body).toMatchObject({ name: 'Shipped', body: 'On its way', active: false });
    expect(patched.body.providerTemplateId).toBeUndefined();

    await admin.http.delete(`/admin/message-templates/${created.body._id}`).expect(204);
    expect((await admin.http.get('/admin/message-templates').expect(200)).body.total).toBe(1);
  });

  it('needs platform.configure', async () => {
    await staff.http.get('/admin/message-templates').expect(403);
    await staff.http.post('/admin/message-templates').send({ key: 'nope', channel: 'sms', name: 'Nope', body: 'x' }).expect(403);
    await asha.http.get('/admin/message-templates').expect(403);
  });
});
