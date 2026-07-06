const express = require('express');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

module.exports = function expensesRoutes(db, { filesDir }) {
  const router = express.Router();

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, filesDir),
    filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname).toLowerCase()}`)
  });
  const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

  // GET /api/expenses/stats — today / week / month totals
  router.get('/stats', requireModule('expenses'), (req, res) => {
    try {
      const row = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN expense_date = date('now', 'localtime') THEN amount END), 0) AS today,
             COALESCE(SUM(CASE WHEN expense_date >= date('now', 'localtime', '-6 days') THEN amount END), 0) AS week,
             COALESCE(SUM(CASE WHEN strftime('%Y-%m', expense_date) = strftime('%Y-%m', 'now', 'localtime') THEN amount END), 0) AS month,
             COALESCE(SUM(CASE WHEN strftime('%Y-%m', expense_date) = strftime('%Y-%m', 'now', 'localtime') THEN 1 ELSE 0 END), 0) AS month_count
           FROM expenses WHERE is_deleted = 0`
        )
        .get();
      res.json({ success: true, data: row });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/categories', requireModule('expenses'), (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM expense_categories WHERE is_active = 1 ORDER BY name').all();
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/categories', requireModule('expenses', true), (req, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      if (!name) return res.status(400).json({ success: false, error: 'Category name is required' });
      const existing = db.prepare('SELECT id FROM expense_categories WHERE name = ?').get(name);
      if (existing) return res.status(400).json({ success: false, error: 'Category already exists' });
      const info = db.prepare('INSERT INTO expense_categories (name, is_default) VALUES (?, 0)').run(name);
      res.json({ success: true, data: db.prepare('SELECT * FROM expense_categories WHERE id = ?').get(info.lastInsertRowid) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/expenses?from=&to=&category_id=&q=&page=
  router.get('/', requireModule('expenses'), (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE e.is_deleted = 0';
      const params = [];
      if (req.query.from) { where += ' AND e.expense_date >= ?'; params.push(req.query.from); }
      if (req.query.to) { where += ' AND e.expense_date <= ?'; params.push(req.query.to); }
      if (req.query.category_id) { where += ' AND e.category_id = ?'; params.push(req.query.category_id); }
      if (req.query.q) {
        where += ' AND (e.title LIKE ? OR e.paid_to LIKE ? OR e.notes LIKE ?)';
        const like = `%${req.query.q}%`;
        params.push(like, like, like);
      }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM expenses e ${where}`).get(...params).c;
      const sum = db.prepare(`SELECT COALESCE(SUM(e.amount), 0) AS s FROM expenses e ${where}`).get(...params).s;
      const rows = db
        .prepare(
          `SELECT e.*, ec.name AS category_name, w.name AS worker_name, f.stored_name AS receipt_stored_name, f.original_name AS receipt_name
           FROM expenses e
           JOIN expense_categories ec ON ec.id = e.category_id
           LEFT JOIN workers w ON w.id = e.worker_id
           LEFT JOIN file_manager f ON f.id = e.receipt_file_id
           ${where} ORDER BY e.expense_date DESC, e.id DESC LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      // Category spend for the same filter (chart)
      const byCategory = db
        .prepare(
          `SELECT ec.name, COALESCE(SUM(e.amount), 0) AS total
           FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id
           ${where} GROUP BY ec.id ORDER BY total DESC`
        )
        .all(...params);
      res.json({ success: true, data: { rows, total, page, pageSize, sum, byCategory } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/expenses — multipart (optional receipt file)
  router.post('/', requireModule('expenses', true), upload.single('receipt'), (req, res) => {
    try {
      const b = req.body || {};
      const category = db.prepare('SELECT * FROM expense_categories WHERE id = ? AND is_active = 1').get(b.category_id);
      if (!category) return res.status(400).json({ success: false, error: 'Select a valid category' });
      if (!b.title || !String(b.title).trim()) return res.status(400).json({ success: false, error: 'Title is required' });
      const amount = Number(b.amount);
      if (!amount || amount <= 0) return res.status(400).json({ success: false, error: 'Amount must be a positive number' });

      let receiptFileId = null;
      if (req.file) {
        const ins = db
          .prepare(
            `INSERT INTO file_manager (folder_id, original_name, stored_name, file_type, mime_type, size, description, uploaded_by)
             VALUES (NULL, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(req.file.originalname, req.file.filename, path.extname(req.file.originalname).replace('.', '').toLowerCase(),
               req.file.mimetype, req.file.size, `Receipt: ${b.title}`, req.user.username);
        receiptFileId = ins.lastInsertRowid;
      }

      const info = db
        .prepare(
          `INSERT INTO expenses (expense_date, title, category_id, amount, paid_to, payment_method, reference_no, notes, receipt_file_id, worker_id, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          b.expense_date || new Date().toISOString().slice(0, 10),
          String(b.title).trim(), category.id, amount, b.paid_to || null,
          ['cash', 'bank', 'cheque'].includes(b.payment_method) ? b.payment_method : 'cash',
          b.reference_no || null, b.notes || null, receiptFileId,
          b.worker_id ? Number(b.worker_id) : null, req.user.username
        );
      const created = db.prepare('SELECT * FROM expenses WHERE id = ?').get(info.lastInsertRowid);
      logActivity(db, {
        username: req.user.username, action: 'EXPENSE_CREATED', module: 'expenses',
        recordId: created.id, recordLabel: `${created.title} — ${amount.toFixed(2)}`, newValue: created
      });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.delete('/:id', requireModule('expenses', true), (req, res) => {
    try {
      const expense = db.prepare('SELECT * FROM expenses WHERE id = ? AND is_deleted = 0').get(req.params.id);
      if (!expense) return res.status(404).json({ success: false, error: 'Expense not found' });
      db.prepare('UPDATE expenses SET is_deleted = 1 WHERE id = ?').run(expense.id);
      logActivity(db, {
        username: req.user.username, action: 'EXPENSE_DELETED', module: 'expenses',
        recordId: expense.id, recordLabel: expense.title, oldValue: expense
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
