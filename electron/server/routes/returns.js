const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');
const { nextDocNumber } = require('../helpers/invoice-no');
const { postLedgerTransaction } = require('../helpers/ledger');

module.exports = function returnsRoutes(db) {
  const router = express.Router();

  function getReturnWithItems(id) {
    const ret = db.prepare('SELECT * FROM sale_returns WHERE id = ?').get(id);
    if (!ret) return null;
    ret.items = db.prepare('SELECT * FROM sale_return_items WHERE return_id = ? ORDER BY id').all(id);
    return ret;
  }

  // GET /api/returns?from=&to=&q=&page=
  router.get('/', requireModule('pos'), (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE 1=1';
      const params = [];
      if (req.query.from) { where += ' AND date(r.created_at) >= ?'; params.push(req.query.from); }
      if (req.query.to) { where += ' AND date(r.created_at) <= ?'; params.push(req.query.to); }
      if (req.query.q) {
        where += ' AND (r.return_no LIKE ? OR r.invoice_no LIKE ? OR r.customer_name LIKE ?)';
        const like = `%${req.query.q}%`;
        params.push(like, like, like);
      }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM sale_returns r ${where}`).get(...params).c;
      const rows = db
        .prepare(
          `SELECT r.*, (SELECT COUNT(*) FROM sale_return_items i WHERE i.return_id = r.id) AS item_count
           FROM sale_returns r ${where} ORDER BY r.id DESC LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/:id', requireModule('pos'), (req, res) => {
    try {
      const ret = getReturnWithItems(req.params.id);
      if (!ret) return res.status(404).json({ success: false, error: 'Return not found' });
      res.json({ success: true, data: ret });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/returns — { sale_id, items: [{ sale_item_id, quantity }], refund_method, reason }
  router.post('/', requireModule('pos', true), (req, res) => {
    try {
      const { sale_id, items, refund_method = 'cash', reason } = req.body || {};
      if (!['cash', 'ledger_credit'].includes(refund_method)) {
        return res.status(400).json({ success: false, error: 'Invalid refund method' });
      }
      const sale = db.prepare('SELECT * FROM sales WHERE id = ? AND is_deleted = 0').get(sale_id);
      if (!sale) return res.status(404).json({ success: false, error: 'Sale not found' });
      if (refund_method === 'ledger_credit' && !sale.customer_id) {
        return res.status(400).json({ success: false, error: 'Ledger credit refund needs a sale with a customer — use cash refund for walk-ins' });
      }
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, error: 'Select at least one item to return' });
      }

      // Validate each line against sold minus previously returned quantity
      const alreadyReturned = db.prepare(
        'SELECT COALESCE(SUM(quantity), 0) AS q FROM sale_return_items WHERE sale_item_id = ?'
      );
      const lines = [];
      let total = 0;
      for (const it of items) {
        const saleItem = db.prepare('SELECT * FROM sale_items WHERE id = ? AND sale_id = ?').get(it.sale_item_id, sale.id);
        if (!saleItem) return res.status(400).json({ success: false, error: `Item #${it.sale_item_id} is not part of this sale` });
        const qty = parseInt(it.quantity, 10);
        if (!qty || qty <= 0) return res.status(400).json({ success: false, error: `Invalid return quantity for ${saleItem.medicine_name}` });
        const returnable = saleItem.quantity - alreadyReturned.get(saleItem.id).q;
        if (qty > returnable) {
          return res.status(400).json({ success: false, error: `Only ${returnable} of ${saleItem.medicine_name} can still be returned` });
        }
        const lineTotal = Math.round(saleItem.trade_price * qty * (1 - (saleItem.discount_percent || 0) / 100) * 100) / 100;
        total += lineTotal;
        lines.push({ saleItem, qty, lineTotal });
      }
      total = Math.round(total * 100) / 100;

      const returnNo = nextDocNumber(db, { prefix: 'RET', table: 'sale_returns', column: 'return_no' });
      let returnId;
      const tx = db.transaction(() => {
        const info = db
          .prepare(
            `INSERT INTO sale_returns (return_no, sale_id, invoice_no, customer_id, customer_name, total_amount, refund_method, reason, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(returnNo, sale.id, sale.invoice_no, sale.customer_id, sale.customer_name, total, refund_method, reason || null, req.user.username);
        returnId = info.lastInsertRowid;

        const insItem = db.prepare(
          `INSERT INTO sale_return_items (return_id, sale_item_id, medicine_id, medicine_name, stock_id, batch_no, quantity, unit_price, discount_percent, total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const restock = db.prepare('UPDATE stock SET quantity = quantity + ? WHERE id = ?');
        for (const { saleItem, qty, lineTotal } of lines) {
          insItem.run(returnId, saleItem.id, saleItem.medicine_id, saleItem.medicine_name, saleItem.stock_id, saleItem.batch_no, qty, saleItem.trade_price, saleItem.discount_percent || 0, lineTotal);
          if (saleItem.stock_id) restock.run(qty, saleItem.stock_id); // back into the exact batch it came from
        }

        if (refund_method === 'ledger_credit') {
          postLedgerTransaction(db, {
            customerId: sale.customer_id, type: 'credit', amount: total,
            description: `Return ${returnNo} against ${sale.invoice_no}`,
            createdBy: req.user.username
          });
        }
      });
      tx();

      logActivity(db, {
        username: req.user.username, action: 'SALE_RETURNED', module: 'pos',
        recordId: returnId, recordLabel: `${returnNo} against ${sale.invoice_no} — ${total.toFixed(2)} (${refund_method})`,
        newValue: { return_no: returnNo, invoice_no: sale.invoice_no, total, refund_method, items: lines.length, reason: reason || null }
      });
      res.json({ success: true, data: getReturnWithItems(returnId) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
