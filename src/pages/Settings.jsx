import { useState, useEffect, useCallback } from 'react';
import { Save, Upload, KeyRound, HardDriveDownload, DatabaseBackup, XCircle } from 'lucide-react';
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
  ['currency', 'Currency symbol'],
  ['near_expiry_days', 'Near-expiry window (days)'],
  ['near_expiry_discount', 'Near-expiry auto discount % (0 = off)']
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

      {/* Invoice: taxes, bank details and signatory — all printed on the sale invoice */}
      <div className="card p-5">
        <h3 className="text-sm font-semibold text-slate-700 mb-1">Invoice — Taxes, Bank &amp; Signature</h3>
        <p className="text-xs text-slate-400 mb-4">These appear on the printed sale invoice. Tax percentages set here only pre-fill the POS — each invoice's taxes stay adjustable at checkout.</p>

        <div className="mb-4">
          <h4 className="text-xs font-semibold text-slate-500 uppercase mb-2">Default tax rates</h4>
          <div className="grid grid-cols-3 gap-4">
            {[['default_sales_tax', 'Sales Tax %'], ['default_further_tax', 'Further Tax %'], ['default_awh_tax', 'AWH Tax %']].map(([key, label]) => (
              <div key={key}>
                <label className="label">{label}</label>
                <input type="number" min="0" max="100" step="0.01" className="input" value={form[key] ?? ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              </div>
            ))}
          </div>
        </div>

        <div className="mb-4">
          <h4 className="text-xs font-semibold text-slate-500 uppercase mb-2">Bank details</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[['bank_name', 'Bank name'], ['bank_account_title', 'Account title'], ['bank_account_no', 'Account number'], ['bank_iban', 'IBAN'], ['bank_branch', 'Branch']].map(([key, label]) => (
              <div key={key}>
                <label className="label">{label}</label>
                <input className="input" value={form[key] ?? ''} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
              </div>
            ))}
          </div>
        </div>

        <div className="mb-4">
          <label className="label">Signatory (printed as “FOR …” above the signature line)</label>
          <input className="input" placeholder="Defaults to the pharmacy name" value={form.invoice_signatory ?? ''} onChange={(e) => setForm({ ...form, invoice_signatory: e.target.value })} />
        </div>

        <button className="btn-primary" onClick={save} disabled={busy}><Save size={15} /> {busy ? 'Saving…' : 'Save Settings'}</button>
      </div>

      <BackupCard toast={toast} form={form} setForm={setForm} reload={reload} />

      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} changePassword={changePassword} toast={toast} />
    </div>
  );
}

function BackupCard({ toast, form, setForm, reload }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(() => {
    call(api.get('/backup/status')).then(setStatus).catch(() => {});
  }, []);
  useEffect(() => { loadStatus(); }, [loadStatus]);

  const backupNow = async () => {
    setBusy(true);
    try {
      // Persist the folder first so the backup uses what's in the box
      await call(api.put('/settings', { backup_extra_dir: form.backup_extra_dir ?? '' }));
      const res = await call(api.post('/backup/run'));
      res.errors.forEach((e) => toast.error(e));
      if (res.written.length) toast.success(`Backup written to ${res.written.length} location${res.written.length > 1 ? 's' : ''}`);
      reload(); loadStatus();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  const uploadRestore = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('backup', file);
    try {
      await call(api.post('/backup/restore', fd));
      toast.success('Restore staged — restart MedPOS to apply it');
      loadStatus();
    } catch (err) { toast.error(err.message); }
  };

  const cancelRestore = async () => {
    try {
      await call(api.delete('/backup/restore'));
      toast.info('Staged restore cancelled');
      loadStatus();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="card p-5">
      <h3 className="text-sm font-semibold text-slate-700 mb-1">Backups</h3>
      <p className="text-xs text-slate-400 mb-4">
        A daily backup is written automatically to <b>{status?.primaryDir || 'Desktop/MedPOS_Backup'}</b> on every launch
        (last 30 kept). Add a second folder below — a USB drive, or a cloud-synced folder like iCloud Drive,
        Google Drive or Dropbox — to keep an off-machine copy too.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[280px]">
          <label className="label">Extra backup folder (USB / cloud-synced)</label>
          <input className="input" placeholder="e.g. /Volumes/USB-DRIVE  or  ~/Library/Mobile Documents/…"
            value={form.backup_extra_dir ?? ''} onChange={(e) => setForm({ ...form, backup_extra_dir: e.target.value })} />
        </div>
        <button className="btn-primary" onClick={backupNow} disabled={busy}>
          <HardDriveDownload size={15} /> {busy ? 'Backing up…' : 'Backup Now'}
        </button>
      </div>
      {status && (status.primaryBackups.length > 0 || status.extraBackups.length > 0) && (
        <div className="text-xs text-slate-400 mt-2">
          Recent: {status.primaryBackups.slice(0, 3).join(', ')}
          {status.extraBackups.length > 0 && ` · extra folder: ${status.extraBackups.slice(0, 2).join(', ')}`}
        </div>
      )}

      <div className="border-t border-slate-100 mt-4 pt-4">
        <h4 className="text-sm font-semibold text-slate-700 mb-1">Restore from backup</h4>
        {status?.restorePending ? (
          <div className="flex items-center gap-3 bg-amber-50 rounded-lg px-4 py-3 text-sm text-amber-700">
            A restore is staged and will replace the current database the next time MedPOS starts.
            The current data is kept as a safety copy.
            <button className="btn-secondary !py-1 ml-auto" onClick={cancelRestore}><XCircle size={14} /> Cancel restore</button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <label className="btn-secondary cursor-pointer">
              <DatabaseBackup size={15} /> Choose backup file (.db)
              <input type="file" className="hidden" accept=".db" onChange={(e) => { uploadRestore(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <span className="text-xs text-slate-400">Applied on next launch — the current database is kept as a safety copy.</span>
          </div>
        )}
      </div>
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
