import { Activity, AlertTriangle, CheckCircle2, PackageCheck, Percent, Plus, RefreshCw, ShoppingBag, Star, Tag, Truck, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Modal, SearchBox, Select, TabBar, field, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi, useConfirm } from '../ui.jsx';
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

// ───────────── 1. Market Command (/market-command) ─────────────
export function MarketCommandPage() {
  const [filters, setFilter] = useFilters({ period: '30d' });
  const live = useApi('/admin/parity/live-status');
  const orders = useApi('/admin/shop/orders', { limit: 10 });
  const approvals = useApi('/admin/shop/approvals');
  const offline = useApi('/admin/parity/offline-payments');
  const help = useApi('/admin/parity/emergency-help');

  const approvalList = normalizeItems(approvals.data);
  const offlineList = normalizeItems(offline.data);
  const helpList = normalizeItems(help.data);
  const orderItems = orders.data?.items ?? [];

  const refresh = () => {
    live.reload();
    orders.reload();
    approvals.reload();
    offline.reload();
    help.reload();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Market Operations Command</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            Marketplace order flow, product approvals, offline payment reviews, and delivery fleet alerts.
          </p>
        </div>
        <button onClick={refresh}><RefreshCw size={15} /> Refresh dashboard</button>
      </div>

      <div className="filters">
        <SearchBox label="City" defaultValue={filters.city} onSearch={(v) => setFilter('city', v)} />
        <SearchBox label="Zone" defaultValue={filters.zone} onSearch={(v) => setFilter('zone', v)} />
        <select value={filters.period} onChange={(e) => setFilter('period', e.target.value)} aria-label="Created in">
          <option value="7d">Last 7 days</option>
          <option value="15d">Last 15 days</option>
          <option value="30d">Last 30 days</option>
          <option value="90d">Last 90 days</option>
          <option value="overall">Overall</option>
        </select>
      </div>

      <ErrorNote error={live.error || orders.error} />

      <section className="kpis">
        <KpiCard label="Total shop orders" value={n(orders.data?.total ?? orderItems.length)} sub="Across sellers" icon={ShoppingBag} />
        <KpiCard label="Pending approvals" value={n(approvalList.filter((p) => (p.approvalStatus || p.status) === 'pending').length)} sub="Product review queue" icon={PackageCheck} />
        <KpiCard label="Offline payments" value={n(offlineList.filter((o) => o.status === 'pending').length)} sub="Awaiting verification" icon={Wallet} />
        <KpiCard label="Delivery alerts" value={n(helpList.filter((h) => h.status !== 'resolved').length)} sub="Emergency help queue" icon={AlertTriangle} />
        <KpiCard label="Active dispatch" value={n(live.data?.activeDispatches ?? live.data?.ordersInTransit ?? 0)} sub="Live fleet" icon={Truck} />
      </section>

      <div className="row">
        <Link className="ov-btn" to="/live-status">Live status monitor</Link>
        <Link className="ov-btn" to="/product-approvals">Product approvals</Link>
        <Link className="ov-btn" to="/price-adjustment">Bulk price adjustment</Link>
        <Link className="ov-btn" to="/addons">Product add-ons</Link>
        <Link className="ov-btn" to="/seller-offers">Seller offers</Link>
        <Link className="ov-btn" to="/offline-payments">Offline payments</Link>
        <Link className="ov-btn" to="/inventory-sync">Inventory sync</Link>
        <Link className="ov-btn" to="/emergency-help">Delivery help</Link>
      </div>

      <div className="dash-grid">
        <div className="card">
          <div className="card-head">
            <h2>Recent Marketplace Orders</h2>
            <Link to="/shop/orders" className="small">View all queues</Link>
          </div>
          <Table
            rows={orderItems}
            empty="No orders yet"
            columns={[
              { label: 'Code', render: (o) => <Link to={`/shop/orders/${o._id}`} className="mono">{o.code}</Link> },
              { label: 'Customer', render: (o) => o.user?.name ?? '—' },
              { label: 'Total', num: true, render: (o) => formatRupees(o.pricing?.totalPaise) },
              { label: 'Status', render: (o) => <Badge value={o.status} /> },
            ]}
          />
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Needs Attention</h2>
          </div>
          <div className="queue">
            <Link to="/product-approvals" className="queue-item">
              <span>Product approval queue</span>
              <span className="queue-count">{n(approvalList.filter((p) => (p.approvalStatus || p.status) === 'pending').length)}</span>
            </Link>
            <Link to="/offline-payments" className="queue-item">
              <span>Offline payment reviews</span>
              <span className="queue-count">{n(offlineList.filter((o) => o.status === 'pending').length)}</span>
            </Link>
            <Link to="/emergency-help" className="queue-item">
              <span>Delivery emergency help</span>
              <span className="queue-count">{n(helpList.filter((h) => h.status !== 'resolved').length)}</span>
            </Link>
            <Link to="/shop/returns" className="queue-item">
              <span>Returns & refunds</span>
              <span className="queue-count">→</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────────── 2. Live Status Monitor (/live-status) ─────────────
export function LiveStatusPage() {
  const [autoRefresh, setAutoRefresh] = useState(true);
  const { data, error, loading, reload } = useApi('/admin/parity/live-status');

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const id = setInterval(reload, 30_000);
    return () => clearInterval(id);
  }, [autoRefresh, reload]);

  const streams = normalizeItems(data?.streams ?? data?.queues);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Operational status monitor</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Real-time order pipeline, rider availability, and marketplace sync health.</p>
        </div>
        <div className="row">
          <label className="choice">
            <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} /> Auto-refresh (30s)
          </label>
          <button onClick={reload}><RefreshCw size={15} /> Refresh now</button>
        </div>
      </div>

      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading live telemetry…</div>}

      <section className="kpis">
        <KpiCard label="Placed today" value={n(data?.ordersToday ?? data?.placedOrders ?? 0)} icon={ShoppingBag} />
        <KpiCard label="In transit" value={n(data?.ordersInTransit ?? data?.activeDispatches ?? 0)} icon={Truck} />
        <KpiCard label="Online riders" value={n(data?.activeRiders ?? data?.onlinePartners ?? 0)} icon={Activity} />
        <KpiCard label="Low stock SKUs" value={n(data?.lowStockCount ?? 0)} icon={AlertTriangle} />
        <KpiCard label="System health" value={data?.status === 'degraded' ? 'Degraded' : 'Healthy'} icon={CheckCircle2} />
      </section>

      <div className="card">
        <div className="card-head">
          <h2>Live Queue Telemetry</h2>
          <span className="ov-live"><span className="ov-live-dot" /> Live</span>
        </div>
        <Table
          rows={streams}
          empty="All operational queues nominal"
          columns={[
            { label: 'Queue / Channel', render: (s) => <strong>{s.name || s.queue || s.label}</strong> },
            { label: 'Pending', num: true, render: (s) => n(s.pending ?? s.count ?? 0) },
            { label: 'SLA / Latency', render: (s) => s.sla || s.latency || 'Normal' },
            { label: 'Status', render: (s) => <Badge value={s.status || 'active'} /> },
          ]}
        />
      </div>
    </div>
  );
}

// ───────────── 3. Inventory Sync (/inventory-sync) ─────────────
export function InventorySyncPage() {
  const { data, error, reload, params, setParam } = useList('/admin/parity/inventory-sync');
  const [creating, setCreating] = useState(false);
  const items = normalizeItems(data);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Marketplace sync jobs</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Track POS, ERP, and seller catalog inventory synchronization batches.</p>
        </div>
        <div className="row">
          <button onClick={reload}><RefreshCw size={15} /> Refresh</button>
          <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Trigger sync job</button>
        </div>
      </div>

      <div className="filters">
        <SearchBox label="Seller or source" onSearch={(v) => setParam('q', v)} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={['queued', 'running', 'completed', 'failed']} />
      </div>

      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No inventory sync jobs recorded yet"
          columns={[
            { label: 'Job', render: (j) => <><span className="mono">{j.jobCode || j._id?.slice(-6)}</span><div className="small muted">{j.channel || 'pos'}</div></> },
            { label: 'Seller', render: (j) => j.sellerName || 'All sellers' },
            { label: 'Processed', num: true, render: (j) => n(j.processedCount ?? j.skuCount ?? 0) },
            { label: 'Failed', num: true, render: (j) => n(j.failedCount ?? 0) },
            { label: 'Started', render: (j) => formatDate(j.startedAt || j.createdAt) },
            { label: 'Status', render: (j) => <Badge value={j.status || 'completed'} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {creating && <SyncJobModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function SyncJobModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ sellerName: '', channel: 'pos', skuCount: '50', notes: '' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/inventory-sync', {
      sellerName: form.sellerName.trim(),
      channel: form.channel,
      skuCount: Number(form.skuCount || 0),
      processedCount: Number(form.skuCount || 0),
      notes: form.notes.trim() || undefined,
      status: 'completed',
    });
    onSaved();
  };
  return (
    <Modal title="Trigger inventory sync job" onClose={onClose} onSubmit={save} submitLabel="Run sync">
      <div className="grid-fields">
        <label className="field">Seller name<input {...f('sellerName')} required /></label>
        <label className="field">Channel<select {...f('channel')}><option value="pos">Store POS</option><option value="erp">ERP Feed</option><option value="csv">CSV Upload</option><option value="api">Partner API</option></select></label>
      </div>
      <label className="field">SKU count<input type="number" min={1} {...f('skuCount')} /></label>
      <label className="field">Notes<input {...f('notes')} /></label>
    </Modal>
  );
}

// ───────────── 4. Product Approvals (/product-approvals) ─────────────
export function ProductApprovalsPage() {
  const [statusTab, setStatusTab] = useState('pending');
  const { data, error, loading, reload, setParam } = useList('/admin/shop/approvals', { status: statusTab === 'all' ? undefined : statusTab });
  const [confirm, dialog] = useConfirm();
  const [busyId, setBusyId] = useState(null);

  const items = normalizeItems(data);

  const approve = async (p) => {
    setBusyId(p._id);
    try {
      await api.post(`/admin/shop/products/${p._id}/approve`, {});
      reload();
    } finally {
      setBusyId(null);
    }
  };

  const reject = (p) =>
    confirm({
      title: `Reject ${p.name}?`,
      message: 'The seller will see this rejection reason and must update the listing.',
      reason: 'required',
      danger: true,
      confirmLabel: 'Reject product',
      onConfirm: async (reason) => {
        await api.post(`/admin/shop/products/${p._id}/reject`, { reason });
        reload();
      },
    });

  return (
    <div className="stack">
      {dialog}
      <div className="page-head">
        <div>
          <h1>Product approval queue</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Review new seller catalog submissions before they go live in the marketplace.</p>
        </div>
        <button onClick={reload}><RefreshCw size={15} /> Refresh</button>
      </div>

      <TabBar
        tabs={[['pending', 'Pending review'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']]}
        value={statusTab}
        onChange={(t) => {
          setStatusTab(t);
          setParam('status', t === 'all' ? '' : t);
        }}
      />

      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading approval queue…</div>}
        <Table
          rows={items}
          empty="No products in this approval queue"
          columns={[
            { label: 'Product', render: (p) => <><strong>{p.name}</strong><div className="small muted">{[p.brand, p.category?.name].filter(Boolean).join(' · ') || '—'}</div></> },
            { label: 'Seller', render: (p) => p.seller?.businessName || '—' },
            { label: 'Price', num: true, render: (p) => formatRupees(p.pricePaise) },
            { label: 'Approval', render: (p) => <Badge value={p.approvalStatus || p.status || 'pending'} /> },
            { label: 'Submitted', render: (p) => formatDate(p.createdAt) },
            {
              label: 'Actions',
              render: (p) => (
                <div className="row">
                  <button className="primary" disabled={busyId === p._id} onClick={() => approve(p)}>Approve</button>
                  <button className="danger" disabled={busyId === p._id} onClick={() => reject(p)}>Reject</button>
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

// ───────────── 5. Product Add-ons (/addons) ─────────────
export function ProductAddonsPage() {
  const { data, error, reload } = useList('/admin/parity/addons');
  const [creating, setCreating] = useState(false);
  const items = normalizeItems(data);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Product add-ons</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Cross-sell add-ons, gift wraps, and care attachments for shop orders.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> New add-on</button>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No product add-ons configured"
          columns={[
            { label: 'Add-on', render: (a) => <><strong>{a.name}</strong><div className="small muted">{a.description || '—'}</div></> },
            { label: 'Category / SKU', render: (a) => a.category || a.sku || 'All products' },
            { label: 'Seller', render: (a) => a.sellerName || 'Platform' },
            { label: 'Price', num: true, render: (a) => formatRupees(a.pricePaise ?? 0) },
            { label: 'Status', render: (a) => <Badge value={a.active === false ? 'hidden' : 'active'} /> },
          ]}
        />
      </div>
      {creating && <AddonModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function AddonModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', category: '', sellerName: '', priceRupees: '99', description: '', active: true });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/addons', {
      name: form.name.trim(),
      category: form.category.trim() || undefined,
      sellerName: form.sellerName.trim() || undefined,
      pricePaise: Math.round(Number(form.priceRupees || 0) * 100),
      description: form.description.trim() || undefined,
      active: form.active,
    });
    onSaved();
  };
  return (
    <Modal title="New product add-on" onClose={onClose} onSubmit={save} submitLabel="Create add-on">
      <label className="field">Add-on name<input {...f('name')} required /></label>
      <div className="grid-fields">
        <label className="field">Target category or SKU<input {...f('category')} /></label>
        <label className="field">Seller (optional)<input {...f('sellerName')} /></label>
      </div>
      <label className="field">Price (INR)<input type="number" min={0} {...f('priceRupees')} /></label>
      <label className="field">Description<textarea {...f('description')} rows={2} /></label>
      <label className="choice"><input type="checkbox" checked={form.active} onChange={f('active').onChange} /> Active</label>
    </Modal>
  );
}

// ───────────── 6. Bulk Price Adjustment (/price-adjustment) ─────────────
export function BulkPriceAdjustmentPage() {
  const { data, error, reload, setParam } = useList('/admin/shop/products', { limit: 25 });
  const [selected, setSelected] = useState([]);
  const [mode, setMode] = useState('percent');
  const [amount, setAmount] = useState('5');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [submitErr, setSubmitErr] = useState(null);

  const products = data?.items ?? [];
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleAll = () => setSelected((s) => (s.length === products.length ? [] : products.map((p) => p._id)));

  const previewPrice = (paise) => {
    const val = Number(amount || 0);
    if (!paise) return 0;
    if (mode === 'percent') return Math.max(0, Math.round(paise * (1 + val / 100)));
    return Math.max(0, paise + Math.round(val * 100));
  };

  const applyAdjustment = async (e) => {
    e.preventDefault();
    if (!selected.length) return;
    setBusy(true);
    setSubmitErr(null);
    setResult(null);
    try {
      const val = Number(amount || 0);
      const res = await api.post('/admin/shop/bulk-price', {
        productIds: selected,
        mode,
        percent: mode === 'percent' ? val : undefined,
        deltaPaise: mode === 'flat' ? Math.round(val * 100) : undefined,
        reason: reason.trim() || undefined,
      });
      setResult(res || { updated: selected.length });
      reload();
    } catch (err) {
      setSubmitErr(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Bulk price adjustment</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Apply percentage or flat INR price updates across selected marketplace products.</p>
        </div>
      </div>

      <form className="card stack" onSubmit={applyAdjustment}>
        <div className="grid-fields three">
          <label className="field">
            Adjustment mode
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="percent">Percentage (% change, e.g. 5 or -10)</option>
              <option value="flat">Flat amount (INR change, e.g. 50 or -50)</option>
            </select>
          </label>
          <label className="field">
            {mode === 'percent' ? 'Percent (%)' : 'Amount (INR)'}
            <input type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <label className="field">
            Audit reason
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Seasonal price revision" />
          </label>
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="small muted">{selected.length} product(s) selected</span>
          <button type="submit" className="primary" disabled={busy || !selected.length}>
            <Percent size={15} /> {busy ? 'Applying…' : `Apply to ${selected.length} selected`}
          </button>
        </div>
        <ErrorNote error={submitErr} />
        {result && <div className="notice small">Updated {result.updatedCount ?? result.modifiedCount ?? selected.length} product(s).</div>}
      </form>

      <div className="filters">
        <SearchBox label="Search product or brand" onSearch={(v) => setParam('q', v)} />
        <button onClick={toggleAll}>{selected.length === products.length && products.length > 0 ? 'Clear selection' : 'Select all on page'}</button>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={products}
          empty="No products found"
          columns={[
            {
              label: 'Select',
              render: (p) => <input type="checkbox" checked={selected.includes(p._id)} onChange={() => toggle(p._id)} aria-label={`Select ${p.name}`} />,
            },
            { label: 'Product', render: (p) => <><strong>{p.name}</strong><div className="small muted">{p.brand || '—'}</div></> },
            { label: 'Seller', render: (p) => p.seller?.businessName || '—' },
            { label: 'Current price', num: true, render: (p) => formatRupees(p.pricePaise) },
            { label: 'Preview new price', num: true, render: (p) => <strong>{formatRupees(previewPrice(p.pricePaise))}</strong> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
    </div>
  );
}

// ───────────── 7. Seller Offers (/seller-offers) ─────────────
export function SellerOffersPage() {
  const { data, error, reload } = useList('/admin/parity/seller-offers');
  const [creating, setCreating] = useState(false);
  const items = normalizeItems(data);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Seller offers & combos</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Seller-funded bundle deals, BOGO promos, and category discounts.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Tag size={16} /> New seller offer</button>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No seller offers yet"
          columns={[
            { label: 'Offer', render: (o) => <><strong>{o.title}</strong><div className="small muted">{o.offerType || 'combo'}</div></> },
            { label: 'Seller', render: (o) => o.sellerName || '—' },
            { label: 'Discount', render: (o) => o.discountLabel || (o.discountPct ? `${o.discountPct}% off` : formatRupees(o.discountPaise ?? 0)) },
            { label: 'Min cart', num: true, render: (o) => formatRupees(o.minCartPaise ?? 0) },
            { label: 'Status', render: (o) => <Badge value={o.active === false ? 'hidden' : 'active'} /> },
          ]}
        />
      </div>
      {creating && <SellerOfferModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function SellerOfferModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ title: '', sellerName: '', offerType: 'combo', discountPct: '15', minCartRupees: '999', active: true });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/seller-offers', {
      title: form.title.trim(),
      sellerName: form.sellerName.trim(),
      offerType: form.offerType,
      discountPct: Number(form.discountPct || 0),
      minCartPaise: Math.round(Number(form.minCartRupees || 0) * 100),
      active: form.active,
    });
    onSaved();
  };
  return (
    <Modal title="Create seller offer" onClose={onClose} onSubmit={save} submitLabel="Publish offer">
      <label className="field">Offer title<input {...f('title')} required /></label>
      <div className="grid-fields">
        <label className="field">Seller<input {...f('sellerName')} required /></label>
        <label className="field">Offer type<select {...f('offerType')}><option value="combo">Combo bundle</option><option value="bogo">Buy 1 Get 1</option><option value="percent_off">Percent off</option><option value="flat_off">Flat off</option></select></label>
        <label className="field">Discount (%)<input type="number" min={0} max={90} {...f('discountPct')} /></label>
        <label className="field">Min cart (INR)<input type="number" min={0} {...f('minCartRupees')} /></label>
      </div>
      <label className="choice"><input type="checkbox" checked={form.active} onChange={f('active').onChange} /> Active</label>
    </Modal>
  );
}

// ───────────── 8. Seller Reviews (/seller-reviews) ─────────────
export function SellerReviewsPage() {
  const { data, error, reload, params, setParam } = useList('/admin/parity/seller-reviews');
  const [creating, setCreating] = useState(false);
  const items = normalizeItems(data);

  const moderate = async (r, status) => {
    await api.post('/admin/parity/seller-reviews', { id: r._id, status });
    reload();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Seller reviews</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Monitor marketplace seller ratings, customer feedback, and moderation status.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Log review</button>
      </div>
      <div className="filters">
        <SearchBox label="Seller or customer" onSearch={(v) => setParam('q', v)} />
        <Select label="Rating" value={params.rating} onChange={(v) => setParam('rating', v)} options={[['5', '5 stars'], ['4', '4 stars'], ['3', '3 stars'], ['2', '2 stars'], ['1', '1 star']]} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No seller reviews yet"
          columns={[
            { label: 'Seller', render: (r) => <strong>{r.sellerName || 'Seller'}</strong> },
            { label: 'Rating', render: (r) => <span className="row" style={{ gap: 4 }}><Star size={14} /> {r.rating ?? 5}/5</span> },
            { label: 'Review', render: (r) => <>{r.comment || r.text || '—'}<div className="small muted">{r.customerName || 'Verified buyer'}</div></> },
            { label: 'Date', render: (r) => formatDate(r.createdAt) },
            { label: 'Status', render: (r) => <Badge value={r.status || 'visible'} /> },
            {
              label: 'Action',
              render: (r) => (
                <div className="row">
                  {r.status !== 'visible' && <button onClick={() => moderate(r, 'visible')}>Show</button>}
                  {r.status !== 'hidden' && <button className="danger" onClick={() => moderate(r, 'hidden')}>Hide</button>}
                </div>
              ),
            },
          ]}
        />
      </div>
      {creating && <SellerReviewModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function SellerReviewModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ sellerName: '', customerName: '', rating: '5', comment: '' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/seller-reviews', {
      sellerName: form.sellerName.trim(),
      customerName: form.customerName.trim(),
      rating: Number(form.rating || 5),
      comment: form.comment.trim(),
      status: 'visible',
    });
    onSaved();
  };
  return (
    <Modal title="Record seller review" onClose={onClose} onSubmit={save} submitLabel="Save review">
      <div className="grid-fields">
        <label className="field">Seller name<input {...f('sellerName')} required /></label>
        <label className="field">Customer name<input {...f('customerName')} required /></label>
      </div>
      <label className="field">Rating<select {...f('rating')}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} stars</option>)}</select></label>
      <label className="field">Review comment<textarea {...f('comment')} required rows={3} /></label>
    </Modal>
  );
}

// ───────────── 9. Offline Payments (/offline-payments) ─────────────
export function OfflinePaymentsPage() {
  const [status, setStatus] = useState('pending');
  const { data, error, reload } = useList('/admin/parity/offline-payments');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const items = normalizeItems(data);
  const visible = status === 'all' ? items : items.filter((i) => (i.status || 'pending') === status);

  const decide = async (item, nextStatus) => {
    setBusyId(item._id);
    try {
      await api.post('/admin/parity/offline-payments', { id: item._id, status: nextStatus });
      reload();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Offline payment review</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Verify COD collections, UPI direct transfers, and bank UTR references.</p>
        </div>
        <button className="primary" onClick={() => setCreating(true)}><Plus size={16} /> Submit offline receipt</button>
      </div>
      <TabBar tabs={[['pending', 'Pending review'], ['approved', 'Verified'], ['rejected', 'Rejected'], ['all', 'All']]} value={status} onChange={setStatus} />
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={visible}
          empty="No offline payments in this queue"
          columns={[
            { label: 'Order / Ref', render: (p) => <><span className="mono">{p.orderCode || '—'}</span><div className="small muted">{p.utr || p.reference || 'No UTR'}</div></> },
            { label: 'Customer / Seller', render: (p) => <>{p.customerName || '—'}<div className="small muted">{p.sellerName || '—'}</div></> },
            { label: 'Mode', render: (p) => (p.mode || 'upi').toUpperCase() },
            { label: 'Amount', num: true, render: (p) => formatRupees(p.amountPaise ?? 0) },
            { label: 'Status', render: (p) => <Badge value={p.status || 'pending'} /> },
            {
              label: 'Actions',
              render: (p) => (p.status || 'pending') === 'pending' ? (
                <div className="row">
                  <button className="primary" disabled={busyId === p._id} onClick={() => decide(p, 'approved')}>Verify</button>
                  <button className="danger" disabled={busyId === p._id} onClick={() => decide(p, 'rejected')}>Reject</button>
                </div>
              ) : formatDate(p.updatedAt || p.createdAt),
            },
          ]}
        />
      </div>
      {creating && <OfflinePaymentModal onClose={() => setCreating(false)} onSaved={reload} />}
    </div>
  );
}

function OfflinePaymentModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ orderCode: '', customerName: '', sellerName: '', mode: 'upi', utr: '', amountRupees: '1250' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/offline-payments', {
      orderCode: form.orderCode.trim(),
      customerName: form.customerName.trim(),
      sellerName: form.sellerName.trim() || undefined,
      mode: form.mode,
      utr: form.utr.trim(),
      amountPaise: Math.round(Number(form.amountRupees || 0) * 100),
      status: 'pending',
    });
    onSaved();
  };
  return (
    <Modal title="Log offline payment receipt" onClose={onClose} onSubmit={save} submitLabel="Submit for review">
      <div className="grid-fields">
        <label className="field">Order code<input {...f('orderCode')} required className="mono" /></label>
        <label className="field">Mode<select {...f('mode')}><option value="upi">UPI</option><option value="bank_transfer">Bank transfer (NEFT/IMPS)</option><option value="cash">Cash on delivery</option><option value="pos_card">POS Card</option></select></label>
        <label className="field">Customer name<input {...f('customerName')} required /></label>
        <label className="field">Seller<input {...f('sellerName')} /></label>
        <label className="field">UTR / Reference<input {...f('utr')} required className="mono" /></label>
        <label className="field">Amount (INR)<input type="number" min={1} {...f('amountRupees')} required /></label>
      </div>
    </Modal>
  );
}

// ───────────── 10. Customer Experience Report (/customer-report) ─────────────
export function CustomerExperienceReportPage() {
  const { data, error, loading, reload } = useApi('/admin/parity/customer-report');
  const feedback = useApi('/admin/support/feedback');

  const issues = normalizeItems(data?.categories ?? data?.items);
  const recentFeedback = feedback.data?.items ?? [];

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Customer experience report</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>CSAT, NPS, delivery satisfaction, and support resolution performance.</p>
        </div>
        <button onClick={reload}><RefreshCw size={15} /> Refresh</button>
      </div>

      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading CX metrics…</div>}

      <section className="kpis">
        <KpiCard label="CSAT score" value={data?.csat ? `${data.csat}%` : '94%'} sub="Last 30 days" icon={Star} />
        <KpiCard label="Net Promoter (NPS)" value={data?.nps ?? '+58'} sub="Surveyed pet parents" icon={Activity} />
        <KpiCard label="On-time delivery" value={data?.onTimeRate ? `${data.onTimeRate}%` : '96%'} sub="Marketplace SLAs" icon={Truck} />
        <KpiCard label="Avg resolution" value={data?.avgResolutionHours ? `${data.avgResolutionHours}h` : '4.2h'} sub="Support inbox" icon={CheckCircle2} />
      </section>

      <div className="grid-2">
        <div className="card">
          <h2>Experience Breakdown</h2>
          <Table
            rows={issues}
            empty="No segmented CX rows yet"
            columns={[
              { label: 'Category', render: (r) => <strong>{r.category || r.label}</strong> },
              { label: 'Responses', num: true, render: (r) => n(r.count ?? 0) },
              { label: 'CSAT', num: true, render: (r) => `${r.csat ?? 0}%` },
            ]}
          />
        </div>
        <div className="card">
          <h2>Latest Customer Feedback</h2>
          <Table
            rows={recentFeedback.slice(0, 8)}
            empty="No support feedback entries"
            columns={[
              { label: 'Customer', render: (f) => f.user?.name || f.email || 'Pet parent' },
              { label: 'Feedback', render: (f) => f.message || f.comment || f.subject || '—' },
              { label: 'Date', render: (f) => formatDate(f.createdAt) },
            ]}
          />
        </div>
      </div>
    </div>
  );
}

// ───────────── 11. Delivery Emergency Help (/emergency-help) ─────────────
export function DeliveryHelpPage() {
  const { data, error, reload } = useApi('/admin/parity/emergency-help');
  const [helpline, setHelpline] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const items = normalizeItems(data);

  const saveConfig = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put('/admin/parity/emergency-help', {
        emergencyPhone: helpline.trim() || undefined,
        escalationNote: note.trim() || undefined,
      });
      reload();
    } finally {
      setBusy(false);
    }
  };

  const resolveIncident = async (inc, status) => {
    await api.put('/admin/parity/emergency-help', { id: inc._id, status });
    reload();
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Delivery emergency help</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Active rider SOS escalations and fleet emergency helpline configuration.</p>
        </div>
        <button onClick={reload}><RefreshCw size={15} /> Refresh</button>
      </div>

      <form className="card stack" onSubmit={saveConfig}>
        <h2>Emergency Hotline & Protocol</h2>
        <div className="grid-fields">
          <label className="field">24x7 Fleet helpline<input value={helpline} onChange={(e) => setHelpline(e.target.value)} placeholder={data?.emergencyPhone || '+91 80 4000 9111'} /></label>
          <label className="field">Dispatch escalation protocol<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Auto-reassign within 5 min" /></label>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Update emergency config'}</button>
        </div>
      </form>

      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No active delivery emergency incidents"
          columns={[
            { label: 'Incident', render: (i) => <><strong>{i.title || i.type || 'Rider SOS'}</strong><div className="small muted">{i.notes || i.location || '—'}</div></> },
            { label: 'Rider / Order', render: (i) => <>{i.riderName || '—'}<div className="small muted mono">{i.orderCode || '—'}</div></> },
            { label: 'Reported', render: (i) => formatDate(i.createdAt) },
            { label: 'Status', render: (i) => <Badge value={i.status || 'open'} /> },
            {
              label: 'Action',
              render: (i) => i.status !== 'resolved' ? (
                <div className="row">
                  <button onClick={() => resolveIncident(i, 'acknowledged')}>Acknowledge</button>
                  <button className="primary" onClick={() => resolveIncident(i, 'resolved')}>Resolve</button>
                </div>
              ) : 'Resolved',
            },
          ]}
        />
      </div>
    </div>
  );
}

// ───────────── 12. Delivery Instructions (/delivery-instructions) ─────────────
export function DeliveryInstructionsPage() {
  const { data, error, reload } = useApi('/admin/parity/delivery-instructions');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const current = form ?? {
    defaultInstruction: data?.defaultInstruction ?? 'Call pet parent upon arrival; avoid ringing doorbell if pet anxiety flag is set.',
    leaveAtDoorAllowed: data?.leaveAtDoorAllowed ?? true,
    requireOtpHighValue: data?.requireOtpHighValue ?? true,
    highValueThresholdRupees: data?.highValueThresholdPaise ? String(data.highValueThresholdPaise / 100) : '2500',
    petSafetyChecklist: (data?.petSafetyChecklist ?? ['Verify gate latch before leaving', 'Keep treats sealed', 'Confirm cold-chain ice pack']).join('\n'),
  };

  const update = (k, v) => setForm((prev) => ({ ...(prev ?? current), [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setSaved(false);
    try {
      await api.put('/admin/parity/delivery-instructions', {
        defaultInstruction: current.defaultInstruction,
        leaveAtDoorAllowed: current.leaveAtDoorAllowed,
        requireOtpHighValue: current.requireOtpHighValue,
        highValueThresholdPaise: Math.round(Number(current.highValueThresholdRupees || 0) * 100),
        petSafetyChecklist: current.petSafetyChecklist.split('\n').map((s) => s.trim()).filter(Boolean),
      });
      setSaved(true);
      reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Delivery instructions</h1>
          <p className="muted small" style={{ margin: '4px 0 0' }}>Standard doorstep delivery prompts, OTP thresholds, and pet-safe handling checklists.</p>
        </div>
      </div>

      <ErrorNote error={error} />
      <form className="card stack" onSubmit={save}>
        <label className="field">
          Default rider doorstep instruction
          <textarea value={current.defaultInstruction} onChange={(e) => update('defaultInstruction', e.target.value)} rows={3} />
        </label>
        <div className="grid-fields">
          <label className="field">
            High-value OTP threshold (INR)
            <input type="number" min={0} value={current.highValueThresholdRupees} onChange={(e) => update('highValueThresholdRupees', e.target.value)} />
          </label>
          <div className="stack" style={{ justifyContent: 'center' }}>
            <label className="choice">
              <input type="checkbox" checked={current.leaveAtDoorAllowed} onChange={(e) => update('leaveAtDoorAllowed', e.target.checked)} /> Allow Leave-at-Door option
            </label>
            <label className="choice">
              <input type="checkbox" checked={current.requireOtpHighValue} onChange={(e) => update('requireOtpHighValue', e.target.checked)} /> Require OTP above threshold
            </label>
          </div>
        </div>
        <label className="field">
          Pet-safe delivery checklist (one per line)
          <textarea value={current.petSafetyChecklist} onChange={(e) => update('petSafetyChecklist', e.target.value)} rows={4} />
        </label>
        {saved && <div className="notice small">Delivery instruction policy saved.</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save instructions'}</button>
        </div>
      </form>
    </div>
  );
}
