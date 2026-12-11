import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, LicensePill, Table, formatDate, formatRupees, useApi, useConfirm } from '../ui.jsx';

// Decisions on a pending application live in the review checklist; these are for live vendors.
const ACTIONS = {
  active: [{ action: 'suspend', label: 'Suspend', reason: 'required', danger: true }],
  suspended: [{ action: 'reactivate', label: 'Reactivate', reason: 'optional' }],
};

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SLA_HOURS = 24;

// A modal form for staff edits. Only changed fields are sent, with the required audit reason.
function EditModal({ title, fields, initial, toBody, onSave, onClose }) {
  const ref = useRef(null);
  const [values, setValues] = useState(initial);
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => ref.current?.showModal(), []);

  const submit = async (e) => {
    e.preventDefault();
    const changed = fields.filter((f) => values[f.key] !== initial[f.key]).map((f) => f.key);
    if (!changed.length) return setError(new Error('Nothing changed'));
    setBusy(true);
    setError(null);
    try {
      const body = toBody(values, changed);
      if (!Object.keys(body).length) return setError(new Error('Nothing changed'));
      await onSave({ ...body, reason: reason.trim() });
      ref.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <h2>{title}</h2>
        {fields.map((f) =>
          f.type === 'checkbox' ? (
            <label key={f.key} className="row small">
              <input type="checkbox" checked={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.checked }))} /> {f.label}
            </label>
          ) : (
            <label key={f.key} className="field">
              {f.label}
              {f.type === 'textarea' ? (
                <textarea value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} maxLength={f.max} />
              ) : (
                <input type={f.type ?? 'text'} value={values[f.key]} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} required={f.required} minLength={f.min} maxLength={f.max} step={f.step} />
              )}
            </label>
          ),
        )}
        <label className="field">
          Reason (kept in the audit log)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} />
        </label>
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => ref.current.close()}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}

const vendorFields = (v) => [
  { key: 'businessName', label: 'Business name', required: true, min: 2, max: 120 },
  { key: 'description', label: 'Description', type: 'textarea', max: 2000 },
  { key: 'phone', label: 'Phone', max: 20 },
  { key: 'email', label: 'Email', type: 'email', required: Boolean(v.email) },
  { key: 'line1', label: 'Address line 1', required: true, max: 200 },
  { key: 'line2', label: 'Address line 2', max: 200 },
  { key: 'city', label: 'City', required: true, max: 80 },
  { key: 'state', label: 'State', max: 80 },
  { key: 'pincode', label: 'Pincode (6 digits)', max: 6 },
  { key: 'slotCapacity', label: 'Concurrent bookings per slot (1-50)', type: 'number' },
  { key: 'homeVisits', label: 'Offers home visits', type: 'checkbox' },
];
const SERVICE_FIELDS = [
  { key: 'name', label: 'Name', required: true, max: 120 },
  { key: 'description', label: 'Description', type: 'textarea', max: 1000 },
  { key: 'price', label: 'Price (₹)', type: 'number', step: '0.01', required: true },
  { key: 'durationMin', label: 'Duration (minutes, 5-1440)', type: 'number', required: true },
  { key: 'active', label: 'Active (visible and bookable)', type: 'checkbox' },
];
const vendorValues = (v) => ({
  businessName: v.businessName ?? '',
  description: v.description ?? '',
  phone: v.phone ?? '',
  email: v.email ?? '',
  line1: v.address?.line1 ?? '',
  line2: v.address?.line2 ?? '',
  city: v.address?.city ?? '',
  state: v.address?.state ?? '',
  pincode: v.address?.pincode ?? '',
  slotCapacity: String(v.slotCapacity ?? 1),
  homeVisits: Boolean(v.homeVisits),
});
const serviceValues = (s) => ({
  name: s.name ?? '',
  description: s.description ?? '',
  price: String(s.pricePaise / 100),
  durationMin: String(s.durationMin),
  active: Boolean(s.active),
});
const ADDRESS_KEYS = ['line1', 'line2', 'city', 'state', 'pincode'];
const vendorBody = (values, changed, initial) => {
  const body = {};
  for (const k of changed) {
    if (ADDRESS_KEYS.includes(k)) continue;
    if (k === 'slotCapacity') body[k] = Number(values[k]);
    else if (k === 'email') {
      const email = values.email.trim();
      if (!email) {
        if (initial.email) throw new Error('Email cannot be cleared once set; enter a new email address instead');
        continue;
      }
      body.email = email;
    } else body[k] = values[k];
  }
  if (changed.some((k) => ADDRESS_KEYS.includes(k))) {
    body.address = Object.fromEntries(ADDRESS_KEYS.map((k) => [k, values[k].trim()]).filter(([k, x]) => x || k === 'line1' || k === 'city'));
  }
  return body;
};
const serviceBody = (values, changed) =>
  Object.fromEntries(changed.map((k) => [k, k === 'price' ? Math.round(Number(values.price) * 100) : k === 'durationMin' ? Number(values[k]) : values[k]]).map(([k, x]) => [k === 'price' ? 'pricePaise' : k, x]));

export default function VendorDetail() {
  const { id } = useParams();
  const { can } = useSession();
  const { data: v, error, reload } = useApi(`/admin/vendors/${id}`);
  const [confirm, dialog] = useConfirm();
  const [opened, setOpened] = useState(() => new Set());
  const [editing, setEditing] = useState(null); // { kind: 'vendor' } or { kind: 'service', service }

  if (error) return <ErrorNote error={error} />;
  if (!v) return <div className="muted">Loading…</div>;

  const openDoc = (d) =>
    api
      .openFile(d.file)
      .then(() => setOpened((s) => new Set(s).add(String(d.file))))
      .catch((e) => alert(e.message));

  const review = (a) =>
    confirm({
      title: `${a.label} ${v.businessName}?`,
      message: a.message,
      reason: a.reason,
      danger: a.danger,
      confirmLabel: a.label,
      onConfirm: async (reason) => {
        await api.post(`/admin/vendors/${id}/review`, { action: a.action, reason });
        reload();
      },
    });

  const licenceVerified = v.licenseStatus === 'verified';
  const approve = () =>
    review({
      action: 'approve',
      label: 'Approve and go live',
      reason: licenceVerified ? 'optional' : 'required',
      message: licenceVerified
        ? 'The business becomes visible and bookable for customers in its city, and the owner is notified.'
        : 'The trade licence has not been verified. Say why this business can go live without it (for example, dog walkers need no trade licence). The reason is kept in the audit log.',
    });
  const requestChanges = () =>
    review({
      action: 'reject',
      label: 'Request changes',
      reason: 'required',
      danger: true,
      message: 'The owner sees your note in their panel, fixes their documents and submits again. The application then comes back to this queue.',
    });

  const checkLicense = (result) =>
    confirm({
      title: result === 'verified' ? 'Licence matches the register' : 'Licence does not match',
      message: 'Check the uploaded licence against the issuing authority (BBMP trade licence or veterinary council) before recording this.',
      reason: result === 'failed' ? 'required' : 'optional',
      danger: result === 'failed',
      confirmLabel: result === 'verified' ? 'Mark verified' : 'Record mismatch',
      onConfirm: async (note) => {
        await api.post(`/admin/vendors/${id}/license-check`, { result, note });
        reload();
      },
    });

  const toggleService = (s) =>
    confirm({
      title: `${s.active ? 'Hide' : 'Activate'} ${s.name}?`,
      message: s.active ? 'Customers can no longer book this service.' : 'Customers can book this service again.',
      reason: 'required',
      danger: s.active,
      confirmLabel: s.active ? 'Hide' : 'Activate',
      onConfirm: async (reason) => {
        await api.patch(`/admin/vendors/${id}/services/${s._id}`, { active: !s.active, reason });
        reload();
      },
    });

  const actions = ACTIONS[v.status] ?? [];
  const inReview = v.status === 'pending' && v.kyc?.status === 'submitted';
  const docs = v.kyc?.documents ?? [];
  const allOpened = docs.length > 0 && docs.every((d) => opened.has(String(d.file)));
  const activeServices = v.services.filter((s) => s.active).length;
  const due = v.kyc?.submittedAt && new Date(new Date(v.kyc.submittedAt).getTime() + SLA_HOURS * 3_600_000);

  return (
    <div className="stack">
      {dialog}
      {editing?.kind === 'vendor' && (
        <EditModal
          title="Edit vendor details"
          fields={vendorFields(v)}
          initial={vendorValues(v)}
          toBody={(values, changed) => vendorBody(values, changed, vendorValues(v))}
          onSave={async (body) => {
            await api.patch(`/admin/vendors/${id}`, body);
            reload();
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {editing?.kind === 'service' && (
        <EditModal
          key={editing.service._id}
          title={`Edit service: ${editing.service.name}`}
          fields={SERVICE_FIELDS}
          initial={serviceValues(editing.service)}
          toBody={serviceBody}
          onSave={async (body) => {
            await api.patch(`/admin/vendors/${id}/services/${editing.service._id}`, body);
            reload();
          }}
          onClose={() => setEditing(null)}
        />
      )}
      <div className="page-head">
        <div>
          <Link to="/vendors" className="small">
            ← Vendors
          </Link>
          <h1>{v.businessName}</h1>
          <div className="row small" style={{ marginTop: 4 }}>
            <Badge value={v.status} /> <span className="muted">KYC</span> <Badge value={v.kyc?.status} />
          </div>
        </div>
        {can('vendors.review') && (
          <div className="row">
            <button onClick={() => setEditing({ kind: 'vendor' })}>Edit vendor details</button>
            {actions.map((a) => (
              <button key={a.action} className={a.danger ? 'danger' : 'primary'} onClick={() => review(a)}>
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {v.status === 'pending' && v.kyc?.status !== 'submitted' && (
        <div className="notice">Waiting for the vendor to submit KYC documents. The application appears in the review queue as soon as they do.</div>
      )}
      {v.status === 'rejected' && (
        <div className="notice">Changes requested{v.statusReason ? `: ${v.statusReason}` : ''}. Waiting for the vendor to update their documents and submit again.</div>
      )}
      {v.statusReason && !['rejected'].includes(v.status) && <div className="notice">Last decision: {v.statusReason}</div>}

      {inReview && (
        <section className="card vd-review">
          <div className="card-head">
            <div>
              <h2 style={{ margin: 0 }}>Review this application</h2>
              <div className="small muted">
                Submitted {formatDate(v.kyc.submittedAt)} ·{' '}
                {due < new Date() ? <strong className="ov-crit">decision overdue</strong> : `decide by ${formatDate(due)}`}
              </div>
            </div>
          </div>
          <ol className="vd-checklist">
            <li className={allOpened ? 'done' : ''}>
              <span className="vd-num">{allOpened ? '✓' : 1}</span>
              <div>
                <strong>Open each document</strong>
                <div className="small muted">Match the names, PAN/GSTIN and address with the business profile.</div>
                <div className="row" style={{ marginTop: 6 }}>
                  {docs.map((d) => (
                    <button key={d.file} className={opened.has(String(d.file)) ? '' : 'primary'} onClick={() => openDoc(d)}>
                      {opened.has(String(d.file)) ? '✓ ' : ''}
                      {d.type.replaceAll('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            </li>
            <li className={licenceVerified ? 'done' : v.licenseStatus === 'failed' ? 'bad' : ''}>
              <span className="vd-num">{licenceVerified ? '✓' : 2}</span>
              <div>
                <strong>Check the trade licence</strong> <LicensePill status={v.licenseStatus} />
                <div className="small muted">
                  {v.licenseStatus === 'pending_upload'
                    ? 'No licence uploaded. Request changes, or approve with a reason if this category needs none.'
                    : 'Look it up with the issuing authority (BBMP trade licence or state veterinary council), then record the result.'}
                </div>
                {v.licenseStatus !== 'pending_upload' && (
                  <div className="row" style={{ marginTop: 6 }}>
                    <button onClick={() => checkLicense('verified')} disabled={licenceVerified}>
                      Matches the register
                    </button>
                    <button className="danger" onClick={() => checkLicense('failed')} disabled={v.licenseStatus === 'failed'}>
                      Does not match
                    </button>
                  </div>
                )}
              </div>
            </li>
            <li className={activeServices && v.operatingHours?.length ? 'done' : ''}>
              <span className="vd-num">{activeServices && v.operatingHours?.length ? '✓' : 3}</span>
              <div>
                <strong>Ready for customers?</strong>
                <div className="small muted">
                  {activeServices} active service{activeServices === 1 ? '' : 's'} · {v.operatingHours?.length ? 'opening hours set' : 'no opening hours'} ·{' '}
                  {v.photos?.length ? `${v.photos.length} photos` : 'no photos'}. Not required for approval, but customers cannot book until services and hours exist.
                </div>
              </div>
            </li>
            <li>
              <span className="vd-num">4</span>
              <div>
                <strong>Decide</strong>
                <div className="small muted">The owner is notified either way, and the decision is recorded in the audit log.</div>
                {can('vendors.review') ? (
                  <div className="row" style={{ marginTop: 6 }}>
                    <button className="primary" onClick={approve}>
                      Approve and go live
                    </button>
                    <button className="danger" onClick={requestChanges}>
                      Request changes
                    </button>
                  </div>
                ) : (
                  <div className="small">You can view this application; deciding needs the vendors.review permission.</div>
                )}
              </div>
            </li>
          </ol>
        </section>
      )}

      <div className="grid-2">
        <section className="card">
          <h2>Business</h2>
          <dl className="kv">
            <dt>Owner</dt>
            <dd>
              {v.owner?.name ?? 'Unnamed'} · {v.owner?.phone ?? v.owner?.email}
            </dd>
            <dt>Categories</dt>
            <dd>{v.categories?.map((c) => c.name).join(', ')}</dd>
            <dt>Contact</dt>
            <dd>{[v.phone, v.email].filter(Boolean).join(' · ') || '—'}</dd>
            <dt>Address</dt>
            <dd>{[v.address?.line1, v.address?.line2, v.address?.city, v.address?.state, v.address?.pincode].filter(Boolean).join(', ')}</dd>
            <dt>Location</dt>
            <dd>
              <a href={`https://www.google.com/maps?q=${v.location?.coordinates?.[1]},${v.location?.coordinates?.[0]}`} target="_blank" rel="noreferrer">
                Open map
              </a>
            </dd>
            <dt>Rating</dt>
            <dd>{v.ratingCount ? `${v.ratingAvg} ★ from ${v.ratingCount}` : 'No reviews yet'}</dd>
            <dt>Registered</dt>
            <dd>{formatDate(v.createdAt)}</dd>
          </dl>
          {v.description && <p>{v.description}</p>}
        </section>

        <section className="card">
          <h2>KYC</h2>
          <dl className="kv">
            <dt>GSTIN</dt>
            <dd className="mono">{v.kyc?.gstin ?? '—'}</dd>
            <dt>PAN</dt>
            <dd className="mono">{v.kyc?.pan ?? '—'}</dd>
            <dt>Submitted</dt>
            <dd>{formatDate(v.kyc?.submittedAt)}</dd>
            <dt>Reviewed</dt>
            <dd>{v.kyc?.reviewedAt ? `${formatDate(v.kyc.reviewedAt)} by ${v.kyc.reviewedBy?.name ?? 'staff'}` : '—'}</dd>
            <dt>Trade licence</dt>
            <dd>
              <LicensePill status={v.licenseStatus} />
              {v.kyc?.licenseCheck?.note && <div className="small muted">{v.kyc.licenseCheck.note}</div>}
              {can('vendors.review') && v.licenseStatus !== 'pending_upload' && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button onClick={() => checkLicense('verified')} disabled={v.licenseStatus === 'verified'}>
                    Mark verified
                  </button>
                  <button className="danger" onClick={() => checkLicense('failed')} disabled={v.licenseStatus === 'failed'}>
                    Does not match
                  </button>
                </div>
              )}
            </dd>
          </dl>
          <h3 style={{ margin: '16px 0 8px' }}>Documents</h3>
          {v.kyc?.documents?.length ? (
            <ul>
              {v.kyc.documents.map((d) => (
                <li key={d.file}>
                  <button className="link" onClick={() => api.openFile(d.file).catch((e) => alert(e.message))}>
                    {d.type.replaceAll('_', ' ')}
                  </button>{' '}
                  <span className="small muted">{d.name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="muted">No documents</div>
          )}
        </section>

        <section className="card">
          <h2>Operating hours</h2>
          {v.operatingHours?.length ? (
            <dl className="kv">
              {DAYS.map((day, i) => {
                const windows = v.operatingHours.filter((w) => w.day === i);
                return [
                  <dt key={`${day}-t`}>{day}</dt>,
                  <dd key={`${day}-d`}>{windows.length ? windows.map((w) => `${w.open}–${w.close}`).join(', ') : <span className="muted">Closed</span>}</dd>,
                ];
              })}
            </dl>
          ) : (
            <div className="muted">Not set — the vendor cannot take bookings until hours are added.</div>
          )}
        </section>
      </div>

      <section className="card">
        <h2>Services</h2>
        <Table
          rows={v.services}
          empty="No services yet"
          columns={[
            { label: 'Service', render: (s) => s.name },
            { label: 'Mode', render: (s) => s.mode.replace('_', ' ') },
            { label: 'Duration', num: true, render: (s) => `${s.durationMin} min` },
            { label: 'Price', num: true, render: (s) => formatRupees(s.pricePaise) },
            { label: 'Status', render: (s) => <Badge value={s.active ? 'active' : 'hidden'} /> },
            ...(can('vendors.review')
              ? [
                  {
                    label: '',
                    render: (s) => (
                      <div className="row">
                        <button onClick={() => setEditing({ kind: 'service', service: s })}>Edit</button>
                        <button onClick={() => toggleService(s)}>{s.active ? 'Hide' : 'Activate'}</button>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
        <div className="row" style={{ marginTop: 12 }}>
          <Link to={`/bookings?vendor=${v._id}`}>View this vendor's bookings →</Link>
        </div>
      </section>
    </div>
  );
}
