// Endpoints behind the admin panel's Sellers, Shop products, Shop orders and Shop returns pages:
// every field those pages read, each action they offer, and the permission checks.
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Category } from '../src/modules/categories/category.model.js';
import { ReturnRequest } from '../src/modules/shop/aftercare.model.js';
import { Product, ShopOrder } from '../src/modules/shop/shop.model.js';
import { User } from '../src/modules/users/user.model.js';
import { Vendor } from '../src/modules/vendors/vendor.model.js';
import { createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

let admin, staff, customer, owner, sellerA, sellerB, productA, productB, order, codOrder, ret;
const fileId = new mongoose.Types.ObjectId();

const vendor = (ownerId, name, seller) =>
  Vendor.create({
    owner: ownerId,
    businessName: name,
    status: 'active',
    address: { line1: '1 MG Road', city: 'Bengaluru' },
    location: { type: 'Point', coordinates: [77.6, 12.97] },
    seller,
  });

const line = (product, variant, seller, qty = 1) => ({ product: product._id, seller, sku: variant.sku, name: product.name, variantLabel: variant.label, pricePaise: variant.pricePaise, qty, brand: product.brand });

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  staff = await createAdmin('staff');
  customer = await signUpByPhone('Asha');
  owner = await signUpByPhone('Seller Owner');
  const other = await signUpByPhone('Other Owner');
  await tenantRun(async () => {
    const category = await Category.create({ kind: 'product', name: 'Dog food', slug: 'dog-food' });
    sellerA = await vendor(owner.user._id, 'Paws Mart', {
      status: 'submitted',
      legalName: 'Paws Mart Pvt Ltd',
      gstin: '29ABCDE1234F1Z5',
      pan: 'ABCDE1234F',
      bank: { accountName: 'Paws Mart', accountNumberLast4: '6789', ifsc: 'HDFC0001234' },
      pickupAddress: { line1: '1 MG Road', city: 'Bengaluru', pincode: '560001' },
      documents: [{ type: 'gst_certificate', file: fileId, name: 'gst.pdf' }],
      submittedAt: new Date(),
    });
    sellerB = await vendor(other.user._id, 'Tail Store', { status: 'approved', legalName: 'Tail Store LLP', gstin: '29ABCDE1234F2Z4' });
    productA = await Product.create({
      seller: sellerA._id,
      category: category._id,
      name: 'Chicken Kibble',
      slug: 'chicken-kibble',
      brand: 'Woofo',
      variants: [
        { sku: 'KIB-1', label: '1 kg', mrpPaise: 50_000, pricePaise: 40_000, stock: 5 },
        { sku: 'KIB-3', label: '3 kg', mrpPaise: 120_000, pricePaise: 100_000, stock: 5 },
      ],
    });
    productB = await Product.create({ seller: sellerB._id, category: category._id, name: 'Rope Toy', slug: 'rope-toy', brand: 'Tuggo', variants: [{ sku: 'ROPE-1', label: 'One', mrpPaise: 30_000, pricePaise: 20_000, stock: 3 }] });
    const [a1, a3] = productA.variants;
    const [b1] = productB.variants;
    const address = { name: 'Asha', phone: '+919800000000', line1: '2 Park St', city: 'Bengaluru', pincode: '560001' };
    order = await ShopOrder.create({
      code: 'ODADMUI1',
      user: customer.user._id,
      items: [line(productA, a1, sellerA._id), line(productA, a3, sellerA._id), line(productB, b1, sellerB._id)],
      fulfilments: [
        { seller: sellerA._id, status: 'placed', deliveryPaise: 0 },
        { seller: sellerB._id, status: 'confirmed', deliveryPaise: 0 },
      ],
      address,
      pricing: { subtotalPaise: 160_000, totalPaise: 160_000 },
      paymentMethod: 'online',
      status: 'placed',
      payment: { status: 'paid', gateway: 'mock', paymentId: 'pay_mock_1', amountPaise: 160_000, paidAt: new Date() },
    });
    codOrder = await ShopOrder.create({
      code: 'ODADMUI2',
      user: customer.user._id,
      items: [line(productA, a1, sellerA._id, 2)],
      fulfilments: [{ seller: sellerA._id, status: 'delivered', deliveredAt: new Date() }],
      address,
      pricing: { subtotalPaise: 80_000, totalPaise: 80_000 },
      paymentMethod: 'cod',
      status: 'delivered',
      payment: { status: 'paid', amountPaise: 80_000, paidAt: new Date() },
    });
    ret = await ReturnRequest.create({
      code: 'RTADMUI1',
      order: codOrder._id,
      orderCode: codOrder.code,
      user: customer.user._id,
      seller: sellerA._id,
      items: [{ product: productA._id, sku: 'KIB-1', name: 'Chicken Kibble', variantLabel: '1 kg', qty: 1, pricePaise: 40_000 }],
      reason: 'damaged',
      details: 'Bag was torn',
      photos: [{ file: fileId, url: '/files/photo.jpg' }],
      statusHistory: [{ status: 'requested', by: customer.user._id }],
    });
  });
});
afterAll(stopDb);

describe('sellers (ADM-032)', () => {
  it('lists and filters seller applications with the fields the page reads', async () => {
    const all = await admin.http.get('/admin/sellers').expect(200);
    expect(all.body.total).toBe(2);
    const row = all.body.items.find((v) => v.businessName === 'Paws Mart');
    expect(row).toMatchObject({ address: { city: 'Bengaluru' }, owner: { name: 'Seller Owner' }, seller: { status: 'submitted', legalName: 'Paws Mart Pvt Ltd', gstin: '29ABCDE1234F1Z5' } });
    expect(row.seller.submittedAt).toBeTruthy();
    const submitted = await admin.http.get('/admin/sellers?status=submitted').expect(200);
    expect(submitted.body.items.map((v) => v.businessName)).toEqual(['Paws Mart']);
    expect((await staff.http.get('/admin/sellers?limit=100').expect(200)).body.items).toHaveLength(2);
  });

  it('shows the detail with GSTIN, PAN, masked bank and KYC documents', async () => {
    const { body } = await admin.http.get(`/admin/sellers/${sellerA._id}`).expect(200);
    expect(body).toMatchObject({
      businessName: 'Paws Mart',
      status: 'active',
      owner: { name: 'Seller Owner' },
      seller: { gstin: '29ABCDE1234F1Z5', pan: 'ABCDE1234F', bank: { accountName: 'Paws Mart', accountNumberLast4: '6789', ifsc: 'HDFC0001234' }, pickupAddress: { city: 'Bengaluru' } },
    });
    expect(body.seller.documents).toEqual([{ type: 'gst_certificate', file: String(fileId), name: 'gst.pdf' }]);
    expect(body).not.toHaveProperty('sellerBankAccountEnc');
    expect(JSON.stringify(body)).not.toMatch(/accountNumber"/);
  });

  it('rejects, approves with a commission, suspends and reactivates', async () => {
    const url = `/admin/sellers/${sellerA._id}/review`;
    await staff.http.post(url).send({ action: 'approve' }).expect(403);
    await admin.http.post(url).send({ action: 'reject' }).expect(400);
    const rejected = await admin.http.post(url).send({ action: 'reject', reason: 'GST certificate is blurred' }).expect(200);
    expect(rejected.body.seller).toMatchObject({ status: 'rejected', reason: 'GST certificate is blurred' });
    const approved = await admin.http.post(url).send({ action: 'approve', commissionPct: 8 }).expect(200);
    expect(approved.body.seller).toMatchObject({ status: 'approved', commissionPct: 8 });
    expect((await tenantRun(() => User.findById(owner.user._id).lean())).roles).toContain('seller');
    await admin.http.post(url).send({ action: 'approve' }).expect(409);
    expect((await admin.http.post(url).send({ action: 'suspend', reason: 'Fake listings' }).expect(200)).body.seller.status).toBe('suspended');
    expect((await admin.http.post(url).send({ action: 'reactivate' }).expect(200)).body.seller).toMatchObject({ status: 'approved', commissionPct: 8 });
  });

  it('is closed to customers', async () => {
    await customer.http.get('/admin/sellers').expect(403);
    await customer.http.get(`/admin/sellers/${sellerA._id}`).expect(403);
  });
});

describe('shop products (ADM-033)', () => {
  it('searches by name, brand and SKU and filters by status and seller', async () => {
    const all = await staff.http.get('/admin/shop/products').expect(200);
    expect(all.body.total).toBe(2);
    const row = all.body.items.find((p) => p.name === 'Chicken Kibble');
    expect(row).toMatchObject({ brand: 'Woofo', status: 'active', pricePaise: 40_000, mrpPaise: 50_000, inStock: true, seller: { businessName: 'Paws Mart' }, category: { name: 'Dog food' } });
    expect(row.updatedAt).toBeTruthy();
    const names = async (qs) => (await admin.http.get(`/admin/shop/products?${qs}`).expect(200)).body.items.map((p) => p.name);
    expect(await names('q=kibble')).toEqual(['Chicken Kibble']);
    expect(await names('q=tuggo')).toEqual(['Rope Toy']);
    expect(await names('q=KIB-3')).toEqual(['Chicken Kibble']);
    expect(await names(`seller=${sellerB._id}`)).toEqual(['Rope Toy']);
  });

  it('blocks with a reason and unblocks, staff without orders.manage cannot', async () => {
    const block = `/admin/shop/products/${productB._id}/block`;
    await staff.http.post(block).send({ reason: 'Counterfeit' }).expect(403);
    await admin.http.post(block).send({}).expect(400);
    const blocked = await admin.http.post(block).send({ reason: 'Counterfeit brand' }).expect(200);
    expect(blocked.body).toMatchObject({ status: 'blocked', blocked: { reason: 'Counterfeit brand', previousStatus: 'active' } });
    const listed = await admin.http.get('/admin/shop/products?status=blocked').expect(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0].blocked.reason).toBe('Counterfeit brand');
    await staff.http.post(`/admin/shop/products/${productB._id}/unblock`).send({ reason: 'Checked invoice' }).expect(403);
    const unblocked = await admin.http.post(`/admin/shop/products/${productB._id}/unblock`).send({ reason: 'Checked invoice' }).expect(200);
    expect(unblocked.body.status).toBe('active');
    await customer.http.get('/admin/shop/products').expect(403);
  });
});

describe('shop orders (ADM-034)', () => {
  it('lists with status, code, seller and user filters', async () => {
    const all = await staff.http.get('/admin/shop/orders').expect(200);
    expect(all.body.total).toBe(2);
    const row = all.body.items.find((o) => o.code === 'ODADMUI1');
    expect(row).toMatchObject({ status: 'placed', paymentMethod: 'online', user: { name: 'Asha' }, pricing: { totalPaise: 160_000 }, payment: { status: 'paid' } });
    expect(row.items).toHaveLength(3);
    expect(row.createdAt).toBeTruthy();
    const codes = async (qs) => (await admin.http.get(`/admin/shop/orders?${qs}`).expect(200)).body.items.map((o) => o.code).sort();
    expect(await codes('status=delivered')).toEqual(['ODADMUI2']);
    expect(await codes('code=odadmui1')).toEqual(['ODADMUI1']);
    expect(await codes(`seller=${sellerB._id}`)).toEqual(['ODADMUI1']);
    expect(await codes(`user=${customer.user._id}`)).toEqual(['ODADMUI1', 'ODADMUI2']);
    await customer.http.get('/admin/shop/orders').expect(403);
  });

  it('shows the detail with seller splits', async () => {
    const { body } = await admin.http.get(`/admin/shop/orders/${order._id}`).expect(200);
    expect(body.user).toMatchObject({ name: 'Asha' });
    expect(body.items.map((i) => [i.sku, i.seller.businessName])).toEqual([
      ['KIB-1', 'Paws Mart'],
      ['KIB-3', 'Paws Mart'],
      ['ROPE-1', 'Tail Store'],
    ]);
    expect(body.fulfilments.map((f) => [String(f.seller), f.status])).toEqual([
      [String(sellerA._id), 'placed'],
      [String(sellerB._id), 'confirmed'],
    ]);
    expect(body.address).toMatchObject({ city: 'Bengaluru' });
    expect(body.payment).toMatchObject({ amountPaise: 160_000, refundedPaise: 0, refunds: [] });
  });

  it('cancels one SKU, one seller part, then the rest, refunding each share', async () => {
    const url = `/admin/shop/orders/${order._id}/cancel`;
    await staff.http.post(url).send({ reason: 'Out of stock' }).expect(403);
    await admin.http.post(url).send({}).expect(400);

    const sku = await admin.http.post(url).send({ reason: 'Out of stock', skus: ['KIB-1'] }).expect(200);
    expect(sku.body.items.find((i) => i.sku === 'KIB-1')).toMatchObject({ cancelled: true, cancelReason: 'Out of stock' });
    expect(sku.body.payment.refunds).toEqual([expect.objectContaining({ amountPaise: 40_000, status: 'processed' })]);

    const part = await admin.http.post(url).send({ reason: 'Seller unreachable', seller: String(sellerB._id) }).expect(200);
    expect(part.body.fulfilments.find((f) => String(f.seller) === String(sellerB._id)).status).toBe('cancelled');
    expect(part.body.payment.refunds.at(-1)).toMatchObject({ amountPaise: 20_000, status: 'processed' });
    expect(part.body.status).toBe('placed');

    const whole = await admin.http.post(url).send({ reason: 'Customer asked' }).expect(200);
    expect(whole.body.status).toBe('cancelled');
    expect(whole.body.payment).toMatchObject({ status: 'refunded', refundedPaise: 160_000 });
    await admin.http.post(url).send({ reason: 'Again please' }).expect(409);
  });
});

describe('shop returns (ADM-035)', () => {
  it('lists with status and seller filters and the fields the page reads', async () => {
    const { body } = await staff.http.get('/admin/shop/returns').expect(200);
    expect(body.total).toBe(1);
    expect(body.items[0]).toMatchObject({
      code: 'RTADMUI1',
      orderCode: 'ODADMUI2',
      order: String(codOrder._id),
      reason: 'damaged',
      details: 'Bag was torn',
      status: 'requested',
      restocked: false,
      user: { name: 'Asha' },
      seller: { businessName: 'Paws Mart' },
      items: [{ sku: 'KIB-1', name: 'Chicken Kibble', variantLabel: '1 kg', qty: 1, pricePaise: 40_000 }],
      photos: [{ file: String(fileId), url: '/files/photo.jpg' }],
    });
    expect((await admin.http.get('/admin/shop/returns?status=refunded').expect(200)).body.total).toBe(0);
    expect((await admin.http.get(`/admin/shop/returns?seller=${sellerB._id}`).expect(200)).body.total).toBe(0);
    expect((await admin.http.get(`/admin/shop/returns?status=requested&seller=${sellerA._id}`).expect(200)).body.total).toBe(1);
    await customer.http.get('/admin/shop/returns').expect(403);
  });

  it('approves, picks up, receives with restock, refunds and records the COD refund as paid', async () => {
    const url = `/admin/shop/returns/${ret._id}/decision`;
    await staff.http.post(url).send({ action: 'approve', note: 'Looks damaged' }).expect(403);
    await admin.http.post(url).send({ action: 'approve' }).expect(400);
    await admin.http.post(url).send({ action: 'refund', note: 'Too early' }).expect(409);
    expect((await admin.http.post(url).send({ action: 'reject', note: 'Photo unclear' }).expect(200)).body.status).toBe('rejected');
    expect((await admin.http.post(url).send({ action: 'approve', note: 'Photo checked again' }).expect(200)).body.status).toBe('approved');
    expect((await admin.http.post(url).send({ action: 'mark_picked_up', note: 'Courier collected' }).expect(200)).body.status).toBe('picked_up');
    const stockOf = async () => (await tenantRun(() => Product.findById(productA._id).lean())).variants.find((v) => v.sku === 'KIB-1').stock;
    const before = await stockOf();
    const received = await admin.http.post(url).send({ action: 'mark_received', note: 'At the store', restock: true }).expect(200);
    expect(received.body).toMatchObject({ status: 'received', restocked: true });
    expect(await stockOf()).toBe(before + 1);

    const refunded = await admin.http.post(url).send({ action: 'refund', note: 'Refund approved' }).expect(200);
    expect(refunded.body).toMatchObject({ status: 'refunded', refund: { amountPaise: 40_000, method: 'manual', status: 'pending' } });

    const paid = `/admin/shop/returns/${ret._id}/refund-paid`;
    await staff.http.post(paid).send({ reference: 'UTR123456' }).expect(403);
    await admin.http.post(paid).send({ reference: 'x' }).expect(400);
    const done = await admin.http.post(paid).send({ reference: 'UTR123456' }).expect(200);
    expect(done.body.refund).toMatchObject({ status: 'processed', refundId: 'UTR123456', amountPaise: 40_000 });
    await admin.http.post(paid).send({ reference: 'UTR123456' }).expect(409);
  });
});
