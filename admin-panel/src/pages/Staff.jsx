import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, ago, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const PANEL_ROLES = ['staff', 'admin', 'super_admin'];
const ELEVATED = ['admin', 'super_admin'];
// Individually grantable permissions (backend/src/common/roles.js).
const PERMISSIONS = [
  'users.read', 'users.manage', 'staff.manage', 'vendors.read', 'vendors.review', 'categories.manage', 'bookings.read', 'bookings.manage',
  'payments.read', 'orders.read', 'orders.manage', 'marketing.manage', 'finance.manage', 'plans.manage', 'nfc.manage', 'content.moderate',
  'reports.manage', 'support.manage', 'announcements.send', 'analytics.read', 'audit.read', 'tenants.manage', 'platform.configure',
];
const label = (r) => r.replace('_', ' ');

export default function Staff() {
  const [filters, setFilter] = useFilters({ role: 'staff' });
  const { data, error, loading, reload } = useApi('/admin/users', filters);
  const { session, can } = useSession();
  const isSuper = session?.user?.roles?.includes('super_admin');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  if (!can('staff.manage') && !can('users.read')) return <ErrorNote error={{ message: 'You do not have access to this page' }} />;

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Staff &amp; admins</h1>
        {can('staff.manage') && (
          <button className="primary" onClick={() => setCreating(true)}>
            <Plus size={16} /> New staff member
          </button>
        )}
      </div>
      <div className="filters">
        <select value={filters.role} onChange={(e) => setFilter('role', e.target.value)} aria-label="Role">
          {PANEL_ROLES.map((r) => (
            <option key={r} value={r}>
              {label(r)}
            </option>
          ))}
        </select>
        <input type="search" placeholder="Name or email" defaultValue={filters.q} onKeyDown={(e) => e.key === 'Enter' && setFilter('q', e.currentTarget.value)} aria-label="Search" />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No one with this role"
          columns={[
            { label: 'Name', render: (u) => <><strong>{u.name ?? '—'}</strong><div className="small muted">{u.email ?? u.phone ?? '—'}</div></> },
            { label: 'Panel roles', render: (u) => u.roles.filter((r) => PANEL_ROLES.includes(r)).map(label).join(', ') },
            { label: 'Last active', render: (u) => (u.lastLoginAt ? ago(u.lastLoginAt) : '—') },
            { label: 'Status', render: (u) => <Badge value={u.status} /> },
            {
              label: 'Actions',
              render: (u) => {
                const own = String(u._id) === String(session?.user?._id);
                const blocked = !isSuper && u.roles.some((r) => ELEVATED.includes(r));
                return can('staff.manage') && !own && !blocked ? <button onClick={() => setEditing(u)}>Edit roles</button> : <span className="small muted">{own ? 'You' : '—'}</span>;
              },
            },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
      {creating && <CreateStaff isSuper={isSuper} onClose={() => setCreating(false)} onSaved={reload} />}
      {editing && <EditRoles user={editing} isSuper={isSuper} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function useModal(onClose) {
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);
  return [dialog, onClose];
}

function CreateStaff({ isSuper, onClose, onSaved }) {
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'staff' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dialog] = useModal(onClose);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/admin/users/staff', { ...form, name: form.name.trim() });
      onSaved();
      dialog.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog ref={dialog} onClose={onClose} style={{ width: 'min(480px, calc(100vw - 32px))' }}>
      <form className="stack" onSubmit={save}>
        <h2>New staff member</h2>
        <label className="field">Name<input value={form.name} onChange={set('name')} required maxLength={120} autoFocus /></label>
        <label className="field">Email<input type="email" value={form.email} onChange={set('email')} required /></label>
        <label className="field">Temporary password (12+ characters)<input type="password" value={form.password} onChange={set('password')} required minLength={12} maxLength={200} autoComplete="new-password" /></label>
        <label className="field">
          Role
          <select value={form.role} onChange={set('role')}>
            <option value="staff">staff</option>
            {isSuper && <option value="admin">admin</option>}
          </select>
        </label>
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => dialog.current.close()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Creating…' : 'Create'}</button>
        </div>
      </form>
    </dialog>
  );
}

function EditRoles({ user, isSuper, onClose, onSaved }) {
  const { data: full, error: loadError } = useApi(`/admin/users/${user._id}`);
  const [roles, setRoles] = useState(null);
  const [perms, setPerms] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dialog] = useModal(onClose);
  const panel = roles ?? user.roles.filter((r) => PANEL_ROLES.includes(r));
  const extra = perms ?? full?.permissions ?? [];
  const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.put(`/admin/users/${user._id}/roles`, { panelRoles: panel, permissions: extra });
      onSaved();
      dialog.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog ref={dialog} onClose={onClose} style={{ width: 'min(560px, calc(100vw - 32px))' }}>
      <form className="stack" onSubmit={save}>
        <h2>Roles for {user.name ?? user.email}</h2>
        <fieldset className="stack" style={{ border: 0, padding: 0 }}>
          <legend className="small muted">Panel roles</legend>
          {PANEL_ROLES.map((r) => {
            const locked = ELEVATED.includes(r) && !isSuper;
            return (
              <label key={r} className="choice">
                <input type="checkbox" checked={panel.includes(r)} disabled={locked} onChange={() => setRoles(toggle(panel, r))} /> {label(r)}
                {locked && <span className="small muted"> (super admin only)</span>}
              </label>
            );
          })}
        </fieldset>
        <fieldset className="stack" style={{ border: 0, padding: 0 }}>
          <legend className="small muted">Extra permissions, on top of the roles</legend>
          <div className="grid-fields">
            {PERMISSIONS.map((p) => (
              <label key={p} className="choice">
                <input type="checkbox" checked={extra.includes(p)} disabled={!full} onChange={() => setPerms(toggle(extra, p))} /> <span className="mono small">{p}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <ErrorNote error={error ?? loadError} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => dialog.current.close()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || !full}>{busy ? 'Saving…' : 'Save roles'}</button>
        </div>
      </form>
    </dialog>
  );
}
