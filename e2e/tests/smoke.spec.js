import { expect, test } from '@playwright/test';
import { API_BASE, VENDOR_ACCOUNTS, apiLogin, customer, loginAdmin, loginVendor } from '../fixtures/accounts.js';

test('admin signs in and sees the Overview', async ({ page }) => {
  await loginAdmin(page);
  await expect(page.getByRole('heading', { name: /overview/i })).toBeVisible({ timeout: 15_000 });
});

test('a vet signs in to the vendor panel and sees the dashboard', async ({ page }) => {
  await loginVendor(page, VENDOR_ACCOUNTS.vets[0]);
  await expect(page.getByRole('heading', { name: /good (morning|afternoon|evening)/i })).toBeVisible({ timeout: 15_000 });
});

test('a customer signs in over the API and lists their seeded pets', async ({ request }) => {
  const { token, user, headers } = await apiLogin(request, customer(1).phone);
  expect(token).toBeTruthy();
  expect(user.name).toBe(customer(1).name);
  const res = await request.get(`${API_BASE}/pets`, { headers });
  expect(res.ok()).toBeTruthy();
  expect(await res.json()).toHaveLength(3);
});
