const crypto = require('crypto');

// In-memory session store: token -> session. Nothing persisted to disk.
const sessions = new Map();

function createSession(user, permissions) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, {
    token,
    userId: user.id,
    username: user.username,
    fullName: user.full_name,
    role: user.role,
    isSalesRep: !!user.is_sales_rep,
    mustChangePassword: !!user.must_change_password,
    permissions: permissions || {},
    loginAt: new Date().toISOString()
  });
  return token;
}

function destroySession(token) {
  sessions.delete(token);
}

function getSession(token) {
  return sessions.get(token) || null;
}

function destroyUserSessions(userId) {
  for (const [token, s] of sessions) {
    if (s.userId === userId) sessions.delete(token);
  }
}

function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  // <img>/<iframe> previews can't send headers — allow token as query param
  if (req.query && req.query.token) return String(req.query.token);
  return null;
}

function authMiddleware(req, res, next) {
  const token = extractToken(req);
  const session = token && sessions.get(token);
  if (!session) {
    return res.status(401).json({ success: false, error: 'Not authenticated' });
  }
  req.user = session;
  next();
}

module.exports = {
  authMiddleware,
  createSession,
  destroySession,
  destroyUserSessions,
  getSession
};
