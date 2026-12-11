import { customer } from '../../fixtures/accounts.js';
import { assertClean, expect, signIn, test } from './helpers.js';

test.describe('topbar', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('global search finds a customer and opens them', async ({ page }) => {
    const c = customer(3);
    const box = page.getByRole('combobox', { name: 'Global search' });
    await box.fill(c.name);
    const hit = page.getByRole('listbox').getByRole('option', { name: new RegExp(c.name) }).first();
    await expect(hit).toBeVisible();
    await hit.click();
    await expect(page).toHaveURL(/\/customers\/\w+$/);
    await expect(page.getByRole('main').getByText(c.name).first()).toBeVisible();
    assertClean(page);
  });

  test('global search finds a booking by its code', async ({ page }) => {
    const box = page.getByRole('combobox', { name: 'Global search' });
    await box.fill('NVR0005');
    const hit = page.getByRole('listbox').getByRole('option', { name: /NVR0005/ }).first();
    await expect(hit).toBeVisible();
    await hit.click();
    await expect(page).toHaveURL(/\/bookings\/\w+$/);
    await expect(page.getByRole('heading', { name: /NVR0005/ })).toBeVisible();
    assertClean(page);
  });

  test('global search by phone and keyboard; nonsense gives no options', async ({ page }) => {
    const box = page.getByRole('combobox', { name: 'Global search' });
    await box.fill(customer(8).phone);
    await expect(page.getByRole('option', { name: new RegExp(customer(8).name) }).first()).toBeVisible();
    await box.press('Enter');
    await expect(page).toHaveURL(/\/customers\/\w+$/);
    await box.fill('qqqqzzzz-nothing');
    await expect(page.getByRole('option')).toHaveCount(0);
    assertClean(page);
  });

  test('change password dialog validates its input', async ({ page }) => {
    await page.getByRole('button', { name: /^Account:/ }).click();
    await page.getByRole('button', { name: 'Change password' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Change password' })).toBeVisible();
    const current = dialog.getByLabel('Current password');
    const next = dialog.getByLabel(/^New password/);
    const repeat = dialog.getByLabel('Repeat new password');
    const submit = dialog.getByRole('button', { name: 'Change password' });

    // Empty: the browser blocks the submit.
    await submit.click();
    await expect(dialog).toBeVisible();
    expect(await current.evaluate((e) => e.validity.valueMissing)).toBe(true);

    // Too short.
    await current.fill('whatever-current');
    await next.fill('short');
    await repeat.fill('short');
    expect(await next.evaluate((e) => e.validity.tooShort)).toBe(true);
    await submit.click();
    await expect(dialog).toBeVisible();

    // Mismatch.
    await next.fill('a-long-enough-pass-1');
    await repeat.fill('a-long-enough-pass-2');
    await submit.click();
    await expect(dialog.getByRole('alert')).toHaveText('The new passwords do not match');

    // Wrong current password is rejected by the API and the session stays signed in.
    await repeat.fill('a-long-enough-pass-1');
    await submit.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await expect(dialog.getByRole('alert')).not.toHaveText('The new passwords do not match');
    await expect(dialog.getByText('Password changed')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    assertClean(page);
  });
});
