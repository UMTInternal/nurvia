import mongoose from 'mongoose';
import { tenantPlugin } from '../../common/tenancy.js';

export const DELIVERY_CHANNELS = ['push'];
// accepted: the provider took the message; this does not mean it reached the phone.
// unknown: it was handed to the push adapter, which reported no outcome.
export const DELIVERY_STATUSES = ['accepted', 'failed', 'skipped', 'unknown'];
export const SKIP_REASONS = ['user_not_found', 'account_inactive', 'opted_out', 'topic_off', 'no_device', 'provider_console', 'provider_unknown'];
export const DELIVERY_LOG_DAYS = 90;

// One row per recipient and channel. Device tokens, phone numbers, message text and provider
// error messages (which can quote a token) are deliberately not stored.
const deliveryLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true },
    announcement: { type: mongoose.Schema.Types.ObjectId, ref: 'Announcement' },
    channel: { type: String, enum: DELIVERY_CHANNELS, required: true },
    status: { type: String, enum: DELIVERY_STATUSES, required: true },
    reason: { type: String, enum: SKIP_REASONS }, // why it was skipped
    errorCode: String, // the first device error, also set when another device accepted
    devices: { type: Number, default: 0 },
    acceptedDevices: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
deliveryLogSchema.plugin(tenantPlugin);
deliveryLogSchema.index({ tenant: 1, createdAt: -1 });
deliveryLogSchema.index({ tenant: 1, announcement: 1, createdAt: -1 });
deliveryLogSchema.index({ tenant: 1, user: 1, createdAt: -1 });
deliveryLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: DELIVERY_LOG_DAYS * 86_400 });

export const DeliveryLog = mongoose.model('DeliveryLog', deliveryLogSchema);
