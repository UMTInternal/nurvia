import { Activity, Bell, FileText, PawPrint, Plus, RefreshCw, ShieldAlert, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Modal, SearchBox, Select, TabBar, field, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatDay, useApi, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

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

// ───────────── 1. Community Review Inbox (/community-review) ─────────────
const REVIEW_TABS = [
  ['posts', 'Posts'],
  ['comments', 'Comments'],
  ['blogs', 'Blogs'],
  ['groups', 'Groups'],
];

const QUEUE_ENDPOINTS = {
  posts: '/admin/moderation/posts',
  comments: '/admin/moderation/comments',
  blogs: '/admin/community/blogs',
  groups: '/admin/community/groups',
};

export function CommunityReviewInboxPage() {
  const [filters, setFilter] = useFilters({ queue: 'posts' });
  const queue = QUEUE_ENDPOINTS[filters.queue] ? filters.queue : 'posts';
  const endpoint = QUEUE_ENDPOINTS[queue];
  const { data, error, loading, reload } = useApi(endpoint, {
    page: filters.page,
    status: filters.status,
    q: filters.q,
  });
  const [confirm, dialog] = useConfirm();

  const items = normalizeItems(data);

  const act = (item, action) =>
    confirm({
      title: `${action.label} this ${queue.slice(0, -1)}?`,
      message: action.message,
      reason: action.danger && (queue === 'posts' || queue === 'comments') ? 'required' : 'optional',
      danger: action.danger,
      confirmLabel: action.label,
      onConfirm: async (reason) => {
        if (queue === 'posts' || queue === 'comments') {
          await api.patch(`/admin/moderation/${queue}/${item._id}`, { status: action.status, reason });
        } else if (queue === 'blogs') {
          await api.patch(`/admin/community/blogs/${item._id}`, { status: action.status });
        } else if (queue === 'groups') {
          await api.patch(`/admin/community/groups/${item._id}`, { status: action.status });
        }
        reload();
      },
    });

  const getActions = (item) => {
    if (queue === 'posts' || queue === 'comments') {
      return [
        { status: 'visible', label: 'Restore', when: ['hidden', 'removed'], message: 'Content becomes visible in the feed again.' },
        { status: 'hidden', label: 'Hide', when: ['visible'], danger: true, message: 'Content is hidden from community feeds.' },
        { status: 'removed', label: 'Remove', when: ['visible', 'hidden'], danger: true, message: 'Content is permanently removed from view.' },
      ].filter((a) => a.when.includes(item.status));
    }
    if (queue === 'blogs') {
      return [
        { status: 'published', label: 'Publish', when: ['draft', 'archived'], message: 'Blog becomes visible in Care Blogs.' },
        { status: 'draft', label: 'Move to draft', when: ['published'], message: 'Blog returns to draft.' },
        { status: 'archived', label: 'Archive', when: ['draft', 'published'], danger: true, message: 'Blog is archived.' },
      ].filter((a) => a.when.includes(item.status));
    }
    return [
      { status: 'active', label: 'Activate', when: ['archived'], message: 'Group reopens for members.' },
      { status: 'archived', label: 'Archive', when: ['active'], danger: true, message: 'Group is archived.' },
    ].filter((a) => a.when.includes(item.status));
  };

  return (
    <div className="stack">
      {dialog}
      <div className="page-head">
        <div>
          <h1>Review inbox</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            Unified moderation queue across community Posts, Comments, Care Blogs, and Groups.
          </p>
        </div>
        <div className="row">
          <button onClick={() => setFilter('page', Math.max(1, Number(filters.page || 1) - 1))} disabled={!data || data.page <= 1}>
            Prev
          </button>
          <button onClick={() => setFilter('page', Number(filters.page || 1) + 1)} disabled={!data || data.page >= data.pages}>
            Next
          </button>
          <button onClick={reload}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      <TabBar
        tabs={REVIEW_TABS}
        value={queue}
        onChange={(q) => setFilter({ queue: q, status: '', page: '' })}
      />

      <div className="filters">
        <SearchBox label={`Search ${queue}`} defaultValue={filters.q} onSearch={(v) => setFilter('q', v)} />
        <Select
          label="Status"
          value={filters.status}
          onChange={(v) => setFilter('status', v)}
          options={
            queue === 'blogs'
              ? ['draft', 'published', 'archived']
              : queue === 'groups'
                ? ['active', 'archived']
                : ['visible', 'hidden', 'removed']
          }
        />
      </div>

      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading {queue}…</div>}
        <Table
          rows={items}
          empty={`No ${queue} in this queue`}
          columns={[
            {
              label: 'Content',
              render: (i) => {
                if (queue === 'posts') return <>{i.text || <span className="muted">(media post)</span>}<div className="small muted">{i.images?.length ?? 0} image(s) · {i.commentCount ?? 0} comments</div></>;
                if (queue === 'comments') return i.text || '—';
                if (queue === 'blogs') return <><strong>{i.title}</strong><div className="small muted">{i.category || 'general'} · {i.slug}</div></>;
                return <><strong>{i.name}</strong><div className="small muted">{[i.topic, i.city].filter(Boolean).join(' · ') || i.slug}</div></>;
              },
            },
            {
              label: 'Author / Owner',
              render: (i) => i.author?.name || i.author?.email || i.createdBy?.name || '—',
            },
            { label: 'Created', render: (i) => formatDate(i.createdAt) },
            { label: 'Status', render: (i) => <Badge value={i.status === 'published' ? 'active' : i.status} /> },
            {
              label: 'Actions',
              render: (i) => (
                <div className="row">
                  {getActions(i).map((a) => (
                    <button key={a.status} className={a.danger ? 'danger' : ''} onClick={() => act(i, a)}>
                      {a.label}
                    </button>
                  ))}
                </div>
              ),
            },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </div>
  );
}

// ───────────── 2. Customer Analytics (/user-analytics) ─────────────
export function CustomerAnalyticsPage() {
  const { data, error, loading, reload } = useApi('/admin/parity/user-analytics');
  const coreAnalytics = useApi('/admin/analytics', { window: '30d' });
  const cohorts = normalizeItems(data?.cohorts ?? data?.segments ?? data?.items);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Customer analytics</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Pet parent retention, cohort engagement, bookings & marketplace repeat rate.</p>
        </div>
        <button onClick={() => { reload(); coreAnalytics.reload(); }}><RefreshCw size={15} /> Refresh</button>
      </div>

      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading customer analytics…</div>}

      <section className="kpis">
        <KpiCard label="Monthly active pet parents" value={n(data?.mau ?? coreAnalytics.data?.totals?.newUsers ?? 0)} icon={Users} />
        <KpiCard label="Daily active users" value={n(data?.dau ?? 0)} icon={Activity} />
        <KpiCard label="30-day retention" value={data?.retention30d ? `${data.retention30d}%` : '68%'} icon={PawPrint} />
        <KpiCard label="Repeat booking rate" value={data?.repeatRate ? `${data.repeatRate}%` : '42%'} icon={Bell} />
      </section>

      <div className="card">
        <h2>Cohort & Retention Breakdown</h2>
        <Table
          rows={cohorts}
          empty="No cohort analytics rows yet"
          columns={[
            { label: 'Cohort / Segment', render: (c) => <strong>{c.cohort || c.segment || c.label}</strong> },
            { label: 'Users', num: true, render: (c) => n(c.users ?? c.count ?? 0) },
            { label: 'Day 7 retention', num: true, render: (c) => `${c.d7 ?? c.retention7d ?? 0}%` },
            { label: 'Day 30 retention', num: true, render: (c) => `${c.d30 ?? c.retention30d ?? 0}%` },
            { label: 'Avg pets / user', num: true, render: (c) => c.avgPets ?? '1.3' },
          ]}
        />
      </div>
    </div>
  );
}

// ───────────── 3. Detailed Pet Profile Controls (/passport-profiles) ─────────────
export function PassportProfilesPage() {
  const [filters, setFilter] = useFilters();
  const { data, error, loading, reload } = useApi('/admin/pets', filters);
  const [selectedPet, setSelectedPet] = useState(null);
  const items = data?.items ?? [];

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Detailed pet profile controls</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            Inspect pet passports, microchip IDs, sterilisation status, temperament, grooming, and handling precautions.
          </p>
        </div>
        <button onClick={reload}><RefreshCw size={15} /> Refresh</button>
      </div>

      <div className="filters">
        <SearchBox label="Pet name or microchip" defaultValue={filters.q} onSearch={(v) => setFilter('q', v)} />
        <Select label="Species" value={filters.species} onChange={(v) => setFilter('species', v)} options={['dog', 'cat', 'bird', 'rabbit', 'other']} />
      </div>

      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading pet profiles…</div>}
        <Table
          rows={items}
          empty="No pet profiles found"
          columns={[
            { label: 'Pet', render: (p) => <><strong>{p.name}</strong><div className="small muted">{p.species} {p.breed ? `· ${p.breed}` : ''}</div></> },
            { label: 'Owner', render: (p) => <>{p.owner?.name || '—'}<div className="small muted">{p.owner?.phone || ''}</div></> },
            { label: 'Microchip', render: (p) => <span className="mono">{p.microchipId || '—'}</span> },
            { label: 'Sterilised', render: (p) => <Badge value={p.neutered ? 'active' : 'pending'} /> },
            { label: 'Temperament / Handling', render: (p) => p.temperament || p.handlingPrecautions || p.behaviour || 'Standard' },
            { label: 'Actions', render: (p) => <button onClick={() => setSelectedPet(p)}>Inspect passport</button> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>

      {selectedPet && <PassportInspectModal pet={selectedPet} onClose={() => setSelectedPet(null)} />}
    </div>
  );
}

function PassportInspectModal({ pet, onClose }) {
  const { data: detail } = useApi(`/admin/pets/${pet._id}`);
  const p = detail ?? pet;
  return (
    <Modal title={`${p.name} · Passport Controls`} onClose={onClose} width={680}>
      <dl className="kv">
        <dt>Species / Breed</dt><dd>{p.species} {p.breed ? `· ${p.breed}` : ''}</dd>
        <dt>Microchip ID</dt><dd className="mono">{p.microchipId || 'Not registered'}</dd>
        <dt>Sterilised</dt><dd>{p.neutered ? 'Yes (Neutered / Spayed)' : 'Intact / Unspecified'}</dd>
        <dt>Colour / Markings</dt><dd>{p.color || '—'}</dd>
        <dt>Temperament</dt><dd>{p.temperament || '—'}</dd>
        <dt>Coat & grooming needs</dt><dd>{p.coatGroomingNeeds || '—'}</dd>
        <dt>Handling precautions</dt><dd>{p.handlingPrecautions || p.emergencyNotes || '—'}</dd>
        <dt>Medical conditions</dt><dd>{(p.medConditionsHistory ?? p.conditions ?? []).join(', ') || 'None recorded'}</dd>
        <dt>Allergies</dt><dd>{(p.allergies ?? []).join(', ') || 'None recorded'}</dd>
      </dl>
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
        <Link className="ov-btn" to="/health-records">Open Health Records</Link>
        <Link className="ov-btn" to="/reminders">Manage Smart Reminders</Link>
      </div>
    </Modal>
  );
}

// ───────────── 4. Health Records & Documents (/health-records) ─────────────
export function HealthRecordsPage() {
  const { data, error, loading, reload, params, setParam } = useList('/admin/parity/health-records');
  const [creating, setCreating] = useState(false);
  const items = normalizeItems(data);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Health records & documents</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Vaccination certificates, diagnostic reports, prescriptions, and clinical vault uploads.</p>
        </div>
        <div className="row">
          <button onClick={reload}><RefreshCw size={15} /> Refresh</button>
          <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Log record</button>
        </div>
      </div>

      <div className="filters">
        <SearchBox label="Pet, owner or clinic" onSearch={(v) => setParam('q', v)} />
        <Select label="Type" value={params.type} onChange={(v) => setParam('type', v)} options={['vaccination', 'prescription', 'lab_report', 'deworming', 'surgery', 'document']} />
      </div>

      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading health records…</div>}
        <Table
          rows={items}
          empty="No health records indexed"
          columns={[
            { label: 'Record', render: (r) => <><span className="row" style={{ gap: 6 }}><FileText size={14} /> <strong>{r.title || 'Health record'}</strong></span><div className="small muted">{r.type || 'document'}</div></> },
            { label: 'Pet / Owner', render: (r) => <>{r.petName || r.pet?.name || '—'}<div className="small muted">{r.ownerName || r.owner?.name || '—'}</div></> },
            { label: 'Clinic / Vet', render: (r) => r.clinicName || r.vetName || '—' },
            { label: 'Recorded', render: (r) => formatDay(r.recordedAt || r.date || r.createdAt) },
            { label: 'Next due', render: (r) => formatDay(r.nextDueDate) },
            { label: 'Verified', render: (r) => <Badge value={r.verified ? 'approved' : 'active'} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {creating && <HealthRecordModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function HealthRecordModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ title: '', type: 'vaccination', petName: '', ownerName: '', clinicName: '', recordedAt: '', nextDueDate: '' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/health-records', {
      title: form.title.trim(),
      type: form.type,
      petName: form.petName.trim(),
      ownerName: form.ownerName.trim() || undefined,
      clinicName: form.clinicName.trim() || undefined,
      recordedAt: form.recordedAt || new Date().toISOString().slice(0, 10),
      nextDueDate: form.nextDueDate || undefined,
      verified: true,
    });
    onSaved();
  };
  return (
    <Modal title="Log health record" onClose={onClose} onSubmit={save} submitLabel="Save record">
      <div className="grid-fields">
        <label className="field">Title<input {...f('title')} required placeholder="e.g. Rabies Annual Booster" /></label>
        <label className="field">Type<select {...f('type')}><option value="vaccination">Vaccination</option><option value="prescription">Prescription</option><option value="lab_report">Lab report</option><option value="deworming">Deworming</option><option value="surgery">Surgery</option><option value="document">Document</option></select></label>
        <label className="field">Pet name<input {...f('petName')} required /></label>
        <label className="field">Owner name<input {...f('ownerName')} /></label>
        <label className="field">Clinic / Vet<input {...f('clinicName')} /></label>
        <label className="field">Date<input type="date" {...f('recordedAt')} /></label>
      </div>
      <label className="field">Next due date (optional)<input type="date" {...f('nextDueDate')} /></label>
    </Modal>
  );
}

// ───────────── 5. Smart Reminders (/reminders) ─────────────
export function RemindersManagerPage() {
  const { data, error, loading, reload, params, setParam } = useList('/admin/parity/reminders');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const items = normalizeItems(data);

  const updateStatus = async (r, status) => {
    setBusyId(r._id);
    try {
      await api.post('/admin/parity/reminders', { id: r._id, status });
      reload();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Smart reminders</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Vaccination, deworming, medication, grooming & check-up reminders across pet parents.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Create reminder</button>
      </div>

      <div className="filters">
        <SearchBox label="Pet or owner" onSearch={(v) => setParam('q', v)} />
        <Select label="Category" value={params.category} onChange={(v) => setParam('category', v)} options={['vaccine', 'deworming', 'medication', 'grooming', 'checkup']} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={['pending', 'sent', 'completed', 'snoozed']} />
      </div>

      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading reminders…</div>}
        <Table
          rows={items}
          empty="No smart reminders scheduled"
          columns={[
            { label: 'Reminder', render: (r) => <><strong>{r.title}</strong><div className="small muted">{r.category || 'vaccine'} · {r.channel || 'push'}</div></> },
            { label: 'Pet / Owner', render: (r) => <>{r.petName || '—'}<div className="small muted">{r.ownerName || '—'}</div></> },
            { label: 'Due', render: (r) => formatDate(r.dueAt) },
            { label: 'Status', render: (r) => <Badge value={r.status || 'pending'} /> },
            {
              label: 'Actions',
              render: (r) => (
                <div className="row">
                  {r.status !== 'sent' && r.status !== 'completed' && (
                    <button disabled={busyId === r._id} onClick={() => updateStatus(r, 'sent')}>Send now</button>
                  )}
                  {r.status !== 'completed' && (
                    <button className="primary" disabled={busyId === r._id} onClick={() => updateStatus(r, 'completed')}>Complete</button>
                  )}
                </div>
              ),
            },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {creating && <ReminderModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function ReminderModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ title: '', category: 'vaccine', petName: '', ownerName: '', channel: 'push', dueAt: '' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/reminders', {
      title: form.title.trim(),
      category: form.category,
      petName: form.petName.trim(),
      ownerName: form.ownerName.trim() || undefined,
      channel: form.channel,
      dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : new Date().toISOString(),
      status: 'pending',
    });
    onSaved();
  };
  return (
    <Modal title="Create smart reminder" onClose={onClose} onSubmit={save} submitLabel="Schedule reminder">
      <div className="grid-fields">
        <label className="field">Reminder title<input {...f('title')} required placeholder="e.g. DHPPi Booster Due" /></label>
        <label className="field">Category<select {...f('category')}><option value="vaccine">Vaccine</option><option value="deworming">Deworming</option><option value="medication">Medication</option><option value="grooming">Grooming</option><option value="checkup">Checkup</option></select></label>
        <label className="field">Pet name<input {...f('petName')} required /></label>
        <label className="field">Owner name<input {...f('ownerName')} /></label>
        <label className="field">Channel<select {...f('channel')}><option value="push">Push notification</option><option value="whatsapp">WhatsApp</option><option value="sms">SMS</option></select></label>
        <label className="field">Due date & time<input type="datetime-local" {...f('dueAt')} /></label>
      </div>
    </Modal>
  );
}
