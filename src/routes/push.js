const express = require('express');
const { CONFIG } = require('../config');
const {
  pushAktif,
  simpanLangganan,
  hapusLangganan,
} = require('../services/pushService');

const router = express.Router();

function pastikanGenerus(req, res) {
  const user = res.locals.currentUser;
  if (!user) {
    res.status(401).json({ ok: false, pesan: 'Sesi berakhir. Muat ulang halaman lalu masuk lagi.' });
    return null;
  }
  if (user.peran !== CONFIG.ROLES.GENERUS) {
    res.status(403).json({ ok: false, pesan: 'Hanya akun generus yang bisa mengaktifkan notifikasi.' });
    return null;
  }
  return user;
}

// Kunci publik untuk browser. Tanpa login, supaya tombol aktif bisa membaca.
router.get('/vapid-public-key', (req, res) => {
  return res.json({ ok: true, aktif: pushAktif(), key: pushAktif() ? CONFIG.VAPID_PUBLIC_KEY : '' });
});

// Simpan langganan HP generus. Body: subscription JSON dari browser.
router.post('/langganan', express.json({ limit: '16kb' }), (req, res) => {
  try {
    const user = pastikanGenerus(req, res);
    if (!user) return;
    const sub = req.body || {};
    simpanLangganan(user.generusId, sub);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(400).json({ ok: false, pesan: err.message || 'Gagal menyimpan langganan.' });
  }
});

// Hapus langganan HP ini. Body: { endpoint }.
router.post('/langganan/hapus', express.json({ limit: '16kb' }), (req, res) => {
  try {
    const user = pastikanGenerus(req, res);
    if (!user) return;
    hapusLangganan(user.generusId, (req.body || {}).endpoint);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(400).json({ ok: false, pesan: err.message || 'Gagal menghapus langganan.' });
  }
});

module.exports = router;
