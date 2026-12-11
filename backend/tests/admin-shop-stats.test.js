import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { localParts, localToUtc } from '../src/common/time.js';
import { ReturnRequest } from '../src/modules/shop/aftercare.model.js';
import { ShopOrder } from '../src/modules/shop/shop.model.js';
import { Vendor } from '../src/modules/vendors/vendor.model.js';
import { createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

const id = () => new mongoose.Types.ObjectId();
const DAY = 86_400_000;
let admin, member, today;

let seq = 0;
const order = (createdAt, status, lines, extra = {}) => ({
  code: `ODT${seq++}`,
  user: id(),
  items: lines.map(([pricePaise, qty, cancelled = false]) => ({ product: id(), seller: id(), sku: 'S', pricePaise, qty, cancelled })),
  address: { name: 'A', phone: '+919800000000', line1: '1', city: 'Bengaluru', pincode: '560001' },
  // Coupon and delivery make the total differ from the merchandise value.
  pricing: { subtotalPaise: 1000, discountPaise: 100, deliveryPaise: 4900, totalPaise: 5800 },
  paymentMethod: 'cod',
  status,
  createdAt,
  ...extra,
});
const ret = (status, extra = {}) => ({ code: `RT${seq++}`, order: id(), user: id(), seller: id(), reason: 'damaged', status, ...extra });
const seller = (status) => ({
  owner: id(), businessName: `Shop ${seq++}`, address: { line1: '1', city: 'Bengaluru' },
  location: { type: 'Point', coordinates: [77.59, 12.97] }, seller: { status },
});

async function seed(tenant) {
  await tenantRun(async () => {
    await Vendor.create([seller('submitted'), seller('submitted'), seller('approved'), seller('rejected'), seller('none')]);
    await ShopOrder.create([
      order(today, 'placed', [[500, 2], [300, 1, true]]),
      order(today, 'delivered', [[700, 1]], { paymentMethod: 'online' }),
      order(today, 'pending_payment', [[900, 1]], { paymentMethod: 'online' }),
      order(today, 'cancelled', [[900, 1, true]]),
      // One minute before local midnight belongs to the previous local day.
      order(new Date(today.getTime() - 60_000), 'confirmed', [[250, 4]]),
    ]);
    await ReturnRequest.create([
      ret('requested'), ret('approved'), ret('picked_up'), ret('received'),
      ret('refunded', { refund: { method: 'manual', status: 'pending' } }),
      ret('refunded', { refund: { method: 'manual', status: 'processed' } }),
      ret('refunded', { refund: { method: 'gateway', status: 'pending' } }),
      ret('rejected'),
      ret('cancelled', { createdAt: new Date(today.getTime() - DAY) }),
    ]);
  }, tenant);
}

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  member = await signUpByPhone('Asha');
  today = localToUtc(localParts(new Date()).date);
  await seed('nurvia');
  await seed('store-b'); // must never show up in nurvia's figures
});
afterAll(stopDb);

describe('admin shop figures', () => {
  it('counts sellers awaiting review and returns awaiting action in the badges', async () => {
    const { body } = await admin.http.get('/admin/badges').expect(200);
    expect(body.sellers).toEqual({ awaitingReview: 2 });
    expect(body.shopReturns).toEqual({ awaitingAction: 5 });
    await member.http.get('/admin/badges').expect(403);
  });

  it("counts today's orders and returns in the overview", async () => {
    const { body } = await admin.http.get('/admin/overview').expect(200);
    expect(body.shopOrdersToday).toEqual({ placed: 2 });
    expect(body.shopReturnsToday).toEqual({ requested: 8 });
  });

  it('gives daily order and GMV series by local date within the range', async () => {
    const day = localParts(today).date;
    const before = localParts(new Date(today.getTime() - DAY)).date;
    const all = (await admin.http.get('/admin/analytics').expect(200)).body;
    expect(all.series.shopOrders).toEqual([{ date: before, count: 1 }, { date: day, count: 2 }]);
    expect(all.shopGmv).toEqual([{ date: before, amountPaise: 1000 }, { date: day, amountPaise: 1700 }]);

    const query = new URLSearchParams({ from: today.toISOString(), to: new Date(today.getTime() + DAY).toISOString() });
    const ranged = (await admin.http.get(`/admin/analytics?${query}`).expect(200)).body;
    expect(ranged.shopGmv).toEqual([{ date: day, amountPaise: 1700 }]);
  });
});
