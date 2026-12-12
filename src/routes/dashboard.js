const express = require('express');
const { CONFIG } = require('../config');
const { getDashboard } = require('../services/dashboardService');
const { findRow } = require('../services/generusService');
const {
  qrDataUrl,
  kodeGenerus,
  riwayatGenerus,
  acaraTerbukaUntuk,
  pengingatAcara,
} = require('../services/presensiService');
const { masihPasswordBawaan } = require('../services/authService');

const router = express.Router();

router.get('/dashboard', async (req, res, next) => {
  if (!res.locals.currentUser) return res.redirect('/login');
  if (res.locals.currentUser.peran === CONFIG.ROLES.GENERUS) {
    try {
      const row = findRow(res.locals.currentUser.generusId);
      const qr = await qrDataUrl(kodeGenerus(row), 320);
      const akun = require('../db')
        .getDb()
        .prepare('SELECT id, generus_id, password_hash, password_bawaan FROM pengguna WHERE id = ?')
        .get(res.locals.currentUser.id);
      const passwordBawaan = akun ? await masihPasswordBawaan(akun) : false;
      const riwayat = riwayatGenerus(row.id);
      const acaraTerbuka = acaraTerbukaUntuk(row.id);
      const pengingat = pengingatAcara(row.id);
      return res.render('dashboard-generus', {
        title: 'Dashboard',
        baris: row,
        qr,
        riwayat,
        acaraTerbuka,
        pengingat,
        passwordBawaan,
      });
    } catch (err) {
      return next(err);
    }
  }
  return res.render('dashboard', { title: 'Dashboard', data: getDashboard(res.locals.currentUser) });
});

module.exports = router;