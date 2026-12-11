import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { ROLES } from '../src/common/roles.js';
import { DeliveryLog } from '../src/modules/notifications/delivery-log.model.js';
import { Notification } from '../src/modules/notifications/notification.model.js';
import { notify } from '../src/modules/notifications/notify.js';
import { createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

// The real push adapter runs; only Firebase is faked.
const { multicast } = vi.hoisted(() => ({ multicast: vi.fn() }));
vi.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: vi.fn(), applicationDefault: vi.fn() }));
vi.mock('firebase-admin/messaging', () => ({ getMessaging: () => ({ sendEachForMulticast: multicast }) }));

const GOOD = 'fcm-token-good-000001';
const DEAD = 'fcm-token-dead-000001';
const BAD = 'fcm-token-bad-0000001';
const respond = async ({ tokens }) => ({
  responses: tokens.map((t) => {
    if (t === DEAD) return { success: false, error: { code: 'messaging/registration-token-not-registered', message: t } };
    if (t === BAD) return { success: false, error: { code: 'messaging/internal-error', message: t } };
    return { success: true };
  }),
});

let admin;
let reached;
let failing;
let optedOut;
let noDevice;

const addDevice = (u, token) => u.http.post('/users/me/devices').send({ token }).expect(204);
const logFor = (u, type) => tenantRun(() => DeliveryLog.findOne({ user: u.user._id, type }).lean());
const send = (users, type, data) => tenantRun(() => notify(users.map((u) => u.user._id), { type, title: 'Test', data }));

beforeAll(async () => {
  await startDb();
  env.push.provider = 'fcm';
  multicast.mockImplementation(respond);
  admin = await createAdmin(ROLES.ADMIN);
  [reached, failing, optedOut, noDevice] = [await signUpByPhone('A'), await signUpByPhone('B'), await signUpByPhone('C'), await signUpByPhone('D')];
  await addDevice(reached, GOOD);
  await addDevice(reached, DEAD);
  await addDevice(failing, BAD);
  await optedOut.http.patch('/notifications/settings').send({ enabled: false }).expect(200);
});
afterAll(async () => {
  env.push.provider = 'console';
  await stopDb();
});

describe('delivery status log', () => {
  let announcementId;

  it('records what happened to each recipient, with totals per announcement', async () => {
    const sent = await admin.http.post('/admin/announcements').send({ title: 'Hello', body: 'World', audience: 'pet_parents' }).expect(201);
    announcementId = sent.body._id;

    const { body } = await admin.http.get(`/admin/announcements/${announcementId}/delivery`).expect(200);
    expect(body).toMatchObject({ recipientCount: 4, logged: 4, retentionDays: 90 });
    expect(body.channels.push).toEqual({
      accepted: 1,
      failed: 1,
      skipped: 2,
      unknown: 0,
      devices: 3,
      acceptedDevices: 1,
      skipReasons: { opted_out: 1, no_device: 1 },
      errorCodes: { 'messaging/registration-token-not-registered': 1, 'messaging/internal-error': 1 },
    });
    // The dead token is still pruned.
    expect((await reached.http.get('/notifications/settings')).body.devices).toBe(1);
  });

  it('lists and filters the log without tokens or phone numbers', async () => {
    const all = await admin.http.get('/admin/announcements/delivery-log?limit=2').expect(200);
    expect(all.body).toMatchObject({ total: 4, pages: 2, limit: 2 });

    const failed = await admin.http.get(`/admin/announcements/delivery-log?status=failed&announcement=${announcementId}`).expect(200);
    expect(failed.body.items).toHaveLength(1);
    expect(failed.body.items[0]).toMatchObject({ channel: 'push', errorCode: 'messaging/internal-error', user: { name: 'B' } });
    expect((await admin.http.get('/admin/announcements/delivery-log?reason=opted_out')).body.total).toBe(1);
    expect((await admin.http.get('/admin/announcements/delivery-log?from=2999-01-01')).body.total).toBe(0);
    await admin.http.get('/admin/announcements/delivery-log?status=delivered').expect(400);

    const stored = JSON.stringify(await tenantRun(() => DeliveryLog.find().lean()));
    for (const secret of [GOOD, DEAD, BAD, reached.phone, failing.phone]) expect(stored).not.toContain(secret);
  });

  it('needs the announcements permission and stays inside the tenant', async () => {
    const staff = await createAdmin(ROLES.STAFF);
    await staff.http.get('/admin/announcements/delivery-log').expect(403);
    await staff.http.get(`/admin/announcements/${announcementId}/delivery`).expect(403);
    await admin.http.get('/admin/announcements/0123456789abcdef01234567/delivery').expect(404);
    expect(await tenantRun(() => DeliveryLog.countDocuments(), 'store-b')).toBe(0);
  });

  it('records topics switched off and a provider request that fails', async () => {
    await failing.http.patch('/notifications/settings').send({ topics: { orders: false } }).expect(200);
    multicast.mockRejectedValueOnce(Object.assign(new Error('no credentials'), { code: 'app/invalid-credential' }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await send([reached, failing], 'shop.shipped');
    error.mockRestore();
    expect(await logFor(reached, 'shop.shipped')).toMatchObject({ status: 'failed', errorCode: 'app/invalid-credential' });
    expect(await logFor(failing, 'shop.shipped')).toMatchObject({ status: 'skipped', reason: 'topic_off' });
  });

  it('sends more than 500 tokens in batches', async () => {
    const { User } = await import('../src/modules/users/user.model.js');
    const many = Array.from({ length: 501 }, (_, i) => `fcm-token-many-${i}`);
    await tenantRun(() => User.updateOne({ _id: noDevice.user._id }, { deviceTokens: many }));
    multicast.mockClear();
    await send([noDevice], 'account.batch');
    expect(multicast.mock.calls.map(([m]) => m.tokens.length)).toEqual([500, 1]);
    expect(await logFor(noDevice, 'account.batch')).toMatchObject({ status: 'accepted', devices: 501, acceptedDevices: 501 });
  });

  it('does not claim a send with the console provider', async () => {
    env.push.provider = 'console';
    await send([reached], 'account.console');
    env.push.provider = 'fcm';
    expect(await logFor(reached, 'account.console')).toMatchObject({ status: 'skipped', reason: 'provider_console', acceptedDevices: 0 });
  });

  it('still sends when the log cannot be written', async () => {
    const insert = vi.spyOn(DeliveryLog, 'insertMany').mockRejectedValueOnce(new Error('disk full'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    multicast.mockClear();
    await expect(send([reached], 'account.nolog')).resolves.toBeUndefined();
    expect(multicast).toHaveBeenCalledTimes(1);
    expect(await tenantRun(() => Notification.countDocuments({ type: 'account.nolog' }))).toBe(1);
    insert.mockRestore();
    error.mockRestore();
  });

  it('expires entries after the retention period', async () => {
    const indexes = await DeliveryLog.collection.indexes();
    expect(indexes.find((i) => i.expireAfterSeconds)).toMatchObject({ key: { createdAt: 1 }, expireAfterSeconds: 90 * 86_400 });
  });
});
