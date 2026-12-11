import { expect, test } from '@playwright/test';
import { NAV_PAGES, bookingsOf, expectNoErrorBanner, goTo, phoneOf, signIn, vendorApi, watchErrors } from './helpers.js';

// [kind, vendor number, business name, another vendor of any kind whose data must never show up]
const KINDS = [
  ['vet', 1, 'Happy Tails Veterinary Clinic', 2],
  ['groomer', 6, 'Fluffy Spa Grooming', 7],
  ['boarding', 10, 'Cozy Paws Pet Resort', 11],
  ['trainer', 12, 'Smart Tails Dog Academy', 6],
  ['shop seller', 13, 'Paw Mart Indiranagar', 14],
];

for (const [kind, n, business, otherN] of KINDS) {
  test.describe(`${kind} (${business})`, () => {
    test('every page in the nav loads without errors', async ({ page }) => {
      const errors = watchErrors(page);
      await signIn(page, phoneOf(n));
      await expect(page.getByText(business).first()).toBeVisible();
      await expect(page.getByText('Live on Nurvia')).toBeVisible();
      for (const [label, heading] of NAV_PAGES) {
        await goTo(page, label);
        await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
        await expect(page.getByText('Loading…')).toHaveCount(0);
        await expectNoErrorBanner(page);
      }
      expect(errors).toEqual([]);
    });

    test('shows its own seeded data and never another vendor\'s', async ({ page, request }) => {
      const mine = await vendorApi(request, phoneOf(n));
      const other = await vendorApi(request, phoneOf(otherN));
      await signIn(page, phoneOf(n));

      if (kind === 'shop seller') {
        const orders = (await mine.get('shop/seller/orders')).items;
        const foreign = (await other.get('shop/seller/orders')).items;
        expect(orders.length).toBeGreaterThan(5);
        await page.goto('/orders');
        await expect(page.getByRole('heading', { name: 'Orders' })).toBeVisible();
        for (const o of orders.slice(0, 5)) await expect(page.getByText(o.code, { exact: true })).toBeVisible();
        for (const o of foreign) await expect(page.getByText(o.code, { exact: true })).toHaveCount(0);

        const products = (await mine.get('shop/seller/products')).items;
        const foreignProducts = (await other.get('shop/seller/products')).items;
        expect(products.length).toBeGreaterThan(0);
        await page.goto('/products');
        for (const p of products.slice(0, 5)) await expect(page.getByText(p.name, { exact: true }).first()).toBeVisible();
        const own = new Set(products.map((p) => p.name));
        for (const p of foreignProducts.filter((x) => !own.has(x.name))) await expect(page.getByText(p.name, { exact: true })).toHaveCount(0);
      } else {
        const bookings = await bookingsOf(mine);
        const foreign = await bookingsOf(other);
        expect(bookings.length).toBeGreaterThan(0);
        await page.goto('/bookings?view=all');
        await expect(page.getByRole('heading', { name: 'Bookings' })).toBeVisible();
        for (const b of bookings.slice(0, 10)) await expect(page.getByText(b.code, { exact: true })).toBeVisible();
        for (const b of foreign) await expect(page.getByText(b.code, { exact: true })).toHaveCount(0);

        const services = await mine.get('vendors/me/services');
        await page.goto('/services');
        for (const s of services) await expect(page.getByText(s.name, { exact: true }).first()).toBeVisible();
      }
      await mine.dispose();
      await other.dispose();
    });
  });
}
