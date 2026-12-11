import { Crosshair, List, Map as MapIcon, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Table, useApi, useConfirm } from '../ui.jsx';

const VERTICAL_SERVICES = [
  ['vet', 'Vet / clinic'],
  ['grooming', 'Grooming'],
  ['walking', 'Walking'],
  ['training', 'Training'],
  ['boarding', 'Boarding'],
  ['daycare', 'Daycare'],
];
const CORE_SERVICES = ['booking', 'marketplace', 'delivery', 'sos'];
const SERVICES = [...CORE_SERVICES, ...VERTICAL_SERVICES.map(([k]) => k)];
const SORTS = ['distance', 'rating', 'popular'];
const EMPTY = { name: '', citySlug: '', kind: 'radius', lat: '', lng: '', radiusKm: 5, polygon: '', services: [], surgeMultiplier: 1, priority: 0, active: true };

// Polygon is typed one "lng, lat" pair per line.
const parsePolygon = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split(/[\s,]+/).map(Number));

// Client-side geometric helper for schematic map & offline preview fallback.
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function pointInPolygon(lng, lat, poly = []) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export default function Zones() {
  const { can } = useSession();
  const editable = can('platform.configure');
  const { data, error, reload } = useApi('/admin/zones', { limit: 100 });
  const [view, setView] = useState('list');
  const [selectedId, setSelectedId] = useState(null);
  const [probeCoord, setProbeCoord] = useState({ lat: '12.9716', lng: '77.5946' });
  const [editing, setEditing] = useState(null);
  const [assigning, setAssigning] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  const [actionError, setActionError] = useState(null);

  const toggle = async (z) => {
    setActionError(null);
    try {
      await api.patch(`/admin/zones/${z._id}`, { active: !z.active });
      reload();
    } catch (err) {
      setActionError(err);
    }
  };

  const zones = data?.items ?? [];
  const selectedZone = zones.find((z) => z._id === selectedId) ?? zones[0] ?? null;

  return (
    <div className="stack" style={{ gap: 20 }}>
      {confirmDialog}
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Zones &amp; discovery</h1>
          <p className="muted small" style={{ margin: '6px 0 0' }}>Service areas, which vendors cover them, and how far customers see results.</p>
        </div>
        <div className="row">
          <div className="segmented" role="group" aria-label="Zones view mode">
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>
              <List size={14} /> List view
            </button>
            <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}>
              <MapIcon size={14} /> View zones map
            </button>
          </div>
          {editable && (
            <button className="primary" onClick={() => setEditing({})}>
              <Plus size={16} /> New zone
            </button>
          )}
        </div>
      </div>
      <ErrorNote error={error ?? actionError} />
      {view === 'map' ? (
        <CoveragePlannerMap
          zones={zones}
          selectedZone={selectedZone}
          onSelectZone={(z) => setSelectedId(z._id)}
          probeCoord={probeCoord}
          onPickCoord={(lat, lng) => setProbeCoord({ lat: lat.toFixed(5), lng: lng.toFixed(5) })}
          editable={editable}
          onEdit={setEditing}
          onAssign={setAssigning}
        />
      ) : (
        <section className="card">
          <Table
            rows={data?.items}
            empty="No zones yet"
            columns={[
              { label: 'Zone', render: (z) => <><strong>{z.name}</strong><div className="small muted">{z.citySlug ?? '—'}</div></> },
              { label: 'Shape', render: (z) => (z.kind === 'radius' ? `Radius ${z.radiusKm} km` : `Polygon, ${z.polygon?.length ?? 0} points`) },
              { label: 'Services', render: (z) => (z.services?.length ? z.services.join(', ') : '—') },
              { label: 'Surge', num: true, render: (z) => `${z.surgeMultiplier}x` },
              { label: 'Vendors', num: true, render: (z) => z.assignedVendors?.length ?? 0 },
              { label: 'Status', render: (z) => <Badge value={z.active ? 'active' : 'hidden'} /> },
              ...(editable
                ? [
                    {
                      label: 'Actions',
                      render: (z) => (
                        <div className="row" style={{ flexWrap: 'nowrap' }}>
                          <button onClick={() => setEditing(z)}>Edit</button>
                          <button onClick={() => setAssigning(z)}>Vendors</button>
                          <button onClick={() => toggle(z)}>{z.active ? 'Turn off' : 'Turn on'}</button>
                          <button
                            className="danger"
                            onClick={() =>
                              confirm({
                                title: `Delete ${z.name}?`,
                                message: 'The zone and its vendor assignments are removed.',
                                confirmLabel: 'Delete',
                                danger: true,
                                onConfirm: async () => {
                                  await api.delete(`/admin/zones/${z._id}`);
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
                  ]
                : []),
            ]}
          />
        </section>
      )}
      <CoverageTester zones={zones} coord={probeCoord} onChangeCoord={setProbeCoord} />
      <DiscoveryRules editable={editable} />
      {editing && <ZoneEditor zone={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {assigning && <VendorAssign zone={assigning} onClose={() => setAssigning(null)} onSaved={reload} />}
    </div>
  );
}

function CoveragePlannerMap({ zones, selectedZone, onSelectZone, probeCoord, onPickCoord, editable, onEdit, onAssign }) {
  const bounds = useMemo(() => {
    const pts = [];
    for (const z of zones) {
      if (z.kind === 'radius' && z.center?.coordinates?.length === 2) {
        const [lng, lat] = z.center.coordinates;
        const dLat = (z.radiusKm ?? 5) / 111;
        const dLng = (z.radiusKm ?? 5) / (111 * Math.cos((lat * Math.PI) / 180) || 1);
        pts.push([lng - dLng, lat - dLat], [lng + dLng, lat + dLat]);
      } else if (Array.isArray(z.polygon)) {
        for (const p of z.polygon) if (p.length >= 2) pts.push(p);
      }
    }
    if (!pts.length) return { minLng: 77.45, maxLng: 77.75, minLat: 12.85, maxLat: 13.10 };
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const [lng, lat] of pts) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const padLng = Math.max((maxLng - minLng) * 0.15, 0.04);
    const padLat = Math.max((maxLat - minLat) * 0.15, 0.04);
    return { minLng: minLng - padLng, maxLng: maxLng + padLng, minLat: minLat - padLat, maxLat: maxLat + padLat };
  }, [zones]);

  const W = 680;
  const H = 380;
  const project = (lng, lat) => {
    const x = ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng || 1)) * W;
    const y = ((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat || 1)) * H;
    return [x, y];
  };
  const unproject = (x, y) => {
    const lng = bounds.minLng + (x / W) * (bounds.maxLng - bounds.minLng);
    const lat = bounds.maxLat - (y / H) * (bounds.maxLat - bounds.minLat);
    return [lat, lng];
  };

  const handleSvgClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const y = ((e.clientY - rect.top) / rect.height) * H;
    const [lat, lng] = unproject(x, y);
    onPickCoord(lat, lng);
  };

  const probeLat = Number(probeCoord.lat);
  const probeLng = Number(probeCoord.lng);
  const hasProbe = !Number.isNaN(probeLat) && !Number.isNaN(probeLng);
  const [px, py] = hasProbe ? project(probeLng, probeLat) : [0, 0];

  return (
    <section className="card stack" style={{ gap: 14 }}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <div>
          <h2 style={{ margin: 0 }}>Coverage planner</h2>
          <div className="small muted">Interactive schematic map · click any zone to inspect or click the canvas to set test coordinates</div>
        </div>
        <span className="ov-chip">{zones.length} zones plotted</span>
      </div>
      <div className="zones-map-grid">
        <div className="zones-svg-wrap">
          <svg viewBox={`0 0 ${W} ${H}`} className="zones-svg" onClick={handleSvgClick} role="img" aria-label="Coverage planner schematic map">
            {[0.2, 0.4, 0.6, 0.8].map((t) => (
              <g key={t}>
                <line x1={W * t} y1={0} x2={W * t} y2={H} stroke="var(--grid)" strokeDasharray="4 4" />
                <line x1={0} y1={H * t} x2={W} y2={H * t} stroke="var(--grid)" strokeDasharray="4 4" />
              </g>
            ))}
            {zones.map((z, idx) => {
              const isSelected = selectedZone?._id === z._id;
              const stroke = z.active ? 'var(--brand)' : 'var(--muted)';
              const fill = z.active ? 'var(--series-wash)' : 'rgba(130,130,130,0.08)';
              if (z.kind === 'radius' && z.center?.coordinates?.length === 2) {
                const [lng, lat] = z.center.coordinates;
                const [cx, cy] = project(lng, lat);
                const degLat = (z.radiusKm ?? 5) / 111;
                const rPx = Math.max(10, (degLat / (bounds.maxLat - bounds.minLat || 1)) * H);
                return (
                  <g
                    key={z._id ?? idx}
                    style={{ cursor: 'pointer' }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectZone(z);
                    }}
                  >
                    <circle cx={cx} cy={cy} r={rPx} fill={fill} stroke={stroke} strokeWidth={isSelected ? 2.5 : 1.5} strokeDasharray={z.active ? undefined : '5 3'} />
                    <circle cx={cx} cy={cy} r={4} fill={stroke} />
                    <text x={cx + 7} y={cy - 6} fontSize="11" fontWeight="600" fill="var(--ink)">
                      {z.name}
                    </text>
                  </g>
                );
              }
              if (Array.isArray(z.polygon) && z.polygon.length >= 3) {
                const pts = z.polygon.map(([lng, lat]) => project(lng, lat));
                const pointsAttr = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
                const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
                const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
                return (
                  <g
                    key={z._id ?? idx}
                    style={{ cursor: 'pointer' }}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectZone(z);
                    }}
                  >
                    <polygon points={pointsAttr} fill={fill} stroke={stroke} strokeWidth={isSelected ? 2.5 : 1.5} strokeDasharray={z.active ? undefined : '5 3'} />
                    <text x={cx} y={cy} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--ink)">
                      {z.name}
                    </text>
                  </g>
                );
              }
              return null;
            })}
            {hasProbe && (
              <g pointerEvents="none">
                <circle cx={px} cy={py} r={7} fill="none" stroke="var(--accent)" strokeWidth={2} />
                <circle cx={px} cy={py} r={2.5} fill="var(--accent)" />
              </g>
            )}
          </svg>
        </div>
        <div className="card stack" style={{ gap: 10 }}>
          {selectedZone ? (
            <>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong>{selectedZone.name}</strong>
                <Badge value={selectedZone.active ? 'active' : 'hidden'} />
              </div>
              <dl className="kv small">
                <dt>City</dt>
                <dd>{selectedZone.citySlug ?? '—'}</dd>
                <dt>Geometry</dt>
                <dd>{selectedZone.kind === 'radius' ? `Radius ${selectedZone.radiusKm} km` : `Polygon (${selectedZone.polygon?.length ?? 0} pts)`}</dd>
                <dt>Priority</dt>
                <dd>{selectedZone.priority ?? 0}</dd>
                <dt>Surge</dt>
                <dd>{selectedZone.surgeMultiplier ?? 1}x</dd>
                <dt>Services</dt>
                <dd>{selectedZone.services?.length ? selectedZone.services.join(', ') : '—'}</dd>
                <dt>Vendors</dt>
                <dd>{selectedZone.assignedVendors?.length ?? 0}</dd>
              </dl>
              {editable && (
                <div className="row">
                  <button type="button" onClick={() => onEdit(selectedZone)}>Edit zone</button>
                  <button type="button" onClick={() => onAssign(selectedZone)}>Vendors</button>
                </div>
              )}
            </>
          ) : (
            <div className="empty small">Select or create a zone to inspect it on the coverage planner.</div>
          )}
        </div>
      </div>
    </section>
  );
}

function CoverageTester({ zones, coord, onChangeCoord }) {
  const [citySlug, setCitySlug] = useState('');
  const [service, setService] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const runTest = async (e) => {
    e.preventDefault();
    const lat = Number(coord.lat);
    const lng = Number(coord.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return setError(new Error('Enter valid latitude (-90..90) and longitude (-180..180)'));
    }
    setBusy(true);
    setError(null);
    try {
      const payload = { lat, lng, ...(service && { service }), ...(citySlug.trim() && { citySlug: citySlug.trim().toLowerCase() }) };
      const res = await api.post('/admin/zones/test-coverage', payload);
      setResult({ ...res, source: 'api' });
    } catch (err) {
      // Graceful local geometric fallback if endpoint is unavailable in older backend builds.
      const matched = zones.filter((z) => {
        if (!z.active) return false;
        if (citySlug.trim() && z.citySlug !== citySlug.trim().toLowerCase()) return false;
        if (service && !(z.services ?? []).includes(service)) return false;
        if (z.kind === 'radius' && z.center?.coordinates?.length === 2) {
          return haversineKm(lat, lng, z.center.coordinates[1], z.center.coordinates[0]) <= (z.radiusKm ?? 5);
        }
        if (z.kind === 'polygon' && Array.isArray(z.polygon)) {
          return pointInPolygon(lng, lat, z.polygon);
        }
        return false;
      }).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
      const byService = {};
      for (const [k] of VERTICAL_SERVICES) {
        byService[k] = matched.some((z) => (z.services ?? []).includes(k));
      }
      setResult({
        covered: matched.length > 0,
        zones: matched,
        winner: matched[0] ?? null,
        byService,
        source: 'local',
        note: err.message,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack" style={{ gap: 14 }}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <div>
          <h2 style={{ margin: 0 }}>Test coverage by coordinate</h2>
          <div className="small muted">Check polygon/radius priority and vertical service availability at any coordinate</div>
        </div>
      </div>
      <form className="grid-fields" onSubmit={runTest}>
        <label className="field">
          Latitude
          <input type="number" step="any" min={-90} max={90} value={coord.lat} onChange={(e) => onChangeCoord((c) => ({ ...c, lat: e.target.value }))} required />
        </label>
        <label className="field">
          Longitude
          <input type="number" step="any" min={-180} max={180} value={coord.lng} onChange={(e) => onChangeCoord((c) => ({ ...c, lng: e.target.value }))} required />
        </label>
        <label className="field">
          Vertical / service
          <select value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">All 6 vertical services</option>
            {VERTICAL_SERVICES.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
            {CORE_SERVICES.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          City slug (optional)
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="mono" placeholder="bengaluru" value={citySlug} onChange={(e) => setCitySlug(e.target.value)} />
            <button type="submit" className="primary" disabled={busy}>
              <Crosshair size={15} /> {busy ? 'Testing…' : 'Test coverage'}
            </button>
          </div>
        </label>
      </form>
      <ErrorNote error={error} />
      {result && (
        <div className="stack" style={{ gap: 10 }}>
          <div className="row">
            <Badge value={result.covered ? 'active' : 'failed'} />
            <strong>{result.covered ? `Covered by ${result.zones?.length ?? 0} zone(s)` : 'Outside active zone coverage'}</strong>
            {result.winner && <span className="ov-chip">Priority winner: {result.winner.name} ({result.winner.surgeMultiplier ?? 1}x)</span>}
            {result.source === 'local' && <span className="small muted">(local preview · {result.note})</span>}
          </div>
          <div className="row" style={{ gap: 8 }}>
            {VERTICAL_SERVICES.map(([k, label]) => {
              const ok = result.byService ? Boolean(result.byService[k]) : (result.zones ?? []).some((z) => (z.services ?? []).includes(k));
              return (
                <span key={k} className={`badge ${ok ? 'good' : ''}`}>
                  {label}: {ok ? 'Covered' : 'Not covered'}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function useDialog(onClose) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);
  return [ref, onClose];
}

function ZoneEditor({ zone, onClose, onSaved }) {
  const isNew = !zone._id;
  const [form, setForm] = useState(() =>
    isNew
      ? EMPTY
      : {
          name: zone.name,
          citySlug: zone.citySlug ?? '',
          kind: zone.kind,
          lat: zone.center?.coordinates?.[1] ?? '',
          lng: zone.center?.coordinates?.[0] ?? '',
          radiusKm: zone.radiusKm ?? 5,
          polygon: (zone.polygon ?? []).map((p) => p.join(', ')).join('\n'),
          services: zone.services ?? [],
          surgeMultiplier: zone.surgeMultiplier ?? 1,
          priority: zone.priority ?? 0,
          active: zone.active,
        },
  );
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dialog] = useDialog();
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const toggleService = (s) => setForm((f) => ({ ...f, services: f.services.includes(s) ? f.services.filter((x) => x !== s) : [...f.services, s] }));

  const save = async (e) => {
    e.preventDefault();
    setError(null);
    const body = {
      name: form.name.trim(),
      kind: form.kind,
      services: form.services,
      surgeMultiplier: Number(form.surgeMultiplier),
      priority: Math.round(Number(form.priority)),
      active: form.active,
      ...(form.citySlug.trim() && { citySlug: form.citySlug.trim().toLowerCase() }),
    };
    if (!(body.surgeMultiplier >= 0.5 && body.surgeMultiplier <= 5)) return setError(new Error('Surge multiplier must be between 0.5 and 5'));
    if (form.kind === 'radius') {
      const radiusKm = Number(form.radiusKm);
      if (form.lat === '' || form.lng === '' || !(Math.abs(Number(form.lat)) <= 90) || !(Math.abs(Number(form.lng)) <= 180)) return setError(new Error('Enter a valid centre latitude and longitude'));
      if (!(radiusKm >= 1 && radiusKm <= 100)) return setError(new Error('Radius must be between 1 and 100 km'));
      body.center = { lat: Number(form.lat), lng: Number(form.lng) };
      body.radiusKm = radiusKm;
    } else {
      const polygon = parsePolygon(form.polygon);
      if (polygon.length < 3 || polygon.some((p) => p.length !== 2 || p.some(Number.isNaN))) return setError(new Error('Enter at least 3 points, one "longitude, latitude" per line'));
      body.polygon = polygon;
    }
    setBusy(true);
    try {
      if (isNew) await api.post('/admin/zones', body);
      else await api.patch(`/admin/zones/${zone._id}`, body);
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
        <h2>{isNew ? 'New zone' : `Edit ${zone.name}`}</h2>
        <div className="grid-fields">
          <label className="field">
            Name
            <input value={form.name} onChange={set('name')} required minLength={2} maxLength={100} autoFocus />
          </label>
          <label className="field">
            City slug
            <input className="mono" value={form.citySlug} onChange={set('citySlug')} pattern="[a-z0-9\-]{2,40}" placeholder="bengaluru" />
          </label>
          <label className="field">
            Shape
            <select value={form.kind} onChange={set('kind')}>
              <option value="radius">Radius around a point</option>
              <option value="polygon">Polygon</option>
            </select>
          </label>
          <label className="field">
            Surge multiplier
            <input type="number" min={0.5} max={5} step={0.1} value={form.surgeMultiplier} onChange={set('surgeMultiplier')} required />
          </label>
        </div>
        {form.kind === 'radius' ? (
          <div className="grid-fields three">
            <label className="field">
              Centre latitude
              <input type="number" step="any" min={-90} max={90} value={form.lat} onChange={set('lat')} required />
            </label>
            <label className="field">
              Centre longitude
              <input type="number" step="any" min={-180} max={180} value={form.lng} onChange={set('lng')} required />
            </label>
            <label className="field">
              Radius (km)
              <input type="number" step="any" min={1} max={100} value={form.radiusKm} onChange={set('radiusKm')} required />
            </label>
          </div>
        ) : (
          <label className="field">
            Corners (one "longitude, latitude" per line, at least 3)
            <textarea className="mono" rows={5} value={form.polygon} onChange={set('polygon')} required placeholder={'77.59, 12.97\n77.62, 12.97\n77.60, 13.00'} />
          </label>
        )}
        <fieldset className="choices">
          <legend>Services in this zone</legend>
          {SERVICES.map((s) => (
            <label key={s} className="choice">
              <input type="checkbox" checked={form.services.includes(s)} onChange={() => toggleService(s)} /> {s}
            </label>
          ))}
        </fieldset>
        <div className="grid-fields">
          <label className="field">
            Priority (higher wins)
            <input type="number" step={1} value={form.priority} onChange={set('priority')} />
          </label>
          <label className="choice" style={{ alignSelf: 'end' }}>
            <input type="checkbox" checked={form.active} onChange={set('active')} /> Switched on
          </label>
        </div>
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => dialog.current.close()}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : isNew ? 'Create zone' : 'Save zone'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function VendorAssign({ zone, onClose, onSaved }) {
  const { data, error: loadError } = useApi('/admin/vendors', { status: 'active', limit: 100 });
  const [picked, setPicked] = useState(() => new Set((zone.assignedVendors ?? []).map((v) => v._id ?? v)));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dialog] = useDialog();
  // Vendors already assigned but not in the loaded page stay selected.
  const known = new Map((zone.assignedVendors ?? []).filter((v) => v._id).map((v) => [v._id, v]));
  (data?.items ?? []).forEach((v) => known.set(v._id, v));
  const flip = (id) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.put(`/admin/zones/${zone._id}/vendors`, { vendorIds: [...picked] });
      onSaved();
      dialog.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} style={{ width: 'min(520px, calc(100vw - 32px))' }}>
      <form className="stack" onSubmit={save}>
        <h2>Vendors in {zone.name}</h2>
        <ErrorNote error={loadError} />
        <ul className="pf-list" style={{ maxHeight: 320, overflow: 'auto' }}>
          {[...known.values()].map((v) => (
            <li key={v._id}>
              <label className="choice">
                <input type="checkbox" checked={picked.has(v._id)} onChange={() => flip(v._id)} /> {v.businessName}
              </label>
              <span className="small muted">{v.address?.city}</span>
            </li>
          ))}
        </ul>
        {data && !known.size && <div className="empty">No active vendors</div>}
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <span className="small muted">{picked.size} selected</span>
          <button type="button" onClick={() => dialog.current.close()}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save vendors'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function DiscoveryRules({ editable }) {
  const { data, error, reload } = useApi('/admin/discovery-rules');
  const [form, setForm] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!data) return;
    setForm({
      defaultRadiusKm: data.defaultRadiusKm,
      maxRadiusKm: data.maxRadiusKm,
      minVendorRating: data.minVendorRating,
      sortDefault: data.sortDefault,
      boostVerifiedVendors: data.boostVerifiedVendors,
      hideOutOfStockProducts: data.hideOutOfStockProducts,
      overrides: (data.cityOverrides ?? []).map((o) => ({ citySlug: o.citySlug, radiusKm: o.radiusKm ?? '', maxRadiusKm: o.maxRadiusKm ?? '' })),
    });
  }, [data]);

  if (!form) return <ErrorNote error={error} />;
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const setOv = (i, key, value) => setForm((f) => ({ ...f, overrides: f.overrides.map((o, j) => (j === i ? { ...o, [key]: value } : o)) }));

  const save = async (e) => {
    e.preventDefault();
    setSaveError(null);
    setSaved(false);
    const def = Number(form.defaultRadiusKm);
    const max = Number(form.maxRadiusKm);
    const rating = Number(form.minVendorRating);
    if (!(def >= 1 && def <= 200)) return setSaveError(new Error('Default radius must be 1 to 200 km'));
    if (!(max >= 1 && max <= 300)) return setSaveError(new Error('Max radius must be 1 to 300 km'));
    if (def > max) return setSaveError(new Error('Default radius cannot exceed max radius'));
    if (!(rating >= 0 && rating <= 5)) return setSaveError(new Error('Minimum rating must be 0 to 5'));
    const cityOverrides = [];
    for (const o of form.overrides) {
      const slug = o.citySlug.trim().toLowerCase();
      if (!/^[a-z0-9-]{2,40}$/.test(slug)) return setSaveError(new Error('City override slugs use lowercase letters, digits and hyphens'));
      const r = o.radiusKm === '' ? undefined : Number(o.radiusKm);
      const m = o.maxRadiusKm === '' ? undefined : Number(o.maxRadiusKm);
      if ((r !== undefined && !(r >= 1 && r <= 200)) || (m !== undefined && !(m >= 1 && m <= 300))) return setSaveError(new Error(`${slug}: radius 1 to 200, max radius 1 to 300`));
      if (r !== undefined && m !== undefined && r > m) return setSaveError(new Error(`${slug}: radius cannot exceed max radius`));
      cityOverrides.push({ citySlug: slug, ...(r !== undefined && { radiusKm: r }), ...(m !== undefined && { maxRadiusKm: m }) });
    }
    setBusy(true);
    try {
      await api.put('/admin/discovery-rules', {
        defaultRadiusKm: def,
        maxRadiusKm: max,
        minVendorRating: rating,
        sortDefault: form.sortDefault,
        boostVerifiedVendors: form.boostVerifiedVendors,
        hideOutOfStockProducts: form.hideOutOfStockProducts,
        cityOverrides,
      });
      setSaved(true);
      reload();
    } catch (err) {
      setSaveError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <form className="stack" onSubmit={save}>
        <h2 style={{ margin: 0 }}>Discovery rules</h2>
        <fieldset disabled={!editable || busy} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
          <div className="grid-fields three">
            <label className="field">
              Default radius (km)
              <input type="number" min={1} max={200} step="any" value={form.defaultRadiusKm} onChange={set('defaultRadiusKm')} required />
            </label>
            <label className="field">
              Max radius (km)
              <input type="number" min={1} max={300} step="any" value={form.maxRadiusKm} onChange={set('maxRadiusKm')} required />
            </label>
            <label className="field">
              Min vendor rating
              <input type="number" min={0} max={5} step="any" value={form.minVendorRating} onChange={set('minVendorRating')} required />
            </label>
          </div>
          <div className="grid-fields">
            <label className="field">
              Default sort
              <select value={form.sortDefault} onChange={set('sortDefault')}>
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <div className="stack" style={{ gap: 6 }}>
              <label className="choice">
                <input type="checkbox" checked={form.boostVerifiedVendors} onChange={set('boostVerifiedVendors')} /> Boost verified vendors
              </label>
              <label className="choice">
                <input type="checkbox" checked={form.hideOutOfStockProducts} onChange={set('hideOutOfStockProducts')} /> Hide out-of-stock products
              </label>
            </div>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <strong className="small">City overrides</strong>
            {form.overrides.map((o, i) => (
              <div key={i} className="grid-fields three">
                <input className="mono" aria-label="City slug" placeholder="city slug" value={o.citySlug} onChange={(e) => setOv(i, 'citySlug', e.target.value)} />
                <input type="number" aria-label="Radius km" placeholder="radius km" min={1} max={200} step="any" value={o.radiusKm} onChange={(e) => setOv(i, 'radiusKm', e.target.value)} />
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <input type="number" aria-label="Max radius km" placeholder="max km" min={1} max={300} step="any" value={o.maxRadiusKm} onChange={(e) => setOv(i, 'maxRadiusKm', e.target.value)} />
                  <button type="button" onClick={() => setForm((f) => ({ ...f, overrides: f.overrides.filter((_, j) => j !== i) }))}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
            <div>
              <button type="button" onClick={() => setForm((f) => ({ ...f, overrides: [...f.overrides, { citySlug: '', radiusKm: '', maxRadiusKm: '' }] }))}>
                Add city override
              </button>
            </div>
          </div>
        </fieldset>
        <ErrorNote error={saveError} />
        {editable && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {saved && <span className="small muted">Saved</span>}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save rules'}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
