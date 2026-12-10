'use strict';
const { getDb } = require('../db');
const bcrypt = require('bcryptjs');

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

  // Password disimpan sebagai hash bcrypt. Kode generus awal tetap diganti
  // bila sama dengan tanggal lahir, karena password_hash disimpan ter-hash.
  const cocok = await bcrypt.compare(password, user.password_hash || '');
  if (!cocok) return null;

  const rowGenerus = identifier.includes('@') ?
    cek().prepare('SELECT * FROM generus WHERE nokartu = ?').get(user.email) :
    cek().prepare('SELECT * FROM generus WHERE nokartu = ?').get(identifier);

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

// Dibuat atau diubah saat aplikasi mulai. Tidak menimpa password yang sudah ada.
async function bootstrapAdminPassword() {
  const ada = cek()
    .prepare("SELECT id FROM pengguna WHERE aktif = 1 AND (password_hash IS NULL OR password_hash = '') LIMIT 1")
    .get();
  return ada ? bootstrapInitialPasswords() : 0;
}

module.exports = {
  bootstrapInitialPasswords,
  bootstrapAdminPassword,
  verifyLoginAsync,
  verifyLogin,
  verifyLoginOld,
  sanitizeUser,
};