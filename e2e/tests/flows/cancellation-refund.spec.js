// Journey 2: money going back. A paid booking cancelled by the customer inside the free-cancellation window is
// refunded in full and every surface says so; a completed paid visit gets a partial goodwill refund from admin.
import { expect, test } from '@playwright/test';
import { VENDOR_ACCOUNTS } from '../../fixtures/accounts.js';
import {
  adminUrl, appointmentCard, appointmentDetails, badge, bookThroughApp, customerApp, firstFreeSlot, firstPet, notificationsOf,
  openAdminPanel, openDialog, openVendorPanel, payBookingWithMock, rupees, startedMinutesAgo, vendorBookingAction, vendorUrl,
} from './helpers.js';

async function paidVetBooking(app, vendorName, serviceName) {
  const list = await app.get('vendors', { limit: 30, sort: 'recommended', city: 'Bengaluru' });
  const clinic = list.items.find((v) => v.businessName === vendorName);
  expect(clinic, `${vendorName} is listed in Bengaluru`).toBeTruthy();
  const service = (await app.get(`vendors/${clinic._id}`)).services.find((x) => x.name === serviceName);
  const pet = await firstPet(app);
  const scheduledAt = await firstFreeSlot(app, clinic._id, service._id, { startDay: 2 });
  const { booking } = await bookThroughApp(app, { vendorId: clinic._id, serviceId: service._id, petId: pet._id, scheduledAt, payOnline: true });
  const { paid } = await payBookingWithMock(app, booking._id);
  expect(paid.payment).toMatchObject({ status: 'paid', amountPaise: service.pricePaise });
  return { clinic, service, pet, booking };
}

test('customer cancels a paid, accepted booking within the free window and is refunded in full', async ({ request, browser }) => {
  test.setTimeout(180_000);
  const vet = VENDOR_ACCOUNTS.vets[1]; // Koramangala Pet Hospital
  const app = await customerApp(request, 21);
  const { service, pet, booking } = await paidVetBooking(app, vet.businessName, 'Vaccination visit');

  const vendorPage = await openVendorPanel(browser, vet);
  await test.step('clinic accepts the paid request', async () => {
    await vendorBookingAction(vendorPage, booking._id, 'Accept');
    await expect(badge(vendorPage, 'accepted')).toBeVisible();
    await expect(badge(vendorPage, 'paid')).toBeVisible();
  });

  await test.step('customer sees free cancellation and cancels', async () => {
    const details = await appointmentDetails(app, booking._id);
    expect(details.state).toBe('confirmed');
    expect(details.policy.canCancel).toBe(true);
    expect(new Date(details.policy.freeCancellationUntil).getTime()).toBeGreaterThan(Date.now());
    const cancelled = await app.post(`bookings/${booking._id}/actions`, { action: 'cancel' });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.payment.status).toBe('refunded');
    expect(cancelled.payment.refundId).toMatch(/^rfnd_mock_/);
    // Inside the window: no late-cancellation note.
    expect(cancelled.statusHistory.at(-1).note ?? '').not.toContain('less than');
  });

  await test.step('customer app shows the booking cancelled and refunded', async () => {
    const details = await appointmentDetails(app, booking._id);
    expect(details).toMatchObject({ state: 'cancelled', paymentStatus: 'refunded' });
    expect(details.progress.ended).toBe('cancelled');
    expect(details.actions.cancel).toBe(false);
    expect(await appointmentCard(app, 'upcoming', booking._id)).toBeNull();
    expect(await appointmentCard(app, 'cancelled', booking._id)).toMatchObject({ paymentStatus: 'refunded', amountPaise: service.pricePaise });
  });

  await test.step('clinic sees it cancelled and refunded, and the refund in Earnings', async () => {
    await vendorPage.goto(vendorUrl(`/bookings/${booking._id}`));
    await expect(vendorPage.getByRole('heading', { name: `${pet.name} · Vaccination visit` })).toBeVisible();
    await expect(badge(vendorPage, 'cancelled')).toBeVisible();
    await expect(badge(vendorPage, 'refunded')).toBeVisible();
    await expect(vendorPage.getByRole('listitem').filter({ hasText: 'Cancelled' })).toBeVisible();
    await expect(vendorPage.getByRole('button', { name: 'Accept' })).toHaveCount(0);
    await vendorPage.getByRole('button', { name: /^Notifications/ }).click();
    await expect(vendorPage.getByText('A booking was cancelled').first()).toBeVisible();
    await vendorPage.goto(vendorUrl('/earnings'));
    const row = vendorPage.getByRole('row').filter({ hasText: booking.code });
    await expect(row).toContainText('cancelled');
    await expect(row).toContainText('refunded');
    await expect(row).toContainText(rupees(service.pricePaise));
  });

  await test.step('admin sees the refund on the booking', async () => {
    const adminPage = await openAdminPanel(browser);
    await adminPage.goto(adminUrl(`/bookings?paymentStatus=refunded&code=${booking.code}`));
    const row = adminPage.getByRole('row').filter({ hasText: booking.code });
    await expect(row).toContainText('cancelled');
    await expect(row).toContainText('refunded');
    await row.getByRole('link', { name: booking.code }).click();
    const payment = adminPage.locator('section').filter({ has: adminPage.getByRole('heading', { name: 'Payment' }) });
    await expect(payment).toContainText('refunded');
    await expect(payment).toContainText(/rfnd_mock_/);
    // Already refunded: no second refund or cancel is offered.
    await expect(adminPage.getByRole('button', { name: 'Refund' })).toHaveCount(0);
    await expect(adminPage.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);
  });
  await app.dispose();
});

test('admin issues a partial refund on a completed paid visit', async ({ request, browser }) => {
  test.setTimeout(180_000);
  const vet = VENDOR_ACCOUNTS.vets[2]; // Whitefield Animal Care
  const app = await customerApp(request, 22);
  const { service, booking } = await paidVetBooking(app, vet.businessName, 'General consultation');
  const partialPaise = 20_000;

  const vendorPage = await openVendorPanel(browser, vet);
  await test.step('clinic accepts, the visit happens, clinic completes it', async () => {
    await vendorBookingAction(vendorPage, booking._id, 'Accept');
    await startedMinutesAgo(booking._id, 45);
    await vendorBookingAction(vendorPage, booking._id, 'Mark completed');
    await expect(badge(vendorPage, 'completed')).toBeVisible();
    expect((await appointmentDetails(app, booking._id)).state).toBe('completed');
  });

  const adminPage = await openAdminPanel(browser);
  await test.step('admin refunds ₹200 of the ₹500 paid', async () => {
    await adminPage.goto(adminUrl(`/bookings/${booking._id}`));
    await expect(badge(adminPage, 'completed')).toBeVisible();
    await adminPage.getByRole('button', { name: 'Refund' }).click();
    const dialog = openDialog(adminPage);
    await expect(dialog.getByRole('heading', { name: `Refund ${rupees(service.pricePaise)}?` })).toBeVisible();
    await dialog.getByLabel(/Partial refund amount/).fill(String(partialPaise / 100));
    await expect(dialog.getByRole('heading', { name: `Refund ${rupees(partialPaise)}?` })).toBeVisible();
    await dialog.getByLabel('Reason').fill('Goodwill: long wait at the clinic');
    await dialog.getByRole('button', { name: 'Issue refund' }).click();
    await expect(dialog).toHaveCount(0);
    const payment = adminPage.locator('section').filter({ has: adminPage.getByRole('heading', { name: 'Payment' }) });
    await expect(payment).toContainText(/rfnd_mock_/);
    const history = adminPage.locator('section').filter({ has: adminPage.getByRole('heading', { name: 'Status history' }) });
    await expect(history.getByRole('row').filter({ hasText: 'admin refund' })).toContainText(`Goodwill: long wait at the clinic (₹${(partialPaise / 100).toFixed(2)})`);
  });

  await test.step('customer is told about the refund and the booking shows it', async () => {
    const notes = await notificationsOf(app);
    expect(notes.some((n) => n.type === 'booking.admin_refund' && n.data?.bookingId === booking._id && n.title === 'Refund issued by Nurvia support')).toBe(true);
    const details = await appointmentDetails(app, booking._id);
    expect(details.state).toBe('completed');
    expect(['refunded', 'refund_pending']).toContain(details.paymentStatus);
  });

  await test.step('clinic is told too', async () => {
    await vendorPage.goto(vendorUrl(`/bookings/${booking._id}`));
    await vendorPage.getByRole('button', { name: /^Notifications/ }).click();
    await expect(vendorPage.getByText('Refund issued by Nurvia support').first()).toBeVisible();
  });
  await app.dispose();
});

// The admin refund route (backend/src/modules/admin/management.routes.js) sets payment.status to "refunded" for
// any amount and keeps no refunded amount, so a ₹200 goodwill refund on a ₹500 visit reads as a full refund
// everywhere: the customer cannot see how much came back, vendor Earnings count ₹500 refunded, and the settlement
// (finance.service.js, completed + payment.status "paid" only) drops the visit, so the clinic is paid nothing for it.
test.fixme('a partial refund keeps the rest of the payment: customer sees ₹200 back, clinic is still settled ₹300', async () => {});
