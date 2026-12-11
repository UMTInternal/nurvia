import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Table, formatDate, formatRupees, useApi, useConfirm } from '../ui.jsx';

// Staff can cancel a seller's part until it leaves the store (shop.service.js STAFF_CANCELLABLE).
const CANCELLABLE = ['pending_payment', 'placed', 'confirmed', 'packed'];
const linePaise = (lines) => lines.reduce((n, i) => n + i.pricePaise * i.qty, 0);
const idOf = (seller) => String(seller?._id ?? seller);

// Same split as cancelLines: the lines' share of what was paid for goods, plus a seller's delivery
// fee once its whole part is cancelled, never more than is left unrefunded.
function refundEstimate(o, targets, whole) {
  const due = o.payment?.amountPaise ?? o.pricing.totalPaise;
  const remaining = due - (o.payment?.refundedPaise ?? 0);
  if (whole) return remaining;
  const goodsPaid = Math.max(0, o.pricing.totalPaise - (o.pricing.deliveryPaise ?? 0));
  const open = o.items.filter((i) => !i.cancelled);
  const deliveryBack = (o.fulfilments ?? [])
    .filter((f) => f.status !== 'cancelled' && open.filter((i) => idOf(i.seller) === idOf(f.seller)).every((i) => targets.includes(i)))
    .reduce((n, f) => n + (f.deliveryPaise ?? 0), 0);
  return Math.min(remaining, Math.round((linePaise(targets) * goodsPaid) / o.pricing.subtotalPaise) + deliveryBack);
}

export default function ShopOrderDetail() {
  const { id } = useParams();
  const { data: o, error, reload } = useApi(`/admin/shop/orders/${id}`);
  const { can } = useSession();
  const [confirm, dialog] = useConfirm();
  const [outcome, setOutcome] = useState(null);
  if (error) return <ErrorNote error={error} />;
  if (!o) return <div className="muted">Loading…</div>;

  // Older orders have no per-seller parts; the whole order moves as one.
  const parts = new Map((o.fulfilments ?? []).map((f) => [idOf(f.seller), f]));
  const sellers = [...new Map(o.items.map((i) => [idOf(i.seller), i.seller])).entries()].map(([sellerId, seller]) => ({
    sellerId,
    seller,
    part: parts.get(sellerId) ?? { status: o.status },
    lines: o.items.filter((i) => idOf(i.seller) === sellerId),
  }));
  const partOf = (line) => parts.get(idOf(line.seller)) ?? { status: o.status };
  const open = o.items.filter((i) => !i.cancelled);
  const canManage = can('orders.manage');
  const cancellable = (lines) => lines.length > 0 && lines.every((l) => CANCELLABLE.includes(partOf(l).status));
  const paidOnline = o.paymentMethod === 'online' && ['paid', 'refund_pending', 'refunded'].includes(o.payment?.status);

  const cancel = (targets, { title, body }) => {
    const whole = targets.length === open.length;
    const amount = refundEstimate(o, targets, whole);
    const effect = paidOnline
      ? `About ${formatRupees(amount)} is refunded to the customer's original payment method.`
      : o.paymentMethod === 'cod' && o.payment?.status !== 'paid'
        ? `Cash on delivery: the customer will owe about ${formatRupees(amount)} less.`
        : 'No payment was taken, so nothing is refunded.';
    confirm({
      title,
      message: `${linePaise(targets) ? `Items worth ${formatRupees(linePaise(targets))} are cancelled and their stock goes back. ` : ''}${effect} The customer and the sellers are told.`,
      reason: 'required',
      danger: true,
      confirmLabel: 'Cancel items',
      onConfirm: async (reason) => {
        const before = o.payment?.refunds?.length ?? 0;
        const updated = await api.post(`/admin/shop/orders/${id}/cancel`, { reason, ...body });
        setOutcome({ refunds: updated.payment?.refunds?.slice(before) ?? [], status: updated.status, amountPaise: updated.payment?.amountPaise, cod: updated.paymentMethod === 'cod' });
        reload();
      },
    });
  };

  return (
    <div className="stack">
      {dialog}
      <div className="page-head">
        <div>
          <Link to="/shop/orders" className="small">
            ← Shop orders
          </Link>
          <h1 className="row">
            Order <span className="mono" style={{ fontSize: 18 }}>{o.code}</span> <Badge value={o.status} />
          </h1>
        </div>
        {canManage && cancellable(open) && (
          <button className="danger" onClick={() => cancel(open, { title: `Cancel all of ${o.code}?`, body: {} })}>
            Cancel whole order
          </button>
        )}
      </div>

      {outcome && (
        <div className="notice small" role="status">
          Cancelled. Order is now <strong>{outcome.status.replaceAll('_', ' ')}</strong>.{' '}
          {outcome.refunds.length
            ? outcome.refunds.map((r) => `Refund ${formatRupees(r.amountPaise)} ${r.status === 'processed' ? 'processed' : 'pending at the gateway'}${r.refundId ? ` (${r.refundId})` : ''}.`).join(' ')
            : outcome.cod
              ? `Customer now owes ${formatRupees(outcome.amountPaise)} on delivery.`
              : 'No refund was due.'}
        </div>
      )}

      <div className="grid-2">
        <section className="card">
          <h2>Customer</h2>
          <dl className="kv">
            <dt>Name</dt>
            <dd>
              {o.user?.name ?? 'Unnamed'} · {o.user?.phone ?? o.user?.email ?? '—'}
            </dd>
            <dt>Deliver to</dt>
            <dd>
              {o.address?.name}, {[o.address?.line1, o.address?.line2, o.address?.city, o.address?.state, o.address?.pincode].filter(Boolean).join(', ')} · {o.address?.phone}
            </dd>
            <dt>Placed</dt>
            <dd>{formatDate(o.createdAt)}</dd>
            <dt>Delivered</dt>
            <dd>{formatDate(o.deliveredAt)}</dd>
          </dl>
          {o.user?._id && (
            <Link to={`/shop/orders?user=${o.user._id}`} className="small">
              All orders by this customer
            </Link>
          )}
        </section>
        <section className="card">
          <h2>Payment</h2>
          <dl className="kv">
            <dt>Method</dt>
            <dd>{o.paymentMethod === 'cod' ? 'Cash on delivery' : 'Online'}</dd>
            <dt>Status</dt>
            <dd>
              <Badge value={o.payment?.status} />
            </dd>
            <dt>Subtotal</dt>
            <dd>{formatRupees(o.pricing?.subtotalPaise)}</dd>
            <dt>Discount</dt>
            <dd>
              {formatRupees(o.pricing?.discountPaise)} {o.pricing?.couponCode && <span className="mono small">{o.pricing.couponCode}</span>}
              {o.pricing?.pointsDiscountPaise > 0 && ` + ${formatRupees(o.pricing.pointsDiscountPaise)} points`}
            </dd>
            <dt>Delivery</dt>
            <dd>{formatRupees(o.pricing?.deliveryPaise)}</dd>
            <dt>Total</dt>
            <dd>
              <strong>{formatRupees(o.pricing?.totalPaise)}</strong>
            </dd>
            <dt>{o.paymentMethod === 'cod' ? 'Due' : 'Paid'}</dt>
            <dd>
              {formatRupees(o.payment?.amountPaise)} {o.payment?.paidAt && `· ${formatDate(o.payment.paidAt)}`}
            </dd>
            <dt>Refunded</dt>
            <dd>{formatRupees(o.payment?.refundedPaise ?? 0)}</dd>
            <dt>Payment ID</dt>
            <dd className="mono">{o.payment?.paymentId ?? '—'}</dd>
          </dl>
          {o.payment?.refunds?.length > 0 && (
            <Table
              rows={o.payment.refunds}
              rowKey={(r) => `${r.at}-${r.amountPaise}-${r.refundId}`}
              columns={[
                { label: 'Refund', num: true, render: (r) => formatRupees(r.amountPaise) },
                { label: 'Status', render: (r) => <Badge value={r.status === 'processed' ? 'completed' : 'pending'} /> },
                { label: 'Reference', render: (r) => <span className="mono small">{r.refundId ?? '—'}</span> },
                { label: 'Why', render: (r) => <span className="small">{r.reason}</span> },
                { label: 'When', render: (r) => formatDate(r.at) },
              ]}
            />
          )}
        </section>
      </div>

      {sellers.map(({ sellerId, seller, part, lines }) => {
        const openLines = lines.filter((l) => !l.cancelled);
        const name = seller?.businessName ?? 'Seller';
        return (
          <section className="card" key={sellerId}>
            <div className="page-head">
              <h2 className="row">
                <Link to={`/sellers/${sellerId}`}>{name}</Link> <Badge value={part.status} />
                <span className="small muted">
                  {part.method === 'pickup' ? 'Store pickup' : 'Delivery'}
                  {part.deliveryPaise > 0 && ` · fee ${formatRupees(part.deliveryPaise)}`}
                  {part.deliveredAt && ` · delivered ${formatDate(part.deliveredAt)}`}
                </span>
              </h2>
              {canManage && cancellable(openLines) && openLines.length < open.length && o.status !== 'pending_payment' && (
                <button className="danger" onClick={() => cancel(openLines, { title: `Cancel ${name}'s part of ${o.code}?`, body: { seller: sellerId } })}>
                  Cancel this seller's part
                </button>
              )}
            </div>
            <Table
              rows={lines}
              rowKey={(l) => l.sku}
              columns={[
                {
                  label: 'Item',
                  render: (l) => (
                    <>
                      {l.name}
                      <div className="small muted">{[l.brand, l.variantLabel].filter(Boolean).join(' · ')}</div>
                    </>
                  ),
                },
                { label: 'SKU', render: (l) => <span className="mono small">{l.sku}</span> },
                { label: 'Qty', num: true, render: (l) => l.qty },
                { label: 'Price', num: true, render: (l) => formatRupees(l.pricePaise) },
                { label: 'Line total', num: true, render: (l) => formatRupees(l.pricePaise * l.qty) },
                {
                  label: 'State',
                  render: (l) =>
                    l.cancelled ? (
                      <>
                        <Badge value="cancelled" />
                        <div className="small muted">{l.cancelReason}</div>
                      </>
                    ) : (
                      <Badge value={part.status} />
                    ),
                },
                ...(canManage
                  ? [
                      {
                        label: 'Action',
                        render: (l) =>
                          !l.cancelled &&
                          cancellable([l]) &&
                          open.length > 1 &&
                          o.status !== 'pending_payment' && (
                            <button className="small danger" onClick={() => cancel([l], { title: `Cancel ${l.name} (${l.sku})?`, body: { skus: [l.sku] } })}>
                              Cancel
                            </button>
                          ),
                      },
                    ]
                  : []),
              ]}
            />
          </section>
        );
      })}

      <section className="card">
        <h2>Status history</h2>
        <Table
          rows={o.statusHistory ?? []}
          rowKey={(h) => `${h.at}-${h.status}`}
          columns={[
            { label: 'When', render: (h) => formatDate(h.at) },
            { label: 'Status', render: (h) => <Badge value={h.status} /> },
            { label: 'By', render: (h) => h.by?.name ?? '—' },
            { label: 'Note', render: (h) => h.note ?? '' },
          ]}
        />
      </section>
    </div>
  );
}
