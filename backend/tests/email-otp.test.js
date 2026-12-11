import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { ROLES } from '../src/common/roles.js';
import { OtpChallenge } from '../src/modules/auth/auth.model.js';
import { User } from '../src/modules/users/user.model.js';
import { api, createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);

let seq = 0;
const newEmail = () => `parent-${Date.now()}-${seq++}@example.com`;

const requestCode = (email) => api().post('/auth/email/otp/request').send({ email });
const verifyCode = (email, code, extra = {}) => api().post('/auth/email/otp/verify').send({ email, code, ...extra });
const wrongCode = (code) => (code === '000000' ? '111111' : '000000');

async function signInByEmail(email, extra) {
  const sent = await requestCode(email).expect(200);
  const res = await verifyCode(email, sent.body.devCode, extra).expect(200);
  return res.body;
}

// A phone account whose email was added and verified through the profile.
async function phoneUserWithEmail(email) {
  const user = await signUpByPhone();
  const sent = await user.http.post('/users/me/contact/request').send({ email }).expect(200);
  await user.http.post('/users/me/contact/verify').send({ email, code: sent.body.devCode }).expect(200);
  return user;
}

describe('email sign-in and sign-up', () => {
  it('creates an account for a new email, then signs the same account in again', async () => {
    const email = newEmail();
    const sent = await requestCode(email.toUpperCase()).expect(200);
    expect(sent.body).toEqual({
      channel: 'email',
      sentTo: `${email.slice(0, 2)}•••@example.com`,
      codeLength: 6,
      expiresInSeconds: env.otp.ttlSeconds,
      resendInSeconds: 0,
      devCode: expect.stringMatching(/^\d{6}$/),
    });

    const first = await verifyCode(email, sent.body.devCode, { acceptTerms: true }).expect(200);
    expect(first.body).toMatchObject({
      isNew: true,
      user: { email, roles: [ROLES.PET_PARENT] },
      onboarding: { termsAccepted: true, profileComplete: false, missing: ['name', 'phone', 'city'], nextStep: 'profile' },
    });
    expect(first.body.accessToken).toBeTruthy();
    expect(first.body.refreshToken).toBeTruthy();
    expect(first.body.user.passwordHash).toBeUndefined();
    await api(first.body.accessToken).get('/users/me').expect(200);

    const again = await signInByEmail(email);
    expect(again).toMatchObject({ isNew: false, user: { _id: first.body.user._id } });
  });

  it('signs in a phone account through its verified email', async () => {
    const email = newEmail();
    const user = await phoneUserWithEmail(email);
    const signedIn = await signInByEmail(email);
    expect(signedIn).toMatchObject({ isNew: false, user: { _id: user.user._id, phone: user.phone, email } });
  });

  it('does not sign in through an email that was typed at sign-up but never verified', async () => {
    const email = newEmail();
    const user = await signUpByPhone();
    await tenantRun(() => User.updateOne({ _id: user.user._id }, { pendingEmail: email }));
    const signedIn = await signInByEmail(email);
    expect(signedIn.isNew).toBe(true);
    expect(signedIn.user._id).not.toBe(user.user._id);
  });

  it('uses a code once', async () => {
    const email = newEmail();
    const sent = await requestCode(email).expect(200);
    const results = await Promise.all([0, 1].map(() => verifyCode(email, sent.body.devCode)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
    expect(await tenantRun(() => User.countDocuments({ email }))).toBe(1);
  });

  it('accepts only the email and code fields it documents', async () => {
    await api().post('/auth/email/otp/request').send({ email: 'not-an-email' }).expect(400);
    await api().post('/auth/email/otp/request').send({ email: newEmail(), phone: '9876543210' }).expect(400);
    await api().post('/auth/email/otp/request').send({ email: newEmail(), channel: 'sms' }).expect(400);
    await verifyCode(newEmail(), '12345').expect(400);
  });
});

describe('no account enumeration', () => {
  it('answers the same for a new email, a customer email and a staff email', async () => {
    const customer = newEmail();
    await phoneUserWithEmail(customer);
    const staff = await createAdmin(ROLES.STAFF);
    const emails = [newEmail(), customer, staff.user.email];

    // Without a code requested, every address gets the same 401.
    const unrequested = await Promise.all(emails.map((email) => verifyCode(email, '123456')));
    expect(unrequested.map((r) => [r.status, r.body.error.message])).toEqual(Array(3).fill([401, 'Code expired or not requested']));

    const shape = ({ body }) => ({ ...body, sentTo: undefined, devCode: undefined });
    const answers = await Promise.all(emails.map((email) => requestCode(email).expect(200)));
    expect(answers.map(shape)).toEqual(Array(3).fill(shape(answers[0])));

    // With a code requested, a wrong guess gets the same 401 too.
    const wrong = await Promise.all(answers.map((res, i) => verifyCode(emails[i], wrongCode(res.body.devCode))));
    expect(wrong.map((r) => [r.status, r.body.error.message])).toEqual(Array(3).fill([401, 'Incorrect code']));
  });
});

describe('staff accounts', () => {
  it('refuses a password account, and only once its code is entered', async () => {
    const staff = await createAdmin(ROLES.SUPER_ADMIN);
    const email = staff.user.email;
    const sent = await requestCode(email).expect(200);
    const wrong = await verifyCode(email, wrongCode(sent.body.devCode)).expect(401);
    expect(wrong.body.error.message).toBe('Incorrect code');
    const refused = await verifyCode(email, sent.body.devCode).expect(403);
    expect(refused.body.accessToken).toBeUndefined();
    expect(refused.body.error.message).toBe('Staff accounts sign in with email and password');
  });

  it('refuses an app account that was given an admin-panel role', async () => {
    const email = newEmail();
    const user = await phoneUserWithEmail(email);
    await tenantRun(() => User.updateOne({ _id: user.user._id }, { $addToSet: { roles: ROLES.ADMIN } }));
    const sent = await requestCode(email).expect(200);
    await verifyCode(email, sent.body.devCode).expect(403);
  });

  it('refuses a suspended account', async () => {
    const email = newEmail();
    const user = await phoneUserWithEmail(email);
    await tenantRun(() => User.updateOne({ _id: user.user._id }, { status: 'suspended' }));
    const sent = await requestCode(email).expect(200);
    await verifyCode(email, sent.body.devCode).expect(403);
  });
});

describe('code limits', () => {
  it('never signs in with a code sent to add an email to a profile', async () => {
    const email = newEmail();
    const user = await signUpByPhone();
    const sent = await user.http.post('/users/me/contact/request').send({ email }).expect(200);
    await verifyCode(email, sent.body.devCode).expect(401);
    expect(await tenantRun(() => User.exists({ email }))).toBeNull();
  });

  it('stops after the attempt limit, parallel guesses included', async () => {
    const email = newEmail();
    const sent = await requestCode(email).expect(200);
    const first = await verifyCode(email, wrongCode(sent.body.devCode)).expect(401);
    expect(first.body.error.details).toEqual({ attemptsLeft: env.otp.maxAttempts - 1 });
    await Promise.all(Array.from({ length: 10 }, () => verifyCode(email, wrongCode(sent.body.devCode))));
    await verifyCode(email, sent.body.devCode).expect(401);
  });

  it('expires codes', async () => {
    const email = newEmail();
    const sent = await requestCode(email).expect(200);
    await tenantRun(() => OtpChallenge.updateMany({ target: email }, { expiresAt: new Date(Date.now() - 1000) }));
    const res = await verifyCode(email, sent.body.devCode).expect(401);
    expect(res.body.error.message).toBe('Code expired or not requested');
  });

  it('caps the codes sent to one email per hour, and a new code replaces the old one', async () => {
    const email = newEmail();
    const codes = [];
    for (let i = 0; i < env.otp.maxSendsPerHour; i++) codes.push((await requestCode(email).expect(200)).body.devCode);
    expect((await requestCode(email).expect(429)).body.error.code).toBe('TOO_MANY_REQUESTS');
    const [first, last] = [codes[0], codes.at(-1)];
    if (first !== last) await verifyCode(email, first).expect(401);
    await verifyCode(email, last).expect(200);
  });

  it('waits out the resend cooldown', async () => {
    const saved = env.otp.resendCooldownSeconds;
    env.otp.resendCooldownSeconds = 30;
    try {
      const email = newEmail();
      await requestCode(email).expect(200);
      const res = await requestCode(email).expect(429);
      expect(res.body.error.details.retryInSeconds).toBeGreaterThan(0);
    } finally {
      env.otp.resendCooldownSeconds = saved;
    }
  });
});

describe('email delivery (mock until an email provider is integrated)', () => {
  afterEach(() => {
    Object.assign(env, { isProd: false, nodeEnv: 'test' });
    env.otp.provider = 'console';
    vi.restoreAllMocks();
  });

  it('logs the code and returns it as devCode in development', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    env.nodeEnv = 'development';
    const email = newEmail();
    const { body } = await requestCode(email).expect(200);
    expect(info).toHaveBeenCalledWith(expect.stringContaining(`[otp:email] ${email}\n${body.devCode} is your Nurvia Petcare verification code`));
  });

  it('fails clearly in production: no code is sent, returned, logged or left usable', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const email = newEmail();
    for (const provider of ['console', 'twilio']) {
      env.otp.provider = provider;
      Object.assign(env, { isProd: true, nodeEnv: 'production' });
      const res = await requestCode(email).expect(503);
      expect(res.body).toEqual({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Email codes cannot be sent yet' } });
    }
    expect(info).not.toHaveBeenCalled();
    expect(await tenantRun(() => OtpChallenge.exists({ target: email }))).toBeNull();
  });

  it('keeps the code out of the response outside the console provider', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    env.otp.provider = 'twilio';
    const { body } = await requestCode(newEmail()).expect(200);
    expect(body.devCode).toBeUndefined();
  });
});
