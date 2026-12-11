import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../common/auth.js';
import { badRequest, conflict, notFound } from '../../common/errors.js';
import { paginate } from '../../common/paginate.js';
import { PERMISSIONS } from '../../common/roles.js';
import { escapeRegex, objectId, pageQuery, validate } from '../../common/validate.js';
import { apiDoc } from '../../docs/api-doc.js';
import { audit } from '../audit/audit.model.js';
import { notify } from '../notifications/notify.js';
import { Vendor } from '../vendors/vendor.model.js';
import { Product } from './shop.model.js';

const router = Router();

const APPROVAL_STATUSES = ['pending', 'approved', 'rejected'];

router.get(
  '/approvals',
  requirePermission(PERMISSIONS.ORDERS_READ),
  apiDoc({ summary: 'List marketplace products for approval review' }),
  validate({
    query: {
      ...pageQuery,
      approvalStatus: z.enum(APPROVAL_STATUSES).optional(),
      status: z.enum(APPROVAL_STATUSES).optional(),
      seller: objectId.optional(),
      q: z.string().trim().max(80).optional(),
    },
  }),
  async (req, res) => {
    const { page, limit, approvalStatus, status, seller, q } = req.valid.query;
    const effectiveApproval = approvalStatus ?? status;
    const rx = q ? { $regex: escapeRegex(q), $options: 'i' } : null;
    const baseFilter = {
      status: { $ne: 'archived' },
      ...(seller && { seller }),
      ...(rx && { $or: [{ name: rx }, { brand: rx }, { 'variants.sku': q }] }),
    };
    const filter = {
      ...baseFilter,
      ...(effectiveApproval && { approvalStatus: effectiveApproval }),
    };

    const [result, pendingCount, approvedCount, rejectedCount] = await Promise.all([
      paginate(Product, filter, {
        page,
        limit,
        sort: { updatedAt: -1 },
        select: 'name slug brand status approvalStatus approvalReason approvedBy approvedAt seller category pricePaise mrpPaise inStock images variants addons updatedAt createdAt',
        populate: [
          { path: 'seller', select: 'businessName address.city' },
          { path: 'category', select: 'name slug' },
          { path: 'approvedBy', select: 'name email' },
        ],
      }),
      Product.countDocuments({ ...baseFilter, approvalStatus: 'pending' }),
      Product.countDocuments({ ...baseFilter, approvalStatus: 'approved' }),
      Product.countDocuments({ ...baseFilter, approvalStatus: 'rejected' }),
    ]);

    res.json({
      ...result,
      counts: {
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
        all: pendingCount + approvedCount + rejectedCount,
      },
    });
  },
);

router.post(
  '/products/:id/approve',
  requirePermission(PERMISSIONS.ORDERS_MANAGE),
  apiDoc({ summary: 'Approve a marketplace product listing' }),
  validate({
    body: {
      reason: z.string().trim().max(500).optional(),
      note: z.string().trim().max(500).optional(),
      activate: z.boolean().optional(),
    },
  }),
  async (req, res) => {
    const product = await Product.findOne({ _id: req.valid.params.id, status: { $ne: 'archived' } });
    if (!product) throw notFound('Product');
    if (product.status === 'blocked') throw conflict('Unblock the product before approving it');

    const note = req.valid.body.reason ?? req.valid.body.note;
    product.approvalStatus = 'approved';
    product.approvalReason = note;
    product.approvedBy = req.user._id;
    product.approvedAt = new Date();
    if (req.valid.body.activate && product.status === 'draft') {
      product.status = 'active';
    }
    await product.save();

    await audit(req, 'product.approve', { type: 'product', id: product._id }, { reason: note });
    const vendor = await Vendor.findById(product.seller).select('owner').lean();
    if (vendor?.owner) {
      await notify([vendor.owner], {
        type: 'seller.product_approved',
        title: `${product.name} was approved`,
        body: note ?? 'Your product listing is approved.',
        data: { productId: String(product._id) },
      });
    }
    res.json(product);
  },
);

router.post(
  '/products/:id/reject',
  requirePermission(PERMISSIONS.ORDERS_MANAGE),
  apiDoc({ summary: 'Reject a marketplace product listing with a reason' }),
  validate({
    body: {
      reason: z.string().trim().min(3).max(500).optional(),
      note: z.string().trim().min(3).max(500).optional(),
    },
  }),
  async (req, res) => {
    const why = req.valid.body.reason ?? req.valid.body.note;
    if (!why) throw badRequest('Give a reason for rejecting this product');
    const product = await Product.findOne({ _id: req.valid.params.id, status: { $ne: 'archived' } });
    if (!product) throw notFound('Product');

    product.approvalStatus = 'rejected';
    product.approvalReason = why;
    product.approvedBy = req.user._id;
    product.approvedAt = new Date();
    await product.save();

    await audit(req, 'product.reject', { type: 'product', id: product._id }, { reason: why });
    const vendor = await Vendor.findById(product.seller).select('owner').lean();
    if (vendor?.owner) {
      await notify([vendor.owner], {
        type: 'seller.product_rejected',
        title: `${product.name} needs updates`,
        body: why,
        data: { productId: String(product._id) },
      });
    }
    res.json(product);
  },
);

const bulkPriceItemSchema = z.object({
  productId: objectId,
  sku: z.string().trim().min(1).max(60).optional(),
  pricePaise: z.number().int().min(0).max(50_000_000).optional(),
  mrpPaise: z.number().int().min(0).max(50_000_000).optional(),
  pctChange: z.number().min(-90).max(500).optional(),
});

router.post(
  '/bulk-price',
  requirePermission(PERMISSIONS.ORDERS_MANAGE),
  apiDoc({ summary: 'Bulk adjust prices across marketplace products or SKUs' }),
  validate({
    body: {
      items: z.array(bulkPriceItemSchema).min(1).max(200).optional(),
      productIds: z.array(objectId).min(1).max(200).optional(),
      seller: objectId.optional(),
      category: objectId.optional(),
      mode: z.enum(['percent', 'flat', 'flat_paise', 'set_paise']).optional(),
      direction: z.enum(['increase', 'decrease']).optional(),
      value: z.number().min(-50_000_000).max(50_000_000).optional(),
      percent: z.number().min(-90).max(500).optional(),
      deltaPaise: z.number().int().min(-50_000_000).max(50_000_000).optional(),
      applyTo: z.enum(['price', 'mrp', 'both']).default('price'),
      reason: z.string().trim().max(300).optional(),
    },
  }),
  async (req, res) => {
    const { items, productIds, seller, category, mode, direction, value, percent, deltaPaise, applyTo, reason } = req.valid.body;
    const updatedSummaries = [];
    let updatedVariants = 0;

    if (items?.length) {
      const ids = [...new Set(items.map((i) => i.productId))];
      const products = await Product.find({ _id: { $in: ids }, status: { $ne: 'archived' } });
      const byId = new Map(products.map((p) => [String(p._id), p]));

      for (const item of items) {
        const product = byId.get(item.productId);
        if (!product) throw notFound(`Product ${item.productId}`);
        let touched = 0;
        for (const variant of product.variants) {
          if (item.sku && variant.sku !== item.sku) continue;
          if (item.mrpPaise !== undefined) variant.mrpPaise = item.mrpPaise;
          if (item.pricePaise !== undefined) variant.pricePaise = item.pricePaise;
          if (item.pctChange !== undefined) {
            const factor = 1 + item.pctChange / 100;
            variant.pricePaise = Math.max(100, Math.round(variant.pricePaise * factor));
          }
          if (variant.pricePaise > variant.mrpPaise) {
            variant.mrpPaise = variant.pricePaise;
          }
          touched += 1;
          updatedVariants += 1;
        }
        if (touched === 0 && item.sku) {
          throw badRequest(`SKU ${item.sku} not found on ${product.name}`);
        }
      }

      for (const product of byId.values()) {
        await product.save();
        updatedSummaries.push({
          _id: product._id,
          name: product.name,
          pricePaise: product.pricePaise,
          mrpPaise: product.mrpPaise,
          discountPct: product.discountPct,
        });
      }
    } else {
      const effectiveValue = value ?? (mode === 'percent' ? percent : deltaPaise);
      if (!mode || effectiveValue === undefined) {
        throw badRequest('Provide either items[] or mode and value for bulk price adjustment');
      }
      if (mode === 'percent' && (effectiveValue < -90 || (Math.abs(effectiveValue) > 90 && direction === 'decrease'))) {
        throw badRequest('Percentage decrease cannot exceed 90%');
      }
      const filter = {
        status: { $ne: 'archived' },
        ...(productIds?.length && { _id: { $in: productIds } }),
        ...(seller && { seller }),
        ...(category && { category }),
      };
      const products = await Product.find(filter).limit(500);
      const signed = direction === 'decrease' ? -Math.abs(effectiveValue) : direction === 'increase' ? Math.abs(effectiveValue) : effectiveValue;

      const adjust = (amount) => {
        if (mode === 'set_paise') return Math.max(0, Math.round(effectiveValue));
        if (mode === 'flat_paise' || mode === 'flat') return Math.max(100, Math.round(amount + signed));
        return Math.max(100, Math.round(amount * (1 + signed / 100)));
      };

      for (const product of products) {
        for (const variant of product.variants) {
          if (applyTo === 'mrp' || applyTo === 'both') {
            variant.mrpPaise = adjust(variant.mrpPaise);
          }
          if (applyTo === 'price' || applyTo === 'both') {
            variant.pricePaise = adjust(variant.pricePaise);
          }
          if (variant.pricePaise > variant.mrpPaise) {
            variant.mrpPaise = variant.pricePaise;
          }
          updatedVariants += 1;
        }
        await product.save();
        updatedSummaries.push({
          _id: product._id,
          name: product.name,
          pricePaise: product.pricePaise,
          mrpPaise: product.mrpPaise,
          discountPct: product.discountPct,
        });
      }
    }

    await audit(req, 'product.bulk_price', { type: 'product' }, {
      reason,
      meta: { updatedProducts: updatedSummaries.length, updatedVariants, mode: mode ?? 'items', applyTo },
    });

    res.json({
      updatedProducts: updatedSummaries.length,
      updatedVariants,
      items: updatedSummaries,
    });
  },
);

export default router;
