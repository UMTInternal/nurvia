import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Table, formatDate, formatRupees, useApi, useConfirm } from '../ui.jsx';

// Refund dialog: blank amount refunds everything paid; otherwise a partial amount in rupees.
function RefundDialog({ booking, onClose, onDone }) {
  const ref = useRef(null);
  const paid = booking.payment.amountPaise;
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => ref.current?.showModal(), []);
  const paise = amount === '' ? undefined : Math.round(Number(amount) * 100);

  const submit = async (e) => {
    e.preventDefault();
    if (paise !== undefined && !(paise > 0 && paise <= paid)) return setError(new Error(`Enter an amount above ₹0 and up to ${formatRupees(paid)}`));
    setBusy(true);
    setError(null);
    try {
      await api.post(`/admin/bookings/${booking._id}/actions`, { action: 'refund', reason: reason.trim(), ...(paise !== undefined && paise < paid && { amountPaise: paise }) });
      ref.current.close();
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog ref={ref} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <h2>Refund {paise ? formatRupees(Math.min(paise, paid)) : formatRupees(paid)}?</h2>
        <p className="muted">Leave the amount empty to refund the full {formatRupees(paid)} paid. This cannot be undone.</p>
        <label className="field">
          Partial refund amount in ₹ (optional, up to {formatRupees(paid)})
          <input type="number" min="0.01" max={paid / 100} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className="field">
          Reason
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} />
        </label>
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => ref.current.close()}>
            Cancel
          </button>
          <button type="submit" className="danger" disabled={busy}>
            Issue refund
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function BookingDetail() {
  const { id } = useParams();
  const { data: b, error, reload } = useApi(`/admin/bookings/${id}`);
  const { can } = useSession();
  const [confirm, dialog] = useConfirm();
  const [refunding, setRefunding] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!b) return <div className="muted">Loading…</div>;

  // Cancel or refund on the customer's behalf. The reason is kept in the audit log.
  const act = (action, options) =>
    confirm({
      ...options,
      reason: 'required',
      danger: true,
      onConfirm: async (reason) => {
        await api.post(`/admin/bookings/${id}/actions`, { action, reason });
        reload();
      },
    });
  const canCancel = can('bookings.manage') && ['pending', 'accepted'].includes(b.status);
  const canRefund = can('bookings.manage') && b.payment?.status === 'paid';

  return (
    <div className="stack">
      {dialog}
      {refunding && <RefundDialog booking={b} onClose={() => setRefunding(false)} onDone={reload} />}
      <div className="page-head">
        <div>
          <Link to="/bookings" className="small">
            ← Bookings
          </Link>
          <h1 className="row">
            Booking <span className="mono" style={{ fontSize: 18 }}>{b.code}</span> <Badge value={b.status} />
          </h1>
        </div>
        {(canCancel || canRefund) && (
          <div className="row">
            {canCancel && (
              <button
                className="danger"
                onClick={() =>
                  act('cancel', {
                    title: `Cancel booking ${b.code}?`,
                    message: 'The customer and the vendor are told. A paid booking is refunded in full.',
                    confirmLabel: 'Cancel booking',
                  })
                }
              >
                Cancel booking
              </button>
            )}
            {canRefund && (
              <button
                className="danger"
                onClick={() => setRefunding(true)}
              >
                Refund
              </button>
            )}
          </div>
        )}
      </div>
      <div className="grid-2">
        <section className="card">
          <h2>Appointment</h2>
          <dl className="kv">
            <dt>When</dt>
            <dd>
              {formatDate(b.scheduledAt)} – {new Date(b.endsAt).toLocaleTimeString('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' })}
            </dd>
            <dt>Service</dt>
            <dd>
              {b.serviceSnapshot?.name} · {b.serviceSnapshot?.durationMin} min · {b.serviceSnapshot?.mode?.replace('_', ' ')}
            </dd>
            <dt>Vendor</dt>
            <dd>
              <Link to={`/vendors/${b.vendor?._id}`}>{b.vendor?.businessName}</Link> · {b.vendor?.phone ?? '—'}
            </dd>
            <dt>Customer</dt>
            <dd>
              {b.user?.name ?? 'Unnamed'} · {b.user?.phone ?? b.user?.email}
            </dd>
            <dt>Pet</dt>
            <dd>
              {b.pet?.name} ({[b.pet?.species, b.pet?.breed].filter(Boolean).join(', ')})
            </dd>
            <dt>Notes</dt>
            <dd>{b.notes || '—'}</dd>
            <dt>Booked</dt>
            <dd>{formatDate(b.createdAt)}</dd>
          </dl>
        </section>
        <section className="card">
          <h2>Payment</h2>
          <dl className="kv">
            <dt>Status</dt>
            <dd>
              <Badge value={b.payment?.status} />
            </dd>
            <dt>Amount</dt>
            <dd>{formatRupees(b.payment?.amountPaise ?? b.serviceSnapshot?.pricePaise)}</dd>
            <dt>Gateway</dt>
            <dd>{b.payment?.gateway ?? '—'}</dd>
            <dt>Order</dt>
            <dd className="mono">{b.payment?.orderId ?? '—'}</dd>
            <dt>Payment</dt>
            <dd className="mono">{b.payment?.paymentId ?? '—'}</dd>
            <dt>Paid</dt>
            <dd>{formatDate(b.payment?.paidAt)}</dd>
            <dt>Refund</dt>
            <dd>
              <span className="mono">{b.payment?.refundId ?? '—'}</span> {b.payment?.refundedAt && `· ${formatDate(b.payment.refundedAt)}`}
            </dd>
            {b.payment?.failureReason && (
              <>
                <dt>Failure</dt>
                <dd>{b.payment.failureReason}</dd>
              </>
            )}
          </dl>
        </section>
      </div>
      <section className="card">
        <h2>Status history</h2>
        <Table
          rows={b.statusHistory}
          rowKey={(h) => `${h.at}-${h.action}`}
          columns={[
            { label: 'When', render: (h) => formatDate(h.at) },
            { label: 'Action', render: (h) => h.action?.replace('_', ' ') },
            { label: 'Status', render: (h) => <Badge value={h.status} /> },
            { label: 'By', render: (h) => h.by?.name ?? '—' },
            { label: 'Note', render: (h) => h.note ?? '' },
          ]}
        />
      </section>
    </div>
  );
}
