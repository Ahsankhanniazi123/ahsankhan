import { useState, useEffect, useCallback } from 'react';
import { Printer, Lock, CheckCircle2 } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Table from '../components/ui/Table';
import StatusBadge from '../components/ui/StatusBadge';
import { money, fmtDate, fmtDateTime, today } from '../utils/format';

export default function DayClose() {
  const toast = useToast();
  const canWrite = useCanWrite('pos');
  const [date, setDate] = useState(today());
  const [summary, setSummary] = useState(null);
  const [openingFloat, setOpeningFloat] = useState('0');
  const [countedCash, setCountedCash] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState({ rows: [], total: 0 });
  const [page, setPage] = useState(1);

  const loadSummary = useCallback(() => {
    call(api.get('/day-close/summary', { params: { date } }))
      .then((d) => {
        setSummary(d);
        if (d.existing) {
          setOpeningFloat(String(d.existing.opening_float));
          setCountedCash(String(d.existing.counted_cash));
          setNotes(d.existing.notes || '');
        } else {
          setCountedCash('');
          setNotes('');
        }
      })
      .catch((e) => toast.error(e.message));
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadHistory = useCallback(() => {
    call(api.get('/day-close', { params: { page } })).then(setHistory).catch(() => {});
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadSummary(); }, [loadSummary]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  if (!summary) return <div className="card p-8 text-center text-slate-400">Loading…</div>;

  const closed = summary.existing;
  const float = Number(openingFloat) || 0;
  const expected = closed
    ? closed.expected_cash
    : Math.round((float + summary.cashSales + summary.ledgerCashIn - summary.cashRefunds - summary.cashExpenses) * 100) / 100;
  const counted = Number(countedCash);
  const difference = closed ? closed.difference : (countedCash === '' ? null : Math.round((counted - expected) * 100) / 100);

  const closeDay = async () => {
    setBusy(true);
    try {
      await call(api.post('/day-close', { date, opening_float: float, counted_cash: counted, notes }));
      toast.success(`${date} closed`);
      loadSummary(); loadHistory();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-end no-print">
        <div><label className="label">Business day</label>
          <input type="date" className="input" max={today()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        {closed && (
          <span className="inline-flex items-center gap-1.5 text-sm text-green-600 font-medium pb-2">
            <CheckCircle2 size={16} /> Closed by {closed.closed_by} · {fmtDateTime(closed.created_at)}
          </span>
        )}
        <div className="flex-1" />
        <button className="btn-secondary" onClick={() => window.print()}><Printer size={15} /> Print Z-Report</button>
      </div>

      <div className="print-area space-y-4">
        <div className="hidden print:block">
          <h2 className="text-lg font-bold">Day Close (Z-Report) — {fmtDate(date)}</h2>
        </div>

        {/* Cash movements */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <MoneyCard label="Cash Sales" value={summary.cashSales} tone="green" sub={`${summary.saleCount} invoices total`} />
          <MoneyCard label="Ledger Payments (cash in)" value={summary.ledgerCashIn} tone="green" />
          <MoneyCard label="Cash Refunds" value={-summary.cashRefunds} tone="red" />
          <MoneyCard label="Cash Expenses" value={-summary.cashExpenses} tone="red" />
        </div>

        {summary.byMethod.length > 0 && (
          <div className="card p-4 flex flex-wrap gap-4 text-sm items-center">
            <span className="text-slate-500 font-medium">All sales today:</span>
            {summary.byMethod.map((m) => (
              <span key={m.payment_method}><StatusBadge status={m.payment_method} /> {money(m.total)} ({m.count})</span>
            ))}
          </div>
        )}

        {/* Reconciliation */}
        <div className="card p-5">
          <h3 className="text-sm font-semibold text-slate-700 mb-4">Cash Reconciliation</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div>
              <label className="label">Opening float</label>
              <input type="number" min="0" className="input" disabled={!!closed} value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} />
            </div>
            <div>
              <div className="label">Expected cash in drawer</div>
              <div className="text-xl font-bold text-slate-800 py-1.5">{money(expected)}</div>
            </div>
            <div>
              <label className="label">Counted cash</label>
              <input type="number" min="0" className="input" disabled={!!closed} placeholder="Count the drawer…" value={countedCash} onChange={(e) => setCountedCash(e.target.value)} />
            </div>
            <div>
              <div className="label">Difference</div>
              {difference == null ? <div className="text-slate-400 py-2">—</div> : (
                <div className={`text-xl font-bold py-1.5 ${difference === 0 ? 'text-green-600' : difference > 0 ? 'text-amber-600' : 'text-red-500'}`}>
                  {difference > 0 ? '+' : ''}{money(difference)}
                  <span className="block text-xs font-normal">
                    {difference === 0 ? 'Drawer balances perfectly' : difference > 0 ? 'Excess cash' : 'Cash short'}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="mt-3">
            <label className="label">Notes</label>
            <input className="input" disabled={!!closed} placeholder="e.g. 200 short — change given in error" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {!closed && canWrite && (
            <button className="btn-primary mt-4" onClick={closeDay} disabled={busy || countedCash === ''}>
              <Lock size={15} /> {busy ? 'Closing…' : `Close ${date}`}
            </button>
          )}
        </div>
      </div>

      {/* History */}
      <div>
        <h3 className="text-sm font-semibold text-slate-700 mb-2 no-print">Previous Closes</h3>
        <div className="no-print">
          <Table loading={false} rows={history.rows} total={history.total} page={page} onPage={setPage}
            onRowClick={(r) => setDate(r.close_date)}
            emptyText="No days closed yet"
            columns={[
              { key: 'close_date', label: 'Date', render: (r) => fmtDate(r.close_date) },
              { key: 'opening_float', label: 'Float', className: 'text-right', render: (r) => money(r.opening_float) },
              { key: 'cash_sales', label: 'Cash Sales', className: 'text-right', render: (r) => money(r.cash_sales) },
              { key: 'expected_cash', label: 'Expected', className: 'text-right', render: (r) => money(r.expected_cash) },
              { key: 'counted_cash', label: 'Counted', className: 'text-right', render: (r) => money(r.counted_cash) },
              { key: 'difference', label: 'Difference', className: 'text-right', render: (r) => (
                <b className={r.difference === 0 ? 'text-green-600' : r.difference > 0 ? 'text-amber-600' : 'text-red-500'}>
                  {r.difference > 0 ? '+' : ''}{money(r.difference)}
                </b>
              ) },
              { key: 'closed_by', label: 'By' }
            ]} />
        </div>
      </div>
    </div>
  );
}

function MoneyCard({ label, value, tone, sub }) {
  return (
    <div className="card p-4">
      <div className={`text-lg font-bold ${tone === 'red' ? 'text-red-500' : 'text-green-600'}`}>
        {value < 0 ? '−' : ''}{money(Math.abs(value))}
      </div>
      <div className="text-xs text-slate-500">{label}</div>
      {sub && <div className="text-xs text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}
