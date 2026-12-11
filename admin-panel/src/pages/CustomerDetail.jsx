import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, formatDate, useApi, useConfirm } from '../ui.jsx';

export default function CustomerDetail() {
  const { id } = useParams();
  const { data: u, error, reload } = useApi(`/admin/users/${id}`);
  const { can } = useSession();
  const [confirm, dialog] = useConfirm();
  if (error) return <ErrorNote error={error} />;
  if (!u) return <div className="muted">Loading…</div>;

  const suspended = u.status === 'suspended';
  const setStatus = (status) =>
    confirm({
      title: status === 'suspended' ? `Suspend ${u.name ?? 'this user'}?` : `Reactivate ${u.name ?? 'this user'}?`,
      message: status === 'suspended' ? 'They are signed out everywhere and cannot sign in until reactivated.' : 'They can sign in again.',
      confirmLabel: status === 'suspended' ? 'Suspend' : 'Reactivate',
      reason: 'required',
      danger: status === 'suspended',
      onConfirm: async (reason) => {
        await api.patch(`/admin/users/${id}/status`, { status, reason });
        reload();
      },
    });

  return (
    <div className="stack">
      {dialog}
      <div className="page-head">
        <div>
          <Link to="/customers" className="small">← Customers</Link>
          <h1 className="row">{u.name ?? 'Unnamed'} <Badge value={u.status} /></h1>
        </div>
        {can('users.manage') && u.status !== 'deleted' && (
          <button className={suspended ? 'primary' : 'danger'} onClick={() => setStatus(suspended ? 'active' : 'suspended')}>
            {suspended ? 'Reactivate' : 'Suspend'}
          </button>
        )}
      </div>
      <div className="grid-2">
        <section className="card">
          <h2>Account</h2>
          <dl className="kv">
            <dt>Phone</dt><dd>{u.phone ?? '—'}</dd>
            <dt>Email</dt><dd>{u.email ?? '—'}</dd>
            <dt>City</dt><dd>{[u.locality, u.city].filter(Boolean).join(', ') || '—'}</dd>
            <dt>Roles</dt><dd>{u.roles?.join(', ')}</dd>
            <dt>Joined</dt><dd>{formatDate(u.createdAt)}</dd>
            <dt>Last active</dt><dd>{formatDate(u.lastLoginAt)}</dd>
            {u.statusReason && (<><dt>Status reason</dt><dd>{u.statusReason}</dd></>)}
            <dt>Bookings</dt><dd>{u.bookingCount}</dd>
            {u.vendor && (<><dt>Vendor</dt><dd><Link to={`/vendors/${u.vendor._id}`}>{u.vendor.businessName}</Link> <Badge value={u.vendor.status} /></dd></>)}
          </dl>
        </section>
        <section className="card">
          <h2>Pets ({u.pets.length})</h2>
          {u.pets.length === 0 ? (
            <div className="empty">No pets</div>
          ) : (
            <ul className="stack" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {u.pets.map((p) => (
                <li key={p._id}>
                  <strong>{p.name}</strong> <span className="small muted">{[p.species, p.breed].filter(Boolean).join(', ')}{p.archivedAt ? ' · archived' : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
