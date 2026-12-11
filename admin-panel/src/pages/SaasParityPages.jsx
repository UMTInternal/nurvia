import { Building2, Calendar, Globe, Package, Plus, RefreshCw, ShoppingCart, Store, Truck, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Modal, SearchBox, Select, TabBar, field, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatDay, formatRupees, useApi } from '../ui.jsx';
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

// ───────────── 1. SaaS Command & Interactive Prototype (/saas-command) ─────────────
const SAMPLE_BUSINESSES = {
  coat_and_care: {
    id: 'coat_and_care',
    name: 'Coat & Care',
    tagline: 'Boutique Spa, Grooming & Pet Store',
    domain: 'coatandcare.nurvia.pet',
    accent: '#1f5c4a',
    branches: ['Indiranagar', 'Whitefield'],
    staffCount: 14,
    todayBookings: 18,
    posTodayPaise: 4285000,
    modules: {
      grooming: true,
      vet: false,
      boarding: true,
      walking: false,
      training: false,
      shop: true,
    },
  },
  paw_and_co: {
    id: 'paw_and_co',
    name: 'Paw & Co.',
    tagline: 'Multi-Specialty Vet Clinic, Daycare & Pharmacy',
    domain: 'pawandco.nurvia.pet',
    accent: '#23609f',
    branches: ['Indiranagar', 'Whitefield'],
    staffCount: 24,
    todayBookings: 31,
    posTodayPaise: 7840000,
    modules: {
      grooming: true,
      vet: true,
      boarding: true,
      walking: true,
      training: true,
      shop: true,
    },
  },
};

const SERVICE_MODULES = [
  ['grooming', 'Grooming & Spa'],
  ['vet', 'Vet & Clinic'],
  ['boarding', 'Boarding & Daycare'],
  ['walking', 'Dog Walking'],
  ['training', 'Obedience Training'],
  ['shop', 'Pet Store & POS'],
];

export function SaasCommandPage() {
  const [bizId, setBizId] = useState('coat_and_care');
  const [branch, setBranch] = useState('Indiranagar');
  const [viewTab, setViewTab] = useState('staff');
  const [visibilityMap, setVisibilityMap] = useState({
    coat_and_care: { ...SAMPLE_BUSINESSES.coat_and_care.modules },
    paw_and_co: { ...SAMPLE_BUSINESSES.paw_and_co.modules },
  });

  const tenants = useApi('/admin/tenants');
  const plans = useApi('/admin/plans');
  const activeBiz = SAMPLE_BUSINESSES[bizId];
  const modules = visibilityMap[bizId];

  const switchBusiness = (nextId) => {
    setBizId(nextId);
    setBranch(SAMPLE_BUSINESSES[nextId].branches[0]);
  };

  const toggleModule = (modKey) => {
    setVisibilityMap((prev) => ({
      ...prev,
      [bizId]: { ...prev[bizId], [modKey]: !prev[bizId][modKey] },
    }));
  };

  const enabledModules = SERVICE_MODULES.filter(([k]) => modules[k]);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>SaaS overview</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            Multi-tenant white-label control plane & interactive SaaS prototype switcher.
          </p>
        </div>
        <div className="row">
          <Link className="ov-btn" to="/tenants">Manage tenants</Link>
          <Link className="ov-btn" to="/plans">Plans & billing</Link>
          <Link className="ov-btn primary" to="/storefronts">Storefronts</Link>
        </div>
      </div>

      <section className="kpis">
        <KpiCard label="Active tenants" value={n(Array.isArray(tenants.data) ? tenants.data.length : 0)} sub="White-label workspaces" icon={Building2} />
        <KpiCard label="SaaS plans" value={n(Array.isArray(plans.data) ? plans.data.length : 0)} sub="Tiered entitlements" icon={Package} />
        <KpiCard label="Sample branch bookings" value={n(activeBiz.todayBookings)} sub={`${activeBiz.name} · ${branch}`} icon={Calendar} />
        <KpiCard label="Counter POS today" value={formatRupees(activeBiz.posTodayPaise)} sub={`${activeBiz.staffCount} active staff`} icon={ShoppingCart} />
      </section>

      <div className="card stack">
        <div className="card-head">
          <div>
            <span className="eyebrow">SaaS prototype</span>
            <h2 style={{ margin: '2px 0 0' }}>Live Tenant & Branch Switcher</h2>
          </div>
          <div className="row">
            <div className="segmented" role="group" aria-label="Sample business">
              <button aria-pressed={bizId === 'coat_and_care'} onClick={() => switchBusiness('coat_and_care')}>
                Coat & Care
              </button>
              <button aria-pressed={bizId === 'paw_and_co'} onClick={() => switchBusiness('paw_and_co')}>
                Paw & Co.
              </button>
            </div>
            <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch switcher">
              {activeBiz.branches.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>
        </div>

        <TabBar
          tabs={[
            ['staff', 'Staff workspace'],
            ['preview', 'Branded customer preview'],
            ['visibility', 'Service visibility'],
          ]}
          value={viewTab}
          onChange={setViewTab}
        />

        {viewTab === 'staff' && (
          <div className="grid-2">
            <div className="stack">
              <h3>{activeBiz.name} · {branch} Operations</h3>
              <dl className="kv">
                <dt>Storefront URL</dt><dd className="mono">{activeBiz.domain}</dd>
                <dt>Active branch</dt><dd>{branch}</dd>
                <dt>Visible modules</dt><dd>{enabledModules.map(([, l]) => l).join(', ') || 'None'}</dd>
                <dt>Staff on shift</dt><dd>{activeBiz.staffCount} team members</dd>
              </dl>
              <div className="row">
                <Link className="ov-btn" to="/store-pos">Open Store POS</Link>
                <Link className="ov-btn" to="/stock-batches">Batch & expiry</Link>
                <Link className="ov-btn" to="/crm">Customer CRM</Link>
              </div>
            </div>
            <div className="card" style={{ background: 'var(--surface-2)' }}>
              <h3>Today’s Branch Snapshot</h3>
              <ul className="pf-list">
                <li><span>Appointments scheduled</span><strong>{activeBiz.todayBookings}</strong></li>
                <li><span>POS counter receipts</span><strong>{formatRupees(activeBiz.posTodayPaise)}</strong></li>
                <li><span>Low-stock batch alerts</span><strong>3 SKUs</strong></li>
              </ul>
            </div>
          </div>
        )}

        {viewTab === 'preview' && (
          <div className="promo" style={{ '--promo-bg': activeBiz.accent, '--promo-fg': '#ffffff', '--promo-accent': '#ffd86b' }}>
            <div className="promo-text">
              <span className="promo-eyebrow">{activeBiz.domain} · {branch}</span>
              <div className="promo-title">{activeBiz.name}</div>
              <div className="promo-sub">{activeBiz.tagline}</div>
              <div className="row" style={{ marginTop: 8 }}>
                {enabledModules.length ? (
                  enabledModules.map(([k, l]) => (
                    <span key={k} className="promo-cta">{l}</span>
                  ))
                ) : (
                  <span className="small">No service modules enabled on storefront.</span>
                )}
              </div>
            </div>
          </div>
        )}

        {viewTab === 'visibility' && (
          <div className="stack">
            <p className="small muted" style={{ margin: 0 }}>
              Toggle which service & retail modules appear for <strong>{activeBiz.name}</strong> ({branch}):
            </p>
            <div className="grid-fields">
              {SERVICE_MODULES.map(([k, label]) => (
                <label key={k} className="choice">
                  <input type="checkbox" checked={Boolean(modules[k])} onChange={() => toggleModule(k)} />
                  <span><strong>{label}</strong> — Show on the branded storefront</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ───────────── 2. Pet-store Counter POS (/store-pos) ─────────────
export function StorePosPage() {
  const { data, error, reload, setParam } = useList('/admin/parity/store-pos');
  const [form, setForm] = useState({ customerName: '', itemName: '', qty: '1', unitPriceRupees: '850', paymentMethod: 'upi', branch: 'Indiranagar' });
  const [busy, setBusy] = useState(false);
  const [saleError, setSaleError] = useState(null);
  const f = field(form, setForm);

  const items = normalizeItems(data);

  const submitSale = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSaleError(null);
    try {
      const qty = Math.max(1, Number(form.qty || 1));
      const unitPaise = Math.round(Number(form.unitPriceRupees || 0) * 100);
      await api.post('/admin/parity/store-pos', {
        customerName: form.customerName.trim() || 'Walk-in customer',
        itemName: form.itemName.trim(),
        qty,
        unitPricePaise: unitPaise,
        totalPaise: qty * unitPaise,
        paymentMethod: form.paymentMethod,
        branch: form.branch,
      });
      setForm((prev) => ({ ...prev, customerName: '', itemName: '', qty: '1' }));
      reload();
    } catch (err) {
      setSaleError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Pet-store counter sale (POS)</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Quick counter billing, walk-in receipts, and branch POS ledger.</p>
        </div>
        <button onClick={reload}><RefreshCw size={15} /> Refresh</button>
      </div>

      <form className="card stack" onSubmit={submitSale}>
        <h2>New Counter Sale</h2>
        <div className="grid-fields three">
          <label className="field">Customer (or Walk-in)<input {...f('customerName')} placeholder="Walk-in customer" /></label>
          <label className="field">Product / SKU<input {...f('itemName')} required placeholder="e.g. Royal Canin Adult 3kg" /></label>
          <label className="field">Branch<input {...f('branch')} /></label>
          <label className="field">Qty<input type="number" min={1} {...f('qty')} required /></label>
          <label className="field">Unit price (INR)<input type="number" min={0} {...f('unitPriceRupees')} required /></label>
          <label className="field">Payment<select {...f('paymentMethod')}><option value="upi">UPI</option><option value="card">Card</option><option value="cash">Cash</option></select></label>
        </div>
        <ErrorNote error={saleError} />
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="small muted">
            Total: <strong>{formatRupees(Math.round(Number(form.qty || 1) * Number(form.unitPriceRupees || 0) * 100))}</strong>
          </span>
          <button type="submit" className="primary" disabled={busy}><ShoppingCart size={15} /> {busy ? 'Recording…' : 'Complete POS sale'}</button>
        </div>
      </form>

      <div className="filters">
        <SearchBox label="Receipt, item or customer" onSearch={(v) => setParam('q', v)} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No counter POS sales recorded yet"
          columns={[
            { label: 'Receipt', render: (s) => <span className="mono">{s.receiptNumber || s._id?.slice(-6)}</span> },
            { label: 'Item', render: (s) => <><strong>{s.itemName || 'Counter item'}</strong><div className="small muted">Qty {s.qty ?? 1} · {s.branch || 'Main'}</div></> },
            { label: 'Customer', render: (s) => s.customerName || 'Walk-in' },
            { label: 'Method', render: (s) => (s.paymentMethod || 'upi').toUpperCase() },
            { label: 'Total', num: true, render: (s) => formatRupees(s.totalPaise ?? 0) },
            { label: 'Time', render: (s) => formatDate(s.createdAt) },
          ]}
        />
      </div>
    </div>
  );
}

// ───────────── 3. Stock Batches & Expiry (/stock-batches) ─────────────
export function StockBatchesPage() {
  const { data, error, reload, params, setParam } = useList('/admin/parity/stock-batches');
  const [creating, setCreating] = useState(false);
  const items = normalizeItems(data);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Batch & expiry monitoring</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Track lot numbers, shelf-life dates, and near-expiry food/pharmacy stock.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Add batch</button>
      </div>
      <div className="filters">
        <SearchBox label="SKU, batch or product" onSearch={(v) => setParam('q', v)} />
        <Select label="State" value={params.status} onChange={(v) => setParam('status', v)} options={['healthy', 'expiring_soon', 'expired']} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No stock batches recorded"
          columns={[
            { label: 'Batch #', render: (b) => <span className="mono">{b.batchNumber || b.batchNo || '—'}</span> },
            { label: 'Product / SKU', render: (b) => <><strong>{b.productName || '—'}</strong><div className="small muted mono">{b.sku || '—'}</div></> },
            { label: 'Branch', render: (b) => b.branch || 'Main' },
            { label: 'Qty', num: true, render: (b) => n(b.qty ?? 0) },
            { label: 'Expiry date', render: (b) => formatDay(b.expiresAt || b.expiryDate) },
            { label: 'Status', render: (b) => <Badge value={b.status === 'expired' ? 'critical' : b.status === 'expiring_soon' ? 'warning' : 'active'} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {creating && <BatchModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function BatchModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ batchNumber: '', productName: '', sku: '', branch: 'Indiranagar', qty: '24', expiresAt: '', status: 'healthy' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/stock-batches', {
      batchNumber: form.batchNumber.trim(),
      productName: form.productName.trim(),
      sku: form.sku.trim(),
      branch: form.branch.trim(),
      qty: Number(form.qty || 0),
      expiresAt: form.expiresAt || new Date(Date.now() + 90 * 86400_000).toISOString().slice(0, 10),
      status: form.status,
    });
    onSaved();
  };
  return (
    <Modal title="Register stock batch" onClose={onClose} onSubmit={save} submitLabel="Save batch">
      <div className="grid-fields">
        <label className="field">Batch number<input {...f('batchNumber')} required className="mono" /></label>
        <label className="field">SKU<input {...f('sku')} required className="mono" /></label>
        <label className="field">Product name<input {...f('productName')} required /></label>
        <label className="field">Branch<input {...f('branch')} /></label>
        <label className="field">Quantity<input type="number" min={0} {...f('qty')} /></label>
        <label className="field">Expiry date<input type="date" {...f('expiresAt')} required /></label>
      </div>
      <label className="field">Status<select {...f('status')}><option value="healthy">Healthy</option><option value="expiring_soon">Expiring soon</option><option value="expired">Expired</option></select></label>
    </Modal>
  );
}

// ───────────── 4. Suppliers & Purchase Orders (/store-suppliers) ─────────────
export function StoreSuppliersPage() {
  const [tab, setTab] = useState('all');
  const { data, error, reload } = useList('/admin/parity/store-suppliers');
  const [creating, setCreating] = useState(false);

  const items = normalizeItems(data).filter((i) => tab === 'all' || (i.recordType || 'supplier') === tab);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Suppliers & purchase orders</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Manage wholesale pet nutrition/pharma suppliers and inbound purchase orders.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Add supplier / PO</button>
      </div>
      <TabBar tabs={[['all', 'All'], ['supplier', 'Suppliers'], ['po', 'Purchase orders']]} value={tab} onChange={setTab} />
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No suppliers or purchase orders yet"
          columns={[
            { label: 'Name / PO #', render: (s) => <><strong>{s.name || s.poNumber}</strong><div className="small muted">{s.recordType === 'po' ? 'Purchase order' : 'Supplier'}</div></> },
            { label: 'Contact / City', render: (s) => <>{s.contactName || '—'}<div className="small muted">{s.phone || s.city || '—'}</div></> },
            { label: 'Items / Category', render: (s) => s.category || s.itemsSummary || '—' },
            { label: 'PO Value', num: true, render: (s) => (s.totalPaise ? formatRupees(s.totalPaise) : '—') },
            { label: 'Status', render: (s) => <Badge value={s.status || 'active'} /> },
          ]}
        />
      </div>
      {creating && <SupplierModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function SupplierModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ recordType: 'supplier', name: '', poNumber: '', contactName: '', phone: '', category: '', amountRupees: '0', status: 'active' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/store-suppliers', {
      recordType: form.recordType,
      name: form.name.trim(),
      poNumber: form.poNumber.trim() || undefined,
      contactName: form.contactName.trim() || undefined,
      phone: form.phone.trim() || undefined,
      category: form.category.trim() || undefined,
      totalPaise: Number(form.amountRupees || 0) ? Math.round(Number(form.amountRupees) * 100) : undefined,
      status: form.status,
    });
    onSaved();
  };
  return (
    <Modal title="Add supplier or purchase order" onClose={onClose} onSubmit={save} submitLabel="Save">
      <div className="grid-fields">
        <label className="field">Type<select {...f('recordType')}><option value="supplier">Supplier</option><option value="po">Purchase order</option></select></label>
        <label className="field">Supplier / Title<input {...f('name')} required /></label>
        <label className="field">PO Number (if PO)<input {...f('poNumber')} className="mono" /></label>
        <label className="field">Contact person<input {...f('contactName')} /></label>
        <label className="field">Phone<input {...f('phone')} /></label>
        <label className="field">Category / Items<input {...f('category')} /></label>
        <label className="field">PO Value (INR)<input type="number" min={0} {...f('amountRupees')} /></label>
        <label className="field">Status<select {...f('status')}><option value="active">Active</option><option value="pending">Pending</option><option value="completed">Received</option></select></label>
      </div>
    </Modal>
  );
}

// ───────────── 5. White-label Storefronts (/storefronts) ─────────────
export function StorefrontsPage() {
  const { data, error, reload } = useList('/admin/parity/storefronts');
  const tenants = useApi('/admin/tenants');
  const [creating, setCreating] = useState(false);

  const parityStorefronts = normalizeItems(data);
  const tenantStorefronts = (Array.isArray(tenants.data) ? tenants.data : []).map((t) => ({
    _id: t._id,
    name: t.branding?.appName || t.name,
    domain: t.domains?.[0] || `${t.slug}.nurvia.pet`,
    tagline: t.storefront?.tagline || 'White-label Nurvia storefront',
    primaryColor: t.branding?.primaryColor || t.theme?.primaryColor || '#1f5c4a',
    status: t.status,
    source: 'tenant',
  }));
  const allStorefronts = [...parityStorefronts, ...tenantStorefronts];

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>White-label storefronts</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Branded web & mobile storefronts configured for SaaS tenants.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Globe size={16} /> New storefront</button>
      </div>
      <ErrorNote error={error} />
      {allStorefronts.length === 0 ? (
        <div className="card"><div className="empty">No storefronts configured yet.</div></div>
      ) : (
        <div className="banner-grid">
          {allStorefronts.map((s) => (
            <div key={s._id} className="card stack">
              <div className="promo" style={{ '--promo-bg': s.primaryColor || '#1f5c4a', '--promo-fg': '#ffffff', '--promo-accent': '#ffd86b', minHeight: 110 }}>
                <div className="promo-text">
                  <span className="promo-eyebrow">{s.domain || 'custom-domain'}</span>
                  <div className="promo-title">{s.name}</div>
                  <div className="promo-sub">{s.tagline || 'Pet care & retail storefront'}</div>
                </div>
              </div>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <Badge value={s.status || 'active'} />
                <span className="small muted"><Store size={13} style={{ verticalAlign: 'middle' }} /> {s.source === 'tenant' ? 'Tenant linked' : 'Custom storefront'}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      {creating && <StorefrontModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function StorefrontModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', domain: '', tagline: '', primaryColor: '#1f5c4a', status: 'active' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/storefronts', {
      name: form.name.trim(),
      domain: form.domain.trim(),
      tagline: form.tagline.trim() || undefined,
      primaryColor: form.primaryColor,
      status: form.status,
    });
    onSaved();
  };
  return (
    <Modal title="Configure white-label storefront" onClose={onClose} onSubmit={save} submitLabel="Save storefront">
      <div className="grid-fields">
        <label className="field">Brand / Storefront name<input {...f('name')} required /></label>
        <label className="field">Domain<input {...f('domain')} required placeholder="brand.nurvia.pet" className="mono" /></label>
        <label className="field">Brand primary color<input type="color" className="swatch" {...f('primaryColor')} /></label>
        <label className="field">Status<select {...f('status')}><option value="active">Active</option><option value="draft">Draft</option><option value="suspended">Suspended</option></select></label>
      </div>
      <label className="field">Tagline<input {...f('tagline')} placeholder="Trusted veterinary & grooming studio" /></label>
    </Modal>
  );
}

// ───────────── 6. Customer CRM & Pets (/crm) ─────────────
export function CustomerCrmPage() {
  const [filters, setFilter] = useFilters();
  const crm = useList('/admin/parity/crm', filters);
  const users = useApi('/admin/users', { role: 'pet_parent', q: filters.q, limit: 25 });

  const crmItems = normalizeItems(crm.data);
  const fallbackUsers = (users.data?.items ?? []).map((u) => ({
    _id: u._id,
    name: u.name,
    phone: u.phone || u.email,
    city: u.city,
    petCount: u.petCount ?? 0,
    visits: (u.bookingCount ?? 0) + (u.orderCount ?? 0),
    segment: (u.bookingCount ?? 0) >= 3 ? 'vip' : 'regular',
    lastVisitAt: u.lastLoginAt || u.updatedAt,
    isUserLink: true,
  }));
  const rows = crmItems.length ? crmItems : fallbackUsers;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Customer CRM & pets</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Tenant client directory, pet profiles, repeat visit cadence, and retention tags.</p>
        </div>
        <button onClick={() => { crm.reload(); users.reload(); }}><RefreshCw size={15} /> Refresh</button>
      </div>

      <div className="filters">
        <SearchBox label="Search client, phone or pet" defaultValue={filters.q} onSearch={(v) => { setFilter('q', v); crm.setParam('q', v); }} />
        <Select label="Segment" value={filters.segment} onChange={(v) => { setFilter('segment', v); crm.setParam('segment', v); }} options={['vip', 'repeat', 'new', 'at_risk']} />
      </div>

      <ErrorNote error={crm.error && !rows.length ? crm.error : null} />
      <div className="card">
        <Table
          rows={rows}
          empty="No CRM contacts found"
          columns={[
            {
              label: 'Customer',
              render: (c) => c.isUserLink
                ? <><Link to={`/customers/${c._id}`}><strong>{c.name || 'Customer'}</strong></Link><div className="small muted">{c.phone || '—'}</div></>
                : <><strong>{c.name || 'Customer'}</strong><div className="small muted">{c.phone || c.email || '—'}</div></>,
            },
            { label: 'City / Branch', render: (c) => c.city || c.branch || '—' },
            { label: 'Pets', num: true, render: (c) => c.petCount ?? c.pets?.length ?? 1 },
            { label: 'Visits / Orders', num: true, render: (c) => n(c.visits ?? c.visitCount ?? 0) },
            { label: 'Segment', render: (c) => <Badge value={c.segment === 'vip' ? 'approved' : c.segment === 'at_risk' ? 'warning' : 'active'} /> },
            { label: 'Last activity', render: (c) => formatDate(c.lastVisitAt || c.createdAt) },
          ]}
        />
      </div>
    </div>
  );
}
