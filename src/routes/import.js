'use strict';
const path = require('path');
const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const { getDb } = require('../db');
const { setFlash } = require('../middleware/auth');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

const NAMA_KOLOM = {
  nokartu: ['nokartu', 'no kartu', 'noktp', 'id'],
  nma: ['nama', 'nma', 'nama lengkap'],
  nmtlahir: ['nmtlahir', 'tempat lahir', 'nmmlahir'],
  tglahir: ['tglahir', 'tanggal lahir', 'tgl lahir', 'tgllahir', 'birthdate'],
  jk: ['jk', 'jenis kelamin', 'kelamin'],
  telpon: ['telpon', 'no hp', 'nohp', 'telepon', 'no telpon'],
  aktpas: ['aktpas', 'no aktpas', 'no ktp'],
  aktp: ['aktp', 'no aktp'],
  kelurahan: ['kelurahan', 'kel', 'kelurahan/desa'],
  kecamatan: ['kecamatan', 'kec'],
  kabupaten: ['kabupaten', 'kab'],
  provinsi: ['provinsi', 'prov'],
  foto: ['foto', 'f'],
  bloblokasi: ['bloblokasi', 'lokasi'],
  blokpr: ['blokpr', 'blok pr'],
  blokno: ['blokno', 'blok no'],
  blokkab: ['blokkab', 'blok kab'],
  blokno2: ['blokno2', 'blok no 2'],
  aktivasi: ['aktivasi', 'aktif'],
};

function normalisasiData(barisMesra, kolom) {
  const ambil = (nama) => {
    const ind = kolom[nama];
    if (ind === undefined || ind === null) return '';
    const v = barisMesra[ind];
    if (v === null || v === undefined) return '';
    return v.toString().trim();
  };

  let tglahir = ambil('tglahir');
  let tempat = ambil('nmtlahir');

  // Tanggal bisa berupa angka Excel (hari sejak 1900) atau teks.
  if (/^\d{5}$/.test(tglahir)) {
    const angka = Number(tglahir);
    if (angka > 20000 && angka < 60000) {
      const d = new Date(Date.UTC(1899, 11, 30 + angka));
      tglahir = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(tglahir)) {
    const [y, m, d] = tglahir.split('-');
    tglahir = `${d}/${m}/${y}`;
  }

  return {
    nokartu: ambil('nokartu'),
    nma: ambil('nma'),
    nmtlahir: tempat,
    tglahir,
    jk: ambil('jk'),
    telpon: ambil('telpon'),
    aktpas: ambil('aktpas'),
    aktp: ambil('aktp'),
    kelurahan: ambil('kelurahan'),
    kecamatan: ambil('kecamatan'),
    kabupaten: ambil('kabupaten'),
    provinsi: ambil('provinsi'),
    foto: ambil('foto'),
    bloblokasi: ambil('bloblokasi'),
    blokpr: ambil('blokpr'),
    blokno: ambil('blokno'),
    blokkab: ambil('blokkab'),
    blokno2: ambil('blokno2'),
    aktivasi: ambil('aktivasi'),
  };
}

function bacaFile(buffer, namaFile) {
  const buku = XLSX.read(Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer), { type: 'buffer', raw: true });
  if (!buku.SheetNames.length) throw new Error('File tanpa lembar kerja.');

  const lembar = buku.Sheets[buku.SheetNames[0]];
  const data = XLSX.utils.sheet_to_json(lembar, { header: 1 });
  if (!data.length) return { baris: [] };

  const bersih = (v) => String(v === null || v === undefined ? '' : v).toString().trim().toLowerCase().replace(/[_-]+/g, " ");
  const kepala = (data[0] || []).map(bersih);
  const kolom = {};
  for (const kunci of Object.keys(NAMA_KOLOM)) {
    kolom[kunci] = -1;
    for (const nama of NAMA_KOLOM[kunci]) {
      const idx = kepala.indexOf(nama);
      if (idx !== -1) { kolom[kunci] = idx; break; }
    }
  }

  const baris = [];
  for (let i = 1; i < data.length; i++) {
    const obj = normalisasiData(data[i] || [], kolom);
    if (obj.nokartu && obj.nma) baris.push(obj);
  }
  return { baris };
}

function prosesData(baris, cara) {
  const db = getDb();
  const awal = db.prepare('SELECT COUNT(*) AS c FROM generus').get().c;

  if (cara === 'ganti') {
    db.exec('DELETE FROM presensi');
    db.exec('DELETE FROM izin');
    db.exec('DELETE FROM generus');
  }

  const sisip = db.prepare(
    `INSERT OR IGNORE INTO generus
      (nokartu, nma, nmtlahir, tglahir, jk, telpon, aktpas, aktp, kelurahan, kecamatan, kabupaten, provinsi, foto, bloblokasi, blokpr, blokno, blokkab, blokno2, aktivasi, aktif)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );

  let gagal = 0;
  for (const r of baris) {
    try {
      sisip.run(
        r.nokartu, r.nma, r.nmtlahir, r.tglahir, r.jk, r.telpon, r.aktpas, r.aktp,
        r.kelurahan, r.kecamatan, r.kabupaten, r.provinsi, r.foto, r.bloblokasi,
        r.blokpr, r.blokno, r.blokkab, r.blokno2, r.aktivasi
      );
    } catch (err) {
      gagal += 1;
    }
  }

  return { awal, akhir: db.prepare('SELECT COUNT(*) AS c FROM generus').get().c, gagal };
}

router.get('/import', (req, res) => {
  const total = getDb().prepare('SELECT COUNT(*) AS c FROM generus').get().c;
  return res.render('generus/import', { title: 'Import Data Generus', jumlahData: total });
});

router.post('/import', upload.single('file'), async (req, res) => {
  if (!req.file) {
    setFlash(req, 'danger', 'Pilih file Excel dulu.');
    return res.redirect('/import');
  }

  try {
    const { baris } = bacaFile(req.file.buffer, req.file.originalname);
    if (!baris.length) {
      setFlash(req, 'danger', 'File tidak ada baris data yang bisa diambil. Cek nama kolom file Anda.');
      return res.redirect('/import');
    }

    const cara = String(req.body.cara || 'tambah').toLowerCase() === 'ganti' ? 'ganti' : 'tambah';
    const hasil = prosesData(baris, cara);

    if (hasil.gagal > 0) {
      setFlash(req, 'danger', `${hasil.gagal} baris tidak disimpan karena data kurang lengkap.`);
      return res.redirect('/import');
    }

    setFlash(
      req,
      'success',
      cara === 'ganti'
        ? `Data diganti. Total generus sekarang ${hasil.akhir}.`
        : `${baris.length} baris dicoba, total generus sekarang ${hasil.akhir}.`
    );
    return res.redirect('/import');
  } catch (err) {
    setFlash(req, 'danger', 'Baca file gagal: ' + (err && err.message ? err.message : 'file bukan Excel'));
    return res.redirect('/import');
  }
});

module.exports = router;