/**
 * Presensi acara dengan QR.
 * - QR pribadi generus: token tetap, dipindai admin.
 * - QR acara: token berubah tiap 30 detik, dipindai generus sendiri.
 */
const crypto = require('crypto');
const QRCode = require('qrcode');
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { trimStr, toISODate, nowIso, escapeCsv } = require('../utils/helpers');
const { writeLog } = require('./logService');
const { scopeGenerusWhere } = require('./authService');

const PREFIX_KODE = 'RSP-';

function listAcara(user) {
  const db = getDb();
  // Admin desa/kelompok hanya melihat hitungan wilayahnya sendiri.
  const scope = scopeGenerusWhere(user);
  const totalAktif = db
    .prepare(`SELECT COUNT(*) AS c FROM generus WHERE aktif = 1 AND ${scope.clause}`)
    .get(...scope.params).c;
  const rows = db
    .prepare(
      `SELECT a.*,
        (SELECT COUNT(*) FROM presensi p
         WHERE p.acara_id = a.id
           AND p.generus_id IN (SELECT id FROM generus WHERE ${scope.clause})) AS hadir
       FROM acara a ORDER BY a.tanggal DESC, a.id DESC`
    )
    .all(...scope.params);
  return rows.map((row) => ({ ...row, totalAktif }));
}

function getAcara(id) {
  const db = getDb();
  const acara = db.prepare('SELECT * FROM acara WHERE id = ?').get(Number(id));
  if (!acara) throw new Error('Acara tidak ditemukan.');
  return acara;
}

function createAcara(user, input) {
  const db = getDb();
  const nama = trimStr(input.nama);
  const tanggal = toISODate(input.tanggal);
  const lokasi = trimStr(input.lokasi);
  if (!nama) throw new Error('Nama acara wajib diisi.');
  if (!tanggal) throw new Error('Tanggal acara wajib diisi.');
  const info = db
    .prepare('INSERT INTO acara (nama, tanggal, lokasi, aktif, dibuat_pada, dibuat_oleh) VALUES (?, ?, ?, 1, ?, ?)')
    .run(nama, tanggal, lokasi, nowIso(), user.email);
  writeLog({ email: user.email, aksi: CONFIG.ACTIONS.CREATE, targetId: String(info.lastInsertRowid), detail: `Buat acara ${nama}` });
  return Number(info.lastInsertRowid);
}

function setAcaraAktif(user, id, aktif) {
  const db = getDb();
  const acara = getAcara(id);
  db.prepare('UPDATE acara SET aktif = ? WHERE id = ?').run(aktif ? 1 : 0, acara.id);
  writeLog({
    email: user.email,
    aksi: CONFIG.ACTIONS.UPDATE,
    targetId: String(acara.id),
    detail: `${aktif ? 'Aktifkan' : 'Tutup'} acara ${acara.nama}`,
  });
}

function deleteAcara(user, id) {
  const db = getDb();
  const acara = getAcara(id);
  db.prepare('DELETE FROM acara WHERE id = ?').run(acara.id);
  writeLog({ email: user.email, aksi: CONFIG.ACTIONS.DELETE, targetId: String(acara.id), detail: `Hapus acara ${acara.nama}` });
}

/** Token QR acara untuk jendela waktu tertentu. */
function tokenAcara(acaraId, offset = 0) {
  const detik = Math.max(5, Number(CONFIG.PRESENSI_WINDOW_SECONDS) || 30);
  const jendela = Math.floor(Date.now() / (detik * 1000)) + offset;
  return crypto
    .createHmac('sha256', CONFIG.SESSION_SECRET)
    .update(`acara:${Number(acaraId)}:${jendela}`)
    .digest('base64url')
    .slice(0, 16);
}

function tokenAcaraValid(acaraId, token) {
  const s = trimStr(token);
  if (!s) return false;
  // Terima jendela sekarang dan sebelumnya, untuk toleransi jam.
  return [0, -1].some((offset) => {
    const benar = Buffer.from(tokenAcara(acaraId, offset));
    const kirim = Buffer.from(s);
    return benar.length === kirim.length && crypto.timingSafeEqual(benar, kirim);
  });
}

function sisaDetik() {
  const detik = Math.max(5, Number(CONFIG.PRESENSI_WINDOW_SECONDS) || 30);
  return detik - Math.floor((Date.now() / 1000) % detik);
}

function urlAcara(acaraId, token, base = '') {
  return `${base}/presensi/acara/${Number(acaraId)}?t=${encodeURIComponent(token)}`;
}

async function qrDataUrl(teks, ukuran = 420) {
  return QRCode.toDataURL(teks, { margin: 1, width: ukuran, errorCorrectionLevel: 'M' });
}

/** QR pribadi generus berisi kode tetap. */
function kodeGenerus(row) {
  return `${PREFIX_KODE}${row.qr_token || ''}`;
}

function cariGenerusDariKode(kode) {
  const db = getDb();
  let s = trimStr(kode).toUpperCase();
  if (s.startsWith(PREFIX_KODE)) s = s.slice(PREFIX_KODE.length);
  if (!/^[A-F0-9]{8,64}$/.test(s)) return null;
  return db.prepare('SELECT * FROM generus WHERE upper(qr_token) = ?').get(s) || null;
}

function catatHadir(acaraId, generusId, metode, oleh) {
  const db = getDb();
  const acara = getAcara(acaraId);
  if (!acara.aktif) throw new Error('Acara ini sudah ditutup.');
  const info = db
    .prepare('INSERT OR IGNORE INTO presensi (acara_id, generus_id, waktu, metode, dicatat_oleh) VALUES (?, ?, ?, ?, ?)')
    .run(acara.id, generusId, nowIso(), metode, oleh || '');
  return { baru: info.changes > 0, acara };
}

function rekapAcara(acaraId, user) {
  const db = getDb();
  const acara = getAcara(acaraId);
  const scope = scopeGenerusWhere(user);
  const hadir = db
    .prepare(
      `SELECT p.waktu, p.metode, p.dicatat_oleh, g.id, g.nama, g.desa, g.kelompok, g.kelas
       FROM presensi p JOIN generus g ON g.id = p.generus_id
       WHERE p.acara_id = ? AND g.id IN (SELECT id FROM generus WHERE ${scope.clause})
       ORDER BY p.waktu ASC, g.nama ASC`
    )
    .all(acara.id, ...scope.params);
  const belum = db
    .prepare(
      `SELECT g.id, g.nama, g.desa, g.kelompok, g.kelas
       FROM generus g
       WHERE g.aktif = 1 AND g.id NOT IN (SELECT generus_id FROM presensi WHERE acara_id = ?)
         AND g.id IN (SELECT id FROM generus WHERE ${scope.clause})
       ORDER BY g.nama ASC`
    )
    .all(acara.id, ...scope.params);
  const totalAktif = hadir.length + belum.length;
  // Kehadiran per jenis kelamin, memakai lingkup wilayah yang sama.
  const perJenisKelamin = {};
  for (const jk of ['Laki-Laki', 'Perempuan']) {
    const total = db
      .prepare(
        `SELECT COUNT(*) AS c FROM generus
         WHERE aktif = 1 AND jenis_kelamin = ? AND ${scope.clause}`
      )
      .get(jk, ...scope.params).c;
    const hadirJk = db
      .prepare(
        `SELECT COUNT(*) AS c FROM presensi p JOIN generus g ON g.id = p.generus_id
         WHERE p.acara_id = ? AND g.jenis_kelamin = ?
           AND g.id IN (SELECT id FROM generus WHERE ${scope.clause})`
      )
      .get(acara.id, jk, ...scope.params).c;
    perJenisKelamin[jk] = {
      hadir: hadirJk,
      total,
      persen: total ? Math.round((hadirJk / total) * 100) : 0,
    };
  }
  return {
    acara,
    hadir,
    belum,
    totalAktif,
    persen: totalAktif ? Math.round((hadir.length / totalAktif) * 100) : 0,
    perJenisKelamin,
  };
}

function riwayatGenerus(generusId) {
  const db = getDb();
  return db
    .prepare(
      `SELECT p.waktu, p.metode, a.id AS acara_id, a.nama, a.tanggal, a.lokasi
       FROM presensi p JOIN acara a ON a.id = p.acara_id
       WHERE p.generus_id = ? ORDER BY a.tanggal DESC, p.waktu DESC`
    )
    .all(generusId);
}

function rekapCsv(acaraId, user) {
  const data = rekapAcara(acaraId, user);
  const baris = [];
  // Ringkasan kehadiran per jenis kelamin di bagian atas file.
  for (const jk of ['Laki-Laki', 'Perempuan']) {
    const r = data.perJenisKelamin[jk];
    baris.push([`Kehadiran ${jk}`, `${r.persen}%`, `${r.hadir} dari ${r.total} orang`]);
  }
  baris.push([]);
  baris.push(['ID', 'Nama', 'Desa', 'Kelompok', 'Kelas', 'Waktu hadir', 'Metode', 'Dicatat oleh']);
  for (const row of data.hadir) {
    baris.push([
      row.id,
      row.nama,
      row.desa || '',
      row.kelompok || '',
      row.kelas || '',
      new Date(row.waktu).toLocaleString('id-ID'),
      row.metode === 'MANDIRI' ? 'Mandiri' : 'Admin',
      row.dicatat_oleh || '',
    ]);
  }
  const teks = baris
    .map((line) => line.map((cell) => escapeCsv(cell)).join(','))
    .join('\r\n');
  return { nama: `Presensi ${data.acara.nama} ${data.acara.tanggal}.csv`, isi: `\uFEFF${teks}` };
}

module.exports = {
  listAcara,
  getAcara,
  createAcara,
  setAcaraAktif,
  deleteAcara,
  tokenAcara,
  tokenAcaraValid,
  sisaDetik,
  urlAcara,
  qrDataUrl,
  kodeGenerus,
  cariGenerusDariKode,
  catatHadir,
  rekapAcara,
  riwayatGenerus,
  rekapCsv,
};
