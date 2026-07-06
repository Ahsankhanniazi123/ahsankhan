/**
 * Silent audit trail. Called from every write route — users never create logs manually.
 * old/new values are stored as JSON strings for the diff viewer in Activity Logs.
 */
function logActivity(db, { username, action, module, recordId = null, recordLabel = null, oldValue = null, newValue = null }) {
  try {
    db.prepare(
      `INSERT INTO activity_logs (username, action, module, record_id, record_label, old_value, new_value)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      username || 'system',
      action,
      module,
      recordId != null ? String(recordId) : null,
      recordLabel,
      oldValue != null ? JSON.stringify(oldValue) : null,
      newValue != null ? JSON.stringify(newValue) : null
    );
  } catch (err) {
    // Logging must never break the actual operation
    console.error('logActivity failed:', err.message);
  }
}

module.exports = { logActivity };
