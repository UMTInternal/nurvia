import { Link } from 'react-router-dom';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { istEnd, istStart } from './financeCommon.jsx';

// ADM-039: booking and shop payments in one list. Totals cover every payment matching the filters,
// not just this page.
const STATUSES = ['pending', 'paid', 'failed', 'refund_pending', 'refunded'];

export default function Payments() {
  const [filters, setFilter] = useFilters();
  const { data, error, loading } = useApi('/admin/payments', {
    kind: filters.kind,
    status: filters.status,
    from: istStart(filters.from),
    to: istEnd(filters.to),
    page: filters.page,
  });
  const totals = data?.totals ?? {};

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Payments</h1>
      </div>
      <div className="filters">
        <select value={filters.kind ?? ''} onChange={(e) => setFilter('kind', e.target.value)} aria-label="Kind">
          <option value="">Bookings and shop</option>
          <option value="booking">Bookings</option>
          <option value="shop">Shop orders</option>
        </select>
        <select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replace('_', ' ')}
            </option>
          ))}
        </select>
        <label className="row small muted">
          From <input type="date" value={filters.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} />
        </label>
        <label className="row small muted">
          To <input type="date" value={filters.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
        </label>
      </div>
      <ErrorNote error={error} />
      {data && (
        <div className="tiles">
          {STATUSES.filter((s) => totals[s]).map((s) => (
            <div className="tile" key={s}>
              <div className="small muted">
                <Badge value={s} /> · {totals[s].count.toLocaleString('en-IN')}
              </div>
              <div className="kpi-value">{formatRupees(totals[s].paise)}</div>
            </div>
          ))}
          {!Object.keys(totals).length && <div className="small muted">No payments in this range</div>}
        </div>
      )}
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          rowKey={(p) => `${p.kind}-${p._id}`}
          empty="No payments match these filters"
          columns={[
            {
              label: 'Code',
              render: (p) => {
                const to = p.kind === 'booking' ? `/bookings/${p._id}` : p.kind === 'shop' ? `/shop/orders/${p._id}` : null;
                return to ? <Link to={to} className="mono">{p.code}</Link> : <span className="mono">{p.code}</span>;
              },
            },
            { label: 'Kind', render: (p) => (p.kind === 'booking' ? 'Booking' : 'Shop order') },
            { label: 'Amount', num: true, render: (p) => formatRupees(p.amountPaise) },
            { label: 'Status', render: (p) => <Badge value={p.payment?.status} /> },
            { label: 'Gateway', render: (p) => p.payment?.gateway ?? '—' },
            { label: 'Payment ID', render: (p) => <span className="mono small">{p.payment?.paymentId ?? '—'}</span> },
            { label: 'Paid', render: (p) => formatDate(p.payment?.paidAt) },
            { label: 'Updated', render: (p) => formatDate(p.updatedAt) },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </div>
  );
}
