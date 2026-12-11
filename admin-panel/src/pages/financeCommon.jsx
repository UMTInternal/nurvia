import { useState } from 'react';
import { useApi } from '../ui.jsx';

// Shared by the finance and loyalty pages.

// A YYYY-MM-DD from a date input as the start (or the end, i.e. next midnight) of that day in IST.
export const istStart = (date) => (date ? new Date(`${date}T00:00:00+05:30`).toISOString() : undefined);
export const istEnd = (date) => (date ? new Date(new Date(`${date}T00:00:00+05:30`).getTime() + 86_400_000).toISOString() : undefined);

// "12.5" → 1250 without going through floating point. Returns NaN for anything that is not a
// non-negative amount with at most two decimals.
export function rupeesToPaise(value) {
  const m = String(value ?? '').trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return NaN;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}
export const paiseToRupees = (paise) => (paise === undefined || paise === null ? '' : `${Math.trunc(paise / 100)}${paise % 100 ? `.${String(paise % 100).padStart(2, '0')}` : ''}`);

// Search-as-you-type picker over a paged admin list (vendors, users). Calls onPick(item).
export function Picker({ path, params, label, placeholder, describe, onPick }) {
  const [q, setQ] = useState('');
  const { data, error } = useApi(path, { ...params, q, limit: 8 }, { enabled: q.trim().length >= 2 });
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label className="field">
        {label}
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
      </label>
      {error && <div className="small error">{error.message}</div>}
      {q.trim().length >= 2 && data?.items && (
        <div className="stack" style={{ gap: 4 }}>
          {data.items.length === 0 && <div className="small muted">No matches</div>}
          {data.items.map((item) => (
            <button
              type="button"
              key={item._id}
              style={{ justifyContent: 'flex-start', textAlign: 'left' }}
              onClick={() => {
                onPick(item);
                setQ('');
              }}
            >
              {describe(item)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
