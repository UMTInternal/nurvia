import { expect, test } from '@playwright/test';
import { bookingsOf, byStatus, expectNoErrorBanner, istDay, istDayOf, phoneOf, signIn, vendorApi, watchErrors } from './helpers.js';

// Vendor 8 (Tail Waggers Salon) has three pending requests and two accepted visits, all in the future.
// Vendor 7 (Bark & Bubbles Studio) has two pending requests; one of them is moved here.
const dialog = (page) => page.getByRole('dialog');

test('accept a pending booking', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(8));
  const target = byStatus(await bookingsOf(api), 'pending')[0];
  await signIn(page, phoneOf(8));
  await page.goto(`/bookings/${target._id}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(target.pet.name);
  await expect(page.getByText(target.code)).toBeVisible();
  await page.getByRole('button', { name: 'Accept' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Accept this booking?' })).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Accept' }).click();

  await expect(page.locator('span.badge', { hasText: 'accepted' })).toBeVisible();
  await expect(page.getByText('Accepted', { exact: true })).toBeVisible(); // history entry
  await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(0);
  expect((await api.get(`bookings/${target._id}`)).status).toBe('accepted');
  expect(errors).toEqual([]);
  await api.dispose();
});

test('decline a pending booking with a reason from the bookings list', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(8));
  const target = byStatus(await bookingsOf(api), 'pending')[0];
  await signIn(page, phoneOf(8));
  await page.goto('/bookings?view=all&status=pending');
  const row = page.getByRole('row').filter({ hasText: target.code });
  await row.getByRole('button', { name: 'Decline' }).click();
  await dialog(page).getByLabel('Reason').fill('Groomer on leave that day');
  await dialog(page).getByRole('button', { name: 'Decline' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('row').filter({ hasText: target.code })).toHaveCount(0);
  await expectNoErrorBanner(page);

  const after = await api.get(`bookings/${target._id}`);
  expect(after.status).toBe('rejected');
  expect(JSON.stringify(after.statusHistory)).toContain('Groomer on leave that day');
  await page.goto(`/bookings/${target._id}`);
  await expect(page.getByText('“Groomer on leave that day”')).toBeVisible();
  await api.dispose();
});

test('declining needs a reason', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(8));
  const target = byStatus(await bookingsOf(api), 'pending')[0];
  await signIn(page, phoneOf(8));
  await page.goto(`/bookings/${target._id}`);
  await page.getByRole('button', { name: 'Decline' }).click();
  await dialog(page).getByRole('button', { name: 'Decline' }).click();
  await expect(dialog(page)).toBeVisible(); // blocked by the required reason
  expect((await api.get(`bookings/${target._id}`)).status).toBe('pending');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await api.dispose();
});

test('reschedule a pending booking to another free slot', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(7));
  const target = byStatus(await bookingsOf(api), 'pending')[0];
  await signIn(page, phoneOf(7));
  await page.goto(`/bookings/${target._id}`);
  await page.getByRole('button', { name: 'Reschedule' }).click();
  await expect(dialog(page).getByRole('heading', { name: `Reschedule ${target.code}` })).toBeVisible();
  await dialog(page).getByLabel('Day').fill(istDayOf(target.scheduledAt));
  const slots = dialog(page).getByRole('radiogroup', { name: 'Free slots' }).getByRole('radio');
  await expect(slots.first()).toBeVisible();
  await slots.last().click();
  await expect(slots.last()).toHaveAttribute('aria-checked', 'true');
  await dialog(page).getByRole('button', { name: 'Move booking' }).click();
  await expect(dialog(page)).toBeHidden();
  await expectNoErrorBanner(page);

  const after = await api.get(`bookings/${target._id}`);
  expect(after.scheduledAt).not.toBe(target.scheduledAt);
  expect(after.status).toBe('pending');
  expect(JSON.stringify(after.statusHistory)).toContain('reschedule');
  await api.dispose();
});

test('an accepted visit that has not started yet cannot be completed or marked no-show', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(8));
  const target = byStatus(await bookingsOf(api), 'accepted').find((b) => new Date(b.scheduledAt) > new Date());
  await signIn(page, phoneOf(8));
  await page.goto(`/bookings/${target._id}`);
  await expect(page.getByRole('button', { name: 'Reschedule' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark completed' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'No-show' })).toHaveCount(0);
  const res = await api.ctx.post(`bookings/${target._id}/actions`, { data: { action: 'complete' } });
  expect(res.status()).toBe(409);
  await api.dispose();
});

test('cancel an accepted booking with a reason', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(12));
  const target = byStatus(await bookingsOf(api), 'accepted')[0];
  await signIn(page, phoneOf(12));
  await page.goto(`/bookings/${target._id}`);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog(page).getByLabel('Reason').fill('Trainer unwell');
  await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).last().click(); // the confirm button follows the dialog's own Cancel
  await expect(page.locator('span.badge', { hasText: 'cancelled' })).toBeVisible();
  expect((await api.get(`bookings/${target._id}`)).status).toBe('cancelled');
  await api.dispose();
});

test.fixme('complete an accepted booking and mark another as no-show', async () => {
  // Seed has no accepted booking whose start time has passed, and the API refuses complete/no_show before the
  // appointment time (booking.service.js afterStart), so the UI buttons are never offered for seeded data.
});

test('calendar shows today\'s accepted visit for the right vendor only', async ({ page, request }) => {
  const errors = watchErrors(page);
  const today = istDay();
  const mineOf = async (n) => {
    const api = await vendorApi(request, phoneOf(n));
    const items = byStatus(await bookingsOf(api), 'accepted').filter((b) => istDayOf(b.scheduledAt) === today);
    await api.dispose();
    return items;
  };
  const todays = [3, 6, 8, 12].map((n) => ({ n }));
  for (const t of todays) t.items = await mineOf(t.n);
  const owners = todays.filter((t) => t.items.length);
  expect(owners.map((t) => t.n)).toEqual([3, 6]); // seed: two accepted visits later today

  for (const [i, owner] of owners.entries()) {
    const stranger = owners[1 - i];
    if (i > 0) await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page, phoneOf(owner.n));
    await page.getByRole('link', { name: /^Calendar/ }).click();
    await expect(page.getByRole('heading', { name: 'Calendar' })).toBeVisible();
    const todayCol = page.locator('.vp-week-day.today');
    await expect(todayCol).toBeVisible();
    for (const b of owner.items) {
      const link = todayCol.getByRole('link').filter({ hasText: b.pet.name });
      await expect(link).toHaveCount(1);
      await expect(link).toContainText(b.serviceSnapshot.name);
      await expect(link).toHaveAttribute('href', `/bookings/${b._id}`);
    }
    await expect(todayCol.getByRole('link')).toHaveCount(owner.items.length);
    for (const b of stranger.items) await expect(page.getByRole('link').filter({ hasText: `${b.pet.name}` }).filter({ hasText: b.serviceSnapshot.name })).toHaveCount(0);

    await todayCol.getByRole('link').first().click();
    await expect(page.getByText(owner.items[0].code)).toBeVisible();
    await expect(page.locator('span.badge', { hasText: 'accepted' })).toBeVisible();
    await expectNoErrorBanner(page);
  }
  expect(errors).toEqual([]);
});

test('dashboard lists today\'s schedule', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(3));
  const b = byStatus(await bookingsOf(api), 'accepted').find((x) => istDayOf(x.scheduledAt) === istDay());
  await signIn(page, phoneOf(3));
  const schedule = page.locator('section').filter({ has: page.getByRole('heading', { name: "Today's schedule" }) });
  await expect(schedule).toContainText(b.pet.name);
  await expect(schedule).toContainText(b.serviceSnapshot.name);
  await api.dispose();
});
