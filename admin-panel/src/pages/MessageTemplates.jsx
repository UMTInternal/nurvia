import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { Badge, ErrorNote, Pager, Table, useApi, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const CHANNELS = ['whatsapp', 'sms'];
const EMPTY = { key: '', channel: 'whatsapp', name: '', body: '', providerTemplateId: '', active: true };

export default function MessageTemplates() {
  const [filters, setFilter] = useFilters();
  const { data, error, loading, reload } = useApi('/admin/message-templates', filters);
  const [editing, setEditing] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [confirm, confirmDialog] = useConfirm();

  return (
    <div className="stack">
      {confirmDialog}
      <div className="page-head">
        <h1>Message templates</h1>
        <button className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> New template
        </button>
      </div>
      <div className="notice small">
        <strong>Templates are stored but not sent yet.</strong> WhatsApp and SMS sending is not connected, so saving a template only keeps the text and provider template id for later.
      </div>
      <div className="filters">
        <select value={filters.channel ?? ''} onChange={(e) => setFilter('channel', e.target.value)} aria-label="Channel">
          <option value="">Any channel</option>
          {CHANNELS.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select value={filters.active ?? ''} onChange={(e) => setFilter('active', e.target.value)} aria-label="Active">
          <option value="">Active and inactive</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </select>
      </div>
      <ErrorNote error={error ?? actionError} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No templates match these filters"
          columns={[
            { label: 'Key', render: (t) => <><strong className="mono">{t.key}</strong><div className="small muted">{t.name}</div></> },
            { label: 'Channel', render: (t) => <span className="ov-chip">{t.channel}</span> },
            { label: 'Body', render: (t) => <span className="small">{t.body.length > 90 ? `${t.body.slice(0, 90)}…` : t.body}</span> },
            { label: 'Provider id', render: (t) => <span className="mono small">{t.providerTemplateId ?? '—'}</span> },
            { label: 'Active', render: (t) => <Badge value={t.active ? 'active' : 'hidden'} /> },
            {
              label: 'Actions',
              render: (t) => (
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <button onClick={() => setEditing(t)}>Edit</button>
                  <button
                    className="danger"
                    onClick={() =>
                      confirm({
                        title: `Delete ${t.key} (${t.channel})?`,
                        message: 'The stored template is removed. Nothing is sent either way.',
                        confirmLabel: 'Delete',
                        danger: true,
                        onConfirm: async () => {
                          setActionError(null);
                          await api.delete(`/admin/message-templates/${t._id}`);
                          reload();
                        },
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              ),
            },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
      {editing && <TemplateEditor template={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function TemplateEditor({ template, onClose, onSaved }) {
  const isNew = !template._id;
  const [form, setForm] = useState(() => (isNew ? EMPTY : { key: template.key, channel: template.channel, name: template.name, body: template.body, providerTemplateId: template.providerTemplateId ?? '', active: template.active }));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { key: form.key.trim(), channel: form.channel, name: form.name.trim(), body: form.body.trim(), providerTemplateId: form.providerTemplateId.trim() || null, active: form.active };
    try {
      if (isNew) await api.post('/admin/message-templates', body);
      else await api.patch(`/admin/message-templates/${template._id}`, body);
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
        <h2>{isNew ? 'New template' : `Edit ${template.key}`}</h2>
        <p className="small muted" style={{ margin: 0 }}>Stored only. Nothing is sent from this template yet.</p>
        <div className="grid-fields">
          <label className="field">
            Key
            <input className="mono" value={form.key} onChange={set('key')} required pattern="[a-z0-9_.\-]{2,60}" title="Lower-case letters, digits, dots, dashes or underscores" placeholder="order.shipped" />
          </label>
          <label className="field">
            Channel
            <select value={form.channel} onChange={set('channel')}>
              {CHANNELS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          Name
          <input value={form.name} onChange={set('name')} required minLength={2} maxLength={120} />
        </label>
        <label className="field">
          Message body
          <textarea value={form.body} onChange={set('body')} required maxLength={4000} rows={6} />
        </label>
        <label className="field">
          Provider template id (optional)
          <input value={form.providerTemplateId} onChange={set('providerTemplateId')} maxLength={120} />
        </label>
        <label className="choice">
          <input type="checkbox" checked={form.active} onChange={set('active')} /> Active
        </label>
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => dialog.current.close()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create template' : 'Save changes'}</button>
        </div>
      </form>
    </dialog>
  );
}
