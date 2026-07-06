import { useState, useEffect, useCallback } from 'react';
import { Plus, KeyRound, Power, Pencil, ShieldCheck } from 'lucide-react';
import { api, call } from '../api';
import { useToast } from '../hooks/useToast';
import { useAuth } from '../hooks/useAuth';
import Modal from '../components/ui/Modal';
import { fmtDateTime } from '../utils/format';

const MODULE_LABELS = {
  pos: 'Point of Sale', medicines: 'Medicines', stock: 'Stock', purchases: 'Purchases',
  suppliers: 'Suppliers', customers: 'Customers', client_ledger: 'Client Ledger', expenses: 'Expenses',
  workers: 'Workers', attendance: 'Attendance', sales_orders: 'Sales Orders',
  file_manager: 'File Manager', reports: 'Reports'
};

export default function Users() {
  const toast = useToast();
  const { user: me } = useAuth();
  const [rows, setRows] = useState([]);
  const [modules, setModules] = useState([]);
  const [editing, setEditing] = useState(null); // { id?, form }
  const [resetting, setResetting] = useState(null);

  const load = useCallback(() => {
    call(api.get('/users')).then((d) => { setRows(d.rows); setModules(d.modules); }).catch((e) => toast.error(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const toggleActive = async (u) => {
    try {
      await call(api.post(`/users/${u.id}/toggle-active`));
      toast.success(`${u.username} ${u.is_active ? 'disabled' : 'enabled'}`);
      load();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button className="btn-primary" onClick={() => setEditing({ form: { full_name: '', username: '', password: '', role: 'custom', is_sales_rep: false, permissions: {} } })}>
          <Plus size={16} /> Create User
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {rows.map((u) => (
          <div key={u.id} className={`card p-4 ${!u.is_active ? 'opacity-60' : ''}`}>
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold text-white ${u.role === 'admin' ? 'bg-purple-500' : 'bg-primary'}`}>
                  {u.full_name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="font-semibold text-slate-700">{u.full_name}</div>
                  <div className="text-xs text-slate-400">@{u.username} · since {fmtDateTime(u.created_at)}</div>
                </div>
              </div>
              {u.role === 'admin'
                ? <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full bg-purple-100 text-purple-700"><ShieldCheck size={12} /> Admin</span>
                : <span className="text-xs font-semibold px-2 py-1 rounded-full bg-slate-100 text-slate-600">{u.is_sales_rep ? 'Sales Rep' : 'Custom'}</span>}
            </div>
            {u.role !== 'admin' && (
              <div className="mt-3 flex flex-wrap gap-1">
                {Object.entries(u.permissions).filter(([, v]) => v !== 'none').map(([m, v]) => (
                  <span key={m} className={`text-[10px] px-1.5 py-0.5 rounded ${v === 'full' ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
                    {MODULE_LABELS[m] || m}{v === 'read_only' ? ' (read)' : ''}
                  </span>
                ))}
                {Object.values(u.permissions).every((v) => v === 'none') && <span className="text-xs text-slate-400">No module access</span>}
              </div>
            )}
            <div className="mt-3 pt-3 border-t border-slate-100 flex gap-1">
              <button className="btn-ghost !py-1 !px-2 text-xs" onClick={() => setEditing({ id: u.id, form: { full_name: u.full_name, role: u.role, is_sales_rep: !!u.is_sales_rep, permissions: { ...u.permissions } } })}>
                <Pencil size={13} /> Edit
              </button>
              <button className="btn-ghost !py-1 !px-2 text-xs" onClick={() => setResetting(u)}><KeyRound size={13} /> Reset Password</button>
              {u.id !== me.id && (
                <button className={`btn-ghost !py-1 !px-2 text-xs ml-auto ${u.is_active ? 'text-red-500' : 'text-green-600'}`} onClick={() => toggleActive(u)}>
                  <Power size={13} /> {u.is_active ? 'Disable' : 'Enable'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <UserFormModal editing={editing} setEditing={setEditing} modules={modules} toast={toast} onSaved={load} />
      <ResetPasswordModal user={resetting} onClose={() => setResetting(null)} toast={toast} />
    </div>
  );
}

function UserFormModal({ editing, setEditing, modules, toast, onSaved }) {
  const [busy, setBusy] = useState(false);
  if (!editing) return null;
  const f = editing.form;
  const setF = (patch) => setEditing({ ...editing, form: { ...f, ...patch } });
  const setPerm = (m, level) => setF({ permissions: { ...f.permissions, [m]: level } });

  const save = async () => {
    setBusy(true);
    try {
      if (editing.id) {
        await call(api.put(`/users/${editing.id}`, f));
        toast.success('User updated');
      } else {
        await call(api.post('/users', f));
        toast.success('User created');
      }
      setEditing(null); onSaved();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open title={editing.id ? `Edit User — ${f.full_name}` : 'Create User'} onClose={() => setEditing(null)} size="lg"
      footer={<><button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save User'}</button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div><label className="label">Full name *</label>
            <input className="input" value={f.full_name} onChange={(e) => setF({ full_name: e.target.value })} autoFocus /></div>
          {!editing.id && (
            <>
              <div><label className="label">Username *</label>
                <input className="input" value={f.username} onChange={(e) => setF({ username: e.target.value })} /></div>
              <div><label className="label">Password * (min 6 chars)</label>
                <input className="input" type="password" value={f.password} onChange={(e) => setF({ password: e.target.value })} /></div>
            </>
          )}
          <div><label className="label">Role</label>
            <select className="input" value={f.role} onChange={(e) => setF({ role: e.target.value })}>
              <option value="custom">Custom (per-module permissions)</option>
              <option value="admin">Admin (full access)</option>
            </select></div>
          {f.role === 'custom' && (
            <label className="flex items-center gap-2 text-sm text-slate-600 mt-5">
              <input type="checkbox" className="w-4 h-4 accent-blue-600" checked={!!f.is_sales_rep} onChange={(e) => setF({ is_sales_rep: e.target.checked })} />
              Sales rep (own sales orders + read-only medicines)
            </label>
          )}
        </div>

        {f.role === 'custom' ? (
          <div>
            <label className="label">Module permissions</label>
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
              {modules.map((m) => {
                const locked = f.is_sales_rep && m === 'sales_orders';
                const level = locked ? 'full' : f.permissions[m] || 'none';
                return (
                  <div key={m} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span className="text-slate-600">{MODULE_LABELS[m] || m}{locked && <span className="text-xs text-slate-400"> (auto for reps)</span>}</span>
                    <div className="flex gap-1">
                      {['none', 'read_only', 'full'].map((l) => (
                        <button key={l} disabled={locked} onClick={() => setPerm(m, l)}
                          className={`text-xs px-2.5 py-1 rounded-full capitalize ${level === l
                            ? l === 'full' ? 'bg-green-500 text-white' : l === 'read_only' ? 'bg-amber-500 text-white' : 'bg-slate-400 text-white'
                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'} disabled:opacity-60`}>
                          {l.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-slate-400 mt-2">Activity Logs, User Management and Settings are admin-only and can never be granted here.</p>
          </div>
        ) : (
          <p className="text-sm text-slate-500 bg-purple-50 rounded-lg px-3 py-2">Admin role has hard-coded full access to every module including Settings, User Management and Activity Logs.</p>
        )}
      </div>
    </Modal>
  );
}

function ResetPasswordModal({ user, onClose, toast }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPassword(''); }, [user]);
  if (!user) return null;
  const save = async () => {
    setBusy(true);
    try {
      await call(api.post(`/users/${user.id}/reset-password`, { password }));
      toast.success(`Password reset for ${user.username} — they must change it at next login`);
      onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <Modal open title={`Reset password — ${user.username}`} onClose={onClose} size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || password.length < 6}>{busy ? 'Saving…' : 'Reset Password'}</button></>}>
      <div><label className="label">New password (min 6 chars)</label>
        <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></div>
    </Modal>
  );
}
