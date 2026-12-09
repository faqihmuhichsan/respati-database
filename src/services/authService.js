const bcrypt = require('bcryptjs');
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { normalizeEmail, nowIso, trimStr } = require('../utils/helpers');
const { writeLog } = require('./logService');

function findUserByEmail(email) {
  const db = getDb();
  return db.prepare('SELECT * FROM pengguna WHERE email = ?').get(normalizeEmail(email));
}

function sanitizeUser(user) {
  if (!user) return null;
  const { password_hash, ...rest } = user;
  return rest;
}

async function verifyLogin(email, password) {
  const user = findUserByEmail(email);
  if (!user || !user.aktif) return { ok: false, reason: 'Email atau password salah.' };
  const match = await bcrypt.compare(String(password || ''), user.password_hash);
  if (!match) return { ok: false, reason: 'Email atau password salah.' };
  writeLog({ email: user.email, aksi: CONFIG.ACTIONS.LOGIN, targetId: String(user.id), detail: 'Login berhasil' });
  return { ok: true, user: sanitizeUser(user) };
}

function hasRole(user, roles) {
  if (!user) return false;
  const list = Array.isArray(roles) ? roles : [roles];
  return list.includes(user.peran);
}

function canViewSensitive(user) {
  // VIEWER hanya lihat data non-sensitif; admin boleh.
  return hasRole(user, [CONFIG.ROLES.SUPER_ADMIN, CONFIG.ROLES.ADMIN_DESA, CONFIG.ROLES.ADMIN_KELOMPOK]);
}

function canManageData(user) {
  return hasRole(user, [CONFIG.ROLES.SUPER_ADMIN, CONFIG.ROLES.ADMIN_DESA, CONFIG.ROLES.ADMIN_KELOMPOK]);
}

function canManageUsers(user) {
  return hasRole(user, [CONFIG.ROLES.SUPER_ADMIN]);
}

function scopeGenerusWhere(user) {
  // Mengembalikan { clause, params } untuk pembatasan data berdasarkan peran.
  if (!user) return { clause: '1=0', params: [] };
  if (user.peran === CONFIG.ROLES.SUPER_ADMIN || user.peran === CONFIG.ROLES.VIEWER) {
    return { clause: '1=1', params: [] };
  }
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) {
    return { clause: 'desa = ?', params: [user.desa || ''] };
  }
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) {
    return { clause: 'desa = ? AND kelompok = ?', params: [user.desa || '', user.kelompok || ''] };
  }
  return { clause: '1=0', params: [] };
}

function canAccessGenerus(user, row) {
  if (!user || !row) return false;
  if (user.peran === CONFIG.ROLES.SUPER_ADMIN || user.peran === CONFIG.ROLES.VIEWER) return true;
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return row.desa === user.desa;
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) return row.desa === user.desa && row.kelompok === user.kelompok;
  return false;
}

async function createUser(input) {
  const db = getDb();
  const email = normalizeEmail(input.email);
  const nama = trimStr(input.nama);
  const peran = trimStr(input.peran);
  const desa = trimStr(input.desa) || null;
  const kelompok = trimStr(input.kelompok) || null;
  const password = String(input.password || '');
  if (!email || !nama || !peran || !password) throw new Error('Email, nama, peran, dan password wajib diisi.');
  if (!Object.values(CONFIG.ROLES).includes(peran)) throw new Error('Peran tidak valid.');
  if (peran === CONFIG.ROLES.ADMIN_DESA && !desa) throw new Error('Desa wajib untuk ADMIN_DESA.');
  if (peran === CONFIG.ROLES.ADMIN_KELOMPOK && (!desa || !kelompok)) throw new Error('Desa dan Kelompok wajib untuk ADMIN_KELOMPOK.');
  if (peran !== CONFIG.ROLES.ADMIN_DESA && peran !== CONFIG.ROLES.ADMIN_KELOMPOK) {
    desa = null;
    kelompok = null;
  }
  const hash = await bcrypt.hash(password, 10);
  const t = nowIso();
  const info = db.prepare(
    `INSERT INTO pengguna (email, nama, password_hash, peran, desa, kelompok, aktif, dibuat_pada, diubah_pada)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(email, nama, hash, peran, desa, kelompok, t, t);
  return info.lastInsertRowid;
}

async function updateUserPassword(userId, newPassword) {
  const db = getDb();
  const hash = await bcrypt.hash(String(newPassword || ''), 10);
  db.prepare('UPDATE pengguna SET password_hash = ?, diubah_pada = ? WHERE id = ?').run(hash, nowIso(), userId);
}

function listUsers() {
  const db = getDb();
  return db.prepare('SELECT id, email, nama, peran, desa, kelompok, aktif, dibuat_pada, diubah_pada FROM pengguna ORDER BY peran, nama').all();
}

function setUserActive(userId, aktif) {
  const db = getDb();
  db.prepare('UPDATE pengguna SET aktif = ?, diubah_pada = ? WHERE id = ?').run(aktif ? 1 : 0, nowIso(), userId);
}

function getUserById(id) {
  return getDb().prepare('SELECT * FROM pengguna WHERE id = ?').get(id);
}

/** Ubah profil, peran, lingkup, dan status aktif. */
function updateUser(id, input) {
  const db = getDb();
  const old = getUserById(id);
  if (!old) throw new Error('Pengguna tidak ditemukan.');
  const nama = trimStr(input.nama) || old.nama;
  const peran = trimStr(input.peran) || old.peran;
  if (!Object.values(CONFIG.ROLES).includes(peran)) throw new Error('Peran tidak valid.');
  let desa = trimStr(input.desa) || null;
  let kelompok = trimStr(input.kelompok) || null;
  if (peran === CONFIG.ROLES.ADMIN_DESA && !desa) throw new Error('Desa wajib untuk ADMIN_DESA.');
  if (peran === CONFIG.ROLES.ADMIN_KELOMPOK && (!desa || !kelompok)) throw new Error('Desa dan Kelompok wajib untuk ADMIN_KELOMPOK.');
  if (peran !== CONFIG.ROLES.ADMIN_DESA) kelompok = peran === CONFIG.ROLES.ADMIN_KELOMPOK ? kelompok : null;
  if (peran !== CONFIG.ROLES.ADMIN_DESA && peran !== CONFIG.ROLES.ADMIN_KELOMPOK) desa = null;
  const aktif = input.aktif === undefined ? old.aktif : input.aktif === true || input.aktif === 'true' || input.aktif === 'on' ? 1 : 0;

  if (old.email === trimStr(input.currentEmail) && (!aktif || peran !== CONFIG.ROLES.SUPER_ADMIN)) {
    throw new Error('Anda tidak bisa menonaktifkan atau menurunkan peran akun sendiri.');
  }
  if (old.peran === CONFIG.ROLES.SUPER_ADMIN && old.aktif) {
    const remains = peran === CONFIG.ROLES.SUPER_ADMIN && aktif;
    const others = db
      .prepare('SELECT COUNT(*) AS c FROM pengguna WHERE id <> ? AND peran = ? AND aktif = 1')
      .get(id, CONFIG.ROLES.SUPER_ADMIN).c;
    if (!remains && others === 0) throw new Error('Harus ada minimal satu SUPER_ADMIN aktif.');
  }

  db.prepare('UPDATE pengguna SET nama = ?, peran = ?, desa = ?, kelompok = ?, aktif = ?, diubah_pada = ? WHERE id = ?')
    .run(nama, peran, desa, kelompok, aktif, nowIso(), id);
  return { id, email: old.email };
}

function deleteUser(id, currentEmail) {
  const db = getDb();
  const old = getUserById(id);
  if (!old) throw new Error('Pengguna tidak ditemukan.');
  if (old.email === trimStr(currentEmail)) throw new Error('Anda tidak bisa menghapus akun sendiri.');
  if (old.peran === CONFIG.ROLES.SUPER_ADMIN && old.aktif) {
    const others = db
      .prepare('SELECT COUNT(*) AS c FROM pengguna WHERE id <> ? AND peran = ? AND aktif = 1')
      .get(id, CONFIG.ROLES.SUPER_ADMIN).c;
    if (others === 0) throw new Error('Harus ada minimal satu SUPER_ADMIN aktif.');
  }
  db.prepare('DELETE FROM pengguna WHERE id = ?').run(id);
}

module.exports = {
  findUserByEmail,
  getUserById,
  updateUser,
  deleteUser,
  sanitizeUser,
  verifyLogin,
  hasRole,
  canViewSensitive,
  canManageData,
  canManageUsers,
  scopeGenerusWhere,
  canAccessGenerus,
  createUser,
  updateUserPassword,
  listUsers,
  setUserActive,
};
