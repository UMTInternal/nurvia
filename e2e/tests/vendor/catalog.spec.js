import { expect, test } from '@playwright/test';
import { expectNoErrorBanner, goTo, istDay, phoneOf, signIn, vendorApi, watchErrors } from './helpers.js';

const dialog = (page) => page.getByRole('dialog');
const rowOf = (page, text) => page.getByRole('row').filter({ hasText: text });

// Buys the cheapest paid plan that includes `feature`, through Plan & billing (the dev server settles payment itself).
async function buyPlan(page, api, feature) {
  const plans = (await api.get('plans?audience=vendor')).filter((p) => !p.isFree && p.features?.includes(feature));
  expect(plans.length).toBeGreaterThan(0);
  await goTo(page, 'Plan & billing');
  await page.getByRole('button', { name: new RegExp(`^Choose ${plans[0].name}$`) }).click();
  await dialog(page).getByRole('button', { name: /^Pay ₹/ }).click();
  await expect(page.getByText(new RegExp(`${plans[0].name} runs until`))).toBeVisible();
  return plans[0];
}

test('add, edit and turn off a service', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(12));
  await signIn(page, phoneOf(12));
  await goTo(page, 'Services & prices');

  await page.getByRole('button', { name: 'Add service' }).click();
  await dialog(page).getByLabel('Name').fill('E2E Senior wellness check');
  await dialog(page).getByLabel('Description').fill('Bloods, weight and joints');
  await dialog(page).getByLabel('Price (₹)').fill('1250');
  await dialog(page).getByLabel('Duration (minutes)').fill('45');
  await dialog(page).getByRole('button', { name: 'dog' }).click();
  await dialog(page).getByRole('button', { name: 'Add service' }).click();
  await expect(dialog(page)).toBeHidden();
  const row = rowOf(page, 'E2E Senior wellness check');
  await expect(row).toContainText('₹1,250');
  await expect(row).toContainText('45 min');
  await expect(row).toContainText('dog');
  await expect(row).toContainText('active');
  let created = (await api.get('vendors/me/services')).find((s) => s.name === 'E2E Senior wellness check');
  expect(created).toMatchObject({ pricePaise: 125000, durationMin: 45, active: true, species: ['dog'] });

  await row.getByRole('button', { name: 'Edit' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Edit E2E Senior wellness check' })).toBeVisible();
  await dialog(page).getByLabel('Price (₹)').fill('1400');
  await dialog(page).getByLabel('Where').selectOption('home_visit');
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(row).toContainText('₹1,400');
  await expect(row).toContainText('Home visit');
  created = (await api.get('vendors/me/services')).find((s) => s._id === created._id);
  expect(created).toMatchObject({ pricePaise: 140000, mode: 'home_visit' });

  await row.getByRole('button', { name: 'Turn off' }).click();
  await dialog(page).getByRole('button', { name: 'Turn off' }).click();
  await expect(row).toContainText('hidden');
  expect((await api.get('vendors/me/services')).find((s) => s._id === created._id).active).toBe(false);
  await row.getByRole('button', { name: 'Turn on' }).click();
  await expect(row).toContainText('active');
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
  await api.dispose();
});

test('the Free plan stops a vendor adding a sixth service', async ({ page }) => {
  await signIn(page, phoneOf(1));
  await page.goto('/services');
  await page.getByRole('button', { name: 'Add service' }).click();
  await dialog(page).getByLabel('Name').fill('E2E Sixth service');
  await dialog(page).getByLabel('Price (₹)').fill('500');
  await dialog(page).getByRole('button', { name: 'Add service' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('Your Free plan allows 5 active services');
  await expect(dialog(page).getByRole('link', { name: 'See plans' })).toBeVisible();
});

test('a service needs a name and price', async ({ page }) => {
  await signIn(page, phoneOf(1));
  await page.goto('/services');
  await page.getByRole('button', { name: 'Add service' }).click();
  await dialog(page).getByRole('button', { name: 'Add service' }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByLabel('Name')).toBeFocused();
});

test('packages need a paid plan; add, edit and take a package off sale', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(6));
  await signIn(page, phoneOf(6));
  await goTo(page, 'Service packages');
  await expect(page.getByRole('note')).toContainText('Service packages is not in your plan');
  await expect(page.getByRole('button', { name: 'New package' })).toHaveCount(0);
  await buyPlan(page, api, 'packages');
  await goTo(page, 'Service packages');
  await expect(page.getByRole('note')).toHaveCount(0);

  await page.getByRole('button', { name: 'New package' }).click();
  await dialog(page).getByLabel('Name').fill('E2E 5 baths');
  await dialog(page).getByLabel('Sessions').fill('5');
  await dialog(page).getByLabel('Price (₹)').fill('2000');
  await dialog(page).getByLabel('Valid for (days)').fill('90');
  await dialog(page).getByLabel('Bath & blow-dry').check();
  await expect(dialog(page).getByText('₹400.00 a session.').or(dialog(page).getByText(/₹400(\.00)? a session/))).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Save package' }).click();
  await expect(dialog(page)).toBeHidden();
  const row = rowOf(page, 'E2E 5 baths');
  await expect(row).toContainText('Bath & blow-dry');
  await expect(row).toContainText('90 days');
  await expect(row).toContainText('₹2,000');
  let pkg = (await api.get('vendors/me/packages')).find((p) => p.name === 'E2E 5 baths');
  expect(pkg).toMatchObject({ sessions: 5, pricePaise: 200000, validityDays: 90, active: true });

  await row.getByRole('button', { name: 'Edit' }).click();
  await dialog(page).getByLabel('Sessions').fill('6');
  await dialog(page).getByLabel('Price (₹)').fill('2400');
  await dialog(page).getByRole('button', { name: 'Save package' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(row).toContainText('₹2,400');
  pkg = (await api.get('vendors/me/packages')).find((p) => p._id === pkg._id);
  expect(pkg).toMatchObject({ sessions: 6, pricePaise: 240000 });

  await row.getByRole('button', { name: 'Edit' }).click();
  await dialog(page).getByLabel('On sale').uncheck();
  await dialog(page).getByRole('button', { name: 'Save package' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(row).toContainText('hidden');
  await expect(row.getByRole('button', { name: 'Sell' })).toHaveCount(0);
  expect((await api.get('vendors/me/packages')).find((p) => p._id === pkg._id).active).toBe(false);
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
  await api.dispose();
});

test('block a whole day, see it listed, then open it again', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(10));
  await signIn(page, phoneOf(10));
  await goTo(page, 'Availability');
  await expect(page.getByText('Nothing blocked')).toBeVisible();

  const day = istDay(5);
  await page.getByLabel('From', { exact: true }).fill(day);
  await page.getByLabel('To (inclusive)').fill(day);
  await page.getByLabel('Reason (only you see this)').fill('E2E staff outing');
  await page.getByRole('button', { name: 'Block this time' }).click();
  const upcoming = page.getByRole('region').filter({ has: page.getByRole('heading', { name: 'Upcoming blocks' }) }).or(page.locator('section').filter({ has: page.getByRole('heading', { name: 'Upcoming blocks' }) }));
  await expect(upcoming).toContainText('all day');
  await expect(upcoming).toContainText('E2E staff outing');
  const blocks = (await api.get('vendors/me/time-off')).timeOff;
  expect(blocks).toHaveLength(1);
  expect(blocks[0].reason).toBe('E2E staff outing');

  await page.getByRole('link', { name: /^Dashboard/ }).click();
  await expect(page.getByText('Next blocked time:')).toBeVisible();
  await goTo(page, 'Availability');
  await page.getByRole('button', { name: 'Remove block' }).click();
  await dialog(page).getByRole('button', { name: 'Remove block' }).click();
  await expect(page.getByText('Nothing blocked')).toBeVisible();
  expect((await api.get('vendors/me/time-off')).timeOff).toHaveLength(0);
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
  await api.dispose();
});

test('block some hours, then pause and resume bookings', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(11));
  await signIn(page, phoneOf(11));
  await goTo(page, 'Availability');
  await page.getByRole('button', { name: 'Some hours' }).click();
  await page.getByLabel('Day').fill(istDay(6));
  await page.getByLabel('From', { exact: true }).fill('14:00');
  await page.getByLabel('To', { exact: true }).fill('16:00');
  await page.getByRole('button', { name: 'Block this time' }).click();
  await expect(page.getByRole('button', { name: 'Remove block' })).toHaveCount(1);
  expect((await api.get('vendors/me/time-off')).timeOff).toHaveLength(1);

  await page.getByLabel('Note for yourself (optional)').fill('E2E renovation');
  await page.getByRole('button', { name: 'Pause bookings' }).click();
  await expect(page.getByRole('heading', { name: 'New bookings are paused' })).toBeVisible();
  expect((await api.get('vendors/me/time-off')).pause.active).toBe(true);
  await page.getByRole('link', { name: /^Dashboard/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'New bookings are paused' })).toBeVisible();
  await goTo(page, 'Availability');
  await page.getByRole('button', { name: 'Resume bookings now' }).click();
  await expect(page.getByRole('heading', { name: 'Pause new bookings' })).toBeVisible();
  expect((await api.get('vendors/me/time-off')).pause.active).toBe(false);
  await expectNoErrorBanner(page);
  await api.dispose();
});

test('reply to a review and edit the reply', async ({ page, request }) => {
  const api = await vendorApi(request, phoneOf(1));
  const before = await api.get('vendors/me/reviews?unreplied=true&limit=50');
  expect(before.items.length).toBeGreaterThan(0);
  const target = before.items[0];
  await signIn(page, phoneOf(1));
  await goTo(page, 'Reviews');
  const card = page.getByRole('article').filter({ hasText: target.text || 'Rated without a comment.' }).first();
  await card.getByLabel('Reply').fill('Thank you for trusting us with your pet.');
  await card.getByRole('button', { name: 'Post reply' }).click();
  await expect(page.getByRole('article')).toHaveCount(before.items.length - 1);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  const replied = page.getByRole('article').filter({ hasText: 'Thank you for trusting us with your pet.' });
  await expect(replied).toHaveCount(1);
  await expect(replied.getByText('Your reply')).toBeVisible();
  const saved = (await api.get('vendors/me/reviews?limit=50')).items.find((r) => r._id === target._id);
  expect(saved.vendorReply.text).toBe('Thank you for trusting us with your pet.');

  const sameReview = page.getByRole('article').filter({ hasText: target.text || 'Rated without a comment.' }).first();
  await sameReview.getByRole('button', { name: 'Edit reply' }).click();
  await sameReview.getByLabel('Reply').fill('Updated: we hope to see you again.');
  await sameReview.getByRole('button', { name: 'Update reply' }).click();
  await expect(page.getByRole('article').filter({ hasText: 'Updated: we hope to see you again.' })).toHaveCount(1);
  await expectNoErrorBanner(page);
  await api.dispose();
});

test('earnings and reports show totals', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, phoneOf(1));
  await goTo(page, 'Earnings');
  for (const label of ['Collected', 'Refunded', 'Net']) await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
  await expect(page.locator('.ov-metric').filter({ hasText: 'Collected' })).toContainText('₹');
  await page.getByRole('button', { name: '90 days' }).click();
  await expect(page.getByRole('button', { name: '90 days' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Show table' }).click();
  await expect(page.getByRole('button', { name: 'Show chart' })).toBeVisible();

  await goTo(page, 'Reports');
  await page.getByRole('button', { name: '90 days' }).click();
  for (const label of ['Bookings', 'Revenue', 'Repeat customers', 'No-shows']) await expect(page.locator('.ov-metric').filter({ hasText: label })).toBeVisible();
  await expect(page.locator('.ov-metric').filter({ hasText: 'Revenue' })).toContainText('₹');
  await expect(page.getByRole('heading', { name: 'Top services' })).toBeVisible();

  const exports = page.getByRole('button').filter({ has: page.locator('svg') }).filter({ hasText: /\w/ });
  const first = page.getByText('Export CSV:').locator('xpath=following-sibling::button[1]');
  const [download] = await Promise.all([page.waitForEvent('download'), first.click()]);
  expect(download.suggestedFilename()).toMatch(/^nurvia-.*\.csv$/);
  void exports;
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
});

test('waitlist page lists entries and offers adding one', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, phoneOf(6));
  await goTo(page, 'Waitlist');
  await expect(page.getByRole('heading', { name: 'Waitlist' })).toBeVisible();
  await page.getByRole('button', { name: 'Add to waitlist' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Add to waitlist' })).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog(page)).toBeHidden();
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
});

test('buying a plan creates a GST invoice that can be printed', async ({ page, request }) => {
  const errors = watchErrors(page);
  const api = await vendorApi(request, phoneOf(9));
  await signIn(page, phoneOf(9));
  await goTo(page, 'Plan & billing');
  await expect(page.getByText('No invoices yet')).toBeVisible();
  const plan = await buyPlan(page, api, 'packages');
  const invoices = page.locator('section, .card').filter({ has: page.getByRole('heading', { name: 'Invoices' }) }).last();
  await expect(invoices.getByRole('row')).toHaveCount(2); // header + the new invoice
  await expect(invoices.getByRole('button', { name: /print|pdf/i })).toBeVisible();
  const sub = await api.get('vendors/me/subscription');
  expect(sub.plan.name).toBe(plan.name);
  expect((await api.get('vendors/me/subscription/invoices')).items).toHaveLength(1);
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
  await api.dispose();
});

test('staff management is not part of the vendor panel', async ({ page }) => {
  await signIn(page, phoneOf(1));
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /staff|team/i })).toHaveCount(0);
});
