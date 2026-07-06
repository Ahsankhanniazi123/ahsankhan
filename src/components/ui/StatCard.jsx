const COLORS = {
  blue: 'bg-blue-100 text-blue-600',
  green: 'bg-green-100 text-green-600',
  red: 'bg-red-100 text-red-600',
  yellow: 'bg-amber-100 text-amber-600',
  purple: 'bg-purple-100 text-purple-600',
  slate: 'bg-slate-100 text-slate-600'
};

export default function StatCard({ icon: Icon, color = 'blue', label, value, sub, onClick }) {
  return (
    <div className={`card p-4 flex items-center gap-3 ${onClick ? 'cursor-pointer hover:shadow-md transition-shadow' : ''}`} onClick={onClick}>
      <div className={`w-11 h-11 rounded-lg flex items-center justify-center shrink-0 ${COLORS[color] || COLORS.blue}`}>
        {Icon && <Icon size={22} />}
      </div>
      <div className="min-w-0">
        <div className="text-lg font-bold text-slate-800 truncate">{value}</div>
        <div className="text-xs text-slate-500">{label}</div>
        {sub && <div className="text-xs mt-0.5">{sub}</div>}
      </div>
    </div>
  );
}
