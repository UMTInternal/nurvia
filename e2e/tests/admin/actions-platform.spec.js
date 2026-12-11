import { loginAdmin } from '../../fixtures/accounts.js';
import { adminApi, apiGet, assertClean, expect, goto, signIn, tableRows, test } from './helpers.js';

const dialogOf = (page) => page.getByRole('dialog');
const localityNames = (page) => page.locator('input[aria-label="Locality name"]').evaluateAll((els) => els.map((e) => e.value));

test.describe('platform actions', () => {
  test('add a locality to a city', async ({ page }) => {
    await signIn(page);
    await goto(page, '/platform');
    const row = page.locator('main tbody tr').filter({ hasText: 'Indore' });
    await row.getByRole('button', { name: 'Edit' }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: 'Edit Indore' })).toBeVisible();
    const before = (await localityNames(page)).length;
    await dialog.getByRole('button', { name: 'Add locality' }).click();
    await dialog.getByLabel('Locality name').last().fill('E2E Nagar');
    await dialog.getByRole('button', { name: 'Save city' }).click();
    await expect(dialog).toBeHidden();
    await row.getByRole('button', { name: 'Edit' }).click();
    await expect(dialog.getByRole('heading', { name: 'Edit Indore' })).toBeVisible();
    await expect.poll(() => localityNames(page)).toContain('E2E Nagar');
    expect((await localityNames(page)).length).toBe(before + 1);
    assertClean(page);
  });

  test('create a zone', async ({ page }) => {
    await signIn(page);
    await goto(page, '/zones');
    await page.getByRole('button', { name: 'New zone' }).click();
    const dialog = dialogOf(page);
    await dialog.getByLabel('Name', { exact: true }).fill('E2E Test Zone');
    await dialog.getByLabel('City slug').fill('bengaluru');
    await dialog.getByLabel('Centre latitude').fill('12.9716');
    await dialog.getByLabel('Centre longitude').fill('77.5946');
    await dialog.getByLabel('Radius (km)', { exact: true }).fill('3');
    await dialog.getByLabel('Surge multiplier').fill('1.5');
    await dialog.getByRole('button', { name: 'Create zone' }).click();
    await expect(dialog).toBeHidden();
    const row = tableRows(page).filter({ hasText: 'E2E Test Zone' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Radius 3 km');
    await expect(row).toContainText('1.5x');
    assertClean(page);
  });
});

test.describe.serial('staff user and password change', () => {
  const staff = { name: 'E2E Tester', email: 'e2e.tester@nurvia.local', password: 'e2e-initial-pass-123', next: 'e2e-changed-pass-456' };

  test('create a staff user', async ({ page }) => {
    await signIn(page);
    await goto(page, '/staff');
    await page.getByRole('button', { name: 'New staff member' }).click();
    const dialog = dialogOf(page);
    await dialog.getByLabel('Name').fill(staff.name);
    await dialog.getByLabel('Email').fill(staff.email);
    await dialog.getByLabel(/Temporary password/).fill(staff.password);
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(dialog).toBeHidden();
    const row = tableRows(page).filter({ hasText: staff.email });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(staff.name);
    await expect(row).toContainText('active');
    assertClean(page);
  });

  test('the new staff user changes their password and signs in with it', async ({ page }) => {
    await loginAdmin(page, staff);
    await page.getByRole('button', { name: `Account: ${staff.name}` }).click();
    await page.getByRole('button', { name: 'Change password' }).click();
    const dialog = dialogOf(page);
    await dialog.getByLabel('Current password').fill(staff.password);
    await dialog.getByLabel(/^New password/).fill(staff.next);
    await dialog.getByLabel('Repeat new password').fill(staff.next);
    await dialog.getByRole('button', { name: 'Change password' }).click();
    await expect(dialog.getByText('Password changed')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: `Account: ${staff.name}` }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByLabel('Email')).toBeVisible();

    // The old password no longer works...
    await page.getByLabel('Email').fill(staff.email);
    await page.getByLabel('Password').fill(staff.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    // ...the new one does.
    await page.getByLabel('Password').fill(staff.next);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByLabel('Email')).toBeHidden();
    await expect(page.getByRole('button', { name: `Account: ${staff.name}` })).toBeVisible();
    assertClean(page);
  });
});
