import { amountInWords } from '../utils/numberToWords';
import { fmtDate, fmtDateTime } from '../utils/format';
import { getApiBase, getToken } from '../api';

/**
 * A4 sale invoice modelled on the standard Pakistani pharmacy format
 * (reference: Lifelink Pharma & Surgical sale invoice):
 *   centred header with DSL / NTN / Cell line → bordered two-column meta block →
 *   product table grouped by manufacturer with "TOTAL <manufacturer>" subtotals →
 *   amount-in-words box beside the totals box → Section-23 warranty footer → signature.
 *
 * Extends the reference with: three adjustable taxes (Sales / Further / AWH),
 * a bank-details block, a signature block and a faint centred logo watermark.
 *
 * Rendered inside a .print-area container; window.print() shows only this.
 */
export default function InvoicePrint({ sale, settings = {} }) {
  if (!sale) return null;

  // Group items by manufacturer, preserving first-seen order
  const groups = [];
  const byMfr = new Map();
  for (const item of sale.items || []) {
    const key = item.manufacturer || 'Other';
    if (!byMfr.has(key)) { byMfr.set(key, []); groups.push(key); }
    byMfr.get(key).push(item);
  }

  const grossValue = (it) => it.trade_price * it.quantity;
  const discValue = (it) => (it.trade_price * it.quantity * (it.discount_percent || 0)) / 100;

  const gross = Number(sale.gross_amount) || 0;
  const discount = Number(sale.discount_amount) || 0;
  const taxable = Math.round((gross - discount) * 100) / 100;
  const salesTaxPct = Number(sale.sales_tax_percent) || 0;
  const furtherTaxPct = Number(sale.further_tax_percent) || 0;
  const awhTaxPct = Number(sale.awh_tax_percent) || 0;
  const salesTaxAmt = Number(sale.sales_tax_amount) || 0;
  const furtherTaxAmt = Number(sale.further_tax_amount) || 0;
  const awhTaxAmt = Number(sale.awh_tax_amount) || 0;
  const net = Number(sale.net_amount) || 0;
  const totalQty = (sale.items || []).reduce((a, i) => a + i.quantity, 0);

  const signatory = settings.invoice_signatory || settings.pharmacy_name || 'My Pharmacy';
  const logoUrl = settings.logo_path ? `${getApiBase()}/uploads/${settings.logo_path}?token=${getToken()}` : null;
  const hasBank = settings.bank_name || settings.bank_account_no || settings.bank_iban || settings.bank_account_title;

  let sr = 0;

  return (
    <div className="print-area bg-white text-black" style={{ position: 'relative', fontFamily: 'Arial, sans-serif', fontSize: '11px' }}>
      {/* Faint centred logo watermark, behind all content */}
      {logoUrl && (
        <img
          src={logoUrl}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
            width: '60%', maxWidth: 380, opacity: 0.06, zIndex: 0, pointerEvents: 'none'
          }}
        />
      )}

      <div style={{ position: 'relative', zIndex: 1 }}>
        {/* Header */}
        <div className="text-center" style={{ borderBottom: '2px solid black', paddingBottom: 6, marginBottom: 6 }}>
          {logoUrl && <img src={logoUrl} alt="" style={{ height: 46, margin: '0 auto 3px', display: 'block' }} />}
          <div style={{ fontSize: '22px', fontWeight: 'bold', lineHeight: 1.1 }}>{settings.pharmacy_name || 'My Pharmacy'}</div>
          {settings.address_line1 && <div>{settings.address_line1}</div>}
          {settings.address_line2 && <div>{settings.address_line2}</div>}
          <div>
            {settings.dsl_no ? `DSL : ${settings.dsl_no}` : ''}
            {settings.ntn ? `${settings.dsl_no ? ',  ' : ''}NTN: ${settings.ntn}` : ''}
            {settings.cell_no ? `${(settings.dsl_no || settings.ntn) ? ',  ' : ''}CELL NO: ${settings.cell_no}` : ''}
          </div>
          <div style={{ fontSize: '14px', fontWeight: 'bold', marginTop: 4, textDecoration: 'underline' }}>Sale Invoice</div>
        </div>

        {/* Meta block — 4-column bordered table (label | value | label | value) */}
        <table className="w-full" style={{ borderCollapse: 'collapse', border: '1px solid black', marginBottom: 6 }}>
          <tbody>
            <tr>
              <td style={mLabel}>Invoice Code</td><td style={mVal}>{sale.invoice_no}</td>
              <td style={mLabel}>Date</td>
              <td style={mVal}>
                {fmtDateTime(sale.created_at)}
                <span style={{ float: 'right' }}>Page 1 of 1</span>
              </td>
            </tr>
            <tr>
              <td style={mLabel}>Party Code</td><td style={mVal}>{sale.customer_id ? String(sale.customer_id).padStart(7, '0') : 'WALK-IN'}</td>
              <td style={mLabel}>Sales Person</td><td style={mVal}>{sale.created_by || '—'}</td>
            </tr>
            <tr>
              <td style={mLabel}>Party Name</td><td style={mVal}>{sale.customer_name || 'CASH SALE - WALKING CUSTOMER'}</td>
              <td style={mLabel}>Delivery Person</td><td style={mVal}>&nbsp;</td>
            </tr>
            <tr>
              <td style={mLabel}>Address</td><td style={mVal}>{sale.customer_address || '—'}</td>
              <td style={mLabel}>Ref No.</td><td style={mVal}>&nbsp;</td>
            </tr>
            <tr>
              <td style={mLabel}>S/Tax Reg #</td><td style={mVal}>{sale.customer_stax || '—'}</td>
              <td style={mLabel}>User Name</td><td style={mVal}>{sale.created_by || '—'}</td>
            </tr>
            <tr>
              <td style={mLabel}>NTN #</td><td style={mVal}>{sale.customer_ntn || '—'}</td>
              <td style={mLabel}>Remarks</td><td style={mVal}>{sale.remarks || '—'}</td>
            </tr>
          </tbody>
        </table>

        {/* Product table, grouped by manufacturer */}
        <table className="w-full" style={{ borderCollapse: 'collapse', border: '1px solid black' }}>
          <thead>
            <tr>
              {['Sr.No', 'Product Name', 'Batch', 'Expiry', 'Qty', 'T.P.', 'Value', 'Disc.%', 'Disc.Value', 'Total'].map((h) => (
                <th key={h} style={{ ...cell, background: '#e8e8e8', fontWeight: 'bold', textAlign: 'center' }}>{h}</th>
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
                ...items.map((it) => {
                  sr += 1;
                  return (
                    <tr key={it.id}>
                      <td style={cellC}>{sr}</td>
                      <td style={cell}>{it.medicine_name}</td>
                      <td style={cellC}>{it.batch_no || '—'}</td>
                      <td style={cellC}>{it.expiry_date ? fmtDate(it.expiry_date) : '—'}</td>
                      <td style={cellR}>{it.quantity}</td>
                      <td style={cellR}>{n2(it.trade_price)}</td>
                      <td style={cellR}>{n2(grossValue(it))}</td>
                      <td style={cellR}>{n2(it.discount_percent)}</td>
                      <td style={cellR}>{n2(discValue(it))}</td>
                      <td style={cellR}>{n2(it.total)}</td>
                    </tr>
                  );
                }),
                <tr key={`${mfr}-sub`}>
                  <td style={cell} />
                  <td style={{ ...cell, fontWeight: 'bold', fontStyle: 'italic' }}>TOTAL {mfr}</td>
                  <td style={cell} /><td style={cell} />
                  <td style={{ ...cellR, fontWeight: 'bold' }}>{sub.qty}</td>
                  <td style={cell} />
                  <td style={{ ...cellR, fontWeight: 'bold' }}>{n2(sub.value)}</td>
                  <td style={cell} />
                  <td style={{ ...cellR, fontWeight: 'bold' }}>{n2(sub.disc)}</td>
                  <td style={{ ...cellR, fontWeight: 'bold' }}>{n2(sub.total)}</td>
                </tr>
              ];
            })}
            <tr>
              <td colSpan={4} style={{ ...cell, fontWeight: 'bold' }}>No. of Products: {sale.items?.length || 0}</td>
              <td style={{ ...cellR, fontWeight: 'bold' }}>{totalQty}</td>
              <td style={{ ...cellR, fontWeight: 'bold' }}>Total:</td>
              <td style={{ ...cellR, fontWeight: 'bold' }}>{n2(gross)}</td>
              <td style={cell} />
              <td style={{ ...cellR, fontWeight: 'bold' }}>{n2(discount)}</td>
              <td style={{ ...cellR, fontWeight: 'bold' }}>{n2(taxable)}</td>
            </tr>
          </tbody>
        </table>

        {/* Amount in words + totals (with the three taxes) */}
        <div className="flex" style={{ gap: 10, marginTop: 6, alignItems: 'stretch' }}>
          <div style={{ flex: 1, border: '1px solid black', padding: 6 }}>
            <div><b>Amount (in words):</b></div>
            <div style={{ marginTop: 3, fontWeight: 'bold', textTransform: 'uppercase' }}>{amountInWords(net)}</div>
          </div>
          <table style={{ border: '1px solid black', borderCollapse: 'collapse', minWidth: 230 }}>
            <tbody>
              <tr><td style={sumL}>Gross Amount</td><td style={sumR}>{money2(gross)}</td></tr>
              <tr><td style={sumL}>Total Discount</td><td style={sumR}>{money2(discount)}</td></tr>
              <tr><td style={sumL}>Sales Tax ({n2(salesTaxPct)}%)</td><td style={sumR}>{money2(salesTaxAmt)}</td></tr>
              <tr><td style={sumL}>Fur. Tax ({n2(furtherTaxPct)}%)</td><td style={sumR}>{money2(furtherTaxAmt)}</td></tr>
              <tr><td style={sumL}>AWH Tax ({n2(awhTaxPct)}%)</td><td style={sumR}>{money2(awhTaxAmt)}</td></tr>
              <tr>
                <td style={{ ...sumL, fontWeight: 'bold', background: '#e8e8e8' }}>Net Total Amount</td>
                <td style={{ ...sumR, fontWeight: 'bold', background: '#e8e8e8' }}>{money2(net)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Bank details + signature */}
        <div className="flex" style={{ gap: 10, marginTop: 6, alignItems: 'stretch' }}>
          <div style={{ flex: 1, border: '1px solid black', padding: '5px 7px' }}>
            <div style={{ fontWeight: 'bold', marginBottom: 2, textDecoration: 'underline' }}>Bank Details</div>
            {hasBank ? (
              <table style={{ fontSize: '10px', lineHeight: 1.5 }}>
                <tbody>
                  {settings.bank_name && <tr><td style={{ paddingRight: 8 }}><b>Bank</b></td><td>{settings.bank_name}</td></tr>}
                  {settings.bank_account_title && <tr><td style={{ paddingRight: 8 }}><b>Title</b></td><td>{settings.bank_account_title}</td></tr>}
                  {settings.bank_account_no && <tr><td style={{ paddingRight: 8 }}><b>A/C No</b></td><td>{settings.bank_account_no}</td></tr>}
                  {settings.bank_iban && <tr><td style={{ paddingRight: 8 }}><b>IBAN</b></td><td>{settings.bank_iban}</td></tr>}
                  {settings.bank_branch && <tr><td style={{ paddingRight: 8 }}><b>Branch</b></td><td>{settings.bank_branch}</td></tr>}
                </tbody>
              </table>
            ) : (
              <div style={{ fontSize: '10px', color: '#444' }}>Configure bank details in Settings → Invoice, Bank &amp; Signature.</div>
            )}
          </div>
          <div style={{ width: 230, border: '1px solid black', padding: '5px 7px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', textAlign: 'center' }}>
            <div style={{ height: 34 }} />
            <div style={{ borderTop: '1px solid black', paddingTop: 3 }}>Authorized Signature</div>
            <div style={{ fontWeight: 'bold', marginTop: 4, textTransform: 'uppercase' }}>FOR {signatory}</div>
          </div>
        </div>

        {/* Section-23 warranty footer (Form 2-A / Form 11 / Form-5) */}
        <div style={{ marginTop: 8, borderTop: '1px solid black', paddingTop: 4 }}>
          <div style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '10px', marginBottom: 2 }}>
            Warranty Under Section 23 (1) (i) Of Drugs Act 1976
          </div>
          <div style={{ fontSize: '7.6px', lineHeight: 1.32 }}>
            <p style={{ margin: '0 0 2px' }}>
              <b>(1) Form 2-A Warranty for Pharma Products (See rule 19 &amp; 30):</b> I, being a person resident in Pakistan carrying on
              business at the above address under the name of {settings.pharmacy_name || 'My Pharmacy'}, being an authorized agent of
              Manufacturers / Principals, do hereby warrant that the drugs described and sold by me and contained in this bill of
              sale / invoice / cash memo do not contravene in any way the provisions of Section 23 of the Drugs Act, 1976.
            </p>
            <p style={{ margin: '0 0 2px' }}>
              <b>(2) Form 11 Warranty for alternative Medicines &amp; Health Products Enlistment Rules 2014 (See Rule 10 (3) &amp; (5)):</b>
              It is hereby certified and I undertake that the above-mentioned finished products of the specified batch number supplied
              by me do not contravene in any way the provisions of the DRAP Act, 2012 and the rules framed thereunder. The authorized
              agent (with related distribution authority letter) shall pass on this warranty to the retailers in his area of
              jurisdiction during the supply of alternative medicine and health products.
            </p>
            <p style={{ margin: '0 0 2px' }}>
              <b>(3) FORM-5 Warranty for Medical Devices [See rule 6 (2)(i), 6(5)(b), 19(7) and 48 (1)(i) under Medical Devices Rules 2017]:</b>
              I do hereby give this warranty that the medical devices described above as sold by me and contained in this bill of sale /
              invoice / cash memo describing the medical devices referred to herein do not contravene in any way the provisions of the
              DRAP Act, 2012 and the rules framed thereunder.
            </p>
            <p style={{ margin: 0 }}>
              <b>Attention:</b> These warranties do not apply to Food products / Sweeteners / other consumer products / General items,
              if any mentioned in this cash memo / invoice, not covered under the ambit of the Drug Regulatory Authority of Pakistan.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

// 2-decimal, no thousands separator — matches the tight numeric columns of the reference
const n2 = (v) => (Number(v) || 0).toFixed(2);
// 2-decimal with thousands separator — for the totals box
const money2 = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const cell = { border: '1px solid black', padding: '2px 4px', textAlign: 'left' };
const cellC = { ...cell, textAlign: 'center' };
const cellR = { ...cell, textAlign: 'right' };
const mLabel = { border: '1px solid black', padding: '2px 5px', fontWeight: 'bold', width: '15%', whiteSpace: 'nowrap' };
const mVal = { border: '1px solid black', padding: '2px 5px', width: '35%' };
const sumL = { border: '1px solid black', padding: '2px 6px', textAlign: 'left' };
const sumR = { border: '1px solid black', padding: '2px 6px', textAlign: 'right' };
