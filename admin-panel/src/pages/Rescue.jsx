import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { Modal, SearchBox, Select, TabBar, field, toList, useList } from '../adminKit.jsx';
import { Badge, ErrorNote, Pager, Table, ago, formatDate } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

const AMBULANCE_STATUSES = ['requested', 'dispatched', 'en_route', 'picked_up', 'delivered', 'cancelled'];
const FOSTER_STATUSES = ['intake', 'in_foster', 'vet_hold', 'ready_for_adoption', 'adopted', 'closed'];
const SPECIES = ['dog', 'cat', 'bird', 'other'];

export default function Rescue({ defaultTab = 'ambulances' }) {
  const [filters, setFilter] = useFilters({ tab: defaultTab });
  return (
    <div>
      <div className="page-head">
        <h1>Rescue</h1>
      </div>
      <TabBar
        tabs={[['ambulances', 'Ambulance requests'], ['shelters', 'Shelters'], ['foster', 'Foster Cases']]}
        value={filters.tab}
        onChange={(tab) => setFilter('tab', tab)}
      />
      {filters.tab === 'shelters' ? <Shelters /> : filters.tab === 'foster' ? <FosterCases /> : <Ambulances />}
    </div>
  );
}

function Ambulances() {
  const { data, error, reload, params, setParam } = useList('/admin/rescue/ambulances');
  const [editing, setEditing] = useState(null);
  return (
    <div className="stack">
      <div className="filters">
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={AMBULANCE_STATUSES} />
        <SearchBox label="City" onSearch={(v) => setParam('city', v)} />
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No ambulance requests"
          columns={[
            { label: 'Request', render: (a) => <><span className="mono">{a.code}</span><div className="small muted">{ago(a.createdAt)}</div></> },
            { label: 'Emergency', render: (a) => <>{a.emergencyType}<div className="small muted">{a.pet?.name ?? a.species} · {a.pickupAddress}</div></> },
            { label: 'Requested by', render: (a) => <>{a.user?.name ?? '—'}<div className="small muted">{a.contactPhone ?? a.user?.phone}</div></> },
            { label: 'Dispatch', render: (a) => (a.driverName || a.vehicleNumber ? <>{a.driverName}<div className="small muted">{a.vehicleNumber} {a.driverPhone}{a.etaMinutes !== undefined && ` · ETA ${a.etaMinutes} min`}</div></> : '—') },
            { label: 'Shelter', render: (a) => a.shelter?.name ?? '—' },
            { label: 'Status', render: (a) => <Badge value={a.status} /> },
            { label: 'Actions', render: (a) => <button onClick={() => setEditing(a)}>Update</button> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {editing && <AmbulanceModal request={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function AmbulanceModal({ request, onClose, onSaved }) {
  const [form, setForm] = useState({
    status: request.status,
    vehicleNumber: request.vehicleNumber ?? '',
    driverName: request.driverName ?? '',
    driverPhone: request.driverPhone ?? '',
    etaMinutes: request.etaMinutes ?? '',
    note: '',
  });
  const f = field(form, setForm);
  const terminal = ['delivered', 'cancelled'].includes(request.status);
  const save = async () => {
    const body = { status: form.status, note: form.note.trim() || undefined };
    for (const k of ['vehicleNumber', 'driverName', 'driverPhone']) if (form[k].trim()) body[k] = form[k].trim();
    if (form.etaMinutes !== '') body.etaMinutes = Number(form.etaMinutes);
    await api.patch(`/admin/rescue/ambulances/${request._id}`, body);
    onSaved();
  };
  return (
    <Modal title={`Update ${request.code}`} onClose={onClose} onSubmit={save} submitLabel="Save">
      {terminal && <div className="notice small">This request is already {request.status}; its status can no longer change.</div>}
      <label className="field">
        Status
        <select {...f('status')} disabled={terminal}>
          {AMBULANCE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replaceAll('_', ' ')}
            </option>
          ))}
        </select>
      </label>
      <div className="grid-fields three">
        <label className="field">Vehicle number<input {...f('vehicleNumber')} maxLength={40} /></label>
        <label className="field">Driver name<input {...f('driverName')} maxLength={120} /></label>
        <label className="field">Driver phone<input {...f('driverPhone')} maxLength={20} /></label>
      </div>
      <div className="grid-fields">
        <label className="field">ETA (minutes)<input type="number" min={0} max={600} step={1} {...f('etaMinutes')} /></label>
        <label className="field">Note for the timeline<input {...f('note')} maxLength={500} /></label>
      </div>
      {request.timeline?.length > 0 && (
        <ul className="small muted">
          {request.timeline.map((t, i) => (
            <li key={i}>
              {formatDate(t.at)}: {t.status.replaceAll('_', ' ')} {t.note && `- ${t.note}`}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function Shelters() {
  const { data, error, reload, params, setParam } = useList('/admin/rescue/shelters');
  const [editing, setEditing] = useState(null); // {} = new
  return (
    <div className="stack">
      <div className="filters">
        <SearchBox label="City" onSearch={(v) => setParam('city', v)} />
        <Select label="Species" value={params.species} onChange={(v) => setParam('species', v)} options={SPECIES} />
        <Select label="Active" value={params.active} onChange={(v) => setParam('active', v)} options={[['true', 'active'], ['false', 'inactive']]} />
        <button className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> New shelter
        </button>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={data?.items}
          empty="No shelters yet"
          columns={[
            { label: 'Shelter', render: (s) => <><strong>{s.name}</strong><div className="small muted">{[s.locality, s.city].filter(Boolean).join(', ')}</div></> },
            { label: 'Phone', render: (s) => s.phone ?? '—' },
            { label: 'Accepts', render: (s) => s.acceptedSpecies?.join(', ') },
            { label: 'Beds', num: true, render: (s) => `${s.availableBeds} / ${s.totalBeds}` },
            { label: 'Verified', render: (s) => (s.verified ? 'Yes' : 'No') },
            { label: 'Status', render: (s) => <Badge value={s.active ? 'active' : 'suspended'} /> },
            { label: 'Actions', render: (s) => <button onClick={() => setEditing(s)}>Edit</button> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {editing && <ShelterModal shelter={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function ShelterModal({ shelter, onClose, onSaved }) {
  const isNew = !shelter._id;
  const [form, setForm] = useState({
    name: shelter.name ?? '',
    city: shelter.city ?? '',
    locality: shelter.locality ?? '',
    address: shelter.address ?? '',
    phone: shelter.phone ?? '',
    lat: shelter.location?.coordinates?.[1] ?? '',
    lng: shelter.location?.coordinates?.[0] ?? '',
    acceptedSpecies: shelter.acceptedSpecies ?? ['dog', 'cat'],
    totalBeds: shelter.totalBeds ?? 0,
    availableBeds: shelter.availableBeds ?? 0,
    services: (shelter.services ?? []).join(', '),
    verified: shelter.verified ?? false,
    active: shelter.active ?? true,
  });
  const f = field(form, setForm);
  const toggleSpecies = (s) =>
    setForm((x) => ({ ...x, acceptedSpecies: x.acceptedSpecies.includes(s) ? x.acceptedSpecies.filter((v) => v !== s) : [...x.acceptedSpecies, s] }));

  const save = async () => {
    const body = {
      name: form.name.trim(),
      city: form.city.trim(),
      acceptedSpecies: form.acceptedSpecies,
      totalBeds: Number(form.totalBeds),
      availableBeds: Number(form.availableBeds),
      services: toList(form.services),
      verified: form.verified,
      active: form.active,
      ...(form.locality.trim() && { locality: form.locality.trim() }),
      ...(form.address.trim() && { address: form.address.trim() }),
      ...(form.phone.trim() && { phone: form.phone.trim() }),
      ...(form.lat !== '' && form.lng !== '' && { location: { lat: Number(form.lat), lng: Number(form.lng) } }),
    };
    if (isNew) await api.post('/admin/rescue/shelters', body);
    else await api.patch(`/admin/rescue/shelters/${shelter._id}`, body);
    onSaved();
  };

  return (
    <Modal title={isNew ? 'New shelter' : `Edit ${shelter.name}`} onClose={onClose} onSubmit={save} submitLabel={isNew ? 'Create shelter' : 'Save changes'}>
      <div className="grid-fields">
        <label className="field">Name<input {...f('name')} required minLength={2} maxLength={160} /></label>
        <label className="field">City<input {...f('city')} required minLength={2} maxLength={80} /></label>
        <label className="field">Locality<input {...f('locality')} maxLength={120} /></label>
        <label className="field">Phone<input {...f('phone')} maxLength={20} /></label>
      </div>
      <label className="field">Address<input {...f('address')} maxLength={300} /></label>
      <div className="grid-fields">
        <label className="field">Latitude<input type="number" step="any" min={-90} max={90} {...f('lat')} /></label>
        <label className="field">Longitude<input type="number" step="any" min={-180} max={180} {...f('lng')} /></label>
      </div>
      <div className="row">
        {SPECIES.map((s) => (
          <label key={s} className="choice">
            <input type="checkbox" checked={form.acceptedSpecies.includes(s)} onChange={() => toggleSpecies(s)} /> {s}
          </label>
        ))}
      </div>
      <div className="grid-fields">
        <label className="field">Total beds<input type="number" min={0} max={10000} step={1} {...f('totalBeds')} /></label>
        <label className="field">Available beds<input type="number" min={0} max={10000} step={1} {...f('availableBeds')} /></label>
      </div>
      <label className="field">Services (comma separated)<input {...f('services')} /></label>
      <div className="row">
        <label className="choice"><input type="checkbox" checked={form.verified} onChange={f('verified').onChange} /> Verified</label>
        <label className="choice"><input type="checkbox" checked={form.active} onChange={f('active').onChange} /> Active</label>
      </div>
    </Modal>
  );
}

function FosterCases() {
  const { data, error, reload, params, setParam } = useList('/admin/parity/foster-cases');
  const [editing, setEditing] = useState(null);
  const items = Array.isArray(data) ? data : data?.items ?? data?.records ?? [];

  return (
    <div className="stack">
      <div className="filters">
        <SearchBox label="Pet, foster parent or city" onSearch={(v) => setParam('q', v)} />
        <Select label="Species" value={params.species} onChange={(v) => setParam('species', v)} options={SPECIES} />
        <Select label="Status" value={params.status} onChange={(v) => setParam('status', v)} options={FOSTER_STATUSES} />
        <button className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> New foster case
        </button>
      </div>
      <ErrorNote error={error} />
      <div className="card">
        <Table
          rows={items}
          empty="No foster cases recorded yet"
          columns={[
            { label: 'Case / Pet', render: (f) => <><strong>{f.petName || 'Unnamed rescue'}</strong><div className="small muted">{f.species || 'dog'} · {f.city || '—'}</div></> },
            { label: 'Foster parent', render: (f) => <>{f.fosterParentName || 'Unassigned'}<div className="small muted">{f.fosterParentPhone || '—'}</div></> },
            { label: 'Medical / Care notes', render: (f) => f.medicalNotes || f.notes || '—' },
            { label: 'Updated', render: (f) => formatDate(f.updatedAt || f.createdAt) },
            { label: 'Status', render: (f) => <Badge value={f.status === 'adopted' ? 'completed' : f.status === 'vet_hold' ? 'warning' : 'active'} /> },
            { label: 'Actions', render: (f) => <button onClick={() => setEditing(f)}>Update</button> },
          ]}
        />
        <Pager data={data} onPage={(p) => setParam('page', p)} />
      </div>
      {editing && <FosterCaseModal foster={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  );
}

function FosterCaseModal({ foster, onClose, onSaved }) {
  const isNew = !foster._id;
  const [form, setForm] = useState({
    petName: foster.petName ?? '',
    species: foster.species ?? 'dog',
    city: foster.city ?? '',
    fosterParentName: foster.fosterParentName ?? '',
    fosterParentPhone: foster.fosterParentPhone ?? '',
    medicalNotes: foster.medicalNotes ?? foster.notes ?? '',
    status: foster.status ?? 'intake',
  });
  const f = field(form, setForm);
  const save = async () => {
    await api.post('/admin/parity/foster-cases', {
      ...(foster._id && { id: foster._id }),
      petName: form.petName.trim(),
      species: form.species,
      city: form.city.trim(),
      fosterParentName: form.fosterParentName.trim() || undefined,
      fosterParentPhone: form.fosterParentPhone.trim() || undefined,
      medicalNotes: form.medicalNotes.trim() || undefined,
      status: form.status,
    });
    onSaved();
  };
  return (
    <Modal title={isNew ? 'New foster case' : `Update ${foster.petName}`} onClose={onClose} onSubmit={save} submitLabel={isNew ? 'Create case' : 'Save changes'}>
      <div className="grid-fields">
        <label className="field">Pet name<input {...f('petName')} required /></label>
        <label className="field">Species<select {...f('species')}>{SPECIES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
        <label className="field">City<input {...f('city')} required /></label>
        <label className="field">Status<select {...f('status')}>{FOSTER_STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}</select></label>
        <label className="field">Foster parent name<input {...f('fosterParentName')} /></label>
        <label className="field">Foster parent phone<input {...f('fosterParentPhone')} /></label>
      </div>
      <label className="field">Medical & care notes<textarea {...f('medicalNotes')} rows={3} /></label>
    </Modal>
  );
}
