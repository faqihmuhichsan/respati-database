/**
 * Rekap teks siap tempel di WhatsApp.
 * Dua jenis: kehadiran pengajian per generus + keseluruhan, dan daftar akun generus.
 * Isi mengikuti lingkup peran: daerah, desa, atau kelompok.
 */
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { scopeGenerusWhere, passwordAwalGenerus } = require('./authService');
const { rekapTahunan } = require('./presensiService');

function angka(n) {
  return Number(n || 0).toLocaleString('id-ID');
}

function labelLingkup(user) {
  if (!user) return '-';
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return `Desa ${user.desa || '-'}`;
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) return `Kelompok ${user.kelompok || '-'}, Desa ${user.desa || '-'}`;
  return 'Daerah (semua desa dan kelompok)';
}

function labelGrup(row) {
  const desa = row.desa || 'Tanpa desa';
  const kelompok = row.kelompok || 'Tanpa kelompok';
  return `Desa ${desa} · Kelompok ${kelompok}`;
}

/** Urutkan baris per desa, kelompok, lalu nama. */
function urutWilayah(rows) {
  return [...rows].sort(
    (a, b) =>
      String(a.desa || '').localeCompare(String(b.desa || ''), 'id') ||
      String(a.kelompok || '').localeCompare(String(b.kelompok || ''), 'id') ||
      String(a.nama || '').localeCompare(String(b.nama || ''), 'id')
  );
}

/** Pecah baris menjadi grup berurutan sesuai desa dan kelompok. */
function grupWilayah(rows) {
  const hasil = [];
  let kunci = null;
  for (const row of urutWilayah(rows)) {
    const label = labelGrup(row);
    if (label !== kunci) {
      kunci = label;
      hasil.push({ label, rows: [] });
    }
    hasil[hasil.length - 1].rows.push(row);
  }
  return hasil;
}

function hariIniTeks() {
  return new Date().toLocaleString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Rekap kehadiran pengajian untuk WhatsApp. */
function rekapKehadiranWa(user, tahun) {
  const data = rekapTahunan(user, tahun);
  const baris = [];
  baris.push('*REKAP KEHADIRAN PENGAJIAN*');
  baris.push('Database Respati — Daerah Purwokerto');
  baris.push(`Lingkup: ${labelLingkup(user)}`);
  baris.push(`Tahun: ${data.tahun} · ${data.jumlahAcara} acara`);
  baris.push('');
  baris.push('*KESELURUHAN*');
  baris.push(`Generus aktif: ${angka(data.ringkasan.generus)} orang`);
  baris.push(`Kehadiran tercatat: ${angka(data.ringkasan.totalHadir)}`);
  baris.push(`Kehadiran keseluruhan: ${data.ringkasan.persen}%`);
  baris.push(`Rata-rata per generus: ${data.ringkasan.rataRata}%`);
  baris.push(`Generus di bawah 50%: ${angka(data.ringkasan.diBawah50)}`);
  baris.push('');
  baris.push('*PER GENERUS (kehadiran terendah di atas)*');
  for (const grup of grupWilayah(data.rows)) {
    baris.push('');
    baris.push(`*${grup.label}*`);
    // Yang paling jarang hadir tampil lebih dulu supaya mudah ditindak.
    const isi = [...grup.rows].sort((a, b) => a.persen - b.persen || a.nama.localeCompare(b.nama, 'id'));
    for (const r of isi) {
      baris.push(
        r.total
          ? `- ${r.nama} (${r.id}): ${r.hadir}/${r.total} hadir (${r.persen}%)`
          : `- ${r.nama} (${r.id}): belum ada acara`
      );
    }
  }
  baris.push('');
  baris.push(`Dibuat ${data.dibuatPada} WIB.`);
  const teks = baris.join('\n');
  return {
    tahun: data.tahun,
    tahunTersedia: data.tahunTersedia,
    jumlahGenerus: data.rows.length,
    lingkup: labelLingkup(user),
    teks,
  };
}

/** Daftar akun generus untuk WhatsApp, hanya dalam lingkup peran. */
function daftarAkunWa(user, alamat) {
  const db = getDb();
  const scope = scopeGenerusWhere(user);
  const rows = db
    .prepare(
      `SELECT p.username, p.nama, p.password_bawaan, g.id AS generus_id, g.desa, g.kelompok, g.tanggal_lahir
       FROM pengguna p JOIN generus g ON g.id = p.generus_id
       WHERE p.peran = ? AND g.id IN (SELECT id FROM generus WHERE ${scope.clause})
       ORDER BY g.desa ASC, g.kelompok ASC, g.nama ASC`
    )
    .all(CONFIG.ROLES.GENERUS, ...scope.params);
  const totalAktif = db
    .prepare(`SELECT COUNT(*) AS c FROM generus WHERE aktif = 1 AND ${scope.clause}`)
    .get(...scope.params).c;
  const tanpaAkun = db
    .prepare(
      `SELECT COUNT(*) AS c FROM generus
       WHERE aktif = 1 AND ${scope.clause}
         AND id NOT IN (SELECT generus_id FROM pengguna WHERE COALESCE(generus_id, '') <> '')`
    )
    .get(...scope.params).c;

  const baris = [];
  baris.push('*DAFTAR AKUN GENERUS*');
  baris.push('Database Respati — Daerah Purwokerto');
  baris.push(`Lingkup: ${labelLingkup(user)}`);
  baris.push(`Jumlah akun: ${angka(rows.length)} dari ${angka(totalAktif)} generus aktif`);
  if (tanpaAkun) baris.push(`Belum punya akun: ${angka(tanpaAkun)} generus`);
  baris.push('');
  baris.push('*CARA MASUK*');
  baris.push(`1. Buka ${alamat}`);
  baris.push('2. Isi ID generus (contoh GNR-0001) dan sandi.');
  baris.push('3. Sandi awal = tanggal lahir, format DDMMYYYY.');
  baris.push('4. Ganti sandi lewat menu profil setelah masuk.');
  for (const grup of grupWilayah(rows)) {
    baris.push('');
    baris.push(`*${grup.label}*`);
    for (const r of grup.rows) {
      const id = r.username || r.generus_id;
      const sandi = Number(r.password_bawaan) === 1
        ? `sandi ${passwordAwalGenerus({ tanggal_lahir: r.tanggal_lahir })}`
        : Number(r.password_bawaan) === 0
          ? 'sandi sudah diganti'
          : 'sandi belum diperiksa';
      baris.push(`- ${id} · ${r.nama} · ${sandi}`);
    }
  }
  baris.push('');
  baris.push(`Dibuat ${hariIniTeks()} WIB.`);
  return { teks: baris.join('\n'), jumlahAkun: rows.length, totalAktif, tanpaAkun, lingkup: labelLingkup(user) };
}

/** Teks daftar hadir satu acara untuk WhatsApp, mengikuti lingkup pengguna. */
function teksAcaraWa(user, data) {
  const a = data.acara;
  const tanggal = a.tanggal
    ? new Date(`${a.tanggal}T00:00:00`).toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : '-';
  const baris = [];
  baris.push('*DAFTAR HADIR PENGAJIAN*');
  baris.push('Database Respati — Daerah Purwokerto');
  baris.push(`Acara: ${a.nama}`);
  baris.push(`Tanggal: ${tanggal}`);
  if (a.jam_mulai) baris.push(`Pukul: ${a.jam_mulai.replace(':', '.')} WIB`);
  if (a.lokasi) baris.push(`Lokasi: ${a.lokasi}`);
  baris.push(`Lingkup: ${labelLingkup(user)}`);
  baris.push('');
  // Orang dengan izin sah tidak dihitung lagi sebagai belum hadir.
  const idIzinSah = new Set(data.izin.filter((z) => z.status === 'SAH').map((z) => z.generus_id));
  const belum = data.belum.filter((b) => !idIzinSah.has(b.id));
  const total = data.hadir.length + idIzinSah.size + belum.length;
  const persen = total ? Math.round((data.hadir.length / total) * 100) : 0;
  baris.push('*RINGKASAN*');
  baris.push(`Hadir: ${angka(data.hadir.length)} orang`);
  baris.push(`Izin sah: ${angka(idIzinSah.size)} orang`);
  baris.push(`Izin menunggu: ${angka(data.izinMenunggu)} orang`);
  baris.push(`Belum hadir: ${angka(belum.length)} orang`);
  baris.push(`Kehadiran: ${persen}% (${angka(data.hadir.length)} dari ${angka(total)} generus)`);
  baris.push('');
  baris.push('*REKAP JENIS KELAMIN*');
  const perJk = ['Laki-Laki', 'Perempuan'].map((jk) => {
    const hadirJk = data.hadir.filter((h) => h.jenis_kelamin === jk).length;
    const izinJk = data.izin.filter((z) => z.status === 'SAH' && z.jenis_kelamin === jk).length;
    const belumJk = belum.filter((b) => b.jenis_kelamin === jk).length;
    return { label: jk === 'Laki-Laki' ? 'Laki-laki' : jk, hadir: hadirJk, izin: izinJk, belum: belumJk, total: hadirJk + izinJk + belumJk };
  });
  const totalJk = perJk.reduce(
    (t, r) => ({ hadir: t.hadir + r.hadir, izin: t.izin + r.izin, belum: t.belum + r.belum, total: t.total + r.total }),
    { hadir: 0, izin: 0, belum: 0, total: 0 }
  );
  const barisJk = (label, r) =>
    `- ${label}: hadir ${angka(r.hadir)} · izin sah ${angka(r.izin)} · belum ${angka(r.belum)} · total ${angka(r.total)}`;
  perJk.forEach((r) => baris.push(barisJk(r.label, r)));
  baris.push(barisJk('Total', totalJk));
  baris.push('');
  baris.push(`*YANG HADIR (${angka(data.hadir.length)})*`);
  if (!data.hadir.length) {
    baris.push('- Belum ada yang hadir.');
  } else {
    data.hadir.forEach((h, i) => {
      const wilayah = [h.desa ? `Desa ${h.desa}` : '', h.kelompok ? `Kelompok ${h.kelompok}` : '']
        .filter(Boolean)
        .join(' · ');
      baris.push(`${i + 1}. ${h.nama} (${h.id})${wilayah ? ` · ${wilayah}` : ''}`);
    });
  }
  baris.push('');
  baris.push(`*IZIN (${angka(data.izin.length)})*`);
  if (!data.izin.length) {
    baris.push('- Tidak ada izin.');
  } else {
    const statusIzin = { SAH: 'izin sah', MENUNGGU: 'menunggu', TOLAK: 'ditolak' };
    for (const grup of grupWilayah(data.izin)) {
      baris.push(`*${grup.label}*`);
      for (const z of grup.rows) {
        const status = statusIzin[z.status] || String(z.status || '').toLowerCase();
        baris.push(`- ${z.nama} (${z.generus_id}): ${status}${z.alasan ? ` · ${z.alasan}` : ''}`);
      }
    }
  }
  baris.push('');
  baris.push(`*BELUM HADIR (${angka(belum.length)})*`);
  if (!belum.length) {
    baris.push('- Semua sudah hadir atau berizin.');
  } else {
    for (const grup of grupWilayah(belum)) {
      baris.push(`*${grup.label}*`);
      for (const b of grup.rows) {
        baris.push(`- ${b.nama} (${b.id})`);
      }
    }
  }
  baris.push('');
  baris.push(`Dibuat ${hariIniTeks()} WIB.`);
  return baris.join('\n');
}

module.exports = { rekapKehadiranWa, daftarAkunWa, teksAcaraWa, labelLingkup };
