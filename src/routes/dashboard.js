const express = require('express');
const { CONFIG } = require('../config');
const { getDashboard } = require('../services/dashboardService');

const router = express.Router();

router.get('/dashboard', (req, res) => {
  if (!res.locals.currentUser) return res.redirect('/login');
  // Generus tidak melihat dashboard data. Mereka melihat kartu cepat di dashboard.
  if (res.locals.currentUser.peran === CONFIG.ROLES.GENERUS) {
    const db = require('../db').getDb();
    const baris = db.prepare('SELECT id, nama, foto_path, foto_id FROM generus WHERE id = ?').get(res.locals.currentUser.generusId);
    const foto = baris && (baris.foto_path || baris.foto_id)
      ? (baris.foto_path ? `/foto/${encodeURIComponent(baris.foto_path)}` : `/foto-drive/${encodeURIComponent(baris.foto_id)}`)
      : '';
    return res.render('dashboard', {
      title: 'Dashboard',
      data: { cepat: true },
      cepat: {
        profil: { url: '/presensi/saya', label: 'Kartu Profil', icon: 'person-badge', foto },
        pindai: { url: '/presensi/pindai', label: 'Pindai QR Acara', icon: 'qr-code-scan' },
        password: { url: '/akun/password', label: 'Ganti Password', icon: 'key' },
      },
      nama: baris ? baris.nama : '',
      id: baris ? baris.id : '',
    });
  }
  return res.render('dashboard', { title: 'Dashboard', data: getDashboard(res.locals.currentUser) });
});

module.exports = router;
