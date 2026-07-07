import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, LogOut, AlertTriangle, CalendarClock, ClipboardList, Moon, Sun } from 'lucide-react';
import { api, call } from '../../api';
import { useAuth } from '../../hooks/useAuth';
import { fmtDate } from '../../utils/format';
import { NAV } from './Sidebar';

export default function Topbar({ pharmacyName }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [now, setNow] = useState(new Date());
  const [bellOpen, setBellOpen] = useState(false);
  const [notif, setNotif] = useState({ count: 0, lowStock: [], expiring: [], pendingOrders: [] });
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const bellRef = useRef(null);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('medpos-theme', next ? 'dark' : 'light');
  };

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      call(api.get('/dashboard/notifications'))
        .then((d) => { if (alive) setNotif(d); })
        .catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  useEffect(() => {
    const onClick = (e) => {
      if (bellRef.current && !bellRef.current.contains(e.target)) setBellOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const current = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to) && n.to !== '/'))
    || NAV[0];

  return (
    <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-5 shrink-0 no-print">
      <div className="text-sm text-slate-600">
        <span className="font-semibold text-slate-800">{pharmacyName || 'My Pharmacy'}</span>
        <span className="mx-2 text-slate-300">|</span>
        <span>{current.label}</span>
      </div>

      <div className="flex items-center gap-4">
        <div className="text-xs text-slate-500 text-right hidden md:block">
          <div>{fmtDate(now.toISOString().slice(0, 10))}</div>
          <div>{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
        </div>

        <button className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" onClick={toggleTheme}
          title={dark ? 'Switch to light mode' : 'Switch to dark mode'}>
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <div className="relative" ref={bellRef}>
          <button className="relative p-2 rounded-lg hover:bg-slate-100 text-slate-500" onClick={() => setBellOpen((o) => !o)}>
            <Bell size={19} />
            {notif.count > 0 && (
              <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[17px] h-[17px] flex items-center justify-center px-1">
                {notif.count > 99 ? '99+' : notif.count}
              </span>
            )}
          </button>
          {bellOpen && (
            <div className="absolute right-0 mt-2 w-96 card shadow-lg z-40 max-h-[70vh] overflow-y-auto">
              <div className="px-4 py-3 border-b border-slate-100 font-semibold text-sm text-slate-700">
                Notifications ({notif.count})
              </div>
              {notif.count === 0 && <div className="px-4 py-6 text-sm text-slate-400 text-center">All clear — no alerts</div>}
              {notif.lowStock.length > 0 && (
                <div className="px-4 py-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-red-600 uppercase mb-1"><AlertTriangle size={13} /> Low stock</div>
                  {notif.lowStock.map((m) => (
                    <div key={m.id} className="text-sm text-slate-600 py-0.5 flex justify-between">
                      <span className="truncate">{m.name}</span>
                      <span className="text-red-600 font-medium shrink-0 ml-2">{m.qty} left</span>
                    </div>
                  ))}
                </div>
              )}
              {notif.expiring.length > 0 && (
                <div className="px-4 py-2 border-t border-slate-100">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 uppercase mb-1"><CalendarClock size={13} /> Expiring soon</div>
                  {notif.expiring.map((s) => (
                    <div key={s.id} className="text-sm text-slate-600 py-0.5 flex justify-between">
                      <span className="truncate">{s.name} <span className="text-slate-400">({s.batch_no})</span></span>
                      <span className="text-amber-600 shrink-0 ml-2">{fmtDate(s.expiry_date)}</span>
                    </div>
                  ))}
                </div>
              )}
              {notif.pendingOrders.length > 0 && (
                <div className="px-4 py-2 border-t border-slate-100">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 uppercase mb-1"><ClipboardList size={13} /> Pending orders</div>
                  {notif.pendingOrders.map((o) => (
                    <div key={o.id} className="text-sm text-slate-600 py-0.5 flex justify-between cursor-pointer hover:text-primary"
                         onClick={() => { setBellOpen(false); navigate('/sales-orders'); }}>
                      <span className="truncate">{o.order_no} — {o.customer_name}</span>
                      <span className="capitalize text-slate-400 shrink-0 ml-2">{o.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 pl-3 border-l border-slate-200">
          <div className="w-9 h-9 rounded-full bg-primary text-white flex items-center justify-center font-semibold text-sm">
            {(user?.fullName || '?').charAt(0).toUpperCase()}
          </div>
          <div className="text-sm leading-tight hidden sm:block">
            <div className="font-medium text-slate-800">{user?.fullName}</div>
            <div className="text-xs text-slate-400 capitalize">{user?.role === 'admin' ? 'Administrator' : user?.isSalesRep ? 'Sales Rep' : 'User'}</div>
          </div>
          <button onClick={logout} className="p-2 rounded-lg hover:bg-slate-100 text-slate-500" title="Logout">
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </header>
  );
}
