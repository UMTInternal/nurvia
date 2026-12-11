// Shared helpers for the vendor panel specs: error watching, API lookups for "which data belongs to whom",
// and sidebar navigation.
import { expect } from '@playwright/test';
import { API_BASE, apiLogin, authedContext, loginVendor } from '../../fixtures/accounts.js';

export const phoneOf = (n) => `97000000${String(n).padStart(2, '0')}`;

// Every page of the vendor nav: [sidebar label, h1 text].
export const NAV_PAGES = [
  ['Dashboard', /good (morning|afternoon|evening)/i],
  ['Bookings', 'Bookings'],
  ['Calendar', 'Calendar'],
  ['Waitlist', 'Waitlist'],
  ['Service packages', 'Service packages'],
  ['Reports', 'Reports'],
  ['Availability', 'Availability'],
  ['Services & prices', 'Services & prices'],
  ['Reviews', 'Reviews'],
  ['Earnings', 'Earnings'],
  ['Products', 'Products'],
  ['Orders', 'Orders'],
  ['Returns', 'Returns'],
  ['Wishlist', 'Wishlist'],
  ['Business profile', 'Business profile'],
  ['KYC & licence', 'KYC & licence'],
  ['Plan & billing', 'Plan & billing'],
];

// Collects uncaught page errors, console errors and failed API calls (status >= 500).
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  page.on('response', (r) => r.url().startsWith(API_BASE) && r.status() >= 500 && errors.push(`${r.status()} ${r.url()}`));
  return errors;
}

export const sidebar = (page) => page.getByRole('navigation', { name: 'Main' });

export async function goTo(page, label) {
  await sidebar(page).getByRole('link', { name: new RegExp(`^${label.replace(/[&]/g, '\$&')}`) }).click();
}

export async function expectNoErrorBanner(page) {
  await expect(page.getByRole('alert')).toHaveCount(0);
}

export async function signIn(page, phone) {
  await loginVendor(page, phone);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
}

// An API session for a vendor. `get` returns parsed JSON and fails the test on a non-2xx answer.
export async function vendorApi(request, phone) {
  const login = await apiLogin(request, phone);
  const ctx = await authedContext(login);
  const get = async (path) => {
    const res = await ctx.get(path);
    expect(res.ok(), `GET ${path}: ${res.status()} ${await res.text()}`).toBeTruthy();
    return res.json();
  };
  return { ctx, get, login, dispose: () => ctx.dispose() };
}

export const bookingsOf = async (api, query = '') => (await api.get(`bookings?as=vendor&limit=100${query}`)).items;
export const byStatus = (items, status) => items.filter((b) => b.status === status);

export const istDay = (offsetDays = 0) => new Date(Date.now() + 330 * 60_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
export const istDayOf = (iso) => new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 10);
