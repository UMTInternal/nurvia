// Journey 5: new partners. A groomer signs up in the vendor panel with a phone Nurvia has never seen, registers
// the business, uploads KYC; Nurvia verifies the licence and approves; the groomer adds a service and a pet parent
// books it. Then a new pet shop applies to sell, lists a product, Nurvia approves the seller, and the product
// shows up in the customer shop.
import { expect, test } from '@playwright/test';
import { ADMIN } from '../../fixtures/accounts.js';
import {
  TINY_PNG, adminApi, adminUrl, bookThroughApp, customerApp, firstFreeSlot, firstPet, openAdminPanel, openDialog, registerNewPhone, vendorUrl,
} from './helpers.js';
import { PANEL_URLS } from '../../ports.js';

const stamp = Date.now().toString(36).slice(-4);

test('a new groomer signs up, completes KYC, is approved, adds a service and gets booked', async ({ request, browser }) => {
  test.setTimeout(240_000);
  const phone = '9712340001';
  const business = `Wag & Wash Studio ${stamp}`;
  const page = await (await browser.newContext()).newPage();

  await test.step('signs up with a new number in the vendor panel', async () => {
    await page.goto(PANEL_URLS.vendor, { waitUntil: 'networkidle' });
    await page.getByLabel('Mobile number').fill(phone);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('6-digit code').fill('123456');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
    await page.getByLabel('Your name').fill('Nisha Kulkarni');
    await page.getByLabel(/I agree to the Nurvia Terms/).check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: /Register your business/ })).toBeVisible();
  });

  await test.step('registers the business', async () => {
    await expect(page.getByLabel('Owner / contact person')).toHaveValue('Nisha Kulkarni');
    await page.getByLabel('Business name').fill(business);
    await page.getByRole('button', { name: 'Groomer', exact: true }).click();
    await page.getByRole('combobox', { name: 'Address' }).fill('12 CMH Road');
    await page.getByLabel('Area / locality').fill('Indiranagar');
    await page.getByLabel('City', { exact: true }).fill('Bengaluru');
    await page.getByLabel('PIN code').fill('560038');
    await expect(page.getByText(/map pin will be placed in the centre of Bengaluru/)).toBeVisible();
    await page.getByRole('button', { name: 'Create business profile' }).click();
    await expect(page.getByText('Not visible to customers')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('status').filter({ hasText: 'Awaiting approval' })).toBeVisible();
  });

  await test.step('uploads KYC documents and submits them', async () => {
    await page.goto(vendorUrl('/documents'));
    await page.getByLabel('PAN').fill('ABCPK1234L');
    await page.getByLabel('Document type').selectOption('shop_license');
    await page.getByLabel(/Upload PDF or photo/).setInputFiles({ name: 'trade-licence.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.getByRole('listitem').filter({ hasText: 'trade-licence.png' })).toContainText('Trade licence (BBMP / municipal)');
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page.getByText('submitted', { exact: true })).toBeVisible();
    await expect(page.getByText(/These are with the Nurvia team now/)).toBeVisible();
  });

  const admin = await openAdminPanel(browser);
  await test.step('admin finds the application in Vendor verification, verifies the licence and approves', async () => {
    await admin.goto(adminUrl('/vendors'));
    await admin.getByRole('link', { name: business }).click();
    await expect(admin.getByRole('heading', { name: business })).toBeVisible();
    await expect(admin.getByRole('heading', { name: 'Review this application' })).toBeVisible();
    await admin.getByRole('button', { name: 'Matches the register' }).click();
    await openDialog(admin).getByRole('button', { name: 'Mark verified' }).click();
    await expect(openDialog(admin)).toHaveCount(0);
    await expect(admin.getByText('Licence verified').first()).toBeVisible();
    await admin.getByRole('button', { name: 'Approve and go live' }).first().click();
    await openDialog(admin).getByRole('button', { name: 'Approve and go live' }).click();
    await expect(openDialog(admin)).toHaveCount(0);
    await expect(admin.getByText('active', { exact: true }).first()).toBeVisible();
    await expect(admin.getByText('approved', { exact: true }).first()).toBeVisible();
  });

  await test.step('the groomer sees the full workspace, live', async () => {
    await page.reload();
    await expect(page.getByText('Live on Nurvia')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Awaiting approval' })).toHaveCount(0);
    for (const nav of ['Bookings', 'Calendar', 'Services & prices', 'Earnings', 'Products']) await expect(page.getByRole('link', { name: nav })).toBeVisible();
  });

  await test.step('adds a service', async () => {
    await page.goto(vendorUrl('/services'));
    await page.getByRole('button', { name: 'Add service' }).click();
    const dialog = openDialog(page);
    await dialog.getByLabel('Name').fill('Puppy first groom');
    await dialog.getByLabel('Price (₹)').fill('899');
    await dialog.getByLabel('Duration (minutes)').fill('60');
    await dialog.getByRole('button', { name: 'Add service' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: 'Puppy first groom' })).toContainText('₹899');
  });

  await test.step('a pet parent finds the new groomer and books', async () => {
    const app = await customerApp(request, 26);
    const list = await app.get('vendors', { limit: 30, sort: 'recommended', city: 'Bengaluru', q: 'Wag & Wash' });
    const found = list.items.find((v) => v.businessName === business);
    expect(found, 'the new groomer is listed').toBeTruthy();
    expect(found.bookable).toBe(true);
    const service = (await app.get(`vendors/${found._id}`)).services.find((x) => x.name === 'Puppy first groom');
    const pet = await firstPet(app);
    const slot = await firstFreeSlot(app, found._id, service._id, { startDay: 1 });
    const { booking } = await bookThroughApp(app, { vendorId: found._id, serviceId: service._id, petId: pet._id, scheduledAt: slot });
    await page.goto(vendorUrl('/bookings'));
    const row = page.getByRole('row').filter({ hasText: booking.code });
    await expect(row).toContainText('Puppy first groom');
    await expect(row).toContainText('pending');
    await app.dispose();
  });
});

test('a new pet shop applies to sell, lists a product, is approved and the product shows in the shop', async ({ request, browser }) => {
  test.setTimeout(240_000);
  const phone = '9712340002';
  const business = `Tails & Treats Store ${stamp}`;
  const productName = `Peanut Butter Dog Biscuits ${stamp}`;
  const sku = `PBDB-${stamp}`.toUpperCase();

  await test.step('the shop registers and is approved as a business (API: the panel steps are covered above)', async () => {
    const owner = await registerNewPhone(request, phone, 'Farhan Ali');
    const categories = await owner.get('categories', { kind: 'vendor' });
    const shopCategory = categories.find((c) => c.slug === 'pet-shop');
    const vendor = await owner.post('vendors', {
      businessName: business, categoryIds: [shopCategory._id], phone: `+91${phone}`,
      address: { line1: '7 Brigade Road', city: 'Bengaluru', pincode: '560001' }, location: { lat: 12.9719, lng: 77.6074 },
      operatingHours: [1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '10:00', close: '20:00' })),
    }, { expectStatus: 201 });
    const doc = await owner.upload('vendor_kyc', { name: 'licence.png' });
    await owner.post('vendors/me/kyc', { pan: 'AAFPA1234B', documents: [{ type: 'shop_license', fileId: doc._id }] });
    const admin = await adminApi(request, ADMIN);
    await admin.post(`admin/vendors/${vendor._id}/license-check`, { result: 'verified' });
    expect((await admin.post(`admin/vendors/${vendor._id}/review`, { action: 'approve' })).status).toBe('active');
    await Promise.all([owner.dispose(), admin.dispose()]);
  });

  const page = await (await browser.newContext()).newPage();
  await test.step('the shop sends its seller details in Products', async () => {
    await page.goto(PANEL_URLS.vendor, { waitUntil: 'networkidle' });
    await page.getByLabel('Mobile number').fill(phone);
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('6-digit code').fill('123456');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Live on Nurvia')).toBeVisible({ timeout: 20_000 });
    await page.goto(vendorUrl('/products'));
    await expect(page.getByRole('status').filter({ hasText: 'Not in the shop yet' })).toBeVisible();
    await page.getByRole('button', { name: 'Add seller details' }).click();
    await page.getByLabel('Legal business name').fill('Tails and Treats LLP');
    await page.getByLabel('GSTIN').fill('29AAFPA1234B1Z5');
    await page.getByLabel('Account holder name').fill('Tails and Treats LLP');
    await page.getByLabel('Account number').fill('123456789012');
    await page.getByLabel('IFSC').fill('HDFC0001234');
    await page.getByLabel('Address line 1').fill('7 Brigade Road');
    await page.getByLabel('City').fill('Bengaluru');
    await page.getByLabel('Pincode').fill('560001');
    await page.getByLabel('Document type').selectOption('gst_certificate');
    await page.getByLabel(/Upload PDF or photo/).setInputFiles({ name: 'gst.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.getByRole('listitem').filter({ hasText: 'gst.png' })).toContainText('GST certificate');
    await page.getByRole('button', { name: 'Send for approval' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Seller details under review' })).toBeVisible();
  });

  await test.step('the shop lists a product, which stays out of the shop until approval', async () => {
    await page.getByRole('button', { name: /Add product/ }).first().click();
    const dialog = openDialog(page);
    await dialog.getByLabel('Product name').fill(productName);
    await dialog.getByLabel('Brand').fill('Tails & Treats');
    await dialog.getByLabel('Category').selectOption({ label: 'Treats' });
    await dialog.getByRole('button', { name: 'Dog', exact: true }).click();
    await dialog.getByRole('textbox', { name: 'SKU 1', exact: true }).fill(sku);
    await dialog.getByRole('textbox', { name: 'Size 1', exact: true }).fill('500 g');
    await dialog.getByRole('spinbutton', { name: 'MRP 1', exact: true }).fill('450');
    await dialog.getByRole('spinbutton', { name: 'Price 1', exact: true }).fill('399');
    await dialog.getByRole('spinbutton', { name: 'Stock 1', exact: true }).fill('25');
    await dialog.getByRole('button', { name: 'Add product' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('row').filter({ hasText: productName })).toContainText('active');
    const app = await customerApp(request, 27);
    expect((await app.get('shop/products', { q: productName, limit: 20 })).items).toHaveLength(0);
    await app.dispose();
  });

  await test.step('admin approves the seller in Sellers', async () => {
    const admin = await openAdminPanel(browser);
    await admin.goto(adminUrl('/sellers'));
    const row = admin.getByRole('row').filter({ hasText: business });
    await expect(row).toContainText('29AAFPA1234B1Z5');
    await expect(row).toContainText('submitted');
    await row.getByRole('link', { name: business }).click();
    await admin.getByRole('button', { name: 'Approve', exact: true }).click();
    await openDialog(admin).getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(openDialog(admin)).toHaveCount(0);
    await expect(admin.getByText('approved', { exact: true }).first()).toBeVisible();
  });

  await test.step('the product is in the customer shop and can be bought', async () => {
    const app = await customerApp(request, 27);
    const list = await app.get('shop/products', { q: productName, limit: 20, sort: 'popular' });
    expect(list.items.map((p) => p.name)).toContain(productName);
    const product = await app.get(`shop/products/${list.items[0].slug}`);
    expect(product.seller.businessName).toBe(business);
    expect(product.variants[0]).toMatchObject({ sku, pricePaise: 39_900, stock: 25 });
    const quote = await app.post('shop/quote', { items: [{ productId: product._id, sku, qty: 2 }] });
    expect(quote.pricing.subtotalPaise).toBe(79_800);
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: /Not in the shop|under review/ })).toHaveCount(0);
    await app.dispose();
  });
});
