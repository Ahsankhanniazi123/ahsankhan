import { useState, useEffect, useCallback } from 'react';
import { Plus, Search, UserRound, Upload, LogOut } from 'lucide-react';
import { api, call, getApiBase, getToken } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Modal from '../components/ui/Modal';
import StatusBadge from '../components/ui/StatusBadge';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { money, fmtDate, formatCnic, today } from '../utils/format';

const FORM_TABS = ['Personal', 'Employment', 'Documents', 'Notes'];
const EMPTY = {
  name: '', father_name: '', cnic: '', dob: '', gender: '', phone: '', emergency_contact: '', address: '', city: '',
  joining_date: '', designation: '', department: '', employment_type: 'monthly', monthly_salary: '', daily_wage: '',
  bank_name: '', bank_account: '', notes: ''
};

const photoUrl = (worker) => (worker?.photo_path ? `${getApiBase()}/uploads/${worker.photo_path}?token=${getToken()}` : null);

export default function Workers() {
  const toast = useToast();
  const canWrite = useCanWrite('workers');
  const [workers, setWorkers] = useState([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [leaving, setLeaving] = useState(null);

  const load = useCallback(() => {
    call(api.get('/workers', { params: { q, status } })).then(setWorkers).catch((e) => toast.error(e.message));
  }, [q, status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const openDetail = (w) => call(api.get(`/workers/${w.id}`)).then(setDetail).catch((e) => toast.error(e.message));

  const markLeft = async () => {
    try {
      await call(api.post(`/workers/${leaving.id}/left`, { leaving_date: today() }));
      toast.success(`${leaving.name} marked as left`);
      setLeaving(null); setDetail(null); load();
    } catch (err) { toast.error(err.message); setLeaving(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input !pl-9" placeholder="Search by name, designation or ID…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input !w-36" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">Active</option><option value="left">Left</option><option value="all">All</option>
        </select>
        {canWrite && <button className="btn-primary" onClick={() => setEditing({ form: { ...EMPTY }, tab: 0 })}><Plus size={16} /> Add Worker</button>}
      </div>

      {/* Worker card grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
        {workers.length === 0 && <div className="col-span-full card p-10 text-center text-slate-400">No workers found</div>}
        {workers.map((w) => (
          <button key={w.id} className="card p-4 text-center hover:shadow-md transition-shadow" onClick={() => openDetail(w)}>
            {photoUrl(w) ? (
              <img src={photoUrl(w)} alt="" className="w-16 h-16 rounded-full object-cover mx-auto mb-2" />
            ) : (
              <div className="w-16 h-16 rounded-full bg-blue-100 text-primary flex items-center justify-center mx-auto mb-2">
                <UserRound size={28} />
              </div>
            )}
            <div className="font-semibold text-slate-700 truncate">{w.name}</div>
            <div className="text-xs text-slate-400 mb-1.5">{w.designation || '—'} · {w.employee_id}</div>
            <StatusBadge status={w.status} />
          </button>
        ))}
      </div>

      <WorkerFormModal editing={editing} setEditing={setEditing} toast={toast} onSaved={load} />

      {/* Detail modal */}
      <Modal open={!!detail} title={detail ? `${detail.name} (${detail.employee_id})` : ''} onClose={() => setDetail(null)} size="lg"
        footer={
          <>
            {canWrite && detail?.status === 'active' && (
              <button className="btn-danger mr-auto" onClick={() => setLeaving(detail)}><LogOut size={15} /> Mark as Left</button>
            )}
            {canWrite && <button className="btn-secondary" onClick={() => { setEditing({ id: detail.id, form: { ...EMPTY, ...detail }, tab: 0 }); setDetail(null); }}>Edit</button>}
            <button className="btn-secondary" onClick={() => setDetail(null)}>Close</button>
          </>
        }>
        {detail && <WorkerDetail worker={detail} toast={toast} canWrite={canWrite} reload={() => openDetail(detail)} />}
      </Modal>

      <ConfirmDialog open={!!leaving} title="Mark as left"
        message={`Mark ${leaving?.name} as left today? They will be removed from active lists and attendance.`}
        confirmText="Mark as Left" onConfirm={markLeft} onCancel={() => setLeaving(null)} />
    </div>
  );
}

function WorkerDetail({ worker, toast, canWrite, reload }) {
  const [docType, setDocType] = useState('CNIC Copy');
  const attSummary = {};
  (worker.attendance_summary || []).forEach((r) => { attSummary[r.status] = r.count; });

  const uploadDoc = async (file) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('document', file);
    fd.append('doc_type', docType);
    try {
      await call(api.post(`/workers/${worker.id}/documents`, fd));
      toast.success('Document uploaded');
      reload();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="space-y-4 text-sm">
      <div className="flex gap-4 items-start">
        {photoUrl(worker) ? (
          <img src={photoUrl(worker)} alt="" className="w-20 h-20 rounded-xl object-cover" />
        ) : (
          <div className="w-20 h-20 rounded-xl bg-blue-100 text-primary flex items-center justify-center"><UserRound size={34} /></div>
        )}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-1 flex-1">
          <Info label="Designation" value={worker.designation} />
          <Info label="Department" value={worker.department} />
          <Info label="Status" value={<StatusBadge status={worker.status} />} />
          <Info label="Father name" value={worker.father_name} />
          <Info label="CNIC" value={worker.cnic} />
          <Info label="Phone" value={worker.phone} />
          <Info label="City" value={worker.city} />
          <Info label="Joining" value={worker.joining_date ? fmtDate(worker.joining_date) : null} />
          <Info label={worker.employment_type === 'daily' ? 'Daily wage' : 'Monthly salary'}
            value={money(worker.employment_type === 'daily' ? worker.daily_wage : worker.monthly_salary)} />
        </div>
      </div>

      <div>
        <h4 className="font-semibold text-slate-700 mb-2">Attendance — this month</h4>
        <div className="flex gap-2 flex-wrap">
          {['present', 'absent', 'half_day', 'leave', 'holiday', 'off'].map((s) => (
            <div key={s} className="px-3 py-1.5 rounded-lg bg-slate-50 text-xs">
              <StatusBadge status={s} /> <b className="ml-1">{attSummary[s] || 0}</b>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h4 className="font-semibold text-slate-700 mb-2">Salary history</h4>
        {(worker.salary_history || []).length === 0 ? <div className="text-slate-400">No salary expenses recorded</div> : (
          <table className="w-full">
            <thead><tr className="text-xs text-slate-400 uppercase border-b"><th className="text-left py-1">Date</th><th className="text-left">Title</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {worker.salary_history.map((e) => (
                <tr key={e.id} className="border-b border-slate-50">
                  <td className="py-1.5">{fmtDate(e.expense_date)}</td><td>{e.title}</td><td className="text-right font-medium">{money(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div>
        <h4 className="font-semibold text-slate-700 mb-2">Documents</h4>
        {(worker.documents || []).length === 0 ? <div className="text-slate-400 mb-2">No documents uploaded</div> : (
          <div className="space-y-1 mb-2">
            {worker.documents.map((d) => (
              <div key={d.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-1.5">
                <span>{d.doc_type} — <span className="text-slate-500">{d.original_name}</span></span>
                <a className="text-primary text-xs" href={`${getApiBase()}/uploads/${d.stored_name}?token=${getToken()}`} target="_blank" rel="noreferrer">open</a>
              </div>
            ))}
          </div>
        )}
        {canWrite && (
          <div className="flex gap-2 items-center">
            <select className="input !w-44 !py-1.5" value={docType} onChange={(e) => setDocType(e.target.value)}>
              {['CNIC Copy', 'Contract', 'Certificate', 'Photo', 'Other'].map((t) => <option key={t}>{t}</option>)}
            </select>
            <label className="btn-secondary !py-1.5 cursor-pointer">
              <Upload size={14} /> Upload
              <input type="file" className="hidden" onChange={(e) => uploadDoc(e.target.files?.[0])} />
            </label>
          </div>
        )}
      </div>

      {worker.notes && <div><h4 className="font-semibold text-slate-700 mb-1">Notes</h4><p className="text-slate-600 whitespace-pre-wrap">{worker.notes}</p></div>}
    </div>
  );
}

function Info({ label, value }) {
  return (
    <div>
      <span className="text-xs text-slate-400 uppercase">{label}: </span>
      <span className="text-slate-700">{value || '—'}</span>
    </div>
  );
}

function WorkerFormModal({ editing, setEditing, toast, onSaved }) {
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPhoto(null); }, [editing?.id]);
  if (!editing) return null;

  const f = editing.form;
  const setF = (k, v) => setEditing({ ...editing, form: { ...f, [k]: v } });
  const setTab = (tab) => setEditing({ ...editing, tab });

  const save = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      Object.keys(EMPTY).forEach((k) => { if (f[k] != null) fd.append(k, f[k]); });
      if (photo) fd.append('photo', photo);
      if (editing.id) {
        await call(api.put(`/workers/${editing.id}`, fd));
        toast.success('Worker updated');
      } else {
        await call(api.post('/workers', fd));
        toast.success('Worker added');
      }
      setEditing(null); onSaved();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };

  return (
    <Modal open title={editing.id ? `Edit Worker — ${f.name}` : 'Add Worker'} onClose={() => setEditing(null)} size="lg"
      footer={<><button className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || !f.name}>{busy ? 'Saving…' : 'Save Worker'}</button></>}>
      <div className="flex gap-2 border-b border-slate-100 mb-4">
        {FORM_TABS.map((t, i) => (
          <button key={t} onClick={() => setTab(i)}
            className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${editing.tab === i ? 'border-primary text-primary' : 'border-transparent text-slate-500'}`}>{t}</button>
        ))}
      </div>

      {editing.tab === 0 && (
        <div className="grid grid-cols-2 gap-4">
          <div><label className="label">Full name *</label><input className="input" value={f.name} onChange={(e) => setF('name', e.target.value)} autoFocus /></div>
          <div><label className="label">Father name</label><input className="input" value={f.father_name || ''} onChange={(e) => setF('father_name', e.target.value)} /></div>
          <div><label className="label">CNIC</label>
            <input className="input" placeholder="00000-0000000-0" value={f.cnic || ''} onChange={(e) => setF('cnic', formatCnic(e.target.value))} /></div>
          <div><label className="label">Date of birth</label><input type="date" className="input" value={f.dob || ''} onChange={(e) => setF('dob', e.target.value)} /></div>
          <div><label className="label">Gender</label>
            <select className="input" value={f.gender || ''} onChange={(e) => setF('gender', e.target.value)}>
              <option value="">—</option><option>Male</option><option>Female</option><option>Other</option>
            </select></div>
          <div><label className="label">Phone</label><input className="input" value={f.phone || ''} onChange={(e) => setF('phone', e.target.value)} /></div>
          <div><label className="label">Emergency contact</label><input className="input" value={f.emergency_contact || ''} onChange={(e) => setF('emergency_contact', e.target.value)} /></div>
          <div><label className="label">City</label><input className="input" value={f.city || ''} onChange={(e) => setF('city', e.target.value)} /></div>
          <div className="col-span-2"><label className="label">Address</label><input className="input" value={f.address || ''} onChange={(e) => setF('address', e.target.value)} /></div>
          <div className="col-span-2"><label className="label">Photo</label>
            <input type="file" accept="image/*" className="input" onChange={(e) => setPhoto(e.target.files?.[0] || null)} /></div>
        </div>
      )}

      {editing.tab === 1 && (
        <div className="grid grid-cols-2 gap-4">
          <div><label className="label">Employee ID</label><input className="input bg-slate-50" value={editing.id ? f.employee_id : 'Auto (EMP-XXX)'} disabled /></div>
          <div><label className="label">Joining date</label><input type="date" className="input" value={f.joining_date || ''} onChange={(e) => setF('joining_date', e.target.value)} /></div>
          <div><label className="label">Designation</label><input className="input" placeholder="e.g. Salesman, Pharmacist" value={f.designation || ''} onChange={(e) => setF('designation', e.target.value)} /></div>
          <div><label className="label">Department</label><input className="input" value={f.department || ''} onChange={(e) => setF('department', e.target.value)} /></div>
          <div><label className="label">Employment type</label>
            <select className="input" value={f.employment_type || 'monthly'} onChange={(e) => setF('employment_type', e.target.value)}>
              <option value="monthly">Monthly salary</option><option value="daily">Daily wage</option>
            </select></div>
          {f.employment_type === 'daily' ? (
            <div><label className="label">Daily wage</label><input type="number" min="0" className="input" value={f.daily_wage || ''} onChange={(e) => setF('daily_wage', e.target.value)} /></div>
          ) : (
            <div><label className="label">Monthly salary</label><input type="number" min="0" className="input" value={f.monthly_salary || ''} onChange={(e) => setF('monthly_salary', e.target.value)} /></div>
          )}
          <div><label className="label">Bank name</label><input className="input" value={f.bank_name || ''} onChange={(e) => setF('bank_name', e.target.value)} /></div>
          <div><label className="label">Bank account</label><input className="input" value={f.bank_account || ''} onChange={(e) => setF('bank_account', e.target.value)} /></div>
        </div>
      )}

      {editing.tab === 2 && (
        <div className="text-sm text-slate-500">
          {editing.id
            ? 'Upload documents from the worker detail view (open the worker card, then use the Documents section).'
            : 'Save the worker first — documents can then be uploaded from their detail view.'}
        </div>
      )}

      {editing.tab === 3 && (
        <div><label className="label">Notes</label>
          <textarea className="input" rows={6} value={f.notes || ''} onChange={(e) => setF('notes', e.target.value)} /></div>
      )}
    </Modal>
  );
}
