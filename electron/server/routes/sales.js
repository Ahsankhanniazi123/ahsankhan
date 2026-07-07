const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');
const { nextDocNumber } = require('../helpers/invoice-no');
const { getCustomerBalance, postLedgerTransaction } = require('../helpers/ledger');

module.exports = function salesRoutes(db) {
  const router = express.Router();

  // GET /api/sales/search-medicines?q= — live POS search by name / generic / barcode
  router.get('/search-medicines', requireModule('pos'), (req, res) => {
    try {
      const q = (req.query.q || '').trim();
      if (!q) return res.json({ success: true, data: [] });
      const like = `%${q}%`;
      const rows = db
        .prepare(
          `SELECT m.id, m.name, m.generic_name, m.brand, m.manufacturer, m.unit, m.pack_size,
                  m.trade_price, m.sale_price, m.mrp, m.requires_prescription,
                  COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS stock_qty,
                  (SELECT s.batch_no FROM stock s WHERE s.medicine_id = m.id AND s.quantity > 0 ORDER BY s.expiry_date ASC LIMIT 1) AS fifo_batch,
                  (SELECT s.expiry_date FROM stock s WHERE s.medicine_id = m.id AND s.quantity > 0 ORDER BY s.expiry_date ASC LIMIT 1) AS fifo_expiry
           FROM medicines m
           WHERE m.is_active = 1 AND (m.name LIKE ? OR m.generic_name LIKE ? OR m.barcode LIKE ? OR m.brand LIKE ?)
           ORDER BY m.name COLLATE NOCASE LIMIT 15`
        )
        .all(like, like, like, like);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/sales/search-customers?q= — POS customer picker (with live ledger balance)
  router.get('/search-customers', requireModule('pos'), (req, res) => {
    try {
      const q = (req.query.q || '').trim();
      const like = `%${q}%`;
      const rows = db
        .prepare(
          `SELECT c.id, c.name, c.phone, c.credit_limit,
                  COALESCE((SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END)
                            FROM ledger_transactions t WHERE t.customer_id = c.id), 0) AS balance
           FROM customers c
           WHERE c.is_active = 1 AND (c.name LIKE ? OR c.phone LIKE ?)
           ORDER BY c.name COLLATE NOCASE LIMIT 10`
        )
        .all(like, like);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/sales — checkout
  // body: { items: [{ medicine_id, quantity, discount_percent }], customer_id?, payment_method, remarks }
  router.post('/', requireModule('pos', true), (req, res) => {
    try {
      const { items, customer_id, payment_method = 'cash', remarks } = req.body || {};
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, error: 'Cart is empty' });
      }
      if (!['cash', 'card', 'credit', 'ledger'].includes(payment_method)) {
        return res.status(400).json({ success: false, error: 'Invalid payment method' });
      }

      let customer = null;
      if (customer_id) {
        customer = db.prepare('SELECT * FROM customers WHERE id = ? AND is_active = 1').get(customer_id);
        if (!customer) return res.status(400).json({ success: false, error: 'Customer not found' });
      }
      if ((payment_method === 'ledger' || payment_method === 'credit') && !customer) {
        return res.status(400).json({ success: false, error: `A customer must be selected for ${payment_method} payment` });
      }

      // Validate items and compute totals server-side (unit price = trade price, per invoice format)
      let gross = 0;
      let discountTotal = 0;
      const lines = [];
      for (const it of items) {
        const med = db.prepare('SELECT * FROM medicines WHERE id = ? AND is_active = 1').get(it.medicine_id);
        if (!med) return res.status(400).json({ success: false, error: `Medicine #${it.medicine_id} not found` });
        const qty = parseInt(it.quantity, 10);
        if (!qty || qty <= 0) return res.status(400).json({ success: false, error: `Invalid quantity for ${med.name}` });
        const disc = Math.min(100, Math.max(0, Number(it.discount_percent) || 0));
        const available = db.prepare('SELECT COALESCE(SUM(quantity), 0) AS q FROM stock WHERE medicine_id = ?').get(med.id).q;
        if (available < qty) {
          return res.status(400).json({ success: false, error: `Insufficient stock for ${med.name} — only ${available} available` });
        }
        const lineGross = med.trade_price * qty;
        const lineDiscount = lineGross * (disc / 100);
        gross += lineGross;
        discountTotal += lineDiscount;
        lines.push({ med, qty, disc });
      }
      gross = Math.round(gross * 100) / 100;
      discountTotal = Math.round(discountTotal * 100) / 100;

      // Taxes: three per-invoice percentages set at checkout, applied to the taxable amount
      // (gross − discount). Net Total = taxable + taxes.
      const clampPct = (v) => Math.min(100, Math.max(0, Number(v) || 0));
      const salesTaxPct = clampPct(req.body.sales_tax_percent);
      const furtherTaxPct = clampPct(req.body.further_tax_percent);
      const awhTaxPct = clampPct(req.body.awh_tax_percent);
      const taxable = Math.round((gross - discountTotal) * 100) / 100;
      const salesTaxAmount = Math.round(taxable * salesTaxPct) / 100;
      const furtherTaxAmount = Math.round(taxable * furtherTaxPct) / 100;
      const awhTaxAmount = Math.round(taxable * awhTaxPct) / 100;
      const taxTotal = Math.round((salesTaxAmount + furtherTaxAmount + awhTaxAmount) * 100) / 100;
      const net = Math.round((taxable + taxTotal) * 100) / 100;

      // Ledger payment: block if balance + credit limit can't cover the sale
      if (payment_method === 'ledger') {
        const balance = getCustomerBalance(db, customer.id);
        if (balance - net < -(customer.credit_limit || 0)) {
          return res.status(400).json({
            success: false,
            error: `Insufficient ledger balance. Balance: ${balance.toFixed(2)}, credit limit: ${(customer.credit_limit || 0).toFixed(2)}, sale: ${net.toFixed(2)}`
          });
        }
      }

      let saleId;
      const invoiceNo = nextDocNumber(db, { prefix: invoicePrefix(db), table: 'sales', column: 'invoice_no' });

      const checkout = db.transaction(() => {
        const saleInfo = db
          .prepare(
            `INSERT INTO sales
               (invoice_no, customer_id, customer_name, gross_amount, discount_amount,
                sales_tax_percent, further_tax_percent, awh_tax_percent,
                sales_tax_amount, further_tax_amount, awh_tax_amount, tax_total,
                net_amount, payment_method, remarks, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            invoiceNo, customer ? customer.id : null, customer ? customer.name : 'Walk-in Customer',
            gross, discountTotal,
            salesTaxPct, furtherTaxPct, awhTaxPct,
            salesTaxAmount, furtherTaxAmount, awhTaxAmount, taxTotal,
            net, payment_method, remarks || null, req.user.username
          );
        saleId = saleInfo.lastInsertRowid;

        const insItem = db.prepare(
          `INSERT INTO sale_items
             (sale_id, medicine_id, stock_id, medicine_name, manufacturer, batch_no, expiry_date, quantity, trade_price, discount_percent, total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const decStock = db.prepare('UPDATE stock SET quantity = quantity - ? WHERE id = ?');
        const fifoBatches = db.prepare(
          'SELECT * FROM stock WHERE medicine_id = ? AND quantity > 0 ORDER BY expiry_date ASC, id ASC'
        );

        // FIFO allocation: draw from oldest-expiry batches first, one sale_item row per batch drawn
        for (const { med, qty, disc } of lines) {
          let remaining = qty;
          for (const batch of fifoBatches.all(med.id)) {
            if (remaining <= 0) break;
            const take = Math.min(batch.quantity, remaining);
            const lineTotal = Math.round(med.trade_price * take * (1 - disc / 100) * 100) / 100;
            insItem.run(saleId, med.id, batch.id, med.name, med.manufacturer, batch.batch_no, batch.expiry_date, take, med.trade_price, disc, lineTotal);
            decStock.run(take, batch.id);
            remaining -= take;
          }
          if (remaining > 0) throw new Error(`Stock changed while checking out ${med.name} — please retry`);
        }

        // Ledger & credit payments post a debit against the customer's ledger
        if (payment_method === 'ledger' || payment_method === 'credit') {
          postLedgerTransaction(db, {
            customerId: customer.id, type: 'debit', amount: net,
            description: `Sale ${invoiceNo}`, paymentMethod: payment_method,
            saleId, createdBy: req.user.username
          });
        }
      });
      checkout();

      const sale = getSaleWithItems(db, saleId);
      logActivity(db, {
        username: req.user.username, action: 'SALE_CREATED', module: 'pos',
        recordId: saleId, recordLabel: `${invoiceNo} — ${sale.customer_name} — ${net.toFixed(2)}`,
        newValue: { invoice_no: invoiceNo, customer: sale.customer_name, net_amount: net, payment_method, items: items.length }
      });
      res.json({ success: true, data: sale });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/sales?from=&to=&q=&page=
  router.get('/', requireModule('pos'), (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE s.is_deleted = 0';
      const params = [];
      if (req.query.from) { where += " AND date(s.created_at) >= ?"; params.push(req.query.from); }
      if (req.query.to) { where += " AND date(s.created_at) <= ?"; params.push(req.query.to); }
      if (req.query.q) {
        where += ' AND (s.invoice_no LIKE ? OR s.customer_name LIKE ?)';
        params.push(`%${req.query.q}%`, `%${req.query.q}%`);
      }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM sales s ${where}`).get(...params).c;
      const rows = db
        .prepare(
          `SELECT s.*, (SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = s.id) AS item_count
           FROM sales s ${where} ORDER BY s.id DESC LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/sales/:id — full sale for invoice printing
  router.get('/:id', requireModule('pos'), (req, res) => {
    try {
      const sale = getSaleWithItems(db, req.params.id);
      if (!sale) return res.status(404).json({ success: false, error: 'Sale not found' });
      res.json({ success: true, data: sale });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // DELETE /api/sales/:id — void a sale: restock batches, reverse ledger entry
  router.delete('/:id', requireModule('pos', true), (req, res) => {
    try {
      const sale = db.prepare('SELECT * FROM sales WHERE id = ? AND is_deleted = 0').get(req.params.id);
      if (!sale) return res.status(404).json({ success: false, error: 'Sale not found' });
      const itemsRows = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(sale.id);
      const tx = db.transaction(() => {
        const incStock = db.prepare('UPDATE stock SET quantity = quantity + ? WHERE id = ?');
        for (const it of itemsRows) {
          if (it.stock_id) incStock.run(it.quantity, it.stock_id);
        }
        if ((sale.payment_method === 'ledger' || sale.payment_method === 'credit') && sale.customer_id) {
          postLedgerTransaction(db, {
            customerId: sale.customer_id, type: 'credit', amount: sale.net_amount,
            description: `Reversal of voided sale ${sale.invoice_no}`, createdBy: req.user.username
          });
        }
        db.prepare('UPDATE sales SET is_deleted = 1 WHERE id = ?').run(sale.id);
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'SALE_DELETED', module: 'pos',
        recordId: sale.id, recordLabel: sale.invoice_no, oldValue: sale
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  function invoicePrefix(db) {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'invoice_prefix'").get();
    return (row && row.value) || 'INV';
  }

  function getSaleWithItems(db, id) {
    const sale = db
      .prepare(
        `SELECT s.*, c.address AS customer_address, c.ntn AS customer_ntn, c.stax_reg AS customer_stax, c.phone AS customer_phone
         FROM sales s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.id = ?`
      )
      .get(id);
    if (!sale) return null;
    sale.items = db
      .prepare(
        `SELECT i.*, COALESCE((SELECT SUM(ri.quantity) FROM sale_return_items ri WHERE ri.sale_item_id = i.id), 0) AS returned_qty
         FROM sale_items i WHERE i.sale_id = ? ORDER BY i.id`
      )
      .all(id);
    sale.returns = db.prepare('SELECT * FROM sale_returns WHERE sale_id = ? ORDER BY id').all(id);
    return sale;
  }

  return router;
};
