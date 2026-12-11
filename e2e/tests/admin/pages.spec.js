import { VENDOR_ACCOUNTS, customer } from '../../fixtures/accounts.js';
import { assertClean, expect, expectLoaded, goto, navLink, signIn, test } from './helpers.js';

// [path, nav label, known seeded text on the page (optional)]
const PAGES = [
  ['/', 'Overview'],
  ['/analytics', 'Analytics'],
  ['/vendors', 'Vendor verification', 'Snip & Shine Pet Salon'],
  ['/customers', 'Customers'],
  ['/bookings', 'Bookings & payments', 'NVR0001'],
  ['/plans', 'Plans & subscriptions'],
  ['/workers', 'Workers'],
  ['/delivery', 'Delivery'],
  ['/inventory', 'Inventory'],
  ['/verticals', 'Verticals'],
  ['/support', 'Support'],
  ['/sellers', 'Sellers', 'Doggo Depot'],
  ['/shop/products', 'Shop products'],
  ['/shop/orders', 'Shop orders'],
  ['/shop/returns', 'Shop returns', 'NVRR0001'],
  ['/payments', 'Payments'],
  ['/commissions', 'Commissions'],
  ['/settlements', 'Settlements'],
  ['/finance-reports', 'Finance reports'],
  ['/moderation', 'Moderation'],
  ['/reports', 'Safety reports'],
  ['/sos', 'SOS'],
  ['/rescue', 'Rescue'],
  ['/community', 'Community'],
  ['/ai', 'AI content'],
  ['/pets', 'Pets'],
  ['/nfc', 'NFC tags'],
  ['/banners', 'Banners'],
  ['/coupons', 'Discounts & coupons'],
  ['/loyalty', 'Loyalty & referrals'],
  ['/platform', 'Cities & features'],
  ['/zones', 'Zones'],
  ['/categories', 'Categories'],
  ['/announcements', 'Announcements'],
  ['/message-templates', 'Message templates'],
  ['/staff', 'Staff & admins', 'ops@nurvia.local'],
  ['/tenants', 'Tenants'],
  ['/audit', 'System audit log'],
];

test.describe('every NAV page loads as super admin', () => {
  test('sidebar lists every page', async ({ page }) => {
    await signIn(page);
    for (const [, label] of PAGES) await expect(navLink(page, label)).toBeVisible();
    assertClean(page);
  });

  for (const [path, label, known] of PAGES) {
    test(`${label} (${path})`, async ({ page }) => {
      await signIn(page);
      await navLink(page, label).click();
      await expect(page).toHaveURL((u) => u.pathname === path);
      await expect(page.locator('main h1, main h2').first()).toBeVisible();
      await expectLoaded(page);
      if (known) await expect(page.locator('main').getByText(known).first()).toBeVisible();
      assertClean(page);
    });
  }

  test('customers and shop orders lists show seeded records', async ({ page }) => {
    await signIn(page);
    await goto(page, `/customers?q=${encodeURIComponent(customer(2).name)}`);
    await expect(page.locator('main').getByText(customer(2).name).first()).toBeVisible();
    await goto(page, '/shop/orders?code=NVRO0001');
    await expect(page.locator('main').getByText('NVRO0001').first()).toBeVisible();
    assertClean(page);
  });
});

test.describe('detail routes', () => {
  const cases = [
    [`/vendors?q=${encodeURIComponent(VENDOR_ACCOUNTS.vets[0].businessName)}`, VENDOR_ACCOUNTS.vets[0].businessName, /\/vendors\/\w+$/],
    ['/bookings?code=NVR0001', 'NVR0001', /\/bookings\/\w+$/],
    [`/customers?q=${encodeURIComponent(customer(1).name)}`, customer(1).name, /\/customers\/\w+$/],
    ['/sellers', 'Doggo Depot', /\/sellers\/\w+$/],
    ['/shop/orders?code=NVRO0001', 'NVRO0001', /\/shop\/orders\/\w+$/],
  ];
  for (const [list, text, urlRe] of cases) {
    test(`${list.split('?')[0]} -> detail`, async ({ page }) => {
      await signIn(page);
      await goto(page, list);
      await page.getByRole('main').getByRole('link', { name: text, exact: true }).first().click();
      await expect(page).toHaveURL(urlRe);
      await expect(page.getByRole('main').getByText(text).first()).toBeVisible();
      await expectLoaded(page);
      assertClean(page);
    });
  }

  test('/support -> ticket detail', async ({ page }) => {
    await signIn(page);
    await goto(page, '/support');
    const first = page.getByRole('main').getByRole('table').getByRole('link').first();
    const subject = await first.innerText();
    await first.click();
    await expect(page).toHaveURL(/\/support\/\w+$/);
    await expect(page.getByRole('main').getByText(subject).first()).toBeVisible();
    await expectLoaded(page);
    assertClean(page);
  });
});
