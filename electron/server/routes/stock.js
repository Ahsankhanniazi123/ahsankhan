const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');
const { nextDocNumber } = require('../helpers/invoice-no');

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

  // POST /api/stock/import — bulk opening stock from a parsed spreadsheet
  // body: { rows: [{ medicine (name or barcode), batch_no, expiry_date, quantity, purchase_price }] }
  router.post('/import', requireModule('stock', true), (req, res) => {
    try {
      const { rows } = req.body || {};
      if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(400).json({ success: false, error: 'No rows to import' });
      }
      if (rows.length > 10000) {
        return res.status(400).json({ success: false, error: 'Import at most 10,000 rows at a time' });
      }
      const byBarcode = db.prepare('SELECT id, name FROM medicines WHERE is_active = 1 AND barcode = ?');
      const byName = db.prepare('SELECT id, name FROM medicines WHERE is_active = 1 AND name = ? COLLATE NOCASE');
      const ins = db.prepare(
        'INSERT INTO stock (medicine_id, batch_no, expiry_date, quantity, purchase_price) VALUES (?, ?, ?, ?, ?)'
      );
      let imported = 0;
      const errors = [];
      const tx = db.transaction(() => {
        rows.forEach((r, idx) => {
          const key = String(r.medicine || '').trim();
          if (!key) { errors.push({ row: idx + 1, error: 'Missing medicine name/barcode' }); return; }
          const med = byBarcode.get(key) || byName.get(key);
          if (!med) { errors.push({ row: idx + 1, error: `Medicine "${key}" not found — import it first` }); return; }
          const qty = parseInt(r.quantity, 10);
          if (!qty || qty <= 0) { errors.push({ row: idx + 1, error: `Invalid quantity for ${med.name}` }); return; }
          const expiry = String(r.expiry_date || '').trim();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
            errors.push({ row: idx + 1, error: `Expiry for ${med.name} must be YYYY-MM-DD` });
            return;
          }
          ins.run(med.id, String(r.batch_no || 'OPENING').trim(), expiry, qty, Number(r.purchase_price) || 0);
          imported += 1;
        });
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'STOCK_IMPORTED', module: 'stock',
        recordLabel: `${imported} batches imported, ${errors.length} errors`,
        newValue: { imported, errors: errors.length }
      });
      res.json({ success: true, data: { imported, errors } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/stock/supplier-returns — send near-expiry/damaged batches back to a supplier
  // body: { supplier_id, items: [{ stock_id, quantity }], notes }
  router.post('/supplier-returns', requireModule('stock', true), (req, res) => {
    try {
      const { supplier_id, items, notes } = req.body || {};
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ? AND is_active = 1').get(supplier_id);
      if (!supplier) return res.status(400).json({ success: false, error: 'Select a valid supplier' });
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, error: 'Select at least one batch to return' });
      }
      const lines = [];
      let totalValue = 0;
      for (const it of items) {
        const batch = db
          .prepare('SELECT s.*, m.name AS medicine_name FROM stock s JOIN medicines m ON m.id = s.medicine_id WHERE s.id = ?')
          .get(it.stock_id);
        if (!batch) return res.status(400).json({ success: false, error: `Batch #${it.stock_id} not found` });
        const qty = parseInt(it.quantity, 10);
        if (!qty || qty <= 0) return res.status(400).json({ success: false, error: `Invalid quantity for ${batch.medicine_name}` });
        if (qty > batch.quantity) {
          return res.status(400).json({ success: false, error: `Only ${batch.quantity} left in ${batch.medicine_name} batch ${batch.batch_no}` });
        }
        const value = Math.round(qty * batch.purchase_price * 100) / 100;
        totalValue += value;
        lines.push({ batch, qty, value });
      }
      totalValue = Math.round(totalValue * 100) / 100;

      const srNo = nextDocNumber(db, { prefix: 'SR', table: 'supplier_returns', column: 'sr_no' });
      let returnId;
      const tx = db.transaction(() => {
        const info = db
          .prepare('INSERT INTO supplier_returns (sr_no, supplier_id, total_value, notes, created_by) VALUES (?, ?, ?, ?, ?)')
          .run(srNo, supplier.id, totalValue, notes || null, req.user.username);
        returnId = info.lastInsertRowid;
        const insItem = db.prepare(
          `INSERT INTO supplier_return_items (return_id, stock_id, medicine_id, medicine_name, batch_no, expiry_date, quantity, purchase_price, value)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const dec = db.prepare('UPDATE stock SET quantity = quantity - ? WHERE id = ?');
        for (const { batch, qty, value } of lines) {
          insItem.run(returnId, batch.id, batch.medicine_id, batch.medicine_name, batch.batch_no, batch.expiry_date, qty, batch.purchase_price, value);
          dec.run(qty, batch.id);
        }
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'SUPPLIER_RETURN_CREATED', module: 'stock',
        recordId: returnId, recordLabel: `${srNo} — ${supplier.name} — ${totalValue.toFixed(2)}`,
        newValue: { sr_no: srNo, supplier: supplier.name, total_value: totalValue, items: lines.length }
      });
      const created = db.prepare('SELECT * FROM supplier_returns WHERE id = ?').get(returnId);
      created.items = db.prepare('SELECT * FROM supplier_return_items WHERE return_id = ?').all(returnId);
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/stock/supplier-returns — history
  router.get('/supplier-returns', requireModule('stock'), (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      const total = db.prepare('SELECT COUNT(*) AS c FROM supplier_returns').get().c;
      const rows = db
        .prepare(
          `SELECT r.*, s.name AS supplier_name,
                  (SELECT COUNT(*) FROM supplier_return_items i WHERE i.return_id = r.id) AS item_count
           FROM supplier_returns r JOIN suppliers s ON s.id = r.supplier_id
           ORDER BY r.id DESC LIMIT ? OFFSET ?`
        )
        .all(pageSize, (page - 1) * pageSize);
      const itemStmt = db.prepare('SELECT * FROM supplier_return_items WHERE return_id = ?');
      rows.forEach((r) => { r.items = itemStmt.all(r.id); });
      res.json({ success: true, data: { rows, total, page, pageSize } });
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
