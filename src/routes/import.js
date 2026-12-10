const express = require('express');
const multer = require('multer');
const { CONFIG } = require('../config');
const { requireAuth, requireManageData, setFlash } = require('../middleware/auth');
const { getDb } = require('../db');
const { getReference, resetReferenceCache } = require('../services/generusService');
const {
  trimStr,
  normalizeSpaces,
  normalizeEmail,
  toISODate,
  toTitleCase,
  calcAge,
  nowIso,
  extractDriveFileId,
} = require('../utils/helpers');

const router = express.Router();

const KOLOM = {
  id: ['id', 'norek', 'no', 'kode'],
  nama: ['nama', 'nama_lengkap', 'fullname', 'nama generus'],
  email: ['email'],
  tempatLahir: ['tempat_lahir', 'tempat lahir', 'ttl', 'tempat'],
  tanggalLahir: ['tanggal_lahir', 'tanggal lahir', 'lahir', 'dob', 'birthdate'],
  jenisKelamin: ['jenis_kelamin', 'jenis kelamin', 'jk', 'gender'],
  status: ['status'],
  kelas: ['kelas'],
  desa: ['desa'],
  kelompok: ['kelompok', 'gugus'],
  noHP: ['no_hp', 'no hp', 'nohp', 'phone', 'nomor_hp'],
  keterampilan: ['keterampilan', 'hobi', 'skill', 'hobby'],
  catatan: ['catatan', 'notes'],
  fotoLink: ['foto_link', 'link foto', 'foto', 'foto google drive', 'fotodrive'],
};

const LIMIT_UPLOAD = 20 * 1024 * 1024;

function normalNama(isi) {
  return String(isi || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Cari kolom berdasarkan nama. Bisa lebih dari satu kata yang sama. */
function indeksKolom(baris) {
  const hasil = {};
  for (const [kunci, nama] of Object.entries(KOLOM)) {
    for (const namaKolom of nama) {
      const idx = baris.findIndex((c) => normalNama(c) === namaKolom);
      if (idx >= 0 && !(kunci in hasil)) hasil[kunci] = idx;
    }
  }
  return hasil;
}

/** Tanggal bisa Date, string, atau angka serial Excel. */
function tanggalDari(selain) {
  if (selain === null || selain === undefined || selain === '') return '';
  if (selain instanceof Date && !Number.isNaN(selain.getTime())) {
    return `${selain.getFullYear()}-${String(selain.getMonth() + 1).padStart(2, '0')}-${String(selain.getDate()).padStart(2, '0')}`;
  }
  if (typeof selain === 'number' && selain > 20000 && selain < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + selain * 86400000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  return toISODate(String(selain)) || '';
}

/** Simpan sesuai file. ID bertanda "GNR-..." diterima. */
function normalisasiData(daftar, hasil, idDariFile) {
  const db = getDb();
  const dibuat = [];
  const duplikat = [];
  const salah = [];
  const ref = getReference();

  for (let i = 0; i < daftar.length; i += 1) {
    const excel = daftar[i];
    if (!excel || Object.values(excel).every((v) => v === null || v === '' || v === undefined)) continue;
    const isi = {};
    for (const [kunci, idx] of Object.entries(hasil)) {
      if (idx < 0 || idx >= Object.keys(excel).length) continue;
      isi[kunci] = excel[idx];
    }
    const nama = toTitleCase(trimStr(isi.nama));
    if (!nama) {
      salah.push(`Baris ${i + 2}: nama kosong.`);
      continue;
    }
    const tanggal = tanggalDari(isi.tanggalLahir);
    const usia = calcAge(tanggal);
    if (!tanggal || usia === null || usia < 5 || usia > 100) {
      salah.push(`Baris ${i + 2} (${nama}): tanggal lahir tidak wajar: ${tanggal || 'kosong'}.`);
      continue;
    }
    const data = {
      id: idDariFile ? trimStr(isi.id) : null,
      nama,
      email: normalizeEmail(trimStr(isi.email)),
      tempatLahir: toTitleCase(trimStr(isi.tempatLahir)),
      tanggalLahir: tanggal,
      jenisKelamin: normalizeSpaces(trimStr(isi.jenisKelamin)),
      status: normalizeSpaces(trimStr(isi.status)),
      kelas: normalizeSpaces(trimStr(isi.kelas)),
      desa: normalizeSpaces(trimStr(isi.desa)),
      kelompok: normalizeSpaces(trimStr(isi.kelompok)),
      noHP: trimStr(isi.noHP),
      keterampilan: trimStr(isi.keterampilan),
      catatan: trimStr(isi.catatan),
      fotoLink: trimStr(isi.fotoLink),
      aktif: true,
    };

    const pesan = [];
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) pesan.push('email tidak format');
    if (data.jenisKelamin && !ref.JENIS_KELAMIN.includes(data.jenisKelamin)) pesan.push(`jenis kelamin "${data.jenisKelamin}"`);
    if (data.status && !ref.STATUS.includes(data.status)) pesan.push(`status "${data.status}"`);
    if (data.kelas && !ref.KELAS.includes(data.kelas)) pesan.push(`kelas "${data.kelas}"`);
    if (data.desa && !ref.DESA.includes(data.desa)) pesan.push(`desa "${data.desa}"`);
    if (data.kelompok && !ref.KELOMPOK.includes(data.kelompok)) pesan.push(`kelompok "${data.kelompok}"`);
    if (data.kelompok && data.desa && ref.KELOMPOK_INDUK[data.kelompok] && ref.KELOMPOK_INDUK[data.kelompok] !== data.desa) {
      pesan.push(`kelompok ${data.kelompok} bukan dari desa ${data.desa}`);
    }
    if (pesan.length) {
      salah.push(`Baris ${i + 2} (${nama}): ${pesan.join(', ')}.`);
      continue;
    }
    if (data.id) {
      const ada = db.prepare('SELECT id, nama FROM generus WHERE id = ?').get(data.id);
      if (ada) duplikat.push(`${ada.nama} sudah ada dengan ID ${ada.id}.`);
    } else {
      const cari = db
        .prepare('SELECT id, nama FROM generus WHERE lower(nama) = lower(?) AND tanggal_lahir = ? LIMIT 1')
        .get(nama, tanggal);
      if (cari) duplikat.push(`Nama dan tanggal lahir sama dengan ${cari.nama} (${cari.id}).`);
    }
    dibuat.push(data);
  }

  // ID dibuat otomatis dari data yang tersimpan.
  let nomor = db.prepare('SELECT MAX(CAST(SUBSTR(id, 5) AS INTEGER)) AS m FROM generus').get().m || 0;
  for (const item of dibuat) {
    if (!item.id) {
      nomor += 1;
      item.id = `GNR-${String(nomor).padStart(4, '0')}`;
    } else {
      const n = Number(String(item.id).replace(/\D/g, '')) || 0;
      if (n > nomor) nomor = n;
    }
  }
  return { dibuat, duplikat, salah };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMIT_UPLOAD, files: 1 },
  fileFilter: (req, file, cb) => {
    const tipe = String(file.mimetype || '');
    const nama = String(file.originalname || '').toLowerCase();
    if (tipe === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || nama.endsWith('.xlsx') || nama.endsWith('.xls')) return cb(null, true);
    return cb(new Error('File harus Excel .xlsx atau .xls.'));
  },
});

/** Baca file: ambil lembar yang memuat kolom Nama. */
function bacaFile(buffer) {
  const XLSX = require('xlsx');
  const buku = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  if (!buku.SheetNames.length) throw new Error('File tidak punya lembar data.');
  for (const lembar of buku.SheetNames) {
    const daftar = XLSX.utils.sheet_to_json(buku.Sheets[lembar], { defval: '' });
    if (!daftar.length) continue;
    const hasil = indeksKolom(Object.keys(daftar[0]));
    if (hasil.nama === undefined) continue;
    return { daftar, hasil, namaLembar: lembar };
  }
  throw new Error('Kolom "Nama" tidak ditemukan. Buat kolom bernama Nama.');
}


router.get('/import', requireAuth, requireManageData, (req, res) => {
  const db = getDb();
  const jumlahData = db.prepare('SELECT COUNT(*) AS c FROM generus').get().c;
  return res.render('generus/import', {
    title: 'Import Data Generus',
    jumlahData,
    pesan: null,
  });
});





router.get('/import', requireAuth, requireManageData, (req, res) => {
  const db = getDb();
  const jumlahData = db.prepare('SELECT COUNT(*) AS c FROM generus').get().c;
  return res.render('generus/import', {
    title: 'Import Data Generus',
    jumlahData,
    pesan: null,
  });
});










router.post('/import', requireAuth, requireManageData, upload.single('file'), (req, res) => {
  const db = getDb();
  try {
    if (!req.file) throw new Error('Pilih file Excel .xlsx atau .xls.');
    const cara = String(req.body.cara || 'tambah');
    const { daftar, hasil, namaLembar } = bacaFile(req.file.buffer);
    const { dibuat, duplikat, salah } = normalisasiData(daftar, hasil, cara === 'ganti');

    let masuk = 0;
    if (cara === 'ganti') {
      db.prepare('DELETE FROM presensi').run();
      db.prepare('DELETE FROM izin').run();
      db.prepare('DELETE FROM generus').run();
      resetReferenceCache();
    }
    const simpan = db.prepare(
      `INSERT INTO generus (id, nama, email, tempat_lahir, tanggal_lahir, jenis_kelamin, status,
        kelas, desa, kelompok, foto_path, foto_id, no_hp, aktif, catatan, keterampilan,
        kemungkinan_duplikat, dibuat_pada, diubah_pada, diubah_oleh)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 1, ?, ?, 0, ?, ?, ?)`
    );
    const tx = db.transaction(() => {
      for (const item of dibuat) {
        simpan.run(
          item.id, item.nama, item.email, item.tempatLahir, item.tanggalLahir,
          item.jenisKelamin, item.status, item.kelas, item.desa, item.kelompok,
          extractDriveFileId(item.fotoLink), item.noHP, item.catatan,
          nowIso(), nowIso(), res.locals.currentUser.email
        );
        masuk += 1;
      }
    });
    tx();

    const ringkas = [
      `Data ${masuk} baris dari ${req.file.originalname} (${namaLembar}) disimpan.`,
      cara === 'ganti' ? 'Semua data lama diganti.' : '',
      duplikat.length ? `${duplikat.length} baris sudah ada, tidak masuk lagi.` : '',
      salah.length ? `${salah.length} baris tidak wajar, tidak masuk.` : '',
    ].filter(Boolean).join(' ');
    setFlash(req, 'success', ringkas);
    console.info('Import', req.file.originalname, { cara, masuk, duplikat, salah: salah.slice(0, 20) });
    return res.redirect('/generus');
  } catch (err) {
    setFlash(req, 'danger', err.message || 'Gagal mengimpor file.');
    return res.redirect('/import');
  }
});











module.exports = router;
