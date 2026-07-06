const express = require('express');
const bcrypt = require('bcryptjs');
const { createSession, destroySession } = require('../middleware/auth');
const { logActivity } = require('../helpers/logger');

function loadPermissions(db, userId) {
  const rows = db.prepare('SELECT module, level FROM user_permissions WHERE user_id = ?').all(userId);
  const map = {};
  rows.forEach((r) => { map[r.module] = r.level; });
  return map;
}

module.exports = function authRoutes(db) {
  const router = express.Router();

  // POST /api/auth/login — public
  router.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ success: false, error: 'Username and password are required' });
    }
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ success: false, error: 'Invalid username or password' });
    }
    if (!user.is_active) {
      return res.status(403).json({ success: false, error: 'This account has been disabled' });
    }
    const permissions = loadPermissions(db, user.id);
    const token = createSession(user, permissions);
    logActivity(db, { username: user.username, action: 'LOGIN', module: 'auth', recordId: user.id, recordLabel: user.full_name });
    res.json({
      success: true,
      data: {
        token,
        user: {
          id: user.id,
          username: user.username,
          fullName: user.full_name,
          role: user.role,
          isSalesRep: !!user.is_sales_rep,
          mustChangePassword: !!user.must_change_password,
          permissions
        }
      }
    });
  });

  // POST /api/auth/logout — authenticated
  router.post('/logout', (req, res) => {
    if (req.user) {
      logActivity(db, { username: req.user.username, action: 'LOGOUT', module: 'auth', recordId: req.user.userId });
      destroySession(req.user.token);
    }
    res.json({ success: true, data: null });
  });

  // GET /api/auth/me — authenticated
  router.get('/me', (req, res) => {
    const u = req.user;
    res.json({
      success: true,
      data: {
        id: u.userId,
        username: u.username,
        fullName: u.fullName,
        role: u.role,
        isSalesRep: u.isSalesRep,
        mustChangePassword: u.mustChangePassword,
        permissions: u.permissions
      }
    });
  });

  // POST /api/auth/change-password — any user changes their own password
  router.post('/change-password', (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters' });
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.userId);
    if (!user || !bcrypt.compareSync(currentPassword || '', user.password_hash)) {
      return res.status(400).json({ success: false, error: 'Current password is incorrect' });
    }
    if (newPassword === currentPassword) {
      return res.status(400).json({ success: false, error: 'New password must be different from the current one' });
    }
    db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?')
      .run(bcrypt.hashSync(newPassword, 10), user.id);
    req.user.mustChangePassword = false;
    logActivity(db, { username: req.user.username, action: 'USER_UPDATED', module: 'users', recordId: user.id, recordLabel: `${user.username} changed own password` });
    res.json({ success: true, data: null });
  });

  return router;
};
