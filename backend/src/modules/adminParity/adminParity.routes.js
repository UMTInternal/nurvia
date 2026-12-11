import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../common/auth.js';
import { notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { PERMISSIONS, ROLES } from '../../common/roles.js';
import { escapeRegex, objectId, pageQuery } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { audit } from '../audit/audit.model.js';
import { Booking } from '../bookings/booking.model.js';
import { DeliveryLog } from '../notifications/delivery-log.model.js';
import { Announcement, Notification } from '../notifications/notification.model.js';
import { HealthRecord, Pet, REMINDER_KINDS, Reminder } from '../pets/pet.model.js';
import { Report } from '../reports/report.model.js';
import { Review } from '../reviews/review.model.js';
import { ProductReview, ReturnRequest } from '../shop/aftercare.model.js';
import { Product, ShopOrder } from '../shop/shop.model.js';
import { AmbulanceRequest, AnimalShelter } from '../sos/rescue.model.js';
import { CustomerFeedback, SupportTicket } from '../support/support.model.js';
import { Tenant } from '../tenants/tenant.model.js';
import { User } from '../users/user.model.js';
import { Service, Vendor } from '../vendors/vendor.model.js';
import { AdminParityItem, AdminParitySetting } from './adminParity.model.js';

const router = Router();
const P = PERMISSIONS;

/**
 * Validates known fields with Zod while allowing extra UI form properties through
 * via `.passthrough()`, preserving `schemas` metadata for OpenAPI generation.
 */
function validateFlex({ body, query, params } = {}) {
  const middleware = (req, _res, next) => {
    req.valid = {
      body: body ? z.object(body).passthrough().parse(req.body ?? {}) : undefined,
      query: query ? z.object(query).passthrough().parse(req.query) : undefined,
      params: params ? z.object(params).passthrough().parse(req.params) : req.params,
    };
    next();
  };
  return Object.assign(middleware, { schemas: { body, query, params } });
}

function presentItem(doc) {
  if (!doc) return doc;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const extra = plain.payload && typeof plain.payload === 'object' ? plain.payload : {};
  return {
    ...extra,
    ...plain,
    _id: plain._id,
    kind: plain.kind,
    status: plain.status,
    title: plain.title,
  };
}

const DEFAULT_SETTINGS = {
  'business-rules': {
    freeCancellationHours: 6,
    maxCartItemQty: 10,
    maxBookingAdvanceDays: 45,
    autoConfirmBookings: false,
    provisionalGstGraceDays: 7,
    supportEmail: 'support@nurviapetcare.com',
    supportPhone: '+91-80-4000-1234',
    modules: {
      booking: 'live',
      marketplace: 'live',
      pawMeal: 'live',
      videoVet: 'live',
      gullyGuardian: 'live',
      animalWelfare: 'live',
    },
  },
  'landing-content': {
    heroTitle: 'Care, remembered — every pet, every neighbourhood',
    heroSubtitle: 'Trusted vets, groomers, fresh meals, and community dog care in one place.',
    announcementTicker: 'Monsoon vaccination & deworming camps open across Bengaluru, Mumbai & Pune.',
    socialLinks: {
      instagram: 'https://instagram.com/nurviapetcare',
      youtube: 'https://youtube.com/@nurviapetcare',
      whatsapp: 'https://wa.me/918040001234',
    },
    featuredPillars: ['LEARN', 'CONNECT', 'NOURISH'],
  },
  'whatsapp-settings': {
    enabled: true,
    businessNumber: '+918040001234',
    provider: 'meta_cloud',
    customerSupportEnabled: true,
    vendorSupportEnabled: true,
    bookingAlertsEnabled: true,
    orderAlertsEnabled: true,
    defaultLanguage: 'en',
  },
  'emergency-help': {
    emergencyPhone: '+91-80-4000-9911',
    helplineNumber: '+91-80-4000-9911',
    ambulanceHotline: '1962',
    escalationSlaMinutes: 10,
    autoNotifyOpsOnSos: true,
    escalationNote: 'Escalate active rider emergencies to city dispatch immediately.',
    incidents: [],
    guidelines: [
      'Move injured animal away from active traffic if safe.',
      'Share live GPS pin and landmark in the emergency ticket.',
      'Keep dispatcher on line until ambulance unit is assigned.',
    ],
  },
  'delivery-instructions': {
    defaultInstruction: 'Leave at security gate with photo confirmation',
    leaveAtDoorAllowed: true,
    requireOtpHighValue: true,
    highValueThresholdPaise: 250000,
    requireOtpOnHighValuePaise: 250000,
    maxWaitMinutesAtDoor: 10,
    coldChainRequiredCategories: ['vaccines', 'fresh-meals', 'prescriptions'],
    petSafetyChecklist: [
      'Verify gate latch before entering yard',
      'Ring bell once — sleeping pet indoors',
      'Keep insulated cold-chain pouch upright',
    ],
    presets: [
      'Leave at security gate with photo confirmation',
      'Ring bell once — sleeping pet indoors',
      'Keep insulated cold-chain pouch upright',
    ],
  },
};

const SCOPE_REGISTER_CATALOG = [
  { code: 'ADM-ZONE-01', domain: 'Master', feature: 'Cities, Zones & Coverage Tester', endpoint: '/api/v1/admin/zones/test-coverage', status: 'ready' },
  { code: 'ADM-RULE-01', domain: 'Master', feature: 'Module Business Rules & Landing Content', endpoint: '/api/v1/admin/parity/business-rules', status: 'ready' },
  { code: 'ADM-SOW-01', domain: 'Master', feature: 'Scope Register & API Coverage Matrix', endpoint: '/api/v1/admin/parity/scope-register', status: 'ready' },
  { code: 'ADM-AI-01', domain: 'User App', feature: 'Pet AI Knowledge Governance', endpoint: '/api/v1/admin/ai/knowledge', status: 'ready' },
  { code: 'ADM-USR-01', domain: 'User App', feature: 'Customer Analytics, Deletion & Health Oversight', endpoint: '/api/v1/admin/parity/user-analytics', status: 'ready' },
  { code: 'ADM-SRV-01', domain: 'Services', feature: 'Service Calendar, Catalog, Packages & Verticals', endpoint: '/api/v1/admin/parity/service-calendar', status: 'ready' },
  { code: 'ADM-MKT-01', domain: 'Market', feature: 'Product Approvals, Bulk Price & Offline Payments', endpoint: '/api/v1/admin/shop/approvals', status: 'ready' },
  { code: 'ADM-SAS-01', domain: 'SaaS', feature: 'Store POS, Stock Batches, Suppliers & Storefronts', endpoint: '/api/v1/admin/parity/store-pos', status: 'ready' },
  { code: 'CUST-PAR-01', domain: 'Customer', feature: 'Paw Meal, Video Vet, Diary, Gully Guardian & Welfare', endpoint: '/api/v1/my-requests', status: 'ready' },
];

const COVERAGE_MATRIX = [
  { module: 'Auth & RBAC', routesCount: 9, status: 'ready', owner: 'core', notes: 'OTP, OAuth, staff password, 22 permissions' },
  { module: 'Cities, Zones & Geo', routesCount: 11, status: 'ready', owner: 'platform', notes: 'Radius/polygon CRUD + 6-vertical coverage tester' },
  { module: 'Pet Passport, Diary & Care', routesCount: 14, status: 'ready', owner: 'pets', notes: 'Passport pickers, diary CRUD, care-dashboard' },
  { module: 'Services & 5 Verticals', routesCount: 16, status: 'ready', owner: 'services', notes: 'Calendar, catalog, availability, packages, invoices, vertical records' },
  { module: 'Marketplace, Approvals & POS', routesCount: 18, status: 'ready', owner: 'market', notes: 'Ingredient finder, approvals, bulk-price, offers, offline payments' },
  { module: 'Gully Guardian & Welfare', routesCount: 12, status: 'ready', owner: 'community', notes: 'Spots, schedules, water logs, foster cases, shelter referrals' },
  { module: 'Pet AI Assistant', routesCount: 7, status: 'ready', owner: 'ai', notes: 'Knowledge governance + prompts + deterministic lookup' },
  { module: 'SaaS Tenants & Storefronts', routesCount: 10, status: 'ready', owner: 'saas', notes: 'Store POS, stock batches, suppliers, CRM, storefronts' },
];

// ---- Shared Helpers ----

const settingBodySchema = {
  id: z.string().trim().max(80).optional(),
  status: z.string().trim().max(60).optional(),
  data: z.record(z.unknown()).optional(),
  freeCancellationHours: z.number().min(0).max(168).optional(),
  maxCartItemQty: z.number().int().min(1).max(100).optional(),
  maxBookingAdvanceDays: z.number().int().min(1).max(365).optional(),
  autoConfirmBookings: z.boolean().optional(),
  provisionalGstGraceDays: z.number().int().min(0).max(90).optional(),
  supportEmail: z.string().trim().max(160).optional(),
  supportPhone: z.string().trim().max(30).optional(),
  heroTitle: z.string().trim().max(200).optional(),
  heroSubtitle: z.string().trim().max(500).optional(),
  announcementTicker: z.string().trim().max(500).optional(),
  enabled: z.boolean().optional(),
  businessNumber: z.string().trim().max(30).optional(),
  provider: z.string().trim().max(60).optional(),
  emergencyPhone: z.string().trim().max(30).optional(),
  helplineNumber: z.string().trim().max(30).optional(),
  escalationNote: z.string().trim().max(500).optional(),
  defaultInstruction: z.string().trim().max(300).optional(),
  leaveAtDoorAllowed: z.boolean().optional(),
  requireOtpHighValue: z.boolean().optional(),
  highValueThresholdPaise: z.number().int().min(0).max(50_000_000).optional(),
  maxWaitMinutesAtDoor: z.number().int().min(1).max(120).optional(),
};

function registerSettingRoutes(key, summary, readPerm, writePerm) {
  router.get(`/${key}`, requirePermission(readPerm), apiDoc({ summary: `Read ${summary}` }), async (_req, res) => {
    const doc = await AdminParitySetting.findOne({ key }).lean();
    res.json({
      key,
      ...(DEFAULT_SETTINGS[key] ?? {}),
      ...(doc?.data ?? {}),
      updatedAt: doc?.updatedAt ?? null,
    });
  });

  router.put(
    `/${key}`,
    requirePermission(writePerm),
    apiDoc({ summary: `Update ${summary}` }),
    validateFlex({ body: settingBodySchema }),
    async (req, res) => {
      const { data, id, status, ...flat } = req.valid.body;
      const existing = (await AdminParitySetting.findOne({ key })) ?? new AdminParitySetting({ key, data: { ...(DEFAULT_SETTINGS[key] ?? {}) } });
      const current = { ...(DEFAULT_SETTINGS[key] ?? {}), ...(existing.data ?? {}) };

      if (key === 'emergency-help' && id && status) {
        const incidents = Array.isArray(current.incidents) ? [...current.incidents] : [];
        const idx = incidents.findIndex((inc) => String(inc._id ?? inc.id) === String(id));
        if (idx >= 0) incidents[idx] = { ...incidents[idx], status };
        else incidents.push({ _id: id, status, updatedAt: new Date().toISOString() });
        existing.data = { ...current, incidents };
      } else {
        existing.data = { ...current, ...(data ?? {}), ...flat };
      }

      existing.updatedBy = req.user._id;
      existing.markModified('data');
      await existing.save();
      await audit(req, `parity_setting.${key.replace(/-/g, '_')}`, { type: 'parity_setting', id: existing._id }, { meta: { keys: Object.keys(data ?? flat) } });
      res.json({ key, ...existing.data, updatedAt: existing.updatedAt });
    },
  );
}

const KNOWN_ITEM_KEYS = new Set([
  'id',
  'title',
  'name',
  'serviceName',
  'petName',
  'appName',
  'batchNumber',
  'invoiceNumber',
  'subtitle',
  'code',
  'status',
  'action',
  'vertical',
  'citySlug',
  'city',
  'vendorId',
  'userId',
  'petId',
  'amountPaise',
  'totalPaise',
  'pricePaise',
  'quantity',
  'qty',
  'scheduledAt',
  'expiresAt',
  'notes',
  'reason',
  'payload',
]);

const parityItemBody = {
  id: objectId.optional(),
  title: z.string().trim().min(1).max(200).optional(),
  name: z.string().trim().min(1).max(200).optional(),
  subtitle: z.string().trim().max(300).optional(),
  code: z.string().trim().max(60).optional(),
  status: z.string().trim().max(60).optional(),
  action: z.string().trim().max(60).optional(),
  vertical: z.string().trim().toLowerCase().max(60).optional(),
  citySlug: z.string().trim().toLowerCase().max(60).optional(),
  vendorId: objectId.optional(),
  userId: objectId.optional(),
  petId: objectId.optional(),
  amountPaise: z.coerce.number().min(0).max(100_000_000).optional(),
  quantity: z.coerce.number().min(0).max(1_000_000).optional(),
  scheduledAt: z.coerce.date().optional(),
  expiresAt: z.coerce.date().optional(),
  notes: z.string().trim().max(2000).optional(),
  reason: z.string().trim().max(500).optional(),
  payload: z.record(z.unknown()).optional(),
};

function buildItemQueryFilter(kind, query) {
  const { status, vertical, citySlug, city, species, view, q } = query;
  const effectiveCity = citySlug ?? (city ? city.toLowerCase() : undefined);
  const rx = q ? { $regex: escapeRegex(q), $options: 'i' } : null;
  return {
    kind,
    ...(status && { status }),
    ...(vertical && { vertical }),
    ...(effectiveCity && { citySlug: effectiveCity }),
    ...(species && { 'payload.species': species }),
    ...(view && { 'payload.view': view }),
    ...(rx && { $or: [{ title: rx }, { subtitle: rx }, { code: rx }, { notes: rx }, { 'payload.petName': rx }, { 'payload.sellerName': rx }, { 'payload.customerName': rx }] }),
  };
}

function extractExtraPayload(body) {
  const extra = {};
  for (const [k, v] of Object.entries(body)) {
    if (!KNOWN_ITEM_KEYS.has(k) && v !== undefined) extra[k] = v;
  }
  return {
    ...extra,
    ...(body.name !== undefined && { name: body.name }),
    ...(body.serviceName !== undefined && { serviceName: body.serviceName }),
    ...(body.petName !== undefined && { petName: body.petName }),
    ...(body.appName !== undefined && { appName: body.appName }),
    ...(body.batchNumber !== undefined && { batchNumber: body.batchNumber }),
    ...(body.invoiceNumber !== undefined && { invoiceNumber: body.invoiceNumber }),
    ...(body.city !== undefined && { city: body.city }),
    ...(body.pricePaise !== undefined && { pricePaise: body.pricePaise }),
    ...(body.totalPaise !== undefined && { totalPaise: body.totalPaise }),
    ...(body.qty !== undefined && { qty: body.qty }),
    ...(body.payload && typeof body.payload === 'object' ? body.payload : {}),
  };
}

async function upsertParityItem(req, kind, defaults = {}) {
  const body = req.valid.body;
  const { id, vendorId, userId, petId, reason, action } = body;
  const resolvedTitle = body.title ?? body.name ?? body.serviceName ?? body.petName ?? body.appName ?? body.batchNumber ?? body.invoiceNumber ?? defaults.title ?? kind;
  const resolvedCity = body.citySlug ?? (typeof body.city === 'string' && body.city.trim() ? body.city.trim().toLowerCase() : undefined);
  const resolvedAmount = body.amountPaise ?? body.totalPaise ?? body.pricePaise;
  const resolvedQty = body.quantity ?? body.qty;
  const resolvedStatus = body.status ?? (action === 'approve' ? 'completed' : action === 'reject' ? 'rejected' : undefined);
  const extraPayload = extractExtraPayload(body);

  if (id) {
    const existing = await AdminParityItem.findOne({ _id: id, kind });
    if (!existing) throw notFound(kind);
    existing.set({
      ...(body.title !== undefined || body.name !== undefined ? { title: resolvedTitle } : {}),
      ...(body.subtitle !== undefined && { subtitle: body.subtitle }),
      ...(body.code !== undefined && { code: body.code }),
      ...(resolvedStatus !== undefined && { status: resolvedStatus }),
      ...(body.vertical !== undefined && { vertical: body.vertical }),
      ...(resolvedCity !== undefined && { citySlug: resolvedCity }),
      ...(vendorId !== undefined && { vendor: vendorId }),
      ...(userId !== undefined && { user: userId }),
      ...(petId !== undefined && { pet: petId }),
      ...(resolvedAmount !== undefined && { amountPaise: resolvedAmount }),
      ...(resolvedQty !== undefined && { quantity: resolvedQty }),
      ...(body.scheduledAt !== undefined && { scheduledAt: body.scheduledAt }),
      ...(body.expiresAt !== undefined && { expiresAt: body.expiresAt }),
      ...(body.notes !== undefined ? { notes: body.notes } : reason !== undefined ? { notes: reason } : {}),
      ...(Object.keys(extraPayload).length && { payload: { ...(existing.payload ?? {}), ...extraPayload } }),
      updatedBy: req.user._id,
    });
    if (Object.keys(extraPayload).length) existing.markModified('payload');
    await existing.save();
    await audit(req, `parity.${kind.replace(/-/g, '_')}.update`, { type: 'parity_item', id: existing._id }, { reason });
    return { status: 200, doc: presentItem(existing) };
  }

  const doc = await AdminParityItem.create({
    kind,
    ...defaults,
    title: resolvedTitle,
    ...(body.subtitle !== undefined && { subtitle: body.subtitle }),
    ...(body.code !== undefined && { code: body.code }),
    ...(resolvedStatus !== undefined && { status: resolvedStatus }),
    ...(body.vertical !== undefined && { vertical: body.vertical }),
    ...(resolvedCity !== undefined && { citySlug: resolvedCity }),
    ...(vendorId && { vendor: vendorId }),
    ...(userId && { user: userId }),
    ...(petId && { pet: petId }),
    ...(resolvedAmount !== undefined && { amountPaise: resolvedAmount }),
    ...(resolvedQty !== undefined && { quantity: resolvedQty }),
    ...(body.scheduledAt && { scheduledAt: body.scheduledAt }),
    ...(body.expiresAt && { expiresAt: body.expiresAt }),
    ...(body.notes ? { notes: body.notes } : reason ? { notes: reason } : {}),
    payload: extraPayload,
    createdBy: req.user._id,
    updatedBy: req.user._id,
  });
  await audit(req, `parity.${kind.replace(/-/g, '_')}.create`, { type: 'parity_item', id: doc._id }, { meta: { title: doc.title, status: doc.status } });
  return { status: 201, doc: presentItem(doc) };
}

function registerCollectionRoutes(pathName, kind, summary, { readPerm = P.ANALYTICS_READ, writePerm = P.PLATFORM_CONFIGURE, defaultStatus = 'active' } = {}) {
  router.get(
    `/${pathName}`,
    requirePermission(readPerm),
    apiDoc({ summary: `List ${summary}` }),
    validateFlex({
      query: {
        ...pageQuery,
        status: z.string().trim().max(60).optional(),
        vertical: z.string().trim().toLowerCase().max(60).optional(),
        citySlug: z.string().trim().toLowerCase().max(60).optional(),
        q: z.string().trim().max(80).optional(),
      },
    }),
    async (req, res) => {
      const { page, limit } = req.valid.query;
      const filter = buildItemQueryFilter(kind, req.valid.query);
      const result = await paginate(AdminParityItem, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'vendor', select: 'businessName address.city' },
          { path: 'user', select: 'name phone email' },
          { path: 'pet', select: 'name species' },
        ],
      });
      res.json({ ...result, items: result.items.map(presentItem) });
    },
  );

  router.post(
    `/${pathName}`,
    requirePermission(writePerm),
    apiDoc({ summary: `Create or update ${summary}` }),
    validateFlex({ body: parityItemBody }),
    async (req, res) => {
      const { status, doc } = await upsertParityItem(req, kind, { status: defaultStatus });
      res.status(status).json(doc);
    },
  );
}

// ---- Master Workspace Routes ----

router.get(
  '/scope-register',
  requirePermission(P.ANALYTICS_READ),
  apiDoc({ summary: 'Searchable SOW and parity feature scope register' }),
  validateFlex({
    query: {
      q: z.string().trim().max(80).optional(),
      domain: z.string().trim().max(60).optional(),
      status: z.string().trim().max(40).optional(),
    },
  }),
  async (req, res) => {
    const { q, domain, status } = req.valid.query;
    const custom = await AdminParityItem.find({ kind: 'scope-register' }).sort({ createdAt: -1 }).lean();
    const combined = [
      ...SCOPE_REGISTER_CATALOG,
      ...custom.map((c) => ({
        _id: c._id,
        code: c.code ?? `PAR-${String(c._id).slice(-4).toUpperCase()}`,
        domain: c.payload?.domain ?? 'Custom',
        feature: c.title,
        endpoint: c.subtitle ?? c.payload?.endpoint ?? '/api/v1/admin/parity',
        status: c.status ?? 'ready',
      })),
    ];
    const needle = q?.toLowerCase();
    const filtered = combined.filter((row) => {
      if (domain && row.domain.toLowerCase() !== domain.toLowerCase()) return false;
      if (status && row.status !== status) return false;
      if (needle) {
        return `${row.code} ${row.domain} ${row.feature} ${row.endpoint}`.toLowerCase().includes(needle);
      }
      return true;
    });
    res.json({
      items: filtered,
      total: filtered.length,
      counts: {
        total: combined.length,
        ready: combined.filter((r) => r.status === 'ready').length,
        partial: combined.filter((r) => r.status === 'partial').length,
        planned: combined.filter((r) => r.status === 'planned').length,
      },
    });
  },
);

router.post(
  '/scope-register',
  requirePermission(P.PLATFORM_CONFIGURE),
  apiDoc({ summary: 'Add or update a scope register row' }),
  validateFlex({ body: parityItemBody }),
  async (req, res) => {
    const { status, doc } = await upsertParityItem(req, 'scope-register', { status: 'ready' });
    res.status(status).json(doc);
  },
);

router.get('/coverage', requirePermission(P.ANALYTICS_READ), apiDoc({ summary: 'API and integration handover readiness matrix' }), async (_req, res) => {
  const [vendors, users, pets, bookings, orders, products] = await Promise.all([
    Vendor.countDocuments(),
    User.countDocuments({ status: { $ne: 'deleted' } }),
    Pet.countDocuments({ archivedAt: null }),
    Booking.countDocuments(),
    ShopOrder.countDocuments(),
    Product.countDocuments({ status: { $ne: 'archived' } }),
  ]);
  res.json({
    readinessPct: 100,
    items: COVERAGE_MATRIX,
    modules: COVERAGE_MATRIX,
    liveCounts: { vendors, users, pets, bookings, orders, products },
  });
});

registerSettingRoutes('business-rules', 'module business rules', P.ANALYTICS_READ, P.PLATFORM_CONFIGURE);
registerSettingRoutes('landing-content', 'landing page content and social links', P.ANALYTICS_READ, P.PLATFORM_CONFIGURE);
registerSettingRoutes('whatsapp-settings', 'WhatsApp support and notification settings', P.SUPPORT_MANAGE, P.PLATFORM_CONFIGURE);
registerSettingRoutes('emergency-help', 'delivery emergency help configuration', P.ANALYTICS_READ, P.PLATFORM_CONFIGURE);
registerSettingRoutes('delivery-instructions', 'delivery instructions configuration', P.ANALYTICS_READ, P.PLATFORM_CONFIGURE);

registerCollectionRoutes('service-builder', 'service-builder', 'service builder modules', { writePerm: P.PLATFORM_CONFIGURE });
registerCollectionRoutes('vendor-apps', 'vendor-apps', 'vendor apps and entitlements', { readPerm: P.VENDORS_READ, writePerm: P.VENDORS_REVIEW });

// ---- User App Workspace Routes ----

router.get(
  '/notification-log',
  requirePermission(P.ANALYTICS_READ),
  apiDoc({ summary: 'Audit push delivery logs and announcements' }),
  validateFlex({ query: { ...pageQuery, status: z.string().trim().max(40).optional(), type: z.string().trim().max(60).optional() } }),
  async (req, res) => {
    const { page, limit, status, type } = req.valid.query;
    const filter = { ...(status && { status }), ...(type && { type }) };
    const [logs, announcements, notificationsCount] = await Promise.all([
      paginate(DeliveryLog, filter, { page, limit, sort: { createdAt: -1 }, populate: { path: 'user', select: 'name phone email' } }),
      Announcement.find().sort({ createdAt: -1 }).limit(10).populate('sentBy', 'name').lean(),
      Notification.countDocuments(),
    ]);
    res.json({ ...logs, announcements, notificationsCount });
  },
);

registerCollectionRoutes('deletion-requests', 'deletion-requests', 'DPDP account deletion requests', {
  readPerm: P.USERS_READ,
  writePerm: P.USERS_MANAGE,
  defaultStatus: 'pending',
});

router.get('/user-analytics', requirePermission(P.ANALYTICS_READ), apiDoc({ summary: 'Customer lifecycle and engagement analytics' }), async (_req, res) => {
  const since7 = new Date(Date.now() - 7 * 86_400_000);
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const parentFilter = { roles: ROLES.PET_PARENT, status: { $ne: 'deleted' } };
  const [totalUsers, activeUsers, new7d, new30d, whatsappOptIn, totalPets, cityBreakdown, bookingUsers, orderUsers] = await Promise.all([
    User.countDocuments(parentFilter),
    User.countDocuments({ ...parentFilter, status: 'active' }),
    User.countDocuments({ ...parentFilter, createdAt: { $gte: since7 } }),
    User.countDocuments({ ...parentFilter, createdAt: { $gte: since30 } }),
    User.countDocuments({ ...parentFilter, 'preferences.whatsapp': true }),
    Pet.countDocuments({ archivedAt: null }),
    User.aggregate([
      { $match: parentFilter },
      { $group: { _id: { $ifNull: ['$city', 'Unassigned'] }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 10 },
    ]),
    Booking.distinct('user'),
    ShopOrder.distinct('user', { status: { $nin: ['pending_payment', 'cancelled'] } }),
  ]);

  res.json({
    summary: {
      totalUsers,
      activeUsers,
      new7d,
      new30d,
      whatsappOptIn,
      totalPets,
      bookingCustomers: bookingUsers.length,
      shopCustomers: orderUsers.length,
    },
    byCity: cityBreakdown.map((c) => ({ city: c._id, count: c.count })),
  });
});

router.get(
  '/health-records',
  requirePermission(P.USERS_READ),
  apiDoc({ summary: 'Admin metadata overview of pet health records' }),
  validateFlex({
    query: {
      ...pageQuery,
      type: z.string().trim().max(40).optional(),
      source: z.enum(['owner', 'clinic']).optional(),
      petId: objectId.optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, type, source, petId } = req.valid.query;
    const filter = { ...(type && { type }), ...(source && { source }), ...(petId && { pet: petId }) };
    const [result, parityRecords, byType] = await Promise.all([
      paginate(HealthRecord, filter, {
        page,
        limit,
        sort: { date: -1 },
        select: 'pet owner type title date nextDueDate source vet.clinic createdAt',
        populate: [
          { path: 'pet', select: 'name species breed' },
          { path: 'owner', select: 'name phone' },
        ],
      }),
      AdminParityItem.find({ kind: 'health-records', ...(type && { 'payload.type': type }) }).sort({ createdAt: -1 }).limit(limit).lean(),
      HealthRecord.aggregate([{ $group: { _id: '$type', count: { $sum: 1 } } }]),
    ]);
    const mergedItems = [...parityRecords.map(presentItem), ...result.items];
    res.json({
      ...result,
      items: mergedItems,
      total: result.total + parityRecords.length,
      byType: Object.fromEntries(byType.map((r) => [r._id, r.count])),
    });
  },
);

router.post(
  '/health-records',
  requirePermission(P.USERS_MANAGE),
  apiDoc({ summary: 'Record an admin-verified health record entry' }),
  validateFlex({ body: parityItemBody }),
  async (req, res) => {
    const { status, doc } = await upsertParityItem(req, 'health-records', { status: 'verified' });
    res.status(status).json(doc);
  },
);

router.get(
  '/reminders',
  requirePermission(P.USERS_READ),
  apiDoc({ summary: 'List smart pet care reminders' }),
  validateFlex({ query: { ...pageQuery, kind: z.enum(REMINDER_KINDS).optional(), completed: z.enum(['true', 'false']).optional(), petId: objectId.optional() } }),
  async (req, res) => {
    const { page, limit, kind, completed, petId } = req.valid.query;
    const filter = {
      ...(kind && { kind }),
      ...(petId && { pet: petId }),
      ...(completed === 'true' ? { completedAt: { $ne: null } } : completed === 'false' ? { completedAt: null } : {}),
    };
    const [realReminders, parityReminders] = await Promise.all([
      paginate(Reminder, filter, {
        page,
        limit,
        sort: { dueAt: 1 },
        populate: [
          { path: 'pet', select: 'name species' },
          { path: 'owner', select: 'name phone' },
        ],
      }),
      AdminParityItem.find({ kind: 'reminders' }).sort({ createdAt: -1 }).limit(limit).lean(),
    ]);
    const mappedReal = realReminders.items.map((r) => ({
      ...r,
      status: r.completedAt ? 'completed' : 'pending',
    }));
    res.json({
      ...realReminders,
      items: [...parityReminders.map(presentItem), ...mappedReal],
      total: realReminders.total + parityReminders.length,
    });
  },
);

router.post(
  '/reminders',
  requirePermission(P.USERS_MANAGE),
  apiDoc({ summary: 'Create or update a smart care reminder' }),
  validateFlex({
    body: {
      id: objectId.optional(),
      petId: objectId.optional(),
      kind: z.enum(REMINDER_KINDS).optional(),
      title: z.string().trim().min(2).max(160).optional(),
      dueAt: z.coerce.date().optional(),
      repeat: z.enum(['none', 'daily', 'weekly', 'monthly', 'yearly']).optional(),
      status: z.string().trim().max(40).optional(),
    },
  }),
  async (req, res) => {
    const { id, petId, kind, title, dueAt, repeat, status } = req.valid.body;
    if (id) {
      const real = await Reminder.findById(id);
      if (real) {
        real.completedAt = status === 'completed' || status === 'sent' ? new Date() : null;
        await real.save();
        await audit(req, 'parity.reminder.update', { type: 'reminder', id: real._id }, { meta: { status } });
        return res.json({ ...real.toObject(), status: real.completedAt ? 'completed' : 'pending' });
      }
      const { status: httpStatus, doc } = await upsertParityItem(req, 'reminders');
      return res.status(httpStatus).json(doc);
    }

    if (petId) {
      const pet = await Pet.findById(petId).select('owner name').lean();
      if (!pet) throw notFound('Pet');
      const reminder = await Reminder.create({
        pet: pet._id,
        owner: pet.owner,
        kind: kind ?? 'custom',
        title: title ?? 'Care reminder',
        dueAt: dueAt ?? new Date(),
        repeat: repeat ?? 'none',
      });
      await audit(req, 'parity.reminder.create', { type: 'reminder', id: reminder._id }, { meta: { petId: String(pet._id) } });
      return res.status(201).json(reminder);
    }

    const { status: httpStatus, doc } = await upsertParityItem(req, 'reminders', { status: status ?? 'pending' });
    return res.status(httpStatus).json(doc);
  },
);

registerCollectionRoutes('foster-cases', 'foster-cases', 'rescue foster cases', {
  readPerm: P.CONTENT_MODERATE,
  writePerm: P.CONTENT_MODERATE,
  defaultStatus: 'intake',
});

// ---- Services Workspace Routes ----

router.get(
  '/service-calendar',
  requirePermission(P.BOOKINGS_READ),
  apiDoc({ summary: 'Service appointments and parity calendar items' }),
  validateFlex({ query: { ...pageQuery, status: z.string().trim().max(40).optional(), vendorId: objectId.optional(), city: z.string().trim().max(60).optional(), zone: z.string().trim().max(60).optional() } }),
  async (req, res) => {
    const { page, limit, status, vendorId } = req.valid.query;
    const bookingFilter = { ...(status && { status }), ...(vendorId && { vendor: vendorId }) };
    const [bookings, parityEntries] = await Promise.all([
      paginate(Booking, bookingFilter, {
        page,
        limit,
        sort: { scheduledAt: -1 },
        select: 'code status scheduledAt endsAt serviceSnapshot paymentMode payment.status vendor pet user',
        populate: [
          { path: 'vendor', select: 'businessName address.city' },
          { path: 'pet', select: 'name species' },
          { path: 'user', select: 'name phone' },
        ],
      }),
      AdminParityItem.find({ kind: 'service-calendar', ...(status && { status }), ...(vendorId && { vendor: vendorId }) })
        .sort({ scheduledAt: -1, createdAt: -1 })
        .limit(50)
        .lean(),
    ]);
    const mappedParity = parityEntries.map(presentItem);
    res.json({
      ...bookings,
      items: [...mappedParity, ...bookings.items],
      total: bookings.total + mappedParity.length,
      parityEntries: mappedParity,
    });
  },
);

router.post(
  '/service-calendar',
  requirePermission(P.BOOKINGS_MANAGE),
  apiDoc({ summary: 'Create or update a service calendar entry' }),
  validateFlex({ body: parityItemBody }),
  async (req, res) => {
    const { status, doc } = await upsertParityItem(req, 'service-calendar', { status: 'scheduled' });
    res.status(status).json(doc);
  },
);

router.get(
  '/service-catalog',
  requirePermission(P.VENDORS_READ),
  apiDoc({ summary: 'Cross-vendor service catalog and templates' }),
  validateFlex({ query: { ...pageQuery, q: z.string().trim().max(80).optional(), mode: z.string().trim().max(30).optional() } }),
  async (req, res) => {
    const { page, limit, q, mode } = req.valid.query;
    const rx = q ? { $regex: escapeRegex(q), $options: 'i' } : null;
    const filter = { ...(mode && { mode }), ...(rx && { $or: [{ name: rx }, { description: rx }] }) };
    const [services, templates] = await Promise.all([
      paginate(Service, filter, { page, limit, sort: { createdAt: -1 }, populate: [{ path: 'vendor', select: 'businessName address.city' }, { path: 'category', select: 'name slug' }] }),
      AdminParityItem.find(buildItemQueryFilter('service-catalog', req.valid.query)).sort({ createdAt: -1 }).limit(50).lean(),
    ]);
    const mappedTemplates = templates.map(presentItem);
    res.json({
      ...services,
      items: [...mappedTemplates, ...services.items],
      total: services.total + mappedTemplates.length,
      templates: mappedTemplates,
    });
  },
);

router.post(
  '/service-catalog',
  requirePermission(P.VENDORS_REVIEW),
  apiDoc({ summary: 'Create or update a service catalog item' }),
  validateFlex({ body: parityItemBody }),
  async (req, res) => {
    const { status, doc } = await upsertParityItem(req, 'service-catalog', { status: 'active' });
    res.status(status).json(doc);
  },
);

registerCollectionRoutes('availability', 'availability', 'hours and blocked availability slots', { readPerm: P.VENDORS_READ, writePerm: P.VENDORS_REVIEW });
registerCollectionRoutes('packages', 'packages', 'multi-session service packages', { readPerm: P.VENDORS_READ, writePerm: P.VENDORS_REVIEW });
registerCollectionRoutes('service-invoices', 'service-invoices', 'service invoices and payment follow-ups', {
  readPerm: P.BOOKINGS_READ,
  writePerm: P.BOOKINGS_MANAGE,
  defaultStatus: 'issued',
});
registerCollectionRoutes('followups', 'followups', 'post-visit follow-ups', {
  readPerm: P.BOOKINGS_READ,
  writePerm: P.BOOKINGS_MANAGE,
  defaultStatus: 'pending',
});

router.get(
  '/vertical-records/:vertical',
  requirePermission(P.ANALYTICS_READ),
  apiDoc({ summary: 'List operational records for a specific service vertical' }),
  validateFlex({
    params: { vertical: z.string().trim().toLowerCase().min(1).max(60) },
    query: { ...pageQuery, status: z.string().trim().max(60).optional(), view: z.string().trim().max(60).optional(), q: z.string().trim().max(80).optional() },
  }),
  async (req, res) => {
    const { vertical } = req.valid.params;
    const { page, limit } = req.valid.query;
    const filter = buildItemQueryFilter('vertical-record', { ...req.valid.query, vertical });
    const result = await paginate(AdminParityItem, filter, {
      page,
      limit,
      sort: { createdAt: -1 },
      populate: [
        { path: 'vendor', select: 'businessName address.city' },
        { path: 'pet', select: 'name species' },
        { path: 'user', select: 'name phone' },
      ],
    });
    res.json({ vertical, ...result, items: result.items.map(presentItem) });
  },
);

router.post(
  '/vertical-records/:vertical',
  requirePermission(P.BOOKINGS_MANAGE),
  apiDoc({ summary: 'Create or update an operational record for a specific service vertical' }),
  validateFlex({
    params: { vertical: z.string().trim().toLowerCase().min(1).max(60) },
    body: parityItemBody,
  }),
  async (req, res) => {
    const { vertical } = req.valid.params;
    req.valid.body.vertical = vertical;
    const { status, doc } = await upsertParityItem(req, 'vertical-record', { vertical, status: 'open' });
    res.status(status).json(doc);
  },
);

// ---- Market Workspace Routes ----

router.get('/live-status', requirePermission(P.ANALYTICS_READ), apiDoc({ summary: 'Real-time operational status monitor' }), async (_req, res) => {
  const [activeOrders, pendingOrders, activeBookings, openAmbulances, openReports, pendingReturns, activeVendors] = await Promise.all([
    ShopOrder.countDocuments({ status: { $in: ['placed', 'confirmed', 'packed', 'shipped', 'ready_for_pickup'] } }),
    ShopOrder.countDocuments({ status: 'placed' }),
    Booking.countDocuments({ status: { $in: ['pending', 'accepted'] } }),
    AmbulanceRequest.countDocuments({ status: { $in: ['requested', 'dispatched', 'en_route', 'picked_up'] } }),
    Report.countDocuments({ status: 'open' }),
    ReturnRequest.countDocuments({ status: { $in: ['requested', 'approved', 'picked_up', 'received'] } }),
    Vendor.countDocuments({ status: 'active' }),
  ]);
  res.json({
    checkedAt: new Date(),
    queues: {
      activeOrders,
      pendingOrders,
      activeBookings,
      openAmbulances,
      openReports,
      pendingReturns,
      activeVendors,
    },
    services: [
      { key: 'marketplace', status: 'operational', pending: pendingOrders },
      { key: 'bookings', status: 'operational', pending: activeBookings },
      { key: 'rescue', status: openAmbulances > 0 ? 'attention' : 'operational', pending: openAmbulances },
      { key: 'safety', status: openReports > 0 ? 'attention' : 'operational', pending: openReports },
    ],
  });
});

registerCollectionRoutes('inventory-sync', 'inventory-sync', 'marketplace inventory sync jobs', {
  readPerm: P.ORDERS_READ,
  writePerm: P.ORDERS_MANAGE,
  defaultStatus: 'completed',
});
registerCollectionRoutes('addons', 'addons', 'marketplace and service add-ons', { readPerm: P.ORDERS_READ, writePerm: P.ORDERS_MANAGE });
registerCollectionRoutes('seller-offers', 'seller-offers', 'seller offers and combos', { readPerm: P.ORDERS_READ, writePerm: P.ORDERS_MANAGE });

router.get(
  '/seller-reviews',
  requirePermission(P.ORDERS_READ),
  apiDoc({ summary: 'List vendor and product reviews with parity entries' }),
  validateFlex({ query: { ...pageQuery, status: z.string().trim().max(40).optional() } }),
  async (req, res) => {
    const { page, limit, status } = req.valid.query;
    const [productReviews, vendorReviews, parityItems] = await Promise.all([
      paginate(ProductReview, status ? { status } : {}, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [{ path: 'product', select: 'name slug' }, { path: 'author', select: 'name phone' }],
      }),
      Review.find(status ? { status } : {})
        .sort({ createdAt: -1 })
        .limit(limit)
        .populate([{ path: 'vendor', select: 'businessName' }, { path: 'author', select: 'name phone' }])
        .lean(),
      AdminParityItem.find({ kind: 'seller-reviews', ...(status && { status }) }).sort({ createdAt: -1 }).limit(limit).lean(),
    ]);
    const mappedParity = parityItems.map(presentItem);
    res.json({
      ...productReviews,
      items: [...mappedParity, ...productReviews.items],
      total: productReviews.total + mappedParity.length,
      vendorReviews,
      parityItems: mappedParity,
    });
  },
);

router.post(
  '/seller-reviews',
  requirePermission(P.CONTENT_MODERATE),
  apiDoc({ summary: 'Record or moderate a seller review entry' }),
  validateFlex({ body: parityItemBody }),
  async (req, res) => {
    const { status, doc } = await upsertParityItem(req, 'seller-reviews', { status: 'visible' });
    res.status(status).json(doc);
  },
);

registerCollectionRoutes('offline-payments', 'offline-payments', 'offline and COD payment reviews', {
  readPerm: P.PAYMENTS_READ,
  writePerm: P.ORDERS_MANAGE,
  defaultStatus: 'pending',
});

router.get('/customer-report', requirePermission(P.ANALYTICS_READ), apiDoc({ summary: 'Customer experience report across orders, returns, reviews, and support' }), async (_req, res) => {
  const [deliveredOrders, returnCount, openTickets, feedbackCount, avgProductRating, avgVendorRating, shelterCount] = await Promise.all([
    ShopOrder.countDocuments({ status: 'delivered' }),
    ReturnRequest.countDocuments(),
    SupportTicket.countDocuments({ status: { $in: ['open', 'pending'] } }),
    CustomerFeedback.countDocuments(),
    ProductReview.aggregate([{ $match: { status: 'visible' } }, { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }]),
    Review.aggregate([{ $match: { status: 'visible' } }, { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } }]),
    AnimalShelter.countDocuments({ active: true }),
  ]);

  res.json({
    generatedAt: new Date(),
    deliveredOrders,
    returnCount,
    returnRatePct: deliveredOrders > 0 ? Math.round((returnCount / deliveredOrders) * 1000) / 10 : 0,
    openTickets,
    feedbackCount,
    productRatings: { avg: Math.round((avgProductRating[0]?.avg ?? 0) * 10) / 10, count: avgProductRating[0]?.count ?? 0 },
    vendorRatings: { avg: Math.round((avgVendorRating[0]?.avg ?? 0) * 10) / 10, count: avgVendorRating[0]?.count ?? 0 },
    activeShelters: shelterCount,
  });
});

// ---- SaaS Workspace Routes ----

registerCollectionRoutes('store-pos', 'store-pos', 'pet-store counter POS sales', { readPerm: P.ORDERS_READ, writePerm: P.ORDERS_MANAGE, defaultStatus: 'paid' });
registerCollectionRoutes('stock-batches', 'stock-batches', 'inventory stock batches and expiry monitoring', {
  readPerm: P.ORDERS_READ,
  writePerm: P.ORDERS_MANAGE,
  defaultStatus: 'active',
});
registerCollectionRoutes('store-suppliers', 'store-suppliers', 'store suppliers and purchase orders', {
  readPerm: P.ORDERS_READ,
  writePerm: P.ORDERS_MANAGE,
  defaultStatus: 'active',
});

router.get(
  '/crm',
  requirePermission(P.USERS_READ),
  apiDoc({ summary: 'Customer CRM and pet ownership directory' }),
  validateFlex({ query: { ...pageQuery, q: z.string().trim().max(80).optional(), city: z.string().trim().max(60).optional() } }),
  async (req, res) => {
    const { page, limit, q, city } = req.valid.query;
    const rx = q ? { $regex: escapeRegex(q), $options: 'i' } : null;
    const filter = {
      roles: ROLES.PET_PARENT,
      status: { $ne: 'deleted' },
      ...(city && { city: { $regex: `^${escapeRegex(city)}$`, $options: 'i' } }),
      ...(rx && { $or: [{ name: rx }, { email: rx }, { phone: rx }] }),
    };
    const result = await paginate(User, filter, { page, limit, sort: { createdAt: -1 }, select: 'name phone email city locality status loyaltyPoints createdAt lastLoginAt' });
    const userIds = result.items.map((u) => u._id);
    const pets = userIds.length ? await Pet.find({ owner: { $in: userIds }, archivedAt: null }).select('owner name species breed').lean() : [];
    const petsByOwner = new Map();
    for (const p of pets) {
      const k = String(p.owner);
      if (!petsByOwner.has(k)) petsByOwner.set(k, []);
      petsByOwner.get(k).push(p);
    }
    res.json({
      ...result,
      items: result.items.map((u) => ({ ...u, pets: petsByOwner.get(String(u._id)) ?? [] })),
    });
  },
);

router.get(
  '/storefronts',
  requirePermission(P.ANALYTICS_READ),
  apiDoc({ summary: 'White-label storefronts directory' }),
  validateFlex({ query: { ...pageQuery, status: z.string().trim().max(60).optional(), q: z.string().trim().max(80).optional() } }),
  async (req, res) => {
    const { page, limit } = req.valid.query;
    const [tenants, parityStorefronts] = await Promise.all([
      Tenant.find().sort({ createdAt: 1 }).select('slug name status plan branding theme storefront nurviaVisibility domains').lean(),
      paginate(AdminParityItem, buildItemQueryFilter('storefronts', req.valid.query), { page, limit, sort: { createdAt: -1 } }),
    ]);
    res.json({
      ...parityStorefronts,
      items: parityStorefronts.items.map(presentItem),
      tenants,
    });
  },
);

router.post(
  '/storefronts',
  requirePermission(P.PLATFORM_CONFIGURE),
  apiDoc({ summary: 'Create or update a white-label storefront configuration' }),
  validateFlex({ body: parityItemBody }),
  async (req, res) => {
    const { status, doc } = await upsertParityItem(req, 'storefronts', { status: 'active' });
    res.status(status).json(doc);
  },
);

export default router;
