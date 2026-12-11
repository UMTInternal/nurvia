// Every login and id the tests need, plus helpers to sign in through the API (as the Flutter customer app would)
// and through the real admin and vendor panel login screens. Phones, names and staff logins come from the seed's
// own data module (backend/scripts/realistic-data.js), so they cannot drift apart.
import { expect, request as playwrightRequest } from '@playwright/test';
import {
  CUSTOMER_NAMES, OTP_CODE, STAFF_ACCOUNTS, VENDORS, customerPhone, vendorPhone,
} from '../../backend/scripts/realistic-data.js';

export { API_BASE, PANEL_URLS } from '../ports.js';
import { API_BASE, PANEL_URLS } from '../ports.js';
export const OTP = OTP_CODE; // 123456, accepted for every phone

// Super admin (the demo seed's DEMO_ADMIN).
export const ADMIN = { email: 'admin@nurvia.local', password: 'nurvia-dev-password' };
// STAFF.ops: orders.read + support.manage. STAFF.finance: finance.manage + payments.read. Both also have the base
// staff role, so neither can do admin-only things such as vendors.review, users.manage or marketing.manage.
export const STAFF = { ops: STAFF_ACCOUNTS.ops, finance: STAFF_ACCOUNTS.finance };

// Customers 1..36 (36 total): 1-30 live in Bengaluru, 31-36 in Indore. Customer 1 is the richest: 3 pets, several
// bookings and orders, a return, loyalty points.
export const CUSTOMERS = CUSTOMER_NAMES.map((name, i) => ({ n: i + 1, name, phone: customerPhone(i + 1), e164: `+91${customerPhone(i + 1)}`, city: i >= 30 ? 'Indore' : 'Bengaluru' }));
export const customer = (n) => CUSTOMERS[n - 1];

// Vendor owners by type, each { phone, e164, businessName, ownerName, city, index }.
const vendorAccounts = VENDORS.map(([kind, businessName, ownerName, city], index) => ({ kind, businessName, ownerName, city, index, phone: vendorPhone(index), e164: `+91${vendorPhone(index)}` }));
const ofKind = (kind) => vendorAccounts.filter((v) => v.kind === kind);
export const VENDOR_ACCOUNTS = {
  vets: ofKind('vet'), // 5: four in Bengaluru, the fifth (9700000005) in Indore
  groomers: ofKind('groomer'), // 4: three in Bengaluru, Pawfect Groomers in Indore
  boarding: ofKind('boarding'), // 2
  trainers: ofKind('trainer'), // 1
  shops: ofKind('shop'), // 3 approved marketplace sellers (2 Bengaluru, 1 Indore)
  pendingSeller: ofKind('shop-pending')[0], // an active vendor whose seller application is awaiting review
  pendingVendor: ofKind('groomer-pending')[0], // a vendor awaiting approval (status pending, KYC submitted)
};
export const ALL_VENDORS = vendorAccounts;

const json = { 'content-type': 'application/json' };

// Signs a customer or vendor in with the OTP flow. Returns { token, refreshToken, user, headers }; pass
// `headers` to request calls: request.get(`${API_BASE}/pets`, { headers }).
export async function apiLogin(request, phone) {
  const e164 = phone.startsWith('+') ? phone : `+91${phone}`;
  const asked = await request.post(`${API_BASE}/auth/otp/request`, { data: { phone: e164 }, headers: json });
  expect(asked.ok(), `OTP request for ${e164}: ${await asked.text()}`).toBeTruthy();
  const verified = await request.post(`${API_BASE}/auth/otp/verify`, { data: { phone: e164, code: OTP }, headers: json });
  expect(verified.ok(), `OTP verify for ${e164}: ${await verified.text()}`).toBeTruthy();
  return session(await verified.json());
}

// Admin or staff sign-in by email and password.
export async function apiPasswordLogin(request, { email, password }) {
  const res = await request.post(`${API_BASE}/auth/login`, { data: { email, password }, headers: json });
  expect(res.ok(), `Login for ${email}: ${await res.text()}`).toBeTruthy();
  return session(await res.json());
}

const session = (body) => ({ token: body.accessToken, refreshToken: body.refreshToken, user: body.user, headers: { authorization: `Bearer ${body.accessToken}` } });

// An APIRequestContext that sends the token on every call. Call .dispose() when done.
export async function authedContext(login) {
  return playwrightRequest.newContext({ baseURL: `${API_BASE}/`, extraHTTPHeaders: login.headers });
}

// Drives the real admin login screen. `account` is { email, password }, e.g. ADMIN or STAFF.ops.
export async function loginAdmin(page, account = ADMIN) {
  await page.goto(PANEL_URLS.admin, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Email')).toBeHidden({ timeout: 20_000 });
}

// Drives the real vendor login screen: mobile number, then the OTP. `account` is a 10-digit phone or a VENDOR_ACCOUNTS entry.
export async function loginVendor(page, account) {
  const phone = typeof account === 'string' ? account : account.phone;
  await page.goto(PANEL_URLS.vendor, { waitUntil: 'networkidle' });
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill(OTP);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('6-digit code')).toBeHidden({ timeout: 20_000 });
}
