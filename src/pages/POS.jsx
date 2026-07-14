import { useState, useEffect, useRef, useCallback } from 'react';
import { Search, X, Printer, Banknote, CreditCard, Clock, BookOpen, UserRound, PauseCircle, PlayCircle, Trash2 } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import { useSettings } from '../components/layout/AppShell';
import Modal from '../components/ui/Modal';
import InvoicePrint from '../components/InvoicePrint';
import PrintMount from '../components/PrintMount';
import { printInvoice } from '../utils/printInvoice';
import { money, num, fmtDate } from '../utils/format';

const PAYMENT_METHODS = [
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'credit', label: 'Credit', icon: Clock },
  { id: 'ledger', label: 'Ledger', icon: BookOpen }
];

export default function POS() {
  const toast = useToast();
  const canWrite = useCanWrite('pos');
  const { settings } = useSettings();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [highlight, setHighlight] = useState(0);
  const [cart, setCart] = useState([]); // { medicine, quantity, discount_percent }
  const [customerQuery, setCustomerQuery] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [customer, setCustomer] = useState(null);
  const [payment, setPayment] = useState('cash');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState(false);
  const [printSale, setPrintSale] = useState(null);
  // Per-invoice tax percentages (Sales Tax / Further Tax / AWH Tax), adjustable at checkout
  const [taxes, setTaxes] = useState({ sales: '0', further: '0', awh: '0' });
  // Parked (held) sales survive app restarts via localStorage
  const [parked, setParked] = useState(() => {
    try { return JSON.parse(localStorage.getItem('medpos-parked') || '[]'); } catch { return []; }
  });
  const searchRef = useRef(null);
  const debounceRef = useRef(null);
  const taxDefaultsApplied = useRef(false);

  // Pre-fill the tax boxes from the pharmacy's configured defaults, once settings load
  useEffect(() => {
    if (!taxDefaultsApplied.current && settings && Object.keys(settings).length) {
      taxDefaultsApplied.current = true;
      setTaxes({
        sales: settings.default_sales_tax ?? '0',
        further: settings.default_further_tax ?? '0',
        awh: settings.default_awh_tax ?? '0'
      });
    }
  }, [settings]);

  const persistParked = useCallback((list) => {
    setParked(list);
    localStorage.setItem('medpos-parked', JSON.stringify(list));
  }, []);

  // Debounced live medicine search (200ms)
  useEffect(() => {
    clearTimeout(debounceRef.current);
    if (!query.trim()) { setResults([]); return; }
    debounceRef.current = setTimeout(() => {
      call(api.get('/sales/search-medicines', { params: { q: query } }))
        .then((rows) => { setResults(rows); setHighlight(0); })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  // Customer search
  useEffect(() => {
    if (!customerQuery.trim()) { setCustomerResults([]); return; }
    const t = setTimeout(() => {
      call(api.get('/sales/search-customers', { params: { q: customerQuery } }))
        .then(setCustomerResults).catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [customerQuery]);

  const addToCart = useCallback((med) => {
    if (med.stock_qty <= 0) {
      toast.error(`${med.name} is out of stock`);
      return;
    }
    // Auto-discount near-expiry batches (configured in Settings; 0% = off)
    const windowDays = Number(settings.near_expiry_days) || 0;
    const autoDisc = Number(settings.near_expiry_discount) || 0;
    let discount = 0;
    if (autoDisc > 0 && windowDays > 0 && med.fifo_expiry) {
      const daysLeft = Math.ceil((new Date(med.fifo_expiry) - new Date()) / 86400000);
      if (daysLeft >= 0 && daysLeft <= windowDays) {
        discount = autoDisc;
        toast.info(`${med.name}: batch expires in ${daysLeft}d — ${autoDisc}% near-expiry discount applied`);
      }
    }
    setCart((c) => {
      const existing = c.find((l) => l.medicine.id === med.id);
      if (existing) {
        if (existing.quantity + 1 > med.stock_qty) {
          toast.error(`Only ${med.stock_qty} in stock`);
          return c;
        }
        return c.map((l) => (l.medicine.id === med.id ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [...c, { medicine: med, quantity: 1, discount_percent: discount }];
    });
    setQuery('');
    setResults([]);
    searchRef.current?.focus();
  }, [toast, settings]);

  const updateLine = (id, patch) => {
    setCart((c) => c.map((l) => (l.medicine.id === id ? { ...l, ...patch } : l)));
  };
  const removeLine = (id) => setCart((c) => c.filter((l) => l.medicine.id !== id));
  const clearCart = useCallback(() => {
    setCart([]); setCustomer(null); setCustomerQuery(''); setRemarks(''); setPayment('cash');
    setTaxes({
      sales: settings.default_sales_tax ?? '0',
      further: settings.default_further_tax ?? '0',
      awh: settings.default_awh_tax ?? '0'
    });
  }, [settings]);

  const parkSale = useCallback(() => {
    if (cart.length === 0) { toast.error('Nothing to park — cart is empty'); return; }
    persistParked([
      ...parked,
      {
        id: Date.now(),
        time: new Date().toISOString(),
        label: customer ? customer.name : 'Walk-in',
        cart, customer, payment, remarks, taxes
      }
    ]);
    clearCart();
    toast.success('Sale parked — resume it anytime from the Parked list');
  }, [cart, customer, payment, remarks, taxes, parked, persistParked, clearCart, toast]);

  const resumeSale = (p) => {
    if (cart.length > 0) { toast.error('Finish or park the current cart first'); return; }
    setCart(p.cart);
    setCustomer(p.customer);
    setPayment(p.payment || 'cash');
    setRemarks(p.remarks || '');
    setTaxes(p.taxes || { sales: '0', further: '0', awh: '0' });
    persistParked(parked.filter((x) => x.id !== p.id));
  };

  const gross = cart.reduce((a, l) => a + l.medicine.trade_price * l.quantity, 0);
  const discount = cart.reduce((a, l) => a + (l.medicine.trade_price * l.quantity * (l.discount_percent || 0)) / 100, 0);
  const taxable = gross - discount;
  const salesTax = (taxable * (Number(taxes.sales) || 0)) / 100;
  const furtherTax = (taxable * (Number(taxes.further) || 0)) / 100;
  const awhTax = (taxable * (Number(taxes.awh) || 0)) / 100;
  const taxTotal = salesTax + furtherTax + awhTax;
  const net = taxable + taxTotal;

  const ledgerHeadroom = customer ? customer.balance + (customer.credit_limit || 0) : 0;
  const ledgerBlocked = payment === 'ledger' && (!customer || net > ledgerHeadroom);

  const checkout = useCallback(async () => {
    if (!canWrite) { toast.error('Read-only access — cannot checkout'); return; }
    if (cart.length === 0) { toast.error('Cart is empty'); return; }
    if ((payment === 'ledger' || payment === 'credit') && !customer) {
      toast.error(`Select a customer for ${payment} payment`);
      return;
    }
    if (ledgerBlocked) { toast.error('Insufficient ledger balance / credit limit'); return; }
    setBusy(true);
    try {
      const sale = await call(api.post('/sales', {
        items: cart.map((l) => ({ medicine_id: l.medicine.id, quantity: l.quantity, discount_percent: l.discount_percent || 0 })),
        customer_id: customer?.id || null,
        payment_method: payment,
        remarks,
        sales_tax_percent: Number(taxes.sales) || 0,
        further_tax_percent: Number(taxes.further) || 0,
        awh_tax_percent: Number(taxes.awh) || 0
      }));
      toast.success(`Sale ${sale.invoice_no} completed`);
      setPrintSale(sale);
      clearCart();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }, [canWrite, cart, payment, customer, remarks, taxes, ledgerBlocked, toast, clearCart]);

  // Keyboard shortcuts: F3 search, F6 park, F10 checkout, ESC clear cart
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'F3') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'F6') { e.preventDefault(); parkSale(); }
      else if (e.key === 'F10') { e.preventDefault(); checkout(); }
      else if (e.key === 'Escape' && !printSale) {
        if (results.length) { setQuery(''); setResults([]); }
        else if (cart.length) clearCart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [checkout, clearCart, parkSale, cart.length, results.length, printSale]);

  const onSearchKey = (e) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => Math.min(h + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); addToCart(results[highlight]); }
  };

  return (
    <div className="space-y-4">
      {/* Search bar */}
      <div className="relative">
        <div className="card flex items-center px-4 py-1">
          <Search size={18} className="text-slate-400 shrink-0" />
          <input
            ref={searchRef}
            className="flex-1 px-3 py-3 text-sm focus:outline-none"
            placeholder="Search medicine by name, generic or barcode…  (F3 to focus, ↑↓ + Enter to add)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            autoFocus
          />
          <span className="text-xs text-slate-400 hidden md:block">F10 = Checkout · ESC = Clear</span>
        </div>
        {results.length > 0 && (
          <div className="absolute z-30 mt-1 w-full card shadow-lg max-h-80 overflow-y-auto">
            {results.map((m, i) => (
              <button key={m.id}
                className={`w-full flex items-center justify-between px-4 py-2.5 text-left text-sm border-b border-slate-50 last:border-0 ${i === highlight ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
                onMouseEnter={() => setHighlight(i)} onClick={() => addToCart(m)}>
                <div className="min-w-0">
                  <div className="font-medium text-slate-700">{m.name}</div>
                  <div className="text-xs text-slate-400">{m.generic_name} · {m.manufacturer}{m.fifo_batch ? ` · Batch ${m.fifo_batch} (exp ${fmtDate(m.fifo_expiry)})` : ''}</div>
                </div>
                <div className="text-right shrink-0 ml-3">
                  <div className="font-semibold text-slate-700">{money(m.trade_price)}</div>
                  <div className={`text-xs ${m.stock_qty > 0 ? 'text-green-600' : 'text-red-500'}`}>
                    {m.stock_qty > 0 ? `${m.stock_qty} in stock` : 'Out of stock'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        {/* Cart */}
        <div className="xl:col-span-2 card overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="th w-10">#</th>
                <th className="th">Medicine</th>
                <th className="th text-right">T.P.</th>
                <th className="th w-24 text-center">Qty</th>
                <th className="th w-24 text-center">Disc%</th>
                <th className="th text-right">Total</th>
                <th className="th w-10" />
              </tr>
            </thead>
            <tbody>
              {cart.length === 0 && (
                <tr><td colSpan={7} className="td text-center py-16 text-slate-400">
                  Cart is empty — search a medicine above to begin
                </td></tr>
              )}
              {cart.map((l, i) => {
                const lineTotal = l.medicine.trade_price * l.quantity * (1 - (l.discount_percent || 0) / 100);
                return (
                  <tr key={l.medicine.id} className={`border-b border-slate-100 ${i % 2 ? 'bg-slate-50/60' : ''}`}>
                    <td className="td text-slate-400">{i + 1}</td>
                    <td className="td">
                      <div className="font-medium text-slate-700">{l.medicine.name}</div>
                      <div className="text-xs text-slate-400">
                        {l.medicine.fifo_batch ? `Batch ${l.medicine.fifo_batch} · Exp ${fmtDate(l.medicine.fifo_expiry)}` : ''}
                      </div>
                    </td>
                    <td className="td text-right">{num(l.medicine.trade_price)}</td>
                    <td className="td">
                      <input type="number" min="1" max={l.medicine.stock_qty} className="input !py-1 text-center"
                        value={l.quantity}
                        onChange={(e) => {
                          const q = Math.max(1, Math.min(l.medicine.stock_qty, parseInt(e.target.value, 10) || 1));
                          updateLine(l.medicine.id, { quantity: q });
                        }} />
                    </td>
                    <td className="td">
                      <input type="number" min="0" max="100" className="input !py-1 text-center"
                        value={l.discount_percent}
                        onChange={(e) => updateLine(l.medicine.id, { discount_percent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} />
                    </td>
                    <td className="td text-right font-semibold">{num(lineTotal)}</td>
                    <td className="td">
                      <button className="text-slate-300 hover:text-red-500" onClick={() => removeLine(l.medicine.id)}><X size={16} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Right panel */}
        <div className="space-y-4">
          {/* Customer */}
          <div className="card p-4">
            <label className="label">Customer</label>
            {customer ? (
              <div className="flex items-center justify-between bg-blue-50 rounded-lg px-3 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <UserRound size={16} className="text-primary shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-700 truncate">{customer.name}</div>
                    <div className={`text-xs font-medium ${customer.balance > 0 ? 'text-green-600' : customer.balance < 0 ? 'text-red-500' : 'text-slate-400'}`}>
                      Balance: {money(customer.balance)}
                      {customer.credit_limit > 0 && <span className="text-slate-400"> · Limit: {money(customer.credit_limit)}</span>}
                    </div>
                  </div>
                </div>
                <button className="text-slate-400 hover:text-red-500 shrink-0" onClick={() => setCustomer(null)}><X size={15} /></button>
              </div>
            ) : (
              <div className="relative">
                <input className="input" placeholder="Search customer or leave empty for walk-in"
                  value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} />
                {customerResults.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full card shadow-lg max-h-52 overflow-y-auto">
                    {customerResults.map((c) => (
                      <button key={c.id} className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50 border-b border-slate-50 last:border-0"
                        onClick={() => { setCustomer(c); setCustomerQuery(''); setCustomerResults([]); }}>
                        <div className="font-medium text-slate-700">{c.name}</div>
                        <div className="text-xs text-slate-400">{c.phone} · Balance {money(c.balance)}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Payment method */}
          <div className="card p-4">
            <label className="label">Payment Method</label>
            <div className="grid grid-cols-4 gap-2">
              {PAYMENT_METHODS.map(({ id, label, icon: Icon }) => (
                <button key={id} onClick={() => setPayment(id)}
                  className={`flex flex-col items-center gap-1 rounded-lg border py-2.5 text-xs transition-colors ${
                    payment === id ? 'border-primary bg-blue-50 text-primary font-semibold' : 'border-slate-200 text-slate-500 hover:border-slate-300'
                  }`}>
                  <Icon size={17} />
                  {label}
                </button>
              ))}
            </div>
            {payment === 'ledger' && customer && (
              <div className={`mt-2 text-xs rounded-lg px-3 py-2 ${ledgerBlocked ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-700'}`}>
                {ledgerBlocked
                  ? `Insufficient balance — available ${money(ledgerHeadroom)} (balance + credit limit), sale is ${money(net)}`
                  : `OK — ${money(ledgerHeadroom)} available against this sale of ${money(net)}`}
              </div>
            )}
            {(payment === 'ledger' || payment === 'credit') && !customer && (
              <div className="mt-2 text-xs rounded-lg px-3 py-2 bg-amber-50 text-amber-700">
                Select a customer to use {payment} payment
              </div>
            )}
          </div>

          {/* Summary */}
          <div className="card p-4 space-y-2">
            <div className="flex justify-between text-sm text-slate-600"><span>Gross Amount</span><span>{money(gross)}</span></div>
            <div className="flex justify-between text-sm text-slate-600"><span>Total Discount</span><span className="text-red-500">− {money(discount)}</span></div>

            {/* Adjustable per-invoice taxes */}
            <div className="pt-1">
              <label className="label">Taxes (%)</label>
              <div className="grid grid-cols-3 gap-2">
                {[['sales', 'Sales Tax'], ['further', 'Fur. Tax'], ['awh', 'AWH Tax']].map(([key, label]) => (
                  <div key={key}>
                    <div className="text-[10px] text-slate-400 mb-0.5">{label}</div>
                    <input type="number" min="0" max="100" step="0.01" className="input !py-1 text-center"
                      value={taxes[key]} onChange={(e) => setTaxes({ ...taxes, [key]: e.target.value })} />
                  </div>
                ))}
              </div>
            </div>
            {salesTax > 0 && <div className="flex justify-between text-sm text-slate-600"><span>Sales Tax ({num(taxes.sales)}%)</span><span>+ {money(salesTax)}</span></div>}
            {furtherTax > 0 && <div className="flex justify-between text-sm text-slate-600"><span>Further Tax ({num(taxes.further)}%)</span><span>+ {money(furtherTax)}</span></div>}
            {awhTax > 0 && <div className="flex justify-between text-sm text-slate-600"><span>AWH Tax ({num(taxes.awh)}%)</span><span>+ {money(awhTax)}</span></div>}

            <div className="flex justify-between text-base font-bold text-slate-800 border-t border-slate-100 pt-2">
              <span>Net Amount</span><span>{money(net)}</span>
            </div>
            <textarea className="input mt-1" rows={2} placeholder="Remarks (optional)" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            <button className="btn-primary w-full !py-3 text-base" disabled={busy || cart.length === 0 || !canWrite} onClick={checkout}>
              {busy ? 'Processing…' : `Checkout (F10) — ${money(net)}`}
            </button>
            <div className="flex gap-2">
              {cart.length > 0 && (
                <button className="btn-secondary flex-1" onClick={parkSale}><PauseCircle size={15} /> Park (F6)</button>
              )}
              {cart.length > 0 && <button className="btn-ghost flex-1" onClick={clearCart}>Clear (ESC)</button>}
            </div>
          </div>

          {/* Parked sales */}
          {parked.length > 0 && (
            <div className="card p-4">
              <label className="label">Parked Sales ({parked.length})</label>
              <div className="space-y-1.5">
                {parked.map((p) => (
                  <div key={p.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-700 truncate">{p.label}</div>
                      <div className="text-xs text-slate-400">
                        {p.cart.length} item{p.cart.length === 1 ? '' : 's'} · {money(p.cart.reduce((a, l) => a + l.medicine.trade_price * l.quantity * (1 - (l.discount_percent || 0) / 100), 0))}
                        {' · '}{new Date(p.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                    <div className="flex gap-1 shrink-0 ml-2">
                      <button className="btn-ghost !p-1.5 text-primary" title="Resume" onClick={() => resumeSale(p)}><PlayCircle size={17} /></button>
                      <button className="btn-ghost !p-1.5 hover:text-red-500" title="Discard"
                        onClick={() => persistParked(parked.filter((x) => x.id !== p.id))}><Trash2 size={15} /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Print preview */}
      <Modal open={!!printSale} title={`Invoice ${printSale?.invoice_no || ''}`} onClose={() => setPrintSale(null)} size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setPrintSale(null)}>Close</button>
            <button className="btn-primary" onClick={() => printInvoice(printSale?.invoice_no, toast)}><Printer size={15} /> Print Invoice</button>
          </>
        }>
        <div className="border border-slate-200 rounded-lg p-4 overflow-x-auto">
          <InvoicePrint sale={printSale} settings={settings} />
        </div>
      </Modal>

      {/* Body-level copy used only for printing — escapes the modal's no-print wrapper */}
      {printSale && (
        <PrintMount>
          <InvoicePrint sale={printSale} settings={settings} />
        </PrintMount>
      )}
    </div>
  );
}
