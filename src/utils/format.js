let currencySymbol = 'PKR';
export function setCurrency(symbol) {
  if (symbol) currencySymbol = symbol;
}

export function money(value) {
  const n = Number(value) || 0;
  return `${currencySymbol} ${n.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Compact money for stat cards — no decimals so values fit the tile
export function money0(value) {
  const n = Number(value) || 0;
  return `${currencySymbol} ${Math.round(n).toLocaleString('en-PK')}`;
}

export function num(value) {
  return (Number(value) || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 });
}

export function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(String(value).includes('T') || String(value).includes(' ') ? value.replace(' ', 'T') + 'Z' : value + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function fmtDateTime(value) {
  if (!value) return '—';
  // SQLite CURRENT_TIMESTAMP is UTC — display local
  const d = new Date(value.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function thisMonth() {
  return today().slice(0, 7);
}

// CNIC auto format: 00000-0000000-0
export function formatCnic(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function fileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
