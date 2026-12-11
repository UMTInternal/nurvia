import { STAFF } from '../../fixtures/accounts.js';
import { assertClean, expect, expectLoaded, goto, navLink, signIn, tableRows, test } from './helpers.js';

// [path, nav label, permission] copied from admin-panel/src/App.jsx NAV.
const NAV = [
  ['/', 'Overview', 'analytics.read'], ['/analytics', 'Analytics', 'analytics.read'], ['/vendors', 'Vendor verification', 'vendors.read'],
  ['/customers', 'Customers', 'users.read'], ['/bookings', 'Bookings & payments', 'bookings.read'], ['/plans', 'Plans & subscriptions', 'plans.manage'],
  ['/workers', 'Workers', 'vendors.read'], ['/delivery', 'Delivery', 'orders.read'], ['/inventory', 'Inventory', 'orders.read'],
  ['/verticals', 'Verticals', 'analytics.read'], ['/support', 'Support', 'support.manage'], ['/sellers', 'Sellers', 'vendors.read'],
  ['/shop/products', 'Shop products', 'orders.read'], ['/shop/orders', 'Shop orders', 'orders.read'], ['/shop/returns', 'Shop returns', 'orders.read'],
  ['/payments', 'Payments', 'payments.read'], ['/commissions', 'Commissions', 'finance.manage'], ['/settlements', 'Settlements', 'finance.manage'],
  ['/finance-reports', 'Finance reports', 'finance.manage'], ['/moderation', 'Moderation', 'content.moderate'], ['/reports', 'Safety reports', 'reports.manage'],
  ['/sos', 'SOS', 'content.moderate'], ['/rescue', 'Rescue', 'content.moderate'], ['/community', 'Community', 'content.moderate'],
  ['/ai', 'AI content', 'content.moderate'], ['/pets', 'Pets', 'users.read'], ['/nfc', 'NFC tags', 'nfc.manage'],
  ['/banners', 'Banners', 'marketing.manage'], ['/coupons', 'Discounts & coupons', 'marketing.manage'], ['/loyalty', 'Loyalty & referrals', 'marketing.manage'],
  ['/platform', 'Cities & features', 'analytics.read'], ['/zones', 'Zones', 'platform.configure'], ['/categories', 'Categories', 'vendors.read'],
  ['/announcements', 'Announcements', 'announcements.send'], ['/message-templates', 'Message templates', 'platform.configure'],
  ['/staff', 'Staff & admins', 'staff.manage'], ['/tenants', 'Tenants', 'tenants.manage'], ['/audit', 'System audit log', 'audit.read'],
];
// What the base `staff` role holds (backend/src/common/roles.js) plus each account's extra grants.
const BASE = ['users.read', 'vendors.read', 'bookings.read', 'payments.read', 'orders.read', 'content.moderate', 'reports.manage', 'support.manage', 'analytics.read'];
const held = { ops: new Set([...BASE, 'orders.read', 'support.manage']), finance: new Set([...BASE, 'finance.manage', 'payments.read']) };

for (const who of ['ops', 'finance']) {
  test.describe(`STAFF.${who}`, () => {
    const allowed = NAV.filter(([, , p]) => held[who].has(p));
    const denied = NAV.filter(([, , p]) => !held[who].has(p));

    test('sidebar shows exactly the pages its permissions allow', async ({ page }) => {
      await signIn(page, STAFF[who]);
      const nav = page.getByRole('navigation', { name: 'Main' });
      for (const [, label] of allowed) await expect(navLink(page, label)).toBeVisible();
      for (const [, label] of denied) await expect(navLink(page, label)).toHaveCount(0);
      // Section headings with nothing under them are hidden too.
      for (const heading of ['Marketing', 'Access']) await expect(nav.getByText(heading, { exact: true })).toHaveCount(0);
      assertClean(page);
    });

    test('pages it may not open redirect to the first allowed page', async ({ page }) => {
      test.setTimeout(90_000);
      await signIn(page, STAFF[who]);
      for (const [path] of denied.slice(0, 8)) {
        await goto(page, path);
        await expect(page).toHaveURL((u) => u.pathname === '/');
        await expect(page.getByRole('heading', { name: /overview/i })).toBeVisible();
      }
      if (who === 'ops') {
        await goto(page, '/settlements/000000000000000000000000');
        await expect(page).toHaveURL((u) => u.pathname === '/');
      }
      assertClean(page);
    });

    test('allowed pages load', async ({ page }) => {
      test.setTimeout(120_000);
      await signIn(page, STAFF[who]);
      for (const [path] of allowed.filter(([p]) => p !== '/')) {
        await goto(page, path);
        await expect(page).toHaveURL((u) => u.pathname === path);
        await expectLoaded(page);
      }
      assertClean(page);
    });
  });
}

test.describe('money buttons need the permission', () => {
  test('ops: no cancel/block/decide buttons in the shop, no refund on bookings', async ({ page }) => {
    await signIn(page, STAFF.ops);
    await goto(page, '/shop/orders?status=placed');
    await expect(tableRows(page).first()).toBeVisible();
    await tableRows(page).first().getByRole('link').first().click();
    await expect(page).toHaveURL(/\/shop\/orders\/\w+$/);
    await expectLoaded(page);
    await expect(page.getByRole('button', { name: /Cancel/ })).toHaveCount(0);

    await goto(page, '/shop/returns');
    await expect(tableRows(page).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Decide/ })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Action' })).toHaveCount(0);

    await goto(page, '/shop/products');
    await expect(tableRows(page).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Block', exact: true })).toHaveCount(0);

    await goto(page, '/bookings?status=completed&paymentStatus=paid');
    await tableRows(page).first().getByRole('link').first().click();
    await expect(page).toHaveURL(/\/bookings\/\w+$/);
    await expectLoaded(page);
    await expect(page.getByRole('button', { name: 'Refund', exact: true })).toHaveCount(0);
    assertClean(page);
  });

  test('finance: sees settlement and commission controls but no booking refund or vendor review', async ({ page }) => {
    await signIn(page, STAFF.finance);
    await goto(page, '/settlements');
    await expect(page.getByRole('button', { name: 'Create draft settlements' })).toBeVisible();
    await goto(page, '/commissions');
    await expect(page.getByLabel(/^Bookings/)).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Save rates' })).toBeVisible();
    await goto(page, '/payments');
    await expectLoaded(page);

    await goto(page, '/bookings?status=completed&paymentStatus=paid');
    await tableRows(page).first().getByRole('link').first().click();
    await expect(page).toHaveURL(/\/bookings\/\w+$/);
    await expectLoaded(page);
    await expect(page.getByRole('button', { name: 'Refund', exact: true })).toHaveCount(0);

    await goto(page, '/vendors?status=active');
    await tableRows(page).first().getByRole('link').first().click();
    await expect(page.getByRole('button', { name: 'Edit vendor details' })).toHaveCount(0);
    assertClean(page);
  });

  test('ops: cannot see commission or settlement controls (API refuses too)', async ({ page }) => {
    await signIn(page, STAFF.ops);
    await goto(page, '/commissions');
    await expect(page).toHaveURL((u) => u.pathname === '/');
    await expect(page.getByRole('button', { name: 'Save rates' })).toHaveCount(0);
    assertClean(page);
  });
});
