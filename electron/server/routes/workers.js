const express = require('express');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

module.exports = function workersRoutes(db, { filesDir }) {
  const router = express.Router();

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, filesDir),
    filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname).toLowerCase()}`)
  });
  const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

  const WORKER_FIELDS = [
    'name', 'father_name', 'cnic', 'dob', 'gender', 'phone', 'emergency_contact', 'address', 'city',
    'joining_date', 'designation', 'department', 'employment_type', 'monthly_salary', 'daily_wage',
    'bank_name', 'bank_account', 'notes'
  ];

  function nextEmployeeId() {
    const row = db.prepare("SELECT employee_id FROM workers ORDER BY id DESC LIMIT 1").get();
    let n = 1;
    if (row) {
      const m = /EMP-(\d+)/.exec(row.employee_id);
      if (m) n = parseInt(m[1], 10) + 1;
    }
    return `EMP-${String(n).padStart(3, '0')}`;
  }

  // GET /api/workers?status=active|left|all&q=
  router.get('/', requireModule('workers'), (req, res) => {
    try {
      const status = req.query.status || 'active';
      const q = (req.query.q || '').trim();
      let where = 'WHERE 1=1';
      const params = [];
      if (status !== 'all') { where += ' AND w.status = ?'; params.push(status); }
      if (q) {
        where += ' AND (w.name LIKE ? OR w.designation LIKE ? OR w.employee_id LIKE ?)';
        params.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      const rows = db.prepare(`SELECT w.* FROM workers w ${where} ORDER BY w.name COLLATE NOCASE`).all(...params);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/workers/:id — full detail + this-month attendance summary + salary history
  router.get('/:id', requireModule('workers'), (req, res) => {
    try {
      const worker = db.prepare('SELECT * FROM workers WHERE id = ?').get(req.params.id);
      if (!worker) return res.status(404).json({ success: false, error: 'Worker not found' });
      worker.documents = db.prepare('SELECT * FROM worker_documents WHERE worker_id = ? ORDER BY id DESC').all(worker.id);
      worker.attendance_summary = db
        .prepare(
          `SELECT status, COUNT(*) AS count FROM attendance
           WHERE worker_id = ? AND strftime('%Y-%m', att_date) = strftime('%Y-%m', 'now', 'localtime')
           GROUP BY status`
        )
        .all(worker.id);
      worker.salary_history = db
        .prepare(
          `SELECT e.* FROM expenses e
           JOIN expense_categories ec ON ec.id = e.category_id
           WHERE e.worker_id = ? AND ec.name = 'Staff Salaries' AND e.is_deleted = 0
           ORDER BY e.expense_date DESC LIMIT 24`
        )
        .all(worker.id);
      res.json({ success: true, data: worker });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/workers — multipart with optional photo
  router.post('/', requireModule('workers', true), upload.single('photo'), (req, res) => {
    try {
      const b = req.body || {};
      if (!b.name || !String(b.name).trim()) return res.status(400).json({ success: false, error: 'Worker name is required' });
      const employeeId = nextEmployeeId();
      const info = db
        .prepare(
          `INSERT INTO workers
             (employee_id, name, father_name, cnic, dob, gender, phone, emergency_contact, address, city, photo_path,
              joining_date, designation, department, employment_type, monthly_salary, daily_wage, bank_name, bank_account, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          employeeId, String(b.name).trim(), b.father_name || null, b.cnic || null, b.dob || null, b.gender || null,
          b.phone || null, b.emergency_contact || null, b.address || null, b.city || null,
          req.file ? req.file.filename : null,
          b.joining_date || null, b.designation || null, b.department || null,
          b.employment_type || 'monthly', Number(b.monthly_salary) || 0, Number(b.daily_wage) || 0,
          b.bank_name || null, b.bank_account || null, b.notes || null
        );
      const created = db.prepare('SELECT * FROM workers WHERE id = ?').get(info.lastInsertRowid);
      logActivity(db, { username: req.user.username, action: 'WORKER_CREATED', module: 'workers', recordId: created.id, recordLabel: `${created.employee_id} ${created.name}`, newValue: created });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // PUT /api/workers/:id — multipart with optional new photo
  router.put('/:id', requireModule('workers', true), upload.single('photo'), (req, res) => {
    try {
      const old = db.prepare('SELECT * FROM workers WHERE id = ?').get(req.params.id);
      if (!old) return res.status(404).json({ success: false, error: 'Worker not found' });
      const b = req.body || {};
      const updates = {};
      for (const f of WORKER_FIELDS) {
        if (b[f] !== undefined) updates[f] = b[f] === '' ? null : b[f];
      }
      if (updates.monthly_salary !== undefined) updates.monthly_salary = Number(updates.monthly_salary) || 0;
      if (updates.daily_wage !== undefined) updates.daily_wage = Number(updates.daily_wage) || 0;
      if (req.file) updates.photo_path = req.file.filename;
      if (Object.keys(updates).length === 0) return res.json({ success: true, data: old });
      const setClause = Object.keys(updates).map((k) => `${k} = ?`).join(', ');
      db.prepare(`UPDATE workers SET ${setClause} WHERE id = ?`).run(...Object.values(updates), old.id);
      const updated = db.prepare('SELECT * FROM workers WHERE id = ?').get(old.id);
      logActivity(db, { username: req.user.username, action: 'WORKER_UPDATED', module: 'workers', recordId: old.id, recordLabel: `${old.employee_id} ${updated.name}`, oldValue: old, newValue: updated });
      res.json({ success: true, data: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/workers/:id/left — mark as left
  router.post('/:id/left', requireModule('workers', true), (req, res) => {
    try {
      const worker = db.prepare("SELECT * FROM workers WHERE id = ? AND status = 'active'").get(req.params.id);
      if (!worker) return res.status(404).json({ success: false, error: 'Active worker not found' });
      const leavingDate = req.body?.leaving_date || new Date().toISOString().slice(0, 10);
      db.prepare("UPDATE workers SET status = 'left', leaving_date = ? WHERE id = ?").run(leavingDate, worker.id);
      logActivity(db, {
        username: req.user.username, action: 'WORKER_UPDATED', module: 'workers',
        recordId: worker.id, recordLabel: `${worker.name} marked as left`,
        oldValue: { status: 'active' }, newValue: { status: 'left', leaving_date: leavingDate }
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/workers/:id/documents — upload labelled document
  router.post('/:id/documents', requireModule('workers', true), upload.single('document'), (req, res) => {
    try {
      const worker = db.prepare('SELECT * FROM workers WHERE id = ?').get(req.params.id);
      if (!worker) return res.status(404).json({ success: false, error: 'Worker not found' });
      if (!req.file) return res.status(400).json({ success: false, error: 'No file uploaded' });
      const info = db
        .prepare('INSERT INTO worker_documents (worker_id, doc_type, original_name, stored_name) VALUES (?, ?, ?, ?)')
        .run(worker.id, req.body?.doc_type || 'Other', req.file.originalname, req.file.filename);
      res.json({ success: true, data: db.prepare('SELECT * FROM worker_documents WHERE id = ?').get(info.lastInsertRowid) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
