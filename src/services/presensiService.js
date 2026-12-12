/**
 * Presensi acara dengan QR.
 * - QR pribadi generus: token tetap, dipindai admin.
 * - QR acara: token berubah tiap 30 detik, dipindai generus sendiri.
 *
 * Lingkup acara:
 * - desa dan kelompok kosong = acara daerah, untuk semua generus.
 * - desa terisi = acara desa, hanya generus desa itu.
 * - desa dan kelompok terisi = acara kelompok, hanya generus kelompok itu.
 * Acara hanya bisa diubah oleh pembuatnya di tingkat yang sama.
 */
const crypto = require('crypto');
const QRCode = require('qrcode');
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { trimStr, toISODate, nowIso, escapeCsv } = require('../utils/helpers');
const { writeLog } = require('./logService');
const { scopeGenerusWhere } = require('./authService');
const { kirimKeGenerus } = require('./pushService');

const PREFIX_KODE = 'RSP-';

/** Gabung dua syarat SQL menjadi satu, dengan urutan parameter yang benar. */
function gabungSyarat(...daftar) {
  const dipakai = daftar.filter(Boolean);
  return {
    clause: dipakai.map((s) => `(${s.clause})`).join(' AND ') || '1=1',
    params: dipakai.flatMap((s) => s.params),
  };
}

/** Syarat generus yang termasuk dalam lingkup acara. */
function syaratGenerusAcara(acara) {
  if (!acara || !acara.desa) return { clause: '1=1', params: [] };
  if (!acara.kelompok) return { clause: 'desa = ?', params: [acara.desa] };
  return { clause: 'desa = ? AND kelompok = ?', params: [acara.desa, acara.kelompok] };
}

function dalamLingkupAcara(acara, generus) {
  if (!acara || !acara.desa) return true;
  if (!generus || generus.desa !== acara.desa) return false;
  if (!acara.kelompok) return true;
  return generus.kelompok === acara.kelompok;
}

/** Acara yang boleh dilihat user. Admin desa dan kelompok hanya lingkupnya. */
function syaratAcaraTerlihat(user, alias = 'a') {
  if (!user) return { clause: '1=0', params: [] };
  if (user.peran === CONFIG.ROLES.SUPER_ADMIN || user.peran === CONFIG.ROLES.VIEWER) {
    return { clause: '1=1', params: [] };
  }
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) {
    return {
      clause: `(${alias}.desa IS NULL OR ${alias}.desa = ?)`,
      params: [user.desa || ''],
    };
  }
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) {
    return {
      clause: `(${alias}.desa IS NULL OR (${alias}.desa = ? AND (${alias}.kelompok IS NULL OR ${alias}.kelompok = ?)))`,
      params: [user.desa || '', user.kelompok || ''],
    };
  }
  return { clause: '1=0', params: [] };
}

function bisaLihatAcara(user, acara) {
  if (!user || !acara) return false;
  if (user.peran === CONFIG.ROLES.SUPER_ADMIN || user.peran === CONFIG.ROLES.VIEWER) return true;
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return !acara.desa || acara.desa === user.desa;
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) {
    if (!acara.desa) return true;
    return acara.desa === user.desa && (!acara.kelompok || acara.kelompok === user.kelompok);
  }
  return false;
}

/**
 * Siapa yang boleh mengubah acara. Acara daerah hanya Admin Respati.
 * Acara desa hanya Admin Desa itu. Acara kelompok hanya Admin Kelompok itu.
 */
function bisaKelolaAcara(user, acara) {
  if (!user || !acara) return false;
  if (user.peran === CONFIG.ROLES.SUPER_ADMIN) return !acara.desa;
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return acara.desa === user.desa && !acara.kelompok;
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) {
    return acara.desa === user.desa && acara.kelompok === user.kelompok;
  }
  return false;
}

function labelLingkupAcara(acara) {
  if (!acara || !acara.desa) return 'Daerah';
  if (!acara.kelompok) return `Desa ${acara.desa}`;
  return `Kelompok ${acara.kelompok}, Desa ${acara.desa}`;
}

function listAcara(user) {
  const db = getDb();
  const scopeUser = scopeGenerusWhere(user);
  const terlihat = syaratAcaraTerlihat(user);
  const rows = db
    .prepare(`SELECT a.* FROM acara a WHERE ${terlihat.clause} ORDER BY a.tanggal DESC, a.id DESC`)
    .all(...terlihat.params);
  return rows.map((row) => {
    const scope = gabungSyarat(scopeUser, syaratGenerusAcara(row));
    const totalAktif = db
      .prepare(`SELECT COUNT(*) AS c FROM generus WHERE aktif = 1 AND ${scope.clause}`)
      .get(...scope.params).c;
    const hadir = db
      .prepare(
        `SELECT COUNT(*) AS c FROM presensi p
         WHERE p.acara_id = ? AND p.generus_id IN (SELECT id FROM generus WHERE ${scope.clause})`
      )
      .get(row.id, ...scope.params).c;
    return {
      ...row,
      totalAktif,
      hadir,
      bisaKelola: bisaKelolaAcara(user, row),
      lingkupLabel: labelLingkupAcara(row),
    };
  });
}

function getAcara(id) {
  const db = getDb();
  const acara = db.prepare('SELECT * FROM acara WHERE id = ?').get(Number(id));
  if (!acara) throw new Error('Acara tidak ditemukan.');
  return acara;
}

function normalJam(value) {
  const s = trimStr(value);
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return null;
  const jam = Number(m[1]);
  const menit = Number(m[2]);
  if (jam < 0 || jam > 23 || menit < 0 || menit > 59) return null;
  return `${String(jam).padStart(2, '0')}:${String(menit).padStart(2, '0')}`;
}

/** Lingkup acara ditentukan dari peran pembuat, bukan dari isian form. */
function lingkupPembuat(user) {
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return { desa: user.desa || null, kelompok: null };
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) {
    return { desa: user.desa || null, kelompok: user.kelompok || null };
  }
  return { desa: null, kelompok: null };
}

function createAcara(user, input) {
  const db = getDb();
  const nama = trimStr(input.nama);
  const tanggal = toISODate(input.tanggal);
  const jamMulai = normalJam(input.jamMulai);
  const lokasi = trimStr(input.lokasi);
  if (!nama) throw new Error('Nama acara wajib diisi.');
  if (!tanggal) throw new Error('Tanggal acara wajib diisi.');
  if (trimStr(input.jamMulai) && !jamMulai) throw new Error('Jam mulai tidak valid. Contoh: 19:30.');
  const lingkup = lingkupPembuat(user);
  if (user.peran === CONFIG.ROLES.ADMIN_DESA && !lingkup.desa) {
    throw new Error('Akun Admin Desa belum punya desa. Hubungi Admin Respati.');
  }
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK && (!lingkup.desa || !lingkup.kelompok)) {
    throw new Error('Akun Admin Kelompok belum punya desa dan kelompok. Hubungi Admin Respati.');
  }
  const info = db
    .prepare(
      `INSERT INTO acara (nama, tanggal, jam_mulai, lokasi, desa, kelompok, aktif, dibuat_pada, dibuat_oleh)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .run(nama, tanggal, jamMulai, lokasi, lingkup.desa, lingkup.kelompok, nowIso(), user.email);
  writeLog({
    email: user.email,
    aksi: CONFIG.ACTIONS.CREATE,
    targetId: String(info.lastInsertRowid),
    detail: `Buat acara ${nama} (${labelLingkupAcara(lingkup)})`,
  });
  return Number(info.lastInsertRowid);
}

/** Ubah jam mulai acara lama. Kosongkan untuk menghapus jam mulai. */
function setJamMulai(user, id, jamMulai) {
  const db = getDb();
  const acara = getAcara(id);
  if (!bisaKelolaAcara(user, acara)) throw new Error('Acara ini bukan acara Anda. Hanya pembuatnya yang bisa mengubah.');
  const jam = normalJam(jamMulai);
  if (trimStr(jamMulai) && !jam) throw new Error('Jam mulai tidak valid. Contoh: 19:30.');
  db.prepare('UPDATE acara SET jam_mulai = ? WHERE id = ?').run(jam, acara.id);
  writeLog({
    email: user.email,
    aksi: CONFIG.ACTIONS.UPDATE,
    targetId: String(acara.id),
    detail: `${jam ? `Ubah jam mulai acara ${acara.nama} ke ${jam}` : `Hapus jam mulai acara ${acara.nama}`}`,
  });
  return { jamMulai: jam, acara };
}

function setAcaraAktif(user, id, aktif) {
  const db = getDb();
  const acara = getAcara(id);
  if (!bisaKelolaAcara(user, acara)) throw new Error('Acara ini bukan acara Anda. Hanya pembuatnya yang bisa menutup.');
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
  if (!bisaKelolaAcara(user, acara)) throw new Error('Acara ini bukan acara Anda. Hanya pembuatnya yang bisa menghapus.');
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
  const generus = db.prepare('SELECT id, desa, kelompok FROM generus WHERE id = ?').get(generusId);
  if (!generus) throw new Error('Data generus tidak ditemukan.');
  if (!dalamLingkupAcara(acara, generus)) {
    throw new Error('Generus ini tidak termasuk dalam lingkup acara.');
  }
  const info = db
    .prepare('INSERT OR IGNORE INTO presensi (acara_id, generus_id, waktu, metode, dicatat_oleh) VALUES (?, ?, ?, ?, ?)')
    .run(acara.id, generusId, nowIso(), metode, oleh || '');
  return { baru: info.changes > 0, acara };
}

function daftarIzin(acaraId, user) {
  const db = getDb();
  const acara = getAcara(acaraId);
  const scope = gabungSyarat(scopeGenerusWhere(user), syaratGenerusAcara(acara));
  return db
    .prepare(
      `SELECT i.id, i.alasan, i.status, i.waktu, i.diverifikasi_oleh, i.diverifikasi_pada,
              g.id AS generus_id, g.nama, g.desa, g.kelompok, g.kelas, g.jenis_kelamin
       FROM izin i JOIN generus g ON g.id = i.generus_id
       WHERE i.acara_id = ? AND g.id IN (SELECT id FROM generus WHERE ${scope.clause})
       ORDER BY (i.status = 'MENUNGGU') DESC, i.status ASC, COALESCE(i.diverifikasi_oleh, '') ASC, g.nama ASC`
    )
    .all(acaraId, ...scope.params);
}

/** Tanggal hari ini dalam format YYYY-MM-DD (zona server, sudah Asia/Jakarta). */
function hariIniIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function selisihHari(dariIso, sampaiIso) {
  const a = new Date(`${dariIso}T00:00:00`);
  const b = new Date(`${sampaiIso}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

/** Acara yang masih dibuka dan sesuai lingkup generus, lengkap dengan presensi dan izin. */
function acaraTerbukaUntuk(generusId) {
  const db = getDb();
  const g = db.prepare('SELECT desa, kelompok FROM generus WHERE id = ?').get(generusId);
  if (!g) return [];
  return db
    .prepare(
      `SELECT a.*,
              p.id AS presensi_id,
              i.id AS izin_id, i.alasan, i.status AS izin_status, i.waktu AS izin_waktu
       FROM acara a
       LEFT JOIN presensi p ON p.acara_id = a.id AND p.generus_id = ?
       LEFT JOIN izin i ON i.acara_id = a.id AND i.generus_id = ?
       WHERE a.aktif = 1
         AND (a.desa IS NULL OR (a.desa = ? AND (a.kelompok IS NULL OR a.kelompok = ?)))
       ORDER BY a.tanggal DESC, a.id DESC`
    )
    .all(generusId, generusId, g.desa || '', g.kelompok || '');
}

/**
 * Ajukan izin. Satu generus hanya bisa mengisi izin satu kali per acara.
 * Perubahan setelah dikirim harus lewat Admin Respati.
 */
function ajukanIzin(acaraId, generusId, alasan) {
  const db = getDb();
  const acara = getAcara(acaraId);
  if (!acara.aktif) throw new Error('Acara ini sudah ditutup. Izin tidak bisa diajukan.');
  const generus = db.prepare('SELECT id, desa, kelompok FROM generus WHERE id = ?').get(generusId);
  if (!generus || !dalamLingkupAcara(acara, generus)) {
    throw new Error('Acara ini bukan untuk wilayah Anda.');
  }
  const isi = trimStr(alasan);
  if (!isi) throw new Error('Alasan izin wajib diisi.');
  if (isi.length > 300) throw new Error('Alasan izin terlalu panjang. Maksimal 300 huruf.');
  if (db.prepare('SELECT 1 FROM presensi WHERE acara_id = ? AND generus_id = ?').get(acara.id, generusId)) {
    throw new Error('Anda sudah tercatat hadir di acara ini.');
  }
  const ada = db.prepare('SELECT id FROM izin WHERE acara_id = ? AND generus_id = ?').get(acara.id, generusId);
  if (ada) throw new Error('Izin untuk acara ini sudah dikirim. Izin hanya bisa diisi satu kali.');
  db.prepare("INSERT INTO izin (acara_id, generus_id, alasan, status, waktu) VALUES (?, ?, ?, 'MENUNGGU', ?)").run(
    acara.id,
    generusId,
    isi,
    nowIso()
  );
  return { baru: true };
}

/** Sahkan, tolak, atau batalkan pengesahan izin. Hanya pembuat acara di tingkatnya. */
function putusIzin(user, acaraId, izinId, status, catatan) {
  const db = getDb();
  if (!['SAH', 'TOLAK', 'MENUNGGU'].includes(status)) throw new Error('Status izin tidak dikenal.');
  const acara = getAcara(acaraId);
  if (!bisaKelolaAcara(user, acara)) {
    throw new Error('Acara ini bukan acara Anda. Hanya pembuatnya yang bisa mengesahkan izin.');
  }
  const row = db.prepare('SELECT * FROM izin WHERE id = ? AND acara_id = ?').get(Number(izinId), Number(acaraId));
  if (!row) throw new Error('Izin tidak ditemukan.');
  const generus = db.prepare('SELECT id, nama, desa, kelompok FROM generus WHERE id = ?').get(row.generus_id);
  if (!generus || !dalamLingkupAcara(acara, generus)) {
    throw new Error('Izin ini di luar wilayah Anda.');
  }
  const statusLama = row.status;
  const catatanBersih = trimStr(catatan || '');
  if (status === 'MENUNGGU') {
    db.prepare('UPDATE izin SET status = ?, diverifikasi_oleh = NULL, diverifikasi_pada = NULL, catatan = ? WHERE id = ?').run(
      'MENUNGGU',
      catatanBersih || row.catatan || null,
      row.id
    );
  } else {
    db.prepare('UPDATE izin SET status = ?, diverifikasi_oleh = ?, diverifikasi_pada = ?, catatan = ? WHERE id = ?').run(
      status,
      user.email,
      nowIso(),
      catatanBersih || null,
      row.id
    );
  }
  // Beri tahu generus bila status berubah, lewat notifikasi dalam aplikasi dan push HP.
  if (statusLama !== status) {
    let judul = '';
    let isi = '';
    if (status === 'SAH') {
      judul = 'Izin disahkan';
      isi = `Izin tidak hadir untuk acara ${acara.nama} disahkan oleh ${user.email}.`;
      if (catatanBersih) isi += ` Catatan: ${catatanBersih}`;
    } else if (status === 'TOLAK') {
      judul = 'Izin ditolak';
      isi = `Izin tidak hadir untuk acara ${acara.nama} ditolak oleh ${user.email}.`;
      if (catatanBersih) isi += ` Catatan: ${catatanBersih}`;
    } else {
      judul = 'Pengesahan izin dibatalkan';
      isi = `Pengesahan izin tidak hadir untuk acara ${acara.nama} dibatalkan. Izin kembali menunggu.`;
    }
    try {
      db.prepare('INSERT INTO notifikasi (generus_id, jenis, judul, isi, tautan, waktu, dibaca) VALUES (?, ?, ?, ?, ?, ?, 0)')
        .run(row.generus_id, 'izin', judul, isi, '/presensi/saya', nowIso());
    } catch (e) {}
    kirimKeGenerus(row.generus_id, { title: judul, body: isi, url: '/presensi/saya' }).catch(() => {});
  }
  writeLog({
    email: user.email,
    aksi: CONFIG.ACTIONS.UPDATE,
    targetId: String(row.acara_id),
    detail: `${status === 'SAH' ? 'Sahkan' : status === 'TOLAK' ? 'Tolak' : 'Batalkan'} izin ${row.generus_id}${catatanBersih ? `: ${catatanBersih}` : ''}`,
  });
}

/** Ringkasan izin dalam lingkup pengguna, termasuk jumlah per pengesah. */
function ringkasanIzin(user) {
  const db = getDb();
  const scope = scopeGenerusWhere(user);
  const rows = db
    .prepare(
      `SELECT i.status, i.diverifikasi_oleh, COUNT(*) AS jumlah
       FROM izin i JOIN generus g ON g.id = i.generus_id
       WHERE g.id IN (SELECT id FROM generus WHERE ${scope.clause})
       GROUP BY i.status, i.diverifikasi_oleh`
    )
    .all(...scope.params);
  const hasil = { total: 0, sah: 0, tolak: 0, menunggu: 0, perPengesah: [] };
  const peta = new Map();
  for (const row of rows) {
    const n = Number(row.jumlah) || 0;
    hasil.total += n;
    if (row.status === 'SAH') hasil.sah += n;
    else if (row.status === 'TOLAK') hasil.tolak += n;
    else hasil.menunggu += n;
    if (row.diverifikasi_oleh) {
      if (!peta.has(row.diverifikasi_oleh)) {
        peta.set(row.diverifikasi_oleh, { email: row.diverifikasi_oleh, sah: 0, tolak: 0 });
      }
      const item = peta.get(row.diverifikasi_oleh);
      if (row.status === 'SAH') item.sah += n;
      else if (row.status === 'TOLAK') item.tolak += n;
    }
  }
  hasil.perPengesah = [...peta.values()].sort((a, b) => (b.sah + b.tolak) - (a.sah + a.tolak) || a.email.localeCompare(b.email));
  return hasil;
}

/** Ekspor CSV semua keputusan izin dalam lingkup pengguna. */
function rekapIzinCsv(user, filters) {
  const db = getDb();
  const scope = scopeGenerusWhere(user);
  const statusFilter = String((filters && filters.status) || '').trim().toUpperCase();
  const pengesahFilter = String((filters && filters.pengesah) || '').trim().toLowerCase();
  let sql = `
    SELECT i.id, i.acara_id, i.generus_id, i.alasan, i.status, i.waktu, i.diverifikasi_oleh, i.diverifikasi_pada, i.catatan,
           a.nama AS acara_nama, a.tanggal AS acara_tanggal, a.desa AS acara_desa, a.kelompok AS acara_kelompok,
           g.nama AS generus_nama, g.desa AS generus_desa, g.kelompok AS generus_kelompok
    FROM izin i
    JOIN acara a ON a.id = i.acara_id
    JOIN generus g ON g.id = i.generus_id
    WHERE g.id IN (SELECT id FROM generus WHERE ${scope.clause})
  `;
  const params = [...scope.params];
  if (statusFilter && ['SAH', 'TOLAK', 'MENUNGGU'].includes(statusFilter)) {
    sql += ' AND i.status = ?';
    params.push(statusFilter);
  }
  if (pengesahFilter) {
    sql += ' AND LOWER(COALESCE(i.diverifikasi_oleh, \'\')) LIKE ?';
    params.push(`%${pengesahFilter}%`);
  }
  sql += ' ORDER BY a.tanggal DESC, a.id DESC, g.nama ASC';
  const rows = db.prepare(sql).all(...params);
  const baris = [];
  baris.push(['Acara', 'Tanggal acara', 'Lingkup acara', 'ID generus', 'Nama', 'Desa', 'Kelompok', 'Alasan', 'Status', 'Waktu diajukan', 'Diverifikasi oleh', 'Waktu diverifikasi', 'Catatan']);
  for (const row of rows) {
    const lingkup = row.acara_desa ? (row.acara_kelompok ? `Kelompok ${row.acara_kelompok}, Desa ${row.acara_desa}` : `Desa ${row.acara_desa}`) : 'Daerah';
    baris.push([
      row.acara_nama,
      row.acara_tanggal,
      lingkup,
      row.generus_id,
      row.generus_nama,
      row.generus_desa || '',
      row.generus_kelompok || '',
      row.alasan,
      row.status === 'SAH' ? 'Disahkan' : row.status === 'TOLAK' ? 'Ditolak' : 'Menunggu',
      new Date(row.waktu).toLocaleString('id-ID'),
      row.diverifikasi_oleh || '',
      row.diverifikasi_pada ? new Date(row.diverifikasi_pada).toLocaleString('id-ID') : '',
      row.catatan || '',
    ]);
  }
  const teks = baris.map((line) => line.map((cell) => escapeCsv(cell)).join(',')).join('\r\n');
  return { nama: `Izin ${new Date().toISOString().slice(0, 10)}.csv`, isi: `\uFEFF${teks}` };
}

function rekapAcara(acaraId, user) {
  const db = getDb();
  const acara = getAcara(acaraId);
  const scope = gabungSyarat(scopeGenerusWhere(user), syaratGenerusAcara(acara));
  const hadir = db
    .prepare(
      `SELECT p.waktu, p.metode, p.dicatat_oleh, g.id, g.nama, g.desa, g.kelompok, g.kelas, g.jenis_kelamin
       FROM presensi p JOIN generus g ON g.id = p.generus_id
       WHERE p.acara_id = ? AND g.id IN (SELECT id FROM generus WHERE ${scope.clause})
       ORDER BY p.waktu ASC, g.nama ASC`
    )
    .all(acara.id, ...scope.params);
  const izin = daftarIzin(acara.id, user);
  // Orang dengan izin sah tidak dihitung sebagai belum hadir.
  const idIzinSah = new Set(izin.filter((row) => row.status === 'SAH').map((row) => row.generus_id));
  const belum = db
    .prepare(
      `SELECT g.id, g.nama, g.desa, g.kelompok, g.kelas, g.jenis_kelamin
       FROM generus g
       WHERE g.aktif = 1 AND g.id NOT IN (SELECT generus_id FROM presensi WHERE acara_id = ?)
         AND g.id IN (SELECT id FROM generus WHERE ${scope.clause})
       ORDER BY g.nama ASC`
    )
    .all(acara.id, ...scope.params)
    .filter((row) => !idIzinSah.has(row.id));
  const totalAktif = hadir.length + belum.length + idIzinSah.size;
  // Kehadiran per jenis kelamin, memakai lingkup yang sama.
  const perJenisKelamin = {};
  for (const jk of ['Laki-Laki', 'Perempuan']) {
    const total = db
      .prepare(`SELECT COUNT(*) AS c FROM generus WHERE aktif = 1 AND jenis_kelamin = ? AND ${scope.clause}`)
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
    izin,
    izinSah: izin.filter((row) => row.status === 'SAH').length,
    izinMenunggu: izin.filter((row) => row.status === 'MENUNGGU').length,
    totalAktif,
    persen: totalAktif ? Math.round((hadir.length / totalAktif) * 100) : 0,
    perJenisKelamin,
    bisaKelola: bisaKelolaAcara(user, acara),
    lingkupLabel: labelLingkupAcara(acara),
  };
}

/**
 * Pengingat acara dalam aplikasi.
 * Muncul pada H-3, H-1, dan hari-H. Bila jam mulai diisi, juga muncul 1 jam sebelum acara.
 * Hanya untuk acara aktif yang belum dihadiri dan belum punya izin sah.
 */
function pengingatAcara(generusId) {
  const now = new Date();
  const hariIni = hariIniIso();
  return acaraTerbukaUntuk(generusId)
    .map((a) => {
      const sisaHari = selisihHari(hariIni, a.tanggal);
      let menitLagi = null;
      if (a.jam_mulai && /^\d{2}:\d{2}$/.test(a.jam_mulai)) {
        const mulai = new Date(`${a.tanggal}T${a.jam_mulai}:00`);
        menitLagi = Math.round((mulai.getTime() - now.getTime()) / 60000);
      }
      return { ...a, sisaHari, menitLagi };
    })
    .filter((a) => {
      if (a.presensi_id || a.izin_status === 'SAH') return false;
      const hariCocok = a.sisaHari === 0 || a.sisaHari === 1 || a.sisaHari === 3;
      const jamCocok = a.sisaHari === 0 && a.menitLagi !== null && a.menitLagi <= 60 && a.menitLagi >= -120;
      const mundur = a.menitLagi !== null && a.menitLagi > 0 && a.menitLagi <= 15;
      return hariCocok || jamCocok || mundur;
    })
    .sort((a, b) => a.sisaHari - b.sisaHari || (a.menitLagi ?? 9999) - (b.menitLagi ?? 9999) || a.nama.localeCompare(b.nama));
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
  // Daftar izin di bawah daftar hadir, supaya alasan ikut terkirim.
  baris.push([]);
  baris.push(['Izin', 'ID', 'Nama', 'Desa', 'Kelompok', 'Kelas', 'Alasan', 'Status', 'Waktu diajukan', 'Diverifikasi oleh', 'Waktu diverifikasi', 'Catatan']);
  for (const row of data.izin) {
    baris.push([
      'IZIN',
      row.generus_id,
      row.nama,
      row.desa || '',
      row.kelompok || '',
      row.kelas || '',
      row.alasan,
      row.status === 'SAH' ? 'Disahkan' : row.status === 'TOLAK' ? 'Ditolak' : 'Menunggu',
      new Date(row.waktu).toLocaleString('id-ID'),
      row.diverifikasi_oleh || '',
      row.diverifikasi_pada ? new Date(row.diverifikasi_pada).toLocaleString('id-ID') : '',
      row.catatan || '',
    ]);
  }
  const teks = baris
    .map((line) => line.map((cell) => escapeCsv(cell)).join(','))
    .join('\r\n');
  return { nama: `Presensi ${data.acara.nama} ${data.acara.tanggal}.csv`, isi: `\uFEFF${teks}` };
}

// ---------- Laporan kehadiran tahunan ----------

function tahunTersedia(user) {
  const db = getDb();
  const terlihat = syaratAcaraTerlihat(user);
  const rows = db
    .prepare(
      `SELECT DISTINCT substr(a.tanggal, 1, 4) AS tahun FROM acara a
       WHERE ${terlihat.clause} ORDER BY tahun DESC`
    )
    .all(...terlihat.params);
  const tahunIni = String(new Date().getFullYear());
  const daftar = rows.map((row) => row.tahun).filter(Boolean);
  if (!daftar.includes(tahunIni)) daftar.push(tahunIni);
  return daftar.sort((a, b) => Number(b) - Number(a));
}

/** Acara dalam satu tahun yang sudah lewat, terlihat oleh user. */
function acaraTahun(user, tahun) {
  const db = getDb();
  const terlihat = syaratAcaraTerlihat(user);
  return db
    .prepare(
      `SELECT a.* FROM acara a
       WHERE substr(a.tanggal, 1, 4) = ? AND a.tanggal <= ? AND ${terlihat.clause}
       ORDER BY a.tanggal ASC, a.id ASC`
    )
    .all(String(tahun), hariIniIso(), ...terlihat.params);
}

const kunciPresensi = (acaraId, generusId) => `${acaraId}|${generusId}`;

function muatCatatan(acaraIds) {
  const db = getDb();
  const hadir = new Set();
  const izinSah = new Set();
  if (!acaraIds.length) return { hadir, izinSah };
  const tanda = acaraIds.map(() => '?').join(',');
  for (const row of db
    .prepare(`SELECT acara_id, generus_id FROM presensi WHERE acara_id IN (${tanda})`)
    .all(...acaraIds)) {
    hadir.add(kunciPresensi(row.acara_id, row.generus_id));
  }
  for (const row of db
    .prepare(`SELECT acara_id, generus_id FROM izin WHERE status = 'SAH' AND acara_id IN (${tanda})`)
    .all(...acaraIds)) {
    izinSah.add(kunciPresensi(row.acara_id, row.generus_id));
  }
  return { hadir, izinSah };
}

/**
 * Persentase kehadiran setiap generus pada satu tahun.
 * Hadir = presensi. Izin sah = tidak dihitung alpa. Persen = hadir / total acara.
 */
function rekapTahunan(user, tahun) {
  const db = getDb();
  const tahunPilih = String(tahun || new Date().getFullYear());
  const scopeUser = scopeGenerusWhere(user);
  const generus = db
    .prepare(
      `SELECT id, nama, desa, kelompok, kelas FROM generus
       WHERE aktif = 1 AND ${scopeUser.clause} ORDER BY nama ASC`
    )
    .all(...scopeUser.params);
  const acara = acaraTahun(user, tahunPilih);
  const catatan = muatCatatan(acara.map((a) => a.id));
  const peta = new Map(
    generus.map((g) => [
      g.id,
      { ...g, hadir: 0, izin: 0, alpa: 0, total: 0, persen: 0, acaraAlpa: [] },
    ])
  );
  for (const a of acara) {
    for (const g of generus) {
      if (!dalamLingkupAcara(a, g)) continue;
      const item = peta.get(g.id);
      item.total += 1;
      if (catatan.hadir.has(kunciPresensi(a.id, g.id))) item.hadir += 1;
      else if (catatan.izinSah.has(kunciPresensi(a.id, g.id))) item.izin += 1;
      else {
        item.alpa += 1;
        item.acaraAlpa.push({ id: a.id, nama: a.nama, tanggal: a.tanggal });
      }
    }
  }
  const rows = [...peta.values()].map((item) => ({
    ...item,
    persen: item.total ? Math.round((item.hadir / item.total) * 100) : 0,
  }));
  const jumlahAcara = acara.length;
  const totalHadir = rows.reduce((n, r) => n + r.hadir, 0);
  const totalSlot = rows.reduce((n, r) => n + r.total, 0);
  return {
    tahun: tahunPilih,
    tahunTersedia: tahunTersedia(user),
    jumlahAcara,
    rows,
    ringkasan: {
      generus: rows.length,
      totalHadir,
      persen: totalSlot ? Math.round((totalHadir / totalSlot) * 100) : 0,
      rataRata: rows.length ? Math.round(rows.reduce((n, r) => n + r.persen, 0) / rows.length) : 0,
      diBawah50: rows.filter((r) => r.persen < 50).length,
    },
    dibuatPada: new Date().toLocaleString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

/**
 * Generus yang tidak hadir 3 kali berturut-turut pada acara terakhir.
 * Izin sah tidak dihitung alpa.
 */
function tindakLanjut(user, batas = 3) {
  const db = getDb();
  const scopeUser = scopeGenerusWhere(user);
  const generus = db
    .prepare(`SELECT id, nama, desa, kelompok, kelas FROM generus WHERE aktif = 1 AND ${scopeUser.clause} ORDER BY nama ASC`)
    .all(...scopeUser.params);
  const terlihat = syaratAcaraTerlihat(user);
  const acara = db
    .prepare(
      `SELECT a.* FROM acara a WHERE a.tanggal <= ? AND ${terlihat.clause}
       ORDER BY a.tanggal ASC, a.id ASC`
    )
    .all(hariIniIso(), ...terlihat.params);
  const catatan = muatCatatan(acara.map((a) => a.id));
  const rows = [];
  for (const g of generus) {
    const ikut = acara.filter((a) => dalamLingkupAcara(a, g));
    if (ikut.length < batas) continue;
    const terakhir = ikut.slice(-batas);
    const alpaSemua = terakhir.every(
      (a) => !catatan.hadir.has(kunciPresensi(a.id, g.id)) && !catatan.izinSah.has(kunciPresensi(a.id, g.id))
    );
    if (!alpaSemua) continue;
    const tahunIni = String(new Date().getFullYear());
    const ikutTahun = ikut.filter((a) => a.tanggal.startsWith(tahunIni));
    const hadirTahun = ikutTahun.filter((a) => catatan.hadir.has(kunciPresensi(a.id, g.id))).length;
    const hadirSemua = ikut.filter((a) => catatan.hadir.has(kunciPresensi(a.id, g.id)));
    const terakhirHadir = hadirSemua.length ? hadirSemua[hadirSemua.length - 1].tanggal : null;
    rows.push({
      ...g,
      totalTahun: ikutTahun.length,
      hadirTahun,
      persenTahun: ikutTahun.length ? Math.round((hadirTahun / ikutTahun.length) * 100) : 0,
      terakhirHadir,
      acaraAlpa: terakhir.map((a) => ({ id: a.id, nama: a.nama, tanggal: a.tanggal })),
    });
  }
  rows.sort((a, b) => (a.terakhirHadir || '').localeCompare(b.terakhirHadir || '') || a.nama.localeCompare(b.nama, 'id'));
  return { batas, rows, jumlah: rows.length };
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
  rekapIzinCsv,
  ringkasanIzin,
  daftarIzin,
  acaraTerbukaUntuk,
  ajukanIzin,
  putusIzin,
  pengingatAcara,
  setJamMulai,
  normalJam,
  bisaLihatAcara,
  bisaKelolaAcara,
  labelLingkupAcara,
  rekapTahunan,
  tahunTersedia,
  tindakLanjut,
};
