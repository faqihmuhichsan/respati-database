const { CONFIG } = require('../config');
const { getDb } = require('../db');
const { getReference } = require('../services/generusService');

/**
 * Satu browser boleh menyimpan beberapa akun (peran berbeda) sekaligus.
 * Sesi akun langsung mati bila akun dinonaktifkan, dihapus, atau password
 * diganti (sidik password berubah). Akun lain tetap masuk.
 */
function publicAccount(account) {
  if (!account) return null;
  const { fp, ...rest } = account;
  return rest;
}

function injectUser(req, res, next) {
  res.locals.currentUser = null;
  res.locals.appName = CONFIG.APP_NAME;
  res.locals.orgName = CONFIG.ORG_NAME;
  res.locals.appVersion = CONFIG.APP_VERSION;
  res.locals.adminContact = CONFIG.ADMIN_CONTACT;
  res.locals.roles = CONFIG.ROLES;
  res.locals.roleLabels = CONFIG.ROLE_LABELS;
  res.locals.path = req.path;
  res.locals.ref = null;
  res.locals.flash = req.session ? req.session.flash || null : null;
  if (req.session) req.session.flash = null;

  const accounts = [];
  let activeId = null;

  if (req.session) {
    const session = req.session;
    const raw = Array.isArray(session.accounts) ? session.accounts : session.user ? [session.user] : [];
    if (raw.length) {
      const db = getDb();
      const cari = db.prepare(
        'SELECT id, email, username, generus_id, nama, peran, desa, kelompok, aktif, password_hash FROM pengguna WHERE id = ?'
      );
      for (const item of raw) {
        if (!item || !item.id) continue;
        const row = cari.get(item.id);
        if (!row || !row.aktif) continue;
        const fp = String(row.password_hash).slice(-16);
        if (item.fp && item.fp !== fp) continue;
        accounts.push({
          id: row.id,
          email: row.email,
          username: row.username || '',
          generusId: row.generus_id || '',
          nama: row.nama,
          peran: row.peran,
          desa: row.desa || '',
          kelompok: row.kelompok || '',
          fp,
        });
      }

      if (accounts.length) {
        activeId = session.activeId;
        if (!accounts.some((a) => a.id === activeId)) activeId = accounts[0].id;
        // Simpan hanya id dan sidik password di cookie, supaya sesi tidak
        // membengkak saat banyak akun (admin yang dibagikan). Data lengkap
        // diambil dari database pada setiap permintaan.
        session.accounts = accounts.map((a) => ({ id: a.id, fp: a.fp }));
        session.activeId = activeId;
        delete session.user;
        const aktif = accounts.find((a) => a.id === activeId);
        req.user = publicAccount(aktif);
        res.locals.currentUser = req.user;
      } else {
        req.session = null;
        res.locals.flash = null;
      }
    }
  }

  res.locals.accounts = accounts.map(publicAccount);
  res.locals.activeAccountId = activeId;

  // Foto profil, jumlah kehadiran, dan notifikasi untuk menu akun generus.
  if (res.locals.currentUser && res.locals.currentUser.peran === CONFIG.ROLES.GENERUS) {
    try {
      const { findRow } = require('../services/generusService');
      const barisGenerus = findRow(res.locals.currentUser.generusId);
      if (barisGenerus) {
        res.locals.generusFotoPath = barisGenerus.foto_path || '';
        res.locals.generusFotoId = barisGenerus.foto_id || '';
        try {
          const db = getDb();
          const hitung = db.prepare('SELECT COUNT(*) AS c FROM presensi WHERE generus_id = ?').get(res.locals.currentUser.generusId);
          res.locals.generusKehadiran = (hitung && hitung.c) || 0;
        } catch (e) {
          res.locals.generusKehadiran = 0;
        }
      }
    } catch (e) {
      res.locals.generusFotoPath = '';
      res.locals.generusFotoId = '';
    }
    try {
      const db = getDb();
      res.locals.notifikasi = db.prepare('SELECT id, jenis, judul, isi, tautan, waktu, dibaca FROM notifikasi WHERE generus_id = ? ORDER BY waktu DESC LIMIT 10').all(res.locals.currentUser.generusId);
    } catch (err) {
      res.locals.notifikasi = [];
    }
  }

  // Foto lokal diutamakan. Foto lama dari Drive tetap ditampilkan.
  res.locals.fotoUrl = (row) => {
    if (!row) return '';
    if (row.fotoPath) return `/foto/${encodeURIComponent(row.fotoPath)}`;
    if (row.fotoId) return `/foto-drive/${encodeURIComponent(row.fotoId)}`;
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

/** Permintaan ajax/JSON dapat berhenti lebih awal tanpa menggantung. */
function isAjax(req) {
  const tipe = String(req.get('accept') || '');
  return tipe.includes('application/json') || Boolean(req.get('x-requested-with'));
}

/** Pesan umum untuk akses tanpa hak, dipakai di HTML maupun JSON. */
const PESAN_AKSES = 'Akun Anda tidak berhak membuka halaman ini.';

function requireRole(...roles) {
  return (req, res, next) => {
    const user = res.locals.currentUser;
    if (!user) {
      if (isAjax(req)) return res.status(401).json({ ok: false, pesan: 'Sesi berakhir. Silakan masuk lagi.' });
      return res.redirect('/login');
    }
    if (roles.includes(user.peran)) return next();
    if (isAjax(req)) return res.status(403).json({ ok: false, pesan: PESAN_AKSES });
    // HTML dibuka dengan halaman galat yang ramah, bukan 403 mentah.
    return res.status(403).render('error', { title: 'Akses ditolak', status: 403, message: PESAN_AKSES });
  };
}

function requireManageData(req, res, next) {
  return requireRole(CONFIG.ROLES.SUPER_ADMIN, CONFIG.ROLES.ADMIN_DESA, CONFIG.ROLES.ADMIN_KELOMPOK)(req, res, next);
}

// Staf = semua peran selain generus. Viewer hanya boleh melihat.
function requireStaff(req, res, next) {
  return requireRole(
    CONFIG.ROLES.SUPER_ADMIN,
    CONFIG.ROLES.ADMIN_DESA,
    CONFIG.ROLES.ADMIN_KELOMPOK,
    CONFIG.ROLES.VIEWER
  )(req, res, next);
}

function setFlash(req, type, message) {
  if (!req.session) return;
  req.session.flash = { type, message };
}

module.exports = { injectUser, requireAuth, requireRole, requireManageData, requireStaff, setFlash };
