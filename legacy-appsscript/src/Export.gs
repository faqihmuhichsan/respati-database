/**
 * Export.gs — data untuk export CSV/XLSX dan cetak.
 * Semua fungsi memakai filter yang sama dengan daftar dan menghormati peran.
 */

/**
 * Ambil semua baris yang cocok dengan filter, tanpa batas halaman.
 * Dipakai untuk export dan cetak.
 * @param {Object=} permintaan {cari, desa, kelompok, kelas, status, jenisKelamin, aktif, urut, arah}.
 * @return {Object} {total, kolom, baris, judul}.
 */
function ambilDataExport(permintaan, token) {
  const pengguna = wajibMasuk_(token);
  const p = permintaan || {};

  const tersaring = bacaGenerus_().filter(function (baris) {
    return bolehLihatBaris_(pengguna, baris);
  }).filter(function (baris) {
    return cocokFilter_(baris, p, pengguna);
  });
  const urut = urutkanBaris_(tersaring, p.urut, p.arah);
  const sensitif = bolehSensitif_(pengguna);

  return {
    total: urut.length,
    kolom: kolomExport_(sensitif),
    baris: urut.map(function (baris) {
      return untukKlien_(pengguna, baris);
    }),
    judul: judulFilter_(p)
  };
}

/**
 * Daftar kolom export. Kolom sensitif hanya untuk peran yang berhak.
 * @param {boolean} sensitif True bila boleh melihat data sensitif.
 * @return {Array<{kunci: string, label: string}>} Daftar kolom.
 */
function kolomExport_(sensitif) {
  const kolom = [
    { kunci: 'id', label: 'ID' },
    { kunci: 'nama', label: 'Nama' }
  ];
  if (sensitif) kolom.push({ kunci: 'email', label: 'Email' });
  kolom.push({ kunci: 'tempatLahir', label: 'Tempat Lahir' });
  if (sensitif) kolom.push({ kunci: 'tanggalLahir', label: 'Tanggal Lahir' });
  kolom.push(
    { kunci: 'usia', label: 'Usia' },
    { kunci: 'jenisKelamin', label: 'Jenis Kelamin' },
    { kunci: 'status', label: 'Status' },
    { kunci: 'kelas', label: 'Kelas' },
    { kunci: 'desa', label: 'Desa' },
    { kunci: 'kelompok', label: 'Kelompok' }
  );
  if (sensitif) kolom.push({ kunci: 'noHP', label: 'No HP' });
  kolom.push(
    { kunci: 'aktif', label: 'Status Data' },
    { kunci: 'catatan', label: 'Catatan' },
    { kunci: 'kemungkinanDuplikat', label: 'Kemungkinan Duplikat' }
  );
  return kolom;
}

/**
 * Nilai satu sel untuk export.
 * @param {Object} baris Data generus.
 * @param {string} kunci Nama kolom.
 * @return {string|number} Nilai siap tulis.
 */
function nilaiExport_(baris, kunci) {
  if (kunci === 'aktif') return baris.aktif ? 'Aktif' : 'Nonaktif';
  if (kunci === 'kemungkinanDuplikat') return baris.kemungkinanDuplikat ? 'Ya' : 'Tidak';
  if (kunci === 'usia') {
    return baris.usia === null || baris.usia === undefined ? '' : baris.usia;
  }
  if (kunci === 'tanggalLahir') return baris.tanggalLahir || '';
  const nilai = baris[kunci];
  return nilai === null || nilai === undefined ? '' : String(nilai);
}

/**
 * Bungkus satu sel CSV bila perlu.
 * @param {*} nilai Nilai sel.
 * @return {string} Sel CSV.
 */
function selCsv_(nilai) {
  let teks = String(nilai === null || nilai === undefined ? '' : nilai);
  // Cegah Excel/LibreOffice membaca isi sel sebagai rumus.
  if (/^[=+\-@\t\r]/.test(teks)) teks = "'" + teks;
  if (/[",\r\n]/.test(teks)) {
    return '"' + teks.replace(/"/g, '""') + '"';
  }
  return teks;
}

/**
 * Keterangan filter untuk judul cetak dan nama berkas.
 * @param {Object} p Permintaan filter.
 * @return {string} Contoh: "Filter: Desa Barat, Kelas Pra Nikah".
 */
function judulFilter_(p) {
  const bagian = [];
  if (p.cari) bagian.push('cari "' + normalisasiTeks_(p.cari) + '"');
  if (p.desa) bagian.push('Desa ' + p.desa);
  if (p.kelompok) bagian.push('Kelompok ' + p.kelompok);
  if (p.kelas) bagian.push('Kelas ' + p.kelas);
  if (p.status) bagian.push('Status ' + p.status);
  if (p.jenisKelamin) bagian.push(p.jenisKelamin);
  if (p.aktif === true || p.aktif === 'true') bagian.push('hanya aktif');
  if (p.aktif === false || p.aktif === 'false') bagian.push('hanya nonaktif');
  return bagian.length ? 'Filter: ' + bagian.join(', ') : 'Semua data';
}

/**
 * Nama berkas export.
 * @param {string} ekstensi csv atau xlsx.
 * @return {string} Contoh: "Data Generus 2026-12-09.csv".
 */
function namaFileExport_(ekstensi) {
  return 'Data Generus ' + formatTanggalKunci_(new Date()) + '.' + ekstensi;
}

/**
 * Export data yang sedang difilter ke CSV.
 * @param {Object=} permintaan Filter yang sama dengan daftar.
 * @return {Object} {namaFile, mimeType, isiBase64}.
 */
function exportCsv(permintaan, token) {
  const data = ambilDataExport(permintaan, token);
  const baris = [data.kolom.map(function (k) { return k.label; })];
  data.baris.forEach(function (b) {
    baris.push(data.kolom.map(function (k) {
      return nilaiExport_(b, k.kunci);
    }));
  });

  const teks = baris.map(function (r) {
    return r.map(selCsv_).join(',');
  }).join('\r\n');

  // BOM supaya Excel membaca huruf beraksen dengan benar.
  const csv = '\ufeff' + teks;
  return {
    namaFile: namaFileExport_('csv'),
    mimeType: 'text/csv',
    isiBase64: Utilities.base64Encode(csv, Utilities.Charset.UTF_8)
  };
}

/**
 * Export data yang sedang difilter ke XLSX.
 * Cara: tulis ke spreadsheet sementara, unduh sebagai XLSX, lalu hapus.
 * @param {Object=} permintaan Filter yang sama dengan daftar.
 * @return {Object} {namaFile, mimeType, isiBase64}.
 */
function exportXlsx(permintaan, token) {
  const data = ambilDataExport(permintaan, token);
  const nilai = [data.kolom.map(function (k) { return k.label; })];
  data.baris.forEach(function (b) {
    nilai.push(data.kolom.map(function (k) {
      return nilaiExport_(b, k.kunci);
    }));
  });

  const ss = SpreadsheetApp.create('Export Generus ' + formatTanggalKunci_(new Date()));
  try {
    const sheet = ss.getActiveSheet();
    sheet.getRange(1, 1, nilai.length, data.kolom.length).setValues(nilai);
    sheet.getRange(1, 1, 1, data.kolom.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();

    const url = 'https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx';
    const respon = UrlFetchApp.fetch(url, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    });
    if (respon.getResponseCode() !== 200) {
      throw new Error('Gagal membuat file XLSX. Coba lagi sebentar.');
    }

    return {
      namaFile: namaFileExport_('xlsx'),
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      isiBase64: Utilities.base64Encode(respon.getBlob().getBytes())
    };
  } finally {
    try {
      DriveApp.getFileById(ss.getId()).setTrashed(true);
    } catch (err) {
      Logger.log('Gagal menghapus spreadsheet sementara: %s', err.message);
    }
  }
}
