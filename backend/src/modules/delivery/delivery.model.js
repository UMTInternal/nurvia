import mongoose from 'mongoose';
import { pointSchema } from '../../common/schemas.js';
import { tenantPlugin } from '../../common/tenancy.js';

const { ObjectId } = mongoose.Schema.Types;

export const PARTNER_STATUSES = ['pending', 'approved', 'rejected', 'suspended'];
export const AVAILABILITY_STATES = ['offline', 'available', 'busy'];
export const DISPATCH_STATUSES = ['unassigned', 'assigned', 'picked_up', 'delivered', 'exception', 'cancelled'];
export const WALLET_ENTRY_TYPES = ['earning', 'cod_collection', 'cash_deposit', 'withdrawal', 'adjustment'];
export const WITHDRAWAL_STATUSES = ['pending', 'approved', 'paid', 'rejected'];

export const DEFAULT_DELIVERY_SETTINGS = Object.freeze({
  key: 'delivery',
  baseFeePaise: 3000,
  perKmPaise: 800,
  freeDeliveryAbovePaise: 99900,
  platformFeePaise: 500,
  packagingFeePaise: 0,
  globalCodLimitPaise: 1_000_000,
  maxCodOrderPaise: 500_000,
  minWithdrawalPaise: 10_000,
  emergencyPhone: '',
});

const kycDocSchema = new mongoose.Schema(
  {
    kind: { type: String, required: true, trim: true, maxlength: 60 },
    file: { type: ObjectId, ref: 'File' },
    name: { type: String, trim: true, maxlength: 160 },
  },
  { _id: false },
);

const deliveryPartnerSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User' },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    city: { type: String, trim: true, maxlength: 80 },
    vehicleType: { type: String, trim: true, maxlength: 40 },
    vehicleNumber: { type: String, trim: true, maxlength: 30 },
    kycDocs: [kycDocSchema],
    status: { type: String, enum: PARTNER_STATUSES, default: 'pending', index: true },
    availability: { type: String, enum: AVAILABILITY_STATES, default: 'offline' },
    reviewNote: { type: String, maxlength: 500 },
    reviewedBy: { type: ObjectId, ref: 'User' },
    reviewedAt: Date,
    cashInHandPaise: { type: Number, min: 0, default: 0 },
    pocketBalancePaise: { type: Number, default: 0 },
    walletBalancePaise: { type: Number, min: 0, default: 0 },
    activeAssignments: { type: Number, min: 0, default: 0 },
    completedDeliveries: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true },
);
deliveryPartnerSchema.plugin(tenantPlugin);
deliveryPartnerSchema.index({ tenant: 1, phone: 1 }, { unique: true });
deliveryPartnerSchema.index({ tenant: 1, status: 1, createdAt: -1 });
deliveryPartnerSchema.index({ tenant: 1, city: 1, status: 1 });

const timelineEntrySchema = new mongoose.Schema(
  {
    status: { type: String, enum: DISPATCH_STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: ObjectId, ref: 'User' },
    note: { type: String, maxlength: 500 },
  },
  { _id: false },
);

const deliveryAssignmentSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true },
    order: { type: ObjectId, ref: 'ShopOrder' },
    partner: { type: ObjectId, ref: 'DeliveryPartner' },
    city: { type: String, trim: true, maxlength: 80 },
    pickupAddress: { type: String, trim: true, maxlength: 400 },
    dropAddress: { type: String, trim: true, maxlength: 400 },
    pickupLocation: pointSchema,
    dropLocation: pointSchema,
    distanceKm: { type: Number, min: 0 },
    feePaise: { type: Number, min: 0, default: 0 },
    codAmountPaise: { type: Number, min: 0, default: 0 },
    codCollectedPaise: { type: Number, min: 0, default: 0 },
    status: { type: String, enum: DISPATCH_STATUSES, default: 'unassigned', index: true },
    exceptionReason: { type: String, maxlength: 500 },
    resolutionNote: { type: String, maxlength: 500 },
    deliveryInstructions: { type: String, maxlength: 500 },
    timeline: [timelineEntrySchema],
  },
  { timestamps: true },
);
deliveryAssignmentSchema.plugin(tenantPlugin);
deliveryAssignmentSchema.index({ tenant: 1, code: 1 }, { unique: true });
deliveryAssignmentSchema.index({ tenant: 1, status: 1, createdAt: -1 });
deliveryAssignmentSchema.index({ tenant: 1, partner: 1, status: 1 });

const riderWalletEntrySchema = new mongoose.Schema(
  {
    partner: { type: ObjectId, ref: 'DeliveryPartner', required: true },
    type: { type: String, enum: WALLET_ENTRY_TYPES, required: true },
    amountPaise: {
      type: Number,
      required: true,
      validate: {
        validator: (v) => Number.isInteger(v) && v !== 0,
        message: 'amountPaise must be a non-zero integer',
      },
    },
    balanceAfterPaise: { type: Number, required: true },
    assignment: { type: ObjectId, ref: 'DeliveryAssignment' },
    note: { type: String, maxlength: 500 },
    by: { type: ObjectId, ref: 'User' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
riderWalletEntrySchema.plugin(tenantPlugin);
riderWalletEntrySchema.index({ tenant: 1, partner: 1, createdAt: -1 });
riderWalletEntrySchema.index({ tenant: 1, type: 1, createdAt: -1 });

const riderWithdrawalSchema = new mongoose.Schema(
  {
    partner: { type: ObjectId, ref: 'DeliveryPartner', required: true },
    amountPaise: { type: Number, required: true, min: 1 },
    status: { type: String, enum: WITHDRAWAL_STATUSES, default: 'pending', index: true },
    bankLast4: { type: String, maxlength: 4 },
    utr: { type: String, trim: true, maxlength: 80 },
    note: { type: String, maxlength: 500 },
    reviewedBy: { type: ObjectId, ref: 'User' },
    reviewedAt: Date,
  },
  { timestamps: true },
);
riderWithdrawalSchema.plugin(tenantPlugin);
riderWithdrawalSchema.index({ tenant: 1, partner: 1, createdAt: -1 });
riderWithdrawalSchema.index({ tenant: 1, status: 1, createdAt: -1 });

const deliverySettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'delivery' },
    baseFeePaise: { type: Number, min: 0, default: DEFAULT_DELIVERY_SETTINGS.baseFeePaise },
    perKmPaise: { type: Number, min: 0, default: DEFAULT_DELIVERY_SETTINGS.perKmPaise },
    freeDeliveryAbovePaise: { type: Number, min: 0, default: DEFAULT_DELIVERY_SETTINGS.freeDeliveryAbovePaise },
    platformFeePaise: { type: Number, min: 0, default: DEFAULT_DELIVERY_SETTINGS.platformFeePaise },
    packagingFeePaise: { type: Number, min: 0, default: DEFAULT_DELIVERY_SETTINGS.packagingFeePaise },
    globalCodLimitPaise: { type: Number, min: 0, default: DEFAULT_DELIVERY_SETTINGS.globalCodLimitPaise },
    maxCodOrderPaise: { type: Number, min: 0, default: DEFAULT_DELIVERY_SETTINGS.maxCodOrderPaise },
    minWithdrawalPaise: { type: Number, min: 0, default: DEFAULT_DELIVERY_SETTINGS.minWithdrawalPaise },
    emergencyPhone: { type: String, trim: true, maxlength: 30, default: DEFAULT_DELIVERY_SETTINGS.emergencyPhone },
    updatedBy: { type: ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
deliverySettingsSchema.plugin(tenantPlugin);
deliverySettingsSchema.index({ tenant: 1, key: 1 }, { unique: true });

export const DeliveryPartner = mongoose.model('DeliveryPartner', deliveryPartnerSchema);
export const DeliveryAssignment = mongoose.model('DeliveryAssignment', deliveryAssignmentSchema);
export const RiderWalletEntry = mongoose.model('RiderWalletEntry', riderWalletEntrySchema);
export const RiderWithdrawal = mongoose.model('RiderWithdrawal', riderWithdrawalSchema);
export const DeliverySettings = mongoose.model('DeliverySettings', deliverySettingsSchema);
