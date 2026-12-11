import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, optionalAuth } from '../../common/auth.js';
import { badRequest, notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { escapeRegex, objectId, pageQuery, point, validate } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { AdoptionListing } from '../adoption/adoption.model.js';
import { Booking } from '../bookings/booking.model.js';
import { Category } from '../categories/category.model.js';
import { CareLog, CommunityDog, LOG_CATEGORIES } from '../community-dogs/community-dog.model.js';
import { Pet } from '../pets/pet.model.js';
import { ReturnRequest } from '../shop/aftercare.model.js';
import { ShopOrder } from '../shop/shop.model.js';
import { AmbulanceRequest, AnimalShelter } from '../sos/rescue.model.js';
import { User } from '../users/user.model.js';
import { Service, Vendor } from '../vendors/vendor.model.js';
import {
  CARE_VERIFICATION_TYPES,
  CommunityCareVerificationRequest,
  CommunitySpot,
  FeedingSchedule,
  PAW_MEAL_FREQUENCIES,
  PAW_MEAL_PET_TYPES,
  PET_SHARING_SCOPES,
  PawMealItem,
  PawMealKitchen,
  PawMealRequest,
  PetSharingConsent,
  REFERRAL_URGENCIES,
  RescueReferral,
  SAFETY_CATEGORIES,
  SAFETY_SEVERITIES,
  SPOT_TYPES,
  UrgentSafetyReport,
  VendorApplication,
  WaterLog,
} from './parity.model.js';

const router = Router();

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomCode = (prefix) =>
  `${prefix}-${Array.from(crypto.randomBytes(5), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('')}`;
const PROVISIONAL_GST_DAYS = 7;
const DAY_MS = 86_400_000;

// ---- Paw Meal ----

router.get(
  '/paw-meal/kitchens',
  apiDoc({ summary: 'Browse fresh Paw Meal kitchens' }),
  optionalAuth,
  validate({
    query: {
      ...pageQuery,
      city: z.string().trim().max(80).optional(),
      petType: z.enum(PAW_MEAL_PET_TYPES).optional(),
      q: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, city, petType, q } = req.valid.query;
    const filter = {
      active: true,
      ...(city && { city: new RegExp(`^${escapeRegex(city)}$`, 'i') }),
      ...(petType && { petTypes: petType }),
      ...(q && {
        $or: [
          { name: new RegExp(escapeRegex(q), 'i') },
          { description: new RegExp(escapeRegex(q), 'i') },
          { locality: new RegExp(escapeRegex(q), 'i') },
          { tags: new RegExp(escapeRegex(q), 'i') },
        ],
      }),
    };
    res.json(await paginate(PawMealKitchen, filter, { page, limit, sort: { verified: -1, ratingAvg: -1, name: 1 } }));
  },
);

router.get(
  '/paw-meal/meals',
  apiDoc({ summary: 'Browse fresh Paw Meal dishes and recipes' }),
  optionalAuth,
  validate({
    query: {
      ...pageQuery,
      petType: z.enum(PAW_MEAL_PET_TYPES).optional(),
      kitchenId: objectId.optional(),
      ingredient: z.string().trim().max(60).optional(),
      dietPreference: z.string().trim().max(60).optional(),
      q: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, petType, kitchenId, ingredient, dietPreference, q } = req.valid.query;
    const and = [];
    if (q) {
      const pattern = new RegExp(escapeRegex(q), 'i');
      and.push({ $or: [{ name: pattern }, { description: pattern }, { ingredients: pattern }] });
    }
    if (ingredient) {
      const pattern = new RegExp(escapeRegex(ingredient), 'i');
      and.push({ ingredients: pattern });
    }
    const filter = {
      active: true,
      ...(petType && { petType }),
      ...(kitchenId && { kitchen: kitchenId }),
      ...(dietPreference && dietPreference !== 'any' && { dietPreference }),
      ...(and.length && { $and: and }),
    };
    res.json(
      await paginate(PawMealItem, filter, {
        page,
        limit,
        sort: { pricePaise: 1, name: 1 },
        populate: { path: 'kitchen', select: 'name city locality ratingAvg ratingCount verified tags' },
      }),
    );
  },
);

router.get(
  '/paw-meal/requests',
  apiDoc({ summary: 'List caller Paw Meal requests' }),
  authenticate,
  validate({ query: pageQuery }),
  async (req, res) => {
    const { page, limit } = req.valid.query;
    res.json(
      await paginate(PawMealRequest, { user: req.user._id }, {
        page,
        limit,
        populate: [
          { path: 'pet', select: 'name species breed' },
          { path: 'kitchen', select: 'name city locality' },
          { path: 'meal', select: 'name petType pricePaise portionGrams' },
        ],
      }),
    );
  },
);

router.post(
  '/paw-meal/requests',
  apiDoc({ summary: 'Create a Paw Meal request or subscription' }),
  authenticate,
  validate({
    body: {
      petId: objectId.optional(),
      kitchenId: objectId.optional(),
      mealId: objectId.optional(),
      petType: z.enum(PAW_MEAL_PET_TYPES).optional(),
      mealName: z.string().trim().min(1).max(140).optional(),
      kitchenName: z.string().trim().max(120).optional(),
      portionGrams: z.number().int().min(10).max(10000).optional(),
      frequency: z.enum(PAW_MEAL_FREQUENCIES).optional(),
      deliveryAddress: z.string().trim().max(400).optional(),
      notes: z.string().trim().max(1000).optional(),
    },
  }),
  async (req, res) => {
    const { petId, kitchenId, mealId, ...rest } = req.valid.body;
    let pet = null;
    if (petId) {
      pet = await Pet.findOne({ _id: petId, owner: req.user._id, archivedAt: null }).lean();
      if (!pet) throw notFound('Pet');
    }
    const kitchen = kitchenId ? await PawMealKitchen.findById(kitchenId).lean() : null;
    if (kitchenId && !kitchen) throw notFound('Kitchen');
    const meal = mealId ? await PawMealItem.findById(mealId).lean() : null;
    if (mealId && !meal) throw notFound('Meal');
    if (!meal && !rest.mealName) throw badRequest('Provide a mealId or mealName');

    const resolvedPetType = rest.petType ?? meal?.petType ?? (pet?.species === 'cat' ? 'cat' : 'dog');
    const doc = await PawMealRequest.create({
      ...rest,
      code: randomCode('PM'),
      user: req.user._id,
      pet: pet?._id,
      kitchen: kitchen?._id ?? meal?.kitchen,
      meal: meal?._id,
      petType: resolvedPetType,
      mealName: rest.mealName ?? meal?.name,
      kitchenName: rest.kitchenName ?? kitchen?.name,
      portionGrams: rest.portionGrams ?? meal?.portionGrams,
    });
    res.status(201).json(doc);
  },
);

// ---- Video Vet ----

router.get(
  '/video-vet',
  apiDoc({ summary: 'Discover Video Vet providers and check Pet Passport readiness' }),
  optionalAuth,
  validate({
    query: {
      ...pageQuery,
      city: z.string().trim().max(80).optional(),
      q: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, city, q } = req.valid.query;
    const [vetCategories, teleServices, pets] = await Promise.all([
      Category.find({ kind: 'vendor', active: true, $or: [{ slug: /vet|clinic/i }, { name: /vet|clinic|tele/i }] }).distinct('_id'),
      Service.find({ active: true, $or: [{ name: /video|tele|online|consult|vet/i }, { description: /video|tele|online/i }] })
        .select('vendor name description pricePaise durationMin mode species')
        .lean(),
      req.user ? Pet.find({ owner: req.user._id, archivedAt: null }).select('name species breed').lean() : [],
    ]);

    const serviceVendorIds = [...new Set(teleServices.map((s) => String(s.vendor)))];
    const filter = {
      status: 'active',
      $or: [
        ...(vetCategories.length ? [{ categories: { $in: vetCategories } }] : []),
        ...(serviceVendorIds.length ? [{ _id: { $in: serviceVendorIds } }] : []),
        { businessName: /vet|clinic|hospital/i },
        { description: /video|tele|vet/i },
      ],
      ...(city && { 'address.city': new RegExp(`^${escapeRegex(city)}$`, 'i') }),
      ...(q && { businessName: new RegExp(escapeRegex(q), 'i') }),
    };

    const result = await paginate(Vendor, filter, {
      page,
      limit,
      sort: { ratingAvg: -1, ratingCount: -1 },
      select: 'businessName description address categories ratingAvg ratingCount homeVisits',
      populate: { path: 'categories', select: 'name slug' },
    });

    const servicesByVendor = new Map();
    for (const s of teleServices) {
      const key = String(s.vendor);
      if (!servicesByVendor.has(key)) servicesByVendor.set(key, []);
      servicesByVendor.get(key).push(s);
    }

    res.json({
      ...result,
      items: result.items.map((v) => ({
        ...v,
        videoConsultEnabled: true,
        services: servicesByVendor.get(String(v._id)) ?? [],
      })),
      hasPetPassport: pets.length > 0,
      pets,
    });
  },
);

// ---- Pet Sharing Consent ----

router.get(
  '/pet-sharing',
  apiDoc({ summary: 'List scoped Pet Sharing consent history' }),
  authenticate,
  validate({
    query: {
      ...pageQuery,
      petId: objectId.optional(),
      bookingId: objectId.optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, petId, bookingId } = req.valid.query;
    const filter = {
      user: req.user._id,
      ...(petId && { pet: petId }),
      ...(bookingId && { booking: bookingId }),
    };
    res.json(
      await paginate(PetSharingConsent, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'pet', select: 'name species breed' },
          { path: 'booking', select: 'code scheduledAt status serviceSnapshot.name' },
          { path: 'vendor', select: 'businessName' },
        ],
      }),
    );
  },
);

router.post(
  '/pet-sharing',
  apiDoc({ summary: 'Record scoped Pet Sharing consent for Care brief or Clinical history' }),
  authenticate,
  validate({
    body: {
      petId: objectId,
      bookingId: objectId.optional(),
      vendorId: objectId.optional(),
      scope: z.enum(PET_SHARING_SCOPES),
      authorized: z.boolean().default(true),
      note: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { petId, bookingId, vendorId, scope, authorized, note } = req.valid.body;
    const pet = await Pet.findOne({ _id: petId, owner: req.user._id, archivedAt: null }).lean();
    if (!pet) throw notFound('Pet');

    let booking = null;
    if (bookingId) {
      booking = await Booking.findOne({ _id: bookingId, user: req.user._id });
      if (!booking) throw notFound('Booking');
      booking.sharePassport = authorized;
      await booking.save();
    }

    const consent = await PetSharingConsent.create({
      user: req.user._id,
      pet: pet._id,
      booking: booking?._id,
      vendor: vendorId ?? booking?.vendor,
      scope,
      authorized,
      authorizedAt: authorized ? new Date() : undefined,
      revokedAt: authorized ? undefined : new Date(),
      note,
    });
    res.status(201).json(consent);
  },
);

// ---- Unified My Requests ----

router.get(
  '/my-requests',
  apiDoc({ summary: 'Unified hub of Care bookings, Marketplace orders/returns, Paw Meal, and Rescue requests' }),
  authenticate,
  validate({
    query: {
      ...pageQuery,
      type: z.enum(['all', 'care', 'marketplace', 'paw_meal', 'rescue']).default('all'),
      status: z.string().trim().max(40).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, type, status } = req.valid.query;
    const [bookings, orders, returns, pawMeals, ambulances] = await Promise.all([
      Booking.find({ user: req.user._id }).populate('vendor', 'businessName').populate('pet', 'name species').sort({ createdAt: -1 }).limit(100).lean(),
      ShopOrder.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100).lean(),
      ReturnRequest.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100).lean(),
      PawMealRequest.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100).lean(),
      AmbulanceRequest.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100).lean(),
    ]);

    const combined = [
      ...bookings.map((b) => ({
        _id: b._id,
        kind: 'care',
        code: b.code,
        title: b.serviceSnapshot?.name ?? 'Care appointment',
        subtitle: b.vendor?.businessName ?? null,
        petName: b.pet?.name ?? null,
        status: b.status,
        amountPaise: b.serviceSnapshot?.pricePaise ?? 0,
        at: b.scheduledAt ?? b.createdAt,
        createdAt: b.createdAt,
      })),
      ...orders.map((o) => ({
        _id: o._id,
        kind: 'marketplace',
        subkind: 'order',
        code: o.code,
        title: o.items?.[0]?.name ? `${o.items[0].name}${o.items.length > 1 ? ` + ${o.items.length - 1} more` : ''}` : 'Marketplace order',
        subtitle: `${o.items?.length ?? 0} item(s)`,
        status: o.status,
        amountPaise: o.pricing?.totalPaise ?? 0,
        at: o.createdAt,
        createdAt: o.createdAt,
      })),
      ...returns.map((r) => ({
        _id: r._id,
        kind: 'marketplace',
        subkind: 'return',
        code: r.code,
        title: `Return ${r.orderCode ?? ''}`.trim(),
        subtitle: r.reason,
        status: r.status,
        amountPaise: r.refund?.amountPaise ?? 0,
        at: r.createdAt,
        createdAt: r.createdAt,
      })),
      ...pawMeals.map((m) => ({
        _id: m._id,
        kind: 'paw_meal',
        code: m.code,
        title: m.mealName ?? 'Paw Meal Request',
        subtitle: m.kitchenName ?? m.frequency,
        status: m.status,
        amountPaise: 0,
        at: m.createdAt,
        createdAt: m.createdAt,
      })),
      ...ambulances.map((a) => ({
        _id: a._id,
        kind: 'rescue',
        code: a.code,
        title: a.emergencyType,
        subtitle: a.pickupAddress,
        status: a.status,
        amountPaise: 0,
        at: a.createdAt,
        createdAt: a.createdAt,
      })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at));

    const terminal = new Set(['completed', 'delivered', 'cancelled', 'rejected', 'no_show', 'refunded']);
    const kpis = {
      total: combined.length,
      careAppointments: bookings.length,
      marketplaceRequests: orders.length + returns.length,
      pawMealRequests: pawMeals.length,
      rescueRequests: ambulances.length,
      active: combined.filter((i) => !terminal.has(i.status)).length,
    };

    const filtered = combined.filter((item) => (type === 'all' || item.kind === type) && (!status || item.status === status));
    const total = filtered.length;
    const items = filtered.slice((page - 1) * limit, page * limit);
    res.json({ items, page, limit, total, pages: Math.ceil(total / limit), kpis });
  },
);

// ---- Gully Guardian (Community Dogs Parity) ----

router.get('/community-dogs/guardian-summary', apiDoc({ summary: 'Gully Guardian 5 KPIs and category counts' }), authenticate, async (req, res) => {
  const [dogsCount, myDogsCount, spotsCount, schedulesCount, waterLogsCount, careLogsCount, feedingLogsCount, medicalLogsCount, sightingsCount, caregiversCount, pendingVerifications] =
    await Promise.all([
      CommunityDog.countDocuments({ status: 'visible' }),
      CommunityDog.countDocuments({ caregivers: req.user._id }),
      CommunitySpot.countDocuments({ active: true }),
      FeedingSchedule.countDocuments({ active: true }),
      WaterLog.countDocuments({}),
      CareLog.countDocuments({}),
      CareLog.countDocuments({ type: { $in: LOG_CATEGORIES.feeding } }),
      CareLog.countDocuments({ type: { $in: LOG_CATEGORIES.medical } }),
      CareLog.countDocuments({ type: { $in: LOG_CATEGORIES.sightings } }),
      User.countDocuments({ roles: 'caregiver', status: 'active' }),
      CommunityCareVerificationRequest.countDocuments({ status: 'pending' }),
    ]);

  res.json({
    kpis: {
      dogs: dogsCount,
      spots: spotsCount,
      schedules: schedulesCount,
      feedings: feedingLogsCount + waterLogsCount,
      caregivers: caregiversCount,
    },
    counts: {
      myDogs: myDogsCount,
      medical: medicalLogsCount,
      sightings: sightingsCount,
      waterLogs: waterLogsCount,
      careLogs: careLogsCount,
      pendingVerifications,
    },
  });
});

router.get(
  '/community-dogs/spots',
  apiDoc({ summary: 'List Gully Guardian feeding/water/shelter spots' }),
  authenticate,
  validate({
    query: {
      ...pageQuery,
      dogId: objectId.optional(),
      area: z.string().trim().max(160).optional(),
      spotType: z.enum(SPOT_TYPES).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, dogId, area, spotType } = req.valid.query;
    const filter = {
      active: true,
      ...(dogId && { dog: dogId }),
      ...(area && { area: new RegExp(escapeRegex(area), 'i') }),
      ...(spotType && { spotType }),
    };
    res.json(
      await paginate(CommunitySpot, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'dog', select: 'name identifier area' },
          { path: 'createdBy', select: 'name' },
        ],
      }),
    );
  },
);

router.post(
  '/community-dogs/spots',
  apiDoc({ summary: 'Create a Gully Guardian feeding/water/shelter spot' }),
  authenticate,
  validate({
    body: {
      dogId: objectId.optional(),
      name: z.string().trim().min(2).max(120),
      area: z.string().trim().min(2).max(160),
      city: z.string().trim().max(80).optional(),
      landmarks: z.string().trim().max(500).optional(),
      location: point.optional(),
      spotType: z.enum(SPOT_TYPES).optional(),
      notes: z.string().trim().max(1000).optional(),
    },
  }),
  async (req, res) => {
    const { dogId, ...body } = req.valid.body;
    if (dogId && !(await CommunityDog.exists({ _id: dogId }))) throw notFound('Community dog');
    const spot = await CommunitySpot.create({ ...body, dog: dogId, createdBy: req.user._id });
    res.status(201).json(spot);
  },
);

router.get(
  '/community-dogs/schedules',
  apiDoc({ summary: 'List Gully Guardian feeding schedules' }),
  authenticate,
  validate({ query: { ...pageQuery, dogId: objectId.optional(), spotId: objectId.optional() } }),
  async (req, res) => {
    const { page, limit, dogId, spotId } = req.valid.query;
    const filter = {
      active: true,
      ...(dogId && { dog: dogId }),
      ...(spotId && { spot: spotId }),
    };
    res.json(
      await paginate(FeedingSchedule, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'dog', select: 'name identifier area' },
          { path: 'spot', select: 'name area' },
          { path: 'createdBy', select: 'name' },
        ],
      }),
    );
  },
);

router.post(
  '/community-dogs/schedules',
  apiDoc({ summary: 'Create a Gully Guardian feeding schedule' }),
  authenticate,
  validate({
    body: {
      dogId: objectId.optional(),
      spotId: objectId.optional(),
      title: z.string().trim().min(2).max(160),
      area: z.string().trim().max(160).optional(),
      timeSlot: z.string().trim().min(1).max(60),
      days: z.array(z.string().trim().max(20)).max(7).optional(),
      mealType: z.string().trim().max(120).optional(),
      notes: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { dogId, spotId, ...body } = req.valid.body;
    if (dogId && !(await CommunityDog.exists({ _id: dogId }))) throw notFound('Community dog');
    if (spotId && !(await CommunitySpot.exists({ _id: spotId }))) throw notFound('Spot');
    const schedule = await FeedingSchedule.create({ ...body, dog: dogId, spot: spotId, assignedTo: req.user._id, createdBy: req.user._id });
    res.status(201).json(schedule);
  },
);

router.get(
  '/community-dogs/water-logs',
  apiDoc({ summary: 'List community dog water care logs' }),
  authenticate,
  validate({ query: { ...pageQuery, dogId: objectId.optional(), spotId: objectId.optional() } }),
  async (req, res) => {
    const { page, limit, dogId, spotId } = req.valid.query;
    const filter = { ...(dogId && { dog: dogId }), ...(spotId && { spot: spotId }) };
    res.json(
      await paginate(WaterLog, filter, {
        page,
        limit,
        sort: { at: -1, createdAt: -1 },
        populate: [
          { path: 'dog', select: 'name identifier area' },
          { path: 'spot', select: 'name area' },
          { path: 'loggedBy', select: 'name' },
        ],
      }),
    );
  },
);

router.post(
  '/community-dogs/water-logs',
  apiDoc({ summary: 'Log community dog water station refill or bowl cleaning' }),
  authenticate,
  validate({
    body: {
      dogId: objectId.optional(),
      spotId: objectId.optional(),
      area: z.string().trim().max(160).optional(),
      amountMl: z.number().min(0).max(100_000).optional(),
      bowlCleaned: z.boolean().optional(),
      note: z.string().trim().max(500).optional(),
      at: z.coerce.date().optional(),
    },
  }),
  async (req, res) => {
    const { dogId, spotId, ...body } = req.valid.body;
    if (dogId && !(await CommunityDog.exists({ _id: dogId }))) throw notFound('Community dog');
    if (spotId && !(await CommunitySpot.exists({ _id: spotId }))) throw notFound('Spot');
    const log = await WaterLog.create({ ...body, dog: dogId, spot: spotId, loggedBy: req.user._id });
    if (dogId) await CommunityDog.updateOne({ _id: dogId }, { lastLogAt: log.at });
    res.status(201).json(log);
  },
);

router.post(
  '/community-dogs/verify-request',
  apiDoc({ summary: 'Submit private community care verification request' }),
  authenticate,
  validate({
    body: {
      dogId: objectId,
      careType: z.enum(CARE_VERIFICATION_TYPES).optional(),
      summary: z.string().trim().min(3).max(1000),
      authority: z.string().trim().max(160).optional(),
      reference: z.string().trim().max(120).optional(),
      evidenceUrls: z.array(z.string().trim().max(500)).max(10).optional(),
    },
  }),
  async (req, res) => {
    const { dogId, ...body } = req.valid.body;
    if (!(await CommunityDog.exists({ _id: dogId }))) throw notFound('Community dog');
    const doc = await CommunityCareVerificationRequest.create({ ...body, dog: dogId, submittedBy: req.user._id });
    res.status(201).json(doc);
  },
);

router.get(
  '/community-dogs/care-timeline',
  apiDoc({ summary: 'Unified cross-dog care timeline (All, Feeding, Watering, Medical, Sightings, Other)' }),
  authenticate,
  validate({
    query: {
      ...pageQuery,
      category: z.enum(['all', 'feeding', 'watering', 'medical', 'sightings', 'other']).default('all'),
      dogId: objectId.optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, category, dogId } = req.valid.query;
    const baseDog = dogId ? { dog: dogId } : {};

    let careFilter = null;
    if (category === 'all') careFilter = { ...baseDog };
    else if (category === 'watering') careFilter = { ...baseDog, type: 'water' };
    else if (LOG_CATEGORIES[category]) careFilter = { ...baseDog, type: { $in: LOG_CATEGORIES[category] } };

    const includeWaterLogs = ['all', 'feeding', 'watering'].includes(category);
    const [careLogs, waterLogs] = await Promise.all([
      careFilter
        ? CareLog.find(careFilter).sort({ at: -1 }).limit(200).populate('dog', 'name identifier area').populate('by', 'name avatarUrl').lean()
        : [],
      includeWaterLogs
        ? WaterLog.find(baseDog).sort({ at: -1 }).limit(200).populate('dog', 'name identifier area').populate('spot', 'name area').populate('loggedBy', 'name avatarUrl').lean()
        : [],
    ]);

    const itemsAll = [
      ...careLogs.map((l) => ({
        _id: l._id,
        kind: 'care_log',
        type: l.type,
        category: l.type === 'water' ? 'watering' : Object.entries(LOG_CATEGORIES).find(([, types]) => types.includes(l.type))?.[0] ?? 'other',
        dog: l.dog ?? null,
        by: l.by ?? null,
        note: l.note ?? null,
        at: l.at,
      })),
      ...waterLogs.map((w) => ({
        _id: w._id,
        kind: 'water_log',
        type: 'water',
        category: 'watering',
        dog: w.dog ?? null,
        spot: w.spot ?? null,
        area: w.area ?? w.spot?.area ?? null,
        by: w.loggedBy ?? null,
        amountMl: w.amountMl,
        bowlCleaned: w.bowlCleaned,
        note: w.note ?? null,
        at: w.at,
      })),
    ].sort((a, b) => new Date(b.at) - new Date(a.at));

    const total = itemsAll.length;
    const items = itemsAll.slice((page - 1) * limit, page * limit);
    res.json({ items, page, limit, total, pages: Math.ceil(total / limit) });
  },
);

// ---- Animal Welfare Mode & Rescue Referrals ----

router.get('/welfare/home', apiDoc({ summary: 'Animal Welfare-only Mode home summary' }), optionalAuth, async (req, res) => {
  const [shelters, openAmbulanceRequests, openAdoptionListings, communityDogsCount, referralsCount, myReferralsCount, recentReferrals] = await Promise.all([
    AnimalShelter.find({ active: true }).sort({ verified: -1, availableBeds: -1, name: 1 }).lean(),
    AmbulanceRequest.countDocuments({ status: { $in: ['requested', 'dispatched', 'en_route', 'picked_up'] } }),
    AdoptionListing.countDocuments({ status: 'open' }),
    CommunityDog.countDocuments({ status: 'visible' }),
    RescueReferral.countDocuments({}),
    req.user ? RescueReferral.countDocuments({ reporter: req.user._id }) : 0,
    req.user ? RescueReferral.find({ reporter: req.user._id }).sort({ createdAt: -1 }).limit(5).populate('shelter', 'name city locality').lean() : [],
  ]);

  res.json({
    stats: {
      activeShelters: shelters.length,
      availableBeds: shelters.reduce((sum, s) => sum + (s.availableBeds ?? 0), 0),
      openAmbulanceRequests,
      openAdoptionListings,
      communityDogsCount,
      referralsCount,
      myReferralsCount,
    },
    featuredShelters: shelters.slice(0, 5),
    recentReferrals,
  });
});

router.get(
  '/rescue/referrals',
  apiDoc({ summary: 'List caller rescue & shelter referrals' }),
  authenticate,
  validate({ query: { ...pageQuery, status: z.enum(['submitted', 'accepted', 'admitted', 'closed']).optional() } }),
  async (req, res) => {
    const { page, limit, status } = req.valid.query;
    const filter = { reporter: req.user._id, ...(status && { status }) };
    res.json(
      await paginate(RescueReferral, filter, {
        page,
        limit,
        populate: { path: 'shelter', select: 'name city locality phone' },
      }),
    );
  },
);

router.post(
  '/rescue/referrals',
  apiDoc({ summary: 'Submit a rescue or shelter referral' }),
  authenticate,
  validate({
    body: {
      shelterId: objectId.optional(),
      animalName: z.string().trim().max(80).optional(),
      species: z.enum(['dog', 'cat', 'bird', 'rabbit', 'other']).optional(),
      condition: z.string().trim().min(2).max(500),
      urgency: z.enum(REFERRAL_URGENCIES).optional(),
      city: z.string().trim().max(80).optional(),
      locality: z.string().trim().max(120).optional(),
      location: point.optional(),
      contactPhone: z.string().trim().max(20).optional(),
      notes: z.string().trim().max(1500).optional(),
    },
  }),
  async (req, res) => {
    const { shelterId, ...body } = req.valid.body;
    if (shelterId && !(await AnimalShelter.exists({ _id: shelterId, active: true }))) throw notFound('Animal shelter');
    const doc = await RescueReferral.create({
      ...body,
      code: randomCode('REF'),
      reporter: req.user._id,
      shelter: shelterId,
      contactPhone: body.contactPhone ?? req.user.phone,
    });
    res.status(201).json(doc);
  },
);

// ---- Urgent Care & Safety ----

router.get('/safety/urgent', apiDoc({ summary: 'List caller urgent safety reports' }), authenticate, validate({ query: pageQuery }), async (req, res) => {
  const { page, limit } = req.valid.query;
  res.json(await paginate(UrgentSafetyReport, { reporter: req.user._id }, { page, limit }));
});

router.post(
  '/safety/urgent',
  apiDoc({ summary: 'Submit an urgent care or safety report' }),
  authenticate,
  validate({
    body: {
      category: z.enum(SAFETY_CATEGORIES).optional(),
      severity: z.enum(SAFETY_SEVERITIES).optional(),
      title: z.string().trim().max(160).optional(),
      description: z.string().trim().min(3).max(2000),
      city: z.string().trim().max(80).optional(),
      locality: z.string().trim().max(160).optional(),
      location: point.optional(),
      contactPhone: z.string().trim().max(20).optional(),
      targetType: z.string().trim().max(40).optional(),
      targetId: objectId.optional(),
    },
  }),
  async (req, res) => {
    const report = await UrgentSafetyReport.create({
      ...req.valid.body,
      code: randomCode('SAF'),
      reporter: req.user._id,
      contactPhone: req.valid.body.contactPhone ?? req.user.phone,
    });
    res.status(201).json(report);
  },
);

// ---- In-app Vendor Application with 7-day provisionalGst ----

router.get('/vendors/application', apiDoc({ summary: 'Get the caller in-app vendor application' }), authenticate, async (req, res) => {
  const [application, vendor] = await Promise.all([
    VendorApplication.findOne({ user: req.user._id }).sort({ createdAt: -1 }).lean(),
    Vendor.findOne({ owner: req.user._id }).select('businessName status kyc.status seller.status').lean(),
  ]);
  res.json({ application: application ?? null, vendor: vendor ?? null });
});

router.post(
  '/vendors/application',
  apiDoc({ summary: 'Create or update an in-app vendor partner application (supports 7-day provisionalGst)' }),
  authenticate,
  validate({
    body: {
      businessName: z.string().trim().min(2).max(120),
      ownerName: z.string().trim().max(120).optional(),
      phone: z.string().trim().max(20).optional(),
      email: z.string().trim().email().max(120).optional(),
      city: z.string().trim().min(2).max(80),
      locality: z.string().trim().max(120).optional(),
      address: z.string().trim().max(300).optional(),
      categories: z.array(z.string().trim().max(60)).max(15).optional(),
      servicesSummary: z.string().trim().max(1000).optional(),
      catalogCountEstimate: z.number().int().min(0).max(100_000).optional(),
      gstin: z.string().trim().max(20).optional(),
      pan: z.string().trim().max(20).optional(),
      provisionalGst: z.boolean().optional(),
      documentUrls: z.array(z.string().trim().max(500)).max(10).optional(),
      step: z.number().int().min(1).max(4).optional(),
      submit: z.boolean().optional(),
    },
  }),
  async (req, res) => {
    const { submit = true, provisionalGst = false, gstin, ...body } = req.valid.body;
    if (submit && !gstin && !provisionalGst) {
      throw badRequest('Provide a GSTIN or enable the 7-day provisional GST flag');
    }
    const now = new Date();
    const provisionalGstExpiresAt = provisionalGst ? new Date(now.getTime() + PROVISIONAL_GST_DAYS * DAY_MS) : undefined;
    const existing = await VendorApplication.findOne({ user: req.user._id, status: { $in: ['draft', 'submitted', 'rejected'] } }).sort({ createdAt: -1 });
    const payload = {
      ...body,
      gstin,
      provisionalGst,
      ...(provisionalGstExpiresAt ? { provisionalGstExpiresAt } : { provisionalGstExpiresAt: undefined }),
      status: submit ? 'submitted' : 'draft',
      ...(submit && { submittedAt: now }),
    };

    if (existing) {
      existing.set(payload);
      await existing.save();
      return res.status(200).json(existing);
    }

    const created = await VendorApplication.create({ ...payload, user: req.user._id });
    res.status(201).json(created);
  },
);

export default router;
