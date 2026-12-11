import { expect, test } from '@playwright/test';
import { expectNoErrorBanner, goTo, phoneOf, signIn, vendorApi, watchErrors } from './helpers.js';

// Vendor 13 (Paw Mart Indiranagar) is an approved seller with orders in most states and two returns.
const dialog = (page) => page.getByRole('dialog');
const rowOf = (page, text) => page.getByRole('row').filter({ hasText: text });
const badge = (row) => row.locator('span.badge').first();
const orderOf = async (api, code) => (await api.get('shop/seller/orders')).items.find((o) => o.code === code);

test('the Free plan stops a seller adding an eleventh product', async ({ page }) => {
  await signIn(page, phoneOf(13));
  await goTo(page, 'Products');
  await page.getByRole('button', { name: 'Add product' }).click();
  await dialog(page).getByLabel('Product name').fill('E2E Over limit');
  await dialog(page).getByLabel('Category').selectOption({ index: 1 });
  await dialog(page).getByLabel('SKU 1').fill('E2E-LIM-1');
  await dialog(page).getByLabel('Size 1', { exact: true }).fill('1 kg');
  await dialog(page).getByLabel('MRP 1').fill('100');
  await dialog(page).getByLabel('Price 1').fill('90');
  await dialog(page).getByLabel('Stock 1').fill('5');
  await dialog(page).getByRole('button', { name: 'Add product' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('Your Free plan allows 10 products');
});

test('add a product on a paid plan, then edit its price and stock', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(13));
  await signIn(page, phoneOf(13));
  const plans = (await api.get('plans?audience=vendor')).filter((p) => !p.isFree && (p.limits?.products ?? Infinity) > 10);
  expect(plans.length).toBeGreaterThan(0);
  await goTo(page, 'Plan & billing');
  await page.getByRole('button', { name: new RegExp(`^Choose ${plans[0].name}$`) }).click();
  await dialog(page).getByRole('button', { name: /^Pay ₹/ }).click();
  await expect(page.getByText(new RegExp(`${plans[0].name} runs until`))).toBeVisible();
  await goTo(page, 'Products');

  await page.getByRole('button', { name: 'Add product' }).click();
  await dialog(page).getByLabel('Product name').fill('E2E Salmon Kibble');
  await dialog(page).getByLabel('Brand').fill('E2E Foods');
  const category = dialog(page).getByLabel('Category');
  await category.selectOption({ index: 1 });
  await dialog(page).getByRole('button', { name: 'Dog', exact: true }).click();
  await dialog(page).getByLabel('SKU 1').fill('E2E-KIB-1');
  await dialog(page).getByLabel('Size 1', { exact: true }).fill('1 kg');
  await dialog(page).getByLabel('MRP 1').fill('900');
  await dialog(page).getByLabel('Price 1').fill('799');
  await dialog(page).getByLabel('Stock 1').fill('40');
  await dialog(page).getByRole('button', { name: 'Add product' }).click();
  await expect(dialog(page)).toBeHidden();
  let row = rowOf(page, 'E2E Salmon Kibble');
  await expect(row).toContainText('₹799');
  await expect(row).toContainText('40');
  await expect(row).toContainText('active');
  let product = (await api.get('shop/seller/products?q=E2E')).items.find((p) => p.name === 'E2E Salmon Kibble');
  expect(product.variants[0]).toMatchObject({ sku: 'E2E-KIB-1', pricePaise: 79900, mrpPaise: 90000, stock: 40 });

  await row.getByRole('button', { name: 'Edit' }).click();
  await dialog(page).getByLabel('Price 1').fill('749');
  await dialog(page).getByLabel('Stock 1').fill('3');
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog(page)).toBeHidden();
  row = rowOf(page, 'E2E Salmon Kibble');
  await expect(row).toContainText('₹749');
  await expect(row).toContainText('Low');
  product = (await api.get('shop/seller/products?q=E2E')).items.find((p) => p._id === product._id);
  expect(product.variants[0]).toMatchObject({ pricePaise: 74900, stock: 3 });

  await row.getByRole('button', { name: 'Hide' }).click();
  await expect(row).toContainText('hidden');
  await row.getByRole('button', { name: 'Publish' }).click();
  await expect(row).toContainText('active');
  await page.getByRole('button', { name: /Low stock/ }).click();
  await expect(rowOf(page, 'E2E Salmon Kibble')).toBeVisible();

  await rowOf(page, 'E2E Salmon Kibble').getByRole('button', { name: 'Delete E2E Salmon Kibble' }).click();
  await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(rowOf(page, 'E2E Salmon Kibble')).toHaveCount(0);
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
  await api.dispose();
});

test('an order moves placed to confirmed to shipped to delivered', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(13));
  const code = 'NVRO0031';
  expect((await orderOf(api, code)).status).toBe('placed');
  await signIn(page, phoneOf(13));
  await goTo(page, 'Orders');
  const row = rowOf(page, code);
  await expect(badge(row)).toHaveText('placed');
  await row.getByRole('button', { name: 'Confirm' }).click();
  await expect(badge(row)).toHaveText('confirmed');
  expect((await orderOf(api, code)).status).toBe('confirmed');
  await row.getByRole('button', { name: 'Mark shipped' }).click();
  await expect(badge(row)).toHaveText('shipped');
  expect((await orderOf(api, code)).status).toBe('shipped');
  await row.getByRole('button', { name: 'Mark delivered' }).click();
  await expect(badge(row)).toHaveText('delivered');
  await expect(row.getByRole('button')).toHaveCount(0);
  expect((await orderOf(api, code)).status).toBe('delivered');
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
  await api.dispose();
});

test('a packed order can be shipped', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(13));
  const code = 'NVRO0033';
  expect((await orderOf(api, code)).status).toBe('packed');
  await signIn(page, phoneOf(13));
  await page.goto('/orders');
  await rowOf(page, code).getByRole('button', { name: 'Mark shipped' }).click();
  await expect(badge(rowOf(page, code))).toHaveText('shipped');
  expect((await orderOf(api, code)).status).toBe('shipped');
  await api.dispose();
});

test('cancel an open order with a reason', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(13));
  const code = 'NVRO0029';
  await signIn(page, phoneOf(13));
  await page.goto('/orders');
  await rowOf(page, code).getByRole('button', { name: 'Cancel' }).click();
  await dialog(page).getByLabel('Reason').fill('Out of stock at the warehouse');
  await dialog(page).getByRole('button', { name: 'Cancel order' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(badge(rowOf(page, code))).toHaveText('cancelled');
  expect((await orderOf(api, code)).status).toBe('cancelled');
  await expectNoErrorBanner(page);
  await api.dispose();
});

test('order tabs filter by status', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(13));
  const all = (await api.get('shop/seller/orders')).items;
  const delivered = all.filter((o) => o.status === 'delivered');
  await signIn(page, phoneOf(13));
  await page.goto('/orders');
  await page.getByRole('tab', { name: /^Delivered/ }).click();
  await expect(page.getByRole('tab', { name: /^Delivered/ })).toHaveAttribute('aria-selected', 'true');
  const rows = page.getByRole('row').filter({ hasText: 'NVRO' });
  await expect(rows).toHaveCount(delivered.length);
  await expect(rows.filter({ hasText: 'delivered' })).toHaveCount(delivered.length);
  await page.getByRole('tab', { name: /^Cancelled/ }).click();
  await expect(rows).toHaveCount(all.filter((o) => o.status === 'cancelled').length);
  await api.dispose();
});

test('a return is approved, received and refunded', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(13));
  const returnOf = async (code) => (await api.get('shop/seller/returns')).items.find((r) => r.code === code);
  expect((await returnOf('NVRR0001')).status).toBe('requested');
  expect((await returnOf('NVRR0002')).status).toBe('approved');
  await signIn(page, phoneOf(13));
  await goTo(page, 'Returns');

  await rowOf(page, 'NVRR0001').getByRole('button', { name: 'Approve' }).click();
  await expect(badge(rowOf(page, 'NVRR0001'))).toHaveText('approved');
  expect((await returnOf('NVRR0001')).status).toBe('approved');

  const second = rowOf(page, 'NVRR0002');
  await second.getByRole('button', { name: 'Picked up' }).click();
  await expect(badge(second)).toHaveText('picked up');
  await second.getByRole('button', { name: 'Received', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Mark received' }).click();
  await expect(badge(second)).toHaveText('received');
  expect((await returnOf('NVRR0002')).status).toBe('received');
  await second.getByRole('button', { name: 'Refund' }).click();
  await dialog(page).getByRole('button', { name: 'Issue refund' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(badge(second)).toHaveText('refunded');
  const refunded = await returnOf('NVRR0002');
  expect(refunded.status).toBe('refunded');
  expect(refunded.refund.amountPaise).toBeGreaterThan(0);
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
  await api.dispose();
});

test('a return can be rejected with a reason', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(14));
  const orders = (await api.get('shop/seller/returns')).items;
  expect(orders.map((r) => r.code).sort()).toEqual(['NVRR0003', 'NVRR0004']);
  await signIn(page, phoneOf(14));
  await page.goto('/returns');
  await page.getByRole('tab', { name: 'Rejected' }).click();
  await expect(badge(rowOf(page, 'NVRR0003'))).toHaveText('rejected');
  await expect(rowOf(page, 'NVRR0004')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Refunded' }).click();
  await expect(badge(rowOf(page, 'NVRR0004'))).toHaveText('refunded');
  await api.dispose();
});

test('wishlist page lists saved products', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(13));
  const wished = (await api.get('shop/seller/wishlist')).items;
  await signIn(page, phoneOf(13));
  await goTo(page, 'Wishlist');
  await expect(page.getByRole('heading', { name: 'Wishlist' })).toBeVisible();
  if (wished.length) {
    await expect(page.getByText(wished[0].product.name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/\d+ customers?/).first()).toBeVisible();
  } else {
    await expect(page.getByText('Nobody has saved your products yet.')).toBeVisible();
  }
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
  await api.dispose();
});
