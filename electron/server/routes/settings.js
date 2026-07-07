const express = require('express');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { requireAdmin } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

const EDITABLE_KEYS = [
  'pharmacy_name', 'address_line1', 'address_line2', 'cell_no', 'ntn', 'dsl_no', 'owner_name',
  'invoice_prefix', 'tax_percent', 'low_stock_threshold', 'currency', 'logo_path',
  'near_expiry_days', 'near_expiry_discount', 'backup_extra_dir',
  'default_sales_tax', 'default_further_tax', 'default_awh_tax',
  'bank_name', 'bank_account_title', 'bank_account_no', 'bank_iban', 'bank_branch',
  'invoice_signatory'
];

module.exports = function settingsRoutes(db, { filesDir }) {
  const router = express.Router();

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, filesDir),
    filename: (req, file, cb) => cb(null, `logo-${uuidv4()}${path.extname(file.originalname).toLowerCase()}`)
  });
  const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

  // GET /api/settings — readable by every authenticated user (needed for invoice header, currency, etc.)
  router.get('/', (req, res) => {
    try {
      const rows = db.prepare('SELECT key, value FROM settings').all();
      const settings = {};
      rows.forEach((r) => { settings[r.key] = r.value; });
      res.json({ success: true, data: settings });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // PUT /api/settings — admin only
  router.put('/', requireAdmin, (req, res) => {
    try {
      const b = req.body || {};
      const old = {};
      db.prepare('SELECT key, value FROM settings').all().forEach((r) => { old[r.key] = r.value; });
      const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      const changed = {};
      const tx = db.transaction(() => {
        for (const key of EDITABLE_KEYS) {
          if (b[key] !== undefined && String(b[key]) !== (old[key] ?? '')) {
            upsert.run(key, String(b[key]));
            changed[key] = String(b[key]);
          }
        }
      });
      tx();
      if (Object.keys(changed).length) {
        const oldChanged = {};
        Object.keys(changed).forEach((k) => { oldChanged[k] = old[k] ?? ''; });
        logActivity(db, {
          username: req.user.username, action: 'SETTINGS_UPDATED', module: 'settings',
          recordLabel: Object.keys(changed).join(', '), oldValue: oldChanged, newValue: changed
        });
      }
      const rows = db.prepare('SELECT key, value FROM settings').all();
      const settings = {};
      rows.forEach((r) => { settings[r.key] = r.value; });
      res.json({ success: true, data: settings });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/settings/logo — upload logo image, stored in files dir, filename kept in settings
  router.post('/logo', requireAdmin, upload.single('logo'), (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ success: false, error: 'No logo file uploaded' });
      db.prepare("INSERT INTO settings (key, value) VALUES ('logo_path', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run(req.file.filename);
      logActivity(db, { username: req.user.username, action: 'SETTINGS_UPDATED', module: 'settings', recordLabel: 'Logo updated' });
      res.json({ success: true, data: { logo_path: req.file.filename } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
