const path = require('path');
const os = require('os');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const { initDb } = require('./db');
const { authMiddleware } = require('./middleware/auth');
const { runDailyBackup, applyPendingRestore } = require('./helpers/backup');

/**
 * Start the embedded API server.
 * @param {object} opts
 * @param {string} opts.dataDir     where medpos_data.db lives (Electron userData)
 * @param {string} [opts.desktopDir] where the daily backup folder goes
 * @param {number} [opts.port]      0 = pick any free port (production default)
 * @returns {Promise<{ port: number, server: import('http').Server, db: any }>}
 */
function startServer({ dataDir, desktopDir, port = 0 }) {
  fs.mkdirSync(dataDir, { recursive: true });
  applyPendingRestore(dataDir); // swap in a staged restore before the DB opens
  const db = initDb(dataDir);
  const filesDir = path.join(dataDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });

  // Silent daily backup on every launch (Desktop + optional USB/cloud-synced folder)
  const resolvedDesktop = desktopDir || path.join(os.homedir(), 'Desktop');
  const extraDir = db.prepare("SELECT value FROM settings WHERE key = 'backup_extra_dir'").get()?.value || '';
  runDailyBackup(db, resolvedDesktop, extraDir);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (req, res) => res.json({ success: true, data: { status: 'ok' } }));

  // Everything below requires a session
  app.use('/api', (req, res, next) => {
    if (req.path === '/auth/login' || req.path === '/health') return next();
    return authMiddleware(req, res, next);
  });

  const ctx = { filesDir, dataDir, desktopDir: resolvedDesktop };
  app.use('/api/auth', require('./routes/auth')(db));
  app.use('/api/dashboard', require('./routes/dashboard')(db));
  app.use('/api/returns', require('./routes/returns')(db));
  app.use('/api/day-close', require('./routes/day-close')(db));
  app.use('/api/backup', require('./routes/backup')(db, ctx));
  app.use('/api/medicines', require('./routes/medicines')(db));
  app.use('/api/stock', require('./routes/stock')(db));
  app.use('/api/sales', require('./routes/sales')(db));
  app.use('/api/purchases', require('./routes/purchases')(db));
  app.use('/api/suppliers', require('./routes/suppliers')(db));
  app.use('/api/customers', require('./routes/customers')(db));
  app.use('/api/ledger', require('./routes/ledger')(db));
  app.use('/api/expenses', require('./routes/expenses')(db, ctx));
  app.use('/api/workers', require('./routes/workers')(db, ctx));
  app.use('/api/attendance', require('./routes/attendance')(db));
  app.use('/api/sales-orders', require('./routes/sales-orders')(db));
  app.use('/api/files', require('./routes/file-manager')(db, ctx));
  app.use('/api/reports', require('./routes/reports')(db));
  app.use('/api/logs', require('./routes/logs')(db));
  app.use('/api/users', require('./routes/users')(db));
  app.use('/api/settings', require('./routes/settings')(db, ctx));

  // Serve uploaded assets by stored (UUID) name — worker photos, documents, logo
  app.get('/api/uploads/:name', (req, res) => {
    const name = path.basename(req.params.name); // no traversal
    const fullPath = path.join(filesDir, name);
    if (!fs.existsSync(fullPath)) return res.status(404).json({ success: false, error: 'File not found' });
    res.sendFile(fullPath);
  });

  app.use((err, req, res, next) => {
    console.error('API error:', err);
    res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  });

  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => {
      resolve({ port: server.address().port, server, db });
    });
    server.on('error', reject);
  });
}

module.exports = { startServer };

// Standalone mode (npm run dev:server / dev:web): repo-local data dir, fixed port
if (require.main === module) {
  const dataDir = process.env.MEDPOS_DATA_DIR || path.join(__dirname, '..', '..', 'devdata');
  const port = Number(process.env.PORT) || 5178;
  startServer({ dataDir, port })
    .then(({ port }) => console.log(`MedPOS API running at http://localhost:${port} (data: ${dataDir})`))
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
