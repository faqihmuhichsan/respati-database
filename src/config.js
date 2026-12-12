/**
 * Konfigurasi terpusat aplikasi.
 * Nama konstanta: Inggris, nilai yang tampil ke user: Indonesia (di view).
 */
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const PKG = require(path.join(ROOT_DIR, 'package.json'));

const CONFIG = {
  APP_NAME: 'Database Respati',
  ORG_NAME: 'Muda-Mudi Daerah Purwokerto',
  APP_VERSION: process.env.APP_VERSION || (PKG && PKG.version) || '1.0.0',
  // Kontak Admin Respati untuk halaman lupa password. Boleh kosong.
  ADMIN_CONTACT: process.env.ADMIN_CONTACT || '',
  PORT: Number(process.env.PORT || 8080),
  HOST: '0.0.0.0',
  NODE_ENV: process.env.NODE_ENV || 'development',
  SESSION_SECRET: process.env.SESSION_SECRET || 'dev-secret-ganti-di-production',
  DB_PATH: process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.join(ROOT_DIR, 'data', 'data.db'),
  UPLOAD_DIR: process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : path.join(ROOT_DIR, 'data', 'uploads'),
  MAX_UPLOAD_BYTES: 2 * 1024 * 1024, // 2 MB
  ALLOWED_IMAGE_TYPES: ['image/jpeg', 'image/png', 'image/webp'],
  PAGE_SIZE_DEFAULT: 20,
  PAGE_SIZE_MAX: 200,

  ROLES: {
    SUPER_ADMIN: 'SUPER_ADMIN',
    ADMIN_DESA: 'ADMIN_DESA',
    ADMIN_KELOMPOK: 'ADMIN_KELOMPOK',
    VIEWER: 'VIEWER',
    GENERUS: 'GENERUS',
  },

  // QR acara berganti setiap jendela waktu ini (detik).
  PRESENSI_WINDOW_SECONDS: 30,

  // Kunci publik/pribadi untuk web push. Dibuat lewat scripts/buat-vapid.js
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY || '',
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY || '',
  VAPID_SUBJECT: process.env.VAPID_SUBJECT || 'mailto:respatidatabase@gmail.com',

  // Satu sumber label peran untuk semua halaman.
  ROLE_LABELS: {
    SUPER_ADMIN: 'Admin Respati',
    ADMIN_DESA: 'Admin Desa',
    ADMIN_KELOMPOK: 'Admin Kelompok',
    VIEWER: 'Viewer',
    GENERUS: 'Generus',
  },

  ACTIONS: {
    CREATE: 'TAMBAH',
    UPDATE: 'UBAH',
    DELETE: 'HAPUS',
    IMPORT: 'IMPORT',
    LOGIN: 'LOGIN',
    PRESENSI: 'PRESENSI',
  },

  TABLES: {
    GENERUS: 'generus',
    USERS: 'pengguna',
    REFS: 'referensi',
    LOG: 'log',
  },

  KELAS_ORDER: ['Pra Remaja', 'Remaja', 'Pra Nikah'],
  STATUS_OPTIONS: ['1 SMP', '2 SMP', '3 SMP', '1 SMA/SMK', '2 SMA/SMK', '3 SMA/SMK', 'Kuliah', 'Bekerja', 'Lainnya'],
  GENDER_OPTIONS: ['Laki-Laki', 'Perempuan'],
  DESA_LIST: ['Timur 1', 'Timur 2', 'Utara', 'Selatan 1', 'Selatan 2', 'Barat'],
  // Kelompok beserta desa induknya (dari data awal 413 generus)
  KELOMPOK_LIST: [
    { desa: 'Timur 1', kelompok: 'Jaut 1' },
    { desa: 'Timur 1', kelompok: 'Jaut 2' },
    { desa: 'Timur 1', kelompok: 'Kaliabang' },
    { desa: 'Timur 1', kelompok: 'Kalijaha' },
    { desa: 'Timur 1', kelompok: 'Sebar' },
    { desa: 'Timur 1', kelompok: 'Semur' },
    { desa: 'Timur 1', kelompok: 'Sitinggil' },
    { desa: 'Timur 2', kelompok: 'Kaliori' },
    { desa: 'Timur 2', kelompok: 'Kedunggede' },
    { desa: 'Timur 2', kelompok: 'Somagede' },
    { desa: 'Utara', kelompok: 'Arca' },
    { desa: 'Utara', kelompok: 'Ciberem' },
    { desa: 'Utara', kelompok: 'Roudlotul Jannah' },
    { desa: 'Utara', kelompok: 'Senopati' },
    { desa: 'Utara', kelompok: 'Sumampir 1' },
    { desa: 'Utara', kelompok: 'Sumampir 2' },
    { desa: 'Selatan 1', kelompok: 'Al-Mubarak' },
    { desa: 'Selatan 1', kelompok: 'Baitul Ikhsan' },
    { desa: 'Selatan 1', kelompok: 'Baitul Muslim' },
    { desa: 'Selatan 1', kelompok: 'Baiturrohman' },
    { desa: 'Selatan 2', kelompok: 'Kebasen' },
    { desa: 'Selatan 2', kelompok: 'Menganti' },
    { desa: 'Selatan 2', kelompok: 'Notog' },
    { desa: 'Selatan 2', kelompok: 'Rawalo 1' },
    { desa: 'Selatan 2', kelompok: 'Rawalo 2' },
    { desa: 'Barat', kelompok: 'Cilongok' },
    { desa: 'Barat', kelompok: 'Kaliputih' },
    { desa: 'Barat', kelompok: 'Pejogol' },
    { desa: 'Barat', kelompok: 'Purwokerto Barat' },
    { desa: 'Barat', kelompok: 'Tawakal' },
  ],
};

module.exports = { CONFIG, ROOT_DIR };
