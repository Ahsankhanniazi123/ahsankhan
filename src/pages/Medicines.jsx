import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, Search, Upload } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import ImportWizard from '../components/ImportWizard';
import { money } from '../utils/format';

const IMPORT_FIELDS = [
  { key: 'name', label: 'Medicine name', required: true },
  { key: 'generic_name', label: 'Generic name' },
  { key: 'brand', label: 'Brand' },
  { key: 'manufacturer', label: 'Manufacturer' },
  { key: 'category', label: 'Category' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'pack_size', label: 'Pack size' },
  { key: 'unit', label: 'Unit' },
  { key: 'trade_price', label: 'Trade price (T.P.)' },
  { key: 'sale_price', label: 'Sale price' },
  { key: 'mrp', label: 'MRP' },
  { key: 'low_stock_threshold', label: 'Low stock threshold' }
];

const EMPTY = {
  name: '', generic_name: '', brand: '', manufacturer: '', category: '', barcode: '',
  pack_size: '', unit: '', trade_price: '', sale_price: '', mrp: '', requires_prescription: false,
  low_stock_threshold: ''
};

export default function Medicines() {
  const toast = useToast();
  const canWrite = useCanWrite('medicines');
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // null | {form, id?}
  const [deleting, setDeleting] = useState(null);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/medicines', { params: { q, category, page } }))
      .then((d) => { setRows(d.rows); setTotal(d.total); })
      .catch((e) => toast.error(e.message))
      .finally(() => setLoading(false));
  }, [q, category, page]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    call(api.get('/medicines/categories')).then(setCategories).catch(() => {});
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      const f = editing.form;
      if (editing.id) {
        await call(api.put(`/medicines/${editing.id}`, f));
        toast.success('Medicine updated');
      } else {
        await call(api.post('/medicines', f));
        toast.success('Medicine added');
      }
      setEditing(null);
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async () => {
    try {
      await call(api.delete(`/medicines/${deleting.id}`));
      toast.success('Medicine deleted');
      setDeleting(null);
      load();
    } catch (err) {
      toast.error(err.message);
      setDeleting(null);
    }
  };

  const setF = (k, v) => setEditing((e) => ({ ...e, form: { ...e.form, [k]: v } }));

  const columns = [
    { key: 'name', label: 'Medicine', sortable: true, render: (r) => (
      <div>
        <div className="font-medium text-slate-700">{r.name}</div>
        <div className="text-xs text-slate-400">{r.generic_name}{r.brand ? ` · ${r.brand}` : ''}</div>
      </div>
    ) },
    { key: 'manufacturer', label: 'Manufacturer', sortable: true },
    { key: 'category', label: 'Category', sortable: true },
    { key: 'trade_price', label: 'T.P.', sortable: true, className: 'text-right', render: (r) => money(r.trade_price) },
    { key: 'sale_price', label: 'Sale Price', sortable: true, className: 'text-right', render: (r) => money(r.sale_price) },
    { key: 'mrp', label: 'MRP', sortable: true, className: 'text-right', render: (r) => money(r.mrp) },
    { key: 'stock_qty', label: 'Stock', sortable: true, className: 'text-center', render: (r) => (
      <span className={`font-semibold ${r.stock_qty <= 0 ? 'text-red-500' : r.stock_qty < 10 ? 'text-amber-600' : 'text-green-600'}`}>{r.stock_qty}</span>
    ) },
    { key: 'requires_prescription', label: 'Rx', className: 'text-center', render: (r) =>
      r.requires_prescription ? <span className="text-xs font-bold text-red-500">Rx</span> : <span className="text-slate-300">—</span> },
    ...(canWrite ? [{ key: '_actions', label: '', render: (r) => (
      <div className="flex gap-1 justify-end">
        <button className="btn-ghost !p-1.5" onClick={() => setEditing({ id: r.id, form: { ...EMPTY, ...r, requires_prescription: !!r.requires_prescription, low_stock_threshold: r.low_stock_threshold ?? '' } })}><Pencil size={15} /></button>
        <button className="btn-ghost !p-1.5 hover:text-red-500" onClick={() => setDeleting(r)}><Trash2 size={15} /></button>
      </div>
    ) }] : [])
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input !pl-9" placeholder="Search name, generic, brand or barcode…"
            value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        </div>
        <select className="input !w-48" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        {canWrite && (
          <>
            <button className="btn-secondary" onClick={() => setImporting(true)}>
              <Upload size={16} /> Import
            </button>
            <button className="btn-primary" onClick={() => setEditing({ form: { ...EMPTY } })}>
              <Plus size={16} /> Add Medicine
            </button>
          </>
        )}
      </div>

      <ImportWizard open={importing} onClose={() => setImporting(false)}
        title="Import Medicines from Excel / CSV"
        fields={IMPORT_FIELDS}
        hint="Bring your whole catalogue in at once. Rows whose name or barcode already exists are skipped, so re-importing is safe."
        onImport={async (rows) => {
          const res = await call(api.post('/medicines/import', { rows }));
          load();
          return res;
        }} />

      <Table columns={columns} rows={rows} loading={loading} total={total} page={page} onPage={setPage} />

      <Modal open={!!editing} title={editing?.id ? 'Edit Medicine' : 'Add Medicine'} onClose={() => setEditing(null)} size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save Medicine'}</button>
          </>
        }>
        {editing && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="label">Medicine name *</label>
              <input className="input" value={editing.form.name} onChange={(e) => setF('name', e.target.value)} autoFocus />
            </div>
            <div>
              <label className="label">Generic name</label>
              <input className="input" value={editing.form.generic_name || ''} onChange={(e) => setF('generic_name', e.target.value)} />
            </div>
            <div>
              <label className="label">Brand</label>
              <input className="input" value={editing.form.brand || ''} onChange={(e) => setF('brand', e.target.value)} />
            </div>
            <div>
              <label className="label">Manufacturer</label>
              <input className="input" value={editing.form.manufacturer || ''} onChange={(e) => setF('manufacturer', e.target.value)} />
            </div>
            <div>
              <label className="label">Category</label>
              <input className="input" list="med-categories" value={editing.form.category || ''} onChange={(e) => setF('category', e.target.value)} />
              <datalist id="med-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <div>
              <label className="label">Barcode</label>
              <input className="input" value={editing.form.barcode || ''} onChange={(e) => setF('barcode', e.target.value)} />
            </div>
            <div>
              <label className="label">Pack size</label>
              <input className="input" placeholder="e.g. 200 tablets" value={editing.form.pack_size || ''} onChange={(e) => setF('pack_size', e.target.value)} />
            </div>
            <div>
              <label className="label">Unit</label>
              <input className="input" placeholder="tablet / bottle / inhaler" value={editing.form.unit || ''} onChange={(e) => setF('unit', e.target.value)} />
            </div>
            <div>
              <label className="label">Trade price (T.P.)</label>
              <input className="input" type="number" min="0" step="0.01" value={editing.form.trade_price} onChange={(e) => setF('trade_price', e.target.value)} />
            </div>
            <div>
              <label className="label">Sale price</label>
              <input className="input" type="number" min="0" step="0.01" value={editing.form.sale_price} onChange={(e) => setF('sale_price', e.target.value)} />
            </div>
            <div>
              <label className="label">MRP</label>
              <input className="input" type="number" min="0" step="0.01" value={editing.form.mrp} onChange={(e) => setF('mrp', e.target.value)} />
            </div>
            <div>
              <label className="label">Low stock threshold</label>
              <input className="input" type="number" min="0" placeholder="Default from settings" value={editing.form.low_stock_threshold} onChange={(e) => setF('low_stock_threshold', e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-600 md:col-span-2 mt-5">
              <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={!!editing.form.requires_prescription} onChange={(e) => setF('requires_prescription', e.target.checked)} />
              Requires prescription (Rx)
            </label>
          </div>
        )}
      </Modal>

      <ConfirmDialog open={!!deleting} title="Delete medicine"
        message={`Delete "${deleting?.name}"? This is only possible when it has no stock or sales history.`}
        confirmText="Delete" onConfirm={doDelete} onCancel={() => setDeleting(null)} />
    </div>
  );
}
