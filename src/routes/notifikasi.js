const express = require('express');
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { requireAuth, requireRole } = require('../middleware/auth');
const { scopeGenerusWhere, canAccessGenerus } = require('../services/authService');

const router = express.Router();

function pastikanGenerus(req, res) {
  const user = res.locals.currentUser;
  if (!user) return null;
  if (user.peran !== CONFIG.ROLES.GENERUS) return null;
  return user;
}

router.get('/', requireAuth, (req, res) => {
  const user = pastikanGenerus(req, res);
  if (!user) return res.status(403).json({ ok: false, message: 'Halaman ini hanya untuk generus.' });

  const db = getDb();
  const daftar = db
    .prepare('SELECT id, jenis, judul, isi, tautan, waktu, dibaca FROM notifikasi WHERE generus_id = ? ORDER BY waktu DESC LIMIT 60')
    .all(user.generusId);

  return res.json({
    ok: true,
    notifikasi: daftar.map((n) => ({
      id: n.id,
      jenis: n.jenis,
      judul: n.judul,
      isi: n.isi,
      tautan: n.tautan || '',
      waktu: n.waktu,
      dibaca: !!n.dibaca,
    })),
  });
});

router.post('/baca', requireAuth, express.json({ limit: '16kb' }), (req, res) => {
  const user = pastikanGenerus(req, res);
  if (!user) return res.status(403).json({ ok: false, message: 'Halaman ini hanya untuk generus.' });

  const id = req.body && req.body.id != null ? String(req.body.id) : '';
  if (!id) return res.status(400).json({ ok: false, message: 'ID notifikasi tidak diketahui.' });

  const db = getDb();
  const row = db.prepare('SELECT id, generus_id FROM notifikasi WHERE id = ?').get(id);
  if (!row || row.generus_id !== user.generusId) {
    return res.status(404).json({ ok: false, message: 'Notifikasi tidak ditemukan.' });
  }

  db.prepare('UPDATE notifikasi SET dibaca = 1 WHERE id = ?').run(id);
  return res.json({ ok: true });
});

router.post('/semua-baca', requireAuth, express.json({ limit: '16kb' }), (req, res) => {
  const user = pastikanGenerus(req, res);
  if (!user) return res.status(403).json({ ok: false, message: 'Halaman ini hanya untuk generus.' });

  const db = getDb();
  const diubah = db.prepare('UPDATE notifikasi SET dibaca = 1 WHERE generus_id = ? AND dibaca = 0').run(user.generusId);
  return res.json({ ok: true, diubah: diubah.changes });
});

router.post('/reset', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), express.json({ limit: '16kb' }), (req, res) => {
  const user = res.locals.currentUser;
  const db = getDb();
  const targetGenerusId = req.body && req.body.generusId != null ? String(req.body.generusId).trim() : '';

  // Reset notifikasi untuk satu akun generus (dipakai dari halaman detail generus).
  if (targetGenerusId) {
    const baris = db.prepare('SELECT id, desa, kelompok, aktif FROM generus WHERE id = ?').get(targetGenerusId);
    if (!baris) return res.status(404).json({ ok: false, message: 'Generus tidak ditemukan.' });
    if (!canAccessGenerus(user, baris)) {
      return res.status(403).json({ ok: false, message: 'Anda tidak berhak mereset notifikasi generus ini.' });
    }
    const dihapus = db.prepare('DELETE FROM notifikasi WHERE generus_id = ?').run(targetGenerusId);
    return res.json({ ok: true, dihapus: dihapus.changes });
  }

  // Reset notifikasi untuk semua generus dalam cakupan admin.
  const scope = scopeGenerusWhere(user);
  const dihapus = db.prepare(`DELETE FROM notifikasi WHERE generus_id IN (SELECT id FROM generus WHERE aktif = 1 AND ${scope.clause})`).run(...scope.params);
  return res.json({ ok: true, dihapus: dihapus.changes });
});

module.exports = router;
