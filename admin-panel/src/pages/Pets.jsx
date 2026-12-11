import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal, SearchBox, Select } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatDay, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const SPECIES = ['dog', 'cat', 'bird', 'small_animal', 'rabbit', 'fish', 'other'];

// Pet profiles and how much is recorded for each. Private health records and notes are never shown.
export default function Pets() {
  const [filters, setFilter] = useFilters();
  const { data, error, loading } = useApi('/admin/pets', filters);
  const [openId, setOpenId] = useState(null);

  return (
    <div>
      <div className="page-head">
        <h1>Pets</h1>
      </div>
      <div className="filters">
        <SearchBox label="Name or microchip ID" defaultValue={filters.q} onSearch={(v) => setFilter('q', v)} />
        <Select label="Species" value={filters.species} onChange={(v) => setFilter('species', v)} options={SPECIES} />
        <label className="choice">
          <input type="checkbox" checked={filters.lost === 'true'} onChange={(e) => setFilter('lost', e.target.checked ? 'true' : '')} /> Lost only
        </label>
        {filters.owner && <button onClick={() => setFilter('owner', '')}>Owner filter ✕</button>}
      </div>
      <ErrorNote error={error} />
      <div className="card">
        {loading && !data && <div className="empty">Loading…</div>}
        <Table
          rows={data?.items}
          empty="No pets match these filters"
          columns={[
            {
              label: 'Pet',
              render: (p) => (
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  {p.photo?.url && <img src={p.photo.url} alt="" width="40" height="40" style={{ objectFit: 'cover', borderRadius: 6 }} />}
                  <div>
                    <strong>{p.name}</strong>
                    <div className="small muted">
                      {p.species.replace('_', ' ')}
                      {p.breed && ` · ${p.breed}`}
                      {p.sex && ` · ${p.sex}`}
                    </div>
                  </div>
                </div>
              ),
            },
            { label: 'Owner', render: (p) => <>{p.owner?.name ?? '—'}<div className="small muted">{p.owner?.phone}</div></> },
            { label: 'Born', render: (p) => formatDay(p.dateOfBirth) },
            { label: 'Microchip', render: (p) => <span className="mono">{p.microchipId ?? '—'}</span> },
            { label: 'Lost', render: (p) => (p.lost?.active ? <span className="badge critical">Lost</span> : '—') },
            { label: 'Actions', render: (p) => <button onClick={() => setOpenId(p._id)}>View</button> },
          ]}
        />
        <Pager data={data} onPage={(p) => setFilter('page', p)} />
      </div>
      {openId && <PetDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function PetDetail({ id, onClose }) {
  const { data: pet, error } = useApi(`/admin/pets/${id}`);
  const counts = Object.entries(pet?.recordCounts ?? {});
  return (
    <Modal title={pet?.name ?? 'Pet'} onClose={onClose} width={720}>
      <ErrorNote error={error} />
      {!pet && !error && <div className="empty">Loading…</div>}
      {pet && (
        <div className="stack">
          <div className="small">
            {pet.species?.replace('_', ' ')}
            {pet.breed && ` · ${pet.breed}`}
            {pet.sex && ` · ${pet.sex}`} · born {formatDay(pet.dateOfBirth)} · microchip <span className="mono">{pet.microchipId ?? '—'}</span>
          </div>
          <div className="small">
            Owner: {pet.owner?.name ?? "—"} <span className="muted">{pet.owner?.phone}</span>
          </div>
          {pet.lost?.active && (
            <div className="notice small">
              Marked lost since {formatDate(pet.lost.since)}
              {pet.lost.lastSeenArea && ` near ${pet.lost.lastSeenArea}`}
            </div>
          )}
          <div>
            <h3>Records</h3>
            {counts.length ? (
              <div className="row">
                {counts.map(([type, n]) => (
                  <span key={type} className="ov-chip">
                    {type.replaceAll('_', ' ')}: {n}
                  </span>
                ))}
              </div>
            ) : (
              <span className="muted small">No health records</span>
            )}
            <div className="small muted">Open reminders: {pet.openReminders}</div>
          </div>
          <div>
            <h3>NFC / QR tags</h3>
            <Table
              rows={pet.tags}
              empty="No tags linked"
              columns={[
                { label: 'Serial', render: (t) => <span className="mono">{t.serial}</span> },
                { label: 'Kind', render: (t) => t.kind },
                { label: 'Status', render: (t) => <Badge value={t.status} /> },
                { label: 'Scans', num: true, render: (t) => t.scanCount ?? 0 },
                { label: 'Last scan', render: (t) => formatDate(t.lastScanAt) },
              ]}
            />
          </div>
          <div>
            <h3>Recent bookings</h3>
            <Table
              rows={pet.bookings}
              empty="No bookings"
              columns={[
                { label: 'Code', render: (b) => <Link to={`/bookings/${b._id}`} className="mono">{b.code}</Link> },
                { label: 'When', render: (b) => formatDate(b.scheduledAt) },
                { label: 'Service', render: (b) => b.serviceSnapshot?.name },
                { label: 'Vendor', render: (b) => b.vendor?.businessName },
                { label: 'Status', render: (b) => <Badge value={b.status} /> },
              ]}
            />
          </div>
        </div>
      )}
    </Modal>
  );
}
