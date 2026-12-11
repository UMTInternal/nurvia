import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { api, app, createAdmin, signUpByPhone, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

describe('mounted gap-matrix routes via createApp()', () => {
  it('routes every new customer, public, and admin endpoint end-to-end and builds OpenAPI', async () => {
    const admin = await createAdmin();
    const user = await signUpByPhone('Mounted Tester');

    await api().get('/delivery/fees').expect(200);
    await api().get('/config/zones').expect(200);
    await api().get('/config/discovery-rules').expect(200);
    await api().get('/community/groups').expect(200);
    await api().get('/community/blogs').expect(200);
    await api().get('/rescue/shelters').expect(200);

    await user.http.get('/ai/knowledge').expect(200);
    await user.http.get('/ai/prompts').expect(200);
    await user.http.post('/ai/ask').send({ question: 'puppy vaccine' }).expect(200);
    await user.http.get('/rescue/ambulances').expect(200);

    await admin.http.get('/admin/delivery/partners').expect(200);
    await admin.http.get('/admin/delivery/dispatch').expect(200);
    await admin.http.get('/admin/delivery/cash-controls').expect(200);
    await admin.http.get('/admin/delivery/fees').expect(200);
    await admin.http.get('/admin/delivery/withdrawals').expect(200);
    await admin.http.get('/admin/zones').expect(200);
    await admin.http.get('/admin/zone-assignments').expect(200);
    await admin.http.get('/admin/discovery-rules').expect(200);
    await admin.http.get('/admin/workers').expect(200);
    await admin.http.get('/admin/worker-jobs').expect(200);
    await admin.http.get('/admin/worker-analytics').expect(200);
    await admin.http.get('/admin/shop/inventory').expect(200);
    await admin.http.get('/admin/shop/stock-movements').expect(200);
    await admin.http.get('/admin/shop/seller-pos-analytics').expect(200);
    await admin.http.get('/admin/verticals/summary').expect(200);
    await admin.http.get('/admin/community/groups').expect(200);
    await admin.http.get('/admin/community/blogs').expect(200);
    await admin.http.get('/admin/community/care-teams').expect(200);
    await admin.http.get('/admin/community/care-activity').expect(200);
    await admin.http.get('/admin/community/sanctions').expect(200);
    await admin.http.get('/admin/ai/knowledge').expect(200);
    await admin.http.get('/admin/ai/prompts').expect(200);
    await admin.http.get('/admin/rescue/ambulances').expect(200);
    await admin.http.get('/admin/rescue/shelters').expect(200);

    const spec = await request(app).get('/api-docs.json').expect(200);
    expect(spec.body.paths).toBeTruthy();
  });
});
