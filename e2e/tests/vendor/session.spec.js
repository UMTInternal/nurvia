import { expect, test } from '@playwright/test';
import { API_BASE } from '../../fixtures/accounts.js';
import { goTo, phoneOf, signIn } from './helpers.js';

const STORAGE_KEY = 'nurvia.vendor.session';
const loginForm = (page) => page.getByLabel('Mobile number');

test('after signing out, protected routes show the login screen and the refresh token is dead', async ({ page, request }) => {
  await signIn(page, phoneOf(1));
  const { refreshToken } = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY));
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(loginForm(page)).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();

  for (const route of ['/bookings', '/calendar', '/orders', '/billing', '/bookings/000000000000000000000000']) {
    await page.goto(route);
    await expect(loginForm(page)).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  }
  await page.reload();
  await expect(loginForm(page)).toBeVisible();

  const res = await request.post(`${API_BASE}/auth/refresh`, { data: { refreshToken } });
  expect(res.status()).toBe(401);
});

test('a session survives a reload and signing in again works after sign-out', async ({ page }) => {
  await signIn(page, phoneOf(6));
  await page.goto('/services');
  await expect(page.getByRole('heading', { name: 'Services & prices' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Services & prices' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(loginForm(page)).toBeVisible();
  await signIn(page, phoneOf(7));
  await expect(page.getByText('Bark & Bubbles Studio').first()).toBeVisible();
});

test('an invalid or expired stored session sends the visitor to login', async ({ page }) => {
  await signIn(page, phoneOf(1));
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ accessToken: 'expired.token.value', refreshToken: 'revoked-refresh-token' })), STORAGE_KEY);
  await page.goto('/bookings');
  await expect(loginForm(page)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
});

test('when the session expires mid-use the panel returns to login', async ({ page }) => {
  await signIn(page, phoneOf(1));
  await page.route(`${API_BASE}/auth/refresh`, (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unauthorized', message: 'Session expired' } }) }));
  await page.route(`${API_BASE}/vendors/me/services*`, (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { code: 'unauthorized', message: 'Token expired' } }) }));
  await goTo(page, 'Services & prices');
  await expect(loginForm(page)).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
});

test('the login screen rejects a wrong code', async ({ page }) => {
  await page.goto('/');
  await loginForm(page).fill(phoneOf(1));
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
});
