'use strict';
const { getDb } = require('../db');
const db = () => getDb();

async function verifyLoginAsync(identifier, password) {
  if (!identifier || !password) return null;

  const where =
    identifier.includes('@') ?
      'email = ?' :
      'id_generus = ?';
  const user = db
    .prepare(`SELECT * FROM pengguna WHERE ${where} AND aktif = 1`)
    .get(identifier);

  if (!user) return null;

  // Cek aktivasi pengguna
  const aktifUser = Number(user.aktif) === 1;
  if (!aktifUser) {
    return {
      user,
      pesan: 'Akun Anda nonaktif. Hubungi admin respati.',
      aktif: false
    };
  }

  const cocok = (password === user.password);
  if (!cocok) return null;

  const rowGenerus =
    identifier.includes('@') ?
      db.prepare('SELECT * FROM generus WHERE nokartu = ?').get(user.email) :
      db.prepare('SELECT * FROM generus WHERE nokartu = ?').get(identifier);

  if (!rowGenerus) {
    return {
      user,
      pesan: 'Data generus untuk akun ini sudah tidak terdaftar. Hubungi admin respati.',
      aktif: false
    };
  }

  const aktifGenerus = Number(rowGenerus.aktif) === 1;
  if (!aktifGenerus) {
    return {
      user,
      pesan: 'Data generus untuk akun ini sudah tidak terdaftar. Hubungi admin respati.',
      aktif: false
    };
  }

  return { user, aktif: true };
}

// Login lama yang dipanggil router/auth.js. Mendukung login email dan ID generus,
// dan menolak akun atau generus yang nonaktif dengan pesan yang jelas.
// Login yang dipanggil router/auth.js. Mendukung email dan ID generus, dan
// menolak akun atau generus yang nonaktif dengan pesan yang jelas.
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
  const pengguna = db
    .prepare('SELECT id_pengguna, nama, email, aktivitas FROM pengguna')
    .all();
  if (!pengguna.length) return 0;

  const dicari = db
    .prepare("SELECT id_pengguna FROM pengguna WHERE aktif = 1 AND (password IS NULL OR password = '') LIMIT 1")
    .get();
  if (!dicari) return 0;

  console.log('Pengguna tanpa password ditemukan. Silakan atur ulang password lewat Kelola Pengguna.');
  return 0;
}

module.exports = {
  bootstrapInitialPasswords,
  verifyLoginAsync,
  verifyLogin,
  verifyLoginOld,
  sanitizeUser
};
