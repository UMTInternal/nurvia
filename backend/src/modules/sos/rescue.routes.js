import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission } from '../../common/auth.js';
import { badRequest, conflict, notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { PERMISSIONS } from '../../common/roles.js';
import { escapeRegex, objectId, pageQuery, partialShape, point, queryBool, validate } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { audit } from '../audit/audit.model.js';
import { Pet } from '../pets/pet.model.js';
import {
  AMBULANCE_STATUSES,
  AmbulanceRequest,
  AnimalShelter,
  RESCUE_SPECIES,
  SHELTER_SPECIES,
} from './rescue.model.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newAmbCode = () => 'AMB-' + Array.from(crypto.randomBytes(5), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');

const CANCELLABLE_STATUSES = new Set(['requested', 'dispatched']);
const TERMINAL_STATUSES = new Set(['delivered', 'cancelled']);

// ---- Customer: Pet Ambulance & Animal Shelters (mounted at /api/v1/rescue) ----

export const rescueRouter = Router();

rescueRouter.post(
  '/ambulances',
  apiDoc({ summary: 'Request a pet ambulance dispatch' }),
  authenticate,
  validate({
    body: {
      petId: objectId.optional(),
      species: z.enum(RESCUE_SPECIES).optional(),
      emergencyType: z.string().trim().min(2).max(120),
      description: z.string().trim().max(2000).optional(),
      city: z.string().trim().max(80).optional(),
      pickupAddress: z.string().trim().min(3).max(500),
      pickupLocation: point.optional(),
      contactPhone: z.string().trim().max(20).optional(),
      shelterId: objectId.optional(),
    },
  }),
  async (req, res) => {
    const { petId, shelterId, ...body } = req.valid.body;
    let pet = null;
    if (petId) {
      pet = await Pet.findOne({ _id: petId, owner: req.user._id, archivedAt: null }).lean();
      if (!pet) throw notFound('Pet');
    }
    if (shelterId && !(await AnimalShelter.exists({ _id: shelterId, active: true }))) {
      throw notFound('Animal shelter');
    }

    const resolvedSpecies =
      body.species ?? (pet && RESCUE_SPECIES.includes(pet.species) ? pet.species : 'dog');

    for (let attempt = 0; ; attempt++) {
      try {
        const requestDoc = await AmbulanceRequest.create({
          ...body,
          code: newAmbCode(),
          user: req.user._id,
          pet: pet?._id,
          species: resolvedSpecies,
          contactPhone: body.contactPhone ?? req.user.phone,
          shelter: shelterId,
          status: 'requested',
          timeline: [{ status: 'requested', at: new Date(), note: 'Ambulance requested' }],
        });
        return res.status(201).json(requestDoc);
      } catch (err) {
        if (err?.code !== 11000 || attempt >= 3) throw err;
      }
    }
  },
);

rescueRouter.get(
  '/ambulances',
  apiDoc({ summary: 'List caller ambulance requests' }),
  authenticate,
  validate({ query: { ...pageQuery, status: z.enum(AMBULANCE_STATUSES).optional() } }),
  async (req, res) => {
    const { page, limit, status } = req.valid.query;
    const filter = { user: req.user._id, ...(status && { status }) };
    res.json(
      await paginate(AmbulanceRequest, filter, {
        page,
        limit,
        populate: [
          { path: 'pet', select: 'name species breed' },
          { path: 'shelter', select: 'name city locality phone' },
        ],
      }),
    );
  },
);

rescueRouter.get(
  '/ambulances/:id',
  apiDoc({ summary: 'Get one ambulance request belonging to the caller' }),
  authenticate,
  validate(),
  async (req, res) => {
    const requestDoc = await AmbulanceRequest.findOne({ _id: req.valid.params.id, user: req.user._id })
      .populate('pet', 'name species breed')
      .populate('shelter', 'name city locality address phone')
      .lean();
    if (!requestDoc) throw notFound('Ambulance request');
    res.json(requestDoc);
  },
);

rescueRouter.post(
  '/ambulances/:id/cancel',
  apiDoc({ summary: 'Cancel an ambulance request while requested or dispatched' }),
  authenticate,
  validate({ body: { note: z.string().trim().max(300).optional() } }),
  async (req, res) => {
    const requestDoc = await AmbulanceRequest.findOne({ _id: req.valid.params.id, user: req.user._id });
    if (!requestDoc) throw notFound('Ambulance request');
    if (!CANCELLABLE_STATUSES.has(requestDoc.status)) {
      throw conflict(`Cannot cancel an ambulance request in "${requestDoc.status}" status`);
    }
    requestDoc.status = 'cancelled';
    requestDoc.timeline.push({
      status: 'cancelled',
      at: new Date(),
      note: req.valid.body.note ?? 'Cancelled by requester',
    });
    await requestDoc.save();
    res.json(requestDoc);
  },
);

rescueRouter.get(
  '/shelters',
  apiDoc({ summary: 'Browse animal shelters with optional city, species, and bed availability filters' }),
  validate({
    query: {
      ...pageQuery,
      city: z.string().trim().max(80).optional(),
      species: z.enum(SHELTER_SPECIES).optional(),
      hasBeds: queryBool.optional(),
      active: queryBool.optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, city, species, hasBeds, active } = req.valid.query;
    const filter = {
      active: active ?? true,
      ...(city && { city: new RegExp(`^${escapeRegex(city)}$`, 'i') }),
      ...(species && { acceptedSpecies: species }),
      ...(hasBeds !== undefined && { availableBeds: hasBeds ? { $gt: 0 } : 0 }),
    };
    res.json(
      await paginate(AnimalShelter, filter, {
        page,
        limit,
        sort: { verified: -1, availableBeds: -1, name: 1 },
      }),
    );
  },
);

export default rescueRouter;

// ---- Admin: Ambulance Dispatch & Animal Shelters (mounted at /admin/rescue) ----

export const adminRescueRouter = Router();
adminRescueRouter.use(requirePermission(PERMISSIONS.CONTENT_MODERATE));

adminRescueRouter.get(
  '/ambulances',
  apiDoc({ summary: 'List all ambulance requests for dispatch management' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(AMBULANCE_STATUSES).optional(),
      city: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, city } = req.valid.query;
    const filter = {
      ...(status && { status }),
      ...(city && { city: new RegExp(`^${escapeRegex(city)}$`, 'i') }),
    };
    res.json(
      await paginate(AmbulanceRequest, filter, {
        page,
        limit,
        populate: [
          { path: 'user', select: 'name phone' },
          { path: 'pet', select: 'name species breed' },
          { path: 'shelter', select: 'name city locality' },
        ],
      }),
    );
  },
);

adminRescueRouter.patch(
  '/ambulances/:id',
  apiDoc({ summary: 'Update ambulance dispatch status, driver, ETA, or assigned shelter' }),
  validate({
    body: {
      status: z.enum(AMBULANCE_STATUSES).optional(),
      vehicleNumber: z.string().trim().max(40).optional(),
      driverName: z.string().trim().max(120).optional(),
      driverPhone: z.string().trim().max(20).optional(),
      etaMinutes: z.number().int().min(0).max(600).optional(),
      shelterId: objectId.nullable().optional(),
      note: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    if (!Object.keys(req.valid.body).length) throw badRequest('Provide at least one field to update');
    const requestDoc = await AmbulanceRequest.findById(req.valid.params.id);
    if (!requestDoc) throw notFound('Ambulance request');

    const { status, shelterId, note, ...dispatchFields } = req.valid.body;
    if (status && TERMINAL_STATUSES.has(requestDoc.status) && status !== requestDoc.status) {
      throw conflict(`Ambulance request is already ${requestDoc.status}`);
    }
    if (shelterId !== undefined) {
      if (shelterId === null) requestDoc.shelter = undefined;
      else {
        if (!(await AnimalShelter.exists({ _id: shelterId }))) throw notFound('Animal shelter');
        requestDoc.shelter = shelterId;
      }
    }

    Object.assign(requestDoc, dispatchFields);
    if (status) requestDoc.status = status;
    requestDoc.timeline.push({
      status: requestDoc.status,
      at: new Date(),
      note: note ?? (status ? `Status updated to ${status}` : 'Dispatch details updated'),
    });
    await requestDoc.save();

    await audit(
      req,
      'ambulance.update',
      { type: 'ambulance_request', id: requestDoc._id },
      { reason: note, meta: { status: requestDoc.status, fields: Object.keys(req.valid.body) } },
    );
    res.json(requestDoc);
  },
);

const shelterFields = {
  name: z.string().trim().min(2).max(160),
  city: z.string().trim().min(2).max(80),
  locality: z.string().trim().max(120).optional(),
  address: z.string().trim().max(300).optional(),
  location: point.optional(),
  phone: z.string().trim().max(20).optional(),
  acceptedSpecies: z.array(z.enum(SHELTER_SPECIES)).min(1).max(SHELTER_SPECIES.length).optional(),
  totalBeds: z.number().int().min(0).max(10000).optional(),
  availableBeds: z.number().int().min(0).max(10000).optional(),
  services: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  verified: z.boolean().optional(),
  active: z.boolean().optional(),
};

adminRescueRouter.get(
  '/shelters',
  apiDoc({ summary: 'List all animal shelters for admin management' }),
  validate({
    query: {
      ...pageQuery,
      city: z.string().trim().max(80).optional(),
      species: z.enum(SHELTER_SPECIES).optional(),
      hasBeds: queryBool.optional(),
      active: queryBool.optional(),
      verified: queryBool.optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, city, species, hasBeds, active, verified } = req.valid.query;
    const filter = {
      ...(city && { city: new RegExp(`^${escapeRegex(city)}$`, 'i') }),
      ...(species && { acceptedSpecies: species }),
      ...(hasBeds !== undefined && { availableBeds: hasBeds ? { $gt: 0 } : 0 }),
      ...(active !== undefined && { active }),
      ...(verified !== undefined && { verified }),
    };
    res.json(await paginate(AnimalShelter, filter, { page, limit, sort: { active: -1, createdAt: -1 } }));
  },
);

adminRescueRouter.post(
  '/shelters',
  apiDoc({ summary: 'Create an animal shelter directory entry' }),
  validate({ body: shelterFields }),
  async (req, res) => {
    const totalBeds = req.valid.body.totalBeds ?? 0;
    const availableBeds = req.valid.body.availableBeds ?? 0;
    if (availableBeds > totalBeds) throw badRequest('availableBeds cannot exceed totalBeds');

    const shelter = await AnimalShelter.create({
      ...req.valid.body,
      totalBeds,
      availableBeds,
    });
    await audit(req, 'shelter.create', { type: 'animal_shelter', id: shelter._id }, { meta: { name: shelter.name, city: shelter.city } });
    res.status(201).json(shelter);
  },
);

adminRescueRouter.patch(
  '/shelters/:id',
  apiDoc({ summary: 'Update an animal shelter directory entry' }),
  validate({ body: partialShape(shelterFields) }),
  async (req, res) => {
    if (!Object.keys(req.valid.body).length) throw badRequest('Provide at least one field to update');
    const shelter = await AnimalShelter.findById(req.valid.params.id);
    if (!shelter) throw notFound('Animal shelter');
    shelter.set(req.valid.body);
    if (shelter.availableBeds > shelter.totalBeds) throw badRequest('availableBeds cannot exceed totalBeds');
    await shelter.save();
    await audit(req, 'shelter.update', { type: 'animal_shelter', id: shelter._id }, { meta: { fields: Object.keys(req.valid.body) } });
    res.json(shelter);
  },
);
