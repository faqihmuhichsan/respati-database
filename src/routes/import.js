'use strict';
const path = require('path');
const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const { getDb } = require('../db');
const bidangTambahan = require('../services/bidangTambahanService');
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

function normalisasiData(barisMesra, kolom, bidangKolom) {
  const ambilBidang = () => {
    const out = {};
    for (const bk of (bidangKolom || [])) {
      const v = barisMesra[bk.idx];
      out[bk.id] = v === null || v === undefined ? '' : String(v).trim();
    }
    return out;
  };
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
    bidang: ambilBidang(),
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

  // Deteksi kolom bidang tambahan berdasarkan label/nama.
  const bidangKolom = [];
  for (const b of bidangTambahan.listBidang()) {
    const namaNorm = String(b.nama || '').trim().toLowerCase();
    const labelNorm = String(b.label || '').trim().toLowerCase();
    let idx = -1;
    if (labelNorm) idx = kepala.indexOf(labelNorm);
    if (idx === -1 && namaNorm) idx = kepala.indexOf(namaNorm);
    if (idx !== -1) bidangKolom.push({ id: b.id, idx });
  }

  const baris = [];
  for (let i = 1; i < data.length; i++) {
    const obj = normalisasiData(data[i] || [], kolom, bidangKolom);
    if (obj.nokartu && obj.nma) baris.push(obj);
  }
  return { baris, bidangKolom };
}

function prosesData(baris, cara) {
  const db = getDb();

  if (cara === 'ganti') {
    db.exec('DELETE FROM presensi');
    db.exec('DELETE FROM izin');
    db.exec('DELETE FROM generus');
  }

  const sekarang = new Date().toISOString();
  const sisip = db.prepare(
    `INSERT OR IGNORE INTO generus
      (id, nama, email, tempat_lahir, tanggal_lahir, jenis_kelamin, kelas, desa, kelompok, no_hp, aktif, dibuat_pada, diubah_pada)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  );

  // Nomor id baru dimulai dari nomor terbesar yang ada.
  let maxNum = 0;
  for (const row of db.prepare('SELECT id FROM generus').all()) {
    const m = String(row.id || '').match(/GNR-(\d+)/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }

  let gagal = 0;
  for (const r of baris) {
    try {
      maxNum += 1;
      const id = `GNR-${String(maxNum).padStart(4, '0')}`;
      sisip.run(
        id,
        r.nma,
        r.email || null,
        r.nmtlahir || null,
        r.tglahir || null,
        r.jk || null,
        r.kelas || null,
        r.kelurahan || null,
        r.kelompok || null,
        r.telpon || null,
        sekarang,
        sekarang
      );
      if (r.bidang && Object.keys(r.bidang).length) {
        const allowed = Object.keys(r.bidang).map(Number);
        bidangTambahan.saveNilai(id, r.bidang, allowed);
      }
    } catch (err) {
      gagal += 1;
    }
  }
  return { akhir: db.prepare('SELECT COUNT(*) AS c FROM generus').get().c, gagal };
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