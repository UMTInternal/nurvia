// Journey 7: a pet parent lists a rescued puppy for adoption from the app; it waits for Nurvia's review and nobody
// else can see it; a moderator approves it in the admin panel; two other members find it on Adoption Browse and
// apply; the lister shortlists one, then approves them and marks the puppy adopted, which closes the other
// application. Every hop is checked on the side that sees it.
import { expect, test } from '@playwright/test';
import { STAFF } from '../../fixtures/accounts.js';
import { adminUrl, customerApp, notificationsOf, openAdminPanel, openDialog } from './helpers.js';

test('adoption: list, moderate, browse, apply, shortlist, approve, adopted', async ({ request, browser }) => {
  test.setTimeout(180_000);
  const lister = await customerApp(request, 29);
  const adopter = await customerApp(request, 30);
  const other = await customerApp(request, 28);
  const name = `Biscuit ${Date.now().toString(36)}`;
  const browse = async (app) => (await app.get('adoption/browse', { city: 'Bengaluru', limit: 50 })).items.find((c) => c.name === name) ?? null;
  let listing;
  let application;
  let otherApplication;

  await test.step('lister uploads a photo and creates the listing; it waits for review', async () => {
    const photo = await lister.upload('adoption', { name: 'biscuit.png' });
    listing = await lister.post('adoption/listings', {
      name, species: 'dog', breed: 'Indie', sex: 'male', ageMonths: 4,
      description: 'Found near Indiranagar metro at three weeks old, now healthy, playful and fully litter trained.',
      photoFileIds: [photo._id], vaccinated: true, dewormed: true, sterilized: false,
      locality: 'Indiranagar', city: 'Bengaluru', foster: { locality: 'Indiranagar', note: 'Fostering until he finds a home' },
      temperament: 'Gentle with kids and cats', requirements: 'Home visit before adoption',
    }, { expectStatus: 201 });
    expect(listing.status).toBe('pending_review');
    const mine = await lister.get('adoption/listings', { mine: 'true', limit: 50 });
    expect(mine.items.find((l) => l._id === listing._id)?.stage).toBe('pending_review');
    expect(await browse(adopter), 'not on Adoption Browse before review').toBeNull();
    expect((await adopter.try('GET', `adoption/listings/${listing._id}`)).status).toBe(404);
    expect((await adopter.try('POST', `adoption/listings/${listing._id}/applications`, { message: 'I would love to adopt him please.' })).status).toBe(404);
  });

  const admin = await openAdminPanel(browser, STAFF.ops);
  await test.step('moderator approves the listing in Moderation → Adoption listings', async () => {
    await admin.goto(adminUrl('/moderation'));
    await admin.getByRole('tab', { name: 'Adoption listings' }).click();
    await admin.getByLabel('Status').selectOption('pending_review');
    const row = admin.getByRole('row').filter({ hasText: name });
    await expect(row).toContainText('dog, Indie · Bengaluru');
    await expect(row.getByText('pending review', { exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Approve' }).click();
    const dialog = openDialog(admin);
    await expect(dialog).toContainText('The listing becomes visible to everyone in the app.');
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row).toHaveCount(0); // no longer pending review
    await admin.getByLabel('Status').selectOption('open');
    await expect(admin.getByRole('row').filter({ hasText: name }).getByText('open', { exact: true })).toBeVisible();
  });

  await test.step('lister is told it is live; members find it on Adoption Browse', async () => {
    expect((await notificationsOf(lister)).some((n) => n.title === 'Your adoption listing is live')).toBe(true);
    const card = await browse(adopter);
    expect(card, 'listing on Adoption Browse').toBeTruthy();
    expect(card).toMatchObject({ stage: 'available', ageLabel: 'Puppy · 4 mos', locality: 'Indiranagar', hasRequirements: true, myApplication: null });
    expect(card.foster).toMatchObject({ locality: 'Indiranagar', reviewedByNurvia: true });
    expect(card.photo).toBeTruthy();
    await adopter.put(`adoption/listings/${listing._id}/save`);
    expect((await adopter.get('adoption/saved', { limit: 50 })).items.some((l) => l._id === listing._id)).toBe(true);
  });

  await test.step('two members apply; the lister can not apply to their own listing', async () => {
    application = await adopter.post(`adoption/listings/${listing._id}/applications`, {
      message: 'We have a fenced garden and adopted an indie before; he would have a playmate.',
      home: { type: 'independent_house', hasOtherPets: true, hasChildren: false, experience: 'Two indies over ten years' },
      contactPhone: '9000000030',
    }, { expectStatus: 201 });
    expect(application.status).toBe('submitted');
    otherApplication = await other.post(`adoption/listings/${listing._id}/applications`, { message: 'First-time adopter, work from home, flat with a balcony.', home: { type: 'apartment' } }, { expectStatus: 201 });
    expect((await lister.try('POST', `adoption/listings/${listing._id}/applications`, { message: 'Applying to my own listing here.' })).status).toBe(400);

    expect((await browse(adopter)).myApplication).toEqual({ _id: application._id, status: 'submitted' });
    expect((await browse(other)).stage).toBe('application_received');
    const titles = (await notificationsOf(lister)).filter((n) => n.title === `New adoption application for ${name}`);
    expect(titles).toHaveLength(2);
  });

  await test.step('lister reviews applications and shortlists one; the stage moves to under discussion', async () => {
    const apps = await lister.get(`adoption/listings/${listing._id}/applications`, { limit: 50 });
    expect(apps.items.map((a) => a._id).sort()).toEqual([application._id, otherApplication._id].sort());
    expect(apps.items.find((a) => a._id === application._id).applicant.phone).toBeTruthy();
    // Only the lister moves an application; the applicant cannot shortlist themselves.
    expect((await adopter.try('PATCH', `adoption/applications/${application._id}`, { status: 'shortlisted' })).status).toBe(403);
    const shortlisted = await lister.patch(`adoption/applications/${application._id}`, { status: 'shortlisted' });
    expect(shortlisted.status).toBe('shortlisted');
    expect((await notificationsOf(adopter)).some((n) => n.title === 'Adoption application shortlisted')).toBe(true);
    expect((await adopter.get('adoption/applications/mine', { limit: 50 })).items.find((a) => a._id === application._id)?.status).toBe('shortlisted');
    expect((await browse(other)).stage).toBe('under_discussion');
  });

  await test.step('lister approves the adopter and marks the puppy adopted; the other application is closed', async () => {
    expect((await lister.patch(`adoption/applications/${application._id}`, { status: 'approved', note: 'See you Saturday' })).status).toBe('approved');
    expect((await notificationsOf(adopter)).some((n) => n.title === 'Adoption application approved')).toBe(true);
    const adopted = await lister.post(`adoption/listings/${listing._id}/status`, { status: 'adopted' });
    expect(adopted.status).toBe('adopted');

    const mine = (await adopter.get('adoption/applications/mine', { limit: 50 })).items.find((a) => a._id === application._id);
    expect(mine).toMatchObject({ status: 'approved', statusNote: 'See you Saturday' });
    expect(mine.listing.status).toBe('adopted');
    const theirs = (await other.get('adoption/applications/mine', { limit: 50 })).items.find((a) => a._id === otherApplication._id);
    expect(theirs).toMatchObject({ status: 'rejected', statusNote: 'Listing adopted' });
    expect(await browse(other), 'adopted listings leave Adoption Browse').toBeNull();
    expect((await adopter.get('adoption/saved', { limit: 50 })).items.some((l) => l._id === listing._id), 'adopted listings leave Saved').toBe(false);
    expect((await other.get(`adoption/listings/${listing._id}`)).stage).toBe('adopted');
  });

  await test.step('admin sees the listing adopted', async () => {
    await admin.getByLabel('Status').selectOption('adopted');
    const row = admin.getByRole('row').filter({ hasText: name });
    await expect(row.getByText('adopted', { exact: true })).toBeVisible();
    await expect(row.getByRole('button')).toHaveCount(0); // owners manage adopted listings, moderators can not reopen them
  });
  await Promise.all([lister.dispose(), adopter.dispose(), other.dispose()]);
});
