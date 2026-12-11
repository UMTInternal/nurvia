import { Link } from 'react-router-dom';
import { useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatDay, formatRupees, useApi, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { Picker, istEnd, istStart } from './financeCommon.jsx';

// ADM-041: vendor settlements. A run creates draft settlements for the period; staff approve them,
// pay the vendor outside Nurvia and mark them paid with the bank reference (UTR).
const STATUSES = ['draft', 'approved', 'paid', 'void'];
const KINDS = { booking: 'Booking', order: 'Shop order', return_refund: 'Return refund' };

export const LINE_COLUMNS = [
  { label: 'Date', render: (l) => formatDay(l.date) },
  { label: 'Type', render: (l) => KINDS[l.kind] ?? l.kind },
  { label: 'Code', render: (l) => <span className="mono">{l.code}</span> },
  { label: 'Collected by', render: (l) => (l.collectedBy === 'nurvia' ? 'Nurvia' : 'Seller') },
  { label: 'Gross', num: true, render: (l) => formatRupees(l.grossPaise) },
  { label: 'Rate', num: true, render: (l) => (l.commissionPct === undefined ? '—' : `${l.commissionPct}%`) },
  { label: 'Commission', num: true, render: (l) => formatRupees(l.commissionPaise) },
  { label: 'Net to vendor', num: true, render: (l) => formatRupees(l.netPaise) },
];

export function TotalsTiles({ totals }) {
  if (!totals) return null;
  return (
    <div className="tiles">
      {[
        ['Gross', totals.grossPaise],
        ['Refunds', totals.refundsPaise],
        ['Commission', totals.commissionPaise],
        ['Net to vendor', totals.netPaise],
      ].map(([label, paise]) => (
        <div className="tile" key={label}>
          <div className="small muted">{label}</div>
          <div className="kpi-value">{formatRupees(paise ?? 0)}</div>
        </div>
      ))}
      <div className="tile">
        <div className="small muted">Lines</div>
        <div className="kpi-value">{totals.lineCount ?? 0}</div>
      </div>
    </div>
  );
}

export default function Settlements() {
  const { can } = useSession();
  const [filters, setFilter] = useFilters();
  const { data, error, loading, reload } = useApi('/admin/finance/settlements', { status: filters.status, vendorId: filters.vendorId, page: filters.page });

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Settlements</h1>
      </div>
      {can('finance.manage') && <NewRun onCreated={reload} />}
      <div className="filters">
        <select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {filters.vendorId && (
          <button onClick={() => setFilter('vendorId', '')} title="Clear vendor filter">
            Vendor filter ✕
          </button>
        )}
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No settlements match these filters"
          columns={[
            { label: 'Code', render: (s) => <Link to={`/settlements/${s._id}`} className="mono">{s.code}</Link> },
            {
              label: 'Vendor',
              render: (s) => (
                <button className="link" onClick={() => setFilter('vendorId', s.vendor?._id)}>
                  {s.vendor?.businessName ?? '—'}
                </button>
              ),
            },
            { label: 'Period', render: (s) => `${formatDay(s.periodFrom)} – ${formatDay(new Date(new Date(s.periodTo).getTime() - 1))}` },
            { label: 'Lines', num: true, render: (s) => s.totals?.lineCount ?? 0 },
            { label: 'Commission', num: true, render: (s) => formatRupees(s.totals?.commissionPaise) },
            { label: 'Net to vendor', num: true, render: (s) => formatRupees(s.totals?.netPaise) },
            { label: 'Status', render: (s) => <Badge value={s.status} /> },
            { label: 'Created', render: (s) => formatDate(s.createdAt) },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </div>
  );
}

function NewRun({ onCreated }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [vendor, setVendor] = useState(null);
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState(null);
  const [created, setCreated] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, dialog] = useConfirm();
  const period = { from: istStart(from), to: istEnd(to) };
  const ready = from && to && to >= from;

  const reset = () => {
    setPreview(null);
    setCreated(null);
    setError(null);
  };

  const runPreview = async () => {
    reset();
    setBusy(true);
    try {
      setPreview(await api.get('/admin/finance/settlements/preview', { ...period, vendorId: vendor._id }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const create = () =>
    confirm({
      title: vendor ? `Create a settlement for ${vendor.businessName}?` : 'Create settlements for every vendor?',
      message: `${from} to ${to} (IST). ${
        preview && vendor ? `${preview.totals.lineCount} lines, ${formatRupees(preview.totals.netPaise)} net to the vendor.` : 'One draft per vendor with unsettled activity in the period.'
      } Drafts move no money; each must be approved and then marked paid.`,
      confirmLabel: 'Create drafts',
      onConfirm: async () => {
        const res = await api.post('/admin/finance/settlements', { ...period, vendorId: vendor?._id, note: note.trim() || undefined });
        setPreview(null);
        setCreated(res.created);
        onCreated();
      },
    });

  return (
    <section className="card stack">
      {dialog}
      <h2>New settlement run</h2>
      <div className="row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label className="field">
          From
          <input type="date" value={from} onChange={(e) => (setFrom(e.target.value), reset())} />
        </label>
        <label className="field">
          To (inclusive)
          <input type="date" value={to} min={from || undefined} onChange={(e) => (setTo(e.target.value), reset())} />
        </label>
        <label className="field" style={{ flex: 1, minWidth: 200 }}>
          Note (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </label>
      </div>
      {vendor ? (
        <div className="row">
          <span>
            Vendor: <strong>{vendor.businessName}</strong>
          </span>
          <button type="button" onClick={() => (setVendor(null), reset())}>
            All vendors instead
          </button>
        </div>
      ) : (
        <Picker
          path="/admin/vendors"
          label="One vendor only (leave empty for every vendor with activity)"
          placeholder="Search vendors"
          describe={(v) => `${v.businessName} · ${v.address?.city ?? ''}`}
          onPick={(v) => (setVendor(v), reset())}
        />
      )}
      <ErrorNote error={error} />
      <div className="row">
        <button type="button" onClick={runPreview} disabled={!ready || !vendor || busy} title={vendor ? undefined : 'Choose a vendor to preview'}>
          {busy ? 'Loading…' : 'Preview'}
        </button>
        <button type="button" className="primary" onClick={create} disabled={!ready || busy || (preview && !preview.lines.length)}>
          Create draft settlements
        </button>
      </div>
      {preview && (
        <div className="stack">
          <TotalsTiles totals={preview.totals} />
          <Table rows={preview.lines} rowKey={(l) => `${l.kind}-${l.ref}`} empty="Nothing unsettled for this vendor in the period" columns={LINE_COLUMNS} />
        </div>
      )}
      {created && (
        <div className="notice small">
          {created.length ? (
            <>
              Created {created.length} draft{created.length === 1 ? '' : 's'}:{' '}
              {created.map((s, i) => (
                <span key={s._id}>
                  {i > 0 && ', '}
                  <Link to={`/settlements/${s._id}`} className="mono">
                    {s.code}
                  </Link>{' '}
                  ({formatRupees(s.totals?.netPaise)})
                </span>
              ))}
            </>
          ) : (
            'Nothing to settle: no unsettled activity in this period.'
          )}
        </div>
      )}
    </section>
  );
}
