import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Search, Eye } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import StatusBadge from '../components/ui/StatusBadge';
import { money, fmtDateTime } from '../utils/format';

const EMPTY = { name: '', phone: '', address: '', ntn: '', stax_reg: '' };

function BalanceBadge({ balance }) {
  if (balance > 0) return <span className="text-green-600 font-semibold">{money(balance)} CR</span>;
  if (balance < 0) return <span className="text-red-500 font-semibold">{money(Math.abs(balance))} DR</span>;
  return <span className="text-slate-400">{money(0)}</span>;
}

export default function Customers() {
  const toast = useToast();
  const canWrite = useCanWrite('customers');
  const [data, setData] = useState({ rows: [], total: 0 });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailTab, setDetailTab] = useState(0);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/customers', { params: { q, page } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [q, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy(true);
    try {
      if (editing.id) {
        await call(api.put(`/customers/${editing.id}`, editing.form));
        toast.success('Customer updated');
      } else {
        await call(api.post('/customers', editing.form));
        toast.success('Customer added');
      }
      setEditing(null); load();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  const openDetail = (row) => {
    setDetailTab(0);
    call(api.get(`/customers/${row.id}`)).then(setDetail).catch((e) => toast.error(e.message));
  };

  const setF = (k, v) => setEditing((e) => ({ ...e, form: { ...e.form, [k]: v } }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input !pl-9" placeholder="Search customers…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        {canWrite && <button className="btn-primary" onClick={() => setEditing({ form: { ...EMPTY } })}><Plus size={16} /> Add Customer</button>}
      </div>

      <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage} onRowClick={openDetail}
        emptyText="No customers yet"
        columns={[
          { key: 'name', label: 'Customer', sortable: true, render: (r) => (
            <div><div className="font-medium text-slate-700">{r.name}</div><div className="text-xs text-slate-400">{r.address}</div></div>
          ) },
          { key: 'phone', label: 'Phone' },
          { key: 'sale_count', label: 'Purchases', className: 'text-center', sortable: true },
          { key: 'balance', label: 'Ledger Balance', className: 'text-right', sortable: true, render: (r) => <BalanceBadge balance={r.balance} /> },
          { key: 'credit_limit', label: 'Credit Limit', className: 'text-right', render: (r) => money(r.credit_limit) },
          { key: '_a', label: '', render: (r) => (
            <div className="flex gap-1 justify-end" onClick={(e) => e.stopPropagation()}>
              <button className="btn-ghost !p-1.5" onClick={() => openDetail(r)}><Eye size={15} /></button>
              {canWrite && <button className="btn-ghost !p-1.5" onClick={() => setEditing({ id: r.id, form: { ...EMPTY, ...r } })}><Pencil size={15} /></button>}
            </div>
          ) }
        ]} />

      <Modal open={!!editing} title={editing?.id ? 'Edit Customer' : 'Add Customer'} onClose={() => setEditing(null)}
        footer={<><button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save Customer'}</button></>}>
        {editing && (
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2"><label className="label">Name *</label>
              <input className="input" value={editing.form.name} onChange={(e) => setF('name', e.target.value)} autoFocus /></div>
            <div><label className="label">Phone</label>
              <input className="input" value={editing.form.phone || ''} onChange={(e) => setF('phone', e.target.value)} /></div>
            <div><label className="label">NTN</label>
              <input className="input" value={editing.form.ntn || ''} onChange={(e) => setF('ntn', e.target.value)} /></div>
            <div><label className="label">S/Tax Reg #</label>
              <input className="input" value={editing.form.stax_reg || ''} onChange={(e) => setF('stax_reg', e.target.value)} /></div>
            <div className="col-span-2"><label className="label">Address</label>
              <input className="input" value={editing.form.address || ''} onChange={(e) => setF('address', e.target.value)} /></div>
          </div>
        )}
      </Modal>

      {/* Detail modal with purchase history + ledger tabs */}
      <Modal open={!!detail} title={detail?.name || ''} onClose={() => setDetail(null)} size="lg"
        footer={<button className="btn-secondary" onClick={() => setDetail(null)}>Close</button>}>
        {detail && (
          <div className="space-y-4">
            <div className="flex items-center gap-6 text-sm">
              <div><span className="text-slate-400">Balance:</span> <BalanceBadge balance={detail.balance} /></div>
              <div><span className="text-slate-400">Credit limit:</span> <b>{money(detail.credit_limit)}</b></div>
              <div><span className="text-slate-400">Phone:</span> {detail.phone || '—'}</div>
            </div>
            <div className="flex gap-2 border-b border-slate-100">
              {['Purchase History', 'Ledger'].map((t, i) => (
                <button key={t} onClick={() => setDetailTab(i)}
                  className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${detailTab === i ? 'border-primary text-primary' : 'border-transparent text-slate-500'}`}>{t}</button>
              ))}
            </div>
            {detailTab === 0 ? (
              detail.sales.length === 0 ? <div className="text-sm text-slate-400 text-center py-6">No purchases yet</div> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-xs text-slate-400 uppercase border-b">
                    <th className="text-left py-2">Invoice</th><th className="text-left">Date</th><th className="text-right">Net</th><th className="text-left pl-4">Payment</th>
                  </tr></thead>
                  <tbody>
                    {detail.sales.map((s) => (
                      <tr key={s.id} className="border-b border-slate-50">
                        <td className="py-2 font-medium text-primary">{s.invoice_no}</td>
                        <td>{fmtDateTime(s.created_at)}</td>
                        <td className="text-right">{money(s.net_amount)}</td>
                        <td className="pl-4"><StatusBadge status={s.payment_method} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : (
              detail.ledger.length === 0 ? <div className="text-sm text-slate-400 text-center py-6">No ledger transactions</div> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-xs text-slate-400 uppercase border-b">
                    <th className="text-left py-2">Date</th><th className="text-left">Description</th>
                    <th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Balance</th>
                  </tr></thead>
                  <tbody>
                    {detail.ledger.map((t) => (
                      <tr key={t.id} className="border-b border-slate-50">
                        <td className="py-2">{fmtDateTime(t.created_at)}</td>
                        <td className="text-slate-600">{t.description}</td>
                        <td className="text-right text-red-500">{t.type === 'debit' ? money(t.amount) : ''}</td>
                        <td className="text-right text-green-600">{t.type === 'credit' ? money(t.amount) : ''}</td>
                        <td className="text-right font-medium">{money(t.balance_after)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
