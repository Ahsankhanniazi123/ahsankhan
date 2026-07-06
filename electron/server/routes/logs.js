const express = require('express');
const { requireAdmin } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

module.exports = function logsRoutes(db) {
  const router = express.Router();

  // GET /api/logs?from=&to=&user=&module=&action=&q=&page=
  router.get('/', requireAdmin, (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(200, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE 1=1';
      const params = [];
      if (req.query.from) { where += ' AND date(created_at) >= ?'; params.push(req.query.from); }
      if (req.query.to) { where += ' AND date(created_at) <= ?'; params.push(req.query.to); }
      if (req.query.user) { where += ' AND username = ?'; params.push(req.query.user); }
      if (req.query.module) { where += ' AND module = ?'; params.push(req.query.module); }
      if (req.query.action) { where += ' AND action = ?'; params.push(req.query.action); }
      if (req.query.q) { where += ' AND (record_label LIKE ? OR record_id LIKE ?)'; params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM activity_logs ${where}`).get(...params).c;
      const rows = db.prepare(`SELECT * FROM activity_logs ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/logs/summary — today's actions, active users, last action
  router.get('/summary', requireAdmin, (req, res) => {
    try {
      const today = db.prepare("SELECT COUNT(*) AS c FROM activity_logs WHERE date(created_at) = date('now', 'localtime')").get().c;
      const activeUsers = db.prepare("SELECT COUNT(DISTINCT username) AS c FROM activity_logs WHERE date(created_at) = date('now', 'localtime')").get().c;
      const last = db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 1').get();
      const users = db.prepare('SELECT DISTINCT username FROM activity_logs ORDER BY username').all().map((r) => r.username);
      const modules = db.prepare('SELECT DISTINCT module FROM activity_logs ORDER BY module').all().map((r) => r.module);
      const actions = db.prepare('SELECT DISTINCT action FROM activity_logs ORDER BY action').all().map((r) => r.action);
      res.json({ success: true, data: { today, activeUsers, last, users, modules, actions } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/logs/export?from=&to= — CSV
  router.get('/export', requireAdmin, (req, res) => {
    try {
      let where = 'WHERE 1=1';
      const params = [];
      if (req.query.from) { where += ' AND date(created_at) >= ?'; params.push(req.query.from); }
      if (req.query.to) { where += ' AND date(created_at) <= ?'; params.push(req.query.to); }
      const rows = db.prepare(`SELECT * FROM activity_logs ${where} ORDER BY id DESC LIMIT 50000`).all(...params);
      const esc = (v) => (v == null ? '' : `"${String(v).replace(/"/g, '""')}"`);
      const header = 'id,timestamp,username,action,module,record_id,record_label,old_value,new_value';
      const lines = rows.map((r) =>
        [r.id, r.created_at, r.username, r.action, r.module, r.record_id, r.record_label, r.old_value, r.new_value].map(esc).join(',')
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="medpos_activity_logs.csv"');
      res.send([header, ...lines].join('\n'));
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // DELETE /api/logs/purge?days=90 — delete logs older than N days
  router.delete('/purge', requireAdmin, (req, res) => {
    try {
      const days = Math.max(1, parseInt(req.query.days, 10) || 90);
      const info = db.prepare("DELETE FROM activity_logs WHERE created_at < datetime('now', 'localtime', ?)").run(`-${days} days`);
      logActivity(db, {
        username: req.user.username, action: 'SETTINGS_UPDATED', module: 'activity_logs',
        recordLabel: `Purged ${info.changes} logs older than ${days} days`
      });
      res.json({ success: true, data: { deleted: info.changes } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
