import { expect, request as pwRequest, test as base } from '@playwright/test';
import { ADMIN, API_BASE, apiPasswordLogin, authedContext, loginAdmin } from '../../fixtures/accounts.js';

export { expect, API_BASE, ADMIN };

// Collects uncaught page errors and console errors on `page.problems`; call assertClean(page) at the end of a test.
export const test = base.extend({
  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const text = m.text();
      // Requests a test provokes on purpose (4xx) surface as console errors; ignore those only.
      if (/Failed to load resource.*\b4\d\d\b/.test(text)) return;
      problems.push(`console: ${text}`);
    });
    page.problems = problems;
    await use(page);
  },
});

export const assertClean = (page) => expect(page.problems, 'page/console errors').toEqual([]);

// Signs in through the real login screen (super admin by default).
export async function signIn(page, account = ADMIN) {
  await loginAdmin(page, account);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

// Client-side navigation keeps the session (tokens live in sessionStorage, which survives page.goto in a tab).
export async function goto(page, path) {
  await page.goto(path);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

// No error banner and no loading placeholder in the main area.
export async function expectLoaded(page) {
  const main = page.locator('main');
  await expect(main.getByText('Loading…')).toHaveCount(0, { timeout: 15_000 });
  await expect(main.locator('.error, [role="alert"]')).toHaveCount(0);
}

// Authenticated API context (super admin by default). Call .dispose() when done.
export async function adminApi(account = ADMIN) {
  const ctx = await pwRequest.newContext();
  const login = await apiPasswordLogin(ctx, account);
  await ctx.dispose();
  return authedContext(login);
}

export async function apiGet(api, path, params) {
  const res = await api.get(path.replace(/^\//, ''), { params });
  expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
  return res.json();
}

export const row = (page, text) => page.getByRole('row').filter({ hasText: text });

export const tableRows = (page) => page.locator('main tbody tr');
export const badgeRe = (status) => new RegExp(`^${status.replaceAll('_', ' ')}$`);

// Applies each status in turn through the "Status" drop-down and checks that every visible row carries that status
// badge. At least one status must narrow the list compared with no filter, so the filter really filters.
// Returns { [status]: rowCount }.
export async function exerciseStatusFilter(page, statuses, { label = 'Status' } = {}) {
  const select = page.getByRole('combobox', { name: label, exact: true });
  await expect(tableRows(page).first()).toBeVisible();
  const unfiltered = await tableRows(page).count();
  const counts = {};
  for (const status of statuses) {
    await select.selectOption({ value: status });
    await expect(page).toHaveURL(new RegExp(`status=${status}`));
    // Wait for the list to settle: either an empty notice or rows that all match.
    const matching = tableRows(page).filter({ has: page.locator('.badge', { hasText: badgeRe(status) }) });
    await expect(async () => {
      const all = await tableRows(page).count();
      expect(await matching.count()).toBe(all);
    }).toPass({ timeout: 10_000 });
    counts[status] = await tableRows(page).count();
  }
  expect(Object.values(counts).some((n) => n < unfiltered), `some status narrows ${unfiltered} rows: ${JSON.stringify(counts)}`).toBeTruthy();
  return { unfiltered, counts };
}

const BACKSLASH = String.fromCharCode(92);
const escapeRe = (s) => [...s].map((c) => ('.*+?^$()|[]{}' + BACKSLASH).includes(c) ? BACKSLASH + c : c).join('');
// Sidebar link by label; a queue count badge may follow the label.
export const navLink = (page, label) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: new RegExp('^' + escapeRe(label) + '( ' + BACKSLASH + 'd+)?$') });
