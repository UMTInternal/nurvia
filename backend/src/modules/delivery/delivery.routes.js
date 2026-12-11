import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { can, optionalAuth, requirePermission } from '../../common/auth.js';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { PERMISSIONS } from '../../common/roles.js';
import { escapeRegex, indianMobile, objectId, pageQuery, point, validate } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { audit } from '../audit/audit.model.js';
import { ShopOrder } from '../shop/shop.model.js';
import {
  AVAILABILITY_STATES,
  DEFAULT_DELIVERY_SETTINGS,
  DISPATCH_STATUSES,
  DeliveryAssignment,
  DeliveryPartner,
  DeliverySettings,
  PARTNER_STATUSES,
  RiderWalletEntry,
  RiderWithdrawal,
  WALLET_ENTRY_TYPES,
  WITHDRAWAL_STATUSES,
} from './delivery.model.js';

const P = PERMISSIONS;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newDispatchCode = () =>
  'DSP-' + Array.from(crypto.randomBytes(6), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');

function requireAnyPermission(...permissions) {
  const guard = (req, _res, next) => {
    if (!permissions.some((p) => can(req.user, p))) {
      throw forbidden(`Missing permission ${permissions.join(' or ')}`);
    }
    next();
  };
  return Object.assign(guard, { permission: permissions[0] });
}

async function getSettings() {
  const doc = await DeliverySettings.findOne({ key: 'delivery' }).lean();
  return doc ? { ...DEFAULT_DELIVERY_SETTINGS, ...doc } : { ...DEFAULT_DELIVERY_SETTINGS };
}

async function releasePartnerAssignment(partnerId) {
  if (!partnerId) return null;
  return DeliveryPartner.findOneAndUpdate(
    { _id: partnerId },
    [
      {
        $set: {
          activeAssignments: { $max: [0, { $subtract: ['$activeAssignments', 1] }] },
          availability: {
            $cond: [
              { $and: [{ $eq: ['$availability', 'busy'] }, { $lte: [{ $subtract: ['$activeAssignments', 1] }, 0] }] },
              'available',
              '$availability',
            ],
          },
        },
      },
    ],
    { new: true },
  );
}

const locationInput = z.union([
  point,
  z.object({
    type: z.literal('Point').default('Point'),
    coordinates: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
  }),
]);

const kycDocInput = z.object({
  kind: z.string().trim().min(1).max(60),
  file: objectId.optional(),
  name: z.string().trim().max(160).optional(),
});

const partnerInputBody = {
  user: objectId.optional(),
  name: z.string().trim().min(2).max(120),
  phone: indianMobile,
  email: z.string().trim().email().max(160).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  vehicleType: z.string().trim().min(2).max(40).optional(),
  vehicleNumber: z.string().trim().min(2).max(30).optional(),
  kycDocs: z.array(kycDocInput).max(10).optional(),
};

async function createPartnerApplication(data) {
  const existing = await DeliveryPartner.findOne({ phone: data.phone }).select('_id').lean();
  if (existing) throw conflict('A delivery partner with this phone number already exists');
  return DeliveryPartner.create({
    ...data,
    status: 'pending',
    availability: 'offline',
  });
}

// ---- Public / Driver Onboarding & Fee Rules ----

export const deliveryPublicRouter = Router();

deliveryPublicRouter.get(
  '/fees',
  apiDoc({ summary: 'Public delivery fee rules and cash limits' }),
  async (_req, res) => {
    const settings = await getSettings();
    res.json({
      baseFeePaise: settings.baseFeePaise,
      perKmPaise: settings.perKmPaise,
      freeDeliveryAbovePaise: settings.freeDeliveryAbovePaise,
      platformFeePaise: settings.platformFeePaise,
      packagingFeePaise: settings.packagingFeePaise,
      maxCodOrderPaise: settings.maxCodOrderPaise,
      emergencyPhone: settings.emergencyPhone,
    });
  },
);

const publicApplyBody = { ...partnerInputBody };
delete publicApplyBody.user;

deliveryPublicRouter.post(
  '/partners/apply',
  optionalAuth,
  apiDoc({ summary: 'Submit a delivery partner onboarding request' }),
  validate({ body: publicApplyBody }),
  async (req, res) => {
    const partner = await createPartnerApplication({
      ...req.valid.body,
      ...(req.user && { user: req.user._id }),
    });
    res.status(201).json(partner);
  },
);

// ---- Admin: Delivery Fleet, Dispatch & Rider Finance ----

export const adminDeliveryRouter = Router();

// -- Partners & Joining Requests --

adminDeliveryRouter.get(
  '/partners',
  requirePermission(P.ORDERS_READ),
  apiDoc({ summary: 'List delivery partners and joining requests' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(PARTNER_STATUSES).optional(),
      availability: z.enum(AVAILABILITY_STATES).optional(),
      city: z.string().trim().max(80).optional(),
      q: z.string().trim().max(100).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, availability, city, q } = req.valid.query;
    const regex = q ? new RegExp(escapeRegex(q), 'i') : null;
    const filter = {
      ...(status && { status }),
      ...(availability && { availability }),
      ...(city && { city: new RegExp(`^${escapeRegex(city)}$`, 'i') }),
      ...(regex && {
        $or: [{ name: regex }, { phone: regex }, { email: regex }, { vehicleNumber: regex }, { city: regex }],
      }),
    };
    res.json(
      await paginate(DeliveryPartner, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: { path: 'user', select: 'name phone email' },
      }),
    );
  },
);

adminDeliveryRouter.post(
  '/partners',
  requirePermission(P.ORDERS_MANAGE),
  apiDoc({ summary: 'Create or submit a delivery partner application' }),
  validate({ body: partnerInputBody }),
  async (req, res) => {
    const partner = await createPartnerApplication(req.valid.body);
    await audit(req, 'delivery_partner.create', { type: 'delivery_partner', id: partner._id }, {
      meta: { phone: partner.phone, city: partner.city, vehicleType: partner.vehicleType },
    });
    res.status(201).json(partner);
  },
);

adminDeliveryRouter.get(
  '/partners/:id',
  requirePermission(P.ORDERS_READ),
  apiDoc({ summary: 'Get delivery partner details' }),
  validate(),
  async (req, res) => {
    const partner = await DeliveryPartner.findById(req.valid.params.id)
      .populate('user', 'name phone email')
      .populate('reviewedBy', 'name email')
      .lean();
    if (!partner) throw notFound('Delivery partner');
    res.json(partner);
  },
);

const PARTNER_REVIEW_FLOW = {
  approve: { from: ['pending', 'rejected'], to: 'approved' },
  reject: { from: ['pending'], to: 'rejected' },
  suspend: { from: ['approved'], to: 'suspended' },
  reactivate: { from: ['suspended'], to: 'approved' },
};

adminDeliveryRouter.post(
  '/partners/:id/review',
  requirePermission(P.ORDERS_MANAGE),
  apiDoc({ summary: 'Approve, reject, suspend or reactivate a delivery partner' }),
  validate({
    body: {
      action: z.enum(Object.keys(PARTNER_REVIEW_FLOW)),
      note: z.string().trim().min(2).max(500).optional(),
    },
  }),
  async (req, res) => {
    const partner = await DeliveryPartner.findById(req.valid.params.id);
    if (!partner) throw notFound('Delivery partner');
    const { action, note } = req.valid.body;
    const rule = PARTNER_REVIEW_FLOW[action];
    if (!rule.from.includes(partner.status)) {
      throw conflict(`Cannot ${action} a partner that is ${partner.status}`);
    }
    if ((action === 'reject' || action === 'suspend') && !note) {
      throw badRequest('A note is required when rejecting or suspending a partner');
    }

    const previousStatus = partner.status;
    partner.status = rule.to;
    partner.reviewNote = note;
    partner.reviewedBy = req.user._id;
    partner.reviewedAt = new Date();
    if (rule.to !== 'approved') partner.availability = 'offline';
    await partner.save();

    await audit(req, 'delivery_partner.review', { type: 'delivery_partner', id: partner._id }, {
      reason: note,
      meta: { action, previousStatus, status: partner.status },
    });
    res.json(partner);
  },
);

// -- Dispatch & Exceptions --

adminDeliveryRouter.get(
  '/dispatch',
  requirePermission(P.ORDERS_READ),
  apiDoc({ summary: 'List delivery dispatch assignments' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(DISPATCH_STATUSES).optional(),
      partnerId: objectId.optional(),
      city: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, partnerId, city } = req.valid.query;
    const filter = {
      ...(status && { status }),
      ...(partnerId && { partner: partnerId }),
      ...(city && { city: new RegExp(`^${escapeRegex(city)}$`, 'i') }),
    };
    res.json(
      await paginate(DeliveryAssignment, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'partner', select: 'name phone city vehicleType vehicleNumber status' },
          { path: 'order', select: 'code status paymentMethod pricing.totalPaise' },
        ],
      }),
    );
  },
);

adminDeliveryRouter.post(
  '/dispatch',
  requirePermission(P.ORDERS_MANAGE),
  apiDoc({ summary: 'Create a delivery dispatch assignment' }),
  validate({
    body: {
      orderId: objectId.optional(),
      city: z.string().trim().min(2).max(80).optional(),
      pickupAddress: z.string().trim().min(2).max(400).optional(),
      dropAddress: z.string().trim().min(2).max(400).optional(),
      pickupLocation: locationInput.optional(),
      dropLocation: locationInput.optional(),
      distanceKm: z.number().min(0).max(500).optional(),
      feePaise: z.number().int().min(0).max(1_000_000).optional(),
      codAmountPaise: z.number().int().min(0).max(10_000_000).optional(),
      deliveryInstructions: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const body = req.valid.body;
    let orderDoc = null;
    if (body.orderId) {
      orderDoc = await ShopOrder.findById(body.orderId).lean();
      if (!orderDoc) throw notFound('Order');
    }

    const dropAddress =
      body.dropAddress ??
      (orderDoc?.address
        ? [orderDoc.address.line1, orderDoc.address.line2, orderDoc.address.city, orderDoc.address.pincode].filter(Boolean).join(', ')
        : undefined);
    if (!body.orderId && !body.pickupAddress && !dropAddress) {
      throw badRequest('Provide an orderId or pickup/drop addresses');
    }

    const settings = await getSettings();
    const codAmountPaise =
      body.codAmountPaise ?? (orderDoc?.paymentMethod === 'cod' ? (orderDoc.pricing?.totalPaise ?? 0) : 0);
    if (codAmountPaise > settings.maxCodOrderPaise) {
      throw badRequest(`COD amount exceeds max COD order limit (${settings.maxCodOrderPaise} paise)`);
    }

    const feePaise =
      body.feePaise ?? settings.baseFeePaise + Math.round((body.distanceKm ?? 0) * settings.perKmPaise);
    const city = body.city ?? orderDoc?.address?.city;

    let assignment;
    for (let attempt = 0; ; attempt++) {
      try {
        assignment = await DeliveryAssignment.create({
          code: newDispatchCode(),
          ...(body.orderId && { order: body.orderId }),
          ...(city && { city }),
          ...(body.pickupAddress && { pickupAddress: body.pickupAddress }),
          ...(dropAddress && { dropAddress }),
          ...(body.pickupLocation && { pickupLocation: body.pickupLocation }),
          ...(body.dropLocation && { dropLocation: body.dropLocation }),
          ...(body.distanceKm !== undefined && { distanceKm: body.distanceKm }),
          feePaise,
          codAmountPaise,
          ...(body.deliveryInstructions && { deliveryInstructions: body.deliveryInstructions }),
          status: 'unassigned',
          timeline: [{ status: 'unassigned', at: new Date(), by: req.user._id, note: 'Dispatch created' }],
        });
        break;
      } catch (err) {
        if (err.code !== 11000 || attempt >= 4) throw err;
      }
    }

    await audit(req, 'delivery_dispatch.create', { type: 'delivery_assignment', id: assignment._id }, {
      meta: { code: assignment.code, orderId: body.orderId, feePaise, codAmountPaise },
    });
    res.status(201).json(assignment);
  },
);

adminDeliveryRouter.post(
  '/dispatch/:id/assign',
  requirePermission(P.ORDERS_MANAGE),
  apiDoc({ summary: 'Assign an approved delivery partner to a dispatch' }),
  validate({
    body: {
      partnerId: objectId,
      note: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { partnerId, note } = req.valid.body;
    const partner = await DeliveryPartner.findById(partnerId);
    if (!partner) throw notFound('Delivery partner');
    if (partner.status !== 'approved') {
      throw conflict(`Partner must be approved before assignment (currently ${partner.status})`);
    }

    const assignment = await DeliveryAssignment.findOneAndUpdate(
      { _id: req.valid.params.id, status: { $in: ['unassigned', 'exception'] } },
      {
        $set: { partner: partner._id, status: 'assigned' },
        $push: { timeline: { status: 'assigned', at: new Date(), by: req.user._id, note: note ?? `Assigned to ${partner.name}` } },
      },
      { new: true },
    );
    if (!assignment) {
      const existing = await DeliveryAssignment.findById(req.valid.params.id).select('status').lean();
      if (!existing) throw notFound('Delivery assignment');
      throw conflict(`Cannot assign a dispatch in ${existing.status} status`);
    }

    await DeliveryPartner.updateOne({ _id: partner._id }, [
      {
        $set: {
          activeAssignments: { $add: ['$activeAssignments', 1] },
          availability: {
            $cond: [{ $eq: ['$availability', 'available'] }, 'busy', '$availability'],
          },
        },
      },
    ]);

    await audit(req, 'delivery_dispatch.assign', { type: 'delivery_assignment', id: assignment._id }, {
      reason: note,
      meta: { code: assignment.code, partnerId: String(partner._id) },
    });
    res.json(assignment);
  },
);

const DISPATCH_STATUS_FROM = {
  picked_up: ['assigned'],
  delivered: ['assigned', 'picked_up'],
  exception: ['unassigned', 'assigned', 'picked_up'],
  cancelled: ['unassigned', 'assigned', 'picked_up', 'exception'],
};

adminDeliveryRouter.post(
  '/dispatch/:id/status',
  requirePermission(P.ORDERS_MANAGE),
  apiDoc({ summary: 'Update delivery dispatch status (pickup, deliver, exception, cancel)' }),
  validate({
    body: {
      status: z.enum(Object.keys(DISPATCH_STATUS_FROM)),
      codCollectedPaise: z.number().int().min(0).max(10_000_000).optional(),
      reason: z.string().trim().max(500).optional(),
      note: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { status, codCollectedPaise, reason, note } = req.valid.body;
    const current = await DeliveryAssignment.findById(req.valid.params.id).lean();
    if (!current) throw notFound('Delivery assignment');

    const allowedFrom = DISPATCH_STATUS_FROM[status];
    if (!allowedFrom.includes(current.status)) {
      throw conflict(`Cannot change dispatch status from ${current.status} to ${status}`);
    }

    if (status === 'delivered') {
      if (!current.partner) throw conflict('Cannot mark an unassigned dispatch as delivered');
      const codCollected = codCollectedPaise ?? current.codAmountPaise ?? 0;

      const updated = await DeliveryAssignment.findOneAndUpdate(
        { _id: current._id, status: { $in: allowedFrom }, partner: { $ne: null } },
        {
          $set: { status: 'delivered', codCollectedPaise: codCollected },
          $push: { timeline: { status: 'delivered', at: new Date(), by: req.user._id, note: note ?? reason } },
        },
        { new: true },
      );
      if (!updated) throw conflict('Dispatch status changed concurrently; please refresh');

      const updatedPartner = await DeliveryPartner.findOneAndUpdate(
        { _id: updated.partner },
        [
          {
            $set: {
              walletBalancePaise: { $add: ['$walletBalancePaise', updated.feePaise] },
              cashInHandPaise: { $add: ['$cashInHandPaise', codCollected] },
              activeAssignments: { $max: [0, { $subtract: ['$activeAssignments', 1] }] },
              completedDeliveries: { $add: ['$completedDeliveries', 1] },
              availability: {
                $cond: [
                  { $and: [{ $eq: ['$availability', 'busy'] }, { $lte: [{ $subtract: ['$activeAssignments', 1] }, 0] }] },
                  'available',
                  '$availability',
                ],
              },
            },
          },
        ],
        { new: true },
      );

      if (updated.feePaise > 0) {
        await RiderWalletEntry.create({
          partner: updatedPartner._id,
          type: 'earning',
          amountPaise: updated.feePaise,
          balanceAfterPaise: updatedPartner.walletBalancePaise,
          assignment: updated._id,
          note: note ?? `Delivery earning for ${updated.code}`,
          by: req.user._id,
        });
      }
      if (codCollected > 0) {
        await RiderWalletEntry.create({
          partner: updatedPartner._id,
          type: 'cod_collection',
          amountPaise: codCollected,
          balanceAfterPaise: updatedPartner.cashInHandPaise,
          assignment: updated._id,
          note: note ?? `COD collected for ${updated.code}`,
          by: req.user._id,
        });
      }

      const settings = await getSettings();
      const codLimitExceeded = updatedPartner.cashInHandPaise > settings.globalCodLimitPaise;
      const codLimitWarning = {
        exceeded: codLimitExceeded,
        cashInHandPaise: updatedPartner.cashInHandPaise,
        globalCodLimitPaise: settings.globalCodLimitPaise,
      };

      await audit(req, 'delivery_dispatch.status', { type: 'delivery_assignment', id: updated._id }, {
        reason: reason ?? note,
        meta: {
          code: updated.code,
          previousStatus: current.status,
          status: 'delivered',
          feePaise: updated.feePaise,
          codCollectedPaise: codCollected,
          codLimitExceeded,
        },
      });

      return res.json({
        ...updated.toObject(),
        partnerBalance: {
          walletBalancePaise: updatedPartner.walletBalancePaise,
          cashInHandPaise: updatedPartner.cashInHandPaise,
        },
        codLimitWarning,
      });
    }

    const setFields = {
      status,
      ...(status === 'exception' && { exceptionReason: reason ?? note ?? 'Delivery exception' }),
      ...(status === 'cancelled' && reason && { exceptionReason: reason }),
    };

    const updated = await DeliveryAssignment.findOneAndUpdate(
      { _id: current._id, status: { $in: allowedFrom } },
      {
        $set: setFields,
        $push: { timeline: { status, at: new Date(), by: req.user._id, note: note ?? reason } },
      },
      { new: true },
    );
    if (!updated) throw conflict('Dispatch status changed concurrently; please refresh');

    if ((status === 'exception' || status === 'cancelled') && ['assigned', 'picked_up'].includes(current.status)) {
      await releasePartnerAssignment(current.partner);
    }

    await audit(req, 'delivery_dispatch.status', { type: 'delivery_assignment', id: updated._id }, {
      reason: reason ?? note,
      meta: { code: updated.code, previousStatus: current.status, status },
    });
    res.json(updated);
  },
);

adminDeliveryRouter.post(
  '/dispatch/:id/resolve-exception',
  requirePermission(P.ORDERS_MANAGE),
  apiDoc({ summary: 'Resolve a dispatch exception and optionally reassign to a partner' }),
  validate({
    body: {
      resolutionNote: z.string().trim().min(2).max(500),
      reassignPartnerId: objectId.optional(),
    },
  }),
  async (req, res) => {
    const { resolutionNote, reassignPartnerId } = req.valid.body;
    let partner = null;
    if (reassignPartnerId) {
      partner = await DeliveryPartner.findById(reassignPartnerId);
      if (!partner) throw notFound('Delivery partner');
      if (partner.status !== 'approved') {
        throw conflict(`Partner must be approved before assignment (currently ${partner.status})`);
      }
    }

    const nextStatus = partner ? 'assigned' : 'unassigned';
    const updateOps = {
      $set: {
        status: nextStatus,
        resolutionNote,
        ...(partner ? { partner: partner._id } : {}),
      },
      ...(partner ? {} : { $unset: { partner: 1 } }),
      $push: {
        timeline: {
          status: nextStatus,
          at: new Date(),
          by: req.user._id,
          note: resolutionNote,
        },
      },
    };

    const assignment = await DeliveryAssignment.findOneAndUpdate(
      { _id: req.valid.params.id, status: 'exception' },
      updateOps,
      { new: true },
    );
    if (!assignment) {
      const existing = await DeliveryAssignment.findById(req.valid.params.id).select('status').lean();
      if (!existing) throw notFound('Delivery assignment');
      throw conflict(`Cannot resolve exception for a dispatch in ${existing.status} status`);
    }

    if (partner) {
      await DeliveryPartner.updateOne({ _id: partner._id }, [
        {
          $set: {
            activeAssignments: { $add: ['$activeAssignments', 1] },
            availability: {
              $cond: [{ $eq: ['$availability', 'available'] }, 'busy', '$availability'],
            },
          },
        },
      ]);
    }

    await audit(req, 'delivery_dispatch.resolve', { type: 'delivery_assignment', id: assignment._id }, {
      reason: resolutionNote,
      meta: { code: assignment.code, reassignPartnerId, status: assignment.status },
    });
    res.json(assignment);
  },
);

// -- Earnings, Wallet Ledger, Cash Controls, Delivery Fees & Withdrawals --

adminDeliveryRouter.get(
  '/earnings',
  requireAnyPermission(P.FINANCE_MANAGE, P.ORDERS_READ),
  apiDoc({ summary: 'Aggregate rider earnings, completed deliveries and COD cash in hand' }),
  validate({
    query: {
      ...pageQuery,
      partnerId: objectId.optional(),
      city: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, partnerId, city } = req.valid.query;
    const filter = {
      ...(partnerId && { _id: partnerId }),
      ...(city && { city: new RegExp(`^${escapeRegex(city)}$`, 'i') }),
    };

    const aggMatch = {
      ...(partnerId && { _id: new mongoose.Types.ObjectId(partnerId) }),
      ...(city && { city: new RegExp(`^${escapeRegex(city)}$`, 'i') }),
    };

    const [settings, paged, partnerAgg] = await Promise.all([
      getSettings(),
      paginate(DeliveryPartner, filter, {
        page,
        limit,
        sort: { completedDeliveries: -1, createdAt: -1 },
        select: 'name phone city status availability walletBalancePaise cashInHandPaise pocketBalancePaise activeAssignments completedDeliveries',
      }),
      DeliveryPartner.aggregate([
        ...(Object.keys(aggMatch).length ? [{ $match: aggMatch }] : []),
        {
          $group: {
            _id: null,
            totalPartners: { $sum: 1 },
            totalDeliveries: { $sum: '$completedDeliveries' },
            totalWalletBalancePaise: { $sum: '$walletBalancePaise' },
            totalCashInHandPaise: { $sum: '$cashInHandPaise' },
          },
        },
      ]),
    ]);

    const matchingPartnerIds =
      partnerId || city
        ? (await DeliveryPartner.find(filter).select('_id').lean()).map((p) => p._id)
        : null;

    const [ledgerAgg, globalLedgerAgg, overLimitCount] = await Promise.all([
      paged.items.length
        ? RiderWalletEntry.aggregate([
            { $match: { partner: { $in: paged.items.map((p) => p._id) } } },
            {
              $group: {
                _id: { partner: '$partner', type: '$type' },
                totalPaise: { $sum: '$amountPaise' },
              },
            },
          ])
        : [],
      RiderWalletEntry.aggregate([
        ...(matchingPartnerIds ? [{ $match: { partner: { $in: matchingPartnerIds } } }] : []),
        { $group: { _id: '$type', totalPaise: { $sum: '$amountPaise' } } },
      ]),
      DeliveryPartner.countDocuments({ ...filter, cashInHandPaise: { $gt: settings.globalCodLimitPaise } }),
    ]);

    const byPartner = new Map();
    for (const row of ledgerAgg) {
      const pid = String(row._id.partner);
      if (!byPartner.has(pid)) byPartner.set(pid, {});
      byPartner.get(pid)[row._id.type] = row.totalPaise;
    }

    const globalByType = Object.fromEntries(globalLedgerAgg.map((r) => [r._id, r.totalPaise]));
    const totals = partnerAgg[0] ?? {
      totalPartners: paged.total,
      totalDeliveries: 0,
      totalWalletBalancePaise: 0,
      totalCashInHandPaise: 0,
    };

    const items = paged.items.map((p) => {
      const stats = byPartner.get(String(p._id)) ?? {};
      return {
        ...p,
        codLimitExceeded: p.cashInHandPaise > settings.globalCodLimitPaise,
        totalEarnedPaise: stats.earning ?? 0,
        totalCodCollectedPaise: stats.cod_collection ?? 0,
        totalCashDepositedPaise: Math.abs(stats.cash_deposit ?? 0),
        totalWithdrawnPaise: Math.abs(stats.withdrawal ?? 0),
      };
    });

    res.json({
      summary: {
        totalPartners: paged.total,
        totalDeliveries: totals.totalDeliveries,
        totalWalletBalancePaise: totals.totalWalletBalancePaise,
        totalCashInHandPaise: totals.totalCashInHandPaise,
        totalEarnedPaise: globalByType.earning ?? 0,
        totalCodCollectedPaise: globalByType.cod_collection ?? 0,
        totalCashDepositedPaise: Math.abs(globalByType.cash_deposit ?? 0),
        totalWithdrawnPaise: Math.abs(globalByType.withdrawal ?? 0),
        partnersOverCodLimit: overLimitCount,
        globalCodLimitPaise: settings.globalCodLimitPaise,
      },
      items,
      page: paged.page,
      limit: paged.limit,
      total: paged.total,
      pages: paged.pages,
    });
  },
);

adminDeliveryRouter.get(
  '/wallet-ledger',
  requireAnyPermission(P.ORDERS_READ, P.FINANCE_MANAGE),
  apiDoc({ summary: 'List rider wallet ledger entries' }),
  validate({
    query: {
      ...pageQuery,
      partnerId: objectId.optional(),
      type: z.enum(WALLET_ENTRY_TYPES).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, partnerId, type } = req.valid.query;
    const filter = {
      ...(partnerId && { partner: partnerId }),
      ...(type && { type }),
    };
    res.json(
      await paginate(RiderWalletEntry, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'partner', select: 'name phone' },
          { path: 'assignment', select: 'code status' },
          { path: 'by', select: 'name email' },
        ],
      }),
    );
  },
);

adminDeliveryRouter.post(
  '/wallet-ledger/adjust',
  requirePermission(P.FINANCE_MANAGE),
  apiDoc({ summary: 'Record a rider COD cash deposit or wallet balance adjustment' }),
  validate({
    body: {
      partnerId: objectId,
      type: z.enum(['cash_deposit', 'adjustment']),
      amountPaise: z.number().int().refine((v) => v !== 0, 'amountPaise must be non-zero'),
      note: z.string().trim().min(2).max(500),
    },
  }),
  async (req, res) => {
    const { partnerId, type, amountPaise, note } = req.valid.body;
    const existing = await DeliveryPartner.findById(partnerId).select('_id cashInHandPaise walletBalancePaise').lean();
    if (!existing) throw notFound('Delivery partner');

    let updatedPartner;
    let entryAmount;
    let balanceAfterPaise;

    if (type === 'cash_deposit') {
      if (amountPaise <= 0) throw badRequest('cash_deposit amountPaise must be a positive integer');
      updatedPartner = await DeliveryPartner.findOneAndUpdate(
        { _id: partnerId, cashInHandPaise: { $gte: amountPaise } },
        { $inc: { cashInHandPaise: -amountPaise } },
        { new: true },
      );
      if (!updatedPartner) {
        throw conflict('Cash deposit exceeds rider cash in hand');
      }
      entryAmount = -amountPaise;
      balanceAfterPaise = updatedPartner.cashInHandPaise;
    } else {
      const guard = amountPaise < 0 ? { walletBalancePaise: { $gte: Math.abs(amountPaise) } } : {};
      updatedPartner = await DeliveryPartner.findOneAndUpdate(
        { _id: partnerId, ...guard },
        { $inc: { walletBalancePaise: amountPaise } },
        { new: true },
      );
      if (!updatedPartner) {
        throw conflict('Insufficient wallet balance for negative adjustment');
      }
      entryAmount = amountPaise;
      balanceAfterPaise = updatedPartner.walletBalancePaise;
    }

    const entry = await RiderWalletEntry.create({
      partner: partnerId,
      type,
      amountPaise: entryAmount,
      balanceAfterPaise,
      note,
      by: req.user._id,
    });

    await audit(req, 'delivery_wallet.adjust', { type: 'delivery_partner', id: updatedPartner._id }, {
      reason: note,
      meta: {
        type,
        amountPaise: entryAmount,
        entryId: String(entry._id),
        walletBalancePaise: updatedPartner.walletBalancePaise,
        cashInHandPaise: updatedPartner.cashInHandPaise,
      },
    });

    res.status(201).json({ entry, partner: updatedPartner });
  },
);

adminDeliveryRouter.get(
  '/cash-controls',
  requirePermission(P.FINANCE_MANAGE),
  apiDoc({ summary: 'Get delivery COD cash controls and withdrawal thresholds' }),
  async (_req, res) => {
    const settings = await getSettings();
    res.json({
      globalCodLimitPaise: settings.globalCodLimitPaise,
      maxCodOrderPaise: settings.maxCodOrderPaise,
      minWithdrawalPaise: settings.minWithdrawalPaise,
    });
  },
);

adminDeliveryRouter.put(
  '/cash-controls',
  requirePermission(P.FINANCE_MANAGE),
  apiDoc({ summary: 'Update delivery COD cash controls and withdrawal thresholds' }),
  validate({
    body: {
      globalCodLimitPaise: z.number().int().min(0).max(100_000_000).optional(),
      maxCodOrderPaise: z.number().int().min(0).max(100_000_000).optional(),
      minWithdrawalPaise: z.number().int().min(0).max(10_000_000).optional(),
      reason: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { reason, ...update } = req.valid.body;
    if (!Object.keys(update).length) {
      throw badRequest('Provide at least one cash control setting to update');
    }
    const settings = await DeliverySettings.findOneAndUpdate(
      { key: 'delivery' },
      { $set: { ...update, key: 'delivery', updatedBy: req.user._id } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    await audit(req, 'delivery_settings.cash_controls', { type: 'delivery_settings', id: settings._id }, {
      reason,
      meta: update,
    });
    res.json({
      globalCodLimitPaise: settings.globalCodLimitPaise,
      maxCodOrderPaise: settings.maxCodOrderPaise,
      minWithdrawalPaise: settings.minWithdrawalPaise,
    });
  },
);

adminDeliveryRouter.get(
  '/fees',
  requirePermission(P.FINANCE_MANAGE),
  apiDoc({ summary: 'Get delivery fee rules and emergency helpline' }),
  async (_req, res) => {
    const settings = await getSettings();
    res.json({
      baseFeePaise: settings.baseFeePaise,
      perKmPaise: settings.perKmPaise,
      freeDeliveryAbovePaise: settings.freeDeliveryAbovePaise,
      platformFeePaise: settings.platformFeePaise,
      packagingFeePaise: settings.packagingFeePaise,
      emergencyPhone: settings.emergencyPhone,
    });
  },
);

adminDeliveryRouter.put(
  '/fees',
  requirePermission(P.FINANCE_MANAGE),
  apiDoc({ summary: 'Update delivery fee rules and emergency helpline' }),
  validate({
    body: {
      baseFeePaise: z.number().int().min(0).max(1_000_000).optional(),
      perKmPaise: z.number().int().min(0).max(100_000).optional(),
      freeDeliveryAbovePaise: z.number().int().min(0).max(100_000_000).optional(),
      platformFeePaise: z.number().int().min(0).max(100_000).optional(),
      packagingFeePaise: z.number().int().min(0).max(100_000).optional(),
      emergencyPhone: z.string().trim().max(30).optional(),
      reason: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { reason, ...update } = req.valid.body;
    if (!Object.keys(update).length) {
      throw badRequest('Provide at least one fee setting to update');
    }
    const settings = await DeliverySettings.findOneAndUpdate(
      { key: 'delivery' },
      { $set: { ...update, key: 'delivery', updatedBy: req.user._id } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
    await audit(req, 'delivery_settings.fees', { type: 'delivery_settings', id: settings._id }, {
      reason,
      meta: update,
    });
    res.json({
      baseFeePaise: settings.baseFeePaise,
      perKmPaise: settings.perKmPaise,
      freeDeliveryAbovePaise: settings.freeDeliveryAbovePaise,
      platformFeePaise: settings.platformFeePaise,
      packagingFeePaise: settings.packagingFeePaise,
      emergencyPhone: settings.emergencyPhone,
    });
  },
);

adminDeliveryRouter.get(
  '/withdrawals',
  requireAnyPermission(P.FINANCE_MANAGE, P.ORDERS_READ),
  apiDoc({ summary: 'List rider withdrawal requests' }),
  validate({
    query: {
      ...pageQuery,
      status: z.enum(WITHDRAWAL_STATUSES).optional(),
      partnerId: objectId.optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, status, partnerId } = req.valid.query;
    const filter = {
      ...(status && { status }),
      ...(partnerId && { partner: partnerId }),
    };
    res.json(
      await paginate(RiderWithdrawal, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'partner', select: 'name phone walletBalancePaise' },
          { path: 'reviewedBy', select: 'name email' },
        ],
      }),
    );
  },
);

adminDeliveryRouter.post(
  '/withdrawals',
  requireAnyPermission(P.FINANCE_MANAGE, P.ORDERS_MANAGE),
  apiDoc({ summary: 'Create a rider withdrawal request and hold funds from wallet balance' }),
  validate({
    body: {
      partnerId: objectId,
      amountPaise: z.number().int().min(1),
      bankLast4: z.string().regex(/^\d{4}$/, 'bankLast4 must be 4 digits').optional(),
      note: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { partnerId, amountPaise, bankLast4, note } = req.valid.body;
    const settings = await getSettings();
    if (amountPaise < settings.minWithdrawalPaise) {
      throw badRequest(`Minimum withdrawal amount is ${settings.minWithdrawalPaise} paise`);
    }

    const exists = await DeliveryPartner.exists({ _id: partnerId });
    if (!exists) throw notFound('Delivery partner');

    const updatedPartner = await DeliveryPartner.findOneAndUpdate(
      { _id: partnerId, walletBalancePaise: { $gte: amountPaise } },
      { $inc: { walletBalancePaise: -amountPaise } },
      { new: true },
    );
    if (!updatedPartner) {
      throw conflict('Insufficient wallet balance for withdrawal');
    }

    const withdrawal = await RiderWithdrawal.create({
      partner: partnerId,
      amountPaise,
      status: 'pending',
      ...(bankLast4 && { bankLast4 }),
      ...(note && { note }),
    });

    await RiderWalletEntry.create({
      partner: partnerId,
      type: 'withdrawal',
      amountPaise: -amountPaise,
      balanceAfterPaise: updatedPartner.walletBalancePaise,
      note: note ?? `Withdrawal request ${withdrawal._id}`,
      by: req.user._id,
    });

    await audit(req, 'delivery_withdrawal.create', { type: 'rider_withdrawal', id: withdrawal._id }, {
      reason: note,
      meta: { partnerId, amountPaise, walletBalanceAfterPaise: updatedPartner.walletBalancePaise },
    });

    res.status(201).json(withdrawal);
  },
);

const WITHDRAWAL_FLOW = {
  approve: { from: ['pending'], to: 'approved' },
  mark_paid: { from: ['pending', 'approved'], to: 'paid' },
  reject: { from: ['pending', 'approved'], to: 'rejected' },
};

adminDeliveryRouter.post(
  '/withdrawals/:id/decision',
  requirePermission(P.FINANCE_MANAGE),
  apiDoc({ summary: 'Approve, mark paid or reject a rider withdrawal request' }),
  validate({
    body: {
      action: z.enum(Object.keys(WITHDRAWAL_FLOW)),
      utr: z.string().trim().min(3).max(80).optional(),
      note: z.string().trim().max(500).optional(),
    },
  }),
  async (req, res) => {
    const { action, utr, note } = req.valid.body;
    const rule = WITHDRAWAL_FLOW[action];
    if (action === 'mark_paid' && !utr) {
      throw badRequest('UTR reference is required to mark withdrawal as paid');
    }

    const withdrawal = await RiderWithdrawal.findOneAndUpdate(
      { _id: req.valid.params.id, status: { $in: rule.from } },
      {
        $set: {
          status: rule.to,
          ...(utr && { utr }),
          ...(note && { note }),
          reviewedBy: req.user._id,
          reviewedAt: new Date(),
        },
      },
      { new: true },
    );

    if (!withdrawal) {
      const existing = await RiderWithdrawal.findById(req.valid.params.id).select('status').lean();
      if (!existing) throw notFound('Withdrawal');
      throw conflict(`Cannot ${action.replace('_', ' ')} a ${existing.status} withdrawal`);
    }

    if (action === 'reject') {
      const updatedPartner = await DeliveryPartner.findOneAndUpdate(
        { _id: withdrawal.partner },
        { $inc: { walletBalancePaise: withdrawal.amountPaise } },
        { new: true },
      );
      if (updatedPartner) {
        await RiderWalletEntry.create({
          partner: withdrawal.partner,
          type: 'adjustment',
          amountPaise: withdrawal.amountPaise,
          balanceAfterPaise: updatedPartner.walletBalancePaise,
          note: note ?? `Withdrawal rejected refund (${withdrawal._id})`,
          by: req.user._id,
        });
      }
    }

    await audit(req, 'delivery_withdrawal.decision', { type: 'rider_withdrawal', id: withdrawal._id }, {
      reason: note,
      meta: { action, utr, status: withdrawal.status, amountPaise: withdrawal.amountPaise },
    });

    res.json(withdrawal);
  },
);
