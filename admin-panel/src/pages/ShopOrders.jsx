import { Link } from 'react-router-dom';
import { TabBar } from '../adminKit.jsx';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { SellerFilter, useSellerOptions } from './shopShared.jsx';

const ORDER_STATUSES = ['pending_payment', 'placed', 'confirmed', 'packed', 'shipped', 'ready_for_pickup', 'delivered', 'cancelled'];
const QUEUE_TABS = [
  ['', 'All orders'],
  ['scheduled', 'Scheduled'],
  ['pending_payment', 'Pending payment'],
  ['placed', 'Placed'],
  ['confirmed', 'Confirmed'],
  ['packed', 'Packed'],
  ['shipped', 'Shipped'],
  ['ready_for_pickup', 'Ready for pickup'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
  ['seller_cancelled', 'Seller cancelled'],
  ['failed', 'Failed'],
  ['refunded', 'Refunded'],
];

const matchesExtendedQueue = (order, queue) => {
  if (!queue || ORDER_STATUSES.includes(queue)) return true;
  if (queue === 'scheduled') return order.status === 'scheduled' || Boolean(order.scheduledAt);
  if (queue === 'seller_cancelled') {
    return (
      order.status === 'seller_cancelled' ||
      (order.status === 'cancelled' && order.cancelledBy === 'seller') ||
      order.items?.some((i) => i.cancelled && i.cancelledBy !== 'admin')
    );
  }
  if (queue === 'failed') return order.status === 'failed' || order.payment?.status === 'failed';
  if (queue === 'refunded') return order.status === 'refunded' || ['refunded', 'refund_pending'].includes(order.payment?.status);
  return true;
};

export default function ShopOrders({ defaultQueue = '' }) {
  const [filters, setFilter] = useFilters();
  const { can } = useSession();
  const activeQueue = filters.queue ?? filters.status ?? defaultQueue;
  const apiParams = {
    ...filters,
    status: ORDER_STATUSES.includes(activeQueue) ? activeQueue : ORDER_STATUSES.includes(filters.status) ? filters.status : undefined,
  };
  delete apiParams.queue;

  const { data, error, loading } = useApi('/admin/shop/orders', apiParams);
  const sellers = useSellerOptions(can('vendors.read'));
  const rows = (data?.items ?? []).filter((o) => matchesExtendedQueue(o, activeQueue));

  const selectQueue = (q) => {
    setFilter({
      queue: q || '',
      status: ORDER_STATUSES.includes(q) ? q : '',
    });
  };

  return (
    <div>
      <div className="page-head">
        <h1>Shop orders</h1>
      </div>
      <TabBar tabs={QUEUE_TABS} value={activeQueue} onChange={selectQueue} />
      <div className="filters">
        <input type="search" placeholder="Order code" defaultValue={filters.code} onKeyDown={(e) => e.key === 'Enter' && setFilter('code', e.currentTarget.value.trim())} aria-label="Order code" />
        <select value={activeQueue} onChange={(e) => selectQueue(e.target.value)} aria-label="Status">
          {QUEUE_TABS.map(([s, label]) => (
            <option key={s} value={s}>
              {label}
            </option>
          ))}
        </select>
        <SellerFilter value={filters.seller} sellers={sellers} onChange={(v) => setFilter('seller', v)} />
        <input
          type="search"
          className="mono"
          placeholder="Customer ID"
          defaultValue={filters.user}
          key={filters.user ?? ''}
          pattern="[a-f0-9]{24}"
          title="A 24-character customer ID"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.checkValidity() && setFilter('user', e.currentTarget.value.trim())}
          aria-label="Customer ID"
        />
        {filters.user && (
          <button onClick={() => setFilter('user', '')} title="Clear customer filter">
            Customer filter ✕
          </button>
        )}
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data ? rows : undefined}
          empty="No orders match these filters"
          columns={[
            { label: 'Code', render: (o) => <Link to={`/shop/orders/${o._id}`} className="mono">{o.code}</Link> },
            { label: 'Placed', render: (o) => formatDate(o.createdAt) },
            {
              label: 'Customer',
              render: (o) => (
                <>
                  {o.user?.name ?? '—'}
                  <div className="small muted">{o.user?.phone}</div>
                </>
              ),
            },
            {
              label: 'Items',
              render: (o) => {
                const live = o.items?.filter((i) => !i.cancelled) ?? [];
                const sellerCount = new Set(o.items?.map((i) => String(i.seller))).size;
                return (
                  <>
                    {live.reduce((n, i) => n + i.qty, 0)} items
                    <div className="small muted">
                      {sellerCount} {sellerCount === 1 ? 'seller' : 'sellers'}
                      {live.length < (o.items?.length ?? 0) && ` · ${o.items.length - live.length} cancelled`}
                    </div>
                  </>
                );
              },
            },
            { label: 'Total', num: true, render: (o) => formatRupees(o.pricing?.totalPaise) },
            {
              label: 'Payment',
              render: (o) => (
                <>
                  <Badge value={o.payment?.status} />
                  <div className="small muted">{o.paymentMethod === 'cod' ? 'Cash on delivery' : 'Online'}</div>
                </>
              ),
            },
            { label: 'Status', render: (o) => <Badge value={o.status} /> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </div>
  );
}
