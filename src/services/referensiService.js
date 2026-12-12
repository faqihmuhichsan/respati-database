const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { trimStr, normalizeSpaces } = require('../utils/helpers');
const generusService = require('./generusService');

const KATEGORI = ['DESA', 'KELOMPOK', 'KELAS', 'STATUS', 'JENIS_KELAMIN'];
const LABEL = {
  DESA: 'Desa',
  KELOMPOK: 'Kelompok',
  KELAS: 'Kelas',
  STATUS: 'Status',
  JENIS_KELAMIN: 'Jenis kelamin',
};

function isSuperAdmin(user) {
  return !!user && user.peran === CONFIG.ROLES.SUPER_ADMIN;
}

function listAll() {
  return getDb().prepare('SELECT * FROM referensi ORDER BY kategori, urutan, nilai').all();
}

function listByKategori(kategori) {
  return getDb().prepare('SELECT * FROM referensi WHERE kategori = ? ORDER BY urutan, nilai').all(kategori);
}

function getRow(id) {
  return getDb().prepare('SELECT * FROM referensi WHERE id = ?').get(Number(id));
}

function usageCount(kategori, nilai) {
  const db = getDb();
  let n = 0;
  if (kategori === 'DESA') {
    n += db.prepare('SELECT COUNT(*) c FROM generus WHERE desa = ?').get(nilai).c;
    n += db.prepare('SELECT COUNT(*) c FROM pengguna WHERE desa = ?').get(nilai).c;
    n += db.prepare('SELECT COUNT(*) c FROM acara WHERE desa = ?').get(nilai).c;
  } else if (kategori === 'KELOMPOK') {
    n += db.prepare('SELECT COUNT(*) c FROM generus WHERE kelompok = ?').get(nilai).c;
    n += db.prepare('SELECT COUNT(*) c FROM pengguna WHERE kelompok = ?').get(nilai).c;
    n += db.prepare('SELECT COUNT(*) c FROM acara WHERE kelompok = ?').get(nilai).c;
  } else if (kategori === 'KELAS') {
    n += db.prepare('SELECT COUNT(*) c FROM generus WHERE kelas = ?').get(nilai).c;
  } else if (kategori === 'STATUS') {
    n += db.prepare('SELECT COUNT(*) c FROM generus WHERE status = ?').get(nilai).c;
  } else if (kategori === 'JENIS_KELAMIN') {
    n += db.prepare('SELECT COUNT(*) c FROM generus WHERE jenis_kelamin = ?').get(nilai).c;
  }
  // Kelompok anak dari desa.
  if (kategori === 'DESA') {
    n += db.prepare('SELECT COUNT(*) c FROM referensi WHERE kategori = ? AND parent = ?').get('KELOMPOK', nilai).c;
  }
  return n;
}

function cascadeRename(kategori, oldVal, newVal) {
  const db = getDb();
  if (oldVal === newVal) return;
  if (kategori === 'DESA') {
    db.prepare('UPDATE generus SET desa = ? WHERE desa = ?').run(newVal, oldVal);
    db.prepare('UPDATE pengguna SET desa = ? WHERE desa = ?').run(newVal, oldVal);
    db.prepare('UPDATE acara SET desa = ? WHERE desa = ?').run(newVal, oldVal);
    db.prepare('UPDATE referensi SET parent = ? WHERE kategori = ? AND parent = ?').run(newVal, 'KELOMPOK', oldVal);
  } else if (kategori === 'KELOMPOK') {
    db.prepare('UPDATE generus SET kelompok = ? WHERE kelompok = ?').run(newVal, oldVal);
    db.prepare('UPDATE pengguna SET kelompok = ? WHERE kelompok = ?').run(newVal, oldVal);
    db.prepare('UPDATE acara SET kelompok = ? WHERE kelompok = ?').run(newVal, oldVal);
  } else if (kategori === 'KELAS') {
    db.prepare('UPDATE generus SET kelas = ? WHERE kelas = ?').run(newVal, oldVal);
  } else if (kategori === 'STATUS') {
    db.prepare('UPDATE generus SET status = ? WHERE status = ?').run(newVal, oldVal);
  } else if (kategori === 'JENIS_KELAMIN') {
    db.prepare('UPDATE generus SET jenis_kelamin = ? WHERE jenis_kelamin = ?').run(newVal, oldVal);
  }
}

function saveReferensi(user, body) {
  if (!isSuperAdmin(user)) throw new Error('Hanya super admin yang boleh mengelola opsi pilihan.');
  const db = getDb();
  const id = Number(body.id) || 0;
  const kategori = trimStr(body.kategori).toUpperCase();
  if (!KATEGORI.includes(kategori)) throw new Error('Kategori opsi tidak valid.');
  const nilai = normalizeSpaces(body.nilai);
  if (!nilai) throw new Error('Nilai opsi wajib diisi.');
  const urutan = Number(body.urutan) || 0;
  // Checkbox tidak terkirim bila tidak dicentang; hidden value 0 memastikan tetap ada.
  const rawAktif = Array.isArray(body.aktif) ? body.aktif : [body.aktif];
  const aktif = rawAktif.some((v) => v === 'on' || v === 'true' || v === '1') ? 1 : 0;
  // Untuk opsi baru default aktif bila field tidak terkirim.
  const finalAktif = (body.aktif === undefined) ? 1 : aktif;

  let parent = null;
  if (kategori === 'KELOMPOK') {
    parent = normalizeSpaces(body.parent);
    if (!parent) throw new Error('Desa induk wajib dipilih untuk kelompok.');
    const adaDesa = db.prepare("SELECT id FROM referensi WHERE kategori = 'DESA' AND nilai = ?").get(parent);
    if (!adaDesa) throw new Error('Desa induk tidak ditemukan.');
  }

  if (id) {
    const old = getRow(id);
    if (!old) throw new Error('Opsi tidak ditemukan.');
    if (old.kategori !== kategori) throw new Error('Kategori tidak boleh diubah.');
    // Cek duplikat nilai dalam kategori yang sama (kecuali diri sendiri).
    const dup = db.prepare('SELECT id FROM referensi WHERE kategori = ? AND nilai = ? AND id <> ?').get(kategori, nilai, id);
    if (dup) throw new Error('Nilai opsi sudah ada.');
    // Cascade rename bila nilai berubah.
    if (old.nilai !== nilai) cascadeRename(kategori, old.nilai, nilai);
    // Update parent juga jika berubah.
    db.prepare('UPDATE referensi SET nilai = ?, parent = ?, urutan = ?, aktif = ? WHERE id = ?')
      .run(nilai, parent, urutan, finalAktif, id);
  } else {
    const dup = db.prepare('SELECT id FROM referensi WHERE kategori = ? AND nilai = ?').get(kategori, nilai);
    if (dup) throw new Error('Nilai opsi sudah ada.');
    db.prepare('INSERT INTO referensi (kategori, nilai, parent, urutan, aktif) VALUES (?, ?, ?, ?, ?)')
      .run(kategori, nilai, parent, urutan, finalAktif);
  }
  generusService.resetReferenceCache();
}

function deleteReferensi(user, id) {
  if (!isSuperAdmin(user)) throw new Error('Hanya super admin yang boleh menghapus opsi pilihan.');
  const db = getDb();
  const row = getRow(id);
  if (!row) throw new Error('Opsi tidak ditemukan.');
  const used = usageCount(row.kategori, row.nilai);
  if (used > 0) throw new Error('Opsi masih dipakai data. Nonaktifkan saja, atau perbaiki data dulu.');
  db.prepare('DELETE FROM referensi WHERE id = ?').run(Number(id));
  generusService.resetReferenceCache();
}

module.exports = {
  KATEGORI,
  LABEL,
  listAll,
  listByKategori,
  getRow,
  saveReferensi,
  deleteReferensi,
  usageCount,
};
