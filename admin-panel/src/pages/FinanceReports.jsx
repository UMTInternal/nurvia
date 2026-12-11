import { AlertTriangle, Download } from 'lucide-react';
import { useState } from 'react';
import { TabBar } from '../adminKit.jsx';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Table, formatDate, formatDay, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

// ADM-042: finance reports over local (IST) days, both ends included.
// Totals and rows come from the JSON report; the CSV has every row for the accountant.
const REPORTS = {
  orders: { label: 'Shop orders', permission: 'orders.read' },
  settlements: { label: 'Settlements', permission: 'finance.manage' },
  gst: { label: 'GST summary', permission: 'finance.manage' },
  services: { label: 'Services revenue', permission: 'bookings.read' },
  sellers: { label: 'Sellers summary', permission: 'orders.read' },
  customers: { label: 'Customers spend', permission: 'users.read' },
  tenants: { label: 'Tenants', permission: 'tenants.manage' },
};

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;
const words = (key) => key.replace(/Paise$/, '').replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').toLowerCase();
const num = (v) => (v ?? 0).toLocaleString('en-IN');

const COLUMNS = {
  orders: [
    { label: 'Order', render: (r) => <span className="mono">{r.code}</span> },
    { label: 'Placed', render: (r) => formatDate(r.placedAt) },
    { label: 'Status', render: (r) => <Badge value={r.status} /> },
    {
      label: 'Payment',
      render: (r) => (
        <span className="row" style={{ gap: 6 }}>
          <span>{r.paymentMethod}</span>
          <Badge value={r.paymentStatus} />
        </span>
      ),
    },
    { label: 'Sellers', render: (r) => r.sellers?.join(', ') || '—' },
    { label: 'State', render: (r) => r.shipToState || '—' },
    { label: 'Items', num: true, render: (r) => formatRupees(r.itemsPaise) },
    { label: 'Order total', num: true, render: (r) => formatRupees(r.orderTotalPaise) },
    { label: 'Collected', num: true, render: (r) => formatRupees(r.collectedPaise) },
    { label: 'Refunded', num: true, render: (r) => formatRupees(r.refundedPaise) },
    { label: 'Net received', num: true, render: (r) => formatRupees(r.netReceivedPaise) },
  ],
  settlements: [
    { label: 'Code', render: (r) => <span className="mono">{r.code}</span> },
    { label: 'Vendor', render: (r) => r.vendor || '—' },
    { label: 'Status', render: (r) => <Badge value={r.status} /> },
    { label: 'Created', render: (r) => formatDay(r.createdAt) },
    { label: 'Paid', render: (r) => formatDay(r.paidAt) },
    { label: 'Lines', num: true, render: (r) => num(r.lineCount) },
    { label: 'Gross', num: true, render: (r) => formatRupees(r.grossPaise) },
    { label: 'Refunds', num: true, render: (r) => formatRupees(r.refundsPaise) },
    { label: 'Commission', num: true, render: (r) => formatRupees(r.commissionPaise) },
    { label: 'Net payable', num: true, render: (r) => formatRupees(r.netPaise) },
    { label: 'Payout ref', render: (r) => <span className="mono">{r.payoutReference || '—'}</span> },
  ],
  settlementLines: [
    { label: 'Settlement', render: (r) => <span className="mono">{r.settlement}</span> },
    { label: 'Vendor', render: (r) => r.vendor || '—' },
    { label: 'Status', render: (r) => <Badge value={r.status} /> },
    { label: 'Type', render: (r) => (r.kind ?? '').replaceAll('_', ' ') || '—' },
    { label: 'Reference', render: (r) => <span className="mono">{r.code || '—'}</span> },
    { label: 'Date', render: (r) => formatDay(r.date) },
    { label: 'Collected by', render: (r) => (r.collectedBy === 'nurvia' ? 'Nurvia' : 'Seller') },
    { label: 'Gross', num: true, render: (r) => formatRupees(r.grossPaise) },
    { label: 'Comm %', num: true, render: (r) => (r.commissionPct === undefined || r.commissionPct === null ? '—' : `${r.commissionPct}%`) },
    { label: 'Commission', num: true, render: (r) => formatRupees(r.commissionPaise) },
    { label: 'Net', num: true, render: (r) => formatRupees(r.netPaise) },
  ],
  gst: [
    { label: 'Type', render: (r) => (r.lineType ?? '').replaceAll('_', ' ') || '—' },
    { label: 'Supplier', render: (r) => r.supplier || '—' },
    { label: 'GSTIN', render: (r) => <span className="mono">{r.supplierGstin || '—'}</span> },
    { label: 'HSN / SAC', render: (r) => <span className="mono">{r.hsnSac || '—'}</span> },
    { label: 'Rate %', num: true, render: (r) => (r.ratePct === null || r.ratePct === undefined ? '—' : `${r.ratePct}%`) },
    { label: 'Place of supply', render: (r) => r.placeOfSupply || '—' },
    { label: 'Supply', render: (r) => r.supplyType || '—' },
    { label: 'Units', num: true, render: (r) => num(r.units) },
    { label: 'Net incl. GST', num: true, render: (r) => formatRupees(r.netPaise) },
    { label: 'Taxable', num: true, render: (r) => formatRupees(r.taxablePaise) },
    { label: 'CGST', num: true, render: (r) => formatRupees(r.cgstPaise) },
    { label: 'SGST', num: true, render: (r) => formatRupees(r.sgstPaise) },
    { label: 'IGST', num: true, render: (r) => formatRupees(r.igstPaise) },
    { label: 'Total GST', num: true, render: (r) => formatRupees(r.gstPaise) },
    { label: 'Notes', render: (r) => (r.notes?.length ? r.notes.join('; ') : '—') },
  ],
  services: [
    { label: 'Vendor', render: (r) => r.vendor || '—' },
    { label: 'Category', render: (r) => r.category || '—' },
    { label: 'Bookings', num: true, render: (r) => num(r.bookings) },
    { label: 'Completed', num: true, render: (r) => num(r.completedBookings) },
    { label: 'Refunded', num: true, render: (r) => num(r.refundedBookings) },
    { label: 'Gross revenue', num: true, render: (r) => formatRupees(r.grossRevenuePaise) },
    { label: 'Refunds', num: true, render: (r) => formatRupees(r.refundsPaise) },
    { label: 'Net revenue', num: true, render: (r) => formatRupees(r.netRevenuePaise) },
    { label: 'Commission', num: true, render: (r) => formatRupees(r.commissionPaise) },
    { label: 'Vendor share', num: true, render: (r) => formatRupees(r.vendorSharePaise) },
  ],
  sellers: [
    { label: 'Seller', render: (r) => r.seller || '—' },
    { label: 'Orders', num: true, render: (r) => num(r.orders) },
    { label: 'Items', num: true, render: (r) => formatRupees(r.itemsPaise) },
    { label: 'Cancelled', num: true, render: (r) => formatRupees(r.cancelledItemsPaise) },
    { label: 'Returned', num: true, render: (r) => formatRupees(r.returnedItemsPaise) },
    { label: 'Net items', num: true, render: (r) => formatRupees(r.netItemsPaise) },
    { label: 'Return refunds', num: true, render: (r) => formatRupees(r.returnRefundsPaise) },
    { label: 'Settlements', num: true, render: (r) => num(r.settlementsCount) },
    { label: 'Settled net', num: true, render: (r) => formatRupees(r.settledNetPaise) },
    { label: 'Paid out', num: true, render: (r) => formatRupees(r.paidOutPaise) },
  ],
  customers: [
    { label: 'User ID', render: (r) => <span className="mono">{r.userId}</span> },
    { label: 'Name', render: (r) => r.name || '—' },
    { label: 'Bookings', num: true, render: (r) => num(r.bookingCount) },
    { label: 'Booking spend', num: true, render: (r) => formatRupees(r.bookingSpendPaise) },
    { label: 'Orders', num: true, render: (r) => num(r.orderCount) },
    { label: 'Order spend', num: true, render: (r) => formatRupees(r.orderSpendPaise) },
    { label: 'Total spend', num: true, render: (r) => formatRupees(r.totalSpendPaise) },
  ],
  tenants: [
    { label: 'Tenant', render: (r) => <span className="mono">{r.tenant}</span> },
    { label: 'Name', render: (r) => r.name || '—' },
    { label: 'Plan', render: (r) => r.plan || '—' },
    { label: 'Bookings', num: true, render: (r) => num(r.bookingsCount) },
    { label: 'Bookings revenue', num: true, render: (r) => formatRupees(r.bookingsRevenuePaise) },
    { label: 'Orders', num: true, render: (r) => num(r.ordersCount) },
    { label: 'Orders revenue', num: true, render: (r) => formatRupees(r.ordersRevenuePaise) },
    { label: 'Invoices', num: true, render: (r) => num(r.subscriptionInvoicesCount) },
    { label: 'Subscription total', num: true, render: (r) => formatRupees(r.subscriptionInvoicesTotalPaise) },
    { label: 'Total revenue', num: true, render: (r) => formatRupees(r.totalRevenuePaise) },
  ],
};

// Renders a totals object: amounts in paise as rupees, counts as numbers, nested groups as their own tiles.
function Totals({ totals, title }) {
  const flat = Object.entries(totals ?? {}).filter(([, v]) => typeof v === 'number');
  const groups = Object.entries(totals ?? {}).filter(([, v]) => v && typeof v === 'object' && Object.keys(v).length > 0);
  return (
    <div className="stack">
      {title && <h3 style={{ margin: 0 }}>{title}</h3>}
      {flat.length > 0 && (
        <div className="tiles">
          {flat.map(([k, v]) => (
            <div className="tile" key={k}>
              <div className="small muted" style={{ textTransform: 'capitalize' }}>
                {words(k)}
              </div>
              <div className="kpi-value">{/Paise$/.test(k) ? formatRupees(v) : v.toLocaleString('en-IN')}</div>
            </div>
          ))}
        </div>
      )}
      {groups.map(([k, v]) => (
        <Totals key={k} totals={v} title={<span style={{ textTransform: 'capitalize' }}>{words(k)}</span>} />
      ))}
    </div>
  );
}

export default function FinanceReports() {
  const { can } = useSession();
  const allowed = Object.keys(REPORTS).filter((k) => can(REPORTS[k].permission));
  const [filters, setFilter] = useFilters({ report: allowed[0], from: monthStart(), to: today(), basis: 'created', level: 'settlement' });
  const report = allowed.includes(filters.report) ? filters.report : allowed[0];
  const params = { from: filters.from, to: filters.to, ...(report === 'settlements' && { basis: filters.basis, level: filters.level }) };
  const { data, error, loading } = useApi(report && `/admin/finance/reports/${report}`, params, { enabled: Boolean(report) });
  const [downloadError, setDownloadError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloadError(null);
    setDownloading(true);
    try {
      await api.download(`/admin/finance/reports/${report}`, { ...params, format: 'csv' }, `${report}-${filters.from}-to-${filters.to}.csv`);
    } catch (err) {
      setDownloadError(err);
    } finally {
      setDownloading(false);
    }
  };

  if (!report) return <div className="empty">You do not have access to any finance report</div>;

  const columns = report === 'settlements' && filters.level === 'line' ? COLUMNS.settlementLines : COLUMNS[report];
  const rows = data?.rows?.map((r, i) => ({ ...r, _rowKey: i }));

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Finance reports</h1>
      </div>
      <section className="card stack">
        <TabBar tabs={allowed.map((k) => [k, REPORTS[k].label])} value={report} onChange={(k) => setFilter('report', k)} />
        <div className="row" style={{ alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <label className="field">
              From
              <input type="date" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} required />
            </label>
            <label className="field">
              To (inclusive)
              <input type="date" value={filters.to} min={filters.from} onChange={(e) => setFilter('to', e.target.value)} required />
            </label>
            {report === 'settlements' && (
              <>
                <label className="field">
                  Dates by
                  <select value={filters.basis} onChange={(e) => setFilter('basis', e.target.value)}>
                    <option value="created">Created</option>
                    <option value="paid">Paid</option>
                  </select>
                </label>
                <label className="field">
                  Detail
                  <select value={filters.level} onChange={(e) => setFilter('level', e.target.value)}>
                    <option value="settlement">One row per settlement</option>
                    <option value="line">One row per line</option>
                  </select>
                </label>
              </>
            )}
          </div>
          <button onClick={download} disabled={downloading || !filters.from || !filters.to}>
            <Download size={16} /> {downloading ? 'Preparing…' : 'Download CSV'}
          </button>
        </div>
        {!loading && data?.timezone && (
          <div className="small muted">
            Days are local ({data.timezone}). {num(data.rows?.length)} rows in the CSV.
          </div>
        )}
      </section>
      <ErrorNote error={error ?? downloadError} />
      {!loading && report === 'gst' && data?.missingForStatutoryReturn?.length > 0 && (
        <section className="notice" role="note" style={{ border: '1px solid var(--critical)' }}>
          <h2 className="row" style={{ marginTop: 0 }}>
            <AlertTriangle size={18} /> Not enough for a statutory GST return
          </h2>
          <p className="small" style={{ margin: '0 0 6px' }}>
            This summary helps reconcile, but it cannot be filed as is. Missing:
          </p>
          <ul className="small" style={{ margin: 0 }}>
            {data.missingForStatutoryReturn.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        </section>
      )}
      {loading && <div className="empty">Loading…</div>}
      {!loading && data && (
        <>
          <section className="card stack">
            <h2>Totals</h2>
            <Totals totals={data.totals} />
            {data.dataQuality && <Totals totals={data.dataQuality} title="Data quality" />}
            {data.definitions && (
              <details>
                <summary className="small">How each figure is defined</summary>
                <dl className="kv small" style={{ marginTop: 8 }}>
                  {Object.entries(data.definitions).map(([k, v]) => (
                    <div key={k} style={{ display: 'contents' }}>
                      <dt>{words(k)}</dt>
                      <dd>{typeof v === 'string' ? v : JSON.stringify(v)}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </section>
          <section className="card stack">
            <h2>Rows</h2>
            <Table columns={columns} rows={rows} empty="No rows in this period" rowKey={(r) => r._rowKey} />
          </section>
        </>
      )}
    </div>
  );
}
