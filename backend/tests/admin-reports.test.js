import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../src/common/csv.js';
import { ROLES } from '../src/common/roles.js';
import { Settlement } from '../src/modules/finance/finance.model.js';
import { SubscriptionInvoice } from '../src/modules/plans/plan.model.js';
import { ReturnRequest } from '../src/modules/shop/aftercare.model.js';
import { ShopOrder } from '../src/modules/shop/shop.model.js';
import { Vendor } from '../src/modules/vendors/vendor.model.js';
import { createAdmin, signUpByPhone, startDb, stopDb, tenantRun } from './helpers.js';

// Admin finance reports: shop orders, settlements and the GST summary, as JSON and CSV.
// Data is seeded straight into the database so dates sit exactly on local-day boundaries (IST).

const id = () => new mongoose.Types.ObjectId();
const ist = (s) => new Date(`${s}:00+05:30`);
const MARCH = 'from=2026-03-01&to=2026-03-31';
const KA = { name: 'Asha Secretname', phone: '+919800011111', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };

let admin, staff, parent, A, B, C;

async function order({ createdAt, ...fields }) {
  const doc = await ShopOrder.create({ code: `O${Math.random().toString(36).slice(2, 8).toUpperCase()}`, user: id(), address: KA, ...fields });
  await ShopOrder.collection.updateOne({ _id: doc._id }, { $set: { createdAt } });
  return doc;
}
const item = (seller, sku, pricePaise, qty, extra = {}) => ({ product: id(), seller, sku, name: sku, pricePaise, qty, ...extra });
const csvObjects = (text) => {
  const [header, ...rows] = parseCsv(text);
  return { header, rows: rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]]))) };
};

beforeAll(async () => {
  await startDb();
  admin = await createAdmin();
  staff = await createAdmin(ROLES.STAFF);
  parent = await signUpByPhone('Parent');
  await tenantRun(async () => {
    const vendor = (businessName, seller) =>
      Vendor.create({ owner: id(), businessName, address: { line1: 'x', city: 'Bengaluru' }, location: { type: 'Point', coordinates: [77.59, 12.97] }, status: 'active', seller: { status: 'approved', ...seller } });
    A = await vendor('Alpha Pets', { legalName: 'Alpha Pets LLP', gstin: '29ABCDE1234F1Z5', pan: 'PQRSX6789K', bank: { accountName: 'Secret Holder', accountNumberLast4: '9876', ifsc: 'ZZZZ0999999' } });
    B = await vendor('Beta Supplies', { legalName: 'Beta Supplies Pvt Ltd', gstin: '27ABCDE1234F1Z5' });
    C = await vendor('=HYPERLINK("http://evil.test","x")', {});

    // O1: online, Karnataka seller to Karnataka. One line cancelled (refunded), one unit returned (refunded).
    const o1 = await order({
      createdAt: ist('2026-03-01T00:10'),
      items: [item(A._id, 'A1', 11800, 2, { hsn: '2309', gstRate: 18 }), item(A._id, 'A2', 10500, 1, { hsn: '2309', gstRate: 5, cancelled: true, cancelledAt: ist('2026-03-01T01:00') })],
      fulfilments: [{ seller: A._id, status: 'delivered', deliveryPaise: 4900, deliveredAt: ist('2026-03-05T10:00') }],
      pricing: { subtotalPaise: 34100, deliveryPaise: 4900, totalPaise: 39000 },
      paymentMethod: 'online',
      status: 'delivered',
      deliveredAt: ist('2026-03-05T10:00'),
      payment: {
        status: 'paid', amountPaise: 39000, paidAt: ist('2026-03-01T00:11'), paymentId: 'pay_O1', refundedPaise: 22300,
        refunds: [{ amountPaise: 10500, status: 'processed', reason: 'Cancelled' }, { amountPaise: 11800, status: 'processed', reason: 'Return R1' }],
      },
    });
    await ReturnRequest.create({ code: 'R1', order: o1._id, user: id(), seller: A._id, items: [{ sku: 'A1', qty: 1, pricePaise: 11800 }], reason: 'damaged', status: 'refunded', refund: { amountPaise: 11800, method: 'gateway', status: 'processed', at: ist('2026-03-10T12:00') } });

    // O2: cash on delivery, Maharashtra seller to Karnataka (inter-state), a line cancelled before delivery.
    // Placed and delivered in the last minutes of the period.
    await order({
      createdAt: ist('2026-03-31T23:50'),
      items: [item(B._id, 'B1', 11200, 1, { hsn: '4201', gstRate: 12 }), item(B._id, 'B2', 5000, 1, { cancelled: true })],
      fulfilments: [{ seller: B._id, status: 'delivered', deliveredAt: ist('2026-03-31T23:55') }],
      pricing: { subtotalPaise: 16200, totalPaise: 16200 },
      paymentMethod: 'cod',
      status: 'delivered',
      deliveredAt: ist('2026-03-31T23:55'),
      payment: { status: 'paid', amountPaise: 11200, paidAt: ist('2026-03-31T23:55') },
    });

    // O3: cash on delivery from a seller with no GSTIN, no HSN or rate, no state in the address;
    // returned with a manual refund not yet paid out.
    const o3 = await order({
      createdAt: ist('2026-03-15T09:00'),
      address: { ...KA, state: undefined },
      items: [item(C._id, 'C1', 9999, 1)],
      fulfilments: [{ seller: C._id, status: 'delivered', deliveredAt: ist('2026-03-16T09:00') }],
      pricing: { subtotalPaise: 9999, totalPaise: 9999 },
      paymentMethod: 'cod',
      status: 'delivered',
      payment: { status: 'paid', amountPaise: 9999, paidAt: ist('2026-03-16T09:00'), refundedPaise: 9999, refunds: [{ amountPaise: 9999, status: 'pending', reason: 'Return R3 (manual)' }] },
    });
    await ReturnRequest.create({ code: 'R3', order: o3._id, user: id(), seller: C._id, items: [{ sku: 'C1', qty: 1, pricePaise: 9999 }], reason: 'other', status: 'refunded', refund: { amountPaise: 9999, method: 'manual', status: 'pending', at: ist('2026-03-20T09:00') } });

    // O4: placed the minute before the period starts (not in the orders report), delivered inside it (in GST).
    await order({
      createdAt: ist('2026-02-28T23:50'),
      items: [item(A._id, 'A1', 11800, 1, { hsn: '2309', gstRate: 18 })],
      fulfilments: [{ seller: A._id, status: 'delivered', deliveredAt: ist('2026-03-02T10:00') }],
      pricing: { subtotalPaise: 11800, totalPaise: 11800 },
      paymentMethod: 'online',
      status: 'delivered',
      payment: { status: 'paid', amountPaise: 11800, paidAt: ist('2026-02-28T23:51') },
    });
    // O5: the minute after the period. O6: never paid. O7: paid, then cancelled in full and refunded.
    await order({ createdAt: ist('2026-04-01T00:05'), items: [item(A._id, 'A1', 11800, 1)], fulfilments: [{ seller: A._id, status: 'placed' }], pricing: { subtotalPaise: 11800, totalPaise: 11800 }, paymentMethod: 'cod', status: 'placed' });
    await order({ createdAt: ist('2026-03-12T10:00'), items: [item(A._id, 'A1', 11800, 1)], fulfilments: [{ seller: A._id, status: 'pending_payment' }], pricing: { subtotalPaise: 11800, totalPaise: 11800 }, paymentMethod: 'online', status: 'pending_payment' });
    await order({
      createdAt: ist('2026-03-20T10:00'),
      items: [item(B._id, 'B1', 5000, 1, { cancelled: true })],
      fulfilments: [{ seller: B._id, status: 'cancelled' }],
      pricing: { subtotalPaise: 5000, totalPaise: 5000 },
      paymentMethod: 'online',
      status: 'cancelled',
      payment: { status: 'refunded', amountPaise: 5000, paidAt: ist('2026-03-20T10:01'), refundedPaise: 5000, refunds: [{ amountPaise: 5000, status: 'processed', reason: 'Cancelled' }] },
    });

    // Plan invoices Nurvia issued: one in the period, one the minute after.
    const invoice = (number, issuedAt) =>
      SubscriptionInvoice.create({
        number, issuedAt, vendor: A._id, order: id(), supplier: { legalName: 'Nurvia Petcare Pvt Ltd', gstin: '29AAACN0000A1Z5', stateCode: '29' }, recipient: { name: 'Alpha Pets', stateCode: '29' },
        placeOfSupply: '29', lines: [{ description: 'Pro plan', sac: '998314', taxablePaise: 100000 }], taxablePaise: 100000, gstRatePct: 18, cgstPaise: 9000, sgstPaise: 9000, totalPaise: 118000,
      });
    await invoice('NUR/25-26/000001', ist('2026-03-10T10:00'));
    await invoice('NUR/26-27/000001', ist('2026-04-01T00:05'));

    const settlement = async ({ createdAt, ...fields }) => {
      const doc = await Settlement.create({ code: `ST${Math.random().toString(36).slice(2, 8).toUpperCase()}`, periodFrom: ist('2026-03-01T00:00'), periodTo: ist('2026-03-16T00:00'), ...fields });
      await Settlement.collection.updateOne({ _id: doc._id }, { $set: { createdAt } });
      return doc;
    };
    await settlement({
      code: 'STPAID1',
      createdAt: ist('2026-03-21T10:00'),
      vendor: A._id,
      status: 'paid',
      paidAt: ist('2026-03-22T10:00'),
      payoutReference: '\t@SUM(1)',
      lines: [
        { kind: 'order', ref: id(), code: 'O1', date: ist('2026-03-05T10:00'), collectedBy: 'nurvia', grossPaise: 28400, commissionPct: 12, commissionPaise: 2832, netPaise: 25568 },
        { kind: 'return_refund', ref: id(), code: 'R1', date: ist('2026-03-10T12:00'), collectedBy: 'nurvia', grossPaise: -11800, commissionPct: 12, commissionPaise: -1416, netPaise: -10384 },
      ],
      totals: { grossPaise: 28400, refundsPaise: 11800, commissionPaise: 1416, netPaise: 15184, lineCount: 2 },
      statusHistory: [{ status: 'draft' }, { status: 'approved', at: ist('2026-03-21T12:00') }, { status: 'paid' }],
    });
    await settlement({ code: 'STVOID1', createdAt: ist('2026-03-25T10:00'), vendor: B._id, status: 'void', lines: [], totals: { grossPaise: 0, refundsPaise: 0, commissionPaise: 0, netPaise: 0, lineCount: 0 } });
    await settlement({
      code: 'STAPR01',
      createdAt: ist('2026-04-01T00:05'),
      vendor: B._id,
      lines: [{ kind: 'order', ref: id(), code: 'O2', collectedBy: 'seller', grossPaise: 11200, commissionPct: 12, commissionPaise: 1344, netPaise: -1344 }],
      totals: { grossPaise: 11200, refundsPaise: 0, commissionPaise: 1344, netPaise: -1344, lineCount: 1 },
    });
  });
});

afterAll(stopDb);

const SECRETS = ['ZZZZ0999999', 'Secret Holder', 'PQRSX6789K', 'Asha Secretname', '+919800011111', '12 MG Road'];
const expectNoSecrets = (payload) => {
  const s = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (const secret of SECRETS) expect(s).not.toContain(secret);
};

describe('access and validation', () => {
  it('requires the admin panel and the right permission', async () => {
    await parent.http.get(`/admin/finance/reports/orders?${MARCH}`).expect(403);
    await staff.http.get(`/admin/finance/reports/orders?${MARCH}`).expect(200); // staff hold orders.read
    await staff.http.get(`/admin/finance/reports/settlements?${MARCH}`).expect(403); // but not finance.manage
    await staff.http.get(`/admin/finance/reports/gst?${MARCH}`).expect(403);
  });

  it('takes local calendar days and caps the range', async () => {
    await admin.http.get('/admin/finance/reports/orders?from=2026-03-31&to=2026-03-01').expect(400);
    await admin.http.get('/admin/finance/reports/orders?from=2026-02-30&to=2026-03-01').expect(400);
    await admin.http.get('/admin/finance/reports/orders?from=2026-3-1&to=2026-03-31').expect(400);
    await admin.http.get('/admin/finance/reports/orders?from=2025-03-01&to=2026-03-02').expect(400); // 367 days
    await admin.http.get('/admin/finance/reports/orders?from=2025-03-02&to=2026-03-02').expect(200); // 366 days
    await admin.http.get('/admin/finance/reports/gst?from=2026-03-01').expect(400);
  });
});

describe('shop orders report', () => {
  it('counts orders placed on the local days asked for, with cancellations, returns and refunds', async () => {
    const { body } = await admin.http.get(`/admin/finance/reports/orders?${MARCH}`).expect(200);
    // O4 (23:50 the day before) and O5 (00:05 the day after) fall outside; the unpaid O6 is left out.
    expect(body.rows).toHaveLength(4);
    expect(body.timezone).toBe('UTC+05:30');
    const [o1, o3, o7, o2] = body.rows;
    expect(o1).toMatchObject({
      itemsPaise: 34100, cancelledItemsPaise: 10500, returnedItemsPaise: 11800, netItemsPaise: 11800, cancelledLines: 1,
      collectedPaise: 39000, refundedPaise: 22300, returnRefundsPaise: 11800, cancellationRefundsPaise: 10500, netReceivedPaise: 16700, shipToState: 'Karnataka', sellers: ['Alpha Pets'],
    });
    expect(o3).toMatchObject({ collectedPaise: 9999, refundedPaise: 9999, manualRefundsPendingPaise: 9999, netReceivedPaise: 0, shipToState: '' });
    expect(o7).toMatchObject({ status: 'cancelled', collectedPaise: 5000, refundedPaise: 5000, cancellationRefundsPaise: 5000, netReceivedPaise: 0, cancelledItemsPaise: 5000 });
    // Cash on delivery: the amount due was cut by the cancellation before delivery, so nothing was refunded.
    expect(o2).toMatchObject({ payablePaise: 11200, collectedPaise: 11200, cancelledItemsPaise: 5000, refundedPaise: 0, netReceivedPaise: 11200 });
    expect(body.totals).toMatchObject({ orders: 4, collectedPaise: 65199, refundedPaise: 37299, netReceivedPaise: 27900, manualRefundsPendingPaise: 9999, returnRefundsPaise: 21799, cancellationRefundsPaise: 15500 });
    expectNoSecrets(body);

    const unpaid = await admin.http.get(`/admin/finance/reports/orders?${MARCH}&status=pending_payment`).expect(200);
    expect(unpaid.body.rows).toHaveLength(1);
    expect(unpaid.body.rows[0]).toMatchObject({ collectedPaise: 0, uncollectedPaise: 11800 });

    const seller = await admin.http.get(`/admin/finance/reports/orders?${MARCH}&sellerId=${B._id}`).expect(200);
    expect(seller.body.rows.map((r) => r.sellers[0])).toEqual(['Beta Supplies', 'Beta Supplies']);
  });

  it('exports CSV in rupees, guarding against formulas and leaving out customer details', async () => {
    const res = await admin.http.get(`/admin/finance/reports/orders?${MARCH}&format=csv`).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('shop-orders-2026-03-01-to-2026-03-31.csv');
    const { header, rows } = csvObjects(res.text);
    expect(header).toContain('Net received (INR)');
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ 'Item value (INR)': '341.00', 'Refunded (INR)': '223.00', 'Net received (INR)': '167.00', 'Placed at (UTC+05:30)': '2026-03-01 00:10', 'Gateway payment ID': 'pay_O1' });
    expect(rows[1].Sellers).toBe(`'=HYPERLINK("http://evil.test","x")`);
    expect(res.text).not.toMatch(/(^|,|")=HYPERLINK/m);
    expectNoSecrets(res.text);
  });
});

describe('settlements report', () => {
  it('lists settlements created in the period, leaving out void ones and bank details', async () => {
    const { body } = await admin.http.get(`/admin/finance/reports/settlements?${MARCH}`).expect(200);
    expect(body.rows.map((r) => r.code)).toEqual(['STPAID1']);
    expect(body.rows[0]).toMatchObject({ vendor: 'Alpha Pets', orders: 1, returnRefunds: 1, grossPaise: 28400, refundsPaise: 11800, commissionPaise: 1416, netPaise: 15184, nurviaCollectedGrossPaise: 28400, sellerCollectedGrossPaise: 0 });
    expect(body.rows[0].lines).toBeUndefined();
    expectNoSecrets(body);

    const voided = await admin.http.get(`/admin/finance/reports/settlements?${MARCH}&status=void`).expect(200);
    expect(voided.body.rows.map((r) => r.code)).toEqual(['STVOID1']);
    const paid = await admin.http.get('/admin/finance/reports/settlements?from=2026-03-22&to=2026-03-22&basis=paid').expect(200);
    expect(paid.body.rows.map((r) => r.code)).toEqual(['STPAID1']);
    const april = await admin.http.get('/admin/finance/reports/settlements?from=2026-04-01&to=2026-04-01').expect(200);
    expect(april.body.rows.map((r) => r.code)).toEqual(['STAPR01']);
    expect(april.body.totals.netPaise).toBe(-1344);
  });

  it('exports settlements and their lines as CSV', async () => {
    const res = await admin.http.get(`/admin/finance/reports/settlements?${MARCH}&format=csv`).expect(200);
    const { rows } = csvObjects(res.text);
    expect(rows[0]).toMatchObject({ 'Settlement code': 'STPAID1', 'Net payable to vendor (INR)': '151.84', 'Approved at (UTC+05:30)': '2026-03-21 12:00', 'Payout reference': "'\t@SUM(1)" });
    expectNoSecrets(res.text);

    const lines = await admin.http.get(`/admin/finance/reports/settlements?${MARCH}&format=csv&level=line`).expect(200);
    const parsed = csvObjects(lines.text);
    expect(parsed.rows.map((r) => [r['Line type'], r['Gross (INR)'], r['Net to vendor (INR)']])).toEqual([
      ['order', '284.00', '255.68'],
      ['return_refund', '-118.00', '-103.84'],
    ]);
  });
});

describe('GST summary', () => {
  it('summarises delivered goods less refunded returns by seller, HSN, recorded rate and place of supply', async () => {
    const { body } = await admin.http.get(`/admin/finance/reports/gst?${MARCH}`).expect(200);
    const find = (lineType, supplier, extra = {}) => body.rows.find((r) => r.lineType === lineType && r.supplier === supplier && Object.entries(extra).every(([k, v]) => r[k] === v));

    // Alpha: O1 (2 units) and O4 (placed in February, delivered in March), less one returned unit. The cancelled 5% line is not there.
    expect(find('goods', 'Alpha Pets LLP', { ratePct: 18 })).toMatchObject({
      hsnSac: '2309', placeOfSupply: 'Karnataka', supplyType: 'intra', units: 3, grossPaise: 35400, returnedUnits: 1, returnedPaise: 11800, netPaise: 23600,
      taxablePaise: 20000, gstPaise: 3600, cgstPaise: 1800, sgstPaise: 1800, igstPaise: 0,
    });
    expect(find('goods', 'Alpha Pets LLP', { ratePct: 5 })).toBeUndefined();
    // Beta: Maharashtra seller, Karnataka customer, delivered at 23:55 on the last day.
    expect(find('goods', 'Beta Supplies Pvt Ltd')).toMatchObject({ supplyType: 'inter', units: 1, netPaise: 11200, taxablePaise: 10000, igstPaise: 1200, cgstPaise: 0 });
    // Nothing recorded for the third seller: no tax is guessed.
    const unknown = find('goods', C.businessName);
    expect(unknown).toMatchObject({ ratePct: null, taxablePaise: null, gstPaise: null, supplyType: 'unknown', placeOfSupply: 'Unknown', grossPaise: 9999, returnedPaise: 9999, netPaise: 0 });
    expect(unknown.notes).toEqual(expect.arrayContaining(['seller GSTIN missing', 'HSN not recorded', 'GST rate not recorded', 'place of supply unknown']));
    expect(find('delivery_charge', 'Alpha Pets LLP')).toMatchObject({ grossPaise: 4900, taxablePaise: null, gstPaise: null });
    // The plan invoice issued in March, as invoiced; April's is left out.
    expect(find('plan_subscription', 'Nurvia Petcare Pvt Ltd')).toMatchObject({ units: 1, hsnSac: '998314', ratePct: 18, taxablePaise: 100000, cgstPaise: 9000, sgstPaise: 9000, igstPaise: 0, grossPaise: 118000, taxBasis: 'as invoiced' });

    expect(body.totals.goods).toMatchObject({ grossPaise: 56599, returnedPaise: 21799, netPaise: 34800, netWithoutRatePaise: 0, impliedTaxablePaise: 30000, impliedGstPaise: 4800, returnRefundsPaise: 21799 });
    expect(body.totals.deliveryChargesPaise).toBe(4900);
    expect(body.dataQuality.sellersWithoutGstin).toBe(1);
    expect(body.missingForStatutoryReturn.length).toBeGreaterThan(5);
    expectNoSecrets(body);
  });

  it('filters to one seller, and exports CSV', async () => {
    const one = await admin.http.get(`/admin/finance/reports/gst?${MARCH}&sellerId=${B._id}`).expect(200);
    expect(one.body.rows.map((r) => [r.lineType, r.supplier])).toEqual([['goods', 'Beta Supplies Pvt Ltd']]);

    const res = await admin.http.get(`/admin/finance/reports/gst?${MARCH}&format=csv`).expect(200);
    expect(res.headers['content-disposition']).toContain('gst-summary-2026-03-01-to-2026-03-31.csv');
    const { rows } = csvObjects(res.text);
    const alpha = rows.find((r) => r['Supplier'] === 'Alpha Pets LLP' && r['GST rate % (recorded)'] === '18');
    expect(alpha).toMatchObject({ 'Net incl. GST (INR)': '236.00', 'Taxable value (INR)': '200.00', 'CGST (INR)': '18.00', 'SGST (INR)': '18.00', 'IGST (INR)': '0.00' });
    const unknown = rows.find((r) => r['Supplier'].includes('HYPERLINK'));
    expect(unknown['Supplier'].startsWith("'=")).toBe(true);
    expect(unknown['Taxable value (INR)']).toBe('');
    expectNoSecrets(res.text);
  });
});
