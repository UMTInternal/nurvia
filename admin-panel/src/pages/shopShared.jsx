import { useRef, useState } from 'react';
import { ErrorNote, useApi } from '../ui.jsx';

// Like useConfirm, but with a set of fields: open({ title, message, fields, confirmLabel, danger, onConfirm(values) }).
// A field is { name, label, type: 'text' | 'textarea' | 'number' | 'checkbox' | 'select', required, options, ... }.
// The dialog stays open and shows the API error if onConfirm throws.
export function useFormDialog() {
  const ref = useRef(null);
  const [request, setRequest] = useState(null);
  const [values, setValues] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const open = (options) => {
    setRequest(options);
    setValues(Object.fromEntries((options.fields ?? []).map((f) => [f.name, f.initial ?? (f.type === 'checkbox' ? false : '')])));
    setError(null);
    queueMicrotask(() => ref.current?.showModal());
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await request.onConfirm(values);
      ref.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const fields = (request?.fields ?? []).filter((f) => !f.when || f.when(values));
  const message = typeof request?.message === 'function' ? request.message(values) : request?.message;

  const dialog = (
    <dialog ref={ref} onClose={() => setRequest(null)} style={{ width: 'min(520px, calc(100vw - 32px))' }}>
      {request && (
        <form className="stack" onSubmit={submit}>
          <h2>{request.title}</h2>
          {message && <p className="muted">{message}</p>}
          {fields.map((f) =>
            f.type === 'checkbox' ? (
              <label key={f.name} className="choice">
                <input type="checkbox" checked={values[f.name]} onChange={set(f.name)} /> {f.label}
              </label>
            ) : (
              <label key={f.name} className="field">
                {f.label} {!f.required && <span className="small muted">(optional)</span>}
                {f.type === 'textarea' ? (
                  <textarea value={values[f.name]} onChange={set(f.name)} required={f.required} minLength={f.minLength} maxLength={f.maxLength ?? 500} />
                ) : f.type === 'select' ? (
                  <select value={values[f.name]} onChange={set(f.name)} required={f.required}>
                    {f.options.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={f.type ?? 'text'}
                    value={values[f.name]}
                    onChange={set(f.name)}
                    required={f.required}
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    minLength={f.minLength}
                    maxLength={f.maxLength}
                    placeholder={f.placeholder}
                  />
                )}
              </label>
            ),
          )}
          <ErrorNote error={error} />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" onClick={() => ref.current.close()}>
              Cancel
            </button>
            <button type="submit" className={request.danger ? 'danger' : 'primary'} disabled={busy}>
              {busy ? 'Working…' : request.confirmLabel ?? 'Confirm'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );

  return [open, dialog];
}

// Sellers for filter drop-downs; empty without vendors.read (the filter can still come from a link).
export function useSellerOptions(enabled) {
  const { data } = useApi('/admin/sellers', { limit: 100 }, { enabled });
  return data?.items ?? [];
}

export function SellerFilter({ value, onChange, sellers }) {
  if (!sellers.length && !value) return null;
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label="Seller">
      <option value="">Any seller</option>
      {value && !sellers.some((s) => s._id === value) && <option value={value}>Seller {value.slice(-6)}</option>}
      {sellers.map((s) => (
        <option key={s._id} value={s._id}>
          {s.businessName}
        </option>
      ))}
    </select>
  );
}
