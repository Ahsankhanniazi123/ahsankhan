const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

module.exports = function stockRoutes(db) {
  const router = express.Router();

  function globalThreshold() {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'low_stock_threshold'").get();
    return row ? Number(row.value) || 10 : 10;
  }

  // GET /api/stock/levels?q=&page= — per-medicine totals with their batches
  router.get('/levels', requireModule('stock'), (req, res) => {
    try {
      const q = (req.query.q || '').trim();
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE m.is_active = 1';
      const params = [];
      if (q) {
        where += ' AND (m.name LIKE ? OR m.generic_name LIKE ?)';
        params.push(`%${q}%`, `%${q}%`);
      }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM medicines m ${where}`).get(...params).c;
      const meds = db
        .prepare(
          `SELECT m.id, m.name, m.generic_name, m.manufacturer, m.unit, m.low_stock_threshold,
                  COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS stock_qty
           FROM medicines m ${where}
           ORDER BY m.name COLLATE NOCASE LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      const batchStmt = db.prepare(
        `SELECT s.*, sp.name AS supplier_name FROM stock s
         LEFT JOIN suppliers sp ON sp.id = s.supplier_id
         WHERE s.medicine_id = ? AND s.quantity > 0 ORDER BY s.expiry_date ASC`
      );
      const rows = meds.map((m) => ({ ...m, batches: batchStmt.all(m.id) }));
      res.json({ success: true, data: { rows, total, page, pageSize, threshold: globalThreshold() } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/stock/in — add a stock batch
  router.post('/in', requireModule('stock', true), (req, res) => {
    try {
      const b = req.body || {};
      const med = db.prepare('SELECT * FROM medicines WHERE id = ? AND is_active = 1').get(b.medicine_id);
      if (!med) return res.status(400).json({ success: false, error: 'Select a valid medicine' });
      if (!b.batch_no || !b.expiry_date) {
        return res.status(400).json({ success: false, error: 'Batch number and expiry date are required' });
      }
      const qty = parseInt(b.quantity, 10);
      if (!qty || qty <= 0) return res.status(400).json({ success: false, error: 'Quantity must be a positive number' });
      const info = db
        .prepare('INSERT INTO stock (medicine_id, batch_no, expiry_date, quantity, purchase_price, supplier_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(med.id, String(b.batch_no).trim(), b.expiry_date, qty, Number(b.purchase_price) || 0, b.supplier_id || null);
      const created = db.prepare('SELECT * FROM stock WHERE id = ?').get(info.lastInsertRowid);
      logActivity(db, {
        username: req.user.username, action: 'STOCK_ADDED', module: 'stock',
        recordId: created.id, recordLabel: `${med.name} × ${qty} (batch ${created.batch_no})`, newValue: created
      });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/stock/low — medicines below threshold
  router.get('/low', requireModule('stock'), (req, res) => {
    try {
      const t = globalThreshold();
      const rows = db
        .prepare(
          `SELECT * FROM (
             SELECT m.id, m.name, m.generic_name, m.manufacturer, m.unit,
                    COALESCE(m.low_stock_threshold, ?) AS threshold,
                    COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS stock_qty
             FROM medicines m WHERE m.is_active = 1
           ) WHERE stock_qty < threshold
           ORDER BY stock_qty ASC`
        )
        .all(t);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/stock/expiry?from=&to= — batches expiring in a date range
  router.get('/expiry', requireModule('stock'), (req, res) => {
    try {
      const from = req.query.from || new Date().toISOString().slice(0, 10);
      const defaultTo = new Date();
      defaultTo.setMonth(defaultTo.getMonth() + 3);
      const to = req.query.to || defaultTo.toISOString().slice(0, 10);
      const rows = db
        .prepare(
          `SELECT s.*, m.name AS medicine_name, m.generic_name, m.manufacturer, sp.name AS supplier_name
           FROM stock s
           JOIN medicines m ON m.id = s.medicine_id
           LEFT JOIN suppliers sp ON sp.id = s.supplier_id
           WHERE s.quantity > 0 AND s.expiry_date >= ? AND s.expiry_date <= ?
           ORDER BY s.expiry_date ASC`
        )
        .all(from, to);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/stock/adjust — correct a batch quantity with reason
  router.post('/adjust', requireModule('stock', true), (req, res) => {
    try {
      const { stock_id, new_quantity, reason } = req.body || {};
      const batch = db.prepare('SELECT s.*, m.name AS medicine_name FROM stock s JOIN medicines m ON m.id = s.medicine_id WHERE s.id = ?').get(stock_id);
      if (!batch) return res.status(404).json({ success: false, error: 'Stock batch not found' });
      const newQty = parseInt(new_quantity, 10);
      if (Number.isNaN(newQty) || newQty < 0) {
        return res.status(400).json({ success: false, error: 'New quantity must be zero or a positive number' });
      }
      if (!reason || !String(reason).trim()) {
        return res.status(400).json({ success: false, error: 'A reason is required for stock adjustments' });
      }
      const tx = db.transaction(() => {
        db.prepare('UPDATE stock SET quantity = ? WHERE id = ?').run(newQty, batch.id);
        db.prepare(
          'INSERT INTO stock_adjustments (stock_id, medicine_id, old_quantity, new_quantity, reason, adjusted_by) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(batch.id, batch.medicine_id, batch.quantity, newQty, String(reason).trim(), req.user.username);
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'STOCK_ADJUSTED', module: 'stock',
        recordId: batch.id, recordLabel: `${batch.medicine_name} batch ${batch.batch_no}`,
        oldValue: { quantity: batch.quantity }, newValue: { quantity: newQty, reason }
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/stock/adjustments — adjustment history
  router.get('/adjustments', requireModule('stock'), (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      const total = db.prepare('SELECT COUNT(*) AS c FROM stock_adjustments').get().c;
      const rows = db
        .prepare(
          `SELECT a.*, m.name AS medicine_name, s.batch_no
           FROM stock_adjustments a
           JOIN medicines m ON m.id = a.medicine_id
           LEFT JOIN stock s ON s.id = a.stock_id
           ORDER BY a.id DESC LIMIT ? OFFSET ?`
        )
        .all(pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
