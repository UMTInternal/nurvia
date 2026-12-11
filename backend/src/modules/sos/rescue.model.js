import mongoose from 'mongoose';
import { pointSchema } from '../../common/schemas.js';
import { tenantPlugin } from '../../common/tenancy.js';

const { ObjectId } = mongoose.Schema.Types;

export const AMBULANCE_STATUSES = ['requested', 'dispatched', 'en_route', 'picked_up', 'delivered', 'cancelled'];
export const SHELTER_SPECIES = ['dog', 'cat', 'bird', 'other'];
export const RESCUE_SPECIES = ['dog', 'cat', 'bird', 'rabbit', 'other'];

const animalShelterSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    locality: { type: String, trim: true, maxlength: 120 },
    address: { type: String, trim: true, maxlength: 300 },
    location: pointSchema,
    phone: { type: String, trim: true, maxlength: 20 },
    acceptedSpecies: { type: [{ type: String, enum: SHELTER_SPECIES }], default: ['dog', 'cat'] },
    totalBeds: { type: Number, min: 0, default: 0 },
    availableBeds: { type: Number, min: 0, default: 0 },
    services: [{ type: String, trim: true, maxlength: 60 }],
    verified: { type: Boolean, default: false },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);
animalShelterSchema.plugin(tenantPlugin);
animalShelterSchema.index({ tenant: 1, active: 1, city: 1, availableBeds: -1 });
animalShelterSchema.index({ location: '2dsphere' }, { sparse: true });

const ambulanceRequestSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    user: { type: ObjectId, ref: 'User', required: true },
    pet: { type: ObjectId, ref: 'Pet' },
    species: { type: String, enum: RESCUE_SPECIES, default: 'dog' },
    emergencyType: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 2000 },
    city: { type: String, trim: true, maxlength: 80 },
    pickupAddress: { type: String, required: true, trim: true, maxlength: 500 },
    pickupLocation: pointSchema,
    contactPhone: { type: String, trim: true, maxlength: 20 },
    status: { type: String, enum: AMBULANCE_STATUSES, default: 'requested' },
    vehicleNumber: { type: String, trim: true, maxlength: 40 },
    driverName: { type: String, trim: true, maxlength: 120 },
    driverPhone: { type: String, trim: true, maxlength: 20 },
    etaMinutes: { type: Number, min: 0, max: 600 },
    shelter: { type: ObjectId, ref: 'AnimalShelter' },
    timeline: [
      {
        _id: false,
        status: { type: String, enum: AMBULANCE_STATUSES, required: true },
        at: { type: Date, default: Date.now },
        note: { type: String, maxlength: 500 },
      },
    ],
  },
  { timestamps: true },
);
ambulanceRequestSchema.plugin(tenantPlugin);
ambulanceRequestSchema.index({ tenant: 1, code: 1 }, { unique: true });
ambulanceRequestSchema.index({ tenant: 1, user: 1, createdAt: -1 });
ambulanceRequestSchema.index({ tenant: 1, status: 1, city: 1, createdAt: -1 });
ambulanceRequestSchema.index({ pickupLocation: '2dsphere' }, { sparse: true });

export const AnimalShelter = mongoose.model('AnimalShelter', animalShelterSchema);
export const AmbulanceRequest = mongoose.model('AmbulanceRequest', ambulanceRequestSchema);
