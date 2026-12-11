import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { istEnd, istStart } from './financeCommon.jsx';

const TABS = [
  ['stock', 'Stock'],
  ['movements', 'Stock movements'],
  ['pos', 'Seller POS analytics'],
];
const STOCK_STATES = [
  ['', 'All stock'],
  ['low', 'Low stock'],
  ['out', 'Out of stock'],
];
const REASONS = ['order', 'order_cancelled', 'return_restock', 'received', 'damaged', 'correction', 'bulk_update'];

const label = (s) => s.replaceAll('_', ' ');
const n = (v) => (v ?? 0).toLocaleString('en-IN');
const signed = (v) => (v > 0 ? `+${v}` : `${v}`);

// Stock tone follows the same rules the API uses for its low and out counts.
const stockState = (p) => (p.stock === 0 ? ['critical', 'Out of stock'] : p.stock <= p.lowStockAt ? ['warning', 'Low stock'] : ['good', 'In stock']);

function SellerSelect({ value, onChange }) {
  const { data } = useApi('/admin/vendors', { limit: 100 });
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label="Seller">
      <option value="">All sellers</option>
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

export default function Inventory() {
  const [filters, setFilter] = useFilters();
  const tab = filters.tab ?? 'stock';

  return (
    <div>
      <div className="page-head">
        <h1>Inventory</h1>
      </div>
      <div className="tabs" role="tablist">
        {TABS.map(([key, text]) => (
          <button key={key} role="tab" aria-selected={key === tab} className={`tab ${key === tab ? 'active' : ''}`} onClick={() => setFilter('tab', key)}>
            {text}
          </button>
        ))}
      </div>
      {tab === 'stock' && <StockTab filters={filters} setFilter={setFilter} />}
      {tab === 'movements' && <MovementsTab filters={filters} setFilter={setFilter} />}
      {tab === 'pos' && <PosTab filters={filters} setFilter={setFilter} />}
    </div>
  );
}

function StockTab({ filters, setFilter }) {
  const { data, error, loading } = useApi('/admin/shop/inventory', {
    page: filters.page,
    sellerId: filters.seller,
    filter: filters.stock,
    q: filters.q,
  });

  return (
    <>
      <div className="filters">
        <input type="search" placeholder="Product, brand or SKU" defaultValue={filters.q} onKeyDown={(e) => e.key === 'Enter' && setFilter('q', e.currentTarget.value.trim())} aria-label="Search products" />
        <SellerSelect value={filters.seller} onChange={(v) => setFilter('seller', v)} />
        <select value={filters.stock ?? ''} onChange={(e) => setFilter('stock', e.target.value)} aria-label="Stock state">
          {STOCK_STATES.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </div>
      {data?.counts && (
        <section className="kpis" aria-label="Stock counts">
          <Kpi label="Variants" value={n(data.counts.all)} />
          <Kpi label="Low stock" value={n(data.counts.low)} />
          <Kpi label="Out of stock" value={n(data.counts.out)} />
        </section>
      )}
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          rowKey={(p) => `${p.productId}-${p.sku}`}
          empty="No variants match these filters"
          columns={[
            { label: 'Product', render: (p) => <>{p.name}<div className="small muted">{p.brand ?? '—'}</div></> },
            { label: 'Variant', render: (p) => <><span className="mono">{p.sku}</span><div className="small muted">{p.label}</div></> },
            { label: 'Seller', render: (p) => p.sellerName ?? '—' },
            {
              label: 'Stock',
              num: true,
              render: (p) => {
                const [tone, text] = stockState(p);
                return <>{n(p.stock)} <span className={`badge ${tone}`}>{text}</span></>;
              },
            },
            { label: 'Low at', num: true, render: (p) => n(p.lowStockAt) },
            { label: 'Price', num: true, render: (p) => formatRupees(p.pricePaise) },
            { label: 'MRP', num: true, render: (p) => formatRupees(p.mrpPaise) },
            { label: 'Listing', render: (p) => <Badge value={p.status} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </>
  );
}

function MovementsTab({ filters, setFilter }) {
  const { data, error, loading } = useApi('/admin/shop/stock-movements', {
    page: filters.page,
    sellerId: filters.seller,
    reason: filters.reason,
    from: istStart(filters.from),
    to: istEnd(filters.to),
  });

  return (
    <>
      <div className="filters">
        <SellerSelect value={filters.seller} onChange={(v) => setFilter('seller', v)} />
        <select value={filters.reason ?? ''} onChange={(e) => setFilter('reason', e.target.value)} aria-label="Reason">
          <option value="">Any reason</option>
          {REASONS.map((r) => (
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
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No stock movements match these filters"
          columns={[
            { label: 'When', render: (m) => formatDate(m.createdAt) },
            { label: 'Product', render: (m) => <>{m.product?.name ?? '—'}<div className="mono small muted">{m.sku}</div></> },
            { label: 'Seller', render: (m) => m.seller?.businessName ?? '—' },
            { label: 'Change', num: true, render: (m) => signed(m.delta) },
            { label: 'Stock after', num: true, render: (m) => m.stockAfter ?? '—' },
            { label: 'Reason', render: (m) => label(m.reason) },
            { label: 'Reference', render: (m) => <span className="mono">{m.ref ?? '—'}</span> },
            { label: 'By', render: (m) => m.by?.name ?? '—' },
            { label: 'Note', render: (m) => <span className="muted">{m.note ?? '—'}</span> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </>
  );
}

function PosTab({ filters, setFilter }) {
  const { data, error, loading } = useApi('/admin/shop/seller-pos-analytics', {
    page: filters.page,
    sellerId: filters.seller,
    from: istStart(filters.from),
    to: istEnd(filters.to),
  });
  const t = data?.totals;

  return (
    <>
      <div className="filters">
        <SellerSelect value={filters.seller} onChange={(v) => setFilter('seller', v)} />
        <label className="row small muted">
          From <input type="date" value={filters.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} />
        </label>
        <label className="row small muted">
          To <input type="date" value={filters.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
        </label>
      </div>
      <ErrorNote error={error} />
      {t && (
        <section className="kpis" aria-label="Seller totals">
          <Kpi label="Sellers" value={n(t.sellers)} />
          <Kpi label="Units sold" value={n(t.unitsSold)} />
          <Kpi label="GMV" value={formatRupees(t.gmvPaise)} />
          <Kpi label="Returned" value={formatRupees(t.returnedPaise)} />
          <Kpi label="Net GMV" value={formatRupees(t.netGmvPaise)} />
        </section>
      )}
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          rowKey={(s) => s.sellerId}
          empty="No sellers match these filters"
          columns={[
            { label: 'Seller', render: (s) => <>{s.businessName}<div className="small muted">{s.city ?? '—'}</div></> },
            { label: 'Status', render: (s) => <Badge value={s.sellerStatus} /> },
            { label: 'Products', num: true, render: (s) => `${n(s.activeProductCount)} / ${n(s.productCount)}` },
            { label: 'Stock units', num: true, render: (s) => n(s.totalStockUnits) },
            { label: 'Orders', num: true, render: (s) => n(s.orderCount) },
            { label: 'Units sold', num: true, render: (s) => n(s.unitsSold) },
            { label: 'GMV', num: true, render: (s) => formatRupees(s.gmvPaise) },
            { label: 'Returned', num: true, render: (s) => formatRupees(s.returnedPaise) },
            { label: 'Net GMV', num: true, render: (s) => formatRupees(s.netGmvPaise) },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </>
  );
}
