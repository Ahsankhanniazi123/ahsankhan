const express = require('express');
const bcrypt = require('bcryptjs');
const { requireAdmin, ASSIGNABLE_MODULES } = require('../middleware/permissions');
const { destroyUserSessions } = require('../middleware/auth');
const { logActivity } = require('../helpers/logger');

module.exports = function usersRoutes(db) {
  const router = express.Router();

  function loadUser(id) {
    const user = db.prepare('SELECT id, full_name, username, role, is_sales_rep, is_active, must_change_password, created_at FROM users WHERE id = ?').get(id);
    if (!user) return null;
    user.permissions = {};
    db.prepare('SELECT module, level FROM user_permissions WHERE user_id = ?').all(id)
      .forEach((r) => { user.permissions[r.module] = r.level; });
    return user;
  }

  function applyPermissions(userId, permissions, isSalesRep) {
    const perms = { ...(permissions || {}) };
    if (isSalesRep) {
      // Sales reps always get sales orders (own only) and read-only medicines
      perms.sales_orders = 'full';
      if (!perms.medicines || perms.medicines === 'none') perms.medicines = 'read_only';
    }
    const upsert = db.prepare(
      `INSERT INTO user_permissions (user_id, module, level) VALUES (?, ?, ?)
       ON CONFLICT(user_id, module) DO UPDATE SET level = excluded.level`
    );
    for (const module of ASSIGNABLE_MODULES) {
      const level = ['full', 'read_only', 'none'].includes(perms[module]) ? perms[module] : 'none';
      upsert.run(userId, module, level);
    }
  }

  router.get('/', requireAdmin, (req, res) => {
    try {
      const rows = db.prepare('SELECT id FROM users ORDER BY id').all().map((r) => loadUser(r.id));
      res.json({ success: true, data: { rows, modules: ASSIGNABLE_MODULES } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/', requireAdmin, (req, res) => {
    try {
      const b = req.body || {};
      const username = String(b.username || '').trim().toLowerCase();
      if (!b.full_name || !username || !b.password) {
        return res.status(400).json({ success: false, error: 'Full name, username and password are required' });
      }
      if (String(b.password).length < 6) {
        return res.status(400).json({ success: false, error: 'Password must be at least 6 characters' });
      }
      if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
        return res.status(400).json({ success: false, error: 'Username is already taken' });
      }
      const role = b.role === 'admin' ? 'admin' : 'custom';
      let userId;
      const tx = db.transaction(() => {
        const info = db
          .prepare('INSERT INTO users (full_name, username, password_hash, role, is_sales_rep) VALUES (?, ?, ?, ?, ?)')
          .run(String(b.full_name).trim(), username, bcrypt.hashSync(String(b.password), 10), role, b.is_sales_rep ? 1 : 0);
        userId = info.lastInsertRowid;
        if (role === 'custom') applyPermissions(userId, b.permissions, !!b.is_sales_rep);
      });
      tx();
      const created = loadUser(userId);
      logActivity(db, { username: req.user.username, action: 'USER_CREATED', module: 'users', recordId: userId, recordLabel: created.username, newValue: created });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.put('/:id', requireAdmin, (req, res) => {
    try {
      const old = loadUser(req.params.id);
      if (!old) return res.status(404).json({ success: false, error: 'User not found' });
      const b = req.body || {};
      const role = b.role ? (b.role === 'admin' ? 'admin' : 'custom') : old.role;
      const isSalesRep = b.is_sales_rep != null ? !!b.is_sales_rep : !!old.is_sales_rep;
      const tx = db.transaction(() => {
        db.prepare('UPDATE users SET full_name = ?, role = ?, is_sales_rep = ? WHERE id = ?')
          .run(b.full_name != null ? String(b.full_name).trim() : old.full_name, role, isSalesRep ? 1 : 0, old.id);
        if (role === 'custom') applyPermissions(old.id, b.permissions ?? old.permissions, isSalesRep);
      });
      tx();
      const updated = loadUser(old.id);
      destroyUserSessions(old.id); // permissions changed — force re-login
      logActivity(db, { username: req.user.username, action: 'USER_UPDATED', module: 'users', recordId: old.id, recordLabel: updated.username, oldValue: old, newValue: updated });
      res.json({ success: true, data: updated });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/users/:id/toggle-active
  router.post('/:id/toggle-active', requireAdmin, (req, res) => {
    try {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
      if (!user) return res.status(404).json({ success: false, error: 'User not found' });
      if (user.id === req.user.userId) {
        return res.status(400).json({ success: false, error: 'You cannot disable your own account' });
      }
      const newActive = user.is_active ? 0 : 1;
      db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(newActive, user.id);
      if (!newActive) destroyUserSessions(user.id);
      logActivity(db, {
        username: req.user.username, action: 'USER_UPDATED', module: 'users',
        recordId: user.id, recordLabel: `${user.username} ${newActive ? 'enabled' : 'disabled'}`,
        oldValue: { is_active: !!user.is_active }, newValue: { is_active: !!newActive }
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/users/:id/reset-password — admin resets any user's password
  router.post('/:id/reset-password', requireAdmin, (req, res) => {
    try {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
      if (!user) return res.status(404).json({ success: false, error: 'User not found' });
      const newPassword = String(req.body?.password || '');
      if (newPassword.length < 6) {
        return res.status(400).json({ success: false, error: 'Password must be at least 6 characters' });
      }
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')
        .run(bcrypt.hashSync(newPassword, 10), user.id);
      destroyUserSessions(user.id);
      logActivity(db, { username: req.user.username, action: 'USER_UPDATED', module: 'users', recordId: user.id, recordLabel: `${user.username} password reset` });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
