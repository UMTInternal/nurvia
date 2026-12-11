import { useEffect, useRef, useState } from 'react';
import { ErrorNote, useApi } from './ui.jsx';

// Small helpers shared by the content and safety admin pages.

export function TabBar({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([key, label]) => (
        <button key={key} role="tab" aria-selected={key === value} className={`tab ${key === value ? 'active' : ''}`} onClick={() => onChange(key)}>
          {label}
        </button>
      ))}
    </div>
  );
}

// A paged list whose filters live in component state; changing a filter returns to page 1.
export function useList(path, initial = {}) {
  const [params, setParams] = useState({ ...initial, page: 1 });
  const result = useApi(path, params);
  const setParam = (key, value) => setParams((p) => ({ ...p, [key]: value, ...(key !== 'page' && { page: 1 }) }));
  return { ...result, params, setParam };
}

export const Select = ({ value, onChange, options, label, any = 'Any' }) => (
  <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-label={label}>
    <option value="">{any} {label.toLowerCase()}</option>
    {options.map((o) => {
      const [v, text] = Array.isArray(o) ? o : [o, o.replaceAll('_', ' ')];
      return (
        <option key={v} value={v}>
          {text}
        </option>
      );
    })}
  </select>
);

// A modal dialog. `onSubmit` makes it a form: it stays open and shows the API error if the save fails.
export function Modal({ title, onClose, onSubmit, submitLabel = 'Save', danger, width = 560, children }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit();
      ref.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} onClose={onClose} style={{ width: `min(${width}px, calc(100vw - 32px))` }}>
      <form className="stack" onSubmit={submit}>
        <h2>{title}</h2>
        {children}
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => ref.current.close()}>
            {onSubmit ? 'Cancel' : 'Close'}
          </button>
          {onSubmit && (
            <button type="submit" className={danger ? 'danger' : 'primary'} disabled={busy}>
              {busy ? 'Saving…' : submitLabel}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

export const field = (form, setForm) => (key) => ({
  value: form[key] ?? '',
  onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })),
});

// Comma separated text <-> array.
export const toList = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);

export const SearchBox = ({ label, onSearch, defaultValue }) => (
  <input type="search" placeholder={label} aria-label={label} defaultValue={defaultValue} onKeyDown={(e) => e.key === 'Enter' && onSearch(e.currentTarget.value.trim())} />
);
