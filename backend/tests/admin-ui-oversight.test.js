import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Booking } from '../src/modules/bookings/booking.model.js';
import { VendorStaff } from '../src/modules/operations/operations.model.js';
import { Product, ShopOrder, StockMovement } from '../src/modules/shop/shop.model.js';
import { createAdmin, seedCategories, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

// Backs the admin panel's Workers, Inventory and Verticals pages: each endpoint must return 200 for
// staff and the fields those pages read. Data is inserted directly so the expected numbers are exact.

let admin, customer, vendorId, staffId, productId;

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  customer = await signUpByPhone('Asha');
  const { vet } = await seedCategories();
  const asha = new mongoose.Types.ObjectId(customer.user._id);
  vendorId = new mongoose.Types.ObjectId();
  staffId = new mongoose.Types.ObjectId();
  productId = new mongoose.Types.ObjectId();

  await tenantRun(async () => {
    await mongoose.connection.collection('vendors').insertOne({
      tenant: 'nurvia',
      _id: vendorId,
      businessName: 'Happy Paws Clinic',
      status: 'active',
      categories: [vet._id],
      address: { city: 'Bengaluru' },
      seller: { status: 'approved' },
      ratingAvg: 4.5,
      ratingCount: 2,
    });
    await VendorStaff.collection.insertOne({
      tenant: 'nurvia',
      _id: staffId,
      vendor: vendorId,
      user: asha,
      name: 'Dr. Meera',
      phone: '+919800000001',
      email: 'meera@example.test',
      role: 'vet',
      title: 'Senior vet',
      active: true,
      createdAt: new Date(),
    });
    await Booking.collection.insertOne({
      tenant: 'nurvia',
      code: 'BKTEST1',
      vendor: vendorId,
      assignedStaff: staffId,
      user: asha,
      status: 'completed',
      scheduledAt: new Date(),
      serviceSnapshot: { name: 'Health check', pricePaise: 50000 },
      payment: { status: 'paid', amountPaise: 50000 },
      statusHistory: [],
    });
    await Product.collection.insertOne({
      tenant: 'nurvia',
      _id: productId,
      seller: vendorId,
      name: 'Chicken Dog Food',
      slug: 'chicken-dog-food',
      brand: 'Nurvia',
      category: vet._id,
      status: 'active',
      variants: [{ sku: 'DF-3KG', label: '3 kg', mrpPaise: 95000, pricePaise: 80000, stock: 3 }],
    });
    await StockMovement.collection.insertOne({
      tenant: 'nurvia',
      seller: vendorId,
      product: productId,
      sku: 'DF-3KG',
      delta: -1,
      stockAfter: 3,
      reason: 'order',
      ref: 'ODTEST1',
      createdAt: new Date(),
    });
    await ShopOrder.collection.insertOne({
      tenant: 'nurvia',
      code: 'ODTEST1',
      user: asha,
      status: 'placed',
      items: [{ product: productId, seller: vendorId, sku: 'DF-3KG', name: 'Chicken Dog Food', pricePaise: 80000, qty: 1, cancelled: false }],
      createdAt: new Date(),
    });
  });
});
afterAll(stopDb);

describe('admin workers (ADM-022)', () => {
  it('GET /admin/workers lists staff with the fields the Workers tab shows', async () => {
    const res = await admin.http.get('/admin/workers').expect(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, pages: 1 });
    expect(res.body.items[0]).toMatchObject({ name: 'Dr. Meera', phone: '+919800000001', email: 'meera@example.test', role: 'vet', title: 'Senior vet', active: true });
    expect(res.body.items[0].vendor).toMatchObject({ businessName: 'Happy Paws Clinic', address: { city: 'Bengaluru' } });
    const byVendor = await admin.http.get(`/admin/workers?vendor=${vendorId}&status=active`).expect(200);
    expect(byVendor.body.total).toBe(1);
    expect((await admin.http.get('/admin/workers?status=inactive').expect(200)).body.total).toBe(0);
  });

  it('GET /admin/worker-jobs lists assigned bookings with the fields the Jobs tab shows', async () => {
    const res = await admin.http.get('/admin/worker-jobs').expect(200);
    expect(res.body).toMatchObject({ total: 1, pages: 1 });
    expect(res.body.items[0]).toMatchObject({
      code: 'BKTEST1',
      status: 'completed',
      scheduledAt: expect.any(String),
      serviceSnapshot: { name: 'Health check', pricePaise: 50000 },
      payment: { status: 'paid' },
      assignedStaff: { name: 'Dr. Meera', role: 'vet' },
      vendor: { businessName: 'Happy Paws Clinic' },
      user: { name: 'Asha' },
    });
  });

  it('GET /admin/worker-analytics returns per-worker rows and a summary for the Analytics tab', async () => {
    const res = await admin.http.get(`/admin/worker-analytics?vendorId=${vendorId}`).expect(200);
    expect(res.body.summary).toMatchObject({ workers: 1, totalJobs: 1, completed: 1, revenuePaise: 50000 });
    expect(res.body.items[0]).toMatchObject({
      name: 'Dr. Meera',
      role: 'vet',
      totalJobs: 1,
      completed: 1,
      activeJobs: 0,
      completionRate: 100,
      revenuePaise: 50000,
      paidPaise: 50000,
      vendor: { businessName: 'Happy Paws Clinic', city: 'Bengaluru' },
    });
  });
});

describe('admin inventory (ADM-036)', () => {
  it('GET /admin/shop/inventory lists variants with stock and counts', async () => {
    const res = await admin.http.get('/admin/shop/inventory?filter=low').expect(200);
    expect(res.body.counts).toEqual({ all: 1, low: 1, out: 0 });
    expect(res.body.items[0]).toMatchObject({
      name: 'Chicken Dog Food',
      brand: 'Nurvia',
      sellerName: 'Happy Paws Clinic',
      sku: 'DF-3KG',
      label: '3 kg',
      stock: 3,
      lowStockAt: 5,
      pricePaise: 80000,
      mrpPaise: 95000,
      status: 'active',
    });
  });

  it('GET /admin/shop/stock-movements lists movements with product, seller and reason', async () => {
    const res = await admin.http.get(`/admin/shop/stock-movements?reason=order&sellerId=${vendorId}`).expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0]).toMatchObject({
      sku: 'DF-3KG',
      delta: -1,
      stockAfter: 3,
      reason: 'order',
      ref: 'ODTEST1',
      product: { name: 'Chicken Dog Food' },
      seller: { businessName: 'Happy Paws Clinic' },
    });
    expect(res.body.items[0].createdAt).toEqual(expect.any(String));
  });

  it('GET /admin/shop/seller-pos-analytics returns per-seller sales and totals', async () => {
    const res = await admin.http.get('/admin/shop/seller-pos-analytics').expect(200);
    expect(res.body.totals).toMatchObject({ sellers: 1, unitsSold: 1, gmvPaise: 80000, netGmvPaise: 80000, returnedPaise: 0 });
    expect(res.body.items[0]).toMatchObject({
      businessName: 'Happy Paws Clinic',
      productCount: 1,
      activeProductCount: 1,
      orderCount: 1,
      unitsSold: 1,
      gmvPaise: 80000,
      returnedPaise: 0,
      netGmvPaise: 80000,
      sellerStatus: 'approved',
    });
  });
});

describe('admin verticals (ADM-049)', () => {
  it('GET /admin/verticals/summary returns vertical cards and totals', async () => {
    const res = await admin.http.get('/admin/verticals/summary').expect(200);
    const vet = res.body.verticals.find((v) => v.vertical === 'vet');
    expect(vet).toMatchObject({
      vertical: 'vet',
      vendors: { total: 1, active: 1 },
      bookings: { total: 1, completed: 1 },
      staff: { total: 1, active: 1 },
      revenuePaise: 50000,
      gmvPaise: 50000,
    });
    expect(res.body.totals).toMatchObject({ vendors: 1, activeVendors: 1, bookings: 1, revenuePaise: 50000 });
  });

  it('GET /admin/verticals/:vertical returns bookings, vendors and staff utilization', async () => {
    const res = await admin.http.get('/admin/verticals/vet').expect(200);
    expect(res.body).toMatchObject({ vertical: 'vet', vendors: { total: 1, active: 1 } });
    expect(res.body.vendors.items[0]).toMatchObject({ businessName: 'Happy Paws Clinic', status: 'active' });
    expect(res.body.bookings).toMatchObject({ total: 1, pages: 1 });
    expect(res.body.bookings.items[0]).toMatchObject({
      code: 'BKTEST1',
      status: 'completed',
      serviceSnapshot: { pricePaise: 50000 },
      assignedStaff: { name: 'Dr. Meera' },
      vendor: { businessName: 'Happy Paws Clinic' },
    });
    expect(res.body.staffUtilization).toMatchObject({ totalStaff: 1, activeStaff: 1, utilizedActiveStaff: 1, utilizationRate: 100, assignedBookings: 1, completedBookings: 1 });
    expect(res.body.staffUtilization.staff[0]).toMatchObject({ name: 'Dr. Meera', role: 'vet', totalJobs: 1, completedJobs: 1, revenuePaise: 50000, vendorName: 'Happy Paws Clinic' });
  });
});

describe('admin oversight access', () => {
  it('is closed to a normal customer', async () => {
    const res = await customer.http.get('/admin/workers');
    expect([401, 403]).toContain(res.status);
  });
});
