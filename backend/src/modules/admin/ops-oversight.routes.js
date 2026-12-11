import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requirePermission } from '../../common/auth.js';
import { notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { PERMISSIONS } from '../../common/roles.js';
import { currentTenant } from '../../common/tenancy.js';
import { escapeRegex, objectId, pageQuery, validate } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { ACTIVE_STATUSES, BOOKING_STATUSES, Booking } from '../bookings/booking.model.js';
import { Category } from '../categories/category.model.js';
import { STAFF_ROLES, VendorStaff } from '../operations/operations.model.js';
import { ReturnRequest } from '../shop/aftercare.model.js';
import { DEFAULT_LOW_STOCK, Product, STOCK_REASONS, ShopOrder, StockMovement } from '../shop/shop.model.js';
import { Vendor } from '../vendors/vendor.model.js';

export const adminOpsOversightRouter = Router();

const oid = (id) => new mongoose.Types.ObjectId(String(id));

// ---- Workers / Vendor Staff Oversight (ADM-022) ----

adminOpsOversightRouter.get(
  '/workers',
  requirePermission(PERMISSIONS.VENDORS_READ),
  apiDoc({ summary: 'List vendor staff workers across vendors' }),
  validate({
    query: {
      ...pageQuery,
      vendor: objectId.optional(),
      role: z.enum(STAFF_ROLES).optional(),
      status: z.enum(['active', 'inactive']).optional(),
      q: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, vendor, role, status, q } = req.valid.query;
    const like = q ? { $regex: escapeRegex(q), $options: 'i' } : null;
    const filter = {
      ...(vendor && { vendor }),
      ...(role && { role }),
      ...(status && { active: status === 'active' }),
      ...(like && { $or: [{ name: like }, { phone: like }, { email: like }, { title: like }] }),
    };
    res.json(
      await paginate(VendorStaff, filter, {
        page,
        limit,
        sort: { createdAt: -1 },
        populate: [
          { path: 'vendor', select: 'businessName address.city status' },
          { path: 'user', select: 'name phone email' },
        ],
      }),
    );
  },
);

adminOpsOversightRouter.get(
  '/vendors/:id/staff',
  requirePermission(PERMISSIONS.VENDORS_READ),
  apiDoc({ summary: 'List staff members for a specific vendor' }),
  validate({
    query: {
      ...pageQuery,
      role: z.enum(STAFF_ROLES).optional(),
      status: z.enum(['active', 'inactive']).optional(),
    },
  }),
  async (req, res) => {
    const vendor = await Vendor.findById(req.valid.params.id).select('_id businessName status address.city').lean();
    if (!vendor) throw notFound('Vendor');
    const { page, limit, role, status } = req.valid.query;
    const filter = {
      vendor: vendor._id,
      ...(role && { role }),
      ...(status && { active: status === 'active' }),
    };
    const result = await paginate(VendorStaff, filter, {
      page,
      limit,
      sort: { createdAt: -1 },
      populate: [{ path: 'user', select: 'name phone email' }],
    });
    res.json({ vendor, ...result });
  },
);

adminOpsOversightRouter.get(
  '/worker-jobs',
  requirePermission(PERMISSIONS.VENDORS_READ),
  apiDoc({ summary: 'List bookings assigned to vendor staff' }),
  validate({
    query: {
      ...pageQuery,
      vendorId: objectId.optional(),
      staffId: objectId.optional(),
      status: z.enum(BOOKING_STATUSES).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, vendorId, staffId, status, from, to } = req.valid.query;
    const filter = {
      assignedStaff: staffId ?? { $ne: null },
      ...(vendorId && { vendor: vendorId }),
      ...(status && { status }),
      ...((from || to) && { scheduledAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } }),
    };
    res.json(
      await paginate(Booking, filter, {
        page,
        limit,
        sort: { scheduledAt: -1 },
        select: '-statusHistory',
        populate: [
          { path: 'vendor', select: 'businessName address.city' },
          { path: 'assignedStaff', select: 'name role phone title' },
          { path: 'user', select: 'name phone' },
          { path: 'pet', select: 'name species' },
        ],
      }),
    );
  },
);

adminOpsOversightRouter.get(
  '/worker-analytics',
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  apiDoc({ summary: 'Aggregate job outcomes and revenue per vendor staff member' }),
  validate({
    query: {
      ...pageQuery,
      vendorId: objectId.optional(),
      role: z.enum(STAFF_ROLES).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, vendorId, role, from, to } = req.valid.query;
    const tenant = currentTenant();
    const staffMatch = {
      ...(vendorId && { vendor: oid(vendorId) }),
      ...(role && { role }),
    };
    const dateExpr = [
      ...(from ? [{ $gte: ['$scheduledAt', from] }] : []),
      ...(to ? [{ $lte: ['$scheduledAt', to] }] : []),
    ];

    const rows = await VendorStaff.aggregate([
      { $match: staffMatch },
      {
        $lookup: {
          from: 'vendors',
          let: { vendorId: '$vendor' },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ['$tenant', tenant] }, { $eq: ['$_id', '$$vendorId'] }] } } },
            { $project: { businessName: 1, 'address.city': 1 } },
          ],
          as: 'vendorDoc',
        },
      },
      { $unwind: { path: '$vendorDoc', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'bookings',
          let: { staffId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [{ $eq: ['$tenant', tenant] }, { $eq: ['$assignedStaff', '$$staffId'] }, ...dateExpr],
                },
              },
            },
            {
              $project: {
                status: 1,
                pricePaise: { $ifNull: ['$serviceSnapshot.pricePaise', 0] },
                paidPaise: {
                  $cond: [{ $eq: ['$payment.status', 'paid'] }, { $ifNull: ['$payment.amountPaise', 0] }, 0],
                },
              },
            },
          ],
          as: 'jobs',
        },
      },
      {
        $project: {
          _id: 0,
          staffId: '$_id',
          name: 1,
          phone: 1,
          role: 1,
          active: 1,
          vendor: {
            _id: '$vendor',
            businessName: '$vendorDoc.businessName',
            city: '$vendorDoc.address.city',
          },
          totalJobs: { $size: '$jobs' },
          completed: { $size: { $filter: { input: '$jobs', as: 'j', cond: { $eq: ['$$j.status', 'completed'] } } } },
          cancelled: { $size: { $filter: { input: '$jobs', as: 'j', cond: { $eq: ['$$j.status', 'cancelled'] } } } },
          noShow: { $size: { $filter: { input: '$jobs', as: 'j', cond: { $eq: ['$$j.status', 'no_show'] } } } },
          activeJobs: { $size: { $filter: { input: '$jobs', as: 'j', cond: { $in: ['$$j.status', ACTIVE_STATUSES] } } } },
          revenuePaise: {
            $sum: {
              $map: {
                input: { $filter: { input: '$jobs', as: 'j', cond: { $eq: ['$$j.status', 'completed'] } } },
                as: 'c',
                in: '$$c.pricePaise',
              },
            },
          },
          paidPaise: { $sum: '$jobs.paidPaise' },
        },
      },
      { $sort: { revenuePaise: -1, completed: -1, name: 1 } },
    ]);

    const items = rows.slice((page - 1) * limit, page * limit).map((r) => ({
      ...r,
      completionRate: r.totalJobs > 0 ? Math.round((r.completed / r.totalJobs) * 1000) / 10 : 0,
    }));

    const summary = rows.reduce(
      (acc, r) => ({
        workers: acc.workers + 1,
        totalJobs: acc.totalJobs + r.totalJobs,
        completed: acc.completed + r.completed,
        cancelled: acc.cancelled + r.cancelled,
        noShow: acc.noShow + r.noShow,
        revenuePaise: acc.revenuePaise + r.revenuePaise,
      }),
      { workers: 0, totalJobs: 0, completed: 0, cancelled: 0, noShow: 0, revenuePaise: 0 },
    );

    res.json({
      items,
      page,
      limit,
      total: rows.length,
      pages: Math.ceil(rows.length / limit),
      summary,
    });
  },
);

// ---- Admin Inventory, Stock Movements & Seller POS Analytics (ADM-036) ----

async function adminVariantRows({ sellerId, filter, q } = {}) {
  const tenant = currentTenant();
  const lowAt = { $ifNull: ['$variants.lowStockAt', DEFAULT_LOW_STOCK] };
  const pattern = q ? { $regex: escapeRegex(q), $options: 'i' } : null;
  return Product.aggregate([
    {
      $match: {
        ...(sellerId && { seller: oid(sellerId) }),
        status: { $ne: 'archived' },
        ...(pattern && { $or: [{ name: pattern }, { brand: pattern }, { 'variants.sku': pattern }] }),
      },
    },
    {
      $lookup: {
        from: 'vendors',
        let: { sellerId: '$seller' },
        pipeline: [
          { $match: { $expr: { $and: [{ $eq: ['$tenant', tenant] }, { $eq: ['$_id', '$$sellerId'] }] } } },
          { $project: { businessName: 1 } },
        ],
        as: 'sellerDoc',
      },
    },
    { $unwind: { path: '$sellerDoc', preserveNullAndEmptyArrays: true } },
    { $unwind: '$variants' },
    ...(filter === 'out' ? [{ $match: { 'variants.stock': 0 } }] : []),
    ...(filter === 'low' ? [{ $match: { $expr: { $and: [{ $gt: ['$variants.stock', 0] }, { $lte: ['$variants.stock', lowAt] }] } } }] : []),
    { $sort: { 'variants.stock': 1, name: 1, 'variants.sku': 1 } },
    {
      $project: {
        _id: 0,
        productId: '$_id',
        sellerId: '$seller',
        sellerName: '$sellerDoc.businessName',
        name: 1,
        slug: 1,
        brand: 1,
        status: 1,
        sku: '$variants.sku',
        label: '$variants.label',
        stock: '$variants.stock',
        lowStockAt: lowAt,
        mrpPaise: '$variants.mrpPaise',
        pricePaise: '$variants.pricePaise',
      },
    },
  ]);
}

adminOpsOversightRouter.get(
  '/shop/inventory',
  requirePermission(PERMISSIONS.ORDERS_READ),
  apiDoc({ summary: 'Cross-seller variant inventory with low and out-of-stock filters' }),
  validate({
    query: {
      ...pageQuery,
      sellerId: objectId.optional(),
      filter: z.enum(['low', 'out']).optional(),
      q: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, sellerId, filter, q } = req.valid.query;
    const rows = await adminVariantRows({ sellerId, filter, q });
    const all = filter || q ? await adminVariantRows({ sellerId }) : rows;
    res.json({
      items: rows.slice((page - 1) * limit, page * limit),
      page,
      limit,
      total: rows.length,
      pages: Math.ceil(rows.length / limit),
      counts: {
        all: all.length,
        low: all.filter((r) => r.stock > 0 && r.stock <= r.lowStockAt).length,
        out: all.filter((r) => r.stock === 0).length,
      },
    });
  },
);

adminOpsOversightRouter.get(
  '/shop/stock-movements',
  requirePermission(PERMISSIONS.ORDERS_READ),
  apiDoc({ summary: 'Query marketplace stock movements across sellers' }),
  validate({
    query: {
      ...pageQuery,
      productId: objectId.optional(),
      sellerId: objectId.optional(),
      reason: z.enum(STOCK_REASONS).optional(),
      sku: z.string().trim().max(60).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, productId, sellerId, reason, sku, from, to } = req.valid.query;
    const filter = {
      ...(productId && { product: productId }),
      ...(sellerId && { seller: sellerId }),
      ...(reason && { reason }),
      ...(sku && { sku }),
      ...((from || to) && { createdAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } }),
    };
    res.json(
      await paginate(StockMovement, filter, {
        page,
        limit,
        sort: { createdAt: -1, _id: -1 },
        populate: [
          { path: 'product', select: 'name slug' },
          { path: 'seller', select: 'businessName' },
          { path: 'by', select: 'name' },
        ],
      }),
    );
  },
);

adminOpsOversightRouter.get(
  '/shop/seller-pos-analytics',
  requirePermission(PERMISSIONS.ORDERS_READ),
  apiDoc({ summary: 'Aggregate product counts, GMV, and returns per marketplace seller' }),
  validate({
    query: {
      ...pageQuery,
      sellerId: objectId.optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, sellerId, from, to } = req.valid.query;
    const sellerObjId = sellerId ? oid(sellerId) : null;
    const dateFilter = from || to ? { createdAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {};

    const [productStats, orderStats, returnStats] = await Promise.all([
      Product.aggregate([
        { $match: { status: { $ne: 'archived' }, ...(sellerObjId && { seller: sellerObjId }) } },
        {
          $group: {
            _id: '$seller',
            productCount: { $sum: 1 },
            activeProductCount: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
            totalStockUnits: { $sum: { $sum: '$variants.stock' } },
          },
        },
      ]),
      ShopOrder.aggregate([
        { $match: { ...dateFilter, status: { $nin: ['pending_payment', 'cancelled'] } } },
        { $unwind: '$items' },
        ...(sellerObjId ? [{ $match: { 'items.seller': sellerObjId } }] : []),
        {
          $group: {
            _id: { seller: '$items.seller', order: '$_id' },
            units: { $sum: { $cond: ['$items.cancelled', 0, '$items.qty'] } },
            gmvPaise: { $sum: { $cond: ['$items.cancelled', 0, { $multiply: ['$items.pricePaise', '$items.qty'] }] } },
            cancelledUnits: { $sum: { $cond: ['$items.cancelled', '$items.qty', 0] } },
            cancelledPaise: { $sum: { $cond: ['$items.cancelled', { $multiply: ['$items.pricePaise', '$items.qty'] }, 0] } },
          },
        },
        {
          $group: {
            _id: '$_id.seller',
            orderCount: { $sum: { $cond: [{ $gt: ['$units', 0] }, 1, 0] } },
            unitsSold: { $sum: '$units' },
            gmvPaise: { $sum: '$gmvPaise' },
            cancelledUnits: { $sum: '$cancelledUnits' },
            cancelledPaise: { $sum: '$cancelledPaise' },
          },
        },
      ]),
      ReturnRequest.aggregate([
        { $match: { ...dateFilter, ...(sellerObjId && { seller: sellerObjId }), status: { $nin: ['rejected', 'cancelled'] } } },
        { $unwind: '$items' },
        {
          $group: {
            _id: '$seller',
            returnIds: { $addToSet: '$_id' },
            returnedUnits: { $sum: '$items.qty' },
            returnedPaise: { $sum: { $multiply: ['$items.pricePaise', '$items.qty'] } },
          },
        },
        {
          $project: {
            returnCount: { $size: '$returnIds' },
            returnedUnits: 1,
            returnedPaise: 1,
          },
        },
      ]),
    ]);

    const sellerIds = new Set([
      ...productStats.map((r) => String(r._id)),
      ...orderStats.map((r) => String(r._id)),
      ...returnStats.map((r) => String(r._id)),
    ]);

    const vendorFilter = sellerObjId
      ? { _id: sellerObjId }
      : { $or: [{ _id: { $in: [...sellerIds].map(oid) } }, { 'seller.status': { $in: ['submitted', 'approved', 'suspended'] } }] };

    const vendors = await Vendor.find(vendorFilter).select('businessName address.city seller.status').lean();
    const byId = (arr) => new Map(arr.map((r) => [String(r._id), r]));
    const productsBySeller = byId(productStats);
    const ordersBySeller = byId(orderStats);
    const returnsBySeller = byId(returnStats);

    const rows = vendors
      .map((v) => {
        const id = String(v._id);
        const p = productsBySeller.get(id);
        const o = ordersBySeller.get(id);
        const ret = returnsBySeller.get(id);
        const gmvPaise = o?.gmvPaise ?? 0;
        const returnedPaise = ret?.returnedPaise ?? 0;
        return {
          sellerId: v._id,
          businessName: v.businessName,
          city: v.address?.city ?? null,
          sellerStatus: v.seller?.status ?? 'none',
          productCount: p?.productCount ?? 0,
          activeProductCount: p?.activeProductCount ?? 0,
          totalStockUnits: p?.totalStockUnits ?? 0,
          orderCount: o?.orderCount ?? 0,
          unitsSold: o?.unitsSold ?? 0,
          gmvPaise,
          cancelledUnits: o?.cancelledUnits ?? 0,
          cancelledPaise: o?.cancelledPaise ?? 0,
          returnCount: ret?.returnCount ?? 0,
          returnedUnits: ret?.returnedUnits ?? 0,
          returnedPaise,
          netGmvPaise: gmvPaise - returnedPaise,
        };
      })
      .sort((a, b) => b.gmvPaise - a.gmvPaise || b.productCount - a.productCount || a.businessName.localeCompare(b.businessName));

    const totals = rows.reduce(
      (acc, r) => ({
        sellers: acc.sellers + 1,
        productCount: acc.productCount + r.productCount,
        orderCount: acc.orderCount + r.orderCount,
        unitsSold: acc.unitsSold + r.unitsSold,
        gmvPaise: acc.gmvPaise + r.gmvPaise,
        returnedPaise: acc.returnedPaise + r.returnedPaise,
        netGmvPaise: acc.netGmvPaise + r.netGmvPaise,
      }),
      { sellers: 0, productCount: 0, orderCount: 0, unitsSold: 0, gmvPaise: 0, returnedPaise: 0, netGmvPaise: 0 },
    );

    res.json({
      items: rows.slice((page - 1) * limit, page * limit),
      page,
      limit,
      total: rows.length,
      pages: Math.ceil(rows.length / limit),
      totals,
    });
  },
);

// ---- Cross-Tenant Vertical Operations Oversight (ADM-049) ----

function verticalOf(category) {
  if (!category) return 'uncategorized';
  const text = `${category.slug ?? ''} ${category.name ?? ''}`.toLowerCase();
  if (/vet|clinic|doctor/.test(text)) return 'vet';
  if (/groom/.test(text)) return 'grooming';
  if (/board|daycare|hostel|kennel/.test(text)) return 'boarding';
  if (/walk|sit/.test(text)) return 'walking';
  if (/train|behav/.test(text)) return 'training';
  return category.slug ?? 'uncategorized';
}

async function bookingStatsByVendor(dateFilter = {}) {
  return Booking.aggregate([
    { $match: dateFilter },
    {
      $group: {
        _id: '$vendor',
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
        noShow: { $sum: { $cond: [{ $eq: ['$status', 'no_show'] }, 1, 0] } },
        active: { $sum: { $cond: [{ $in: ['$status', ACTIVE_STATUSES] }, 1, 0] } },
        revenuePaise: {
          $sum: { $cond: [{ $eq: ['$status', 'completed'] }, { $ifNull: ['$serviceSnapshot.pricePaise', 0] }, 0] },
        },
        gmvPaise: {
          $sum: {
            $cond: [{ $in: ['$status', ['rejected', 'cancelled']] }, 0, { $ifNull: ['$serviceSnapshot.pricePaise', 0] }],
          },
        },
        paidPaise: {
          $sum: { $cond: [{ $eq: ['$payment.status', 'paid'] }, { $ifNull: ['$payment.amountPaise', 0] }, 0] },
        },
      },
    },
  ]);
}

adminOpsOversightRouter.get(
  '/verticals/summary',
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  apiDoc({ summary: 'Booking, vendor, and revenue summary grouped by service vertical' }),
  validate({
    query: {
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    },
  }),
  async (req, res) => {
    const { from, to } = req.valid.query;
    const dateFilter = from || to ? { scheduledAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {};

    const [vendors, bookingRows, staffRows] = await Promise.all([
      Vendor.find().select('status categories').populate('categories', 'name slug').lean(),
      bookingStatsByVendor(dateFilter),
      VendorStaff.aggregate([
        { $group: { _id: '$vendor', totalStaff: { $sum: 1 }, activeStaff: { $sum: { $cond: ['$active', 1, 0] } } } },
      ]),
    ]);

    const bookingsByVendor = new Map(bookingRows.map((r) => [String(r._id), r]));
    const staffByVendor = new Map(staffRows.map((r) => [String(r._id), r]));
    const buckets = new Map();

    for (const v of vendors) {
      const primary = v.categories?.[0];
      const key = verticalOf(primary);
      if (!buckets.has(key)) {
        buckets.set(key, {
          vertical: key,
          categorySlugs: new Set(),
          vendors: { total: 0, active: 0 },
          bookings: { total: 0, completed: 0, active: 0, cancelled: 0, noShow: 0 },
          staff: { total: 0, active: 0 },
          revenuePaise: 0,
          gmvPaise: 0,
          paidPaise: 0,
        });
      }
      const b = buckets.get(key);
      if (primary?.slug) b.categorySlugs.add(primary.slug);
      b.vendors.total += 1;
      if (v.status === 'active') b.vendors.active += 1;

      const bk = bookingsByVendor.get(String(v._id));
      if (bk) {
        b.bookings.total += bk.total;
        b.bookings.completed += bk.completed;
        b.bookings.active += bk.active;
        b.bookings.cancelled += bk.cancelled;
        b.bookings.noShow += bk.noShow;
        b.revenuePaise += bk.revenuePaise;
        b.gmvPaise += bk.gmvPaise;
        b.paidPaise += bk.paidPaise;
      }

      const st = staffByVendor.get(String(v._id));
      if (st) {
        b.staff.total += st.totalStaff;
        b.staff.active += st.activeStaff;
      }
    }

    const verticals = [...buckets.values()]
      .map((b) => ({ ...b, categorySlugs: [...b.categorySlugs].sort() }))
      .sort((a, b) => b.revenuePaise - a.revenuePaise || b.bookings.total - a.bookings.total || a.vertical.localeCompare(b.vertical));

    const totals = verticals.reduce(
      (acc, v) => ({
        vendors: acc.vendors + v.vendors.total,
        activeVendors: acc.activeVendors + v.vendors.active,
        bookings: acc.bookings + v.bookings.total,
        completedBookings: acc.completedBookings + v.bookings.completed,
        revenuePaise: acc.revenuePaise + v.revenuePaise,
        gmvPaise: acc.gmvPaise + v.gmvPaise,
      }),
      { vendors: 0, activeVendors: 0, bookings: 0, completedBookings: 0, revenuePaise: 0, gmvPaise: 0 },
    );

    res.json({ verticals, totals });
  },
);

adminOpsOversightRouter.get(
  '/verticals/:vertical',
  requirePermission(PERMISSIONS.ANALYTICS_READ),
  apiDoc({ summary: 'Bookings, active vendors, and staff utilization for a specific vertical' }),
  validate({
    params: { vertical: z.string().trim().min(1).max(60).toLowerCase() },
    query: {
      ...pageQuery,
      status: z.enum(BOOKING_STATUSES).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
    },
  }),
  async (req, res) => {
    const { vertical } = req.valid.params;
    const { page, limit, status, from, to } = req.valid.query;

    const allCategories = await Category.find().select('name slug kind').lean();
    const matchedCategoryIds = new Set(
      allCategories
        .filter((c) => c.slug === vertical || verticalOf(c) === vertical)
        .map((c) => String(c._id)),
    );

    const allVendors = await Vendor.find()
      .select('businessName status categories address.city ratingAvg ratingCount')
      .populate('categories', 'name slug')
      .lean();

    const verticalVendors = allVendors.filter((v) => {
      const primary = v.categories?.[0];
      if (!primary) return vertical === 'uncategorized';
      return matchedCategoryIds.has(String(primary._id)) || verticalOf(primary) === vertical || primary.slug === vertical;
    });

    const vendorIds = verticalVendors.map((v) => v._id);
    const activeVendors = verticalVendors.filter((v) => v.status === 'active');

    const dateFilter = from || to ? { scheduledAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {};
    const bookingFilter = {
      vendor: { $in: vendorIds },
      ...(status && { status }),
      ...dateFilter,
    };

    const [bookingsPage, staffDocs, staffBookingAgg] = await Promise.all([
      vendorIds.length
        ? paginate(Booking, bookingFilter, {
            page,
            limit,
            sort: { scheduledAt: -1 },
            select: '-statusHistory',
            populate: [
              { path: 'vendor', select: 'businessName address.city' },
              { path: 'assignedStaff', select: 'name role' },
              { path: 'user', select: 'name phone' },
              { path: 'pet', select: 'name species' },
            ],
          })
        : { items: [], page, limit, total: 0, pages: 0 },
      vendorIds.length
        ? VendorStaff.find({ vendor: { $in: vendorIds } })
            .select('vendor name role active')
            .populate('vendor', 'businessName')
            .lean()
        : [],
      vendorIds.length
        ? Booking.aggregate([
            { $match: { vendor: { $in: vendorIds }, assignedStaff: { $ne: null }, ...dateFilter } },
            {
              $group: {
                _id: '$assignedStaff',
                totalJobs: { $sum: 1 },
                completedJobs: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
                revenuePaise: {
                  $sum: { $cond: [{ $eq: ['$status', 'completed'] }, { $ifNull: ['$serviceSnapshot.pricePaise', 0] }, 0] },
                },
              },
            },
          ])
        : [],
    ]);

    const aggByStaff = new Map(staffBookingAgg.map((r) => [String(r._id), r]));
    const staffBreakdown = staffDocs.map((s) => {
      const stats = aggByStaff.get(String(s._id));
      return {
        staffId: s._id,
        name: s.name,
        role: s.role,
        active: s.active,
        vendorId: s.vendor?._id ?? s.vendor,
        vendorName: s.vendor?.businessName ?? null,
        totalJobs: stats?.totalJobs ?? 0,
        completedJobs: stats?.completedJobs ?? 0,
        revenuePaise: stats?.revenuePaise ?? 0,
      };
    });

    const activeStaffCount = staffBreakdown.filter((s) => s.active).length;
    const utilizedActiveStaff = staffBreakdown.filter((s) => s.active && s.totalJobs > 0).length;
    const assignedBookings = staffBreakdown.reduce((n, s) => n + s.totalJobs, 0);
    const completedBookings = staffBreakdown.reduce((n, s) => n + s.completedJobs, 0);

    res.json({
      vertical,
      vendors: {
        total: verticalVendors.length,
        active: activeVendors.length,
        items: activeVendors,
      },
      bookings: bookingsPage,
      staffUtilization: {
        totalStaff: staffBreakdown.length,
        activeStaff: activeStaffCount,
        utilizedActiveStaff,
        utilizationRate: activeStaffCount > 0 ? Math.round((utilizedActiveStaff / activeStaffCount) * 1000) / 10 : 0,
        assignedBookings,
        completedBookings,
        staff: staffBreakdown,
      },
    });
  },
);
