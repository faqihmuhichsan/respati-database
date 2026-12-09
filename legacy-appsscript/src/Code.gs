/**
 * Code.gs — konfigurasi pusat, routing web app, dan helper spreadsheet.
 *
 * Aturan penulisan: nama fungsi dan variabel Bahasa Indonesia, komentar Bahasa Indonesia.
 * Semua nama sheet, kolom, dan key properti dikumpulkan di CONFIG.
 */

/** Konfigurasi pusat aplikasi. */
const CONFIG = Object.freeze({
  APP_NAME: 'Database Generus Daerah Purwokerto',
  VERSI: '1.0.0',

  /** Key Script Properties. Jangan pernah menulis ID langsung di kode. */
  PROP: Object.freeze({
    SPREADSHEET_ID: 'SPREADSHEET_ID',
    FOTO_FOLDER_ID: 'FOTO_FOLDER_ID'
  }),

  /** Nama sheet. */
  SHEET: Object.freeze({
    GENERUS: 'generus',
    PENGGUNA: 'pengguna',
    REFERENSI: 'referensi',
    LOG: 'log'
  }),

  /** Urutan kolom tiap sheet. Jangan ubah urutan setelah data ada. */
  KOLOM: Object.freeze({
    GENERUS: Object.freeze([
      'ID', 'Nama', 'Email', 'TempatLahir', 'TanggalLahir', 'JenisKelamin',
      'Status', 'Kelas', 'Desa', 'Kelompok', 'FotoID', 'NoHP', 'Aktif',
      'Catatan', 'KemungkinanDuplikat', 'DibuatPada', 'DiubahPada', 'DiubahOleh'
    ]),
    PENGGUNA: Object.freeze([
      'Email', 'Nama', 'Peran', 'Desa', 'Kelompok', 'Aktif', 'KodeAkses',
      'SesiVersi'
    ]),
    REFERENSI: Object.freeze([
      'Jenis', 'Nilai', 'Induk', 'Urutan', 'Aktif'
    ]),
    LOG: Object.freeze([
      'Waktu', 'Email', 'Aksi', 'ID', 'Detail'
    ])
  }),

  /** Jenis nilai di sheet referensi. */
  REFERENSI: Object.freeze({
    DESA: 'DESA',
    KELOMPOK: 'KELOMPOK',
    STATUS: 'STATUS',
    KELAS: 'KELAS',
    JENIS_KELAMIN: 'JENIS_KELAMIN'
  }),

  /** Peran pengguna. */
  PERAN: Object.freeze({
    SUPER_ADMIN: 'SUPER_ADMIN',
    ADMIN_DESA: 'ADMIN_DESA',
    ADMIN_KELOMPOK: 'ADMIN_KELOMPOK',
    VIEWER: 'VIEWER'
  }),

  /** Batas usia untuk kenaikan kelas. usia < 15 Pra Remaja, < 19 Remaja, sisanya Pra Nikah. */
  BATAS_USIA: Object.freeze({
    PRA_REMAJA: 15,
    REMAJA: 19
  }),

  /** Batas ukuran foto yang boleh diunggah (byte). */
  BATAS_FOTO_BYTE: 2 * 1024 * 1024
});

/**
 * Titik masuk web app.
 * @param {Object} e Parameter request.
 * @return {HtmlOutput} Halaman aplikasi.
 */
function doGet(e) {
  const template = HtmlService.createTemplateFromFile('index');
  return template.evaluate()
    .setTitle(CONFIG.APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Mengambil isi file HTML untuk template.
 * @param {string} nama Nama file tanpa .html.
 * @return {string} Isi file.
 */
function include(nama) {
  return HtmlService.createHtmlOutputFromFile(nama).getContent();
}

/**
 * Script Properties.
 * @return {Properties} Objek properti.
 */
function getProps_() {
  return PropertiesService.getScriptProperties();
}

/**
 * Spreadsheet database.
 * @return {Spreadsheet} Spreadsheet aktif aplikasi.
 */
function getSpreadsheet_() {
  const id = getProps_().getProperty(CONFIG.PROP.SPREADSHEET_ID);
  if (!id) {
    throw new Error('Database belum disiapkan. Jalankan fungsi setupDatabase() dulu.');
  }
  return SpreadsheetApp.openById(id);
}

/**
 * Satu sheet berdasarkan nama.
 * @param {string} nama Nama sheet.
 * @return {Sheet} Sheet yang diminta.
 */
function getSheet_(nama) {
  const sheet = getSpreadsheet_().getSheetByName(nama);
  if (!sheet) {
    throw new Error('Sheet "' + nama + '" tidak ada. Jalankan setupDatabase() dulu.');
  }
  return sheet;
}
