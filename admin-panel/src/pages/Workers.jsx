import { Link } from 'react-router-dom';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { istEnd, istStart } from './financeCommon.jsx';

const TABS = [
  ['workers', 'Workers'],
  ['jobs', 'Jobs'],
  ['analytics', 'Analytics', 'analytics.read'],
];
const ROLES = ['owner', 'manager', 'receptionist', 'vet', 'groomer', 'trainer', 'walker', 'boarding_attendant', 'other'];
const JOB_STATUSES = ['pending', 'accepted', 'rejected', 'cancelled', 'completed', 'no_show'];

const label = (s) => s.replaceAll('_', ' ');
const n = (v) => (v ?? 0).toLocaleString('en-IN');

// Shared by the three tabs: the vendor dropdown writes `vendor` to the URL, which each tab sends as its own param name.
function VendorSelect({ value, onChange }) {
  const { data } = useApi('/admin/vendors', { limit: 100 });
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label="Vendor">
      <option value="">All vendors</option>
      {data?.items.map((v) => (
        <option key={v._id} value={v._id}>
          {v.businessName}
        </option>
      ))}
    </select>
  );
}

function Kpi({ label: text, value }) {
  return (
    <div className="card kpi">
      <div className="kpi-top">
        <span className="kpi-label">{text}</span>
      </div>
      <div className="kpi-value num">{value}</div>
    </div>
  );
}

export default function Workers() {
  const { can } = useSession();
  const [filters, setFilter] = useFilters();
  const tabs = TABS.filter(([, , perm]) => !perm || can(perm));
  const tab = tabs.some(([k]) => k === filters.tab) ? filters.tab : 'workers';

  return (
    <div>
      <div className="page-head">
        <h1>Workers</h1>
      </div>
      <div className="tabs" role="tablist">
        {tabs.map(([key, text]) => (
          <button key={key} role="tab" aria-selected={key === tab} className={`tab ${key === tab ? 'active' : ''}`} onClick={() => setFilter('tab', key)}>
            {text}
          </button>
        ))}
      </div>
      {tab === 'workers' && <WorkersTab filters={filters} setFilter={setFilter} />}
      {tab === 'jobs' && <JobsTab filters={filters} setFilter={setFilter} />}
      {tab === 'analytics' && can('analytics.read') && <AnalyticsTab filters={filters} setFilter={setFilter} />}
    </div>
  );
}

function WorkersTab({ filters, setFilter }) {
  // The workers tab's status filter is named `state` in the URL so it cannot clash with the jobs tab's booking status.
  const { data, error, loading } = useApi('/admin/workers', {
    page: filters.page,
    vendor: filters.vendor,
    role: filters.role,
    status: filters.state,
    q: filters.q,
  });

  return (
    <>
      <div className="filters">
        <input type="search" placeholder="Name, phone, email or title" defaultValue={filters.q} onKeyDown={(e) => e.key === 'Enter' && setFilter('q', e.currentTarget.value.trim())} aria-label="Search workers" />
        <VendorSelect value={filters.vendor} onChange={(v) => setFilter('vendor', v)} />
        <select value={filters.role ?? ''} onChange={(e) => setFilter('role', e.target.value)} aria-label="Role">
          <option value="">Any role</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
        <select value={filters.state ?? ''} onChange={(e) => setFilter('state', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No workers match these filters"
          columns={[
            { label: 'Name', render: (w) => <>{w.name}<div className="small muted">{[w.phone, w.email].filter(Boolean).join(' · ')}</div></> },
            { label: 'Role', render: (w) => label(w.role) },
            { label: 'Title', render: (w) => w.title ?? '—' },
            { label: 'Vendor', render: (w) => <><Link to={`/vendors/${w.vendor?._id}`}>{w.vendor?.businessName ?? '—'}</Link><div className="small muted">{w.vendor?.address?.city}</div></> },
            { label: 'Status', render: (w) => <Badge value={w.active ? 'active' : 'inactive'} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </>
  );
}

function JobsTab({ filters, setFilter }) {
  const { data, error, loading } = useApi('/admin/worker-jobs', {
    page: filters.page,
    vendorId: filters.vendor,
    status: filters.status,
    from: istStart(filters.from),
    to: istEnd(filters.to),
  });

  return (
    <>
      <div className="filters">
        <VendorSelect value={filters.vendor} onChange={(v) => setFilter('vendor', v)} />
        <select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Job status">
          <option value="">Any status</option>
          {JOB_STATUSES.map((s) => (
            <option key={s} value={s}>
              {label(s)}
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
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No jobs assigned to staff match these filters"
          columns={[
            { label: 'Code', render: (b) => <span className="mono">{b.code}</span> },
            { label: 'Appointment', render: (b) => formatDate(b.scheduledAt) },
            { label: 'Staff', render: (b) => <>{b.assignedStaff?.name ?? '—'}<div className="small muted">{b.assignedStaff?.role && label(b.assignedStaff.role)}</div></> },
            { label: 'Vendor', render: (b) => <Link to={`/vendors/${b.vendor?._id}`}>{b.vendor?.businessName}</Link> },
            { label: 'Customer', render: (b) => <>{b.user?.name ?? '—'}<div className="small muted">{b.pet?.name} · {b.pet?.species}</div></> },
            { label: 'Service', render: (b) => b.serviceSnapshot?.name },
            { label: 'Amount', num: true, render: (b) => formatRupees(b.serviceSnapshot?.pricePaise) },
            { label: 'Status', render: (b) => <Badge value={b.status} /> },
            { label: 'Payment', render: (b) => <Badge value={b.payment?.status} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </>
  );
}

function AnalyticsTab({ filters, setFilter }) {
  const { data, error, loading } = useApi('/admin/worker-analytics', {
    page: filters.page,
    vendorId: filters.vendor,
    role: filters.role,
    from: istStart(filters.from),
    to: istEnd(filters.to),
  });
  const s = data?.summary;

  return (
    <>
      <div className="filters">
        <VendorSelect value={filters.vendor} onChange={(v) => setFilter('vendor', v)} />
        <select value={filters.role ?? ''} onChange={(e) => setFilter('role', e.target.value)} aria-label="Role">
          <option value="">Any role</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {label(r)}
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
      {s && (
        <section className="kpis" aria-label="Worker summary">
          <Kpi label="Workers" value={n(s.workers)} />
          <Kpi label="Jobs" value={n(s.totalJobs)} />
          <Kpi label="Completed" value={n(s.completed)} />
          <Kpi label="Revenue" value={formatRupees(s.revenuePaise)} />
        </section>
      )}
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          rowKey={(w) => w.staffId}
          empty="No workers match these filters"
          columns={[
            { label: 'Worker', render: (w) => <>{w.name}<div className="small muted">{w.phone} · {label(w.role)}</div></> },
            { label: 'Vendor', render: (w) => <>{w.vendor?.businessName ?? '—'}<div className="small muted">{w.vendor?.city}</div></> },
            { label: 'Jobs', num: true, render: (w) => n(w.totalJobs) },
            { label: 'Completed', num: true, render: (w) => n(w.completed) },
            { label: 'Active', num: true, render: (w) => n(w.activeJobs) },
            { label: 'Cancelled', num: true, render: (w) => n(w.cancelled) },
            { label: 'No-show', num: true, render: (w) => n(w.noShow) },
            { label: 'Completion', num: true, render: (w) => `${w.completionRate}%` },
            { label: 'Revenue', num: true, render: (w) => formatRupees(w.revenuePaise) },
            { label: 'Paid', num: true, render: (w) => formatRupees(w.paidPaise) },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </>
  );
}
