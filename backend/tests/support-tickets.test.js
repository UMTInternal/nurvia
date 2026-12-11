import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit.model.js';
import { api, createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

let asha, meera, admin, staff, ticketId;

beforeAll(async () => {
  await startDb();
  asha = await signUpByPhone('Asha');
  meera = await signUpByPhone('Meera');
  admin = await createAdmin('admin');
  staff = await createAdmin('staff');
});
afterAll(stopDb);

const actions = () => tenantRun(async () => (await AuditLog.find().sort({ seq: 1 }).lean()).map((a) => a.action));

describe('support tickets: customer', () => {
  it('needs sign-in and valid input', async () => {
    await api().get('/support/tickets').expect(401);
    await api().post('/support/tickets').send({ subject: 'Help me', message: 'x' }).expect(401);
    await asha.http.post('/support/tickets').send({ subject: 'Help me' }).expect(400);
    await asha.http.post('/support/tickets').send({ subject: 'Help me', message: 'x', status: 'closed' }).expect(400);
  });

  it('creates a ticket and keeps it private to its owner', async () => {
    const { body } = await asha.http.post('/support/tickets').send({ subject: 'Where is my order?', message: 'It has not come' }).expect(201);
    ticketId = body._id;
    expect(body).toMatchObject({ status: 'open', messages: [{ from: 'customer', body: 'It has not come' }] });
    expect(body).not.toHaveProperty('tenant');

    const mine = await asha.http.get('/support/tickets').expect(200);
    expect(mine.body.total).toBe(1);
    expect(mine.body.items[0]).not.toHaveProperty('messages');
    expect((await meera.http.get('/support/tickets').expect(200)).body.total).toBe(0);
    await meera.http.get(`/support/tickets/${ticketId}`).expect(404);
    await meera.http.post(`/support/tickets/${ticketId}/replies`).send({ message: 'hijack' }).expect(404);
    expect((await asha.http.get(`/support/tickets/${ticketId}`).expect(200)).body.messages).toHaveLength(1);
  });
});

describe('support tickets: admin', () => {
  it('is closed to customers and to other tenants', async () => {
    await asha.http.get('/admin/support/tickets').expect(403);
    await asha.http.get(`/admin/support/tickets/${ticketId}`).expect(403);
    await asha.http.patch(`/admin/support/tickets/${ticketId}`).send({ status: 'closed' }).expect(403);
    await api(asha.accessToken, 'store-b').get(`/support/tickets/${ticketId}`).expect(401);
  });

  it('lists, filters, assigns, replies and notifies', async () => {
    expect((await staff.http.get('/admin/session').expect(200)).body.permissions).toContain('support.manage');
    const list = await staff.http.get('/admin/support/tickets?status=open&assignee=none&q=order').expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].user.name).toBe('Asha');

    await staff.http.patch(`/admin/support/tickets/${ticketId}`).send({}).expect(400);
    await staff.http.patch(`/admin/support/tickets/${ticketId}`).send({ assignee: meera.user._id }).expect(400);
    await staff.http.patch(`/admin/support/tickets/${ticketId}`).send({ assignee: staff.user._id }).expect(200);
    expect((await staff.http.get('/admin/support/tickets?assignee=me').expect(200)).body.total).toBe(1);
    expect((await admin.http.get('/admin/support/tickets?assignee=me').expect(200)).body.total).toBe(0);

    await staff.http.post(`/admin/support/tickets/${ticketId}/replies`).send({ message: 'It ships today' }).expect(201);
    const seen = (await asha.http.get(`/support/tickets/${ticketId}`).expect(200)).body;
    expect(seen.status).toBe('pending');
    expect(seen).not.toHaveProperty('assignee');
    expect(seen.messages[1]).toMatchObject({ from: 'support', body: 'It ships today' });
    expect(seen.messages[1]).not.toHaveProperty('author');

    const inbox = (await asha.http.get('/notifications').expect(200)).body.items;
    expect(inbox[0]).toMatchObject({ type: 'support.reply', data: { ticketId } });
    expect((await meera.http.get('/notifications').expect(200)).body.items).toHaveLength(0);
  });

  it('reopens on a customer reply, refuses replies once closed, and audits admin actions', async () => {
    await admin.http.patch(`/admin/support/tickets/${ticketId}`).send({ status: 'resolved', assignee: null }).expect(200);
    const reopened = await asha.http.post(`/support/tickets/${ticketId}/replies`).send({ message: 'Still waiting' }).expect(201);
    expect(reopened.body.status).toBe('open');
    await admin.http.patch(`/admin/support/tickets/${ticketId}`).send({ status: 'closed' }).expect(200);
    await asha.http.post(`/support/tickets/${ticketId}/replies`).send({ message: 'hello?' }).expect(409);
    await admin.http.post(`/admin/support/tickets/${ticketId}/replies`).send({ message: 'hello' }).expect(409);

    expect(await actions()).toEqual([
      'support_ticket.assign',
      'support_ticket.reply',
      'support_ticket.assign',
      'support_ticket.status',
      'support_ticket.status',
    ]);
  });
});

describe('message templates', () => {
  const template = { key: 'order.shipped', channel: 'sms', name: 'Order shipped', body: 'Your order {order} is on its way' };

  it('needs platform.configure, which support staff and customers lack', async () => {
    await api().get('/admin/message-templates').expect(401);
    await asha.http.get('/admin/message-templates').expect(403);
    await staff.http.get('/admin/message-templates').expect(403);
    await staff.http.post('/admin/message-templates').send(template).expect(403);
  });

  it('creates, lists, updates and deletes, with an audit entry for each write', async () => {
    const { body } = await admin.http.post('/admin/message-templates').send(template).expect(201);
    await admin.http.post('/admin/message-templates').send(template).expect(409);
    await admin.http.post('/admin/message-templates').send({ ...template, channel: 'email' }).expect(400);
    await admin.http.post('/admin/message-templates').send({ ...template, channel: 'whatsapp' }).expect(201);
    expect((await admin.http.get('/admin/message-templates?channel=sms').expect(200)).body.total).toBe(1);

    const updated = await admin.http.patch(`/admin/message-templates/${body._id}`).send({ active: false, providerTemplateId: '1107' }).expect(200);
    expect(updated.body).toMatchObject({ active: false, providerTemplateId: '1107', body: template.body });
    await admin.http.delete(`/admin/message-templates/${body._id}`).expect(204);
    await admin.http.get(`/admin/message-templates/${body._id}`).expect(404);
    expect((await actions()).slice(-4)).toEqual(['message_template.create', 'message_template.create', 'message_template.update', 'message_template.delete']);
  });
});
