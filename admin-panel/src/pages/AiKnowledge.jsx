import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { Modal, SearchBox, Select, TabBar, field, toList, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, fromLocalInput, toLocalInput, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const CATEGORIES = ['symptom', 'nutrition', 'preventive', 'emergency', 'general'];
const SPECIES = ['dog', 'cat', 'all'];
const STATUS_ACTIONS = [
  { status: 'approved', label: 'Publish', when: ['draft', 'retired'] },
  { status: 'draft', label: 'Back to draft', when: ['approved'] },
  { status: 'retired', label: 'Retire', when: ['draft', 'approved'], danger: true },
];
const slugify = (v) => v.toLowerCase().replace(/[^a-z0-9-]/g, '-');

export default function AiKnowledge() {
  const [filters, setFilter] = useFilters({ tab: 'articles' });
  return (
    <div>
      <div className="page-head">
        <h1>AI assistant content</h1>
      </div>
      <TabBar tabs={[['articles', 'Knowledge articles'], ['prompts', 'Suggested prompts']]} value={filters.tab} onChange={(tab) => setFilter('tab', tab)} />
      {filters.tab === 'prompts' ? <Prompts /> : <Articles />}
    </div>
  );
}

function Articles() {
  const { data, error, reload, params, setParam } = useList('/admin/ai/knowledge');
  const [editing, setEditing] = useState(null);
  const [confirm, dialog] = useConfirm();

  const setStatus = (a, action) =>
    confirm({
      title: `${action.label}: ${a.title}?`,
      message: action.status === 'approved' ? 'The assistant can use this article in its answers.' : 'The assistant will not use this article.',
      reason: 'optional',
      danger: action.danger,
      confirmLabel: action.label,
      onConfirm: async (reason) => {
        await api.post(`/admin/ai/knowledge/${a._id}/status`, { status: action.status, reason });
        reload();
      },
    });

  return (
    <div className="stack">
      {dialog}
      <div className="filters">
        <SearchBox label="Search articles" onSearch={(v) => setParam('q', v)} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={['draft', 'approved', 'retired']} />
        <Select label="Category" value={params.category} onChange={(v) => setParam('category', v)} options={CATEGORIES} />
        <Select label="Species" value={params.species} onChange={(v) => setParam('species', v)} options={SPECIES} />
        <button className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> New article
        </button>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No articles yet"
          columns={[
            { label: 'Article', render: (a) => <><strong>{a.title}</strong><div className="small muted mono">{a.slug}</div></> },
            { label: 'Category', render: (a) => a.category },
            { label: 'Species', render: (a) => a.species },
            { label: 'Updated', render: (a) => <>{formatDate(a.updatedAt)}<div className="small muted">{a.updatedBy?.name ?? a.updatedBy?.email}</div></> },
            { label: 'Status', render: (a) => <Badge value={a.status === 'approved' ? 'approved' : a.status === 'draft' ? 'pending' : 'removed'} /> },
            {
              label: 'Actions',
              render: (a) => (
                <div className="row">
                  <button onClick={() => setEditing(a)}>Edit</button>
                  {STATUS_ACTIONS.filter((s) => s.when.includes(a.status)).map((s) => (
                    <button key={s.status} className={s.danger ? 'danger' : ''} onClick={() => setStatus(a, s)}>
                      {s.label}
                    </button>
                  ))}
                </div>
              ),
            },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {editing && <ArticleModal article={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function ArticleModal({ article, onClose, onSaved }) {
  const isNew = !article._id;
  const [form, setForm] = useState({
    slug: article.slug ?? '',
    title: article.title ?? '',
    category: article.category ?? 'general',
    species: article.species ?? 'all',
    petTopic: article.petTopic ?? '',
    sourceUrl: article.sourceUrl ?? '',
    reviewerRef: article.reviewerRef ?? '',
    nextReviewAt: toLocalInput(article.nextReviewAt),
    status: article.status ?? 'draft',
    reviewedSummary: article.reviewedSummary ?? '',
    summary: article.summary ?? '',
    content: article.content ?? '',
    tags: (article.tags ?? []).join(', '),
  });
  const f = field(form, setForm);
  const save = async () => {
    const { tags, nextReviewAt, ...rest } = form;
    const body = {
      ...rest,
      slug: slugify(form.slug.trim()),
      title: form.title.trim(),
      tags: toList(tags),
      nextReviewAt: nextReviewAt ? fromLocalInput(nextReviewAt) : undefined,
    };
    for (const k of ['summary', 'petTopic', 'sourceUrl', 'reviewerRef', 'reviewedSummary']) {
      if (!body[k]?.trim()) delete body[k];
      else body[k] = body[k].trim();
    }
    if (!body.nextReviewAt) delete body.nextReviewAt;
    if (isNew) await api.post('/admin/ai/knowledge', body);
    else await api.patch(`/admin/ai/knowledge/${article._id}`, body);
    onSaved();
  };
  return (
    <Modal title={isNew ? 'New article' : `Edit ${article.title}`} onClose={onClose} onSubmit={save} submitLabel={isNew ? 'Create article' : 'Save changes'} width={760}>
      <div className="grid-fields">
        <label className="field">Title<input {...f('title')} required minLength={2} maxLength={200} /></label>
        <label className="field">Slug<input {...f('slug')} required minLength={2} maxLength={120} className="mono" /></label>
        <label className="field">Category<select {...f('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field">Species<select {...f('species')}>{SPECIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field">Pet topic<input {...f('petTopic')} maxLength={120} placeholder="e.g. Vaccinations, Nutrition" /></label>
        <label className="field">Status<select {...f('status')}><option value="draft">Draft</option><option value="approved">Approved</option><option value="retired">Retired</option></select></label>
        <label className="field">Source URL<input type="url" {...f('sourceUrl')} maxLength={500} placeholder="https://..." /></label>
        <label className="field">Reviewer ref<input {...f('reviewerRef')} maxLength={120} placeholder="e.g. Dr. Mehta (BVSc)" /></label>
      </div>
      <label className="field">Next review datetime<input type="datetime-local" {...f('nextReviewAt')} /></label>
      <label className="field">Reviewed source summary<textarea {...f('reviewedSummary')} maxLength={1000} rows={3} /></label>
      <label className="field">Summary<input {...f('summary')} maxLength={500} /></label>
      <label className="field">Content<textarea {...f('content')} required minLength={10} maxLength={10000} rows={8} /></label>
      <label className="field">Tags (comma separated)<input {...f('tags')} /></label>
    </Modal>
  );
}

function Prompts() {
  const { data, error, reload, params, setParam } = useList('/admin/ai/prompts');
  const [editing, setEditing] = useState(null);
  const [confirm, dialog] = useConfirm();
  return (
    <div className="stack">
      {dialog}
      <div className="filters">
        <Select label="Category" value={params.category} onChange={(v) => setParam('category', v)} options={CATEGORIES} />
        <Select label="Species" value={params.species} onChange={(v) => setParam('species', v)} options={SPECIES} />
        <Select label="State" value={params.active} onChange={(v) => setParam('active', v)} options={[['true', 'active'], ['false', 'inactive']]} />
        <button className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> New prompt
        </button>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No suggested prompts yet"
          columns={[
            { label: 'Order', num: true, render: (p) => p.sortOrder },
            { label: 'Prompt', render: (p) => <><strong>{p.title}</strong><div className="small muted">{p.promptText}</div></> },
            { label: 'Category', render: (p) => p.category ?? '—' },
            { label: 'Species', render: (p) => p.species ?? '—' },
            { label: 'State', render: (p) => <Badge value={p.active ? 'active' : 'removed'} /> },
            {
              label: 'Actions',
              render: (p) => (
                <div className="row">
                  <button onClick={() => setEditing(p)}>Edit</button>
                  <button
                    className="danger"
                    onClick={() =>
                      confirm({
                        title: `Delete "${p.title}"?`,
                        confirmLabel: 'Delete',
                        danger: true,
                        onConfirm: async () => {
                          await api.delete(`/admin/ai/prompts/${p._id}`);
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
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {editing && <PromptModal prompt={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function PromptModal({ prompt, onClose, onSaved }) {
  const isNew = !prompt._id;
  const [form, setForm] = useState({
    title: prompt.title ?? '', promptText: prompt.promptText ?? '', category: prompt.category ?? '', species: prompt.species ?? '',
    sortOrder: prompt.sortOrder ?? 0, active: prompt.active ?? true,
  });
  const f = field(form, setForm);
  const save = async () => {
    const body = { title: form.title.trim(), promptText: form.promptText.trim(), sortOrder: Number(form.sortOrder), active: form.active };
    if (form.category) body.category = form.category;
    if (form.species) body.species = form.species;
    if (isNew) await api.post('/admin/ai/prompts', body);
    else await api.patch(`/admin/ai/prompts/${prompt._id}`, body);
    onSaved();
  };
  return (
    <Modal title={isNew ? 'New suggested prompt' : 'Edit prompt'} onClose={onClose} onSubmit={save} submitLabel={isNew ? 'Create prompt' : 'Save changes'}>
      <label className="field">Title<input {...f('title')} required minLength={2} maxLength={120} /></label>
      <label className="field">Prompt text<textarea {...f('promptText')} required minLength={4} maxLength={500} /></label>
      <div className="grid-fields three">
        <label className="field">Category<select {...f('category')}><option value="">Any</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field">Species<select {...f('species')}><option value="">Any</option>{SPECIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="field">Sort order<input type="number" min={0} max={10000} step={1} {...f('sortOrder')} /></label>
      </div>
      <label className="choice"><input type="checkbox" checked={form.active} onChange={f('active').onChange} /> Active</label>
    </Modal>
  );
}
