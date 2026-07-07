import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import { usePermission } from './hooks/usePermission';
import AppShell from './components/layout/AppShell';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import POS from './pages/POS';
import SalesHistory from './pages/SalesHistory';
import DayClose from './pages/DayClose';
import Medicines from './pages/Medicines';
import Stock from './pages/Stock';
import Purchases from './pages/Purchases';
import Suppliers from './pages/Suppliers';
import Customers from './pages/Customers';
import ClientLedger from './pages/ClientLedger';
import Expenses from './pages/Expenses';
import Workers from './pages/Workers';
import Attendance from './pages/Attendance';
import SalesOrders from './pages/SalesOrders';
import FileManager from './pages/FileManager';
import Reports from './pages/Reports';
import ActivityLogs from './pages/ActivityLogs';
import UsersPage from './pages/Users';
import Settings from './pages/Settings';

function Guard({ module, children }) {
  const level = usePermission(module);
  if (level === 'none') {
    return (
      <div className="card p-10 text-center text-slate-500">
        You don't have permission to access this module.
      </div>
    );
  }
  return children;
}

export default function App() {
  const { user } = useAuth();

  if (!user) return <Login />;
  if (user.mustChangePassword) return <Login forceChange />;

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/pos" element={<Guard module="pos"><POS /></Guard>} />
        <Route path="/sales-history" element={<Guard module="pos"><SalesHistory /></Guard>} />
        <Route path="/day-close" element={<Guard module="pos"><DayClose /></Guard>} />
        <Route path="/medicines" element={<Guard module="medicines"><Medicines /></Guard>} />
        <Route path="/stock" element={<Guard module="stock"><Stock /></Guard>} />
        <Route path="/purchases" element={<Guard module="purchases"><Purchases /></Guard>} />
        <Route path="/suppliers" element={<Guard module="suppliers"><Suppliers /></Guard>} />
        <Route path="/customers" element={<Guard module="customers"><Customers /></Guard>} />
        <Route path="/ledger" element={<Guard module="client_ledger"><ClientLedger /></Guard>} />
        <Route path="/expenses" element={<Guard module="expenses"><Expenses /></Guard>} />
        <Route path="/workers" element={<Guard module="workers"><Workers /></Guard>} />
        <Route path="/attendance" element={<Guard module="attendance"><Attendance /></Guard>} />
        <Route path="/sales-orders" element={<Guard module="sales_orders"><SalesOrders /></Guard>} />
        <Route path="/files" element={<Guard module="file_manager"><FileManager /></Guard>} />
        <Route path="/reports" element={<Guard module="reports"><Reports /></Guard>} />
        <Route path="/logs" element={<Guard module="activity_logs"><ActivityLogs /></Guard>} />
        <Route path="/users" element={<Guard module="users"><UsersPage /></Guard>} />
        <Route path="/settings" element={<Guard module="settings"><Settings /></Guard>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
