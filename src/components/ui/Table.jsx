import { useState, useMemo } from 'react';
import { ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * columns: [{ key, label, sortable, render(row), className, sortValue(row) }]
 * Server-paginated: pass { total, page, pageSize, onPage } — sorting stays client-side per page.
 */
export default function Table({ columns, rows, loading, emptyText = 'No records found', total, page, pageSize = 20, onPage, onRowClick }) {
  const [sort, setSort] = useState(null); // { key, dir }

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    const val = (r) => (col?.sortValue ? col.sortValue(r) : r[sort.key]);
    return [...rows].sort((a, b) => {
      const av = val(a);
      const bv = val(b);
      if (av == null) return 1;
      if (bv == null) return -1;
      const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
      return sort.dir === 'asc' ? cmp : -cmp;
    });
  }, [rows, sort, columns]);

  const toggleSort = (col) => {
    if (!col.sortable) return;
    setSort((s) => (s?.key === col.key ? (s.dir === 'asc' ? { key: col.key, dir: 'desc' } : null) : { key: col.key, dir: 'asc' }));
  };

  const pages = total != null ? Math.max(1, Math.ceil(total / pageSize)) : 1;

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={`th ${c.sortable ? 'cursor-pointer hover:text-slate-700' : ''} ${c.className || ''}`} onClick={() => toggleSort(c)}>
                  <span className="inline-flex items-center gap-1">
                    {c.label}
                    {sort?.key === c.key && (sort.dir === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td className="td text-center py-10 text-slate-400" colSpan={columns.length}>Loading…</td></tr>
            ) : sorted.length === 0 ? (
              <tr><td className="td text-center py-10 text-slate-400" colSpan={columns.length}>{emptyText}</td></tr>
            ) : (
              sorted.map((row, i) => (
                <tr
                  key={row.id ?? i}
                  className={`${i % 2 ? 'bg-slate-50/60' : 'bg-white'} border-b border-slate-100 last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-blue-50/50' : ''}`}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={`td ${c.className || ''}`}>{c.render ? c.render(row) : row[c.key]}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {total != null && onPage && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-sm text-slate-500">
          <span>{total} record{total === 1 ? '' : 's'}</span>
          <div className="flex items-center gap-2">
            <button className="btn-ghost !p-1.5" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} /></button>
            <span>Page {page} of {pages}</span>
            <button className="btn-ghost !p-1.5" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight size={16} /></button>
          </div>
        </div>
      )}
    </div>
  );
}
