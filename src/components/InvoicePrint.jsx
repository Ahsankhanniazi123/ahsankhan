import { amountInWords } from '../utils/numberToWords';
import { fmtDate, fmtDateTime, num } from '../utils/format';

/**
 * A4 sale invoice in the standard Pakistani pharmacy format.
 * Rendered inside a .print-area container; window.print() shows only this.
 */
export default function InvoicePrint({ sale, settings }) {
  if (!sale) return null;

  // Group items by manufacturer with subtotals
  const groups = [];
  const byMfr = new Map();
  for (const item of sale.items || []) {
    const key = item.manufacturer || 'Other';
    if (!byMfr.has(key)) {
      byMfr.set(key, []);
      groups.push(key);
    }
    byMfr.get(key).push(item);
  }

  const discValue = (it) => (it.trade_price * it.quantity * (it.discount_percent || 0)) / 100;
  const grossValue = (it) => it.trade_price * it.quantity;

  let sr = 0;

  return (
    <div className="print-area bg-white text-black" style={{ fontFamily: 'Arial, sans-serif', fontSize: '11px' }}>
      {/* Header */}
      <div className="text-center border-b-2 border-black pb-2 mb-2">
        {settings.logo_path && (
          <img
            src={`${sale._logoUrl || ''}`}
            alt=""
            style={{ height: 42, margin: '0 auto 4px', display: sale._logoUrl ? 'block' : 'none' }}
          />
        )}
        <div style={{ fontSize: '22px', fontWeight: 'bold' }}>{settings.pharmacy_name || 'My Pharmacy'}</div>
        <div>{[settings.address_line1, settings.address_line2].filter(Boolean).join(', ')}</div>
        <div>
          {settings.dsl_no ? `DSL: ${settings.dsl_no}  ` : ''}
          {settings.ntn ? `NTN: ${settings.ntn}  ` : ''}
          {settings.cell_no ? `Cell No: ${settings.cell_no}` : ''}
        </div>
        <div style={{ fontSize: '14px', fontWeight: 'bold', marginTop: 4, textDecoration: 'underline' }}>Sale Invoice</div>
      </div>

      {/* Meta block */}
      <table className="w-full border-collapse mb-2" style={{ border: '1px solid black' }}>
        <tbody>
          <tr>
            <td style={metaCell}><b>Invoice Code:</b> {sale.invoice_no}</td>
            <td style={metaCell}><b>Date:</b> {fmtDateTime(sale.created_at)} &nbsp; <b>Page:</b> 1 of 1</td>
          </tr>
          <tr>
            <td style={metaCell}><b>Party Code:</b> {sale.customer_id ? `C-${String(sale.customer_id).padStart(4, '0')}` : 'WALK-IN'}</td>
            <td style={metaCell}><b>Sales Person:</b> {sale.created_by || '—'}</td>
          </tr>
          <tr>
            <td style={metaCell}><b>Party Name:</b> {sale.customer_name || 'Walk-in Customer'}</td>
            <td style={metaCell}><b>Delivery Person:</b> —</td>
          </tr>
          <tr>
            <td style={metaCell}><b>Address:</b> {sale.customer_address || '—'}</td>
            <td style={metaCell}><b>Ref No:</b> —</td>
          </tr>
          <tr>
            <td style={metaCell}><b>S/Tax Reg #:</b> {sale.customer_stax || '—'}</td>
            <td style={metaCell}><b>User Name:</b> {sale.created_by || '—'}</td>
          </tr>
          <tr>
            <td style={metaCell}><b>NTN #:</b> {sale.customer_ntn || '—'}</td>
            <td style={metaCell}><b>Remarks:</b> {sale.remarks || '—'}</td>
          </tr>
        </tbody>
      </table>

      {/* Product table grouped by manufacturer */}
      <table className="w-full border-collapse" style={{ border: '1px solid black' }}>
        <thead>
          <tr>
            {['Sr.No', 'Product Name', 'Batch', 'Expiry', 'Qty', 'T.P.', 'Value', 'Disc.%', 'Disc.Value', 'Total'].map((h) => (
              <th key={h} style={{ ...cell, background: '#eee', fontWeight: 'bold' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((mfr) => {
            const items = byMfr.get(mfr);
            const sub = items.reduce(
              (a, it) => ({ qty: a.qty + it.quantity, value: a.value + grossValue(it), disc: a.disc + discValue(it), total: a.total + it.total }),
              { qty: 0, value: 0, disc: 0, total: 0 }
            );
            return [
              <tr key={`${mfr}-head`}>
                <td colSpan={10} style={{ ...cell, fontWeight: 'bold', background: '#f7f7f7' }}>{mfr}</td>
              </tr>,
              ...items.map((it) => {
                sr += 1;
                return (
                  <tr key={it.id}>
                    <td style={cellC}>{sr}</td>
                    <td style={cell}>{it.medicine_name}</td>
                    <td style={cellC}>{it.batch_no || '—'}</td>
                    <td style={cellC}>{it.expiry_date ? fmtDate(it.expiry_date) : '—'}</td>
                    <td style={cellR}>{it.quantity}</td>
                    <td style={cellR}>{num(it.trade_price)}</td>
                    <td style={cellR}>{num(grossValue(it))}</td>
                    <td style={cellR}>{num(it.discount_percent)}</td>
                    <td style={cellR}>{num(discValue(it))}</td>
                    <td style={cellR}>{num(it.total)}</td>
                  </tr>
                );
              }),
              <tr key={`${mfr}-sub`}>
                <td colSpan={4} style={{ ...cellR, fontStyle: 'italic' }}>Subtotal — {mfr}</td>
                <td style={{ ...cellR, fontWeight: 'bold' }}>{sub.qty}</td>
                <td style={cell} />
                <td style={{ ...cellR, fontWeight: 'bold' }}>{num(sub.value)}</td>
                <td style={cell} />
                <td style={{ ...cellR, fontWeight: 'bold' }}>{num(sub.disc)}</td>
                <td style={{ ...cellR, fontWeight: 'bold' }}>{num(sub.total)}</td>
              </tr>
            ];
          })}
          <tr>
            <td colSpan={4} style={{ ...cell, fontWeight: 'bold' }}>No. of Products: {sale.items?.length || 0}</td>
            <td style={{ ...cellR, fontWeight: 'bold' }}>{(sale.items || []).reduce((a, i) => a + i.quantity, 0)}</td>
            <td style={cell} />
            <td style={{ ...cellR, fontWeight: 'bold' }}>{num(sale.gross_amount)}</td>
            <td style={cell} />
            <td style={{ ...cellR, fontWeight: 'bold' }}>{num(sale.discount_amount)}</td>
            <td style={{ ...cellR, fontWeight: 'bold' }}>{num(sale.net_amount)}</td>
          </tr>
        </tbody>
      </table>

      {/* Summary */}
      <div className="flex justify-between mt-2" style={{ gap: 12 }}>
        <div style={{ flex: 1, border: '1px solid black', padding: 6 }}>
          <b>Amount in words:</b> {amountInWords(sale.net_amount)}
        </div>
        <table style={{ border: '1px solid black', borderCollapse: 'collapse', minWidth: 200 }}>
          <tbody>
            <tr><td style={cell}><b>Gross Amount</b></td><td style={cellR}>{num(sale.gross_amount)}</td></tr>
            <tr><td style={cell}><b>Discount</b></td><td style={cellR}>{num(sale.discount_amount)}</td></tr>
            <tr><td style={cell}><b>Net Amount</b></td><td style={{ ...cellR, fontWeight: 'bold' }}>{num(sale.net_amount)}</td></tr>
          </tbody>
        </table>
      </div>

      {/* DRAP warranty footer */}
      <div style={{ marginTop: 10, fontSize: '8.5px', lineHeight: 1.35, borderTop: '1px solid black', paddingTop: 4 }}>
        <p style={{ margin: '0 0 3px' }}>
          <b>WARRANTY UNDER SECTION 23(1)(i) OF THE DRUGS ACT 1976 (FORM 2-A):</b> I/We being a person resident in Pakistan
          carrying on business at the above address under the name of {settings.pharmacy_name || 'My Pharmacy'} and being the
          holder of licence No. {settings.dsl_no || '____________'} do hereby give this warranty that the drugs described and
          sold under this invoice do not contravene in any way the provisions of Section 23 of the Drugs Act, 1976.
        </p>
        <p style={{ margin: '0 0 3px' }}>
          <b>FORM 11 — RECORD OF SALE:</b> The particulars of this sale have been entered in the register of sales maintained
          under the Drugs (Licensing, Registering and Advertising) Rules, 1976. The products listed herein have been stored
          and handled in accordance with the storage conditions specified by the manufacturer.
        </p>
        <p style={{ margin: 0 }}>
          <b>FORM-S — WARRANTY OF QUALITY:</b> It is certified that the drugs supplied against this invoice have been procured
          from licensed manufacturers/importers, are within their shelf life as indicated by the batch number and expiry date
          stated against each item, and conform to the specifications of the Drug Regulatory Authority of Pakistan (DRAP).
          Claims regarding this invoice must be lodged within 7 days of delivery.
        </p>
      </div>
    </div>
  );
}

const cell = { border: '1px solid black', padding: '3px 5px', textAlign: 'left' };
const cellC = { ...cell, textAlign: 'center' };
const cellR = { ...cell, textAlign: 'right' };
const metaCell = { border: '1px solid black', padding: '3px 6px', width: '50%' };
