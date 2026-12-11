import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticate, requireAdminPanel } from '../src/common/auth.js';
import { errorHandler, notFoundHandler } from '../src/common/error-handler.js';
import aiRoutes, { adminAiRouter } from '../src/modules/ai/ai.routes.js';
import { AuditLog } from '../src/modules/audit/audit.model.js';
import { adminRescueRouter, rescueRouter } from '../src/modules/sos/rescue.routes.js';
import { resolveTenant } from '../src/modules/tenants/resolve-tenant.js';
import { api, createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

const testApp = express();
testApp.use(express.json());
testApp.use('/api/v1', resolveTenant);
testApp.use('/api/v1/ai', aiRoutes);
testApp.use('/api/v1/admin/ai', authenticate, requireAdminPanel, adminAiRouter);
testApp.use('/api/v1/rescue', rescueRouter);
testApp.use('/api/v1/admin/rescue', authenticate, requireAdminPanel, adminRescueRouter);
testApp.use(notFoundHandler);
testApp.use(errorHandler);

function rApi(token, tenant) {
  const wrap = (method) => (path) => {
    let req = request(testApp)[method](`/api/v1${path}`);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    if (tenant) req = req.set('X-Tenant', tenant);
    return req;
  };
  return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') };
}

let asha;
let meera;
let staff;
let admin;
let ashaPetId;

beforeAll(async () => {
  await startDb();
  asha = await signUpByPhone('Asha');
  meera = await signUpByPhone('Meera');
  staff = await createAdmin('staff');
  admin = await createAdmin('admin');

  const petRes = await asha.http
    .post('/pets')
    .send({
      name: 'Bruno',
      species: 'dog',
      breed: 'Golden Retriever',
      allergies: ['chicken'],
      conditions: ['sensitive skin'],
    })
    .expect(201);
  ashaPetId = petRes.body._id;

  await asha.http
    .post(`/pets/${ashaPetId}/records`)
    .send({
      type: 'vaccination',
      title: 'Annual Rabies Booster',
      date: '2026-10-01T00:00:00.000Z',
      notes: 'Tolerated well',
    })
    .expect(201);
});
afterAll(stopDb);

const auditActions = () => tenantRun(async () => (await AuditLog.find().sort({ seq: 1 }).lean()).map((a) => a.action));

describe('AI Knowledge Library & Suggested Prompts (ADM-031)', () => {
  let dogArticleId;
  let draftArticleId;
  let dogPromptId;
  let catPromptId;

  it('keeps POST /ai/pets/:petId/health-summary returning 503 when provider is unconfigured', async () => {
    await api().post(`/ai/pets/${ashaPetId}/health-summary`).expect(401);
    await meera.http.post(`/ai/pets/${ashaPetId}/health-summary`).expect(404);
    await asha.http.post(`/ai/pets/${ashaPetId}/health-summary`).expect(503);
    await rApi(asha.accessToken).post(`/ai/pets/${ashaPetId}/health-summary`).expect(503);
  });

  it('enforces permissions and tenant isolation on /admin/ai', async () => {
    await rApi().get('/admin/ai/knowledge').expect(401);
    await rApi(asha.accessToken).get('/admin/ai/knowledge').expect(403);
    await rApi(asha.accessToken).post('/admin/ai/knowledge').send({
      slug: 'unauth-test',
      title: 'Blocked',
      category: 'general',
      content: 'Should not be created by customer.',
    }).expect(403);
    await rApi(staff.accessToken, 'store-b').get('/admin/ai/knowledge').expect(401);
  });

  it('manages knowledge article CRUD, approval workflow, and draft filtering', async () => {
    const staffApi = rApi(staff.accessToken);
    const ashaApi = rApi(asha.accessToken);

    const created = await staffApi
      .post('/admin/ai/knowledge')
      .send({
        slug: 'dog-skin-allergy-care',
        title: 'Managing Sensitive Skin and Allergies in Dogs',
        category: 'symptom',
        species: 'dog',
        summary: 'Identify common dietary triggers like chicken and keep skin hydrated.',
        content: 'Dogs with sensitive skin often react to protein allergens or seasonal pollen. Consult your vet for elimination diets and gentle medicated shampoos.',
        tags: ['skin', 'allergy', 'itching'],
      })
      .expect(201);
    dogArticleId = created.body._id;
    expect(created.body.status).toBe('draft');

    // Duplicate slug per tenant is rejected with 409
    await staffApi
      .post('/admin/ai/knowledge')
      .send({
        slug: 'dog-skin-allergy-care',
        title: 'Duplicate slug',
        category: 'general',
        content: 'Duplicate slug should conflict.',
      })
      .expect(409);

    // Draft article is visible to admin but hidden from customers
    expect((await staffApi.get('/admin/ai/knowledge?status=draft').expect(200)).body.total).toBe(1);
    expect((await ashaApi.get('/ai/knowledge').expect(200)).body.total).toBe(0);

    // Create a second article that stays draft / gets retired later
    const second = await staffApi
      .post('/admin/ai/knowledge')
      .send({
        slug: 'rabies-vaccination-schedule',
        title: 'Rabies Vaccination Schedule for Pets',
        category: 'preventive',
        species: 'all',
        summary: 'Core annual booster guidance for dogs and cats.',
        content: 'Puppies and kittens receive their initial rabies shot around 12 to 16 weeks, followed by regular boosters per local law.',
        tags: ['rabies', 'vaccine'],
      })
      .expect(201);
    draftArticleId = second.body._id;

    // Update article content
    const updated = await staffApi
      .patch(`/admin/ai/knowledge/${dogArticleId}`)
      .send({ tags: ['skin', 'allergy', 'chicken'] })
      .expect(200);
    expect(updated.body.tags).toEqual(['skin', 'allergy', 'chicken']);

    // Approve first article
    const approved = await staffApi
      .post(`/admin/ai/knowledge/${dogArticleId}/status`)
      .send({ status: 'approved', reason: 'Vet reviewed' })
      .expect(200);
    expect(approved.body.status).toBe('approved');

    // Customer now sees only the approved article, with category/species/q filters
    const listAll = await ashaApi.get('/ai/knowledge').expect(200);
    expect(listAll.body.total).toBe(1);
    expect(listAll.body.items[0].slug).toBe('dog-skin-allergy-care');

    expect((await ashaApi.get('/ai/knowledge?species=cat').expect(200)).body.total).toBe(0);
    expect((await ashaApi.get('/ai/knowledge?species=dog&category=symptom&q=allergy').expect(200)).body.total).toBe(1);

    // Approve then retire the second article: customer must not see retired articles
    await staffApi.post(`/admin/ai/knowledge/${draftArticleId}/status`).send({ status: 'approved' }).expect(200);
    expect((await ashaApi.get('/ai/knowledge').expect(200)).body.total).toBe(2);
    await staffApi.post(`/admin/ai/knowledge/${draftArticleId}/status`).send({ status: 'retired', reason: 'Outdated' }).expect(200);
    expect((await ashaApi.get('/ai/knowledge').expect(200)).body.total).toBe(1);
  });

  it('manages suggested prompts with active/species filtering and sortOrder', async () => {
    const adminApi = rApi(admin.accessToken);
    const ashaApi = rApi(asha.accessToken);

    const p1 = await adminApi
      .post('/admin/ai/prompts')
      .send({
        title: 'Allergy diet check',
        promptText: 'What ingredients should I avoid for sensitive skin?',
        category: 'nutrition',
        species: 'dog',
        sortOrder: 2,
        active: true,
      })
      .expect(201);
    dogPromptId = p1.body._id;

    const p2 = await adminApi
      .post('/admin/ai/prompts')
      .send({
        title: 'Cat hairball care',
        promptText: 'How often should cats pass hairballs?',
        category: 'general',
        species: 'cat',
        sortOrder: 1,
        active: true,
      })
      .expect(201);
    catPromptId = p2.body._id;

    await adminApi
      .post('/admin/ai/prompts')
      .send({
        title: 'Inactive draft prompt',
        promptText: 'Hidden prompt text here',
        category: 'general',
        species: 'all',
        sortOrder: 0,
        active: false,
      })
      .expect(201);

    // Customer sees only active prompts sorted by sortOrder
    const allPrompts = await ashaApi.get('/ai/prompts').expect(200);
    expect(allPrompts.body.items.map((p) => p._id)).toEqual([catPromptId, dogPromptId]);

    // Species filter excludes cat-only prompt
    const dogPrompts = await ashaApi.get('/ai/prompts?species=dog').expect(200);
    expect(dogPrompts.body.items.map((p) => p._id)).toEqual([dogPromptId]);

    // Update sortOrder and delete cat prompt
    await adminApi.patch(`/admin/ai/prompts/${dogPromptId}`).send({ sortOrder: 0 }).expect(200);
    await adminApi.delete(`/admin/ai/prompts/${catPromptId}`).expect(204);
    expect((await ashaApi.get('/ai/prompts').expect(200)).body.items).toHaveLength(1);
  });

  it('answers /ai/ask via deterministic approved knowledge lookup and optional pet clinical context', async () => {
    const ashaApi = rApi(asha.accessToken);
    const meeraApi = rApi(meera.accessToken);

    // Non-owner petId is rejected with 404
    await meeraApi.post('/ai/ask').send({ petId: ashaPetId, question: 'skin allergy' }).expect(404);

    // Approved article lookup with pet clinical context
    const res = await ashaApi
      .post('/ai/ask')
      .send({ petId: ashaPetId, question: 'My dog has itching and skin allergy, can he eat chicken?' })
      .expect(200);
    expect(res.body.answerMode).toBe('knowledge_lookup');
    expect(res.body.pet).toMatchObject({
      _id: ashaPetId,
      name: 'Bruno',
      species: 'dog',
      allergies: ['chicken'],
      conditions: ['sensitive skin'],
    });
    expect(res.body.pet.recentRecords).toHaveLength(1);
    expect(res.body.summary).toContain('Bruno');
    expect(res.body.summary).toContain('Annual Rabies Booster');
    expect(res.body.citations).toHaveLength(1);
    expect(res.body.citations[0].slug).toBe('dog-skin-allergy-care');
    expect(res.body.disclaimer).toBeTruthy();

    // Retired article ('rabies') is NOT cited
    const noMatch = await ashaApi.post('/ai/ask').send({ question: 'rabies vaccine booster schedule' }).expect(200);
    expect(noMatch.body.answerMode).toBe('knowledge_lookup');
    expect(noMatch.body.citations).toHaveLength(0);
    expect(noMatch.body.summary).toContain('No approved knowledge articles matched');
  });
});

describe('Animal Shelters & Pet Ambulance (CUST-026)', () => {
  let blrShelterId;
  let fullShelterId;
  let inactiveShelterId;
  let amb1Id;
  let amb2Id;
  let amb3Id;

  it('manages shelter directory CRUD, bed validation, and public filters', async () => {
    const staffApi = rApi(staff.accessToken);

    await rApi(asha.accessToken).post('/admin/rescue/shelters').send({ name: 'Blocked', city: 'Bengaluru' }).expect(403);
    await staffApi
      .post('/admin/rescue/shelters')
      .send({ name: 'Bad Beds', city: 'Bengaluru', totalBeds: 2, availableBeds: 5 })
      .expect(400);

    const s1 = await staffApi
      .post('/admin/rescue/shelters')
      .send({
        name: 'CUPA Second Chance',
        city: 'Bengaluru',
        locality: 'Indiranagar',
        address: '12th Main, HAL 2nd Stage',
        location: { lat: 12.9784, lng: 77.6408 },
        phone: '+918022223333',
        acceptedSpecies: ['dog', 'cat'],
        totalBeds: 12,
        availableBeds: 4,
        services: ['emergency', 'isolation'],
        verified: true,
        active: true,
      })
      .expect(201);
    blrShelterId = s1.body._id;

    const s2 = await staffApi
      .post('/admin/rescue/shelters')
      .send({
        name: 'Cat Haven Rescue',
        city: 'Bengaluru',
        acceptedSpecies: ['cat'],
        totalBeds: 5,
        availableBeds: 0,
        active: true,
      })
      .expect(201);
    fullShelterId = s2.body._id;

    const s3 = await staffApi
      .post('/admin/rescue/shelters')
      .send({
        name: 'Inactive Shelter',
        city: 'Mumbai',
        acceptedSpecies: ['dog'],
        totalBeds: 10,
        availableBeds: 6,
        active: false,
      })
      .expect(201);
    inactiveShelterId = s3.body._id;

    // Update beds on s2
    const patched = await staffApi.patch(`/admin/rescue/shelters/${fullShelterId}`).send({ availableBeds: 2 }).expect(200);
    expect(patched.body.availableBeds).toBe(2);
    await staffApi.patch(`/admin/rescue/shelters/${fullShelterId}`).send({ availableBeds: 0 }).expect(200);

    // Public shelter filters (default active=true hides inactiveShelterId)
    const pub = rApi();
    const blrBeds = await pub.get('/rescue/shelters?city=bengaluru&hasBeds=true').expect(200);
    expect(blrBeds.body.items.map((s) => s._id)).toEqual([blrShelterId]);

    const catsOnly = await pub.get('/rescue/shelters?species=cat').expect(200);
    expect(catsOnly.body.items.map((s) => s._id)).toContain(fullShelterId);

    const inactive = await pub.get('/rescue/shelters?active=false').expect(200);
    expect(inactive.body.items.map((s) => s._id)).toEqual([inactiveShelterId]);
  });

  it('runs the full ambulance request lifecycle, owner privacy, and cancellation rules', async () => {
    const ashaApi = rApi(asha.accessToken);
    const meeraApi = rApi(meera.accessToken);
    const staffApi = rApi(staff.accessToken);

    await rApi().post('/rescue/ambulances').send({ emergencyType: 'accident', pickupAddress: 'MG Road' }).expect(401);
    await meeraApi
      .post('/rescue/ambulances')
      .send({ petId: ashaPetId, emergencyType: 'accident', pickupAddress: 'MG Road' })
      .expect(404);

    // Create ambulance request #1 and cancel while requested
    const a1 = await ashaApi
      .post('/rescue/ambulances')
      .send({
        petId: ashaPetId,
        emergencyType: 'heatstroke',
        description: 'Collapsing after walk',
        city: 'Bengaluru',
        pickupAddress: '100 Feet Road, Indiranagar',
        pickupLocation: { lat: 12.9716, lng: 77.6412 },
      })
      .expect(201);
    amb1Id = a1.body._id;
    expect(a1.body.code).toMatch(/^AMB-/);
    expect(a1.body.status).toBe('requested');
    expect(a1.body.timeline).toHaveLength(1);

    // Owner privacy & tenant isolation
    expect((await ashaApi.get('/rescue/ambulances').expect(200)).body.total).toBe(1);
    expect((await meeraApi.get('/rescue/ambulances').expect(200)).body.total).toBe(0);
    await meeraApi.get(`/rescue/ambulances/${amb1Id}`).expect(404);
    await rApi(asha.accessToken, 'store-b').get(`/rescue/ambulances/${amb1Id}`).expect(401);

    const cancelled1 = await ashaApi.post(`/rescue/ambulances/${amb1Id}/cancel`).send({ note: 'Vet arrived' }).expect(200);
    expect(cancelled1.body.status).toBe('cancelled');
    expect(cancelled1.body.timeline).toHaveLength(2);

    // Create ambulance request #2 -> dispatched -> customer cancels while dispatched
    const a2 = await ashaApi
      .post('/rescue/ambulances')
      .send({ species: 'dog', emergencyType: 'injury', city: 'Bengaluru', pickupAddress: 'Koramangala 4th Block' })
      .expect(201);
    amb2Id = a2.body._id;

    await staffApi
      .patch(`/admin/rescue/ambulances/${amb2Id}`)
      .send({ status: 'dispatched', vehicleNumber: 'KA-01-AB-1234', driverName: 'Ramesh', etaMinutes: 12 })
      .expect(200);
    const cancelled2 = await ashaApi.post(`/rescue/ambulances/${amb2Id}/cancel`).send({}).expect(200);
    expect(cancelled2.body.status).toBe('cancelled');

    // Create ambulance request #3 -> requested -> dispatched -> en_route -> delivered
    const a3 = await ashaApi
      .post('/rescue/ambulances')
      .send({
        petId: ashaPetId,
        emergencyType: 'trauma',
        city: 'Bengaluru',
        pickupAddress: 'HSR Layout Sector 2',
        shelterId: blrShelterId,
      })
      .expect(201);
    amb3Id = a3.body._id;

    await staffApi
      .patch(`/admin/rescue/ambulances/${amb3Id}`)
      .send({
        status: 'dispatched',
        vehicleNumber: 'KA-05-NC-9988',
        driverName: 'Suresh',
        driverPhone: '+919900112233',
        etaMinutes: 15,
        note: 'Unit assigned',
      })
      .expect(200);

    await staffApi
      .patch(`/admin/rescue/ambulances/${amb3Id}`)
      .send({ status: 'en_route', etaMinutes: 5, note: '5 mins away' })
      .expect(200);

    // Customer cannot cancel once en_route
    await ashaApi.post(`/rescue/ambulances/${amb3Id}/cancel`).send({}).expect(409);

    const delivered = await staffApi
      .patch(`/admin/rescue/ambulances/${amb3Id}`)
      .send({ status: 'delivered', shelterId: blrShelterId, note: 'Handed over to shelter ER' })
      .expect(200);
    expect(delivered.body.status).toBe('delivered');
    expect(delivered.body.timeline.map((t) => t.status)).toEqual(['requested', 'dispatched', 'en_route', 'delivered']);

    // Cannot transition out of terminal status
    await staffApi.patch(`/admin/rescue/ambulances/${amb3Id}`).send({ status: 'dispatched' }).expect(409);

    // Admin list filter
    const deliveredList = await staffApi.get('/admin/rescue/ambulances?status=delivered&city=bengaluru').expect(200);
    expect(deliveredList.body.items.map((i) => i._id)).toEqual([amb3Id]);

    // Verify audit trail recorded all admin actions
    expect(await auditActions()).toEqual([
      'ai_knowledge.create',
      'ai_knowledge.create',
      'ai_knowledge.update',
      'ai_knowledge.status',
      'ai_knowledge.status',
      'ai_knowledge.status',
      'ai_prompt.create',
      'ai_prompt.create',
      'ai_prompt.create',
      'ai_prompt.update',
      'ai_prompt.delete',
      'shelter.create',
      'shelter.create',
      'shelter.create',
      'shelter.update',
      'shelter.update',
      'ambulance.update',
      'ambulance.update',
      'ambulance.update',
      'ambulance.update',
    ]);
  });
});
