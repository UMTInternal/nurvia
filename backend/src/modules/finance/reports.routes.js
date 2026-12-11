import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requirePermission } from '../../common/auth.js';
import { sendCsv } from '../../common/csv.js';
import { badRequest } from '../../common/errors.js';
import { PERMISSIONS } from '../../common/roles.js';
import { runWithTenant } from '../../common/tenancy.js';
import { localParts, localToUtc } from '../../common/time.js';
import { objectId, validate } from '../../common/validate.js';
import { env } from '../../config/env.js';
import { Booking } from '../bookings/booking.model.js';
import { Category } from '../categories/category.model.js';
import { SubscriptionInvoice } from '../plans/plan.model.js';
import { stateCodeOf, stateName } from '../plans/gst.js';
import { ReturnRequest } from '../shop/aftercare.model.js';
import { ORDER_STATUSES, ShopOrder } from '../shop/shop.model.js';
import { Tenant } from '../tenants/tenant.model.js';
import { User } from '../users/user.model.js';
import { Service, Vendor } from '../vendors/vendor.model.js';
import { SETTLEMENT_STATUSES, Settlement } from './finance.model.js';
import { commissionConfig, pctFor } from './finance.service.js';

// Admin finance reports (mounted at /admin/finance/reports): shop orders, settlements and a GST
// summary, as JSON or CSV. Amounts are paise in JSON and rupees with two decimals in CSV.
// `from` and `to` are local calendar days (the platform's UTC offset), both included.
// Reports read live data, so refunds and returns made after the period still show on its orders.

const P = PERMISSIONS;
const router = Router();

const DAY = 86_400_000;
const MAX_RANGE_DAYS = 366;
// A report bigger than this is refused rather than cut short: a truncated finance export misleads.
const MAX_ROWS = 20_000;
const MAX_SCAN = 50_000;

const realDay = (s) => {
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
};
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine(realDay, 'Not a real date');
const rangeQuery = { from: day, to: day, format: z.enum(['json', 'csv']).default('json') };

const nextDay = (s) => new Date(Date.parse(`${s}T00:00:00Z`) + DAY).toISOString().slice(0, 10);

function window({ from, to }) {
  if (to < from) throw badRequest('"to" must be on or after "from"');
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  if (days > MAX_RANGE_DAYS) throw badRequest(`Ask for at most ${MAX_RANGE_DAYS} days at a time`);
  return { start: localToUtc(from), end: localToUtc(nextDay(to)) };
}

const tz = (() => {
  const m = env.utcOffsetMinutes;
  const abs = Math.abs(m);
  return `UTC${m < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
})();

const localStamp = (date) => {
  if (!date) return '';
  const { date: d, minutes } = localParts(new Date(date));
  return `${d} ${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};

const rupees = (paise) => (paise === null || paise === undefined ? '' : (paise / 100).toFixed(2));
const money = (key) => (r) => rupees(r[key]);

// csv.js prefixes a leading = + - @. Text typed by sellers or staff (names, HSN codes, payout
// references) is also guarded against a leading tab or carriage return, whitespace before a
// formula character, and the full-width forms some spreadsheets accept.
const FORMULA_LEAD = /^(?:[\t\r]|[\s\u0000-\u001f]*[=+\-@＝＋－＠])/;
export const safeText = (v) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return FORMULA_LEAD.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
};
const text = (key) => (r) => safeText(typeof key === 'function' ? key(r) : r[key]);

async function guardSize(Model, filter, cap = MAX_ROWS) {
  const n = await Model.countDocuments(filter);
  if (n > cap) throw badRequest(`This report has ${n} records, more than ${cap}; choose a shorter period`);
}

const sum = (rows, key) => rows.reduce((n, r) => n + (r[key] ?? 0), 0);
const totalsOf = (rows, keys) => Object.fromEntries(keys.map((k) => [k, sum(rows, k)]));
const oid = (id) => new mongoose.Types.ObjectId(String(id));
const linePaise = (items) => items.reduce((n, i) => n + i.pricePaise * i.qty, 0);
const vendorNames = async (ids) =>
  new Map((await Vendor.find({ _id: { $in: [...new Set(ids.map(String))] } }).select('businessName').lean()).map((v) => [String(v._id), v.businessName]));

// ---- Shop orders ----

const CAPTURED = ['paid', 'refund_pending', 'refunded'];
const OPEN_RETURN = ['requested', 'approved', 'picked_up', 'received'];
const ORDER_MONEY = [
  'itemsPaise',
  'couponDiscountPaise',
  'pointsDiscountPaise',
  'deliveryPaise',
  'orderTotalPaise',
  'cancelledItemsPaise',
  'cancelledDeliveryPaise',
  'returnedItemsPaise',
  'netItemsPaise',
  'payablePaise',
  'collectedPaise',
  'uncollectedPaise',
  'refundedPaise',
  'returnRefundsPaise',
  'cancellationRefundsPaise',
  'manualRefundsPendingPaise',
  'netReceivedPaise',
];

const ORDER_DEFINITIONS = {
  period: 'Orders placed (createdAt) on the local days from..to, both included. Unpaid online orders (pending_payment) are left out unless status=pending_payment is asked for.',
  itemsPaise: 'Item value as placed: sum of price x quantity, GST-inclusive, before discounts.',
  couponDiscountPaise: 'Coupon discount on the order as placed (funded by Nurvia).',
  pointsDiscountPaise: 'Loyalty points discount on the order as placed (funded by Nurvia).',
  orderTotalPaise: 'What the customer was asked to pay when placing the order.',
  cancelledItemsPaise: 'Item value of lines cancelled since, at item price.',
  cancelledDeliveryPaise: "Delivery fees of sellers' parts that were cancelled in full.",
  returnedItemsPaise: 'Item value of returns that have been refunded, at item price.',
  netItemsPaise: 'itemsPaise - cancelledItemsPaise - returnedItemsPaise.',
  payablePaise: 'Online: the amount charged. Cash on delivery: the amount due, already reduced by cancellations made before delivery.',
  collectedPaise: 'payablePaise once the gateway captured it or the cash was collected, else 0.',
  uncollectedPaise: 'payablePaise not yet collected on an order that is not cancelled.',
  refundedPaise: 'Every refund recorded on the order: gateway refunds for cancellations and returns, and manual refunds for cash-on-delivery returns (including ones not yet paid out).',
  returnRefundsPaise: 'The part of refundedPaise for refunded returns.',
  cancellationRefundsPaise: 'refundedPaise - returnRefundsPaise.',
  manualRefundsPendingPaise: 'Cash-on-delivery return refunds recorded but not yet marked paid out.',
  netReceivedPaise: 'collectedPaise - refundedPaise.',
  sellerId: 'With sellerId, orders that contain that seller\'s items are listed; the money columns are still for the whole order.',
};

const ORDER_COLUMNS = [
  { label: 'Order code', value: text('code') },
  { label: `Placed at (${tz})`, value: (r) => localStamp(r.placedAt) },
  { label: 'Status', value: 'status' },
  { label: 'Payment method', value: 'paymentMethod' },
  { label: 'Payment status', value: 'paymentStatus' },
  { label: 'Sellers', value: text((r) => r.sellers.join('; ')) },
  { label: 'Ship-to state', value: text('shipToState') },
  { label: 'Lines', value: 'lines' },
  { label: 'Cancelled lines', value: 'cancelledLines' },
  { label: 'Item value (INR)', value: money('itemsPaise') },
  { label: 'Coupon discount (INR)', value: money('couponDiscountPaise') },
  { label: 'Points discount (INR)', value: money('pointsDiscountPaise') },
  { label: 'Delivery fee (INR)', value: money('deliveryPaise') },
  { label: 'Order total as placed (INR)', value: money('orderTotalPaise') },
  { label: 'Cancelled item value (INR)', value: money('cancelledItemsPaise') },
  { label: 'Cancelled delivery fee (INR)', value: money('cancelledDeliveryPaise') },
  { label: 'Returned item value (INR)', value: money('returnedItemsPaise') },
  { label: 'Net item value (INR)', value: money('netItemsPaise') },
  { label: 'Payable (INR)', value: money('payablePaise') },
  { label: 'Collected (INR)', value: money('collectedPaise') },
  { label: 'Uncollected (INR)', value: money('uncollectedPaise') },
  { label: 'Refunded (INR)', value: money('refundedPaise') },
  { label: 'Refunded for returns (INR)', value: money('returnRefundsPaise') },
  { label: 'Refunded for cancellations (INR)', value: money('cancellationRefundsPaise') },
  { label: 'Manual refunds awaiting payout (INR)', value: money('manualRefundsPendingPaise') },
  { label: 'Net received (INR)', value: money('netReceivedPaise') },
  { label: 'Returns in progress', value: 'openReturns' },
  { label: `Delivered at (${tz})`, value: (r) => localStamp(r.deliveredAt) },
  { label: 'Gateway payment ID', value: text('paymentId') },
];

router.get(
  '/orders',
  requirePermission(P.ORDERS_READ),
  validate({ query: { ...rangeQuery, status: z.enum(ORDER_STATUSES).optional(), paymentMethod: z.enum(['online', 'cod']).optional(), sellerId: objectId.optional() } }),
  async (req, res) => {
    const { from, to, format, status, paymentMethod, sellerId } = req.valid.query;
    const { start, end } = window({ from, to });
    const filter = {
      createdAt: { $gte: start, $lt: end },
      status: status ?? { $ne: 'pending_payment' },
      ...(paymentMethod && { paymentMethod }),
      ...(sellerId && { 'items.seller': sellerId }),
    };
    await guardSize(ShopOrder, filter);
    const orders = await ShopOrder.find(filter)
      .select('code createdAt status paymentMethod items.seller items.qty items.pricePaise items.cancelled fulfilments.seller fulfilments.status fulfilments.deliveryPaise pricing payment address.state deliveredAt')
      .sort({ createdAt: 1, _id: 1 })
      .lean();
    const returns = orders.length
      ? await ReturnRequest.find({ order: { $in: orders.map((o) => o._id) } }).select('order status items.qty items.pricePaise refund').lean()
      : [];
    const returnsOf = Map.groupBy(returns, (r) => String(r.order));
    const names = await vendorNames(orders.flatMap((o) => o.items.map((i) => i.seller)));

    const rows = orders.map((o) => {
      const { pricing = {}, payment = {} } = o;
      const rets = returnsOf.get(String(o._id)) ?? [];
      const refunded = rets.filter((r) => r.status === 'refunded');
      const cancelled = o.items.filter((i) => i.cancelled);
      const payable = payment.amountPaise ?? pricing.totalPaise ?? 0;
      const captured = CAPTURED.includes(payment.status) || Boolean(payment.paidAt);
      const refundedPaise = payment.refundedPaise ?? (payment.refunds ?? []).reduce((n, r) => n + (r.amountPaise ?? 0), 0);
      const returnRefunds = refunded.reduce((n, r) => n + (r.refund?.amountPaise ?? 0), 0);
      const collected = captured ? payable : 0;
      const itemsPaise = pricing.subtotalPaise ?? linePaise(o.items);
      const cancelledItemsPaise = linePaise(cancelled);
      const returnedItemsPaise = refunded.reduce((n, r) => n + linePaise(r.items ?? []), 0);
      return {
        code: o.code,
        placedAt: o.createdAt,
        status: o.status,
        paymentMethod: o.paymentMethod,
        paymentStatus: payment.status,
        sellers: [...new Set(o.items.map((i) => names.get(String(i.seller)) ?? 'Unknown seller'))],
        shipToState: stateName(stateCodeOf({ state: o.address?.state })) ?? (o.address?.state ? 'Unrecognised' : ''),
        lines: o.items.length,
        cancelledLines: cancelled.length,
        itemsPaise,
        couponDiscountPaise: pricing.discountPaise ?? 0,
        pointsDiscountPaise: pricing.pointsDiscountPaise ?? 0,
        deliveryPaise: pricing.deliveryPaise ?? 0,
        orderTotalPaise: pricing.totalPaise ?? 0,
        cancelledItemsPaise,
        cancelledDeliveryPaise: (o.fulfilments ?? []).filter((f) => f.status === 'cancelled').reduce((n, f) => n + (f.deliveryPaise ?? 0), 0),
        returnedItemsPaise,
        netItemsPaise: itemsPaise - cancelledItemsPaise - returnedItemsPaise,
        payablePaise: payable,
        collectedPaise: collected,
        uncollectedPaise: !captured && o.status !== 'cancelled' ? payable : 0,
        refundedPaise,
        returnRefundsPaise: returnRefunds,
        cancellationRefundsPaise: Math.max(0, refundedPaise - returnRefunds),
        manualRefundsPendingPaise: refunded.filter((r) => r.refund?.method === 'manual' && r.refund?.status === 'pending').reduce((n, r) => n + (r.refund.amountPaise ?? 0), 0),
        netReceivedPaise: collected - refundedPaise,
        openReturns: rets.filter((r) => OPEN_RETURN.includes(r.status)).length,
        deliveredAt: o.deliveredAt,
        paymentId: payment.paymentId,
      };
    });

    if (format === 'csv') return sendCsv(res, `shop-orders-${from}-to-${to}.csv`, ORDER_COLUMNS, rows);
    const byStatus = Object.fromEntries([...Map.groupBy(rows, (r) => r.status)].map(([k, v]) => [k, v.length]));
    res.json({ from, to, timezone: tz, totals: { orders: rows.length, byStatus, ...totalsOf(rows, ORDER_MONEY) }, definitions: ORDER_DEFINITIONS, rows });
  },
);

// ---- Settlements ----

const SETTLEMENT_DEFINITIONS = {
  period: 'basis=created: settlements created on the local days from..to (default). basis=paid: settlements marked paid on those days. Void settlements are left out unless status=void is asked for.',
  grossPaise: 'Sales put in the settlement: completed paid bookings and delivered order shares (items plus the seller\'s delivery fee).',
  refundsPaise: 'Return refunds put in the settlement (shown positive).',
  commissionPaise: 'Commission charged, net of commission reversed on refunds.',
  netPaise: 'What Nurvia owes the vendor; negative when the vendor owes Nurvia (e.g. cash-on-delivery commission).',
  nurviaCollectedGrossPaise: 'Gross of lines where Nurvia holds the money (online payments, gateway refunds).',
  sellerCollectedGrossPaise: 'Gross of lines where the seller holds the money (cash on delivery, manual refunds).',
  level: 'level=line lists every settlement line instead of one row per settlement.',
};
const SETTLEMENT_MONEY = ['grossPaise', 'refundsPaise', 'commissionPaise', 'netPaise', 'nurviaCollectedGrossPaise', 'sellerCollectedGrossPaise'];
const LINE_MONEY = ['grossPaise', 'commissionPaise', 'netPaise'];

const SETTLEMENT_COLUMNS = [
  { label: 'Settlement code', value: text('code') },
  { label: 'Vendor', value: text('vendor') },
  { label: 'Status', value: 'status' },
  { label: `Period start (${tz})`, value: (r) => localStamp(r.periodFrom) },
  { label: `Period end, exclusive (${tz})`, value: (r) => localStamp(r.periodTo) },
  { label: `Created at (${tz})`, value: (r) => localStamp(r.createdAt) },
  { label: `Approved at (${tz})`, value: (r) => localStamp(r.approvedAt) },
  { label: `Paid at (${tz})`, value: (r) => localStamp(r.paidAt) },
  { label: 'Payout reference', value: text('payoutReference') },
  { label: 'Lines', value: 'lineCount' },
  { label: 'Bookings', value: 'bookings' },
  { label: 'Orders', value: 'orders' },
  { label: 'Return refunds', value: 'returnRefunds' },
  { label: 'Gross (INR)', value: money('grossPaise') },
  { label: 'Refunds (INR)', value: money('refundsPaise') },
  { label: 'Commission (INR)', value: money('commissionPaise') },
  { label: 'Net payable to vendor (INR)', value: money('netPaise') },
  { label: 'Gross collected by Nurvia (INR)', value: money('nurviaCollectedGrossPaise') },
  { label: 'Gross collected by seller (INR)', value: money('sellerCollectedGrossPaise') },
];

const LINE_COLUMNS = [
  { label: 'Settlement code', value: text('settlement') },
  { label: 'Vendor', value: text('vendor') },
  { label: 'Settlement status', value: 'status' },
  { label: 'Line type', value: 'kind' },
  { label: 'Reference', value: text('code') },
  { label: `Date (${tz})`, value: (r) => localStamp(r.date) },
  { label: 'Collected by', value: 'collectedBy' },
  { label: 'Gross (INR)', value: money('grossPaise') },
  { label: 'Commission %', value: (r) => r.commissionPct ?? '' },
  { label: 'Commission (INR)', value: money('commissionPaise') },
  { label: 'Net to vendor (INR)', value: money('netPaise') },
];

router.get(
  '/settlements',
  requirePermission(P.FINANCE_MANAGE),
  validate({
    query: {
      ...rangeQuery,
      basis: z.enum(['created', 'paid']).default('created'),
      status: z.enum(SETTLEMENT_STATUSES).optional(),
      vendorId: objectId.optional(),
      level: z.enum(['settlement', 'line']).default('settlement'),
    },
  }),
  async (req, res) => {
    const { from, to, format, basis, status, vendorId, level } = req.valid.query;
    const { start, end } = window({ from, to });
    const filter = { [basis === 'paid' ? 'paidAt' : 'createdAt']: { $gte: start, $lt: end }, status: status ?? { $ne: 'void' }, ...(vendorId && { vendor: vendorId }) };
    await guardSize(Settlement, filter);
    // Only the business name: the vendor's bank details stay on the settlement detail screen.
    const settlements = await Settlement.find(filter).select('-statusHistory.by -statusHistory.note').populate('vendor', 'businessName').sort({ createdAt: 1, _id: 1 }).lean();

    const rows = settlements.map((s) => {
      const lines = s.lines ?? [];
      const byKind = (k) => lines.filter((l) => l.kind === k).length;
      const grossBy = (who) => lines.filter((l) => l.collectedBy === who && l.grossPaise > 0).reduce((n, l) => n + l.grossPaise, 0);
      return {
        _id: s._id,
        code: s.code,
        vendor: s.vendor?.businessName ?? '',
        vendorId: s.vendor?._id,
        status: s.status,
        periodFrom: s.periodFrom,
        periodTo: s.periodTo,
        createdAt: s.createdAt,
        approvedAt: s.statusHistory?.find((h) => h.status === 'approved')?.at,
        paidAt: s.paidAt,
        payoutReference: s.payoutReference,
        lineCount: lines.length,
        bookings: byKind('booking'),
        orders: byKind('order'),
        returnRefunds: byKind('return_refund'),
        grossPaise: s.totals?.grossPaise ?? 0,
        refundsPaise: s.totals?.refundsPaise ?? 0,
        commissionPaise: s.totals?.commissionPaise ?? 0,
        netPaise: s.totals?.netPaise ?? 0,
        nurviaCollectedGrossPaise: grossBy('nurvia'),
        sellerCollectedGrossPaise: grossBy('seller'),
        lines,
      };
    });
    const totals = { settlements: rows.length, ...totalsOf(rows, SETTLEMENT_MONEY) };

    if (level === 'line') {
      const lineRows = rows.flatMap((s) => s.lines.map((l) => ({ settlement: s.code, vendor: s.vendor, status: s.status, kind: l.kind, code: l.code, date: l.date, collectedBy: l.collectedBy, grossPaise: l.grossPaise, commissionPct: l.commissionPct, commissionPaise: l.commissionPaise, netPaise: l.netPaise })));
      if (format === 'csv') return sendCsv(res, `settlement-lines-${from}-to-${to}.csv`, LINE_COLUMNS, lineRows);
      return res.json({ from, to, timezone: tz, basis, totals: { ...totals, lines: lineRows.length, ...Object.fromEntries(LINE_MONEY.map((k) => [`line_${k}`, sum(lineRows, k)])) }, definitions: SETTLEMENT_DEFINITIONS, rows: lineRows });
    }
    if (format === 'csv') return sendCsv(res, `settlements-${from}-to-${to}.csv`, SETTLEMENT_COLUMNS, rows);
    res.json({ from, to, timezone: tz, basis, totals, definitions: SETTLEMENT_DEFINITIONS, rows: rows.map(({ lines, ...r }) => r) });
  },
);

// ---- GST summary ----

// What is stored, and so what can be summarised:
//  - each order line keeps the HSN code and GST rate the seller gave the product when the order was
//    placed, and prices are GST-inclusive, so tax is implied as net x rate / (100 + rate);
//  - the seller's GSTIN (current profile) gives the supplier's state, and the delivery address's
//    free-text state gives the place of supply; either missing means the supply type is unknown;
//  - plan invoices Nurvia issued to vendors store taxable value, CGST, SGST and IGST as invoiced.
// Nothing is assumed when a field is missing: the row says so and no tax is computed for it.

const GST_DEFINITIONS = {
  period: 'Goods: sellers\' parts of orders delivered on the local days from..to (cancelled lines excluded), less returns refunded on those days. Plan subscriptions: invoices issued on those days.',
  grossPaise: 'Goods: delivered item value at item price, GST-inclusive. Plan subscriptions: invoice totals.',
  returnedPaise: 'Item value (at item price) of returns refunded in the period, matched to the HSN and rate of the original order line.',
  netPaise: 'grossPaise - returnedPaise, GST-inclusive.',
  taxablePaise: 'Goods: netPaise x 100 / (100 + recorded rate), rounded per row. Plan subscriptions: as invoiced. Blank when no rate is recorded.',
  gstPaise: 'Goods: netPaise - taxablePaise. Split into CGST + SGST (intra-state) or IGST (inter-state) only when both the seller\'s and the customer\'s state are known.',
  supplyType: 'intra or inter from the seller GSTIN\'s state and the place of supply; unknown when either is missing.',
  deliveryCharges: 'Delivery fees on delivered parts. No SAC code or GST rate is stored for them, so no tax is computed.',
  nurviaFundedDiscountsPaise: 'Coupon and points discounts on delivered parts, apportioned by item value as in settlements. Not deducted from any row: their GST treatment is not recorded.',
};

const STATUTORY_GAPS = [
  'No tax invoice or credit note numbers are issued for marketplace orders or returns, so invoice-wise GSTR-1 tables (B2B, B2CL, CDNR) cannot be produced.',
  'The customer\'s GSTIN is never captured: every marketplace sale is treated as B2C here.',
  'The place of supply relies on the free-text state in the delivery address, which is optional and not validated.',
  'The seller\'s GSTIN and state come from the seller\'s current profile, not a copy taken at the time of sale.',
  'HSN codes and GST rates are entered by sellers and not verified; the product rate defaults to 18% when a seller does not choose one, and older order lines may have no rate at all.',
  'Coupon and loyalty-point discounts (funded by Nurvia) are not allocated to lines, and their effect on taxable value is not recorded.',
  'Delivery fees have no SAC code or GST rate recorded.',
  'TCS collected by Nurvia as an e-commerce operator (section 52, GSTR-8) is not computed or stored.',
  'GST on Nurvia\'s commission charged to vendors is not invoiced or stored.',
  'Service bookings store no tax details, so they are not in this summary.',
  'Implied tax is rounded per summary row, not per invoice line, so it can differ from invoice-level tax by small amounts.',
];

const GST_KEYS = ['units', 'grossPaise', 'returnedUnits', 'returnedPaise', 'netPaise'];
const GST_COLUMNS = [
  { label: 'Line type', value: 'lineType' },
  { label: 'Supplier', value: text('supplier') },
  { label: 'Supplier GSTIN', value: text('supplierGstin') },
  { label: 'Supplier state', value: text('supplierState') },
  { label: 'HSN / SAC', value: text('hsnSac') },
  { label: 'GST rate % (recorded)', value: (r) => r.ratePct ?? '' },
  { label: 'Place of supply', value: text('placeOfSupply') },
  { label: 'Supply type', value: 'supplyType' },
  { label: 'Units / invoices', value: 'units' },
  { label: 'Gross incl. GST (INR)', value: money('grossPaise') },
  { label: 'Returned units', value: 'returnedUnits' },
  { label: 'Returned incl. GST (INR)', value: money('returnedPaise') },
  { label: 'Net incl. GST (INR)', value: money('netPaise') },
  { label: 'Taxable value (INR)', value: money('taxablePaise') },
  { label: 'CGST (INR)', value: money('cgstPaise') },
  { label: 'SGST (INR)', value: money('sgstPaise') },
  { label: 'IGST (INR)', value: money('igstPaise') },
  { label: 'Total GST (INR)', value: money('gstPaise') },
  { label: 'Tax basis', value: 'taxBasis' },
  { label: 'Notes', value: (r) => r.notes.join('; ') },
];

const supplyTypeOf = (supplierState, pos) => (supplierState && pos ? (supplierState === pos ? 'intra' : 'inter') : 'unknown');

function impliedTax(row) {
  if (typeof row.ratePct !== 'number') return { taxablePaise: null, gstPaise: null, cgstPaise: null, sgstPaise: null, igstPaise: null };
  const taxable = Math.round((row.netPaise * 100) / (100 + row.ratePct));
  const gst = row.netPaise - taxable;
  if (row.supplyType === 'inter') return { taxablePaise: taxable, gstPaise: gst, cgstPaise: 0, sgstPaise: 0, igstPaise: gst };
  if (row.supplyType === 'intra') {
    const cgst = Math.trunc(gst / 2);
    return { taxablePaise: taxable, gstPaise: gst, cgstPaise: cgst, sgstPaise: gst - cgst, igstPaise: 0 };
  }
  return { taxablePaise: taxable, gstPaise: gst, cgstPaise: null, sgstPaise: null, igstPaise: null };
}

router.get('/gst', requirePermission(P.FINANCE_MANAGE), validate({ query: { ...rangeQuery, sellerId: objectId.optional() } }), async (req, res) => {
  const { from, to, format, sellerId } = req.valid.query;
  const { start, end } = window({ from, to });
  const inRange = { $gte: start, $lt: end };
  const seller = sellerId && oid(sellerId);

  // Orders from before per-seller fulfilments are matched as a whole, as settlements do.
  const orderFilter = {
    ...(seller && { 'items.seller': seller }),
    $or: [
      { fulfilments: { $elemMatch: { ...(seller && { seller }), status: 'delivered', deliveredAt: inRange } } },
      { 'fulfilments.0': { $exists: false }, status: 'delivered', $or: [{ deliveredAt: inRange }, { deliveredAt: null, updatedAt: inRange }] },
    ],
  };
  const returnFilter = { status: 'refunded', 'refund.at': inRange, ...(seller && { seller }) };
  await Promise.all([guardSize(ShopOrder, orderFilter, MAX_SCAN), guardSize(ReturnRequest, returnFilter, MAX_SCAN)]);

  const [orders, returns] = await Promise.all([
    ShopOrder.find(orderFilter).select('status items fulfilments pricing address.state deliveredAt updatedAt').lean(),
    ReturnRequest.find(returnFilter).select('order seller items refund').lean(),
  ]);
  const returnOrders = new Map(
    (await ShopOrder.find({ _id: { $in: returns.map((r) => r.order) } }).select('items.sku items.seller items.hsn items.gstRate address.state').lean()).map((o) => [String(o._id), o]),
  );
  const sellerIds = [...orders.flatMap((o) => o.items.map((i) => i.seller)), ...returns.map((r) => r.seller)];
  // Business name, legal name and GSTIN only: no PAN or bank fields.
  const sellers = new Map(
    (await Vendor.find({ _id: { $in: [...new Set(sellerIds.map(String))] } }).select('businessName seller.legalName seller.gstin').lean()).map((v) => [String(v._id), v]),
  );

  const buckets = new Map();
  const quality = { linesWithoutRate: 0, linesWithoutHsn: 0, linesWithUnknownPlaceOfSupply: 0, sellersWithoutGstin: new Set() };
  const bucket = (lineType, sellerRef, { hsn, rate, posCode }) => {
    const v = sellers.get(String(sellerRef));
    const gstin = v?.seller?.gstin;
    const supplierState = stateCodeOf({ gstin });
    if (!gstin) quality.sellersWithoutGstin.add(String(sellerRef));
    const ratePct = typeof rate === 'number' ? rate : null;
    const key = [lineType, sellerRef, hsn ?? '', ratePct ?? '', posCode ?? ''].join('|');
    if (!buckets.has(key)) {
      const notes = [];
      if (!gstin) notes.push('seller GSTIN missing');
      if (lineType === 'goods' && !hsn) notes.push('HSN not recorded');
      if (lineType === 'goods' && ratePct === null) notes.push('GST rate not recorded');
      if (lineType === 'delivery_charge') notes.push('no SAC or GST rate stored for delivery fees');
      if (!posCode) notes.push('place of supply unknown');
      buckets.set(key, {
        lineType,
        supplier: v?.seller?.legalName || v?.businessName || 'Unknown seller',
        supplierGstin: gstin ?? '',
        supplierState: stateName(supplierState) ?? '',
        hsnSac: hsn ?? '',
        ratePct,
        placeOfSupply: stateName(posCode) ?? 'Unknown',
        supplyType: supplyTypeOf(supplierState, posCode),
        units: 0,
        grossPaise: 0,
        returnedUnits: 0,
        returnedPaise: 0,
        taxBasis: lineType === 'goods' && ratePct !== null ? 'implied from GST-inclusive price at recorded rate' : 'not computed',
        notes,
      });
    }
    return buckets.get(key);
  };
  const tally = (item) => {
    if (typeof item?.gstRate !== 'number') quality.linesWithoutRate++;
    if (!item?.hsn) quality.linesWithoutHsn++;
  };

  let deliveryChargesPaise = 0;
  let nurviaFundedDiscountsPaise = 0;
  for (const o of orders) {
    const posCode = stateCodeOf({ state: o.address?.state });
    const parts = o.fulfilments?.length
      ? o.fulfilments.filter((f) => f.status === 'delivered' && f.deliveredAt >= start && f.deliveredAt < end)
      : [...new Set(o.items.map((i) => String(i.seller)))].map((s, n) => ({ seller: s, deliveryPaise: n === 0 ? o.pricing?.deliveryPaise ?? 0 : 0 }));
    for (const part of parts) {
      if (seller && String(part.seller) !== String(seller)) continue;
      const items = o.items.filter((i) => String(i.seller) === String(part.seller) && !i.cancelled);
      for (const i of items) {
        tally(i);
        if (!posCode) quality.linesWithUnknownPlaceOfSupply++;
        const b = bucket('goods', part.seller, { hsn: i.hsn?.trim() || null, rate: i.gstRate, posCode });
        b.units += i.qty;
        b.grossPaise += i.pricePaise * i.qty;
      }
      if (part.deliveryPaise) {
        const b = bucket('delivery_charge', part.seller, { posCode });
        b.units += 1;
        b.grossPaise += part.deliveryPaise;
        deliveryChargesPaise += part.deliveryPaise;
      }
      const { subtotalPaise, discountPaise = 0, pointsDiscountPaise = 0 } = o.pricing ?? {};
      if (subtotalPaise) nurviaFundedDiscountsPaise += Math.round(((discountPaise + pointsDiscountPaise) * linePaise(items)) / subtotalPaise);
    }
  }

  let returnRefundsPaise = 0;
  for (const r of returns) {
    const order = returnOrders.get(String(r.order));
    const posCode = stateCodeOf({ state: order?.address?.state });
    returnRefundsPaise += r.refund?.amountPaise ?? 0;
    for (const ri of r.items ?? []) {
      const sold = order?.items.find((i) => i.sku === ri.sku && String(i.seller) === String(r.seller));
      tally(sold);
      if (!posCode) quality.linesWithUnknownPlaceOfSupply++;
      const b = bucket('goods', r.seller, { hsn: sold?.hsn?.trim() || null, rate: sold?.gstRate, posCode });
      b.returnedUnits += ri.qty ?? 0;
      b.returnedPaise += (ri.pricePaise ?? 0) * (ri.qty ?? 0);
    }
  }

  const goodsRows = [...buckets.values()].map((b) => {
    const row = { ...b, netPaise: b.grossPaise - b.returnedPaise };
    return { ...row, ...impliedTax(row) };
  });

  // Nurvia's own invoices to vendors for plans, as issued. Not seller supplies, so left out for a seller.
  const invoiceRows = [];
  if (!seller) {
    const invoiceFilter = { issuedAt: inRange };
    await guardSize(SubscriptionInvoice, invoiceFilter, MAX_SCAN);
    const invoices = await SubscriptionInvoice.find(invoiceFilter).select('supplier.legalName supplier.gstin supplier.stateCode placeOfSupply gstRatePct taxablePaise cgstPaise sgstPaise igstPaise totalPaise lines.sac').lean();
    const byKey = new Map();
    for (const inv of invoices) {
      const sac = inv.lines?.[0]?.sac ?? '';
      const key = [inv.supplier?.gstin ?? '', sac, inv.gstRatePct, inv.placeOfSupply ?? ''].join('|');
      if (!byKey.has(key)) {
        byKey.set(key, {
          lineType: 'plan_subscription',
          supplier: inv.supplier?.legalName ?? '',
          supplierGstin: inv.supplier?.gstin ?? '',
          supplierState: stateName(inv.supplier?.stateCode) ?? '',
          hsnSac: sac,
          ratePct: inv.gstRatePct,
          placeOfSupply: stateName(inv.placeOfSupply) ?? 'Unknown',
          supplyType: 'intra',
          units: 0,
          grossPaise: 0,
          returnedUnits: 0,
          returnedPaise: 0,
          netPaise: 0,
          taxablePaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          gstPaise: 0,
          taxBasis: 'as invoiced',
          notes: [...(inv.supplier?.gstin ? [] : ['supplier GSTIN missing on invoice']), ...(sac ? [] : ['SAC missing on invoice'])],
        });
      }
      const b = byKey.get(key);
      b.units += 1;
      b.grossPaise += inv.totalPaise;
      b.netPaise += inv.totalPaise;
      b.taxablePaise += inv.taxablePaise;
      b.cgstPaise += inv.cgstPaise ?? 0;
      b.sgstPaise += inv.sgstPaise ?? 0;
      b.igstPaise += inv.igstPaise ?? 0;
      b.gstPaise += (inv.cgstPaise ?? 0) + (inv.sgstPaise ?? 0) + (inv.igstPaise ?? 0);
      if (inv.igstPaise) b.supplyType = 'inter';
    }
    invoiceRows.push(...byKey.values());
  }

  const ORDER = { goods: 0, delivery_charge: 1, plan_subscription: 2 };
  const rows = [...goodsRows, ...invoiceRows].sort(
    (a, b) => ORDER[a.lineType] - ORDER[b.lineType] || a.supplier.localeCompare(b.supplier) || a.hsnSac.localeCompare(b.hsnSac) || (a.ratePct ?? -1) - (b.ratePct ?? -1) || a.placeOfSupply.localeCompare(b.placeOfSupply),
  );

  if (format === 'csv') return sendCsv(res, `gst-summary-${from}-to-${to}.csv`, GST_COLUMNS, rows);

  const goods = rows.filter((r) => r.lineType === 'goods');
  const rated = goods.filter((r) => r.ratePct !== null);
  res.json({
    from,
    to,
    timezone: tz,
    totals: {
      goods: {
        ...totalsOf(goods, GST_KEYS),
        netWithRatePaise: sum(rated, 'netPaise'),
        netWithoutRatePaise: sum(goods.filter((r) => r.ratePct === null), 'netPaise'),
        impliedTaxablePaise: sum(rated, 'taxablePaise'),
        impliedGstPaise: sum(rated, 'gstPaise'),
        returnRefundsPaise,
        nurviaFundedDiscountsPaise,
      },
      deliveryChargesPaise,
      planSubscriptions: { invoices: sum(invoiceRows, 'units'), ...totalsOf(invoiceRows, ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise', 'gstPaise', 'grossPaise']) },
    },
    dataQuality: {
      linesWithoutRate: quality.linesWithoutRate,
      linesWithoutHsn: quality.linesWithoutHsn,
      linesWithUnknownPlaceOfSupply: quality.linesWithUnknownPlaceOfSupply,
      sellersWithoutGstin: quality.sellersWithoutGstin.size,
    },
    definitions: GST_DEFINITIONS,
    missingForStatutoryReturn: STATUTORY_GAPS,
    rows,
  });
});

// ---- Services (bookings) revenue ----

const SERVICE_MONEY = ['grossRevenuePaise', 'refundsPaise', 'netRevenuePaise', 'commissionPaise', 'vendorSharePaise'];
const SERVICE_DEFINITIONS = {
  period: 'Bookings scheduled (scheduledAt) on the local days from..to, both included, that were completed or paid/refunded online.',
  grossRevenuePaise: 'Amount paid or billed for bookings in the period before refunds.',
  refundsPaise: 'Full amount of refunded or refund-pending bookings.',
  netRevenuePaise: 'grossRevenuePaise - refundsPaise.',
  commissionPaise: 'Platform commission calculated on netRevenuePaise using the vendor/category booking rate.',
  vendorSharePaise: 'netRevenuePaise - commissionPaise.',
};
const SERVICE_COLUMNS = [
  { label: 'Vendor', value: text('vendor') },
  { label: 'Service category', value: text('category') },
  { label: 'Bookings', value: 'bookings' },
  { label: 'Completed bookings', value: 'completedBookings' },
  { label: 'Refunded bookings', value: 'refundedBookings' },
  { label: 'Gross revenue (INR)', value: money('grossRevenuePaise') },
  { label: 'Refunds (INR)', value: money('refundsPaise') },
  { label: 'Net revenue (INR)', value: money('netRevenuePaise') },
  { label: 'Commission (INR)', value: money('commissionPaise') },
  { label: 'Vendor share (INR)', value: money('vendorSharePaise') },
];

router.get(
  '/services',
  requirePermission(P.BOOKINGS_READ),
  validate({ query: { ...rangeQuery, vendorId: objectId.optional() } }),
  async (req, res) => {
    const { from, to, format, vendorId } = req.valid.query;
    const { start, end } = window({ from, to });
    const filter = {
      scheduledAt: { $gte: start, $lt: end },
      ...(vendorId && { vendor: vendorId }),
      $or: [{ status: 'completed' }, { 'payment.status': { $in: ['paid', 'refund_pending', 'refunded'] } }],
    };
    await guardSize(Booking, filter, MAX_SCAN);

    const bookings = await Booking.find(filter)
      .select('vendor service serviceSnapshot.pricePaise status payment.status payment.amountPaise')
      .lean();
    const [config, vendors, services] = await Promise.all([
      commissionConfig(),
      Vendor.find({ _id: { $in: [...new Set(bookings.map((b) => String(b.vendor)))] } }).select('businessName categories').lean(),
      Service.find({ _id: { $in: [...new Set(bookings.map((b) => String(b.service)))] } }).select('category name').lean(),
    ]);
    const vendorMap = new Map(vendors.map((v) => [String(v._id), v]));
    const serviceMap = new Map(services.map((s) => [String(s._id), s]));
    const categoryIds = [...new Set([
      ...services.map((s) => s.category).filter(Boolean).map(String),
      ...vendors.flatMap((v) => v.categories ?? []).map(String),
    ])];
    const categoryMap = new Map(
      (categoryIds.length ? await Category.find({ _id: { $in: categoryIds } }).select('name').lean() : []).map((c) => [String(c._id), c.name]),
    );

    const groups = new Map();
    for (const b of bookings) {
      const v = vendorMap.get(String(b.vendor));
      const svc = serviceMap.get(String(b.service));
      const catId = svc?.category ? String(svc.category) : (v?.categories?.[0] ? String(v.categories[0]) : '');
      const catName = catId ? (categoryMap.get(catId) ?? 'Uncategorised') : 'Uncategorised';
      const key = `${String(b.vendor)}|${catId}`;
      if (!groups.has(key)) {
        groups.set(key, {
          vendorId: b.vendor,
          vendor: v?.businessName ?? 'Unknown vendor',
          categoryId: catId || null,
          category: catName,
          bookings: 0,
          completedBookings: 0,
          refundedBookings: 0,
          grossRevenuePaise: 0,
          refundsPaise: 0,
          netRevenuePaise: 0,
          commissionPaise: 0,
          vendorSharePaise: 0,
        });
      }
      const g = groups.get(key);
      const isRefunded = ['refund_pending', 'refunded'].includes(b.payment?.status);
      const gross = b.payment?.amountPaise ?? b.serviceSnapshot?.pricePaise ?? 0;
      const refund = isRefunded ? gross : 0;
      const net = gross - refund;
      const pct = pctFor(config, v ?? {}, 'booking', catId ? [catId] : v?.categories ?? []);
      const commission = net > 0 ? Math.round((net * pct) / 100) : 0;

      g.bookings += 1;
      if (b.status === 'completed') g.completedBookings += 1;
      if (isRefunded) g.refundedBookings += 1;
      g.grossRevenuePaise += gross;
      g.refundsPaise += refund;
      g.netRevenuePaise += net;
      g.commissionPaise += commission;
      g.vendorSharePaise += net - commission;
    }

    const rows = [...groups.values()].sort(
      (a, b) => b.netRevenuePaise - a.netRevenuePaise || a.vendor.localeCompare(b.vendor) || a.category.localeCompare(b.category),
    );
    if (format === 'csv') return sendCsv(res, `service-revenue-${from}-to-${to}.csv`, SERVICE_COLUMNS, rows);
    res.json({
      from,
      to,
      timezone: tz,
      totals: {
        groups: rows.length,
        bookings: sum(rows, 'bookings'),
        completedBookings: sum(rows, 'completedBookings'),
        refundedBookings: sum(rows, 'refundedBookings'),
        ...totalsOf(rows, SERVICE_MONEY),
      },
      definitions: SERVICE_DEFINITIONS,
      rows,
    });
  },
);

// ---- Sellers summary ----

const SELLER_MONEY = [
  'itemsPaise',
  'cancelledItemsPaise',
  'returnedItemsPaise',
  'netItemsPaise',
  'returnRefundsPaise',
  'settledGrossPaise',
  'settledCommissionPaise',
  'settledRefundsPaise',
  'settledNetPaise',
  'paidOutPaise',
];
const SELLER_DEFINITIONS = {
  period: 'Orders placed and non-void settlements created on the local days from..to, both included.',
  itemsPaise: 'Gross item value (price x quantity) across placed orders for the seller.',
  cancelledItemsPaise: 'Item value of cancelled lines for the seller.',
  returnedItemsPaise: 'Item value of refunded return requests on those orders.',
  netItemsPaise: 'itemsPaise - cancelledItemsPaise - returnedItemsPaise.',
  settledNetPaise: 'Sum of netPaise across non-void settlements created for the seller in the period.',
  paidOutPaise: 'Sum of netPaise for settlements marked paid in the period.',
};
const SELLER_COLUMNS = [
  { label: 'Seller', value: text('seller') },
  { label: 'Orders', value: 'orders' },
  { label: 'Items (INR)', value: money('itemsPaise') },
  { label: 'Cancelled items (INR)', value: money('cancelledItemsPaise') },
  { label: 'Returned items (INR)', value: money('returnedItemsPaise') },
  { label: 'Net items (INR)', value: money('netItemsPaise') },
  { label: 'Return refunds (INR)', value: money('returnRefundsPaise') },
  { label: 'Settlements', value: 'settlementsCount' },
  { label: 'Settled gross (INR)', value: money('settledGrossPaise') },
  { label: 'Settled commission (INR)', value: money('settledCommissionPaise') },
  { label: 'Settled refunds (INR)', value: money('settledRefundsPaise') },
  { label: 'Settled net (INR)', value: money('settledNetPaise') },
  { label: 'Paid out (INR)', value: money('paidOutPaise') },
];

router.get(
  '/sellers',
  requirePermission(P.ORDERS_READ),
  validate({ query: { ...rangeQuery, sellerId: objectId.optional() } }),
  async (req, res) => {
    const { from, to, format, sellerId } = req.valid.query;
    const { start, end } = window({ from, to });
    const orderFilter = {
      createdAt: { $gte: start, $lt: end },
      status: { $ne: 'pending_payment' },
      ...(sellerId && { 'items.seller': sellerId }),
    };
    const settlementFilter = {
      createdAt: { $gte: start, $lt: end },
      status: { $ne: 'void' },
      ...(sellerId && { vendor: sellerId }),
    };
    await Promise.all([guardSize(ShopOrder, orderFilter, MAX_SCAN), guardSize(Settlement, settlementFilter, MAX_SCAN)]);

    const [orders, settlements] = await Promise.all([
      ShopOrder.find(orderFilter).select('items.seller items.pricePaise items.qty items.cancelled').lean(),
      Settlement.find(settlementFilter).select('vendor status totals').lean(),
    ]);
    const returns = orders.length
      ? await ReturnRequest.find({
          order: { $in: orders.map((o) => o._id) },
          status: 'refunded',
          ...(sellerId && { seller: sellerId }),
        })
          .select('seller items.pricePaise items.qty refund.amountPaise')
          .lean()
      : [];

    const bySeller = new Map();
    const entry = (id) => {
      const key = String(id);
      if (!bySeller.has(key)) {
        bySeller.set(key, {
          vendorId: id,
          orderIds: new Set(),
          itemsPaise: 0,
          cancelledItemsPaise: 0,
          returnedItemsPaise: 0,
          returnRefundsPaise: 0,
          settlementsCount: 0,
          settledGrossPaise: 0,
          settledCommissionPaise: 0,
          settledRefundsPaise: 0,
          settledNetPaise: 0,
          paidOutPaise: 0,
        });
      }
      return bySeller.get(key);
    };

    for (const o of orders) {
      for (const i of o.items) {
        if (sellerId && String(i.seller) !== String(sellerId)) continue;
        const s = entry(i.seller);
        s.orderIds.add(String(o._id));
        const val = (i.pricePaise ?? 0) * (i.qty ?? 0);
        s.itemsPaise += val;
        if (i.cancelled) s.cancelledItemsPaise += val;
      }
    }
    for (const r of returns) {
      const s = entry(r.seller);
      s.returnedItemsPaise += linePaise(r.items ?? []);
      s.returnRefundsPaise += r.refund?.amountPaise ?? 0;
    }
    for (const st of settlements) {
      const s = entry(st.vendor);
      s.settlementsCount += 1;
      s.settledGrossPaise += st.totals?.grossPaise ?? 0;
      s.settledCommissionPaise += st.totals?.commissionPaise ?? 0;
      s.settledRefundsPaise += st.totals?.refundsPaise ?? 0;
      s.settledNetPaise += st.totals?.netPaise ?? 0;
      if (st.status === 'paid') s.paidOutPaise += st.totals?.netPaise ?? 0;
    }

    const names = await vendorNames([...bySeller.keys()]);
    const rows = [...bySeller.values()]
      .map(({ orderIds, ...s }) => ({
        ...s,
        seller: names.get(String(s.vendorId)) ?? 'Unknown seller',
        orders: orderIds.size,
        netItemsPaise: s.itemsPaise - s.cancelledItemsPaise - s.returnedItemsPaise,
      }))
      .sort((a, b) => b.netItemsPaise - a.netItemsPaise || b.settledNetPaise - a.settledNetPaise || a.seller.localeCompare(b.seller));

    if (format === 'csv') return sendCsv(res, `sellers-${from}-to-${to}.csv`, SELLER_COLUMNS, rows);
    res.json({
      from,
      to,
      timezone: tz,
      totals: {
        sellers: rows.length,
        orders: sum(rows, 'orders'),
        settlementsCount: sum(rows, 'settlementsCount'),
        ...totalsOf(rows, SELLER_MONEY),
      },
      definitions: SELLER_DEFINITIONS,
      rows,
    });
  },
);

// ---- Customers spend summary ----

const CUSTOMER_MONEY = ['bookingSpendPaise', 'orderSpendPaise', 'totalSpendPaise'];
const CUSTOMER_DEFINITIONS = {
  period: 'Completed/paid bookings (scheduledAt) and placed non-cancelled shop orders (createdAt) on the local days from..to, both included.',
  privacy: 'Includes only user id and display name; phone numbers, emails and addresses are omitted.',
  bookingSpendPaise: 'Sum of non-refunded completed or paid booking amounts.',
  orderSpendPaise: 'Net customer spend on non-cancelled shop orders (payable minus refunds).',
  totalSpendPaise: 'bookingSpendPaise + orderSpendPaise.',
};
const CUSTOMER_COLUMNS = [
  { label: 'User ID', value: (r) => String(r.userId) },
  { label: 'Name', value: text('name') },
  { label: 'Bookings', value: 'bookingCount' },
  { label: 'Booking spend (INR)', value: money('bookingSpendPaise') },
  { label: 'Orders', value: 'orderCount' },
  { label: 'Order spend (INR)', value: money('orderSpendPaise') },
  { label: 'Total spend (INR)', value: money('totalSpendPaise') },
];

router.get(
  '/customers',
  requirePermission(P.USERS_READ),
  validate({ query: rangeQuery }),
  async (req, res) => {
    const { from, to, format } = req.valid.query;
    const { start, end } = window({ from, to });
    const bookingFilter = {
      scheduledAt: { $gte: start, $lt: end },
      $or: [{ status: 'completed', 'payment.status': { $in: ['unpaid', 'paid'] } }, { 'payment.status': 'paid' }],
    };
    const orderFilter = {
      createdAt: { $gte: start, $lt: end },
      status: { $nin: ['pending_payment', 'cancelled'] },
    };
    await Promise.all([guardSize(Booking, bookingFilter, MAX_SCAN), guardSize(ShopOrder, orderFilter, MAX_SCAN)]);

    const [bookings, orders] = await Promise.all([
      Booking.find(bookingFilter).select('user serviceSnapshot.pricePaise payment.amountPaise').lean(),
      ShopOrder.find(orderFilter).select('user pricing.totalPaise payment.amountPaise payment.refundedPaise payment.refunds').lean(),
    ]);

    const byUser = new Map();
    const entry = (userId) => {
      const key = String(userId);
      if (!byUser.has(key)) {
        byUser.set(key, { userId, bookingCount: 0, bookingSpendPaise: 0, orderCount: 0, orderSpendPaise: 0 });
      }
      return byUser.get(key);
    };

    for (const b of bookings) {
      const u = entry(b.user);
      u.bookingCount += 1;
      u.bookingSpendPaise += b.payment?.amountPaise ?? b.serviceSnapshot?.pricePaise ?? 0;
    }
    for (const o of orders) {
      const u = entry(o.user);
      const payable = o.payment?.amountPaise ?? o.pricing?.totalPaise ?? 0;
      const refunded = o.payment?.refundedPaise ?? (o.payment?.refunds ?? []).reduce((n, r) => n + (r.amountPaise ?? 0), 0);
      u.orderCount += 1;
      u.orderSpendPaise += Math.max(0, payable - refunded);
    }

    const userIds = [...byUser.keys()];
    const users = userIds.length ? await User.find({ _id: { $in: userIds } }).select('name').lean() : [];
    const userNames = new Map(users.map((u) => [String(u._id), u.name ?? '']));

    const rows = [...byUser.values()]
      .map((u) => ({
        ...u,
        name: userNames.get(String(u.userId)) ?? '',
        totalSpendPaise: u.bookingSpendPaise + u.orderSpendPaise,
      }))
      .sort((a, b) => b.totalSpendPaise - a.totalSpendPaise || String(a.userId).localeCompare(String(b.userId)));

    if (format === 'csv') return sendCsv(res, `customers-${from}-to-${to}.csv`, CUSTOMER_COLUMNS, rows);
    res.json({
      from,
      to,
      timezone: tz,
      totals: {
        customers: rows.length,
        bookingCount: sum(rows, 'bookingCount'),
        orderCount: sum(rows, 'orderCount'),
        ...totalsOf(rows, CUSTOMER_MONEY),
      },
      definitions: CUSTOMER_DEFINITIONS,
      rows,
    });
  },
);

// ---- Cross-tenant summary ----

const TENANT_MONEY = ['bookingsRevenuePaise', 'ordersRevenuePaise', 'subscriptionInvoicesTotalPaise', 'totalRevenuePaise'];
const TENANT_DEFINITIONS = {
  period: 'Active tenants summarised over the local days from..to, both included.',
  bookingsRevenuePaise: 'Completed or paid non-refunded bookings revenue in the tenant.',
  ordersRevenuePaise: 'Net customer spend on non-cancelled shop orders in the tenant.',
  subscriptionInvoicesTotalPaise: 'Total invoiced amount across vendor subscription invoices issued in the period.',
  totalRevenuePaise: 'bookingsRevenuePaise + ordersRevenuePaise + subscriptionInvoicesTotalPaise.',
};
const TENANT_COLUMNS = [
  { label: 'Tenant', value: text('tenant') },
  { label: 'Name', value: text('name') },
  { label: 'Plan', value: text('plan') },
  { label: 'Bookings', value: 'bookingsCount' },
  { label: 'Bookings revenue (INR)', value: money('bookingsRevenuePaise') },
  { label: 'Shop orders', value: 'ordersCount' },
  { label: 'Shop orders revenue (INR)', value: money('ordersRevenuePaise') },
  { label: 'Subscription invoices', value: 'subscriptionInvoicesCount' },
  { label: 'Subscription invoice total (INR)', value: money('subscriptionInvoicesTotalPaise') },
  { label: 'Total revenue (INR)', value: money('totalRevenuePaise') },
];

router.get(
  '/tenants',
  requirePermission(P.TENANTS_MANAGE),
  validate({ query: rangeQuery }),
  async (req, res) => {
    const { from, to, format } = req.valid.query;
    const { start, end } = window({ from, to });
    const tenants = await Tenant.find({ status: 'active' }).select('slug name plan').sort({ slug: 1 }).lean();

    const rows = await Promise.all(
      tenants.map((t) =>
        runWithTenant(t.slug, async () => {
          const [bookingAgg, orderAgg, invoiceAgg] = await Promise.all([
            Booking.aggregate([
              {
                $match: {
                  scheduledAt: { $gte: start, $lt: end },
                  $or: [{ status: 'completed', 'payment.status': { $in: ['unpaid', 'paid'] } }, { 'payment.status': 'paid' }],
                },
              },
              {
                $group: {
                  _id: null,
                  count: { $sum: 1 },
                  revenuePaise: { $sum: { $ifNull: ['$payment.amountPaise', { $ifNull: ['$serviceSnapshot.pricePaise', 0] }] } },
                },
              },
            ]),
            ShopOrder.aggregate([
              { $match: { createdAt: { $gte: start, $lt: end }, status: { $nin: ['pending_payment', 'cancelled'] } } },
              {
                $group: {
                  _id: null,
                  count: { $sum: 1 },
                  revenuePaise: {
                    $sum: {
                      $max: [
                        0,
                        {
                          $subtract: [
                            { $ifNull: ['$payment.amountPaise', { $ifNull: ['$pricing.totalPaise', 0] }] },
                            { $ifNull: ['$payment.refundedPaise', 0] },
                          ],
                        },
                      ],
                    },
                  },
                },
              },
            ]),
            SubscriptionInvoice.aggregate([
              { $match: { issuedAt: { $gte: start, $lt: end } } },
              { $group: { _id: null, count: { $sum: 1 }, totalPaise: { $sum: { $ifNull: ['$totalPaise', 0] } } } },
            ]),
          ]);
          const bookingsCount = bookingAgg[0]?.count ?? 0;
          const bookingsRevenuePaise = bookingAgg[0]?.revenuePaise ?? 0;
          const ordersCount = orderAgg[0]?.count ?? 0;
          const ordersRevenuePaise = orderAgg[0]?.revenuePaise ?? 0;
          const subscriptionInvoicesCount = invoiceAgg[0]?.count ?? 0;
          const subscriptionInvoicesTotalPaise = invoiceAgg[0]?.totalPaise ?? 0;
          return {
            tenant: t.slug,
            name: t.name,
            plan: t.plan ?? '',
            bookingsCount,
            bookingsRevenuePaise,
            ordersCount,
            ordersRevenuePaise,
            subscriptionInvoicesCount,
            subscriptionInvoicesTotalPaise,
            totalRevenuePaise: bookingsRevenuePaise + ordersRevenuePaise + subscriptionInvoicesTotalPaise,
          };
        }),
      ),
    );

    if (format === 'csv') return sendCsv(res, `tenants-${from}-to-${to}.csv`, TENANT_COLUMNS, rows);
    res.json({
      from,
      to,
      timezone: tz,
      totals: {
        tenants: rows.length,
        bookingsCount: sum(rows, 'bookingsCount'),
        ordersCount: sum(rows, 'ordersCount'),
        subscriptionInvoicesCount: sum(rows, 'subscriptionInvoicesCount'),
        ...totalsOf(rows, TENANT_MONEY),
      },
      definitions: TENANT_DEFINITIONS,
      rows,
    });
  },
);

export default router;
