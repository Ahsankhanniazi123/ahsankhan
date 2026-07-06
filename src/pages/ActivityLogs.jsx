import { useState, useEffect, useCallback } from 'react';
import { Download, Trash2, Activity, Users as UsersIcon, Clock } from 'lucide-react';
import { api, call, getApiBase, getToken } from '../api';
import { useToast } from '../hooks/useToast';
import Table from '../components/ui/Table';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import StatCard from '../components/ui/StatCard';
import { fmtDateTime } from '../utils/format';

const ACTION_COLORS = {
  LOGIN: 'bg-blue-100 text-blue-700', LOGOUT: 'bg-slate-100 text-slate-600',
  SALE_CREATED: 'bg-green-100 text-green-700', SALE_DELETED: 'bg-red-100 text-red-700',
  STOCK_ADDED: 'bg-green-100 text-green-700', STOCK_ADJUSTED: 'bg-amber-100 text-amber-700',
  LEDGER_CREDIT: 'bg-green-100 text-green-700', LEDGER_DEBIT: 'bg-red-100 text-red-700',
  FILE_DELETED: 'bg-red-100 text-red-700', EXPENSE_DELETED: 'bg-red-100 text-red-700',
  MEDICINE_DELETED: 'bg-red-100 text-red-700'
};
const actionColor = (a) =>
  ACTION_COLORS[a] || (a.endsWith('CREATED') || a.endsWith('MARKED') || a.endsWith('UPLOADED') || a.endsWith('RECEIVED')
    ? 'bg-green-100 text-green-700'
    : a.endsWith('UPDATED') || a.endsWith('CHANGED') ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600');

export default function ActivityLogs() {
  const toast = useToast();
  const [summary, setSummary] = useState(null);
  const [data, setData] = useState({ rows: [], total: 0 });
  const [filters, setFilters] = useState({ from: '', to: '', user: '', module: '', action: '', q: '' });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);
  const [purging, setPurging] = useState(false);
  const [purgeDays, setPurgeDays] = useState('90');

  const loadSummary = useCallback(() => {
    call(api.get('/logs/summary')).then(setSummary).catch((e) => toast.error(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback(() => {
    setLoading(true);
    call(api.get('/logs', { params: { ...filters, page } }))
      .then(setData).catch((e) => toast.error(e.message)).finally(() => setLoading(false));
  }, [filters, page]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadSummary(); }, [loadSummary]);
  useEffect(() => { load(); }, [load]);

  const purge = async () => {
    try {
      const res = await call(api.delete('/logs/purge', { params: { days: purgeDays } }));
      toast.success(`Deleted ${res.deleted} old log entries`);
      setPurging(false); load(); loadSummary();
    } catch (err) { toast.error(err.message); setPurging(false); }
  };

  const setFilter = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-4">
        <StatCard icon={Activity} color="blue" label="Actions Today" value={summary?.today ?? '—'} />
        <StatCard icon={UsersIcon} color="green" label="Active Users Today" value={summary?.activeUsers ?? '—'} />
        <StatCard icon={Clock} color="slate" label="Last Action"
          value={summary?.last ? summary.last.action.replaceAll('_', ' ') : '—'}
          sub={summary?.last ? `${summary.last.username} · ${fmtDateTime(summary.last.created_at)}` : ''} />
      </div>

      <div className="flex flex-wrap gap-2 items-end">
        <div><label className="label">From</label><input type="date" className="input !w-40" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} /></div>
        <div><label className="label">To</label><input type="date" className="input !w-40" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} /></div>
        <div><label className="label">User</label>
          <select className="input !w-36" value={filters.user} onChange={(e) => setFilter('user', e.target.value)}>
            <option value="">All</option>{(summary?.users || []).map((u) => <option key={u} value={u}>{u}</option>)}
          </select></div>
        <div><label className="label">Module</label>
          <select className="input !w-40" value={filters.module} onChange={(e) => setFilter('module', e.target.value)}>
            <option value="">All</option>{(summary?.modules || []).map((m) => <option key={m} value={m}>{m}</option>)}
          </select></div>
        <div><label className="label">Action</label>
          <select className="input !w-48" value={filters.action} onChange={(e) => setFilter('action', e.target.value)}>
            <option value="">All</option>{(summary?.actions || []).map((a) => <option key={a} value={a}>{a}</option>)}
          </select></div>
        <div className="flex-1 min-w-[140px]"><label className="label">Search</label>
          <input className="input" placeholder="Record label…" value={filters.q} onChange={(e) => setFilter('q', e.target.value)} /></div>
        <a className="btn-secondary" href={`${getApiBase()}/logs/export?from=${filters.from}&to=${filters.to}&token=${getToken()}`}>
          <Download size={15} /> Export CSV</a>
        <button className="btn-danger" onClick={() => setPurging(true)}><Trash2 size={15} /> Purge Old</button>
      </div>

      <Table loading={loading} rows={data.rows} total={data.total} page={page} onPage={setPage} onRowClick={setDetail}
        emptyText="No log entries match"
        columns={[
          { key: 'created_at', label: 'Timestamp', render: (r) => fmtDateTime(r.created_at) },
          { key: 'username', label: 'User', render: (r) => <span className="font-medium text-slate-700">{r.username}</span> },
          { key: 'action', label: 'Action', render: (r) => (
            <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${actionColor(r.action)}`}>{r.action.replaceAll('_', ' ')}</span>
          ) },
          { key: 'module', label: 'Module' },
          { key: 'record_label', label: 'Record', render: (r) => <span className="text-slate-500">{r.record_label || r.record_id || '—'}</span> }
        ]} />

      {/* Diff detail modal */}
      <Modal open={!!detail} title={detail ? `${detail.action.replaceAll('_', ' ')} — ${detail.username}` : ''} onClose={() => setDetail(null)} size="lg"
        footer={<button className="btn-secondary" onClick={() => setDetail(null)}>Close</button>}>
        {detail && (
          <div className="space-y-3 text-sm">
            <div className="flex gap-6 text-slate-500">
              <span>Module: <b className="text-slate-700">{detail.module}</b></span>
              <span>Record: <b className="text-slate-700">{detail.record_label || detail.record_id || '—'}</b></span>
              <span>{fmtDateTime(detail.created_at)}</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="label text-red-500">Before</div>
                <pre className="bg-red-50 border border-red-100 rounded-lg p-3 text-xs overflow-auto max-h-72 whitespace-pre-wrap">
                  {detail.old_value ? JSON.stringify(JSON.parse(detail.old_value), null, 2) : '—'}
                </pre>
              </div>
              <div>
                <div className="label text-green-600">After</div>
                <pre className="bg-green-50 border border-green-100 rounded-lg p-3 text-xs overflow-auto max-h-72 whitespace-pre-wrap">
                  {detail.new_value ? JSON.stringify(JSON.parse(detail.new_value), null, 2) : '—'}
                </pre>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog open={purging} title="Purge old logs"
        message={
          <span>
            Delete all log entries older than{' '}
            <input className="input !inline-block !w-20 !py-0.5 mx-1" type="number" min="1" value={purgeDays} onChange={(e) => setPurgeDays(e.target.value)} />
            days? This cannot be undone.
          </span>
        }
        confirmText="Purge" onConfirm={purge} onCancel={() => setPurging(false)} />
    </div>
  );
}
