import { api } from '../api.js';
import { Select, TabBar, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, ago, formatDate, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const TYPES = ['injured_animal', 'lost_pet', 'found_pet', 'other_emergency'];
const STATUSES = ['open', 'accepted', 'help_on_way', 'resolved', 'cancelled'];
const KINDS = ['volunteer', 'caregiver', 'ngo', 'vet'];

export default function Sos() {
  const [filters, setFilter] = useFilters({ tab: 'incidents' });
  return (
    <div>
      <div className="page-head">
        <h1>SOS &amp; lost-found</h1>
      </div>
      <TabBar tabs={[['incidents', 'Incidents'], ['responders', 'Responders']]} value={filters.tab} onChange={(tab) => setFilter('tab', tab)} />
      {filters.tab === 'responders' ? <Responders /> : <Incidents />}
    </div>
  );
}

function Incidents() {
  const { data, error, reload, params, setParam } = useList('/admin/sos/incidents');
  const [confirm, dialog] = useConfirm();

  const moderate = (incident, action, label, message) =>
    confirm({
      title: `${label} ${incident.code}?`,
      message,
      reason: 'required',
      danger: action !== 'unhide',
      confirmLabel: label,
      onConfirm: async (reason) => {
        await api.post(`/admin/sos/incidents/${incident._id}/moderate`, { action, reason });
        reload();
      },
    });

  return (
    <div className="stack">
      {dialog}
      <div className="filters">
        <Select label="Type" value={params.type} onChange={(v) => setParam('type', v)} options={TYPES} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={STATUSES} />
        <Select label="Visibility" value={params.hidden} onChange={(v) => setParam('hidden', v)} options={[['false', 'visible'], ['true', 'hidden']]} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No incidents match these filters"
          columns={[
            { label: 'Code', render: (i) => <><span className="mono">{i.code}</span><div className="small muted">{ago(i.createdAt)}</div></> },
            { label: 'Type', render: (i) => <>{i.type.replaceAll('_', ' ')}<div className="small muted">{i.species}</div></> },
            {
              label: 'Report',
              render: (i) => (
                <div style={{ maxWidth: 420 }}>
                  {i.description}
                  <div className="small muted">
                    {[i.area, i.city].filter(Boolean).join(', ')} · alerted {i.alertedCount ?? 0} · {i.responders?.length ?? 0} responder(s)
                  </div>
                </div>
              ),
            },
            { label: 'Reporter', render: (i) => <>{i.reporter?.name ?? '—'}<div className="small muted">{i.reporter?.phone}</div></> },
            {
              label: 'Status',
              render: (i) => (
                <>
                  <Badge value={i.status} /> {i.moderation?.hidden && <Badge value="hidden" />}
                  {i.moderation?.reason && <div className="small muted">{i.moderation.reason}</div>}
                </>
              ),
            },
            {
              label: 'Actions',
              render: (i) => (
                <div className="row">
                  {i.moderation?.hidden ? (
                    <button onClick={() => moderate(i, 'unhide', 'Unhide', 'The incident becomes visible in the app again.')}>Unhide</button>
                  ) : (
                    <button className="danger" onClick={() => moderate(i, 'hide', 'Hide', 'The incident is removed from the app for everyone but staff.')}>
                      Hide
                    </button>
                  )}
                  {!['resolved', 'cancelled'].includes(i.status) && (
                    <button onClick={() => moderate(i, 'close', 'Close', 'The incident is marked resolved with your reason as the note.')}>Close</button>
                  )}
                </div>
              ),
            },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
    </div>
  );
}

function Responders() {
  const { data, error, params, setParam } = useList('/admin/sos/responders');
  return (
    <div className="stack">
      <div className="filters">
        <Select label="Kind" value={params.kind} onChange={(v) => setParam('kind', v)} options={KINDS} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No responders yet"
          columns={[
            { label: 'Responder', render: (r) => <>{r.user?.name ?? '—'}<div className="small muted">{r.organisation}</div></> },
            { label: 'Kind', render: (r) => r.kind },
            { label: 'Phone', render: (r) => r.phone ?? r.user?.phone ?? '—' },
            { label: 'Radius', num: true, render: (r) => `${r.radiusKm} km` },
            { label: 'Alert types', render: (r) => (r.types?.length ? r.types.map((t) => t.replaceAll('_', ' ')).join(', ') : 'all') },
            { label: 'Since', render: (r) => formatDate(r.createdAt) },
            { label: 'Status', render: (r) => <Badge value={r.active ? 'active' : 'suspended'} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
    </div>
  );
}
