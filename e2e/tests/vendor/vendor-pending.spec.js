import { expect, test } from '@playwright/test';
import { expectNoErrorBanner, goTo, phoneOf, signIn, watchErrors } from './helpers.js';

test('vendor awaiting approval sees the approval state, not a live workspace', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, phoneOf(17));
  await expect(page.getByText('Snip & Shine Pet Salon').first()).toBeVisible();
  await expect(page.getByText('Not visible to customers')).toBeVisible();
  await expect(page.getByText('Live on Nurvia', { exact: true })).toHaveCount(0);

  const banner = page.getByRole('status').filter({ hasText: 'Awaiting approval' });
  await expect(banner).toContainText('Your documents are with the Nurvia team for review');
  await expect(banner.getByRole('link', { name: 'KYC & licence' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Getting you live on Nurvia' })).toBeVisible();

  // The banner follows the vendor onto other pages.
  await goTo(page, 'Services & prices');
  await expect(page.getByRole('heading', { name: 'Services & prices' })).toBeVisible();
  await expect(banner).toBeVisible();
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
});

test('vendor awaiting approval can review and replace the KYC documents', async ({ page }) => {
  await signIn(page, phoneOf(17));
  await page.getByRole('status').filter({ hasText: 'Awaiting approval' }).getByRole('link', { name: 'KYC & licence' }).click();
  await expect(page.getByRole('heading', { name: 'KYC & licence' })).toBeVisible();
  await expect(page.getByText('submitted', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('These are with the Nurvia team now')).toBeVisible();

  await page.getByRole('button', { name: 'Change documents' }).click();
  await expect(page.getByRole('heading', { name: 'Update and resubmit' })).toBeVisible();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await page.getByLabel('Upload PDF or photo').setInputFiles({ name: 'licence.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByText('licence.png')).toBeVisible();
  await page.getByRole('button', { name: 'Submit for review' }).click();
  await expect(page.getByText('Submitted. We will notify you as soon as the review is done.')).toBeVisible();
  await expect(page.getByRole('button', { name: /trade licence/i }).first()).toBeVisible();
  await expectNoErrorBanner(page);
});

test('seller with an application in review sees the seller application state', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, phoneOf(16));
  await goTo(page, 'Products');
  await expect(page.getByRole('heading', { name: 'Products' })).toBeVisible();
  await expect(page.getByText('Seller details under review')).toBeVisible();
  await expect(page.getByText('Your products will appear in the shop as soon as the Nurvia team approves your seller details.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Update details' })).toBeVisible();
  await expectNoErrorBanner(page);
  expect(errors).toEqual([]);
});
