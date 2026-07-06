const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

const STATUSES = ['present', 'absent', 'half_day', 'leave', 'holiday', 'off'];

module.exports = function attendanceRoutes(db) {
  const router = express.Router();

  // GET /api/attendance?date=YYYY-MM-DD — all active workers with any marks for that day
  router.get('/', requireModule('attendance'), (req, res) => {
    try {
      const date = req.query.date || new Date().toISOString().slice(0, 10);
      const rows = db
        .prepare(
          `SELECT w.id AS worker_id, w.employee_id, w.name, w.designation, w.photo_path,
                  a.id AS attendance_id, a.status, a.check_in, a.check_out, a.overtime_hours, a.notes
           FROM workers w
           LEFT JOIN attendance a ON a.worker_id = w.id AND a.att_date = ?
           WHERE w.status = 'active'
           ORDER BY w.name COLLATE NOCASE`
        )
        .all(date);
      res.json({ success: true, data: { date, rows } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/attendance/mark — { date, entries: [{ worker_id, status, check_in, check_out, overtime_hours, notes }] }
  router.post('/mark', requireModule('attendance', true), (req, res) => {
    try {
      const { date, entries } = req.body || {};
      if (!date) return res.status(400).json({ success: false, error: 'Date is required' });
      if (!Array.isArray(entries) || entries.length === 0) {
        return res.status(400).json({ success: false, error: 'No attendance entries to save' });
      }
      for (const e of entries) {
        if (!STATUSES.includes(e.status)) {
          return res.status(400).json({ success: false, error: `Invalid status "${e.status}"` });
        }
      }
      const upsert = db.prepare(
        `INSERT INTO attendance (worker_id, att_date, status, check_in, check_out, overtime_hours, notes, marked_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(worker_id, att_date) DO UPDATE SET
           status = excluded.status, check_in = excluded.check_in, check_out = excluded.check_out,
           overtime_hours = excluded.overtime_hours, notes = excluded.notes, marked_by = excluded.marked_by`
      );
      const tx = db.transaction(() => {
        for (const e of entries) {
          upsert.run(e.worker_id, date, e.status, e.check_in || null, e.check_out || null,
                     Number(e.overtime_hours) || 0, e.notes || null, req.user.username);
        }
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'ATTENDANCE_MARKED', module: 'attendance',
        recordId: date, recordLabel: `${date} — ${entries.length} workers`,
        newValue: { date, count: entries.length }
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/attendance/report?worker_id=&month=YYYY-MM — day-by-day + summary + salary basis
  router.get('/report', requireModule('attendance'), (req, res) => {
    try {
      const { worker_id: workerId } = req.query;
      const month = req.query.month || new Date().toISOString().slice(0, 7);
      const worker = db.prepare('SELECT * FROM workers WHERE id = ?').get(workerId);
      if (!worker) return res.status(404).json({ success: false, error: 'Worker not found' });
      const rows = db
        .prepare(
          `SELECT * FROM attendance WHERE worker_id = ? AND strftime('%Y-%m', att_date) = ? ORDER BY att_date`
        )
        .all(worker.id, month);
      const summary = { present: 0, absent: 0, half_day: 0, leave: 0, holiday: 0, off: 0, overtime_hours: 0 };
      rows.forEach((r) => {
        summary[r.status] = (summary[r.status] || 0) + 1;
        summary.overtime_hours += r.overtime_hours || 0;
      });
      const [y, m] = month.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const workingDays = daysInMonth - summary.holiday - summary.off;
      res.json({
        success: true,
        data: {
          worker: { id: worker.id, name: worker.name, employee_id: worker.employee_id, designation: worker.designation,
                    employment_type: worker.employment_type, monthly_salary: worker.monthly_salary, daily_wage: worker.daily_wage },
          month, daysInMonth, workingDays, rows, summary
        }
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
