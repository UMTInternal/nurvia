import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi, useConfirm } from '../ui.jsx';
import { useFilters } from '../useFilters.js';
import { Picker, paiseToRupees, rupeesToPaise } from './financeCommon.jsx';

// ADM-045: loyalty points and referrals. A user's balance only moves with a ledger entry.
const TABS = { config: 'Program config', ledger: 'Points ledger', referrals: 'Referrals' };
const REASONS = {
  booking_completed: 'Booking completed',
  order_delivered: 'Order delivered',
  referral_referrer: 'Referred a friend',
  referral_referee: 'Joined by referral',
  redeemed: 'Redeemed',
  redemption_reversed: 'Redemption reversed',
  earn_reversed: 'Earn reversed',
  admin_adjust: 'Staff adjustment',
};
const who = (u) => (u ? `${u.name ?? 'Unnamed'}${u.phone ? ` · ${u.phone}` : ''}` : '—');

export default function Loyalty() {
  const [filters, setFilter] = useFilters({ tab: 'config' });
  const tab = TABS[filters.tab] ? filters.tab : 'config';
  return (
    <div className="stack">
      <div className="page-head">
        <h1>Loyalty and referrals</h1>
      </div>
      <section className="card">
        <div className="tabs" role="tablist">
          {Object.entries(TABS).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={k === tab} className={`tab ${k === tab ? 'active' : ''}`} onClick={() => setFilter({ tab: k, status: '', userId: '' })}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'config' && <Config />}
        {tab === 'ledger' && <Ledger filters={filters} setFilter={setFilter} />}
        {tab === 'referrals' && <Referrals filters={filters} setFilter={setFilter} />}
      </section>
    </div>
  );
}

const FIELDS = ['earnPointsPer100Rupees', 'referrerPoints', 'refereePoints', 'maxRedeemPct', 'referralWindowDays'];

function Config() {
  const { can } = useSession();
  const canEdit = can('marketing.manage');
  const { data, error, reload } = useApi('/admin/loyalty/config');
  const [form, setForm] = useState(null);
  const [confirm, dialog] = useConfirm();
  useEffect(() => {
    if (data) setForm({ enabled: data.enabled, pointValue: paiseToRupees(data.pointValuePaise), ...Object.fromEntries(FIELDS.map((k) => [k, String(data[k])])) });
  }, [data]);
  if (error) return <ErrorNote error={error} />;
  if (!form) return <div className="muted">Loading…</div>;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const pointValuePaise = rupeesToPaise(form.pointValue);
  const pointOk = Number.isInteger(pointValuePaise) && pointValuePaise >= 1 && pointValuePaise <= 10_000;
  const body = { enabled: form.enabled, pointValuePaise, ...Object.fromEntries(FIELDS.map((k) => [k, Number(form[k])])) };
  const changed = Object.keys(body).filter((k) => body[k] !== data[k]);

  const save = (e) => {
    e.preventDefault();
    confirm({
      title: 'Change the loyalty program?',
      message: `${changed.map((k) => `${k}: ${k === 'pointValuePaise' ? `${formatRupees(data[k])} → ${formatRupees(body[k])}` : `${data[k]} → ${body[k]}`}`).join('; ')}. A point is then worth ${formatRupees(pointValuePaise)} at checkout, including points customers already hold.`,
      reason: 'required',
      confirmLabel: 'Save',
      onConfirm: async (reason) => {
        await api.put('/admin/loyalty/config', { ...body, reason });
        reload();
      },
    });
  };

  const num = (key, label, props) => (
    <label className="field">
      {label}
      <input type="number" value={form[key]} onChange={set(key)} required disabled={!canEdit} {...props} />
    </label>
  );
  return (
    <form className="stack" style={{ marginTop: 14 }} onSubmit={save}>
      {dialog}
      <label className="choice">
        <input type="checkbox" checked={form.enabled} onChange={set('enabled')} disabled={!canEdit} /> Program on (earning and new referrals)
      </label>
      <div className="grid-fields three">
        {num('earnPointsPer100Rupees', 'Points earned per ₹100', { min: 0, max: 100, step: 0.01 })}
        <label className="field">
          Value of one point (₹)
          <input type="number" min={0.01} max={100} step={0.01} value={form.pointValue} onChange={set('pointValue')} required disabled={!canEdit} />
        </label>
        {num('maxRedeemPct', 'Max share of an order paid in points (%)', { min: 0, max: 100, step: 0.01 })}
        {num('referrerPoints', 'Points for the referrer', { min: 0, max: 100000, step: 1 })}
        {num('refereePoints', 'Points for the new user', { min: 0, max: 100000, step: 1 })}
        {num('referralWindowDays', 'Days after sign-up to use a code', { min: 1, max: 90, step: 1 })}
      </div>
      {!pointOk && <div className="small error">A point must be worth between ₹0.01 and ₹100.00, with at most two decimals.</div>}
      {canEdit && (
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="submit" className="primary" disabled={!pointOk || !changed.length}>
            Save changes
          </button>
        </div>
      )}
    </form>
  );
}

function Ledger({ filters, setFilter }) {
  const { can } = useSession();
  const { data, error, loading, reload } = useApi('/admin/loyalty/ledger', { userId: filters.userId, page: filters.page });
  const [adjusting, setAdjusting] = useState(false);
  return (
    <div className="stack" style={{ marginTop: 14 }}>
      {adjusting && <AdjustDialog onClose={() => setAdjusting(false)} onSaved={reload} />}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          {filters.userId && (
            <button onClick={() => setFilter('userId', '')} title="Clear user filter">
              User filter ✕
            </button>
          )}
        </div>
        {can('marketing.manage') && (
          <button className="primary" onClick={() => setAdjusting(true)}>
            <Plus size={16} /> Adjust user points
          </button>
        )}
      </div>
      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading…</div>}
      <Table
        rows={data?.items}
        empty="No points movements yet"
        columns={[
          { label: 'When', render: (e) => formatDate(e.createdAt) },
          {
            label: 'User',
            render: (e) => (
              <button className="link" onClick={() => setFilter('userId', e.user?._id)}>
                {who(e.user)}
              </button>
            ),
          },
          { label: 'Points', num: true, render: (e) => <strong style={{ color: e.points < 0 ? 'var(--critical)' : undefined }}>{e.points > 0 ? `+${e.points}` : e.points}</strong> },
          { label: 'Reason', render: (e) => REASONS[e.reason] ?? e.reason },
          { label: 'Note', render: (e) => e.note ?? '' },
        ]}
      />
      <Pager data={data} onPage={(p) => setFilter('page', p)} />
    </div>
  );
}

function AdjustDialog({ onClose, onSaved }) {
  const { can } = useSession();
  const ref = useRef(null);
  const [user, setUser] = useState(null);
  const [userId, setUserId] = useState('');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const { data: config } = useApi('/admin/loyalty/config');
  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  const target = user?._id ?? userId.trim();
  const n = /^-?\d+$/.test(points.trim()) ? Number(points.trim()) : NaN;
  const valid = /^[a-f\d]{24}$/i.test(target) && Number.isInteger(n) && n !== 0 && Math.abs(n) <= 100_000 && reason.trim().length >= 3;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/admin/loyalty/adjust', { userId: target, points: n, reason: reason.trim() });
      onSaved();
      ref.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} onClose={onClose} style={{ width: 'min(520px, calc(100vw - 32px))' }}>
      <form className="stack" onSubmit={submit}>
        <h2>Adjust user points</h2>
        {user ? (
          <div className="row">
            <span>
              User: <strong>{who(user)}</strong>
            </span>
            <button type="button" onClick={() => setUser(null)}>
              Change
            </button>
          </div>
        ) : can('users.read') ? (
          <Picker path="/admin/users" label="User" placeholder="Search by name, phone or email" describe={(u) => `${who(u)}${u.email ? ` · ${u.email}` : ''}`} onPick={setUser} />
        ) : (
          <label className="field">
            User ID
            <input className="mono" value={userId} onChange={(e) => setUserId(e.target.value)} required />
          </label>
        )}
        <label className="field">
          Points (negative to take away)
          <input type="number" step={1} min={-100000} max={100000} value={points} onChange={(e) => setPoints(e.target.value)} required />
        </label>
        <label className="field">
          Reason (kept in the audit log)
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={300} />
        </label>
        {Number.isInteger(n) && n !== 0 && target && (
          <div className="notice small">
            {n > 0 ? 'Adds' : 'Takes away'} <strong>{Math.abs(n).toLocaleString('en-IN')} points</strong>
            {config && <> (worth {formatRupees(Math.abs(n) * config.pointValuePaise)})</>} {n > 0 ? 'to' : 'from'} {user ? who(user) : 'this user'}.
            {n < 0 && ' Refused if the balance is too small.'}
          </div>
        )}
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => ref.current.close()}>
            Cancel
          </button>
          <button type="submit" className={n < 0 ? 'danger' : 'primary'} disabled={busy || !valid}>
            {busy ? 'Saving…' : Number.isInteger(n) && n !== 0 ? `${n > 0 ? 'Add' : 'Remove'} ${Math.abs(n)} points` : 'Adjust'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function Referrals({ filters, setFilter }) {
  const { can } = useSession();
  const { data, error, loading, reload } = useApi('/admin/loyalty/referrals', { status: filters.status, page: filters.page });
  const [confirm, dialog] = useConfirm();
  const voidReferral = (r) =>
    confirm({
      title: 'Void this referral?',
      message: `${who(r.referrer)} referred ${who(r.referee)}. Neither will get the referral points when the first booking or order completes.`,
      reason: 'required',
      danger: true,
      confirmLabel: 'Void referral',
      onConfirm: async (reason) => {
        await api.post(`/admin/loyalty/referrals/${r._id}/void`, { reason });
        reload();
      },
    });
  return (
    <div className="stack" style={{ marginTop: 14 }}>
      {dialog}
      <div className="filters">
        <select value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          <option value="pending">Pending</option>
          <option value="rewarded">Rewarded</option>
          <option value="void">Void</option>
        </select>
      </div>
      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading…</div>}
      <Table
        rows={data?.items}
        empty="No referrals yet"
        columns={[
          { label: 'Created', render: (r) => formatDate(r.createdAt) },
          { label: 'Referrer', render: (r) => who(r.referrer) },
          { label: 'New user', render: (r) => who(r.referee) },
          { label: 'Code', render: (r) => <span className="mono">{r.code}</span> },
          { label: 'Status', render: (r) => <Badge value={r.status} /> },
          { label: 'Rewarded', render: (r) => formatDate(r.rewardedAt) },
          {
            label: '',
            render: (r) =>
              r.status === 'pending' &&
              can('marketing.manage') && (
                <button className="danger" onClick={() => voidReferral(r)}>
                  Void
                </button>
              ),
          },
        ]}
      />
      <Pager data={data} onPage={(p) => setFilter('page', p)} />
    </div>
  );
}
