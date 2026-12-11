import { customer, VENDOR_ACCOUNTS } from '../../fixtures/accounts.js';
import { assertClean, exerciseStatusFilter, expect, expectLoaded, goto, signIn, tableRows, test } from './helpers.js';

test.describe('list filters and search change the results', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('bookings: status filter and booking code search', async ({ page }) => {
    await goto(page, '/bookings');
    await exerciseStatusFilter(page, ['completed', 'cancelled', 'pending']);
    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('');
    await page.getByRole('searchbox', { name: 'Booking code' }).fill('NVR0007');
    await page.getByRole('searchbox', { name: 'Booking code' }).press('Enter');
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('NVR0007');
    await expectLoaded(page);
    assertClean(page);
  });

  test('bookings: payment filter', async ({ page }) => {
    await goto(page, '/bookings');
    await page.getByRole('combobox', { name: 'Payment status', exact: true }).selectOption('paid');
    await expect(page).toHaveURL(/paymentStatus=paid/);
    await expect(async () => {
      const n = await tableRows(page).count();
      expect(n).toBeGreaterThan(0);
      expect(await tableRows(page).filter({ has: page.locator('.badge', { hasText: /^paid$/ }) }).count()).toBe(n);
    }).toPass();
    assertClean(page);
  });

  test('shop orders: status filter and code search', async ({ page }) => {
    await goto(page, '/shop/orders');
    await exerciseStatusFilter(page, ['delivered', 'cancelled', 'placed']);
    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('');
    await page.getByRole('searchbox', { name: 'Order code' }).fill('NVRO0003');
    await page.getByRole('searchbox', { name: 'Order code' }).press('Enter');
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText('NVRO0003');
    assertClean(page);
  });

  test('customers: search by name and by phone', async ({ page }) => {
    await goto(page, '/customers');
    const box = page.getByRole('searchbox', { name: /Search by name/ });
    await expect(tableRows(page).first()).toBeVisible();
    const all = await tableRows(page).count();
    await box.fill(customer(5).name);
    await box.press('Enter');
    await expect(tableRows(page).first()).toContainText(customer(5).name);
    expect(await tableRows(page).count()).toBeLessThan(all);
    await box.fill(customer(33).phone);
    await box.press('Enter');
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText(customer(33).name);
    await box.fill('zzzz-no-such-customer');
    await box.press('Enter');
    await expect(page.getByText('No customers match')).toBeVisible();
    assertClean(page);
  });

  test('vendors: status, KYC and name filters', async ({ page }) => {
    await goto(page, '/vendors');
    await exerciseStatusFilter(page, ['pending', 'active', 'suspended']);
    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('');
    // Vendor 17 is pending, or active once the approve test has run.
    const pendingOne = page.getByRole('searchbox', { name: /business name/i });
    await pendingOne.fill('Snip & Shine');
    await pendingOne.press('Enter');
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first().locator('.badge').first()).toHaveText(/^(pending|active)$/);
    const name = page.getByRole('searchbox', { name: /business name/i });
    await name.fill(VENDOR_ACCOUNTS.vets[1].businessName);
    await name.press('Enter');
    await expect(tableRows(page)).toHaveCount(1);
    await expect(tableRows(page).first()).toContainText(VENDOR_ACCOUNTS.vets[1].businessName);
    assertClean(page);
  });

  test('shop returns: status filter', async ({ page }) => {
    await goto(page, '/shop/returns');
    const status = page.getByRole('combobox', { name: 'Status', exact: true });
    await status.selectOption('rejected');
    await expect(tableRows(page).filter({ hasText: 'NVRR0003' })).toHaveCount(1);
    await expect(tableRows(page).filter({ hasText: 'NVRR0004' })).toHaveCount(0);
    await status.selectOption('refunded');
    await expect(tableRows(page).filter({ hasText: 'NVRR0004' })).toHaveCount(1);
    await expect(tableRows(page).filter({ hasText: 'NVRR0003' })).toHaveCount(0);
    assertClean(page);
  });

  test('support: status filter and subject search', async ({ page }) => {
    await goto(page, '/support');
    await exerciseStatusFilter(page, ['open', 'pending', 'resolved', 'closed']);
    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('');
    await expect(tableRows(page).first()).toBeVisible();
    const subject = (await tableRows(page).first().getByRole('link').innerText()).trim();
    const box = page.getByRole('searchbox', { name: 'Search subject' });
    await box.fill(subject.slice(0, 12));
    await box.press('Enter');
    await expect(tableRows(page).filter({ hasText: subject })).toHaveCount(1);
    assertClean(page);
  });
});
