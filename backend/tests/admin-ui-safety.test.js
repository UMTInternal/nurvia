import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NfcTag } from '../src/modules/nfc/nfc.model.js';
import { Pet } from '../src/modules/pets/pet.model.js';
import { ProductReview } from '../src/modules/shop/aftercare.model.js';
import { SosIncident, SosResponder } from '../src/modules/sos/sos.model.js';
import { createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

// The admin panel pages for pets, NFC, SOS, rescue, community, AI content and product reviews.
let admin, staff, owner, other;
let pet, incident;
const oid = () => new mongoose.Types.ObjectId();
const point = { type: 'Point', coordinates: [77.59, 12.97] };

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  staff = await createAdmin('staff');
  owner = await signUpByPhone('Asha');
  other = await signUpByPhone('Meera');
  const ownerId = new mongoose.Types.ObjectId(owner.user._id);
  await tenantRun(async () => {
    pet = await Pet.create({ owner: ownerId, name: 'Bruno', species: 'dog', microchipId: 'CHIP123', notes: 'private note', lost: { active: true, since: new Date(), lastSeenArea: 'Indiranagar' } });
    incident = await SosIncident.create({ code: 'SOSTEST1', type: 'lost_pet', reporter: ownerId, description: 'Lost near the park', location: point, area: 'Indiranagar', city: 'Bengaluru' });
    await SosResponder.create({ user: ownerId, kind: 'volunteer', location: point, phone: '+919800000000' });
  });
});
afterAll(stopDb);

describe('pets', () => {
  it('lists and filters pets, and shows a detail without private notes', async () => {
    const list = await staff.http.get('/admin/pets?q=bru&species=dog&lost=true').expect(200);
    expect(list.body.items[0]).toMatchObject({ name: 'Bruno', species: 'dog', microchipId: 'CHIP123', owner: { name: 'Asha' }, lost: { active: true } });
    expect(list.body).toMatchObject({ page: 1, total: 1 });
    await staff.http.get(`/admin/pets?owner=${owner.user._id}`).expect(200);

    const detail = await staff.http.get(`/admin/pets/${pet._id}`).expect(200);
    expect(detail.body).toMatchObject({ name: 'Bruno', recordCounts: {}, openReminders: 0, bookings: [], tags: [] });
    expect(detail.body.owner.name).toBe('Asha');
    for (const f of ['notes', 'emergencyNotes', 'conditions', 'allergies']) expect(detail.body).not.toHaveProperty(f);
  });
  it('is closed to customers', async () => {
    await other.http.get('/admin/pets').expect(403);
    await other.http.get(`/admin/pets/${pet._id}`).expect(403);
  });
});

describe('nfc tags', () => {
  it('mints a batch, lists, searches, deactivates and unassigns', async () => {
    const minted = await admin.http.post('/admin/nfc/tags').send({ count: 3, kind: 'qr', batch: 'B1' }).expect(201);
    expect(minted.body).toHaveLength(3);
    expect(minted.body[0]).toMatchObject({ kind: 'qr' });
    for (const f of ['serial', 'code', 'publicUrl', '_id']) expect(minted.body[0]).toHaveProperty(f);
    await admin.http.post('/admin/nfc/tags').send({ count: 1001 }).expect(400);

    const list = await admin.http.get('/admin/nfc/tags?status=unassigned&batch=B1').expect(200);
    expect(list.body.total).toBe(3);
    expect(list.body.items[0]).toMatchObject({ kind: 'qr', batch: 'B1', status: 'unassigned' });
    const found = await admin.http.get(`/admin/nfc/tags?q=${minted.body[0].serial}`).expect(200);
    expect(found.body.items).toHaveLength(1);

    const [a, b] = minted.body;
    await tenantRun(() => NfcTag.updateOne({ _id: b._id }, { status: 'active', pet: pet._id, owner: owner.user._id, activatedAt: new Date() }));
    await admin.http.post(`/admin/nfc/tags/${a._id}/lifecycle`).send({ action: 'deactivate', reason: 'x' }).expect(400);
    const deactivated = await admin.http.post(`/admin/nfc/tags/${a._id}/lifecycle`).send({ action: 'deactivate', reason: 'Lost in transit' }).expect(200);
    expect(deactivated.body.status).toBe('deactivated');
    const unassigned = await admin.http.post(`/admin/nfc/tags/${b._id}/lifecycle`).send({ action: 'unassign', reason: 'Pet adopted' }).expect(200);
    expect(unassigned.body.status).toBe('unassigned');

    // The pet detail lists a linked tag.
    await tenantRun(() => NfcTag.updateOne({ _id: b._id }, { status: 'active', pet: pet._id }));
    const detail = await admin.http.get(`/admin/pets/${pet._id}`).expect(200);
    expect(detail.body.tags[0]).toMatchObject({ serial: b.serial, status: 'active' });
  });
  it('shows scans and found reports', async () => {
    const [tag] = (await admin.http.get('/admin/nfc/tags?status=active').expect(200)).body.items;
    await other.http.get(`/nfc/t/${tag.code}`).expect(200);
    await other.http.post(`/nfc/t/${tag.code}/found`).send({ message: 'Found him', name: 'Ravi', phone: '+919811111111' }).expect(201);
    const scans = await admin.http.get('/admin/nfc/scans?kind=found_report').expect(200);
    expect(scans.body.items[0]).toMatchObject({ kind: 'found_report', message: 'Found him', finderName: 'Ravi', finderPhone: '+919811111111', pet: { name: 'Bruno' }, tag: { serial: tag.serial } });
    expect((await admin.http.get('/admin/nfc/scans').expect(200)).body.total).toBe(2);
  });
  it('needs the nfc permission', async () => {
    await staff.http.get('/admin/nfc/tags').expect(403);
    await staff.http.get('/admin/nfc/scans').expect(403);
    await staff.http.post('/admin/nfc/tags').send({ count: 1 }).expect(403);
    await other.http.get('/admin/nfc/tags').expect(403);
  });
});

describe('sos', () => {
  it('lists incidents with filters and moderates them', async () => {
    const list = await staff.http.get('/admin/sos/incidents?type=lost_pet&status=open&hidden=false').expect(200);
    expect(list.body.items[0]).toMatchObject({ code: 'SOSTEST1', type: 'lost_pet', status: 'open', description: 'Lost near the park', area: 'Indiranagar', reporter: { name: 'Asha' } });

    await staff.http.post(`/admin/sos/incidents/${incident._id}/moderate`).send({ action: 'hide' }).expect(400);
    const hidden = await staff.http.post(`/admin/sos/incidents/${incident._id}/moderate`).send({ action: 'hide', reason: 'Fake report' }).expect(200);
    expect(hidden.body.moderation).toMatchObject({ hidden: true, reason: 'Fake report' });
    expect((await staff.http.get('/admin/sos/incidents?hidden=true').expect(200)).body.total).toBe(1);
    expect((await staff.http.get('/admin/sos/incidents?hidden=false').expect(200)).body.total).toBe(0);
    const shown = await staff.http.post(`/admin/sos/incidents/${incident._id}/moderate`).send({ action: 'unhide', reason: 'Checked, genuine' }).expect(200);
    expect(shown.body.moderation.hidden).toBe(false);
    const closed = await staff.http.post(`/admin/sos/incidents/${incident._id}/moderate`).send({ action: 'close', reason: 'Pet found' }).expect(200);
    expect(closed.body.status).toBe('resolved');
    await staff.http.post(`/admin/sos/incidents/${incident._id}/moderate`).send({ action: 'close', reason: 'Again' }).expect(409);
  });
  it('lists responders and is closed to customers', async () => {
    const list = await staff.http.get('/admin/sos/responders?kind=volunteer').expect(200);
    expect(list.body.items[0]).toMatchObject({ kind: 'volunteer', radiusKm: 5, active: true, phone: '+919800000000', user: { name: 'Asha' } });
    await other.http.get('/admin/sos/incidents').expect(403);
    await other.http.get('/admin/sos/responders').expect(403);
    await other.http.post(`/admin/sos/incidents/${incident._id}/moderate`).send({ action: 'hide', reason: 'abc' }).expect(403);
  });
});

describe('rescue', () => {
  it('updates an ambulance request and manages shelters', async () => {
    const created = await owner.http.post('/rescue/ambulances').send({ emergencyType: 'Road accident', pickupAddress: '12 MG Road', city: 'Bengaluru' }).expect(201);
    const list = await staff.http.get('/admin/rescue/ambulances?status=requested&city=bengaluru').expect(200);
    expect(list.body.items[0]).toMatchObject({ code: created.body.code, emergencyType: 'Road accident', pickupAddress: '12 MG Road', status: 'requested', user: { name: 'Asha' } });

    const updated = await staff.http.patch(`/admin/rescue/ambulances/${list.body.items[0]._id}`).send({ status: 'dispatched', driverName: 'Kiran', vehicleNumber: 'KA01AB1234', etaMinutes: 12, note: 'On the way' }).expect(200);
    expect(updated.body).toMatchObject({ status: 'dispatched', driverName: 'Kiran', etaMinutes: 12 });
    expect(updated.body.timeline.at(-1)).toMatchObject({ status: 'dispatched', note: 'On the way' });

    const shelter = await staff.http.post('/admin/rescue/shelters').send({ name: 'Paws Home', city: 'Bengaluru', acceptedSpecies: ['dog'], totalBeds: 10, availableBeds: 4, services: ['feeding'], location: { lat: 12.97, lng: 77.59 } }).expect(201);
    await staff.http.post('/admin/rescue/shelters').send({ name: 'Bad', city: 'Bengaluru', totalBeds: 1, availableBeds: 2 }).expect(400);
    const edited = await staff.http.patch(`/admin/rescue/shelters/${shelter.body._id}`).send({ verified: true, availableBeds: 5 }).expect(200);
    expect(edited.body).toMatchObject({ verified: true, availableBeds: 5 });
    const shelters = await staff.http.get('/admin/rescue/shelters?city=bengaluru&species=dog&active=true').expect(200);
    expect(shelters.body.items[0]).toMatchObject({ name: 'Paws Home', city: 'Bengaluru', acceptedSpecies: ['dog'], totalBeds: 10, availableBeds: 5, verified: true, active: true, services: ['feeding'] });
    expect(shelters.body.items[0].location.coordinates).toEqual([77.59, 12.97]);
  });
  it('is closed to customers', async () => {
    await other.http.get('/admin/rescue/ambulances').expect(403);
    await other.http.get('/admin/rescue/shelters').expect(403);
    await other.http.post('/admin/rescue/shelters').send({ name: 'No', city: 'No' }).expect(403);
  });
});

describe('community', () => {
  it('manages groups, rules and memberships', async () => {
    const g = await staff.http.post('/admin/community/groups').send({ slug: 'indiranagar-dogs', name: 'Indiranagar Dogs', city: 'Bengaluru', visibility: 'approval' }).expect(201);
    await staff.http.patch(`/admin/community/groups/${g.body._id}`).send({ topic: 'Strays', status: 'active' }).expect(200);
    const rules = await staff.http.put(`/admin/community/groups/${g.body._id}/rules`).send({ requirePostApproval: true, maxPostsPerDay: 3, blockedKeywords: ['spam'] }).expect(200);
    expect(rules.body.rules).toMatchObject({ requirePostApproval: true, maxPostsPerDay: 3, blockedKeywords: ['spam'] });

    const list = await staff.http.get('/admin/community/groups?status=active&visibility=approval&q=indira').expect(200);
    expect(list.body.items[0]).toMatchObject({ slug: 'indiranagar-dogs', name: 'Indiranagar Dogs', topic: 'Strays', visibility: 'approval', memberCount: 0, status: 'active' });

    const join = await owner.http.post(`/community/groups/${g.body._id}/join`).send({});
    expect([200, 201]).toContain(join.status);
    const members = await staff.http.get(`/admin/community/groups/${g.body._id}/members?status=pending`).expect(200);
    expect(members.body.items[0]).toMatchObject({ status: 'pending', role: 'member', user: { name: 'Asha' } });
    const approved = await staff.http.patch(`/admin/community/memberships/${members.body.items[0]._id}`).send({ status: 'approved', role: 'moderator' }).expect(200);
    expect(approved.body).toMatchObject({ status: 'approved', role: 'moderator' });
    expect((await staff.http.get('/admin/community/groups').expect(200)).body.items[0].memberCount).toBe(1);
  });

  it('manages blogs', async () => {
    const b = await staff.http.post('/admin/community/blogs').send({ slug: 'summer-care', title: 'Summer care', body: 'Keep water out.', tags: ['Summer'], status: 'published' }).expect(201);
    await staff.http.patch(`/admin/community/blogs/${b.body._id}`).send({ category: 'Health' }).expect(200);
    const list = await staff.http.get('/admin/community/blogs?status=published&q=summer').expect(200);
    expect(list.body.items[0]).toMatchObject({ slug: 'summer-care', title: 'Summer care', body: 'Keep water out.', category: 'Health', tags: ['summer'], status: 'published', author: { name: 'staff' } });
    expect(list.body.items[0].publishedAt).toBeTruthy();
    await staff.http.delete(`/admin/community/blogs/${b.body._id}`).expect(204);
    expect((await staff.http.get('/admin/community/blogs').expect(200)).body.total).toBe(0);
  });

  it('lists care teams and activity', async () => {
    const teams = await staff.http.get('/admin/community/care-teams?q=x&city=y').expect(200);
    expect(teams.body).toMatchObject({ items: [], total: 0 });
    const activity = await staff.http.get('/admin/community/care-activity?type=fed').expect(200);
    expect(Array.isArray(activity.body.items)).toBe(true);
  });

  it('issues and lifts sanctions', async () => {
    await staff.http.post('/admin/community/sanctions').send({ userId: owner.user._id, kind: 'mute', reason: 'Spamming', expiresAt: new Date(Date.now() - 1000).toISOString() }).expect(400);
    const s = await staff.http.post('/admin/community/sanctions').send({ userId: owner.user._id, kind: 'mute', reason: 'Spamming', expiresAt: new Date(Date.now() + 86_400_000).toISOString() }).expect(201);
    const list = await staff.http.get('/admin/community/sanctions?active=true&kind=mute').expect(200);
    expect(list.body.items[0]).toMatchObject({ kind: 'mute', reason: 'Spamming', active: true, user: { name: 'Asha' }, issuedBy: { name: 'staff' } });
    expect(list.body.items[0].expiresAt).toBeTruthy();
    await staff.http.post(`/admin/community/sanctions/${s.body._id}/lift`).send({}).expect(400);
    const lifted = await staff.http.post(`/admin/community/sanctions/${s.body._id}/lift`).send({ reason: 'Apologised' }).expect(200);
    expect(lifted.body).toMatchObject({ active: false, liftReason: 'Apologised' });
    await staff.http.post(`/admin/community/sanctions/${s.body._id}/lift`).send({ reason: 'Again' }).expect(409);
  });

  it('is closed to customers', async () => {
    for (const path of ['groups', 'blogs', 'care-teams', 'care-activity', 'sanctions']) await other.http.get(`/admin/community/${path}`).expect(403);
    await other.http.post('/admin/community/sanctions').send({ userId: owner.user._id, kind: 'ban', reason: 'x' }).expect(403);
    await other.http.post('/admin/community/blogs').send({ slug: 'xx', title: 'xx', body: 'x' }).expect(403);
  });
});

describe('ai content', () => {
  it('manages knowledge articles and their status', async () => {
    const a = await staff.http.post('/admin/ai/knowledge').send({ slug: 'tick-fever', title: 'Tick fever', category: 'symptom', species: 'dog', content: 'Signs of tick fever include lethargy.', tags: ['tick'] }).expect(201);
    expect(a.body.status).toBe('draft');
    await staff.http.patch(`/admin/ai/knowledge/${a.body._id}`).send({ summary: 'Short summary' }).expect(200);
    const published = await staff.http.post(`/admin/ai/knowledge/${a.body._id}/status`).send({ status: 'approved', reason: 'Vet reviewed' }).expect(200);
    expect(published.body.status).toBe('approved');
    const list = await staff.http.get('/admin/ai/knowledge?status=approved&category=symptom&species=dog&q=tick').expect(200);
    expect(list.body.items[0]).toMatchObject({ slug: 'tick-fever', title: 'Tick fever', category: 'symptom', species: 'dog', summary: 'Short summary', tags: ['tick'], status: 'approved', updatedBy: { name: 'staff' } });
    expect(list.body.items[0].updatedAt).toBeTruthy();
  });
  it('manages suggested prompts', async () => {
    const p = await staff.http.post('/admin/ai/prompts').send({ title: 'Diet', promptText: 'What should my puppy eat?', category: 'nutrition', species: 'dog', sortOrder: 2 }).expect(201);
    await staff.http.patch(`/admin/ai/prompts/${p.body._id}`).send({ active: false }).expect(200);
    const list = await staff.http.get('/admin/ai/prompts?active=false&category=nutrition&species=dog').expect(200);
    expect(list.body.items[0]).toMatchObject({ title: 'Diet', promptText: 'What should my puppy eat?', category: 'nutrition', species: 'dog', sortOrder: 2, active: false });
    await staff.http.delete(`/admin/ai/prompts/${p.body._id}`).expect(204);
    expect((await staff.http.get('/admin/ai/prompts').expect(200)).body.total).toBe(0);
  });
  it('is closed to customers', async () => {
    await other.http.get('/admin/ai/knowledge').expect(403);
    await other.http.get('/admin/ai/prompts').expect(403);
    await other.http.post('/admin/ai/prompts').send({ title: 'Nope', promptText: 'Nope nope' }).expect(403);
  });
});

describe('product review moderation', () => {
  it('lists product reviews and hides one', async () => {
    const review = await tenantRun(() =>
      ProductReview.create({ product: oid(), order: oid(), author: owner.user._id, rating: 4, title: 'Great', text: 'Dogs love it' }),
    );
    const list = await staff.http.get('/admin/moderation/product-reviews?status=visible').expect(200);
    expect(list.body.items[0]).toMatchObject({ rating: 4, title: 'Great', text: 'Dogs love it', status: 'visible', author: { name: 'Asha' } });
    await staff.http.patch(`/admin/moderation/product-reviews/${review._id}`).send({ status: 'hidden' }).expect(400);
    const hidden = await staff.http.patch(`/admin/moderation/product-reviews/${review._id}`).send({ status: 'hidden', reason: 'Abusive' }).expect(200);
    expect(hidden.body.status).toBe('hidden');
    await other.http.get('/admin/moderation/product-reviews').expect(403);
  });
});
