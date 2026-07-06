import { useState, useEffect } from 'react';
import { Save, Upload, KeyRound } from 'lucide-react';
import { api, call, getApiBase, getToken } from '../api';
import { useToast } from '../hooks/useToast';
import { useAuth } from '../hooks/useAuth';
import { useSettings } from '../components/layout/AppShell';
import Modal from '../components/ui/Modal';

const FIELDS = [
  ['pharmacy_name', 'Pharmacy name'],
  ['owner_name', 'Owner name'],
  ['address_line1', 'Address line 1'],
  ['address_line2', 'Address line 2'],
  ['cell_no', 'Cell no'],
  ['ntn', 'NTN'],
  ['dsl_no', 'DSL / licence no'],
  ['invoice_prefix', 'Invoice prefix'],
  ['tax_percent', 'Tax percentage'],
  ['low_stock_threshold', 'Low stock threshold'],
  ['currency', 'Currency symbol']
];

export default function Settings() {
  const toast = useToast();
  const { changePassword } = useAuth();
  const { settings, reload } = useSettings();
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);

  useEffect(() => { setForm(settings); }, [settings]);

  const save = async () => {
    setBusy(true);
    try {
      await call(api.put('/settings', form));
      toast.success('Settings saved');
      reload();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  const uploadLogo = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('logo', file);
    try {
      await call(api.post('/settings/logo', fd));
      toast.success('Logo uploaded');
      reload();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="max-w-3xl space-y-4">
      <div className="card p-5">
        <h3 className="text-sm font-semibold text-slate-700 mb-4">Pharmacy Profile</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FIELDS.map(([key, label]) => (
            <div key={key} className={key === 'pharmacy_name' ? 'md:col-span-2' : ''}>
              <label className="label">{label}</label>
              <input className="input" value={form[key] ?? ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-4">
          <div>
            <label className="label">Logo (shown on invoice)</label>
            <label className="btn-secondary cursor-pointer">
              <Upload size={15} /> Upload Logo
              <input type="file" accept="image/*" className="hidden" onChange={(e) => uploadLogo(e.target.files?.[0])} />
            </label>
          </div>
          {settings.logo_path && (
            <img src={`${getApiBase()}/uploads/${settings.logo_path}?token=${getToken()}`} alt="logo" className="h-14 rounded-lg border border-slate-200 p-1" />
          )}
        </div>
        <div className="mt-5 flex gap-2">
          <button className="btn-primary" onClick={save} disabled={busy}><Save size={15} /> {busy ? 'Saving…' : 'Save Settings'}</button>
          <button className="btn-secondary" onClick={() => setPwOpen(true)}><KeyRound size={15} /> Change My Password</button>
        </div>
      </div>

      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} changePassword={changePassword} toast={toast} />
    </div>
  );
}

function ChangePasswordModal({ open, onClose, changePassword, toast }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setCurrent(''); setNext(''); setConfirm(''); } }, [open]);

  const save = async () => {
    if (next !== confirm) { toast.error('New passwords do not match'); return; }
    setBusy(true);
    try {
      await changePassword(current, next);
      toast.success('Password changed');
      onClose();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} title="Change My Password" onClose={onClose} size="sm"
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || next.length < 6}>{busy ? 'Saving…' : 'Change Password'}</button></>}>
      <div className="space-y-4">
        <div><label className="label">Current password</label>
          <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus /></div>
        <div><label className="label">New password (min 6 chars)</label>
          <input className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} /></div>
        <div><label className="label">Confirm new password</label>
          <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></div>
      </div>
    </Modal>
  );
}
