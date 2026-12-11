// Shared helpers for the cross-surface journeys in tests/flows. The customer side is played through the same HTTP
// calls the Flutter app makes (lib/network/WebService.dart, lib/repo/*.dart); the vendor and admin sides drive the
// real panels in their own browser contexts.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, request as playwrightRequest } from '@playwright/test';
import { ADMIN, API_BASE, PANEL_URLS, apiLogin, apiPasswordLogin, customer, loginAdmin, loginVendor } from '../../fixtures/accounts.js';
import { PORTS } from '../../ports.js';

export { PANEL_URLS };

// A 1×1 PNG, enough for the server's file-type sniffing.
export const TINY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// ---- API client: every call is checked, so a failing hop names itself ----

export class Api {
  constructor(ctx, login, label) {
    this.ctx = ctx;
    this.login = login;
    this.user = login?.user;
    this.label = label;
  }

  async call(method, url, { data, params, expectStatus } = {}) {
    const res = await this.ctx.fetch(url.replace(/^\//, ''), { method, data, params, headers: data ? { 'content-type': 'application/json' } : undefined });
    const text = await res.text();
    const body = text && (res.headers()['content-type'] ?? '').includes('json') ? JSON.parse(text) : text;
    if (expectStatus) expect(res.status(), `${this.label}: ${method} ${url} → ${res.status()} ${text.slice(0, 400)}`).toBe(expectStatus);
    else expect(res.ok(), `${this.label}: ${method} ${url} → ${res.status()} ${text.slice(0, 400)}`).toBeTruthy();
    return body;
  }

  get(url, params) { return this.call('GET', url, { params }); }
  post(url, data = {}, opts = {}) { return this.call('POST', url, { data, ...opts }); }
  patch(url, data = {}, opts = {}) { return this.call('PATCH', url, { data, ...opts }); }
  put(url, data = {}, opts = {}) { return this.call('PUT', url, { data, ...opts }); }
  delete(url, opts = {}) { return this.call('DELETE', url, opts); }

  // A call that is meant to be refused: returns { status, body } without asserting success.
  async try(method, url, data) {
    const res = await this.ctx.fetch(url.replace(/^\//, ''), { method, data, headers: data ? { 'content-type': 'application/json' } : undefined });
    const text = await res.text();
    let body = text;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status(), body };
  }

  // POST /files (multipart `file` + `purpose`), the way the app uploads photos. Returns the file record.
  async upload(purpose, { name = 'photo.png', mimeType = 'image/png', buffer = TINY_PNG } = {}) {
    const res = await this.ctx.post('files', { multipart: { file: { name, mimeType, buffer }, purpose } });
    expect(res.ok(), `${this.label}: upload ${purpose} → ${res.status()} ${(await res.text()).slice(0, 300)}`).toBeTruthy();
    return res.json();
  }

  dispose() { return this.ctx.dispose(); }
}

async function apiFor(login, label) {
  const ctx = await playwrightRequest.newContext({ baseURL: `${API_BASE}/`, extraHTTPHeaders: login.headers });
  return new Api(ctx, login, label);
}

// The Flutter app signed in as customer n (OTP flow).
export async function customerApp(request, n) {
  return apiFor(await apiLogin(request, customer(n).phone), `customer ${n}`);
}

// A phone that is not one of the seeded customers or vendors (the OTP code is fixed in the e2e server).
export async function phoneApp(request, phone, label = phone) {
  return apiFor(await apiLogin(request, phone), label);
}

// A phone new to Nurvia: OTP, then the register step (name + Terms), as the app and the vendor panel do.
export async function registerNewPhone(request, phone, name) {
  const e164 = `+91${phone}`;
  const json = { 'content-type': 'application/json' };
  expect((await request.post(`${API_BASE}/auth/otp/request`, { data: { phone: e164 }, headers: json })).ok()).toBeTruthy();
  const verified = await (await request.post(`${API_BASE}/auth/otp/verify`, { data: { phone: e164, code: '123456' }, headers: json })).json();
  expect(verified.registrationRequired, `${phone} is new to Nurvia`).toBe(true);
  const res = await request.post(`${API_BASE}/auth/register`, { data: { registrationToken: verified.registrationToken, name, acceptTerms: true }, headers: json });
  expect(res.ok(), `register ${phone}: ${await res.text()}`).toBeTruthy();
  const body = await res.json();
  return apiFor({ token: body.accessToken, user: body.user, headers: { authorization: `Bearer ${body.accessToken}` } }, name);
}

export async function vendorApi(request, account) {
  return apiFor(await apiLogin(request, typeof account === 'string' ? account : account.phone), `vendor ${account.businessName ?? account}`);
}

export async function adminApi(request, account = ADMIN) {
  return apiFor(await apiPasswordLogin(request, account), `admin ${account.email}`);
}

// ---- Panels, each in its own browser context so sessions never mix ----

export async function openVendorPanel(browser, account) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginVendor(page, account);
  return page;
}

export async function openAdminPanel(browser, account = ADMIN) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginAdmin(page, account);
  return page;
}

export const vendorUrl = (p) => `${PANEL_URLS.vendor}${p}`;
export const adminUrl = (p) => `${PANEL_URLS.admin}${p}`;

// The open <dialog> (vendor and admin confirm dialogs are native dialogs).
export const openDialog = (page) => page.locator('dialog[open]');

// Opens a booking in the vendor panel and runs one action through its confirm dialog
// (Accept, Decline, Mark completed, No-show, Cancel). Returns the page, still on the booking.
export async function vendorBookingAction(page, bookingId, label, reason) {
  await page.goto(vendorUrl(`/bookings/${bookingId}`));
  await page.getByRole('button', { name: label, exact: true }).click();
  const dialog = openDialog(page);
  if (reason) await dialog.getByLabel(/Reason/).fill(reason);
  await dialog.getByRole('button', { name: label, exact: true }).click();
  await expect(dialog).toHaveCount(0);
  return page;
}

// A status badge (vendor and admin panels render them as plain text such as "no show").
export const badge = (scope, status) => scope.getByText(status.replaceAll('_', ' '), { exact: true }).first();

// ---- Customer app steps ----

// The first dog the customer owns (every seeded customer has at least one pet).
export async function firstPet(app, species) {
  const pets = await app.get('pets');
  expect(pets.length, `${app.label} has pets`).toBeGreaterThan(0);
  return (species && pets.find((p) => p.species === species)) || pets[0];
}

// A local (IST) calendar day as YYYY-MM-DD, `offset` days from today.
export const istDay = (offset = 0) => new Date(Date.now() + 330 * 60_000 + offset * 86_400_000).toISOString().slice(0, 10);

// The first free start time at least `minLeadMin` from now, searching up to two weeks ahead, the way the app's
// date strip does: GET /vendors/{id}/availability?serviceId=&date=[&staffId=].
export async function firstFreeSlot(app, vendorId, serviceId, { staffId, minLeadMin = 240, startDay = 1, skip = 0 } = {}) {
  let skipped = 0;
  for (let d = startDay; d < startDay + 14; d += 1) {
    const day = await app.get(`vendors/${vendorId}/availability`, { serviceId, date: istDay(d), ...(staffId && { staffId }) });
    for (const s of day.slots) {
      if (new Date(s).getTime() < Date.now() + minLeadMin * 60_000) continue;
      if (skipped++ < skip) continue;
      return s;
    }
  }
  throw new Error(`No free slot for service ${serviceId} at vendor ${vendorId}`);
}

// Quote → hold → book, as AppointmentRepo.quote/holdFor/book do. Returns the booking.
export async function bookThroughApp(app, { vendorId, serviceId, petId, scheduledAt, staffId, payOnline = false, notes }) {
  const selection = { vendorId, serviceId, petId, scheduledAt, ...(staffId && { staffId }) };
  const quote = await app.post('bookings/quote', selection);
  expect(quote.slot.available, `slot ${scheduledAt} is free in the quote`).toBe(true);
  const hold = await app.post('bookings/holds', selection, { expectStatus: 201 });
  expect(hold.held).toBe(true);
  const booking = await app.post('bookings', { holdId: hold.hold._id, sharePassport: true, paymentMode: payOnline ? 'online' : 'pay_at_provider', ...(notes && { notes }) }, { expectStatus: 201 });
  expect(booking.status).toBe('pending');
  return { quote, booking };
}

// The sandbox checkout the app runs when the server answers keyId "mock" (lib/payments/razorpay_checkout.dart):
// create the gateway order, have the server sign a fake payment, then verify it.
export async function payBookingWithMock(app, bookingId) {
  const order = await app.post(`payments/bookings/${bookingId}/order`, {}, { expectStatus: 201 });
  expect(order.keyId).toBe('mock');
  return completeMockPayment(app, order);
}

export async function payShopOrderWithMock(app, orderId) {
  const order = await app.post(`payments/shop-orders/${orderId}/order`, {}, { expectStatus: 201 });
  expect(order.keyId).toBe('mock');
  return completeMockPayment(app, order);
}

async function completeMockPayment(app, order) {
  const paymentId = `pay_mock_${Date.now()}`;
  const { signature } = await app.post('payments/mock/sign', { orderId: order.orderId, paymentId });
  const paid = await app.post('payments/verify', { orderId: order.orderId, paymentId, signature });
  return { order, paymentId, paid };
}

// The appointment as the app's details screen sees it.
export const appointmentDetails = (app, bookingId) => app.get(`bookings/${bookingId}/details`);

// One tab of My Appointments.
export async function appointmentCard(app, tab, bookingId) {
  const list = await app.get('bookings/appointments', { tab, limit: 50 });
  return list.items.find((c) => c._id === bookingId) ?? null;
}

export async function notificationsOf(app, limit = 50) {
  return (await app.get('notifications', { limit })).items;
}

// ---- Time travel ----
// complete and no-show are only allowed once the appointment has started (booking.service.js `afterStart`), while
// a booking must be made at least 30 minutes ahead. A journey that books and then completes the visit in one run
// has to move the visit into the past: this rewrites scheduledAt/endsAt on that one booking in this run's
// in-memory database. The database is found through the mongod that this run's API server (port PORTS.api)
// started; the booking id is checked before anything is written, so other runs' databases are never touched.
// (A dev-only hook in server.mjs would be cleaner; see the report.)
const backendRequire = createRequire(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend/package.json'));
let mongoPortsCache = null;

function mongoPorts() {
  if (mongoPortsCache) return mongoPortsCache;
  let rows = [];
  if (process.platform === 'win32') {
    const script = `$api = (Get-NetTCPConnection -LocalPort ${PORTS.api} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess; ` +
      `Get-CimInstance Win32_Process -Filter "Name like 'mongod%'" | ForEach-Object { "$($_.ParentProcessId)|$api|$($_.CommandLine)" }`;
    rows = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean)
      .map((line) => { const [parent, api, cmd] = line.split('|'); return { mine: parent && parent === api, port: /--port (\d+)/.exec(cmd ?? '')?.[1] }; });
  } else {
    rows = execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' }).split('\n').filter((l) => l.includes('mongod') && l.includes('--port'))
      .map((cmd) => ({ mine: false, port: /--port (\d+)/.exec(cmd)?.[1] }));
  }
  const ports = rows.filter((r) => r.port);
  mongoPortsCache = [...ports.filter((r) => r.mine), ...ports.filter((r) => !r.mine)].map((r) => r.port);
  return mongoPortsCache;
}

async function withBookingDb(bookingId, fn) {
  const { MongoClient, ObjectId } = backendRequire('mongodb');
  for (const port of mongoPorts()) {
    const client = new MongoClient(`mongodb://127.0.0.1:${port}/`, { serverSelectionTimeoutMS: 2000 });
    try {
      await client.connect();
      const bookings = client.db('nurvia_e2e').collection('bookings');
      const doc = await bookings.findOne({ _id: new ObjectId(bookingId) });
      if (doc) return await fn(bookings, doc, ObjectId);
    } catch { /* not this run's database */ } finally {
      await client.close().catch(() => {});
    }
  }
  throw new Error(`Could not find booking ${bookingId} in this run's database`);
}

// Moves a booking so that it started `minutesAgo` minutes ago (keeping its length).
export async function startedMinutesAgo(bookingId, minutesAgo = 30) {
  await withBookingDb(bookingId, async (bookings, doc) => {
    const length = doc.endsAt.getTime() - doc.scheduledAt.getTime();
    const scheduledAt = new Date(Date.now() - minutesAgo * 60_000);
    await bookings.updateOne({ _id: doc._id }, { $set: { scheduledAt, endsAt: new Date(scheduledAt.getTime() + length) } });
  });
}

// ---- Money ----
export const rupees = (paise) => (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
