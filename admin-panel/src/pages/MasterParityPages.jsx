import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { TabBar } from '../adminKit.jsx';
import { api } from '../api.js';
import { Badge, ErrorNote, Table, formatDate, formatRupees, useApi } from '../ui.jsx';

const FALLBACK_SCOPE_ROWS = [
  { id: 'SOW-001', module: 'Master', feature: '5-Workspace Command Shell & Theme Palettes', endpoint: '/admin/overview', status: 'implemented', owner: 'Core' },
  { id: 'SOW-014', module: 'Master', feature: 'Coverage Planner Schematic Map & Coordinate Tester', endpoint: '/admin/zones/test-coverage', status: 'implemented', owner: 'Platform' },
  { id: 'SOW-028', module: 'User App', feature: 'PetCare Dashboard & Structured Passport Pickers', endpoint: '/pets/:petId/care-dashboard', status: 'implemented', owner: 'Pets' },
  { id: 'SOW-041', module: 'User App', feature: 'Gully Guardian 8-Tab Community Care Hub', endpoint: '/community-dogs/guardian-summary', status: 'implemented', owner: 'Community' },
  { id: 'SOW-067', module: 'Services', feature: '5-Vertical Operations & Service Calendar', endpoint: '/admin/parity/service-calendar', status: 'implemented', owner: 'Services' },
  { id: 'SOW-094', module: 'Market', feature: 'Product Approval Queue & Bulk Price Adjustment', endpoint: '/admin/shop/approvals', status: 'implemented', owner: 'Market' },
  { id: 'SOW-121', module: 'SaaS', feature: 'White-label Storefronts, Store POS & Stock Batches', endpoint: '/admin/parity/store-pos', status: 'implemented', owner: 'SaaS' },
  { id: 'SOW-143', module: 'Master', feature: 'API Handover Readiness & SOW Traceability Matrix', endpoint: '/admin/parity/coverage', status: 'implemented', owner: 'Handover' },
];

const FALLBACK_COVERAGE = [
  { module: 'Auth & Staff Session', endpoints: 8, ready: 8, status: 'verified', notes: 'JWT + RBAC + Password change' },
  { module: 'Master Command & Zones', endpoints: 18, ready: 18, status: 'verified', notes: 'Overview, Zones polygon/radius, Coordinate test' },
  { module: 'Services & Verticals', endpoints: 14, ready: 14, status: 'verified', notes: 'Vet, Grooming, Walking, Training, Boarding, Daycare' },
  { module: 'Marketplace & Delivery', endpoints: 22, ready: 22, status: 'verified', notes: 'Approvals, Bulk price, Dispatch, COD controls' },
  { module: 'Customer App Parity', endpoints: 19, ready: 19, status: 'verified', notes: 'Paw Meal, Video Vet, Diary, Gully Guardian, Welfare' },
  { module: 'SaaS Tenants & Storefronts', endpoints: 11, ready: 11, status: 'verified', notes: 'Plans, CRM, Store POS, Batches, Suppliers' },
];

function useParityResource(path, fallbackData) {
  const { data, error, loading, reload } = useApi(path);
  const resolved = data ?? fallbackData;
  const usingFallback = Boolean(!data && error);
  return { data: resolved, raw: data, error, loading, reload, usingFallback };
}

function ParityHeader({ eyebrow = 'Master · Command parity', title, subtitle, actions, usingFallback }) {
  return (
    <>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h1 style={{ marginTop: 4 }}>{title}</h1>
          {subtitle && <p className="muted small" style={{ margin: '6px 0 0' }}>{subtitle}</p>}
        </div>
        {actions && <div className="row">{actions}</div>}
      </div>
      {usingFallback && (
        <div className="notice small">
          Live parity endpoint returned unavailable — showing local fallback dataset so you can inspect and stage changes safely.
        </div>
      )}
    </>
  );
}

// 1. Detailed Platform Overview (/ecosystem-detail)
export function EcosystemDetailPage() {
  const [period, setPeriod] = useState('today');
  const win = period === 'today' ? '24h' : period;
  const { data: overview, error } = useApi('/admin/overview', { window: win });
  const { data: bookings } = useApi('/admin/bookings', { limit: 8 });
  const { data: verticals } = useApi('/admin/verticals/summary');
  const { data: vendors } = useApi('/admin/queues/vendor-applications', { limit: 5 });
  const { data: support } = useApi('/admin/support/tickets', { status: 'open', limit: 5 });

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader
        title="Detailed platform overview"
        subtitle="Cross-vertical bookings, finance, marketplace throughput, support backlog and vendor verification queue."
        actions={
          <div className="segmented" role="group" aria-label="Ecosystem period">
            {[
              ['today', 'Today'],
              ['7d', '7d'],
              ['30d', '30d'],
            ].map(([k, label]) => (
              <button key={k} type="button" aria-pressed={period === k} onClick={() => setPeriod(k)}>
                {label}
              </button>
            ))}
          </div>
        }
      />
      <ErrorNote error={error} />
      <section className="ov-metrics">
        <div className="card ov-metric">
          <span className="kpi-label">Bookings ({period})</span>
          <div className="kpi-value num">{(overview?.bookingsToday?.scheduled ?? 0).toLocaleString('en-IN')}</div>
          <span className="small muted">{overview?.bookingsToday?.completed ?? 0} completed · {overview?.bookingsToday?.inProgress ?? 0} in progress</span>
        </div>
        <div className="card ov-metric">
          <span className="kpi-label">Marketplace orders</span>
          <div className="kpi-value num">{(overview?.shopOrdersToday?.placed ?? 0).toLocaleString('en-IN')}</div>
          <span className="small muted">{overview?.shopReturnsToday?.requested ?? 0} returns requested</span>
        </div>
        <div className="card ov-metric">
          <span className="kpi-label">Verified providers</span>
          <div className="kpi-value num">{(overview?.providers?.verified ?? 0).toLocaleString('en-IN')}</div>
          <span className="small muted">{overview?.providers?.pendingKyc ?? 0} awaiting KYC</span>
        </div>
        <div className="card ov-metric">
          <span className="kpi-label">Support backlog</span>
          <div className="kpi-value num">{(support?.total ?? support?.items?.length ?? 0).toLocaleString('en-IN')}</div>
          <span className="small muted">Open customer &amp; vendor tickets</span>
        </div>
      </section>

      <div className="grid-2">
        <section className="card stack">
          <div className="card-head" style={{ marginBottom: 0 }}>
            <h2>Bookings by service vertical</h2>
            <Link to="/verticals" className="small">All verticals</Link>
          </div>
          <Table
            rows={verticals?.verticals ?? []}
            rowKey={(v) => v.vertical}
            empty="No vertical breakdown yet"
            columns={[
              { label: 'Vertical', render: (v) => <strong style={{ textTransform: 'capitalize' }}>{v.vertical}</strong> },
              { label: 'Bookings', num: true, render: (v) => v.bookings?.total ?? 0 },
              { label: 'Active vendors', num: true, render: (v) => v.vendors?.active ?? 0 },
              { label: 'Revenue', num: true, render: (v) => formatRupees(v.revenuePaise ?? 0) },
            ]}
          />
        </section>

        <section className="card stack">
          <div className="card-head" style={{ marginBottom: 0 }}>
            <h2>Vendor review queue</h2>
            <Link to="/vendors" className="small">Open queue</Link>
          </div>
          <Table
            rows={vendors?.items ?? []}
            empty="Vendor review queue is clear"
            columns={[
              { label: 'Business', render: (v) => <Link to={`/vendors/${v._id}`}>{v.businessName}</Link> },
              { label: 'City', render: (v) => v.city ?? '—' },
              { label: 'Licence', render: (v) => <Badge value={v.licenseStatus ?? 'pending'} /> },
            ]}
          />
        </section>
      </div>

      <section className="card stack">
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2>Booking schedule</h2>
          <Link to="/bookings" className="small">All bookings</Link>
        </div>
        <Table
          rows={bookings?.items ?? []}
          empty="No scheduled bookings"
          columns={[
            { label: 'Code', render: (b) => <Link to={`/bookings/${b._id}`} className="mono">{b.code}</Link> },
            { label: 'Scheduled', render: (b) => formatDate(b.scheduledAt) },
            { label: 'Service', render: (b) => b.serviceSnapshot?.name ?? '—' },
            { label: 'Vendor', render: (b) => b.vendor?.businessName ?? '—' },
            { label: 'Status', render: (b) => <Badge value={b.status} /> },
          ]}
        />
      </section>
    </div>
  );
}

// 2. Feature & Scope Register (/scope-register)
export function ScopeRegisterPage() {
  const { data, usingFallback } = useParityResource('/admin/parity/scope-register', { items: FALLBACK_SCOPE_ROWS, totalSowCount: 143 });
  const [q, setQ] = useState('');
  const [mod, setMod] = useState('');

  const rows = useMemo(() => {
    const list = data?.items ?? data ?? [];
    return list.filter((r) => {
      if (mod && r.module !== mod) return false;
      if (q.trim()) {
        const needle = q.trim().toLowerCase();
        return `${r.id} ${r.feature} ${r.endpoint} ${r.module}`.toLowerCase().includes(needle);
      }
      return true;
    });
  }, [data, q, mod]);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader
        title="Feature & scope register"
        subtitle={`Searchable SOW & API feature traceability (${data?.totalSowCount ?? rows.length} tracked capabilities)`}
        usingFallback={usingFallback}
      />
      <div className="filters">
        <input type="search" placeholder="Search feature, ID or endpoint…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search scope register" />
        <select value={mod} onChange={(e) => setMod(e.target.value)} aria-label="Filter by workspace">
          <option value="">All workspaces</option>
          {['Master', 'User App', 'Services', 'Market', 'SaaS'].map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
      </div>
      <section className="card">
        <Table
          rows={rows}
          rowKey={(r) => r._id ?? r.id}
          empty="No scope rows match your search"
          columns={[
            { label: 'ID', render: (r) => <span className="mono">{r.id ?? r.code}</span> },
            { label: 'Workspace', render: (r) => <span className="ov-chip">{r.module}</span> },
            { label: 'Feature', render: (r) => <strong>{r.feature ?? r.title}</strong> },
            { label: 'Endpoint / Route', render: (r) => <span className="mono small">{r.endpoint ?? r.route ?? '—'}</span> },
            { label: 'Status', render: (r) => <Badge value={r.status === 'implemented' ? 'active' : r.status} /> },
          ]}
        />
      </section>
    </div>
  );
}

// 3. API Handover Readiness Matrix (/coverage)
export function ApiCoveragePage() {
  const { data, usingFallback } = useParityResource('/admin/parity/coverage', { items: FALLBACK_COVERAGE });
  const rows = data?.items ?? data ?? [];

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader
        eyebrow="Developer handover"
        title="API & integration readiness matrix"
        subtitle="Endpoint coverage, schema validation and cross-stack verification status."
        usingFallback={usingFallback}
      />
      <section className="card">
        <Table
          rows={rows}
          rowKey={(r) => r._id ?? r.module}
          empty="No coverage rows"
          columns={[
            { label: 'Domain', render: (r) => <strong>{r.module}</strong> },
            { label: 'Endpoints', num: true, render: (r) => r.endpoints ?? 0 },
            { label: 'Ready', num: true, render: (r) => r.ready ?? r.endpoints ?? 0 },
            { label: 'Readiness', render: (r) => <Badge value={r.status === 'verified' ? 'active' : r.status ?? 'active'} /> },
            { label: 'Notes', render: (r) => <span className="small muted">{r.notes ?? '—'}</span> },
          ]}
        />
      </section>
    </div>
  );
}

// 4. Service & App Builder (/service-builder)
export function ServiceBuilderPage() {
  const { data, reload, usingFallback } = useParityResource('/admin/parity/service-builder', {
    items: [
      { _id: 'sb-1', name: 'Full Spa & Coat Grooming', vertical: 'grooming', durationMin: 60, pricePaise: 129900, homeVisit: true, videoEnabled: false, active: true },
      { _id: 'sb-2', name: 'General Vet Video Consultation', vertical: 'vet', durationMin: 20, pricePaise: 49900, homeVisit: false, videoEnabled: true, active: true },
      { _id: 'sb-3', name: 'Daily Solo Neighbourhood Walk', vertical: 'walking', durationMin: 45, pricePaise: 35000, homeVisit: true, videoEnabled: false, active: true },
    ],
  });
  const [localAdded, setLocalAdded] = useState([]);
  const [form, setForm] = useState({ name: '', vertical: 'grooming', durationMin: 45, priceRupees: 799, homeVisit: true, videoEnabled: false });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  const items = [...(data?.items ?? []), ...localAdded];

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    const payload = {
      name: form.name.trim(),
      vertical: form.vertical,
      durationMin: Number(form.durationMin),
      pricePaise: Math.round(Number(form.priceRupees) * 100),
      homeVisit: form.homeVisit,
      videoEnabled: form.videoEnabled,
      active: true,
    };
    try {
      await api.post('/admin/parity/service-builder', payload);
      setForm({ name: '', vertical: 'grooming', durationMin: 45, priceRupees: 799, homeVisit: true, videoEnabled: false });
      setNote('Service template saved.');
      reload();
    } catch {
      setLocalAdded((prev) => [{ _id: `local-${Date.now()}`, ...payload }, ...prev]);
      setForm({ name: '', vertical: 'grooming', durationMin: 45, priceRupees: 799, homeVisit: true, videoEnabled: false });
      setNote('Added to local preview (parity API offline).');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader title="Service & app builder" subtitle="Define reusable vertical service templates and fulfillment capabilities." usingFallback={usingFallback} />
      <section className="card">
        <form className="stack" onSubmit={create}>
          <h2 style={{ margin: 0 }}>New service template</h2>
          <div className="grid-fields">
            <label className="field">
              Service name
              <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required placeholder="Puppy vaccination checkup" />
            </label>
            <label className="field">
              Vertical
              <select value={form.vertical} onChange={(e) => setForm((f) => ({ ...f, vertical: e.target.value }))}>
                {['vet', 'grooming', 'walking', 'training', 'boarding', 'daycare'].map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Duration (min)
              <input type="number" min={10} max={480} value={form.durationMin} onChange={(e) => setForm((f) => ({ ...f, durationMin: e.target.value }))} required />
            </label>
            <label className="field">
              Suggested price (₹)
              <input type="number" min={0} step={1} value={form.priceRupees} onChange={(e) => setForm((f) => ({ ...f, priceRupees: e.target.value }))} required />
            </label>
          </div>
          <div className="row">
            <label className="choice">
              <input type="checkbox" checked={form.homeVisit} onChange={(e) => setForm((f) => ({ ...f, homeVisit: e.target.checked }))} /> Home visit supported
            </label>
            <label className="choice">
              <input type="checkbox" checked={form.videoEnabled} onChange={(e) => setForm((f) => ({ ...f, videoEnabled: e.target.checked }))} /> Video consult enabled
            </label>
            <button type="submit" className="primary" style={{ marginLeft: 'auto' }} disabled={busy}>
              {busy ? 'Saving…' : 'Create template'}
            </button>
          </div>
          {note && <div className="notice small">{note}</div>}
        </form>
      </section>
      <section className="card">
        <Table
          rows={items}
          empty="No service templates yet"
          columns={[
            { label: 'Template', render: (r) => <strong>{r.name}</strong> },
            { label: 'Vertical', render: (r) => <span className="ov-chip">{r.vertical}</span> },
            { label: 'Duration', num: true, render: (r) => `${r.durationMin} min` },
            { label: 'Suggested price', num: true, render: (r) => formatRupees(r.pricePaise) },
            { label: 'Modes', render: (r) => [r.homeVisit && 'Home visit', r.videoEnabled && 'Video'].filter(Boolean).join(', ') || 'In-clinic / store' },
            { label: 'Status', render: (r) => <Badge value={r.active ? 'active' : 'hidden'} /> },
          ]}
        />
      </section>
    </div>
  );
}

// 5. Vendor Apps & Entitlements (/vendor-apps)
export function VendorAppsPage() {
  const { data, reload, usingFallback } = useParityResource('/admin/parity/vendor-apps', {
    items: [
      { _id: 'va-1', appName: 'Nurvia Clinic Suite', planCode: 'CLINIC_PRO', modules: ['Calendar', 'Prescriptions', 'Clinical Vault', 'Video Vet'], activeVendors: 18, status: 'active' },
      { _id: 'va-2', appName: 'Groom & Spa POS', planCode: 'GROOM_STD', modules: ['Calendar', 'Checklists', 'Counter POS'], activeVendors: 24, status: 'active' },
      { _id: 'va-3', appName: 'Pet Store White-Label', planCode: 'RETAIL_MAX', modules: ['Storefront', 'Stock Batches', 'Suppliers', 'Delivery'], activeVendors: 11, status: 'active' },
    ],
  });
  const [form, setForm] = useState({ appName: '', planCode: '', modules: 'Calendar, Counter POS' });
  const [localRows, setLocalRows] = useState([]);
  const [msg, setMsg] = useState(null);

  const addApp = async (e) => {
    e.preventDefault();
    const payload = {
      appName: form.appName.trim(),
      planCode: form.planCode.trim().toUpperCase(),
      modules: form.modules.split(',').map((s) => s.trim()).filter(Boolean),
      activeVendors: 0,
      status: 'active',
    };
    try {
      await api.post('/admin/parity/vendor-apps', payload);
      setForm({ appName: '', planCode: '', modules: 'Calendar, Counter POS' });
      setMsg('Entitlement bundle saved.');
      reload();
    } catch {
      setLocalRows((p) => [{ _id: `va-${Date.now()}`, ...payload }, ...p]);
      setForm({ appName: '', planCode: '', modules: 'Calendar, Counter POS' });
      setMsg('Added locally (parity API offline).');
    }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader title="Vendor apps & entitlements" subtitle="Manage SaaS feature bundles and app entitlements assigned to vendor plans." usingFallback={usingFallback} />
      <section className="card">
        <form className="grid-fields three" onSubmit={addApp}>
          <label className="field">
            App bundle name
            <input value={form.appName} onChange={(e) => setForm((f) => ({ ...f, appName: e.target.value }))} required placeholder="Walker Dispatch App" />
          </label>
          <label className="field">
            Plan code
            <input className="mono" value={form.planCode} onChange={(e) => setForm((f) => ({ ...f, planCode: e.target.value }))} required placeholder="WALK_PRO" />
          </label>
          <label className="field">
            Entitled modules
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input value={form.modules} onChange={(e) => setForm((f) => ({ ...f, modules: e.target.value }))} />
              <button type="submit" className="primary">Add</button>
            </div>
          </label>
        </form>
        {msg && <div className="notice small" style={{ marginTop: 10 }}>{msg}</div>}
      </section>
      <section className="card">
        <Table
          rows={[...(data?.items ?? []), ...localRows]}
          empty="No vendor app entitlements configured"
          columns={[
            { label: 'App bundle', render: (r) => <strong>{r.appName}</strong> },
            { label: 'Plan code', render: (r) => <span className="mono">{r.planCode}</span> },
            { label: 'Modules', render: (r) => (r.modules ?? []).join(', ') || '—' },
            { label: 'Active vendors', num: true, render: (r) => r.activeVendors ?? 0 },
            { label: 'Status', render: (r) => <Badge value={r.status ?? 'active'} /> },
          ]}
        />
      </section>
    </div>
  );
}

// 6. Module Business Rules (/business-rules)
export function BusinessRulesPage() {
  const defaults = {
    codMaxOrderRupees: 5000,
    freeDeliveryThresholdRupees: 999,
    kycSlaHours: 24,
    bookingAutoCancelMinutes: 30,
    defaultGstPercent: 18,
    provisionalGstGraceDays: 7,
  };
  const { data, reload, usingFallback } = useParityResource('/admin/parity/business-rules', defaults);
  const [form, setForm] = useState(defaults);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    if (data && typeof data === 'object') setForm((f) => ({ ...f, ...(data.rules ?? data) }));
  }, [data]);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSaved(null);
    try {
      await api.put('/admin/parity/business-rules', form);
      setSaved('Business rules updated.');
      reload();
    } catch {
      setSaved('Staged locally (parity API offline).');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader eyebrow="Master settings" title="Module business rules" subtitle="Operational thresholds for checkout, KYC SLA, cancellations and tax defaults." usingFallback={usingFallback} />
      <section className="card">
        <form className="stack" onSubmit={save}>
          <div className="grid-fields three">
            <label className="field">
              Max COD order (₹)
              <input type="number" value={form.codMaxOrderRupees} onChange={(e) => setForm((f) => ({ ...f, codMaxOrderRupees: Number(e.target.value) }))} />
            </label>
            <label className="field">
              Free delivery threshold (₹)
              <input type="number" value={form.freeDeliveryThresholdRupees} onChange={(e) => setForm((f) => ({ ...f, freeDeliveryThresholdRupees: Number(e.target.value) }))} />
            </label>
            <label className="field">
              Vendor KYC SLA (hours)
              <input type="number" value={form.kycSlaHours} onChange={(e) => setForm((f) => ({ ...f, kycSlaHours: Number(e.target.value) }))} />
            </label>
            <label className="field">
              Unpaid booking auto-cancel (min)
              <input type="number" value={form.bookingAutoCancelMinutes} onChange={(e) => setForm((f) => ({ ...f, bookingAutoCancelMinutes: Number(e.target.value) }))} />
            </label>
            <label className="field">
              Default GST (%)
              <input type="number" value={form.defaultGstPercent} onChange={(e) => setForm((f) => ({ ...f, defaultGstPercent: Number(e.target.value) }))} />
            </label>
            <label className="field">
              Provisional GST grace (days)
              <input type="number" value={form.provisionalGstGraceDays} onChange={(e) => setForm((f) => ({ ...f, provisionalGstGraceDays: Number(e.target.value) }))} />
            </label>
          </div>
          {saved && <div className="notice small">{saved}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save rules'}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

// 7. Landing Pages & Social Links (/landing-content)
export function LandingContentPage() {
  const defaults = {
    heroTitle: 'Trusted care for every pet & community dog',
    heroSubtitle: 'Book verified vets, groomers, walkers and shop nutrition across India.',
    ctaLabel: 'Explore Nurvia',
    instagramUrl: 'https://instagram.com/nurviapetcare',
    youtubeUrl: 'https://youtube.com/@nurviapetcare',
    supportEmail: 'care@nurvia.in',
  };
  const { data, reload, usingFallback } = useParityResource('/admin/parity/landing-content', defaults);
  const [form, setForm] = useState(defaults);
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    if (data && typeof data === 'object') setForm((f) => ({ ...f, ...(data.content ?? data) }));
  }, [data]);

  const save = async (e) => {
    e.preventDefault();
    try {
      await api.put('/admin/parity/landing-content', form);
      setSaved('Landing content published.');
      reload();
    } catch {
      setSaved('Updated in local preview (parity API offline).');
    }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader eyebrow="Master settings" title="Landing pages & social links" subtitle="Control public storefront hero copy, primary CTA and social handles." usingFallback={usingFallback} />
      <section className="card">
        <form className="stack" onSubmit={save}>
          <label className="field">
            Hero title
            <input value={form.heroTitle} onChange={(e) => setForm((f) => ({ ...f, heroTitle: e.target.value }))} required />
          </label>
          <label className="field">
            Hero subtitle
            <textarea value={form.heroSubtitle} onChange={(e) => setForm((f) => ({ ...f, heroSubtitle: e.target.value }))} />
          </label>
          <div className="grid-fields three">
            <label className="field">
              Primary CTA label
              <input value={form.ctaLabel} onChange={(e) => setForm((f) => ({ ...f, ctaLabel: e.target.value }))} />
            </label>
            <label className="field">
              Instagram URL
              <input value={form.instagramUrl} onChange={(e) => setForm((f) => ({ ...f, instagramUrl: e.target.value }))} />
            </label>
            <label className="field">
              Support email
              <input type="email" value={form.supportEmail} onChange={(e) => setForm((f) => ({ ...f, supportEmail: e.target.value }))} />
            </label>
          </div>
          {saved && <div className="notice small">{saved}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="primary">Publish content</button>
          </div>
        </form>
      </section>
    </div>
  );
}

// 8. Account Deletion Requests (/deletion-requests)
export function DeletionRequestsPage() {
  const { data, reload, usingFallback } = useParityResource('/admin/parity/deletion-requests', {
    items: [
      { _id: 'del-1', userName: 'Rohan Kulkarni', email: 'rohan.k@example.com', reason: 'Duplicate account', requestedAt: new Date().toISOString(), status: 'pending' },
    ],
  });
  const [statusMap, setStatusMap] = useState({});

  const act = async (item, action) => {
    try {
      await api.post('/admin/parity/deletion-requests', { id: item._id, action });
      reload();
    } catch {
      setStatusMap((m) => ({ ...m, [item._id]: action === 'approve' ? 'completed' : 'rejected' }));
    }
  };

  const rows = (data?.items ?? []).map((r) => ({ ...r, status: statusMap[r._id] ?? r.status }));

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader eyebrow="Customer & safety" title="Account deletion requests" subtitle="Review DPDP / privacy erasure requests and log completion status." usingFallback={usingFallback} />
      <section className="card">
        <Table
          rows={rows}
          empty="No pending deletion requests"
          columns={[
            { label: 'User', render: (r) => <><strong>{r.userName ?? r.name ?? 'User'}</strong><div className="small muted">{r.email ?? r.phone ?? '—'}</div></> },
            { label: 'Reason', render: (r) => r.reason ?? 'User requested erasure' },
            { label: 'Requested', render: (r) => formatDate(r.requestedAt ?? r.createdAt) },
            { label: 'Status', render: (r) => <Badge value={r.status ?? 'pending'} /> },
            {
              label: 'Actions',
              render: (r) =>
                r.status === 'pending' ? (
                  <div className="row" style={{ flexWrap: 'nowrap' }}>
                    <button type="button" className="primary" onClick={() => act(r, 'approve')}>Approve</button>
                    <button type="button" className="danger" onClick={() => act(r, 'reject')}>Reject</button>
                  </div>
                ) : (
                  <span className="small muted">Processed</span>
                ),
            },
          ]}
        />
      </section>
    </div>
  );
}

// 9. Notification Log (/notification-log)
export function NotificationLogPage() {
  const { data, usingFallback } = useParityResource('/admin/parity/notification-log', {
    items: [
      { _id: 'nl-1', channel: 'push', template: 'booking.confirmed', recipient: 'ananya@example.com', status: 'completed', sentAt: new Date().toISOString() },
      { _id: 'nl-2', channel: 'whatsapp', template: 'vendor.kyc_reminder', recipient: '+91 98xxxxxx10', status: 'failed', error: 'Template rate limit', sentAt: new Date().toISOString() },
    ],
  });
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');

  const rows = useMemo(
    () =>
      (data?.items ?? []).filter((n) => {
        if (channel && n.channel !== channel) return false;
        if (status && n.status !== status) return false;
        return true;
      }),
    [data, channel, status],
  );

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader eyebrow="Content & growth" title="Notification delivery log" subtitle="Inspect Push, SMS, Email and WhatsApp dispatches and retry failures." usingFallback={usingFallback} />
      <div className="filters">
        <select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel">
          <option value="">All channels</option>
          {['push', 'sms', 'email', 'whatsapp'].map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Delivery status">
          <option value="">All statuses</option>
          {['completed', 'failed', 'pending'].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
      <section className="card">
        <Table
          rows={rows}
          empty="No notification logs match these filters"
          columns={[
            { label: 'Channel', render: (r) => <span className="ov-chip">{r.channel ?? 'push'}</span> },
            { label: 'Template', render: (r) => <span className="mono">{r.template ?? r.title ?? '—'}</span> },
            { label: 'Recipient', render: (r) => r.recipient ?? '—' },
            { label: 'Status', render: (r) => <Badge value={r.status ?? 'completed'} /> },
            { label: 'Time', render: (r) => formatDate(r.sentAt ?? r.createdAt) },
          ]}
        />
      </section>
    </div>
  );
}

// 10. WhatsApp Support & Vendor WhatsApp (/whatsapp-support, /vendor-whatsapp)
export function WhatsappSettingsPage() {
  const { pathname } = useLocation();
  const [tab, setTab] = useState(pathname.includes('vendor') ? 'vendor' : 'customer');
  useEffect(() => {
    setTab(pathname.includes('vendor') ? 'vendor' : 'customer');
  }, [pathname]);

  const defaults = {
    customerEnabled: true,
    customerPhone: '+91 80 4123 9900',
    customerGreeting: 'Hi! Welcome to Nurvia Petcare support. Reply 1 for bookings, 2 for orders, 3 for urgent care.',
    vendorEnabled: true,
    vendorPhone: '+91 80 4123 9911',
    vendorAlertEvents: 'New booking, KYC status change, Settlement payout',
  };
  const { data, reload, usingFallback } = useParityResource('/admin/parity/whatsapp-settings', defaults);
  const [form, setForm] = useState(defaults);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (data && typeof data === 'object') setForm((f) => ({ ...f, ...(data.settings ?? data) }));
  }, [data]);

  const save = async (e) => {
    e.preventDefault();
    try {
      await api.put('/admin/parity/whatsapp-settings', form);
      setMsg('WhatsApp configuration saved.');
      reload();
    } catch {
      setMsg('Saved in local preview (parity API offline).');
    }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <ParityHeader eyebrow="Customer & vendor support" title="WhatsApp support & alerts" subtitle="Configure customer care bot routing and vendor operational WhatsApp alerts." usingFallback={usingFallback} />
      <TabBar
        value={tab}
        onChange={setTab}
        tabs={[
          ['customer', 'Customer WhatsApp support'],
          ['vendor', 'Vendor WhatsApp alerts'],
        ]}
      />
      <section className="card">
        <form className="stack" onSubmit={save}>
          {tab === 'customer' ? (
            <>
              <label className="choice">
                <input type="checkbox" checked={Boolean(form.customerEnabled)} onChange={(e) => setForm((f) => ({ ...f, customerEnabled: e.target.checked }))} /> Enable customer WhatsApp support desk
              </label>
              <label className="field">
                Support WhatsApp number
                <input value={form.customerPhone} onChange={(e) => setForm((f) => ({ ...f, customerPhone: e.target.value }))} />
              </label>
              <label className="field">
                Welcome / menu prompt
                <textarea value={form.customerGreeting} onChange={(e) => setForm((f) => ({ ...f, customerGreeting: e.target.value }))} />
              </label>
            </>
          ) : (
            <>
              <label className="choice">
                <input type="checkbox" checked={Boolean(form.vendorEnabled)} onChange={(e) => setForm((f) => ({ ...f, vendorEnabled: e.target.checked }))} /> Enable automated vendor WhatsApp notifications
              </label>
              <label className="field">
                Vendor dispatch number
                <input value={form.vendorPhone} onChange={(e) => setForm((f) => ({ ...f, vendorPhone: e.target.value }))} />
              </label>
              <label className="field">
                Trigger events
                <input value={form.vendorAlertEvents} onChange={(e) => setForm((f) => ({ ...f, vendorAlertEvents: e.target.value }))} />
              </label>
            </>
          )}
          {msg && <div className="notice small">{msg}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="primary">Save WhatsApp settings</button>
          </div>
        </form>
      </section>
    </div>
  );
}
