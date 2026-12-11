import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { SellerFilter, useSellerOptions } from './shopShared.jsx';

const STATUSES = ['active', 'draft', 'hidden', 'blocked'];

// Every seller's catalogue. Staff can take a product off sale (block) with a reason the seller sees.
export default function ShopProducts() {
  const [filters, setFilter] = useFilters();
  const { can } = useSession();
  const { data, error, loading, reload } = useApi('/admin/shop/products', filters);
  const sellers = useSellerOptions(can('vendors.read'));
  const [confirm, dialog] = useConfirm();
  const canManage = can('orders.manage');

  const act = (p, action) =>
    confirm({
      title: action === 'block' ? `Block ${p.name}?` : `Unblock ${p.name}?`,
      message:
        action === 'block'
          ? 'The product leaves the shop at once and cannot be ordered. The seller is told the reason and cannot put it back.'
          : 'The product returns to the status it had before it was blocked. The seller is told.',
      reason: 'required',
      danger: action === 'block',
      confirmLabel: action === 'block' ? 'Block product' : 'Unblock product',
      onConfirm: async (reason) => {
        await api.post(`/admin/shop/products/${p._id}/${action}`, { reason });
        reload();
      },
    });

  return (
    <div>
      {dialog}
      <div className="page-head">
        <h1>Shop products</h1>
      </div>
      <div className="filters">
        <input
          type="search"
          placeholder="Name, brand or exact SKU"
          defaultValue={filters.q}
          onKeyDown={(e) => e.key === 'Enter' && setFilter('q', e.currentTarget.value.trim())}
          aria-label="Search products"
        />
        <select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <SellerFilter value={filters.seller} sellers={sellers} onChange={(v) => setFilter('seller', v)} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No products match these filters"
          columns={[
            {
              label: 'Product',
              render: (p) => (
                <>
                  {p.name}
                  <div className="small muted">{[p.brand, p.category?.name].filter(Boolean).join(' · ')}</div>
                </>
              ),
            },
            { label: 'Seller', render: (p) => (p.seller ? <Link to={`/sellers/${p.seller._id}`}>{p.seller.businessName}</Link> : '—') },
            {
              label: 'Price',
              num: true,
              render: (p) => (
                <>
                  {formatRupees(p.pricePaise)}
                  {p.mrpPaise > p.pricePaise && <div className="small muted">MRP {formatRupees(p.mrpPaise)}</div>}
                </>
              ),
            },
            { label: 'Stock', render: (p) => (p.inStock ? 'In stock' : <span className="muted">Out of stock</span>) },
            { label: 'Rating', num: true, render: (p) => (p.ratingCount ? `${p.ratingAvg} (${p.ratingCount})` : '—') },
            {
              label: 'Status',
              render: (p) => (
                <>
                  {p.status === 'blocked' ? <span className="badge critical">blocked</span> : <Badge value={p.status} />}
                  {p.status === 'blocked' && <div className="small muted">Blocked: {p.blocked?.reason}</div>}
                </>
              ),
            },
            { label: 'Updated', render: (p) => formatDate(p.updatedAt) },
            ...(canManage
              ? [
                  {
                    label: 'Action',
                    render: (p) =>
                      p.status === 'blocked' ? (
                        <button className="small" onClick={() => act(p, 'unblock')}>
                          Unblock
                        </button>
                      ) : (
                        <button className="small danger" onClick={() => act(p, 'block')}>
                          Block
                        </button>
                      ),
                  },
                ]
              : []),
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </div>
  );
}
