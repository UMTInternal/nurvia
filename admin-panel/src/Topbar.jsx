import { Bell, KeyRound, LogOut, Menu, Moon, Search, Sun, SunMoon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, tokens } from './api.js';
import { NurviaMark } from './icons.jsx';
import { useSession } from './session.jsx';
import { ErrorNote, ago, useApi } from './ui.jsx';

const TYPE_LABELS = { user: 'Customer', pet: 'Pet', vendor: 'Vendor', booking: 'Booking', community_dog: 'Community dog', adoption_listing: 'Adoption' };

// Where each search hit opens in the panel. Pets open the pet list filtered by name.
const linkFor = (r) =>
  ({
    user: `/customers/${r.id}`,
    pet: `/pets?q=${encodeURIComponent(r.title ?? '')}`,
    vendor: `/vendors/${r.id}`,
    booking: `/bookings/${r.id}`,
    community_dog: '/moderation?type=community-dogs',
    adoption_listing: '/moderation?type=adoption-listings',
  })[r.type];

function GlobalSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef(null);

  // Ctrl/⌘ + K focuses search from anywhere in the panel.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return setResults(null);
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const data = await api.get('/admin/search', { q: term });
        if (!stale) {
          setResults(data.results.filter(linkFor));
          setActive(0);
        }
      } catch {
        if (!stale) setResults([]);
      }
    }, 250);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [q]);

  const go = (r) => {
    navigate(linkFor(r));
    setOpen(false);
    setQ('');
  };
  const onKeyDown = (e) => {
    if (!results?.length) return;
    if (e.key === 'ArrowDown') setActive((i) => (i + 1) % results.length);
    else if (e.key === 'ArrowUp') setActive((i) => (i - 1 + results.length) % results.length);
    else if (e.key === 'Enter') go(results[active]);
    else if (e.key === 'Escape') setOpen(false);
    else return;
    e.preventDefault();
  };

  return (
    <div className="tb-search" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <Search size={16} className="muted" />
      <input
        ref={input}
        type="search"
        placeholder="Search users, pets, vendors, bookings…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        aria-label="Global search"
        aria-expanded={open && Boolean(results)}
        role="combobox"
        aria-controls="tb-search-results"
      />
      <kbd>Ctrl K</kbd>
      {open && results && (
        <div className="tb-pop" id="tb-search-results" role="listbox">
          {results.length ? (
            results.map((r, i) => (
              <button key={`${r.type}${r.id}`} role="option" aria-selected={i === active} className="tb-result" onMouseEnter={() => setActive(i)} onClick={() => go(r)}>
                <span className="tb-type">{TYPE_LABELS[r.type]}</span>
                <span style={{ minWidth: 0 }}>
                  <span className="tb-title">{r.title}</span>
                  <span className="small muted">{r.subtitle}</span>
                </span>
              </button>
            ))
          ) : (
            <div className="empty small">Nothing matches “{q.trim()}”</div>
          )}
        </div>
      )}
    </div>
  );
}

function SystemPill() {
  const { pathname } = useLocation();
  const { data, error } = useApi('/admin/system/status', { _: pathname });
  const down = error || data?.status !== 'ok';
  if (!data && !error) return null;
  return (
    <span className={`tb-status ${down ? 'down' : ''}`} title={data ? `Checked ${new Date(data.checkedAt).toLocaleTimeString('en-IN')}` : error.message}>
      <span className="tb-dot" />
      {down ? 'Database unreachable' : 'All services normal'}
      {data?.database.latencyMs != null && <span className="muted"> · {data.database.latencyMs} ms</span>}
    </span>
  );
}

// Where a notification opens: vendor applications, safety reports, shop orders and returns.
const noteLink = (n) => {
  const type = n.type ?? '';
  if (n.data?.vendorId) return `/vendors/${n.data.vendorId}`;
  if (n.data?.reportId || /^(report|safety)/.test(type)) return '/reports';
  if (type.startsWith('shop.return')) return '/shop/returns';
  if (type.startsWith('shop.') && n.data?.orderId) return `/shop/orders/${n.data.orderId}`;
  return null;
};

function Notifications() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const { data, reload } = useApi('/notifications', { limit: 6, _: pathname });
  const unread = data?.unreadCount ?? 0;
  const readAll = async () => {
    await api.post('/notifications/read-all');
    reload();
  };
  return (
    <div className="tb-bell" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button className="tb-icon" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
        <Bell size={18} />
        {unread > 0 && <span className="tb-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="tb-pop right">
          <div className="row" style={{ justifyContent: 'space-between', padding: '4px 6px 8px' }}>
            <strong>Notifications</strong>
            {unread > 0 && (
              <button className="link small" onClick={readAll}>
                Mark all read
              </button>
            )}
          </div>
          {data?.items.length ? (
            data.items.map((n) => {
              const body = (
                <>
                  <div style={{ fontWeight: 600 }}>{n.title}</div>
                  {n.body && <div className="small muted">{n.body}</div>}
                  <div className="small muted">{ago(n.createdAt)}</div>
                </>
              );
              const to = noteLink(n);
              return to ? (
                <Link
                  key={n._id}
                  to={to}
                  className={`tb-note ${n.readAt ? '' : 'unread'}`}
                  onClick={() => {
                    setOpen(false);
                    if (!n.readAt) api.post(`/notifications/${n._id}/read`).then(reload, () => {});
                  }}
                >
                  {body}
                </Link>
              ) : (
                <div key={n._id} className={`tb-note ${n.readAt ? '' : 'unread'}`}>
                  {body}
                </div>
              );
            })
          ) : (
            <div className="empty small">No notifications</div>
          )}
        </div>
      )}
    </div>
  );
}

const PALETTES = [
  ['forest', 'Forest green'],
  ['ocean', 'Ocean blue'],
  ['violet', 'Royal violet'],
  ['rose', 'Rose pink'],
  ['amber', 'Sunset amber'],
];

function applyPalette(value) {
  if (!value || value === 'forest') document.documentElement.removeAttribute('data-palette');
  else document.documentElement.setAttribute('data-palette', value);
}

function usePalette() {
  const [palette, setPalette] = useState(() => {
    try {
      const saved = localStorage.getItem('nurvia.admin.palette');
      return PALETTES.some(([k]) => k === saved) ? saved : 'forest';
    } catch {
      return 'forest';
    }
  });

  useEffect(() => {
    applyPalette(palette);
  }, [palette]);

  const changePalette = (next) => {
    applyPalette(next);
    try {
      localStorage.setItem('nurvia.admin.palette', next);
    } catch {
      /* storage unavailable */
    }
    setPalette(next);
  };

  return [palette, changePalette];
}

function ThemeColourPicker() {
  const [palette, setPalette] = usePalette();
  return (
    <label className="tb-palette" title="Theme colour">
      <span className="tb-palette-dot" aria-hidden="true" />
      <select value={palette} onChange={(e) => setPalette(e.target.value)} aria-label="Theme colour">
        {PALETTES.map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

const THEMES = [
  ['system', 'System', SunMoon],
  ['light', 'Light', Sun],
  ['dark', 'Dark', Moon],
];

function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute('data-theme') ?? 'system');
  const next = () => {
    const value = THEMES[(THEMES.findIndex(([k]) => k === theme) + 1) % THEMES.length][0];
    if (value === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', value);
    try {
      localStorage.setItem('nurvia.admin.theme', value);
    } catch {
      /* storage unavailable: lasts for this visit only */
    }
    setTheme(value);
  };
  return [theme, next];
}

// Staff change their own password. The API signs out every other session and returns fresh tokens for this one.
function PasswordDialog({ onClose }) {
  const ref = useRef(null);
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => ref.current?.showModal(), []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return setError(new Error('The new passwords do not match'));
    setBusy(true);
    setError(null);
    try {
      tokens.save(await api.post('/auth/password', { currentPassword: form.currentPassword, newPassword: form.newPassword }));
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog ref={ref} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <h2>Change password</h2>
        {done ? (
          <p className="muted">Password changed. Your other sessions were signed out.</p>
        ) : (
          <>
            <label className="field">
              Current password
              <input type="password" value={form.currentPassword} onChange={set('currentPassword')} required maxLength={200} autoComplete="current-password" autoFocus />
            </label>
            <label className="field">
              New password (at least 12 characters)
              <input type="password" value={form.newPassword} onChange={set('newPassword')} required minLength={12} maxLength={200} autoComplete="new-password" />
            </label>
            <label className="field">
              Repeat new password
              <input type="password" value={form.confirm} onChange={set('confirm')} required minLength={12} maxLength={200} autoComplete="new-password" />
            </label>
          </>
        )}
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => ref.current.close()}>
            {done ? 'Close' : 'Cancel'}
          </button>
          {!done && (
            <button type="submit" className="primary" disabled={busy}>
              Change password
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

// The signed-in staff member: name, role, theme and sign out.
function AccountMenu() {
  const { session, logout } = useSession();
  const [theme, nextTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const name = session.user.name ?? session.user.email;
  const role = session.user.roles.find((r) => ['super_admin', 'admin', 'staff'].includes(r))?.replace('_', ' ');
  const [, themeLabel, ThemeIcon] = THEMES.find(([k]) => k === theme);
  const initials = name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <div className="tb-bell" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button className="tb-me" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`Account: ${name}`} title={name}>
        {initials}
      </button>
      {open && (
        <div className="tb-pop right tb-menu">
          <div className="tb-menu-head">
            <strong className="tb-title">{name}</strong>
            {role && <span className="small muted" style={{ textTransform: 'capitalize' }}>{role}</span>}
          </div>
          <button className="tb-menu-item" onClick={nextTheme}>
            <ThemeIcon size={15} /> Theme: {themeLabel}
          </button>
          <button
            className="tb-menu-item"
            onClick={() => {
              setOpen(false);
              setChanging(true);
            }}
          >
            <KeyRound size={15} /> Change password
          </button>
          <button className="tb-menu-item" onClick={logout}>
            <LogOut size={15} /> Sign out
          </button>
        </div>
      )}
      {changing && <PasswordDialog onClose={() => setChanging(false)} />}
    </div>
  );
}

function fallbackBreadcrumb(pathname) {
  if (pathname === '/') return ['Master', 'Overview'];
  const seg = pathname.replace(/^\//, '').split('/')[0] || 'Overview';
  const label = seg.replaceAll('-', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return ['Master', label];
}

export default function Topbar({ navOpen, onToggleNav, workspaceLabel, pageLabel }) {
  const { pathname } = useLocation();
  const [fallbackWs, fallbackPg] = fallbackBreadcrumb(pathname);
  const ws = workspaceLabel || fallbackWs;
  const pg = pageLabel || fallbackPg;

  return (
    <header className="topbar">
      <div className="tb-brand">
        <button
          type="button"
          className="tb-menu-toggle"
          onClick={onToggleNav}
          aria-label={navOpen ? 'Close navigation drawer' : 'Open navigation drawer'}
          aria-expanded={navOpen}
          title={navOpen ? 'Collapse navigation' : 'Open navigation'}
        >
          <Menu size={18} />
        </button>
        <NurviaMark size={32} />
        <div>
          <div className="brand-name">Nurvia Petcare</div>
          <div className="brand-sub">Admin portal</div>
        </div>
      </div>
      <div className="tb-breadcrumb" aria-label="Context breadcrumb">
        <span className="muted">Nurvia /</span>
        <strong>{ws}</strong>
        <span className="muted">·</span>
        <span>{pg}</span>
      </div>
      <GlobalSearch />
      <div className="row tb-actions">
        <ThemeColourPicker />
        <SystemPill />
        <Notifications />
        <AccountMenu />
      </div>
    </header>
  );
}
