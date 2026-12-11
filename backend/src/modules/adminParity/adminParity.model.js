import mongoose from 'mongoose';
import { tenantPlugin } from '../../common/tenancy.js';

const { ObjectId } = mongoose.Schema.Types;

export const SETTING_KEYS = [
  'business-rules',
  'landing-content',
  'whatsapp-settings',
  'emergency-help',
  'delivery-instructions',
];

const adminParitySettingSchema = new mongoose.Schema(
  {
    key: { type: String, enum: SETTING_KEYS, required: true },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true, minimize: false },
);
adminParitySettingSchema.plugin(tenantPlugin);
adminParitySettingSchema.index({ tenant: 1, key: 1 }, { unique: true });

export const PARITY_ITEM_KINDS = [
  'scope-register',
  'service-builder',
  'vendor-apps',
  'deletion-requests',
  'health-records',
  'reminders',
  'foster-cases',
  'service-calendar',
  'service-catalog',
  'availability',
  'packages',
  'service-invoices',
  'followups',
  'vertical-record',
  'inventory-sync',
  'addons',
  'seller-offers',
  'seller-reviews',
  'offline-payments',
  'store-pos',
  'stock-batches',
  'store-suppliers',
  'storefronts',
];

const adminParityItemSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: PARITY_ITEM_KINDS, required: true },
    vertical: { type: String, lowercase: true, trim: true, maxlength: 60 },
    code: { type: String, trim: true, maxlength: 60 },
    title: { type: String, trim: true, maxlength: 200 },
    subtitle: { type: String, trim: true, maxlength: 300 },
    status: { type: String, trim: true, maxlength: 60, default: 'active' },
    citySlug: { type: String, lowercase: true, trim: true, maxlength: 60 },
    vendor: { type: ObjectId, ref: 'Vendor' },
    user: { type: ObjectId, ref: 'User' },
    pet: { type: ObjectId, ref: 'Pet' },
    amountPaise: { type: Number, min: 0 },
    quantity: { type: Number, min: 0 },
    scheduledAt: Date,
    expiresAt: Date,
    notes: { type: String, trim: true, maxlength: 2000 },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    createdBy: { type: ObjectId, ref: 'User' },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true, minimize: false },
);
adminParityItemSchema.plugin(tenantPlugin);
adminParityItemSchema.index({ tenant: 1, kind: 1, createdAt: -1 });
adminParityItemSchema.index({ tenant: 1, kind: 1, status: 1, createdAt: -1 });
adminParityItemSchema.index({ tenant: 1, kind: 1, vertical: 1, createdAt: -1 });

export const AdminParitySetting = mongoose.model('AdminParitySetting', adminParitySettingSchema);
export const AdminParityItem = mongoose.model('AdminParityItem', adminParityItemSchema);
