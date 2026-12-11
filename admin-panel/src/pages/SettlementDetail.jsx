import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Table, formatDate, formatDay, formatRupees, useApi, useConfirm } from '../ui.jsx';
import { LINE_COLUMNS, TotalsTiles } from './Settlements.jsx';

export default function SettlementDetail() {
  const { id } = useParams();
  const { data: s, error, reload } = useApi(`/admin/finance/settlements/${id}`);
  const { can } = useSession();
  const [confirm, dialog] = useConfirm();
  const [paying, setPaying] = useState(false);
  if (error) return <ErrorNote error={error} />;
  if (!s) return <div className="muted">Loading…</div>;

  const bank = s.vendor?.seller?.bank;
  const net = formatRupees(s.totals?.netPaise);
  const canManage = can('finance.manage');
  const act = (action, body) => api.post(`/admin/finance/settlements/${id}/${action}`, body).then(reload);

  const approve = () =>
    confirm({
      title: `Approve ${s.code}?`,
      message: `${net} becomes payable to ${s.vendor?.businessName}. The vendor is sent the statement.`,
      reason: 'optional',
      confirmLabel: 'Approve',
      onConfirm: (note) => act('approve', { note }),
    });
  const voidIt = () =>
    confirm({
      title: `Void ${s.code}?`,
      message: `The ${s.totals?.lineCount ?? 0} lines (${net} net) are released and go into the next settlement run. This cannot be undone.`,
      reason: 'required',
      danger: true,
      confirmLabel: 'Void settlement',
      onConfirm: (note) => act('void', { note }),
    });

  return (
    <div className="stack">
      {dialog}
      {paying && <PayDialog settlement={s} onClose={() => setPaying(false)} onPaid={reload} />}
      <div className="page-head">
        <div>
          <Link to="/settlements" className="small">
            ← Settlements
          </Link>
          <h1 className="row">
            Settlement <span className="mono" style={{ fontSize: 18 }}>{s.code}</span> <Badge value={s.status} />
          </h1>
        </div>
        {canManage && ['draft', 'approved'].includes(s.status) && (
          <div className="row">
            {s.status === 'draft' && (
              <button className="primary" onClick={approve}>
                Approve
              </button>
            )}
            {s.status === 'approved' && (
              <button className="primary" onClick={() => setPaying(true)}>
                Mark paid
              </button>
            )}
            <button className="danger" onClick={voidIt}>
              Void
            </button>
          </div>
        )}
      </div>
      <TotalsTiles totals={s.totals} />
      <div className="grid-2">
        <section className="card">
          <h2>Settlement</h2>
          <dl className="kv">
            <dt>Vendor</dt>
            <dd>
              <Link to={`/vendors/${s.vendor?._id}`}>{s.vendor?.businessName ?? '—'}</Link>
            </dd>
            <dt>Period</dt>
            <dd>
              {formatDay(s.periodFrom)} – {formatDay(new Date(new Date(s.periodTo).getTime() - 1))}
            </dd>
            <dt>Created</dt>
            <dd>{formatDate(s.createdAt)}</dd>
            <dt>Note</dt>
            <dd>{s.note || '—'}</dd>
            <dt>Paid</dt>
            <dd>{formatDate(s.paidAt)}</dd>
            <dt>UTR</dt>
            <dd className="mono">{s.payoutReference ?? '—'}</dd>
          </dl>
        </section>
        <section className="card">
          <h2>Payout account</h2>
          {bank ? (
            <dl className="kv">
              <dt>Account name</dt>
              <dd>{bank.accountName ?? '—'}</dd>
              <dt>Account</dt>
              <dd className="mono">{bank.accountNumberLast4 ? `•••• ${bank.accountNumberLast4}` : '—'}</dd>
              <dt>IFSC</dt>
              <dd className="mono">{bank.ifsc ?? '—'}</dd>
            </dl>
          ) : (
            <div className="empty">This vendor has no bank account on file</div>
          )}
        </section>
      </div>
      <section className="card">
        <h2>Lines</h2>
        <Table rows={s.lines} rowKey={(l) => `${l.kind}-${l.ref}`} empty="No lines" columns={LINE_COLUMNS} />
      </section>
      <section className="card">
        <h2>Status history</h2>
        <Table
          rows={s.statusHistory}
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

// Marking paid records the bank transfer made outside Nurvia; it needs the UTR.
function PayDialog({ settlement: s, onClose, onPaid }) {
  const ref = useRef(null);
  const [utr, setUtr] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`/admin/finance/settlements/${s._id}/mark_paid`, { payoutReference: utr.trim(), note: note.trim() || undefined });
      onPaid();
      ref.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const bank = s.vendor?.seller?.bank;
  return (
    <dialog ref={ref} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <h2>Mark {s.code} paid?</h2>
        <p className="muted">
          Confirm you have transferred <strong>{formatRupees(s.totals?.netPaise)}</strong> to {s.vendor?.businessName}
          {bank?.accountNumberLast4 && ` (account •••• ${bank.accountNumberLast4}, ${bank.ifsc})`}. The vendor is told it has been paid.
        </p>
        <label className="field">
          Bank reference (UTR)
          <input className="mono" value={utr} onChange={(e) => setUtr(e.target.value)} required maxLength={60} autoFocus />
        </label>
        <label className="field">
          Note (optional)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </label>
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => ref.current.close()}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy || !utr.trim()}>
            {busy ? 'Saving…' : 'Mark paid'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
