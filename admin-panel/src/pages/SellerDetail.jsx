import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useSession } from '../session.jsx';
import { Badge, ErrorNote, Table, formatDate, useApi } from '../ui.jsx';
import { useFormDialog } from './shopShared.jsx';

// Which actions each seller status allows (finance.routes.js SELLER_ACTIONS).
const ACTIONS = {
  approve: { from: ['submitted', 'rejected'], label: 'Approve', danger: false },
  reject: { from: ['submitted'], label: 'Reject', danger: true },
  suspend: { from: ['approved'], label: 'Suspend', danger: true },
  reactivate: { from: ['suspended'], label: 'Reactivate', danger: false },
};

const DOC_LABELS = { gst_certificate: 'GST certificate', pan: 'PAN card', cancelled_cheque: 'Cancelled cheque', shop_license: 'Shop licence', other: 'Other' };

export default function SellerDetail() {
  const { id } = useParams();
  const { data: v, error, reload } = useApi(`/admin/sellers/${id}`);
  const { can } = useSession();
  const [open, dialog] = useFormDialog();
  const [fileError, setFileError] = useState(null);
  if (error) return <ErrorNote error={error} />;
  if (!v) return <div className="muted">Loading…</div>;
  const s = v.seller;

  const review = (action) => {
    const fields =
      action === 'approve'
        ? [{ name: 'commissionPct', label: 'Commission % for this seller (blank keeps the current rate)', type: 'number', min: 0, max: 50, step: 0.1, initial: s.commissionPct ?? '' }]
        : [{ name: 'reason', label: 'Reason (shown to the seller)', type: 'textarea', required: action !== 'reactivate', minLength: 3 }];
    open({
      title: `${ACTIONS[action].label} ${v.businessName}?`,
      message: {
        approve: 'The owner gets the seller role and can list products. A commission set here overrides the platform marketplace rate on new orders.',
        reject: 'The seller is told why and can correct and re-apply.',
        suspend: 'The seller can no longer sell until reactivated. The seller is told why.',
        reactivate: 'The seller can sell again.',
      }[action],
      fields,
      confirmLabel: ACTIONS[action].label,
      danger: ACTIONS[action].danger,
      onConfirm: async ({ commissionPct, reason }) => {
        await api.post(`/admin/sellers/${id}/review`, {
          action,
          ...(reason?.trim() && { reason: reason.trim() }),
          ...(commissionPct !== undefined && commissionPct !== '' && { commissionPct: Number(commissionPct) }),
        });
        reload();
      },
    });
  };

  const actions = can('vendors.review') ? Object.keys(ACTIONS).filter((a) => ACTIONS[a].from.includes(s.status)) : [];
  const openFile = async (fileId) => {
    setFileError(null);
    try {
      await api.openFile(fileId);
    } catch (err) {
      setFileError(err);
    }
  };

  return (
    <div className="stack">
      {dialog}
      <div className="page-head">
        <div>
          <Link to="/sellers" className="small">
            ← Sellers
          </Link>
          <h1 className="row">
            {v.businessName} <Badge value={s.status} />
          </h1>
        </div>
        {actions.length > 0 && (
          <div className="row">
            {actions.map((a) => (
              <button key={a} className={ACTIONS[a].danger ? 'danger' : 'primary'} onClick={() => review(a)}>
                {ACTIONS[a].label}
              </button>
            ))}
          </div>
        )}
      </div>
      {s.reason && (
        <div className="notice small">
          <strong>Last reason:</strong> {s.reason}
        </div>
      )}
      <div className="grid-2">
        <section className="card">
          <h2>Business</h2>
          <dl className="kv">
            <dt>Legal name</dt>
            <dd>{s.legalName ?? '—'}</dd>
            <dt>GSTIN</dt>
            <dd className="mono">{s.gstin ?? '—'}</dd>
            <dt>PAN</dt>
            <dd className="mono">{s.pan ?? '—'}</dd>
            <dt>Vendor</dt>
            <dd>
              <Link to={`/vendors/${v._id}`}>Service listing</Link> · <Badge value={v.status} /> · KYC {v.kyc?.status?.replaceAll('_', ' ') ?? '—'}
            </dd>
            <dt>Owner</dt>
            <dd>
              {v.owner?.name ?? 'Unnamed'} · {v.owner?.phone ?? v.owner?.email ?? '—'}
            </dd>
            <dt>Pickup from</dt>
            <dd>{s.pickupAddress ? [s.pickupAddress.line1, s.pickupAddress.line2, s.pickupAddress.city, s.pickupAddress.state, s.pickupAddress.pincode].filter(Boolean).join(', ') : '—'}</dd>
            <dt>Commission</dt>
            <dd>{s.commissionPct != null ? `${s.commissionPct}% (seller rate)` : 'Platform default'}</dd>
            <dt>Submitted</dt>
            <dd>{formatDate(s.submittedAt)}</dd>
            <dt>Reviewed</dt>
            <dd>{formatDate(s.reviewedAt)}</dd>
          </dl>
          <div className="row small">
            <Link to={`/shop/products?seller=${v._id}`}>Products</Link>
            <Link to={`/shop/orders?seller=${v._id}`}>Orders</Link>
            <Link to={`/shop/returns?seller=${v._id}`}>Returns</Link>
          </div>
        </section>
        <section className="card">
          <h2>Bank account</h2>
          <dl className="kv">
            <dt>Account name</dt>
            <dd>{s.bank?.accountName ?? '—'}</dd>
            <dt>Account number</dt>
            <dd className="mono">{s.bank?.accountNumberLast4 ? `•••• •••• ${s.bank.accountNumberLast4}` : '—'}</dd>
            <dt>IFSC</dt>
            <dd className="mono">{s.bank?.ifsc ?? '—'}</dd>
          </dl>
          <p className="small muted">The full account number is stored encrypted and is not shown here.</p>
        </section>
      </div>
      <section className="card">
        <h2>KYC documents</h2>
        <ErrorNote error={fileError} />
        <Table
          rows={s.documents ?? []}
          rowKey={(d) => String(d.file)}
          empty="No documents uploaded"
          columns={[
            { label: 'Type', render: (d) => DOC_LABELS[d.type] ?? d.type },
            { label: 'File', render: (d) => d.name ?? '—' },
            {
              label: '',
              render: (d) => (
                <button className="small" onClick={() => openFile(d.file)}>
                  Open
                </button>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
