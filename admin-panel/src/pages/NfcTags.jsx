import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { Modal, SearchBox, Select, TabBar, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, useApi, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { useSession } from '../session.jsx';

const csv = (tags) => ['serial,code,kind,url', ...tags.map((t) => [t.serial, t.code, t.kind, t.publicUrl].join(','))].join('\n');

function downloadCsv(tags) {
  const url = URL.createObjectURL(new Blob([csv(tags)], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: 'nfc-tags.csv' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function NfcTags() {
  const [filters, setFilter] = useFilters({ tab: 'tags' });
  return (
    <div>
      <div className="page-head">
        <h1>NFC &amp; QR tags</h1>
      </div>
      <TabBar tabs={[['tags', 'Tags'], ['scans', 'Scans & found reports']]} value={filters.tab} onChange={(tab) => setFilter('tab', tab)} />
      {filters.tab === 'scans' ? <Scans /> : <Tags />}
    </div>
  );
}

function Tags() {
  const { can } = useSession();
  const manage = can('nfc.manage');
  const { data, error, reload, params, setParam } = useList('/admin/nfc/tags');
  const [minting, setMinting] = useState(false);
  const [minted, setMinted] = useState(null);
  const [confirm, dialog] = useConfirm();

  const lifecycle = (tag, action) =>
    confirm({
      title: `${action === 'deactivate' ? 'Deactivate' : 'Unassign'} ${tag.serial}?`,
      message:
        action === 'deactivate'
          ? 'The tag stops working: scanning it will no longer open the pet profile. This cannot be undone.'
          : 'The tag is freed from its pet and owner so a verified new owner can activate it.',
      reason: 'required',
      danger: true,
      confirmLabel: action === 'deactivate' ? 'Deactivate' : 'Unassign',
      onConfirm: async (reason) => {
        await api.post(`/admin/nfc/tags/${tag._id}/lifecycle`, { action, reason });
        reload();
      },
    });

  return (
    <div className="stack">
      {dialog}
      <div className="filters">
        <SearchBox label="Serial or code" onSearch={(v) => setParam('q', v)} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={['unassigned', 'active', 'deactivated']} />
        <SearchBox label="Batch" onSearch={(v) => setParam('batch', v)} />
        {manage && (
          <button className="primary" onClick={() => setMinting(true)}>
            <Plus size={16} /> Mint batch
          </button>
        )}
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No tags match these filters"
          columns={[
            { label: 'Serial', render: (t) => <span className="mono">{t.serial}</span> },
            { label: 'Kind', render: (t) => t.kind },
            { label: 'Batch', render: (t) => t.batch ?? '—' },
            { label: 'Pet', render: (t) => (t.pet ? `${t.pet.name} (${t.pet.species})` : '—') },
            { label: 'Owner', render: (t) => <>{t.owner?.name ?? '—'}<div className="small muted">{t.owner?.phone}</div></> },
            { label: 'Scans', num: true, render: (t) => <>{t.scanCount ?? 0}<div className="small muted">{t.lastScanAt ? formatDate(t.lastScanAt) : ''}</div></> },
            { label: 'Status', render: (t) => <Badge value={t.status} /> },
            {
              label: 'Actions',
              render: (t) =>
                manage && (
                  <div className="row">
                    {t.status !== 'deactivated' && (
                      <button className="danger" onClick={() => lifecycle(t, 'deactivate')}>
                        Deactivate
                      </button>
                    )}
                    {t.status !== 'unassigned' && !t.replacedBy && <button onClick={() => lifecycle(t, 'unassign')}>Unassign</button>}
                  </div>
                ),
            },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {minting && (
        <MintModal
          onClose={() => setMinting(false)}
          onMinted={(tags) => {
            setMinted(tags);
            reload();
          }}
        />
      )}
      {minted && (
        <Modal title={`${minted.length} tags created`} onClose={() => setMinted(null)} width={760}>
          <p className="small muted">Write each URL to its NFC chip or print it as a QR code. Download the list now: the codes are listed in the Tags tab by serial only.</p>
          <button type="button" onClick={() => downloadCsv(minted)}>
            Download CSV
          </button>
          <div style={{ maxHeight: 280, overflow: 'auto' }}>
            <Table rows={minted} columns={[{ label: 'Serial', render: (t) => <span className="mono">{t.serial}</span> }, { label: 'URL', render: (t) => <span className="mono small">{t.publicUrl}</span> }]} />
          </div>
        </Modal>
      )}
    </div>
  );
}

function MintModal({ onClose, onMinted }) {
  const [form, setForm] = useState({ count: 10, kind: 'nfc', batch: '' });
  return (
    <Modal
      title="Mint a batch of tags"
      onClose={onClose}
      submitLabel="Mint tags"
      onSubmit={async () => onMinted(await api.post('/admin/nfc/tags', { count: Number(form.count), kind: form.kind, ...(form.batch.trim() && { batch: form.batch.trim() }) }))}
    >
      <div className="grid-fields three">
        <label className="field">
          Count (1-1000)
          <input type="number" min={1} max={1000} step={1} required value={form.count} onChange={(e) => setForm({ ...form, count: e.target.value })} />
        </label>
        <label className="field">
          Kind
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            <option value="nfc">NFC</option>
            <option value="qr">QR</option>
          </select>
        </label>
        <label className="field">
          Batch label
          <input value={form.batch} maxLength={60} onChange={(e) => setForm({ ...form, batch: e.target.value })} />
        </label>
      </div>
    </Modal>
  );
}

function Scans() {
  const { data, error, params, setParam } = useList('/admin/nfc/scans');
  return (
    <div className="stack">
      <div className="filters">
        <Select label="Kind" value={params.kind} onChange={(v) => setParam('kind', v)} options={[['view', 'view'], ['found_report', 'found report']]} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No scans yet"
          columns={[
            { label: 'When', render: (s) => formatDate(s.createdAt) },
            { label: 'Kind', render: (s) => <Badge value={s.kind} /> },
            { label: 'Tag', render: (s) => <span className="mono">{s.tag?.serial}</span> },
            { label: 'Pet', render: (s) => s.pet?.name ?? '—' },
            { label: 'Finder', render: (s) => (s.kind === 'found_report' ? <>{s.finderName ?? '—'}<div className="small muted">{s.finderPhone}</div></> : '—') },
            { label: 'Message', render: (s) => s.message ?? '' },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
    </div>
  );
}
