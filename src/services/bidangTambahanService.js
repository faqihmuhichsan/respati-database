const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { trimStr, nowIso } = require('../utils/helpers');

function isSuperAdmin(user) {
  return !!user && user.peran === CONFIG.ROLES.SUPER_ADMIN;
}

function listBidang() {
  return getDb().prepare('SELECT * FROM bidang_tambahan ORDER BY urutan, id').all();
}

function listBidangAktif(user) {
  const db = getDb();
  if (isSuperAdmin(user)) {
    return db.prepare('SELECT * FROM bidang_tambahan WHERE aktif = 1 ORDER BY urutan, id').all();
  }
  return db.prepare('SELECT * FROM bidang_tambahan WHERE aktif = 1 AND boleh_lokal = 1 ORDER BY urutan, id').all();
}

function getBidang(id) {
  return getDb().prepare('SELECT * FROM bidang_tambahan WHERE id = ?').get(Number(id));
}

function saveBidang(user, input) {
  if (!isSuperAdmin(user)) throw new Error('Hanya super admin yang boleh mengelola bidang tambahan.');
  const db = getDb();
  const nama = trimStr(input.nama);
  const label = trimStr(input.label) || nama;
  const tipe = trimStr(input.tipe) || 'teks';
  if (!nama) throw new Error('Nama bidang wajib diisi.');
  if (!['teks', 'angka', 'tanggal'].includes(tipe)) throw new Error('Tipe bidang tidak valid.');
  const urutan = Number(input.urutan) || 0;
  const bolehLokal = input.boleh_lokal === 'on' || input.boleh_lokal === true || input.boleh_lokal === '1' ? 1 : 0;
  const aktif = input.aktif === undefined ? 1 : (input.aktif === 'on' || input.aktif === true || input.aktif === '1' ? 1 : 0);
  const id = Number(input.id) || 0;
  if (id) {
    db.prepare('UPDATE bidang_tambahan SET nama=?, label=?, tipe=?, urutan=?, aktif=?, boleh_lokal=? WHERE id=?')
      .run(nama, label, tipe, urutan, aktif, bolehLokal, id);
  } else {
    db.prepare('INSERT INTO bidang_tambahan (nama, label, tipe, urutan, aktif, boleh_lokal, dibuat_pada) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(nama, label, tipe, urutan, aktif, bolehLokal, nowIso());
  }
}

function deleteBidang(user, id) {
  if (!isSuperAdmin(user)) throw new Error('Hanya super admin yang boleh menghapus bidang tambahan.');
  const db = getDb();
  db.prepare('DELETE FROM nilai_tambahan WHERE bidang_id = ?').run(Number(id));
  db.prepare('DELETE FROM bidang_tambahan WHERE id = ?').run(Number(id));
}

function getNilai(generusId) {
  const rows = getDb().prepare('SELECT bidang_id, nilai FROM nilai_tambahan WHERE generus_id = ?').all(trimStr(generusId));
  const out = {};
  for (const r of rows) out[r.bidang_id] = r.nilai || '';
  return out;
}

function saveNilai(generusId, values, allowedIds) {
  const db = getDb();
  const id = trimStr(generusId);
  const allowed = new Set((allowedIds || []).map(Number));
  const tx = db.transaction(() => {
    for (const [bidangId, nilai] of Object.entries(values || {})) {
      const bid = Number(bidangId);
      if (allowed.size && !allowed.has(bid)) continue;
      const v = trimStr(nilai);
      if (v === '') {
        db.prepare('DELETE FROM nilai_tambahan WHERE generus_id = ? AND bidang_id = ?').run(id, bid);
      } else {
        db.prepare('INSERT OR REPLACE INTO nilai_tambahan (generus_id, bidang_id, nilai) VALUES (?, ?, ?)').run(id, bid, v);
      }
    }
  });
  tx();
}

function deleteNilaiForGenerus(generusId) {
  getDb().prepare('DELETE FROM nilai_tambahan WHERE generus_id = ?').run(trimStr(generusId));
}

module.exports = {
  isSuperAdmin,
  listBidang,
  listBidangAktif,
  getBidang,
  saveBidang,
  deleteBidang,
  getNilai,
  saveNilai,
  deleteNilaiForGenerus,
};