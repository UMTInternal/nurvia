import { useState } from 'react';
import { api } from '../api.js';
import { ErrorNote, Pager, Table, formatDate, useApi, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const STATUSES = ['accepted', 'failed', 'skipped', 'unknown'];
const REASONS = ['user_not_found', 'account_inactive', 'opted_out', 'topic_off', 'no_device', 'provider_console', 'provider_unknown'];
const label = (v) => v.replaceAll('_', ' ');

const AUDIENCES = { all: 'Everyone', pet_parents: 'Pet parents', vendors: 'Vendors' };

export default function Announcements() {
  const [filters, setFilter] = useFilters();
  const { data, error, reload } = useApi('/admin/announcements', filters);
  const [form, setForm] = useState({ title: '', body: '', audience: 'all' });
  const [confirm, dialog] = useConfirm();
  const [selected, setSelected] = useState(null);
  const [log, setLog] = useState({ status: '', reason: '', from: '', to: '', page: 1 });
  const setLogFilter = (k) => (e) => setLog((l) => ({ ...l, [k]: e.target.value, page: 1 }));
  const { data: logData, error: logError } = useApi('/admin/announcements/delivery-log', {
    status: log.status,
    reason: log.reason,
    announcement: selected?._id,
    from: log.from && new Date(`${log.from}T00:00:00+05:30`).toISOString(),
    to: log.to && new Date(`${log.to}T23:59:59.999+05:30`).toISOString(),
    page: log.page,
  });
  const { data: totals, error: totalsError } = useApi(selected ? `/admin/announcements/${selected._id}/delivery` : null, undefined, { enabled: Boolean(selected) });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const send = (e) => {
    e.preventDefault();
    confirm({
      title: `Send to ${AUDIENCES[form.audience].toLowerCase()}?`,
      message: 'Every matching user gets an in-app notification and a push notification. This cannot be undone.',
      confirmLabel: 'Send',
      onConfirm: async () => {
        await api.post('/admin/announcements', form);
        setForm({ title: '', body: '', audience: 'all' });
        reload();
      },
    });
  };

  return (
    <div className="stack">
      {dialog}
      <div className="page-head">
        <h1>Announcements</h1>
      </div>
      <form className="card stack" onSubmit={send} style={{ maxWidth: 640 }}>
        <h2>New announcement</h2>
        <label className="field">
          Title
          <input value={form.title} onChange={set('title')} required minLength={3} maxLength={120} />
        </label>
        <label className="field">
          Message
          <textarea value={form.body} onChange={set('body')} required minLength={3} maxLength={2000} />
        </label>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <label className="row small">
            Audience
            <select value={form.audience} onChange={set('audience')}>
              {Object.entries(AUDIENCES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <button className="primary">Send…</button>
        </div>
      </form>
      <ErrorNote error={error} />
      <section className="card">
        <h2>Sent</h2>
        <Table
          rows={data?.items}
          empty="No announcements sent yet"
          columns={[
            { label: 'Announcement', render: (a) => <><strong>{a.title}</strong><div className="small muted">{a.body}</div></> },
            { label: 'Audience', render: (a) => AUDIENCES[a.audience] },
            { label: 'Recipients', num: true, render: (a) => a.recipientCount?.toLocaleString('en-IN') ?? '—' },
            { label: 'Sent by', render: (a) => a.sentBy?.name ?? '—' },
            { label: 'When', render: (a) => formatDate(a.createdAt) },
            { label: 'Delivery', render: (a) => <button className="link" onClick={() => setSelected(a)}>View</button> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </section>
      {selected && (
        <section className="card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>Delivery totals: {selected.title}</h2>
            <button onClick={() => setSelected(null)}>Clear</button>
          </div>
          <ErrorNote error={totalsError} />
          {totals && (
            <>
              <div className="small muted">
                {totals.logged.toLocaleString('en-IN')} logged of {totals.recipientCount?.toLocaleString('en-IN') ?? '—'} recipients · log kept {totals.retentionDays} days
              </div>
              <Table
                rows={Object.entries(totals.channels).map(([channel, t]) => ({ _id: channel, channel, ...t }))}
                columns={[
                  { label: 'Channel', render: (t) => t.channel },
                  ...STATUSES.map((st) => ({ label: label(st), num: true, render: (t) => t[st].toLocaleString('en-IN') })),
                  { label: 'Devices accepted', num: true, render: (t) => `${t.acceptedDevices} / ${t.devices}` },
                  { label: 'Skipped because', render: (t) => Object.entries(t.skipReasons).map(([r, c]) => `${label(r)}: ${c}`).join(', ') || '—' },
                  { label: 'Errors', render: (t) => Object.entries(t.errorCodes).map(([r, c]) => `${r}: ${c}`).join(', ') || '—' },
                ]}
              />
            </>
          )}
        </section>
      )}
      <section className="card stack">
        <h2>Delivery log{selected ? ` for “${selected.title}”` : ''}</h2>
        <div className="filters">
          <select value={log.status} onChange={setLogFilter('status')} aria-label="Status">
            <option value="">Any status</option>
            {STATUSES.map((v) => <option key={v} value={v}>{label(v)}</option>)}
          </select>
          <select value={log.reason} onChange={setLogFilter('reason')} aria-label="Skip reason">
            <option value="">Any skip reason</option>
            {REASONS.map((v) => <option key={v} value={v}>{label(v)}</option>)}
          </select>
          <input type="date" value={log.from} onChange={setLogFilter('from')} aria-label="From date" />
          <input type="date" value={log.to} onChange={setLogFilter('to')} aria-label="To date" />
        </div>
        <ErrorNote error={logError} />
        <Table
          rows={logData?.items}
          empty="No push deliveries logged"
          columns={[
            { label: 'When', render: (l) => formatDate(l.createdAt) },
            { label: 'User', render: (l) => l.user?.name ?? '—' },
            { label: 'Type', render: (l) => <span className="mono small">{l.type}</span> },
            { label: 'Channel', render: (l) => l.channel },
            { label: 'Status', render: (l) => label(l.status) },
            { label: 'Reason', render: (l) => (l.reason ? label(l.reason) : l.errorCode ?? '') },
            { label: 'Devices', num: true, render: (l) => `${l.acceptedDevices ?? 0} / ${l.devices ?? 0}` },
          ]}
        />
        <Pager data={logData} onPage={(p) => setLog((l) => ({ ...l, page: p }))} />
      </section>
    </div>
  );
}
