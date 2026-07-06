// Modules that can be assigned to Custom-role users
const ASSIGNABLE_MODULES = [
  'pos', 'medicines', 'stock', 'purchases', 'suppliers', 'customers',
  'client_ledger', 'expenses', 'workers', 'attendance', 'sales_orders',
  'file_manager', 'reports'
];

// Admin-only modules — can never be granted to custom users
const ADMIN_ONLY_MODULES = ['activity_logs', 'settings', 'users'];

/**
 * Route guard. requireModule('medicines') allows read (full or read_only);
 * requireModule('medicines', true) requires full (write) access.
 * Admin role always passes.
 */
function requireModule(module, write = false) {
  return (req, res, next) => {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, error: 'Not authenticated' });
    if (user.role === 'admin') return next();
    if (ADMIN_ONLY_MODULES.includes(module)) {
      return res.status(403).json({ success: false, error: 'Admin access required' });
    }
    const level = user.permissions[module] || 'none';
    if (level === 'none') {
      return res.status(403).json({ success: false, error: 'No access to this module' });
    }
    if (write && level !== 'full') {
      return res.status(403).json({ success: false, error: 'Read-only access — write not permitted' });
    }
    next();
  };
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ success: false, error: 'Not authenticated' });
  if (req.user.role !== 'admin') {
    return res.status(403).json({ success: false, error: 'Admin access required' });
  }
  next();
}

module.exports = { requireModule, requireAdmin, ASSIGNABLE_MODULES, ADMIN_ONLY_MODULES };
