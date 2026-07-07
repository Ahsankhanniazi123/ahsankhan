import { useState, useEffect, useCallback } from 'react';
import { Plus, X, PackageCheck, Ban, Lightbulb } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import StatusBadge from '../components/ui/StatusBadge';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { money, fmtDateTime, today } from '../utils/format';

export default function Purchases() {
  const toast = useToast();
  const canWrite = useCanWrite('purchases');
  const [data, setData] = useState({ rows: [], total: 0 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [detail, setDetail] = useState(null);
  const [receiving, setReceiving] = useState(null);
  const [cancelling, setCancelling] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/purchases', { params: { page, status, supplier_id: supplierId } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [page, status, supplierId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    call(api.get('/suppliers', { params: { pageSize: 100 } })).then((d) => setSuppliers(d.rows)).catch(() => {});
  }, []);

  const openDetail = (row) => call(api.get(`/purchases/${row.id}`)).then(setDetail).catch((e) => toast.error(e.message));

  const cancel = async () => {
    try {
      await call(api.post(`/purchases/${cancelling.id}/cancel`));
      toast.success('Purchase order cancelled');
      setCancelling(null); load();
    } catch (err) { toast.error(err.message); setCancelling(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-center">
        <select className="input !w-40" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="received">Received</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <select className="input !w-56" value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setPage(1); }}>
          <option value="">All suppliers</option>
          {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div className="flex-1" />
        {canWrite && (
          <>
            <button className="btn-secondary" onClick={() => setSuggesting(true)}><Lightbulb size={16} /> Reorder Suggestions</button>
            <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={16} /> Create Purchase Order</button>
          </>
        )}
      </div>

      <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage} onRowClick={openDetail}
        emptyText="No purchase orders yet"
        columns={[
          { key: 'po_no', label: 'PO Number', render: (r) => <span className="font-medium text-primary">{r.po_no}</span> },
          { key: 'supplier_name', label: 'Supplier', sortable: true },
          { key: 'created_at', label: 'Created', sortable: true, render: (r) => fmtDateTime(r.created_at) },
          { key: 'item_count', label: 'Items', className: 'text-center' },
          { key: 'total_amount', label: 'Total', className: 'text-right', sortable: true, render: (r) => money(r.total_amount) },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ...(canWrite ? [{ key: '_a', label: '', render: (r) => r.status === 'pending' && (
            <div className="flex gap-1 justify-end" onClick={(e) => e.stopPropagation()}>
              <button className="btn-ghost !py-1 !px-2 text-xs text-green-600" onClick={() => call(api.get(`/purchases/${r.id}`)).then(setReceiving)}>
                <PackageCheck size={14} /> Receive
              </button>
              <button className="btn-ghost !py-1 !px-2 text-xs text-red-500" onClick={() => setCancelling(r)}><Ban size={14} /></button>
            </div>
          ) }] : [])
        ]} />

      <CreatePOModal open={creating} onClose={() => setCreating(false)} suppliers={suppliers} toast={toast} onSaved={load} />
      <ReorderModal open={suggesting} onClose={() => setSuggesting(false)} suppliers={suppliers} toast={toast} onSaved={load} />
      <ReceiveModal po={receiving} onClose={() => setReceiving(null)} toast={toast} onSaved={load} />
      <ConfirmDialog open={!!cancelling} title="Cancel purchase order" message={`Cancel ${cancelling?.po_no}?`}
        confirmText="Cancel Order" onConfirm={cancel} onCancel={() => setCancelling(null)} />

      {/* Detail modal */}
      <Modal open={!!detail} title={`${detail?.po_no || ''} — ${detail?.supplier_name || ''}`} onClose={() => setDetail(null)} size="lg"
        footer={<button className="btn-secondary" onClick={() => setDetail(null)}>Close</button>}>
        {detail && (
          <div className="space-y-3">
            <div className="flex gap-4 text-sm text-slate-600">
              <span>Status: <StatusBadge status={detail.status} /></span>
              <span>Created: {fmtDateTime(detail.created_at)} by {detail.created_by}</span>
              {detail.received_at && <span>Received: {fmtDateTime(detail.received_at)}</span>}
            </div>
            <table className="w-full text-sm">
              <thead><tr className="text-xs text-slate-400 uppercase border-b">
                <th className="text-left py-2">Medicine</th><th className="text-center">Qty</th><th className="text-right">Price</th>
                <th className="text-right">Total</th><th className="text-left pl-4">Batch</th><th className="text-left">Expiry</th>
              </tr></thead>
              <tbody>
                {detail.items.map((it) => (
                  <tr key={it.id} className="border-b border-slate-50">
                    <td className="py-2 text-slate-700">{it.medicine_name}</td>
                    <td className="text-center">{it.quantity}</td>
                    <td className="text-right">{money(it.purchase_price)}</td>
                    <td className="text-right font-medium">{money(it.quantity * it.purchase_price)}</td>
                    <td className="pl-4">{it.batch_no || '—'}</td>
                    <td>{it.expiry_date || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-right font-bold text-slate-700">Total: {money(detail.total_amount)}</div>
            {detail.notes && <div className="text-sm text-slate-500">Notes: {detail.notes}</div>}
          </div>
        )}
      </Modal>
    </div>
  );
}

function ReorderModal({ open, onClose, suppliers, toast, onSaved }) {
  const [rows, setRows] = useState(null);
  const [checked, setChecked] = useState({});
  const [qtys, setQtys] = useState({});
  const [prices, setPrices] = useState({});
  const [supplierId, setSupplierId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRows(null);
    call(api.get('/purchases/reorder-suggestions'))
      .then((data) => {
        setRows(data);
        const c = {}; const q = {}; const p = {};
        data.forEach((r) => { c[r.medicine_id] = true; q[r.medicine_id] = r.suggested_qty; p[r.medicine_id] = r.last_price ?? r.trade_price; });
        setChecked(c); setQtys(q); setPrices(p);
        // Default to the supplier most of these items last came from
        const counts = {};
        data.forEach((r) => { if (r.last_supplier_id) counts[r.last_supplier_id] = (counts[r.last_supplier_id] || 0) + 1; });
        const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
        setSupplierId(top ? String(top[0]) : '');
      })
      .catch((e) => toast.error(e.message));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const picked = (rows || []).filter((r) => checked[r.medicine_id] && (Number(qtys[r.medicine_id]) || 0) > 0);
  const total = picked.reduce((a, r) => a + (Number(qtys[r.medicine_id]) || 0) * (Number(prices[r.medicine_id]) || 0), 0);

  const createPO = async () => {
    setBusy(true);
    try {
      const po = await call(api.post('/purchases', {
        supplier_id: supplierId,
        notes: 'Auto-generated from reorder suggestions',
        items: picked.map((r) => ({
          medicine_id: r.medicine_id,
          quantity: Number(qtys[r.medicine_id]),
          purchase_price: Number(prices[r.medicine_id]) || 0
        }))
      }));
      toast.success(`${po.po_no} created with ${picked.length} items`);
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Reorder Suggestions" onClose={onClose} size="lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Close</button>
        <button className="btn-primary" onClick={createPO} disabled={busy || !supplierId || picked.length === 0}>
          {busy ? 'Creating…' : `Create PO (${picked.length} items) — ${money(total)}`}</button></>}>
      {!rows ? (
        <div className="text-center text-slate-400 py-8">Checking stock levels…</div>
      ) : rows.length === 0 ? (
        <div className="text-center text-slate-400 py-8">Nothing is below its reorder level 🎉</div>
      ) : (
        <div className="space-y-4 text-sm">
          <p className="text-slate-500">
            Suggested quantities cover roughly a month of demand (last-30-day sales) plus a safety buffer. Adjust anything before creating the PO.
          </p>
          <div><label className="label">Order from supplier *</label>
            <select className="input !w-72" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Select supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></div>
          <table className="w-full">
            <thead><tr className="text-xs text-slate-400 uppercase border-b">
              <th className="w-8" /><th className="text-left py-1">Medicine</th><th className="text-center">Stock</th>
              <th className="text-center">Sold 30d</th><th className="w-24 text-center">Order Qty</th>
              <th className="w-28 text-right">Unit Price</th><th className="text-left pl-3">Last Supplier</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.medicine_id} className="border-b border-slate-50">
                  <td><input type="checkbox" className="w-4 h-4 accent-blue-600" checked={!!checked[r.medicine_id]}
                    onChange={(e) => setChecked({ ...checked, [r.medicine_id]: e.target.checked })} /></td>
                  <td className="py-2">
                    <div className="font-medium text-slate-700">{r.name}</div>
                    <div className="text-xs text-slate-400">{r.manufacturer}</div>
                  </td>
                  <td className="text-center"><span className="text-red-500 font-semibold">{r.stock_qty}</span> <span className="text-slate-400">/ {r.threshold}</span></td>
                  <td className="text-center">{r.sold_30d}</td>
                  <td><input type="number" min="1" className="input !py-1 text-center" value={qtys[r.medicine_id] ?? ''}
                    onChange={(e) => setQtys({ ...qtys, [r.medicine_id]: Math.max(1, parseInt(e.target.value, 10) || 1) })} /></td>
                  <td><input type="number" min="0" step="0.01" className="input !py-1 text-right" value={prices[r.medicine_id] ?? ''}
                    onChange={(e) => setPrices({ ...prices, [r.medicine_id]: e.target.value })} /></td>
                  <td className="pl-3 text-xs text-slate-500">{r.last_supplier_name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

function CreatePOModal({ open, onClose, suppliers, toast, onSaved }) {
  const [supplierId, setSupplierId] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState([]);
  const [medQuery, setMedQuery] = useState('');
  const [medResults, setMedResults] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) { setSupplierId(''); setNotes(''); setItems([]); setMedQuery(''); }
  }, [open]);

  useEffect(() => {
    if (!medQuery.trim()) { setMedResults([]); return; }
    const t = setTimeout(() => {
      call(api.get('/medicines', { params: { q: medQuery, pageSize: 8 } })).then((d) => setMedResults(d.rows)).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [medQuery]);

  const addItem = (m) => {
    if (!items.find((i) => i.medicine.id === m.id)) {
      setItems([...items, { medicine: m, quantity: 1, purchase_price: m.trade_price }]);
    }
    setMedQuery(''); setMedResults([]);
  };
  const total = items.reduce((a, i) => a + i.quantity * (Number(i.purchase_price) || 0), 0);

  const save = async () => {
    setBusy(true);
    try {
      await call(api.post('/purchases', {
        supplier_id: supplierId, notes,
        items: items.map((i) => ({ medicine_id: i.medicine.id, quantity: i.quantity, purchase_price: i.purchase_price }))
      }));
      toast.success('Purchase order created');
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Create Purchase Order" onClose={onClose} size="lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || !supplierId || items.length === 0}>
          {busy ? 'Saving…' : `Create PO — ${money(total)}`}</button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div><label className="label">Supplier *</label>
            <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Select supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></div>
          <div><label className="label">Notes</label>
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <div className="relative">
          <label className="label">Add medicines</label>
          <input className="input" placeholder="Type to search…" value={medQuery} onChange={(e) => setMedQuery(e.target.value)} />
          {medResults.length > 0 && (
            <div className="absolute z-20 mt-1 w-full card shadow-lg max-h-48 overflow-y-auto">
              {medResults.map((m) => (
                <button key={m.id} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50 border-b border-slate-50 last:border-0" onClick={() => addItem(m)}>
                  {m.name} <span className="text-xs text-slate-400">({m.manufacturer}) — stock {m.stock_qty}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {items.length > 0 && (
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-400 uppercase border-b">
              <th className="text-left py-1">Medicine</th><th className="w-24">Qty</th><th className="w-32">Unit Price</th><th className="text-right">Total</th><th className="w-8" />
            </tr></thead>
            <tbody>
              {items.map((it, idx) => (
                <tr key={it.medicine.id} className="border-b border-slate-50">
                  <td className="py-2 text-slate-700">{it.medicine.name}</td>
                  <td><input type="number" min="1" className="input !py-1 text-center" value={it.quantity}
                    onChange={(e) => setItems(items.map((x, i) => i === idx ? { ...x, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) } : x))} /></td>
                  <td><input type="number" min="0" step="0.01" className="input !py-1 text-right" value={it.purchase_price}
                    onChange={(e) => setItems(items.map((x, i) => i === idx ? { ...x, purchase_price: e.target.value } : x))} /></td>
                  <td className="text-right font-medium">{money(it.quantity * (Number(it.purchase_price) || 0))}</td>
                  <td className="text-right"><button className="text-slate-300 hover:text-red-500" onClick={() => setItems(items.filter((_, i) => i !== idx))}><X size={15} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  );
}

function ReceiveModal({ po, onClose, toast, onSaved }) {
  const [entries, setEntries] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (po) {
      const e = {};
      po.items.forEach((it) => { e[it.id] = { batch_no: '', expiry_date: '' }; });
      setEntries(e);
    }
  }, [po]);

  const allFilled = po && po.items.every((it) => entries[it.id]?.batch_no && entries[it.id]?.expiry_date);

  const save = async () => {
    setBusy(true);
    try {
      await call(api.post(`/purchases/${po.id}/receive`, {
        items: po.items.map((it) => ({ item_id: it.id, ...entries[it.id] }))
      }));
      toast.success('Order received — stock updated');
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={!!po} title={`Receive ${po?.po_no || ''}`} onClose={onClose} size="lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || !allFilled}>{busy ? 'Saving…' : 'Mark as Received'}</button></>}>
      {po && (
        <div className="space-y-2">
          <p className="text-sm text-slate-500 mb-3">Enter the batch number and expiry date for every item — stock is updated automatically.</p>
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-400 uppercase border-b">
              <th className="text-left py-1">Medicine</th><th className="text-center">Qty</th><th className="w-36">Batch *</th><th className="w-40">Expiry *</th>
            </tr></thead>
            <tbody>
              {po.items.map((it) => (
                <tr key={it.id} className="border-b border-slate-50">
                  <td className="py-2 text-slate-700">{it.medicine_name}</td>
                  <td className="text-center">{it.quantity}</td>
                  <td><input className="input !py-1" value={entries[it.id]?.batch_no || ''}
                    onChange={(e) => setEntries({ ...entries, [it.id]: { ...entries[it.id], batch_no: e.target.value } })} /></td>
                  <td><input className="input !py-1" type="date" min={today()} value={entries[it.id]?.expiry_date || ''}
                    onChange={(e) => setEntries({ ...entries, [it.id]: { ...entries[it.id], expiry_date: e.target.value } })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
