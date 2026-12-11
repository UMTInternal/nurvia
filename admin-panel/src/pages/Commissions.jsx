import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { ErrorNote, formatDate, useApi, useConfirm } from '../ui.jsx';

// ADM-040: platform commission rates. A category override wins over the default rate; a seller's
// own commission (set when approving the seller) wins over both for shop orders.
const pctOk = (v) => v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 50;

export default function Commissions() {
  const { can } = useSession();
  const canEdit = can('finance.manage');
  const { data, error, reload } = useApi('/admin/finance/commission');
  const { data: categories } = useApi('/admin/categories', {}, { enabled: can('vendors.read') });
  const [form, setForm] = useState(null);
  const [confirm, dialog] = useConfirm();

  useEffect(() => {
    if (data)
      setForm({
        bookingPct: String(data.bookingPct),
        marketplacePct: String(data.marketplacePct),
        overrides: (data.categoryOverrides ?? []).map((o) => ({ category: String(o.category), pct: String(o.pct) })),
      });
  }, [data]);

  if (error) return <ErrorNote error={error} />;
  if (!form) return <div className="muted">Loading…</div>;

  const nameOf = (id) => {
    const c = categories?.find((x) => x._id === id);
    return c ? `${c.name} (${c.kind})` : id;
  };
  const used = new Set(form.overrides.map((o) => o.category));
  const valid = pctOk(form.bookingPct) && pctOk(form.marketplacePct) && form.overrides.every((o) => o.category && pctOk(o.pct));
  const setOverride = (i, key, value) => setForm((f) => ({ ...f, overrides: f.overrides.map((o, j) => (j === i ? { ...o, [key]: value } : o)) }));

  const changes = [
    Number(form.bookingPct) !== data.bookingPct && `Bookings ${data.bookingPct}% → ${Number(form.bookingPct)}%`,
    Number(form.marketplacePct) !== data.marketplacePct && `Marketplace ${data.marketplacePct}% → ${Number(form.marketplacePct)}%`,
    JSON.stringify(form.overrides.map((o) => [o.category, Number(o.pct)])) !== JSON.stringify((data.categoryOverrides ?? []).map((o) => [String(o.category), o.pct])) &&
      `${form.overrides.length} category override${form.overrides.length === 1 ? '' : 's'}`,
  ].filter(Boolean);

  const save = (e) => {
    e.preventDefault();
    confirm({
      title: 'Change commission rates?',
      message: `${changes.join('; ')}. New rates apply to bookings and orders settled from now on; orders already placed keep the rate fixed at checkout.`,
      reason: 'required',
      confirmLabel: 'Save rates',
      onConfirm: async (reason) => {
        await api.put('/admin/finance/commission', {
          bookingPct: Number(form.bookingPct),
          marketplacePct: Number(form.marketplacePct),
          categoryOverrides: form.overrides.map((o) => ({ category: o.category, pct: Number(o.pct) })),
          reason,
        });
        reload();
      },
    });
  };

  return (
    <div className="stack">
      {dialog}
      <div className="page-head">
        <div>
          <h1>Commissions</h1>
          <div className="small muted">Last changed {formatDate(data.updatedAt)}</div>
        </div>
      </div>
      <form className="stack" onSubmit={save}>
        <section className="card stack">
          <h2>Default rates</h2>
          <div className="grid-fields">
            <label className="field">
              Bookings (% of the amount paid)
              <input type="number" min={0} max={50} step={0.01} value={form.bookingPct} onChange={(e) => setForm({ ...form, bookingPct: e.target.value })} required disabled={!canEdit} />
            </label>
            <label className="field">
              Marketplace (% of item value)
              <input type="number" min={0} max={50} step={0.01} value={form.marketplacePct} onChange={(e) => setForm({ ...form, marketplacePct: e.target.value })} required disabled={!canEdit} />
            </label>
          </div>
        </section>
        <section className="card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2>Category overrides</h2>
            {canEdit && (
              <button type="button" onClick={() => setForm((f) => ({ ...f, overrides: [...f.overrides, { category: '', pct: '' }] }))} disabled={form.overrides.length >= 100}>
                <Plus size={16} /> Add override
              </button>
            )}
          </div>
          {!form.overrides.length && <div className="empty">No overrides: every category uses the default rate</div>}
          {form.overrides.map((o, i) => (
            <div className="row" key={i} style={{ alignItems: 'flex-end' }}>
              <label className="field" style={{ flex: 1 }}>
                Category
                {categories ? (
                  <select value={o.category} onChange={(e) => setOverride(i, 'category', e.target.value)} required disabled={!canEdit}>
                    <option value="">Choose…</option>
                    {categories
                      .filter((c) => c._id === o.category || !used.has(c._id))
                      .map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.name} ({c.kind})
                        </option>
                      ))}
                    {o.category && !categories.some((c) => c._id === o.category) && <option value={o.category}>{o.category}</option>}
                  </select>
                ) : (
                  <input className="mono" value={o.category} onChange={(e) => setOverride(i, 'category', e.target.value.trim())} placeholder="Category ID" required disabled={!canEdit} title={nameOf(o.category)} />
                )}
              </label>
              <label className="field">
                Rate %
                <input type="number" min={0} max={50} step={0.01} value={o.pct} onChange={(e) => setOverride(i, 'pct', e.target.value)} required disabled={!canEdit} />
              </label>
              {canEdit && (
                <button type="button" className="danger" aria-label="Remove override" onClick={() => setForm((f) => ({ ...f, overrides: f.overrides.filter((_, j) => j !== i) }))}>
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ))}
        </section>
        {canEdit && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" onClick={reload} disabled={!changes.length}>
              Discard
            </button>
            <button type="submit" className="primary" disabled={!valid || !changes.length}>
              Save rates
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
