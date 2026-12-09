const express = require('express');
const { getDashboard } = require('../services/dashboardService');

const router = express.Router();

router.get('/dashboard', (req, res) => {
  if (!res.locals.currentUser) return res.redirect('/login');
  return res.render('dashboard', { title: 'Dashboard', data: getDashboard(res.locals.currentUser) });
});

module.exports = router;
