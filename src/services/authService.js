'use strict';
const { getDb } = require('../db');
const bcrypt = require('bcryptjs');
const { CONFIG } = require('../config');

const cek = () => getDb();

// Login dari halaman masuk. Mendukung email dan ID generus.
// Menolak akun atau data generus yang nonaktif dengan pesan yang jelas.
async function verifyLoginAsync(identifier, password) {
  if (!identifier || !password) return null;

  const where = identifier.includes('@') ? 'email = ?' : 'username = ?';
  const user = cek()
    .prepare(`SELECT * FROM pengguna WHERE ${where} AND aktif = 1 LIMIT 1`)
    .get(identifier);

  if (!user) return null;

  const cocok = await bcrypt.compare(password, user.password_hash || '');
  if (!cocok) return null;

  // Hanya akun generus yang wajib punya data generus. Akun staf tidak.
  if (user.peran !== CONFIG.ROLES.GENERUS) return { user, aktif: true };

  // Untuk akun generus, cek data generus berdasarkan id yang tersimpan
  // di akun (generus_id), bukan email.
  const idGenerus = user.generus_id || (identifier.includes('@') ? null : identifier);
  const rowGenerus = idGenerus ?
    cek().prepare('SELECT * FROM generus WHERE id = ?').get(idGenerus) :
    null;

  if (!rowGenerus) {
    return {
      user,
      pesan: 'Data generus untuk akun ini sudah tidak terdaftar. Hubungi admin respati.',
      aktif: false,
    };
  }

  if (Number(rowGenerus.aktif) !== 1) {
    return {
      user,
      pesan: 'Data generus untuk akun ini sudah tidak terdaftar. Hubungi admin respati.',
      aktif: false,
    };
  }

  return { user, aktif: true };
}

// Login yang dipanggil router/auth.js. Mengubah hasil verifyLoginAsync
// menjadi bentuk { ok, user } atau { ok: false, reason }.
async function verifyLogin(identifier, password) {
  if (!identifier || !password) return { ok: false, reason: 'Email dan password wajib diisi.' };

  const login = await verifyLoginAsync(identifier, password);
  if (!login) return { ok: false, reason: 'Email/ID atau password salah. Coba lagi.' };
  if (login.aktif === false) return { ok: false, reason: login.pesan };
  return { ok: true, user: login.user };
}

async function verifyLoginOld(identifier, password) {
  return null;
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    username: user.username || '',
    generusId: user.generus_id || '',
    nama: user.nama,
    peran: user.peran,
    desa: user.desa || '',
    kelompok: user.kelompok || '',
  };
}

// Pastikan ada password di pengguna bawaan. Fungsi ini dipanggil saat aplikasi mulai.
// Kalau semuanya sudah punya password, tidak ada perubahan.
async function bootstrapInitialPasswords() {
  const ada = cek()
    .prepare("SELECT id FROM pengguna WHERE aktif = 1 AND (password_hash IS NULL OR password_hash = '') LIMIT 1")
    .get();
  if (!ada) return 0;
  console.log('Ada akun tanpa password. Silakan atur ulang password lewat Kelola Pengguna.');
  return 0;
}

// Batasan data: generus hanya melihat data dirinya sendiri.
// Admin desa lihat satu desa, admin kelompok lihat satu kelompok, sisanya semua.
function scopeGenerusWhere(user) {
  if (!user) return { clause: '1 = 0', params: [] };
  if (user.peran === CONFIG.ROLES.GENERUS) {
    const id = user.generusId || user.username || '';
    return id ? { clause: 'id = ?', params: [id] } : { clause: '1 = 0', params: [] };
  }
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) {
    return user.desa ? { clause: 'desa = ?', params: [user.desa] } : { clause: '1 = 0', params: [] };
  }
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) {
    return user.kelompok ? { clause: 'kelompok = ?', params: [user.kelompok] } : { clause: '1 = 0', params: [] };
  }
  return { clause: '1 = 1', params: [] };
}

function nilaiScope(user) {
  if (!user) return null;
  if (user.peran === CONFIG.ROLES.GENERUS) return user.generusId || user.username || null;
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return user.desa || null;
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) return user.kelompok || null;
  return null;
}

// Admin dan viewer bisa lihat data rahasia, generus tidak.
function canViewSensitive(user) {
  return !!user && user.peran !== CONFIG.ROLES.GENERUS;
}

module.exports = {
  bootstrapInitialPasswords,
  verifyLoginAsync,
  verifyLogin,
  verifyLoginOld,
  sanitizeUser,
  scopeGenerusWhere,
  nilaiScope,
  canViewSensitive,
};