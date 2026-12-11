import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, formatDate, useApi } from '../ui.jsx';
import { TICKET_STATUSES } from './SupportInbox.jsx';

export default function SupportTicket() {
  const { id } = useParams();
  const { session, can } = useSession();
  const { data: ticket, error, reload } = useApi(`/admin/support/tickets/${id}`);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const manage = can('support.manage');
  const myId = session?.user?._id ?? session?.user?.id;

  const run = async (fn, after) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      after?.();
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <Link to="/support" className="small">← Support inbox</Link>
          <h1>{ticket?.subject ?? 'Ticket'}</h1>
        </div>
        {ticket && <Badge value={ticket.status} />}
      </div>
      <ErrorNote error={error ?? actionError} />
      {ticket && (
        <>
          <section className="card stack">
            <div className="row small" style={{ gap: 16 }}>
              <span>Customer: <Link to={`/support?user=${ticket.user?._id}`}>{ticket.user?.name ?? '—'}</Link> {ticket.user?.phone}</span>
              <span>Assignee: {ticket.assignee?.name ?? 'Unassigned'}</span>
              <span className="muted">Opened {formatDate(ticket.createdAt)}</span>
            </div>
            {manage && (
              <div className="row">
                <label className="row small muted">
                  Status
                  <select value={ticket.status} disabled={busy} onChange={(e) => run(() => api.patch(`/admin/support/tickets/${id}`, { status: e.target.value }))}>
                    {TICKET_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
                {myId && String(ticket.assignee?._id) !== String(myId) && (
                  <button disabled={busy} onClick={() => run(() => api.patch(`/admin/support/tickets/${id}`, { assignee: myId }))}>Assign to me</button>
                )}
                {ticket.assignee && (
                  <button disabled={busy} onClick={() => run(() => api.patch(`/admin/support/tickets/${id}`, { assignee: null }))}>Unassign</button>
                )}
              </div>
            )}
          </section>

          <section className="card stack" aria-label="Conversation">
            {ticket.messages?.map((m) => (
              <div key={m._id} className="notice" style={{ marginLeft: m.from === 'support' ? 40 : 0, marginRight: m.from === 'support' ? 0 : 40 }}>
                <div className="small muted">
                  {m.from === 'support' ? `Support${m.author?.name ? ` · ${m.author.name}` : ''}` : 'Customer'} · {formatDate(m.createdAt)}
                </div>
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
              </div>
            ))}
          </section>

          {manage && (
            <form
              className="card stack"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => api.post(`/admin/support/tickets/${id}/replies`, { message: message.trim() }), () => setMessage(''));
              }}
            >
              <label className="field">
                Reply to customer
                <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={4000} required rows={4} />
              </label>
              <p className="small muted" style={{ margin: 0 }}>Sending a reply notifies the customer and sets the ticket to pending.</p>
              <div><button className="primary" type="submit" disabled={busy || !message.trim()}>{busy ? 'Sending…' : 'Send reply'}</button></div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
