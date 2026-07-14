import { useState, useEffect, useCallback } from 'react';
import { Plus, Search, SlidersHorizontal, Upload, Truck } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Modal from '../components/ui/Modal';
import Table from '../components/ui/Table';
import ImportWizard from '../components/ImportWizard';
import { money, num, fmtDate, fmtDateTime, today } from '../utils/format';

const TABS = ['Current Stock', 'Low Stock', 'Expiry Report', 'Supplier Returns', 'Adjustments'];

export default function Stock() {
  const toast = useToast();
  const canWrite = useCanWrite('stock');
  const [tab, setTab] = useState(0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t, i) => (
          <button key={t} onClick={() => setTab(i)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${tab === i ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'}`}>
            {t}
          </button>
        ))}
      </div>
      {tab === 0 && <CurrentStock toast={toast} canWrite={canWrite} />}
      {tab === 1 && <LowStock toast={toast} />}
      {tab === 2 && <ExpiryReport toast={toast} canWrite={canWrite} />}
      {tab === 3 && <SupplierReturns toast={toast} />}
      {tab === 4 && <Adjustments toast={toast} />}
    </div>
  );
}

function CurrentStock({ toast, canWrite }) {
  const [data, setData] = useState({ rows: [], total: 0 });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [stockIn, setStockIn] = useState(null);
  const [adjusting, setAdjusting] = useState(null); // batch row
  const [importing, setImporting] = useState(false);
  const [expanded, setExpanded] = useState({});

  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/stock/levels', { params: { q, page } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [q, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input !pl-9" placeholder="Search medicine…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        {canWrite && (
          <>
            <button className="btn-secondary" onClick={() => setImporting(true)}><Upload size={16} /> Import Opening Stock</button>
            <button className="btn-primary" onClick={() => setStockIn({})}><Plus size={16} /> Add Stock In</button>
          </>
        )}
      </div>

      <ImportWizard open={importing} onClose={() => setImporting(false)}
        title="Import Opening Stock from Excel / CSV"
        fields={[
          { key: 'medicine', label: 'Medicine (name or barcode)', required: true },
          { key: 'batch_no', label: 'Batch no' },
          { key: 'expiry_date', label: 'Expiry date', required: true, isDate: true },
          { key: 'quantity', label: 'Quantity', required: true },
          { key: 'purchase_price', label: 'Purchase price / unit' }
        ]}
        hint="Each row becomes a stock batch. Medicines are matched by exact name or barcode — import the medicine catalogue first."
        onImport={async (rows) => {
          const res = await call(api.post('/stock/import', { rows }));
          load();
          return res;
        }} />

      <div className="card overflow-hidden">
        <table className="w-full">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="th">Medicine</th>
              <th className="th text-center">Total Qty</th>
              <th className="th text-center">Batches</th>
              <th className="th" />
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan={4} className="td text-center py-10 text-slate-400">Loading…</td></tr>}
            {!loading && data.rows.length === 0 && <tr><td colSpan={4} className="td text-center py-10 text-slate-400">No medicines found</td></tr>}
            {!loading && data.rows.map((m, i) => (
              <StockRow key={m.id} m={m} striped={i % 2 === 1} expanded={!!expanded[m.id]}
                onToggle={() => setExpanded((e) => ({ ...e, [m.id]: !e[m.id] }))}
                canWrite={canWrite} onAdjust={setAdjusting} threshold={data.threshold} />
            ))}
          </tbody>
        </table>
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-sm text-slate-500">
          <span>{data.total} medicines</span>
          <div className="flex gap-2">
            <button className="btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="btn-ghost" disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      </div>

      <StockInModal open={!!stockIn} onClose={() => setStockIn(null)} toast={toast} onSaved={load} />
      <AdjustModal batch={adjusting} onClose={() => setAdjusting(null)} toast={toast} onSaved={load} />
    </div>
  );
}

function StockRow({ m, striped, expanded, onToggle, canWrite, onAdjust, threshold }) {
  const t = m.low_stock_threshold ?? threshold;
  return (
    <>
      <tr className={`border-b border-slate-100 cursor-pointer hover:bg-blue-50/40 ${striped ? 'bg-slate-50/60' : ''}`} onClick={onToggle}>
        <td className="td">
          <div className="font-medium text-slate-700">{m.name}</div>
          <div className="text-xs text-slate-400">{m.generic_name} · {m.manufacturer}</div>
        </td>
        <td className="td text-center">
          <span className={`font-semibold ${m.stock_qty <= 0 ? 'text-red-500' : m.stock_qty < t ? 'text-amber-600' : 'text-green-600'}`}>{m.stock_qty}</span>
        </td>
        <td className="td text-center text-slate-500">{m.batches.length}</td>
        <td className="td text-right text-xs text-primary">{expanded ? 'Hide batches ▲' : 'Show batches ▼'}</td>
      </tr>
      {expanded && (
        <tr className="bg-blue-50/30 border-b border-slate-100">
          <td colSpan={4} className="px-6 py-3">
            {m.batches.length === 0 ? (
              <div className="text-sm text-slate-400">No batches in stock</div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-400 uppercase">
                    <th className="text-left py-1">Batch</th><th className="text-left">Expiry</th><th className="text-right">Qty</th>
                    <th className="text-right">Purchase Price</th><th className="text-left pl-4">Supplier</th>{canWrite && <th />}
                  </tr>
                </thead>
                <tbody>
                  {m.batches.map((b) => (
                    <tr key={b.id} className="border-t border-blue-100/50">
                      <td className="py-1.5 font-medium text-slate-600">{b.batch_no}</td>
                      <td className="text-slate-600">{fmtDate(b.expiry_date)}</td>
                      <td className="text-right text-slate-700 font-semibold">{b.quantity}</td>
                      <td className="text-right text-slate-500">{money(b.purchase_price)}</td>
                      <td className="pl-4 text-slate-500">{b.supplier_name || '—'}</td>
                      {canWrite && (
                        <td className="text-right">
                          <button className="btn-ghost !py-0.5 !px-2 text-xs" onClick={(e) => { e.stopPropagation(); onAdjust({ ...b, medicine_name: m.name }); }}>
                            <SlidersHorizontal size={13} /> Adjust
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function StockInModal({ open, onClose, toast, onSaved }) {
  const emptyNewMed = { generic_name: '', manufacturer: '', category: '', trade_price: '', sale_price: '', mrp: '' };
  const [form, setForm] = useState({ medicine_id: '', batch_no: '', expiry_date: '', quantity: '', purchase_price: '', supplier_id: '' });
  const [medQuery, setMedQuery] = useState('');
  const [medResults, setMedResults] = useState([]);
  const [medicine, setMedicine] = useState(null);
  const [creating, setCreating] = useState(null); // null | { name, ...newMed }  → inline "create new medicine"
  const [suppliers, setSuppliers] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ medicine_id: '', batch_no: '', expiry_date: '', quantity: '', purchase_price: '', supplier_id: '' });
      setMedicine(null); setMedQuery(''); setCreating(null);
      call(api.get('/suppliers', { params: { pageSize: 100 } })).then((d) => setSuppliers(d.rows)).catch(() => {});
    }
  }, [open]);

  useEffect(() => {
    if (!medQuery.trim()) { setMedResults([]); return; }
    const t = setTimeout(() => {
      call(api.get('/medicines', { params: { q: medQuery, pageSize: 8 } })).then((d) => setMedResults(d.rows)).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [medQuery]);

  const startCreate = () => setCreating({ name: medQuery.trim(), ...emptyNewMed });

  const createAndSelect = async () => {
    if (!creating.name.trim()) { toast.error('Enter a medicine name'); return; }
    setBusy(true);
    try {
      const created = await call(api.post('/medicines', {
        name: creating.name.trim(),
        generic_name: creating.generic_name || null,
        manufacturer: creating.manufacturer || null,
        category: creating.category || null,
        trade_price: Number(creating.trade_price) || 0,
        sale_price: Number(creating.sale_price) || 0,
        mrp: Number(creating.mrp) || 0
      }));
      toast.success(`"${created.name}" added to the catalogue`);
      setMedicine(created); setCreating(null); setMedQuery(''); setMedResults([]);
    } catch (err) {
      toast.error(err.message);
    } finally { setBusy(false); }
  };

  const save = async () => {
    setBusy(true);
    try {
      await call(api.post('/stock/in', { ...form, medicine_id: medicine?.id }));
      toast.success('Stock added');
      onSaved(); onClose();
    } catch (err) {
      toast.error(err.message);
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Add Stock In" onClose={onClose}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || !medicine}>{busy ? 'Saving…' : 'Add Stock'}</button></>}>
      <div className="space-y-4">
        <div className="relative">
          <label className="label">Medicine *</label>
          {medicine ? (
            <div className="flex items-center justify-between bg-blue-50 rounded-lg px-3 py-2">
              <span className="text-sm font-medium text-slate-700">{medicine.name}</span>
              <button className="text-xs text-red-500" onClick={() => setMedicine(null)}>change</button>
            </div>
          ) : creating ? (
            /* Inline "create new medicine" — for products not yet in the catalogue */
            <div className="border border-primary/30 bg-blue-50/40 rounded-lg p-3 space-y-3">
              <div className="text-xs font-semibold text-primary">New medicine — add it to the catalogue</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2"><label className="label">Name *</label>
                  <input className="input" value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} autoFocus /></div>
                <div><label className="label">Generic</label>
                  <input className="input" value={creating.generic_name} onChange={(e) => setCreating({ ...creating, generic_name: e.target.value })} /></div>
                <div><label className="label">Manufacturer</label>
                  <input className="input" value={creating.manufacturer} onChange={(e) => setCreating({ ...creating, manufacturer: e.target.value })} /></div>
                <div><label className="label">Trade price (T.P.)</label>
                  <input className="input" type="number" min="0" step="0.01" value={creating.trade_price} onChange={(e) => setCreating({ ...creating, trade_price: e.target.value })} /></div>
                <div><label className="label">Sale price</label>
                  <input className="input" type="number" min="0" step="0.01" value={creating.sale_price} onChange={(e) => setCreating({ ...creating, sale_price: e.target.value })} /></div>
                <div><label className="label">MRP</label>
                  <input className="input" type="number" min="0" step="0.01" value={creating.mrp} onChange={(e) => setCreating({ ...creating, mrp: e.target.value })} /></div>
              </div>
              <div className="flex gap-2">
                <button className="btn-primary !py-1.5" onClick={createAndSelect} disabled={busy}>{busy ? 'Creating…' : 'Create & Select'}</button>
                <button className="btn-ghost !py-1.5" onClick={() => setCreating(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <>
              <input className="input" placeholder="Type to search…" value={medQuery} onChange={(e) => setMedQuery(e.target.value)} autoFocus />
              {medQuery.trim() && (
                <div className="absolute z-20 mt-1 w-full card shadow-lg max-h-56 overflow-y-auto">
                  {medResults.map((m) => (
                    <button key={m.id} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50 border-b border-slate-50 last:border-0"
                      onClick={() => { setMedicine(m); setMedQuery(''); setMedResults([]); }}>
                      {m.name} <span className="text-xs text-slate-400">({m.manufacturer})</span>
                    </button>
                  ))}
                  {medResults.length === 0 && (
                    <div className="px-3 py-2 text-sm text-slate-400">No medicine matches “{medQuery.trim()}”.</div>
                  )}
                  <button className="w-full px-3 py-2 text-left text-sm text-primary font-medium hover:bg-blue-50 border-t border-slate-100 flex items-center gap-1.5"
                    onClick={startCreate}>
                    <Plus size={14} /> Add “{medQuery.trim()}” as a new medicine
                  </button>
                </div>
              )}
              <p className="text-xs text-slate-400 mt-1">Search the catalogue and pick a medicine — or add a new one if it isn’t listed yet.</p>
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><label className="label">Batch no *</label>
            <input className="input" value={form.batch_no} onChange={(e) => setForm({ ...form, batch_no: e.target.value })} /></div>
          <div><label className="label">Expiry date *</label>
            <input className="input" type="date" min={today()} value={form.expiry_date} onChange={(e) => setForm({ ...form, expiry_date: e.target.value })} /></div>
          <div><label className="label">Quantity *</label>
            <input className="input" type="number" min="1" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></div>
          <div><label className="label">Purchase price / unit</label>
            <input className="input" type="number" min="0" step="0.01" value={form.purchase_price} onChange={(e) => setForm({ ...form, purchase_price: e.target.value })} /></div>
          <div className="col-span-2"><label className="label">Supplier</label>
            <select className="input" value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}>
              <option value="">— none —</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></div>
        </div>
      </div>
    </Modal>
  );
}

function AdjustModal({ batch, onClose, toast, onSaved }) {
  const [newQty, setNewQty] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (batch) { setNewQty(String(batch.quantity)); setReason(''); }
  }, [batch]);

  const save = async () => {
    setBusy(true);
    try {
      await call(api.post('/stock/adjust', { stock_id: batch.id, new_quantity: newQty, reason }));
      toast.success('Stock adjusted');
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={!!batch} title={`Adjust — ${batch?.medicine_name} (batch ${batch?.batch_no})`} onClose={onClose} size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || !reason.trim()}>{busy ? 'Saving…' : 'Apply Adjustment'}</button></>}>
      <div className="space-y-4">
        <div className="text-sm text-slate-500">Current quantity: <b className="text-slate-700">{batch?.quantity}</b></div>
        <div><label className="label">New quantity *</label>
          <input className="input" type="number" min="0" value={newQty} onChange={(e) => setNewQty(e.target.value)} autoFocus /></div>
        <div><label className="label">Reason * (logged)</label>
          <textarea className="input" rows={2} placeholder="e.g. damaged units, count correction…" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      </div>
    </Modal>
  );
}

function LowStock({ toast }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    call(api.get('/stock/low')).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Table loading={loading} rows={rows} emptyText="Nothing is below its threshold 🎉"
      columns={[
        { key: 'name', label: 'Medicine', sortable: true, render: (r) => (
          <div><div className="font-medium text-slate-700">{r.name}</div><div className="text-xs text-slate-400">{r.generic_name} · {r.manufacturer}</div></div>
        ) },
        { key: 'stock_qty', label: 'In Stock', sortable: true, className: 'text-center', render: (r) => <span className="font-bold text-red-500">{r.stock_qty}</span> },
        { key: 'threshold', label: 'Threshold', className: 'text-center' }
      ]} />
  );
}

function ExpiryReport({ toast, canWrite }) {
  const plus3m = () => { const d = new Date(); d.setMonth(d.getMonth() + 3); return d.toISOString().slice(0, 10); };
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(plus3m());
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState({}); // stock_id -> true
  const [returning, setReturning] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setSelected({});
    call(api.get('/stock/expiry', { params: { from, to } })).then(setRows).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const selectedRows = rows.filter((r) => selected[r.id]);

  return (
    <div className="space-y-4">
      <div className="flex gap-3 items-end flex-wrap">
        <div><label className="label">From</label><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label">To</label><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        {canWrite && selectedRows.length > 0 && (
          <button className="btn-primary" onClick={() => setReturning(true)}>
            <Truck size={15} /> Return {selectedRows.length} batch{selectedRows.length > 1 ? 'es' : ''} to Supplier
          </button>
        )}
      </div>
      <SupplierReturnModal open={returning} batches={selectedRows} onClose={() => setReturning(false)} toast={toast} onSaved={load} />
      <Table loading={loading} rows={rows} emptyText="No batches expiring in this range"
        columns={[
          ...(canWrite ? [{ key: '_sel', label: '', className: 'w-8', render: (r) => (
            <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={!!selected[r.id]}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setSelected((s) => ({ ...s, [r.id]: e.target.checked }))} />
          ) }] : []),
          { key: 'medicine_name', label: 'Medicine', sortable: true, render: (r) => (
            <div><div className="font-medium text-slate-700">{r.medicine_name}</div><div className="text-xs text-slate-400">{r.manufacturer}</div></div>
          ) },
          { key: 'batch_no', label: 'Batch' },
          { key: 'expiry_date', label: 'Expiry', sortable: true, render: (r) => {
            const days = Math.ceil((new Date(r.expiry_date) - new Date()) / 86400000);
            return <span className={days <= 30 ? 'text-red-500 font-semibold' : days <= 90 ? 'text-amber-600' : 'text-slate-600'}>{fmtDate(r.expiry_date)} <span className="text-xs">({days}d)</span></span>;
          } },
          { key: 'quantity', label: 'Qty', className: 'text-center', sortable: true },
          { key: 'purchase_price', label: 'Value at cost', className: 'text-right', render: (r) => money(r.quantity * r.purchase_price) },
          { key: 'supplier_name', label: 'Supplier', render: (r) => r.supplier_name || '—' }
        ]} />
    </div>
  );
}

function SupplierReturnModal({ open, batches, onClose, toast, onSaved }) {
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [qtys, setQtys] = useState({});
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      call(api.get('/suppliers', { params: { pageSize: 100 } })).then((d) => setSuppliers(d.rows)).catch(() => {});
      const q = {};
      batches.forEach((b) => { q[b.id] = b.quantity; }); // default: return the whole batch
      setQtys(q);
      setNotes('Near expiry');
      // Pre-select the supplier these batches came from, when they agree
      const supplierIds = [...new Set(batches.map((b) => b.supplier_id).filter(Boolean))];
      setSupplierId(supplierIds.length === 1 ? String(supplierIds[0]) : '');
    }
  }, [open, batches]);

  const totalValue = batches.reduce((a, b) => a + (Number(qtys[b.id]) || 0) * b.purchase_price, 0);

  const submit = async () => {
    setBusy(true);
    try {
      const items = batches
        .map((b) => ({ stock_id: b.id, quantity: Math.min(Number(qtys[b.id]) || 0, b.quantity) }))
        .filter((i) => i.quantity > 0);
      const created = await call(api.post('/stock/supplier-returns', { supplier_id: supplierId, items, notes }));
      toast.success(`${created.sr_no} created — stock deducted, value ${money(created.total_value)}`);
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Return batches to supplier" onClose={onClose} size="lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={submit} disabled={busy || !supplierId || totalValue <= 0}>
          {busy ? 'Saving…' : `Create Return — ${money(totalValue)}`}</button></>}>
      <div className="space-y-4 text-sm">
        <div className="grid grid-cols-2 gap-4">
          <div><label className="label">Supplier *</label>
            <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Select supplier…</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></div>
          <div><label className="label">Notes</label>
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <table className="w-full">
          <thead><tr className="text-xs text-slate-400 uppercase border-b">
            <th className="text-left py-1">Medicine</th><th className="text-left">Batch</th><th className="text-left">Expiry</th>
            <th className="text-center">In Stock</th><th className="w-24 text-center">Return Qty</th><th className="text-right">Value</th>
          </tr></thead>
          <tbody>
            {batches.map((b) => (
              <tr key={b.id} className="border-b border-slate-50">
                <td className="py-2 text-slate-700">{b.medicine_name}</td>
                <td>{b.batch_no}</td>
                <td>{fmtDate(b.expiry_date)}</td>
                <td className="text-center">{b.quantity}</td>
                <td><input type="number" min="0" max={b.quantity} className="input !py-1 text-center" value={qtys[b.id] ?? ''}
                  onChange={(e) => setQtys({ ...qtys, [b.id]: Math.max(0, Math.min(b.quantity, parseInt(e.target.value, 10) || 0)) })} /></td>
                <td className="text-right">{money((Number(qtys[b.id]) || 0) * b.purchase_price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function SupplierReturns({ toast }) {
  const [data, setData] = useState({ rows: [], total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    call(api.get('/stock/supplier-returns', { params: { page } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage}
      emptyText="No supplier returns yet — select batches in the Expiry Report tab"
      columns={[
        { key: 'sr_no', label: 'Return #', render: (r) => <span className="font-medium text-primary">{r.sr_no}</span> },
        { key: 'created_at', label: 'Date', render: (r) => fmtDateTime(r.created_at) },
        { key: 'supplier_name', label: 'Supplier' },
        { key: 'items', label: 'Batches', render: (r) => (
          <div className="text-xs text-slate-500">
            {r.items.map((i) => `${i.medicine_name} (${i.batch_no}) × ${i.quantity}`).join('; ')}
          </div>
        ) },
        { key: 'total_value', label: 'Value', className: 'text-right', render: (r) => <b>{money(r.total_value)}</b> },
        { key: 'notes', label: 'Notes', render: (r) => r.notes || '—' },
        { key: 'created_by', label: 'By' }
      ]} />
  );
}

function Adjustments({ toast }) {
  const [data, setData] = useState({ rows: [], total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    call(api.get('/stock/adjustments', { params: { page } })).then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage} emptyText="No adjustments recorded"
      columns={[
        { key: 'created_at', label: 'Date', render: (r) => fmtDate(r.created_at) },
        { key: 'medicine_name', label: 'Medicine' },
        { key: 'batch_no', label: 'Batch' },
        { key: 'old_quantity', label: 'Old Qty', className: 'text-center' },
        { key: 'new_quantity', label: 'New Qty', className: 'text-center', render: (r) => (
          <span className={r.new_quantity < r.old_quantity ? 'text-red-500 font-semibold' : 'text-green-600 font-semibold'}>{r.new_quantity}</span>
        ) },
        { key: 'reason', label: 'Reason' },
        { key: 'adjusted_by', label: 'By' }
      ]} />
  );
}
