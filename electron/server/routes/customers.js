const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

module.exports = function customersRoutes(db) {
  const router = express.Router();

  const BALANCE_SELECT = `COALESCE((SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END)
                                    FROM ledger_transactions t WHERE t.customer_id = c.id), 0) AS balance`;

  router.get('/', requireModule('customers'), (req, res) => {
    try {
      const q = (req.query.q || '').trim();
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE c.is_active = 1';
      const params = [];
      if (q) {
        where += ' AND (c.name LIKE ? OR c.phone LIKE ?)';
        params.push(`%${q}%`, `%${q}%`);
      }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM customers c ${where}`).get(...params).c;
      const rows = db
        .prepare(
          `SELECT c.*, ${BALANCE_SELECT},
                  (SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.is_deleted = 0) AS sale_count
           FROM customers c ${where} ORDER BY c.name COLLATE NOCASE LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/:id', requireModule('customers'), (req, res) => {
    try {
      const customer = db
        .prepare(`SELECT c.*, ${BALANCE_SELECT} FROM customers c WHERE c.id = ? AND c.is_active = 1`)
        .get(req.params.id);
      if (!customer) return res.status(404).json({ success: false, error: 'Customer not found' });
      customer.sales = db
        .prepare('SELECT * FROM sales WHERE customer_id = ? AND is_deleted = 0 ORDER BY id DESC LIMIT 50')
        .all(customer.id);
      customer.ledger = db
        .prepare('SELECT * FROM ledger_transactions WHERE customer_id = ? ORDER BY id DESC LIMIT 50')
        .all(customer.id);
      res.json({ success: true, data: customer });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/', requireModule('customers', true), (req, res) => {
    try {
      const b = req.body || {};
      if (!b.name || !String(b.name).trim()) {
        return res.status(400).json({ success: false, error: 'Customer name is required' });
      }
      const info = db
        .prepare('INSERT INTO customers (name, phone, address, ntn, stax_reg, credit_limit) VALUES (?, ?, ?, ?, ?, ?)')
        .run(String(b.name).trim(), b.phone || null, b.address || null, b.ntn || null, b.stax_reg || null, Number(b.credit_limit) || 0);
      const created = db.prepare('SELECT * FROM customers WHERE id = ?').get(info.lastInsertRowid);
      logActivity(db, { username: req.user.username, action: 'CUSTOMER_CREATED', module: 'customers', recordId: created.id, recordLabel: created.name, newValue: created });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.put('/:id', requireModule('customers', true), (req, res) => {
    try {
      const old = db.prepare('SELECT * FROM customers WHERE id = ? AND is_active = 1').get(req.params.id);
      if (!old) return res.status(404).json({ success: false, error: 'Customer not found' });
      const b = req.body || {};
      db.prepare(
        'UPDATE customers SET name = ?, phone = ?, address = ?, ntn = ?, stax_reg = ? WHERE id = ?'
      ).run(
        b.name != null ? String(b.name).trim() : old.name,
        b.phone ?? old.phone, b.address ?? old.address, b.ntn ?? old.ntn, b.stax_reg ?? old.stax_reg, old.id
      );
      const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(old.id);
      logActivity(db, { username: req.user.username, action: 'CUSTOMER_UPDATED', module: 'customers', recordId: old.id, recordLabel: updated.name, oldValue: old, newValue: updated });
      res.json({ success: true, data: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
