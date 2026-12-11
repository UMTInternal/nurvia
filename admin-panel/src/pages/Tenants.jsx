import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Table, formatDay, useApi, useConfirm } from '../ui.jsx';

const SUB_STATUSES = ['trial', 'active', 'past_due', 'cancelled'];

export default function Tenants() {
  const { can } = useSession();
  const { data, error, reload } = useApi('/admin/tenants');
  const [editing, setEditing] = useState(null); // {} = new
  const [subFor, setSubFor] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [confirm, dialog] = useConfirm();
  if (!can('tenants.manage')) return <ErrorNote error={{ message: 'Only a super admin can manage tenants' }} />;

  const toggle = (t) => {
    const status = t.status === 'active' ? 'suspended' : 'active';
    confirm({
      title: `${status === 'suspended' ? 'Suspend' : 'Reactivate'} ${t.name}?`,
      message: status === 'suspended' ? 'The tenant storefront stops serving.' : 'The tenant goes live again.',
      confirmLabel: status === 'suspended' ? 'Suspend' : 'Reactivate',
      danger: status === 'suspended',
      onConfirm: async () => {
        setActionError(null);
        await api.patch(`/admin/tenants/${t._id}`, { status });
        reload();
      },
    });
  };

  return (
    <div className="stack">
      {dialog}
      <div className="page-head">
        <h1>Tenants</h1>
        <button className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> New tenant
        </button>
      </div>
      <ErrorNote error={error ?? actionError} />
      <div className="card">
        <Table
          rows={data}
          empty="No tenants"
          columns={[
            { label: 'Tenant', render: (t) => <><strong>{t.name}</strong><div className="small muted mono">{t.slug}</div></> },
            { label: 'Domains', render: (t) => t.domains?.join(', ') || '—' },
            { label: 'Plan', render: (t) => t.plan ?? '—' },
            { label: 'Subscription', render: (t) => (t.subscription?.status ? <><Badge value={t.subscription.status} /><div className="small muted">{t.subscription.renewsAt ? `renews ${formatDay(t.subscription.renewsAt)}` : ''}</div></> : '—') },
            { label: 'Status', render: (t) => <Badge value={t.status} /> },
            {
              label: 'Actions',
              render: (t) => (
                <div className="row" style={{ flexWrap: 'nowrap' }}>
                  <button onClick={() => setEditing(t)}>Edit</button>
                  {can('plans.manage') && <button onClick={() => setSubFor(t)}>Subscription</button>}
                  <button onClick={() => toggle(t)}>{t.status === 'active' ? 'Suspend' : 'Reactivate'}</button>
                </div>
              ),
            },
          ]}
        />
      </div>
      {editing && <TenantForm tenant={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {subFor && <Subscription tenant={subFor} onClose={() => setSubFor(null)} onSaved={reload} />}
    </div>
  );
}

function useModal() {
  const dialog = useRef(null);
  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);
  return dialog;
}

const SECTION_FIELDS = {
  branding: ['appName', 'primaryColor', 'logoUrl', 'faviconUrl'],
  theme: ['primaryColor', 'accentColor', 'fontFamily'],
  business: ['legalName', 'phone', 'email', 'address', 'gstin'],
  storefront: ['tagline', 'about', 'heroImageUrl'],
};

const initialTenantForm = (t) => ({
  slug: t.slug ?? '',
  name: t.name ?? '',
  plan: t.plan ?? '',
  domains: (t.domains ?? []).join(', '),
  branding: {
    appName: t.branding?.appName ?? '',
    primaryColor: t.branding?.primaryColor ?? '',
    logoUrl: t.branding?.logoUrl ?? '',
    faviconUrl: t.branding?.faviconUrl ?? '',
  },
  theme: {
    primaryColor: t.theme?.primaryColor ?? '',
    accentColor: t.theme?.accentColor ?? '',
    fontFamily: t.theme?.fontFamily ?? '',
  },
  business: {
    legalName: t.business?.legalName ?? '',
    phone: t.business?.phone ?? '',
    email: t.business?.email ?? '',
    address: t.business?.address ?? '',
    gstin: t.business?.gstin ?? '',
  },
  storefront: {
    tagline: t.storefront?.tagline ?? '',
    about: t.storefront?.about ?? '',
    heroImageUrl: t.storefront?.heroImageUrl ?? '',
  },
  nurviaVisibility: {
    listInNurvia: Boolean(t.nurviaVisibility?.listInNurvia),
    publishProducts: Boolean(t.nurviaVisibility?.publishProducts),
  },
});

const cleanSection = (obj) =>
  Object.fromEntries(
    Object.entries(obj)
      .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
      .filter(([, v]) => v !== '' && v !== undefined && v !== null),
  );

const hasSectionData = (t, key) => SECTION_FIELDS[key].some((f) => Boolean(t?.[key]?.[f]));

function FormSection({ title, defaultOpen = false, summary, children }) {
  return (
    <details open={defaultOpen} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: '10px 14px' }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>{title}</span>
        {summary && <span className="small muted" style={{ fontWeight: 400 }}>{summary}</span>}
      </summary>
      <div className="stack" style={{ marginTop: 12 }}>
        {children}
      </div>
    </details>
  );
}

function ColorField({ label, value, onChange, placeholder = '#1f5c4a' }) {
  const hex = /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : placeholder;
  return (
    <label className="field">
      {label}
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input type="color" className="swatch" value={hex} onChange={(e) => onChange(e.target.value)} aria-label={`${label} colour`} style={{ width: 42, flexShrink: 0 }} />
        <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={20} placeholder={placeholder} style={{ flex: 1, minWidth: 0 }} />
      </div>
    </label>
  );
}

function TenantForm({ tenant, onClose, onSaved }) {
  const isNew = !tenant._id;
  const [form, setForm] = useState(() => initialTenantForm(tenant));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const dialog = useModal();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const setNested = (section, k) => (valOrEvent) => {
    const val = typeof valOrEvent === 'string' ? valOrEvent : valOrEvent.target.type === 'checkbox' ? valOrEvent.target.checked : valOrEvent.target.value;
    setForm((f) => ({ ...f, [section]: { ...f[section], [k]: val } }));
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const plan = form.plan.trim();
    const body = {
      name: form.name.trim(),
      ...(plan ? { plan } : !isNew && tenant.plan ? { plan: '' } : {}),
      domains: form.domains.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
      nurviaVisibility: {
        listInNurvia: Boolean(form.nurviaVisibility.listInNurvia),
        publishProducts: Boolean(form.nurviaVisibility.publishProducts),
      },
    };
    for (const section of Object.keys(SECTION_FIELDS)) {
      const cleaned = cleanSection(form[section]);
      if (Object.keys(cleaned).length > 0 || (!isNew && hasSectionData(tenant, section))) {
        body[section] = cleaned;
      }
    }
    try {
      if (isNew) await api.post('/admin/tenants', { ...body, slug: form.slug.trim() });
      else await api.patch(`/admin/tenants/${tenant._id}`, body);
      onSaved();
      dialog.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={dialog} onClose={onClose} style={{ width: 'min(680px, calc(100vw - 32px))' }}>
      <form className="stack" onSubmit={save}>
        <h2>{isNew ? 'New tenant' : `Edit ${tenant.name}`}</h2>
        <div className="grid-fields">
          <label className="field">Slug<input className="mono" value={form.slug} onChange={set('slug')} required pattern="[a-z0-9\-]{2,40}" disabled={!isNew} placeholder="my-store" /></label>
          <label className="field">Name<input value={form.name} onChange={set('name')} required maxLength={120} /></label>
          <label className="field">Plan label<input value={form.plan} onChange={set('plan')} maxLength={40} placeholder="platform" /></label>
          <label className="field">Domains (comma separated)<input value={form.domains} onChange={set('domains')} placeholder="store.example.com" /></label>
        </div>

        <FormSection title="Branding" defaultOpen={isNew || hasSectionData(tenant, 'branding')} summary={form.branding.appName || undefined}>
          <div className="grid-fields">
            <label className="field">App name<input value={form.branding.appName} onChange={setNested('branding', 'appName')} maxLength={60} /></label>
            <ColorField label="Primary colour" value={form.branding.primaryColor} onChange={setNested('branding', 'primaryColor')} />
            <label className="field">Logo URL<input type="url" value={form.branding.logoUrl} onChange={setNested('branding', 'logoUrl')} placeholder="https://..." /></label>
            <label className="field">Favicon URL<input type="url" value={form.branding.faviconUrl} onChange={setNested('branding', 'faviconUrl')} placeholder="https://..." /></label>
          </div>
        </FormSection>

        <FormSection title="Theme" defaultOpen={hasSectionData(tenant, 'theme')} summary={form.theme.fontFamily || undefined}>
          <div className="grid-fields three">
            <ColorField label="Primary colour" value={form.theme.primaryColor} onChange={setNested('theme', 'primaryColor')} />
            <ColorField label="Accent colour" value={form.theme.accentColor} onChange={setNested('theme', 'accentColor')} placeholder="#ff7a45" />
            <label className="field">Font family<input value={form.theme.fontFamily} onChange={setNested('theme', 'fontFamily')} maxLength={60} placeholder="Plus Jakarta Sans" /></label>
          </div>
        </FormSection>

        <FormSection title="Business details" defaultOpen={hasSectionData(tenant, 'business')} summary={form.business.legalName || undefined}>
          <div className="grid-fields">
            <label className="field">Legal name<input value={form.business.legalName} onChange={setNested('business', 'legalName')} maxLength={160} /></label>
            <label className="field">Phone<input value={form.business.phone} onChange={setNested('business', 'phone')} maxLength={20} /></label>
            <label className="field">Email<input type="email" value={form.business.email} onChange={setNested('business', 'email')} /></label>
            <label className="field">GSTIN<input value={form.business.gstin} onChange={setNested('business', 'gstin')} maxLength={15} /></label>
          </div>
          <label className="field">Address<textarea value={form.business.address} onChange={setNested('business', 'address')} maxLength={300} /></label>
        </FormSection>

        <FormSection title="Storefront" defaultOpen={hasSectionData(tenant, 'storefront')} summary={form.storefront.tagline || undefined}>
          <div className="grid-fields">
            <label className="field">Tagline<input value={form.storefront.tagline} onChange={setNested('storefront', 'tagline')} maxLength={160} /></label>
            <label className="field">Hero image URL<input type="url" value={form.storefront.heroImageUrl} onChange={setNested('storefront', 'heroImageUrl')} placeholder="https://..." /></label>
          </div>
          <label className="field">About<textarea value={form.storefront.about} onChange={setNested('storefront', 'about')} maxLength={2000} /></label>
        </FormSection>

        <FormSection title="Nurvia visibility" defaultOpen={Boolean(tenant.nurviaVisibility?.listInNurvia || tenant.nurviaVisibility?.publishProducts)}>
          <div className="row" style={{ gap: 16 }}>
            <label className="choice">
              <input type="checkbox" checked={form.nurviaVisibility.listInNurvia} onChange={setNested('nurviaVisibility', 'listInNurvia')} /> List in Nurvia
            </label>
            <label className="choice">
              <input type="checkbox" checked={form.nurviaVisibility.publishProducts} onChange={setNested('nurviaVisibility', 'publishProducts')} /> Publish products
            </label>
          </div>
        </FormSection>

        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => dialog.current.close()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create tenant' : 'Save changes'}</button>
        </div>
      </form>
    </dialog>
  );
}

function Subscription({ tenant, onClose, onSaved }) {
  const { data: plans, error: loadError } = useApi('/admin/plans');
  const tenantPlans = plans?.filter((p) => p.audience === 'tenant') ?? [];
  const [form, setForm] = useState({ planId: tenant.subscription?.plan ?? '', status: tenant.subscription?.status ?? 'active', renewsAt: tenant.subscription?.renewsAt?.slice(0, 10) ?? '', reason: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const dialog = useModal();
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.put(`/admin/tenants/${tenant._id}/subscription`, {
        planId: form.planId || null,
        ...(form.planId && { status: form.status, ...(form.renewsAt && { renewsAt: form.renewsAt }) }),
        reason: form.reason.trim(),
      });
      onSaved();
      dialog.current.close();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <dialog ref={dialog} onClose={onClose} style={{ width: 'min(480px, calc(100vw - 32px))' }}>
      <form className="stack" onSubmit={save}>
        <h2>Subscription for {tenant.name}</h2>
        <label className="field">
          Plan
          <select value={form.planId} onChange={set('planId')}>
            <option value="">No plan (remove subscription)</option>
            {tenantPlans.map((p) => (
              <option key={p._id} value={p._id}>{p.name}</option>
            ))}
          </select>
        </label>
        {form.planId && (
          <div className="grid-fields">
            <label className="field">
              Status
              <select value={form.status} onChange={set('status')}>
                {SUB_STATUSES.map((s) => (
                  <option key={s} value={s}>{s.replace('_', ' ')}</option>
                ))}
              </select>
            </label>
            <label className="field">Renews on<input type="date" value={form.renewsAt} onChange={set('renewsAt')} /></label>
          </div>
        )}
        <label className="field">Reason (kept in the audit log)<textarea value={form.reason} onChange={set('reason')} required minLength={3} maxLength={300} /></label>
        <ErrorNote error={error ?? loadError} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => dialog.current.close()}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save subscription'}</button>
        </div>
      </form>
    </dialog>
  );
}
