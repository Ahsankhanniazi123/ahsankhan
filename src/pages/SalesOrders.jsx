import { useState, useEffect, useCallback } from 'react';
import { Plus, X, Printer, ArrowRight, Ban } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import { useAuth } from '../hooks/useAuth';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import StatusBadge from '../components/ui/StatusBadge';
import { money, fmtDateTime, fmtDate } from '../utils/format';

const STATUS_TABS = ['', 'draft', 'confirmed', 'processing', 'dispatched', 'delivered', 'cancelled'];
const NEXT_STATUS = { draft: 'confirmed', confirmed: 'processing', processing: 'dispatched', dispatched: 'delivered' };

export default function SalesOrders() {
  const toast = useToast();
  const canWrite = useCanWrite('sales_orders');
  const { user } = useAuth();
  const isAdmin = user.role === 'admin';

  const [data, setData] = useState({ rows: [], total: 0, statusCounts: {} });
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [reps, setReps] = useState([]);
  const [rep, setRep] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // { id?, form }
  const [detail, setDetail] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/sales-orders', { params: { status, page, rep, city } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [status, page, rep, city]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (isAdmin) call(api.get('/sales-orders/reps')).then(setReps).catch(() => {});
  }, [isAdmin]);

  const openDetail = (row) => call(api.get(`/sales-orders/${row.id}`)).then(setDetail).catch((e) => toast.error(e.message));

  const changeStatus = async (order, newStatus, note = '') => {
    try {
      const updated = await call(api.post(`/sales-orders/${order.id}/status`, { status: newStatus, note }));
      toast.success(`Order ${order.order_no} → ${newStatus}`);
      setDetail(updated);
      load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        {STATUS_TABS.map((s) => (
          <button key={s || 'all'} onClick={() => { setStatus(s); setPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize ${status === s ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>
            {s || 'All'}
            <span className="ml-1.5 text-xs opacity-70">
              {s === '' ? Object.values(data.statusCounts).reduce((a, b) => a + b, 0) : data.statusCounts[s] || 0}
            </span>
          </button>
        ))}
        <div className="flex-1" />
        {isAdmin && (
          <>
            <select className="input !w-40" value={rep} onChange={(e) => { setRep(e.target.value); setPage(1); }}>
              <option value="">All reps</option>
              {reps.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <input className="input !w-36" placeholder="City…" value={city} onChange={(e) => { setCity(e.target.value); setPage(1); }} />
          </>
        )}
        {canWrite && <button className="btn-primary" onClick={() => setEditing({ form: emptyForm() })}><Plus size={16} /> New Order</button>}
      </div>

      <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage} onRowClick={openDetail}
        emptyText="No sales orders"
        columns={[
          { key: 'order_no', label: 'Order #', render: (r) => <span className="font-medium text-primary">{r.order_no}</span> },
          { key: 'customer_name', label: 'Customer', sortable: true, render: (r) => (
            <div><div className="font-medium text-slate-700">{r.customer_name}</div><div className="text-xs text-slate-400">{r.city || ''}</div></div>
          ) },
          { key: 'created_by', label: 'Rep' },
          { key: 'created_at', label: 'Created', sortable: true, render: (r) => fmtDateTime(r.created_at) },
          { key: 'expected_delivery', label: 'Expected', render: (r) => r.expected_delivery ? fmtDate(r.expected_delivery) : '—' },
          { key: 'item_count', label: 'Items', className: 'text-center' },
          { key: 'total_amount', label: 'Total', className: 'text-right', sortable: true, render: (r) => money(r.total_amount) },
          { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
          ...(isAdmin ? [{ key: '_a', label: '', render: (r) => NEXT_STATUS[r.status] && (
            <button className="btn-ghost !py-1 !px-2 text-xs text-primary" onClick={(e) => { e.stopPropagation(); changeStatus(r, NEXT_STATUS[r.status]); }}>
              <ArrowRight size={13} /> {NEXT_STATUS[r.status]}
            </button>
          ) }] : [])
        ]} />

      <OrderFormModal editing={editing} setEditing={setEditing} toast={toast} onSaved={load} />

      {/* Detail modal */}
      <Modal open={!!detail} title={`${detail?.order_no || ''} — ${detail?.customer_name || ''}`} onClose={() => setDetail(null)} size="lg"
        footer={
          <>
            {isAdmin && detail && NEXT_STATUS[detail.status] && (
              <button className="btn-primary mr-auto" onClick={() => changeStatus(detail, NEXT_STATUS[detail.status])}>
                <ArrowRight size={15} /> Mark {NEXT_STATUS[detail.status]}
              </button>
            )}
            {isAdmin && detail && !['delivered', 'cancelled'].includes(detail.status) && (
              <button className="btn-danger" onClick={() => changeStatus(detail, 'cancelled')}><Ban size={15} /> Cancel Order</button>
            )}
            {canWrite && detail?.status === 'draft' && (!user.isSalesRep || detail.created_by === user.username) && (
              <button className="btn-secondary" onClick={() => {
                setEditing({
                  id: detail.id,
                  form: {
                    customer_name: detail.customer_name, customer_phone: detail.customer_phone || '',
                    customer_address: detail.customer_address || '', city: detail.city || '',
                    expected_delivery: detail.expected_delivery || '', notes: detail.notes || '',
                    items: detail.items.map((i) => ({ medicine: { id: i.medicine_id, name: i.medicine_name, stock_qty: i.available_stock }, quantity: i.quantity, price: i.price }))
                  }
                });
                setDetail(null);
              }}>Edit Draft</button>
            )}
            <button className="btn-secondary" onClick={() => window.print()}><Printer size={15} /> Print Slip</button>
            <button className="btn-secondary" onClick={() => setDetail(null)}>Close</button>
          </>
        }>
        {detail && (
          <div className="print-area space-y-4 text-sm">
            <div className="hidden print:block">
              <h2 className="text-lg font-bold">Sales Order {detail.order_no}</h2>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div><div className="label">Status</div><StatusBadge status={detail.status} /></div>
              <div><div className="label">Rep</div>{detail.created_by}</div>
              <div><div className="label">City</div>{detail.city || '—'}</div>
              <div><div className="label">Expected delivery</div>{detail.expected_delivery ? fmtDate(detail.expected_delivery) : '—'}</div>
              <div><div className="label">Phone</div>{detail.customer_phone || '—'}</div>
              <div className="col-span-2"><div className="label">Address</div>{detail.customer_address || '—'}</div>
            </div>

            <table className="w-full">
              <thead><tr className="text-xs text-slate-400 uppercase border-b">
                <th className="text-left py-2">Medicine</th><th className="text-center">Available</th><th className="text-center">Qty</th>
                <th className="text-right">Price</th><th className="text-right">Total</th>
              </tr></thead>
              <tbody>
                {detail.items.map((it) => (
                  <tr key={it.id} className="border-b border-slate-50">
                    <td className="py-2 text-slate-700">{it.medicine_name}</td>
                    <td className={`text-center ${it.available_stock < it.quantity ? 'text-red-500 font-semibold' : 'text-slate-400'}`}>{it.available_stock}</td>
                    <td className="text-center">{it.quantity}</td>
                    <td className="text-right">{money(it.price)}</td>
                    <td className="text-right font-medium">{money(it.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-right font-bold">Total: {money(detail.total_amount)}</div>
            {detail.notes && <div className="text-slate-500">Notes: {detail.notes}</div>}

            {/* Status timeline */}
            <div>
              <h4 className="font-semibold text-slate-700 mb-2">Status Timeline</h4>
              <div className="space-y-0">
                {detail.history.map((h, i) => (
                  <div key={h.id} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <div className={`w-3 h-3 rounded-full mt-1 ${i === detail.history.length - 1 ? 'bg-primary' : 'bg-slate-300'}`} />
                      {i < detail.history.length - 1 && <div className="w-px flex-1 bg-slate-200" />}
                    </div>
                    <div className="pb-4">
                      <div><StatusBadge status={h.status} /> <span className="text-slate-500 text-xs ml-1">by {h.changed_by} · {fmtDateTime(h.changed_at)}</span></div>
                      {h.note && <div className="text-xs text-slate-400 mt-0.5">{h.note}</div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function emptyForm() {
  return { customer_name: '', customer_phone: '', customer_address: '', city: '', expected_delivery: '', notes: '', items: [] };
}

function OrderFormModal({ editing, setEditing, toast, onSaved }) {
  const [medQuery, setMedQuery] = useState('');
  const [medResults, setMedResults] = useState([]);
  const [custQuery, setCustQuery] = useState('');
  const [custResults, setCustResults] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!medQuery.trim()) { setMedResults([]); return; }
    const t = setTimeout(() => {
      call(api.get('/medicines', { params: { q: medQuery, pageSize: 8 } })).then((d) => setMedResults(d.rows)).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [medQuery]);

  useEffect(() => {
    if (!custQuery.trim()) { setCustResults([]); return; }
    const t = setTimeout(() => {
      call(api.get('/customers', { params: { q: custQuery, pageSize: 6 } })).then((d) => setCustResults(d.rows)).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [custQuery]);

  if (!editing) return null;
  const f = editing.form;
  const setF = (patch) => setEditing({ ...editing, form: { ...f, ...patch } });

  const addItem = (m) => {
    if (!f.items.find((i) => i.medicine.id === m.id)) {
      setF({ items: [...f.items, { medicine: m, quantity: 1, price: m.trade_price }] });
    }
    setMedQuery(''); setMedResults([]);
  };
  const total = f.items.reduce((a, i) => a + i.quantity * (Number(i.price) || 0), 0);

  const save = async (submit) => {
    setBusy(true);
    try {
      const payload = {
        ...f, submit,
        items: f.items.map((i) => ({ medicine_id: i.medicine.id, quantity: i.quantity, price: i.price }))
      };
      if (editing.id) {
        await call(api.put(`/sales-orders/${editing.id}`, payload));
        toast.success('Order updated');
      } else {
        await call(api.post('/sales-orders', payload));
        toast.success(submit ? 'Order submitted for confirmation' : 'Order saved as draft');
      }
      setEditing(null); onSaved();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open title={editing.id ? 'Edit Draft Order' : 'Create Sales Order'} onClose={() => setEditing(null)} size="lg"
      footer={
        <>
          <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn-secondary" onClick={() => save(false)} disabled={busy || !f.customer_name || f.items.length === 0}>Save as Draft</button>
          <button className="btn-primary" onClick={() => save(true)} disabled={busy || !f.customer_name || f.items.length === 0}>
            {busy ? 'Saving…' : `Submit for Confirmation — ${money(total)}`}
          </button>
        </>
      }>
      <div className="space-y-4">
        <div className="relative">
          <label className="label">Find existing customer (or enter manually below)</label>
          <input className="input" placeholder="Search customers…" value={custQuery} onChange={(e) => setCustQuery(e.target.value)} />
          {custResults.length > 0 && (
            <div className="absolute z-20 mt-1 w-full card shadow-lg max-h-40 overflow-y-auto">
              {custResults.map((c) => (
                <button key={c.id} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50 border-b border-slate-50 last:border-0"
                  onClick={() => { setF({ customer_id: c.id, customer_name: c.name, customer_phone: c.phone || '', customer_address: c.address || '' }); setCustQuery(''); setCustResults([]); }}>
                  {c.name} <span className="text-xs text-slate-400">({c.phone})</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><label className="label">Customer name *</label>
            <input className="input" value={f.customer_name} onChange={(e) => setF({ customer_name: e.target.value, customer_id: null })} /></div>
          <div><label className="label">Phone</label>
            <input className="input" value={f.customer_phone} onChange={(e) => setF({ customer_phone: e.target.value })} /></div>
          <div><label className="label">City</label>
            <input className="input" value={f.city} onChange={(e) => setF({ city: e.target.value })} /></div>
          <div><label className="label">Expected delivery</label>
            <input type="date" className="input" value={f.expected_delivery} onChange={(e) => setF({ expected_delivery: e.target.value })} /></div>
          <div className="col-span-2"><label className="label">Address</label>
            <input className="input" value={f.customer_address} onChange={(e) => setF({ customer_address: e.target.value })} /></div>
        </div>

        <div className="relative">
          <label className="label">Add medicines (available stock shown for reference)</label>
          <input className="input" placeholder="Type to search…" value={medQuery} onChange={(e) => setMedQuery(e.target.value)} />
          {medResults.length > 0 && (
            <div className="absolute z-20 mt-1 w-full card shadow-lg max-h-48 overflow-y-auto">
              {medResults.map((m) => (
                <button key={m.id} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50 border-b border-slate-50 last:border-0" onClick={() => addItem(m)}>
                  {m.name} <span className={`text-xs ${m.stock_qty > 0 ? 'text-slate-400' : 'text-red-400'}`}>— stock {m.stock_qty}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {f.items.length > 0 && (
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-400 uppercase border-b">
              <th className="text-left py-1">Medicine</th><th className="text-center w-20">Stock</th><th className="w-24">Qty</th><th className="w-32">Price</th><th className="text-right">Total</th><th className="w-8" />
            </tr></thead>
            <tbody>
              {f.items.map((it, idx) => (
                <tr key={it.medicine.id} className="border-b border-slate-50">
                  <td className="py-2 text-slate-700">{it.medicine.name}</td>
                  <td className="text-center text-slate-400">{it.medicine.stock_qty}</td>
                  <td><input type="number" min="1" className="input !py-1 text-center" value={it.quantity}
                    onChange={(e) => setF({ items: f.items.map((x, i) => i === idx ? { ...x, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) } : x) })} /></td>
                  <td><input type="number" min="0" step="0.01" className="input !py-1 text-right" value={it.price}
                    onChange={(e) => setF({ items: f.items.map((x, i) => i === idx ? { ...x, price: e.target.value } : x) })} /></td>
                  <td className="text-right font-medium">{money(it.quantity * (Number(it.price) || 0))}</td>
                  <td className="text-right"><button className="text-slate-300 hover:text-red-500" onClick={() => setF({ items: f.items.filter((_, i) => i !== idx) })}><X size={15} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div><label className="label">Notes</label>
          <textarea className="input" rows={2} value={f.notes} onChange={(e) => setF({ notes: e.target.value })} /></div>
      </div>
    </Modal>
  );
}
