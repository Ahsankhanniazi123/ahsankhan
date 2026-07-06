/**
 * Sequential document numbers that reset daily: PREFIX-YYYYMMDD-XXXX
 * Works for invoices (INV), purchase orders (PO) and sales orders (SO).
 */
function nextDocNumber(db, { prefix, table, column }) {
  const now = new Date();
  const ymd = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')
  ].join('');
  const dayPrefix = `${prefix}-${ymd}-`;
  const row = db
    .prepare(`SELECT ${column} AS no FROM ${table} WHERE ${column} LIKE ? ORDER BY id DESC LIMIT 1`)
    .get(`${dayPrefix}%`);
  let seq = 1;
  if (row && row.no) {
    const last = parseInt(row.no.slice(dayPrefix.length), 10);
    if (!Number.isNaN(last)) seq = last + 1;
  }
  return `${dayPrefix}${String(seq).padStart(4, '0')}`;
}

module.exports = { nextDocNumber };
