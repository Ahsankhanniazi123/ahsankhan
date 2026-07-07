const path = require('path');
const fs = require('fs');

function backupFileName(date = new Date()) {
  return `medpos_backup_${date.toISOString().slice(0, 10)}.db`;
}

function pruneOldBackups(dir, keep = 30) {
  const backups = fs
    .readdirSync(dir)
    .filter((f) => /^medpos_backup_\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort(); // date names sort chronologically
  while (backups.length > keep) {
    const oldest = backups.shift();
    try { fs.unlinkSync(path.join(dir, oldest)); } catch { /* ignore */ }
  }
}

/**
 * Snapshot the live database into destDir via VACUUM INTO. A plain file copy
 * is NOT safe here: the app runs SQLite in WAL mode, so committed data lives in
 * the -wal file and copying only medpos_data.db yields a near-empty database.
 * VACUUM INTO writes a complete, checkpointed, compact copy while the app runs.
 */
function snapshotBackup(db, destDir, { overwrite = false } = {}) {
  fs.mkdirSync(destDir, { recursive: true });
  const dest = path.join(destDir, backupFileName());
  if (fs.existsSync(dest)) {
    if (!overwrite) { pruneOldBackups(destDir); return dest; }
    fs.unlinkSync(dest); // VACUUM INTO refuses to overwrite
  }
  db.prepare('VACUUM INTO ?').run(dest);
  pruneOldBackups(destDir);
  return dest;
}

/**
 * Silent daily backup, run once on every app launch.
 * Primary: <desktop>/MedPOS_Backup/. Optional extra destination (USB drive or a
 * cloud-synced folder such as iCloud Drive / Google Drive / Dropbox).
 * Skips if today's file exists, keeps the newest 30 backups in each location.
 */
function runDailyBackup(db, desktopDir, extraDir = '') {
  try {
    snapshotBackup(db, path.join(desktopDir, 'MedPOS_Backup'));
    if (extraDir && fs.existsSync(extraDir)) {
      snapshotBackup(db, path.join(extraDir, 'MedPOS_Backup'));
    }
  } catch (err) {
    console.error('Daily backup failed:', err.message);
  }
}

/** Manual "Backup Now" — always overwrites today's file. Returns written paths + any errors. */
function runBackupNow(db, desktopDir, extraDir = '') {
  const written = [];
  const errors = [];
  try {
    written.push(snapshotBackup(db, path.join(desktopDir, 'MedPOS_Backup'), { overwrite: true }));
  } catch (err) {
    errors.push(`Desktop backup failed: ${err.message}`);
  }
  if (extraDir) {
    if (!fs.existsSync(extraDir)) {
      errors.push(`Extra backup folder not found: ${extraDir} (is the USB drive plugged in?)`);
    } else {
      try {
        written.push(snapshotBackup(db, path.join(extraDir, 'MedPOS_Backup'), { overwrite: true }));
      } catch (err) {
        errors.push(`Extra backup failed: ${err.message}`);
      }
    }
  }
  return { written, errors };
}

const RESTORE_NAME = 'medpos_data.restore.db';

/** Stage an uploaded .db to be swapped in on the next launch. */
function restoreStagePath(dataDir) {
  return path.join(dataDir, RESTORE_NAME);
}

/**
 * Called before the DB is opened. If a staged restore exists, the current DB is
 * kept as a timestamped .pre-restore copy and the staged file becomes live.
 */
function applyPendingRestore(dataDir) {
  const staged = restoreStagePath(dataDir);
  if (!fs.existsSync(staged)) return false;
  const live = path.join(dataDir, 'medpos_data.db');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    if (fs.existsSync(live)) {
      fs.copyFileSync(live, path.join(dataDir, `medpos_data.pre-restore-${stamp}.db`));
    }
    // Remove WAL leftovers so SQLite doesn't mix them with the restored file
    for (const suffix of ['-wal', '-shm']) {
      const f = `${live}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    fs.copyFileSync(staged, live);
    fs.unlinkSync(staged);
    return true;
  } catch (err) {
    console.error('Applying restore failed:', err.message);
    return false;
  }
}

module.exports = { runDailyBackup, runBackupNow, restoreStagePath, applyPendingRestore };
