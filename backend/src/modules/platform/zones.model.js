import mongoose from 'mongoose';
import { pointSchema } from '../../common/schemas.js';
import { tenantPlugin } from '../../common/tenancy.js';

const { ObjectId } = mongoose.Schema.Types;

export const ZONE_KINDS = ['polygon', 'radius'];
export const ZONE_CORE_SERVICES = ['booking', 'marketplace', 'delivery', 'sos'];
export const ZONE_VERTICAL_SERVICES = ['vet', 'grooming', 'walking', 'training', 'boarding', 'daycare'];
export const ZONE_SERVICES = [...ZONE_CORE_SERVICES, ...ZONE_VERTICAL_SERVICES];
export const DISCOVERY_SORTS = ['distance', 'rating', 'popular'];

const zoneSchema = new mongoose.Schema(
  {
    city: { type: ObjectId, ref: 'City' },
    citySlug: { type: String, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    kind: { type: String, enum: ZONE_KINDS, required: true },
    center: { type: pointSchema },
    radiusKm: { type: Number, min: 1, max: 100 },
    polygon: { type: [[Number]], default: undefined },
    services: [{ type: String, enum: ZONE_SERVICES }],
    assignedVendors: [{ type: ObjectId, ref: 'Vendor' }],
    surgeMultiplier: { type: Number, min: 0.5, max: 5, default: 1 },
    active: { type: Boolean, default: true },
    priority: { type: Number, default: 0 },
  },
  { timestamps: true },
);
zoneSchema.plugin(tenantPlugin);
zoneSchema.index({ tenant: 1, citySlug: 1, active: 1 });
zoneSchema.index({ tenant: 1, priority: -1, createdAt: -1 });
zoneSchema.index({ tenant: 1, assignedVendors: 1 });

const discoveryRuleSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'default' },
    defaultRadiusKm: { type: Number, min: 1, max: 200, default: 15 },
    maxRadiusKm: { type: Number, min: 1, max: 300, default: 50 },
    boostVerifiedVendors: { type: Boolean, default: true },
    hideOutOfStockProducts: { type: Boolean, default: false },
    minVendorRating: { type: Number, min: 0, max: 5, default: 0 },
    sortDefault: { type: String, enum: DISCOVERY_SORTS, default: 'distance' },
    cityOverrides: [
      {
        _id: false,
        citySlug: { type: String, required: true, lowercase: true, trim: true },
        radiusKm: { type: Number, min: 1, max: 200 },
        maxRadiusKm: { type: Number, min: 1, max: 300 },
      },
    ],
  },
  { timestamps: true },
);
discoveryRuleSchema.plugin(tenantPlugin);
discoveryRuleSchema.index({ tenant: 1, key: 1 }, { unique: true });

export const Zone = mongoose.model('Zone', zoneSchema);
export const DiscoveryRule = mongoose.model('DiscoveryRule', discoveryRuleSchema);
