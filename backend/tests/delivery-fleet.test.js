import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticate, requireAdminPanel } from '../src/common/auth.js';
import { errorHandler } from '../src/common/error-handler.js';
import { ROLES } from '../src/common/roles.js';
import { AuditLog } from '../src/modules/audit/audit.model.js';
import { adminDeliveryRouter, deliveryPublicRouter } from '../src/modules/delivery/delivery.routes.js';
import { resolveTenant } from '../src/modules/tenants/resolve-tenant.js';
import { createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

const testApp = express();
testApp.use(express.json());
const v1 = express.Router();
v1.use(resolveTenant);
v1.use('/delivery', deliveryPublicRouter);
v1.use('/admin/delivery', authenticate, requireAdminPanel, adminDeliveryRouter);
testApp.use('/api/v1', v1);
testApp.use(errorHandler);

function deliveryApi(token, tenant) {
  const wrap = (method) => (path) => {
    let req = request(testApp)[method](`/api/v1${path}`);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    if (tenant) req = req.set('X-Tenant', tenant);
    return req;
  };
  return { get: wrap('get'), post: wrap('post'), put: wrap('put'), patch: wrap('patch'), delete: wrap('delete') };
}

let customer, admin, staff;
let partner1Id, partner2Id, assignment1Id, assignment2Id, withdrawalPaidId, withdrawalRejectId;

beforeAll(async () => {
  await startDb();
  customer = await signUpByPhone('Riya');
  admin = await createAdmin(ROLES.ADMIN);
  staff = await createAdmin(ROLES.STAFF);
});
afterAll(stopDb);

const auditActions = () =>
  tenantRun(async () => (await AuditLog.find().sort({ seq: 1 }).lean()).map((a) => a.action));

describe('delivery public endpoints & partner onboarding', () => {
  it('returns default delivery fee rules publicly', async () => {
    const { body } = await deliveryApi().get('/delivery/fees').expect(200);
    expect(body).toMatchObject({
      baseFeePaise: 3000,
      perKmPaise: 800,
      freeDeliveryAbovePaise: 99900,
      platformFeePaise: 500,
      packagingFeePaise: 0,
      maxCodOrderPaise: 500000,
    });
  });

  it('allows public and authenticated partner applications and blocks duplicate phones', async () => {
    const publicRes = await deliveryApi()
      .post('/delivery/partners/apply')
      .send({
        name: 'Vikram Rider',
        phone: '9876543210',
        email: 'vikram@riders.test',
        city: 'Bengaluru',
        vehicleType: 'scooter',
        vehicleNumber: 'KA01AB1234',
        kycDocs: [{ kind: 'driving_license', name: 'dl.pdf' }],
      })
      .expect(201);
    partner1Id = publicRes.body._id;
    expect(publicRes.body).toMatchObject({
      name: 'Vikram Rider',
      phone: '+919876543210',
      status: 'pending',
      availability: 'offline',
      walletBalancePaise: 0,
      cashInHandPaise: 0,
    });

    // Duplicate phone in same tenant returns 409
    await deliveryApi()
      .post('/delivery/partners/apply')
      .send({ name: 'Dup Rider', phone: '+919876543210', city: 'Bengaluru' })
      .expect(409);

    // Authenticated customer/driver onboarding links user
    const authRes = await deliveryApi(customer.accessToken)
      .post('/delivery/partners/apply')
      .send({ name: 'Riya Courier', phone: '9876543211', city: 'Mumbai', vehicleType: 'bike' })
      .expect(201);
    expect(String(authRes.body.user)).toBe(String(customer.user._id));
    expect(authRes.body.status).toBe('pending');
  });
});

describe('admin partner management & review', () => {
  it('creates, lists, filters, and reviews partners with state & note rules', async () => {
    const created = await deliveryApi(admin.accessToken)
      .post('/admin/delivery/partners')
      .send({
        name: 'Arjun Fleet',
        phone: '9876543212',
        city: 'Bengaluru',
        vehicleType: 'bike',
        vehicleNumber: 'KA05CD5678',
      })
      .expect(201);
    partner2Id = created.body._id;

    // Filter by city & q
    const filtered = await deliveryApi(admin.accessToken)
      .get('/admin/delivery/partners?status=pending&city=Bengaluru&q=Vikram')
      .expect(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0]._id).toBe(partner1Id);

    // Reject requires a note
    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/partners/${partner2Id}/review`)
      .send({ action: 'reject' })
      .expect(400);

    // Reject -> Approve
    const rejected = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/partners/${partner2Id}/review`)
      .send({ action: 'reject', note: 'Blurry DL scan' })
      .expect(200);
    expect(rejected.body.status).toBe('rejected');

    const approved2 = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/partners/${partner2Id}/review`)
      .send({ action: 'approve', note: 'Verified' })
      .expect(200);
    expect(approved2.body.status).toBe('approved');

    // Approve partner 1, suspend requiring note, then reactivate
    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/partners/${partner1Id}/review`)
      .send({ action: 'approve' })
      .expect(200);

    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/partners/${partner1Id}/review`)
      .send({ action: 'suspend' })
      .expect(400);

    const suspended = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/partners/${partner1Id}/review`)
      .send({ action: 'suspend', note: 'Temp audit check' })
      .expect(200);
    expect(suspended.body.status).toBe('suspended');

    // Cannot suspend again -> 409
    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/partners/${partner1Id}/review`)
      .send({ action: 'suspend', note: 'Again' })
      .expect(409);

    const reactivated = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/partners/${partner1Id}/review`)
      .send({ action: 'reactivate', note: 'Cleared' })
      .expect(200);
    expect(reactivated.body.status).toBe('approved');

    const details = await deliveryApi(admin.accessToken)
      .get(`/admin/delivery/partners/${partner1Id}`)
      .expect(200);
    expect(details.body.status).toBe('approved');
  });
});

describe('dispatch, delivery completion, wallet earnings & exceptions', () => {
  it('configures fees and cash controls and enforces maxCodOrderPaise', async () => {
    const updatedFees = await deliveryApi(admin.accessToken)
      .put('/admin/delivery/fees')
      .send({
        baseFeePaise: 4000,
        perKmPaise: 1000,
        freeDeliveryAbovePaise: 149900,
        platformFeePaise: 700,
        packagingFeePaise: 300,
        emergencyPhone: '+918000011111',
      })
      .expect(200);
    expect(updatedFees.body.baseFeePaise).toBe(4000);
    expect(updatedFees.body.emergencyPhone).toBe('+918000011111');

    // Public fees endpoint reflects updated config
    const publicFees = await deliveryApi().get('/delivery/fees').expect(200);
    expect(publicFees.body).toMatchObject({ baseFeePaise: 4000, perKmPaise: 1000, packagingFeePaise: 300 });

    const cashControls = await deliveryApi(admin.accessToken)
      .put('/admin/delivery/cash-controls')
      .send({
        globalCodLimitPaise: 100000, // ₹1,000 limit to test COD limit warning
        maxCodOrderPaise: 200000, // ₹2,000 max per order
        minWithdrawalPaise: 5000, // ₹50 min withdrawal
      })
      .expect(200);
    expect(cashControls.body.globalCodLimitPaise).toBe(100000);

    const readCash = await deliveryApi(admin.accessToken).get('/admin/delivery/cash-controls').expect(200);
    expect(readCash.body.minWithdrawalPaise).toBe(5000);

    // Creating a COD dispatch above maxCodOrderPaise fails with 400
    await deliveryApi(admin.accessToken)
      .post('/admin/delivery/dispatch')
      .send({
        city: 'Bengaluru',
        pickupAddress: 'Pet Store Indiranagar',
        dropAddress: 'Koramangala 4th Block',
        codAmountPaise: 250000,
      })
      .expect(400);
  });

  it('creates, assigns, picks up, delivers, credits wallet, tracks COD & warns on limit', async () => {
    const created = await deliveryApi(admin.accessToken)
      .post('/admin/delivery/dispatch')
      .send({
        city: 'Bengaluru',
        pickupAddress: 'Nurvia Hub Indiranagar',
        dropAddress: 'HSR Layout Sector 2',
        pickupLocation: { lat: 12.9716, lng: 77.5946 },
        dropLocation: { lat: 12.9121, lng: 77.6446 },
        distanceKm: 4,
        feePaise: 8500,
        codAmountPaise: 150000, // exceeds globalCodLimitPaise of 100000 when collected
        deliveryInstructions: 'Call on arrival',
      })
      .expect(201);
    assignment1Id = created.body._id;
    expect(created.body.code).toMatch(/^DSP-/);
    expect(created.body.status).toBe('unassigned');

    // Cannot deliver before assignment
    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment1Id}/status`)
      .send({ status: 'delivered' })
      .expect(409);

    // Assign to partner 1
    const assigned = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment1Id}/assign`)
      .send({ partnerId: partner1Id })
      .expect(200);
    expect(assigned.body.status).toBe('assigned');

    let p1 = await deliveryApi(admin.accessToken).get(`/admin/delivery/partners/${partner1Id}`).expect(200);
    expect(p1.body.activeAssignments).toBe(1);

    // Pick up
    const picked = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment1Id}/status`)
      .send({ status: 'picked_up', note: 'Parcel verified' })
      .expect(200);
    expect(picked.body.status).toBe('picked_up');

    // Deliver with COD collection -> triggers COD limit warning
    const delivered = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment1Id}/status`)
      .send({ status: 'delivered', codCollectedPaise: 150000, note: 'Handed to customer' })
      .expect(200);
    expect(delivered.body.status).toBe('delivered');
    expect(delivered.body.partnerBalance).toEqual({
      walletBalancePaise: 8500,
      cashInHandPaise: 150000,
    });
    expect(delivered.body.codLimitWarning).toEqual({
      exceeded: true,
      cashInHandPaise: 150000,
      globalCodLimitPaise: 100000,
    });

    p1 = await deliveryApi(admin.accessToken).get(`/admin/delivery/partners/${partner1Id}`).expect(200);
    expect(p1.body.activeAssignments).toBe(0);
    expect(p1.body.completedDeliveries).toBe(1);
    expect(p1.body.walletBalancePaise).toBe(8500);
    expect(p1.body.cashInHandPaise).toBe(150000);

    // Double delivery fails with 409
    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment1Id}/status`)
      .send({ status: 'delivered' })
      .expect(409);
  });

  it('handles dispatch exception and resolution with reassignment', async () => {
    const created = await deliveryApi(admin.accessToken)
      .post('/admin/delivery/dispatch')
      .send({
        city: 'Bengaluru',
        pickupAddress: 'Hub A',
        dropAddress: 'Customer B',
        distanceKm: 3, // auto fee: 4000 + 3*1000 = 7000
      })
      .expect(201);
    assignment2Id = created.body._id;
    expect(created.body.feePaise).toBe(7000);

    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment2Id}/assign`)
      .send({ partnerId: partner1Id })
      .expect(200);

    const excepted = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment2Id}/status`)
      .send({ status: 'exception', reason: 'Bike flat tire' })
      .expect(200);
    expect(excepted.body.status).toBe('exception');
    expect(excepted.body.exceptionReason).toBe('Bike flat tire');

    // Partner 1 activeAssignments back to 0
    const p1 = await deliveryApi(admin.accessToken).get(`/admin/delivery/partners/${partner1Id}`).expect(200);
    expect(p1.body.activeAssignments).toBe(0);

    // Resolve exception and reassign to partner 2
    const resolved = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment2Id}/resolve-exception`)
      .send({ resolutionNote: 'Reassigned to Arjun', reassignPartnerId: partner2Id })
      .expect(200);
    expect(resolved.body.status).toBe('assigned');
    expect(String(resolved.body.partner)).toBe(partner2Id);

    // Cancel assignment 2
    const cancelled = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/dispatch/${assignment2Id}/status`)
      .send({ status: 'cancelled', reason: 'Customer cancelled' })
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');

    const p2 = await deliveryApi(admin.accessToken).get(`/admin/delivery/partners/${partner2Id}`).expect(200);
    expect(p2.body.activeAssignments).toBe(0);

    const list = await deliveryApi(admin.accessToken)
      .get(`/admin/delivery/dispatch?partnerId=${partner1Id}&status=delivered`)
      .expect(200);
    expect(list.body.total).toBe(1);
  });
});

describe('rider wallet ledger, cash deposits, earnings & withdrawals', () => {
  it('records cash deposit and wallet adjustment, and aggregates earnings', async () => {
    // Reject deposit exceeding cash in hand (150000)
    await deliveryApi(admin.accessToken)
      .post('/admin/delivery/wallet-ledger/adjust')
      .send({ partnerId: partner1Id, type: 'cash_deposit', amountPaise: 200000, note: 'Too much' })
      .expect(409);

    // Valid cash deposit of 100000 -> leaves 50000 cashInHandPaise
    const deposit = await deliveryApi(admin.accessToken)
      .post('/admin/delivery/wallet-ledger/adjust')
      .send({ partnerId: partner1Id, type: 'cash_deposit', amountPaise: 100000, note: 'Deposited at Koramangala hub' })
      .expect(201);
    expect(deposit.body.partner.cashInHandPaise).toBe(50000);
    expect(deposit.body.entry.amountPaise).toBe(-100000);

    // Positive wallet bonus adjustment (+3500 -> walletBalancePaise = 12000)
    const bonus = await deliveryApi(admin.accessToken)
      .post('/admin/delivery/wallet-ledger/adjust')
      .send({ partnerId: partner1Id, type: 'adjustment', amountPaise: 3500, note: 'Rain incentive bonus' })
      .expect(201);
    expect(bonus.body.partner.walletBalancePaise).toBe(12000);

    // Negative adjustment exceeding balance fails -> 409
    await deliveryApi(admin.accessToken)
      .post('/admin/delivery/wallet-ledger/adjust')
      .send({ partnerId: partner1Id, type: 'adjustment', amountPaise: -50000, note: 'Over-deduction' })
      .expect(409);

    // Wallet ledger filtering
    const ledger = await deliveryApi(admin.accessToken)
      .get(`/admin/delivery/wallet-ledger?partnerId=${partner1Id}`)
      .expect(200);
    expect(ledger.body.total).toBe(4); // earning, cod_collection, cash_deposit, adjustment

    const earningOnly = await deliveryApi(admin.accessToken)
      .get(`/admin/delivery/wallet-ledger?partnerId=${partner1Id}&type=earning`)
      .expect(200);
    expect(earningOnly.body.total).toBe(1);
    expect(earningOnly.body.items[0].amountPaise).toBe(8500);

    // Earnings aggregation
    const earnings = await deliveryApi(admin.accessToken).get('/admin/delivery/earnings').expect(200);
    expect(earnings.body.summary).toMatchObject({
      totalDeliveries: 1,
      totalWalletBalancePaise: 12000,
      totalCashInHandPaise: 50000,
      totalEarnedPaise: 8500,
      totalCashDepositedPaise: 100000,
      partnersOverCodLimit: 0,
    });
  });

  it('processes withdrawal requests: minimum check, mark_paid with UTR, and reject refund', async () => {
    // Below minWithdrawalPaise (5000) -> 400
    await deliveryApi(admin.accessToken)
      .post('/admin/delivery/withdrawals')
      .send({ partnerId: partner1Id, amountPaise: 2000 })
      .expect(400);

    // Above walletBalancePaise (12000) -> 409
    await deliveryApi(admin.accessToken)
      .post('/admin/delivery/withdrawals')
      .send({ partnerId: partner1Id, amountPaise: 20000 })
      .expect(409);

    // Create withdrawal 1 (6000) -> wallet drops to 6000
    const w1 = await deliveryApi(admin.accessToken)
      .post('/admin/delivery/withdrawals')
      .send({ partnerId: partner1Id, amountPaise: 6000, bankLast4: '4321', note: 'Weekly payout' })
      .expect(201);
    withdrawalPaidId = w1.body._id;
    expect(w1.body.status).toBe('pending');

    // Create withdrawal 2 (5000) -> wallet drops to 1000
    const w2 = await deliveryApi(admin.accessToken)
      .post('/admin/delivery/withdrawals')
      .send({ partnerId: partner1Id, amountPaise: 5000, bankLast4: '4321' })
      .expect(201);
    withdrawalRejectId = w2.body._id;

    let p1 = await deliveryApi(admin.accessToken).get(`/admin/delivery/partners/${partner1Id}`).expect(200);
    expect(p1.body.walletBalancePaise).toBe(1000);

    // Approve then mark_paid (requires UTR)
    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/withdrawals/${withdrawalPaidId}/decision`)
      .send({ action: 'approve', note: 'Checked' })
      .expect(200);

    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/withdrawals/${withdrawalPaidId}/decision`)
      .send({ action: 'mark_paid' })
      .expect(400);

    const paid = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/withdrawals/${withdrawalPaidId}/decision`)
      .send({ action: 'mark_paid', utr: 'UTR99887766', note: 'NEFT sent' })
      .expect(200);
    expect(paid.body).toMatchObject({ status: 'paid', utr: 'UTR99887766' });

    // Reject withdrawal 2 -> refunds 5000 back to walletBalancePaise (1000 + 5000 = 6000)
    const rejected = await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/withdrawals/${withdrawalRejectId}/decision`)
      .send({ action: 'reject', note: 'Invalid bank details' })
      .expect(200);
    expect(rejected.body.status).toBe('rejected');

    p1 = await deliveryApi(admin.accessToken).get(`/admin/delivery/partners/${partner1Id}`).expect(200);
    expect(p1.body.walletBalancePaise).toBe(6000);

    // Cannot decide an already rejected withdrawal -> 409
    await deliveryApi(admin.accessToken)
      .post(`/admin/delivery/withdrawals/${withdrawalRejectId}/decision`)
      .send({ action: 'approve' })
      .expect(409);

    const withdrawals = await deliveryApi(admin.accessToken)
      .get(`/admin/delivery/withdrawals?partnerId=${partner1Id}`)
      .expect(200);
    expect(withdrawals.body.total).toBe(2);
  });
});

describe('permissions, tenant isolation & audit trail', () => {
  it('enforces role permissions (customer blocked, staff read-only)', async () => {
    // Unauthenticated -> 401
    await deliveryApi().get('/admin/delivery/partners').expect(401);

    // Customer -> 403
    await deliveryApi(customer.accessToken).get('/admin/delivery/partners').expect(403);
    await deliveryApi(customer.accessToken).get('/admin/delivery/fees').expect(403);

    // STAFF has ORDERS_READ, can read operational lists & earnings
    await deliveryApi(staff.accessToken).get('/admin/delivery/partners').expect(200);
    await deliveryApi(staff.accessToken).get('/admin/delivery/dispatch').expect(200);
    await deliveryApi(staff.accessToken).get('/admin/delivery/earnings').expect(200);
    await deliveryApi(staff.accessToken).get('/admin/delivery/wallet-ledger').expect(200);
    await deliveryApi(staff.accessToken).get('/admin/delivery/withdrawals').expect(200);

    // STAFF lacks ORDERS_MANAGE and FINANCE_MANAGE -> 403
    await deliveryApi(staff.accessToken)
      .post('/admin/delivery/partners')
      .send({ name: 'Staff Attempt', phone: '9876543299' })
      .expect(403);
    await deliveryApi(staff.accessToken)
      .post(`/admin/delivery/partners/${partner1Id}/review`)
      .send({ action: 'suspend', note: 'Nope' })
      .expect(403);
    await deliveryApi(staff.accessToken)
      .post('/admin/delivery/dispatch')
      .send({ pickupAddress: 'A', dropAddress: 'B' })
      .expect(403);
    await deliveryApi(staff.accessToken)
      .post(`/admin/delivery/dispatch/${assignment1Id}/assign`)
      .send({ partnerId: partner1Id })
      .expect(403);
    await deliveryApi(staff.accessToken).get('/admin/delivery/fees').expect(403);
    await deliveryApi(staff.accessToken).get('/admin/delivery/cash-controls').expect(403);
    await deliveryApi(staff.accessToken)
      .post('/admin/delivery/wallet-ledger/adjust')
      .send({ partnerId: partner1Id, type: 'adjustment', amountPaise: 100, note: 'Nope' })
      .expect(403);
    await deliveryApi(staff.accessToken)
      .post(`/admin/delivery/withdrawals/${withdrawalPaidId}/decision`)
      .send({ action: 'approve' })
      .expect(403);
  });

  it('isolates data across tenants', async () => {
    const { hashPassword } = await import('../src/modules/auth/auth.service.js');
    const { User } = await import('../src/modules/users/user.model.js');
    const { signAccessToken } = await import('../src/common/auth.js');
    const storeBUser = await tenantRun(
      async () =>
        User.create({
          email: `admin-b-${Date.now()}@nurvia.test`,
          name: 'Admin B',
          roles: [ROLES.ADMIN],
          passwordHash: await hashPassword('correct horse battery staple'),
        }),
      'store-b',
    );
    const storeBToken = signAccessToken(storeBUser);

    const listB = await deliveryApi(storeBToken, 'store-b').get('/admin/delivery/partners').expect(200);
    expect(listB.body.total).toBe(0);

    await deliveryApi(storeBToken, 'store-b').get(`/admin/delivery/partners/${partner1Id}`).expect(404);
    await deliveryApi(storeBToken, 'store-b')
      .post(`/admin/delivery/dispatch/${assignment1Id}/assign`)
      .send({ partnerId: partner1Id })
      .expect(404);

    // Same phone can exist in store-b independently
    await deliveryApi(null, 'store-b')
      .post('/delivery/partners/apply')
      .send({ name: 'Store B Rider', phone: '+919876543210', city: 'Pune' })
      .expect(201);
  });

  it('records audit entries for every admin write action', async () => {
    const actions = await auditActions();
    expect(actions).toContain('delivery_partner.create');
    expect(actions).toContain('delivery_partner.review');
    expect(actions).toContain('delivery_settings.fees');
    expect(actions).toContain('delivery_settings.cash_controls');
    expect(actions).toContain('delivery_dispatch.create');
    expect(actions).toContain('delivery_dispatch.assign');
    expect(actions).toContain('delivery_dispatch.status');
    expect(actions).toContain('delivery_dispatch.resolve');
    expect(actions).toContain('delivery_wallet.adjust');
    expect(actions).toContain('delivery_withdrawal.create');
    expect(actions).toContain('delivery_withdrawal.decision');
  });
});
