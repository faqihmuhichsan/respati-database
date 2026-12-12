/**
 * Setup.gs — inisialisasi database (sheet, header, dropdown, proteksi)
 * dan import data awal dari jawaban Google Form 2025.
 */

/**
 * Menyiapkan seluruh database. Aman dijalankan berulang kali.
 * @return {{spreadsheetId: string, spreadsheetUrl: string}} Info spreadsheet.
 */
function setupDatabase() {
  const ss = dapatkanAtauBuatSpreadsheet_();
  pastikanSemuaSheet_(ss);
  pastikanKodePengguna_(ss);
  isiReferensi_(ss);
  isiPenggunaPertama_(ss);
  formatHeader_(ss);
  pasangValidasi_(ss);
  pasangProteksi_(ss);

  const hasil = { spreadsheetId: ss.getId(), spreadsheetUrl: ss.getUrl() };
  Logger.log('Setup selesai. Buka spreadsheet: %s', hasil.spreadsheetUrl);
  return hasil;
}

/**
 * Ambil spreadsheet dari Script Properties, atau buat baru bila belum ada.
 * @return {Spreadsheet} Spreadsheet database.
 */
function dapatkanAtauBuatSpreadsheet_() {
  const props = getProps_();
  const idLama = props.getProperty(CONFIG.PROP.SPREADSHEET_ID);
  if (idLama) {
    try {
      return SpreadsheetApp.openById(idLama);
    } catch (err) {
      Logger.log('ID spreadsheet lama tidak bisa dibuka (%s). Membuat spreadsheet baru.', err.message);
    }
  }
  const ss = SpreadsheetApp.create(CONFIG.APP_NAME);
  props.setProperty(CONFIG.PROP.SPREADSHEET_ID, ss.getId());
  Logger.log('Spreadsheet baru dibuat: %s', ss.getUrl());
  return ss;
}

/**
 * Daftar sheet beserta kolomnya.
 * @return {Array<{nama: string, kolom: Array<string>}>} Definisi sheet.
 */
function daftarSheet_() {
  return [
    { nama: CONFIG.SHEET.GENERUS, kolom: CONFIG.KOLOM.GENERUS },
    { nama: CONFIG.SHEET.PENGGUNA, kolom: CONFIG.KOLOM.PENGGUNA },
    { nama: CONFIG.SHEET.REFERENSI, kolom: CONFIG.KOLOM.REFERENSI },
    { nama: CONFIG.SHEET.LOG, kolom: CONFIG.KOLOM.LOG }
  ];
}

/**
 * Buat sheet dan header yang belum ada. Sheet berisi data tidak ditimpa.
 * @param {Spreadsheet} ss Spreadsheet database.
 */
function pastikanSemuaSheet_(ss) {
  daftarSheet_().forEach(function (definisi) {
    let sheet = ss.getSheetByName(definisi.nama);
    if (!sheet) sheet = ss.insertSheet(definisi.nama);

    const lebar = sheet.getLastColumn();
    const header = lebar
      ? sheet.getRange(1, 1, 1, lebar).getValues()[0].map(normalisasiTeks_)
      : [];
    const adaData = sheet.getLastRow() > 1;

    if (!adaData) {
      sheet.getRange(1, 1, 1, definisi.kolom.length).setValues([definisi.kolom.slice()]);
    } else if (!samaDenganKolom_(header, definisi.kolom)) {
      // Hanya boleh menambah kolom baru di kanan. Urutan lama tidak boleh berubah.
      const awalanCocok = header.length > 0 && header.length < definisi.kolom.length &&
        header.every(function (nama, i) {
          return nama === definisi.kolom[i];
        });
      if (!awalanCocok) {
        throw new Error('Sheet "' + definisi.nama + '" sudah berisi data tetapi header tidak sesuai. Periksa manual.');
      }
      const tambahan = definisi.kolom.slice(header.length);
      sheet.getRange(1, header.length + 1, 1, tambahan.length).setValues([tambahan]);
      Logger.log('Sheet %s: kolom baru ditambahkan: %s', definisi.nama, tambahan.join(', '));
    }
    sheet.setFrozenRows(1);
  });
  hapusSheetBawaan_(ss);
}

/**
 * Cek apakah header sheet sama persis dengan daftar kolom.
 * @param {Array<string>} header Header yang ada.
 * @param {Array<string>} kolom Kolom yang diharapkan.
 * @return {boolean} True bila sama.
 */
function samaDenganKolom_(header, kolom) {
  if (header.length !== kolom.length) return false;
  return kolom.every(function (nama, i) {
    return header[i] === nama;
  });
}

/**
 * Beri kode akses awal untuk SUPER_ADMIN lama yang belum punya kode.
 * Kode hanya dicetak di log eksekusi, tidak disimpan sebagai teks.
 * @param {Spreadsheet} ss Spreadsheet database.
 */
function pastikanKodePengguna_(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEET.PENGGUNA);
  if (!sheet || sheet.getLastRow() < 2) return;

  const idx = headerIndex_(CONFIG.KOLOM.PENGGUNA);
  const nilai = sheet.getRange(2, 1, sheet.getLastRow() - 1, CONFIG.KOLOM.PENGGUNA.length).getValues();
  const dibuat = [];

  nilai.forEach(function (baris, i) {
    const email = normalisasiEmail_(baris[idx.Email]);
    if (!email) return;

    // Baris lama tanpa versi sesi mendapat versi acak sekali.
    if (!normalisasiTeks_(baris[idx.SesiVersi])) {
      sheet.getRange(i + 2, idx.SesiVersi + 1).setValue(buatVersiSesi_());
    }

    const peran = normalisasiTeks_(baris[idx.Peran]).toUpperCase();
    if (normalisasiTeks_(baris[idx.KodeAkses])) return;
    if (peran !== CONFIG.PERAN.SUPER_ADMIN) return;

    const kode = buatKodeTersimpan_();
    sheet.getRange(i + 2, idx.KodeAkses + 1).setValue(kode.tersimpan);
    dibuat.push(email + ' -> ' + kode.kode);
  });

  if (dibuat.length) {
    Logger.log('KODE AKSES AWAL (simpan sekarang, hanya tampil di log ini):\n%s', dibuat.join('\n'));
  }
}

/**
 * Hapus sheet bawaan kosong "Sheet1" / "Lembar1".
 * @param {Spreadsheet} ss Spreadsheet database.
 */
function hapusSheetBawaan_(ss) {
  const namaBawaan = ['Sheet1', 'Lembar1', 'Sheet 1'];
  const semua = ss.getSheets();
  if (semua.length <= 1) return;
  semua.forEach(function (sheet) {
    if (namaBawaan.indexOf(sheet.getName()) >= 0 && sheet.getLastRow() <= 1) {
      ss.deleteSheet(sheet);
    }
  });
}

/**
 * Isi sheet referensi bila masih kosong.
 * @param {Spreadsheet} ss Spreadsheet database.
 */
function isiReferensi_(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEET.REFERENSI);
  if (sheet.getLastRow() > 1) return;

  const desa = ['Timur 1', 'Timur 2', 'Utara', 'Selatan 1', 'Selatan 2', 'Barat'];
  const kelompok = [
    ['Cilongok', 'Barat'], ['Kaliputih', 'Barat'], ['Pejogol', 'Barat'],
    ['Purwokerto Barat', 'Barat'], ['Tawakal', 'Barat'],
    ['Jaut 1', 'Timur 1'], ['Jaut 2', 'Timur 1'], ['Kaliabang', 'Timur 1'],
    ['Kalijaha', 'Timur 1'], ['Sebar', 'Timur 1'], ['Semur', 'Timur 1'],
    ['Sitinggil', 'Timur 1'],
    ['Kaliori', 'Timur 2'], ['Kedunggede', 'Timur 2'], ['Somagede', 'Timur 2'],
    ['Arca', 'Utara'], ['Ciberem', 'Utara'], ['Roudlotul Jannah', 'Utara'],
    ['Senopati', 'Utara'], ['Sumampir 1', 'Utara'],
    ['Al-Mubarak', 'Selatan 1'], ['Baitul Ikhsan', 'Selatan 1'],
    ['Baitul Muslim', 'Selatan 1'], ['Baiturrohman', 'Selatan 1'],
    ['Kebasen', 'Selatan 2'], ['Menganti', 'Selatan 2'], ['Notog', 'Selatan 2'],
    ['Rawalo 1', 'Selatan 2'], ['Rawalo 2', 'Selatan 2']
  ];
  const status = [
    '1 SMP', '2 SMP', '3 SMP', '1 SMA/SMK', '2 SMA/SMK', '3 SMA/SMK',
    'Kuliah', 'Bekerja', 'Lainnya'
  ];
  const kelas = ['Pra Remaja', 'Remaja', 'Pra Nikah'];
  const jenisKelamin = ['Laki-Laki', 'Perempuan'];

  const baris = [];
  desa.forEach(function (nilai, urutan) {
    baris.push([CONFIG.REFERENSI.DESA, nilai, '', urutan + 1, true]);
  });
  kelompok.forEach(function (pasangan, urutan) {
    baris.push([CONFIG.REFERENSI.KELOMPOK, pasangan[0], pasangan[1], urutan + 1, true]);
  });
  status.forEach(function (nilai, urutan) {
    baris.push([CONFIG.REFERENSI.STATUS, nilai, '', urutan + 1, true]);
  });
  kelas.forEach(function (nilai, urutan) {
    baris.push([CONFIG.REFERENSI.KELAS, nilai, '', urutan + 1, true]);
  });
  jenisKelamin.forEach(function (nilai, urutan) {
    baris.push([CONFIG.REFERENSI.JENIS_KELAMIN, nilai, '', urutan + 1, true]);
  });

  sheet.getRange(2, 1, baris.length, 5).setValues(baris);
  Logger.log('Referensi diisi: %s baris.', baris.length);
}

/**
 * Tambahkan pemilik aplikasi sebagai SUPER_ADMIN bila daftar pengguna kosong.
 * @param {Spreadsheet} ss Spreadsheet database.
 */
function isiPenggunaPertama_(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEET.PENGGUNA);
  if (sheet.getLastRow() > 1) return;

  const idx = headerIndex_(CONFIG.KOLOM.PENGGUNA);
  const baris = new Array(CONFIG.KOLOM.PENGGUNA.length).fill('');
  baris[idx.Email] = 'respatidatabase@gmail.com';
  baris[idx.Nama] = 'Super Admin';
  baris[idx.Peran] = CONFIG.PERAN.SUPER_ADMIN;
  baris[idx.Aktif] = true;

  const kode = buatKodeTersimpan_();
  baris[idx.KodeAkses] = kode.tersimpan;
  baris[idx.SesiVersi] = buatVersiSesi_();
  sheet.getRange(2, 1, 1, baris.length).setValues([baris]);

  Logger.log('Pengguna awal ditambahkan: respatidatabase@gmail.com');
  Logger.log('KODE AKSES AWAL: %s  (simpan sekarang; kode tidak bisa dilihat lagi)', kode.kode);
}

/**
 * Format header dan lebar kolom dasar.
 * @param {Spreadsheet} ss Spreadsheet database.
 */
function formatHeader_(ss) {
  daftarSheet_().forEach(function (definisi) {
    const sheet = ss.getSheetByName(definisi.nama);
    const header = sheet.getRange(1, 1, 1, definisi.kolom.length);
    header
      .setFontWeight('bold')
      .setBackground('#0f766e')
      .setFontColor('#ffffff')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 32);
    const lebar = definisi.kolom.map(function (nama) {
      if (nama === 'Detail' || nama === 'Catatan') return 260;
      if (nama === 'Nama' || nama === 'Email') return 200;
      return 120;
    });
    sheet.setColumnWidths(1, lebar.length, 120);
    lebar.forEach(function (nilai, urutan) {
      sheet.setColumnWidth(urutan + 1, nilai);
    });
  });

  const sheetGenerus = ss.getSheetByName(CONFIG.SHEET.GENERUS);
  const idx = headerIndex_(CONFIG.KOLOM.GENERUS);
  sheetGenerus.getRange(2, idx.TanggalLahir + 1, sheetGenerus.getMaxRows() - 1, 1)
    .setNumberFormat('yyyy-mm-dd');
}

/**
 * Pasang dropdown dari sheet referensi dan checkbox pada kolom Aktif.
 * @param {Spreadsheet} ss Spreadsheet database.
 */
function pasangValidasi_(ss) {
  const sheetGenerus = ss.getSheetByName(CONFIG.SHEET.GENERUS);
  const daftar = muatReferensi_(ss);
  const idx = headerIndex_(CONFIG.KOLOM.GENERUS);
  const jumlahBaris = Math.max(sheetGenerus.getMaxRows() - 1, 1);

  const petaKolom = {
    Desa: CONFIG.REFERENSI.DESA,
    Kelompok: CONFIG.REFERENSI.KELOMPOK,
    Status: CONFIG.REFERENSI.STATUS,
    Kelas: CONFIG.REFERENSI.KELAS,
    JenisKelamin: CONFIG.REFERENSI.JENIS_KELAMIN
  };

  Object.keys(petaKolom).forEach(function (namaKolom) {
    const nilai = daftar[petaKolom[namaKolom]] || [];
    if (!nilai.length) return;
    const aturan = SpreadsheetApp.newDataValidation()
      .requireValueInList(nilai, true)
      .setAllowInvalid(false)
      .build();
    sheetGenerus.getRange(2, idx[namaKolom] + 1, jumlahBaris, 1).setDataValidation(aturan);
  });

  const aturanAktif = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  sheetGenerus.getRange(2, idx.Aktif + 1, jumlahBaris, 1).setDataValidation(aturanAktif);
}

/**
 * Baca sheet referensi menjadi objek per jenis.
 * @param {Spreadsheet} ss Spreadsheet database.
 * @return {Object} Contoh: { DESA: ['Barat'], KELOMPOK: ['Cilongok'] }.
 */
function muatReferensi_(ss) {
  const sheet = ss.getSheetByName(CONFIG.SHEET.REFERENSI);
  const nilai = sheet.getDataRange().getValues();
  const hasil = {};
  for (let i = 1; i < nilai.length; i++) {
    const jenis = normalisasiTeks_(nilai[i][0]).toUpperCase();
    const isi = normalisasiTeks_(nilai[i][1]);
    const aktif = nilai[i][4] === '' ? true : nilai[i][4] === true || String(nilai[i][4]).toUpperCase() === 'TRUE';
    if (!jenis || !isi || !aktif) continue;
    if (!hasil[jenis]) hasil[jenis] = [];
    hasil[jenis].push(isi);
  }
  return hasil;
}

/**
 * Lindungi sheet data dan log dari edit manual.
 * @param {Spreadsheet} ss Spreadsheet database.
 */
function pasangProteksi_(ss) {
  [CONFIG.SHEET.GENERUS, CONFIG.SHEET.PENGGUNA, CONFIG.SHEET.LOG].forEach(function (nama) {
    const sheet = ss.getSheetByName(nama);
    if (sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).length > 0) return;
    const proteksi = sheet.protect()
      .setDescription('Data hanya diubah lewat aplikasi Database Generus');
    proteksi.removeEditors(proteksi.getEditors());
    if (proteksi.canDomainEdit()) proteksi.setDomainEdit(false);
  });
}

/* ------------------------------------------------------------------------ */
/* IMPORT DATA AWAL                                                          */
/* ------------------------------------------------------------------------ */

/**
 * Impor 413 jawaban Google Form 2025 ke sheet generus.
 * Data yang sudah ada tidak digandakan. Duplikat hanya ditandai, tidak dihapus.
 * @return {Object} Laporan hasil import.
 */
function importDataAwal() {
  setupDatabase();

  const kunci = LockService.getScriptLock();
  if (!kunci.tryLock(30000)) {
    throw new Error('Database sedang dipakai proses lain. Coba lagi sebentar.');
  }

  try {
    const sheet = getSheet_(CONFIG.SHEET.GENERUS);
    const dataLama = sheet.getDataRange().getValues();
    const idx = headerIndex_(CONFIG.KOLOM.GENERUS);

    const laporan = {
      totalBarisSumber: DATA_AWAL.length,
      berhasil: 0,
      dilewati: 0,
      kemungkinanDuplikat: 0,
      tanggalDiperbaiki: [],
      tanggalDicurigai: [],
      gagal: []
    };

    const emailLama = {};
    const namaTanggalLama = {};
    const namaLama = {};
    let nomorTerakhir = 0;

    for (let i = 1; i < dataLama.length; i++) {
      const baris = dataLama[i];
      if (!normalisasiTeks_(baris[idx.ID])) continue;
      const email = normalisasiEmail_(baris[idx.Email]);
      const namaKunci = normalisasiTeks_(baris[idx.Nama]).toLowerCase();
      const tanggal = parseTanggalLahir_(baris[idx.TanggalLahir]);
      if (email) emailLama[email] = true;
      if (namaKunci) namaLama[namaKunci] = true;
      if (namaKunci && tanggal) namaTanggalLama[namaKunci + '|' + formatTanggalKunci_(tanggal)] = true;
      nomorTerakhir = Math.max(nomorTerakhir, nomorIdTertinggi_([baris[idx.ID]]));
    }

    const baru = [];
    DATA_AWAL.forEach(function (mentah, posisi) {
      const nama = toTitleCase_(mentah[0]);
      const email = normalisasiEmail_(mentah[1]);
      const tempatLahir = toTitleCase_(mentah[2]);
      const tanggalMentah = mentah[3];
      const tanggal = parseTanggalLahir_(tanggalMentah);

      if (!nama) {
        laporan.gagal.push({ baris: posisi + 1, alasan: 'Nama kosong' });
        return;
      }
      if (!tanggal) {
        laporan.gagal.push({ baris: posisi + 1, alasan: 'Tanggal lahir tidak terbaca: ' + normalisasiTeks_(tanggalMentah) });
        return;
      }

      const kunciTanggal = formatTanggalKunci_(tanggal);
      const namaKunci = nama.toLowerCase();
      if (email && emailLama[email] && namaLama[namaKunci] && namaTanggalLama[namaKunci + '|' + kunciTanggal]) {
        laporan.dilewati += 1;
        return;
      }

      const catatan = [];
      if (normalisasiTeks_(tanggalMentah) !== kunciTanggal) {
        laporan.tanggalDiperbaiki.push(nama + ': ' + normalisasiTeks_(tanggalMentah) + ' -> ' + kunciTanggal);
        if (String(normalisasiTeks_(tanggalMentah)).match(/\/\d{1,4}$/)) {
          catatan.push('Tanggal lahir diperbaiki otomatis');
        }
      }
      const usia = hitungUsia_(tanggal);
      if (usia !== null && (usia < 10 || usia > 80)) {
        laporan.tanggalDicurigai.push(nama + ': ' + kunciTanggal + ' (usia ' + usia + ')');
        catatan.push('Tanggal lahir tidak wajar, mohon diperiksa');
      }

      baru.push({
        nama: nama,
        email: email,
        tempatLahir: tempatLahir,
        tanggal: tanggal,
        jenisKelamin: normalisasiTeks_(mentah[4]),
        status: normalisasiTeks_(mentah[5]),
        kelas: normalisasiTeks_(mentah[6]),
        desa: normalisasiTeks_(mentah[7]),
        kelompok: normalisasiTeks_(mentah[8]),
        fotoId: normalisasiTeks_(mentah[9]) || ekstrakFotoId_(mentah[9]),
        catatan: catatan
      });
    });

    const hitungEmail = {};
    const hitungNamaTanggal = {};
    const hitungNama = {};
    baru.forEach(function (item) {
      if (item.email) hitungEmail[item.email] = (hitungEmail[item.email] || 0) + 1;
      const kunciTanggal = item.nama.toLowerCase() + '|' + formatTanggalKunci_(item.tanggal);
      hitungNamaTanggal[kunciTanggal] = (hitungNamaTanggal[kunciTanggal] || 0) + 1;
      hitungNama[item.nama.toLowerCase()] = (hitungNama[item.nama.toLowerCase()] || 0) + 1;
    });

    const barisBaru = [];
    const sekarang = new Date();
    baru.forEach(function (item) {
      nomorTerakhir += 1;
      const kunciTanggal = item.nama.toLowerCase() + '|' + formatTanggalKunci_(item.tanggal);
      const alasanDobel = [];
      if (item.email && (hitungEmail[item.email] > 1 || emailLama[item.email])) {
        alasanDobel.push('email sama');
      }
      if (hitungNamaTanggal[kunciTanggal] > 1 || namaTanggalLama[kunciTanggal]) {
        alasanDobel.push('nama + tanggal lahir sama');
      }
      if (hitungNama[item.nama.toLowerCase()] > 1 || namaLama[item.nama.toLowerCase()]) {
        alasanDobel.push('nama sama');
      }
      const kemungkinanDuplikat = alasanDobel.length > 0;
      if (kemungkinanDuplikat) {
        laporan.kemungkinanDuplikat += 1;
        item.catatan.push('Kemungkinan duplikat: ' + alasanDobel.join(', '));
      }

      const barisBaruNilai = new Array(CONFIG.KOLOM.GENERUS.length).fill('');
      barisBaruNilai[idx.ID] = buatIdGenerus_(nomorTerakhir);
      barisBaruNilai[idx.Nama] = item.nama;
      barisBaruNilai[idx.Email] = item.email;
      barisBaruNilai[idx.TempatLahir] = item.tempatLahir;
      barisBaruNilai[idx.TanggalLahir] = item.tanggal;
      barisBaruNilai[idx.JenisKelamin] = item.jenisKelamin;
      barisBaruNilai[idx.Status] = item.status;
      barisBaruNilai[idx.Kelas] = item.kelas;
      barisBaruNilai[idx.Desa] = item.desa;
      barisBaruNilai[idx.Kelompok] = item.kelompok;
      barisBaruNilai[idx.FotoID] = item.fotoId;
      barisBaruNilai[idx.NoHP] = '';
      barisBaruNilai[idx.Aktif] = true;
      barisBaruNilai[idx.Catatan] = item.catatan.join('; ');
      barisBaruNilai[idx.KemungkinanDuplikat] = kemungkinanDuplikat;
      barisBaruNilai[idx.DibuatPada] = sekarang;
      barisBaruNilai[idx.DiubahPada] = '';
      barisBaruNilai[idx.DiubahOleh] = 'IMPORT';
      barisBaru.push(barisBaruNilai);
    });

    if (barisBaru.length) {
      sheet.getRange(sheet.getLastRow() + 1, 1, barisBaru.length, CONFIG.KOLOM.GENERUS.length)
        .setValues(barisBaru);
      sheet.getRange(sheet.getLastRow() - barisBaru.length + 1, idx.TanggalLahir + 1, barisBaru.length, 1)
        .setNumberFormat('yyyy-mm-dd');
    }

    laporan.berhasil = barisBaru.length;
    catatLog_('IMPORT', '', 'Impor data awal: ' + laporan.berhasil + ' baris masuk, ' +
      laporan.dilewati + ' dilewati, ' + laporan.kemungkinanDuplikat + ' ditandai duplikat.');

    Logger.log('LAPORAN IMPORT\n%s', JSON.stringify(laporan, null, 2));
    return laporan;
  } finally {
    kunci.releaseLock();
  }
}

/**
 * Kunci tanggal untuk deteksi duplikat.
 * @param {Date} tanggal Tanggal lahir.
 * @return {string} Contoh: 2003-01-04.
 */
function formatTanggalKunci_(tanggal) {
  const bulan = String(tanggal.getMonth() + 1).padStart(2, '0');
  const hari = String(tanggal.getDate()).padStart(2, '0');
  return tanggal.getFullYear() + '-' + bulan + '-' + hari;
}

/**
 * Data awal jawaban Google Form 2025.
 * Urutan tiap baris: [Nama, Email, TempatLahir, TanggalLahir, JenisKelamin,
 * Status, Kelas, Desa, Kelompok, FotoID].
 */
var DATA_AWAL = [
  ["ERZA IKHSANI", "ikhsanierza@gmail.com", "Banyumas", "2003-01-04", "Laki-Laki", "Kuliah", "Pra Nikah", "Barat", "Cilongok", "1eZAGXPyn-9xHF2qPRV3CjZexOJd3AktF"],
  ["HUDA MUHAMMAD KHOIRUDIN", "hudamuhammad087@gmail.com", "BANYUMAS", "2005-11-28", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Cilongok", "1Cl3ZC1f4LPhGZvaoxmMaUlrLIQ8sz4g8"],
  ["ALIVIA MALA ADISTIRA", "aliviamala14@gmail.com", "Banyumas", "2007-07-09", "Perempuan", "3 SMA/SMK", "Remaja", "Barat", "Cilongok", "1uSNr4V7BG1IR-3X4TJU_kaZo5GhLP1_A"],
  ["AMALIATUN NUR KHASANAH", "amalnur48@gmail.com", "Banyumas", "1999-08-05", "Perempuan", "Lainnya", "Pra Nikah", "Barat", "Cilongok", "12eaRCVWf3jH4BvxAeQDH4cPCvmL3LpcR"],
  ["ANDINI SABILA", "andinisabilaa@gmail.com", "Jakarta", "2022-07-29", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Cilongok", "1whvAITO0DPCT6bSlYrqBC3feFTDghvCt"],
  ["ANGGITA KIRANA", "anggitakiranaa109@gmail.com", "BANYUMAS", "2007-06-30", "Perempuan", "3 SMA/SMK", "Remaja", "Barat", "Cilongok", "1CZb3z8KNeJiWCMzSGuuRBxxzIWROiREj"],
  ["ERLIN PUTRI MULYANI", "erlinpm354@gmail.com", "BANYUMAS", "2006-07-18", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Cilongok", "1POWlnF676bJlCxfubVkmbptYxq4bPMlR"],
  ["KUSTIARA ALYA OKTAVIANI", "kustiaraalya25@gmail.com", "BANYUMAS", "1999-10-25", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Cilongok", "1Tom8efYdG4TvKDvlyM9AOjlnIQD8lSvY"],
  ["LAKSITA WIDIA PRATIWI", "lsita4457@gmail.com", "BANYUMAS", "2006-04-03", "Perempuan", "Kuliah", "Pra Nikah", "Barat", "Cilongok", "1vzUSUDEXYBENVKgyii7Umsi1kO4B8SiP"],
  ["YULIANDA TRI WARDANI", "yuliandatriwardani@gmail.com", "BANYUMAS", "2003-07-10", "Perempuan", "Kuliah", "Pra Nikah", "Barat", "Cilongok", "14w2awRJ5NwsNgbzPNiOaHDBXKCjCdgrs"],
  ["AGUNG PRIAMBODO", "agungpriambodo043@gmail.com", "Banyumas", "1999-04-22", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Kaliputih", "1qXwXyPuHH_16x_Vwx6y9MAqdFR53AcUN"],
  ["ALDY SABILLAH ROSYAD", "husniadabi37@gmail.com", "Banyumas", "2003-04-13", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Kaliputih", "1BxyZgCnGmwKyxlpodkWwt5k_7N529f3b"],
  ["ILHAM FADILAH MAKHFUD", "ilhamfadilahmakhfud13@gmail.com", "BANYUMAS", "2001-06-13", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Kaliputih", "1H3fvgAUYNMJ0KGCpGdTPw-yPZ8Rq5RJO"],
  ["LINTANG AKBAR ASYKURO", "lintangakbarasykurolintang@gmail.com", "BANYUMAS", "2003-07-27", "Laki-Laki", "Kuliah", "Pra Nikah", "Barat", "Kaliputih", "1ir30lqE51I_04x4g48OehBnOgoB5q8Yj"],
  ["RAYHAN IBNU ABZAR", "rayhanpurwojati@gmail.com", "banyumas", "2007-01-07", "Laki-Laki", "3 SMA/SMK", "Remaja", "Barat", "Kaliputih", "1uvm3xd18ncipWha7IO8IgPy3QgKRvW0Y"],
  ["SAHLAN SURYA MARDIANSYAH", "sahlansuryamardiansyahmardians@gmail.com", "Bekasi", "2010-05-28", "Laki-Laki", "2 SMP", "Pra Remaja", "Barat", "Kaliputih", "1h-1df99pM7qVM8npQRSCyCDdUiWx81Gr"],
  ["LUKY HERAWATI", "lukyherawati.sams@gmail.com", "Banyumas", "2003-08-21", "Perempuan", "Kuliah", "Pra Nikah", "Barat", "Kaliputih", "1VBRHKz3NP3dOVK1FTPUQe4ZjVv4EB540"],
  ["USNIA ASRI RAHMADANI", "asriusnia916@gmail.com", "Banyumas", "2005-10-10", "Perempuan", "Kuliah", "Pra Nikah", "Barat", "Kaliputih", "1kfwQtS7g4phA2OnEO52ileYi3CGDvXf8"],
  ["AISYAH NATASABILLA YASAROH", "natasyaaisyah159@gmail.com", "BANYUMAS", "2005-08-30", "Perempuan", "Bekerja", "Remaja", "Barat", "Pejogol", "1MNB7UZVrQYD_Jvrdwtz6QW5bB3Sw6_0P"],
  ["NAJWA AURELIA OKTAVIAN", "najwaaureliaoktavian@gmail.com", "BANYUMAS", "2008-10-11", "Perempuan", "2 SMA/SMK", "Remaja", "Barat", "Pejogol", "1d1veR_Wnc8fe2M9vuARGlS7HrcVrJ3es"],
  ["YOHANKT QURROTULL AINI", "yohanitqorotulaini@gmail.com", "BANYUMAS", "2010-05-12", "Perempuan", "3 SMP", "Pra Remaja", "Barat", "Pejogol", "1nFAQvlfWvVQt1Lq5DCxDFe9GWKxVms5S"],
  ["ACHMAD FACHRIZAL", "z10qn354@gmail.com", "Cilacap", "2002-03-16", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Purwokerto Barat", "1yRqpeWkAnFmfmCEkjrqC8BLBf4wj_Zzt"],
  ["BAGUS GUNAWAN", "bagusgunawan112233@gmail.com", "Banyumas", "2001-08-11", "Laki-Laki", "Lainnya", "Pra Nikah", "Barat", "Purwokerto Barat", "1xrdCWrQidgByUmIlutPxFV_zdc_Y3upu"],
  ["DESKA YUDHISTIRA", "deskaayudhistira@gmail.com", "BANYUMAS", "2004-12-20", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Purwokerto Barat", "1baQ7j0lqCEILXGe7LO3IJmakxYBItdLB"],
  ["FADILAH SAPUTRA", "fsaput009@gmail.com", "BANYUMAS", "2001-02-03", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Purwokerto Barat", "1TA5G-vjw56fxDmeCDU3O1n2Hcv29vmKE"],
  ["IHSAN DWI CAHYA", "dwicahyaihsann@gmail.com", "JAKARTA", "2004-05-16", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Purwokerto Barat", "1wSTdr9XpKsKd_-NVrbKfvrolT-7oTr_d"],
  ["LUKMAN PRASETYO", "Lukmanp545@gmail.com", "BANYUMAS", "2001-03-31", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Purwokerto Barat", "14Y645yE-5CrNSlt9Kak4IcK9siW1-HMb"],
  ["M.ALFAD YUDO ERNOWO", "alfadmuhamad07@gmail.com", "JAKARTA", "2007-10-10", "Laki-Laki", "2 SMA/SMK", "Remaja", "Barat", "Purwokerto Barat", "1ROwNKBywS7c5eCCOo_esmaUfEgyzwkmJ"],
  ["ROYAN ALFAJRI", "nuaing866@gmail.com", "bandung", "2001-03-23", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Purwokerto Barat", "1H9tXmE2ScWgdZB-SEpzBMguBGwDXzry8"],
  ["ADDIENA HAQQI", "addiena.haqqii99@gmail.com", "Tangerang", "2006-07-09", "Perempuan", "Kuliah", "Remaja", "Barat", "Purwokerto Barat", "14tz75JfvSH7iWGBJT0QNzvheW76fg3bh"],
  ["ASMARANI DWI NISA'UL KAYYISA", "asmaraniais22@gmail.com", "SORONG, PAPUA BARAT", "2007-07-22", "Perempuan", "1 SMA/SMK", "Remaja", "Barat", "Purwokerto Barat", "183ISuIRAONq9U_8oTSrfy2hzHCIND4H5"],
  ["AULIA ZIDNI ILMA", "auliazidni20@gmail.com", "BANYUMAS", "2008-07-19", "Perempuan", "2 SMA/SMK", "Pra Remaja", "Barat", "Purwokerto Barat", "1Gxjb1hNIhpMx3guLesaEiT2mo-SylfGy"],
  ["FANNY ARDIANTI PRAMITA", "fnny.462@gmail.com", "Cilegon", "2005-03-22", "Perempuan", "Kuliah", "Pra Nikah", "Barat", "Purwokerto Barat", "1Ii7YN4rdeSnNMol6qfcbd7h0OkSB7o9v"],
  ["KAYSA TSABITA", "kaysatsabitaa@gmail.com", "Tangerang", "2009-06-03", "Perempuan", "1 SMA/SMK", "Remaja", "Barat", "Purwokerto Barat", "1nOBTvlcusz8ZjkBbemAGmYBu3tu_vYOB"],
  ["NABILLAH PUTRI AZIZAH", "zizahna33@gmail.com", "Bekasi", "2008-03-18", "Perempuan", "2 SMA/SMK", "Remaja", "Barat", "Purwokerto Barat", "1SsRUWbArMwiDJE3LaknVrltDekMiwbDr"],
  ["TIA YULIANA SALSABILA", "tiayulianas.028@gmail.com", "Tangerang", "2000-01-28", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Purwokerto Barat", "13IWLjYDEYgqhP4qfPR5Zrr_49WRuIi3-"],
  ["BAGUS GUNADI", "bagusgunadi446@gmail.com", "BANYUMAS", "2001-08-11", "Laki-Laki", "Kuliah", "Pra Nikah", "Barat", "Purwokerto Barat", "18Sy9svYhnN1an8GBd0nkrPjbwHl4wmLV"],
  ["AKBAR UJUNG KEDUNGWULUH", "akbarujungk@gmail.com", "PURWOKERTO", "2000-03-06", "Laki-Laki", "Lainnya", "Pra Nikah", "Barat", "Tawakal", "1gRnNQ_L284I4lbmkB8sEiAww9q0wvDQP"],
  ["AZIZ PUTRA ULUNG", "azizputrau961@gmail.com", "KEDUNGWULUH, PURWOKERTO BARAT, BANYUMAS, JAWA TENGAH", "2007-04-20", "Laki-Laki", "3 SMA/SMK", "Remaja", "Barat", "Tawakal", "1kj_aGo2didM-Lys_HrjpCH89LKHeJDl4"],
  ["FAUZI ABDUL KHOIR", "fauzyabdulkhoir@gmail.com", "BERINGIN TUNGGAL JAYA (KALTENG)", "2000-08-17", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Tawakal", "16QcwvAxayjDmXDqdWCyny4nKrI6kX8S1"],
  ["UMAR ABDUL AZIZ", "kusuo53421@gmail.com", "BANYUMAS", "2004-06-12", "Laki-Laki", "Bekerja", "Pra Nikah", "Barat", "Tawakal", "1H5Ax2Ynxy0kbRdFHpGGjFd_XdUwt5fGW"],
  ["ASRI HARMONI GILAR", "asriharmonigilar@gmail.com", "Banyumas", "2006-11-08", "Perempuan", "Lainnya", "Remaja", "Barat", "Tawakal", "1cNaJoVJU1OREjZnGE27zo9albFlY-S58"],
  ["INTAN TRI WAHYUNI", "intanthewe@gmail.com", "Banyumas", "1998-05-16", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Tawakal", "14AyWG3EMECA-4FKW4f7qlfmtedwBAi54"],
  ["KHOTIJAH KHOIRUNISA", "khoirunnisakhotijah566@gmail.com", "Bringin Tunggaljaya", "1998-04-12", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Tawakal", "18HCuiig0qx_izSu-RNRK6tvKWxFdlOL8"],
  ["RISMA NURFIANI", "rismanurfiani6@gmail.com", "BANYUMAS", "2003-03-11", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Tawakal", "1Wez9e7SVTXfQ746FD2JRfkGxNsuKxwCU"],
  ["SHAFIRA DIENA AZKIA PUTRI", "shafiradiena98@gmail.com", "BANDUNG", "2001-02-20", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Tawakal", "16ldL11GTEZRynDkKG0IW2ONwv3wYKRct"],
  ["FAIRUZ IRSYAD FIRDAUS", "orangjawa874@gmail.com", "Banyumas", "2008-12-18", "Laki-Laki", "1 SMA/SMK", "Remaja", "Selatan 1", "Al-Mubarak", "1kfpNjNXNdOx_enqzuy-u3JAaIsYERcnc"],
  ["NAUFAL HAIDAR AZHAR", "naufaldaraz19@gmail.com", "Purwokerto, Banyumas", "2006-04-15", "Laki-Laki", "Kuliah", "Remaja", "Selatan 1", "Al-Mubarak", "1e1aqQ1grqOI2BCIN5KboiG6UD5FaHAKo"],
  ["STEVANUS VANESA RAVIRIANO", "raviazka23@gmail.com", "KARANGANYAR", "2005-07-26", "Laki-Laki", "Lainnya", "Pra Nikah", "Selatan 1", "Al-Mubarak", "1fGLN27XQRD2Jdq4EriCLalQBP9cAfgHw"],
  ["AFLAH ADDINA CHAMDANI", "aflahaddina74@gmail.com", "BANYUMAS", "2004-04-07", "Perempuan", "2 SMA/SMK", "Pra Nikah", "Selatan 1", "Al-Mubarak", "1iYQjZ_cXPMQifjMxJcC_mrwgpeEVxnoz"],
  ["AGHNIA AKBIL AULIYONA", "akbilaghnia@gmail.com", "Purbalingga", "2006-10-24", "Perempuan", "Kuliah", "Remaja", "Selatan 1", "Al-Mubarak", "1MkuZgo59UwRmFmuvLi9ph-oh-PcZt8tZ"],
  ["ANISA CALLYSTA", "anisanisa00757@gmail.com", "BANYUMAS", "2009-06-30", "Perempuan", "1 SMA/SMK", "Pra Remaja", "Selatan 1", "Al-Mubarak", "1TkJkKocg_lu7H2lL9dgx7fKoolPsLqyg"],
  ["VINNI ALVIANA KHASANAH", "vinnialviana09@gmail.com", "Cilacap", "2000-09-24", "Perempuan", "Bekerja", "Pra Nikah", "Selatan 1", "Al-Mubarak", "1OU4vTK9n9QG0zg16MGZ3QJAP-lhVyAv-"],
  ["MOHAMMAD FIFA BANU FIRDAUS", "banufirdaus11@gmail.com", "PURWOKERTO", "2002-06-11", "Laki-Laki", "Lainnya", "Remaja", "Selatan 1", "Baitul Ikhsan", "1a2pykKXeOaoYOPDwKUq2wFVXofuVhWFr"],
  ["MUHAMMAD AUNURROFIQ", "jerapah404@gmail.com", "PURWOKERTO BANYUMAS", "2007-08-18", "Laki-Laki", "1 SMA/SMK", "Remaja", "Selatan 1", "Baitul Ikhsan", "1YVPGOsu0godh9oiB2IXsYjlqINKvTf6v"],
  ["MUHAMMAD RAFFEL FERNANDA", "raffelfernanda29@gmail.com", "PURWOKERTO", "2004-01-29", "Laki-Laki", "Kuliah", "Remaja", "Selatan 1", "Baitul Ikhsan", "1UIujPkObMyUTI1Q8ZvFx14yxiwsteZRp"],
  ["MUHAMMAD SHIDQON ABDILLAH", "adiruziking@gmail.com", "PURWOKERTO BANYUMAS", "2003-01-02", "Laki-Laki", "2 SMA/SMK", "Remaja", "Selatan 1", "Baitul Ikhsan", "1GyzLYl7jor19_5g-R9nj28E_xa5YoQyd"],
  ["MUHAMMAD WILDAN NURFAIZI", "muhammad.wildannf@gmail.com", "PURWOKERTO", "2000-04-24", "Laki-Laki", "Kuliah", "Remaja", "Selatan 1", "Baitul Ikhsan", "1oVy4loij0dsR3l7bDM9xbvC4kQcIQhx9"],
  ["MUHAMMAD YUDHISTIRA ATSALITS", "yudhistiraatsalits21@gmail.com", "BANYUMAS", "2001-12-21", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baitul Ikhsan", "1nkfGoCTcEs3-UVAolMDlzVpPxprp2VcW"],
  ["YASIR LANA SABILAN", "yasirlanasabilan354@gmail.com", "PURWOKERTO BANYUMAS", "2009-03-29", "Laki-Laki", "1 SMA/SMK", "Remaja", "Selatan 1", "Baitul Ikhsan", "1qrFKT5-bFwl_2g4-oRdA09AQE33waipo"],
  ["AJUNDA LUTHFIADINA", "ajundaluthfia@yahoo.com", "PURWOKERTO", "1999-10-24", "Perempuan", "Bekerja", "Pra Nikah", "Selatan 1", "Baitul Ikhsan", "1g4rJmRlqmkWMONLZi_i5XdkPizwpXZi7"],
  ["ANINTYA ENDAH NURFIANTI", "anintyanurfianti160@gmail.com", "JAKARTA", "1996-07-10", "Perempuan", "Kuliah", "Pra Nikah", "Selatan 1", "Baitul Ikhsan", "1lau_6US1lFrPGe3KBXZLrvN6R4KfmOI3"],
  ["DAYINTA AHSANIA DEWI", "dewidayintaahsania@gmail.com", "BANYUMAS PURWOKERTO", "2007-05-11", "Perempuan", "2 SMA/SMK", "Remaja", "Selatan 1", "Baitul Ikhsan", "1OkKH2LP3ap7kt37GwyQL5VNaTn-2_-3x"],
  ["EKA AUFADIENA PUTRI", "aufadiena160200@gmail.com", "PURWOKERTO", "2000-02-16", "Perempuan", "Kuliah", "Pra Nikah", "Selatan 1", "Baitul Ikhsan", "1SI0AvLYz9-Rf0X9GjOtvp82Hrt1hMTm1"],
  ["GIANI", "giani189.yes@gmail.com", "PURWOKERTO, BANYUMAS", "2005-09-18", "Perempuan", "Kuliah", "Pra Nikah", "Selatan 1", "Baitul Ikhsan", "1mS3g6dPvjIedOn7PLCzUsIWOzLHMXGsY"],
  ["HANUM QURROTU AINI", "qurrotuhanum@gmail.com", "SUMENEP", "2008-07-10", "Perempuan", "1 SMA/SMK", "Remaja", "Selatan 1", "Baitul Ikhsan", "19MtDi9UZoyj2fi1lrRBBUUZ4v-R8K8gz"],
  ["SIVANA AULIA NUR KHASANAH", "sivanaaulianrkhsnh@gmail.com", "BANYUMAS", "2004-03-31", "Perempuan", "Lainnya", "Pra Nikah", "Selatan 1", "Baitul Ikhsan", "1P-QefDjsh3GcFl7UOLBgBo2_t9qKnRZ5"],
  ["AHSAN MAULANA ZION", "ahsanmaulanaz321@gmail.com", "BANYUMAS", "2011-12-24", "Laki-Laki", "1 SMP", "Pra Remaja", "Selatan 1", "Baitul Muslim", "1-rMRikc1T5poMLywjUvJBH3oBsxvJ93f"],
  ["AMMAR RAFI PRAMONO", "ammarrafipramono@gmail.com", "JEDDAH", "2011-12-09", "Laki-Laki", "1 SMP", "Pra Remaja", "Selatan 1", "Baitul Muslim", "1vjJ1sWXpZxfBSf2HztIyqOfZgmM0e68K"],
  ["ARRASYA FIRAZ ALFARISY", "firazalfarisy22@gmail.com", "CILACAP", "2007-07-22", "Laki-Laki", "3 SMA/SMK", "Remaja", "Selatan 1", "Baitul Muslim", "1EDPb_SqzpQ23PRJZW9MyNGFPtso-nNZe"],
  ["BINTANG NUR FAJRI", "bntngfajri@student.telkomuniversity.ac.id", "CIREBON", "2002-12-28", "Laki-Laki", "Kuliah", "Pra Nikah", "Selatan 1", "Baitul Muslim", "14SmyoDp6nacbbaqTCesCOMXlNes6Eius"],
  ["DINAR ROMANSA", "dinarromansa14@gmail.com", "BANYUMAS", "2010-05-14", "Laki-Laki", "2 SMP", "Pra Remaja", "Selatan 1", "Baitul Muslim", "1Fuso-roheo4fPVeuUAe8od0Bc0Csd42K"],
  ["FITHER MUHAMMADILKHAQ", "fithermuhammadilkhaq@gmail.com", "BATANG", "2005-11-03", "Laki-Laki", "Kuliah", "Remaja", "Selatan 1", "Baitul Muslim", "1myXo7hkkmJvADbAbpNCHZbSvqs2fvAK7"],
  ["INDRA KUMALA", "indrakumala755@gmail.com", "PURWOKERTO", "1999-08-17", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baitul Muslim", "1CGObw1A7wfMYvVBNBpptAIhEhJ_uD3uN"],
  ["KAFSYATHA HAYFA P.S", "budi.budi@spxexpress.com", "BANYUMAS", "2011-03-26", "Laki-Laki", "2 SMP", "Pra Remaja", "Selatan 1", "Baitul Muslim", "11m01kwQrQmxmOEUpNhHuvDA0lG3EOjEA"],
  ["MUHAMMAD IDRIS PRAMONO", "muhammadidrispramono@gmail.com", "JEDDAH,ARAB SAUDI", "2009-11-28", "Laki-Laki", "3 SMP", "Pra Remaja", "Selatan 1", "Baitul Muslim", "1qrsHkNb6ZUbvNH0rPLFPJIYTwMKpqdwy"],
  ["MUHAMMAD RAIHAN BILLY", "mraihanbilly@gmail.com", "CILACAP", "2007-01-23", "Laki-Laki", "3 SMA/SMK", "Remaja", "Selatan 1", "Baitul Muslim", "100cjALtOPGGoUNqkS53lwX8PvTVGXApW"],
  ["NUR RAHMAT DANDY", "nurrahmatdandy23@gmail.com", "BANYUMAS", "2001-03-23", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baitul Muslim", "18ejaoPdJP7vvWxChiknYlJPBIk-KklrP"],
  ["TALENTA PRIMA MULYA", "primamulya07@gmail.com", "PURWOKERTO", "2006-06-12", "Laki-Laki", "Kuliah", "Pra Nikah", "Selatan 1", "Baitul Muslim", "16wu-AJJ4xclOOGOLjbjHz9qgxhUsimY3"],
  ["ZIBRAN ARDANDIKA AP", "zibranardan13@gmail.com", "PRABUMULIH", "2008-01-06", "Laki-Laki", "3 SMA/SMK", "Remaja", "Selatan 1", "Baitul Muslim", "1V3Gs05ufFWAlv8i24ZwizV-nBRfaV6B7"],
  ["ZIVEN REFANSYAH PUTRA", "baitulmuslim354@gmail.com", "BANYUMAS", "2010-04-12", "Laki-Laki", "3 SMP", "Pra Remaja", "Selatan 1", "Baitul Muslim", "1bVvVunPW-vo6JKiepZEBddPgL0zyaueo"],
  ["ZULKARNAEN SENA ZAKKY", "zulkarnaenzakky1@gmail.com", "KEBUMEN", "2004-07-18", "Laki-Laki", "Kuliah", "Remaja", "Selatan 1", "Baitul Muslim", "12aGzSkl-RJSC9GFA-iii8R35J4n4i003"],
  ["ALVIRA LULU ADINI", "alviraadhini098@gmail.com", "BANYUMAS", "2002-06-28", "Perempuan", "Bekerja", "Pra Nikah", "Selatan 1", "Baitul Muslim", "1svrwdA8oxjxPd0sbQE6B7uTo6RuL1b0C"],
  ["ARDWITA CITRA FEBRIANA", "acitrafebriana@gmail.com", "PURWOKERTO", "1995-02-08", "Perempuan", "Lainnya", "Pra Nikah", "Selatan 1", "Baitul Muslim", "1i-KL5vkQ1rW3_693aJHrugxtbq4TSEHJ"],
  ["FARIDA MUTIA ZAHRA MUNAJAT", "faridamunajat@gmail.com", "PURWOKERTO", "2005-02-01", "Perempuan", "Kuliah", "Pra Nikah", "Selatan 1", "Baitul Muslim", "1qECLLo-aiLIEeFnvP-u2NzzMdXhKPxJx"],
  ["INDRIANA INKA WIJAYANTI", "inkawijayanti07@gmail.com", "MULYOSARI", "2004-10-13", "Perempuan", "Kuliah", "Remaja", "Selatan 1", "Baitul Muslim", "1QkyqlGvrHwWHbiwVuaLFwaNlBWa4_DWk"],
  ["LAILA VERONICA", "lailaveronica2002@gmail.com", "LAMPUNG", "2002-04-02", "Perempuan", "Kuliah", "Pra Nikah", "Selatan 1", "Baitul Muslim", "1ERkbEbzMCmjViuNbWZhdsXyStsXoH2ow"],
  ["MALIKA AZIZAH", "malika.azh07@gmail.com", "BANYUMAS", "2006-05-01", "Perempuan", "2 SMA/SMK", "Remaja", "Selatan 1", "Baitul Muslim", "1eHAk4k1riKgZZEgihXx4mQJvGiHbTDkt"],
  ["NURANI BUNGA LESTARI", "nuranibungalest@gmail.com", "BANYUMAS", "2000-03-18", "Perempuan", "Lainnya", "Pra Nikah", "Selatan 1", "Baitul Muslim", "14jEoNSAmrTkF9UmPWg6P9c7TdCXxYwrJ"],
  ["NURJAMILAH AGUSTIA ROHMAH", "nurjamilahagustya@gmail.com", "BANYUMAS", "1997-08-08", "Perempuan", "Bekerja", "Pra Nikah", "Selatan 1", "Baitul Muslim", "15IE4SAfOalfKMiYQ3HvGzCL1ztgY51_U"],
  ["PUTRI AROFATUL JANNAH", "putrijannah466@gmail.com", "PURWOKERTO,JAWA TENGAH", "2010-11-15", "Perempuan", "2 SMP", "Pra Remaja", "Selatan 1", "Baitul Muslim", "1pqXSrXePywEkjvGTbWlpESQPyYRNjfrg"],
  ["SRI INDAH FITRIYANI", "indahfitriyani1995@gmail.com", "BANYUMAS", "1996-02-26", "Perempuan", "Bekerja", "Pra Nikah", "Selatan 1", "Baitul Muslim", "1dP9X9LrVNI563J8tuL3wXzXtQTdOqQpo"],
  ["ZULFANI ROSYADA MUNAJAT", "zulfanirosyadam@gmail.com", "PURWOKERTO", "2003-06-10", "Perempuan", "Lainnya", "Pra Nikah", "Selatan 1", "Baitul Muslim", "17oEMN2UJXT3L7LjJ1Cz_h6nA2z-n73fu"],
  ["ADITIA SAPUTRA", "aditia.saputra1999@gamil.com", "PURWOKERTO", "1999-04-20", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baiturrohman", "1-pIFNXYJ4wu8lL28yj7OCSS3lSkrrQ_c"],
  ["ALFIAN UBAIDILLAH", "alfianubaidillah82@gmail.com", "Lumajang", "1998-03-03", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baiturrohman", "17eckLUAdIdxsoLRlm8UYs6XC9Tqkh9OT"],
  ["ARISTYO NUR RAFA SETIAWAN", "aristyosetiawan55@gmail.com", "BANYUMAS", "2009-09-26", "Laki-Laki", "3 SMP", "Pra Remaja", "Selatan 1", "Baiturrohman", "1icQDAEZDgsb7vWiKKiw2qJWNkZ7yZonC"],
  ["ARUFIAN ISFA PRATAMA", "arufianisfap@gmail.com", "Purbalingga", "2003-06-20", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baiturrohman", "1s0aiHLvnltUMbd8VUS12crCRfm-rB3am"],
  ["AULIA ARDHA DESTRIAN", "ardhades354@gmail.com", "BANYUMAS", "2005-12-01", "Laki-Laki", "Bekerja", "Remaja", "Selatan 1", "Baiturrohman", "1Z5wK5r-kwTgK5ukrEZfVYXXg40m0CFcK"],
  ["DIMAS YUNUS ALBISANA", "dimasyunus100@gmail.com", "Banyumas", "2005-09-14", "Laki-Laki", "Kuliah", "Pra Nikah", "Selatan 1", "Baiturrohman", "1ifEDs70vVtb9lHAgWtOv15sV-OpfSHxh"],
  ["FACHRUL MAUALANA", "fachrulmaulana212@gmail.com", "PURWOKERTO", "2008-05-31", "Laki-Laki", "2 SMA/SMK", "Remaja", "Selatan 1", "Baiturrohman", "1g9I4dNB4EmMm-JjBJTlPDRvlTKQInzxs"],
  ["FAIRUZ NADHIFA ADESTO FIRDAUS", "nadhiffirdaus7@gmail.com", "PURWOKERTO/BANYUMAS", "2009-08-02", "Laki-Laki", "3 SMP", "Pra Remaja", "Selatan 1", "Baiturrohman", "1Bslqac9st3GCnj37O0a0sfKN-EvFZQOA"],
  ["FAIZAL ANANDETO NAUFAL FIRDAUS", "naufal3544@gmail.com", "PURWOKERTO", "2007-08-30", "Laki-Laki", "2 SMA/SMK", "Remaja", "Selatan 1", "Baiturrohman", "17R4_n-xDB9BHXIb4J4JcgAqm_6Iq_sPC"],
  ["FAQIH MUHAMMAD ICHSAN", "faqihmuhammadichsan18@gmail.com", "PURWOKERTO, BANYUMAS", "2003-06-18", "Laki-Laki", "Kuliah", "Pra Nikah", "Selatan 1", "Baiturrohman", "1kOd7vZIdQ3oyHP0Ot_6rrz2bt8uj1cfv"],
  ["FELIX JOYUS IRZANDI", "felixjoyusirsandi@gmail.com", "Banyumas", "2004-01-21", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baiturrohman", "1E9Rfu0vlCeNTHNwbtcBuzaEWMuZeRWVc"],
  ["HUDA NUR ROHMAN", "hudanurrohmaan313@gmail.com", "BANYUMAS", "2003-02-27", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baiturrohman", "1xK7hv4vI86ESf-SIRqFbJRPDdhNFiUjZ"],
  ["IKHWANUL UMAN", "ikhwanulumam354@gmail.com", "BANYUMAS", "2001-09-21", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baiturrohman", "1IMv-E8fu2H4slJQa90VV5nH9bX961nTx"],
  ["MAULANA NUR I", "maulananuri26@gmail.com", "Purwokerto", "2001-09-27", "Laki-Laki", "Kuliah", "Pra Nikah", "Selatan 1", "Baiturrohman", "1gtM4LPtFCWdEejcihnRU24GeiAjALT3q"],
  ["REFASHA ISFA ARIFQI", "arifqirefasha@gmail.com", "PURWOKERTO SELATAN,TELUK", "2008-12-05", "Laki-Laki", "3 SMA/SMK", "Remaja", "Selatan 1", "Baiturrohman", "1RPWoEKy7k1CzV8M8aCuFx9m0RUScq5rI"],
  ["RUI ALMER", "martinguritno@gmail.com", "CILACAP", "2005-05-25", "Laki-Laki", "Kuliah", "Pra Nikah", "Selatan 1", "Baiturrohman", "14w9sAZ6ZpU0-dEbBY-wGUM9Ssafba3zi"],
  ["TRISTAN AKRAM WIBISONO", "maklaaakampret18@gmail.com", "Cilacap", "2009-09-27", "Laki-Laki", "3 SMP", "Pra Remaja", "Selatan 1", "Baiturrohman", "1uWIqqbmRl8Ja-p0Ss1f3d1vEgD0PyxV1"],
  ["UMAM FAHMI ABADA", "umamfahmiii@gmail.com", "BANYUMAS", "2008-12-21", "Laki-Laki", "1 SMA/SMK", "Remaja", "Selatan 1", "Baiturrohman", "14BXTVQ8aNyrBi8gC2xbk6F60-XL7WNsw"],
  ["VIRGIAN PRIA HAZMAN", "Vphazman21@gmail.com", "PURWOKERTO", "2003-09-20", "Laki-Laki", "Lainnya", "Pra Nikah", "Selatan 1", "Baiturrohman", "1PobY-NJw_TIKtFBiokrcofBQTh_9S92o"],
  ["WILDAN AL AHYAR", "wildan.alahyar21@gmail.com", "PURWOKERTO", "2001-02-21", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baiturrohman", "13sFrq1K70AbR7CCOLNotB4kWlkLeXs9l"],
  ["ANANDA AZKA AGUSTINA", "anandaazka2023@gmail.com", "PURWOKERTO, BANYUMAS", "2007-08-27", "Perempuan", "2 SMA/SMK", "Remaja", "Selatan 1", "Baiturrohman", "1Z2smCtwOo38P81EMbxl4iHQphuLVVVYA"],
  ["ARSYA NUR SYIFA MAULIDA", "arsyamaulida404@gmail.com", "BANYUMAS, PURWOKERTO", "2008-01-02", "Perempuan", "2 SMA/SMK", "Remaja", "Selatan 1", "Baiturrohman", "1C4kwQdwYRa3I886aF8nYDNR23xZOpDlW"],
  ["DINIATI KHOIRUNNISA", "diniatikhoirunnisa@gmail.com", "PURWOKERTO BANYUMAS", "2009-03-16", "Perempuan", "1 SMA/SMK", "Remaja", "Selatan 1", "Baiturrohman", "1ehVEjbeHpgayAacrTP1WnEoJ3ReQX1XW"],
  ["HANA SAYIDA", "hanasayida03@gmail.com", "BANYUMAS", "2003-11-25", "Perempuan", "Kuliah", "Pra Nikah", "Selatan 1", "Baiturrohman", "1UPD4vEou3Ggm303VUY4-FNbAuwjAkCNb"],
  ["MILANDRI DINNAJA KINASIH", "lan.dri.230836@gmail.com", "Cilacap", "2006-08-23", "Perempuan", "3 SMA/SMK", "Remaja", "Selatan 1", "Baiturrohman", "1WWMapNVFWyalMRbK8qOGsNbnxqohRrf9"],
  ["NONALISA KIREINA FIRDAUS", "nonalisakireina@gmail.com", "PURWOKERTO, BANYUMAS", "2006-04-18", "Perempuan", "Lainnya", "Pra Nikah", "Selatan 1", "Baiturrohman", "1yw9vMXNxTumOHSracUJpMZIj6w2PASkZ"],
  ["FAUZAN ANAS FIKHAYAT", "anaskebasen@gmail.com", "BANYUMAS, 07 DESEMBER 2007", "2007-12-07", "Laki-Laki", "2 SMA/SMK", "Remaja", "Selatan 2", "Kebasen", "1j4erLSICobRQgc84jKtMnGWN7mKUW5yT"],
  ["ERLINA RAHMAH", "erlinarahmah09@gmail.com", "Banyumas", "2009-02-09", "Perempuan", "1 SMA/SMK", "Remaja", "Selatan 2", "Kebasen", "1rhDohLwwZa1g9rNe9BSxdzu8d89IOdbA"],
  ["FARAH KURNIASIH", "farahkurniasih1@gmail.com", "Purworejo", "2007-06-16", "Perempuan", "3 SMA/SMK", "Remaja", "Selatan 2", "Kebasen", "1U0S5Dhn9Vl831ddjSmi5kCaVlpFCNlBu"],
  ["NAILA RIZKY APRILIA", "nailar.aprilia09@gmail.com", "Banyumas", "2025-04-25", "Perempuan", "1 SMA/SMK", "Remaja", "Selatan 2", "Kebasen", "1Tx_y_bfKRhwR0RaNJTInaFrppqL1qn-H"],
  ["AZRIL AKBAR FADILLA", "azrilakbarfadila7@gmail.com", "Banyumas", "2009-09-23", "Laki-Laki", "3 SMP", "Pra Remaja", "Selatan 2", "Menganti", "1FQqxrONCKOn5mw2Tm5yxzPMDG9Tm4BUR"],
  ["MIFTAHUL HUDA", "miftahulhuda1232008@gmail.com", "BANYUMAS", "2008-03-12", "Laki-Laki", "2 SMA/SMK", "Remaja", "Selatan 2", "Menganti", "1t-g9c03CcHXqFxAesAdETIBwJ6AR6BW1"],
  ["RIZKIA ZULFA", "rizkiazulfa267@gmail.com", "Banyumas", "2006-07-26", "Perempuan", "3 SMA/SMK", "Remaja", "Selatan 2", "Menganti", "1eOWH-zBui_9hJDAU9RNl3urptxZwyzdO"],
  ["SYOFIE BERLIANTI", "sofii.berliantii@gmail.com", "BANYUMAS", "2004-11-15", "Perempuan", "3 SMA/SMK", "Remaja", "Selatan 2", "Menganti", "1h_NCNfhL36NpcJtFXlrVOI3GVoi6q6-b"],
  ["ARJUN IBNU FAIZUN", "arjunfaizun4@gmail.com", "Notog BANYUMAS RT6 RW2", "2008-08-03", "Laki-Laki", "2 SMA/SMK", "Remaja", "Selatan 2", "Notog", "1CPFPqI_pjvep098-6_Q_Da6IwJRt8EG2"],
  ["DIFFA SYAIFUL MAJID", "diffasyaiful@gmail.com", "Banyumas", "2006-11-20", "Laki-Laki", "3 SMA/SMK", "Remaja", "Selatan 2", "Notog", "12lq-nvUIuqazUZRCaksFEt80AOnWEKek"],
  ["ARINI NURUL FADLILA", "fadlilaarininurul@gmail.com", "BANYUMAS", "1999-11-21", "Perempuan", "Bekerja", "Pra Nikah", "Selatan 2", "Notog", "11gOXVp5afCxrqSvJtcnFV69XsInHI1tZ"],
  ["ROYAN RADIANTIKA", "royantika223@gmail.com", "Banyumas", "2006-09-06", "Perempuan", "3 SMA/SMK", "Remaja", "Selatan 2", "Notog", "1wrWYv4BNlxkUxkBGBOVPINIUXaJrE7oC"],
  ["SETYA AUFA NUR AIDA", "setyaaufa354@gmail.com", "Banyumas", "2003-06-22", "Perempuan", "Kuliah", "Pra Nikah", "Selatan 2", "Notog", "1yDMVDG3bzyMbA38PnVKUZcX9n9VJQs-2"],
  ["TIFANI NABILA RACHMAN", "tifaninabila76@gmail.com", "BANYUMAS", "2005-12-20", "Perempuan", "Bekerja", "Remaja", "Selatan 2", "Notog", "1ghvaPSebQqAzeUuCU71mXBng1J9RYkQg"],
  ["VERINA SABILA RAHMAN", "verinasabilarahman@gmail.com", "Banyumas", "2008-02-20", "Perempuan", "2 SMA/SMK", "Remaja", "Selatan 2", "Notog", "1YZFB8zHdNqajOAqS7Whb75O2YFxMIV5_"],
  ["RIYAN KHOERUL IMAN", "riyankhoerul354@gmail.com", "Banyumas", "2001-07-20", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 2", "Rawalo 1", "1GGJBlUNXKr_c67rkVD4DQNDEI4LokNo3"],
  ["LAILY KHOTIMATUN KHASANAH", "khasanah00354@gmail.com", "Banyumas", "2006-05-24", "Perempuan", "Lainnya", "Pra Nikah", "Selatan 2", "Rawalo 1", "1Tg3azFY5Q1g66lwRdrFxC5YghWbu1I0l"],
  ["MAULIDYA NINDY SAPUTRI", "maulidyanindy888@gmail.com", "BANYUMAS", "2006-03-29", "Perempuan", "Lainnya", "Remaja", "Selatan 2", "Rawalo 1", "1kmKACgpExfI8AKsvMaFp3qqSJ88MUGJK"],
  ["MEGA PUTRI FEBIANI", "megaputrifebiani23@gmail.com", "Banyumas", "2009-02-25", "Perempuan", "1 SMA/SMK", "Remaja", "Selatan 2", "Rawalo 1", "1okE7sITF4IvdqS3laXR7Szli2VGMotdx"],
  ["SAEFI ERIKA WULANDARI", "saefiwulan31@gmail.com", "BANYUMAS", "2002-03-31", "Perempuan", "Bekerja", "Pra Nikah", "Selatan 2", "Rawalo 1", "1hQ8nYafnOyovSjT8Jr94307bHQ1cob05"],
  ["IKSAN YOGA AFRIANO PRATAMA", "iksanyoga466@gmail.com", "Banyumas", "2006-04-03", "Laki-Laki", "1 SMA/SMK", "Remaja", "Selatan 2", "Rawalo 2", "1HfstzQwNGEdithsxOmIWiJs-Xja9WbMV"],
  ["MAHESSA TEGAR RAJENDRA", "tegarmhssa012@gmail.com", "BANYUMAS", "2006-04-10", "Laki-Laki", "Kuliah", "Pra Nikah", "Selatan 2", "Rawalo 2", "1p1rWZH8zRxKJxrtu6KXTFLoezKkDusiN"],
  ["ALISA AULIA AGNI", "alisa0533@sma.belajar.id", "BANYUMAS", "2006-05-20", "Perempuan", "Bekerja", "Pra Nikah", "Selatan 2", "Rawalo 2", "1BhTfGXTG2tPs1aXrhd0fOC8fR8Ufvzbc"],
  ["AZKA RAMADHANI", "azka.ramadhani197@sma.belajar.id", "banyumas, 24 september 2008", "2008-09-24", "Perempuan", "2 SMA/SMK", "Remaja", "Selatan 2", "Rawalo 2", "1stNSRy86nXSDTWTv2uKwOJsxQldyesZB"],
  ["ALDIKA SETYAGAMA", "aldikasetyagamadjokamz@gmail.com", "Banyumas", "2005-09-08", "Laki-Laki", "Bekerja", "Remaja", "Timur 1", "Jaut 1", "1wS11Gx4bivL7t3TIjGm7uZFX8-Udm8bZ"],
  ["ALI DWI SAPUTRA", "alidwisaputra53@gmail.com", "Banyumas", "2008-02-24", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Jaut 1", "1mJCfhyWDYY0YKum7bT-CfgUbNM5kV62z"],
  ["ATTAR RIZQY RAMADHANI PURWANTO", "attarpekaja21@gmail.com", "Banyumas", "2010-08-21", "Laki-Laki", "2 SMP", "Remaja", "Timur 1", "Jaut 1", "1AJsbNpr8sdjgzM9dmESlNAMBZ0UBoiwF"],
  ["HAGI ABDI ROMADHONA", "abdihagii26@gmail.com", "Banyumas", "2001-11-26", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Jaut 1", "1YSHf786LDvnW0v8rGPL773thjrqd_G1P"],
  ["HERMAWAN TRI PAMUNGKAS", "hermawantripamungkas@gmail.com", "Banyumas", "2007-07-16", "Laki-Laki", "Kuliah", "Remaja", "Timur 1", "Jaut 1", "1LN9MZGxe4oWNFDk7L6AvUXTIPLw-a6OW"],
  ["IZHA FIRMANSYAH", "gufronfr87@gmail.com", "Banyumas", "2002-12-07", "Laki-Laki", "Kuliah", "Pra Nikah", "Timur 1", "Jaut 1", "1NJmqnOy643JBUlr1dnMGRp_yDflheFh6"],
  ["MUHAMMAD BAGUS SETIAWAN", "bagusdopelng@gmail.com", "Banyumas", "2006-05-16", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Jaut 1", "1Vxtfrv6LtwAwogeCHv1v2-RXnFJ-RJVL"],
  ["NAFARO AZIZI", "auragradarius@gmail.com", "Banyumas", "2011-09-23", "Laki-Laki", "1 SMP", "Pra Remaja", "Timur 1", "Jaut 1", "1zOkVlJpdq2--T984m1qFLYNiR6UmCn_O"],
  ["OKTAFADION WAHYU WENANZA", "oktafadionww@gmail.com", "Banyumas", "2001-10-23", "Laki-Laki", "Kuliah", "Pra Nikah", "Timur 1", "Jaut 1", "1NRUXkB6Ri0b3_n_-vO0qFMmDJ_bOb9Rg"],
  ["RADHITYA HYLMI QHISTI", "radithilmy05@gmail.com", "Banyumas", "2024-01-05", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 1", "Jaut 1", "16DGKD3HsQeuJU6Fs6Go4QdNJbaOlMsId"],
  ["RAIHAN FIRDAUS", "rhanfrdaus@gmail.com", "BANYUMAS", "2001-04-13", "Laki-Laki", "Kuliah", "Pra Nikah", "Timur 1", "Jaut 1", "1KOPoe6AG9cIqmHsxRp9iBKUnAHyNd2eI"],
  ["RIFAL SABILLA ROSAD", "rifaldjokam354@gmail.com", "Banyumas", "2001-01-26", "Laki-Laki", "Kuliah", "Pra Nikah", "Timur 1", "Jaut 1", "16Kf4j1cUobUnNGFmjqdDeNMBX7nw0284"],
  ["RIZKY WIBOWO", "rizkymodar@gmail.com", "Banyumas", "2008-11-23", "Laki-Laki", "1 SMA/SMK", "Pra Remaja", "Timur 1", "Jaut 1", "16-lJd5YwR3u80EK6YpMOhGgQAy8hhF6S"],
  ["RIZQI AGUNG DARMAWAN", "riskyagungdarmawan21@gmail.com", "Banyumas", "2006-07-21", "Laki-Laki", "Lainnya", "Remaja", "Timur 1", "Jaut 1", "1zFu1nsLqz153WQJVyxcfvgeWt2QZPhF3"],
  ["SABILLY ARSADY", "Sabillyarsady2@gmail.com", "BANYUMAS", "2008-01-14", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Jaut 1", "1vwNqcdvYDX5vgKMHWuyNDrDhmHWJRvH5"],
  ["YONIIQBAL", "yoniiqbal354@gmail.com", "Pekaja", "2007-05-04", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Jaut 1", "1SJMewSagRPAZ7d_6xNknu2MNkYL0E32z"],
  ["ZIDAN AL CHUSNA", "zidanalchusna31@gmail.com", "Banyumas", "2001-03-11", "Laki-Laki", "Lainnya", "Pra Nikah", "Timur 1", "Jaut 1", "14I20sOo2_CCF3v_o-GSlQw2Ui4wGKfl0"],
  ["ZIKRI ARRASYID", "zikriarrasyid86@gmail.com", "BANYUMAS", "2005-12-13", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 1", "Jaut 1", "1SRd_l7dXkNqPHhqJgxIImCERQiWBbLmd"],
  ["AFINA SALMA ADILA", "salmafina354@gmail.com", "banyumas", "2005-12-05", "Perempuan", "Kuliah", "Pra Nikah", "Timur 1", "Jaut 1", "1ucVphgkAefY3TA-508THrE83gO_lQdun"],
  ["ALINI TAMAWULAN SUWARTO", "alinitamawulan@gmail.com", "Banyumas", "2006-01-24", "Perempuan", "3 SMA/SMK", "Remaja", "Timur 1", "Jaut 1", "1K17ej9wW0i92ZekRViRodYjPELvSOEqV"],
  ["AMANDA CITRA DEWI", "amandacitradw@gmail.com", "Banyumas", "2000-05-11", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Jaut 1", "14YyBNPFIy8QDA2E3dVtwWuTjCXF9yIax"],
  ["AZZIRA CALLYSTA BASKORO", "adibaskoro8605@gmail.com", "Batang", "2012-03-05", "Perempuan", "1 SMP", "Pra Remaja", "Timur 1", "Jaut 1", "1n0hP0CcjqurO1jsV14gJbWUG3jC8HNW4"],
  ["JULIANTI PUTRI PRATAMA", "juliantipj1103@gmail.com", "Banyumas", "2006-07-11", "Perempuan", "Lainnya", "Pra Nikah", "Timur 1", "Jaut 1", "1ULFn8WPZ3fatWRkf3GoyoqOe2NzbMOa-"],
  ["KHUSNAH MUSDALIFAH", "khsnahmsdlfh@gmail.com", "BANYUMAS", "2003-02-28", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Jaut 1", "190Xc5M8SZCSc4sMC2AuylgErkXv8wpss"],
  ["NASHWA AUFAA AGHNA VALERIE", "nashwawaaufaa@gmail.com", "Banyumas, Kalibagor", "2012-06-29", "Perempuan", "1 SMP", "Pra Remaja", "Timur 1", "Jaut 1", "10_Ik0Y0dmPxyPXAwxFX2eFTJBJ3qQjQQ"],
  ["NIKEN FEBRIANA PUTRI", "nikenfebriana8@gmail.com", "Banyumas", "2004-02-14", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Jaut 1", "1EasTFez4SGQdTVAg9HBQnp7dkyxQHJDE"],
  ["NUCKE SALSABILLA", "nunina354@gmail.com", "Banyumas", "2001-12-03", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Jaut 1", "1S7BOA66415GF54XTnDTSshqBr3EoKayl"],
  ["NUR AZIZAH", "na9046632@gmail.com", "Banyumas", "2007-03-23", "Perempuan", "3 SMA/SMK", "Remaja", "Timur 1", "Jaut 1", "1uTvwEYhFxn8P8bfwZUCHobrzN93KrmtR"],
  ["SITI NUR DIAN KHASANAH", "sitinurdiank@gmail.com", "Cilacap", "2000-07-21", "Perempuan", "Kuliah", "Pra Nikah", "Timur 1", "Jaut 1", "1RYQU8q54QF1VAv7wefeAVtxwi1nlYSCE"],
  ["SONYA FARAH NUR AGUSTIN", "sonyafarah4@gmail.com", "PURWOKERTO, BANYUMAS", "2004-08-14", "Perempuan", "Kuliah", "Pra Nikah", "Timur 1", "Jaut 1", "1bFAt1i5PEO0nMYnDhtHrzMfB3zLGSwOd"],
  ["SYFA KAMILA", "syfakamila27@gmail.com", "Banyumas", "2008-07-27", "Perempuan", "1 SMA/SMK", "Pra Remaja", "Timur 1", "Jaut 1", "1xawNB7Sj5ww-BPEMulVzXdK-ytKrzCL5"],
  ["AQILA NUR FATTAN", "fisanafisa354@gmail.com", "BANYUMAS", "2011-04-24", "Laki-Laki", "2 SMP", "Pra Remaja", "Timur 1", "Jaut 2", "1TXas4GNX-blkAaMrIBq0CPrSTok6s2xT"],
  ["DAFFA ARGANI RAMADHAN", "argani050908@gmail.com", "banyumas", "2008-09-05", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 1", "Jaut 2", "1MdZYFKoZywvn68_fCbL_wabUU6WI4G8W"],
  ["NURUL KHOTIMAH", "khotimahnurul073@gmail.com", "Banyumas", "1998-10-06", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Jaut 2", "1ppGWsnSAzqCoTiX0azuJB_Ml72X9v3DJ"],
  ["RIZKY EKA NURJULIANI", "julianirizky187@gmail.com", "Banyumas", "2002-07-18", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Jaut 2", "1bW17YMe-lDWs7bglshaOGwraU-QgLH1g"],
  ["AMAR MARUF", "mamar6165@gmail.com", "BANYUMAS", "2003-12-14", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Kaliabang", "1I3L0DhyKYgkQlHas9DncL_kwOW1IChbB"],
  ["ARIF HISBULAH", "ariieffnakpws@gmail.com", "BANJARNEGARA", "2000-01-06", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Kaliabang", "1sl91I1q0XNAQns0lBA0vLqMsO52KGntU"],
  ["BINTANG PAMUNGKAS", "poyokaliabang@gmail.com", "Banyumas", "2012-01-06", "Laki-Laki", "1 SMP", "Pra Remaja", "Timur 1", "Kaliabang", "10d41R0I8LLXJCQfVSAALgIHJjaFnnWGR"],
  ["FATKHUL NUR ROKHIM", "fatkhulnurrokhim54@gmail.com", "BANYUMAS", "2006-05-20", "Laki-Laki", "Lainnya", "Remaja", "Timur 1", "Kaliabang", "1xUwRiAMDO0LHtuBBUr8Y3klA2nmYf4Kv"],
  ["FAUZAN ABDULLOH", "turijan454@gmail.com", "PURWOKERTO KALIBAGOR PEKAJA", "2011-03-13", "Laki-Laki", "2 SMP", "Pra Remaja", "Timur 1", "Kaliabang", "1e3QIjQIK_JwV0w5gKx_fMp78Cs-SrmRf"],
  ["GAYAT SURYANTO", "gayatauryanto@gmail.com", "KALIKIDANG,SOKARAJA,BANYUMAS", "2000-04-16", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Kaliabang", "1FXRT-87Mv9r4ms9ljy2NVBbq2eEuJNl1"],
  ["HAFID BAGUS KURNIAWAN", "hafidbaguskurniawan3@gmail.com", "Banyumas", "2002-05-03", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Kaliabang", "1wQ41siHA6x6IrNvEu_t8hONlu9trDHj7"],
  ["IHKSAN FAOZAN ANWAR", "iksanmas8@gmail.com", "BANYUMAS", "2006-08-30", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Kaliabang", "1c-VgZuNcWjvROWRpqffhd0IEg8zqG3IH"],
  ["ISNAN RIJAL MAULANAA", "isnanaja64@gmail.com", "banyumas", "2005-11-29", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 1", "Kaliabang", "1JuveZxak4NqvlX2o-GEjV8BivlUYG9Pk"],
  ["MAULANA R. BAGUS PERMADI", "permadi13bagus@gmail.com", "Banjarnegara", "2004-08-13", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Kaliabang", "1U7zxpmM0yNk9fO4gIAX6KVZyJerjF0Sy"],
  ["MIFTAHUL HUDA", "es9772418@gmail.com", "-", "2007-07-29", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 1", "Kaliabang", "1MAPuqe2Ue253D_2SPc9KuyO_iviDYx7k"],
  ["MUHAMMAD FIRDAUS", "firdaus@gamil.com", "Banjarnegara", "2006-06-04", "Laki-Laki", "Lainnya", "Remaja", "Timur 1", "Kaliabang", "10kylex3jlCOjpgQgpPAaWzOZt4uy7hYd"],
  ["RIYAN ADI SAPUTRA", "doorblack098@gmail.com", "JAKARTA", "2004-10-03", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 1", "Kaliabang", "1aSfLmTWcIUk-kt9bxDFpjyUs6u_nuIus"],
  ["RIZQI FIRDAUS ABDUL BADRI", "firdausrizqi67@gmail.com", "Cilacap", "2024-06-03", "Laki-Laki", "1 SMP", "Pra Remaja", "Timur 1", "Kaliabang", "1tKUU4GKwpD4Kdc_N9swvwiS9qGhX4kDv"],
  ["ROYAN ABDULLOH", "azkamana515@gmail.com", "Banyumas purwokerto karanglewas", "2009-02-22", "Laki-Laki", "3 SMP", "Pra Remaja", "Timur 1", "Kaliabang", "1fLrjcRKs95P_fI96cmFbyDNYZ8rG1yMF"],
  ["FINA AULIA", "auliafina826@gmail.com", "BANYUMAS", "2006-05-09", "Perempuan", "Lainnya", "Pra Nikah", "Timur 1", "Kaliabang", "1bfnBFgsQJqvQHZ4QtWujtuuHs0LTHtzP"],
  ["ISNAENI NUR SALSABILA", "isnaeninursalsabila@gmail.com", "BANYUMAS", "2004-04-18", "Perempuan", "Kuliah", "Pra Nikah", "Timur 1", "Kaliabang", "1n4yT_4UJGr0eZFu2xak32Rnp9jbR40fr"],
  ["NAJWA KHOIRUNNISWAH", "najwakhoirunniswah40@gmail.com", "BANYUMAS, JAWA TENGAH", "2011-05-15", "Perempuan", "2 SMP", "Pra Remaja", "Timur 1", "Kaliabang", "1oqDlvLy_RwCXpzhYI4Gd2S6Zga6qqUvR"],
  ["SILVIA QORININGTYAS", "silviaatyass@gmail.com", "Banyumas", "2000-10-14", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Kaliabang", "1ucdTS0DK9wIpZ6PZ4cd9j2FVeQOqnZCD"],
  ["DIRHAN PRASETYO", "dirhanprasetiyo675@gmail.com", "BANYUMAS", "2005-12-28", "Laki-Laki", "Bekerja", "Remaja", "Timur 1", "Kalijaha", "1LcDQhT3roIHRtP35l5iglNWeWaB6sl2U"],
  ["FAJARUDIN", "fajargojenk360@gmail.com", "BANYUMAS", "2000-06-03", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Kalijaha", "12zkCap2MnC3VmjHORgVHaXN-midOOLe6"],
  ["NOAF ADE IRMANSYAH", "noafadeirmansyah@gmail.com", "BANYUMAS", "2007-07-07", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Kalijaha", "1uBXvzP9AIMkj9C4aYnRNuQ2hSQJ49jvk"],
  ["RIZKY FERDIANSAH", "rizkyferdi270@gamil.com", "PEKAJA", "2009-07-21", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 1", "Kalijaha", "1WmXotVh5RSN7uyNT0kXa4F2nALhDMifP"],
  ["ROFIK KURNIAWAN", "rofikkurniawan779@gmail.com", "Banyumas", "2007-06-03", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 1", "Kalijaha", "1ODjnfVuXtggWbXfwBPJC9LrBCE8jurb8"],
  ["RUDIYANTO", "jokamrudi80@gmail.com", "BANJARNEGARA", "2001-05-26", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Kalijaha", "1WWYwxc-FXN5dk2l4pQOKwjFdf4ghu52a"],
  ["DIAH DWI MUSTIKA", "diahdwimustikamustika@gmail.com", "BANYUMAS", "1999-10-22", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Kalijaha", "1IVqhkNuHdYfX7NF3dyfNZYCLE8jcw50h"],
  ["FADILAHTUN NIKMAH", "dilah16@icloud.com", "BANYUMAS", "3/16/0003", "Perempuan", "Bekerja", "Pra Remaja", "Timur 1", "Kalijaha", "14ZtGucuwHA_-uxQxBkbykQGP4SW5_Wt2"],
  ["LUTFIYAH SEPTIYANI", "lutfiahseptiani26@gmail.com", "BANYUMAS", "2001-09-26", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Kalijaha", "1jdqpvwFmmbxD3Z8n-ATtGhE7DHvh-H-q"],
  ["NABILAH", "nbilah0228@gmail.com", "BANYUMAS", "2007-02-28", "Perempuan", "3 SMA/SMK", "Remaja", "Timur 1", "Kalijaha", "1VmUH5hBq_VciwzHaj02AYNL5ZODgcqNK"],
  ["RAHMA FATMAWATI", "syahruzulfan@gmail.com", "BANYUMAS", "2009-11-13", "Perempuan", "3 SMP", "Pra Remaja", "Timur 1", "Kalijaha", "1Dk_OdTIF899pXoitI9n87NHYQqg1t6C0"],
  ["VARISSA NADWA D", "varissanadwa1@gmail.coom", "BANYUMAS", "2008-10-20", "Perempuan", "1 SMA/SMK", "Pra Remaja", "Timur 1", "Kalijaha", "1o8T1iGu0QoiGOVt5p4kpuEMt711udMsQ"],
  ["HAFID ROSIDIN", "hafidrsdn354@gmail.com", "BANYUMAS", "2002-11-22", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Sebar", "1Ghq3vvDMqrwW_1GIsLHRWI8lIN9uzNmO"],
  ["KAFA ABDUL MUSYAFRI", "g3412708@gmail.com", "banyumas", "2009-08-08", "Laki-Laki", "1 SMA/SMK", "Pra Remaja", "Timur 1", "Sebar", "1DOOUt8ZdTG-Pcpl8wMlYMFRFJQ3dx19B"],
  ["KHOIRU ZUMRONI AL KAUSTAR", "khoiruzumroni@gmail.com", "Banyumas", "2005-12-13", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Sebar", "1s6ptxvPWm3tjCvsh4oVokKP7hCIUCpDa"],
  ["MATHAL WASIS APRILIANTO", "mathalnduhil@gmail.com", "Banyumas", "2006-04-05", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Sebar", "1BiaUYXfEqxWaPPjnSpq6lzeg-YmhAUWR"],
  ["MOHAMMAD FIRDAUS", "sssidos37@gmail.com", "Banyumas", "2006-02-19", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Sebar", "1ZBg4CUBq-yH4EhaS3hehH2PRI-0rcpOT"],
  ["MUHAMMAD ROZZAK AL. AFIQ", "rozakmuhammad01124@gmail.com", "banyumas", "2005-01-29", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 1", "Sebar", "1pDDKu2Lbvmc1748spJZs8lPMVId2byPE"],
  ["NUR HUDA BURHANUDIN", "jpburhann@gmail.com", "Banyumas", "2002-01-05", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Sebar", "1MRTCebYVqPyvXyr0TnO49GF28XKEynTZ"],
  ["RIZQI BRAMASTI OKTANNDITA", "rizqibramastioktanndita@gmail.com", "BANJAR NEGARA", "2010-10-10", "Laki-Laki", "2 SMP", "Pra Remaja", "Timur 1", "Sebar", "1tk8EdjIpwq4jdJ6HpaIwkP3BOLLdYSoh"],
  ["ROFI MUNASIR", "basyir311@gmail.com", "BANYUMAS", "1997-07-05", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Sebar", "1cFRl5NAHJTNKZ8_ITtF-tkegPPmItclm"],
  ["AZKA FEBIOLA RAHMAWATI", "selynukha@gmail.com", "Banyumas", "2007-02-25", "Perempuan", "3 SMA/SMK", "Remaja", "Timur 1", "Sebar", "1Dr3-d78vxJVC_auk-U3aysC_iDTe3lWR"],
  ["FAZA AMANDA PUTRI", "fazaamandaputri@gmail.com", "BANYUMAS", "2008-08-26", "Perempuan", "1 SMA/SMK", "Remaja", "Timur 1", "Sebar", "1XpE0rGTkyXoOqEZSP5iOpPRNeXnQKFE-"],
  ["NISFA TUROHMAH", "selynukha@gmail.com", "BANYUMAS", "2025-01-15", "Perempuan", "3 SMP", "Pra Remaja", "Timur 1", "Sebar", "1h3g9MnDi7rLyJzXL592NiJGDLXHWZNcq"],
  ["RIZKASILVIANA AULIA", "rizkasilviaulia@gmail.com", "Banyumas", "2003-03-03", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Sebar", "1lJ0hThNEo3sb0C--0Y5LcOvhHzWlaE42"],
  ["ROSYIDA NUR UMIKA RESTU", "nurumikarestu354@gmail.com", "BANYUMAS", "2000-11-04", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Sebar", "1TGKQLmwn4Z56Xx8P7gV7aQNueyP6Tkb1"],
  ["AFIF ZAENAL ABIDIN", "apippawiro28@gmail.com", "BANYUMAS", "2000-06-28", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Semur", "1vuoYflrXTzFa3IcOE6bzXMrsPNV3mVD2"],
  ["AGGI ROHMANU", "agirohmanu69@gmail.com", "BANYUMAS", "1997-08-13", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Semur", "1WRbmdrBT7QlI36nkMm1p-Hs4tlFr4G7F"],
  ["ERLANGGA ALFAROID", "erlanggabocahpekaja123@gmail.com", "BANYUMAS", "2008-06-03", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Semur", "1jwGbtwfC6T9Y0jJO6tq3eDGkNuJ_2ZQH"],
  ["IKHWANUL MU'MIN", "ikhwannulmumin8@gmail.com", "BANYUMAS", "2006-05-09", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Semur", "1vgThK6OfCqKqhxmj-DIo7II8NXzsgEmA"],
  ["ILHAM RIDO NUGROHO", "ilhamrido176@gmail.com", "Banyumas", "2007-03-30", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 1", "Semur", "1l90jBfWmZpld5WQiU5BS2-vW027Cldf7"],
  ["REKSA DWI S", "rexad29@gmail.com", "banyumas", "2010-05-15", "Laki-Laki", "3 SMP", "Pra Remaja", "Timur 1", "Semur", "1puZlI2XzZaIP8biGGbGHFvOI7xOdbW8J"],
  ["WAROS UBAIDILLAH", "warosubaidillah11@gmail.com", "gerung", "2006-01-24", "Laki-Laki", "Lainnya", "Pra Nikah", "Timur 1", "Semur", "1L3VWjO1EuL72ct_bCSDe65BqeQFek-4-"],
  ["AMELIA CANTIKA", "amliacntikaa@gmail.com", "BANYUMAS", "2005-11-14", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Semur", "1vdMd5Eq9cxz_OQvGx0pQNHPUe_7XVq2Q"],
  ["ARIN FEBRIANA", "arinfypyp@gmail.com", "BANYUMAS", "2010-02-19", "Perempuan", "3 SMP", "Pra Remaja", "Timur 1", "Semur", "16Cl8hGZuLltSc6p3wRwTCbBwVd6npFx9"],
  ["AVEL INDRIYANI", "avealsokaraja@gmail.com", "BANYUMAS", "2009-12-29", "Perempuan", "3 SMP", "Pra Remaja", "Timur 1", "Semur", "1GL-XnD2UR9ulFFNkMroAs3HtPq4TclI0"],
  ["DEVNI ALIFAH", "entolbocahnakal23@gmail.com", "BANYUMAS", "2009-07-28", "Perempuan", "3 SMP", "Pra Remaja", "Timur 1", "Semur", "1bXDHN_T_3egbOVFkjjBLBb3cO4q0MnfI"],
  ["DIAH DWI WULANDARI", "diahdwiwulandari07@gmail.com", "Banyumas", "2008-09-07", "Perempuan", "2 SMA/SMK", "Remaja", "Timur 1", "Semur", "1wYwcCxw9RMiWiJA0Vo_yctY83xmoqA4E"],
  ["IKE RESTIANA", "ikerestianaon@gmail.com", "BANYUMAS", "2000-07-31", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Semur", "1N308pmifIV8ujB02X5U782AObz2mJrru"],
  ["INDAH BAESTI ISTIQOMAH", "istiqomahindah336@gmail.com", "Banyumas", "2000-07-01", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Semur", "1-vBObBVHdStcoBBIs7uCZTOLALVDVapH"],
  ["INDRI WIWIT WINANTI", "indriwinanti@gmail.com", "BANYUMAS", "2005-09-20", "Perempuan", "2 SMA/SMK", "Pra Nikah", "Timur 1", "Semur", "1npAo7lXvjokWDVe5aFqlPeeANWFZ9k-g"],
  ["LAILA HASANAH", "lelanurkhasanah3@gmail.com", "BANYUMAS", "11/4/0004", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Semur", "1K5u9Xm9yOeZ8TsCtr1dXcuRCV7M0vvxF"],
  ["MUJI KHASANAH", "mujikhasanah8@gmail.com", "BANYUMAS", "1999-07-22", "Perempuan", "Lainnya", "Pra Nikah", "Timur 1", "Semur", "1kU0M0sjKdqBm_GFwAn0dnB1dTSYWOjlH"],
  ["MUTIA SHAROVA LATIFUDIN", "mutiatiaa0911@gmail.com", "ketapang(Kalimantan barat)", "2007-11-30", "Perempuan", "2 SMA/SMK", "Remaja", "Timur 1", "Semur", "1V1fbTWuKAt6hVB-XpZRjG_srxEgkYmQm"],
  ["NESSA SALSABILLA FIRDAUS", "salsabillanessa00@gmail.com", "BANYUMAS", "2004-03-24", "Perempuan", "Kuliah", "Pra Nikah", "Timur 1", "Semur", "1vzTna6RZE0YK4UIMqmpLowFCvvMFeCGU"],
  ["NUR HALIMAH", "nurhalimahbiz@gmail.com", "BANYUMAS", "2003-04-17", "Perempuan", "Lainnya", "Pra Nikah", "Timur 1", "Semur", "1yL53rjkeQD9WDMfjBcgcUgPfVBvQeuXl"],
  ["PUTRI APRILLYA MILADINE", "putriaprillya044@gmail.com", "banyumas", "2008-04-18", "Perempuan", "2 SMA/SMK", "Remaja", "Timur 1", "Semur", "1S2INaafvwTyLr8SD0gNEDrW-OUHLOypq"],
  ["ABU HUSEN", "sansen3106@gmail.com", "BANYUMAS", "2006-10-03", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 1", "Sitinggil", "1v4AgaKKVpAQ-zEBEKcr9ixSVxphJXw9C"],
  ["ALFA SYAEFULLOH", "alfasyaefulloh@gmail.com", "BANYUMAS", "2007-08-20", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 1", "Sitinggil", "1v6_jU8Ttf-y2L560QCEJZcQiK6CC-3iU"],
  ["ALWIKA LUCKY SAPUTRA", "mz.alwikalucky14@gmail.com", "BANYUMAS", "2009-02-14", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 1", "Sitinggil", "14FXtpPICfyhWlTOf_iaJgh7SsfmZ4Dvn"],
  ["ELMAR DZAKY", "neymardzaky28@gmail.com", "Banyumas", "1999-01-28", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Sitinggil", "1Z846kVwqai9ta335qDFRpqrs3Nv0Pktw"],
  ["GHIFARI WICAKSONO", "wicaksonoghifari@gmail.com", "Banyumas", "2006-02-18", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 1", "Sitinggil", "1Dy4a4tEDXbmJBQtFLrKKw3Xp2SgBcy_K"],
  ["MIFTACHUR ROYAN MUSTOFA", "miftachurroyanmustofa@gmail.com", "BANYUMAS", "2006-01-18", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 1", "Sitinggil", "17C2vH3yeraLJ_E4-FO6qQI87PvetaGEP"],
  ["RAIHAN FARIS SAPUTRA", "raihan.faris2709@gmail.com", "DEMAK, JAWA TENGAH", "2007-09-27", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Sitinggil", "1IycHKDrhiscZthI0jzA6IX2-Z1KgOD3X"],
  ["RAMADLAN JONA SYAIFUDIN", "jonasyaifudin@gmail.com", "Purwokerto", "2004-10-05", "Laki-Laki", "Kuliah", "Remaja", "Timur 1", "Sitinggil", "1PCgZ_lne_MubpFiG668pop_pZAAHVZ4B"],
  ["INTAN NUR ALFIANI", "intannuralfiani16@gmail.com", "BANYUMAS", "2002-12-16", "Perempuan", "Kuliah", "Pra Nikah", "Timur 1", "Sitinggil", "1QAuRL6Bb7wYMQk2sJ01zq5MCWFiYLLJq"],
  ["LINTA NUR ROHMAH", "lintanurrohmah@gmail.com", "Batam", "1999-01-01", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Sitinggil", "1XyVcZTPrRn63mWPLVW10KnSclqbkKRRL"],
  ["NOVIANA MAULANI", "novianamaulani54@gmail.com", "BANYUMAS", "2007-11-28", "Perempuan", "2 SMA/SMK", "Remaja", "Timur 1", "Sitinggil", "1Ob1fgEN72bt_38G7FhHi8-PMCD7toFrb"],
  ["NUR AISYAH", "aisyahsyahnur105@gmil.com", "BANYUMAS", "2002-10-15", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Sitinggil", "1EfJ5hV3GSQAwbnhRXvCj6dcsooJ3T23T"],
  ["NUR CAHYATI", "cahyatinur892@gmail.com", "Banyumas", "2007-10-16", "Perempuan", "2 SMA/SMK", "Remaja", "Timur 1", "Sitinggil", "1Ay5wpZJ3tEfjWgSpypqv77odtiF6YK-A"],
  ["ABDI RAHANSA", "abdirahansa97@gmail.com", "BANYUMAS", "1997-06-10", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 2", "Kaliori", "1c9hjd9MJ8tcW7zD0vXPVeARma8L9c-49"],
  ["BIAN ANJANI", "biananjani98@gmail.com", "BANYUMAS", "1998-12-20", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 2", "Kaliori", "1u5gO78RCkEhO5uQV4BhXszifq0x7eGpi"],
  ["GHOISAN SATRIA NUGROHO", "ghoisansatria@gmail.com", "BANYUMAS", "2009-03-13", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 2", "Kaliori", "1mqG_jOyvx2NJJF6e53l5t8PeW8zHQc94"],
  ["LAVERDA HAFWI NUR FAUZI", "laverdahafwi@gmail.com", "BANYUMAS", "2001-05-05", "Laki-Laki", "Lainnya", "Pra Nikah", "Timur 2", "Kaliori", "1m6ta6WnuVPovtk7Noiu6CnaU-b83X9fF"],
  ["AYU CAHYA NINGRUM", "cahayaningrum3000@gmail.com", "BANYUMAS", "2004-02-16", "Perempuan", "Kuliah", "Pra Nikah", "Timur 2", "Kaliori", "1qNCt2kAeoBgdf90H3QsaVNGgpvunf8pA"],
  ["FIRDIANI SETYANINGSIH", "diahningsihsetya@gmail.com", "BANJARNEGARA", "2003-10-26", "Perempuan", "Lainnya", "Pra Nikah", "Timur 2", "Kaliori", "1n1gsUotO9hbQVVnQMVsaPqkgQF2CgtMS"],
  ["FITRIANI ISNA DEWI", "fitri.dewi104@gmail.com", "BANYUMAS", "2008-04-05", "Perempuan", "1 SMA/SMK", "Remaja", "Timur 2", "Kaliori", "1XlB6roF3F-u99Qo4c1apkS7Vo4Cw6wfe"],
  ["IMAY IMANTIKA", "imantikaimay@gmail.com", "BANYUMAS", "2006-09-18", "Perempuan", "3 SMA/SMK", "Remaja", "Timur 2", "Kaliori", "1xJHxOw1zObVx7yViXgAkI68Be4_d_BYp"],
  ["MAYDA ADNA FIKA", "fikamayda586@gmail.com", "BANYUMAS", "2007-09-27", "Perempuan", "3 SMA/SMK", "Remaja", "Timur 2", "Kaliori", "17XXh27B-pnnt5QRweGvWcjYZ42w3yZYq"],
  ["AHMAD SULTON", "ahmadsulton870@gmail.com", "Banyumas", "2007-03-01", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 2", "Kedunggede", "115wA7_fvaQtEe978wExFor21pSwdagNW"],
  ["DAFA AULIYA", "dafaaulia354@gmail.com", "BANYUMAS", "2005-05-02", "Laki-Laki", "Lainnya", "Pra Nikah", "Timur 2", "Kedunggede", "1OVmorKRw6fj34tPpcSO2gcBx4rsOGba4"],
  ["FIDA URFAN NUR SYAKIRIN", "fidaurfan@gmail.com", "CILACAP", "2006-05-21", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 2", "Kedunggede", "1VMSZnpF9GXzz1HQ81ChJMDUmIvSnFWFJ"],
  ["GHAZIA ULHAQ", "ghaziaulhaqghazia@gmail.com", "BANYUMAS", "2009-07-13", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 2", "Kedunggede", "1sYVtssFRB8bYSOYKw7lUvmeQc3TmA7B0"],
  ["RIDHO FAQIH DARMAWAN", "ridhofaqyyh@gmail.com", "BANYUMAS", "2005-03-07", "Laki-Laki", "Bekerja", "Pra Nikah", "Timur 2", "Kedunggede", "1vY0QLEAfJS7TS9JuJnAB7GrrX7oAM18z"],
  ["RIZKO NUSYUR ALKUFI", "rizkolusyur@gmail.com", "BANYUMAS", "2005-06-04", "Laki-Laki", "Kuliah", "Pra Nikah", "Timur 2", "Kedunggede", "12ixsEStRhF09OvGODiZfo9NDxZP08DvY"],
  ["AGHNIA RIZKA AGUSTINA", "aghniarizka171@gmail.com", "BANYUMAS", "2009-08-16", "Perempuan", "1 SMA/SMK", "Remaja", "Timur 2", "Kedunggede", "1FRSI6Ww9MD_FYcVYgwzqQRb-vA64Lgbd"],
  ["KUFITA INDI ZULFA", "kufitaindizulfa@gmail.com", "BANYUMAS", "2003-09-02", "Perempuan", "Kuliah", "Pra Nikah", "Timur 2", "Kedunggede", "1ugbnJRbklZNRj11d494pH4UYLYDJIy0-"],
  ["NUR KAMILA BILQIS", "bilqiskamila434@gmail.com", "BANYUMAS", "2002-12-13", "Perempuan", "Bekerja", "Pra Nikah", "Timur 2", "Kedunggede", "1SOPKON0_l9Nun5bP9ZQzBk_g3Nykrp0z"],
  ["SITI FATIMAH", "indiezulfa85@gmail.com", "BANYUMAS", "2003-07-10", "Perempuan", "Kuliah", "Pra Nikah", "Timur 2", "Kedunggede", "1l5VCk-QrGG80xKZFuSvLxwskZZcKSPAC"],
  ["TSAL TSA LAILIA JAMILAH", "sukantokanto294@gmail.com", "BANYUMAS", "2009-02-03", "Perempuan", "1 SMA/SMK", "Remaja", "Timur 2", "Kedunggede", "1mviLAt8ULiIA8FhtHi9gQkWM3FbYlRi6"],
  ["ZARAH NABILA ANANTA PUTRI", "zarahnabila0@gmail.com", "Banyumas", "2004-03-04", "Perempuan", "3 SMA/SMK", "Pra Nikah", "Timur 2", "Kedunggede", "1NqV_CQCWeMxBiaeE6FtpPP1rsUN42_L4"],
  ["ADRIANO UMARDHANI ABIRIZHI", "adrianorio963@gmail.com", "Banyumas", "2007-10-31", "Laki-Laki", "2 SMA/SMK", "Pra Remaja", "Timur 2", "Somagede", "1Xr4KOV_S8XVH0byvcMM1mRxYt7gUmcwT"],
  ["FADHIL SYAFIQ AL IDZ AAN", "alisyafiqragilpurnanto@gmail.com", "Banyumas", "2008-12-08", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 2", "Somagede", "1Bptqu5Fs1_FcyamXYkGtIe-OwErCQ-Dl"],
  ["FAUZAN ABDILLAH", "fznbdllh0@gmail.com", "BANJARNEGARA", "2008-02-15", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 2", "Somagede", "1YkgfRyUd8OXbjSgKrwrGYVAcf309FYTY"],
  ["FAUZAN ABDILLAH", "fauzanabdillah177@gmail.com", "Banjarnegara", "2008-02-15", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 2", "Somagede", "1w45TVi18hCvIlJ0IBuwFhdcxFRlKQEeo"],
  ["LANTIF SATRIO", "lantif.satrio10305@gmail.com", "Banyumas", "2005-03-10", "Laki-Laki", "Kuliah", "Pra Nikah", "Timur 2", "Somagede", "1UX_6fH4TSOe2gXmljTEBKLvMFmpSLQ5I"],
  ["YONI NUSA GILAR", "yoni.nusa.313@gmail.com", "Banyumas", "2008-06-21", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 2", "Somagede", "19knpq5JV3NF_RpebRWk-cKU1_MZOT387"],
  ["ARINI ALIVIA RAMADHANI", "arinialivia24@gmail.com", "Banyumas", "2005-10-24", "Perempuan", "Kuliah", "Pra Nikah", "Timur 2", "Somagede", "1rt45jjJvHwyIhhXXtGCb6RrsLRxolhyT"],
  ["FIPARMADA FATIMATUZZARA", "fiparmadaf@gmail.com", "Banyumas", "2000-10-10", "Perempuan", "Bekerja", "Pra Nikah", "Timur 2", "Somagede", "1zC3Tdd5qoygloQirqs6jHP7U5eF0GdNf"],
  ["FIPARMADA INTAN RAHMANINGRUM", "fiparmadaintanr@gmail.com", "Banyumas", "2005-06-28", "Perempuan", "Kuliah", "Remaja", "Timur 2", "Somagede", "1YZ_U4e-MECuGaHr4JufGNNBBmWSkHQLO"],
  ["SAHLA YURA FIRDAUS", "sahlayura06@gmail.com", "Banyumas", "2004-03-06", "Perempuan", "Kuliah", "Pra Nikah", "Timur 2", "Somagede", "1p8aFF5S1M_oqAvkpBbhJilaaZpsFN46z"],
  ["ABDULLOH MUHAMAD SOLIH", "abdullohmuhamadsolih354@gmail.com", "BANYUMAS", "2004-09-14", "Laki-Laki", "Bekerja", "Remaja", "Utara", "Arca", "1v9r663bWPpvcPYcesXENPhyeoOz6qHyW"],
  ["ALFIN FADHILLAH", "ciwetfadhillah@gmail.com", "BANYUMAS", "2001-02-07", "Laki-Laki", "Bekerja", "Pra Nikah", "Utara", "Arca", "1UdBjuwU3CkUcWH94r1AUzORph7nilgHw"],
  ["ALIFIAN ARDIANTO SAPUTRA", "naardianto@gmail.com", "BANYUMAS", "2003-03-27", "Laki-Laki", "Lainnya", "Pra Nikah", "Utara", "Arca", "1HuY-FQBNiRvZKD-QUib-YhF1msTMPPTn"],
  ["FAKIH RIZKI FADILAH", "fakihrizkifadilah@gmail.com", "PURWOKERTO, BANYUMAS", "2007-05-28", "Laki-Laki", "3 SMA/SMK", "Remaja", "Utara", "Arca", "1qi86-khB8LCOwL6VNV7XJdy4j4m46gTi"],
  ["MI'RAJ DAVIS AL.B", "davispurwokerto@gmail.com", "GARUT.JAWA BARAT", "2012-05-13", "Laki-Laki", "1 SMP", "Pra Remaja", "Utara", "Arca", "1CAxqpx3xj9eEEnLhwykxAg80B2FmWYoS"],
  ["MUHAMMAD RIDHO HANAFI", "sususi0099@gmail.com", "Banyumas", "2009-02-09", "Laki-Laki", "3 SMP", "Pra Remaja", "Utara", "Arca", "14_nMUJusY9IXpSMht8LLGfIPUXyjz7sm"],
  ["ELSA ERIANAZAGITA", "elsaaeriana@gmail.com", "Banyumas", "2005-07-18", "Perempuan", "Bekerja", "Remaja", "Utara", "Arca", "1nQ442T8jrl26HSYIhiQMhm14oFYxx80j"],
  ["ELVIRA LIANITA", "elviralianita354@gmail.com", "BANYUMAS", "2003-05-15", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Arca", "1yQz8Vf9aMpeQecIGNI2Px9rmoIfZJ9bT"],
  ["IRDEWITA WAHYUDINI", "Dini354@gmail.com", "BANYUMAS", "2000-04-04", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Arca", "1TomYhHm_iVpUi7gm1PGBZqn_klNf8fo1"],
  ["NATASYA SALSABILA LATIVANI", "natasya.lativani@mhs.unsoed.ac.id", "BEKASI", "2003-03-26", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Arca", "1jtAQ5LtiSq-LHe1LY2icYVB8Xip9Am-3"],
  ["RIFQINA RACHMANITA SALSABILA", "rifqinarachmanita@gmail.com", "BANJARNEGARA", "2003-07-11", "Perempuan", "Kuliah", "Remaja", "Utara", "Arca", "1KHr6AMlzMreypeisCbNhxDDTeHCGW_SF"],
  ["SABILA RIZQIYANTI", "sabilarizqiyanti24@gmail.com", "CIREBON", "2003-01-24", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Arca", "1KzbEwwkrpxdc6c_CiVpvQLBC5XPVu5cq"],
  ["SOFIA ANALIA FEBRIANTI", "sofiaanalia99@gmail.com", "SURAKARTA", "2005-02-21", "Perempuan", "Kuliah", "Remaja", "Utara", "Arca", "1eHWhuaCekpPicpbqPge2Tte_1FheSzgW"],
  ["ZETA AILEEN SOERYAJUDHA", "sofii.berliantii@gmail.com", "BANYUMAS", "2010-01-09", "Perempuan", "3 SMP", "Pra Remaja", "Utara", "Arca", "1B5d1VxiVasKS7VzyfZ3Fll-gvXnpPYzw"],
  ["DAWUD WIJAYANTO", "psygerzero04@gmail.com", "PURBALINGGA", "2004-04-26", "Laki-Laki", "Lainnya", "Pra Nikah", "Utara", "Ciberem", "116XVT6uxGBJAEOIJljCilJ_SugxOfUO3"],
  ["FAQIHUDDIN TRI WIBOWO", "trifaqihuddin@gmail.com", "BANYUMAS", "2003-04-11", "Laki-Laki", "Kuliah", "Pra Nikah", "Utara", "Ciberem", "1FiGVKWc0tyqnwG21tfCaPtETzqjYZyWb"],
  ["JIBRAN ADE MAULANA", "jibranademaulana@gmail.com", "Banyumas", "2025-06-28", "Laki-Laki", "1 SMP", "Pra Remaja", "Utara", "Ciberem", "1IELrFL0_KKwlUhFf7YG48u6OG9ciYHIZ"],
  ["MUHAMAD ZULVA RAMADAN", "zulvagalaxy25@gmail.com", "BANYUMAS", "2004-10-11", "Laki-Laki", "Kuliah", "Pra Nikah", "Utara", "Ciberem", "1HYLPJCizSqspB6_KnN8Vk6wKRMKkaE1t"],
  ["QAYIS ADITYA FIRANSYAH", "qayisfiransyah@gmail.com", "BANYUMAS", "2009-06-12", "Laki-Laki", "3 SMP", "Pra Remaja", "Utara", "Ciberem", "1kFrH0Yi2WlYsCtP947x0mbiG27kLzrx9"],
  ["ASYIFA NUR HAYAT", "asyifanurhayat6@gmail.com", "Sumbang ,Ciberem  rt 1 rw3", "2011-10-22", "Perempuan", "1 SMP", "Pra Remaja", "Utara", "Ciberem", "12LhNGomgCcPorF2C6O_ntJkvLkeROzVI"],
  ["AYU AZKA HARLIS MEIRIZKI", "ayuazka.hm56@gmail.com", "14 MEI 2007", "2007-05-14", "Perempuan", "3 SMA/SMK", "Remaja", "Utara", "Ciberem", "1wL1CTxruEL9Eh9KekTTJ8hUzUqpOl9Jl"],
  ["CICI WIJAYANTI", "cieciewijayantie1224@gmail.com", "Purbalingga", "2002-12-24", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Ciberem", "1RH_f-7dbKZqm_CQojKjcJxhQf9FwC5zX"],
  ["DANISH GHINA FATHUNISA", "danishghinafathunisa@gmail.com", "BANYUMAS", "2011-01-27", "Perempuan", "2 SMP", "Pra Remaja", "Utara", "Ciberem", "1dN2x3gnK3bLT6Lxr9SoUJRvtFv5BJiZn"],
  ["FIRLIA INDAH FATHUNNISA", "fathunnisa7@gmail.com", "BANYUMAS", "2001-06-19", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Ciberem", "1pF0lDJM5wbtIljUhKiQsi9DMmWkrZAL5"],
  ["MAHAKEELA RAMADHANI RAKA", "ramadhanimahakeela@gmail.com", "GOWA", "2011-08-15", "Perempuan", "1 SMP", "Pra Remaja", "Utara", "Ciberem", "1E1prR7dKnGcrRiBON9Vmap50psAeo2ht"],
  ["ROS NUR LAILI", "rosnurlaili894@gmail.com", "BANYUMAS", "2004-07-26", "Perempuan", "Lainnya", "Pra Nikah", "Utara", "Ciberem", "1u0DlqdDILqmwjHijAIIJ1hoNE97TE4MB"],
  ["AAN SYAIFUDIN", "aansyaifuddin12@gmail.com", "BANYUMAS", "1999-04-12", "Laki-Laki", "Bekerja", "Pra Nikah", "Utara", "Roudlotul Jannah", "1lLFMhlthlosf0hDwcg1Gfxd9bCu1qe8d"],
  ["BAYU AJI FADHILAH", "bayufadhilah21@gmail.com", "BANYUMAS", "2000-05-21", "Laki-Laki", "Bekerja", "Pra Nikah", "Utara", "Roudlotul Jannah", "1vFBM3zBS0TaB_lG2dxlwQLIK7rh4FQlQ"],
  ["HAYIN WAHYU PERMADI", "hayinwahyu0592@gmail.com", "BANYUMAS PURWOKERTO", "2004-01-15", "Laki-Laki", "Lainnya", "Remaja", "Utara", "Roudlotul Jannah", "1dNhbeWZ515hMwVfOfQIjvCvbdy2ssqxC"],
  ["LATIF ABDULLAH", "latifabdullah538@gmail.com", "BANYUMAS 16 JUNI 2006", "2006-06-16", "Laki-Laki", "Bekerja", "Remaja", "Utara", "Roudlotul Jannah", "1XwwEdN_n3J2nvid4Iy_7Vz5YTqt6TrYx"],
  ["ANISA RISKI ROFIKA", "anisariski527@gmail.com", "BANYUMAS", "2011-05-15", "Perempuan", "2 SMP", "Pra Remaja", "Utara", "Roudlotul Jannah", "1Zm7dNHHuXz-YvDKV7RIe3pmHeSRKqeOI"],
  ["HAFIZAH RIZQI KHASANAH", "sanbudi833@gmail.com", "BANYUMAS", "2010-03-20", "Perempuan", "3 SMP", "Pra Remaja", "Utara", "Roudlotul Jannah", "1XBXZ37tqxh9osSnmGff-rVQ6d65hptfa"],
  ["MIFTAHUL JANNAH", "miftahul154008@gmail.com", "15-4-2008", "2008-04-15", "Perempuan", "1 SMA/SMK", "Remaja", "Utara", "Roudlotul Jannah", "1RStHCf2SZeftMSlNfJMfwcKeFUFOoISJ"],
  ["RIYANI CITRA AYU", "riyanicitraayu1@gmail.com", "PURBALINGGA", "2009-01-20", "Perempuan", "1 SMA/SMK", "Remaja", "Utara", "Roudlotul Jannah", "1IleWHXt3lEC-dv14ITLIGF4-CB2F_bxP"],
  ["VIVIAN PUTRI ANJANI", "vivianputri677@gmail.com", "BANYUMAS", "2004-04-25", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Roudlotul Jannah", "1Ew_ZVT-bB7Lx1A6EHAma6SROUAXVNBzg"],
  ["ZULFA NUR ADDINI", "zulfanuraddinigalipat@gmail.com", "BANYUMAS", "2000-06-10", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Roudlotul Jannah", "1QYO2BoJygVq8odM_Cs8A0gLmsM-LbU2M"],
  ["ABDUL MUHAIMIN SYAM", "muhaiminiman668@gmail.com", "LIPU 22 FEBRUARI 2006", "2006-02-22", "Laki-Laki", "Kuliah", "Remaja", "Utara", "Senopati", "1fTuH_yKfAbz-iMrGEyWyZ6qeqSczR9q8"],
  ["FIRMAN ANANDA FATHUL FIRDAUS", "firmanananda354@gmail.com", "BANYUMAS", "2005-08-05", "Laki-Laki", "Lainnya", "Remaja", "Utara", "Senopati", "1-JpYwuJnU4toeEEyz3SqPZup0MA_v4Sm"],
  ["HANIF FIRDAUS NAZAL", "hardworkerman237@gmail.com", "KEBUMEN", "2000-02-10", "Laki-Laki", "Kuliah", "Pra Nikah", "Utara", "Senopati", "1gAf8WPxy9hLdCUqQQQe4BZV7X6z2EKqw"],
  ["RISANG WINDU SIDANTI", "danzee505@gmail.com", "BANYUMAS", "2004-12-01", "Laki-Laki", "Kuliah", "Pra Nikah", "Utara", "Senopati", "1P4Xd0ceEH8BUMnH6YgdqcekY1vCO00z6"],
  ["CAHAYA DEWI RATIH", "caferatih64@gmail.com", "CILACAP", "2004-02-10", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Senopati", "1-DFglUE-gKlTdPiolS4rctOyTHtl15FK"],
  ["NATASYA ULYA PUTRI", "natasyaulya@gmail.com", "PURWOKERTO", "2004-05-13", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Senopati", "1GlNg4BcI2-ZM-e0XiRrD0h-n5CazFjSo"],
  ["NUR KIROMIN BAROROH", "nurkiromin01@gmail.com", "BEKASI", "2005-01-01", "Perempuan", "Kuliah", "Remaja", "Utara", "Senopati", "1rcgOjNI7wBpyJBI-Gzr6ZX8-A1A5lrOX"],
  ["NUR LAELA_SENOPATI", "ellanurlaela0110@gmail.com", "BANYUMAS", "2005-10-01", "Perempuan", "Kuliah", "Remaja", "Utara", "Senopati", "1xg6DHN5FfPJ0EGNxRO1KjxjjIKhNCH89"],
  ["NURFITRIA SHOLIHA", "nurfitriasholiha831@gmail.com", "LIPU", "2004-04-28", "Perempuan", "Kuliah", "Remaja", "Utara", "Senopati", "1SeVokvt0WPxQunidVR-6fVCNgoXN8cJi"],
  ["BRIAN RAFIQ ABDULLAH", "brianraaa@gmail.com", "CILACAP", "2004-05-13", "Laki-Laki", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1PYfFOlekeZp0ujy4Nj3ozHrCIDZnGwHL"],
  ["EZA GYMNASTIAR", "gymnastiareza065@gmail.com", "BANYUMAS", "2005-01-06", "Laki-Laki", "Bekerja", "Remaja", "Utara", "Sumampir 1", "13hoYIq0TwW4KCY6HH0w78YjmBYAjSA87"],
  ["FAJRUL IMAN GIAT KOENTJORO", "fajrul.10.9e@gmail.com", "PEKALONGAN", "2000-02-11", "Laki-Laki", "Bekerja", "Pra Nikah", "Utara", "Sumampir 1", "1MjR54J-IgzqVuLGZKg_hsPv8HlrqYnGT"],
  ["FAQIH MAULANA IBROHIM", "faqihmaulana3546@gmail.com", "PURWOKERTO", "2001-07-15", "Laki-Laki", "Bekerja", "Remaja", "Utara", "Sumampir 1", "19R0AncoH0QOXG0-_gb7wtRocudjcRTtH"],
  ["FARHAN MAULANA ABDILLAH", "farhanmaulanaabdillah08@gmail.com", "DENPASAR", "2002-11-08", "Laki-Laki", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1nt4e4MMIXJLhn6KJvhKaq-KpUxy2oe0A"],
  ["FAUZAN ALFA GOMEZ", "fauzanalfagomes@gmail.com", "KEBUMEN", "2001-06-27", "Laki-Laki", "Bekerja", "Remaja", "Utara", "Sumampir 1", "1ygEuBGLtk-2C4QnWCJFbmWPFHNsNM_dc"],
  ["FIRDAN AZIZ DHARMAWAN", "dharmawanfirdanaziz@gmail.com", "CILACAP", "1999-05-15", "Laki-Laki", "Bekerja", "Pra Nikah", "Utara", "Sumampir 1", "1FEvzspYiwFdGC9cJu1o0f06VUOm6dSUZ"],
  ["FIRMAN NUR ALIF", "fa341039@gmail.com", "BANYUMAS", "2004-03-21", "Laki-Laki", "Bekerja", "Remaja", "Utara", "Sumampir 1", "1tGuUOWnVkZ7G1aj4iseUsS37U3FrIMga"],
  ["HALIM QISTA KARIMA", "halimk@telkomuniversity.ac.id", "SEMARANG", "1996-02-01", "Laki-Laki", "Bekerja", "Pra Nikah", "Utara", "Sumampir 1", "1IFa29lDsMOuE1Z0HxXKBb7cqlxAGu3RP"],
  ["IHSAN MAULANA", "ihsanm4ul@gmail.com", "PURWOKERTO BANYUMAS", "2006-04-02", "Laki-Laki", "3 SMA/SMK", "Remaja", "Utara", "Sumampir 1", "1dhtz9B2cjUbM0433hTkVPy8gV29jLw9S"],
  ["M.H. AL-ABIYYU", "mhibbanalabiyyu@gmail.com", "PURWOKERTO", "2005-01-29", "Laki-Laki", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1yw8uBPZ6xB_aIy3uRQTchHATMEIpBio7"],
  ["MUHAMMAD AQNIA", "aqniamuhammad220205@gmail.com", "SUKOHARJO", "2005-02-22", "Laki-Laki", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1XJDLw_-flcDkXgQA4Ur3C2vJZy4nFxnG"],
  ["MUHAMMAD ARIES", "muhammadaries354@gmail.com", "GARUT", "2002-05-14", "Laki-Laki", "Lainnya", "Pra Nikah", "Utara", "Sumampir 1", "16YxNrEneORfuCYvC4sT3fC-BfwSBPIzX"],
  ["MUHAMMAD FAKHRI FAUZAN", "muhammadfakhri040904@gmail.com", "BANYUMAS", "2004-09-04", "Laki-Laki", "Bekerja", "Remaja", "Utara", "Sumampir 1", "15iUrdURL0Ryohbol66CSnFb_zw95iVyE"],
  ["MUHAMMAD IZZULHAQ", "muhammadizzulhaq354@gmail.com", "PALU", "2001-07-20", "Laki-Laki", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1aAXXTebhuY2iFqXk1UaXLxTRFY3l5RA8"],
  ["OKY YULIANTO", "okyyulianto07@gmail.com", "KLATEN", "2004-07-07", "Laki-Laki", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1Vz8pubOs0ZXp0iB93QMihnLwyinWSHoX"],
  ["SYAHID PRASETYO PAMUNGKAS", "syahidprasetyo354@gmail.com", "BANYUMAS", "2007-07-18", "Laki-Laki", "3 SMA/SMK", "Remaja", "Utara", "Sumampir 1", "1IV8NDufd9n7c6cIOxEKdC3ytLBiwHpas"],
  ["YUSUF MAULANA", "maulanaqwe207@gmail.com", "TANJUNG ANOM", "2005-06-17", "Laki-Laki", "3 SMA/SMK", "Remaja", "Utara", "Sumampir 1", "15zkeqaGgw5cSZYd2bqPNW9iMF8-hbU3-"],
  ["AMALIA QONATA", "amaliaqonata7@gmail.com", "PURWOKERTO/BANYUMAS", "2005-03-04", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1DoZg5qqu-4T4JrkT7ixQvoqS_9_m0YpG"],
  ["AMANDA FATKHIYATU RAHMA", "fararrr354@gmail.com", "MAGETAN", "2005-01-13", "Perempuan", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1GSbi5jlV20Bedk8oep-waEYWtUKLO6_L"],
  ["ANNISA YUNIARTI", "annisayuniarti35@gmail.com", "BATAM", "2004-06-15", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "102C-dx17h_x6PviSNQGw0vb62sxcDd7a"],
  ["AUDINA NUR ULIA", "audinaulia23@gmail.com", "JAKARTA", "2003-02-23", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1HNTKmvucLo7gFijTgk0XdmDewsvwXcBA"],
  ["CEMPAKA MIFTAHUL RIZKY", "cmiftahulrizky@gmail.com", "PURWOKERTO", "2000-04-19", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1vT3xJmFprbyioK2JK9_vY5fHiibVKIVy"],
  ["DEVI NUR AZIZAH", "deviazz2406@gmail.com", "BANYUMAS", "2001-06-24", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Sumampir 1", "1vcedFgBZOk-PIY3zJcsj-rMLFKglg3Gi"],
  ["DIVA NUR JANNATI", "divanrjannatijnet@gmail.com", "BANYUMAS", "2007-03-02", "Perempuan", "3 SMA/SMK", "Remaja", "Utara", "Sumampir 1", "1UPfbEE4qxvdPOXnt-Oicp-lSQjgRDRHt"],
  ["DIVA SHEFIRA PUTRI PURWANTO", "divasefira49@gmail.com", "KOTA TEGAL", "2006-03-13", "Perempuan", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1vR7FaE6agoC4fNyqP4wVyy1xSevtHrOZ"],
  ["ELLISA DELFIANA", "ellisadelfiana12@gmail.com", "CILACAP", "2005-05-31", "Perempuan", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1n-Ra2hpwPGN2Wf7fF4QgnWY2M2H5pGwk"],
  ["FAZA FADILA RAMADHINI", "fazafadila7@gmail.com", "BANTUL", "2002-11-15", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1uSa3fXBQIuXnR_E1R6I7rPDWIVGf0cT-"],
  ["LULU APRILLIA ZAHRANI", "luluaprilliazahrani04@gmail.com", "BANYUMAS", "2005-04-04", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1jpeeiiEMk_emx1cO2tLyWA3CAP8hDRkm"],
  ["NAJIYAH KAYLA AZZAHRA", "najiyahkayla@gmail.com", "PURWOKERTO", "2008-02-06", "Perempuan", "2 SMA/SMK", "Remaja", "Utara", "Sumampir 1", "1M2OhPTpD2btwcItt9Pp7OlhyDKM4kngj"],
  ["NISRINA ULFA SALSABILA", "ulfanisrina2003@gmail.com", "PURWOKERTO", "2003-10-24", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "15P45bTUaZ_a9oUt-amWRPsnSMVXIUR4K"],
  ["NURKASANTI", "nurkasanti2@gmail.com", "CILACAP", "1998-01-08", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Sumampir 1", "1rnVyG79IuMxU3F6ydI3P9Ml2S681wMQF"],
  ["PETRI NUR FAUZIAN", "nurfauzianpetri@gmail.com", "BANYUMAS", "2004-07-28", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Sumampir 1", "1ZZx_6PLESuA5xAKv-AzI9OHO043rAgIp"],
  ["PUTRI ALMA", "putrialma0808@gmail.com", "BEKASI", "2004-08-08", "Perempuan", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1ov4qAkLlJoDg0WMYMfxyoxStYWMpxtLd"],
  ["PUTRI AULIYA", "ptrauliya2006@gmail.com", "PURWOKERTO", "2006-06-25", "Perempuan", "3 SMA/SMK", "Remaja", "Utara", "Sumampir 1", "1NBxB89Hsi8bfTJ3tLYiqIgZ3xAWNfBT8"],
  ["SALMA AULIA LATIFA", "salmalatifa5@gmail.com", "JAKARTA", "2003-01-29", "Perempuan", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1dJ3QaYJCVPX_cn4mZB0KKtwECLGBZLzY"],
  ["SATIRA INDAH PERMATA", "satiraindep@gmail.com", "PEMALANG", "2004-03-10", "Perempuan", "Kuliah", "Remaja", "Utara", "Sumampir 1", "1MggymplPpH0YsB4wsexhFr3ABXHvHvH5"],
  ["SHAFIRA AZAHRA", "zhafirzhr@gmail.com", "CILACAP", "2001-06-07", "Perempuan", "Bekerja", "Pra Nikah", "Utara", "Sumampir 1", "1i7JLWDUa_SSgE15FdQC4FhBwhU_9mUG0"],
  ["VINA FITRIANA", "vinaftr12@gmail.com", "BANYUMAS", "2002-12-12", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1InwWfdGwX-TamP13vGGG2qNFmUtXB4Mv"],
  ["WINDA NURAINI", "mizheory@gmail.com", "PURWOKERTO", "2007-12-11", "Perempuan", "2 SMA/SMK", "Remaja", "Utara", "Sumampir 1", "1W_kLPgMSXTUaxzJcGrZlP1HSaLRY27IW"],
  ["WIWIT NURHIDAYATI", "wiwitnurhidayati17@gmail.com", "PURWOKERTO", "2002-05-02", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "19IsyKjgHGZ1uCb9gJlttpr5Kr3uoqeNm"],
  ["ZAHRA ARTANESYA", "zahratnsy@gmail.com", "JAKARTA", "2005-01-20", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Sumampir 1", "1kPctJwiGilIqpvhLcXIc5RML9xsulD8R"],
  ["Rafka Dwi Putra", "rafirafka354@gmail.com", "banyumas,24,juli 2008", "2008-07-24", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 2", "Kaliori", "1uLzyMMG-XPywCzBCChAs2PSGJCHnFpYn"],
  ["Affan mufid firdaus", "affanmufid8@gmail.com", "Banyumas", "2006-12-09", "Laki-Laki", "3 SMA/SMK", "Remaja", "Timur 2", "Kaliori", "1JN0VXDBk3eZPWbkjKX1W6CJzSf8APyz5"],
  ["Helsa Nadhife Firdaus", "nadifhelsa@gmail.com", "Banyumas", "2005-04-25", "Perempuan", "Kuliah", "Pra Nikah", "Timur 1", "Semur", "1C5NEwuZy1QJKsNO7ZM7qbFQb38_AoZN_"],
  ["nadia khoirin nisa", "nadiakhoirinnisa972@gmail.com", "Banyumas", "2007-01-15", "Perempuan", "3 SMA/SMK", "Pra Remaja", "Timur 1", "Kaliabang", "1hgaPuCPWUD58_TA18fW1FT0a-_6V51Uu"],
  ["NAYLA ZIVANA ANGGRAINI", "naylasifana89@gmail.com", "BANYUMAS", "2010-12-19", "Perempuan", "2 SMP", "Pra Remaja", "Timur 1", "Sitinggil", "1rFHIWKDo-aEOQCZYsSD4K0AXdoABocyw"],
  ["Husna Is'af Mariam Salsabila", "isafsalsa@gmail.com", "Kebumen", "2002-07-20", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Senopati", "1gXV2e55TYY5Zo6oxmo3KLUFID3mZbjab"],
  ["Adinda Qory Zhalifunnisa", "adindaqoryzhalifunnisa@gmail.com", "Kebumen", "2004-01-08", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Senopati", "19QCWOzIsAZaWVF7kwU1JdMGZ6C6IUO9-"],
  ["MOHAMMAD FATHUN ALIYA", "fathunaliya23@gmail.com", "Purwokerto", "2004-02-23", "Laki-Laki", "Bekerja", "Pra Nikah", "Selatan 1", "Baitul Muslim", "1z2I0uyKnwGHD986oLH6MxyUrpV7w3Cgt"],
  ["Ashraf Gilang Pratama", "ashraf27gilangpratma@gmail.com", "Pekajakalijaha RT06RW02", "2010-11-17", "Laki-Laki", "2 SMP", "Pra Remaja", "Timur 1", "Kalijaha", "1JdM5wgkZJpTNJldY0nmS2h6FrgMChTI2"],
  ["Fara Amalia Mukti", "faraamalia86@gmail.com", "Banyumas", "1999-04-08", "Perempuan", "Bekerja", "Pra Nikah", "Timur 1", "Sebar", "1bsv62o0rjXzFG4jiS93rjZXhfeLrIyPz"],
  ["Chika feda puannisa", "chikafeda14@gmail.com", "Banyumas", "2008-10-14", "Perempuan", "1 SMA/SMK", "Remaja", "Barat", "Kaliputih", "1g_yB1_piQJhj4CllDS1AFR0Qmz4L2gxt"],
  ["Malik Abdul Aziz", "ma3305728@gmail.com", "banyumas", "2009-05-29", "Laki-Laki", "3 SMP", "Pra Remaja", "Timur 1", "Sebar", "1JizNz2_fL67BoiQCiWaXIcn-YHh6a2yx"],
  ["Rifki kurniawan", "ipikurniaga@gmail.com", "Banyumas", "2008-03-20", "Laki-Laki", "2 SMA/SMK", "Remaja", "Timur 1", "Semur", "1UTvwSHjuOU-fJdF6vYYjABdEGGyFSaO5"],
  ["Muhammad zahwan", "bainzahwan.354@gmail.com", "Banyumas kalibagor  pekaja", "2012-05-12", "Laki-Laki", "1 SMP", "Pra Remaja", "Timur 1", "Sebar", "1SMiy2xkhAuAZh4HLORfgS-jVgsRlzRol"],
  ["Alfi Nur Rohmah", "alfinurrohmah1802@gmail.com", "Banyumas", "2007-02-18", "Perempuan", "Lainnya", "Remaja", "Utara", "Ciberem", "1rl-nk1dkm23YUwbUW5VAowkqB1LaTkH1"],
  ["Fakhri hanggoro", "fakhrihanggoro@gmail.com", "Cilacap", "2009-10-02", "Laki-Laki", "3 SMP", "Remaja", "Timur 2", "Kaliori", "1lNaIdE_cNAXgTdOWIOzqW7sIs98UbgV1"],
  ["Ayunda Fatimah Ramadhani", "aayundaafr@gmail.com", "Jember", "2006-05-18", "Perempuan", "3 SMA/SMK", "Remaja", "Timur 1", "Semur", "1P1Y2YTWzgY8kI_-u3jFUBvSHkcKrPkVN"],
  ["zafuan Fadhli sandiyuda", "zafuan8b@gmail.com", "Banyumas", "2011-07-11", "Laki-Laki", "2 SMP", "Pra Remaja", "Timur 2", "Kaliori", "1K-IP6FupFXrNiTD_0KNtlBp9iqpD9VQJ"],
  ["Faiz insan nasrulloh", "faizinsannasrulloh@gmail.com", "Banyumas", "2025-03-18", "Laki-Laki", "1 SMP", "Pra Remaja", "Timur 2", "Somagede", "1oQg2xbNB2EcHSKEKq7BhgiAeDfVM0J1J"],
  ["Roodziyah", "yotunheim004@gmail.com", "Banyumas", "2012-03-05", "Perempuan", "1 SMP", "Pra Remaja", "Selatan 1", "Baitul Ikhsan", "1Ygw7hDybJJWprb1l3F6o3SEvdQei8Rgl"],
  ["Zhafran Davin pratama", "zhafrandavinpratama@gmail.com", "Banyumas", "2009-12-05", "Laki-Laki", "3 SMP", "Pra Remaja", "Utara", "Senopati", "1xZOBllgfwQfyuUGj0vZzwgABYwJ3Khd8"],
  ["Baban sabila rosyad", "necromega11@gmail.com", "Wiradadi", "2010-09-09", "Laki-Laki", "1 SMP", "Pra Remaja", "Timur 1", "Sitinggil", "1q3pKaEBus6EogJKwKTJY4sB_3zhghI5g"],
  ["Arjun khoirudin sya'ban", "khoirudinarjun@gmail.com", "Banyumas, somagede", "2008-08-08", "Laki-Laki", "1 SMA/SMK", "Remaja", "Timur 2", "Somagede", "1MF9HfPgtJhrgS83KDxVG2-YV8ixhH8JZ"],
  ["Fitri soleha", "ftr.soleha219@gmail.com", "Banyumas", "2009-01-02", "Perempuan", "1 SMA/SMK", "Remaja", "Selatan 1", "Baitul Ikhsan", "1Dzyi7zpqNvACww76LFlBUMh-4rlPkTqz"],
  ["Iza Latif Hasan", "izaemail24@gmail.com", "Banyumas", "2011-03-18", "Laki-Laki", "2 SMP", "Pra Remaja", "Selatan 2", "Kebasen", "1Ka2kb0uKW_n_88cUoO86dvL46Jr6AD3M"],
  ["Arum Putri Zakia", "arumputrizakiaa@gmail.com", "Banyumas", "2004-11-25", "Perempuan", "Lainnya", "Pra Nikah", "Selatan 2", "Notog", "1FsXEQHJKeQiP7vsihQGScxBrLol5ZX6t"],
  ["Ratu Ashilah Karunia Labiba", "inves2ena@gmaul.com", "Banyumas", "2012-05-17", "Perempuan", "1 SMP", "Pra Remaja", "Utara", "Senopati", "1IBDHvjgMRWYx8xWhE9LDVvD9TNoSPToX"],
  ["Seffii Mustahlafina", "smustahlafina@gmail.com", "Banyumas", "2004-09-18", "Perempuan", "Bekerja", "Pra Nikah", "Timur 2", "Kedunggede", "1bJkeDUejevJbE6d9spPWmg9F5JMSUryW"],
  ["Tiara Tasya Royani", "syatiaratr354@gmail.com", "Banyumas", "2000-11-17", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Kaliputih", "1zAPs5vxNJJ6fLoCY2Vxx0B1bFABehhPe"],
  ["Farhan Andhika Maulana Putra", "farhand918@gmail.com", "Banyumas", "2009-05-07", "Laki-Laki", "1 SMA/SMK", "Remaja", "Utara", "Senopati", "1BS3NKQHgoU5da_6cjN9O32Yl6CchAab6"],
  ["Muhammad Falah Zain", "zainfalah3@gmail.com", "Purwokerto, Banyumas", "2009-03-08", "Laki-Laki", "1 SMA/SMK", "Remaja", "Utara", "Senopati", "1EHd-ZvZV7h9lvksYd-Sg2pfCdxLKMssZ"],
  ["Intan Sabila", "sabilaintan35@gmail.com", "Banyumas", "2002-06-21", "Perempuan", "Kuliah", "Pra Nikah", "Timur 1", "Jaut 2", "1wPr7VR-owxKg27BZ8UtbU0XpTRjs_jXZ"],
  ["RAHADIN MUHAMMAD MANGKUASYURO", "rahadinmuhammad1@gmail.com", "Indramayu", "2010-01-01", "Laki-Laki", "3 SMP", "Remaja", "Barat", "Kaliputih", "1rE3HNnPC98xohpGXhS5z_6feiDgn_LzV"],
  ["Albar fadilah bakhtiar", "albarfadilahbakhtiar25@gmail.com", "Banyumas", "2008-12-25", "Laki-Laki", "1 SMA/SMK", "Remaja", "Barat", "Kaliputih", "1B24ht7F2R17Wx9LWDKdP5Ub1_lTuC4qo"],
  ["Mochammad Fadly alfarisi putra", "ifadputra3@gmail.com", "Banyumas, purwokerto", "2010-03-07", "Laki-Laki", "3 SMP", "Pra Remaja", "Selatan 1", "Baitul Ikhsan", "1o2hRPit_dQ09O-GOp21lubzO3mDSjQXU"],
  ["MAY DHINAR ALIN NOOR FADILA", "maydhinar07@gmail.com", "Banyumas", "1999-12-07", "Perempuan", "Bekerja", "Pra Nikah", "Barat", "Kaliputih", "1YaNuiHUzF0nrRi0v4C824g0ebCYuRCsg"],
  ["zazkia letisya tanjung", "tanjungzazkia93@gmail.com", "banyumas", "2010-07-13", "Perempuan", "3 SMP", "Pra Remaja", "Utara", "Roudlotul Jannah", "1bQ-DN2vhoE8YpA2Cn6NHYnTO17XOF79U"],
  ["HANIFAH AZHAR APRILIZA", "azharaprilizah@gmail.com", "Banjarnegara", "2007-04-18", "Perempuan", "Kuliah", "Pra Nikah", "Utara", "Senopati", "1biwN6MZlgAehUP9f0PFADQjOipW1ZX5A"]
];
