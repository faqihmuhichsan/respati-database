const { getDb } = require('../db');
const { nowIso } = require('../utils/helpers');

function writeLog({ email, aksi, targetId = null, detail = null }) {
  const db = getDb();
  db.prepare(
    'INSERT INTO log (waktu, email, aksi, target_id, detail) VALUES (?, ?, ?, ?, ?)'
  ).run(nowIso(), email || null, aksi, targetId, detail ? String(detail).slice(0, 1000) : null);
}

function listLogsByTarget(targetId, limit = 20) {
  const db = getDb();
  return db
    .prepare('SELECT * FROM log WHERE target_id = ? ORDER BY waktu DESC LIMIT ?')
    .all(targetId, limit);
}

function listRecentLogs(limit = 100) {
  const db = getDb();
  return db.prepare('SELECT * FROM log ORDER BY waktu DESC LIMIT ?').all(limit);
}

module.exports = { writeLog, listLogsByTarget, listRecentLogs };
