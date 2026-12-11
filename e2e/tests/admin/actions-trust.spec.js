import { adminApi, apiGet, assertClean, expect, goto, signIn, tableRows, test } from './helpers.js';

const dialogOf = (page) => page.getByRole('dialog');

test.describe('support and trust & safety actions', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  test('reply to a support ticket, then resolve it', async ({ page }) => {
    await goto(page, '/support?status=open');
    const link = tableRows(page).first().getByRole('link');
    const subject = (await link.innerText()).trim();
    await link.click();
    await expect(page).toHaveURL(/\/support\/(\w+)$/);
    const id = page.url().split('/').pop();
    const reply = 'E2E reply: we are looking into this for you.';
    await page.getByLabel('Reply to customer').fill(reply);
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByRole('region', { name: 'Conversation' })).toContainText(reply);
    await expect(page.getByLabel('Status')).toHaveValue('pending');

    await page.getByLabel('Status').selectOption('resolved');
    await expect(page.getByLabel('Status')).toHaveValue('resolved');
    await page.getByRole('button', { name: 'Assign to me' }).click();
    await expect(page.getByText('Assignee: Dev Admin')).toBeVisible();

    const api = await adminApi();
    const ticket = await apiGet(api, `/admin/support/tickets/${id}`);
    expect(ticket.status).toBe('resolved');
    expect(ticket.messages.at(-1).body).toBe(reply);
    await api.dispose();

    await goto(page, '/support?status=resolved');
    await expect(tableRows(page).filter({ hasText: subject })).toHaveCount(1);
    assertClean(page);
  });

  test('action an open safety report', async ({ page }) => {
    await goto(page, '/reports');
    await expect(tableRows(page).first()).toBeVisible();
    const open = await tableRows(page).count();
    const first = tableRows(page).first();
    const reasonText = (await first.locator('td').nth(1).innerText()).split('\n')[0].trim();
    await first.getByRole('button', { name: 'Actioned' }).click();
    const dialog = dialogOf(page);
    await dialog.getByLabel(/Reason/).fill('E2E: content removed by moderator');
    await dialog.getByRole('button', { name: 'Mark actioned' }).click();
    await expect(dialog).toBeHidden();
    if (open > 1) await expect(tableRows(page)).toHaveCount(open - 1);
    else await expect(page.getByText('No open reports')).toBeVisible();

    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('actioned');
    await expect(tableRows(page).filter({ hasText: 'E2E: content removed by moderator' })).toHaveCount(1);
    await expect(tableRows(page).filter({ hasText: reasonText }).first()).toBeVisible();
    assertClean(page);
  });

  test('moderate an adoption listing: approve a pending one', async ({ page }) => {
    await goto(page, '/moderation?type=adoption-listings&status=pending_review');
    await expect(tableRows(page).first()).toBeVisible();
    const first = tableRows(page).first();
    const name = (await first.locator('td').first().locator('strong').first().innerText()).trim();
    await first.getByRole('button', { name: 'Approve' }).click();
    const dialog = dialogOf(page);
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(dialog).toBeHidden();
    await expect(tableRows(page).filter({ hasText: name }).filter({ has: page.locator('.badge', { hasText: 'pending review' }) })).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Status', exact: true }).selectOption('open');
    const approved = tableRows(page).filter({ hasText: name }).first();
    await expect(approved).toBeVisible();
    await expect(approved.locator('.badge')).toHaveText('open');
    assertClean(page);
  });
});
