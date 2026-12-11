import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { Modal, SearchBox, Select, TabBar, field, toList, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatDay, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const TABS = [['groups', 'Groups'], ['blogs', 'Care blogs'], ['care-teams', 'Care teams'], ['care-activity', 'Care activity'], ['sanctions', 'Sanctions']];
const CARE_LOG_TYPES = [
  'fed', 'water', 'vaccinated', 'rabies_vaccination', 'dewormed', 'sterilized', 'vet_visit', 'injury', 'medicine', 'treatment',
  'behaviour', 'document', 'sighting', 'missing', 'found', 'fostered', 'adopted', 'emergency', 'status_change', 'other',
];
const slugify = (v) => v.toLowerCase().replace(/[^a-z0-9-]/g, '-');

export default function Community() {
  const [filters, setFilter] = useFilters({ tab: 'groups' });
  const Tab = { groups: Groups, blogs: Blogs, 'care-teams': CareTeams, 'care-activity': CareActivity, sanctions: Sanctions }[filters.tab] ?? Groups;
  return (
    <div>
      <div className="page-head">
        <h1>Community</h1>
      </div>
      <TabBar tabs={TABS} value={filters.tab} onChange={(tab) => setFilter('tab', tab)} />
      <Tab />
    </div>
  );
}

const Card = ({ error, data, setParam, children }) => (
  <>
    <ErrorNote error={error} />
    <div className="card">
      {children}
      <Pager data={data} onPage={(p) => setParam('page', p)} />
    </div>
  </>
);

// ---- Groups ----

function Groups() {
  const { data, error, reload, params, setParam } = useList('/admin/community/groups');
  const [editing, setEditing] = useState(null);
  const [rules, setRules] = useState(null);
  const [members, setMembers] = useState(null);
  return (
    <div className="stack">
      <div className="filters">
        <SearchBox label="Search groups" onSearch={(v) => setParam('q', v)} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={['active', 'archived']} />
        <Select label="Visibility" value={params.visibility} onChange={(v) => setParam('visibility', v)} options={['public', 'approval']} />
        <button className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> New group
        </button>
      </div>
      <Card error={error} data={data} setParam={setParam}>
        <Table
          rows={data?.items}
          empty="No groups yet"
          columns={[
            { label: 'Group', render: (g) => <><strong>{g.name}</strong><div className="small muted mono">{g.slug}</div></> },
            { label: 'Topic / city', render: (g) => [g.topic, g.city].filter(Boolean).join(' · ') || '—' },
            { label: 'Joining', render: (g) => g.visibility },
            { label: 'Members', num: true, render: (g) => g.memberCount },
            { label: 'Status', render: (g) => <Badge value={g.status === 'active' ? 'active' : 'removed'} /> },
            {
              label: 'Actions',
              render: (g) => (
                <div className="row">
                  <button onClick={() => setEditing(g)}>Edit</button>
                  <button onClick={() => setRules(g)}>Rules</button>
                  <button onClick={() => setMembers(g)}>Members</button>
                </div>
              ),
            },
          ]}
        />
      </Card>
      {editing && <GroupModal group={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {rules && <RulesModal group={rules} onClose={() => setRules(null)} onSaved={reload} />}
      {members && <MembersModal group={members} onClose={() => setMembers(null)} onChanged={reload} />}
    </div>
  );
}

function GroupModal({ group, onClose, onSaved }) {
  const isNew = !group._id;
  const [form, setForm] = useState({
    slug: group.slug ?? '', name: group.name ?? '', city: group.city ?? '', topic: group.topic ?? '', description: group.description ?? '',
    coverUrl: group.coverUrl ?? '', visibility: group.visibility ?? 'public', status: group.status ?? 'active',
  });
  const f = field(form, setForm);
  const save = async () => {
    const body = { ...form, slug: slugify(form.slug.trim()), name: form.name.trim() };
    for (const k of ['city', 'topic', 'description', 'coverUrl']) if (!body[k].trim()) delete body[k];
    if (isNew) await api.post('/admin/community/groups', body);
    else await api.patch(`/admin/community/groups/${group._id}`, body);
    onSaved();
  };
  return (
    <Modal title={isNew ? 'New group' : `Edit ${group.name}`} onClose={onClose} onSubmit={save} submitLabel={isNew ? 'Create group' : 'Save changes'}>
      <div className="grid-fields">
        <label className="field">Name<input {...f('name')} required minLength={2} maxLength={120} /></label>
        <label className="field">Slug<input {...f('slug')} required minLength={2} maxLength={100} className="mono" /></label>
        <label className="field">Topic<input {...f('topic')} maxLength={80} /></label>
        <label className="field">City<input {...f('city')} maxLength={80} /></label>
        <label className="field">Joining<select {...f('visibility')}><option value="public">Open to everyone</option><option value="approval">Needs approval</option></select></label>
        <label className="field">Status<select {...f('status')}><option value="active">Active</option><option value="archived">Archived</option></select></label>
      </div>
      <label className="field">Description<textarea {...f('description')} maxLength={2000} /></label>
      <label className="field">Cover image URL<input {...f('coverUrl')} maxLength={500} /></label>
    </Modal>
  );
}

function RulesModal({ group, onClose, onSaved }) {
  const r = group.rules ?? {};
  const [form, setForm] = useState({ requirePostApproval: Boolean(r.requirePostApproval), maxPostsPerDay: r.maxPostsPerDay ?? 10, keywords: (r.blockedKeywords ?? []).join(', ') });
  const save = async () => {
    await api.put(`/admin/community/groups/${group._id}/rules`, {
      requirePostApproval: form.requirePostApproval,
      maxPostsPerDay: Number(form.maxPostsPerDay),
      blockedKeywords: toList(form.keywords),
    });
    onSaved();
  };
  return (
    <Modal title={`Rules for ${group.name}`} onClose={onClose} onSubmit={save}>
      <label className="choice"><input type="checkbox" checked={form.requirePostApproval} onChange={(e) => setForm({ ...form, requirePostApproval: e.target.checked })} /> Posts need approval</label>
      <label className="field">Max posts per member per day<input type="number" min={1} max={100} step={1} value={form.maxPostsPerDay} onChange={(e) => setForm({ ...form, maxPostsPerDay: e.target.value })} required /></label>
      <label className="field">Blocked keywords (comma separated)<textarea value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} /></label>
    </Modal>
  );
}

function MembersModal({ group, onClose, onChanged }) {
  const { data, error, reload, params, setParam } = useList(`/admin/community/groups/${group._id}/members`);
  const [confirm, dialog] = useConfirm();
  const review = (m, status, label) =>
    confirm({
      title: `${label} ${m.user?.name ?? 'this member'}?`,
      reason: status === 'approved' ? 'optional' : 'required',
      danger: status !== 'approved',
      confirmLabel: label,
      onConfirm: async (reason) => {
        await api.patch(`/admin/community/memberships/${m._id}`, { status, reason });
        reload();
        onChanged();
      },
    });
  const setRole = (m, role) =>
    confirm({
      title: `Make ${m.user?.name ?? 'member'} a ${role}?`,
      confirmLabel: 'Change role',
      onConfirm: async () => {
        await api.patch(`/admin/community/memberships/${m._id}`, { status: m.status === 'banned' || m.status === 'rejected' ? 'approved' : m.status, role });
        reload();
      },
    });
  return (
    <>
      {dialog}
      <Modal title={`Members of ${group.name}`} onClose={onClose} width={820}>
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={['pending', 'approved', 'rejected', 'banned']} />
        <ErrorNote error={error} />
        <Table
          rows={data?.items}
          empty="No members"
          columns={[
            { label: 'Member', render: (m) => <>{m.user?.name ?? '—'}<div className="small muted">{m.user?.phone}</div></> },
            { label: 'Role', render: (m) => m.role },
            { label: 'Joined', render: (m) => formatDay(m.createdAt) },
            { label: 'Status', render: (m) => <Badge value={m.status === 'banned' ? 'suspended' : m.status} /> },
            {
              label: 'Actions',
              render: (m) => (
                <div className="row">
                  {['pending', 'rejected', 'banned'].includes(m.status) && <button onClick={() => review(m, 'approved', 'Approve')}>Approve</button>}
                  {m.status === 'pending' && <button className="danger" onClick={() => review(m, 'rejected', 'Reject')}>Reject</button>}
                  {m.status === 'approved' && <button className="danger" onClick={() => review(m, 'banned', 'Ban')}>Ban</button>}
                  {m.status === 'approved' && <button onClick={() => setRole(m, m.role === 'moderator' ? 'member' : 'moderator')}>{m.role === 'moderator' ? 'Make member' : 'Make moderator'}</button>}
                </div>
              ),
            },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </Modal>
    </>
  );
}

// ---- Blogs ----

function Blogs() {
  const { data, error, reload, params, setParam } = useList('/admin/community/blogs');
  const [editing, setEditing] = useState(null);
  const [confirm, dialog] = useConfirm();
  return (
    <div className="stack">
      {dialog}
      <div className="filters">
        <SearchBox label="Search blogs" onSearch={(v) => setParam('q', v)} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={['draft', 'published', 'archived']} />
        <button className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> New blog
        </button>
      </div>
      <Card error={error} data={data} setParam={setParam}>
        <Table
          rows={data?.items}
          empty="No blogs yet"
          columns={[
            { label: 'Title', render: (b) => <><strong>{b.title}</strong><div className="small muted mono">{b.slug}</div></> },
            { label: 'Category', render: (b) => b.category ?? '—' },
            { label: 'Author', render: (b) => b.author?.name ?? b.author?.email ?? '—' },
            { label: 'Published', render: (b) => formatDay(b.publishedAt) },
            { label: 'Status', render: (b) => <Badge value={b.status === 'published' ? 'active' : b.status === 'draft' ? 'pending' : 'removed'} /> },
            {
              label: 'Actions',
              render: (b) => (
                <div className="row">
                  <button onClick={() => setEditing(b)}>Edit</button>
                  <button
                    className="danger"
                    onClick={() =>
                      confirm({
                        title: `Delete "${b.title}"?`,
                        message: 'The blog is removed permanently.',
                        confirmLabel: 'Delete',
                        danger: true,
                        onConfirm: async () => {
                          await api.delete(`/admin/community/blogs/${b._id}`);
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
      </Card>
      {editing && <BlogModal blog={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function BlogModal({ blog, onClose, onSaved }) {
  const isNew = !blog._id;
  const [form, setForm] = useState({
    slug: blog.slug ?? '', title: blog.title ?? '', summary: blog.summary ?? '', body: blog.body ?? '', category: blog.category ?? '',
    coverUrl: blog.coverUrl ?? '', tags: (blog.tags ?? []).join(', '), status: blog.status ?? 'draft',
  });
  const f = field(form, setForm);
  const save = async () => {
    const { tags, ...rest } = form;
    const body = { ...rest, slug: slugify(form.slug.trim()), title: form.title.trim(), tags: toList(tags) };
    for (const k of ['summary', 'category', 'coverUrl']) if (!body[k].trim()) delete body[k];
    if (isNew) await api.post('/admin/community/blogs', body);
    else await api.patch(`/admin/community/blogs/${blog._id}`, body);
    onSaved();
  };
  return (
    <Modal title={isNew ? 'New blog' : `Edit ${blog.title}`} onClose={onClose} onSubmit={save} submitLabel={isNew ? 'Create blog' : 'Save changes'} width={720}>
      <div className="grid-fields">
        <label className="field">Title<input {...f('title')} required minLength={2} maxLength={200} /></label>
        <label className="field">Slug<input {...f('slug')} required minLength={2} maxLength={140} className="mono" /></label>
        <label className="field">Category<input {...f('category')} maxLength={80} /></label>
        <label className="field">Status<select {...f('status')}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select></label>
      </div>
      <label className="field">Summary<input {...f('summary')} maxLength={500} /></label>
      <label className="field">Body<textarea {...f('body')} required rows={10} maxLength={50000} /></label>
      <div className="grid-fields">
        <label className="field">Tags (comma separated)<input {...f('tags')} /></label>
        <label className="field">Cover image URL<input {...f('coverUrl')} maxLength={500} /></label>
      </div>
    </Modal>
  );
}

// ---- Care teams and activity (read only) ----

function CareTeams() {
  const { data, error, params, setParam } = useList('/admin/community/care-teams');
  return (
    <div className="stack">
      <div className="filters">
        <SearchBox label="Search dogs" onSearch={(v) => setParam('q', v)} />
        <SearchBox label="City" onSearch={(v) => setParam('city', v)} />
      </div>
      <Card error={error} data={data} setParam={setParam}>
        <Table
          rows={data?.items}
          empty="No community dogs"
          columns={[
            { label: 'Dog', render: (d) => <><strong>{d.name || 'Unnamed'}</strong><div className="small muted mono">{d.identifier}</div></> },
            { label: 'Area', render: (d) => [d.area, d.city].filter(Boolean).join(', ') },
            { label: 'Status', render: (d) => d.currentStatus?.replaceAll('_', ' ') },
            { label: 'Care team', render: (d) => (d.careTeam?.length ? d.careTeam.map((c) => `${c.user?.name ?? '?'} (${c.role.replaceAll('_', ' ')})`).join(', ') : <span className="muted">No team</span>) },
            { label: 'Last log', render: (d) => formatDate(d.lastLogAt) },
          ]}
        />
      </Card>
    </div>
  );
}

function CareActivity() {
  const { data, error, params, setParam } = useList('/admin/community/care-activity');
  return (
    <div className="stack">
      <div className="filters">
        <Select label="Type" value={params.type} onChange={(v) => setParam('type', v)} options={CARE_LOG_TYPES} />
      </div>
      <Card error={error} data={data} setParam={setParam}>
        <Table
          rows={data?.items}
          empty="No care activity"
          columns={[
            { label: 'When', render: (l) => formatDate(l.at) },
            { label: 'Dog', render: (l) => <>{l.dog?.name || 'Unnamed'}<div className="small muted mono">{l.dog?.identifier}</div></> },
            { label: 'Type', render: (l) => l.type.replaceAll('_', ' ') },
            { label: 'By', render: (l) => <>{l.by?.name ?? '—'}<div className="small muted">{l.byRole?.replaceAll('_', ' ')}</div></> },
            { label: 'Note', render: (l) => l.note ?? '' },
          ]}
        />
      </Card>
    </div>
  );
}

// ---- Sanctions ----

function Sanctions() {
  const { data, error, reload, params, setParam } = useList('/admin/community/sanctions');
  const [adding, setAdding] = useState(false);
  const [confirm, dialog] = useConfirm();
  const lift = (s) =>
    confirm({
      title: `Lift ${s.kind} for ${s.user?.name ?? 'this member'}?`,
      reason: 'required',
      confirmLabel: 'Lift sanction',
      onConfirm: async (reason) => {
        await api.post(`/admin/community/sanctions/${s._id}/lift`, { reason });
        reload();
      },
    });
  return (
    <div className="stack">
      {dialog}
      <div className="filters">
        <Select label="Kind" value={params.kind} onChange={(v) => setParam('kind', v)} options={['warning', 'mute', 'ban']} />
        <Select label="State" value={params.active} onChange={(v) => setParam('active', v)} options={[['true', 'active'], ['false', 'lifted']]} />
        <button className="primary" onClick={() => setAdding(true)}>
          <Plus size={16} /> Add sanction
        </button>
      </div>
      <Card error={error} data={data} setParam={setParam}>
        <Table
          rows={data?.items}
          empty="No sanctions"
          columns={[
            { label: 'Member', render: (s) => <>{s.user?.name ?? '—'}<div className="small muted">{s.user?.phone}</div></> },
            { label: 'Kind', render: (s) => s.kind },
            { label: 'Reason', render: (s) => s.reason },
            { label: 'Issued', render: (s) => <>{formatDate(s.createdAt)}<div className="small muted">{s.issuedBy?.name ?? s.issuedBy?.email}</div></> },
            { label: 'Expires', render: (s) => (s.expiresAt ? formatDate(s.expiresAt) : 'Never') },
            { label: 'State', render: (s) => (s.active ? <Badge value="active" /> : <span className="small muted">Lifted{s.liftReason && `: ${s.liftReason}`}</span>) },
            { label: 'Actions', render: (s) => s.active && <button onClick={() => lift(s)}>Lift</button> },
          ]}
        />
      </Card>
      {adding && <SanctionModal onClose={() => setAdding(false)} onSaved={reload} />}
    </div>
  );
}

function SanctionModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ userId: '', kind: 'warning', reason: '', expiresAt: '' });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/community/sanctions', {
      userId: form.userId.trim(),
      kind: form.kind,
      reason: form.reason.trim(),
      ...(form.expiresAt && { expiresAt: new Date(form.expiresAt).toISOString() }),
    });
    onSaved();
  };
  return (
    <Modal title="Add a sanction" onClose={onClose} onSubmit={save} submitLabel="Issue sanction" danger>
      <label className="field">Member ID<input {...f('userId')} required pattern="[a-fA-F0-9]{24}" className="mono" placeholder="24-character user ID" /></label>
      <div className="grid-fields">
        <label className="field">Kind<select {...f('kind')}><option value="warning">Warning</option><option value="mute">Mute</option><option value="ban">Ban</option></select></label>
        <label className="field">Expires (optional)<input type="datetime-local" {...f('expiresAt')} /></label>
      </div>
      <label className="field">Reason<textarea {...f('reason')} required maxLength={500} /></label>
    </Modal>
  );
}
