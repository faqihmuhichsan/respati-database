/**
 * Dashboard.gs — agregasi statistik untuk halaman dashboard.
 * Angka dihitung dari data yang boleh dilihat pengguna.
 */

/**
 * Statistik dashboard.
 * @return {Object} Total, per jenis kelamin, kelas, desa, kelompok, status,
 *   rentang usia, dan ulang tahun bulan ini.
 */
function ambilDashboard(token) {
  const pengguna = wajibMasuk_(token);
  const semua = bacaGenerus_().filter(function (baris) {
    return bolehLihatBaris_(pengguna, baris);
  });
  const aktif = semua.filter(function (baris) {
    return baris.aktif;
  });

  const bulanIni = new Date().getMonth();
  const ulangTahun = [];
  semua.forEach(function (baris) {
    if (!baris.tanggalLahir) return;
    const tanggal = parseTanggalLahir_(baris.tanggalLahir);
    if (!tanggal || tanggal.getMonth() !== bulanIni) return;
    ulangTahun.push({
      id: baris.id,
      nama: baris.nama,
      tanggal: baris.tanggalLahir,
      hari: tanggal.getDate(),
      usia: baris.usia === null ? null : baris.usia + 1
    });
  });
  ulangTahun.sort(function (a, b) {
    return a.hari - b.hari;
  });

  return {
    total: semua.length,
    aktif: aktif.length,
    nonaktif: semua.length - aktif.length,
    kemungkinanDuplikat: semua.filter(function (baris) {
      return baris.kemungkinanDuplikat;
    }).length,
    perJenisKelamin: hitungPer_(semua, 'jenisKelamin'),
    perKelas: hitungPer_(semua, 'kelas'),
    perDesa: hitungPer_(semua, 'desa'),
    perKelompok: hitungPer_(semua, 'kelompok').slice(0, 10),
    perStatus: hitungPer_(semua, 'status'),
    perRentangUsia: hitungRentangUsia_(semua),
    ulangTahunBulanIni: {
      jumlah: ulangTahun.length,
      daftar: ulangTahun.slice(0, 50)
    },
    lingkup: labelLingkup_(pengguna),
    diperbaruiPada: new Date().toISOString()
  };
}

/**
 * Hitung jumlah per nilai satu kolom, urut dari yang terbanyak.
 * @param {Array<Object>} daftar Data generus.
 * @param {string} kunci Nama kolom.
 * @return {Array<{label: string, jumlah: number}>} Hasil hitung.
 */
function hitungPer_(daftar, kunci) {
  const hitung = {};
  daftar.forEach(function (baris) {
    const label = normalisasiTeks_(baris[kunci]) || 'Belum diisi';
    hitung[label] = (hitung[label] || 0) + 1;
  });
  return Object.keys(hitung).map(function (label) {
    return { label: label, jumlah: hitung[label] };
  }).sort(function (a, b) {
    return b.jumlah - a.jumlah || a.label.localeCompare(b.label, 'id');
  });
}

/**
 * Kelompokkan usia ke rentang.
 * @param {Array<Object>} daftar Data generus.
 * @return {Array<{label: string, jumlah: number}>} Hasil hitung per rentang.
 */
function hitungRentangUsia_(daftar) {
  const rentang = [
    { label: 'Di bawah 15', jumlah: 0 },
    { label: '15 - 18', jumlah: 0 },
    { label: '19 - 25', jumlah: 0 },
    { label: '26 - 35', jumlah: 0 },
    { label: 'Di atas 35', jumlah: 0 },
    { label: 'Tidak diketahui', jumlah: 0 }
  ];

  daftar.forEach(function (baris) {
    const usia = baris.usia;
    if (usia === null || usia === undefined) {
      rentang[5].jumlah += 1;
    } else if (usia < 15) {
      rentang[0].jumlah += 1;
    } else if (usia < 19) {
      rentang[1].jumlah += 1;
    } else if (usia < 26) {
      rentang[2].jumlah += 1;
    } else if (usia < 36) {
      rentang[3].jumlah += 1;
    } else {
      rentang[4].jumlah += 1;
    }
  });
  return rentang;
}
