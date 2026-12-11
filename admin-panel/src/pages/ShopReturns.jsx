import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { SellerFilter, useFormDialog, useSellerOptions } from './shopShared.jsx';

const STATUSES = ['requested', 'approved', 'rejected', 'picked_up', 'received', 'refunded', 'cancelled'];

// What staff may do from each return status (aftercare.routes.js DECISIONS, staff rules).
const DECISIONS = [
  ['approve', 'Approve', ['requested', 'rejected']],
  ['reject', 'Reject', ['requested']],
  ['mark_picked_up', 'Mark picked up', ['approved']],
  ['mark_received', 'Mark received', ['approved', 'picked_up']],
  ['refund', 'Refund', ['received']],
];

const itemsPaise = (r) => r.items.reduce((n, i) => n + i.pricePaise * i.qty, 0);

export default function ShopReturns() {
  const [filters, setFilter] = useFilters();
  const { can } = useSession();
  const { data, error, loading, reload } = useApi('/admin/shop/returns', filters);
  const sellers = useSellerOptions(can('vendors.read'));
  const [open, dialog] = useFormDialog();
  const [fileError, setFileError] = useState(null);
  const canManage = can('orders.manage');

  const decide = (r) => {
    const options = DECISIONS.filter(([, , from]) => from.includes(r.status));
    open({
      title: `Return ${r.code}`,
      message: ({ action }) =>
        ({
          approve: 'The customer is told the return is accepted and the seller arranges the pickup.',
          reject: 'The customer is told the return is not accepted, with your note as the reason.',
          mark_picked_up: 'The items have been collected from the customer.',
          mark_received: 'The items are back with the seller. Restocking puts the quantities back on sale.',
          refund: `Refunds the returned items' share of what the customer paid (items worth ${formatRupees(itemsPaise(r))}, coupon discount applied, delivery fee kept). Online payments go back through the gateway at once; cash-on-delivery refunds are paid by UPI or bank and then recorded here with "Mark COD refund paid".`,
        })[action],
      fields: [
        { name: 'action', label: 'Decision', type: 'select', required: true, options: options.map(([value, label]) => [value, label]), initial: options[0]?.[0] },
        { name: 'restock', label: 'Put the items back in stock', type: 'checkbox', initial: !r.restocked, when: (v) => v.action === 'mark_received' && !r.restocked },
        { name: 'note', label: 'Note (kept in the audit log; shown to the customer)', type: 'textarea', required: true, minLength: 3 },
      ],
      confirmLabel: 'Save decision',
      onConfirm: async ({ action, note, restock }) => {
        await api.post(`/admin/shop/returns/${r._id}/decision`, { action, note: note.trim(), ...(action === 'mark_received' && { restock: Boolean(restock) }) });
        reload();
      },
    });
  };

  const markPaid = (r) =>
    open({
      title: `Record refund paid for ${r.code}?`,
      message: `Confirms that ${formatRupees(r.refund.amountPaise)} was paid to the customer by UPI or bank transfer. The customer is told. This cannot be undone.`,
      fields: [{ name: 'reference', label: 'UPI / bank reference (UTR)', type: 'text', required: true, minLength: 3, maxLength: 80 }],
      confirmLabel: `Mark ${formatRupees(r.refund.amountPaise)} paid`,
      onConfirm: async ({ reference }) => {
        await api.post(`/admin/shop/returns/${r._id}/refund-paid`, { reference: reference.trim() });
        reload();
      },
    });

  const openPhoto = async (p) => {
    setFileError(null);
    if (p.url) return window.open(p.url, '_blank', 'noopener');
    try {
      await api.openFile(p.file);
    } catch (err) {
      setFileError(err);
    }
  };

  return (
    <div>
      {dialog}
      <div className="page-head">
        <h1>Shop returns</h1>
      </div>
      <div className="filters">
        <select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
        <SellerFilter value={filters.seller} sellers={sellers} onChange={(v) => setFilter('seller', v)} />
      </div>
      <ErrorNote error={error ?? fileError} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No returns match these filters"
          columns={[
            {
              label: 'Return',
              render: (r) => (
                <>
                  <span className="mono">{r.code}</span>
                  <div className="small">
                    Order <Link to={`/shop/orders/${r.order}`} className="mono">{r.orderCode}</Link>
                  </div>
                  <div className="small muted">{formatDate(r.createdAt)}</div>
                </>
              ),
            },
            { label: 'Customer', render: (r) => <>{r.user?.name ?? '—'}<div className="small muted">{r.user?.phone}</div></> },
            { label: 'Seller', render: (r) => (r.seller ? <Link to={`/sellers/${r.seller._id}`}>{r.seller.businessName}</Link> : '—') },
            {
              label: 'Items',
              render: (r) => (
                <>
                  {r.items.map((i) => (
                    <div key={i.sku} className="small">
                      {i.qty} × {i.name}
                      {i.variantLabel && ` (${i.variantLabel})`}
                    </div>
                  ))}
                  <div className="small muted">{formatRupees(itemsPaise(r))}</div>
                </>
              ),
            },
            {
              label: 'Reason',
              render: (r) => (
                <>
                  {r.reason.replaceAll('_', ' ')}
                  {r.details && <div className="small muted">{r.details}</div>}
                  {r.photos?.length > 0 && (
                    <div className="row small">
                      {r.photos.map((p, n) => (
                        <button key={String(p.file)} className="small" onClick={() => openPhoto(p)}>
                          Photo {n + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ),
            },
            {
              label: 'Status',
              render: (r) => (
                <>
                  <Badge value={r.status} />
                  {r.restocked && <div className="small muted">Restocked</div>}
                </>
              ),
            },
            {
              label: 'Refund',
              render: (r) =>
                r.refund?.amountPaise != null ? (
                  <>
                    {formatRupees(r.refund.amountPaise)}
                    <div className="small muted">
                      {r.refund.method === 'manual' ? 'COD (manual)' : 'Gateway'} · {r.refund.status === 'processed' ? 'paid' : r.refund.status}
                    </div>
                    {r.refund.refundId && <div className="mono small">{r.refund.refundId}</div>}
                  </>
                ) : (
                  '—'
                ),
            },
            ...(canManage
              ? [
                  {
                    label: 'Action',
                    render: (r) => (
                      <div className="stack" style={{ gap: 6 }}>
                        {DECISIONS.some(([, , from]) => from.includes(r.status)) && (
                          <button className="small" onClick={() => decide(r)}>
                            Decide…
                          </button>
                        )}
                        {r.refund?.method === 'manual' && r.refund.status === 'pending' && (
                          <button className="small primary" onClick={() => markPaid(r)}>
                            Mark COD refund paid
                          </button>
                        )}
                      </div>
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
