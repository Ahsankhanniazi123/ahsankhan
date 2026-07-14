/**
 * Print an invoice. In the packaged Electron app this renders the invoice to a
 * PDF via the main process (honouring the print CSS) and opens it in the OS PDF
 * viewer — a real preview, and reliable output. In a plain browser (dev / web
 * mode) it falls back to the standard window.print() dialog.
 */
export async function printInvoice(invoiceNo, toast) {
  if (window.medpos?.printInvoice) {
    try {
      await window.medpos.printInvoice(invoiceNo);
      return;
    } catch (err) {
      // Fall through to the browser dialog rather than leaving the user stuck
      if (toast) toast.error(`Could not open the PDF preview (${err.message || err}). Falling back to the print dialog.`);
    }
  }
  window.print();
}
