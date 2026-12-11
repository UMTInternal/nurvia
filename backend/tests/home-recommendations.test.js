// Best sellers and the predictive restock on GET /home/content.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Category } from '../src/modules/categories/category.model.js';
import { Product, ShopOrder } from '../src/modules/shop/shop.model.js';
import { Vendor } from '../src/modules/vendors/vendor.model.js';
import { api, createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

const DAY = 86_400_000;
let admin, seller, items, seq = 0;

const product = (category, name, fields = {}) => ({
  seller: seller._id, category: category._id, name, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), petTypes: ['dog'],
  variants: [{ sku: name, label: '1 kg', mrpPaise: 50000, pricePaise: 40000, stock: 10 }], ...fields,
});

// An order placed `daysAgo`, written directly so its date can be in the past.
function order(user, name, daysAgo, { qty = 1, status = 'delivered', cancelled = false, sku = name } = {}) {
  const at = new Date(Date.now() - daysAgo * DAY);
  return tenantRun(() =>
    new ShopOrder({
      code: `OD${++seq}`, user: user.user._id, status, paymentMethod: 'cod', createdAt: at, updatedAt: at,
      items: [{ product: items[name]._id, seller: seller._id, sku, name, pricePaise: 40000, qty, cancelled }],
      address: { name: 'A', phone: '+919800000000', line1: 'x', city: 'Bengaluru', pincode: '560038' },
      pricing: { subtotalPaise: 40000 * qty, totalPaise: 40000 * qty },
    }).save({ timestamps: false }),
  );
}

const home = async (user) => (await (user ? user.http : api()).get('/home/content').expect(200)).body;
const restockOf = async (...orders) => {
  const user = await signUpByPhone('Buyer');
  for (const [name, daysAgo, options] of orders) await order(user, name, daysAgo, options);
  return (await home(user)).restock;
};

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  const owner = await signUpByPhone('Seller');
  await tenantRun(async () => {
    seller = await Vendor.create({ owner: owner.user._id, businessName: 'Store', address: { line1: 'x', city: 'Bengaluru' }, location: { type: 'Point', coordinates: [77.64, 12.97] }, status: 'active', seller: { status: 'approved' } });
    const food = await Category.create({ kind: 'product', name: 'Food', slug: 'food' });
    const created = await Product.create([
      product(food, 'Kibble', {
        variants: [
          { sku: 'Small', label: '500 g', mrpPaise: 20000, pricePaise: 20000, stock: 5 },
          { sku: 'Kibble', label: '3 kg', mrpPaise: 100000, pricePaise: 90000, stock: 5 },
        ],
      }),
      product(food, 'Treats'),
      product(food, 'Shampoo'),
      product(food, 'Hidden', { status: 'hidden' }),
      product(food, 'SoldOut', { variants: [{ sku: 'SoldOut', label: '1 kg', mrpPaise: 100, pricePaise: 100, stock: 0 }] }),
      product(food, 'NeverOrdered', { soldCount: 999 }),
    ]);
    items = Object.fromEntries(created.map((p) => [p.name, p]));
  });
});
afterAll(stopDb);

describe('best sellers', () => {
  it('is empty before anything is ordered', async () => {
    expect(await home()).toMatchObject({ bestSellers: [], restock: null });
  });

  it('ranks visible, in-stock products by units ordered, ignoring cancelled, unpaid and old orders', async () => {
    const buyer = await signUpByPhone('Crowd');
    await order(buyer, 'Kibble', 3, { qty: 2 });
    await order(buyer, 'Treats', 3, { qty: 5, status: 'placed' });
    await order(buyer, 'Shampoo', 3);
    await order(buyer, 'Shampoo', 3, { qty: 50, status: 'cancelled' });
    await order(buyer, 'Shampoo', 3, { qty: 50, status: 'pending_payment' });
    await order(buyer, 'Shampoo', 3, { qty: 50, cancelled: true });
    await order(buyer, 'Shampoo', 200, { qty: 50 });
    await order(buyer, 'Hidden', 3, { qty: 90 });
    await order(buyer, 'SoldOut', 3, { qty: 90 });
    const body = await home();
    expect(body.bestSellers.map((p) => p.name)).toEqual(['Treats', 'Kibble', 'Shampoo']);
    expect(body.bestSellers[0]).toMatchObject({ pricePaise: 40000, inStock: true });
  });
});

describe('predictive restock', () => {
  it('predicts from the buying rate, priced for the pack bought', async () => {
    // 2 packs lasted 40 days, so the latest 1 should last 20: due in 8.
    const restock = await restockOf(['Kibble', 52, { qty: 2 }], ['Kibble', 12]);
    expect(restock).toMatchObject({ name: 'Kibble', sku: 'Kibble', variantLabel: '3 kg', pricePaise: 90000, mrpPaise: 100000, discountPct: 10, prediction: { cycleDays: 20, daysLeft: 8, lastQty: 1, timesOrdered: 2 } });
    expect(restock.variants.map((v) => v.sku)).toEqual(['Kibble']);
  });

  it('picks the most urgent of several', async () => {
    const restock = await restockOf(['Kibble', 50], ['Kibble', 20], ['Treats', 62], ['Treats', 32]);
    expect(restock).toMatchObject({ name: 'Treats', prediction: { daysLeft: -2 } });
  });

  it('is null without enough usable history', async () => {
    expect(await restockOf()).toBeNull();
    expect(await restockOf(['Kibble', 25])).toBeNull(); // once
    expect(await restockOf(['Kibble', 25], ['Kibble', 25])).toBeNull(); // twice on one day
    expect(await restockOf(['Kibble', 5], ['Kibble', 2])).toBeNull(); // too close together
    expect(await restockOf(['Kibble', 50], ['Kibble', 20, { status: 'cancelled' }])).toBeNull();
    expect(await restockOf(['Kibble', 50], ['Kibble', 20, { cancelled: true }])).toBeNull();
    expect(await restockOf(['Kibble', 50], ['Kibble', 20, { sku: 'Small' }])).toBeNull(); // different packs
  });

  it('is null when not due, long lapsed, already on the way or not sold any more', async () => {
    expect(await restockOf(['Kibble', 62], ['Kibble', 2])).toBeNull();
    expect(await restockOf(['Kibble', 100], ['Kibble', 80])).toBeNull();
    expect(await restockOf(['Kibble', 31], ['Kibble', 1, { status: 'shipped' }])).toBeNull();
    expect(await restockOf(['Hidden', 50], ['Hidden', 20])).toBeNull();
    expect(await restockOf(['SoldOut', 50], ['SoldOut', 20])).toBeNull();
  });

  it("never shows one user's restock to anyone else, and stops caches keeping it", async () => {
    const asha = await signUpByPhone('Asha');
    await order(asha, 'Kibble', 50);
    await order(asha, 'Kibble', 20);
    const mine = await asha.http.get('/home/content').expect(200);
    expect(mine.body.restock.name).toBe('Kibble');
    expect(mine.headers['cache-control']).toBe('private, no-store');
    expect(mine.headers.vary).toMatch(/Authorization/i);

    expect((await home(await signUpByPhone('Stranger'))).restock).toBeNull();
    const anonymous = await api().get('/home/content').expect(200);
    expect(anonymous.body.restock).toBeNull();
    expect(anonymous.headers.vary).toMatch(/Authorization/i);

    await admin.http.patch('/admin/platform/features').send({ marketplace: false }).expect(200);
    expect(await home(asha)).toMatchObject({ bestSellers: [], restock: null });
    await admin.http.patch('/admin/platform/features').send({ marketplace: true }).expect(200);
  });
});
