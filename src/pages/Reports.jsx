import { useState, useEffect } from 'react';
import { Printer } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import StatusBadge from '../components/ui/StatusBadge';
import { money, num, fmtDate, fmtDateTime, today, thisMonth } from '../utils/format';

const REPORTS = [
  { id: 'daily', label: 'Daily Sales' },
  { id: 'monthly', label: 'Monthly Summary' },
  { id: 'best', label: 'Top 10 Best Sellers' },
  { id: 'profit', label: 'Profit & Margin' },
  { id: 'dead', label: 'Dead Stock' },
  { id: 'valuation', label: 'Stock Valuation' },
  { id: 'expiry', label: 'Expiry Report' },
  { id: 'supplier', label: 'Supplier Purchases' }
];

export default function Reports() {
  const [report, setReport] = useState('daily');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 no-print">
        {REPORTS.map((r) => (
          <button key={r.id} onClick={() => setReport(r.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${report === r.id ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>
            {r.label}
          </button>
        ))}
      </div>
      {report === 'daily' && <DailySales />}
      {report === 'monthly' && <MonthlySummary />}
      {report === 'best' && <BestSellers />}
      {report === 'profit' && <ProfitReport />}
      {report === 'dead' && <DeadStock />}
      {report === 'valuation' && <StockValuation />}
      {report === 'expiry' && <ExpiryReport />}
      {report === 'supplier' && <SupplierPurchases />}
    </div>
  );
}

function ReportShell({ title, controls, children }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 no-print">
        {controls}
        <button className="btn-secondary ml-auto" onClick={() => window.print()}><Printer size={15} /> Print</button>
      </div>
      <div className="print-area card p-5">
        <h2 className="text-lg font-bold text-slate-800 mb-4">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function Th({ children, right }) {
  return <th className={`py-2 text-xs text-slate-400 uppercase border-b ${right ? 'text-right' : 'text-left'}`}>{children}</th>;
}

function DailySales() {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [data, setData] = useState(null);
  useEffect(() => {
    call(api.get('/reports/daily-sales', { params: { date } })).then(setData).catch((e) => toast.error(e.message));
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  return (
    <ReportShell title={`Daily Sales Report — ${fmtDate(data.date)}`}
      controls={<div><label className="label">Date</label><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} /></div>}>
      <div className="grid grid-cols-4 gap-3 mb-4 text-center">
        {[['Invoices', data.summary.count], ['Gross', money(data.summary.gross)], ['Discount', money(data.summary.discount)], ['Net Sales', money(data.summary.net)]].map(([l, v]) => (
          <div key={l} className="bg-slate-50 rounded-lg py-3"><div className="text-lg font-bold text-slate-700">{v}</div><div className="text-xs text-slate-400">{l}</div></div>
        ))}
      </div>
      <div className="flex gap-4 mb-4 text-sm">
        {data.byMethod.map((m) => (
          <span key={m.payment_method}><StatusBadge status={m.payment_method} /> {money(m.total)} ({m.count})</span>
        ))}
      </div>
      <table className="w-full text-sm">
        <thead><tr><Th>Invoice</Th><Th>Time</Th><Th>Customer</Th><Th>Payment</Th><Th right>Items</Th><Th right>Net</Th></tr></thead>
        <tbody>
          {data.rows.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-slate-400">No sales on this date</td></tr>}
          {data.rows.map((s) => (
            <tr key={s.id} className="border-b border-slate-50">
              <td className="py-2 font-medium text-primary">{s.invoice_no}</td>
              <td>{fmtDateTime(s.created_at)}</td>
              <td>{s.customer_name}</td>
              <td className="capitalize">{s.payment_method}</td>
              <td className="text-right">{s.item_count}</td>
              <td className="text-right font-medium">{money(s.net_amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}

function MonthlySummary() {
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState(null);
  useEffect(() => {
    call(api.get('/reports/monthly-sales', { params: { month } })).then(setData).catch((e) => toast.error(e.message));
  }, [month]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  return (
    <ReportShell title={`Monthly Sales Summary — ${data.month}`}
      controls={<div><label className="label">Month</label><input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} /></div>}>
      <div className="grid grid-cols-4 gap-3 mb-4 text-center">
        {[['Invoices', data.summary.count], ['Gross', money(data.summary.gross)], ['Discount', money(data.summary.discount)], ['Net Sales', money(data.summary.net)]].map(([l, v]) => (
          <div key={l} className="bg-slate-50 rounded-lg py-3"><div className="text-lg font-bold text-slate-700">{v}</div><div className="text-xs text-slate-400">{l}</div></div>
        ))}
      </div>
      <table className="w-full text-sm">
        <thead><tr><Th>Day</Th><Th right>Invoices</Th><Th right>Gross</Th><Th right>Discount</Th><Th right>Net</Th></tr></thead>
        <tbody>
          {data.byDay.length === 0 && <tr><td colSpan={5} className="text-center py-8 text-slate-400">No sales this month</td></tr>}
          {data.byDay.map((d) => (
            <tr key={d.day} className="border-b border-slate-50">
              <td className="py-2">{fmtDate(d.day)}</td>
              <td className="text-right">{d.count}</td>
              <td className="text-right">{money(d.gross)}</td>
              <td className="text-right">{money(d.discount)}</td>
              <td className="text-right font-medium">{money(d.net)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}

function BestSellers() {
  const toast = useToast();
  const monthStart = `${thisMonth()}-01`;
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today());
  const [rows, setRows] = useState([]);
  useEffect(() => {
    call(api.get('/reports/best-sellers', { params: { from, to } })).then(setRows).catch((e) => toast.error(e.message));
  }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const maxQty = Math.max(...rows.map((r) => r.total_qty), 1);
  return (
    <ReportShell title={`Top 10 Best Sellers — ${fmtDate(from)} to ${fmtDate(to)}`}
      controls={<>
        <div><label className="label">From</label><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label">To</label><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </>}>
      <table className="w-full text-sm">
        <thead><tr><Th>#</Th><Th>Medicine</Th><Th>Qty Sold</Th><Th right>Sales Value</Th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={4} className="text-center py-8 text-slate-400">No sales in this range</td></tr>}
          {rows.map((r, i) => (
            <tr key={r.medicine_id} className="border-b border-slate-50">
              <td className="py-2 text-slate-400">{i + 1}</td>
              <td>
                <div className="font-medium text-slate-700">{r.medicine_name}</div>
                <div className="h-1.5 bg-slate-100 rounded-full mt-1 w-56 max-w-full">
                  <div className="h-full bg-primary rounded-full" style={{ width: `${(r.total_qty / maxQty) * 100}%` }} />
                </div>
              </td>
              <td className="font-semibold">{num(r.total_qty)}</td>
              <td className="text-right">{money(r.total_value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}

function ProfitReport() {
  const toast = useToast();
  const monthStart = `${thisMonth()}-01`;
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(today());
  const [data, setData] = useState(null);
  useEffect(() => {
    call(api.get('/reports/profit', { params: { from, to } })).then(setData).catch((e) => toast.error(e.message));
  }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  return (
    <ReportShell title={`Profit & Margin — ${fmtDate(data.from)} to ${fmtDate(data.to)}`}
      controls={<>
        <div><label className="label">From</label><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label">To</label><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </>}>
      <div className="grid grid-cols-4 gap-3 mb-4 text-center">
        {[['Revenue', money(data.totals.revenue)], ['Cost of Goods', money(data.totals.cost)],
          ['Profit', money(data.totals.profit)], ['Margin', `${data.totals.margin}%`]].map(([l, v]) => (
          <div key={l} className="bg-slate-50 rounded-lg py-3"><div className="text-lg font-bold text-slate-700">{v}</div><div className="text-xs text-slate-400">{l}</div></div>
        ))}
      </div>
      <p className="text-xs text-slate-400 mb-3">
        Cost basis is each batch's actual purchase price; returns in the period are deducted from both revenue and cost.
      </p>
      <table className="w-full text-sm">
        <thead><tr><Th>Medicine</Th><Th right>Qty</Th><Th right>Revenue</Th><Th right>Cost</Th><Th right>Profit</Th><Th right>Margin</Th></tr></thead>
        <tbody>
          {data.rows.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-slate-400">No sales in this range</td></tr>}
          {data.rows.map((r) => (
            <tr key={r.medicine_id} className="border-b border-slate-50">
              <td className="py-2">
                <div className="font-medium text-slate-700">{r.medicine_name}</div>
                <div className="text-xs text-slate-400">{r.manufacturer}</div>
              </td>
              <td className="text-right">{num(r.qty)}</td>
              <td className="text-right">{money(r.revenue)}</td>
              <td className="text-right">{money(r.cost)}</td>
              <td className={`text-right font-semibold ${r.profit >= 0 ? 'text-green-600' : 'text-red-500'}`}>{money(r.profit)}</td>
              <td className={`text-right ${r.margin >= 0 ? 'text-slate-600' : 'text-red-500'}`}>{r.margin}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}

function DeadStock() {
  const toast = useToast();
  const [days, setDays] = useState('60');
  const [data, setData] = useState(null);
  useEffect(() => {
    call(api.get('/reports/dead-stock', { params: { days } })).then(setData).catch((e) => toast.error(e.message));
  }, [days]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  return (
    <ReportShell title={`Dead Stock — no sales in the last ${data.days} days`}
      controls={<div><label className="label">No sales for (days)</label>
        <select className="input !w-32" value={days} onChange={(e) => setDays(e.target.value)}>
          {['30', '60', '90', '180'].map((d) => <option key={d} value={d}>{d} days</option>)}
        </select></div>}>
      <div className="text-right text-sm mb-3">Capital tied up: <b className="text-lg text-red-500">{money(data.totalValue)}</b></div>
      <table className="w-full text-sm">
        <thead><tr><Th>Medicine</Th><Th>Manufacturer</Th><Th right>In Stock</Th><Th right>Value at Cost</Th><Th>Last Sold</Th></tr></thead>
        <tbody>
          {data.rows.length === 0 && <tr><td colSpan={5} className="text-center py-8 text-slate-400">Nothing is sitting dead — good buying!</td></tr>}
          {data.rows.map((r) => (
            <tr key={r.id} className="border-b border-slate-50">
              <td className="py-2 font-medium text-slate-700">{r.name}</td>
              <td>{r.manufacturer}</td>
              <td className="text-right">{num(r.stock_qty)}</td>
              <td className="text-right font-medium">{money(r.stock_value)}</td>
              <td className={r.last_sold ? 'text-slate-500' : 'text-red-500'}>{r.last_sold ? fmtDateTime(r.last_sold) : 'Never sold'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}

function StockValuation() {
  const toast = useToast();
  const [data, setData] = useState(null);
  useEffect(() => {
    call(api.get('/reports/stock-valuation')).then(setData).catch((e) => toast.error(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  return (
    <ReportShell title="Stock Valuation (at purchase price)" controls={null}>
      <div className="text-right text-sm mb-3">Total value: <b className="text-lg text-slate-800">{money(data.totalValue)}</b></div>
      <table className="w-full text-sm">
        <thead><tr><Th>Medicine</Th><Th>Manufacturer</Th><Th right>Qty</Th><Th right>Value</Th></tr></thead>
        <tbody>
          {data.rows.map((r) => (
            <tr key={r.id} className="border-b border-slate-50">
              <td className="py-2 font-medium text-slate-700">{r.name}</td>
              <td>{r.manufacturer}</td>
              <td className="text-right">{num(r.qty)}</td>
              <td className="text-right font-medium">{money(r.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}

function ExpiryReport() {
  const toast = useToast();
  const plus6m = () => { const d = new Date(); d.setMonth(d.getMonth() + 6); return d.toISOString().slice(0, 10); };
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(plus6m());
  const [data, setData] = useState(null);
  useEffect(() => {
    call(api.get('/reports/expiry', { params: { from, to } })).then(setData).catch((e) => toast.error(e.message));
  }, [from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  return (
    <ReportShell title={`Expiry Report — ${fmtDate(data.from)} to ${fmtDate(data.to)}`}
      controls={<>
        <div><label className="label">From</label><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label">To</label><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </>}>
      <table className="w-full text-sm">
        <thead><tr><Th>Medicine</Th><Th>Batch</Th><Th>Expiry</Th><Th right>Qty</Th><Th right>Value at cost</Th><Th>Supplier</Th></tr></thead>
        <tbody>
          {data.rows.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-slate-400">Nothing expiring in this range</td></tr>}
          {data.rows.map((r, i) => (
            <tr key={i} className="border-b border-slate-50">
              <td className="py-2 font-medium text-slate-700">{r.medicine_name}</td>
              <td>{r.batch_no}</td>
              <td>{fmtDate(r.expiry_date)}</td>
              <td className="text-right">{r.quantity}</td>
              <td className="text-right">{money(r.quantity * r.purchase_price)}</td>
              <td>{r.supplier_name || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}

function SupplierPurchases() {
  const toast = useToast();
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  useEffect(() => {
    call(api.get('/suppliers', { params: { pageSize: 100 } })).then((d) => setSuppliers(d.rows)).catch(() => {});
  }, []);
  useEffect(() => {
    call(api.get('/reports/supplier-purchases', { params: { supplier_id: supplierId, from, to } }))
      .then(setData).catch((e) => toast.error(e.message));
  }, [supplierId, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null;
  return (
    <ReportShell title="Supplier Purchase Report"
      controls={<>
        <div><label className="label">Supplier</label>
          <select className="input !w-52" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">All suppliers</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></div>
        <div><label className="label">From</label><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label">To</label><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </>}>
      <div className="flex gap-6 text-sm mb-3">
        <span>Orders: <b>{data.summary.count}</b></span>
        <span>Total ordered: <b>{money(data.summary.total)}</b></span>
        <span>Received value: <b className="text-green-600">{money(data.summary.received)}</b></span>
      </div>
      <table className="w-full text-sm">
        <thead><tr><Th>PO</Th><Th>Supplier</Th><Th>Date</Th><Th right>Items</Th><Th right>Total</Th><Th>Status</Th></tr></thead>
        <tbody>
          {data.rows.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-slate-400">No purchases found</td></tr>}
          {data.rows.map((p) => (
            <tr key={p.id} className="border-b border-slate-50">
              <td className="py-2 font-medium text-primary">{p.po_no}</td>
              <td>{p.supplier_name}</td>
              <td>{fmtDateTime(p.created_at)}</td>
              <td className="text-right">{p.item_count}</td>
              <td className="text-right">{money(p.total_amount)}</td>
              <td><StatusBadge status={p.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </ReportShell>
  );
}
