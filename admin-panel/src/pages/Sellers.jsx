import { Link } from 'react-router-dom';
import { Badge, ErrorNote, Pager, Table, formatDate, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const STATUSES = ['submitted', 'approved', 'rejected', 'suspended'];

// Marketplace seller applications (separate from the service vendor KYC), oldest submission first.
export default function Sellers() {
  const [filters, setFilter] = useFilters();
  const { data, error, loading } = useApi('/admin/sellers', filters);

  return (
    <div>
      <div className="page-head">
        <h1>Sellers</h1>
      </div>
      <div className="filters">
        <select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No seller applications match these filters"
          columns={[
            {
              label: 'Business',
              render: (v) => (
                <>
                  <Link to={`/sellers/${v._id}`}>{v.businessName}</Link>
                  <div className="small muted">{v.seller?.legalName}</div>
                </>
              ),
            },
            { label: 'Owner', render: (v) => <>{v.owner?.name ?? '—'}<div className="small muted">{v.owner?.phone}</div></> },
            { label: 'City', render: (v) => v.address?.city ?? '—' },
            { label: 'GSTIN', render: (v) => <span className="mono">{v.seller?.gstin ?? '—'}</span> },
            { label: 'Commission', num: true, render: (v) => (v.seller?.commissionPct != null ? `${v.seller.commissionPct}%` : 'Default') },
            { label: 'Submitted', render: (v) => formatDate(v.seller?.submittedAt) },
            { label: 'Status', render: (v) => <Badge value={v.seller?.status} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </div>
  );
}
