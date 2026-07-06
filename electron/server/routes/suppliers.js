const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

module.exports = function suppliersRoutes(db) {
  const router = express.Router();

  router.get('/', requireModule('suppliers'), (req, res) => {
    try {
      const q = (req.query.q || '').trim();
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE s.is_active = 1';
      const params = [];
      if (q) {
        where += ' AND (s.name LIKE ? OR s.contact_person LIKE ? OR s.phone LIKE ?)';
        params.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM suppliers s ${where}`).get(...params).c;
      const rows = db
        .prepare(
          `SELECT s.*,
                  (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id) AS purchase_count,
                  (SELECT COALESCE(SUM(p.total_amount), 0) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'received') AS purchase_total
           FROM suppliers s ${where} ORDER BY s.name COLLATE NOCASE LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/:id/purchases', requireModule('suppliers'), (req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT p.*, (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
           FROM purchases p WHERE p.supplier_id = ? ORDER BY p.id DESC LIMIT 100`
        )
        .all(req.params.id);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/', requireModule('suppliers', true), (req, res) => {
    try {
      const b = req.body || {};
      if (!b.name || !String(b.name).trim()) {
        return res.status(400).json({ success: false, error: 'Supplier name is required' });
      }
      const info = db
        .prepare('INSERT INTO suppliers (name, contact_person, phone, email, address, ntn) VALUES (?, ?, ?, ?, ?, ?)')
        .run(String(b.name).trim(), b.contact_person || null, b.phone || null, b.email || null, b.address || null, b.ntn || null);
      const created = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(info.lastInsertRowid);
      logActivity(db, { username: req.user.username, action: 'SUPPLIER_CREATED', module: 'suppliers', recordId: created.id, recordLabel: created.name, newValue: created });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.put('/:id', requireModule('suppliers', true), (req, res) => {
    try {
      const old = db.prepare('SELECT * FROM suppliers WHERE id = ? AND is_active = 1').get(req.params.id);
      if (!old) return res.status(404).json({ success: false, error: 'Supplier not found' });
      const b = req.body || {};
      db.prepare(
        'UPDATE suppliers SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?, ntn = ? WHERE id = ?'
      ).run(
        b.name != null ? String(b.name).trim() : old.name,
        b.contact_person ?? old.contact_person, b.phone ?? old.phone, b.email ?? old.email,
        b.address ?? old.address, b.ntn ?? old.ntn, old.id
      );
      const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(old.id);
      logActivity(db, { username: req.user.username, action: 'SUPPLIER_UPDATED', module: 'suppliers', recordId: old.id, recordLabel: updated.name, oldValue: old, newValue: updated });
      res.json({ success: true, data: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.delete('/:id', requireModule('suppliers', true), (req, res) => {
    try {
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ? AND is_active = 1').get(req.params.id);
      if (!supplier) return res.status(404).json({ success: false, error: 'Supplier not found' });
      const linked = db.prepare('SELECT COUNT(*) AS c FROM purchases WHERE supplier_id = ?').get(supplier.id).c;
      if (linked) {
        return res.status(400).json({ success: false, error: 'Cannot delete — this supplier has linked purchases' });
      }
      db.prepare('UPDATE suppliers SET is_active = 0 WHERE id = ?').run(supplier.id);
      logActivity(db, { username: req.user.username, action: 'SUPPLIER_UPDATED', module: 'suppliers', recordId: supplier.id, recordLabel: `${supplier.name} deleted`, oldValue: supplier });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
