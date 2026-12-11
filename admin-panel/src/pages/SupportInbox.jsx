import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal, SearchBox, Select, TabBar, field } from '../adminKit.jsx';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, ago, formatDate, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

export const TICKET_STATUSES = ['open', 'pending', 'resolved', 'closed'];
export const FEEDBACK_STATUSES = ['new', 'reviewed', 'archived'];
export const FEEDBACK_CATEGORIES = ['app', 'booking', 'shop', 'community', 'other'];

const TABS = [
  ['tickets', 'Tickets'],
  ['feedback', 'Feedback'],
];

export default function SupportInbox() {
  const [filters, setFilter] = useFilters();
  const tab = filters.tab === 'feedback' ? 'feedback' : 'tickets';

  return (
    <div>
      <div className="page-head">
        <h1>Support inbox</h1>
      </div>
      <TabBar
        tabs={TABS}
        value={tab}
        onChange={(next) =>
          setFilter({
            tab: next === 'tickets' ? '' : next,
            status: '',
            category: '',
            rating: '',
            assignee: '',
            user: '',
            q: '',
          })
        }
      />
      {tab === 'tickets' ? (
        <TicketsTab filters={filters} setFilter={setFilter} />
      ) : (
        <FeedbackTab filters={filters} setFilter={setFilter} />
      )}
    </div>
  );
}

function TicketsTab({ filters, setFilter }) {
  const { data, error, loading } = useApi('/admin/support/tickets', {
    page: filters.page,
    status: filters.status,
    assignee: filters.assignee,
    user: filters.user,
    q: filters.q,
  });

  return (
    <>
      <div className="filters">
        <SearchBox label="Search subject" defaultValue={filters.q} onSearch={(v) => setFilter('q', v)} />
        <Select label="Status" value={filters.status} onChange={(v) => setFilter('status', v)} options={TICKET_STATUSES} />
        <select value={['me', 'none'].includes(filters.assignee) ? filters.assignee : ''} onChange={(e) => setFilter('assignee', e.target.value)} aria-label="Assignee">
          <option value="">Anyone</option>
          <option value="me">Assigned to me</option>
          <option value="none">Unassigned</option>
        </select>
        {filters.user && <button onClick={() => setFilter('user', '')}>Customer filter ✕</button>}
        {filters.assignee && !['me', 'none'].includes(filters.assignee) && <button onClick={() => setFilter('assignee', '')}>Agent filter ✕</button>}
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No tickets match these filters"
          columns={[
            { label: 'Subject', render: (t) => <Link to={`/support/${t._id}`}>{t.subject}</Link> },
            { label: 'Customer', render: (t) => <>{t.user?.name ?? '—'}<div className="small muted">{t.user?.phone ?? t.user?.email}</div></> },
            { label: 'Status', render: (t) => <Badge value={t.status} /> },
            { label: 'Assignee', render: (t) => t.assignee?.name ?? <span className="muted">Unassigned</span> },
            { label: 'Last message', render: (t) => <span title={formatDate(t.lastMessageAt)}>{ago(t.lastMessageAt)}</span> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
    </>
  );
}

function FeedbackTab({ filters, setFilter }) {
  const { can } = useSession();
  const manage = can('support.manage');
  const { data, error, loading, reload } = useApi('/admin/support/feedback', {
    page: filters.page,
    status: filters.status,
    category: filters.category,
    rating: filters.rating,
  });
  const [editing, setEditing] = useState(null);

  const query = (filters.q ?? '').trim().toLowerCase();
  const rows = data?.items
    ? query
      ? data.items.filter((f) =>
          [f.message, f.staffNote, f.contextRoute, f.category, f.user?.name, f.user?.phone, f.user?.email]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(query)),
        )
      : data.items
    : null;

  return (
    <>
      <div className="filters">
        <SearchBox label="Search feedback" defaultValue={filters.q} onSearch={(v) => setFilter('q', v)} />
        <Select label="Status" value={filters.status} onChange={(v) => setFilter('status', v)} options={FEEDBACK_STATUSES} />
        <Select label="Category" value={filters.category} onChange={(v) => setFilter('category', v)} options={FEEDBACK_CATEGORIES} />
        <Select
          label="Rating"
          value={filters.rating}
          onChange={(v) => setFilter('rating', v)}
          options={[
            ['5', '5 stars'],
            ['4', '4 stars'],
            ['3', '3 stars'],
            ['2', '2 stars'],
            ['1', '1 star'],
          ]}
        />
        {filters.q && <button onClick={() => setFilter('q', '')}>Clear search ✕</button>}
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={rows}
          empty="No customer feedback matches these filters"
          columns={[
            {
              label: 'Customer',
              render: (f) => (
                <>
                  {f.user?.name ?? '—'}
                  <div className="small muted">{f.user?.phone ?? f.user?.email}</div>
                </>
              ),
            },
            {
              label: 'Category',
              render: (f) => (
                <>
                  <Badge value={f.category} />
                  {f.contextRoute && <div className="small muted mono">{f.contextRoute}</div>}
                </>
              ),
            },
            { label: 'Rating', num: true, render: (f) => (f.rating ? `${f.rating} / 5` : '—') },
            {
              label: 'Feedback',
              render: (f) => (
                <div style={{ maxWidth: 420 }}>
                  <div style={{ whiteSpace: 'pre-wrap' }}>{f.message}</div>
                  {f.staffNote && <div className="small muted" style={{ marginTop: 4 }}>Note: {f.staffNote}</div>}
                </div>
              ),
            },
            {
              label: 'Status',
              render: (f) => (
                <>
                  <Badge value={f.status} />
                  {f.reviewedBy && (
                    <div className="small muted">
                      {f.reviewedBy.name ?? f.reviewedBy.email}
                      {f.reviewedAt ? ` · ${ago(f.reviewedAt)}` : ''}
                    </div>
                  )}
                </>
              ),
            },
            { label: 'Submitted', render: (f) => <span title={formatDate(f.createdAt)}>{ago(f.createdAt)}</span> },
            ...(manage
              ? [{ label: 'Actions', render: (f) => <button onClick={() => setEditing(f)}>Review</button> }]
              : []),
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
      {editing && (
        <FeedbackReviewModal
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function FeedbackReviewModal({ item, onClose, onSaved }) {
  const [form, setForm] = useState({ status: item.status ?? 'new', staffNote: item.staffNote ?? '' });
  const bind = field(form, setForm);

  return (
    <Modal
      title="Review customer feedback"
      submitLabel="Save review"
      onClose={onClose}
      onSubmit={async () => {
        await api.patch(`/admin/support/feedback/${item._id}`, {
          status: form.status,
          staffNote: form.staffNote.trim() || null,
        });
        onSaved();
      }}
    >
      <div className="notice small stack" style={{ gap: 6 }}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span>
            <strong>{item.user?.name ?? 'Customer'}</strong>
            {item.user?.phone ? ` · ${item.user.phone}` : ''}
          </span>
          <span>
            <Badge value={item.category} />
            {item.rating ? ` · ${item.rating} / 5` : ''}
          </span>
        </div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{item.message}</div>
        {item.contextRoute && <div className="muted mono">Route: {item.contextRoute}</div>}
      </div>
      <label className="field">
        Status
        <select {...bind('status')}>
          {FEEDBACK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Staff note
        <textarea {...bind('staffNote')} maxLength={2000} placeholder="Internal note about follow-up or resolution" rows={4} />
      </label>
    </Modal>
  );
}
