import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLES } from '../src/common/roles.js';
import { Category } from '../src/modules/categories/category.model.js';
import { City } from '../src/modules/platform/platform.model.js';
import { Product } from '../src/modules/shop/shop.model.js';
import { Pet } from '../src/modules/pets/pet.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Vendor } from '../src/modules/vendors/vendor.model.js';
import { app, createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from '../tests/helpers.js';

let admin;
let staff;
let customer;
let seller;
let productA;
let productB;
let petId;

beforeAll(async () => {
  await startDb();
  admin = await createAdmin(ROLES.ADMIN);
  staff = await createAdmin(ROLES.STAFF);
  customer = await signUpByPhone('Parity Parent');

  const petRes = await customer.http
    .post('/pets')
    .send({ name: 'Milo', species: 'dog', breed: 'Indie' })
    .expect(201);
  petId = petRes.body._id;

  await tenantRun(async () => {
    await City.create({
      slug: 'bengaluru',
      name: 'Bengaluru',
      region: 'Karnataka',
      center: { type: 'Point', coordinates: [77.5946, 12.9716] },
      status: 'active',
    });

    const prodCat = await Category.create({ kind: 'product', name: 'Nutrition', slug: 'nutrition' });
    const owner = await User.create({ phone: '+919911000001', name: 'Parity Seller', roles: [ROLES.SELLER] });
    seller = await Vendor.create({
      owner: owner._id,
      businessName: 'Healthy Paws Mart',
      address: { line1: '100 Ft Road', city: 'Bengaluru' },
      location: { type: 'Point', coordinates: [77.6408, 12.9784] },
      status: 'active',
      seller: { status: 'approved' },
    });

    productA = await Product.create({
      seller: seller._id,
      category: prodCat._id,
      name: 'Fresh Chicken Kibble',
      slug: 'fresh-chicken-kibble',
      brand: 'NurviaCare',
      approvalStatus: 'pending',
      variants: [
        { sku: 'FCK-1', label: '1 kg', mrpPaise: 50_000, pricePaise: 40_000, stock: 10 },
        { sku: 'FCK-3', label: '3 kg', mrpPaise: 120_000, pricePaise: 100_000, stock: 5 },
      ],
    });

    productB = await Product.create({
      seller: seller._id,
      category: prodCat._id,
      name: 'Salmon Coat Oil',
      slug: 'salmon-coat-oil',
      brand: 'NurviaCare',
      approvalStatus: 'pending',
      variants: [{ sku: 'SCO-250', label: '250 ml', mrpPaise: 70_000, pricePaise: 60_000, stock: 8 }],
    });
  });
});

afterAll(stopDb);

describe('Zones 6-vertical services & test-coverage', () => {
  it('supports all 4 core services + 6 verticals and evaluates radius/polygon coverage', async () => {
    await customer.http.post('/admin/zones/test-coverage').send({ lat: 12.9784, lng: 77.6408 }).expect(403);
    await staff.http.post('/admin/zones/test-coverage').send({ lat: 12.9784, lng: 77.6408 }).expect(403);

    const radiusRes = await admin.http
      .post('/admin/zones')
      .send({
        name: 'Indiranagar Full Verticals',
        citySlug: 'bengaluru',
        kind: 'radius',
        center: { lat: 12.9784, lng: 77.6408 },
        radiusKm: 5,
        services: ['booking', 'marketplace', 'delivery', 'sos', 'vet', 'grooming', 'walking', 'training', 'boarding', 'daycare'],
        surgeMultiplier: 1.1,
        priority: 10,
      })
      .expect(201);
    expect(radiusRes.body.services).toHaveLength(10);

    const polyRes = await admin.http
      .post('/admin/zones')
      .send({
        name: 'Indiranagar Core Priority Polygon',
        citySlug: 'bengaluru',
        kind: 'polygon',
        polygon: [
          [77.63, 12.97],
          [77.65, 12.97],
          [77.65, 12.99],
          [77.63, 12.99],
        ],
        services: ['vet', 'grooming'],
        surgeMultiplier: 1.25,
        priority: 50,
      })
      .expect(201);

    const insideVet = await admin.http
      .post('/admin/zones/test-coverage')
      .send({ lat: 12.9784, lng: 77.6408, service: 'vet', citySlug: 'bengaluru' })
      .expect(200);
    expect(insideVet.body.covered).toBe(true);
    expect(insideVet.body.zones).toHaveLength(2);
    expect(insideVet.body.winner._id).toBe(polyRes.body._id);
    expect(insideVet.body.winner.surgeMultiplier).toBe(1.25);
    expect(insideVet.body.byService.daycare.covered).toBe(true);
    expect(insideVet.body.byService.vet.zoneId).toBe(polyRes.body._id);

    const outside = await admin.http
      .post('/admin/zones/test-coverage')
      .send({ lat: 19.076, lng: 72.8777, service: 'vet' })
      .expect(200);
    expect(outside.body.covered).toBe(false);
    expect(outside.body.zones).toHaveLength(0);
    expect(outside.body.winner).toBeNull();
    expect(outside.body.byService.vet.covered).toBe(false);
  });
});

describe('AI Knowledge governance fields', () => {
  it('stores and updates petTopic, sourceUrl, reviewerRef, nextReviewAt, and reviewedSummary', async () => {
    const created = await staff.http
      .post('/admin/ai/knowledge')
      .send({
        slug: 'monsoon-tick-prevention',
        title: 'Monsoon Tick & Flea Prevention',
        category: 'preventive',
        species: 'dog',
        summary: 'Monthly preventive guidance for dogs during monsoon.',
        content: 'Check ears, paws, and neck folds after every rainy walk and keep monthly ectoparasite prophylaxis active.',
        tags: ['ticks', 'monsoon'],
        petTopic: 'Parasite Control',
        sourceUrl: 'https://wsava.org/guidelines/parasite-control',
        reviewerRef: 'Dr. Meenakshi (KVC-4412)',
        nextReviewAt: '2027-06-01T10:00:00.000Z',
        reviewedSummary: 'Verified against WSAVA 2026 preventive guidelines.',
        status: 'approved',
      })
      .expect(201);

    expect(created.body).toMatchObject({
      petTopic: 'Parasite Control',
      sourceUrl: 'https://wsava.org/guidelines/parasite-control',
      reviewerRef: 'Dr. Meenakshi (KVC-4412)',
      reviewedSummary: 'Verified against WSAVA 2026 preventive guidelines.',
      status: 'approved',
    });
    expect(created.body.nextReviewAt).toBeTruthy();

    const patched = await staff.http
      .patch(`/admin/ai/knowledge/${created.body._id}`)
      .send({
        petTopic: 'Seasonal Parasite Control',
        status: 'draft',
      })
      .expect(200);
    expect(patched.body.petTopic).toBe('Seasonal Parasite Control');
    expect(patched.body.status).toBe('draft');

    const search = await staff.http.get('/admin/ai/knowledge?q=Seasonal').expect(200);
    expect(search.body.items.some((a) => a._id === created.body._id)).toBe(true);
  });
});

describe('Shop Admin Approvals & Bulk Price', () => {
  it('lists approvals, approves/rejects products, and bulk adjusts prices', async () => {
    await customer.http.get('/admin/shop/approvals').expect(403);
    await staff.http.post(`/admin/shop/products/${productA._id}/approve`).send({}).expect(403);

    const listRes = await staff.http.get('/admin/shop/approvals?approvalStatus=pending').expect(200);
    expect(listRes.body.counts.pending).toBe(2);

    const approved = await admin.http
      .post(`/admin/shop/products/${productA._id}/approve`)
      .send({ reason: 'Ingredients and GST verified' })
      .expect(200);
    expect(approved.body.approvalStatus).toBe('approved');

    const rejected = await admin.http
      .post(`/admin/shop/products/${productB._id}/reject`)
      .send({ reason: 'Missing batch label photo' })
      .expect(200);
    expect(rejected.body.approvalStatus).toBe('rejected');
    expect(rejected.body.approvalReason).toBe('Missing batch label photo');

    const bulkItems = await admin.http
      .post('/admin/shop/bulk-price')
      .send({
        items: [{ productId: String(productA._id), sku: 'FCK-1', pricePaise: 42_000 }],
        reason: 'Supplier revision',
      })
      .expect(200);
    expect(bulkItems.body.updatedVariants).toBe(1);
    expect(bulkItems.body.items[0].pricePaise).toBe(42_000);

    const bulkPct = await admin.http
      .post('/admin/shop/bulk-price')
      .send({
        productIds: [String(productB._id)],
        mode: 'percent',
        direction: 'decrease',
        value: 10,
        reason: 'Promo markdown',
      })
      .expect(200);
    expect(bulkPct.body.updatedVariants).toBe(1);
    expect(bulkPct.body.items[0].pricePaise).toBe(54_000);
  });
});

describe('Admin Parity /admin/parity/* endpoints', () => {
  it('enforces auth and exercises all Master, User App, Services, Market, and SaaS parity endpoints', async () => {
    await customer.http.get('/admin/parity/scope-register').expect(403);
    await staff.http.put('/admin/parity/business-rules').send({ freeCancellationHours: 12 }).expect(403);

    const scopeRes = await staff.http.get('/admin/parity/scope-register?q=coverage').expect(200);
    expect(scopeRes.body.items.length).toBeGreaterThan(0);

    const coverageRes = await staff.http.get('/admin/parity/coverage').expect(200);
    expect(coverageRes.body.readinessPct).toBe(100);
    expect(coverageRes.body.modules.length).toBeGreaterThan(5);

    for (const [settingPath, updateBody] of [
      ['business-rules', { freeCancellationHours: 12, maxCartItemQty: 8 }],
      ['landing-content', { heroTitle: 'Updated Nurvia Hero' }],
      ['whatsapp-settings', { enabled: true, defaultLanguage: 'hi' }],
      ['emergency-help', { helplineNumber: '+91-80-1111-2222' }],
      ['delivery-instructions', { maxWaitMinutesAtDoor: 15 }],
    ]) {
      const initial = await admin.http.get(`/admin/parity/${settingPath}`).expect(200);
      expect(initial.body.key).toBe(settingPath);
      const updated = await admin.http.put(`/admin/parity/${settingPath}`).send(updateBody).expect(200);
      expect(updated.body).toMatchObject(updateBody);
    }

    const collectionEndpoints = [
      ['service-builder', { title: 'Video Vet Module', vertical: 'vet' }],
      ['vendor-apps', { title: 'CareVet Partner App', vendorId: String(seller._id) }],
      ['deletion-requests', { title: 'DPDP Erasure #1', userId: String(customer.user._id), status: 'pending' }],
      ['foster-cases', { title: 'Foster Pup Bruno', citySlug: 'bengaluru', status: 'open' }],
      ['service-calendar', { title: 'Walk-in Grooming Slot', vendorId: String(seller._id), scheduledAt: '2026-12-20T10:00:00.000Z' }],
      ['service-catalog', { title: 'Dental Scaling Package', amountPaise: 150_000 }],
      ['availability', { title: 'Sunday Morning Hours', vendorId: String(seller._id) }],
      ['packages', { title: '5-Walk Bundle', amountPaise: 250_000, quantity: 5 }],
      ['service-invoices', { title: 'INV-SRV-001', amountPaise: 60_000, status: 'paid' }],
      ['followups', { title: '7-day post-op check', petId }],
      ['inventory-sync', { title: 'Nightly Stock Sync', status: 'completed', quantity: 25 }],
      ['addons', { title: 'Medicated Oat Bath', amountPaise: 35_000 }],
      ['seller-offers', { title: 'Buy 2 Get 10% Off', vendorId: String(seller._id) }],
      ['seller-reviews', { title: 'Verified Store Review', vendorId: String(seller._id) }],
      ['offline-payments', { title: 'UPI Ref UTR889900', amountPaise: 85_000, status: 'verified' }],
      ['store-pos', { title: 'Counter Bill #101', amountPaise: 45_000, quantity: 2 }],
      ['stock-batches', { title: 'Batch KIB-2026-12', quantity: 40, expiresAt: '2027-12-01T00:00:00.000Z' }],
      ['store-suppliers', { title: 'Deccan Pet Distributors', status: 'active' }],
      ['storefronts', { title: 'Paw & Co White-Label', citySlug: 'bengaluru' }],
    ];

    for (const [ep, body] of collectionEndpoints) {
      const created = await admin.http.post(`/admin/parity/${ep}`).send(body).expect(201);
      expect(created.body.title).toBe(body.title);
      const list = await admin.http.get(`/admin/parity/${ep}`).expect(200);
      expect(list.body.items.some((i) => i._id === created.body._id)).toBe(true);
    }

    for (const vertical of ['grooming', 'vet', 'walking', 'training', 'boarding']) {
      const created = await admin.http
        .post(`/admin/parity/vertical-records/${vertical}`)
        .send({ title: `${vertical} checklist`, petId, status: 'completed' })
        .expect(201);
      expect(created.body.vertical).toBe(vertical);
      const list = await admin.http.get(`/admin/parity/vertical-records/${vertical}`).expect(200);
      expect(list.body.vertical).toBe(vertical);
      expect(list.body.items.some((i) => i._id === created.body._id)).toBe(true);
    }

    const remCreated = await admin.http
      .post('/admin/parity/reminders')
      .send({ petId, kind: 'vaccination', title: 'DHPPi Booster', dueAt: '2027-01-15T09:00:00.000Z' })
      .expect(201);
    expect(remCreated.body.title).toBe('DHPPi Booster');

    const [notifLog, userAnalytics, healthRecords, reminders, liveStatus, customerReport, crm] = await Promise.all([
      staff.http.get('/admin/parity/notification-log').expect(200),
      staff.http.get('/admin/parity/user-analytics').expect(200),
      staff.http.get('/admin/parity/health-records').expect(200),
      staff.http.get('/admin/parity/reminders').expect(200),
      staff.http.get('/admin/parity/live-status').expect(200),
      staff.http.get('/admin/parity/customer-report').expect(200),
      staff.http.get('/admin/parity/crm').expect(200),
    ]);

    expect(notifLog.body.items).toBeInstanceOf(Array);
    expect(userAnalytics.body.summary.totalUsers).toBeGreaterThanOrEqual(1);
    expect(healthRecords.body.items).toBeInstanceOf(Array);
    expect(reminders.body.items.length).toBeGreaterThanOrEqual(1);
    expect(liveStatus.body.queues).toBeTruthy();
    expect(customerReport.body.productRatings).toBeTruthy();
    expect(crm.body.items.length).toBeGreaterThanOrEqual(1);

    // Tenant isolation check: store-b sees 0 nurvia parity items
    const storeBAdmin = await tenantRun(
      () => User.create({ email: 'sb-parity@nurvia.test', name: 'SB Admin', roles: [ROLES.ADMIN], passwordHash: 'x' }),
      'store-b',
    );
    const sbLogin = await tenantRun(async () => {
      const { signAccessToken } = await import('../src/common/auth.js');
      return signAccessToken(storeBAdmin);
    }, 'store-b');
    const sbOffers = await request(app)
      .get('/api/v1/admin/parity/seller-offers')
      .set('Authorization', `Bearer ${sbLogin}`)
      .set('X-Tenant', 'store-b')
      .expect(200);
    expect(sbOffers.body.total).toBe(0);

    // OpenAPI spec builds cleanly with all new routes
    const spec = await request(app).get('/api-docs.json').expect(200);
    expect(spec.body.paths['/api/v1/admin/zones/test-coverage']).toBeTruthy();
    expect(spec.body.paths['/api/v1/admin/shop/approvals']).toBeTruthy();
    expect(spec.body.paths['/api/v1/admin/parity/scope-register']).toBeTruthy();
  });
});
