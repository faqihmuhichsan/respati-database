'use strict';
const db = require('../db');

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

async function verifyLoginOld(identifier, password) {
  return null;
}

module.exports = {
  verifyLoginAsync,
  verifyLoginOld
};