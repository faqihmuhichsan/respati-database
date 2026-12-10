const bcrypt = require('bcryptjs');
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { normalizeEmail, nowIso, trimStr } = require('../utils/helpers');
const { writeLog } = require('./logService');

function findUserByEmail(email) {
  const db = getDb();
  return db.prepare('SELECT * FROM pengguna WHERE email = ?').get(normalizeEmail(email));
}

/** Login boleh pakai email (admin) atau username/ID generus (GNR-0001). */
function findUserByLogin(identifier) {
  const db = getDb();
  const s = trimStr(identifier);
  if (!s) return null;
  if (s.includes('@')) return db.prepare('SELECT * FROM pengguna WHERE email = ?').get(normalizeEmail(s));
  return db.prepare('SELECT * FROM pengguna WHERE username = ?').get(s.toUpperCase());
}

function sanitizeUser(user) {
  if (!user) return null;
  const { password_hash, ...rest } = user;
  return { ...rest, generusId: user.generus_id || '' };
}

async function verifyLogin(identifier, password) {
  const user = findUserByLogin(identifier);
  if (!user || !user.aktif) return { ok: false, reason: 'Email/ID atau password salah.' };
  const match = await bcrypt.compare(String(password || ''), user.password_hash);
  if (!match) return { ok: false, reason: 'Email/ID atau password salah.' };
  if (user.peran === CONFIG.ROLES.GENERUS) {
    // Akun generus hanya boleh masuk bila datanya masih ada dan aktif.
    const data = getDb().prepare('SELECT aktif FROM generus WHERE id = ?').get(user.generus_id || '');
    if (!data || Number(data.aktif) !== 1) {
      return { ok: false, reason: 'Data generus untuk akun ini sudah tidak terdaftar. Hubungi admin respati.' };
    }
  }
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
  if (user.peran === CONFIG.ROLES.GENERUS) {
    return { clause: 'id = ?', params: [user.generusId || ''] };
  }
  return { clause: '1=0', params: [] };
}

function canAccessGenerus(user, row) {
  if (!user || !row) return false;
  if (user.peran === CONFIG.ROLES.SUPER_ADMIN || user.peran === CONFIG.ROLES.VIEWER) return true;
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return row.desa === user.desa;
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) return row.desa === user.desa && row.kelompok === user.kelompok;
  if (user.peran === CONFIG.ROLES.GENERUS) return row.id === user.generusId;
  return false;
}

async function createUser(input) {
  const db = getDb();
  const email = normalizeEmail(input.email);
  const nama = trimStr(input.nama);
  const peran = trimStr(input.peran);
  let desa = trimStr(input.desa) || null;
  let kelompok = trimStr(input.kelompok) || null;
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
    `INSERT INTO pengguna (email, nama, password_hash, peran, desa, kelompok, aktif, dibuat_pada, diubah_pada, password_bawaan)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 0)`
  ).run(email, nama, hash, peran, desa, kelompok, t, t);
  return info.lastInsertRowid;
}

async function updateUserPassword(userId, newPassword) {
  const db = getDb();
  const hash = await bcrypt.hash(String(newPassword || ''), 10);
  db.prepare('UPDATE pengguna SET password_hash = ?, diubah_pada = ?, password_bawaan = 0 WHERE id = ?')
    .run(hash, nowIso(), userId);
}

/**
 * Apakah akun ini masih memakai password awal (tanggal lahir atau respati123)?
 * Hasil disimpan di kolom password_bawaan, jadi bcrypt hanya jalan sekali.
 */
async function masihPasswordBawaan(user) {
  if (!user) return false;
  if (user.password_bawaan !== null && user.password_bawaan !== undefined) {
    return Number(user.password_bawaan) === 1;
  }
  const db = getDb();
  const generus = user.generus_id
    ? db.prepare('SELECT tanggal_lahir FROM generus WHERE id = ?').get(user.generus_id)
    : null;
  const kandidat = [...new Set([passwordAwalGenerus(generus || {}), 'respati123'])];
  let bawaan = 0;
  for (const kata of kandidat) {
    if (await bcrypt.compare(kata, String(user.password_hash || ''))) {
      bawaan = 1;
      break;
    }
  }
  db.prepare('UPDATE pengguna SET password_bawaan = ? WHERE id = ?').run(bawaan, user.id);
  return bawaan === 1;
}

/** Hitung akun generus yang masih memakai password awal, dan yang belum diperiksa. */
function hitungPasswordBawaan() {
  const db = getDb();
  const bawaan = db
    .prepare('SELECT COUNT(*) AS c FROM pengguna WHERE peran = ? AND password_bawaan = 1')
    .get(CONFIG.ROLES.GENERUS).c;
  const belumDiperiksa = db
    .prepare('SELECT COUNT(*) AS c FROM pengguna WHERE peran = ? AND password_bawaan IS NULL')
    .get(CONFIG.ROLES.GENERUS).c;
  return { bawaan, belumDiperiksa };
}

/** Periksa sebagian akun generus yang belum punya penanda. */
async function periksaPasswordBawaanTertunda(batas = 25) {
  const rows = getDb()
    .prepare(
      `SELECT id, generus_id, password_hash FROM pengguna
       WHERE peran = ? AND password_bawaan IS NULL AND generus_id IS NOT NULL LIMIT ?`
    )
    .all(CONFIG.ROLES.GENERUS, batas);
  for (const row of rows) await masihPasswordBawaan(row);
  return rows.length;
}

/** Isi semua penanda yang kosong. Jalan sekali di latar belakang setelah server hidup. */
async function lengkapiPasswordBawaan() {
  for (;;) {
    const jumlah = await periksaPasswordBawaanTertunda(25);
    if (!jumlah) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function listUsers() {
  const db = getDb();
  return db
    .prepare('SELECT id, email, username, generus_id, nama, peran, desa, kelompok, aktif, dibuat_pada, diubah_pada FROM pengguna ORDER BY peran, nama')
    .all();
}

/** Akun staf (semua peran selain generus). Jumlahnya kecil, tampil semua. */
function listStaffAccounts() {
  return getDb()
    .prepare(
      `SELECT id, email, username, generus_id, nama, peran, desa, kelompok, aktif, dibuat_pada, diubah_pada
       FROM pengguna WHERE peran <> ? ORDER BY peran, nama`
    )
    .all(CONFIG.ROLES.GENERUS);
}

/** Akun generus: dicari per nama/ID dan dibagi per halaman. */
function listGenerusAccounts({ cari = '', halaman = 1, ukuran = 25 } = {}) {
  const db = getDb();
  const where = ['peran = ?'];
  const params = [CONFIG.ROLES.GENERUS];
  const kata = trimStr(cari);
  if (kata) {
    where.push('(nama LIKE ? OR username LIKE ?)');
    params.push(`%${kata}%`, `%${kata.toUpperCase()}%`);
  }
  const clause = where.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS c FROM pengguna WHERE ${clause}`).get(...params).c;
  const pageSize = Math.min(Math.max(Number(ukuran) || 25, 10), 100);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(Number(halaman) || 1, 1), totalPages);
  const rows = db
    .prepare(
      `SELECT id, email, username, generus_id, nama, peran, desa, kelompok, aktif, dibuat_pada,
              password_hash, password_bawaan
       FROM pengguna WHERE ${clause} ORDER BY username LIMIT ? OFFSET ?`
    )
    .all(...params, pageSize, (page - 1) * pageSize);
  return { rows, total, page, pageSize, totalPages, cari: kata };
}

/** Ganti password sendiri. Password lama harus benar. */
async function changeOwnPassword(userId, passwordLama, passwordBaru) {
  const baru = String(passwordBaru || '');
  if (baru.length < 6) throw new Error('Password baru minimal 6 karakter.');
  const user = getUserById(userId);
  if (!user) throw new Error('Pengguna tidak ditemukan.');
  const cocok = await bcrypt.compare(String(passwordLama || ''), user.password_hash);
  if (!cocok) throw new Error('Password lama salah.');
  await updateUserPassword(user.id, baru);
  return getUserById(user.id);
}

/** Password awal generus: tanggal lahir DDMMYYYY, atau respati123 bila kosong. */
function passwordAwalGenerus(row) {
  const iso = trimStr(row.tanggal_lahir);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4);
  return 'respati123';
}

/** Buat akun untuk semua generus yang belum punya akun. Aman dijalankan ulang. */
async function createGenerusAccounts() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT g.id, g.nama, g.desa, g.kelompok, g.tanggal_lahir
       FROM generus g LEFT JOIN pengguna p ON p.generus_id = g.id
       WHERE p.id IS NULL ORDER BY g.id`
    )
    .all();
  const insert = db.prepare(
    `INSERT INTO pengguna (email, username, generus_id, nama, password_hash, peran, desa, kelompok, aktif, dibuat_pada, diubah_pada, password_bawaan)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1)`
  );
  let dibuat = 0;
  for (const row of rows) {
    const username = String(row.id).toUpperCase();
    const email = `${String(row.id).toLowerCase()}@generus.local`;
    const hash = await bcrypt.hash(passwordAwalGenerus(row), 8);
    try {
      insert.run(email, username, row.id, row.nama, hash, CONFIG.ROLES.GENERUS, row.desa, row.kelompok, nowIso(), nowIso());
      dibuat += 1;
    } catch (err) {
      // Lewati bila username atau email sudah dipakai.
    }
  }
  return { dibuat, belumPunya: rows.length };
}

/**
 * Hapus akun generus yang data generusnya sudah tidak ada.
 * Akun seperti ini tidak bisa login dan membuat hitungan akun lebih dari data.
 * Aman dijalankan berulang kali.
 */
function bersihkanAkunGenerusTanpaData() {
  const db = getDb();
  const info = db
    .prepare(
      `DELETE FROM pengguna
       WHERE peran = ?
         AND (generus_id IS NULL OR generus_id = ''
              OR generus_id NOT IN (SELECT id FROM generus))`
    )
    .run(CONFIG.ROLES.GENERUS);
  return info.changes || 0;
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
  listStaffAccounts,
  listGenerusAccounts,
  changeOwnPassword,
  setUserActive,
  findUserByLogin,
  createGenerusAccounts,
  bersihkanAkunGenerusTanpaData,
  passwordAwalGenerus,
  masihPasswordBawaan,
  hitungPasswordBawaan,
  periksaPasswordBawaanTertunda,
  lengkapiPasswordBawaan,
};
