const express = require('express');
const { CONFIG } = require('../config');
const { requireAuth, requireRole } = require('../middleware/auth');
const {
  pushAktif,
  simpanLangganan,
  hapusLangganan,
} = require('../services/pushService');

const router = express.Router();

// Kunci publik untuk browser. Tanpa login, supaya tombol aktif bisa membaca.
router.get('/vapid-public-key', (req, res) => {
  return res.json({ ok: true, aktif: pushAktif(), key: pushAktif() ? CONFIG.VAPID_PUBLIC_KEY : '' });
});

// Simpan langganan HP generus. Body: subscription JSON dari browser.
router.post('/langganan', requireAuth, requireRole(CONFIG.ROLES.GENERUS), express.json({ limit: '16kb' }), (req, res) => {
  try {
    const sub = req.body || {};
    simpanLangganan(res.locals.currentUser.generusId, sub);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(400).json({ ok: false, pesan: err.message });
  }
});

// Hapus langganan HP ini. Body: { endpoint }.
router.post('/langganan/hapus', requireAuth, requireRole(CONFIG.ROLES.GENERUS), express.json({ limit: '16kb' }), (req, res) => {
  try {
    hapusLangganan(res.locals.currentUser.generusId, (req.body || {}).endpoint);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(400).json({ ok: false, pesan: err.message });
  }
});

module.exports = router;
