// Journey 3: a groomer that visits homes (Tail Waggers Salon, vendor 8) lists a home-visit service; a pet parent
// books it to pay at the visit; the salon moves the appointment, the parent moves it again (which needs the salon
// to confirm again), and on the day nobody is home: the salon marks a no-show.
import { expect, test } from '@playwright/test';
import { VENDOR_ACCOUNTS } from '../../fixtures/accounts.js';
import {
  adminUrl, appointmentCard, appointmentDetails, badge, bookThroughApp, customerApp, firstFreeSlot, firstPet, istDay, notificationsOf,
  openAdminPanel, openDialog, openVendorPanel, startedMinutesAgo, vendorBookingAction, vendorUrl,
} from './helpers.js';

test('home-visit grooming: list service, book, salon and customer reschedule, no-show', async ({ request, browser }) => {
  test.setTimeout(240_000);
  const salon = VENDOR_ACCOUNTS.groomers[2]; // Tail Waggers Salon, home visits
  expect(salon.businessName).toBe('Tail Waggers Salon');
  const serviceName = `Home spa groom ${Date.now().toString(36)}`;
  const app = await customerApp(request, 23);
  const pet = await firstPet(app);
  const s = {};

  const vendorPage = await openVendorPanel(browser, salon);
  await test.step('salon adds a home-visit service', async () => {
    await vendorPage.goto(vendorUrl('/services'));
    await vendorPage.getByRole('button', { name: 'Add service' }).click();
    const dialog = openDialog(vendorPage);
    await dialog.getByLabel('Name').fill(serviceName);
    await dialog.getByLabel('Description').fill('Bath, blow-dry and nail trim at your home. We bring the tub.');
    await dialog.getByLabel('Price (₹)').fill('1499');
    await dialog.getByLabel('Duration (minutes)').fill('90');
    await dialog.getByLabel('Where').selectOption('home_visit');
    await dialog.getByRole('button', { name: 'Add service' }).click();
    await expect(dialog).toHaveCount(0);
    const row = vendorPage.getByRole('row').filter({ hasText: serviceName });
    await expect(row).toContainText('Home visit');
    await expect(row).toContainText('₹1,499');
    await expect(row).toContainText('active');
  });

  await test.step('customer filters for home visits and finds the new service', async () => {
    const list = await app.get('vendors', { limit: 30, sort: 'recommended', city: 'Bengaluru', homeVisits: 'true' });
    const found = list.items.find((v) => v.businessName === salon.businessName);
    expect(found, 'the salon is listed for home visits').toBeTruthy();
    expect(list.items.every((v) => v.homeVisits)).toBe(true);
    s.vendorId = found._id;
    s.service = (await app.get(`vendors/${s.vendorId}`)).services.find((x) => x.name === serviceName);
    expect(s.service).toMatchObject({ mode: 'home_visit', pricePaise: 149_900, durationMin: 90 });
  });

  await test.step('customer books it to pay at the visit', async () => {
    s.slot = await firstFreeSlot(app, s.vendorId, s.service._id, { startDay: 2 });
    const { quote, booking } = await bookThroughApp(app, { vendorId: s.vendorId, serviceId: s.service._id, petId: pet._id, scheduledAt: s.slot, notes: 'Flat 4B, ring twice' });
    expect(quote.paymentModes.find((m) => m.default).key).toBe('pay_at_provider');
    expect(booking).toMatchObject({ paymentMode: 'pay_at_provider', serviceSnapshot: { mode: 'home_visit' } });
    s.booking = booking;
    expect(await appointmentCard(app, 'upcoming', booking._id)).toMatchObject({ paymentMode: 'pay_at_provider', paymentStatus: 'unpaid', state: 'requested' });
  });

  await test.step('salon sees a pending home visit and accepts it', async () => {
    await vendorPage.goto(vendorUrl('/bookings'));
    const row = vendorPage.getByRole('row').filter({ hasText: s.booking.code });
    await expect(row).toContainText('home visit');
    await expect(row).toContainText('pending');
    await expect(row).toContainText('unpaid');
    await expect(row).toContainText('Flat 4B, ring twice');
    await vendorBookingAction(vendorPage, s.booking._id, 'Accept');
    await expect(badge(vendorPage, 'accepted')).toBeVisible();
  });

  await test.step('salon moves the visit to another day', async () => {
    await vendorPage.getByRole('button', { name: 'Reschedule' }).click();
    const dialog = openDialog(vendorPage);
    await expect(dialog.getByRole('heading', { name: `Reschedule ${s.booking.code}` })).toBeVisible();
    await dialog.getByLabel('Day').fill(istDay(5));
    const slot = dialog.getByRole('radio').first();
    await expect(slot).toBeVisible();
    await slot.click();
    await dialog.getByRole('button', { name: 'Move booking' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(vendorPage.getByRole('listitem').filter({ hasText: 'Rescheduled' })).toBeVisible();
    await expect(badge(vendorPage, 'accepted')).toBeVisible();
  });

  await test.step('customer sees the new time, still confirmed, and is notified', async () => {
    const details = await appointmentDetails(app, s.booking._id);
    expect(details.state).toBe('confirmed');
    expect(details.scheduledAt).not.toBe(s.slot);
    expect(details.scheduledAt.slice(0, 10) >= istDay(4)).toBe(true);
    s.vendorTime = details.scheduledAt;
    expect(details.policy.canReschedule).toBe(true);
    const notes = await notificationsOf(app);
    expect(notes.some((n) => n.type === 'booking.reschedule' && n.data?.bookingId === s.booking._id)).toBe(true);
  });

  await test.step('customer moves it again, which sends it back to the salon to confirm', async () => {
    const newTime = await firstFreeSlot(app, s.vendorId, s.service._id, { startDay: 3 });
    expect(newTime).not.toBe(s.vendorTime);
    const moved = await app.post(`bookings/${s.booking._id}/actions`, { action: 'reschedule', scheduledAt: newTime });
    expect(moved.status).toBe('pending');
    expect(new Date(moved.scheduledAt).toISOString()).toBe(new Date(newTime).toISOString());
    expect((await appointmentDetails(app, s.booking._id)).state).toBe('requested');
  });

  await test.step('salon sees it pending again and re-confirms', async () => {
    await vendorPage.goto(vendorUrl(`/bookings/${s.booking._id}`));
    await expect(badge(vendorPage, 'pending')).toBeVisible();
    await expect(vendorPage.getByRole('listitem').filter({ hasText: 'Rescheduled' })).toHaveCount(2);
    await vendorBookingAction(vendorPage, s.booking._id, 'Accept');
    await expect(badge(vendorPage, 'accepted')).toBeVisible();
    expect((await appointmentDetails(app, s.booking._id)).state).toBe('confirmed');
  });

  await test.step('nobody is home: the salon marks a no-show after the start time', async () => {
    await startedMinutesAgo(s.booking._id, 20);
    await vendorBookingAction(vendorPage, s.booking._id, 'No-show', 'Door locked, no answer on phone');
    await expect(badge(vendorPage, 'no_show')).toBeVisible();
    await expect(vendorPage.getByText('“Door locked, no answer on phone”')).toBeVisible();
    await expect(vendorPage.getByRole('button', { name: 'Mark completed' })).toHaveCount(0);
  });

  await test.step('customer sees the no-show under past visits, with no review offered', async () => {
    const details = await appointmentDetails(app, s.booking._id);
    expect(details).toMatchObject({ state: 'no_show', paymentStatus: 'unpaid' });
    expect(details.progress.ended).toBe('no_show');
    expect(details.actions.review).toBe(false);
    expect(await appointmentCard(app, 'past', s.booking._id)).toMatchObject({ status: 'no_show' });
    expect((await app.try('POST', 'reviews', { bookingId: s.booking._id, rating: 1 })).status).toBe(409);
  });

  await test.step('admin sees the no-show', async () => {
    const adminPage = await openAdminPanel(browser);
    await adminPage.goto(adminUrl(`/bookings?status=no_show&code=${s.booking.code}`));
    const row = adminPage.getByRole('row').filter({ hasText: s.booking.code });
    await expect(row).toContainText(salon.businessName);
    await expect(row).toContainText('no show');
    await expect(row).toContainText('unpaid');
  });
  await app.dispose();
});
