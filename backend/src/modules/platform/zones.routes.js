import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../common/auth.js';
import { badRequest, notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { PERMISSIONS } from '../../common/roles.js';
import { escapeRegex, objectId, pageQuery, partialShape, point, queryBool, validate } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { audit } from '../audit/audit.model.js';
import { Vendor } from '../vendors/vendor.model.js';
import { City } from './platform.model.js';
import { distanceKm } from './platform.service.js';
import { DISCOVERY_SORTS, DiscoveryRule, ZONE_KINDS, ZONE_SERVICES, ZONE_VERTICAL_SERVICES, Zone } from './zones.model.js';

export const adminZonesRouter = Router();
export const publicZonesRouter = Router();

const configure = requirePermission(PERMISSIONS.PLATFORM_CONFIGURE);

const DEFAULT_DISCOVERY_RULE = {
  key: 'default',
  defaultRadiusKm: 15,
  maxRadiusKm: 50,
  boostVerifiedVendors: true,
  hideOutOfStockProducts: false,
  minVendorRating: 0,
  sortDefault: 'distance',
  cityOverrides: [],
};

const citySlugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/, 'Use lowercase letters, digits and hyphens');
const polygonSchema = z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(3).max(500);

const zoneBody = {
  city: objectId.optional(),
  citySlug: citySlugSchema.optional(),
  name: z.string().trim().min(2).max(100),
  kind: z.enum(ZONE_KINDS),
  center: point.optional(),
  radiusKm: z.number().min(1).max(100).optional(),
  polygon: polygonSchema.optional(),
  services: z.array(z.enum(ZONE_SERVICES)).max(ZONE_SERVICES.length).optional(),
  surgeMultiplier: z.number().min(0.5).max(5).optional(),
  active: z.boolean().optional(),
  priority: z.number().int().optional(),
};

function assertValidZoneShape({ kind, center, radiusKm, polygon }) {
  if (kind === 'radius' && (!center || radiusKm == null)) {
    throw badRequest('Radius zones require center and radiusKm');
  }
  if (kind === 'polygon' && (!Array.isArray(polygon) || polygon.length < 3)) {
    throw badRequest('Polygon zones require at least 3 points');
  }
}

async function resolveCitySlug(cityId, citySlug) {
  if (!cityId) return citySlug;
  const cityDoc = await City.findById(cityId).select('slug').lean();
  if (!cityDoc) throw badRequest('Unknown city');
  return citySlug ?? cityDoc.slug;
}

function pointInPolygon(lng, lat, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function zoneCoversPoint(zone, { lat, lng }) {
  if (zone.kind === 'radius') {
    const coords = zone.center?.coordinates;
    if (!Array.isArray(coords) || coords.length !== 2 || zone.radiusKm == null) return { matched: false, distanceKm: null };
    const dist = Math.round(distanceKm(coords, [lng, lat]) * 100) / 100;
    return { matched: dist <= zone.radiusKm, distanceKm: dist };
  }
  if (zone.kind === 'polygon') {
    return { matched: pointInPolygon(lng, lat, zone.polygon), distanceKm: null };
  }
  return { matched: false, distanceKm: null };
}

// ---- Admin Zones CRUD ----

adminZonesRouter.get(
  '/zones',
  configure,
  apiDoc({ summary: 'List geo zones' }),
  validate({
    query: {
      ...pageQuery,
      citySlug: citySlugSchema.optional(),
      kind: z.enum(ZONE_KINDS).optional(),
      service: z.enum(ZONE_SERVICES).optional(),
      active: queryBool.optional(),
      q: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, citySlug, kind, service, active, q } = req.valid.query;
    const filter = {
      ...(citySlug && { citySlug }),
      ...(kind && { kind }),
      ...(service && { services: service }),
      ...(active !== undefined && { active }),
      ...(q && { name: { $regex: escapeRegex(q), $options: 'i' } }),
    };
    res.json(
      await paginate(Zone, filter, {
        page,
        limit,
        sort: { priority: -1, createdAt: -1 },
        populate: [
          { path: 'city', select: 'name slug' },
          { path: 'assignedVendors', select: 'businessName status address.city' },
        ],
      }),
    );
  },
);

adminZonesRouter.post(
  '/zones',
  configure,
  apiDoc({ summary: 'Create a geo zone' }),
  validate({ body: zoneBody }),
  async (req, res) => {
    const body = req.valid.body;
    assertValidZoneShape(body);
    const citySlug = await resolveCitySlug(body.city, body.citySlug);
    const zone = await Zone.create({ ...body, ...(citySlug && { citySlug }) });
    await audit(req, 'zone.create', { type: 'zone', id: zone._id }, { meta: { name: zone.name, kind: zone.kind, citySlug: zone.citySlug } });
    res.status(201).json(zone);
  },
);

adminZonesRouter.patch(
  '/zones/:id',
  configure,
  apiDoc({ summary: 'Update a geo zone' }),
  validate({ body: partialShape(zoneBody) }),
  async (req, res) => {
    const zone = await Zone.findById(req.valid.params.id);
    if (!zone) throw notFound('Zone');
    const body = req.valid.body;
    const citySlug = body.city ? await resolveCitySlug(body.city, body.citySlug) : body.citySlug;
    zone.set({ ...body, ...(citySlug !== undefined && { citySlug }) });
    assertValidZoneShape({
      kind: zone.kind,
      center: zone.center,
      radiusKm: zone.radiusKm,
      polygon: zone.polygon,
    });
    await zone.save();
    await audit(req, 'zone.update', { type: 'zone', id: zone._id }, { meta: body });
    res.json(zone);
  },
);

adminZonesRouter.delete(
  '/zones/:id',
  configure,
  apiDoc({ summary: 'Delete a geo zone' }),
  validate(),
  async (req, res) => {
    const zone = await Zone.findByIdAndDelete(req.valid.params.id);
    if (!zone) throw notFound('Zone');
    await audit(req, 'zone.delete', { type: 'zone', id: zone._id }, { meta: { name: zone.name } });
    res.status(204).end();
  },
);

adminZonesRouter.post(
  '/zones/test-coverage',
  configure,
  apiDoc({ summary: 'Test whether a coordinate falls inside configured radius/polygon zones' }),
  validate({
    body: {
      lat: z.coerce.number().min(-90).max(90),
      lng: z.coerce.number().min(-180).max(180),
      service: z.enum(ZONE_SERVICES).optional(),
      citySlug: citySlugSchema.optional(),
      includeInactive: z.boolean().optional(),
    },
  }),
  async (req, res) => {
    const { lat, lng, service, citySlug, includeInactive } = req.valid.body;
    const filter = {
      ...(includeInactive ? {} : { active: true }),
      ...(citySlug && { citySlug }),
    };
    const candidates = await Zone.find(filter).sort({ priority: -1, createdAt: -1 }).lean();
    const matchedAll = [];
    for (const zDoc of candidates) {
      const hit = zoneCoversPoint(zDoc, { lat, lng });
      if (!hit.matched) continue;
      matchedAll.push({
        _id: zDoc._id,
        name: zDoc.name,
        citySlug: zDoc.citySlug ?? null,
        kind: zDoc.kind,
        priority: zDoc.priority ?? 0,
        surgeMultiplier: zDoc.surgeMultiplier ?? 1,
        services: zDoc.services ?? [],
        active: Boolean(zDoc.active),
        distanceKm: hit.distanceKm,
      });
    }

    const byService = {};
    for (const s of [...ZONE_VERTICAL_SERVICES, ...ZONE_SERVICES]) {
      const hit = matchedAll.find((zDoc) => zDoc.services.includes(s));
      byService[s] = {
        covered: Boolean(hit),
        zoneId: hit?._id ?? null,
        zoneName: hit?.name ?? null,
        surgeMultiplier: hit?.surgeMultiplier ?? 1,
        priority: hit?.priority ?? null,
      };
    }

    const zones = service ? matchedAll.filter((zDoc) => zDoc.services.includes(service)) : matchedAll;
    const winner = zones[0] ?? null;

    res.json({
      point: { lat, lng },
      service: service ?? null,
      covered: zones.length > 0,
      zones,
      winner,
      byService,
    });
  },
);

// ---- Zone Vendor Assignments ----

adminZonesRouter.get(
  '/zone-assignments',
  configure,
  apiDoc({ summary: 'List zone vendor assignments' }),
  validate({
    query: {
      ...pageQuery,
      citySlug: citySlugSchema.optional(),
      vendorId: objectId.optional(),
      active: queryBool.optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, citySlug, vendorId, active } = req.valid.query;
    const filter = {
      ...(citySlug && { citySlug }),
      ...(vendorId && { assignedVendors: vendorId }),
      ...(active !== undefined && { active }),
    };
    res.json(
      await paginate(Zone, filter, {
        page,
        limit,
        sort: { priority: -1, createdAt: -1 },
        populate: [
          { path: 'city', select: 'name slug' },
          { path: 'assignedVendors', select: 'businessName status address.city categories' },
        ],
      }),
    );
  },
);

adminZonesRouter.put(
  '/zones/:id/vendors',
  configure,
  apiDoc({ summary: 'Assign vendors to a geo zone' }),
  validate({ body: { vendorIds: z.array(objectId).max(500) } }),
  async (req, res) => {
    const zone = await Zone.findById(req.valid.params.id);
    if (!zone) throw notFound('Zone');
    const uniqueIds = [...new Set(req.valid.body.vendorIds)];
    if (uniqueIds.length) {
      const found = await Vendor.find({ _id: { $in: uniqueIds } }).select('_id').lean();
      if (found.length !== uniqueIds.length) throw badRequest('One or more vendors were not found');
    }
    zone.assignedVendors = uniqueIds;
    await zone.save();
    await audit(req, 'zone.assign_vendors', { type: 'zone', id: zone._id }, { meta: { vendorIds: uniqueIds } });
    res.json(zone);
  },
);

// ---- Discovery Rules ----

const discoveryRuleBody = {
  defaultRadiusKm: z.number().min(1).max(200).optional(),
  maxRadiusKm: z.number().min(1).max(300).optional(),
  boostVerifiedVendors: z.boolean().optional(),
  hideOutOfStockProducts: z.boolean().optional(),
  minVendorRating: z.number().min(0).max(5).optional(),
  sortDefault: z.enum(DISCOVERY_SORTS).optional(),
  cityOverrides: z
    .array(
      z.object({
        citySlug: citySlugSchema,
        radiusKm: z.number().min(1).max(200).optional(),
        maxRadiusKm: z.number().min(1).max(300).optional(),
      }),
    )
    .max(200)
    .optional(),
};

adminZonesRouter.get(
  '/discovery-rules',
  configure,
  apiDoc({ summary: 'Get tenant discovery rules' }),
  async (_req, res) => {
    const rule = await DiscoveryRule.findOne({ key: 'default' }).lean();
    res.json(rule ?? DEFAULT_DISCOVERY_RULE);
  },
);

adminZonesRouter.put(
  '/discovery-rules',
  configure,
  apiDoc({ summary: 'Upsert tenant discovery rules' }),
  validate({ body: discoveryRuleBody }),
  async (req, res) => {
    const rule = (await DiscoveryRule.findOne({ key: 'default' })) ?? new DiscoveryRule({ key: 'default' });
    rule.set(req.valid.body);
    if (rule.defaultRadiusKm > rule.maxRadiusKm) {
      throw badRequest('defaultRadiusKm cannot exceed maxRadiusKm');
    }
    for (const ov of rule.cityOverrides ?? []) {
      if (ov.radiusKm != null && ov.maxRadiusKm != null && ov.radiusKm > ov.maxRadiusKm) {
        throw badRequest(`City override ${ov.citySlug}: radiusKm cannot exceed maxRadiusKm`);
      }
    }
    await rule.save();
    await audit(req, 'discovery_rules.update', { type: 'discovery_rule', id: rule._id }, { meta: req.valid.body });
    res.json(rule);
  },
);

// ---- Public Zones & Discovery Rules ----

publicZonesRouter.get(
  '/zones',
  apiDoc({ summary: 'List active geo zones' }),
  validate({
    query: {
      citySlug: citySlugSchema.optional(),
      service: z.enum(ZONE_SERVICES).optional(),
    },
  }),
  async (req, res) => {
    const { citySlug, service } = req.valid.query;
    const items = await Zone.find({
      active: true,
      ...(citySlug && { citySlug }),
      ...(service && { services: service }),
    })
      .sort({ priority: -1, name: 1 })
      .select('-assignedVendors')
      .lean();
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ items });
  },
);

publicZonesRouter.get(
  '/discovery-rules',
  apiDoc({ summary: 'Read tenant discovery rules' }),
  async (_req, res) => {
    const rule = await DiscoveryRule.findOne({ key: 'default' }).lean();
    res.set('Cache-Control', 'public, max-age=60');
    res.json(rule ?? DEFAULT_DISCOVERY_RULE);
  },
);
