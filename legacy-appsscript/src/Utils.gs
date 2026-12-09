/**
 * Utils.gs — helper umum: normalisasi teks, tanggal, usia, ID, foto, dan log.
 */

/**
 * Rapikan teks: buang spasi ganda dan spasi di ujung.
 * @param {*} nilai Nilai apa pun.
 * @return {string} Teks bersih.
 */
function normalisasiTeks_(nilai) {
  if (nilai === null || nilai === undefined) return '';
  return String(nilai).replace(/\s+/g, ' ').trim();
}

/**
 * Ubah teks menjadi Title Case untuk tampilan. Contoh: "ERZA IKHSANI" jadi "Erza Ikhsani".
 * @param {string} nilai Teks asli.
 * @return {string} Teks Title Case.
 */
function toTitleCase_(nilai) {
  return normalisasiTeks_(nilai)
    .toLowerCase()
    .replace(/(^|[\s-])([a-z\u00e0-\u00ff])/g, function (cocok, pemisah, huruf) {
      return pemisah + huruf.toUpperCase();
    });
}

/**
 * Email huruf kecil tanpa spasi.
 * @param {*} nilai Email mentah.
 * @return {string} Email ternormalisasi.
 */
function normalisasiEmail_(nilai) {
  return normalisasiTeks_(nilai).toLowerCase();
}

/**
 * Baca tanggal lahir dari banyak format dan perbaiki tahun yang salah tulis.
 * Format didukung: Date, "2003-01-04", "3/16/2003", "Sat Jan 04 2003 00:00:00 GMT...".
 * Tahun di bawah 100 dianggap 2000-an bila < 30, selain itu 1900-an.
 * @param {*} nilai Nilai mentah.
 * @return {Date|null} Tanggal jam 12 siang waktu lokal, atau null bila tidak terbaca.
 */
function parseTanggalLahir_(nilai) {
  if (nilai instanceof Date && !isNaN(nilai.getTime())) {
    return new Date(nilai.getFullYear(), nilai.getMonth(), nilai.getDate(), 12, 0, 0);
  }
  const teks = normalisasiTeks_(nilai);
  if (!teks) return null;

  let tahun = null;
  let bulan = null;
  let hari = null;

  let cocok = teks.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (cocok) {
    tahun = Number(cocok[1]);
    bulan = Number(cocok[2]);
    hari = Number(cocok[3]);
  }

  if (!cocok) {
    cocok = teks.match(/^(\d{1,2})\/(\d{1,2})\/(\d{1,4})$/);
    if (cocok) {
      // Google Form memakai format bulan/hari/tahun.
      bulan = Number(cocok[1]);
      hari = Number(cocok[2]);
      tahun = Number(cocok[3]);
    }
  }

  if (!cocok) {
    const namaBulan = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    cocok = teks.match(/\b([A-Za-z]{3})[a-z]*\s+(\d{1,2})\s+(\d{4})/);
    if (cocok) {
      const posisi = namaBulan.indexOf(cocok[1].toLowerCase());
      if (posisi >= 0) {
        bulan = posisi + 1;
        hari = Number(cocok[2]);
        tahun = Number(cocok[3]);
      }
    }
  }

  if (!cocok || !tahun) return null;
  if (tahun < 100) tahun += tahun < 30 ? 2000 : 1900;
  if (tahun < 1900 || tahun > 2100) return null;
  if (bulan < 1 || bulan > 12 || hari < 1 || hari > 31) return null;

  const tanggal = new Date(tahun, bulan - 1, hari, 12, 0, 0);
  if (tanggal.getDate() !== hari || tanggal.getMonth() !== bulan - 1) return null;
  return tanggal;
}

/**
 * Hitung usia penuh dalam tahun.
 * @param {Date|string} tanggalLahir Tanggal lahir.
 * @param {Date=} acuan Tanggal acuan. Default hari ini.
 * @return {number|null} Usia, atau null bila tanggal tidak valid.
 */
function hitungUsia_(tanggalLahir, acuan) {
  const lahir = parseTanggalLahir_(tanggalLahir);
  if (!lahir) return null;
  const sekarang = acuan || new Date();
  let usia = sekarang.getFullYear() - lahir.getFullYear();
  const belumUlangTahun = sekarang.getMonth() < lahir.getMonth() ||
    (sekarang.getMonth() === lahir.getMonth() && sekarang.getDate() < lahir.getDate());
  if (belumUlangTahun) usia -= 1;
  return usia;
}

/**
 * Tentukan kelas dari usia. Dipakai untuk pratinjau kenaikan kelas.
 * @param {number|null} usia Usia dalam tahun.
 * @return {string} Nama kelas, atau string kosong bila usia tidak ada.
 */
function kelasDariUsia_(usia) {
  if (usia === null || usia === undefined) return '';
  if (usia < CONFIG.BATAS_USIA.PRA_REMAJA) return 'Pra Remaja';
  if (usia < CONFIG.BATAS_USIA.REMAJA) return 'Remaja';
  return 'Pra Nikah';
}

/**
 * Ambil ID file dari tautan Google Drive.
 * @param {string} tautan Tautan bentuk open?id=ID atau /d/ID.
 * @return {string} ID file, atau string kosong.
 */
function ekstrakFotoId_(tautan) {
  const teks = normalisasiTeks_(tautan);
  if (!teks) return '';
  let cocok = teks.match(/[?&]id=([\w-]{10,})/);
  if (!cocok) cocok = teks.match(/\/d\/([\w-]{10,})/);
  return cocok ? cocok[1] : '';
}

/**
 * Format nomor ID generus.
 * @param {number} nomor Nomor urut.
 * @return {string} Contoh: GNR-0001.
 */
function buatIdGenerus_(nomor) {
  return 'GNR-' + String(nomor).padStart(4, '0');
}

/**
 * Nomor tertinggi dari daftar ID yang ada.
 * @param {Array<string>} daftarId Daftar ID.
 * @return {number} Nomor tertinggi, 0 bila kosong.
 */
function nomorIdTertinggi_(daftarId) {
  let tertinggi = 0;
  daftarId.forEach(function (id) {
    const cocok = String(id || '').match(/(\d+)$/);
    if (cocok) tertinggi = Math.max(tertinggi, Number(cocok[1]));
  });
  return tertinggi;
}

/**
 * Peta nama kolom ke indeks.
 * @param {Array<string>} header Baris header.
 * @return {Object} Contoh: { Nama: 1, Email: 2 }.
 */
function headerIndex_(header) {
  const peta = {};
  header.forEach(function (nama, urutan) {
    peta[normalisasiTeks_(nama)] = urutan;
  });
  return peta;
}

/**
 * Baca nilai TRUE/FALSE dari sheet atau form.
 * @param {*} nilai Nilai mentah.
 * @param {*=} bawaan Nilai bila kosong. Default false.
 * @return {boolean|null} Nilai boolean, atau bawaan bila kosong.
 */
function bacaBoolean_(nilai, bawaan) {
  const kosong = nilai === null || nilai === undefined || normalisasiTeks_(nilai) === '';
  if (kosong) return bawaan === undefined ? false : bawaan;
  if (nilai === true || nilai === false) return nilai;
  const teks = String(nilai).trim().toUpperCase();
  return teks === 'TRUE' || teks === 'YA' || teks === '1';
}

/**
 * Ubah tanggal atau waktu menjadi teks ISO untuk dikirim ke klien.
 * @param {*} nilai Tanggal, teks tanggal, atau kosong.
 * @return {string} Teks ISO, atau string kosong.
 */
function formatWaktu_(nilai) {
  if (nilai === null || nilai === undefined || nilai === '') return '';
  const tanggal = nilai instanceof Date ? nilai : new Date(nilai);
  if (isNaN(tanggal.getTime())) return '';
  return tanggal.toISOString();
}

/**
 * Cegah teks dianggap formula saat ditulis ke Google Sheets.
 * Contoh: email yang diketik "=a@gmail.com" tetap tersimpan sebagai teks.
 * @param {*} nilai Teks mentah.
 * @return {string} Teks aman.
 */
function amanSel_(nilai) {
  const teks = normalisasiTeks_(nilai);
  return /^[=+\-@]/.test(teks) ? "'" + teks : teks;
}

/**
 * Tulis satu baris ke sheet log.
 * @param {string} aksi TAMBAH, UBAH, HAPUS, IMPORT, LOGIN, LOGIN_GAGAL.
 * @param {string} id ID generus terkait, boleh kosong.
 * @param {string} detail Keterangan singkat.
 * @param {string=} email Email pelaku dari sesi. Bila kosong, pakai akun efektif.
 */
function catatLog_(aksi, id, detail, email) {
  try {
    const sheet = getSheet_(CONFIG.SHEET.LOG);
    let pencatat = normalisasiEmail_(email);
    if (!pencatat) {
      try {
        pencatat = normalisasiEmail_(Session.getActiveUser().getEmail());
      } catch (err) {
        pencatat = '';
      }
    }
    if (!pencatat) pencatat = 'sistem';
    sheet.appendRow([new Date(), amanSel_(pencatat), aksi, id || '', amanSel_(detail)]);
  } catch (err) {
    Logger.log('Gagal menulis log: %s', err.message);
  }
}
