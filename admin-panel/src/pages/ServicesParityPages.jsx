import { Calendar, CheckCircle2, ClipboardList, Clock, Plus, RefreshCw, Scissors, Stethoscope, Footprints, GraduationCap, Home } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Modal, SearchBox, Select, TabBar, field, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatDay, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const VERTICALS = [
  ['grooming', 'Grooming'],
  ['vet', 'Vet / Clinic'],
  ['walking', 'Walking'],
  ['training', 'Training'],
  ['boarding', 'Boarding, Daycare & Sitting'],
];

const CALENDAR_STATUSES = ['requested', 'confirmed', 'rescheduled', 'completed', 'no_show', 'cancelled'];
const SERVICE_MODES = ['at_store', 'home_visit', 'video'];

const normalizeItems = (data) => (Array.isArray(data) ? data : data?.items ?? data?.records ?? data?.rows ?? []);
const n = (v) => (v ?? 0).toLocaleString('en-IN');

function KpiCard({ label, value, sub, icon: Icon }) {
  return (
    <div className="card kpi">
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        {Icon && (
          <span className="kpi-icon">
            <Icon size={16} />
          </span>
        )}
      </div>
      <div className="kpi-value num">{value}</div>
      {sub && <div className="small muted">{sub}</div>}
    </div>
  );
}

// ───────────── 1. Service Command (/service-command) ─────────────
export function ServiceCommandPage() {
  const [filters, setFilter] = useFilters({ period: '30d' });
  const [attentionCat, setAttentionCat] = useState('all');
  const summary = useApi('/admin/verticals/summary');
  const calendar = useApi('/admin/parity/service-calendar', { city: filters.city, zone: filters.zone });
  const invoices = useApi('/admin/parity/service-invoices');
  const followups = useApi('/admin/parity/followups');

  const calItems = normalizeItems(calendar.data);
  const invItems = normalizeItems(invoices.data);
  const fuItems = normalizeItems(followups.data);
  const totals = summary.data?.totals ?? {};
  const verticals = summary.data?.verticals ?? [];

  const attentionQueue = [
    ...calItems
      .filter((c) => ['requested', 'rescheduled'].includes(c.status))
      .map((c) => ({ id: c._id, cat: 'appointments', title: `${c.serviceName || 'Appointment'} · ${c.petName || 'Pet'}`, meta: `${c.vendorName || 'Vendor'} · ${formatDate(c.scheduledAt)}`, status: c.status, to: '/service-calendar' })),
    ...invItems
      .filter((i) => ['unpaid', 'overdue', 'pending'].includes(i.status))
      .map((i) => ({ id: i._id, cat: 'invoices', title: `Invoice ${i.invoiceNumber || i.code || i._id?.slice(-6)}`, meta: `${i.customerName || 'Customer'} · ${formatRupees(i.amountPaise)}`, status: i.status, to: '/service-invoices' })),
    ...fuItems
      .filter((f) => ['due', 'missed', 'scheduled'].includes(f.status))
      .map((f) => ({ id: f._id, cat: 'followups', title: `${f.title || f.reason || 'Clinical follow-up'} · ${f.petName || 'Pet'}`, meta: `${f.vertical || 'vet'} · Due ${formatDay(f.dueAt)}`, status: f.status, to: '/followups' })),
  ];

  const visibleAttention = attentionCat === 'all' ? attentionQueue : attentionQueue.filter((x) => x.cat === attentionCat);

  const refreshAll = () => {
    summary.reload();
    calendar.reload();
    invoices.reload();
    followups.reload();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Service Operations Command</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            Cross-vertical appointments, staff capacity, service invoices & follow-up queues.
          </p>
        </div>
        <button onClick={refreshAll}>
          <RefreshCw size={15} /> Refresh dashboard
        </button>
      </div>

      <div className="filters">
        <SearchBox label="City" defaultValue={filters.city} onSearch={(v) => setFilter('city', v)} />
        <SearchBox label="Zone" defaultValue={filters.zone} onSearch={(v) => setFilter('zone', v)} />
        <select value={filters.period} onChange={(e) => setFilter('period', e.target.value)} aria-label="Created in">
          <option value="7d">Last 7 days</option>
          <option value="15d">Last 15 days</option>
          <option value="30d">Last 30 days</option>
          <option value="45d">Last 45 days</option>
          <option value="90d">Last 90 days</option>
          <option value="overall">Overall</option>
        </select>
      </div>

      <ErrorNote error={summary.error || calendar.error} />

      <section className="kpis">
        <KpiCard label="Total service bookings" value={n(totals.bookings ?? calItems.length)} sub={`${n(totals.activeVendors)} active vendors`} icon={Calendar} />
        <KpiCard label="Service revenue" value={formatRupees(totals.revenuePaise ?? 0)} sub="Across 5 verticals" icon={ClipboardList} />
        <KpiCard label="Calendar queue" value={n(calItems.length)} sub={`${calItems.filter((c) => c.status === 'requested').length} requested`} icon={Clock} />
        <KpiCard label="Open invoices" value={n(invItems.filter((i) => i.status !== 'paid').length)} sub="Payment follow-up" icon={CheckCircle2} />
        <KpiCard label="Due follow-ups" value={n(fuItems.filter((f) => f.status !== 'completed').length)} sub="Post-visit care" icon={Stethoscope} />
      </section>

      <div className="row">
        <Link className="ov-btn" to="/service-calendar">Appointments & calendar</Link>
        <Link className="ov-btn" to="/booking-tracking">Booking tracking</Link>
        <Link className="ov-btn" to="/service-catalog">Service catalog</Link>
        <Link className="ov-btn" to="/availability">Hours & blocked slots</Link>
        <Link className="ov-btn" to="/packages">Packages</Link>
        <Link className="ov-btn" to="/service-invoices">Service invoices</Link>
        <Link className="ov-btn" to="/followups">Follow-ups</Link>
      </div>

      <div className="dash-grid">
        <div className="card">
          <div className="card-head">
            <h2>Needs attention ({visibleAttention.length})</h2>
            <div className="row">
              {[['all', 'All'], ['appointments', 'Appointments'], ['invoices', 'Invoices'], ['followups', 'Follow-ups']].map(([k, l]) => (
                <button key={k} className={attentionCat === k ? 'primary' : ''} onClick={() => setAttentionCat(k)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          {visibleAttention.length === 0 ? (
            <div className="empty">All service queues are clear.</div>
          ) : (
            <div className="queue">
              {visibleAttention.slice(0, 12).map((item, idx) => (
                <Link key={item.id ?? idx} to={item.to} className="queue-item">
                  <div>
                    <div><strong>{item.title}</strong></div>
                    <div className="small muted">{item.meta}</div>
                  </div>
                  <div style={{ marginLeft: 'auto' }}>
                    <Badge value={item.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h2>5 Service Verticals</h2>
            <Link to="/verticals" className="small">Full drilldown</Link>
          </div>
          <div className="queue">
            {[
              { key: 'grooming', label: 'Grooming', to: '/grooming', icon: Scissors },
              { key: 'vet', label: 'Vet / Clinic', to: '/vet-clinic', icon: Stethoscope },
              { key: 'walking', label: 'Walking', to: '/walking', icon: Footprints },
              { key: 'training', label: 'Training', to: '/training', icon: GraduationCap },
              { key: 'boarding', label: 'Boarding, Daycare & Sitting', to: '/boarding', icon: Home },
            ].map((v) => {
              const stat = verticals.find((x) => x.vertical === v.key);
              const Icon = v.icon;
              return (
                <Link key={v.key} to={v.to} className="queue-item">
                  <span className="queue-icon" style={{ background: 'var(--tint-info)', color: 'var(--brand)' }}>
                    <Icon size={18} />
                  </span>
                  <div>
                    <div><strong>{v.label}</strong></div>
                    <div className="small muted">
                      {stat ? `${n(stat.vendors?.active)} active vendors · ${formatRupees(stat.revenuePaise)}` : 'Open vertical workspace'}
                    </div>
                  </div>
                  <span className="queue-count">{stat ? n(stat.bookings?.total) : '→'}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────────── 2. Service Calendar (/service-calendar) ─────────────
export function ServiceCalendarPage() {
  const [filters, setFilter] = useFilters({ status: '' });
  const { data, error, loading, reload, params, setParam } = useList('/admin/parity/service-calendar', { status: filters.status || undefined });
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const items = normalizeItems(data);
  const filtered = filters.status ? items.filter((i) => i.status === filters.status) : items;

  const updateStatus = async (item, status) => {
    setBusyId(item._id);
    try {
      await api.post('/admin/parity/service-calendar', { id: item._id, status });
      reload();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Appointments & calendar</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            Card view across Requested, Confirmed, Rescheduled, Completed, No-show, and Cancelled bookings.
          </p>
        </div>
        <div className="row">
          <button onClick={reload}><RefreshCw size={15} /> Refresh</button>
          <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> New appointment</button>
        </div>
      </div>

      <TabBar
        tabs={[['', 'All'], ...CALENDAR_STATUSES.map((s) => [s, s.replaceAll('_', ' ')])]}
        value={filters.status ?? ''}
        onChange={(status) => {
          setFilter('status', status);
          setParam('status', status);
        }}
      />

      <div className="filters">
        <SearchBox label="Pet, customer or vendor" onSearch={(v) => setParam('q', v)} />
        <Select label="Vertical" value={params.vertical} onChange={(v) => setParam('vertical', v)} options={VERTICALS} />
      </div>

      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading appointments…</div>}

      {!loading && filtered.length === 0 ? (
        <div className="card"><div className="empty">No appointments in this queue yet.</div></div>
      ) : (
        <div className="banner-grid">
          {filtered.map((a) => (
            <div key={a._id} className="card stack">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <span className="mono small muted">{a.code || a._id?.slice(-6)}</span>
                  <h2 style={{ margin: '2px 0 0' }}>{a.serviceName || 'Service appointment'}</h2>
                </div>
                <Badge value={a.status || 'requested'} />
              </div>
              <div className="small">
                <strong>{a.petName || 'Pet'}</strong> ({a.species || 'dog'}) · Owner: {a.customerName || '—'}
              </div>
              <div className="small muted">
                {a.vendorName || 'Vendor'} · {a.staffName ? `Staff: ${a.staffName} · ` : ''}{formatDate(a.scheduledAt)}
              </div>
              <div className="row" style={{ justifyContent: 'space-between', marginTop: 'auto' }}>
                <span className="ov-chip">{a.vertical || 'grooming'}</span>
                <span className="num"><strong>{formatRupees(a.pricePaise ?? 0)}</strong></span>
              </div>
              <div className="row">
                {a.status !== 'confirmed' && (
                  <button disabled={busyId === a._id} onClick={() => updateStatus(a, 'confirmed')}>Confirm</button>
                )}
                {a.status !== 'rescheduled' && (
                  <button disabled={busyId === a._id} onClick={() => updateStatus(a, 'rescheduled')}>Reschedule</button>
                )}
                {a.status !== 'completed' && (
                  <button className="primary" disabled={busyId === a._id} onClick={() => updateStatus(a, 'completed')}>Complete</button>
                )}
                {a.status !== 'cancelled' && (
                  <button className="danger" disabled={busyId === a._id} onClick={() => updateStatus(a, 'cancelled')}>Cancel</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {creating && <NewAppointmentModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function NewAppointmentModal({ onClose, onSaved }) {
  const [form, setForm] = useState({
    serviceName: '', vertical: 'grooming', customerName: '', petName: '', species: 'dog',
    vendorName: '', staffName: '', scheduledAt: '', priceRupees: '999', status: 'confirmed',
  });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/service-calendar', {
      serviceName: form.serviceName.trim(),
      vertical: form.vertical,
      customerName: form.customerName.trim(),
      petName: form.petName.trim(),
      species: form.species,
      vendorName: form.vendorName.trim(),
      staffName: form.staffName.trim() || undefined,
      scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : new Date().toISOString(),
      pricePaise: Math.round(Number(form.priceRupees || 0) * 100),
      status: form.status,
    });
    onSaved();
  };
  return (
    <Modal title="Schedule service appointment" onClose={onClose} onSubmit={save} submitLabel="Create appointment" width={620}>
      <div className="grid-fields">
        <label className="field">Service name<input {...f('serviceName')} required /></label>
        <label className="field">Vertical<select {...f('vertical')}>{VERTICALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field">Customer name<input {...f('customerName')} required /></label>
        <label className="field">Pet name<input {...f('petName')} required /></label>
        <label className="field">Vendor<input {...f('vendorName')} required /></label>
        <label className="field">Staff assigned<input {...f('staffName')} /></label>
        <label className="field">Scheduled date & time<input type="datetime-local" {...f('scheduledAt')} /></label>
        <label className="field">Price (INR)<input type="number" min={0} step="1" {...f('priceRupees')} /></label>
      </div>
      <label className="field">
        Initial status
        <select {...f('status')}>
          {CALENDAR_STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}
        </select>
      </label>
    </Modal>
  );
}

// ───────────── 3. Booking Tracking (/booking-tracking) ─────────────
export function BookingTrackingPage() {
  const [stage, setStage] = useState('');
  const bookings = useList('/admin/bookings');
  const parityCal = useList('/admin/parity/service-calendar');
  const [updating, setUpdating] = useState(null);

  const liveRows = [
    ...normalizeItems(parityCal.data).map((c) => ({
      _id: c._id,
      code: c.code || c._id?.slice(-6),
      petName: c.petName || '—',
      customerName: c.customerName || '—',
      vendorName: c.vendorName || '—',
      serviceName: c.serviceName || 'Service',
      scheduledAt: c.scheduledAt,
      stage: c.trackingStage || c.status || 'scheduled',
      source: 'parity',
    })),
    ...normalizeItems(bookings.data).map((b) => ({
      _id: b._id,
      code: b.code,
      petName: b.pet?.name || '—',
      customerName: b.user?.name || '—',
      vendorName: b.vendor?.businessName || '—',
      serviceName: b.serviceSnapshot?.name || 'Service',
      scheduledAt: b.scheduledAt,
      stage: b.status,
      source: 'core',
    })),
  ].filter((r) => !stage || r.stage === stage);

  const advanceStage = async (row, nextStage) => {
    setUpdating(row._id);
    try {
      await api.post('/admin/parity/service-calendar', { id: row._id, trackingStage: nextStage, status: nextStage === 'completed' ? 'completed' : 'confirmed' });
      parityCal.reload();
    } finally {
      setUpdating(null);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Booking tracking</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            Live check-in, en-route, in-progress and completion telemetry across active service visits.
          </p>
        </div>
        <button onClick={() => { bookings.reload(); parityCal.reload(); }}><RefreshCw size={15} /> Refresh</button>
      </div>

      <TabBar
        tabs={[['', 'All stages'], ['requested', 'Requested'], ['confirmed', 'Confirmed'], ['en_route', 'En route'], ['in_progress', 'In progress'], ['completed', 'Completed']]}
        value={stage}
        onChange={setStage}
      />

      <ErrorNote error={bookings.error || parityCal.error} />
      <div className="card">
        <Table
          rows={liveRows}
          empty="No tracked bookings match this stage"
          columns={[
            { label: 'Code', render: (r) => r.source === 'core' ? <Link to={`/bookings/${r._id}`} className="mono">{r.code}</Link> : <span className="mono">{r.code}</span> },
            { label: 'Scheduled', render: (r) => formatDate(r.scheduledAt) },
            { label: 'Pet / Customer', render: (r) => <><strong>{r.petName}</strong><div className="small muted">{r.customerName}</div></> },
            { label: 'Vendor / Service', render: (r) => <>{r.serviceName}<div className="small muted">{r.vendorName}</div></> },
            { label: 'Stage', render: (r) => <Badge value={r.stage} /> },
            {
              label: 'Update stage',
              render: (r) => r.source === 'parity' ? (
                <div className="row">
                  <button disabled={updating === r._id} onClick={() => advanceStage(r, 'en_route')}>En route</button>
                  <button disabled={updating === r._id} onClick={() => advanceStage(r, 'in_progress')}>In progress</button>
                  <button className="primary" disabled={updating === r._id} onClick={() => advanceStage(r, 'completed')}>Complete</button>
                </div>
              ) : <Link to={`/bookings/${r._id}`} className="small">View booking</Link>,
            },
          ]}
        />
      </div>
    </div>
  );
}

// ───────────── 4. Service Catalog (/service-catalog) ─────────────
export function ServiceCatalogPage() {
  const { data, error, reload, params, setParam } = useList('/admin/parity/service-catalog');
  const [editing, setEditing] = useState(null);
  const items = normalizeItems(data);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Service catalog</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Standardized service templates, durations, modes, and pricing across vendors.</p>
        </div>
        <button className="primary" onClick={() => setEditing({})}><Plus size={16} /> New service</button>
      </div>
      <div className="filters">
        <SearchBox label="Service or vendor" onSearch={(v) => setParam('q', v)} />
        <Select label="Vertical" value={params.vertical} onChange={(v) => setParam('vertical', v)} options={VERTICALS} />
        <Select label="Mode" value={params.mode} onChange={(v) => setParam('mode', v)} options={SERVICE_MODES} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No catalog services defined yet"
          columns={[
            { label: 'Service', render: (s) => <><strong>{s.name}</strong><div className="small muted">{s.description || '—'}</div></> },
            { label: 'Vertical', render: (s) => <span className="ov-chip">{s.vertical || 'general'}</span> },
            { label: 'Mode', render: (s) => (s.mode || 'at_store').replaceAll('_', ' ') },
            { label: 'Duration', num: true, render: (s) => `${s.durationMinutes ?? 45} min` },
            { label: 'Price', num: true, render: (s) => formatRupees(s.pricePaise ?? 0) },
            { label: 'Status', render: (s) => <Badge value={s.active === false ? 'hidden' : 'active'} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {editing && <ServiceCatalogModal onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function ServiceCatalogModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', vertical: 'grooming', mode: 'at_store', durationMinutes: '60', priceRupees: '1200', description: '', active: true });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/service-catalog', {
      name: form.name.trim(),
      vertical: form.vertical,
      mode: form.mode,
      durationMinutes: Number(form.durationMinutes || 45),
      pricePaise: Math.round(Number(form.priceRupees || 0) * 100),
      description: form.description.trim() || undefined,
      active: form.active,
    });
    onSaved();
  };
  return (
    <Modal title="Add service to catalog" onClose={onClose} onSubmit={save} submitLabel="Save service">
      <label className="field">Service name<input {...f('name')} required /></label>
      <div className="grid-fields">
        <label className="field">Vertical<select {...f('vertical')}>{VERTICALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field">Delivery mode<select {...f('mode')}>{SERVICE_MODES.map((m) => <option key={m} value={m}>{m.replaceAll('_', ' ')}</option>)}</select></label>
        <label className="field">Duration (min)<input type="number" min={10} step={5} {...f('durationMinutes')} /></label>
        <label className="field">Price (INR)<input type="number" min={0} step="1" {...f('priceRupees')} /></label>
      </div>
      <label className="field">Description<textarea {...f('description')} rows={3} /></label>
      <label className="choice"><input type="checkbox" checked={form.active} onChange={f('active').onChange} /> Active in catalog</label>
    </Modal>
  );
}

// ───────────── 5. Availability & Blocked Slots (/availability) ─────────────
export function AvailabilityPage() {
  const [tab, setTab] = useState('all');
  const { data, error, reload, setParam } = useList('/admin/parity/availability');
  const [creating, setCreating] = useState(false);

  const items = normalizeItems(data).filter((i) => tab === 'all' || (i.type || 'blocked') === tab);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Hours & blocked slots</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Manage partner operating windows, holiday closures, and staff slot blocks.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Add slot rule</button>
      </div>
      <TabBar tabs={[['all', 'All rules'], ['blocked', 'Blocked slots'], ['hours', 'Operating hours']]} value={tab} onChange={setTab} />
      <div className="filters">
        <SearchBox label="Vendor or staff name" onSearch={(v) => setParam('q', v)} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No availability rules configured"
          columns={[
            { label: 'Vendor / Staff', render: (r) => <><strong>{r.vendorName || 'All vendors'}</strong><div className="small muted">{r.staffName || 'Facility-wide'}</div></> },
            { label: 'Vertical', render: (r) => r.vertical || 'all' },
            { label: 'Type', render: (r) => <Badge value={r.type === 'hours' ? 'active' : 'warning'} /> },
            { label: 'Window', render: (r) => `${r.dayOfWeek || formatDay(r.date)} · ${r.startTime || '09:00'} – ${r.endTime || '18:00'}` },
            { label: 'Reason', render: (r) => r.reason || '—' },
          ]}
        />
      </div>
      {creating && <AvailabilityModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function AvailabilityModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ vendorName: '', staffName: '', vertical: 'grooming', type: 'blocked', date: '', startTime: '09:00', endTime: '18:00', reason: '' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/availability', {
      vendorName: form.vendorName.trim(),
      staffName: form.staffName.trim() || undefined,
      vertical: form.vertical,
      type: form.type,
      date: form.date || new Date().toISOString().slice(0, 10),
      startTime: form.startTime,
      endTime: form.endTime,
      reason: form.reason.trim() || undefined,
    });
    onSaved();
  };
  return (
    <Modal title="Add availability / blocked slot" onClose={onClose} onSubmit={save} submitLabel="Save rule">
      <div className="grid-fields">
        <label className="field">Vendor<input {...f('vendorName')} required /></label>
        <label className="field">Staff (optional)<input {...f('staffName')} /></label>
        <label className="field">Vertical<select {...f('vertical')}>{VERTICALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field">Rule type<select {...f('type')}><option value="blocked">Blocked slot</option><option value="hours">Operating hours</option></select></label>
        <label className="field">Date<input type="date" {...f('date')} /></label>
        <div className="grid-fields">
          <label className="field">Start<input type="time" {...f('startTime')} /></label>
          <label className="field">End<input type="time" {...f('endTime')} /></label>
        </div>
      </div>
      <label className="field">Reason / note<input {...f('reason')} placeholder="e.g. Clinic sanitization or holiday hours" /></label>
    </Modal>
  );
}

// ───────────── 6. Packages (/packages) ─────────────
export function PackagesPage() {
  const { data, error, reload, params, setParam } = useList('/admin/parity/packages');
  const [creating, setCreating] = useState(false);
  const items = normalizeItems(data);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Service packages</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Multi-session grooming, walking, training, and wellness bundles.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> New package</button>
      </div>
      <div className="filters">
        <Select label="Vertical" value={params.vertical} onChange={(v) => setParam('vertical', v)} options={VERTICALS} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No packages configured yet"
          columns={[
            { label: 'Package', render: (p) => <><strong>{p.name}</strong><div className="small muted">{p.description || '—'}</div></> },
            { label: 'Vertical', render: (p) => <span className="ov-chip">{p.vertical || 'grooming'}</span> },
            { label: 'Sessions', num: true, render: (p) => p.sessions ?? 1 },
            { label: 'Validity', num: true, render: (p) => `${p.validityDays ?? 30} days` },
            { label: 'Price', num: true, render: (p) => formatRupees(p.pricePaise ?? 0) },
            { label: 'Status', render: (p) => <Badge value={p.active === false ? 'hidden' : 'active'} /> },
          ]}
        />
      </div>
      {creating && <PackageModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function PackageModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', vertical: 'training', sessions: '6', validityDays: '60', priceRupees: '4500', description: '', active: true });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/packages', {
      name: form.name.trim(),
      vertical: form.vertical,
      sessions: Number(form.sessions || 1),
      validityDays: Number(form.validityDays || 30),
      pricePaise: Math.round(Number(form.priceRupees || 0) * 100),
      description: form.description.trim() || undefined,
      active: form.active,
    });
    onSaved();
  };
  return (
    <Modal title="Create service package" onClose={onClose} onSubmit={save} submitLabel="Create package">
      <label className="field">Package name<input {...f('name')} required /></label>
      <div className="grid-fields">
        <label className="field">Vertical<select {...f('vertical')}>{VERTICALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field">Sessions<input type="number" min={1} {...f('sessions')} /></label>
        <label className="field">Validity (days)<input type="number" min={1} {...f('validityDays')} /></label>
        <label className="field">Bundle price (INR)<input type="number" min={0} {...f('priceRupees')} /></label>
      </div>
      <label className="field">Inclusions<textarea {...f('description')} rows={3} /></label>
      <label className="choice"><input type="checkbox" checked={form.active} onChange={f('active').onChange} /> Active</label>
    </Modal>
  );
}

// ───────────── 7. Service Invoices (/service-invoices) ─────────────
export function ServiceInvoicesPage() {
  const [status, setStatus] = useState('');
  const { data, error, reload } = useList('/admin/parity/service-invoices');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const items = normalizeItems(data);
  const visible = status ? items.filter((i) => i.status === status) : items;
  const totalDue = items.filter((i) => i.status !== 'paid').reduce((s, i) => s + (i.amountPaise ?? 0), 0);

  const markAction = async (inv, nextStatus) => {
    setBusyId(inv._id);
    try {
      await api.post('/admin/parity/service-invoices', { id: inv._id, status: nextStatus, lastFollowupAt: new Date().toISOString() });
      reload();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Service invoices & payment follow-up</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Track clinic/grooming/boarding invoices and trigger payment reminders.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> New invoice</button>
      </div>
      <section className="kpis">
        <KpiCard label="Total invoices" value={n(items.length)} />
        <KpiCard label="Outstanding balance" value={formatRupees(totalDue)} />
        <KpiCard label="Paid invoices" value={n(items.filter((i) => i.status === 'paid').length)} />
      </section>
      <TabBar tabs={[['', 'All'], ['unpaid', 'Unpaid'], ['pending', 'Pending'], ['overdue', 'Overdue'], ['paid', 'Paid']]} value={status} onChange={setStatus} />
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={visible}
          empty="No service invoices yet"
          columns={[
            { label: 'Invoice #', render: (i) => <span className="mono">{i.invoiceNumber || i.code || i._id?.slice(-6)}</span> },
            { label: 'Customer / Pet', render: (i) => <><strong>{i.customerName || '—'}</strong><div className="small muted">{i.petName || '—'}</div></> },
            { label: 'Service', render: (i) => <>{i.serviceName || 'Service'}<div className="small muted">{i.vendorName || '—'}</div></> },
            { label: 'Amount', num: true, render: (i) => formatRupees(i.amountPaise ?? 0) },
            { label: 'Due', render: (i) => formatDay(i.dueAt || i.createdAt) },
            { label: 'Status', render: (i) => <Badge value={i.status || 'unpaid'} /> },
            {
              label: 'Actions',
              render: (i) => (
                <div className="row">
                  {i.status !== 'paid' && (
                    <>
                      <button disabled={busyId === i._id} onClick={() => markAction(i, 'pending')}>Remind</button>
                      <button className="primary" disabled={busyId === i._id} onClick={() => markAction(i, 'paid')}>Mark paid</button>
                    </>
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>
      {creating && <ServiceInvoiceModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function ServiceInvoiceModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ invoiceNumber: '', customerName: '', petName: '', vendorName: '', serviceName: '', amountRupees: '1500', status: 'unpaid', dueAt: '' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/service-invoices', {
      invoiceNumber: form.invoiceNumber.trim() || `INV-${Date.now().toString().slice(-5)}`,
      customerName: form.customerName.trim(),
      petName: form.petName.trim() || undefined,
      vendorName: form.vendorName.trim(),
      serviceName: form.serviceName.trim(),
      amountPaise: Math.round(Number(form.amountRupees || 0) * 100),
      status: form.status,
      dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : new Date().toISOString(),
    });
    onSaved();
  };
  return (
    <Modal title="Create service invoice" onClose={onClose} onSubmit={save} submitLabel="Create invoice">
      <div className="grid-fields">
        <label className="field">Invoice number<input {...f('invoiceNumber')} placeholder="Auto if blank" /></label>
        <label className="field">Customer name<input {...f('customerName')} required /></label>
        <label className="field">Pet name<input {...f('petName')} /></label>
        <label className="field">Vendor<input {...f('vendorName')} required /></label>
        <label className="field">Service<input {...f('serviceName')} required /></label>
        <label className="field">Amount (INR)<input type="number" min={0} {...f('amountRupees')} required /></label>
        <label className="field">Due date<input type="date" {...f('dueAt')} /></label>
        <label className="field">Status<select {...f('status')}><option value="unpaid">Unpaid</option><option value="pending">Pending</option><option value="overdue">Overdue</option><option value="paid">Paid</option></select></label>
      </div>
    </Modal>
  );
}

// ───────────── 8. Follow-ups (/followups) ─────────────
export function FollowupsPage() {
  const { data, error, reload, params, setParam } = useList('/admin/parity/followups');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const items = normalizeItems(data);

  const completeFollowup = async (f) => {
    setBusyId(f._id);
    try {
      await api.post('/admin/parity/followups', { id: f._id, status: 'completed' });
      reload();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Follow-ups</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Post-visit check-ins, suture checks, vaccination boosters, and care callbacks.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Schedule follow-up</button>
      </div>
      <div className="filters">
        <Select label="Vertical" value={params.vertical} onChange={(v) => setParam('vertical', v)} options={VERTICALS} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={['scheduled', 'due', 'completed', 'missed']} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No follow-ups scheduled"
          columns={[
            { label: 'Pet / Owner', render: (f) => <><strong>{f.petName || 'Pet'}</strong><div className="small muted">{f.customerName || '—'}</div></> },
            { label: 'Vertical', render: (f) => <span className="ov-chip">{f.vertical || 'vet'}</span> },
            { label: 'Reason / Notes', render: (f) => <>{f.title || f.reason}<div className="small muted">{f.notes || '—'}</div></> },
            { label: 'Due', render: (f) => formatDay(f.dueAt) },
            { label: 'Status', render: (f) => <Badge value={f.status || 'scheduled'} /> },
            { label: 'Actions', render: (f) => f.status !== 'completed' ? <button className="primary" disabled={busyId === f._id} onClick={() => completeFollowup(f)}>Mark done</button> : '—' },
          ]}
        />
      </div>
      {creating && <FollowupModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function FollowupModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ petName: '', customerName: '', vertical: 'vet', title: '', dueAt: '', notes: '' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/followups', {
      petName: form.petName.trim(),
      customerName: form.customerName.trim(),
      vertical: form.vertical,
      title: form.title.trim(),
      dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : new Date().toISOString(),
      notes: form.notes.trim() || undefined,
      status: 'scheduled',
    });
    onSaved();
  };
  return (
    <Modal title="Schedule follow-up" onClose={onClose} onSubmit={save} submitLabel="Schedule">
      <div className="grid-fields">
        <label className="field">Pet name<input {...f('petName')} required /></label>
        <label className="field">Owner name<input {...f('customerName')} required /></label>
        <label className="field">Vertical<select {...f('vertical')}>{VERTICALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field">Due date<input type="date" {...f('dueAt')} /></label>
      </div>
      <label className="field">Follow-up reason<input {...f('title')} required placeholder="e.g. Post-op suture review" /></label>
      <label className="field">Notes<textarea {...f('notes')} rows={3} /></label>
    </Modal>
  );
}

// ───────────── 9. Vertical Workspace (All 5 Verticals) ─────────────
const VERTICAL_CONFIG = {
  grooming: {
    title: 'Grooming workspace',
    tabs: [['intake', 'Grooming intake'], ['sessions', 'Grooming sessions'], ['checklist', 'Grooming checklist']],
    primaryFieldLabel: 'Coat & skin notes',
    detailFieldLabel: 'Checklist items / Add-ons',
  },
  vet: {
    title: 'Vet & clinic workspace',
    tabs: [['consultations', 'Clinic consultations'], ['clinic', 'Vet clinic'], ['prescriptions', 'Prescriptions'], ['tests', 'Clinical tests']],
    primaryFieldLabel: 'Diagnosis / Assessment',
    detailFieldLabel: 'Rx / Lab order details',
  },
  walking: {
    title: 'Walking workspace',
    tabs: [['plans', 'Walk plans'], ['walks', 'Walking log'], ['incidents', 'Walk incidents']],
    primaryFieldLabel: 'Route / Distance / Duration',
    detailFieldLabel: 'Incident or behaviour notes',
  },
  training: {
    title: 'Training workspace',
    tabs: [['assessments', 'Assessments'], ['sessions', 'Training'], ['attendance', 'Attendance']],
    primaryFieldLabel: 'Skill / Curriculum module',
    detailFieldLabel: 'Progress & trainer notes',
  },
  boarding: {
    title: 'Boarding, daycare & sitting workspace',
    tabs: [['boarding', 'Boarding'], ['care', 'Boarding care'], ['sitting', 'Pet sitting']],
    primaryFieldLabel: 'Suite / Feeding / Meds plan',
    detailFieldLabel: 'Daily check-in & care log',
  },
};

export function VerticalWorkspacePage({ vertical: propVertical = 'grooming', subView: propSubView }) {
  const [filters, setFilter] = useFilters();
  const vertical = filters.vertical || propVertical;
  const cfg = VERTICAL_CONFIG[vertical] ?? VERTICAL_CONFIG.grooming;
  const activeTab = filters.view || propSubView || cfg.tabs[0][0];

  const records = useList(`/admin/parity/vertical-records/${vertical}`, { view: activeTab });
  const summary = useApi(`/admin/verticals/${vertical}`);
  const [creating, setCreating] = useState(false);
  const items = normalizeItems(records.data);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{cfg.title}</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            Operational intake, logs, checklists, and clinical/care records for {VERTICALS.find(([k]) => k === vertical)?.[1] ?? vertical}.
          </p>
        </div>
        <div className="row">
          <select value={vertical} onChange={(e) => setFilter({ vertical: e.target.value, view: '' })} aria-label="Select vertical">
            {VERTICALS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> New record</button>
        </div>
      </div>

      <TabBar tabs={cfg.tabs} value={activeTab} onChange={(v) => { setFilter('view', v); records.setParam('view', v); }} />

      {summary.data && (
        <section className="kpis">
          <KpiCard label="Active vendors" value={n(summary.data.vendors?.active)} />
          <KpiCard label="Staff utilization" value={`${summary.data.staffUtilization?.utilizationRate ?? 0}%`} />
          <KpiCard label="Assigned bookings" value={n(summary.data.staffUtilization?.assignedBookings)} />
          <KpiCard label="Completed bookings" value={n(summary.data.staffUtilization?.completedBookings)} />
        </section>
      )}

      <ErrorNote error={records.error} />
      <div className="card">
        <Table
          rows={items}
          empty={`No ${activeTab} records logged yet`}
          columns={[
            { label: 'Record', render: (r) => <><strong>{r.title || r.petName || 'Record'}</strong><div className="small muted">{r.view || activeTab}</div></> },
            { label: 'Pet / Owner', render: (r) => <>{r.petName || '—'}<div className="small muted">{r.customerName || '—'}</div></> },
            { label: 'Partner / Staff', render: (r) => <>{r.vendorName || '—'}<div className="small muted">{r.staffName || '—'}</div></> },
            { label: cfg.primaryFieldLabel, render: (r) => r.summary || r.notes || '—' },
            { label: 'Logged', render: (r) => formatDate(r.recordedAt || r.createdAt) },
            { label: 'Status', render: (r) => <Badge value={r.status || 'completed'} /> },
          ]}
        />
        <Pager data={records.data} onPage={(p) => records.setParam('page', p)} />
      </div>

      {creating && (
        <VerticalRecordModal
          vertical={vertical}
          view={activeTab}
          cfg={cfg}
          onClose={() => setCreating(false)}
          onSaved={records.reload}
        />
      )}
    </div>
  );
}

function VerticalRecordModal({ vertical, view, cfg, onClose, onSaved }) {
  const [form, setForm] = useState({ title: '', petName: '', customerName: '', vendorName: '', staffName: '', summary: '', details: '', status: 'completed' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post(`/admin/parity/vertical-records/${vertical}`, {
      view,
      title: form.title.trim(),
      petName: form.petName.trim(),
      customerName: form.customerName.trim() || undefined,
      vendorName: form.vendorName.trim() || undefined,
      staffName: form.staffName.trim() || undefined,
      summary: form.summary.trim(),
      details: form.details.trim() || undefined,
      status: form.status,
    });
    onSaved();
  };
  return (
    <Modal title={`New ${vertical} ${view} record`} onClose={onClose} onSubmit={save} submitLabel="Save record" width={600}>
      <div className="grid-fields">
        <label className="field">Record title<input {...f('title')} required /></label>
        <label className="field">Pet name<input {...f('petName')} required /></label>
        <label className="field">Customer<input {...f('customerName')} /></label>
        <label className="field">Vendor / Clinic<input {...f('vendorName')} /></label>
        <label className="field">Staff / Specialist<input {...f('staffName')} /></label>
        <label className="field">Status<select {...f('status')}><option value="pending">Pending</option><option value="open">Open</option><option value="completed">Completed</option></select></label>
      </div>
      <label className="field">{cfg.primaryFieldLabel}<input {...f('summary')} required /></label>
      <label className="field">{cfg.detailFieldLabel}<textarea {...f('details')} rows={4} /></label>
    </Modal>
  );
}
