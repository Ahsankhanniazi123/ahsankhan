import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Banknote, TrendingUp, TrendingDown, PiggyBank, PackageX, ClipboardList, CalendarCheck,
  ShoppingCart, Pill, Boxes, PackagePlus, Users, Wallet, BarChart3, BookOpen, AlertTriangle
} from 'lucide-react';
import { api, call } from '../api';
import StatCard from '../components/ui/StatCard';
import { money, money0, num, fmtDateTime, fmtDate } from '../utils/format';
import { usePermission } from '../hooks/usePermission';
import { useAuth } from '../hooks/useAuth';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PAYMENT_COLORS = { cash: '#16a34a', card: '#2563eb', credit: '#d97706', ledger: '#9333ea' };

function WeeklyBarChart({ data }) {
  // Build the last 7 days, filling gaps with zero
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const row = data.find((r) => r.day === key);
    days.push({ key, label: DAY_LABELS[d.getDay()], total: row?.total || 0, isToday: i === 0 });
  }
  const max = Math.max(...days.map((d) => d.total), 1);
  const W = 320, H = 150, pad = 6, bw = (W - pad * 2) / 7;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
      {days.map((d, i) => {
        const h = Math.max(2, (d.total / max) * (H - 40));
        const x = pad + i * bw + bw * 0.15;
        return (
          <g key={d.key}>
            <rect x={x} y={H - 24 - h} width={bw * 0.7} height={h} rx="4"
                  fill={d.isToday ? '#2563EB' : '#bfdbfe'} />
            <text x={x + bw * 0.35} y={H - 10} textAnchor="middle" fontSize="10"
                  fill="currentColor" className={d.isToday ? 'text-primary font-bold' : 'text-slate-500'}>
              {d.label}
            </text>
            {d.total > 0 && (
              <text x={x + bw * 0.35} y={H - 29 - h} textAnchor="middle" fontSize="8.5" fill="currentColor" className="text-slate-600">
                {d.total >= 1000 ? `${Math.round(d.total / 1000)}k` : Math.round(d.total)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function DonutChart({ data }) {
  const total = data.reduce((a, d) => a + d.total, 0);
  const R = 52, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 140 140" className="w-32 h-32 shrink-0">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#f1f5f9" strokeWidth="20" />
        {total > 0 && data.map((d) => {
          const frac = d.total / total;
          const seg = (
            <circle key={d.payment_method} cx="70" cy="70" r={R} fill="none"
                    stroke={PAYMENT_COLORS[d.payment_method] || '#94a3b8'} strokeWidth="20"
                    strokeDasharray={`${frac * C} ${C}`} strokeDashoffset={-offset * C}
                    transform="rotate(-90 70 70)" />
          );
          offset += frac;
          return seg;
        })}
        <text x="70" y="67" textAnchor="middle" fontSize="11" fill="currentColor" className="text-slate-500">This month</text>
        <text x="70" y="82" textAnchor="middle" fontSize="12" fontWeight="700" fill="currentColor" className="text-slate-800">
          {total >= 100000 ? `${(total / 1000).toFixed(0)}k` : num(total)}
        </text>
      </svg>
      <div className="space-y-1.5 text-sm">
        {data.length === 0 && <div className="text-slate-400">No sales yet this month</div>}
        {data.map((d) => (
          <div key={d.payment_method} className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: PAYMENT_COLORS[d.payment_method] || '#94a3b8' }} />
            <span className="capitalize text-slate-600">{d.payment_method}</span>
            <span className="text-slate-400 text-xs ml-auto">{money(d.total)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TopMedsBars({ data }) {
  const max = Math.max(...data.map((d) => d.qty), 1);
  return (
    <div className="space-y-2.5">
      {data.length === 0 && <div className="text-sm text-slate-400">No sales yet this month</div>}
      {data.map((d) => (
        <div key={d.name}>
          <div className="flex justify-between text-xs mb-1">
            <span className="text-slate-600 truncate">{d.name}</span>
            <span className="text-slate-400 shrink-0 ml-2">{d.qty} sold</span>
          </div>
          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-primary rounded-full" style={{ width: `${(d.qty / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const { user } = useAuth();
  const canPos = usePermission('pos') !== 'none';

  const load = useCallback(() => {
    call(api.get('/dashboard/overview')).then(setData).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 60000); // live refresh
    return () => clearInterval(t);
  }, [load]);

  if (error) return <div className="card p-8 text-center text-red-500">{error}</div>;
  if (!data) return <div className="card p-8 text-center text-slate-400">Loading dashboard…</div>;

  const { kpis, weeklySales, paymentBreakdown, topMedicines, alerts, balances, recentSales, orderPipeline, activityFeed } = data;
  const trend = kpis.trendPercent;

  const quickActions = [
    { label: 'New Sale (F2)', icon: ShoppingCart, to: '/pos', module: 'pos' },
    { label: 'Add Medicine', icon: Pill, to: '/medicines', module: 'medicines' },
    { label: 'Stock In', icon: Boxes, to: '/stock', module: 'stock' },
    { label: 'New Purchase', icon: PackagePlus, to: '/purchases', module: 'purchases' },
    { label: 'Customers', icon: Users, to: '/customers', module: 'customers' },
    { label: 'Add Expense', icon: Wallet, to: '/expenses', module: 'expenses' },
    { label: 'Client Ledger', icon: BookOpen, to: '/ledger', module: 'client_ledger' },
    { label: 'Reports', icon: BarChart3, to: '/reports', module: 'reports' }
  ].filter((a) => user.role === 'admin' || (user.permissions?.[a.module] || 'none') !== 'none');

  return (
    <div className="space-y-5">
      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-4">
        <StatCard icon={Banknote} color="green" label="Today's Revenue" value={money0(kpis.todayRevenue)}
          sub={trend != null && (
            <span className={`inline-flex items-center gap-1 ${trend >= 0 ? 'text-green-600' : 'text-red-500'}`}>
              {trend >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{Math.abs(trend)}% vs yesterday
            </span>
          )} />
        <StatCard icon={TrendingUp} color="blue" label="Month Sales" value={money0(kpis.monthSales)} />
        <StatCard icon={PiggyBank} color={kpis.netProfit >= 0 ? 'green' : 'red'} label="Net Profit (month)" value={money0(kpis.netProfit)} />
        <StatCard icon={PackageX} color="red" label="Low Stock Items" value={kpis.lowStockCount} onClick={() => navigate('/stock')} />
        <StatCard icon={ClipboardList} color="yellow" label="Pending Sales Orders" value={kpis.pendingOrders} onClick={() => navigate('/sales-orders')} />
        <StatCard icon={CalendarCheck} color="purple" label="Today's Attendance"
          value={`${kpis.attendance.present}/${kpis.attendance.total_workers}`} onClick={() => navigate('/attendance')} />
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-2">Weekly Sales</h3>
          <WeeklyBarChart data={weeklySales} />
        </div>
        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-2">Payment Methods</h3>
          <DonutChart data={paymentBreakdown} />
        </div>
        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-3">Top 5 Best Sellers</h3>
          <TopMedsBars data={topMedicines} />
        </div>
      </div>

      {/* Quick actions */}
      <div className="card p-4">
        <h3 className="text-sm font-semibold text-slate-700 mb-3">Quick Actions</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
          {quickActions.map(({ label, icon: Icon, to }) => (
            <button key={label} onClick={() => navigate(to)}
              className="flex flex-col items-center gap-1.5 rounded-lg border border-slate-200 py-3 px-2 text-xs text-slate-600 hover:border-primary hover:text-primary hover:bg-blue-50/50 transition-colors">
              <Icon size={19} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Alerts + balances */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-3 flex items-center gap-2">
            <AlertTriangle size={15} className="text-red-500" /> Stock &amp; Expiry Alerts
          </h3>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <AlertList title={`Out of stock (${alerts.outOfStock.length})`} color="text-red-600"
              items={alerts.outOfStock.map((m) => ({ id: m.id, label: m.name }))} />
            <AlertList title={`Low stock (${alerts.lowStock.length})`} color="text-amber-600"
              items={alerts.lowStock.map((m) => ({ id: m.id, label: `${m.name} — ${m.qty} left` }))} />
            <AlertList title={`Expiring in 7 days (${alerts.expiring7.length})`} color="text-red-600"
              items={alerts.expiring7.map((s) => ({ id: s.id, label: `${s.name} (${s.batch_no}) — ${fmtDate(s.expiry_date)}` }))} />
            <AlertList title={`Expiring in 30 days (${alerts.expiring30.length})`} color="text-amber-600"
              items={alerts.expiring30.map((s) => ({ id: s.id, label: `${s.name} (${s.batch_no}) — ${fmtDate(s.expiry_date)}` }))} />
          </div>
        </div>

        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-3">Customer Balances</h3>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <div className="text-xs font-semibold text-green-600 uppercase mb-1.5">In Credit</div>
              {balances.topCredit.length === 0 && <div className="text-slate-400 text-xs">None</div>}
              {balances.topCredit.map((c) => (
                <div key={c.id} className="flex justify-between py-1 border-b border-slate-50 last:border-0">
                  <span className="text-slate-600 truncate">{c.name}</span>
                  <span className="text-green-600 font-medium shrink-0 ml-2">{money(c.balance)}</span>
                </div>
              ))}
            </div>
            <div>
              <div className="text-xs font-semibold text-red-600 uppercase mb-1.5">Outstanding Debt</div>
              {balances.topDebt.length === 0 && <div className="text-slate-400 text-xs">None</div>}
              {balances.topDebt.map((c) => (
                <div key={c.id} className="flex justify-between py-1 border-b border-slate-50 last:border-0">
                  <span className="text-slate-600 truncate">{c.name}</span>
                  <span className="text-red-600 font-medium shrink-0 ml-2">{money(Math.abs(c.balance))}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-2">Recent Sales</h3>
          {recentSales.length === 0 && <div className="text-sm text-slate-400">No sales yet</div>}
          {recentSales.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-1.5 border-b border-slate-50 last:border-0 text-sm">
              <div className="min-w-0">
                <div className="text-slate-700 font-medium">{s.invoice_no}</div>
                <div className="text-xs text-slate-400 truncate">{s.customer_name} · {fmtDateTime(s.created_at)}</div>
              </div>
              <div className="text-right shrink-0 ml-2">
                <div className="font-semibold text-slate-700">{money(s.net_amount)}</div>
                <div className="text-xs capitalize text-slate-400">{s.payment_method}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-3">Sales Orders Pipeline</h3>
          {['draft', 'confirmed', 'processing', 'dispatched'].map((st) => (
            <div key={st} className="flex items-center justify-between py-2 border-b border-slate-50 last:border-0">
              <span className="capitalize text-sm text-slate-600">{st}</span>
              <span className="text-sm font-bold text-slate-700 bg-slate-100 rounded-full px-2.5 py-0.5">{orderPipeline[st] || 0}</span>
            </div>
          ))}
        </div>

        <div className="card p-4">
          <h3 className="text-sm font-semibold text-slate-700 mb-2">Live Activity</h3>
          <div className="space-y-1.5 text-xs">
            {activityFeed.length === 0 && <div className="text-sm text-slate-400">No activity yet</div>}
            {activityFeed.map((a) => (
              <div key={a.id} className="flex items-start gap-2 py-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 shrink-0" />
                <div className="min-w-0">
                  <span className="text-slate-700 font-medium">{a.username}</span>{' '}
                  <span className="text-slate-500">{a.action.replaceAll('_', ' ').toLowerCase()}</span>
                  {a.record_label && <span className="text-slate-400"> — {a.record_label}</span>}
                  <div className="text-slate-300">{fmtDateTime(a.created_at)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function AlertList({ title, color, items }) {
  return (
    <div>
      <div className={`text-xs font-semibold uppercase mb-1.5 ${color}`}>{title}</div>
      {items.length === 0 && <div className="text-slate-400 text-xs">None</div>}
      <div className="space-y-1">
        {items.slice(0, 5).map((i) => (
          <div key={i.id} className="text-xs text-slate-600 truncate">{i.label}</div>
        ))}
      </div>
    </div>
  );
}
