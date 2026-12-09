const { CONFIG } = require('../config');
const { getDb } = require('../db');
const { getReference } = require('../services/generusService');

/**
 * Cek akun setiap permintaan. Sesi langsung mati bila akun dinonaktifkan,
 * dihapus, atau password diganti (sidik password berubah).
 */
function injectUser(req, res, next) {
  res.locals.currentUser = null;
  res.locals.appName = CONFIG.APP_NAME;
  res.locals.orgName = CONFIG.ORG_NAME;
  res.locals.roles = CONFIG.ROLES;
  res.locals.ref = null;
  res.locals.flash = req.session ? req.session.flash || null : null;
  if (req.session) req.session.flash = null;

  if (req.session && req.session.user) {
    const row = getDb()
      .prepare('SELECT id, email, nama, peran, desa, kelompok, aktif, password_hash FROM pengguna WHERE id = ?')
      .get(req.session.user.id);
    const fingerprint = row ? String(row.password_hash).slice(-16) : '';
    if (!row || !row.aktif || fingerprint !== req.session.user.fp) {
      req.session = null;
      res.locals.flash = null;
    } else {
      const user = {
        id: row.id,
        email: row.email,
        nama: row.nama,
        peran: row.peran,
        desa: row.desa || '',
        kelompok: row.kelompok || '',
      };
      req.session.user = { ...user, fp: fingerprint };
      req.user = user;
      res.locals.currentUser = user;
    }
  }
  // Foto lokal diutamakan. Foto lama dari Drive tetap ditampilkan.
  res.locals.fotoUrl = (row) => {
    if (!row) return '';
    if (row.fotoPath) return `/foto/${encodeURIComponent(row.fotoPath)}`;
    if (row.fotoId) return `https://drive.google.com/thumbnail?id=${encodeURIComponent(row.fotoId)}&sz=w400`;
    return '';
  };
  try {
    res.locals.ref = getReference();
  } catch (err) {
    res.locals.ref = null;
  }
  next();
}

function requireAuth(req, res, next) {
  if (res.locals.currentUser) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ ok: false, message: 'Sesi berakhir. Silakan login.' });
  return res.redirect('/login');
}

function requireRole(...roles) {
  return (req, res, next) => {
    const user = res.locals.currentUser;
    if (!user) return res.redirect('/login');
    if (!roles.includes(user.peran)) {
      return res.status(403).render('error', { title: 'Akses ditolak', message: 'Akun Anda tidak berhak membuka halaman ini.' });
    }
    return next();
  };
}

function requireManageData(req, res, next) {
  return requireRole(CONFIG.ROLES.SUPER_ADMIN, CONFIG.ROLES.ADMIN_DESA, CONFIG.ROLES.ADMIN_KELOMPOK)(req, res, next);
}

function setFlash(req, type, message) {
  if (!req.session) return;
  req.session.flash = { type, message };
}

module.exports = { injectUser, requireAuth, requireRole, requireManageData, setFlash };
