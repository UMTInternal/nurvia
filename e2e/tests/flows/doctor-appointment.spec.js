// Journey 1: a pet parent finds a vet near Indiranagar, books a consultation with a preferred doctor and pays
// online; the clinic accepts, assigns a doctor, completes the visit and shares the visit notes; the parent accepts
// them into the pet's health records and reviews the clinic; the clinic replies; Nurvia admin sees all of it.
//
// The customer app reads bookings (GET /bookings/appointments, /bookings/{id}/details), never the vendor-side
// Appointment model (/vendors/me/appointments, walk-ins the vendor types in), so this journey is about bookings.
import { expect, test } from '@playwright/test';
import { BENGALURU_AREAS } from '../../../backend/scripts/realistic-data.js';
import { VENDOR_ACCOUNTS } from '../../fixtures/accounts.js';
import {
  adminUrl, appointmentCard, appointmentDetails, bookThroughApp, customerApp, firstFreeSlot, firstPet, notificationsOf,
  openAdminPanel, openDialog, openVendorPanel, payBookingWithMock, rupees, startedMinutesAgo, vendorApi, vendorUrl,
} from './helpers.js';

test('doctor appointment: find a vet, book a doctor, pay, visit, health record, review, reply, admin view', async ({ request, browser }) => {
  test.setTimeout(240_000);
  const vet = VENDOR_ACCOUNTS.vets[0]; // Happy Tails Veterinary Clinic, Indiranagar
  const [locality, , lat, lng] = BENGALURU_AREAS[0];
  const app = await customerApp(request, 20);
  const clinicApi = await vendorApi(request, vet);
  const pet = await firstPet(app, 'dog');
  const s = {}; // what the journey learns along the way

  await test.step(`customer finds ${vet.businessName} near ${locality}`, async () => {
    const list = await app.get('vendors', { limit: 30, sort: 'recommended', lat, lng, nearby: 'all' });
    const clinic = list.items.find((v) => v.businessName === vet.businessName);
    expect(clinic, `${vet.businessName} is listed near ${locality}`).toBeTruthy();
    expect(clinic.bookable).toBe(true);
    expect(clinic.distanceKm).toBeLessThan(3);
    s.vendorId = clinic._id;
    const profile = await app.get(`vendors/${s.vendorId}`);
    s.service = profile.services.find((x) => x.name === 'General consultation');
    expect(s.service).toBeTruthy();
    s.ratingBefore = { avg: profile.ratingAvg, count: profile.ratingCount };
    const staff = (await app.get(`vendors/${s.vendorId}/staff`)).items.filter((x) => x.role === 'vet');
    expect(staff.length, 'the clinic lists its doctors').toBeGreaterThanOrEqual(2);
    [s.preferred, s.assigned] = staff;
  });

  await test.step('customer sees free slots for the preferred doctor and books, paying online', async () => {
    s.slot = await firstFreeSlot(app, s.vendorId, s.service._id, { staffId: s.preferred._id });
    const { quote, booking } = await bookThroughApp(app, {
      vendorId: s.vendorId, serviceId: s.service._id, petId: pet._id, scheduledAt: s.slot, staffId: s.preferred._id, payOnline: true, notes: 'Scratching his left ear a lot',
    });
    expect(quote.pricing.totalPaise).toBe(s.service.pricePaise);
    expect(quote.paymentModes.map((m) => m.key)).toContain('online');
    expect(quote.staff.name).toBe(s.preferred.name);
    s.booking = booking;
    const { paid } = await payBookingWithMock(app, booking._id);
    expect(paid.payment.status).toBe('paid');
    const details = await appointmentDetails(app, booking._id);
    expect(details).toMatchObject({ state: 'requested', paymentStatus: 'paid', paymentMode: 'online', amountPaise: s.service.pricePaise, staffRequested: true });
    expect(details.staff.name).toBe(s.preferred.name);
    expect(await appointmentCard(app, 'upcoming', booking._id)).toMatchObject({ status: 'pending', code: booking.code });
  });

  const vendorPage = await openVendorPanel(browser, vet);
  await test.step('clinic sees the request pending and paid, and accepts it', async () => {
    await vendorPage.goto(vendorUrl('/bookings'));
    const row = vendorPage.getByRole('row').filter({ hasText: s.booking.code });
    await expect(row).toContainText(pet.name);
    await expect(row).toContainText('pending');
    await expect(row).toContainText('paid');
    await row.getByRole('link', { name: new RegExp(pet.name) }).click();
    await expect(vendorPage.getByRole('heading', { name: `${pet.name} · General consultation` })).toBeVisible();
    await expect(vendorPage.getByText('Scratching his left ear a lot', { exact: false }).first()).toBeVisible();
    await vendorPage.getByRole('button', { name: 'Accept' }).click();
    await openDialog(vendorPage).getByRole('button', { name: 'Accept' }).click();
    await expect(openDialog(vendorPage)).toHaveCount(0);
    await expect(vendorPage.getByText('accepted', { exact: true }).first()).toBeVisible();
    // Not started yet: completing is not offered.
    await expect(vendorPage.getByRole('button', { name: 'Mark completed' })).toHaveCount(0);
  });

  await test.step('clinic assigns a doctor (workspace API: the vendor panel has no doctor picker)', async () => {
    const res = await clinicApi.put(`vendors/me/bookings/${s.booking._id}/staff`, { staffId: s.assigned._id });
    expect(String(res.assignedStaff)).toBe(s.assigned._id);
  });

  await test.step('customer sees the booking confirmed with the assigned doctor', async () => {
    const details = await appointmentDetails(app, s.booking._id);
    expect(details.state).toBe('confirmed');
    expect(details.staff.name).toBe(s.assigned.name);
    expect(details.progress.steps.find((x) => x.key === 'confirmed').at).toBeTruthy();
    const notes = await notificationsOf(app);
    expect(notes.some((n) => n.type === 'booking.accept' && n.data?.bookingId === s.booking._id)).toBe(true);
  });

  await test.step('the visit time arrives and the clinic marks it completed', async () => {
    await startedMinutesAgo(s.booking._id, 40);
    await vendorPage.reload();
    await vendorPage.getByRole('button', { name: 'Mark completed' }).click();
    await openDialog(vendorPage).getByRole('button', { name: 'Mark completed' }).click();
    await expect(openDialog(vendorPage)).toHaveCount(0);
    await expect(vendorPage.getByText('completed', { exact: true }).first()).toBeVisible();
    await expect(vendorPage.getByRole('listitem').filter({ hasText: 'Completed' })).toBeVisible();
  });

  await test.step('clinic upgrades to Pro in Plan & billing (visit records are a Pro feature)', async () => {
    expect((await clinicApi.get('vendors/me/subscription')).features.visit_records).toBe(false);
    await vendorPage.goto(vendorUrl('/billing'));
    await vendorPage.getByRole('button', { name: 'Choose Pro' }).click();
    const checkout = openDialog(vendorPage);
    await expect(checkout.getByRole('heading', { name: /^Pro, 1?2? ?months?$/ })).toBeVisible();
    await checkout.getByRole('button', { name: /^Pay ₹/ }).click();
    await expect(checkout).toHaveCount(0);
    await expect(vendorPage.getByRole('heading', { name: 'Pro', exact: true }).first()).toBeVisible();
    expect((await clinicApi.get('vendors/me/subscription')).features.visit_records).toBe(true);
  });

  await test.step('clinic writes the visit notes and shares them (workspace API: no visit-notes screen in the panel)', async () => {
    const visit = await clinicApi.post('vendors/me/visits', {
      kind: 'vet', bookingId: s.booking._id, staffId: s.assigned._id, summary: 'Otitis externa, left ear',
      data: { complaint: 'Scratching left ear', diagnosis: 'Otitis externa', weightKg: 24.5, prescriptions: [{ drug: 'Otomax ear drops', dose: '4 drops', frequency: 'twice a day', durationDays: 7 }] },
    }, { expectStatus: 201 });
    await clinicApi.post(`vendors/me/visits/${visit._id}/complete`);
    const shared = await clinicApi.post(`vendors/me/visits/${visit._id}/share`);
    expect(shared).toBeTruthy();
    s.visitId = visit._id;
  });

  await test.step('customer accepts the shared record into the pet health records', async () => {
    const shares = await app.get('record-shares', { status: 'pending' });
    const share = shares.find((x) => String(x.pet._id) === pet._id && x.record.title === 'Otitis externa, left ear');
    expect(share, 'the visit notes wait for the owner').toBeTruthy();
    expect(share.record.type).toBe('prescription');
    expect(share.vendor.businessName).toBe(vet.businessName);
    await app.post(`record-shares/${share._id}/accept`, { remindFollowUp: false });
    const records = await app.get(`pets/${pet._id}/records`, { limit: 50 });
    const record = records.items.find((r) => r.title === 'Otitis externa, left ear');
    expect(record).toMatchObject({ type: 'prescription', source: 'clinic' });
    expect(record.vet.clinic).toBe(vet.businessName);
    const visits = await app.get(`pets/${pet._id}/visits`);
    expect(visits.items.some((v) => v._id === s.visitId)).toBe(true);
  });

  await test.step('customer sees the visit completed and reviews the clinic', async () => {
    const details = await appointmentDetails(app, s.booking._id);
    expect(details.state).toBe('completed');
    expect(details.actions.review).toBe(true);
    s.reviewText = `Dr. ${s.assigned.name.split(' ')[1]} was gentle with ${pet.name} (${s.booking.code})`;
    s.review = await app.post('reviews', { bookingId: s.booking._id, rating: 5, text: s.reviewText }, { expectStatus: 201 });
    expect((await appointmentDetails(app, s.booking._id)).actions.review).toBe(false);
    // Once only.
    expect((await app.try('POST', 'reviews', { bookingId: s.booking._id, rating: 4 })).status).toBeGreaterThanOrEqual(400);
    const profile = await app.get(`vendors/${s.vendorId}`);
    expect(profile.ratingCount).toBe(s.ratingBefore.count + 1);
    s.ratingAfter = { avg: profile.ratingAvg, count: profile.ratingCount };
  });

  await test.step('clinic replies to the review in the panel', async () => {
    await vendorPage.goto(vendorUrl('/reviews'));
    const card = vendorPage.getByRole('article').filter({ hasText: s.reviewText });
    await card.getByLabel('Reply').fill('Thank you! Keep the ear dry and see us in a week.');
    await card.getByRole('button', { name: 'Post reply' }).click();
    // Replied reviews leave the "Needs a reply" view.
    await expect(card).toHaveCount(0);
    await vendorPage.getByRole('button', { name: 'All' }).click();
    await expect(vendorPage.getByRole('article').filter({ hasText: s.reviewText })).toContainText('Keep the ear dry');
  });

  await test.step('customer sees the reply on the clinic reviews', async () => {
    const reviews = await app.get('reviews', { vendor: s.vendorId, limit: 20 });
    const mine = reviews.items.find((r) => r.text === s.reviewText);
    expect(mine.vendorReply.text).toContain('Keep the ear dry');
  });

  const adminPage = await openAdminPanel(browser);
  await test.step('admin finds the booking with its payment', async () => {
    await adminPage.goto(adminUrl(`/bookings?code=${s.booking.code}`));
    const row = adminPage.getByRole('row').filter({ hasText: s.booking.code });
    await expect(row).toContainText(vet.businessName);
    await expect(row).toContainText('completed');
    await expect(row).toContainText('paid');
    await row.getByRole('link', { name: s.booking.code }).click();
    await expect(adminPage.getByRole('heading', { name: new RegExp(`Booking ${s.booking.code}`) })).toBeVisible();
    const payment = adminPage.locator('section').filter({ has: adminPage.getByRole('heading', { name: 'Payment' }) });
    await expect(payment).toContainText('paid');
    await expect(payment).toContainText('mock');
    await expect(payment).toContainText(rupees(s.service.pricePaise));
    const history = adminPage.locator('section').filter({ has: adminPage.getByRole('heading', { name: 'Status history' }) });
    for (const action of ['create', 'accept', 'complete']) await expect(history.getByRole('cell', { name: action, exact: true })).toBeVisible();
  });

  await test.step('admin sees the review in moderation and the updated vendor rating', async () => {
    await adminPage.goto(adminUrl('/moderation?type=reviews'));
    const row = adminPage.getByRole('row').filter({ hasText: s.reviewText });
    await expect(row).toContainText(vet.businessName);
    await expect(row).toContainText('visible');
    await adminPage.goto(adminUrl(`/vendors/${s.vendorId}`));
    await expect(adminPage.getByText(`${s.ratingAfter.avg} ★ from ${s.ratingAfter.count}`)).toBeVisible();
  });

  await app.dispose();
  await clinicApi.dispose();
});
