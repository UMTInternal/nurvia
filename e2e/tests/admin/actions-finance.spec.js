import { adminApi, apiGet, assertClean, expect, goto, signIn, tableRows, test } from './helpers.js';

const dialogOf = (page) => page.getByRole('dialog');

// Completed + paid bookings per vendor, from the API.
async function completedPaid() {
  const api = await adminApi();
  const data = await apiGet(api, '/admin/bookings', { status: 'completed', paymentStatus: 'paid', limit: 100 });
  await api.dispose();
  return data.items;
}

test.describe('finance actions', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('partially refund a completed, paid booking', async ({ page }) => {
    const items = await completedPaid();
    expect(items.length, 'seed has completed paid bookings').toBeGreaterThan(1);
    // Use the booking of the vendor with the fewest completed bookings so the settlement test keeps its pick.
    const counts = new Map();
    for (const b of items) counts.set(b.vendor._id, (counts.get(b.vendor._id) ?? 0) + 1);
    const booking = [...items].sort((a, b) => counts.get(a.vendor._id) - counts.get(b.vendor._id)).at(-1);
    await goto(page, `/bookings/${booking._id}`);
    await expect(page.getByRole('heading', { name: new RegExp(booking.code) })).toBeVisible();
    const paid = booking.payment.amountPaise ?? booking.serviceSnapshot.pricePaise;

    await page.getByRole('button', { name: 'Refund', exact: true }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: /^Refund/ })).toBeVisible();
    await dialog.getByLabel(/Partial refund amount/).fill('1');
    await expect(dialog.getByRole('heading', { name: /Refund ₹1\.00\?/ })).toBeVisible();
    await dialog.getByLabel('Reason').fill('E2E partial goodwill refund');
    await dialog.getByRole('button', { name: 'Issue refund' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('main').locator('dt', { hasText: 'Refund' }).first()).toBeVisible();

    const api = await adminApi();
    const after = await apiGet(api, '/admin/bookings', { code: booking.code });
    const p = after.items[0].payment;
    expect(['refunded', 'refund_pending', 'paid']).toContain(p.status);
    expect(p.refundId ?? p.refundedPaise ?? p.refundedAt, 'refund recorded').toBeTruthy();
    expect(paid).toBeGreaterThan(100);
    await api.dispose();
    assertClean(page);
  });

  test('edit platform commission rates', async ({ page }) => {
    await goto(page, '/commissions');
    const booking = page.getByLabel(/^Bookings/);
    await expect(booking).toBeVisible();
    const before = Number(await booking.inputValue());
    const next = before === 9 ? 10 : 9;
    await booking.fill(String(next));
    await page.getByRole('button', { name: 'Save rates' }).click();
    const dialog = dialogOf(page);
    await expect(dialog.getByRole('heading', { name: 'Change commission rates?' })).toBeVisible();
    await dialog.getByLabel(/Reason/).fill('E2E rate change');
    await dialog.getByRole('button', { name: 'Save rates' }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    await expect(page.getByLabel(/^Bookings/)).toHaveValue(String(next));
    const api = await adminApi();
    expect((await apiGet(api, '/admin/finance/commission')).bookingPct).toBe(next);
    await api.dispose();
    assertClean(page);
  });

  test('settlement: preview, create, approve, mark paid with a UTR', async ({ page }) => {
    const items = await completedPaid();
    const counts = new Map();
    for (const b of items) counts.set(b.vendor._id, { n: (counts.get(b.vendor._id)?.n ?? 0) + 1, name: b.vendor.businessName });
    const vendorName = [...counts.values()].sort((a, b) => b.n - a.n)[0].name;

    await goto(page, '/settlements');
    await page.getByLabel('From').fill('2020-01-01');
    await page.getByLabel('To (inclusive)').fill(new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
    await page.getByLabel(/One vendor only/).fill(vendorName.slice(0, 6));
    await page.getByRole('button', { name: new RegExp(vendorName) }).first().click();
    await expect(page.getByText(`Vendor: ${vendorName}`, { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByText('Net to vendor').first()).toBeVisible();
    await expect(page.locator('main .tiles')).toBeVisible();
    await expect(page.locator('main table tbody tr').first()).toBeVisible();

    await page.getByRole('button', { name: 'Create draft settlements' }).click();
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'Create drafts' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/Created 1 draft/)).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: /^NVRS|^S/ }).first().click().catch(() => {});
    if (!/\/settlements\/\w+/.test(page.url())) {
      await page.locator('.notice a').first().click();
    }
    await expect(page).toHaveURL(/\/settlements\/\w+$/);
    await expect(page.locator('main h1 .badge')).toHaveText('draft');
    await expect(page.getByText(vendorName).first()).toBeVisible();

    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('main h1 .badge')).toHaveText('approved');

    await page.getByRole('button', { name: 'Mark paid', exact: true }).click();
    await dialog.getByLabel('Bank reference (UTR)').fill('UTRE2ESETTLE001');
    await dialog.getByRole('button', { name: 'Mark paid', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('main h1 .badge')).toHaveText('paid');
    await expect(page.getByText('UTRE2ESETTLE001').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark paid', exact: true })).toHaveCount(0);

    await goto(page, '/settlements?status=paid');
    await expect(tableRows(page).filter({ hasText: vendorName })).toHaveCount(1);
    assertClean(page);
  });
});
