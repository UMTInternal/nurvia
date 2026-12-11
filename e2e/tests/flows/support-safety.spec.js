// Journey 6: a pet parent raises a support ticket from the app; an ops agent (STAFF.ops) picks it up in the admin
// panel, replies and resolves it; the parent sees the reply and the new status. Then a community post is reported
// by another member, the ops agent hides it from the Safety reports queue (via Moderation) and closes the report,
// and the post disappears from every customer's feed.
import { expect, test } from '@playwright/test';
import { STAFF } from '../../fixtures/accounts.js';
import { adminUrl, customerApp, notificationsOf, openAdminPanel, openDialog } from './helpers.js';

test('support ticket: customer raises it, ops replies and resolves, customer sees both', async ({ request, browser }) => {
  test.setTimeout(180_000);
  const app = await customerApp(request, 28);
  const subject = `Refund not received ${Date.now().toString(36)}`;
  const reply = 'Sorry about that. The refund was released today and should reach your bank in 3-5 working days.';
  let ticket;

  await test.step('customer raises a ticket (SupportRepo.create)', async () => {
    ticket = await app.post('support/tickets', { subject, message: 'I cancelled my grooming visit last week but the money is not back yet.' }, { expectStatus: 201 });
    expect(ticket.status).toBe('open');
    expect(ticket.messages).toHaveLength(1);
    expect(ticket.messages[0].from).toBe('customer');
    const mine = await app.get('support/tickets', { limit: 50 });
    expect(mine.items.find((t) => t._id === ticket._id)?.status).toBe('open');
  });

  const admin = await openAdminPanel(browser, STAFF.ops);
  await test.step('ops agent finds the ticket in the inbox, assigns it and replies', async () => {
    await admin.goto(adminUrl('/support'));
    await admin.getByLabel('Search subject').fill(subject);
    await admin.getByLabel('Search subject').press('Enter');
    const row = admin.getByRole('row').filter({ hasText: subject });
    await expect(row).toContainText('open');
    await expect(row).toContainText('Unassigned');
    await row.getByRole('link', { name: subject }).click();
    await expect(admin.getByRole('heading', { name: subject })).toBeVisible();
    await expect(admin.getByText('I cancelled my grooming visit last week')).toBeVisible();

    await admin.getByRole('button', { name: 'Assign to me' }).click();
    await expect(admin.getByText(`Assignee: ${STAFF.ops.name}`)).toBeVisible();

    await admin.getByLabel('Reply to customer').fill(reply);
    await admin.getByRole('button', { name: 'Send reply' }).click();
    await expect(admin.getByText(reply)).toBeVisible();
    await expect(admin.getByLabel('Status')).toHaveValue('pending');
    await expect(admin.getByText(`Support · ${STAFF.ops.name}`)).toBeVisible();
  });

  await test.step('customer is notified and reads the reply', async () => {
    const note = (await notificationsOf(app)).find((n) => n.title === 'Nurvia support replied' && n.body === subject);
    expect(note, 'support reply notification').toBeTruthy();
    const seen = await app.get(`support/tickets/${ticket._id}`);
    expect(seen.status).toBe('pending');
    expect(seen.messages.map((m) => [m.from, m.body])).toEqual([
      ['customer', 'I cancelled my grooming visit last week but the money is not back yet.'],
      ['support', reply],
    ]);
  });

  await test.step('customer answers, which reopens it; ops resolves it', async () => {
    const answered = await app.post(`support/tickets/${ticket._id}/replies`, { message: 'Got it, thanks!' }, { expectStatus: 201 });
    expect(answered.status).toBe('open');
    await admin.reload();
    await expect(admin.getByText('Got it, thanks!')).toBeVisible();
    await expect(admin.getByLabel('Status')).toHaveValue('open');
    await admin.getByLabel('Status').selectOption('resolved');
    await expect(admin.getByLabel('Status')).toHaveValue('resolved');
    await admin.goto(adminUrl('/support?status=resolved'));
    await expect(admin.getByRole('row').filter({ hasText: subject })).toContainText(STAFF.ops.name);
  });

  await test.step('customer sees the ticket resolved', async () => {
    const seen = await app.get(`support/tickets/${ticket._id}`);
    expect(seen.status).toBe('resolved');
    expect(seen.messages).toHaveLength(3);
    const resolved = await app.get('support/tickets', { status: 'resolved', limit: 50 });
    expect(resolved.items.some((t) => t._id === ticket._id)).toBe(true);
  });
  await app.dispose();
});

test('safety: a reported community post is hidden by ops and leaves every feed', async ({ request, browser }) => {
  test.setTimeout(180_000);
  const author = await customerApp(request, 29);
  const reporter = await customerApp(request, 30);
  const bystander = await customerApp(request, 28);
  const text = `Selling puppies cheap, no papers, DM me ${Date.now().toString(36)}`;
  let post;

  await test.step('member posts to the community feed; others see it', async () => {
    post = await author.post('community/posts', { text, tags: ['puppies'], city: 'Bengaluru' }, { expectStatus: 201 });
    expect(post.status).toBe('visible');
    const feed = await reporter.get('community/posts', { limit: 20 });
    expect(feed.items.some((p) => p._id === post._id), 'post in the reporter feed').toBe(true);
  });

  await test.step('another member reports it (ExploreRepo report); reporting twice is idempotent', async () => {
    const body = { targetType: 'post', targetId: post._id, reason: 'fraud', details: 'Looks like a puppy-mill scam.' };
    expect(await reporter.post('reports', body, { expectStatus: 202 })).toEqual({ received: true });
    expect(await reporter.post('reports', body, { expectStatus: 202 })).toEqual({ received: true });
    // A member's report does not quarantine anything by itself.
    expect((await bystander.get(`community/posts/${post._id}`))._id).toBe(post._id);
  });

  const admin = await openAdminPanel(browser, STAFF.ops);
  const reportRow = () => admin.getByRole('row').filter({ hasText: text });
  await test.step('ops sees one open report in Safety reports and follows it to Moderation', async () => {
    await admin.getByRole('navigation').getByRole('link', { name: /Safety reports/ }).click();
    await expect(admin).toHaveURL(/\/reports/);
    await admin.getByLabel('Item type').selectOption('post');
    await expect(reportRow()).toHaveCount(1);
    await expect(reportRow()).toContainText('fraud');
    await expect(reportRow()).toContainText('Looks like a puppy-mill scam.');
    await expect(reportRow()).toContainText('visible');
    await reportRow().getByRole('link', { name: 'post' }).click();
    await expect(admin).toHaveURL(/\/moderation\?type=posts/);
  });

  await test.step('ops hides the post with a reason', async () => {
    const row = admin.getByRole('row').filter({ hasText: text });
    await expect(row.getByText('visible', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Hide' }).click();
    const dialog = openDialog(admin);
    await dialog.getByLabel(/Reason/).fill('Unlicensed puppy sale, against community rules.');
    await dialog.getByRole('button', { name: 'Hide' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row.getByText('hidden', { exact: true })).toBeVisible();
    await expect(row).toContainText('Unlicensed puppy sale, against community rules.');
    await expect(row.getByRole('button', { name: 'Restore' })).toBeVisible();
  });

  await test.step('ops closes the report as actioned', async () => {
    await admin.goto(adminUrl('/reports?targetType=post'));
    await expect(reportRow()).toContainText('hidden');
    await reportRow().getByRole('button', { name: 'Actioned' }).click();
    const dialog = openDialog(admin);
    await dialog.getByLabel(/Reason/).fill('Post hidden: unlicensed sale.');
    await dialog.getByRole('button', { name: 'Mark actioned' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(reportRow()).toHaveCount(0);
    await admin.getByLabel('Status').selectOption('actioned');
    await expect(reportRow()).toContainText('Post hidden: unlicensed sale.');
  });

  await test.step('the post is gone for every customer; the author is told why', async () => {
    for (const viewer of [reporter, bystander, author]) {
      const feed = await viewer.get('community/posts', { limit: 50 });
      expect(feed.items.some((p) => p._id === post._id), `${viewer.label} feed`).toBe(false);
      expect((await viewer.try('GET', `community/posts/${post._id}`)).status, `${viewer.label} opens the post`).toBe(404);
    }
    const note = (await notificationsOf(author)).find((n) => n.title === 'Your post was hidden');
    expect(note?.body).toBe('Unlicensed puppy sale, against community rules.');
  });
  await Promise.all([author.dispose(), reporter.dispose(), bystander.dispose()]);
});
