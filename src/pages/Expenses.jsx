import { useState, useEffect, useCallback } from 'react';
import { Plus, Trash2, Search, Wallet, CalendarDays, CalendarRange, Hash, Paperclip } from 'lucide-react';
import { api, call, getApiBase, getToken } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import StatCard from '../components/ui/StatCard';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { money, fmtDate, today } from '../utils/format';

export default function Expenses() {
  const toast = useToast();
  const canWrite = useCanWrite('expenses');
  const [stats, setStats] = useState(null);
  const [categories, setCategories] = useState([]);
  const [data, setData] = useState({ rows: [], total: 0, sum: 0, byCategory: [] });
  const [filters, setFilters] = useState({ from: '', to: '', category_id: '', q: '' });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(null);

  const loadStats = useCallback(() => {
    call(api.get('/expenses/stats')).then(setStats).catch(() => {});
    call(api.get('/expenses/categories')).then(setCategories).catch(() => {});
  }, []);
  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/expenses', { params: { ...filters, page } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [filters, page]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadStats(); }, [loadStats]);
  useEffect(() => { load(); }, [load]);

  const doDelete = async () => {
    try {
      await call(api.delete(`/expenses/${deleting.id}`));
      toast.success('Expense deleted');
      setDeleting(null); load(); loadStats();
    } catch (err) { toast.error(err.message); setDeleting(null); }
  };

  const maxCat = Math.max(...data.byCategory.map((c) => c.total), 1);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={CalendarDays} color="blue" label="Today" value={money(stats?.today)} />
        <StatCard icon={CalendarRange} color="purple" label="Last 7 Days" value={money(stats?.week)} />
        <StatCard icon={Wallet} color="red" label="This Month" value={money(stats?.month)} />
        <StatCard icon={Hash} color="slate" label="Entries This Month" value={stats?.month_count ?? '—'} />
      </div>

      <div className="flex flex-wrap gap-3 items-end">
        <div><label className="label">From</label><input type="date" className="input" value={filters.from} onChange={(e) => { setFilters({ ...filters, from: e.target.value }); setPage(1); }} /></div>
        <div><label className="label">To</label><input type="date" className="input" value={filters.to} onChange={(e) => { setFilters({ ...filters, to: e.target.value }); setPage(1); }} /></div>
        <div><label className="label">Category</label>
          <select className="input !w-48" value={filters.category_id} onChange={(e) => { setFilters({ ...filters, category_id: e.target.value }); setPage(1); }}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <div className="relative flex-1 min-w-[180px]">
          <Search size={16} className="absolute left-3 top-[calc(50%+2px)] -translate-y-1/2 text-slate-400" />
          <label className="label">Search</label>
          <input className="input !pl-9" placeholder="Title, paid to, notes…" value={filters.q} onChange={(e) => { setFilters({ ...filters, q: e.target.value }); setPage(1); }} />
        </div>
        {canWrite && <button className="btn-primary" onClick={() => setAdding(true)}><Plus size={16} /> Add Expense</button>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="lg:col-span-2">
          <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage} emptyText="No expenses recorded"
            columns={[
              { key: 'expense_date', label: 'Date', sortable: true, render: (r) => fmtDate(r.expense_date) },
              { key: 'title', label: 'Expense', render: (r) => (
                <div>
                  <div className="font-medium text-slate-700 flex items-center gap-1">
                    {r.title}
                    {r.receipt_stored_name && (
                      <a className="text-primary" title={`Receipt: ${r.receipt_name}`}
                        href={`${getApiBase()}/files/${r.receipt_file_id}/raw?token=${getToken()}`} target="_blank" rel="noreferrer">
                        <Paperclip size={12} />
                      </a>
                    )}
                  </div>
                  <div className="text-xs text-slate-400">{r.paid_to ? `Paid to ${r.paid_to}` : ''}{r.worker_name ? ` · ${r.worker_name}` : ''}</div>
                </div>
              ) },
              { key: 'category_name', label: 'Category', sortable: true },
              { key: 'payment_method', label: 'Payment', render: (r) => <span className="capitalize text-slate-500">{r.payment_method}</span> },
              { key: 'amount', label: 'Amount', className: 'text-right', sortable: true, render: (r) => <b>{money(r.amount)}</b> },
              ...(canWrite ? [{ key: '_a', label: '', render: (r) => (
                <button className="btn-ghost !p-1.5 hover:text-red-500" onClick={() => setDeleting(r)}><Trash2 size={15} /></button>
              ) }] : [])
            ]} />
          <div className="text-right text-sm text-slate-500 mt-2">Filtered total: <b className="text-slate-700">{money(data.sum)}</b></div>
        </div>

        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-3">Spending by Category</h3>
          <div className="space-y-2.5">
            {data.byCategory.length === 0 && <div className="text-sm text-slate-400">No data for this filter</div>}
            {data.byCategory.map((c) => (
              <div key={c.name}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-600">{c.name}</span>
                  <span className="text-slate-400">{money(c.total)}</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-red-400 rounded-full" style={{ width: `${(c.total / maxCat) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <AddExpenseModal open={adding} onClose={() => setAdding(false)} categories={categories} toast={toast}
        onSaved={() => { load(); loadStats(); }} onCategoryAdded={loadStats} />
      <ConfirmDialog open={!!deleting} title="Delete expense" message={`Delete "${deleting?.title}" (${money(deleting?.amount)})?`}
        confirmText="Delete" onConfirm={doDelete} onCancel={() => setDeleting(null)} />
    </div>
  );
}

function AddExpenseModal({ open, onClose, categories, toast, onSaved, onCategoryAdded }) {
  const [form, setForm] = useState({});
  const [workers, setWorkers] = useState([]);
  const [receipt, setReceipt] = useState(null);
  const [newCat, setNewCat] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ expense_date: today(), title: '', category_id: '', amount: '', paid_to: '', payment_method: 'cash', reference_no: '', notes: '', worker_id: '' });
      setReceipt(null); setNewCat('');
      call(api.get('/workers')).then(setWorkers).catch(() => {});
    }
  }, [open]);

  const category = categories.find((c) => String(c.id) === String(form.category_id));
  const isSalary = category?.name === 'Staff Salaries';

  const pickWorker = (workerId) => {
    const w = workers.find((x) => String(x.id) === String(workerId));
    const monthYear = new Date().toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    setForm((f) => ({
      ...f, worker_id: workerId,
      title: w ? `${w.name} — ${monthYear} Salary` : f.title,
      paid_to: w ? w.name : f.paid_to,
      amount: w && w.monthly_salary ? String(w.monthly_salary) : f.amount
    }));
  };

  const addCategory = async () => {
    if (!newCat.trim()) return;
    try {
      const cat = await call(api.post('/expenses/categories', { name: newCat.trim() }));
      toast.success('Category added');
      setNewCat('');
      onCategoryAdded();
      setForm((f) => ({ ...f, category_id: String(cat.id) }));
    } catch (err) { toast.error(err.message); }
  };

  const save = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => { if (v !== '' && v != null) fd.append(k, v); });
      if (receipt) fd.append('receipt', receipt);
      await call(api.post('/expenses', fd));
      toast.success('Expense recorded');
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Add Expense" onClose={onClose} size="lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || !form.title || !form.category_id || !form.amount}>
          {busy ? 'Saving…' : 'Save Expense'}</button></>}>
      <div className="grid grid-cols-2 gap-4">
        <div><label className="label">Date *</label>
          <input type="date" className="input" value={form.expense_date || ''} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} /></div>
        <div><label className="label">Category *</label>
          <select className="input" value={form.category_id || ''} onChange={(e) => setForm({ ...form, category_id: e.target.value, worker_id: '' })}>
            <option value="">Select category…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <div className="flex gap-1 mt-1">
            <input className="input !py-1 text-xs" placeholder="New category…" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
            <button className="btn-secondary !py-1 !px-2 text-xs" onClick={addCategory}>Add</button>
          </div>
        </div>
        {isSalary && (
          <div className="col-span-2">
            <label className="label">Worker (salary shortcut)</label>
            <select className="input" value={form.worker_id || ''} onChange={(e) => pickWorker(e.target.value)}>
              <option value="">Select worker…</option>
              {workers.map((w) => <option key={w.id} value={w.id}>{w.name} — {w.designation || 'Staff'}</option>)}
            </select>
          </div>
        )}
        <div className="col-span-2"><label className="label">Title *</label>
          <input className="input" value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
        <div><label className="label">Amount *</label>
          <input className="input" type="number" min="0" step="0.01" value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
        <div><label className="label">Paid to</label>
          <input className="input" value={form.paid_to || ''} onChange={(e) => setForm({ ...form, paid_to: e.target.value })} /></div>
        <div><label className="label">Payment</label>
          <select className="input" value={form.payment_method || 'cash'} onChange={(e) => setForm({ ...form, payment_method: e.target.value })}>
            <option value="cash">Cash</option><option value="bank">Bank</option><option value="cheque">Cheque</option>
          </select></div>
        <div><label className="label">Reference no</label>
          <input className="input" value={form.reference_no || ''} onChange={(e) => setForm({ ...form, reference_no: e.target.value })} /></div>
        <div className="col-span-2"><label className="label">Notes</label>
          <textarea className="input" rows={2} value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
        <div className="col-span-2"><label className="label">Attach receipt (PDF or image)</label>
          <input type="file" className="input" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setReceipt(e.target.files?.[0] || null)} /></div>
      </div>
    </Modal>
  );
}
