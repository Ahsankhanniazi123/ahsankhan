import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Folder, FolderPlus, Upload, Search, LayoutGrid, List, FileText, FileImage,
  FileSpreadsheet, File as FileIcon, Trash2, Download, Inbox, Files
} from 'lucide-react';
import { api, call, getApiBase, getToken } from '../api';
import { useToast } from '../hooks/useToast';
import { useCanWrite } from '../hooks/usePermission';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import { fileSize, fmtDateTime } from '../utils/format';

const FOLDER_COLORS = { blue: 'text-blue-500', green: 'text-green-500', red: 'text-red-500', yellow: 'text-amber-500', purple: 'text-purple-500', gray: 'text-slate-400' };
const TYPE_FILTERS = [['', 'All'], ['pdf', 'PDF'], ['images', 'Images'], ['excel', 'Excel/CSV'], ['word', 'Word'], ['other', 'Other']];

function iconFor(file) {
  const t = (file.file_type || '').toLowerCase();
  if (t === 'pdf') return <FileText className="text-red-500" />;
  if (['jpg', 'jpeg', 'png', 'webp'].includes(t)) return <FileImage className="text-purple-500" />;
  if (['xlsx', 'csv'].includes(t)) return <FileSpreadsheet className="text-green-600" />;
  if (t === 'docx') return <FileText className="text-blue-500" />;
  return <FileIcon className="text-slate-400" />;
}

const rawUrl = (file, download = false) =>
  `${getApiBase()}/files/${file.id}/raw?token=${getToken()}${download ? '&download=1' : ''}`;

export default function FileManager() {
  const toast = useToast();
  const canWrite = useCanWrite('file_manager');
  const [tree, setTree] = useState({ folders: [], unfiled: 0, total: 0 });
  const [active, setActive] = useState('all'); // 'all' | 'unfiled' | folder id
  const [files, setFiles] = useState([]);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [sort, setSort] = useState('date');
  const [view, setView] = useState('grid');
  const [preview, setPreview] = useState(null);
  const [newFolder, setNewFolder] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deletingFolder, setDeletingFolder] = useState(null);
  const [uploading, setUploading] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef(null);

  const loadTree = useCallback(() => {
    call(api.get('/files/folders')).then(setTree).catch((e) => toast.error(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const loadFiles = useCallback(() => {
    call(api.get('/files', { params: { folder: active, q, type, sort } }))
      .then(setFiles).catch((e) => toast.error(e.message));
  }, [active, q, type, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { loadTree(); }, [loadTree]);
  useEffect(() => { loadFiles(); }, [loadFiles]);

  const upload = async (fileList) => {
    if (!fileList?.length) return;
    const fd = new FormData();
    for (const f of fileList) fd.append('files', f);
    if (active !== 'all' && active !== 'unfiled') fd.append('folder_id', active);
    setUploading(1);
    try {
      await call(api.post('/files/upload', fd, {
        onUploadProgress: (e) => setUploading(Math.max(1, Math.round((e.loaded / (e.total || 1)) * 100)))
      }));
      toast.success(`${fileList.length} file(s) uploaded`);
      loadFiles(); loadTree();
    } catch (err) { toast.error(err.message); } finally { setUploading(0); }
  };

  const doDeleteFile = async () => {
    try {
      await call(api.delete(`/files/${deleting.id}`));
      toast.success('File deleted');
      setDeleting(null); setPreview(null); loadFiles(); loadTree();
    } catch (err) { toast.error(err.message); setDeleting(null); }
  };

  const doDeleteFolder = async () => {
    try {
      await call(api.delete(`/files/folders/${deletingFolder.id}`));
      toast.success('Folder deleted — its files moved to Unfiled');
      if (active === String(deletingFolder.id)) setActive('all');
      setDeletingFolder(null); loadTree(); loadFiles();
    } catch (err) { toast.error(err.message); setDeletingFolder(null); }
  };

  const rootFolders = tree.folders.filter((f) => !f.parent_id);
  const childrenOf = (id) => tree.folders.filter((f) => f.parent_id === id);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
      {/* Folder tree */}
      <div className="card p-3 space-y-1">
        <SideItem icon={Files} label="All Files" count={tree.total} active={active === 'all'} onClick={() => setActive('all')} />
        <SideItem icon={Inbox} label="Unfiled" count={tree.unfiled} active={active === 'unfiled'} onClick={() => setActive('unfiled')} />
        <div className="border-t border-slate-100 my-2" />
        {rootFolders.map((f) => (
          <div key={f.id}>
            <FolderItem folder={f} active={active === String(f.id)} onClick={() => setActive(String(f.id))}
              canWrite={canWrite} onRename={() => setNewFolder({ id: f.id, name: f.name, color: f.color })} onDelete={() => setDeletingFolder(f)} />
            {childrenOf(f.id).map((c) => (
              <div key={c.id} className="pl-5">
                <FolderItem folder={c} active={active === String(c.id)} onClick={() => setActive(String(c.id))}
                  canWrite={canWrite} onRename={() => setNewFolder({ id: c.id, name: c.name, color: c.color })} onDelete={() => setDeletingFolder(c)} />
              </div>
            ))}
          </div>
        ))}
        {canWrite && (
          <button className="btn-ghost w-full !justify-start text-primary" onClick={() => setNewFolder({ name: '', color: 'blue', parent_id: '' })}>
            <FolderPlus size={16} /> New Folder
          </button>
        )}
      </div>

      {/* File area */}
      <div className="lg:col-span-3 space-y-3"
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); if (canWrite) upload(e.dataTransfer.files); }}>
        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[180px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input !pl-8" placeholder="Search name, tags, description…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input !w-32" value={type} onChange={(e) => setType(e.target.value)}>
            {TYPE_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className="input !w-32" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="date">Newest</option><option value="name">Name</option><option value="size">Size</option>
          </select>
          <button className={`btn-ghost !p-2 ${view === 'grid' ? 'text-primary' : ''}`} onClick={() => setView('grid')}><LayoutGrid size={17} /></button>
          <button className={`btn-ghost !p-2 ${view === 'list' ? 'text-primary' : ''}`} onClick={() => setView('list')}><List size={17} /></button>
          {canWrite && (
            <>
              <button className="btn-primary" onClick={() => inputRef.current?.click()}><Upload size={15} /> Upload</button>
              <input ref={inputRef} type="file" multiple className="hidden" accept=".pdf,.jpg,.jpeg,.png,.webp,.xlsx,.docx,.csv,.txt"
                onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
            </>
          )}
        </div>

        {uploading > 0 && (
          <div className="card p-3">
            <div className="text-xs text-slate-500 mb-1">Uploading… {uploading}%</div>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${uploading}%` }} />
            </div>
          </div>
        )}

        <div className={`min-h-[300px] rounded-xl ${dragOver ? 'ring-2 ring-primary ring-dashed bg-blue-50/50' : ''}`}>
          {files.length === 0 ? (
            <div className="card p-14 text-center text-slate-400">
              No files here{canWrite ? ' — drop files anywhere or click Upload' : ''}
            </div>
          ) : view === 'grid' ? (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
              {files.map((f) => (
                <button key={f.id} className="card p-4 text-center hover:shadow-md transition-shadow" onClick={() => setPreview(f)}>
                  <div className="w-10 h-10 mx-auto mb-2 [&>svg]:w-full [&>svg]:h-full">{iconFor(f)}</div>
                  <div className="text-sm font-medium text-slate-700 truncate">{f.original_name}</div>
                  <div className="text-xs text-slate-400">{fileSize(f.size)} · {f.folder_name || 'Unfiled'}</div>
                </button>
              ))}
            </div>
          ) : (
            <div className="card overflow-hidden">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr><th className="th">Name</th><th className="th">Folder</th><th className="th">Size</th><th className="th">Uploaded</th><th className="th" /></tr>
                </thead>
                <tbody>
                  {files.map((f, i) => (
                    <tr key={f.id} className={`border-b border-slate-100 cursor-pointer hover:bg-blue-50/40 ${i % 2 ? 'bg-slate-50/60' : ''}`} onClick={() => setPreview(f)}>
                      <td className="td"><div className="flex items-center gap-2">{iconFor(f)}<span className="font-medium text-slate-700">{f.original_name}</span></div></td>
                      <td className="td">{f.folder_name || 'Unfiled'}</td>
                      <td className="td">{fileSize(f.size)}</td>
                      <td className="td">{fmtDateTime(f.created_at)} <span className="text-xs text-slate-400">by {f.uploaded_by}</span></td>
                      <td className="td text-right" onClick={(e) => e.stopPropagation()}>
                        <a className="btn-ghost !p-1.5 inline-flex" href={rawUrl(f, true)}><Download size={15} /></a>
                        {canWrite && <button className="btn-ghost !p-1.5 hover:text-red-500" onClick={() => setDeleting(f)}><Trash2 size={15} /></button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <FolderModal state={newFolder} setState={setNewFolder} rootFolders={rootFolders} toast={toast} onSaved={loadTree} />
      <PreviewModal file={preview} onClose={() => setPreview(null)} folders={tree.folders} canWrite={canWrite}
        toast={toast} onChanged={() => { loadFiles(); loadTree(); }} onDelete={() => setDeleting(preview)} />
      <ConfirmDialog open={!!deleting} title="Delete file" message={`Delete "${deleting?.original_name}" permanently?`}
        confirmText="Delete" onConfirm={doDeleteFile} onCancel={() => setDeleting(null)} />
      <ConfirmDialog open={!!deletingFolder} title="Delete folder"
        message={`Delete folder "${deletingFolder?.name}"? Files inside move to Unfiled.`}
        confirmText="Delete Folder" onConfirm={doDeleteFolder} onCancel={() => setDeletingFolder(null)} />
    </div>
  );
}

function SideItem({ icon: Icon, label, count, active, onClick }) {
  return (
    <button onClick={onClick}
      className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm ${active ? 'bg-blue-50 text-primary font-medium' : 'text-slate-600 hover:bg-slate-50'}`}>
      <Icon size={16} />
      <span className="flex-1 text-left truncate">{label}</span>
      <span className="text-xs bg-slate-100 rounded-full px-1.5 py-0.5 text-slate-500">{count}</span>
    </button>
  );
}

function FolderItem({ folder, active, onClick, canWrite, onRename, onDelete }) {
  return (
    <div className={`group flex items-center gap-2 px-3 py-2 rounded-lg text-sm cursor-pointer ${active ? 'bg-blue-50 text-primary font-medium' : 'text-slate-600 hover:bg-slate-50'}`}
      onClick={onClick}
      onContextMenu={(e) => { e.preventDefault(); if (canWrite) onRename(); }}>
      <Folder size={16} className={FOLDER_COLORS[folder.color] || FOLDER_COLORS.blue} />
      <span className="flex-1 truncate">{folder.name}</span>
      <span className="text-xs bg-slate-100 rounded-full px-1.5 py-0.5 text-slate-500">{folder.file_count}</span>
      {canWrite && (
        <button className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500"
          onClick={(e) => { e.stopPropagation(); onDelete(); }}><Trash2 size={13} /></button>
      )}
    </div>
  );
}

function FolderModal({ state, setState, rootFolders, toast, onSaved }) {
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  const save = async () => {
    setBusy(true);
    try {
      if (state.id) {
        await call(api.put(`/files/folders/${state.id}`, { name: state.name, color: state.color }));
        toast.success('Folder updated');
      } else {
        await call(api.post('/files/folders', { name: state.name, color: state.color, parent_id: state.parent_id || null }));
        toast.success('Folder created');
      }
      setState(null); onSaved();
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <Modal open title={state.id ? 'Rename / recolor folder' : 'New Folder'} onClose={() => setState(null)} size="sm"
      footer={<><button className="btn-secondary" onClick={() => setState(null)}>Cancel</button>
        <button className="btn-primary" onClick={save} disabled={busy || !state.name.trim()}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <div className="space-y-4">
        <div><label className="label">Folder name *</label>
          <input className="input" value={state.name} onChange={(e) => setState({ ...state, name: e.target.value })} autoFocus /></div>
        {!state.id && (
          <div><label className="label">Parent folder (max 2 levels)</label>
            <select className="input" value={state.parent_id || ''} onChange={(e) => setState({ ...state, parent_id: e.target.value })}>
              <option value="">— top level —</option>
              {rootFolders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select></div>
        )}
        <div>
          <label className="label">Color</label>
          <div className="flex gap-2">
            {Object.keys(FOLDER_COLORS).map((c) => (
              <button key={c} onClick={() => setState({ ...state, color: c })}
                className={`p-1.5 rounded-lg border-2 ${state.color === c ? 'border-primary' : 'border-transparent'}`}>
                <Folder size={20} className={FOLDER_COLORS[c]} fill="currentColor" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function PreviewModal({ file, onClose, folders, canWrite, toast, onChanged, onDelete }) {
  const [tags, setTags] = useState('');
  const [description, setDescription] = useState('');
  const [folderId, setFolderId] = useState('');

  useEffect(() => {
    if (file) { setTags(file.tags || ''); setDescription(file.description || ''); setFolderId(file.folder_id || ''); }
  }, [file]);

  if (!file) return null;
  const t = (file.file_type || '').toLowerCase();
  const isImage = ['jpg', 'jpeg', 'png', 'webp'].includes(t);
  const isPdf = t === 'pdf';

  const saveMeta = async () => {
    try {
      await call(api.put(`/files/${file.id}`, { tags, description, folder_id: folderId || null }));
      toast.success('File updated');
      onChanged();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <Modal open title={file.original_name} onClose={onClose} size="lg"
      footer={
        <>
          {canWrite && <button className="btn-danger mr-auto" onClick={onDelete}><Trash2 size={15} /> Delete</button>}
          <a className="btn-secondary" href={rawUrl(file, true)}><Download size={15} /> Download</a>
          {canWrite && <button className="btn-primary" onClick={saveMeta}>Save Changes</button>}
        </>
      }>
      <div className="space-y-4">
        <div className="bg-slate-50 rounded-lg flex items-center justify-center min-h-[260px] overflow-hidden">
          {isImage && <img src={rawUrl(file)} alt={file.original_name} className="max-h-[50vh] max-w-full object-contain" />}
          {isPdf && <iframe title="preview" src={rawUrl(file)} className="w-full h-[55vh] border-0" />}
          {!isImage && !isPdf && (
            <div className="text-center text-slate-400 py-10">
              <div className="w-14 h-14 mx-auto mb-3 [&>svg]:w-full [&>svg]:h-full">{iconFor(file)}</div>
              No inline preview for .{t} files — use Download
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div><label className="label">Move to folder</label>
            <select className="input" disabled={!canWrite} value={folderId || ''} onChange={(e) => setFolderId(e.target.value)}>
              <option value="">Unfiled</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{f.parent_id ? '— ' : ''}{f.name}</option>)}
            </select></div>
          <div><label className="label">Tags (comma separated)</label>
            <input className="input" disabled={!canWrite} value={tags} onChange={(e) => setTags(e.target.value)} /></div>
          <div><label className="label">Info</label>
            <div className="text-slate-500 pt-2">{fileSize(file.size)} · uploaded {fmtDateTime(file.created_at)} by {file.uploaded_by}</div></div>
          <div className="md:col-span-3"><label className="label">Description</label>
            <textarea className="input" rows={2} disabled={!canWrite} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        </div>
      </div>
    </Modal>
  );
}
