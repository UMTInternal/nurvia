import { customer } from '../../fixtures/accounts.js';
import { assertClean, expect, goto, signIn, tableRows, test } from './helpers.js';

const dialogOf = (page) => page.getByRole('dialog');

test.describe('marketing actions', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('create, edit and switch off a coupon', async ({ page }) => {
    await goto(page, '/coupons');
    await page.getByRole('button', { name: 'New coupon' }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: 'New coupon' })).toBeVisible();
    await dialog.getByLabel('Code', { exact: true }).fill('e2e-save10');
    await expect(dialog.getByLabel('Code', { exact: true })).toHaveValue('E2ESAVE10');
    await dialog.getByLabel(/Description shown/).fill('E2E ten percent off');
    await dialog.getByLabel('Percent off').fill('10');
    await dialog.getByRole('button', { name: 'Create coupon' }).click();
    await expect(dialog).toBeHidden();
    const row = tableRows(page).filter({ hasText: 'E2ESAVE10' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Live');
    await expect(row).toContainText('E2E ten percent off');

    await row.getByRole('button', { name: 'Edit' }).click();
    await expect(dialog.getByRole('heading', { name: 'Edit E2ESAVE10' })).toBeVisible();
    await dialog.getByLabel(/Description shown/).fill('E2E fifteen percent off');
    await dialog.getByLabel('Percent off').fill('15');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toContainText('E2E fifteen percent off');
    await expect(row).toContainText('15');

    await row.getByRole('button', { name: 'Turn off' }).click();
    await expect(row).toContainText('Off');
    await expect(row.getByRole('button', { name: 'Turn on' })).toBeVisible();
    await page.reload();
    await expect(tableRows(page).filter({ hasText: 'E2ESAVE10' })).toContainText('Off');
    assertClean(page);
  });

  test('send an announcement', async ({ page }) => {
    await goto(page, '/announcements');
    await page.getByLabel('Title').fill('E2E maintenance window');
    await page.getByLabel('Message').fill('Short E2E notice for pet parents.');
    await page.getByLabel('Audience').selectOption('pet_parents');
    await page.getByRole('button', { name: 'Send…' }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: 'Send to pet parents?' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(dialog).toBeHidden();
    const row = tableRows(page).filter({ hasText: 'E2E maintenance window' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Pet parents');
    await row.getByRole('button', { name: 'View' }).click();
    await expect(page.getByRole('heading', { name: /Delivery totals: E2E maintenance window/ })).toBeVisible();
    assertClean(page);
  });

  test('adjust a customer loyalty balance', async ({ page }) => {
    const c = customer(20);
    await goto(page, '/loyalty?tab=ledger');
    await page.getByRole('button', { name: 'Adjust user points' }).click();
    const dialog = dialogOf(page);
    await dialog.getByLabel('User', { exact: true }).fill(c.phone);
    await dialog.getByRole('button', { name: new RegExp(c.name) }).click();
    await expect(dialog.getByText(c.name)).toBeVisible();
    await dialog.getByLabel(/^Points/).fill('77');
    await dialog.getByLabel(/^Reason/).fill('E2E goodwill points');
    await dialog.getByRole('button', { name: 'Add 77 points' }).click();
    await expect(dialog).toBeHidden();
    const row = tableRows(page).filter({ hasText: c.name }).filter({ hasText: '+77' });
    await expect(row.first()).toBeVisible();
    assertClean(page);
  });
});
