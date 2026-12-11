import { VENDOR_ACCOUNTS } from '../../fixtures/accounts.js';
import { adminApi, apiGet, assertClean, expect, expectLoaded, goto, signIn, tableRows, test } from './helpers.js';

const dialogOf = (page) => page.getByRole('dialog');

test.describe('operations actions', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('approve pending vendor 17 (Snip & Shine Pet Salon)', async ({ page }) => {
    const name = VENDOR_ACCOUNTS.pendingVendor.businessName;
    await goto(page, '/vendors?status=pending');
    await page.getByRole('main').getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Review this application' })).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Approve and go live' }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: new RegExp(`Approve and go live ${name}`) })).toBeVisible();
    // The reason is mandatory when the trade licence is unverified.
    const reason = dialog.getByLabel(/Reason/);
    if (await reason.count()) await reason.fill('Verified documents by phone, no trade licence needed');
    await dialog.getByRole('button', { name: 'Approve and go live' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('main .page-head .badge').first()).toHaveText('active');
    await expect(page.getByRole('heading', { name: 'Review this application' })).toHaveCount(0);

    await goto(page, '/vendors?status=active');
    await expect(tableRows(page).filter({ hasText: name })).toHaveCount(1);
    await goto(page, '/vendors?status=pending');
    await expect(tableRows(page).filter({ hasText: name })).toHaveCount(0);
    // And in the API.
    const api = await adminApi();
    const list = await apiGet(api, '/admin/vendors', { q: name });
    expect(list.items.find((v) => v.businessName === name).status).toBe('active');
    await api.dispose();
    assertClean(page);
  });

  test('approve seller 16 (Doggo Depot) with a commission', async ({ page }) => {
    const name = VENDOR_ACCOUNTS.pendingSeller.businessName;
    await goto(page, '/sellers');
    await page.getByRole('main').getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await page.getByRole('main').getByRole('button', { name: 'Approve', exact: true }).click();
    const dialog = dialogOf(page);
    await dialog.getByLabel(/Commission %/).fill('12.5');
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('main .badge', { hasText: /^approved$/ }).first()).toBeVisible();
    await goto(page, '/sellers?status=approved');
    const r = tableRows(page).filter({ hasText: name });
    await expect(r).toHaveCount(1);
    await expect(r).toContainText('12.5%');
    assertClean(page);
  });

  test('block then unblock a shop product', async ({ page }) => {
    await goto(page, '/shop/products?status=active');
    const first = tableRows(page).first();
    await expect(first).toBeVisible();
    const name = (await first.locator('td').first().innerText()).split('\n')[0].trim();
    const search = page.getByRole('searchbox', { name: 'Search products' });
    await search.fill(name);
    await search.press('Enter');
    const productRow = tableRows(page).filter({ hasText: name }).first();
    await productRow.getByRole('button', { name: 'Block', exact: true }).click();
    const dialog = dialogOf(page);
    await dialog.getByLabel(/Reason/).fill('E2E: listing breaks marketplace rules');
    await dialog.getByRole('button', { name: 'Block product' }).click();
    await expect(dialog).toBeHidden();
    await goto(page, '/shop/products?status=blocked');
    const blocked = tableRows(page).filter({ hasText: name }).first();
    await expect(blocked).toContainText('Blocked: E2E: listing breaks marketplace rules');

    await blocked.getByRole('button', { name: 'Unblock' }).click();
    await dialog.getByLabel(/Reason/).fill('E2E: reviewed, fine');
    await dialog.getByRole('button', { name: 'Unblock product' }).click();
    await expect(dialog).toBeHidden();
    await expect(tableRows(page).filter({ hasText: name })).toHaveCount(0);
    await goto(page, '/shop/products?status=active');
    await search.fill(name);
    await search.press('Enter');
    await expect(tableRows(page).filter({ hasText: name }).first()).not.toContainText('Blocked');
    assertClean(page);
  });

  test('cancel a placed shop order', async ({ page }) => {
    await goto(page, '/shop/orders?status=placed');
    const first = tableRows(page).last();
    await expect(first).toBeVisible();
    const code = (await first.getByRole('link').first().innerText()).trim();
    await first.getByRole('link', { name: code }).click();
    await expect(page.getByRole('heading', { name: new RegExp(code) })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel whole order' }).click();
    const dialog = dialogOf(page);
    await dialog.getByLabel(/Reason/).fill('E2E: customer asked to cancel');
    await dialog.getByRole('button', { name: 'Cancel items' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText('Cancelled. Order is now cancelled');
    await expect(page.locator('main h1 .badge')).toHaveText('cancelled');
    await expect(page.getByRole('button', { name: 'Cancel whole order' })).toHaveCount(0);

    const api = await adminApi();
    const list = await apiGet(api, '/admin/shop/orders', { code });
    expect(list.items[0].status).toBe('cancelled');
    await api.dispose();
    await goto(page, `/shop/orders?code=${code}`);
    await expect(tableRows(page).first()).toContainText('cancelled');
    assertClean(page);
  });

  test('decide return NVRR0001: approve, picked up, received + restock, refund', async ({ page }) => {
    await goto(page, '/shop/returns');
    const rowOf = () => tableRows(page).filter({ hasText: 'NVRR0001' });
    await expect(rowOf()).toHaveCount(1);
    await expect(rowOf()).toContainText('requested');

    const decide = async (label, note, expected) => {
      await rowOf().getByRole('button', { name: 'Decide…' }).click();
      const dialog = dialogOf(page);
      await expect(dialog.getByRole('heading', { name: 'Return NVRR0001' })).toBeVisible();
      await dialog.getByLabel('Decision').selectOption({ label });
      if (label === 'Mark received') await dialog.getByLabel('Put the items back in stock').check();
      await dialog.getByLabel(/Note/).fill(note);
      await dialog.getByRole('button', { name: 'Save decision' }).click();
      await expect(dialog).toBeHidden();
      await expect(rowOf().locator('.badge').first()).toHaveText(expected);
    };

    await decide('Approve', 'E2E approved', 'approved');
    await decide('Mark picked up', 'E2E collected', 'picked up');
    await decide('Mark received', 'E2E back at seller', 'received');
    await expect(rowOf()).toContainText('Restocked');
    await decide('Refund', 'E2E refund issued', 'refunded');

    // A cash-on-delivery refund still has to be paid out by hand.
    const markPaid = rowOf().getByRole('button', { name: 'Mark COD refund paid' });
    if (await markPaid.count()) {
      await markPaid.click();
      const dialog = dialogOf(page);
      await dialog.getByLabel(/UTR/).fill('UTRE2E0001');
      await dialog.getByRole('button', { name: /paid$/ }).click();
      await expect(dialog).toBeHidden();
      await expect(rowOf()).toContainText('paid');
    }
    await expect(rowOf()).toContainText('refunded');
    await expectLoaded(page);

    const api = await adminApi();
    const list = await apiGet(api, '/admin/shop/returns', { status: 'refunded' });
    const mine = list.items.find((r) => r.code === 'NVRR0001');
    expect(mine.restocked).toBe(true);
    expect(mine.refund.amountPaise).toBeGreaterThan(0);
    await api.dispose();
    assertClean(page);
  });
});
