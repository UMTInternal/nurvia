import { sendPush } from '../../integrations/push.js';
import { User } from '../users/user.model.js';
import { DeliveryLog } from './delivery-log.model.js';
import { Notification } from './notification.model.js';
import { topicOf } from './topics.js';

// A device token belongs to one account: on a shared phone, the account that signed in last gets the pushes.
export async function registerDevice(userId, token) {
  await User.updateMany({ _id: { $ne: userId }, deviceTokens: token }, { $pull: { deviceTokens: token } });
  await User.updateOne({ _id: userId }, { $addToSet: { deviceTokens: token } });
}

// Why a user gets no push, or null if they should get one.
function skipReason(user, topic) {
  if (!user) return 'user_not_found';
  if (user.status !== 'active') return 'account_inactive';
  if (user.preferences?.notifications === false) return 'opted_out';
  if (topic && user.preferences?.topics?.[topic] === false) return 'topic_off';
  if (!user.deviceTokens?.length) return 'no_device';
  return null;
}

// One user's outcome across their devices: accepted if any device accepted it.
function summarise(outcomes) {
  const acceptedDevices = outcomes.filter((o) => o?.status === 'accepted').length;
  const failed = outcomes.find((o) => o?.status === 'failed');
  const status = acceptedDevices ? 'accepted' : failed ? 'failed' : (outcomes[0]?.status ?? 'unknown');
  // Only a short code is kept: free text from a provider could contain a token.
  const code = failed && String(failed.errorCode ?? 'unknown_error');
  return {
    status,
    reason: status === 'skipped' ? outcomes[0].reason : undefined,
    errorCode: code && (/^[a-z0-9_/.-]{1,80}$/i.test(code) ? code : 'unknown_error'),
    devices: outcomes.length,
    acceptedDevices,
  };
}

// The log is for admins to look at; failing to write it must not affect sending.
async function logDeliveries(rows, { type, data }) {
  try {
    const announcement = type === 'announcement' ? data?.announcementId : undefined;
    await DeliveryLog.insertMany(
      rows.map((row) => ({ ...row, type, announcement, channel: 'push' })),
      { ordered: false },
    );
  } catch (err) {
    console.error('[notify] could not write the delivery log', err.message);
  }
}

// Stores an in-app notification for each user and pushes it to their devices.
// Push failures are logged rather than thrown: a failed push must never fail the booking,
// review or moderation action that triggered it.
export async function notify(userIds, { type, title, body, data }) {
  const ids = [...new Set(userIds.filter(Boolean).map(String))];
  if (!ids.length) return;

  await Notification.insertMany(ids.map((user) => ({ user, type, title, body, data })));

  const rows = [];
  const recipients = [];
  let outcomes = [];
  let sendError;
  try {
    const topic = topicOf(type);
    const users = await User.find({ _id: { $in: ids } })
      .select('+deviceTokens status preferences')
      .lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const tokens = [];
    for (const id of ids) {
      const user = byId.get(id);
      const reason = skipReason(user, topic);
      if (reason) {
        rows.push({ user: id, status: 'skipped', reason, devices: 0, acceptedDevices: 0 });
        continue;
      }
      recipients.push({ user: id, start: tokens.length, count: user.deviceTokens.length });
      tokens.push(...user.deviceTokens);
    }
    const stale = await sendPush(tokens, { title, body, data: { type, ...data } }, (results) => (outcomes = results));
    if (stale.length) await User.updateMany({ _id: { $in: ids } }, { $pull: { deviceTokens: { $in: stale } } });
  } catch (err) {
    sendError = err;
    console.error('[notify] push delivery failed', err);
  }

  // A send that threw before reporting failed for everyone it was meant for.
  const fallback = sendError && { status: 'failed', errorCode: sendError.code ?? 'send_error' };
  for (const { user, start, count } of recipients) {
    rows.push({ user, ...summarise(Array.from({ length: count }, (_, i) => outcomes[start + i] ?? fallback)) });
  }
  if (rows.length) await logDeliveries(rows, { type, data });
}
