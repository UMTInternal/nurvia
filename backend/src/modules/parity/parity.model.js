import mongoose from 'mongoose';
import { pointSchema } from '../../common/schemas.js';
import { tenantPlugin } from '../../common/tenancy.js';

const { ObjectId } = mongoose.Schema.Types;

export const PAW_MEAL_PET_TYPES = ['dog', 'cat'];
export const PAW_MEAL_FREQUENCIES = ['one_time', 'daily', 'weekly', 'monthly'];
export const PAW_MEAL_REQUEST_STATUSES = ['requested', 'confirmed', 'preparing', 'delivered', 'cancelled'];
export const PET_SHARING_SCOPES = ['care_brief', 'clinical_history'];
export const SPOT_TYPES = ['feeding', 'water', 'shelter', 'resting', 'medical'];
export const CARE_VERIFICATION_TYPES = ['vaccination', 'sterilization', 'medical_treatment', 'feeding_spot', 'caregiver_badge', 'other'];
export const REFERRAL_URGENCIES = ['low', 'medium', 'high', 'critical'];
export const SAFETY_CATEGORIES = ['animal_cruelty', 'medical_emergency', 'lost_or_trapped', 'unsafe_vendor', 'harmful_content', 'other'];
export const SAFETY_SEVERITIES = ['low', 'medium', 'high', 'critical'];

const pawMealKitchenSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, trim: true, lowercase: true, maxlength: 120 },
    city: { type: String, trim: true, maxlength: 80 },
    locality: { type: String, trim: true, maxlength: 120 },
    description: { type: String, maxlength: 1500 },
    petTypes: { type: [{ type: String, enum: PAW_MEAL_PET_TYPES }], default: ['dog', 'cat'] },
    deliveryRadiusKm: { type: Number, min: 1, max: 100, default: 10 },
    ratingAvg: { type: Number, min: 0, max: 5, default: 4.8 },
    ratingCount: { type: Number, min: 0, default: 0 },
    verified: { type: Boolean, default: true },
    active: { type: Boolean, default: true },
    tags: [{ type: String, trim: true, maxlength: 40 }],
  },
  { timestamps: true },
);
pawMealKitchenSchema.plugin(tenantPlugin);
pawMealKitchenSchema.index({ tenant: 1, active: 1, city: 1 });

const pawMealItemSchema = new mongoose.Schema(
  {
    kitchen: { type: ObjectId, ref: 'PawMealKitchen', required: true },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, maxlength: 1500 },
    petType: { type: String, enum: PAW_MEAL_PET_TYPES, required: true },
    lifeStage: { type: String, enum: ['puppy_kitten', 'adult', 'senior', 'all'], default: 'all' },
    ingredients: [{ type: String, lowercase: true, trim: true, maxlength: 60 }],
    allergens: [{ type: String, lowercase: true, trim: true, maxlength: 60 }],
    dietPreference: { type: String, trim: true, default: 'balanced', maxlength: 60 },
    kcalPer100g: { type: Number, min: 0 },
    portionGrams: { type: Number, min: 10, default: 250 },
    pricePaise: { type: Number, required: true, min: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
pawMealItemSchema.plugin(tenantPlugin);
pawMealItemSchema.index({ tenant: 1, active: 1, petType: 1, kitchen: 1 });

const pawMealRequestSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    pet: { type: ObjectId, ref: 'Pet' },
    kitchen: { type: ObjectId, ref: 'PawMealKitchen' },
    meal: { type: ObjectId, ref: 'PawMealItem' },
    petType: { type: String, enum: PAW_MEAL_PET_TYPES, default: 'dog' },
    mealName: { type: String, trim: true, maxlength: 140 },
    kitchenName: { type: String, trim: true, maxlength: 120 },
    portionGrams: { type: Number, min: 10, max: 10000 },
    frequency: { type: String, enum: PAW_MEAL_FREQUENCIES, default: 'one_time' },
    deliveryAddress: { type: String, trim: true, maxlength: 400 },
    notes: { type: String, trim: true, maxlength: 1000 },
    status: { type: String, enum: PAW_MEAL_REQUEST_STATUSES, default: 'requested' },
  },
  { timestamps: true },
);
pawMealRequestSchema.plugin(tenantPlugin);
pawMealRequestSchema.index({ tenant: 1, user: 1, createdAt: -1 });
pawMealRequestSchema.index({ tenant: 1, code: 1 }, { unique: true });

const petSharingConsentSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    pet: { type: ObjectId, ref: 'Pet', required: true },
    booking: { type: ObjectId, ref: 'Booking' },
    vendor: { type: ObjectId, ref: 'Vendor' },
    scope: { type: String, enum: PET_SHARING_SCOPES, required: true },
    authorized: { type: Boolean, default: true },
    authorizedAt: { type: Date, default: Date.now },
    revokedAt: Date,
    note: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);
petSharingConsentSchema.plugin(tenantPlugin);
petSharingConsentSchema.index({ tenant: 1, user: 1, createdAt: -1 });
petSharingConsentSchema.index({ tenant: 1, pet: 1, booking: 1 });

const communitySpotSchema = new mongoose.Schema(
  {
    dog: { type: ObjectId, ref: 'CommunityDog' },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    area: { type: String, required: true, trim: true, maxlength: 160 },
    city: { type: String, trim: true, maxlength: 80 },
    landmarks: { type: String, trim: true, maxlength: 500 },
    location: pointSchema,
    spotType: { type: String, enum: SPOT_TYPES, default: 'feeding' },
    notes: { type: String, trim: true, maxlength: 1000 },
    createdBy: { type: ObjectId, ref: 'User', required: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
communitySpotSchema.plugin(tenantPlugin);
communitySpotSchema.index({ tenant: 1, active: 1, createdAt: -1 });

const feedingScheduleSchema = new mongoose.Schema(
  {
    dog: { type: ObjectId, ref: 'CommunityDog' },
    spot: { type: ObjectId, ref: 'CommunitySpot' },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    area: { type: String, trim: true, maxlength: 160 },
    timeSlot: { type: String, required: true, trim: true, maxlength: 60 },
    days: { type: [String], default: ['daily'] },
    mealType: { type: String, trim: true, maxlength: 120 },
    assignedTo: { type: ObjectId, ref: 'User' },
    notes: { type: String, trim: true, maxlength: 500 },
    active: { type: Boolean, default: true },
    createdBy: { type: ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
feedingScheduleSchema.plugin(tenantPlugin);
feedingScheduleSchema.index({ tenant: 1, active: 1, createdAt: -1 });

const waterLogSchema = new mongoose.Schema(
  {
    dog: { type: ObjectId, ref: 'CommunityDog' },
    spot: { type: ObjectId, ref: 'CommunitySpot' },
    area: { type: String, trim: true, maxlength: 160 },
    amountMl: { type: Number, min: 0, max: 100_000, default: 500 },
    bowlCleaned: { type: Boolean, default: false },
    note: { type: String, trim: true, maxlength: 500 },
    loggedBy: { type: ObjectId, ref: 'User', required: true },
    at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);
waterLogSchema.plugin(tenantPlugin);
waterLogSchema.index({ tenant: 1, at: -1 });

const communityCareVerificationRequestSchema = new mongoose.Schema(
  {
    dog: { type: ObjectId, ref: 'CommunityDog', required: true },
    submittedBy: { type: ObjectId, ref: 'User', required: true },
    careType: { type: String, enum: CARE_VERIFICATION_TYPES, default: 'other' },
    summary: { type: String, required: true, trim: true, maxlength: 1000 },
    authority: { type: String, trim: true, maxlength: 160 },
    reference: { type: String, trim: true, maxlength: 120 },
    evidenceUrls: [{ type: String, trim: true, maxlength: 500 }],
    status: { type: String, enum: ['pending', 'verified', 'rejected'], default: 'pending' },
  },
  { timestamps: true },
);
communityCareVerificationRequestSchema.plugin(tenantPlugin);
communityCareVerificationRequestSchema.index({ tenant: 1, dog: 1, createdAt: -1 });

const rescueReferralSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    reporter: { type: ObjectId, ref: 'User', required: true },
    shelter: { type: ObjectId, ref: 'AnimalShelter' },
    animalName: { type: String, trim: true, maxlength: 80 },
    species: { type: String, enum: ['dog', 'cat', 'bird', 'rabbit', 'other'], default: 'dog' },
    condition: { type: String, required: true, trim: true, maxlength: 500 },
    urgency: { type: String, enum: REFERRAL_URGENCIES, default: 'medium' },
    city: { type: String, trim: true, maxlength: 80 },
    locality: { type: String, trim: true, maxlength: 120 },
    location: pointSchema,
    contactPhone: { type: String, trim: true, maxlength: 20 },
    notes: { type: String, trim: true, maxlength: 1500 },
    status: { type: String, enum: ['submitted', 'accepted', 'admitted', 'closed'], default: 'submitted' },
  },
  { timestamps: true },
);
rescueReferralSchema.plugin(tenantPlugin);
rescueReferralSchema.index({ tenant: 1, code: 1 }, { unique: true });
rescueReferralSchema.index({ tenant: 1, reporter: 1, createdAt: -1 });

const urgentSafetyReportSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    reporter: { type: ObjectId, ref: 'User', required: true },
    category: { type: String, enum: SAFETY_CATEGORIES, default: 'other' },
    severity: { type: String, enum: SAFETY_SEVERITIES, default: 'high' },
    title: { type: String, trim: true, maxlength: 160 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    city: { type: String, trim: true, maxlength: 80 },
    locality: { type: String, trim: true, maxlength: 160 },
    location: pointSchema,
    contactPhone: { type: String, trim: true, maxlength: 20 },
    targetType: { type: String, trim: true, maxlength: 40 },
    targetId: ObjectId,
    status: { type: String, enum: ['open', 'triaged', 'resolved', 'dismissed'], default: 'open' },
  },
  { timestamps: true },
);
urgentSafetyReportSchema.plugin(tenantPlugin);
urgentSafetyReportSchema.index({ tenant: 1, code: 1 }, { unique: true });
urgentSafetyReportSchema.index({ tenant: 1, reporter: 1, createdAt: -1 });

const vendorApplicationSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    businessName: { type: String, required: true, trim: true, maxlength: 120 },
    ownerName: { type: String, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 20 },
    email: { type: String, trim: true, lowercase: true, maxlength: 120 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    locality: { type: String, trim: true, maxlength: 120 },
    address: { type: String, trim: true, maxlength: 300 },
    categories: [{ type: String, trim: true, maxlength: 60 }],
    servicesSummary: { type: String, trim: true, maxlength: 1000 },
    catalogCountEstimate: { type: Number, min: 0 },
    gstin: { type: String, trim: true, maxlength: 20 },
    pan: { type: String, trim: true, maxlength: 20 },
    provisionalGst: { type: Boolean, default: false },
    provisionalGstExpiresAt: Date,
    documentUrls: [{ type: String, trim: true, maxlength: 500 }],
    step: { type: Number, min: 1, max: 4, default: 1 },
    status: { type: String, enum: ['draft', 'submitted', 'under_review', 'approved', 'rejected'], default: 'submitted' },
    submittedAt: Date,
    reviewNote: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);
vendorApplicationSchema.plugin(tenantPlugin);
vendorApplicationSchema.index({ tenant: 1, user: 1, createdAt: -1 });

export const PawMealKitchen = mongoose.model('PawMealKitchen', pawMealKitchenSchema);
export const PawMealItem = mongoose.model('PawMealItem', pawMealItemSchema);
export const PawMealRequest = mongoose.model('PawMealRequest', pawMealRequestSchema);
export const PetSharingConsent = mongoose.model('PetSharingConsent', petSharingConsentSchema);
export const CommunitySpot = mongoose.model('CommunitySpot', communitySpotSchema);
export const FeedingSchedule = mongoose.model('FeedingSchedule', feedingScheduleSchema);
export const WaterLog = mongoose.model('WaterLog', waterLogSchema);
export const CommunityCareVerificationRequest = mongoose.model('CommunityCareVerificationRequest', communityCareVerificationRequestSchema);
export const RescueReferral = mongoose.model('RescueReferral', rescueReferralSchema);
export const UrgentSafetyReport = mongoose.model('UrgentSafetyReport', urgentSafetyReportSchema);
export const VendorApplication = mongoose.model('VendorApplication', vendorApplicationSchema);
