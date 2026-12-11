import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Pager, Table, formatDate, formatRupees, useApi } from '../ui.jsx';
import { useFilters } from '../useFilters.js';

// Delivery fleet, dispatch and rider money. Amounts are shown in rupees and sent as integer paise.
const PARTNER_STATUSES = ['pending', 'approved', 'rejected', 'suspended'];
const AVAILABILITY = ['offline', 'available', 'busy'];
const DISPATCH_STATUSES = ['unassigned', 'assigned', 'picked_up', 'delivered', 'exception', 'cancelled'];
const ENTRY_TYPES = ['earning', 'cod_collection', 'cash_deposit', 'withdrawal', 'adjustment'];
const WITHDRAWAL_STATUSES = ['pending', 'approved', 'paid', 'rejected'];

// Exact rupees -> paise using string maths (no floating point). Returns null if not a valid amount.
export const toPaise = (text) => {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(text).trim());
  if (!m) return null;
  const value = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0') || 0);
  return m[1] ? -value : value;
};
const fromPaise = (p) => (p === undefined || p === null ? '' : (p / 100).toFixed(2));
const label = (s) => s.replaceAll('_', ' ');

function Modal({ title, onClose, children, width = 520 }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} style={{ width: `min(${width}px, calc(100vw - 32px))` }}>
      <div className="stack">
        <h2>{title}</h2>
        {children(() => ref.current.close())}
      </div>
    </dialog>
  );
}

// fields: [{ name, label, type?: text|number|select|textarea, options?, required?, init? , step?}]
function FormModal({ title, message, fields, submitLabel, danger, onSubmit, onClose, confirmLine }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.name, f.init ?? ''])));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose}>
      {(close) => (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await onSubmit(values);
              close();
            } catch (err) {
              setError(err);
            } finally {
              setBusy(false);
            }
          }}
        >
          {message && <p className="muted small" style={{ margin: 0 }}>{message}</p>}
          {fields.map((f) => (
            <label className="field" key={f.name}>
              {f.label}
              {f.type === 'select' ? (
                <select value={values[f.name]} required={f.required} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}>
                  {f.options.map(([value, text]) => (
                    <option key={value} value={value}>{text}</option>
                  ))}
                </select>
              ) : f.type === 'textarea' ? (
                <textarea value={values[f.name]} required={f.required} maxLength={500} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
              ) : (
                <input type={f.type ?? 'text'} step={f.step} inputMode={f.type === 'number' ? 'decimal' : undefined} value={values[f.name]} required={f.required} placeholder={f.placeholder} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
              )}
            </label>
          ))}
          {confirmLine && <div className="notice small"><strong>{confirmLine(values)}</strong></div>}
          <ErrorNote error={error} />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" onClick={close}>Cancel</button>
            <button type="submit" className={danger ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Working…' : submitLabel}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

const TABS = [
  ['partners', 'Partners', 'orders.read'],
  ['dispatch', 'Dispatch', 'orders.read'],
  ['earnings', 'Earnings', 'orders.read', 'finance.manage'],
  ['ledger', 'Wallet ledger', 'orders.read', 'finance.manage'],
  ['withdrawals', 'Withdrawals', 'orders.read', 'finance.manage'],
  ['cash', 'Cash controls', 'finance.manage'],
  ['fees', 'Fees', 'finance.manage'],
];

export default function Delivery() {
  const { can } = useSession();
  const [filters, setFilter] = useFilters();
  const tabs = TABS.filter(([, , ...perms]) => perms.some(can));
  const tab = tabs.some(([k]) => k === filters.tab) ? filters.tab : tabs[0]?.[0];
  const props = { filters, setFilter, can };

  return (
    <div className="stack">
      <div className="page-head">
        <h1>Delivery</h1>
      </div>
      <section className="card">
        <div className="tabs" role="tablist">
          {tabs.map(([k, text]) => (
            <button key={k} role="tab" aria-selected={k === tab} className={`tab ${k === tab ? 'active' : ''}`} onClick={() => setFilter({ tab: k, status: '', q: '', partnerId: '', type: '', availability: '' })}>
              {text}
            </button>
          ))}
        </div>
        {tab === 'partners' && <PartnersTab {...props} />}
        {tab === 'dispatch' && <DispatchTab {...props} />}
        {tab === 'earnings' && <EarningsTab {...props} />}
        {tab === 'ledger' && <LedgerTab {...props} />}
        {tab === 'withdrawals' && <WithdrawalsTab {...props} />}
        {tab === 'cash' && <CashTab />}
        {tab === 'fees' && <FeesTab />}
        {!tab && <div className="empty">You do not have access to any delivery section</div>}
      </section>
    </div>
  );
}

function Filters({ children }) {
  return <div className="filters" style={{ margin: '12px 0' }}>{children}</div>;
}

const statusOptions = (list, any) => [['', any], ...list.map((s) => [s, label(s)])];
function Select({ value, onChange, options, name }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={name}>
      {options.map(([v, t]) => (
        <option key={v} value={v}>{t}</option>
      ))}
    </select>
  );
}

// ---- Partners ----

function PartnersTab({ filters, setFilter, can }) {
  const { data, error, loading, reload } = useApi('/admin/delivery/partners', { page: filters.page, status: filters.status, availability: filters.availability, q: filters.q, city: filters.city });
  const [dialog, setDialog] = useState(null);
  const manage = can('orders.manage');
  const review = (p, action, needNote) => setDialog({
    title: `${label(action)} ${p.name}?`,
    fields: [{ name: 'note', label: needNote ? 'Note (required)' : 'Note (optional)', type: 'textarea', required: needNote }],
    submitLabel: label(action),
    danger: action === 'reject' || action === 'suspend',
    onSubmit: async (v) => {
      await api.post(`/admin/delivery/partners/${p._id}/review`, { action, ...(v.note.trim() && { note: v.note.trim() }) });
      reload();
    },
  });

  return (
    <>
      <Filters>
        <input type="search" placeholder="Name, phone, vehicle" defaultValue={filters.q} onKeyDown={(e) => e.key === 'Enter' && setFilter('q', e.currentTarget.value)} aria-label="Search" />
        <input type="search" placeholder="City" defaultValue={filters.city} onKeyDown={(e) => e.key === 'Enter' && setFilter('city', e.currentTarget.value)} aria-label="City" />
        <Select name="Status" value={filters.status} onChange={(v) => setFilter('status', v)} options={statusOptions(PARTNER_STATUSES, 'Any status')} />
        <Select name="Availability" value={filters.availability} onChange={(v) => setFilter('availability', v)} options={statusOptions(AVAILABILITY, 'Any availability')} />
        {manage && (
          <button className="primary" onClick={() => setDialog({
            title: 'New delivery partner',
            message: 'Creates a pending application. Approve it afterwards to allow assignments.',
            fields: [
              { name: 'name', label: 'Name', required: true },
              { name: 'phone', label: 'Mobile number (10 digits)', required: true },
              { name: 'email', label: 'Email', type: 'email' },
              { name: 'city', label: 'City' },
              { name: 'vehicleType', label: 'Vehicle type' },
              { name: 'vehicleNumber', label: 'Vehicle number' },
            ],
            submitLabel: 'Create partner',
            onSubmit: async (v) => {
              const body = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()]).filter(([, x]) => x));
              await api.post('/admin/delivery/partners', body);
              reload();
            },
          })}>
            <Plus size={16} /> New partner
          </button>
        )}
      </Filters>
      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading…</div>}
      <Table
        rows={data?.items}
        empty="No delivery partners match these filters"
        columns={[
          { label: 'Partner', render: (p) => <><strong>{p.name}</strong><div className="small muted">{p.phone}{p.email ? ` · ${p.email}` : ''}</div></> },
          { label: 'City', render: (p) => p.city ?? '—' },
          { label: 'Vehicle', render: (p) => [p.vehicleType, p.vehicleNumber].filter(Boolean).join(' · ') || '—' },
          { label: 'Status', render: (p) => <Badge value={p.status} /> },
          { label: 'Availability', render: (p) => <Badge value={p.availability} /> },
          { label: 'Deliveries', num: true, render: (p) => p.completedDeliveries ?? 0 },
          { label: 'Actions', render: (p) => (
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <button onClick={() => setDialog({ detail: p._id })}>Details</button>
              {manage && ['pending', 'rejected'].includes(p.status) && <button onClick={() => review(p, 'approve', false)}>Approve</button>}
              {manage && p.status === 'pending' && <button className="danger" onClick={() => review(p, 'reject', true)}>Reject</button>}
              {manage && p.status === 'approved' && <button className="danger" onClick={() => review(p, 'suspend', true)}>Suspend</button>}
              {manage && p.status === 'suspended' && <button onClick={() => review(p, 'reactivate', false)}>Reactivate</button>}
            </div>
          ) },
        ]}
      />
      <Pager data={data} onPage={(p) => setFilter('page', p)} />
      {dialog?.detail && <PartnerDetail id={dialog.detail} onClose={() => setDialog(null)} />}
      {dialog && !dialog.detail && <FormModal {...dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

function PartnerDetail({ id, onClose }) {
  const { data: p, error } = useApi(`/admin/delivery/partners/${id}`);
  const rows = p && [
    ['Status', <Badge key="s" value={p.status} />],
    ['Availability', <Badge key="a" value={p.availability} />],
    ['Phone', p.phone],
    ['Email', p.email ?? '—'],
    ['City', p.city ?? '—'],
    ['Vehicle', [p.vehicleType, p.vehicleNumber].filter(Boolean).join(' · ') || '—'],
    ['Linked user', p.user ? `${p.user.name ?? ''} ${p.user.phone ?? ''}` : '—'],
    ['Wallet balance', formatRupees(p.walletBalancePaise)],
    ['Cash in hand', formatRupees(p.cashInHandPaise)],
    ['Active / completed', `${p.activeAssignments ?? 0} / ${p.completedDeliveries ?? 0}`],
    ['KYC documents', p.kycDocs?.length ? p.kycDocs.map((d) => d.kind + (d.name ? ` (${d.name})` : '')).join(', ') : 'None'],
    ['Reviewed', p.reviewedAt ? `${formatDate(p.reviewedAt)} by ${p.reviewedBy?.name ?? p.reviewedBy?.email ?? '—'}` : '—'],
    ['Review note', p.reviewNote ?? '—'],
  ];
  return (
    <Modal title={p?.name ?? 'Delivery partner'} onClose={onClose} width={560}>
      {(close) => (
        <>
          <ErrorNote error={error} />
          {rows && (
            <dl className="stack" style={{ margin: 0, gap: 6 }}>
              {rows.map(([k, v]) => (
                <div className="row" key={k} style={{ justifyContent: 'space-between' }}><dt className="muted small">{k}</dt><dd style={{ margin: 0 }}>{v}</dd></div>
              ))}
            </dl>
          )}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button onClick={close}>Close</button></div>
        </>
      )}
    </Modal>
  );
}

// ---- Dispatch ----

function DispatchTab({ filters, setFilter, can }) {
  const { data, error, loading, reload } = useApi('/admin/delivery/dispatch', { page: filters.page, status: filters.status, partnerId: filters.partnerId, city: filters.city });
  const [dialog, setDialog] = useState(null);
  const manage = can('orders.manage');
  const post = (path, body) => async () => { await api.post(path, body); reload(); };

  const assign = (d, reassign) => setDialog({
    title: reassign ? `Resolve exception ${d.code}` : `Assign ${d.code}`,
    message: reassign ? 'Leave the partner empty to put the dispatch back to unassigned.' : 'Only approved partners can be assigned.',
    fields: [
      { name: 'partnerId', label: 'Partner id', required: !reassign, placeholder: '24-character id from the Partners tab' },
      { name: 'note', label: reassign ? 'Resolution note (required)' : 'Note (optional)', required: reassign },
    ],
    submitLabel: reassign ? 'Resolve' : 'Assign',
    onSubmit: async (v) => {
      if (reassign) await api.post(`/admin/delivery/dispatch/${d._id}/resolve-exception`, { resolutionNote: v.note.trim(), ...(v.partnerId.trim() && { reassignPartnerId: v.partnerId.trim() }) });
      else await api.post(`/admin/delivery/dispatch/${d._id}/assign`, { partnerId: v.partnerId.trim(), ...(v.note.trim() && { note: v.note.trim() }) });
      reload();
    },
  });

  const setStatus = (d, status) => setDialog({
    title: `Mark ${d.code} as ${label(status)}?`,
    fields: [
      ...(status === 'delivered' ? [{ name: 'cod', label: `COD collected (₹), default ${fromPaise(d.codAmountPaise)}`, type: 'number', step: '0.01', init: fromPaise(d.codAmountPaise) }] : []),
      { name: 'reason', label: status === 'exception' ? 'Reason' : 'Note (optional)' },
    ],
    submitLabel: label(status),
    danger: status === 'cancelled' || status === 'exception',
    onSubmit: async (v) => {
      let codCollectedPaise;
      if (status === 'delivered' && v.cod !== '') {
        codCollectedPaise = toPaise(v.cod);
        if (codCollectedPaise === null || codCollectedPaise < 0) throw new Error('Enter the COD amount in rupees, up to 2 decimals');
      }
      await api.post(`/admin/delivery/dispatch/${d._id}/status`, { status, ...(codCollectedPaise !== undefined && { codCollectedPaise }), ...(v.reason.trim() && { reason: v.reason.trim() }) });
      reload();
    },
  });

  return (
    <>
      <Filters>
        <Select name="Status" value={filters.status} onChange={(v) => setFilter('status', v)} options={statusOptions(DISPATCH_STATUSES, 'Any status')} />
        <input type="search" placeholder="City" defaultValue={filters.city} onKeyDown={(e) => e.key === 'Enter' && setFilter('city', e.currentTarget.value)} aria-label="City" />
        <input type="search" placeholder="Partner id" defaultValue={filters.partnerId} onKeyDown={(e) => e.key === 'Enter' && setFilter('partnerId', e.currentTarget.value)} aria-label="Partner id" />
        {manage && (
          <button className="primary" onClick={() => setDialog({
            title: 'New dispatch',
            message: 'Give an order id, or pickup and drop addresses. The fee defaults to the base fee plus per-km rate.',
            fields: [
              { name: 'orderId', label: 'Order id (optional)' },
              { name: 'city', label: 'City' },
              { name: 'pickupAddress', label: 'Pickup address' },
              { name: 'dropAddress', label: 'Drop address' },
              { name: 'distanceKm', label: 'Distance (km)', type: 'number', step: '0.1' },
              { name: 'fee', label: 'Delivery fee (₹), blank for default', type: 'number', step: '0.01' },
              { name: 'cod', label: 'COD amount (₹)', type: 'number', step: '0.01' },
              { name: 'deliveryInstructions', label: 'Instructions' },
            ],
            submitLabel: 'Create dispatch',
            onSubmit: async (v) => {
              const body = {};
              for (const k of ['orderId', 'city', 'pickupAddress', 'dropAddress', 'deliveryInstructions']) if (v[k].trim()) body[k] = v[k].trim();
              if (v.distanceKm !== '') body.distanceKm = Number(v.distanceKm);
              for (const [field, key] of [['fee', 'feePaise'], ['cod', 'codAmountPaise']]) {
                if (v[field] === '') continue;
                const paise = toPaise(v[field]);
                if (paise === null || paise < 0) throw new Error('Enter amounts in rupees, up to 2 decimals');
                body[key] = paise;
              }
              await api.post('/admin/delivery/dispatch', body);
              reload();
            },
          })}>
            <Plus size={16} /> New dispatch
          </button>
        )}
      </Filters>
      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading…</div>}
      <Table
        rows={data?.items}
        empty="No dispatches match these filters"
        columns={[
          { label: 'Code', render: (d) => <><span className="mono">{d.code}</span>{d.order && <div className="small muted">Order {d.order.code}</div>}</> },
          { label: 'Route', render: (d) => <span className="small">{d.pickupAddress ?? '—'} → {d.dropAddress ?? '—'}{d.city ? ` (${d.city})` : ''}</span> },
          { label: 'Partner', render: (d) => (d.partner ? <>{d.partner.name}<div className="small muted">{d.partner.phone}</div></> : '—') },
          { label: 'Fee', num: true, render: (d) => formatRupees(d.feePaise) },
          { label: 'COD', num: true, render: (d) => formatRupees(d.codAmountPaise) },
          { label: 'Status', render: (d) => <><Badge value={d.status} />{d.exceptionReason && <div className="small muted">{d.exceptionReason}</div>}</> },
          { label: 'Actions', render: (d) => manage && (
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              {['unassigned', 'exception'].includes(d.status) && <button onClick={() => assign(d, false)}>Assign</button>}
              {d.status === 'assigned' && <button onClick={() => setStatus(d, 'picked_up')}>Picked up</button>}
              {['assigned', 'picked_up'].includes(d.status) && <button onClick={() => setStatus(d, 'delivered')}>Delivered</button>}
              {d.status === 'exception' && <button onClick={() => assign(d, true)}>Resolve</button>}
              {['unassigned', 'assigned', 'picked_up'].includes(d.status) && <button className="danger" onClick={() => setStatus(d, 'exception')}>Exception</button>}
              {['unassigned', 'assigned', 'picked_up', 'exception'].includes(d.status) && <button className="danger" onClick={() => setStatus(d, 'cancelled')}>Cancel</button>}
            </div>
          ) },
        ]}
      />
      <Pager data={data} onPage={(p) => setFilter('page', p)} />
      {dialog && <FormModal {...dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

// ---- Earnings ----

function EarningsTab({ filters, setFilter }) {
  const { data, error, loading } = useApi('/admin/delivery/earnings', { page: filters.page, city: filters.city, partnerId: filters.partnerId });
  const s = data?.summary;
  return (
    <>
      <Filters>
        <input type="search" placeholder="City" defaultValue={filters.city} onKeyDown={(e) => e.key === 'Enter' && setFilter('city', e.currentTarget.value)} aria-label="City" />
      </Filters>
      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading…</div>}
      {s && (
        <div className="tiles" style={{ marginBottom: 12 }}>
          {[
            ['Partners', s.totalPartners],
            ['Deliveries', s.totalDeliveries],
            ['Earned', formatRupees(s.totalEarnedPaise)],
            ['Wallet balances', formatRupees(s.totalWalletBalancePaise)],
            ['COD collected', formatRupees(s.totalCodCollectedPaise)],
            ['Cash in hand', formatRupees(s.totalCashInHandPaise)],
            ['Cash deposited', formatRupees(s.totalCashDepositedPaise)],
            ['Withdrawn', formatRupees(s.totalWithdrawnPaise)],
            [`Over COD limit (${formatRupees(s.globalCodLimitPaise)})`, s.partnersOverCodLimit],
          ].map(([k, v]) => (
            <div className="tile" key={k}><div className="small muted">{k}</div><div className="kpi-value">{v}</div></div>
          ))}
        </div>
      )}
      <Table
        rows={data?.items}
        empty="No partners"
        columns={[
          { label: 'Partner', render: (p) => <>{p.name}<div className="small muted">{p.phone} · {p.city ?? '—'}</div></> },
          { label: 'Deliveries', num: true, render: (p) => p.completedDeliveries },
          { label: 'Earned', num: true, render: (p) => formatRupees(p.totalEarnedPaise) },
          { label: 'Wallet', num: true, render: (p) => formatRupees(p.walletBalancePaise) },
          { label: 'COD collected', num: true, render: (p) => formatRupees(p.totalCodCollectedPaise) },
          { label: 'Cash in hand', num: true, render: (p) => <>{formatRupees(p.cashInHandPaise)}{p.codLimitExceeded && <span className="badge serious" style={{ marginLeft: 6 }}>over limit</span>}</> },
          { label: 'Deposited', num: true, render: (p) => formatRupees(p.totalCashDepositedPaise) },
          { label: 'Withdrawn', num: true, render: (p) => formatRupees(p.totalWithdrawnPaise) },
        ]}
      />
      <Pager data={data} onPage={(p) => setFilter('page', p)} />
    </>
  );
}

// ---- Wallet ledger ----

function LedgerTab({ filters, setFilter, can }) {
  const { data, error, loading, reload } = useApi('/admin/delivery/wallet-ledger', { page: filters.page, type: filters.type, partnerId: filters.partnerId });
  const [dialog, setDialog] = useState(null);
  const adjust = () => setDialog({
    title: 'Wallet adjustment',
    message: 'Cash deposit reduces the rider\'s cash in hand (positive amount). Adjustment changes the wallet balance; use a negative amount to deduct.',
    fields: [
      { name: 'partnerId', label: 'Partner id', required: true },
      { name: 'type', label: 'Type', type: 'select', init: 'cash_deposit', options: [['cash_deposit', 'Cash deposit'], ['adjustment', 'Wallet adjustment']] },
      { name: 'amount', label: 'Amount (₹)', type: 'number', step: '0.01', required: true },
      { name: 'note', label: 'Note (required)', required: true },
    ],
    confirmLine: (v) => {
      const p = toPaise(v.amount);
      return p === null ? 'Enter an amount in rupees' : `You are recording ${v.type === 'cash_deposit' ? 'a cash deposit of' : 'a wallet adjustment of'} ${formatRupees(p)}`;
    },
    submitLabel: 'Record',
    onSubmit: async (v) => {
      const amountPaise = toPaise(v.amount);
      if (!amountPaise) throw new Error('Enter a non-zero amount in rupees, up to 2 decimals');
      await api.post('/admin/delivery/wallet-ledger/adjust', { partnerId: v.partnerId.trim(), type: v.type, amountPaise, note: v.note.trim() });
      reload();
    },
  });
  return (
    <>
      <Filters>
        <Select name="Type" value={filters.type} onChange={(v) => setFilter('type', v)} options={statusOptions(ENTRY_TYPES, 'Any type')} />
        <input type="search" placeholder="Partner id" defaultValue={filters.partnerId} onKeyDown={(e) => e.key === 'Enter' && setFilter('partnerId', e.currentTarget.value)} aria-label="Partner id" />
        {can('finance.manage') && <button className="primary" onClick={adjust}>Record deposit / adjustment</button>}
      </Filters>
      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading…</div>}
      <Table
        rows={data?.items}
        empty="No ledger entries"
        columns={[
          { label: 'When', render: (e) => formatDate(e.createdAt) },
          { label: 'Partner', render: (e) => <>{e.partner?.name ?? '—'}<div className="small muted">{e.partner?.phone}</div></> },
          { label: 'Type', render: (e) => <Badge value={e.type} /> },
          { label: 'Amount', num: true, render: (e) => formatRupees(e.amountPaise) },
          { label: 'Balance after', num: true, render: (e) => formatRupees(e.balanceAfterPaise) },
          { label: 'Dispatch', render: (e) => e.assignment?.code ?? '—' },
          { label: 'Note', render: (e) => <span className="small">{e.note ?? '—'}{e.by ? ` · ${e.by.name ?? e.by.email}` : ''}</span> },
        ]}
      />
      <Pager data={data} onPage={(p) => setFilter('page', p)} />
      {dialog && <FormModal {...dialog} onClose={() => { setDialog(null); }} />}
    </>
  );
}

// ---- Withdrawals ----

function WithdrawalsTab({ filters, setFilter, can }) {
  const { data, error, loading, reload } = useApi('/admin/delivery/withdrawals', { page: filters.page, status: filters.status, partnerId: filters.partnerId });
  const [dialog, setDialog] = useState(null);
  const decide = (w, action) => setDialog({
    title: `${label(action)} withdrawal`,
    message: `${w.partner?.name ?? 'Partner'} requested ${formatRupees(w.amountPaise)}.${action === 'reject' ? ' The amount is returned to the rider wallet.' : ''}`,
    fields: [
      ...(action === 'mark_paid' ? [{ name: 'utr', label: 'UTR / bank reference (required)', required: true }] : []),
      { name: 'note', label: 'Note (optional)' },
    ],
    confirmLine: () => `${label(action)}: ${formatRupees(w.amountPaise)}`,
    submitLabel: label(action),
    danger: action === 'reject',
    onSubmit: async (v) => {
      await api.post(`/admin/delivery/withdrawals/${w._id}/decision`, { action, ...(v.utr?.trim() && { utr: v.utr.trim() }), ...(v.note.trim() && { note: v.note.trim() }) });
      reload();
    },
  });
  const money = can('finance.manage');
  return (
    <>
      <Filters>
        <Select name="Status" value={filters.status} onChange={(v) => setFilter('status', v)} options={statusOptions(WITHDRAWAL_STATUSES, 'Any status')} />
        <input type="search" placeholder="Partner id" defaultValue={filters.partnerId} onKeyDown={(e) => e.key === 'Enter' && setFilter('partnerId', e.currentTarget.value)} aria-label="Partner id" />
      </Filters>
      <ErrorNote error={error} />
      {loading && !data && <div className="empty">Loading…</div>}
      <Table
        rows={data?.items}
        empty="No withdrawal requests"
        columns={[
          { label: 'Requested', render: (w) => formatDate(w.createdAt) },
          { label: 'Partner', render: (w) => <>{w.partner?.name ?? '—'}<div className="small muted">Wallet {formatRupees(w.partner?.walletBalancePaise)}</div></> },
          { label: 'Amount', num: true, render: (w) => formatRupees(w.amountPaise) },
          { label: 'Bank', render: (w) => (w.bankLast4 ? `•••• ${w.bankLast4}` : '—') },
          { label: 'Status', render: (w) => <><Badge value={w.status} />{w.utr && <div className="small muted mono">{w.utr}</div>}</> },
          { label: 'Actions', render: (w) => money && (
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              {w.status === 'pending' && <button onClick={() => decide(w, 'approve')}>Approve</button>}
              {['pending', 'approved'].includes(w.status) && <button onClick={() => decide(w, 'mark_paid')}>Mark paid</button>}
              {['pending', 'approved'].includes(w.status) && <button className="danger" onClick={() => decide(w, 'reject')}>Reject</button>}
            </div>
          ) },
        ]}
      />
      <Pager data={data} onPage={(p) => setFilter('page', p)} />
      {dialog && <FormModal {...dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

// ---- Settings forms (cash controls and fees) ----

function SettingsForm({ path, fields, intro }) {
  const { data, error, reload } = useApi(path);
  const [form, setForm] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(null);

  useEffect(() => {
    if (data) setForm(Object.fromEntries(fields.map((f) => [f.key, f.money ? fromPaise(data[f.key]) : (data[f.key] ?? '')])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const build = () => {
    const body = {};
    for (const f of fields) {
      if (f.money) {
        const p = toPaise(form[f.key]);
        if (p === null || p < 0) throw new Error(`${f.label}: enter rupees, up to 2 decimals`);
        body[f.key] = p;
      } else body[f.key] = form[f.key].trim();
    }
    return body;
  };

  return (
    <div className="stack" style={{ marginTop: 12, maxWidth: 560 }}>
      <p className="muted small" style={{ margin: 0 }}>{intro}</p>
      <ErrorNote error={error ?? saveError} />
      {form && (
        <form className="stack" onSubmit={(e) => {
          e.preventDefault();
          setSaveError(null);
          try {
            const body = build();
            setConfirming(body);
          } catch (err) {
            setSaveError(err);
          }
        }}>
          {fields.map((f) => (
            <label className="field" key={f.key}>
              {f.label}
              <input type={f.money ? 'number' : 'text'} step={f.money ? '0.01' : undefined} min={f.money ? 0 : undefined} value={form[f.key]} onChange={(e) => setForm((v) => ({ ...v, [f.key]: e.target.value }))} required={f.money} />
            </label>
          ))}
          <div><button className="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Review and save'}</button></div>
        </form>
      )}
      {confirming && (
        <Modal title="Confirm changes" onClose={() => setConfirming(null)}>
          {(close) => (
            <>
              <ul className="small">
                {fields.map((f) => (
                  <li key={f.key}>{f.label}: <strong>{f.money ? formatRupees(confirming[f.key]) : confirming[f.key] || '—'}</strong></li>
                ))}
              </ul>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" onClick={close}>Cancel</button>
                <button className="primary" disabled={busy} onClick={async () => {
                  setBusy(true);
                  setSaveError(null);
                  try {
                    await api.put(path, confirming);
                    reload();
                    close();
                  } catch (err) {
                    setSaveError(err);
                    close();
                  } finally {
                    setBusy(false);
                  }
                }}>{busy ? 'Saving…' : 'Save'}</button>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}

const CashTab = () => (
  <SettingsForm
    path="/admin/delivery/cash-controls"
    intro="Limits for cash on delivery. These change what riders may carry and what dispatches may collect."
    fields={[
      { key: 'globalCodLimitPaise', label: 'Rider cash-in-hand limit (₹)', money: true },
      { key: 'maxCodOrderPaise', label: 'Max COD order amount (₹)', money: true },
      { key: 'minWithdrawalPaise', label: 'Minimum withdrawal (₹)', money: true },
    ]}
  />
);

const FeesTab = () => (
  <SettingsForm
    path="/admin/delivery/fees"
    intro="Delivery fee rules used for new dispatches and shown to customers."
    fields={[
      { key: 'baseFeePaise', label: 'Base fee (₹)', money: true },
      { key: 'perKmPaise', label: 'Per km (₹)', money: true },
      { key: 'freeDeliveryAbovePaise', label: 'Free delivery above (₹)', money: true },
      { key: 'platformFeePaise', label: 'Platform fee (₹)', money: true },
      { key: 'packagingFeePaise', label: 'Packaging fee (₹)', money: true },
      { key: 'emergencyPhone', label: 'Emergency helpline' },
    ]}
  />
);
