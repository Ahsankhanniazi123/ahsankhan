import { useState, useEffect, useCallback } from 'react';
import { Search, Printer, Undo2, Banknote, BookOpen } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import { useSettings } from '../components/layout/AppShell';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import StatusBadge from '../components/ui/StatusBadge';
import InvoicePrint from '../components/InvoicePrint';
import PrintMount from '../components/PrintMount';
import { printInvoice } from '../utils/printInvoice';
import { money, num, fmtDateTime } from '../utils/format';

export default function SalesHistory() {
  const toast = useToast();
  const canWrite = useCanWrite('pos');
  const { settings } = useSettings();
  const [tab, setTab] = useState(0); // 0 sales, 1 returns

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {['Sales', 'Returns'].map((t, i) => (
          <button key={t} onClick={() => setTab(i)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${tab === i ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>{t}</button>
        ))}
      </div>
      {tab === 0 ? <SalesTab toast={toast} canWrite={canWrite} settings={settings} /> : <ReturnsTab toast={toast} />}
    </div>
  );
}

function SalesTab({ toast, canWrite, settings }) {
  const [data, setData] = useState({ rows: [], total: 0 });
  const [filters, setFilters] = useState({ from: '', to: '', q: '' });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [returning, setReturning] = useState(null); // sale object
  const [printSale, setPrintSale] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/sales', { params: { ...filters, page } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [filters, page]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const openDetail = (row) => call(api.get(`/sales/${row.id}`)).then(setDetail).catch((e) => toast.error(e.message));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-end">
        <div><label className="label">From</label><input type="date" className="input" value={filters.from} onChange={(e) => { setFilters({ ...filters, from: e.target.value }); setPage(1); }} /></div>
        <div><label className="label">To</label><input type="date" className="input" value={filters.to} onChange={(e) => { setFilters({ ...filters, to: e.target.value }); setPage(1); }} /></div>
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-[calc(50%+9px)] -translate-y-1/2 text-slate-400" />
          <label className="label">Search</label>
          <input className="input !pl-9" placeholder="Invoice no or customer…" value={filters.q} onChange={(e) => { setFilters({ ...filters, q: e.target.value }); setPage(1); }} />
        </div>
      </div>

      <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage} onRowClick={openDetail}
        emptyText="No sales found"
        columns={[
          { key: 'invoice_no', label: 'Invoice', render: (r) => <span className="font-medium text-primary">{r.invoice_no}</span> },
          { key: 'created_at', label: 'Date', sortable: true, render: (r) => fmtDateTime(r.created_at) },
          { key: 'customer_name', label: 'Customer', sortable: true },
          { key: 'payment_method', label: 'Payment', render: (r) => <StatusBadge status={r.payment_method} /> },
          { key: 'item_count', label: 'Items', className: 'text-center' },
          { key: 'net_amount', label: 'Net', className: 'text-right', sortable: true, render: (r) => <b>{money(r.net_amount)}</b> },
          { key: 'created_by', label: 'By' }
        ]} />

      {/* Sale detail */}
      <Modal open={!!detail} title={detail ? `${detail.invoice_no} — ${detail.customer_name}` : ''} onClose={() => setDetail(null)} size="lg"
        footer={
          <>
            {canWrite && detail && detail.items.some((i) => i.quantity - i.returned_qty > 0) && (
              <button className="btn-danger mr-auto" onClick={() => { setReturning(detail); setDetail(null); }}>
                <Undo2 size={15} /> Return Items
              </button>
            )}
            <button className="btn-secondary" onClick={() => { setPrintSale(detail); setDetail(null); }}><Printer size={15} /> Invoice</button>
            <button className="btn-secondary" onClick={() => setDetail(null)}>Close</button>
          </>
        }>
        {detail && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-5 text-slate-600">
              <span>{fmtDateTime(detail.created_at)}</span>
              <span>Payment: <StatusBadge status={detail.payment_method} /></span>
              <span>Sold by: {detail.created_by}</span>
              {detail.remarks && <span>Remarks: {detail.remarks}</span>}
            </div>
            <table className="w-full">
              <thead><tr className="text-xs text-slate-400 uppercase border-b">
                <th className="text-left py-2">Medicine</th><th className="text-left">Batch</th><th className="text-center">Qty</th>
                <th className="text-center">Returned</th><th className="text-right">T.P.</th><th className="text-center">Disc%</th><th className="text-right">Total</th>
              </tr></thead>
              <tbody>
                {detail.items.map((it) => (
                  <tr key={it.id} className="border-b border-slate-50">
                    <td className="py-2 text-slate-700">{it.medicine_name}</td>
                    <td className="text-slate-500">{it.batch_no}</td>
                    <td className="text-center">{it.quantity}</td>
                    <td className={`text-center ${it.returned_qty ? 'text-red-500 font-semibold' : 'text-slate-300'}`}>{it.returned_qty || '—'}</td>
                    <td className="text-right">{num(it.trade_price)}</td>
                    <td className="text-center">{it.discount_percent || 0}</td>
                    <td className="text-right font-medium">{num(it.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end gap-6">
              <span>Gross: <b>{money(detail.gross_amount)}</b></span>
              <span>Discount: <b className="text-red-500">−{money(detail.discount_amount)}</b></span>
              <span>Net: <b>{money(detail.net_amount)}</b></span>
            </div>
            {detail.returns.length > 0 && (
              <div>
                <h4 className="font-semibold text-slate-700 mb-1">Returns against this sale</h4>
                {detail.returns.map((r) => (
                  <div key={r.id} className="flex justify-between bg-red-50 rounded-lg px-3 py-2 mb-1">
                    <span>{r.return_no} · {fmtDateTime(r.created_at)} · {r.refund_method === 'cash' ? 'Cash refund' : 'Ledger credit'}{r.reason ? ` · ${r.reason}` : ''}</span>
                    <b className="text-red-600">{money(r.total_amount)}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ReturnModal sale={returning} onClose={() => setReturning(null)} toast={toast} onSaved={load} />

      {/* Invoice reprint */}
      <Modal open={!!printSale} title={`Invoice ${printSale?.invoice_no || ''}`} onClose={() => setPrintSale(null)} size="lg"
        footer={<><button className="btn-secondary" onClick={() => setPrintSale(null)}>Close</button>
          <button className="btn-primary" onClick={() => printInvoice(printSale?.invoice_no, toast)}><Printer size={15} /> Print</button></>}>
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

function ReturnModal({ sale, onClose, toast, onSaved }) {
  const [qtys, setQtys] = useState({});
  const [method, setMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (sale) { setQtys({}); setMethod('cash'); setReason(''); }
  }, [sale]);

  if (!sale) return null;
  const returnable = sale.items.filter((i) => i.quantity - i.returned_qty > 0);
  const lines = returnable
    .map((i) => ({ item: i, qty: Math.min(Number(qtys[i.id]) || 0, i.quantity - i.returned_qty) }))
    .filter((l) => l.qty > 0);
  const total = lines.reduce((a, l) => a + l.item.trade_price * l.qty * (1 - (l.item.discount_percent || 0) / 100), 0);

  const submit = async () => {
    setBusy(true);
    try {
      const ret = await call(api.post('/returns', {
        sale_id: sale.id,
        items: lines.map((l) => ({ sale_item_id: l.item.id, quantity: l.qty })),
        refund_method: method,
        reason
      }));
      toast.success(`${ret.return_no} — ${money(ret.total_amount)} ${method === 'cash' ? 'refunded in cash' : 'credited to ledger'}`);
      onSaved(); onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open title={`Return items — ${sale.invoice_no}`} onClose={onClose} size="lg"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-danger" onClick={submit} disabled={busy || lines.length === 0}>
          {busy ? 'Processing…' : `Return ${lines.length} item${lines.length === 1 ? '' : 's'} — ${money(total)}`}
        </button></>}>
      <div className="space-y-4 text-sm">
        <table className="w-full">
          <thead><tr className="text-xs text-slate-400 uppercase border-b">
            <th className="text-left py-2">Medicine</th><th className="text-left">Batch</th>
            <th className="text-center">Sold</th><th className="text-center">Already Returned</th>
            <th className="text-center w-28">Return Qty</th><th className="text-right">Refund</th>
          </tr></thead>
          <tbody>
            {returnable.map((it) => {
              const max = it.quantity - it.returned_qty;
              const qty = Math.min(Number(qtys[it.id]) || 0, max);
              return (
                <tr key={it.id} className="border-b border-slate-50">
                  <td className="py-2 text-slate-700">{it.medicine_name}</td>
                  <td className="text-slate-500">{it.batch_no}</td>
                  <td className="text-center">{it.quantity}</td>
                  <td className="text-center">{it.returned_qty || 0}</td>
                  <td>
                    <input type="number" min="0" max={max} className="input !py-1 text-center" value={qtys[it.id] ?? ''}
                      placeholder={`0–${max}`}
                      onChange={(e) => setQtys({ ...qtys, [it.id]: Math.max(0, Math.min(max, parseInt(e.target.value, 10) || 0)) })} />
                  </td>
                  <td className="text-right font-medium">
                    {qty > 0 ? money(it.trade_price * qty * (1 - (it.discount_percent || 0) / 100)) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div>
          <label className="label">Refund method</label>
          <div className="flex gap-2">
            <button onClick={() => setMethod('cash')}
              className={`flex-1 flex items-center justify-center gap-2 rounded-lg border py-2.5 text-sm ${method === 'cash' ? 'border-primary bg-blue-50 text-primary font-semibold' : 'border-slate-200 text-slate-500'}`}>
              <Banknote size={16} /> Cash refund
            </button>
            <button onClick={() => setMethod('ledger_credit')} disabled={!sale.customer_id}
              title={!sale.customer_id ? 'This sale has no customer — ledger credit unavailable' : ''}
              className={`flex-1 flex items-center justify-center gap-2 rounded-lg border py-2.5 text-sm disabled:opacity-40 ${method === 'ledger_credit' ? 'border-primary bg-blue-50 text-primary font-semibold' : 'border-slate-200 text-slate-500'}`}>
              <BookOpen size={16} /> Credit to ledger
            </button>
          </div>
        </div>

        <div>
          <label className="label">Reason</label>
          <input className="input" placeholder="e.g. wrong item, customer changed mind, expired…" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

function ReturnsTab({ toast }) {
  const [data, setData] = useState({ rows: [], total: 0 });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    call(api.get('/returns', { params: { page } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage}
      emptyText="No returns recorded"
      columns={[
        { key: 'return_no', label: 'Return #', render: (r) => <span className="font-medium text-red-500">{r.return_no}</span> },
        { key: 'invoice_no', label: 'Against Invoice', render: (r) => <span className="text-primary">{r.invoice_no}</span> },
        { key: 'created_at', label: 'Date', sortable: true, render: (r) => fmtDateTime(r.created_at) },
        { key: 'customer_name', label: 'Customer' },
        { key: 'item_count', label: 'Items', className: 'text-center' },
        { key: 'refund_method', label: 'Refund', render: (r) => (
          <span className="capitalize text-slate-500">{r.refund_method === 'cash' ? 'Cash' : 'Ledger credit'}</span>
        ) },
        { key: 'total_amount', label: 'Amount', className: 'text-right', sortable: true, render: (r) => <b className="text-red-500">{money(r.total_amount)}</b> },
        { key: 'reason', label: 'Reason', render: (r) => r.reason || '—' },
        { key: 'created_by', label: 'By' }
      ]} />
  );
}
