const express = require('express');
const { CONFIG } = require('../config');
const { getDashboard } = require('../services/dashboardService');

const router = express.Router();

router.get('/dashboard', (req, res) => {
  if (!res.locals.currentUser) return res.redirect('/login');
  // Generus tidak melihat dashboard data. Mereka langsung ke presensi sendiri.
  if (res.locals.currentUser.peran === CONFIG.ROLES.GENERUS) return res.redirect('/presensi/saya');
  return res.render('dashboard', { title: 'Dashboard', data: getDashboard(res.locals.currentUser) });
});

module.exports = router;
