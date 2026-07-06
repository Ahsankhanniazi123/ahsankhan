import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { api, call } from '../../api';
import { setCurrency } from '../../utils/format';

const SettingsContext = createContext({ settings: {}, reload: () => {} });
export function useSettings() {
  return useContext(SettingsContext);
}

export default function AppShell() {
  const [collapsed, setCollapsed] = useState(false);
  const [settings, setSettings] = useState({});
  const navigate = useNavigate();

  const reload = useCallback(() => {
    call(api.get('/settings'))
      .then((s) => {
        setSettings(s);
        setCurrency(s.currency);
      })
      .catch(() => {});
  }, []);

  useEffect(() => { reload(); }, [reload]);

  // Global shortcut: F2 opens POS from anywhere
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'F2') {
        e.preventDefault();
        navigate('/pos');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  return (
    <SettingsContext.Provider value={{ settings, reload }}>
      <div className="flex h-screen overflow-hidden">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
        <div className="flex-1 flex flex-col min-w-0">
          <Topbar pharmacyName={settings.pharmacy_name} />
          <main className="flex-1 overflow-y-auto p-5">
            <Outlet />
          </main>
        </div>
      </div>
    </SettingsContext.Provider>
  );
}
