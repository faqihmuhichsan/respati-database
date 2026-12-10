/**
 * Statistik dashboard dari data yang boleh dilihat pengguna.
 */
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { scopeGenerusWhere } = require('./authService');
const { mapRow } = require('./generusService');
const { tindakLanjut } = require('./presensiService');

function labelLingkup(user) {
  if (!user) return '';
  if (user.peran === CONFIG.ROLES.SUPER_ADMIN) return 'Semua data';
  if (user.peran === CONFIG.ROLES.VIEWER) return 'Semua data (lihat saja)';
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return `Desa ${user.desa}`;
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) return `Kelompok ${user.kelompok}, Desa ${user.desa}`;
  return '';
}

function hitungPer(rows, key) {
  const count = {};
  for (const row of rows) {
    const label = row[key] || 'Belum diisi';
    count[label] = (count[label] || 0) + 1;
  }
  return Object.keys(count)
    .map((label) => ({ label, jumlah: count[label] }))
    .sort((a, b) => b.jumlah - a.jumlah || a.label.localeCompare(b.label, 'id'));
}

function hitungRentangUsia(rows) {
  const ranges = [
    { label: 'Di bawah 15', jumlah: 0 },
    { label: '15 - 18', jumlah: 0 },
    { label: '19 - 25', jumlah: 0 },
    { label: '26 - 35', jumlah: 0 },
    { label: 'Di atas 35', jumlah: 0 },
    { label: 'Tidak diketahui', jumlah: 0 },
  ];
  for (const row of rows) {
    const age = row.usia;
    if (age === null || age === undefined) ranges[5].jumlah += 1;
    else if (age < 15) ranges[0].jumlah += 1;
    else if (age < 19) ranges[1].jumlah += 1;
    else if (age < 26) ranges[2].jumlah += 1;
    else if (age < 36) ranges[3].jumlah += 1;
    else ranges[4].jumlah += 1;
  }
  return ranges;
}

function getDashboard(user) {
  const db = getDb();
  const scope = scopeGenerusWhere(user);
  const rows = db
    .prepare(`SELECT * FROM generus WHERE ${scope.clause}`)
    .all(...scope.params)
    .map(mapRow);

  const active = rows.filter((row) => row.aktif);
  const month = new Date().getMonth();
  const birthdays = rows
    .filter((row) => row.tanggalLahir)
    .map((row) => {
      const date = new Date(`${row.tanggalLahir}T00:00:00`);
      if (Number.isNaN(date.getTime()) || date.getMonth() !== month) return null;
      return { id: row.id, nama: row.nama, tanggal: row.tanggalLahir, hari: date.getDate(), usia: row.usia === null ? null : row.usia + 1 };
    })
    .filter(Boolean)
    .sort((a, b) => a.hari - b.hari);

  const jumlah = rows.length;
  const kelasHitung = hitungPer(rows, 'kelas');
  const kelasMap = new Map(kelasHitung.map((item) => [item.label, item.jumlah]));
  const perKelasRinci = CONFIG.KELAS_ORDER.map((label) => ({ label, jumlah: kelasMap.get(label) || 0 }));
  for (const item of kelasHitung) {
    if (!CONFIG.KELAS_ORDER.includes(item.label)) perKelasRinci.push(item);
  }

  // Generus yang tidak hadir 3 kali berturut-turut, untuk tindak lanjut.
  const lanjut = tindakLanjut(user);
  const perDesa = {};
  for (const row of lanjut.rows) {
    const label = row.desa || 'Belum diisi';
    perDesa[label] = (perDesa[label] || 0) + 1;
  }

  return {
    total: jumlah,
    aktif: active.length,
    nonaktif: jumlah - active.length,
    kemungkinanDuplikat: rows.filter((row) => row.kemungkinanDuplikat).length,
    belumFoto: rows.filter((row) => !row.adaFoto).length,
    perJenisKelamin: hitungPer(rows, 'jenisKelamin'),
    perKelas: kelasHitung,
    perKelasRinci,
    perKeterampilan: hitungPer(rows, 'keterampilan').slice(0, 8),
    perDesa: hitungPer(rows, 'desa'),
    perKelompok: hitungPer(rows, 'kelompok').slice(0, 10),
    perStatus: hitungPer(rows, 'status'),
    perRentangUsia: hitungRentangUsia(rows),
    ulangTahunBulanIni: {
      jumlah: birthdays.length,
      daftar: birthdays.slice(0, 12),
      semua: birthdays,
    },
    tindakLanjut: {
      batas: lanjut.batas,
      jumlah: lanjut.jumlah,
      daftar: lanjut.rows.slice(0, 8),
      perDesa: Object.keys(perDesa)
        .map((label) => ({ label, jumlah: perDesa[label] }))
        .sort((a, b) => b.jumlah - a.jumlah || a.label.localeCompare(b.label, 'id')),
    },
    lingkup: labelLingkup(user),
    diperbaruiPada: new Date().toISOString(),
    // Jumlah dari seluruh data, bukan hanya baris halaman atau 12 orang saja.
    totalRinci: {
      total: jumlah,
      aktif: active.length,
      nonaktif: jumlah - active.length,
      kemungkinanDuplikat: rows.filter((row) => row.kemungkinanDuplikat).length,
      belumFoto: rows.filter((row) => !row.adaFoto).length,
      ulangTahun: jumlah,
      kelas: kelasHitung.reduce((n, item) => n + item.jumlah, 0),
      desa: hitungPer(rows, 'desa').reduce((n, item) => n + item.jumlah, 0),
      kelompok: hitungPer(rows, 'kelompok').reduce((n, item) => n + item.jumlah, 0),
      jenisKelamin: hitungPer(rows, 'jenisKelamin').reduce((n, item) => n + item.jumlah, 0),
      usia: hitungRentangUsia(rows).reduce((n, item) => n + item.jumlah, 0),
      status: hitungPer(rows, 'status').reduce((n, item) => n + item.jumlah, 0),
    },
  };
}

module.exports = { getDashboard, labelLingkup };
