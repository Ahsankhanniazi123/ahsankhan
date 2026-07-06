const path = require('path');
const fs = require('fs');

/**
 * Silent daily backup, run once on every app launch.
 * Copies the DB to <desktop>/MedPOS_Backup/medpos_backup_YYYY-MM-DD.db,
 * skips if today's file exists, keeps the newest 30 backups.
 */
function runDailyBackup(dbPath, desktopDir) {
  try {
    if (!fs.existsSync(dbPath)) return;
    const backupDir = path.join(desktopDir, 'MedPOS_Backup');
    fs.mkdirSync(backupDir, { recursive: true });

    const today = new Date().toISOString().slice(0, 10);
    const dest = path.join(backupDir, `medpos_backup_${today}.db`);
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(dbPath, dest);
    }

    const backups = fs
      .readdirSync(backupDir)
      .filter((f) => /^medpos_backup_\d{4}-\d{2}-\d{2}\.db$/.test(f))
      .sort(); // date names sort chronologically
    while (backups.length > 30) {
      const oldest = backups.shift();
      fs.unlinkSync(path.join(backupDir, oldest));
    }
  } catch (err) {
    console.error('Daily backup failed:', err.message);
  }
}

module.exports = { runDailyBackup };
