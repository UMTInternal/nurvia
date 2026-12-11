// Journey 4: the shop. A pet parent buys dog food with a coupon and pays online; the seller (Paw Mart
// Indiranagar, vendor 13) confirms, packs, ships and delivers it; the parent earns points, then returns it with a
// photo; the seller approves, picks it up, restocks it and refunds; points come back off. A second parent pays
// cash on delivery, returns it, and Nurvia staff refund the cash by UPI and record it ("Mark COD refund paid").
import { expect, test } from '@playwright/test';
import { VENDOR_ACCOUNTS } from '../../fixtures/accounts.js';
import { adminUrl, customerApp, notificationsOf, openAdminPanel, openDialog, openVendorPanel, payShopOrderWithMock, rupees, vendorApi, vendorUrl } from './helpers.js';

// The product page for `productName` sold by `sellerName`, as the app finds it: search, then open the product.
async function findProduct(app, productName, sellerName) {
  const list = await app.get('shop/products', { q: productName, limit: 20, sort: 'popular' });
  for (const card of list.items.filter((p) => p.name === productName)) {
    const page = await app.get(`shop/products/${card.slug}`);
    if (page.seller?.businessName === sellerName) return page;
  }
  throw new Error(`${productName} by ${sellerName} is not in the shop`);
}

// The delivery address the app sends, from the saved address on the account (OrderRepo.savedAddress).
async function savedAddress(app) {
  const me = await app.get('users/me');
  const a = me.addresses[0];
  return { name: me.name, phone: me.phone, line1: a.line1, ...(a.line2 && { line2: a.line2 }), city: a.city, state: a.state, pincode: a.pincode };
}

const stockOf = async (app, slug, sku) => (await app.get(`shop/products/${slug}`)).variants.find((v) => v.sku === sku).stock;

async function sellerOrderAction(page, code, button) {
  const row = page.getByRole('row').filter({ hasText: code });
  await row.getByRole('button', { name: button, exact: true }).click();
  return row;
}

test('online order with a coupon: confirm, pack, ship, deliver, points, return with photo, restock, refund', async ({ request, browser }) => {
  test.setTimeout(240_000);
  const shop = VENDOR_ACCOUNTS.shops[0]; // Paw Mart Indiranagar
  const app = await customerApp(request, 24);
  const sellerApi = await vendorApi(request, shop);
  const s = {};

  await test.step('customer browses the shop and adds dog food to the cart', async () => {
    const home = await app.get('shop/home');
    expect(home).toBeTruthy();
    s.product = await findProduct(app, 'Chicken & Veg Adult Dry Food', shop.businessName);
    s.variant = s.product.variants.find((v) => v.label === '3 kg');
    expect(s.variant.stock).toBeGreaterThan(1);
    s.stockBefore = s.variant.stock;
    expect(s.product.returnWindowDays).toBeGreaterThan(0);
    const cart = await app.post('shop/cart/items', { productId: s.product._id, sku: s.variant.sku, qty: 1 });
    expect(JSON.stringify(cart)).toContain(s.variant.sku);
    s.pointsBefore = (await app.get('loyalty/me')).points;
  });

  await test.step('customer applies PAWSOME20 and sees the discount', async () => {
    const items = [{ productId: s.product._id, sku: s.variant.sku, qty: 1 }];
    const bad = await app.post('shop/quote', { items, couponCode: 'DIWALI25' });
    expect(bad.couponError, 'an expired coupon is refused').toBeTruthy();
    s.quote = await app.post('shop/quote', { items, couponCode: 'PAWSOME20' });
    const { pricing } = s.quote;
    expect(pricing.subtotalPaise).toBe(s.variant.pricePaise);
    expect(pricing.discountPaise).toBe(Math.min(Math.round(s.variant.pricePaise * 0.2), 30_000));
    expect(pricing.totalPaise).toBe(pricing.subtotalPaise - pricing.discountPaise + (pricing.deliveryPaise ?? 0));
  });

  await test.step('customer places the order and pays online', async () => {
    const order = await app.post('shop/orders', {
      items: [{ productId: s.product._id, sku: s.variant.sku, qty: 1 }], couponCode: 'PAWSOME20', address: await savedAddress(app), paymentMethod: 'online',
    }, { expectStatus: 201 });
    expect(order.status).toBe('pending_payment');
    expect(order.pricing.totalPaise).toBe(s.quote.pricing.totalPaise);
    s.order = order;
    // Unpaid online orders are invisible to the seller.
    expect((await sellerApi.get('shop/seller/orders', { q: order.code })).items).toHaveLength(0);
    const { paid } = await payShopOrderWithMock(app, order._id);
    expect(paid).toMatchObject({ status: 'placed', payment: { status: 'paid' } });
    expect(await stockOf(app, s.product.slug, s.variant.sku)).toBe(s.stockBefore - 1);
    const cart = await app.get('shop/cart');
    expect(JSON.stringify(cart)).not.toContain(s.variant.sku);
  });

  const sellerPage = await openVendorPanel(browser, shop);
  const customerStatus = async () => (await app.get(`shop/orders/${s.order._id}`)).status;

  await test.step('seller sees the paid order and confirms it', async () => {
    await sellerPage.goto(vendorUrl('/orders'));
    const row = sellerPage.getByRole('row').filter({ hasText: s.order.code });
    await expect(row).toContainText('Chicken & Veg Adult Dry Food');
    await expect(row).toContainText('Paid online');
    await expect(row.getByText('placed', { exact: true })).toBeVisible();
    await sellerOrderAction(sellerPage, s.order.code, 'Confirm');
    await expect(row.getByText('confirmed', { exact: true })).toBeVisible();
    expect(await customerStatus()).toBe('confirmed');
  });

  await test.step('seller packs it (seller API: the panel goes straight from Confirm to Mark shipped)', async () => {
    const packed = await sellerApi.post(`shop/seller/orders/${s.order._id}/status`, { status: 'packed' });
    expect(packed.status).toBe('packed');
    expect(await customerStatus()).toBe('packed');
  });

  await test.step('seller ships and delivers it in the panel', async () => {
    await sellerPage.reload();
    const row = sellerPage.getByRole('row').filter({ hasText: s.order.code });
    await expect(row.getByText('packed', { exact: true })).toBeVisible();
    await sellerOrderAction(sellerPage, s.order.code, 'Mark shipped');
    await expect(row.getByText('shipped', { exact: true })).toBeVisible();
    expect(await customerStatus()).toBe('shipped');
    await sellerOrderAction(sellerPage, s.order.code, 'Mark delivered');
    await expect(row.getByText('delivered', { exact: true })).toBeVisible();
    expect(await customerStatus()).toBe('delivered');
    const titles = (await notificationsOf(app)).filter((n) => n.data?.orderId === s.order._id).map((n) => n.title);
    for (const label of ['confirmed', 'packed', 'out for delivery', 'delivered']) expect(titles).toContain(`Your order ${s.order.code} is ${label}`);
  });

  await test.step('customer earns loyalty points for the delivered order', async () => {
    s.earned = Math.floor(s.order.pricing.totalPaise / 10_000);
    expect(s.earned).toBeGreaterThan(0);
    const loyalty = await app.get('loyalty/me');
    expect(loyalty.points).toBe(s.pointsBefore + s.earned);
    expect(loyalty.recent.some((e) => e.reason === 'order_delivered' && e.ref === s.order._id && e.points === s.earned)).toBe(true);
  });

  await test.step('customer asks to return it as damaged, with a photo', async () => {
    const photo = await app.upload('community');
    const [ret] = await app.post(`shop/orders/${s.order._id}/returns`, {
      items: [{ sku: s.variant.sku, qty: 1 }], reason: 'damaged', details: 'Bag was torn, kibble spilled', photoFileIds: [photo._id],
    }, { expectStatus: 201 });
    expect(ret).toMatchObject({ status: 'requested', orderCode: s.order.code, reason: 'damaged' });
    expect(ret.photos).toHaveLength(1);
    s.ret = ret;
  });

  await test.step('seller approves, collects and restocks the return in the panel', async () => {
    await sellerPage.goto(vendorUrl('/returns'));
    const row = sellerPage.getByRole('row').filter({ hasText: s.ret.code });
    await expect(row).toContainText('Damaged');
    await expect(row).toContainText('Bag was torn, kibble spilled');
    await expect(row.getByRole('link', { name: 'Photo 1' })).toBeVisible();
    await expect(row.getByText('requested', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Approve' }).click();
    await expect(row.getByText('approved', { exact: true })).toBeVisible();
    expect((await app.get(`shop/returns/${s.ret._id}`)).status).toBe('approved');
    await row.getByRole('button', { name: 'Picked up' }).click();
    await expect(row.getByText('picked up', { exact: true })).toBeVisible();
    expect((await app.get(`shop/returns/${s.ret._id}`)).status).toBe('picked_up');
    await row.getByRole('button', { name: 'Received and restock' }).click();
    await expect(row.getByText('received', { exact: true })).toBeVisible();
    await expect(row).toContainText('Restocked');
    expect(await stockOf(app, s.product.slug, s.variant.sku)).toBe(s.stockBefore);
  });

  await test.step('seller refunds it to the original payment', async () => {
    const row = sellerPage.getByRole('row').filter({ hasText: s.ret.code });
    await row.getByRole('button', { name: 'Refund' }).click();
    await openDialog(sellerPage).getByRole('button', { name: 'Issue refund' }).click();
    await expect(openDialog(sellerPage)).toHaveCount(0);
    await expect(row.getByText('refunded', { exact: true })).toBeVisible();
    await expect(row).toContainText(`${rupees(s.order.pricing.totalPaise)} · to original payment · processed`);
  });

  await test.step('customer sees the return refunded, the order refunded and the points taken back', async () => {
    const ret = await app.get(`shop/returns/${s.ret._id}`);
    expect(ret.status).toBe('refunded');
    expect(ret.refund).toMatchObject({ method: 'gateway', status: 'processed', amountPaise: s.order.pricing.totalPaise });
    const order = await app.get(`shop/orders/${s.order._id}`);
    expect(order.payment).toMatchObject({ status: 'refunded', refundedPaise: s.order.pricing.totalPaise });
    const notes = await notificationsOf(app);
    expect(notes.some((n) => n.type === 'shop.return_refunded' && n.data?.returnId === s.ret._id)).toBe(true);
    const loyalty = await app.get('loyalty/me');
    expect(loyalty.recent.some((e) => e.reason === 'earn_reversed' && e.ref === s.order._id && e.points === -s.earned), 'points earned on the refunded order are reversed').toBe(true);
    expect(loyalty.points).toBe(s.pointsBefore);
  });

  await test.step('admin sees the order and the refunded return', async () => {
    const adminPage = await openAdminPanel(browser);
    await adminPage.goto(adminUrl('/shop/returns?status=refunded'));
    const row = adminPage.getByRole('row').filter({ hasText: s.ret.code });
    await expect(row).toContainText(shop.businessName);
    await expect(row).toContainText('Restocked');
    await expect(row).toContainText('Gateway · paid');
    await row.getByRole('link', { name: s.order.code }).click();
    await expect(adminPage.getByText(s.order.code).first()).toBeVisible();
    await expect(adminPage.getByText('delivered', { exact: true }).first()).toBeVisible();
    await expect(adminPage.getByText('refunded', { exact: true }).first()).toBeVisible();
  });
  await app.dispose();
  await sellerApi.dispose();
});

test('cash-on-delivery order returned: admin approves, restocks, refunds and marks the COD refund paid', async ({ request, browser }) => {
  test.setTimeout(240_000);
  const shop = VENDOR_ACCOUNTS.shops[1]; // Pet Bazaar Jayanagar
  const app = await customerApp(request, 25);
  const s = {};

  await test.step('customer orders a harness, cash on delivery', async () => {
    s.product = await findProduct(app, 'Reflective Padded Harness', shop.businessName);
    s.variant = s.product.variants.find((v) => v.label === 'M');
    s.stockBefore = s.variant.stock;
    const order = await app.post('shop/orders', { items: [{ productId: s.product._id, sku: s.variant.sku, qty: 1 }], address: await savedAddress(app), paymentMethod: 'cod' }, { expectStatus: 201 });
    expect(order).toMatchObject({ status: 'placed', paymentMethod: 'cod' });
    expect(order.payment.status).not.toBe('paid');
    s.order = order;
  });

  await test.step('seller confirms, ships and delivers; cash is marked collected on delivery', async () => {
    const sellerPage = await openVendorPanel(browser, shop);
    await sellerPage.goto(vendorUrl('/orders'));
    const row = sellerPage.getByRole('row').filter({ hasText: s.order.code });
    await expect(row).toContainText('Cash on delivery');
    await sellerOrderAction(sellerPage, s.order.code, 'Confirm');
    await expect(row.getByText('confirmed', { exact: true })).toBeVisible();
    await sellerOrderAction(sellerPage, s.order.code, 'Mark shipped');
    await expect(row.getByText('shipped', { exact: true })).toBeVisible();
    await sellerOrderAction(sellerPage, s.order.code, 'Mark delivered');
    await expect(row.getByText('delivered', { exact: true })).toBeVisible();
    await expect(row).toContainText('Payment paid');
    const order = await app.get(`shop/orders/${s.order._id}`);
    expect(order).toMatchObject({ status: 'delivered', payment: { status: 'paid' } });
  });

  await test.step('customer returns it', async () => {
    const [ret] = await app.post(`shop/orders/${s.order._id}/returns`, { items: [{ sku: s.variant.sku, qty: 1 }], reason: 'wrong_item', details: 'Ordered M, got a different colour' }, { expectStatus: 201 });
    s.ret = ret;
  });

  const adminPage = await openAdminPanel(browser);
  const decide = async (action, note, { restock } = {}) => {
    const row = adminPage.getByRole('row').filter({ hasText: s.ret.code });
    await row.getByRole('button', { name: 'Decide…' }).click();
    const dialog = openDialog(adminPage);
    await dialog.getByLabel('Decision').selectOption(action);
    if (restock !== undefined) await dialog.getByLabel('Put the items back in stock').setChecked(restock);
    await dialog.getByLabel(/^Note/).fill(note);
    await dialog.getByRole('button', { name: 'Save decision' }).click();
    await expect(dialog).toHaveCount(0);
    return row;
  };

  await test.step('admin approves the return and records it received and restocked', async () => {
    await adminPage.goto(adminUrl('/shop/returns'));
    const row = adminPage.getByRole('row').filter({ hasText: s.ret.code });
    await expect(row).toContainText('wrong item');
    await expect(row.getByText('requested', { exact: true })).toBeVisible();
    await decide('approve', 'Seller sent the wrong colour');
    await expect(row.getByText('approved', { exact: true })).toBeVisible();
    expect((await app.get(`shop/returns/${s.ret._id}`)).status).toBe('approved');
    await decide('mark_received', 'Courier brought it back', { restock: true });
    await expect(row.getByText('received', { exact: true })).toBeVisible();
    await expect(row).toContainText('Restocked');
    expect(await stockOf(app, s.product.slug, s.variant.sku)).toBe(s.stockBefore);
  });

  await test.step('admin refunds it: a manual COD refund waits to be paid', async () => {
    const row = await decide('refund', 'Refund by UPI');
    await expect(row.getByText('refunded', { exact: true })).toBeVisible();
    await expect(row).toContainText(`${rupees(s.order.pricing.totalPaise)}`);
    await expect(row).toContainText('COD (manual) · pending');
    const ret = await app.get(`shop/returns/${s.ret._id}`);
    expect(ret.refund).toMatchObject({ method: 'manual', status: 'pending', amountPaise: s.order.pricing.totalPaise });
  });

  await test.step('admin records the UPI transfer with "Mark COD refund paid"', async () => {
    const row = adminPage.getByRole('row').filter({ hasText: s.ret.code });
    await row.getByRole('button', { name: 'Mark COD refund paid' }).click();
    const dialog = openDialog(adminPage);
    await dialog.getByLabel('UPI / bank reference (UTR)').fill('UTR4471200981');
    await dialog.getByRole('button', { name: `Mark ${rupees(s.order.pricing.totalPaise)} paid` }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toContainText('COD (manual) · paid');
    await expect(row).toContainText('UTR4471200981');
    await expect(row.getByRole('button', { name: 'Mark COD refund paid' })).toHaveCount(0);
  });

  await test.step('customer sees the refund paid', async () => {
    const ret = await app.get(`shop/returns/${s.ret._id}`);
    expect(ret).toMatchObject({ status: 'refunded', refund: { status: 'processed', refundId: 'UTR4471200981' } });
    const notes = await notificationsOf(app);
    expect(notes.some((n) => n.title === 'Refund paid' && n.data?.returnId === s.ret._id)).toBe(true);
  });
  await app.dispose();
});
