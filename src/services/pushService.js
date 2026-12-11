/**
 * Push notifikasi HP lewat Web Push (VAPID).
 * Generus berlangganan sekali dari Presensi Saya. Server mengirim
 * pengingat H-3, H-1, 1 jam sebelum, dan 15 menit sebelum acara.
 */
const webpush = require('web-push');
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { nowIso } = require('../utils/helpers');

function pushAktif() {
  return Boolean(CONFIG.VAPID_PUBLIC_KEY && CONFIG.VAPID_PRIVATE_KEY);
}

if (pushAktif()) {
  webpush.setVapidDetails(CONFIG.VAPID_SUBJECT, CONFIG.VAPID_PUBLIC_KEY, CONFIG.VAPID_PRIVATE_KEY);
}

function simpanLangganan(generusId, subscription) {
  const db = getDb();
  const endpoint = String((subscription && subscription.endpoint) || '').trim();
  const keys = (subscription && subscription.keys) || {};
  if (!endpoint || !keys.p256dh || !keys.auth) {
    throw new Error('Langganan push tidak lengkap.');
  }
  db.prepare(
    `INSERT INTO push_langganan (endpoint, generus_id, p256dh, auth, dibuat_pada, terakhir_dipakai)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET generus_id = excluded.generus_id,
       p256dh = excluded.p256dh, auth = excluded.auth, terakhir_dipakai = excluded.terakhir_dipakai`
  ).run(endpoint, generusId, String(keys.p256dh), String(keys.auth), nowIso(), nowIso());
  return { endpoint };
}

function hapusLangganan(generusId, endpoint) {
  const db = getDb();
  db.prepare('DELETE FROM push_langganan WHERE generus_id = ? AND endpoint = ?').run(generusId, String(endpoint || ''));
}

function hapusLanggananMati(endpoint) {
  const db = getDb();
  db.prepare('DELETE FROM push_langganan WHERE endpoint = ?').run(endpoint);
}

/** Kirim satu notifikasi ke semua langganan generus. Langganan mati dihapus. */
async function kirimKeGenerus(generusId, payload) {
  if (!pushAktif()) return { terkirim: 0, mati: 0 };
  const db = getDb();
  const rows = db
    .prepare('SELECT endpoint, p256dh, auth FROM push_langganan WHERE generus_id = ?')
    .all(generusId);
  let terkirim = 0;
  let mati = 0;
  for (const row of rows) {
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60 * 12, urgency: 'high' }
      );
      db.prepare('UPDATE push_langganan SET terakhir_dipakai = ? WHERE endpoint = ?').run(nowIso(), row.endpoint);
      terkirim += 1;
    } catch (err) {
      const status = err && err.statusCode ? Number(err.statusCode) : 0;
      if (status === 404 || status === 410) {
        hapusLanggananMati(row.endpoint);
        mati += 1;
        console.log('Push langganan dihapus (mati):', generusId, status);
      } else if (status === 403) {
        // Kunci VAPID tidak cocok dengan langganan lama. Hapus agar perangkat bisa daftar ulang.
        hapusLanggananMati(row.endpoint);
        mati += 1;
        console.warn('Push langganan dihapus (VAPID tidak cocok, 403):', generusId, String(row.endpoint || '').slice(0, 60));
      } else {
        console.error('Push gagal untuk', generusId, status || '-', err && err.message ? err.message : err);
      }
    }
  }
  return { terkirim, mati };
}

/**
 * Tentukan jenis pengingat yang jatuh tempo sekarang untuk satu acara.
 * Kembalikan null bila belum/sudah lewat jendela pengiriman.
 */
function jenisPengingat(acara, now) {
  // Acara sedang berlangsung (jam mulai lewat <=2 jam) dan masih aktif: ingatkan yang belum presensi.
  if (acara.jam_mulai && /^\d{2}:\d{2}$/.test(acara.jam_mulai)) {
    const mulai = new Date(`${acara.tanggal}T${acara.jam_mulai}:00`);
    if (!Number.isNaN(mulai.getTime())) {
      const lewatMenit = Math.round((now.getTime() - mulai.getTime()) / 60000);
      if (lewatMenit >= 0 && lewatMenit <= 120) return { jenis: 'BELUM', menitLagi: -lewatMenit };
    }
  }
  const sisaHari = selisihHariIso(hariIso(now), acara.tanggal);
  let menitLagi = null;
  if (acara.jam_mulai && /^\d{2}:\d{2}$/.test(acara.jam_mulai)) {
    const mulai = new Date(`${acara.tanggal}T${acara.jam_mulai}:00`);
    if (!Number.isNaN(mulai.getTime())) {
      menitLagi = Math.round((mulai.getTime() - now.getTime()) / 60000);
    }
  }
  // Urutan prioritas: yang paling dekat dengan acara dikirim lebih dulu.
  if (menitLagi !== null && menitLagi > 0 && menitLagi <= 15) return { jenis: 'M15', menitLagi };
  if (menitLagi !== null && menitLagi > 0 && menitLagi <= 60 && menitLagi > 15) return { jenis: 'H60', menitLagi };
  if (sisaHari === 1) return { jenis: 'H1', menitLagi };
  if (sisaHari === 3) return { jenis: 'H3', menitLagi };
  return null;
}

function hariIso(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function selisihHariIso(dariIso, sampaiIso) {
  const a = new Date(`${dariIso}T00:00:00`);
  const b = new Date(`${sampaiIso}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

function teksPengingat(acara, jenis) {
  if (jenis === 'BELUM') {
    return {
      title: `Anda belum presensi: ${acara.nama}`,
      body: `Acara sedang berlangsung sejak pukul ${(acara.jam_mulai || '').replace(':', '.')} WIB. Segera pindai QR acara atau ajukan izin.`,
    };
  }
  if (jenis === 'M15') {
    return {
      title: `15 menit lagi: ${acara.nama}`,
      body: `Acara dimulai pukul ${(acara.jam_mulai || '').replace(':', '.')} WIB. Segera berangkat dan jangan lupa pindai QR presensi.`,
    };
  }
  if (jenis === 'H60') {
    return {
      title: `1 jam lagi: ${acara.nama}`,
      body: `Acara dimulai pukul ${(acara.jam_mulai || '').replace(':', '.')} WIB. Siapkan diri Anda.`,
    };
  }
  if (jenis === 'H1') {
    return {
      title: `Besok: ${acara.nama}`,
      body: acara.jam_mulai
        ? `Besok pukul ${(acara.jam_mulai || '').replace(':', '.')} WIB. Jangan sampai terlambat.`
        : 'Besok ada acara. Catat tanggalnya dan siapkan kehadiran Anda.',
    };
  }
  return {
    title: `3 hari lagi: ${acara.nama}`,
    body: acara.jam_mulai
      ? `Pukul ${(acara.jam_mulai || '').replace(':', '.')} WIB. Siapkan kehadiran Anda dari sekarang.`
      : 'Siapkan kehadiran Anda dari sekarang.',
  };
}

/** Satu putaran penjadwal: kirim pengingat yang jatuh tempo ke semua generus yang berlangganan. */
async function jalankanPengingat() {
  if (!pushAktif()) return { dikirim: 0, dilewati: 0 };
  const db = getDb();
  const now = new Date();
  const acaraList = db
    .prepare('SELECT * FROM acara WHERE aktif = 1 ORDER BY tanggal ASC, id ASC')
    .all();
  let dikirim = 0;
  let dilewati = 0;

  for (const acara of acaraList) {
    const cocok = jenisPengingat(acara, now);
    if (!cocok) continue;
    // Generus aktif yang belum hadir dan izinnya belum disahkan.
    const targets = db
      .prepare(
        `SELECT g.id AS generus_id
         FROM generus g
         WHERE g.aktif = 1
           AND g.id IN (SELECT generus_id FROM push_langganan)
           AND NOT EXISTS (SELECT 1 FROM presensi p WHERE p.acara_id = ? AND p.generus_id = g.id)
           AND NOT EXISTS (SELECT 1 FROM izin i WHERE i.acara_id = ? AND i.generus_id = g.id AND i.status = 'SAH')
           AND NOT EXISTS (SELECT 1 FROM push_terkirim t WHERE t.acara_id = ? AND t.generus_id = g.id AND t.jenis = ?)
         ORDER BY g.id ASC`
      )
      .all(acara.id, acara.id, acara.id, cocok.jenis);

    for (const target of targets) {
      const teks = teksPengingat(acara, cocok.jenis);
      try {
        db.prepare('INSERT INTO notifikasi (generus_id, jenis, judul, isi, tautan, waktu, dibaca) VALUES (?, ?, ?, ?, ?, ?, 0)')
          .run(target.generus_id, cocok.jenis === 'BELUM' ? 'tidak_hadir' : 'pengingat', teks.title, teks.body, '/presensi/saya', nowIso());
      } catch (err) {}
      const hasil = await kirimKeGenerus(target.generus_id, {
        title: teks.title,
        body: teks.body,
        tag: `acara-${acara.id}-${cocok.jenis}`,
        url: '/presensi/saya',
        acaraId: acara.id,
        jenis: cocok.jenis,
      });
      if (hasil.terkirim > 0) {
        db.prepare('INSERT OR IGNORE INTO push_terkirim (acara_id, generus_id, jenis, waktu_kirim) VALUES (?, ?, ?, ?)')
          .run(acara.id, target.generus_id, cocok.jenis, nowIso());
        dikirim += 1;
      } else {
        dilewati += 1;
      }
    }
  }

  // Bersihkan catatan lama untuk acara yang sudah lewat lebih dari 30 hari.
  try {
    const batas = new Date(Date.now() - 30 * 86400000).toISOString();
    db.prepare('DELETE FROM push_terkirim WHERE waktu_kirim < ?').run(batas);
  } catch (err) {
    // Abaikan: pembersihan bukan bagian penting pengiriman.
  }
  return { dikirim, dilewati };
}

let timer = null;

/** Mulai penjadwal tiap menit. Aman dipanggil sekali. */
function mulaiPenjadwal() {
  if (timer || !pushAktif()) return;
  const putaran = () => {
    jalankanPengingat().catch((err) => console.error('Penjadwal push gagal:', err && err.message ? err.message : err));
  };
  // Jalankan segera setelah server siap, lalu tiap menit.
  setTimeout(putaran, 15000);
  timer = setInterval(putaran, 60000);
  if (timer.unref) timer.unref();
}

module.exports = {
  pushAktif,
  simpanLangganan,
  hapusLangganan,
  kirimKeGenerus,
  jenisPengingat,
  teksPengingat,
  jalankanPengingat,
  mulaiPenjadwal,
};
