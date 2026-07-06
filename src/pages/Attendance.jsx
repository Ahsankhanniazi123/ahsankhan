import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCheck, Save, Printer } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import StatusBadge from '../components/ui/StatusBadge';
import { money, fmtDate, today, thisMonth } from '../utils/format';

const STATUSES = [
  { id: 'present', label: 'Present' },
  { id: 'absent', label: 'Absent' },
  { id: 'half_day', label: 'Half Day' },
  { id: 'leave', label: 'Leave' },
  { id: 'holiday', label: 'Holiday' },
  { id: 'off', label: 'Off' }
];

export default function Attendance() {
  const [tab, setTab] = useState(0);
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {['Mark Attendance', 'Attendance Report'].map((t, i) => (
          <button key={t} onClick={() => setTab(i)}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${tab === i ? 'bg-primary text-white' : 'bg-white text-slate-600 border border-slate-200'}`}>{t}</button>
        ))}
      </div>
      {tab === 0 ? <MarkTab /> : <ReportTab />}
    </div>
  );
}

function MarkTab() {
  const toast = useToast();
  const canWrite = useCanWrite('attendance');
  const [date, setDate] = useState(today());
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    call(api.get('/attendance', { params: { date } }))
      .then((d) => setRows(d.rows.map((r) => ({ ...r, status: r.status || '' }))))
      .catch((e) => toast.error(e.message));
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const setRow = (workerId, patch) => setRows((rs) => rs.map((r) => (r.worker_id === workerId ? { ...r, ...patch } : r)));
  const markAllPresent = () => setRows((rs) => rs.map((r) => ({ ...r, status: 'present' })));

  const counts = rows.reduce((a, r) => { if (r.status) a[r.status] = (a[r.status] || 0) + 1; return a; }, {});

  const save = async () => {
    const entries = rows.filter((r) => r.status).map((r) => ({
      worker_id: r.worker_id, status: r.status, check_in: r.check_in || null, check_out: r.check_out || null,
      overtime_hours: r.overtime_hours || 0, notes: r.notes || null
    }));
    if (entries.length === 0) { toast.error('Mark at least one worker'); return; }
    setBusy(true);
    try {
      await call(api.post('/attendance/mark', { date, entries }));
      toast.success(`Attendance saved for ${entries.length} workers`);
      load();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-end">
        <div><label className="label">Date</label>
          <input type="date" className="input" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></div>
        {canWrite && <button className="btn-secondary" onClick={markAllPresent}><CheckCheck size={15} /> Mark All Present</button>}
        {canWrite && <button className="btn-primary" onClick={save} disabled={busy}><Save size={15} /> {busy ? 'Saving…' : 'Save Attendance'}</button>}
        <div className="ml-auto flex gap-3 text-sm">
          {STATUSES.map((s) => (
            <span key={s.id} className="text-slate-500">{s.label}: <b className="text-slate-700">{counts[s.id] || 0}</b></span>
          ))}
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="th">Worker</th><th className="th w-40">Status</th><th className="th w-28">Check-in</th>
              <th className="th w-28">Check-out</th><th className="th w-24">OT hrs</th><th className="th">Notes</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="td text-center py-10 text-slate-400">No active workers — add workers first</td></tr>}
            {rows.map((r, i) => (
              <tr key={r.worker_id} className={`border-b border-slate-100 ${i % 2 ? 'bg-slate-50/60' : ''}`}>
                <td className="td">
                  <div className="font-medium text-slate-700">{r.name}</div>
                  <div className="text-xs text-slate-400">{r.designation || '—'} · {r.employee_id}</div>
                </td>
                <td className="td">
                  <select className={`input !py-1.5 ${!canWrite ? 'bg-slate-50' : ''}`} disabled={!canWrite}
                    value={r.status} onChange={(e) => setRow(r.worker_id, { status: e.target.value })}>
                    <option value="">— not marked —</option>
                    {STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </td>
                <td className="td"><input type="time" className="input !py-1.5" disabled={!canWrite} value={r.check_in || ''} onChange={(e) => setRow(r.worker_id, { check_in: e.target.value })} /></td>
                <td className="td"><input type="time" className="input !py-1.5" disabled={!canWrite} value={r.check_out || ''} onChange={(e) => setRow(r.worker_id, { check_out: e.target.value })} /></td>
                <td className="td"><input type="number" min="0" step="0.5" className="input !py-1.5" disabled={!canWrite} value={r.overtime_hours || ''} onChange={(e) => setRow(r.worker_id, { overtime_hours: e.target.value })} /></td>
                <td className="td"><input className="input !py-1.5" disabled={!canWrite} value={r.notes || ''} onChange={(e) => setRow(r.worker_id, { notes: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportTab() {
  const toast = useToast();
  const navigate = useNavigate();
  const [workers, setWorkers] = useState([]);
  const [workerId, setWorkerId] = useState('');
  const [month, setMonth] = useState(thisMonth());
  const [report, setReport] = useState(null);
  const [deductions, setDeductions] = useState('0');
  const [otRate, setOtRate] = useState('0');

  useEffect(() => {
    call(api.get('/workers', { params: { status: 'all' } })).then(setWorkers).catch(() => {});
  }, []);

  const generate = () => {
    if (!workerId) { toast.error('Select a worker'); return; }
    call(api.get('/attendance/report', { params: { worker_id: workerId, month } }))
      .then(setReport).catch((e) => toast.error(e.message));
  };

  let salary = null;
  if (report) {
    const w = report.worker;
    const s = report.summary;
    const perDay = w.employment_type === 'daily' ? (w.daily_wage || 0) : (w.monthly_salary || 0) / (report.workingDays || 1);
    const earnedDays = s.present + s.half_day * 0.5 + s.leave; // paid leave
    const base = perDay * earnedDays;
    const overtime = (Number(otRate) || 0) * (s.overtime_hours || 0);
    const net = base + overtime - (Number(deductions) || 0);
    salary = { perDay, earnedDays, base, overtime, net };
  }

  const attendancePct = report && report.workingDays > 0
    ? Math.round(((report.summary.present + report.summary.half_day * 0.5) / report.workingDays) * 100)
    : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-end no-print">
        <div><label className="label">Worker</label>
          <select className="input !w-56" value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
            <option value="">Select worker…</option>
            {workers.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.employee_id})</option>)}
          </select></div>
        <div><label className="label">Month</label>
          <input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
        <button className="btn-primary" onClick={generate}>Generate Report</button>
        {report && <button className="btn-secondary" onClick={() => window.print()}><Printer size={15} /> Print</button>}
      </div>

      {report && (
        <div className="print-area space-y-4">
          <div className="hidden print:block">
            <h2 className="text-lg font-bold">Attendance Report — {report.worker.name} ({report.month})</h2>
          </div>

          {/* Summary cards */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <SummaryCard label="Working Days" value={report.workingDays} />
            <SummaryCard label="Present" value={report.summary.present} color="text-green-600" />
            <SummaryCard label="Absent" value={report.summary.absent} color="text-red-500" />
            <SummaryCard label="Half Days" value={report.summary.half_day} color="text-amber-600" />
            <SummaryCard label="Attendance" value={`${attendancePct}%`} color="text-primary" />
          </div>

          {/* Day-by-day table */}
          <div className="card overflow-hidden">
            <table className="w-full">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr><th className="th">Date</th><th className="th">Status</th><th className="th">Check-in</th><th className="th">Check-out</th><th className="th text-center">OT</th><th className="th">Notes</th></tr>
              </thead>
              <tbody>
                {report.rows.length === 0 && <tr><td colSpan={6} className="td text-center py-8 text-slate-400">No attendance marked this month</td></tr>}
                {report.rows.map((r, i) => (
                  <tr key={r.id} className={`border-b border-slate-100 ${i % 2 ? 'bg-slate-50/60' : ''}`}>
                    <td className="td">{fmtDate(r.att_date)}</td>
                    <td className="td"><StatusBadge status={r.status} /></td>
                    <td className="td">{r.check_in || '—'}</td>
                    <td className="td">{r.check_out || '—'}</td>
                    <td className="td text-center">{r.overtime_hours || '—'}</td>
                    <td className="td text-slate-500">{r.notes || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Salary calculation */}
          <div className="card p-4">
            <h3 className="text-sm font-semibold text-slate-700 mb-3">Salary Calculation</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div><div className="label">Per day rate</div><div className="font-semibold">{money(salary.perDay)}</div></div>
              <div><div className="label">Paid days (P + ½HD + L)</div><div className="font-semibold">{salary.earnedDays}</div></div>
              <div className="no-print"><label className="label">OT rate / hour</label>
                <input type="number" min="0" className="input !py-1.5" value={otRate} onChange={(e) => setOtRate(e.target.value)} /></div>
              <div className="no-print"><label className="label">Deductions</label>
                <input type="number" min="0" className="input !py-1.5" value={deductions} onChange={(e) => setDeductions(e.target.value)} /></div>
            </div>
            <div className="flex flex-wrap items-center gap-6 mt-4 pt-3 border-t border-slate-100 text-sm">
              <span>Base: <b>{money(salary.base)}</b></span>
              <span>Overtime ({report.summary.overtime_hours} hrs): <b className="text-green-600">+{money(salary.overtime)}</b></span>
              <span>Deductions: <b className="text-red-500">−{money(deductions)}</b></span>
              <span className="text-base">Net payable: <b className="text-primary">{money(salary.net)}</b></span>
              <button className="btn-primary ml-auto no-print" onClick={() => navigate('/expenses')}>
                Create Salary Expense
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({ label, value, color = 'text-slate-700' }) {
  return (
    <div className="card p-3 text-center">
      <div className={`text-xl font-bold ${color}`}>{value}</div>
      <div className="text-xs text-slate-400">{label}</div>
    </div>
  );
}
