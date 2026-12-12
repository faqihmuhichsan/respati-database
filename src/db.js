/**
 * Koneksi SQLite + migrasi skema.
 * DB disimpan di file (lokal ./data/data.db, Fly /data/data.db).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const { CONFIG } = require('./config');

let db;

function getDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(CONFIG.DB_PATH), { recursive: true });
  fs.mkdirSync(CONFIG.UPLOAD_DIR, { recursive: true });
  db = new Database(CONFIG.DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  seedReferenceData(db);
  return db;
}

function migrate(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS generus (
      id TEXT PRIMARY KEY,
      nama TEXT NOT NULL,
      email TEXT,
      tempat_lahir TEXT,
      tanggal_lahir TEXT,
      jenis_kelamin TEXT,
      status TEXT,
      kelas TEXT,
      desa TEXT,
      kelompok TEXT,
      foto_id TEXT,
      foto_path TEXT,
      no_hp TEXT,
      aktif INTEGER NOT NULL DEFAULT 1,
      catatan TEXT,
      kemungkinan_duplikat INTEGER NOT NULL DEFAULT 0,
      dibuat_pada TEXT NOT NULL,
      diubah_pada TEXT NOT NULL,
      diubah_oleh TEXT
    );

    CREATE TABLE IF NOT EXISTS pengguna (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      nama TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      peran TEXT NOT NULL,
      desa TEXT,
      kelompok TEXT,
      aktif INTEGER NOT NULL DEFAULT 1,
      dibuat_pada TEXT NOT NULL,
      diubah_pada TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS referensi (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kategori TEXT NOT NULL,
      nilai TEXT NOT NULL,
      parent TEXT,
      urutan INTEGER NOT NULL DEFAULT 0,
      aktif INTEGER NOT NULL DEFAULT 1,
      UNIQUE(kategori, nilai, parent)
    );

    CREATE TABLE IF NOT EXISTS log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      waktu TEXT NOT NULL,
      email TEXT,
      aksi TEXT NOT NULL,
      target_id TEXT,
      detail TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_generus_nama ON generus(nama);
    CREATE INDEX IF NOT EXISTS idx_generus_desa_kelompok ON generus(desa, kelompok);
    CREATE INDEX IF NOT EXISTS idx_generus_aktif ON generus(aktif);
    CREATE INDEX IF NOT EXISTS idx_generus_email ON generus(email);
    CREATE INDEX IF NOT EXISTS idx_generus_tgl ON generus(tanggal_lahir);
    CREATE INDEX IF NOT EXISTS idx_log_waktu ON log(waktu);
    CREATE INDEX IF NOT EXISTS idx_log_target ON log(target_id);

    CREATE TABLE IF NOT EXISTS acara (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nama TEXT NOT NULL,
      tanggal TEXT NOT NULL,
      jam_mulai TEXT,
      lokasi TEXT,
      desa TEXT,
      kelompok TEXT,
      aktif INTEGER NOT NULL DEFAULT 1,
      dibuat_pada TEXT NOT NULL,
      dibuat_oleh TEXT
    );

    CREATE TABLE IF NOT EXISTS presensi (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      acara_id INTEGER NOT NULL,
      generus_id TEXT NOT NULL,
      waktu TEXT NOT NULL,
      metode TEXT NOT NULL DEFAULT 'MANDIRI',
      dicatat_oleh TEXT,
      UNIQUE(acara_id, generus_id),
      FOREIGN KEY (acara_id) REFERENCES acara(id) ON DELETE CASCADE,
      FOREIGN KEY (generus_id) REFERENCES generus(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_presensi_acara ON presensi(acara_id);
    CREATE INDEX IF NOT EXISTS idx_presensi_generus ON presensi(generus_id);

    -- Izin tidak hadir: diajukan generus, disahkan Admin Respati.
    CREATE TABLE IF NOT EXISTS izin (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      acara_id INTEGER NOT NULL,
      generus_id TEXT NOT NULL,
      alasan TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'MENUNGGU',
      waktu TEXT NOT NULL,
      diverifikasi_oleh TEXT,
      diverifikasi_pada TEXT,
      UNIQUE(acara_id, generus_id),
      FOREIGN KEY (acara_id) REFERENCES acara(id) ON DELETE CASCADE,
      FOREIGN KEY (generus_id) REFERENCES generus(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_izin_acara ON izin(acara_id);
    CREATE INDEX IF NOT EXISTS idx_izin_generus ON izin(generus_id);

    -- Langganan push notifikasi HP per generus (web push).
    CREATE TABLE IF NOT EXISTS push_langganan (
      endpoint TEXT PRIMARY KEY,
      generus_id TEXT NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      dibuat_pada TEXT NOT NULL,
      terakhir_dipakai TEXT,
      FOREIGN KEY (generus_id) REFERENCES generus(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_push_generus ON push_langganan(generus_id);

    -- Catatan pengingat yang sudah dikirim, supaya tidak terkirim dua kali.
    CREATE TABLE IF NOT EXISTS push_terkirim (
      acara_id INTEGER NOT NULL,
      generus_id TEXT NOT NULL,
      jenis TEXT NOT NULL,
      waktu_kirim TEXT NOT NULL,
      PRIMARY KEY (acara_id, generus_id, jenis),
      FOREIGN KEY (acara_id) REFERENCES acara(id) ON DELETE CASCADE,
      FOREIGN KEY (generus_id) REFERENCES generus(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_push_terkirim_acara ON push_terkirim(acara_id);

    -- Catatan notifikasi dalam aplikasi untuk akun generus.
    -- Isinya datang dari pengingat acara dan dari status kehadiran, bukan dari pesan langsung pengurus.
    CREATE TABLE IF NOT EXISTS notifikasi (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      generus_id TEXT NOT NULL,
      jenis TEXT NOT NULL,
      judul TEXT NOT NULL,
      isi TEXT NOT NULL,
      tautan TEXT,
      waktu TEXT NOT NULL,
      dibaca INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (generus_id) REFERENCES generus(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_notifikasi_generus_waktu ON notifikasi(generus_id, waktu DESC);
    CREATE INDEX IF NOT EXISTS idx_notifikasi_baca ON notifikasi(generus_id, dibaca) WHERE dibaca = 0;
  `);

  // Kolom baru untuk database lama: tambah hanya bila belum ada.
  const columns = database.prepare('PRAGMA table_info(generus)').all().map((col) => col.name);
  if (!columns.includes('kemungkinan_duplikat')) {
    database.exec('ALTER TABLE generus ADD COLUMN kemungkinan_duplikat INTEGER NOT NULL DEFAULT 0');
  }
  if (!columns.includes('keterampilan')) {
    database.exec('ALTER TABLE generus ADD COLUMN keterampilan TEXT');
  }
  if (!columns.includes('qr_token')) {
    database.exec('ALTER TABLE generus ADD COLUMN qr_token TEXT');
  }

  // Akun generus memakai username (ID generus), bukan email.
  const userColumns = database.prepare('PRAGMA table_info(pengguna)').all().map((col) => col.name);
  if (!userColumns.includes('username')) {
    database.exec('ALTER TABLE pengguna ADD COLUMN username TEXT');
  }
  if (!userColumns.includes('generus_id')) {
    database.exec('ALTER TABLE pengguna ADD COLUMN generus_id TEXT');
  }
  // 1 = masih memakai password awal, 0 = sudah diganti, NULL = belum diperiksa.
  if (!userColumns.includes('password_bawaan')) {
    database.exec('ALTER TABLE pengguna ADD COLUMN password_bawaan INTEGER');
  }
  database.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pengguna_username ON pengguna(username);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pengguna_generus ON pengguna(generus_id);
  `);

  // Jam mulai acara (opsional). Dipakai untuk pengingat 1 jam sebelum acara.
  const acaraColumns = database.prepare('PRAGMA table_info(acara)').all().map((col) => col.name);
  if (!acaraColumns.includes('jam_mulai')) {
    database.exec('ALTER TABLE acara ADD COLUMN jam_mulai TEXT');
  }
  // Lingkup acara: kosong = acara daerah (semua generus).
  // Desa terisi = acara desa. Desa dan kelompok terisi = acara kelompok.
  if (!acaraColumns.includes('desa')) {
    database.exec('ALTER TABLE acara ADD COLUMN desa TEXT');
  }
  if (!acaraColumns.includes('kelompok')) {
    database.exec('ALTER TABLE acara ADD COLUMN kelompok TEXT');
  }

  // Catatan pengesah izin (opsional).
  const izinColumns = database.prepare('PRAGMA table_info(izin)').all().map((col) => col.name);
  if (!izinColumns.includes('catatan')) {
    database.exec('ALTER TABLE izin ADD COLUMN catatan TEXT');
  }
  // Simpan nama pengesah, bukan email, agar tampilan lebih jelas.
  database.exec(`
    UPDATE izin
    SET diverifikasi_oleh = (SELECT p.nama FROM pengguna p WHERE p.email = izin.diverifikasi_oleh)
    WHERE diverifikasi_oleh IS NOT NULL
      AND EXISTS (SELECT 1 FROM pengguna p WHERE p.email = izin.diverifikasi_oleh)
  `);

  // Migrasi kelompok Sumampir -> Sumampir 1 + Sumampir 2.
  database.exec("UPDATE generus SET kelompok = 'Sumampir 1' WHERE kelompok = 'Sumampir'");
  database.exec("UPDATE pengguna SET kelompok = 'Sumampir 1' WHERE kelompok = 'Sumampir'");
  database.exec("UPDATE referensi SET nilai = 'Sumampir 1' WHERE kategori = 'KELOMPOK' AND nilai = 'Sumampir'");
  database.exec("INSERT OR IGNORE INTO referensi (kategori, nilai, parent, urutan, aktif) VALUES ('KELOMPOK', 'Sumampir 2', 'Utara', 999, 1)");

  // Bidang tambahan: field dinamis yang bisa dikelola super admin.
  database.exec(`
    CREATE TABLE IF NOT EXISTS bidang_tambahan (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nama TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      tipe TEXT NOT NULL DEFAULT 'teks',
      urutan INTEGER NOT NULL DEFAULT 0,
      aktif INTEGER NOT NULL DEFAULT 1,
      boleh_lokal INTEGER NOT NULL DEFAULT 0,
      dibuat_pada TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS nilai_tambahan (
      generus_id TEXT NOT NULL,
      bidang_id INTEGER NOT NULL,
      nilai TEXT,
      PRIMARY KEY (generus_id, bidang_id),
      FOREIGN KEY (generus_id) REFERENCES generus(id) ON DELETE CASCADE,
      FOREIGN KEY (bidang_id) REFERENCES bidang_tambahan(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_nilai_tambahan_generus ON nilai_tambahan(generus_id);
  `);

  // Field bawaan formulir generus: bisa diubah label, urutan, aktif, dan izin admin lokal.
  database.exec(`
    CREATE TABLE IF NOT EXISTS field_form (
      kunci TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      tipe TEXT NOT NULL DEFAULT 'teks',
      urutan INTEGER NOT NULL DEFAULT 0,
      aktif INTEGER NOT NULL DEFAULT 1,
      wajib INTEGER NOT NULL DEFAULT 0,
      boleh_lokal INTEGER NOT NULL DEFAULT 1
    );
  `);
  const jumlahField = database.prepare('SELECT COUNT(*) AS c FROM field_form').get().c;
  if (jumlahField === 0) {
    const seeds = [
      ['nama', 'Nama', 'teks', 1, 1, 1, 1],
      ['email', 'Email', 'teks', 2, 1, 0, 1],
      ['tempatLahir', 'Tempat lahir', 'teks', 3, 1, 0, 1],
      ['tanggalLahir', 'Tanggal lahir', 'tanggal', 4, 1, 1, 1],
      ['jenisKelamin', 'Jenis kelamin', 'pilihan', 5, 1, 0, 1],
      ['kelas', 'Kelas', 'pilihan', 6, 1, 0, 1],
      ['status', 'Status', 'pilihan', 7, 1, 0, 1],
      ['desa', 'Desa', 'pilihan', 8, 1, 0, 1],
      ['kelompok', 'Kelompok', 'pilihan', 9, 1, 0, 1],
      ['keterampilan', 'Hobi / Keterampilan', 'teks', 10, 1, 0, 1],
      ['noHP', 'No HP', 'teks', 11, 1, 0, 1],
      ['foto', 'Foto', 'file', 12, 1, 0, 1],
      ['fotoLink', 'Atau link foto Google Drive', 'teks', 13, 1, 0, 1],
      ['catatan', 'Catatan', 'teks', 14, 1, 0, 1],
      ['aktif', 'Aktif', 'cek', 15, 1, 0, 1],
    ];
    const ins = database.prepare('INSERT OR IGNORE INTO field_form (kunci, label, tipe, urutan, aktif, wajib, boleh_lokal) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const tx = database.transaction(() => { for (const s of seeds) ins.run(...s); });
    tx();
  }

  // Formulir aspirasi/data untuk admin: tabel formulir dan pertanyaan.
  database.exec(`
    CREATE TABLE IF NOT EXISTS formulir (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      judul TEXT NOT NULL,
      deskripsi TEXT,
      jenis TEXT NOT NULL DEFAULT 'aspirasi',
      desa TEXT,
      kelompok TEXT,
      pembuat_id INTEGER,
      aktif INTEGER NOT NULL DEFAULT 1,
      waktu_buat TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS formulir_pertanyaan (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      formulir_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      tipe TEXT NOT NULL DEFAULT 'teks',
      opsi TEXT,
      wajib INTEGER NOT NULL DEFAULT 0,
      urutan INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (formulir_id) REFERENCES formulir(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS formulir_jawaban (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      formulir_id INTEGER NOT NULL,
      generus_id TEXT NOT NULL,
      waktu TEXT NOT NULL,
      balasan TEXT,
      FOREIGN KEY (formulir_id) REFERENCES formulir(id) ON DELETE CASCADE,
      FOREIGN KEY (generus_id) REFERENCES generus(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS formulir_jawaban_detail (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      jawaban_id INTEGER NOT NULL,
      pertanyaan_id INTEGER NOT NULL,
      nilai TEXT,
      FOREIGN KEY (jawaban_id) REFERENCES formulir_jawaban(id) ON DELETE CASCADE,
      FOREIGN KEY (pertanyaan_id) REFERENCES formulir_pertanyaan(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_formulir_jawaban_form ON formulir_jawaban(formulir_id);
  `);

  // Kolom balasan pada jawaban formulir (untuk generus membalas).
  const jawabanColumns = database.prepare('PRAGMA table_info(formulir_jawaban)').all().map((col) => col.name);
  if (!jawabanColumns.includes('balasan')) {
    database.exec('ALTER TABLE formulir_jawaban ADD COLUMN balasan TEXT');
  }

  // Setiap generus butuh token QR tetap untuk presensi.
  const tanpaToken = database.prepare("SELECT id FROM generus WHERE COALESCE(qr_token, '') = ''").all();
  if (tanpaToken.length) {
    const isi = database.prepare('UPDATE generus SET qr_token = ? WHERE id = ?');
    const tx = database.transaction(() => {
      for (const row of tanpaToken) isi.run(crypto.randomBytes(9).toString('hex'), row.id);
    });
    tx();
  }
}

function seedReferenceData(database) {
  const count = database.prepare('SELECT COUNT(*) AS c FROM referensi').get().c;
  if (count > 0) return;

  const insert = database.prepare(
    'INSERT OR IGNORE INTO referensi (kategori, nilai, parent, urutan, aktif) VALUES (?, ?, ?, ?, 1)'
  );
  const tx = database.transaction(() => {
    CONFIG.DESA_LIST.forEach((v, i) => insert.run('DESA', v, null, i + 1));
    CONFIG.KELOMPOK_LIST.forEach((v, i) => insert.run('KELOMPOK', v.kelompok, v.desa, i + 1));
    CONFIG.KELAS_ORDER.forEach((v, i) => insert.run('KELAS', v, null, i + 1));
    CONFIG.STATUS_OPTIONS.forEach((v, i) => insert.run('STATUS', v, null, i + 1));
    CONFIG.GENDER_OPTIONS.forEach((v, i) => insert.run('JENIS_KELAMIN', v, null, i + 1));
  });
  tx();
}

function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = { getDb, closeDb };
