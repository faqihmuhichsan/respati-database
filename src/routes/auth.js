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

function halamanAwal(user) {
  return '/dashboard';
}


// Hanya tujuan di dalam aplikasi yang boleh dipakai setelah login.
function tujuanAman(next) {
  const s = String(next || '');
  return s.startsWith('/') && !s.startsWith('//') ? s : '';
}

router.get('/login', (req, res) => {
  const tambah = req.query.tambah === '1';
  if (res.locals.currentUser && !tambah) return res.redirect(halamanAwal(res.locals.currentUser));
  return res.render('login', {
    title: tambah ? 'Tambah Akun' : 'Masuk',
    error: null,
    // QR kartu membawa ID generus supaya kolom login langsung terisi.
    email: String(req.query.u || ''),
    tambah,
    next: tujuanAman(req.query.next),
  });
});

router.get('/lupa-password', (req, res) => {
  if (res.locals.currentUser) return res.redirect('/dashboard');
  return res.render('lupa-password', { title: 'Lupa Password' });
});

router.get('/bantuan-masuk', (req, res) => {
  if (res.locals.currentUser) return res.redirect('/dashboard');
  return res.render('bantuan-masuk', { title: 'Bantuan Masuk' });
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
        tambah: false,
        next: tujuanAman(req.body.next),
      });
    }
    const result = await verifyLogin(email, password);
    if (!result.ok) {
      noteFailure(email);
      return res.status(401).render('login', {
        title: 'Masuk',
        error: result.reason,
        email,
        tambah: false,
        next: tujuanAman(req.body.next),
      });
    }
    attempts.delete(email);
    const user = sanitizeUser(result.user);
    const row = require('../db').getDb().prepare('SELECT password_hash FROM pengguna WHERE id = ?').get(user.id);
    const account = {
      id: user.id,
      email: user.email,
      username: user.username || '',
      generusId: user.generusId || '',
      nama: user.nama,
      peran: user.peran,
      desa: user.desa || '',
      kelompok: user.kelompok || '',
      fp: String(row.password_hash).slice(-16),
    };

    // Tambah atau perbarui akun di browser ini. Akun lain tidak terpengaruh.
    // Simpan hanya id dan sidik password supaya cookie sesi tetap kecil.
    const ringkas = { id: account.id, fp: account.fp };
    const accounts = Array.isArray(req.session.accounts) ? req.session.accounts.slice() : [];
    const index = accounts.findIndex((a) => a.id === account.id);
    if (index >= 0) accounts[index] = ringkas;
    else accounts.push(ringkas);
    req.session.accounts = accounts;
    req.session.activeId = account.id;
    delete req.session.user;

    setFlash(req, 'success', 'السلام عليكم ورحمة الله وبركاته, ' + user.nama + '. Silakan lanjut.')
    return res.redirect(tujuanAman(req.body.next) || halamanAwal(user));
  } catch (err) {
    return next(err);
  }
});

// Pindah akun tanpa login ulang.
router.post('/ganti-akun/:id', (req, res) => {
  const id = Number(req.params.id);
  const accounts = req.session && Array.isArray(req.session.accounts) ? req.session.accounts : [];
  const target = accounts.find((a) => a.id === id);
  if (!target) {
    setFlash(req, 'danger', 'Akun itu tidak ada di browser ini. Silakan masuk lagi.');
    return res.redirect('/login');
  }
  req.session.activeId = target.id;
  setFlash(req, 'success', `Sekarang memakai akun ${target.nama}.`);
  return res.redirect(halamanAwal(target));
});

router.post('/logout', (req, res) => {
  const semua = req.body && req.body.semua === '1';
  if (!semua && req.session && Array.isArray(req.session.accounts)) {
    const rest = req.session.accounts.filter((a) => a.id !== req.session.activeId);
    if (rest.length) {
      req.session.accounts = rest;
      req.session.activeId = rest[0].id;
      setFlash(req, 'success', `Akun ini keluar. Sekarang memakai akun ${rest[0].nama}.`);
      return res.redirect('/dashboard');
    }
  }
  req.session = null;
  res.redirect('/login');
});

router.get('/', (req, res) => res.redirect(res.locals.currentUser ? '/dashboard' : '/login'));

module.exports = router;
