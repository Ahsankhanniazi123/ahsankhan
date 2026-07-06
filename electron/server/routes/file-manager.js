const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

const ALLOWED_EXT = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.xlsx', '.docx', '.csv', '.txt'];
const FOLDER_COLORS = ['blue', 'green', 'red', 'yellow', 'purple', 'gray'];

module.exports = function fileManagerRoutes(db, { filesDir }) {
  const router = express.Router();

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, filesDir),
    filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname).toLowerCase()}`)
  });
  const upload = multer({
    storage,
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXT.includes(ext)) return cb(new Error(`File type ${ext || '(none)'} is not allowed`));
      cb(null, true);
    }
  });

  // ---- Folders ----

  router.get('/folders', requireModule('file_manager'), (req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT f.*, (SELECT COUNT(*) FROM file_manager fm WHERE fm.folder_id = f.id) AS file_count
           FROM file_folders f ORDER BY f.parent_id IS NOT NULL, f.name COLLATE NOCASE`
        )
        .all();
      const unfiled = db.prepare('SELECT COUNT(*) AS c FROM file_manager WHERE folder_id IS NULL').get().c;
      const total = db.prepare('SELECT COUNT(*) AS c FROM file_manager').get().c;
      res.json({ success: true, data: { folders: rows, unfiled, total } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/folders', requireModule('file_manager', true), (req, res) => {
    try {
      const name = String(req.body?.name || '').trim();
      if (!name) return res.status(400).json({ success: false, error: 'Folder name is required' });
      const color = FOLDER_COLORS.includes(req.body?.color) ? req.body.color : 'blue';
      let parentId = req.body?.parent_id || null;
      if (parentId) {
        const parent = db.prepare('SELECT * FROM file_folders WHERE id = ?').get(parentId);
        if (!parent) return res.status(400).json({ success: false, error: 'Parent folder not found' });
        if (parent.parent_id) return res.status(400).json({ success: false, error: 'Folders can be nested at most 2 levels deep' });
      }
      const info = db.prepare('INSERT INTO file_folders (name, parent_id, color) VALUES (?, ?, ?)').run(name, parentId, color);
      res.json({ success: true, data: db.prepare('SELECT * FROM file_folders WHERE id = ?').get(info.lastInsertRowid) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.put('/folders/:id', requireModule('file_manager', true), (req, res) => {
    try {
      const folder = db.prepare('SELECT * FROM file_folders WHERE id = ?').get(req.params.id);
      if (!folder) return res.status(404).json({ success: false, error: 'Folder not found' });
      const name = req.body?.name != null ? String(req.body.name).trim() : folder.name;
      const color = FOLDER_COLORS.includes(req.body?.color) ? req.body.color : folder.color;
      db.prepare('UPDATE file_folders SET name = ?, color = ? WHERE id = ?').run(name || folder.name, color, folder.id);
      res.json({ success: true, data: db.prepare('SELECT * FROM file_folders WHERE id = ?').get(folder.id) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.delete('/folders/:id', requireModule('file_manager', true), (req, res) => {
    try {
      const folder = db.prepare('SELECT * FROM file_folders WHERE id = ?').get(req.params.id);
      if (!folder) return res.status(404).json({ success: false, error: 'Folder not found' });
      const tx = db.transaction(() => {
        // Files fall back to Unfiled (folder_id NULL via ON DELETE SET NULL); subfolders cascade
        db.prepare('DELETE FROM file_folders WHERE id = ?').run(folder.id);
      });
      tx();
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ---- Files ----

  // GET /api/files?folder=all|unfiled|<id>&q=&type=&sort=
  router.get('/', requireModule('file_manager'), (req, res) => {
    try {
      const folder = req.query.folder || 'all';
      let where = 'WHERE 1=1';
      const params = [];
      if (folder === 'unfiled') where += ' AND f.folder_id IS NULL';
      else if (folder !== 'all') { where += ' AND f.folder_id = ?'; params.push(folder); }
      if (req.query.q) {
        where += ' AND (f.original_name LIKE ? OR f.tags LIKE ? OR f.description LIKE ?)';
        const like = `%${req.query.q}%`;
        params.push(like, like, like);
      }
      const type = req.query.type;
      if (type === 'pdf') where += " AND f.file_type = 'pdf'";
      else if (type === 'images') where += " AND f.file_type IN ('jpg', 'jpeg', 'png', 'webp')";
      else if (type === 'excel') where += " AND f.file_type IN ('xlsx', 'csv')";
      else if (type === 'word') where += " AND f.file_type = 'docx'";
      else if (type === 'other') where += " AND f.file_type NOT IN ('pdf', 'jpg', 'jpeg', 'png', 'webp', 'xlsx', 'csv', 'docx')";
      const sort = { name: 'f.original_name COLLATE NOCASE', size: 'f.size DESC', date: 'f.id DESC' }[req.query.sort] || 'f.id DESC';
      const rows = db
        .prepare(`SELECT f.*, ff.name AS folder_name FROM file_manager f LEFT JOIN file_folders ff ON ff.id = f.folder_id ${where} ORDER BY ${sort} LIMIT 500`)
        .all(...params);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/files/upload — multipart, multiple files, optional folder_id
  router.post('/upload', requireModule('file_manager', true), (req, res) => {
    upload.array('files', 20)(req, res, (err) => {
      if (err) return res.status(400).json({ success: false, error: err.message });
      try {
        const folderId = req.body?.folder_id ? Number(req.body.folder_id) : null;
        const ins = db.prepare(
          `INSERT INTO file_manager (folder_id, original_name, stored_name, file_type, mime_type, size, tags, description, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const created = [];
        for (const file of req.files || []) {
          const info = ins.run(
            folderId, file.originalname, file.filename,
            path.extname(file.originalname).replace('.', '').toLowerCase(),
            file.mimetype, file.size, null, null, req.user.username
          );
          created.push(db.prepare('SELECT * FROM file_manager WHERE id = ?').get(info.lastInsertRowid));
          logActivity(db, {
            username: req.user.username, action: 'FILE_UPLOADED', module: 'file_manager',
            recordId: info.lastInsertRowid, recordLabel: file.originalname,
            newValue: { name: file.originalname, size: file.size }
          });
        }
        res.json({ success: true, data: created });
      } catch (e) {
        res.status(500).json({ success: false, error: e.message });
      }
    });
  });

  // GET /api/files/:id/raw — stream file content (token accepted as query param for iframe/img)
  router.get('/:id/raw', requireModule('file_manager'), (req, res) => {
    try {
      const file = db.prepare('SELECT * FROM file_manager WHERE id = ?').get(req.params.id);
      if (!file) return res.status(404).json({ success: false, error: 'File not found' });
      const fullPath = path.join(filesDir, file.stored_name);
      if (!fs.existsSync(fullPath)) return res.status(404).json({ success: false, error: 'File missing from disk' });
      res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
      const download = req.query.download === '1';
      res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${encodeURIComponent(file.original_name)}"`);
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // PUT /api/files/:id — move / tag / describe
  router.put('/:id', requireModule('file_manager', true), (req, res) => {
    try {
      const file = db.prepare('SELECT * FROM file_manager WHERE id = ?').get(req.params.id);
      if (!file) return res.status(404).json({ success: false, error: 'File not found' });
      const b = req.body || {};
      const folderId = b.folder_id === undefined ? file.folder_id : (b.folder_id === null || b.folder_id === '' ? null : Number(b.folder_id));
      db.prepare('UPDATE file_manager SET folder_id = ?, tags = ?, description = ? WHERE id = ?')
        .run(folderId, b.tags !== undefined ? b.tags : file.tags, b.description !== undefined ? b.description : file.description, file.id);
      res.json({ success: true, data: db.prepare('SELECT * FROM file_manager WHERE id = ?').get(file.id) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.delete('/:id', requireModule('file_manager', true), (req, res) => {
    try {
      const file = db.prepare('SELECT * FROM file_manager WHERE id = ?').get(req.params.id);
      if (!file) return res.status(404).json({ success: false, error: 'File not found' });
      db.prepare('DELETE FROM file_manager WHERE id = ?').run(file.id);
      const fullPath = path.join(filesDir, file.stored_name);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      logActivity(db, {
        username: req.user.username, action: 'FILE_DELETED', module: 'file_manager',
        recordId: file.id, recordLabel: file.original_name, oldValue: { name: file.original_name }
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
