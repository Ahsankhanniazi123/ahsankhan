const path = require('path');
const fs = require('fs');
const express = require('express');
const multer = require('multer');
const Database = require('better-sqlite3');
const { requireAdmin } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');
const { runBackupNow, restoreStagePath } = require('../helpers/backup');

module.exports = function backupRoutes(db, { dataDir, desktopDir, filesDir }) {
  const router = express.Router();

  const upload = multer({
    storage: multer.diskStorage({
      destination: (req, file, cb) => cb(null, filesDir),
      filename: (req, file, cb) => cb(null, `restore-upload-${Date.now()}.db`)
    }),
    limits: { fileSize: 500 * 1024 * 1024 }
  });

  function extraDir() {
    return db.prepare("SELECT value FROM settings WHERE key = 'backup_extra_dir'").get()?.value || '';
  }

  // GET /api/backup/status — where backups go and what's there
  router.get('/status', requireAdmin, (req, res) => {
    try {
      const primaryDir = path.join(desktopDir, 'MedPOS_Backup');
      const list = (dir) => {
        try {
          return fs.readdirSync(dir).filter((f) => /^medpos_backup_.*\.db$/.test(f)).sort().reverse().slice(0, 5);
        } catch { return []; }
      };
      res.json({
        success: true,
        data: {
          primaryDir,
          extraDir: extraDir(),
          primaryBackups: list(primaryDir),
          extraBackups: extraDir() ? list(path.join(extraDir(), 'MedPOS_Backup')) : [],
          restorePending: fs.existsSync(restoreStagePath(dataDir))
        }
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/backup/run — backup now to Desktop + extra folder
  router.post('/run', requireAdmin, (req, res) => {
    try {
      const { written, errors } = runBackupNow(db, desktopDir, extraDir());
      logActivity(db, {
        username: req.user.username, action: 'BACKUP_RUN', module: 'settings',
        recordLabel: `${written.length} copies written${errors.length ? `, ${errors.length} errors` : ''}`,
        newValue: { written, errors }
      });
      res.json({ success: true, data: { written, errors } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/backup/restore — upload a backup .db; applied on next app launch
  router.post('/restore', requireAdmin, upload.single('backup'), (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ success: false, error: 'No backup file uploaded' });
      const uploaded = req.file.path;
      // Validate: SQLite header + expected tables, opened read-only so nothing is touched
      const header = Buffer.alloc(16);
      const fd = fs.openSync(uploaded, 'r');
      fs.readSync(fd, header, 0, 16, 0);
      fs.closeSync(fd);
      if (!header.toString('utf8').startsWith('SQLite format 3')) {
        fs.unlinkSync(uploaded);
        return res.status(400).json({ success: false, error: 'That file is not a MedPOS database backup' });
      }
      let check;
      try {
        check = new Database(uploaded, { readonly: true });
        const hasUsers = check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
        const hasSales = check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sales'").get();
        check.close();
        if (!hasUsers || !hasSales) throw new Error('missing MedPOS tables');
      } catch {
        if (check) try { check.close(); } catch { /* ignore */ }
        fs.unlinkSync(uploaded);
        return res.status(400).json({ success: false, error: 'That database does not look like a MedPOS backup' });
      }
      fs.copyFileSync(uploaded, restoreStagePath(dataDir));
      fs.unlinkSync(uploaded);
      logActivity(db, {
        username: req.user.username, action: 'BACKUP_RESTORED', module: 'settings',
        recordLabel: `Restore staged from ${req.file.originalname} — applies on next launch`
      });
      res.json({ success: true, data: { staged: true } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // DELETE /api/backup/restore — cancel a staged restore
  router.delete('/restore', requireAdmin, (req, res) => {
    try {
      const staged = restoreStagePath(dataDir);
      if (fs.existsSync(staged)) fs.unlinkSync(staged);
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
