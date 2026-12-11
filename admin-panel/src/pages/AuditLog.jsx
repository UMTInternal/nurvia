import { useState } from 'react';
import { api } from '../api.js';
import { ErrorNote, Pager, Table, formatDate, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

export default function AuditLog() {
  const [filters, setFilter] = useFilters();
  const { data, error } = useApi('/admin/audit', { page: filters.page, action: filters.action, actor: filters.actor, targetId: filters.targetId });
  const [range, setRange] = useState({ from: '', to: '' });
  const [busy, setBusy] = useState(null);
  const [verify, setVerify] = useState(null);
  const [actionError, setActionError] = useState(null);

  const run = (name, fn) => async () => {
    setBusy(name);
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(null);
    }
  };
  const verifyChain = run('verify', async () => setVerify(await api.get('/admin/audit/verify')));
  const exportCsv = run('export', () =>
    api.download(
      '/admin/audit/export',
      {
        from: range.from && new Date(`${range.from}T00:00:00+05:30`).toISOString(),
        to: range.to && new Date(`${range.to}T23:59:59.999+05:30`).toISOString(),
      },
      'nurvia-audit.csv',
    ),
  );

  return (
    <div>
      <div className="page-head">
        <h1>Audit log</h1>
        <div className="row">
          <label className="row small">
            From <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} aria-label="Export from" />
          </label>
          <label className="row small">
            To <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} aria-label="Export to" />
          </label>
          <button onClick={exportCsv} disabled={busy === 'export'}>
            {busy === 'export' ? 'Exporting…' : 'Export CSV'}
          </button>
          <button onClick={verifyChain} disabled={busy === 'verify'}>
            {busy === 'verify' ? 'Verifying…' : 'Verify chain'}
          </button>
        </div>
      </div>
      <ErrorNote error={actionError} />
      {verify && (
        <div className={verify.ok ? 'notice' : 'error'} role="status">
          {verify.ok
            ? `Chain verified: ${verify.checked} entries (${verify.algorithm}), checked ${formatDate(verify.checkedAt)}.`
            : `Chain broken at entry #${verify.brokenAt?.seq}: ${verify.brokenAt?.problem}.`}
        </div>
      )}
      <div className="filters">
        <input placeholder="Action, e.g. vendor.approve" defaultValue={filters.action} onKeyDown={(e) => e.key === 'Enter' && setFilter('action', e.currentTarget.value)} aria-label="Action" />
        <input placeholder="Actor user ID" defaultValue={filters.actor} onKeyDown={(e) => e.key === 'Enter' && setFilter('actor', e.currentTarget.value.trim())} aria-label="Actor" />
        <input placeholder="Target ID" defaultValue={filters.targetId} onKeyDown={(e) => e.key === 'Enter' && setFilter('targetId', e.currentTarget.value.trim())} aria-label="Target ID" />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No admin activity recorded"
          columns={[
            { label: 'When', render: (a) => formatDate(a.createdAt) },
            { label: 'Who', render: (a) => a.actor?.name ?? a.actor?.email ?? '—' },
            { label: 'Action', render: (a) => <span className="mono">{a.action}</span> },
            { label: 'Target', render: (a) => <span className="mono small">{a.targetType} {a.targetId}</span> },
            { label: 'Reason', render: (a) => a.reason ?? '' },
            { label: 'IP', render: (a) => <span className="mono small">{a.ip}</span> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </div>
  );
}
