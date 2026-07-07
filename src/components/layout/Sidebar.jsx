import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard, ShoppingCart, Pill, Boxes, PackagePlus, Truck, Users, BookOpen,
  Wallet, Contact, CalendarCheck, ClipboardList, FolderOpen, BarChart3, History,
  UserCog, Settings, ChevronsLeft, ChevronsRight, Cross, ReceiptText, CalendarClock
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, module: 'dashboard', end: true },
  { to: '/pos', label: 'Point of Sale', icon: ShoppingCart, module: 'pos' },
  { to: '/sales-history', label: 'Sales History', icon: ReceiptText, module: 'pos' },
  { to: '/day-close', label: 'Day Close', icon: CalendarClock, module: 'pos' },
  { to: '/medicines', label: 'Medicines', icon: Pill, module: 'medicines' },
  { to: '/stock', label: 'Stock', icon: Boxes, module: 'stock' },
  { to: '/purchases', label: 'Purchases', icon: PackagePlus, module: 'purchases' },
  { to: '/suppliers', label: 'Suppliers', icon: Truck, module: 'suppliers' },
  { to: '/customers', label: 'Customers', icon: Users, module: 'customers' },
  { to: '/ledger', label: 'Client Ledger', icon: BookOpen, module: 'client_ledger' },
  { to: '/expenses', label: 'Expenses', icon: Wallet, module: 'expenses' },
  { to: '/workers', label: 'Workers', icon: Contact, module: 'workers' },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck, module: 'attendance' },
  { to: '/sales-orders', label: 'Sales Orders', icon: ClipboardList, module: 'sales_orders' },
  { to: '/files', label: 'File Manager', icon: FolderOpen, module: 'file_manager' },
  { to: '/reports', label: 'Reports', icon: BarChart3, module: 'reports' },
  { to: '/logs', label: 'Activity Logs', icon: History, module: 'activity_logs', adminOnly: true },
  { to: '/users', label: 'User Management', icon: UserCog, module: 'users', adminOnly: true },
  { to: '/settings', label: 'Settings', icon: Settings, module: 'settings', adminOnly: true }
];

export default function Sidebar({ collapsed, onToggle }) {
  const { user } = useAuth();
  if (!user) return null;

  const visible = NAV.filter((item) => {
    if (user.role === 'admin') return true;
    if (item.adminOnly) return false;
    if (item.module === 'dashboard') return true;
    return (user.permissions?.[item.module] || 'none') !== 'none';
  });

  return (
    <aside className={`bg-sidebar text-white flex flex-col h-full transition-all duration-200 no-print ${collapsed ? 'w-16' : 'w-60'}`}>
      <div className="flex items-center justify-between px-4 h-16 border-b border-white/10 shrink-0">
        {!collapsed && (
          <div className="flex items-center gap-2 font-bold text-lg tracking-tight">
            <Cross size={20} className="text-blue-400" />
            MedPOS
          </div>
        )}
        <button onClick={onToggle} className="text-slate-400 hover:text-white p-1" title={collapsed ? 'Expand' : 'Collapse'}>
          {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto py-3 space-y-0.5 px-2">
        {visible.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            title={collapsed ? label : undefined}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                isActive ? 'bg-primary text-white font-medium' : 'text-slate-300 hover:bg-white/10 hover:text-white'
              } ${collapsed ? 'justify-center' : ''}`
            }
          >
            <Icon size={18} className="shrink-0" />
            {!collapsed && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}

export { NAV };
