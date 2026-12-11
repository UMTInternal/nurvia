// Marketplace data: each approved seller's catalogue, coupons, ~40 orders in every status (online and cash on
// delivery), four returns, a delivery partner with assignments, and the loyalty ledger.
import { Category } from '../src/modules/categories/category.model.js';
import { DeliveryAssignment, DeliveryPartner } from '../src/modules/delivery/delivery.model.js';
import { LoyaltyConfig, LoyaltyEntry, Referral } from '../src/modules/loyalty/loyalty.model.js';
import { Coupon, Product, ShopOrder } from '../src/modules/shop/shop.model.js';
import { ProductReview, ReturnRequest } from '../src/modules/shop/aftercare.model.js';
import { User } from '../src/modules/users/user.model.js';
import { COUPONS, PRODUCT_TEMPLATES } from './realistic-data.js';
import { DAY, daysAgo } from './realistic-people.js';

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const COUPON_RULES = {
  WELCOME10: (sub) => Math.min(Math.round(sub * 0.1), 20_000),
  PAWS100: (sub) => (sub >= 99_900 ? 10_000 : 0),
  PAWSOME20: (sub) => (sub >= 79_900 ? Math.min(Math.round(sub * 0.2), 30_000) : 0),
  FREESHIP: (sub) => (sub >= 49_900 ? 4_900 : 0),
};
// [order status, payment method, delivery method, how many]. 40 in all, delivered ones first so customers 1-3 get them.
const ORDER_PLAN = [
  ['delivered', 'online', 'delivery', 12], ['delivered', 'cod', 'delivery', 6], ['delivered', 'online', 'pickup', 1],
  ['shipped', 'online', 'delivery', 2], ['shipped', 'cod', 'delivery', 2], ['confirmed', 'online', 'delivery', 4],
  ['placed', 'cod', 'delivery', 2], ['placed', 'online', 'delivery', 2], ['packed', 'online', 'delivery', 2],
  ['pending_payment', 'online', 'delivery', 2], ['cancelled', 'online', 'delivery', 2], ['cancelled', 'cod', 'delivery', 2],
  ['ready_for_pickup', 'online', 'pickup', 1],
];
const CHAIN = { delivery: ['placed', 'confirmed', 'packed', 'shipped', 'delivered'], pickup: ['placed', 'confirmed', 'ready_for_pickup', 'delivered'] };

export async function seedCoupons() {
  await Coupon.create(COUPONS.map(({ expiresDaysAgo, ...c }) => ({ ...c, ...(expiresDaysAgo && { expiresAt: daysAgo(expiresDaysAgo) }) })));
}

export async function seedCatalogues(sellers) {
  const cats = new Map((await Category.find({ kind: 'product' }).lean()).map((c) => [c.slug, c._id]));
  const products = await Product.create(
    sellers.flatMap((s, si) => PRODUCT_TEMPLATES.map(([name, brand, cat, petTypes, kind, color, accent, variants], i) => ({
      seller: s.vendor._id, name, brand, slug: `${slugify(name)}-s${si + 1}`, category: cats.get(cat), petTypes, art: { kind, color, accent },
      ratingAvg: 4.2 + ((i + si) % 7) / 10, ratingCount: 20 + i * 7, soldCount: 40 + i * 13, featured: i % 5 === 0, highlights: ['Vet approved', 'Free delivery above Rs 499'],
      description: `${name} by ${brand}, sold by ${s.vendor.businessName}.`,
      variants: variants.map(([label, mrp, price, stock], v) => ({ sku: `${brand.slice(0, 3).toUpperCase()}-S${si + 1}-${i + 1}-${v + 1}`, label, mrpPaise: mrp * 100, pricePaise: price * 100, stock })),
      tags: [cat, ...petTypes], gstRate: cat === 'health-care' ? 12 : 18,
    }))),
  );
  return products;
}

function buildOrder(rng, n, [status, method, fulfilMethod], user, seller, products) {
  const picks = [...new Set(Array.from({ length: rng.between(1, 3) }, () => rng.int(products.length)))].map((i) => products[i]);
  const items = picks.map((p) => {
    const inStock = p.variants.filter((v) => v.stock > 0);
    const v = rng.pick(inStock.length ? inStock : p.variants);
    return {
      product: p._id, seller: seller._id, sku: v.sku, name: p.name, slug: p.slug, variantLabel: v.label, art: p.art, brand: p.brand,
      mrpPaise: v.mrpPaise, pricePaise: v.pricePaise, qty: rng.between(1, 2), category: p.category, returnable: true, hsn: '2309', gstRate: p.gstRate, commissionPct: 12,
    };
  });
  const subtotal = items.reduce((s, i) => s + i.pricePaise * i.qty, 0);
  const couponCode = rng.chance(0.35) ? rng.pick(Object.keys(COUPON_RULES)) : undefined;
  const discount = couponCode ? COUPON_RULES[couponCode](subtotal) : 0;
  const deliveryPaise = fulfilMethod === 'pickup' || subtotal >= 49_900 ? 0 : 4_900;
  const total = subtotal - discount + deliveryPaise;

  const age = { delivered: rng.between(2, 45), shipped: 1, confirmed: 1, packed: 1, placed: 0.3, ready_for_pickup: 0.5, pending_payment: 0.02, cancelled: rng.between(2, 15) }[status];
  const created = daysAgo(age);
  const chain = CHAIN[fulfilMethod];
  const reached = status === 'pending_payment' ? [] : status === 'cancelled' ? ['placed'] : chain.slice(0, chain.indexOf(status) + 1);
  const history = [...(status === 'pending_payment' ? [{ status: 'pending_payment' }] : []), ...reached.map((s, k) => ({ status: s, at: new Date(created.getTime() + k * 4 * 3_600_000) })), ...(status === 'cancelled' ? [{ status: 'cancelled', at: new Date(created.getTime() + 2 * 3_600_000), note: 'Cancelled by customer' }] : [])];
  const deliveredAt = status === 'delivered' ? new Date(created.getTime() + 2 * DAY) : undefined;

  const refunded = status === 'cancelled' && method === 'online';
  const payment = method === 'cod'
    ? (status === 'delivered' ? { status: 'paid', gateway: 'cod', amountPaise: total, paidAt: deliveredAt } : { status: 'unpaid', amountPaise: total })
    : status === 'pending_payment'
      ? { status: 'pending', gateway: 'mock', orderId: `order_mock_o${n}`, amountPaise: total }
      : { status: refunded ? 'refunded' : 'paid', gateway: 'mock', orderId: `order_mock_o${n}`, paymentId: `pay_mock_o${n}`, amountPaise: total, paidAt: created,
        ...(refunded && { refundId: `rfnd_mock_o${n}`, refundedAt: new Date(created.getTime() + 3 * 3_600_000), refundedPaise: total, refunds: [{ amountPaise: total, refundId: `rfnd_mock_o${n}`, status: 'processed', reason: 'Order cancelled' }] }) };
  const a = user.addresses[0];
  return {
    code: `NVRO${String(n).padStart(4, '0')}`, user: user._id, items, paymentMethod: method, status, statusHistory: history, deliveredAt, payment,
    fulfilments: [{ seller: seller._id, method: fulfilMethod, deliveryPaise, status, statusHistory: history, deliveredAt }],
    address: { name: user.name, phone: user.phone, line1: a.line1, city: a.city, state: a.state, pincode: a.pincode, lat: a.location.coordinates[1], lng: a.location.coordinates[0] },
    pricing: { mrpTotalPaise: items.reduce((s, i) => s + i.mrpPaise * i.qty, 0), subtotalPaise: subtotal, discountPaise: discount, deliveryPaise, totalPaise: total, couponCode },
    stockReleased: status === 'cancelled', createdAt: created,
  };
}

export async function seedOrders(rng, { customers, vendors, products }) {
  const sellers = vendors.filter((v) => v.kind === 'shop');
  const productsOf = (seller) => products.filter((p) => String(p.seller) === String(seller.vendor._id));
  const docs = [];
  let n = 0;
  for (const spec of ORDER_PLAN) {
    for (let k = 0; k < spec[3]; k += 1) {
      const ci = n < 6 ? [0, 0, 0, 1, 1, 2][n] : n % 7 === 6 ? 30 + (n % 6) : Math.min(29, Math.floor(rng.rand() ** 1.4 * 30));
      const user = customers[ci];
      const seller = user.city === 'Indore' ? sellers[2] : sellers[n % 2];
      n += 1;
      docs.push(buildOrder(rng, n, spec, user, seller.vendor, productsOf(seller)));
    }
  }
  // Customer 1 spent 100 loyalty points on their third order (Nurvia funds the discount).
  Object.assign(docs[2].pricing, { pointsRedeemed: 100, pointsDiscountPaise: 10_000, totalPaise: docs[2].pricing.totalPaise - 10_000 });
  docs[2].payment.amountPaise = docs[2].pricing.totalPaise;
  return ShopOrder.create(docs);
}

const RETURN_PLAN = [
  { order: 0, status: 'requested', reason: 'damaged', details: 'The pack arrived torn and kibble was spilling out.' },
  { order: 2, status: 'approved', reason: 'wrong_item', details: 'Ordered the 3 kg bag but received 1.2 kg.' },
  { order: 3, status: 'rejected', reason: 'pet_did_not_like', details: 'My dog did not eat it.', note: 'Opened food cannot be returned.' },
  { order: 5, status: 'refunded', reason: 'expired', details: 'Best before date was last month.' },
];
export async function seedReturnsAndReviews(rng, orders) {
  const returns = RETURN_PLAN.map((r, i) => {
    const order = orders[r.order];
    const item = order.items[0];
    const refunded = r.status === 'refunded';
    return {
      code: `NVRR${String(i + 1).padStart(4, '0')}`, order: order._id, orderCode: order.code, user: order.user, seller: item.seller,
      items: [{ product: item.product, sku: item.sku, name: item.name, variantLabel: item.variantLabel, qty: 1, pricePaise: item.pricePaise }],
      reason: r.reason, details: r.details, status: r.status,
      statusHistory: [{ status: 'requested', by: order.user }, ...(r.status !== 'requested' ? [{ status: r.status, note: r.note }] : [])],
      refund: refunded ? { amountPaise: item.pricePaise, method: order.paymentMethod === 'cod' ? 'manual' : 'gateway', status: 'processed', refundId: 'rfnd_mock_ret1', at: daysAgo(1) } : { status: 'none' },
      restocked: refunded, createdAt: daysAgo(4 - i),
    };
  });
  await ReturnRequest.create(returns);
  const refundedOrder = orders[RETURN_PLAN.find((r) => r.status === 'refunded').order];
  await ShopOrder.updateOne({ _id: refundedOrder._id }, { $inc: { 'payment.refundedPaise': refundedOrder.items[0].pricePaise }, $push: { 'payment.refunds': { amountPaise: refundedOrder.items[0].pricePaise, refundId: 'rfnd_mock_ret1', status: 'processed', reason: 'Return refunded' } } });

  const delivered = orders.filter((o) => o.status === 'delivered').slice(0, 10);
  await ProductReview.create(delivered.map((o, i) => ({
    product: o.items[0].product, order: o._id, author: o.user, rating: [5, 4, 5, 3, 5, 4, 2, 5, 4, 5][i], title: ['Great quality', 'Worth the price', 'My dog loves it', 'Okay', 'Excellent', 'Good', 'Not for us', 'Fast delivery', 'Good value', 'Repeat buy'][i],
    text: 'Arrived well packed and on time.',
  })));
  return returns.length;
}

export async function seedDelivery(orders, vendors) {
  const partner = await DeliveryPartner.create({
    name: 'Ramesh Kumar', phone: '+919500000001', email: 'ramesh.rider@nurvia.local', city: 'Bengaluru', vehicleType: 'Bike', vehicleNumber: 'KA 01 AB 1234',
    status: 'approved', availability: 'available', completedDeliveries: 42, activeAssignments: 2, reviewedAt: daysAgo(40),
  });
  const shipped = orders.filter((o) => o.status === 'shipped' && o.address.city === 'Bengaluru').slice(0, 2);
  await DeliveryAssignment.create(shipped.map((o, i) => ({
    code: `NVRD${String(i + 1).padStart(4, '0')}`, order: o._id, partner: partner._id, city: 'Bengaluru',
    pickupAddress: vendors.find((v) => String(v.vendor._id) === String(o.items[0].seller)).vendor.address.line1, dropAddress: `${o.address.line1}, ${o.address.pincode}`,
    distanceKm: 4 + i * 2, feePaise: 4000, codAmountPaise: o.paymentMethod === 'cod' ? o.pricing.totalPaise : 0, status: i ? 'assigned' : 'picked_up',
    timeline: [{ status: 'assigned' }, ...(i ? [] : [{ status: 'picked_up' }])],
  })));
}

// Points move only with a ledger entry. Balances are the sum of each customer's entries.
export async function seedLoyalty(customers, bookings, orders) {
  await LoyaltyConfig.updateOne({ key: 'default' }, { $setOnInsert: { enabled: true } }, { upsert: true });
  const entries = [];
  for (const b of bookings.filter((x) => x.status === 'completed').slice(0, 20)) {
    entries.push({ user: b.user, points: Math.max(1, Math.round(b.payment.amountPaise / 10_000)), reason: 'booking_completed', refType: 'booking', ref: b._id });
  }
  for (const o of orders.filter((x) => x.status === 'delivered').slice(0, 10)) {
    entries.push({ user: o.user, points: Math.max(1, Math.round(o.pricing.totalPaise / 10_000)), reason: 'order_delivered', refType: 'shop_order', ref: o._id });
  }
  const pairs = [[0, 5], [1, 10], [0, 20]];
  for (const [r, e] of pairs) {
    const referral = await Referral.create({ referrer: customers[r]._id, referee: customers[e]._id, code: `NURV${r + 1}`, status: 'rewarded', rewardedAt: daysAgo(10), qualifyingRef: { type: 'booking' } });
    entries.push({ user: customers[r]._id, points: 100, reason: 'referral_referrer', refType: 'referral', ref: referral._id }, { user: customers[e]._id, points: 50, reason: 'referral_referee', refType: 'referral', ref: referral._id });
  }
  entries.push({ user: customers[0]._id, points: 200, reason: 'admin_adjust', note: 'Goodwill credit for a delayed order' });
  entries.push({ user: customers[0]._id, points: -100, reason: 'redeemed', refType: 'shop_order', ref: orders[2]._id });
  await LoyaltyEntry.create(entries);
  const totals = new Map();
  for (const e of entries) totals.set(String(e.user), (totals.get(String(e.user)) ?? 0) + e.points);
  for (const [id, points] of totals) await User.updateOne({ _id: id }, { loyaltyPoints: Math.max(0, points) });
  for (const r of [0, 1]) await User.updateOne({ _id: customers[r]._id }, { referralCode: `NURV${r + 1}` });
  return totals.size;
}
