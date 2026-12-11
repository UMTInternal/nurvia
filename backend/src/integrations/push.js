import { env } from '../config/env.js';

let firebaseMessaging;

async function fcm() {
  if (!firebaseMessaging) {
    // firebase-admin is only needed once FCM is switched on, so it is loaded lazily.
    // Credentials come from GOOGLE_APPLICATION_CREDENTIALS (a service-account file owned by Nurvia).
    const { initializeApp, applicationDefault, getApps } = await import('firebase-admin/app');
    const { getMessaging } = await import('firebase-admin/messaging');
    const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId: env.push.firebaseProjectId || undefined });
    firebaseMessaging = getMessaging(app);
  }
  return firebaseMessaging;
}

// FCM takes at most this many tokens in one multicast.
const FCM_BATCH = 500;

// Returns the tokens the provider reported as no longer valid, so callers can prune them.
// `report`, if given, receives one outcome per token, in the same order:
// { status: 'accepted' | 'failed' | 'skipped', errorCode?, reason? }.
export async function sendPush(tokens, { title, body, data = {} }, report) {
  if (!tokens.length) return [];
  const all = (outcome) => report?.(tokens.map(() => outcome));
  switch (env.push.provider) {
    case 'console':
      if (env.nodeEnv !== 'test') console.info(`[push] ${tokens.length} device(s): ${title}`);
      all({ status: 'skipped', reason: 'provider_console' });
      return [];
    case 'fcm': {
      const stringData = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)]));
      const outcomes = [];
      const stale = [];
      for (let start = 0; start < tokens.length; start += FCM_BATCH) {
        const batch = tokens.slice(start, start + FCM_BATCH);
        try {
          const result = await (await fcm()).sendEachForMulticast({ tokens: batch, notification: { title, body }, data: stringData });
          result.responses.forEach((r, i) => {
            outcomes.push(r.error ? { status: 'failed', errorCode: r.error.code } : { status: 'accepted' });
            if (r.error?.code === 'messaging/registration-token-not-registered') stale.push(batch[i]);
          });
        } catch (err) {
          // One failed request must not stop the other batches.
          console.error('[push] FCM request failed', err);
          outcomes.push(...batch.map(() => ({ status: 'failed', errorCode: err.code ?? 'send_error' })));
        }
      }
      report?.(outcomes);
      return stale;
    }
    default:
      console.warn(`[push] unknown provider "${env.push.provider}"; notification not sent`);
      all({ status: 'skipped', reason: 'provider_unknown' });
      return [];
  }
}
