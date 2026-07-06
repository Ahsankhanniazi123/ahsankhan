import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, Search, History } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import StatusBadge from '../components/ui/StatusBadge';
import { money, fmtDateTime } from '../utils/format';

const EMPTY = { name: '', contact_person: '', phone: '', email: '', address: '', ntn: '' };

export default function Suppliers() {
  const toast = useToast();
  const canWrite = useCanWrite('suppliers');
  const [data, setData] = useState({ rows: [], total: 0 });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [history, setHistory] = useState(null); // { supplier, purchases }
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/suppliers', { params: { q, page } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [q, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy(true);
    try {
      if (editing.id) {
        await call(api.put(`/suppliers/${editing.id}`, editing.form));
        toast.success('Supplier updated');
      } else {
        await call(api.post('/suppliers', editing.form));
        toast.success('Supplier added');
      }
      setEditing(null); load();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  const doDelete = async () => {
    try {
      await call(api.delete(`/suppliers/${deleting.id}`));
      toast.success('Supplier deleted');
      setDeleting(null); load();
    } catch (err) { toast.error(err.message); setDeleting(null); }
  };

  const openHistory = (supplier) =>
    call(api.get(`/suppliers/${supplier.id}/purchases`)).then((purchases) => setHistory({ supplier, purchases })).catch((e) => toast.error(e.message));

  const setF = (k, v) => setEditing((e) => ({ ...e, form: { ...e.form, [k]: v } }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input !pl-9" placeholder="Search suppliers…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        {canWrite && <button className="btn-primary" onClick={() => setEditing({ form: { ...EMPTY } })}><Plus size={16} /> Add Supplier</button>}
      </div>

      <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage} emptyText="No suppliers yet"
        columns={[
          { key: 'name', label: 'Supplier', sortable: true, render: (r) => (
            <div><div className="font-medium text-slate-700">{r.name}</div><div className="text-xs text-slate-400">{r.ntn ? `NTN ${r.ntn}` : ''}</div></div>
          ) },
          { key: 'contact_person', label: 'Contact Person' },
          { key: 'phone', label: 'Phone' },
          { key: 'email', label: 'Email' },
          { key: 'purchase_count', label: 'POs', className: 'text-center', sortable: true },
          { key: 'purchase_total', label: 'Purchased', className: 'text-right', sortable: true, render: (r) => money(r.purchase_total) },
          { key: '_a', label: '', render: (r) => (
            <div className="flex gap-1 justify-end">
              <button className="btn-ghost !p-1.5" title="Purchase history" onClick={() => openHistory(r)}><History size={15} /></button>
              {canWrite && <>
                <button className="btn-ghost !p-1.5" onClick={() => setEditing({ id: r.id, form: { ...EMPTY, ...r } })}><Pencil size={15} /></button>
                <button className="btn-ghost !p-1.5 hover:text-red-500" onClick={() => setDeleting(r)}><Trash2 size={15} /></button>
              </>}
            </div>
          ) }
        ]} />

      <Modal open={!!editing} title={editing?.id ? 'Edit Supplier' : 'Add Supplier'} onClose={() => setEditing(null)}
        footer={<><button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save Supplier'}</button></>}>
        {editing && (
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2"><label className="label">Name *</label>
              <input className="input" value={editing.form.name} onChange={(e) => setF('name', e.target.value)} autoFocus /></div>
            <div><label className="label">Contact person</label>
              <input className="input" value={editing.form.contact_person || ''} onChange={(e) => setF('contact_person', e.target.value)} /></div>
            <div><label className="label">Phone</label>
              <input className="input" value={editing.form.phone || ''} onChange={(e) => setF('phone', e.target.value)} /></div>
            <div><label className="label">Email</label>
              <input className="input" type="email" value={editing.form.email || ''} onChange={(e) => setF('email', e.target.value)} /></div>
            <div><label className="label">NTN</label>
              <input className="input" value={editing.form.ntn || ''} onChange={(e) => setF('ntn', e.target.value)} /></div>
            <div className="col-span-2"><label className="label">Address</label>
              <input className="input" value={editing.form.address || ''} onChange={(e) => setF('address', e.target.value)} /></div>
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!deleting} title="Delete supplier"
        message={`Delete "${deleting?.name}"? Suppliers with linked purchases cannot be deleted.`}
        confirmText="Delete" onConfirm={doDelete} onCancel={() => setDeleting(null)} />

      <Modal open={!!history} title={`Purchase history — ${history?.supplier.name || ''}`} onClose={() => setHistory(null)} size="lg"
        footer={<button className="btn-secondary" onClick={() => setHistory(null)}>Close</button>}>
        {history && (history.purchases.length === 0 ? (
          <div className="text-sm text-slate-400 text-center py-6">No purchases from this supplier yet</div>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-400 uppercase border-b">
              <th className="text-left py-2">PO</th><th className="text-left">Date</th><th className="text-center">Items</th>
              <th className="text-right">Total</th><th className="text-left pl-4">Status</th>
            </tr></thead>
            <tbody>
              {history.purchases.map((p) => (
                <tr key={p.id} className="border-b border-slate-50">
                  <td className="py-2 font-medium text-primary">{p.po_no}</td>
                  <td>{fmtDateTime(p.created_at)}</td>
                  <td className="text-center">{p.item_count}</td>
                  <td className="text-right">{money(p.total_amount)}</td>
                  <td className="pl-4"><StatusBadge status={p.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </Modal>
    </div>
  );
}
