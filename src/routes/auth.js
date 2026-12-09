const express = require('express');
const { CONFIG } = require('../config');
const { verifyLogin, sanitizeUser } = require('../services/authService');
const { setFlash } = require('../middleware/auth');

const router = express.Router();

// Batas percobaan login: 5 kali salah per 15 menit untuk satu email.
const attempts = new Map();
function tooMany(email) {
  const item = attempts.get(email);
  if (!item) return false;
  if (Date.now() > item.until) {
    attempts.delete(email);
    return false;
  }
  return item.count >= 5;
}
function noteFailure(email) {
  const item = attempts.get(email);
  if (item && Date.now() <= item.until) item.count += 1;
  else attempts.set(email, { count: 1, until: Date.now() + 15 * 60 * 1000 });
}

router.get('/login', (req, res) => {
  if (res.locals.currentUser) return res.redirect('/dashboard');
  return res.render('login', { title: 'Masuk', error: null, email: '' });
});

router.post('/login', async (req, res, next) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  try {
    if (tooMany(email)) {
      return res.status(429).render('login', {
        title: 'Masuk',
        error: 'Terlalu banyak percobaan. Tunggu 15 menit lalu coba lagi.',
        email,
      });
    }
    const result = await verifyLogin(email, password);
    if (!result.ok) {
      noteFailure(email);
      return res.status(401).render('login', { title: 'Masuk', error: result.reason, email });
    }
    attempts.delete(email);
    const user = sanitizeUser(result.user);
    const row = require('../db').getDb().prepare('SELECT password_hash FROM pengguna WHERE id = ?').get(user.id);
    req.session.user = {
      id: user.id,
      email: user.email,
      nama: user.nama,
      peran: user.peran,
      desa: user.desa || '',
      kelompok: user.kelompok || '',
      fp: String(row.password_hash).slice(-16),
    };
    setFlash(req, 'success', `Selamat datang, ${user.nama}.`);
    return res.redirect('/dashboard');
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', (req, res) => {
  req.session = null;
  res.redirect('/login');
});

router.get('/', (req, res) => res.redirect(res.locals.currentUser ? '/dashboard' : '/login'));

module.exports = router;
