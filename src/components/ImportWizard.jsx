import { useState } from 'react';
import * as XLSX from 'xlsx';
import { FileSpreadsheet, ArrowRight, CheckCircle2, AlertTriangle } from 'lucide-react';
import Modal from './ui/Modal';

/**
 * Generic "file → map columns → preview → import" wizard for Excel/CSV.
 * props:
 *   open, onClose, title
 *   fields: [{ key, label, required, isDate }]
 *   onImport(rows) -> Promise<{ imported, skipped?, errors: [{row, error}] }>
 *   hint: one-line guidance shown on the file step
 */
export default function ImportWizard({ open, onClose, title, fields, onImport, hint }) {
  const [step, setStep] = useState(0); // 0 file, 1 map, 2 result
  const [headers, setHeaders] = useState([]);
  const [rows, setRows] = useState([]);
  const [mapping, setMapping] = useState({}); // field.key -> column index
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState('');

  const reset = () => {
    setStep(0); setHeaders([]); setRows([]); setMapping({}); setResult(null); setFileError('');
  };
  const close = () => { reset(); onClose(); };

  const guessMapping = (hdrs) => {
    const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const map = {};
    fields.forEach((f) => {
      const targets = [norm(f.key), norm(f.label)];
      const idx = hdrs.findIndex((h) => {
        const n = norm(h);
        return targets.some((t) => n === t || n.includes(t) || t.includes(n));
      });
      if (idx !== -1) map[f.key] = idx;
    });
    return map;
  };

  const onFile = async (file) => {
    setFileError('');
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { cellDates: true });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
      if (!data.length || data.length < 2) {
        setFileError('The file needs a header row plus at least one data row');
        return;
      }
      const hdrs = data[0].map((h) => String(h));
      const body = data.slice(1).filter((r) => r.some((c) => c !== '' && c != null));
      setHeaders(hdrs);
      setRows(body);
      setMapping(guessMapping(hdrs));
      setStep(1);
    } catch (err) {
      setFileError(`Could not read that file: ${err.message}`);
    }
  };

  const toDateString = (v) => {
    if (v instanceof Date && !Number.isNaN(v.getTime())) {
      return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
    }
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    return s; // let the server reject it with a row error
  };

  const mappedRows = () =>
    rows.map((r) => {
      const out = {};
      fields.forEach((f) => {
        const idx = mapping[f.key];
        if (idx == null || idx === '') return;
        let v = r[idx];
        if (v == null) v = '';
        if (f.isDate && v !== '') v = toDateString(v);
        else if (v instanceof Date) v = toDateString(v);
        out[f.key] = typeof v === 'string' ? v.trim() : v;
      });
      return out;
    });

  const requiredMissing = fields.filter((f) => f.required && (mapping[f.key] == null || mapping[f.key] === ''));

  const runImport = async () => {
    setBusy(true);
    try {
      const res = await onImport(mappedRows());
      setResult(res);
      setStep(2);
    } catch (err) {
      setResult({ imported: 0, errors: [{ row: '-', error: err.message }] });
      setStep(2);
    } finally {
      setBusy(false);
    }
  };

  const preview = step === 1 ? mappedRows().slice(0, 5) : [];

  return (
    <Modal open={open} title={title} onClose={close} size="lg"
      footer={
        step === 0 ? <button className="btn-secondary" onClick={close}>Cancel</button>
        : step === 1 ? (
          <>
            <button className="btn-secondary" onClick={reset}>Back</button>
            <button className="btn-primary" onClick={runImport} disabled={busy || requiredMissing.length > 0}>
              {busy ? 'Importing…' : <><ArrowRight size={15} /> Import {rows.length} rows</>}
            </button>
          </>
        ) : <button className="btn-primary" onClick={close}>Done</button>
      }>
      {step === 0 && (
        <div className="space-y-4">
          <p className="text-sm text-slate-500">{hint}</p>
          <label className="flex flex-col items-center gap-3 border-2 border-dashed border-slate-300 rounded-xl py-10 cursor-pointer hover:border-primary hover:bg-blue-50/40 transition-colors">
            <FileSpreadsheet size={36} className="text-slate-400" />
            <span className="text-sm text-slate-600 font-medium">Click to choose an Excel (.xlsx) or CSV file</span>
            <span className="text-xs text-slate-400">First row must be column headings</span>
            <input type="file" className="hidden" accept=".xlsx,.xls,.csv" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {fileError && <div className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{fileError}</div>}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-4">
          <div>
            <h4 className="text-sm font-semibold text-slate-700 mb-2">Match your file's columns ({rows.length} data rows found)</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {fields.map((f) => (
                <div key={f.key} className="flex items-center gap-2">
                  <span className={`text-sm w-40 shrink-0 ${f.required ? 'font-semibold text-slate-700' : 'text-slate-500'}`}>
                    {f.label}{f.required && ' *'}
                  </span>
                  <select className="input !py-1.5" value={mapping[f.key] ?? ''}
                    onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value === '' ? '' : Number(e.target.value) })}>
                    <option value="">— not in file —</option>
                    {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </select>
                </div>
              ))}
            </div>
            {requiredMissing.length > 0 && (
              <div className="text-xs text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mt-2">
                Map the required column{requiredMissing.length > 1 ? 's' : ''}: {requiredMissing.map((f) => f.label).join(', ')}
              </div>
            )}
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-700 mb-2">Preview (first 5 rows as they will import)</h4>
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-slate-50">
                  <tr>{fields.map((f) => <th key={f.key} className="px-2 py-1.5 text-left text-slate-500">{f.label}</th>)}</tr>
                </thead>
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      {fields.map((f) => <td key={f.key} className="px-2 py-1.5 text-slate-600">{String(r[f.key] ?? '')}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {step === 2 && result && (
        <div className="space-y-3">
          <div className="flex items-center gap-3 bg-green-50 rounded-lg px-4 py-3">
            <CheckCircle2 size={22} className="text-green-600" />
            <div className="text-sm">
              <b className="text-green-700">{result.imported} imported</b>
              {result.skipped != null && <span className="text-slate-500"> · {result.skipped} skipped (already exist)</span>}
              <span className="text-slate-500"> · {result.errors.length} errors</span>
            </div>
          </div>
          {result.errors.length > 0 && (
            <div className="max-h-60 overflow-y-auto space-y-1">
              {result.errors.map((e, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-red-600 bg-red-50 rounded px-3 py-1.5">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" /> Row {e.row}: {e.error}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
