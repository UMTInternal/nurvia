import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLES } from '../src/common/roles.js';
import { createAdmin, seedCategories, signUpByPhone, startDb, stopDb } from './helpers.js';

let admin;
let staff;
let customer;
let vendor;

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  staff = await createAdmin(ROLES.STAFF);
  customer = await signUpByPhone('Asha');
  const owner = await signUpByPhone('Owner');
  const cats = await seedCategories();
  vendor = (
    await owner.http
      .post('/vendors')
      .send({ businessName: 'Zone Vet', categoryIds: [String(cats.vet._id)], address: { line1: '1 MG Road', city: 'Bengaluru' }, location: { lat: 12.97, lng: 77.59 } })
      .expect(201)
  ).body;
});
afterAll(stopDb);

describe('ADM-015/016 platform page', () => {
  let city;
  it('saves localities on a city and Explore resolves them', async () => {
    const created = await admin.http.post('/admin/cities').send({ slug: 'bengaluru', name: 'Bengaluru', center: { lat: 12.9716, lng: 77.5946 }, radiusKm: 40, status: 'active' }).expect(201);
    city = created.body;
    await staff.http.patch(`/admin/cities/${city._id}`).send({ localities: [] }).expect(403);
    const body = {
      localities: [
        { name: 'Indiranagar', center: { lat: 12.9784, lng: 77.6408 }, popular: true },
        { name: 'Koramangala', center: { lat: 12.9352, lng: 77.6245 }, popular: false },
      ],
      name: 'Bengaluru', region: 'Karnataka', aliases: [], center: { lat: 12.9716, lng: 77.5946 }, radiusKm: 40, status: 'active',
    };
    await admin.http.patch(`/admin/cities/${city._id}`).send(body).expect(200);
    const platform = (await admin.http.get('/admin/platform').expect(200)).body;
    const blr = platform.cities.find((c) => c.slug === 'bengaluru');
    expect(blr.localities[0]).toMatchObject({ name: 'Indiranagar', popular: true });
    expect(blr.localities[0].center.coordinates).toEqual([77.6408, 12.9784]);
    const explore = await customer.http.get('/explore?locality=Indiranagar').expect(200);
    expect(explore.body.location).toMatchObject({ source: 'locality', locality: 'Indiranagar', city: 'Bengaluru' });
  });

  it('PATCH /admin/platform/marketplace', async () => {
    await staff.http.patch('/admin/platform/marketplace').send({ codEnabled: false }).expect(403);
    await admin.http.patch('/admin/platform/marketplace').send({ codEnabled: false, codMaxOrderPaise: 123456 }).expect(200);
    const { marketplace } = (await admin.http.get('/admin/platform').expect(200)).body;
    expect(marketplace).toEqual({ codEnabled: false, codMaxOrderPaise: 123456 });
    await admin.http.patch('/admin/platform/marketplace').send({ codMaxOrderPaise: -1 }).expect(400);
  });
});

describe('ADM-018 categories', () => {
  it('edits name, parent, icon, sortOrder, returnWindowDays and unparenting', async () => {
    const root = (await admin.http.post('/admin/categories').send({ kind: 'product', name: 'Dogs', slug: 'dogs', sortOrder: 0 }).expect(201)).body;
    const child = (await admin.http.post('/admin/categories').send({ kind: 'product', name: 'Food', slug: 'food', sortOrder: 1 }).expect(201)).body;
    const res = await admin.http.patch(`/admin/categories/${child._id}`).send({ name: 'Dog food', icon: 'bone', sortOrder: 5, parent: root._id, returnWindowDays: 7 }).expect(200);
    expect(res.body).toMatchObject({ name: 'Dog food', icon: 'bone', sortOrder: 5, parent: root._id, returnWindowDays: 7 });
    await admin.http.patch(`/admin/categories/${child._id}`).send({ returnWindowDays: 61 }).expect(400);
    await admin.http.patch(`/admin/categories/${child._id}`).send({ parent: child._id }).expect(400);
    await admin.http.patch(`/admin/categories/${root._id}`).send({ parent: child._id }).expect(400);
    const unparented = await admin.http.patch(`/admin/categories/${child._id}`).send({ parent: null, returnWindowDays: null }).expect(200);
    expect(unparented.body.parent).toBeUndefined();
    expect(unparented.body.returnWindowDays).toBeUndefined();
    const list = (await admin.http.get('/admin/categories?kind=product').expect(200)).body;
    expect(list.find((c) => c._id === child._id).parent).toBeUndefined();
    expect(list.find((c) => c._id === child._id).returnWindowDays).toBeUndefined();
    await customer.http.patch(`/admin/categories/${child._id}`).send({ name: 'x' }).expect(403);
  });
});

describe('ADM-044 coupons', () => {
  it('saves limits, first-order flag and restrictions', async () => {
    const cat = (await admin.http.get('/admin/categories?kind=product').expect(200)).body[0];
    const body = {
      code: 'SAVE20', autoApply: false, description: null, type: 'percent', value: 20, maxDiscountPaise: 20000, minOrderPaise: 50000,
      startsAt: null, expiresAt: null, active: true,
      usageLimit: 100, perCustomerLimit: 2, firstOrderOnly: true, categories: [cat._id], sellers: [vendor._id],
    };
    const created = (await admin.http.post('/admin/coupons').send(body).expect(201)).body;
    const row = (await admin.http.get('/admin/coupons').expect(200)).body.find((c) => c._id === created._id);
    expect(row).toMatchObject({ usageLimit: 100, perCustomerLimit: 2, firstOrderOnly: true, categories: [cat._id], sellers: [vendor._id], maxDiscountPaise: 20000, usage: { orders: 0 } });
    await admin.http.patch(`/admin/coupons/${created._id}`).send({ ...body, code: undefined, usageLimit: null, perCustomerLimit: null, firstOrderOnly: false, categories: [], sellers: [] }).expect(200);
    const after = (await admin.http.get('/admin/coupons').expect(200)).body.find((c) => c._id === created._id);
    expect(after.usageLimit).toBeUndefined();
    expect(after.categories).toEqual([]);
    await admin.http.post('/admin/coupons').send({ ...body, code: 'BAD1', usageLimit: 0 }).expect(400);
    await customer.http.get('/admin/coupons').expect(403);
    // pickers the UI reads
    expect((await admin.http.get('/admin/sellers?status=approved&limit=100').expect(200)).body).toHaveProperty('items');
  });
});

describe('ADM-017 zones', () => {
  it('runs zone CRUD, vendor assignment and discovery rules', async () => {
    await staff.http.get('/admin/zones').expect(403);
    await customer.http.get('/admin/discovery-rules').expect(403);
    const radius = { name: 'Indiranagar core', kind: 'radius', citySlug: 'bengaluru', center: { lat: 12.97, lng: 77.64 }, radiusKm: 5, services: ['booking', 'delivery'], surgeMultiplier: 1.5, priority: 2, active: true };
    const z = (await admin.http.post('/admin/zones').send(radius).expect(201)).body;
    const poly = (await admin.http.post('/admin/zones').send({ name: 'Poly', kind: 'polygon', polygon: [[77.59, 12.97], [77.62, 12.97], [77.6, 13]], services: [], surgeMultiplier: 1, priority: 0, active: false }).expect(201)).body;
    await admin.http.post('/admin/zones').send({ name: 'Bad', kind: 'polygon', polygon: [[1, 1]], services: [], surgeMultiplier: 1, priority: 0, active: true }).expect(400);

    const list = (await admin.http.get('/admin/zones?limit=100').expect(200)).body;
    const row = list.items.find((i) => i._id === z._id);
    expect(row).toMatchObject({ name: 'Indiranagar core', kind: 'radius', radiusKm: 5, citySlug: 'bengaluru', services: ['booking', 'delivery'], surgeMultiplier: 1.5, active: true });
    expect(row.center.coordinates).toEqual([77.64, 12.97]);
    expect(list.items.find((i) => i._id === poly._id).polygon).toHaveLength(3);

    await admin.http.patch(`/admin/zones/${z._id}`).send({ ...radius, active: false }).expect(200);
    const vendors = (await admin.http.get('/admin/vendors?limit=100').expect(200)).body;
    expect(vendors.items.length).toBeGreaterThan(0);
    const vid = vendors.items[0]._id;
    await staff.http.put(`/admin/zones/${z._id}/vendors`).send({ vendorIds: [vid] }).expect(403);
    await admin.http.put(`/admin/zones/${z._id}/vendors`).send({ vendorIds: [vid] }).expect(200);
    const after = (await admin.http.get('/admin/zones').expect(200)).body.items.find((i) => i._id === z._id);
    expect(after.active).toBe(false);
    expect(after.assignedVendors[0]).toMatchObject({ _id: vid, businessName: expect.any(String) });
    await admin.http.put(`/admin/zones/${z._id}/vendors`).send({ vendorIds: [] }).expect(200);

    const rules = { defaultRadiusKm: 10, maxRadiusKm: 40, minVendorRating: 3.5, sortDefault: 'rating', boostVerifiedVendors: false, hideOutOfStockProducts: true, cityOverrides: [{ citySlug: 'bengaluru', radiusKm: 8, maxRadiusKm: 30 }] };
    await admin.http.put('/admin/discovery-rules').send({ ...rules, defaultRadiusKm: 60 }).expect(400);
    await admin.http.put('/admin/discovery-rules').send(rules).expect(200);
    expect((await admin.http.get('/admin/discovery-rules').expect(200)).body).toMatchObject(rules);

    await admin.http.delete(`/admin/zones/${poly._id}`).expect(204);
    await admin.http.delete(`/admin/zones/${z._id}`).expect(204);
  });
});
