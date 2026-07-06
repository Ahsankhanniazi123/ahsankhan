import { useState, useEffect, useCallback } from 'react';
import { Search, Plus, Minus, Printer, Pencil } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import { useAuth } from '../hooks/useAuth';
import Modal from '../components/ui/Modal';
import { money, fmtDateTime } from '../utils/format';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'credit', label: 'In Credit' },
  { id: 'debit', label: 'In Debit' },
  { id: 'zero', label: 'Zero' }
];

function BalancePill({ balance }) {
  if (balance > 0) return <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-green-100 text-green-700">{money(balance)} CR</span>;
  if (balance < 0) return <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-700">{money(Math.abs(balance))} DR</span>;
  return <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">0</span>;
}

export default function ClientLedger() {
  const toast = useToast();
  const canWrite = useCanWrite('client_ledger');
  const { user } = useAuth();
  const [tab, setTab] = useState(0); // 0 ledger, 1 all balances
  const [customers, setCustomers] = useState([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('name');
  const [selected, setSelected] = useState(null);
  const [statement, setStatement] = useState(null);
  const [range, setRange] = useState({ from: '', to: '' });
  const [addCredit, setAddCredit] = useState(false);
  const [addDebit, setAddDebit] = useState(false);
  const [editLimit, setEditLimit] = useState(false);
  const [balances, setBalances] = useState([]);

  const loadCustomers = useCallback(() => {
    call(api.get('/ledger/customers', { params: { q, filter, sort } }))
      .then(setCustomers).catch((e) => toast.error(e.message));
  }, [q, filter, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadCustomers(); }, [loadCustomers]);

  const loadStatement = useCallback((customerId) => {
    call(api.get(`/ledger/${customerId}/statement`, { params: range }))
      .then(setStatement).catch((e) => toast.error(e.message));
  }, [range]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selected) loadStatement(selected.id);
  }, [selected, loadStatement]);

  useEffect(() => {
    if (tab === 1) call(api.get('/ledger/balances')).then(setBalances).catch((e) => toast.error(e.message));
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshAll = () => {
    loadCustomers();
    if (selected) loadStatement(selected.id);
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {['Client Ledger', 'All Balances'].map((t, i) => (
          <button key={t} onClick={() => setTab(i)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${tab === i ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>{t}</button>
        ))}
      </div>

      {tab === 1 ? (
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr><th className="th">Customer</th><th className="th">Phone</th><th className="th text-right">Balance</th><th className="th text-right">Credit Limit</th></tr>
            </thead>
            <tbody>
              {balances.length === 0 && <tr><td colSpan={4} className="td text-center py-10 text-slate-400">No customer has a non-zero balance</td></tr>}
              {balances.map((c, i) => (
                <tr key={c.id} className={`border-b border-slate-100 cursor-pointer hover:bg-blue-50/40 ${i % 2 ? 'bg-slate-50/60' : ''}`}
                  onClick={() => { setTab(0); setSelected(c); }}>
                  <td className="td font-medium text-slate-700">{c.name}</td>
                  <td className="td">{c.phone}</td>
                  <td className="td text-right"><BalancePill balance={c.balance} /></td>
                  <td className="td text-right">{money(c.credit_limit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {/* Left: customer list */}
          <div className="card overflow-hidden">
            <div className="p-3 space-y-2 border-b border-slate-100">
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input className="input !pl-8" placeholder="Search customers…" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <div className="flex gap-1 flex-wrap">
                {FILTERS.map((f) => (
                  <button key={f.id} onClick={() => setFilter(f.id)}
                    className={`text-xs px-2.5 py-1 rounded-full ${filter === f.id ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>{f.label}</button>
                ))}
                <select className="text-xs border border-slate-200 rounded-full px-2 py-1 text-slate-500 ml-auto" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="name">By name</option>
                  <option value="balance">By balance</option>
                </select>
              </div>
            </div>
            <div className="max-h-[60vh] overflow-y-auto">
              {customers.length === 0 && <div className="p-6 text-center text-sm text-slate-400">No customers match</div>}
              {customers.map((c) => (
                <button key={c.id} onClick={() => setSelected(c)}
                  className={`w-full flex items-center justify-between px-4 py-3 text-left border-b border-slate-50 last:border-0 ${selected?.id === c.id ? 'bg-blue-50' : 'hover:bg-slate-50'}`}>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-700 truncate">{c.name}</div>
                    <div className="text-xs text-slate-400">{c.phone}</div>
                  </div>
                  <BalancePill balance={c.balance} />
                </button>
              ))}
            </div>
          </div>

          {/* Right: ledger panel */}
          <div className="lg:col-span-2 space-y-4">
            {!statement ? (
              <div className="card p-12 text-center text-slate-400">Select a customer to view their ledger</div>
            ) : (
              <>
                <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-lg font-bold text-slate-800">{statement.customer.name}</div>
                    <div className={`text-2xl font-bold mt-1 ${statement.customer.balance > 0 ? 'text-green-600' : statement.customer.balance < 0 ? 'text-red-500' : 'text-slate-400'}`}>
                      {money(Math.abs(statement.customer.balance))} {statement.customer.balance > 0 ? 'CR' : statement.customer.balance < 0 ? 'DR' : ''}
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      Credit limit: {money(statement.customer.credit_limit)}
                      {user.role === 'admin' && (
                        <button className="text-primary ml-1 inline-flex items-center gap-0.5" onClick={() => setEditLimit(true)}><Pencil size={11} /> edit</button>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {canWrite && <button className="btn-primary" onClick={() => setAddCredit(true)}><Plus size={15} /> Add Credit</button>}
                    {canWrite && <button className="btn-secondary" onClick={() => setAddDebit(true)}><Minus size={15} /> Manual Debit</button>}
                    <button className="btn-secondary" onClick={() => window.print()}><Printer size={15} /> Print Statement</button>
                  </div>
                </div>

                <div className="card p-4 print-area">
                  <div className="hidden print:block mb-3">
                    <h2 className="text-lg font-bold">Ledger Statement — {statement.customer.name}</h2>
                    <p className="text-sm">Balance: {money(statement.customer.balance)}</p>
                  </div>
                  <div className="flex flex-wrap gap-3 items-end mb-3 no-print">
                    <div><label className="label">From</label><input type="date" className="input" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></div>
                    <div><label className="label">To</label><input type="date" className="input" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div>
                    <div className="ml-auto flex gap-4 text-sm">
                      <span className="text-green-600">Credits: <b>{money(statement.totals.credits)}</b></span>
                      <span className="text-red-500">Debits: <b>{money(statement.totals.debits)}</b></span>
                      <span className="text-slate-600">Net: <b>{money(statement.totals.net)}</b></span>
                    </div>
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-slate-400 uppercase border-b">
                        <th className="text-left py-2">Date</th><th className="text-left">Type</th><th className="text-left">Description</th>
                        <th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {statement.rows.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-slate-400">No transactions in this range</td></tr>}
                      {statement.rows.map((t) => (
                        <tr key={t.id} className="border-b border-slate-50">
                          <td className="py-2">{fmtDateTime(t.created_at)}</td>
                          <td className="capitalize">{t.type}</td>
                          <td className="text-slate-600">{t.description}{t.reference_no ? ` (ref ${t.reference_no})` : ''}</td>
                          <td className="text-right text-red-500">{t.type === 'debit' ? money(t.amount) : ''}</td>
                          <td className="text-right text-green-600">{t.type === 'credit' ? money(t.amount) : ''}</td>
                          <td className="text-right font-medium">{money(t.balance_after)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <CreditDebitModal open={addCredit} type="credit" customer={statement?.customer} onClose={() => setAddCredit(false)} toast={toast} onSaved={refreshAll} />
      <CreditDebitModal open={addDebit} type="debit" customer={statement?.customer} onClose={() => setAddDebit(false)} toast={toast} onSaved={refreshAll} />
      <CreditLimitModal open={editLimit} customer={statement?.customer} onClose={() => setEditLimit(false)} toast={toast} onSaved={refreshAll} />
    </div>
  );
}

function CreditDebitModal({ open, type, customer, onClose, toast, onSaved }) {
  const [form, setForm] = useState({ amount: '', payment_method: 'cash', reference_no: '', note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setForm({ amount: '', payment_method: 'cash', reference_no: '', note: '' }); }, [open]);
  if (!customer) return null;

  const amount = Number(form.amount) || 0;
  const preview = type === 'credit' ? customer.balance + amount : customer.balance - amount;

  const save = async () => {
    setBusy(true);
    try {
      await call(api.post(`/ledger/${customer.id}/${type}`, form));
      toast.success(type === 'credit' ? 'Credit added' : 'Debit recorded');
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title={`${type === 'credit' ? '+ Add Credit' : '− Manual Debit'} — ${customer.name}`} onClose={onClose} size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className={type === 'credit' ? 'btn-primary' : 'btn-danger'} onClick={save} disabled={busy || amount <= 0}>
          {busy ? 'Saving…' : type === 'credit' ? 'Add Credit' : 'Record Debit'}</button></>}>
      <div className="space-y-4">
        <div><label className="label">Amount *</label>
          <input className="input" type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} autoFocus /></div>
        {type === 'credit' && (
          <>
            <div><label className="label">Payment method</label>
              <select className="input" value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })}>
                <option value="cash">Cash</option><option value="bank">Bank</option><option value="cheque">Cheque</option>
              </select></div>
            <div><label className="label">Reference no</label>
              <input className="input" value={form.reference_no} onChange={(e) => setForm({ ...form, reference_no: e.target.value })} /></div>
          </>
        )}
        <div><label className="label">Note</label>
          <input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></div>
        {amount > 0 && (
          <div className={`text-sm rounded-lg px-3 py-2 ${preview >= 0 ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-600'}`}>
            New balance: <b>{money(Math.abs(preview))} {preview > 0 ? 'CR' : preview < 0 ? 'DR' : ''}</b>
          </div>
        )}
      </div>
    </Modal>
  );
}

function CreditLimitModal({ open, customer, onClose, toast, onSaved }) {
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open && customer) setLimit(String(customer.credit_limit || 0)); }, [open, customer]);
  if (!customer) return null;
  const save = async () => {
    setBusy(true);
    try {
      await call(api.put(`/ledger/${customer.id}/credit-limit`, { credit_limit: limit }));
      toast.success('Credit limit updated');
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} title={`Credit limit — ${customer.name}`} onClose={onClose} size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save Limit'}</button></>}>
      <div><label className="label">Credit limit (how far into DR this customer may go)</label>
        <input className="input" type="number" min="0" value={limit} onChange={(e) => setLimit(e.target.value)} autoFocus /></div>
    </Modal>
  );
}
