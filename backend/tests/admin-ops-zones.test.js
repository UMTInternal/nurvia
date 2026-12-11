import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticate, requireAdminPanel, signAccessToken } from '../src/common/auth.js';
import { errorHandler, notFoundHandler } from '../src/common/error-handler.js';
import { ROLES } from '../src/common/roles.js';
import { AuditLog } from '../src/modules/audit/audit.model.js';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { Category } from '../src/modules/categories/category.model.js';
import { VendorStaff } from '../src/modules/operations/operations.model.js';
import { Pet } from '../src/modules/pets/pet.model.js';
import { City } from '../src/modules/platform/platform.model.js';
import { adminZonesRouter, publicZonesRouter } from '../src/modules/platform/zones.routes.js';
import { adminOpsOversightRouter } from '../src/modules/admin/ops-oversight.routes.js';
import { ReturnRequest } from '../src/modules/shop/aftercare.model.js';
import { Product, ShopOrder, StockMovement } from '../src/modules/shop/shop.model.js';
import { resolveTenant } from '../src/modules/tenants/resolve-tenant.js';
import { User } from '../src/modules/users/user.model.js';
import { Service, Vendor } from '../src/modules/vendors/vendor.model.js';
import { createAdmin, seedCategories, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

const testApp = express();
testApp.use(express.json());
const apiV1 = express.Router();
apiV1.use(resolveTenant);
apiV1.use('/config', publicZonesRouter);
apiV1.use('/admin', authenticate, requireAdminPanel, adminZonesRouter, adminOpsOversightRouter);
testApp.use('/api/v1', apiV1);
testApp.use(notFoundHandler);
testApp.use(errorHandler);

function reqAs(token, tenant) {
  const wrap = (method) => (path) => {
    let r = request(testApp)[method](`/api/v1${path}`);
    if (token) r = r.set('Authorization', `Bearer ${token}`);
    if (tenant) r = r.set('X-Tenant', tenant);
    return r;
  };
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') };
}

let admin;
let staff;
let customer;
let cats;
let cityBlr;
let vetVendor;
let groomVendor;
let sellerB;
let staffVet1;
let staffGroom1;
let staffInactive;
let productA;
let productB;
let storeBVendor;

beforeAll(async () => {
  await startDb();
  admin = await createAdmin(ROLES.ADMIN);
  staff = await createAdmin(ROLES.STAFF);
  customer = await signUpByPhone('Pet Parent');
  cats = await seedCategories();

  await tenantRun(async () => {
    const groomingCat = await Category.create({ kind: 'vendor', name: 'Grooming Studio', slug: 'grooming' });
    const boardingCat = await Category.create({ kind: 'vendor', name: 'Boarding Kennel', slug: 'boarding' });
    const prodCat = await Category.create({ kind: 'product', name: 'Pet Food', slug: 'pet-food' });

    cityBlr = await City.create({
      slug: 'bengaluru',
      name: 'Bengaluru',
      region: 'Karnataka',
      center: { type: 'Point', coordinates: [77.5946, 12.9716] },
      status: 'active',
    });

    const owner1 = await User.create({ phone: '+919900000001', name: 'Dr. Rao', roles: [ROLES.VENDOR] });
    const owner2 = await User.create({ phone: '+919900000002', name: 'Maya Groom', roles: [ROLES.VENDOR] });
    const owner3 = await User.create({ phone: '+919900000003', name: 'Paws Store', roles: [ROLES.SELLER] });

    vetVendor = await Vendor.create({
      owner: owner1._id,
      businessName: 'CareVet Indiranagar',
      categories: [cats.vet._id],
      address: { line1: '100 Ft Rd', city: 'Bengaluru' },
      location: { type: 'Point', coordinates: [77.6408, 12.9784] },
      status: 'active',
      seller: { status: 'approved' },
    });

    groomVendor = await Vendor.create({
      owner: owner2._id,
      businessName: 'Fluffy Groomers',
      categories: [groomingCat._id],
      address: { line1: 'Koramangala 4th Block', city: 'Bengaluru' },
      location: { type: 'Point', coordinates: [77.6271, 12.9352] },
      status: 'active',
    });

    sellerB = await Vendor.create({
      owner: owner3._id,
      businessName: 'Bark & Co Mart',
      categories: [boardingCat._id],
      address: { line1: 'HSR Layout', city: 'Bengaluru' },
      location: { type: 'Point', coordinates: [77.6387, 12.9116] },
      status: 'pending',
      seller: { status: 'approved' },
    });

    const uStaff1 = await User.create({ phone: '+919900000011', name: 'Dr. Kiran', roles: [ROLES.VENDOR_STAFF] });
    const uStaff2 = await User.create({ phone: '+919900000012', name: 'Aarti Stylist', roles: [ROLES.VENDOR_STAFF] });
    const uStaff3 = await User.create({ phone: '+919900000013', name: 'Old Staff', roles: [ROLES.VENDOR_STAFF] });

    staffVet1 = await VendorStaff.create({
      vendor: vetVendor._id,
      user: uStaff1._id,
      name: 'Dr. Kiran',
      phone: '+919900000011',
      email: 'kiran@carevet.in',
      role: 'vet',
      title: 'Senior Vet',
      active: true,
    });

    staffGroom1 = await VendorStaff.create({
      vendor: groomVendor._id,
      user: uStaff2._id,
      name: 'Aarti Stylist',
      phone: '+919900000012',
      role: 'groomer',
      title: 'Lead Groomer',
      active: true,
    });

    staffInactive = await VendorStaff.create({
      vendor: vetVendor._id,
      user: uStaff3._id,
      name: 'Retired Assistant',
      phone: '+919900000013',
      role: 'other',
      active: false,
    });

    const vetService = await Service.create({
      vendor: vetVendor._id,
      category: cats.vet._id,
      name: 'General Consultation',
      pricePaise: 60_000,
      durationMin: 30,
    });

    const groomService = await Service.create({
      vendor: groomVendor._id,
      category: cats.grooming._id,
      name: 'Full Bath & Trim',
      pricePaise: 120_000,
      durationMin: 60,
    });

    const pet = await Pet.create({ owner: customer.user._id, name: 'Bruno', species: 'dog', breed: 'Labrador' });

    const baseTime = new Date('2026-11-10T10:00:00Z');
    await Booking.create([
      {
        code: 'BK-V1',
        user: customer.user._id,
        pet: pet._id,
        vendor: vetVendor._id,
        vendorOwner: owner1._id,
        service: vetService._id,
        serviceSnapshot: { name: vetService.name, pricePaise: 60_000, durationMin: 30, mode: 'at_store' },
        scheduledAt: new Date(baseTime.getTime()),
        endsAt: new Date(baseTime.getTime() + 30 * 60_000),
        status: 'completed',
        assignedStaff: staffVet1._id,
        payment: { status: 'paid', amountPaise: 60_000 },
      },
      {
        code: 'BK-V2',
        user: customer.user._id,
        pet: pet._id,
        vendor: vetVendor._id,
        vendorOwner: owner1._id,
        service: vetService._id,
        serviceSnapshot: { name: vetService.name, pricePaise: 60_000, durationMin: 30, mode: 'at_store' },
        scheduledAt: new Date(baseTime.getTime() + 86_400_000),
        endsAt: new Date(baseTime.getTime() + 86_400_000 + 30 * 60_000),
        status: 'cancelled',
        assignedStaff: staffVet1._id,
      },
      {
        code: 'BK-V3',
        user: customer.user._id,
        pet: pet._id,
        vendor: vetVendor._id,
        vendorOwner: owner1._id,
        service: vetService._id,
        serviceSnapshot: { name: vetService.name, pricePaise: 60_000, durationMin: 30, mode: 'at_store' },
        scheduledAt: new Date(baseTime.getTime() + 2 * 86_400_000),
        endsAt: new Date(baseTime.getTime() + 2 * 86_400_000 + 30 * 60_000),
        status: 'no_show',
        assignedStaff: staffVet1._id,
      },
      {
        code: 'BK-G1',
        user: customer.user._id,
        pet: pet._id,
        vendor: groomVendor._id,
        vendorOwner: owner2._id,
        service: groomService._id,
        serviceSnapshot: { name: groomService.name, pricePaise: 120_000, durationMin: 60, mode: 'at_store' },
        scheduledAt: new Date(baseTime.getTime() + 3 * 86_400_000),
        endsAt: new Date(baseTime.getTime() + 3 * 86_400_000 + 60 * 60_000),
        status: 'completed',
        assignedStaff: staffGroom1._id,
        payment: { status: 'paid', amountPaise: 120_000 },
      },
    ]);

    productA = await Product.create({
      seller: vetVendor._id,
      name: 'Vet Joint Chews',
      slug: 'vet-joint-chews',
      brand: 'VetPro',
      category: prodCat._id,
      variants: [
        { sku: 'VJC-30', label: '30 Tabs', mrpPaise: 50_000, pricePaise: 45_000, stock: 3, lowStockAt: 5 },
        { sku: 'VJC-60', label: '60 Tabs', mrpPaise: 90_000, pricePaise: 80_000, stock: 0, lowStockAt: 5 },
      ],
    });

    productB = await Product.create({
      seller: sellerB._id,
      name: 'Organic Kibble',
      slug: 'organic-kibble',
      brand: 'BarkCo',
      category: prodCat._id,
      variants: [{ sku: 'OK-3KG', label: '3 kg', mrpPaise: 150_000, pricePaise: 120_000, stock: 20, lowStockAt: 5 }],
    });

    await StockMovement.create([
      { seller: vetVendor._id, product: productA._id, sku: 'VJC-30', delta: 10, stockAfter: 10, reason: 'received', by: owner1._id },
      { seller: vetVendor._id, product: productA._id, sku: 'VJC-30', delta: -7, stockAfter: 3, reason: 'order', ref: 'ORD-1' },
      { seller: sellerB._id, product: productB._id, sku: 'OK-3KG', delta: 20, stockAfter: 20, reason: 'received', by: owner3._id },
    ]);

    const order1 = await ShopOrder.create({
      code: 'ORD-1001',
      user: customer.user._id,
      items: [
        { product: productA._id, seller: vetVendor._id, sku: 'VJC-30', name: 'Vet Joint Chews', pricePaise: 45_000, qty: 2 },
        { product: productB._id, seller: sellerB._id, sku: 'OK-3KG', name: 'Organic Kibble', pricePaise: 120_000, qty: 1 },
      ],
      fulfilments: [
        { seller: vetVendor._id, method: 'delivery', status: 'delivered' },
        { seller: sellerB._id, method: 'delivery', status: 'placed' },
      ],
      address: { name: 'Pet Parent', phone: '+919810000000', line1: 'MG Road', city: 'Bengaluru', pincode: '560001' },
      pricing: { subtotalPaise: 210_000, totalPaise: 210_000 },
      paymentMethod: 'online',
      status: 'placed',
      payment: { status: 'paid', amountPaise: 210_000 },
    });

    await ShopOrder.create({
      code: 'ORD-1002',
      user: customer.user._id,
      items: [{ product: productB._id, seller: sellerB._id, sku: 'OK-3KG', name: 'Organic Kibble', pricePaise: 120_000, qty: 1, cancelled: true }],
      fulfilments: [{ seller: sellerB._id, method: 'delivery', status: 'cancelled' }],
      address: { name: 'Pet Parent', phone: '+919810000000', line1: 'MG Road', city: 'Bengaluru', pincode: '560001' },
      pricing: { subtotalPaise: 120_000, totalPaise: 120_000 },
      paymentMethod: 'cod',
      status: 'cancelled',
    });

    await ReturnRequest.create({
      code: 'RET-1001',
      order: order1._id,
      orderCode: order1.code,
      user: customer.user._id,
      seller: vetVendor._id,
      items: [{ product: productA._id, sku: 'VJC-30', name: 'Vet Joint Chews', qty: 1, pricePaise: 45_000 }],
      reason: 'damaged',
      status: 'approved',
    });
  });

  // Seed separate tenant data in store-b to test tenant isolation.
  await tenantRun(async () => {
    const sbOwner = await User.create({ phone: '+919900000099', name: 'StoreB Owner', roles: [ROLES.VENDOR] });
    const sbCat = await Category.create({ kind: 'vendor', name: 'Vet Store B', slug: 'vet-b' });
    storeBVendor = await Vendor.create({
      owner: sbOwner._id,
      businessName: 'StoreB Vet Clinic',
      categories: [sbCat._id],
      address: { line1: 'Bandra', city: 'Mumbai' },
      location: { type: 'Point', coordinates: [72.8347, 19.0596] },
      status: 'active',
    });
    const sbStaffUser = await User.create({ phone: '+919900000098', name: 'StoreB Doc', roles: [ROLES.VENDOR_STAFF] });
    await VendorStaff.create({
      vendor: storeBVendor._id,
      user: sbStaffUser._id,
      name: 'StoreB Doc',
      phone: '+919900000098',
      role: 'vet',
      active: true,
    });
  }, 'store-b');
});

afterAll(stopDb);

describe('geo zones & discovery rules (ADM-017)', () => {
  let radiusZoneId;
  let polyZoneId;

  it('enforces auth and PLATFORM_CONFIGURE permission', async () => {
    await reqAs().get('/admin/zones').expect(401);
    await reqAs(customer.accessToken).get('/admin/zones').expect(403);
    await reqAs(staff.accessToken).get('/admin/zones').expect(403);
    await reqAs(staff.accessToken).put('/admin/discovery-rules').send({ defaultRadiusKm: 20 }).expect(403);
  });

  it('validates and performs CRUD on radius & polygon zones', async () => {
    const adminHttp = reqAs(admin.accessToken);

    // Invalid radius without center/radiusKm
    await adminHttp.post('/admin/zones').send({ name: 'Bad Radius', kind: 'radius', citySlug: 'bengaluru' }).expect(400);
    // Invalid polygon (< 3 points)
    await adminHttp
      .post('/admin/zones')
      .send({ name: 'Bad Poly', kind: 'polygon', polygon: [[77.5, 12.9], [77.6, 12.9]] })
      .expect(400);

    const rRes = await adminHttp
      .post('/admin/zones')
      .send({
        city: String(cityBlr._id),
        name: 'Indiranagar Radius',
        kind: 'radius',
        center: { lat: 12.9784, lng: 77.6408 },
        radiusKm: 8,
        services: ['booking', 'delivery'],
        surgeMultiplier: 1.25,
        priority: 10,
      })
      .expect(201);
    radiusZoneId = rRes.body._id;
    expect(rRes.body.citySlug).toBe('bengaluru');
    expect(rRes.body.surgeMultiplier).toBe(1.25);

    const pRes = await adminHttp
      .post('/admin/zones')
      .send({
        citySlug: 'mumbai',
        name: 'Bandra Polygon',
        kind: 'polygon',
        polygon: [[72.82, 19.05], [72.84, 19.05], [72.84, 19.07], [72.82, 19.07]],
        services: ['sos', 'marketplace'],
        active: false,
      })
      .expect(201);
    polyZoneId = pRes.body._id;

    const listAll = await adminHttp.get('/admin/zones?citySlug=bengaluru&service=booking').expect(200);
    expect(listAll.body.total).toBe(1);
    expect(listAll.body.items[0]._id).toBe(radiusZoneId);

    const updated = await adminHttp.patch(`/admin/zones/${radiusZoneId}`).send({ surgeMultiplier: 1.5, priority: 20 }).expect(200);
    expect(updated.body.surgeMultiplier).toBe(1.5);
    expect(updated.body.priority).toBe(20);

    // Public zones only include active zones
    const pubAll = await reqAs().get('/config/zones').expect(200);
    expect(pubAll.body.items).toHaveLength(1);
    expect(pubAll.body.items[0].name).toBe('Indiranagar Radius');

    const pubMumbai = await reqAs().get('/config/zones?citySlug=mumbai').expect(200);
    expect(pubMumbai.body.items).toHaveLength(0);
  });

  it('assigns vendors to a zone and rejects cross-tenant or unknown vendors', async () => {
    const adminHttp = reqAs(admin.accessToken);
    await adminHttp
      .put(`/admin/zones/${radiusZoneId}/vendors`)
      .send({ vendorIds: [String(storeBVendor._id)] })
      .expect(400);

    const assigned = await adminHttp
      .put(`/admin/zones/${radiusZoneId}/vendors`)
      .send({ vendorIds: [String(vetVendor._id), String(groomVendor._id), String(vetVendor._id)] })
      .expect(200);
    expect(assigned.body.assignedVendors).toHaveLength(2);

    const assignments = await adminHttp.get(`/admin/zone-assignments?vendorId=${vetVendor._id}`).expect(200);
    expect(assignments.body.total).toBe(1);
    expect(assignments.body.items[0].assignedVendors[0].businessName).toBeDefined();

    await adminHttp.delete(`/admin/zones/${polyZoneId}`).expect(204);
    await adminHttp.patch(`/admin/zones/${polyZoneId}`).send({ name: 'Gone' }).expect(404);
  });

  it('reads defaults, updates discovery rules, and exposes public read + audit trail', async () => {
    const adminHttp = reqAs(admin.accessToken);
    const initial = await adminHttp.get('/admin/discovery-rules').expect(200);
    expect(initial.body.defaultRadiusKm).toBe(15);

    await adminHttp.put('/admin/discovery-rules').send({ defaultRadiusKm: 80, maxRadiusKm: 50 }).expect(400);

    const updated = await adminHttp
      .put('/admin/discovery-rules')
      .send({
        defaultRadiusKm: 12,
        maxRadiusKm: 60,
        hideOutOfStockProducts: true,
        minVendorRating: 3.5,
        sortDefault: 'rating',
        cityOverrides: [{ citySlug: 'bengaluru', radiusKm: 20, maxRadiusKm: 80 }],
      })
      .expect(200);
    expect(updated.body.sortDefault).toBe('rating');
    expect(updated.body.cityOverrides).toHaveLength(1);

    const pubRule = await reqAs().get('/config/discovery-rules').expect(200);
    expect(pubRule.body.hideOutOfStockProducts).toBe(true);
    expect(pubRule.body.cityOverrides[0].citySlug).toBe('bengaluru');

    const storeBRule = await reqAs(null, 'store-b').get('/config/discovery-rules').expect(200);
    expect(storeBRule.body.defaultRadiusKm).toBe(15);
    expect(storeBRule.body.hideOutOfStockProducts).toBe(false);

    const auditActions = await tenantRun(async () => (await AuditLog.find().sort({ seq: 1 }).lean()).map((a) => a.action));
    expect(auditActions).toEqual(['zone.create', 'zone.create', 'zone.update', 'zone.assign_vendors', 'zone.delete', 'discovery_rules.update']);
  });
});

describe('workers & vendor staff oversight (ADM-022)', () => {
  it('enforces permissions and lists/filters workers across vendors', async () => {
    await reqAs(customer.accessToken).get('/admin/workers').expect(403);

    const staffHttp = reqAs(staff.accessToken);
    const all = await staffHttp.get('/admin/workers').expect(200);
    expect(all.body.total).toBe(3);

    const activeVets = await staffHttp.get('/admin/workers?role=vet&status=active&q=Kiran').expect(200);
    expect(activeVets.body.total).toBe(1);
    expect(activeVets.body.items[0].name).toBe('Dr. Kiran');
    expect(activeVets.body.items[0].vendor.businessName).toBe('CareVet Indiranagar');

    const inactive = await staffHttp.get('/admin/workers?status=inactive').expect(200);
    expect(inactive.body.total).toBe(1);
    expect(inactive.body.items[0]._id).toBe(String(staffInactive._id));
  });

  it('lists staff for a specific vendor and returns 404 for cross-tenant vendor', async () => {
    const staffHttp = reqAs(staff.accessToken);
    const res = await staffHttp.get(`/admin/vendors/${vetVendor._id}/staff`).expect(200);
    expect(res.body.vendor.businessName).toBe('CareVet Indiranagar');
    expect(res.body.total).toBe(2);

    await staffHttp.get(`/admin/vendors/${storeBVendor._id}/staff`).expect(404);
  });

  it('lists worker jobs and computes worker analytics', async () => {
    const staffHttp = reqAs(staff.accessToken);
    const jobs = await staffHttp.get(`/admin/worker-jobs?vendorId=${vetVendor._id}&staffId=${staffVet1._id}&status=completed`).expect(200);
    expect(jobs.body.total).toBe(1);
    expect(jobs.body.items[0].code).toBe('BK-V1');

    const analytics = await staffHttp.get('/admin/worker-analytics').expect(200);
    expect(analytics.body.summary).toMatchObject({
      workers: 3,
      totalJobs: 4,
      completed: 2,
      cancelled: 1,
      noShow: 1,
      revenuePaise: 180_000,
    });
    const vetRow = analytics.body.items.find((r) => r.staffId === String(staffVet1._id));
    expect(vetRow).toMatchObject({
      totalJobs: 3,
      completed: 1,
      cancelled: 1,
      noShow: 1,
      revenuePaise: 60_000,
    });
  });
});

describe('admin shop inventory, stock movements & seller POS analytics (ADM-036)', () => {
  it('lists variant inventory across sellers with low/out filters and counts', async () => {
    await reqAs(customer.accessToken).get('/admin/shop/inventory').expect(403);
    const staffHttp = reqAs(staff.accessToken);

    const all = await staffHttp.get('/admin/shop/inventory').expect(200);
    expect(all.body.total).toBe(3);
    expect(all.body.counts).toEqual({ all: 3, low: 1, out: 1 });

    const low = await staffHttp.get('/admin/shop/inventory?filter=low').expect(200);
    expect(low.body.total).toBe(1);
    expect(low.body.items[0].sku).toBe('VJC-30');

    const out = await staffHttp.get(`/admin/shop/inventory?filter=out&sellerId=${vetVendor._id}`).expect(200);
    expect(out.body.total).toBe(1);
    expect(out.body.items[0].sku).toBe('VJC-60');
  });

  it('queries stock movements with filters', async () => {
    const staffHttp = reqAs(staff.accessToken);
    const res = await staffHttp.get(`/admin/shop/stock-movements?productId=${productA._id}&reason=order`).expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].delta).toBe(-7);
  });

  it('aggregates seller POS analytics (products, GMV, cancelled, returns)', async () => {
    const staffHttp = reqAs(staff.accessToken);
    const res = await staffHttp.get('/admin/shop/seller-pos-analytics').expect(200);
    expect(res.body.totals).toMatchObject({
      sellers: 2,
      productCount: 2,
      orderCount: 2,
      unitsSold: 3,
      gmvPaise: 210_000,
      returnedPaise: 45_000,
      netGmvPaise: 165_000,
    });
    const vetSeller = res.body.items.find((s) => s.sellerId === String(vetVendor._id));
    expect(vetSeller).toMatchObject({
      productCount: 1,
      totalStockUnits: 3,
      orderCount: 1,
      unitsSold: 2,
      gmvPaise: 90_000,
      returnCount: 1,
      returnedUnits: 1,
      returnedPaise: 45_000,
      netGmvPaise: 45_000,
    });
    const bSeller = res.body.items.find((s) => s.sellerId === String(sellerB._id));
    expect(bSeller).toMatchObject({
      productCount: 1,
      orderCount: 1,
      unitsSold: 1,
      gmvPaise: 120_000,
      netGmvPaise: 120_000,
    });
  });
});

describe('vertical operations oversight (ADM-049)', () => {
  it('returns summary grouped by vendor vertical and enforces tenant isolation', async () => {
    await reqAs(customer.accessToken).get('/admin/verticals/summary').expect(403);
    const staffHttp = reqAs(staff.accessToken);

    const summary = await staffHttp.get('/admin/verticals/summary').expect(200);
    expect(summary.body.totals).toMatchObject({
      vendors: 3,
      activeVendors: 2,
      bookings: 4,
      completedBookings: 2,
      revenuePaise: 180_000,
    });

    const vetSummary = summary.body.verticals.find((v) => v.vertical === 'vet');
    expect(vetSummary).toMatchObject({
      vendors: { total: 1, active: 1 },
      bookings: { total: 3, completed: 1, cancelled: 1, noShow: 1 },
      staff: { total: 2, active: 1 },
      revenuePaise: 60_000,
    });

    const groomSummary = summary.body.verticals.find((v) => v.vertical === 'grooming');
    expect(groomSummary).toMatchObject({
      vendors: { total: 1, active: 1 },
      bookings: { total: 1, completed: 1 },
      revenuePaise: 120_000,
    });

    // Store B sees only its own vertical data and staff (no bookings, 1 active vendor, 1 worker)
    const sbAdmin = await tenantRun(
      () => User.create({ email: 'sb-admin@nurvia.test', name: 'SB Admin', roles: [ROLES.ADMIN], passwordHash: 'x' }),
      'store-b',
    );
    const sbToken = signAccessToken(sbAdmin);
    const sbSummary = await reqAs(sbToken, 'store-b').get('/admin/verticals/summary').expect(200);
    expect(sbSummary.body.totals).toMatchObject({ vendors: 1, activeVendors: 1, bookings: 0, revenuePaise: 0 });
    const sbWorkers = await reqAs(sbToken, 'store-b').get('/admin/workers').expect(200);
    expect(sbWorkers.body.total).toBe(1);
    expect(sbWorkers.body.items[0].name).toBe('StoreB Doc');
  });

  it('returns vertical detail with filtered bookings, active vendors, and staff utilization', async () => {
    const staffHttp = reqAs(staff.accessToken);
    const vetDetail = await staffHttp.get('/admin/verticals/vet?status=completed').expect(200);
    expect(vetDetail.body.vertical).toBe('vet');
    expect(vetDetail.body.vendors.active).toBe(1);
    expect(vetDetail.body.bookings.total).toBe(1);
    expect(vetDetail.body.bookings.items[0].code).toBe('BK-V1');
    expect(vetDetail.body.staffUtilization).toMatchObject({
      totalStaff: 2,
      activeStaff: 1,
      utilizedActiveStaff: 1,
      utilizationRate: 100,
      assignedBookings: 3,
      completedBookings: 1,
    });

    // Also resolves by exact category slug
    const bySlug = await staffHttp.get('/admin/verticals/vet-clinic').expect(200);
    expect(bySlug.body.vendors.active).toBe(1);
    expect(bySlug.body.bookings.total).toBe(3);
  });
});
