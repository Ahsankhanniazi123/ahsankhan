const MAP = {
  // sales orders
  draft: 'bg-slate-100 text-slate-600',
  confirmed: 'bg-blue-100 text-blue-700',
  processing: 'bg-amber-100 text-amber-700',
  dispatched: 'bg-purple-100 text-purple-700',
  delivered: 'bg-green-100 text-green-700',
  cancelled: 'bg-red-100 text-red-700',
  // purchases
  pending: 'bg-amber-100 text-amber-700',
  received: 'bg-green-100 text-green-700',
  // attendance
  present: 'bg-green-100 text-green-700',
  absent: 'bg-red-100 text-red-700',
  half_day: 'bg-amber-100 text-amber-700',
  leave: 'bg-blue-100 text-blue-700',
  holiday: 'bg-purple-100 text-purple-700',
  off: 'bg-slate-100 text-slate-600',
  // payment methods
  cash: 'bg-green-100 text-green-700',
  card: 'bg-blue-100 text-blue-700',
  credit: 'bg-amber-100 text-amber-700',
  ledger: 'bg-purple-100 text-purple-700',
  // generic
  active: 'bg-green-100 text-green-700',
  left: 'bg-slate-100 text-slate-600'
};

export default function StatusBadge({ status, label }) {
  const cls = MAP[status] || 'bg-slate-100 text-slate-600';
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${cls}`}>
      {label || String(status || '').replace('_', ' ')}
    </span>
  );
}
