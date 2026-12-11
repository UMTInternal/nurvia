import { Link } from 'react-router-dom';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { istEnd, istStart } from './financeCommon.jsx';

const STATUSES = ['pending', 'accepted', 'rejected', 'cancelled', 'completed', 'no_show'];

const label = (s) => s.replaceAll('_', ' ');
const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const n = (v) => (v ?? 0).toLocaleString('en-IN');

export default function Verticals() {
  const [filters, setFilter] = useFilters();
  const { vertical: selected } = filters;
  const from = istStart(filters.from);
  const to = istEnd(filters.to);

  // The summary follows the date range; the detail table also takes the status filter and page.
  const { data, error, loading } = useApi('/admin/verticals/summary', { from, to });
  const detail = useApi(
    selected ? `/admin/verticals/${encodeURIComponent(selected)}` : null,
    { page: filters.page, status: filters.status, from, to },
    { enabled: Boolean(selected) },
  );

  return (
    <div>
      <div className="page-head">
        <h1>Verticals</h1>
      </div>
      <div className="filters">
        <label className="row small muted">
          From <input type="date" value={filters.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} />
        </label>
        <label className="row small muted">
          To <input type="date" value={filters.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
        </label>
      </div>
      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading…</div>}

      {data && (
        <>
          <section className="kpis" aria-label="Vertical summary">
            {data.verticals.map((v) => {
              const active = v.vertical === selected;
              return (
                <button
                  key={v.vertical}
                  className="card kpi"
                  onClick={() => setFilter('vertical', active ? '' : v.vertical)}
                  aria-pressed={active}
                  style={{ textAlign: 'left', alignItems: 'stretch', cursor: 'pointer', outline: active ? '2px solid var(--series-1)' : undefined, outlineOffset: -1 }}
                >
                  <div className="kpi-top">
                    <span className="kpi-label">{title(v.vertical)}</span>
                  </div>
                  <div className="kpi-value num">{n(v.bookings.total)}</div>
                  <div className="small muted">
                    {n(v.vendors.active)} of {n(v.vendors.total)} vendors active · {n(v.staff.active)} of {n(v.staff.total)} staff active
                  </div>
                  <div className="small">
                    Revenue {formatRupees(v.revenuePaise)} · GMV {formatRupees(v.gmvPaise)}
                  </div>
                </button>
              );
            })}
          </section>
          {data.verticals.length === 0 && <div className="empty">No vendors are grouped into verticals yet</div>}
          <div className="small muted" style={{ marginTop: 8 }}>
            All verticals: {n(data.totals.activeVendors)} of {n(data.totals.vendors)} vendors active · {n(data.totals.bookings)} bookings · {formatRupees(data.totals.revenuePaise)} revenue
          </div>
        </>
      )}

      {selected && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-head">
            <h2>{title(selected)} bookings</h2>
            <div className="row">
              <select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
                <option value="">Any status</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
              <button onClick={() => setFilter('vertical', '')}>Clear vertical</button>
            </div>
          </div>
          <ErrorNote error={detail.error} />
          {detail.loading && !detail.data && <div className="empty">Loading…</div>}
          {detail.data && (
            <>
              <section className="kpis" aria-label="Staff utilization">
                <div className="card kpi">
                  <span className="kpi-label">Active vendors</span>
                  <div className="kpi-value num">{n(detail.data.vendors.active)}</div>
                </div>
                <div className="card kpi">
                  <span className="kpi-label">Staff utilization</span>
                  <div className="kpi-value num">{detail.data.staffUtilization.utilizationRate}%</div>
                </div>
                <div className="card kpi">
                  <span className="kpi-label">Assigned bookings</span>
                  <div className="kpi-value num">{n(detail.data.staffUtilization.assignedBookings)}</div>
                </div>
                <div className="card kpi">
                  <span className="kpi-label">Completed bookings</span>
                  <div className="kpi-value num">{n(detail.data.staffUtilization.completedBookings)}</div>
                </div>
              </section>
              <Table
                rows={detail.data.bookings.items}
                empty="No bookings in this vertical match these filters"
                columns={[
                  { label: 'Code', render: (b) => <Link to={`/bookings/${b._id}`} className="mono">{b.code}</Link> },
                  { label: 'Appointment', render: (b) => formatDate(b.scheduledAt) },
                  { label: 'Vendor', render: (b) => <Link to={`/vendors/${b.vendor?._id}`}>{b.vendor?.businessName}</Link> },
                  { label: 'Staff', render: (b) => b.assignedStaff?.name ?? '—' },
                  { label: 'Customer', render: (b) => b.user?.name ?? '—' },
                  { label: 'Service', render: (b) => b.serviceSnapshot?.name },
                  { label: 'Amount', num: true, render: (b) => formatRupees(b.serviceSnapshot?.pricePaise) },
                  { label: 'Status', render: (b) => <Badge value={b.status} /> },
                  { label: 'Payment', render: (b) => <Badge value={b.payment?.status} /> },
                ]}
              />
              <Pager data={detail.data.bookings} onPage={(p) => setFilter('page', p)} />
              <h3 style={{ marginTop: 18 }}>Staff</h3>
              <Table
                rows={detail.data.staffUtilization.staff}
                rowKey={(s) => s.staffId}
                empty="No staff in this vertical"
                columns={[
                  { label: 'Name', render: (s) => <>{s.name}<div className="small muted">{s.vendorName ?? '—'}</div></> },
                  { label: 'Role', render: (s) => label(s.role) },
                  { label: 'Active', render: (s) => <Badge value={s.active ? 'active' : 'inactive'} /> },
                  { label: 'Jobs', num: true, render: (s) => n(s.totalJobs) },
                  { label: 'Completed', num: true, render: (s) => n(s.completedJobs) },
                  { label: 'Revenue', num: true, render: (s) => formatRupees(s.revenuePaise) },
                ]}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
