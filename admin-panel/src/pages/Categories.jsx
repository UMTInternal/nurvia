import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Table, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const KINDS = { vendor: 'Vendor types', service: 'Service types', product: 'Product categories (Phase 2)' };
const slugify = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export default function Categories() {
  const { can } = useSession();
  const [filters, setFilter] = useFilters({ kind: 'vendor' });
  const { data, error, reload } = useApi('/admin/categories', { kind: filters.kind });
  const [name, setName] = useState('');
  const [actionError, setActionError] = useState(null);
  const editable = can('categories.manage');
  const [editing, setEditing] = useState(null);

  const run = async (fn) => {
    setActionError(null);
    try {
      await fn();
      reload();
    } catch (err) {
      setActionError(err);
    }
  };

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post('/admin/categories', { kind: filters.kind, name: name.trim(), slug: slugify(name), sortOrder: data?.length ?? 0 });
      setName('');
    });
  };

  return (
    <div>
      <div className="page-head">
        <h1>Categories</h1>
      </div>
      <div className="tabs" role="tablist">
        {Object.entries(KINDS).map(([kind, label]) => (
          <button key={kind} role="tab" aria-selected={kind === filters.kind} className={`tab ${kind === filters.kind ? 'active' : ''}`} onClick={() => setFilter('kind', kind)}>
            {label}
          </button>
        ))}
      </div>
      <ErrorNote error={error ?? actionError} />
      <div className="card stack">
        {editable && (
          <form className="row" onSubmit={add}>
            <input placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} aria-label="New category name" />
            <button className="primary" disabled={!slugify(name)}>
              Add
            </button>
            {name && <span className="small muted mono">{slugify(name)}</span>}
          </form>
        )}
        <Table
          rows={data}
          empty="No categories yet"
          columns={[
            { label: 'Name', render: (c) => c.name },
            { label: 'Slug', render: (c) => <span className="mono">{c.slug}</span> },
            { label: 'Order', num: true, render: (c) => c.sortOrder },
            { label: 'Status', render: (c) => <Badge value={c.active ? 'active' : 'hidden'} /> },
            ...(editable
              ? [
                  {
                    label: 'Actions',
                    render: (c) => (
                      <div className="row">
                        <button onClick={() => setEditing(c)}>Edit</button>
                        <button onClick={() => run(() => api.patch(`/admin/categories/${c._id}`, { active: !c.active }))}>{c.active ? 'Hide' : 'Show'}</button>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </div>
      {editing && <CategoryEditor category={editing} all={data ?? []} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

const MAX_DEPTH = 3;

function CategoryEditor({ category, all, onClose, onSaved }) {
  const byId = new Map(all.map((c) => [c._id, c]));
  const depthOf = (c) => {
    let d = 1;
    for (let p = byId.get(c.parent); p && d < 10; p = byId.get(p.parent)) d++;
    return d;
  };
  const isDescendant = (c) => {
    for (let p = c; p; p = byId.get(p.parent)) if (p._id === category._id) return true;
    return false;
  };
  // A parent must be the same kind, not the category itself or below it, and leave this one within 3 levels.
  const parents = all.filter((c) => c.kind === category.kind && !isDescendant(c) && depthOf(c) < MAX_DEPTH);
  const [form, setForm] = useState({
    name: category.name,
    parent: category.parent ?? '',
    icon: category.icon ?? '',
    sortOrder: category.sortOrder ?? 0,
    returnWindowDays: category.returnWindowDays ?? '',
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setError(null);
    const sortOrder = Number(form.sortOrder);
    const days = form.returnWindowDays === '' ? null : Number(form.returnWindowDays);
    if (!Number.isInteger(sortOrder)) return setError(new Error('Order must be a whole number'));
    if (days !== null && !(Number.isInteger(days) && days >= 0 && days <= 60)) return setError(new Error('Return window must be a whole number of days from 0 to 60'));
    setBusy(true);
    try {
      await api.patch(`/admin/categories/${category._id}`, {
        name: form.name.trim(),
        icon: form.icon.trim(),
        sortOrder,
        parent: form.parent || null,
        ...(category.kind === 'product' && { returnWindowDays: days }),
      });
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
        <h2>Edit {category.name}</h2>
        <label className="field">
          Name
          <input value={form.name} onChange={set('name')} required maxLength={80} autoFocus />
        </label>
        <div className="grid-fields">
          <label className="field">
            Parent (up to {MAX_DEPTH} levels)
            <select value={form.parent} onChange={set('parent')}>
              <option value="">None (top level)</option>
              {parents.map((c) => (
                <option key={c._id} value={c._id}>
                  {'– '.repeat(depthOf(c) - 1)}
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Order
            <input type="number" step={1} value={form.sortOrder} onChange={set('sortOrder')} required />
          </label>
        </div>
        <label className="field">
          Icon
          <input value={form.icon} onChange={set('icon')} maxLength={200} placeholder="Icon name or image URL" />
        </label>
        {category.kind === 'product' && (
          <label className="field">
            Return window (days after delivery, 0 means not returnable)
            <input type="number" min={0} max={60} step={1} value={form.returnWindowDays} onChange={set('returnWindowDays')} placeholder="Default" />
          </label>
        )}
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => dialog.current.close()}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save category'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
