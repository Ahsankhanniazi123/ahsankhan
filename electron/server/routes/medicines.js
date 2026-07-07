const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

module.exports = function medicinesRoutes(db) {
  const router = express.Router();

  // GET /api/medicines?q=&category=&page=&pageSize=
  router.get('/', requireModule('medicines'), (req, res) => {
    try {
      const q = (req.query.q || '').trim();
      const category = (req.query.category || '').trim();
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);

      let where = 'WHERE m.is_active = 1';
      const params = [];
      if (q) {
        where += ' AND (m.name LIKE ? OR m.generic_name LIKE ? OR m.brand LIKE ? OR m.barcode LIKE ?)';
        const like = `%${q}%`;
        params.push(like, like, like, like);
      }
      if (category) {
        where += ' AND m.category = ?';
        params.push(category);
      }

      const total = db.prepare(`SELECT COUNT(*) AS c FROM medicines m ${where}`).get(...params).c;
      const rows = db
        .prepare(
          `SELECT m.*, COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS stock_qty
           FROM medicines m ${where}
           ORDER BY m.name COLLATE NOCASE
           LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/categories', requireModule('medicines'), (req, res) => {
    try {
      const rows = db
        .prepare("SELECT DISTINCT category FROM medicines WHERE is_active = 1 AND category IS NOT NULL AND category != '' ORDER BY category")
        .all();
      res.json({ success: true, data: rows.map((r) => r.category) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/medicines/import — bulk import from a parsed spreadsheet
  // body: { rows: [{ name, generic_name, brand, manufacturer, category, barcode, pack_size, unit,
  //                  trade_price, sale_price, mrp, low_stock_threshold }], skip_existing }
  router.post('/import', requireModule('medicines', true), (req, res) => {
    try {
      const { rows, skip_existing = true } = req.body || {};
      if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(400).json({ success: false, error: 'No rows to import' });
      }
      if (rows.length > 10000) {
        return res.status(400).json({ success: false, error: 'Import at most 10,000 rows at a time' });
      }
      const byBarcode = db.prepare('SELECT id FROM medicines WHERE is_active = 1 AND barcode = ?');
      const byName = db.prepare('SELECT id FROM medicines WHERE is_active = 1 AND name = ? COLLATE NOCASE');
      const ins = db.prepare(
        `INSERT INTO medicines (name, generic_name, brand, manufacturer, category, barcode, pack_size, unit, trade_price, sale_price, mrp, low_stock_threshold)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      let imported = 0;
      let skipped = 0;
      const errors = [];
      const tx = db.transaction(() => {
        rows.forEach((r, idx) => {
          const name = String(r.name || '').trim();
          if (!name) { errors.push({ row: idx + 1, error: 'Missing medicine name' }); return; }
          const barcode = r.barcode ? String(r.barcode).trim() : null;
          const exists = (barcode && byBarcode.get(barcode)) || byName.get(name);
          if (exists) {
            if (skip_existing) { skipped += 1; return; }
            errors.push({ row: idx + 1, error: `"${name}" already exists` });
            return;
          }
          ins.run(
            name,
            r.generic_name ? String(r.generic_name).trim() : null,
            r.brand ? String(r.brand).trim() : null,
            r.manufacturer ? String(r.manufacturer).trim() : null,
            r.category ? String(r.category).trim() : null,
            barcode,
            r.pack_size ? String(r.pack_size).trim() : null,
            r.unit ? String(r.unit).trim() : null,
            Number(r.trade_price) || 0,
            Number(r.sale_price) || 0,
            Number(r.mrp) || 0,
            r.low_stock_threshold !== undefined && r.low_stock_threshold !== '' && r.low_stock_threshold != null
              ? Number(r.low_stock_threshold) : null
          );
          imported += 1;
        });
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'MEDICINES_IMPORTED', module: 'medicines',
        recordLabel: `${imported} imported, ${skipped} skipped, ${errors.length} errors`,
        newValue: { imported, skipped, errors: errors.length }
      });
      res.json({ success: true, data: { imported, skipped, errors } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/', requireModule('medicines', true), (req, res) => {
    try {
      const b = req.body || {};
      if (!b.name || !String(b.name).trim()) {
        return res.status(400).json({ success: false, error: 'Medicine name is required' });
      }
      const info = db
        .prepare(
          `INSERT INTO medicines
             (name, generic_name, brand, manufacturer, category, barcode, pack_size, unit,
              trade_price, sale_price, mrp, requires_prescription, low_stock_threshold)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          String(b.name).trim(), b.generic_name || null, b.brand || null, b.manufacturer || null,
          b.category || null, b.barcode || null, b.pack_size || null, b.unit || null,
          Number(b.trade_price) || 0, Number(b.sale_price) || 0, Number(b.mrp) || 0,
          b.requires_prescription ? 1 : 0, b.low_stock_threshold != null && b.low_stock_threshold !== '' ? Number(b.low_stock_threshold) : null
        );
      const created = db.prepare('SELECT * FROM medicines WHERE id = ?').get(info.lastInsertRowid);
      logActivity(db, { username: req.user.username, action: 'MEDICINE_CREATED', module: 'medicines', recordId: created.id, recordLabel: created.name, newValue: created });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.put('/:id', requireModule('medicines', true), (req, res) => {
    try {
      const old = db.prepare('SELECT * FROM medicines WHERE id = ? AND is_active = 1').get(req.params.id);
      if (!old) return res.status(404).json({ success: false, error: 'Medicine not found' });
      const b = req.body || {};
      db.prepare(
        `UPDATE medicines SET
           name = ?, generic_name = ?, brand = ?, manufacturer = ?, category = ?, barcode = ?,
           pack_size = ?, unit = ?, trade_price = ?, sale_price = ?, mrp = ?,
           requires_prescription = ?, low_stock_threshold = ?
         WHERE id = ?`
      ).run(
        b.name != null ? String(b.name).trim() : old.name,
        b.generic_name ?? old.generic_name, b.brand ?? old.brand, b.manufacturer ?? old.manufacturer,
        b.category ?? old.category, b.barcode ?? old.barcode, b.pack_size ?? old.pack_size, b.unit ?? old.unit,
        b.trade_price != null ? Number(b.trade_price) : old.trade_price,
        b.sale_price != null ? Number(b.sale_price) : old.sale_price,
        b.mrp != null ? Number(b.mrp) : old.mrp,
        b.requires_prescription != null ? (b.requires_prescription ? 1 : 0) : old.requires_prescription,
        b.low_stock_threshold !== undefined ? (b.low_stock_threshold === '' || b.low_stock_threshold == null ? null : Number(b.low_stock_threshold)) : old.low_stock_threshold,
        old.id
      );
      const updated = db.prepare('SELECT * FROM medicines WHERE id = ?').get(old.id);
      logActivity(db, { username: req.user.username, action: 'MEDICINE_UPDATED', module: 'medicines', recordId: old.id, recordLabel: updated.name, oldValue: old, newValue: updated });
      res.json({ success: true, data: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.delete('/:id', requireModule('medicines', true), (req, res) => {
    try {
      const med = db.prepare('SELECT * FROM medicines WHERE id = ? AND is_active = 1').get(req.params.id);
      if (!med) return res.status(404).json({ success: false, error: 'Medicine not found' });
      const hasStock = db.prepare('SELECT COUNT(*) AS c FROM stock WHERE medicine_id = ? AND quantity > 0').get(med.id).c;
      const hasSales = db.prepare('SELECT COUNT(*) AS c FROM sale_items WHERE medicine_id = ?').get(med.id).c;
      if (hasStock || hasSales) {
        return res.status(400).json({ success: false, error: 'Cannot delete — this medicine has stock or sales history' });
      }
      db.prepare('UPDATE medicines SET is_active = 0 WHERE id = ?').run(med.id);
      logActivity(db, { username: req.user.username, action: 'MEDICINE_DELETED', module: 'medicines', recordId: med.id, recordLabel: med.name, oldValue: med });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
