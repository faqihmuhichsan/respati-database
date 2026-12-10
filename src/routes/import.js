'use strict';
const path = require('path');
const express = require('express');
const router = express.Router();
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage() });
const XLSX = require('xlsx');

const db = require('../db');
const generusService = require('../services/generusService');

/* ===== Halaman pilih file (GET /import) ===== */
router.get('/import', (req, res) => {
  const countSql = 'SELECT COUNT(*) AS jum FROM generus';
  let totalRows = 0;
  try {
    const baris = db.prepare(countSql).get();
    totalRows = Number(baris && baris.jum) || 0;
  } catch (err) {
    // nilai 0 akan dipakai
  }
  res.render('generus/import', { jumlahData: totalRows });
});

/* ===== Terima file (POST /import) ===== */
router.post('/import', upload.single('file'), async (req, res) => {
  if (!req.file) {
    req.flash('flashGagal', 'Pilih file Excel dulu.');
    return res.redirect('/import');
  }

  const cara = (req.body.cara || '').trim().toLowerCase();
  let jadwal = null;
  try {
    jadwal = await bacaFile(req.file.buffer, req.file.originalname);
  } catch (err) {
    req.flash('flashGagal', 'Baca file gagal. ' + (err && err.message ? err.message : ''));
    return res.redirect('/import');
  }

  if (!jadwal || !jadwal.baris || jadwal.baris.length === 0) {
    req.flash('flashGagal', 'File tidak ada baris data.');
    return res.redirect('/import');
  }

  let nilaiCara = 'tambah';
  if (cara === 'ganti') {
    nilaiCara = 'ganti';
  }

  const jumlahGagal = await prosesData(jadwal.baris, nilaiCara);
  if (jumlahGagal > 0) {
    req.flash('flashGagal', jumlahGagal + ' baris tidak sesuai.');
    return res.redirect('/import');
  }

  req.flash('flashSukses', jadwal.baris.length + ' baris tersimpan.');
  return res.redirect('/import');
});

function prosesData(baris, cara) {
  return new Promise((resolve, reject) => {
    const fnDB = db;
    let status = 0;

    if (cara === 'ganti') {
      try {
        fnDB.exec('DELETE FROM presensi');
        fnDB.exec('DELETE FROM izin');
        fnDB.exec('DELETE FROM generus');
        status = 1;
      } catch (err) {
        return reject(err);
      }
    }

    const mauSisip = fnDB.prepare(
      'INSERT OR IGNORE INTO generus (nokartu, nma, nmtlahir, tglahir, jk, telpon, aktpas, aktp, kelurahan, kecamatan, kabupaten, provinsi, foto, bloblokasi, blokpr, blokno, blokkab, blokno2, aktivasi, aktif) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
    );

    if (!status) {
      try {
        fnDB.exec('DELETE FROM presensi');
        fnDB.exec('DELETE FROM izin');
      } catch (err) {
        return reject(err);
      }
    }

    for (const r of baris) {
      const nokartu = (r.nokartu || '').toString().trim();
      const nma = (r.nma || '').toString().trim();
      const nmtlahir = (r.nmtlahir || '').toString().trim();
      const tglahir = (r.tglahir || '').toString().trim();
      const jk = (r.jk || '').toString().trim();
      const telpon = (r.telpon || '').toString().trim();
      const aktpas = (r.aktpas || '').toString().trim();
      const aktp = (r.aktp || '').toString().trim();
      const kelurahan = (r.kelurahan || '').toString().trim();
      const kecamatan = (r.kecamatan || '').toString().trim();
      const kabupaten = (r.kabupaten || '').toString().trim();
      const provinsi = (r.provinsi || '').toString().trim();
      const foto = (r.foto || '').toString().trim();
      const bloblokasi = (r.bloblokasi || '').toString().trim();
      const blokpr = (r.blokpr || '').toString().trim();
      const blokno = (r.blokno || '').toString().trim();
      const blokkab = (r.blokkab || '').toString().trim();
      const blokno2 = (r.blokno2 || '').toString().trim();
      const aktivasi = (r.aktivasi || '').toString().trim();

      if (!nokartu || !nma || !tglahir) {
        status += 1;
        continue;
      }

      try {
        mauSisip.run(nokartu, nma, nmtlahir, tglahir, jk, telpon, aktpas, aktp, kelurahan, kecamatan, kabupaten, provinsi, foto, bloblokasi, blokpr, blokno, blokkab, blokno2, aktivasi);
      } catch (err) {
        status += 1;
      }
    }

    resolve(status);
  });
}

/* ===== Pembaca file ===== */
function bacaFile(buffer, namaFile) {
  const judul = path.basename(namaFile, path.extname(namaFile));
  const buku = XLSX.utils.book_new();
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const file = XLSX.read(buf, { type: 'buffer', raw: true });

  let lembar = null;
  const namaLembar = file.SheetNames[0];
  if (namaLembar) {
    lembar = file.Sheets[namaLembar];
  }
  if (!lembar) {
    throw new Error('File tanpa lembar kerja.');
  }

  XLSX.utils.book_append_sheet(buku, lembar, judul);
  const data = XLSX.utils.sheet_to_json(lembar, { header: 1 });

  if (!data || data.length === 0) {
    return { baris: [] };
  }

  const kepala = [];
  const исп = data[0] || [];
  for (let i = 0; i < исп.length; i++) {
    kepala.push((исх[i] || '').toString().trim().toLowerCase());
  }

  const kolom = indeksKolom(kepala);
  const baris = [];
  for (let i = 1; i < data.length; i++) {
    const barisMesra = data[i] || [];
    const obj = normalisasiData(barisMesra, kolom);
    if (obj && obj.nokartu) {
      baris.push(obj);
    }
  }

  return { baris };
}

function indeksKolom(kepala) {
  const peta = {};
  const daftar = [
    'nokartu', 'nma', 'nama', 'nmtlahir', 'nmmlahir', 'nama lahir', 'tempat lahir', 'nmmrtempatlahir',
    'tglahir', 'tgllahir', 'tanggal lahir', 'tanggal', 'tgl',
    'jk', 'jeniskelamin', 'jenis kelamin', 'kelamin',
    'telpon', 'nope', 'nohp', 'telepon', 'no telpon', 'no_telpon', 'no TELPON',
    'aktpas', 'no aktpassport', 'no aktpas', 'noaktp', 'no passport',
    'aktp', 'no aktp pas', 'noktp', 'no ktp',
    'kelurahan', 'kel', 'dusun',
    'kecamatan', 'kec',
    'kabupaten', 'kab',
    'provinsi', 'prov',
    'foto', 'f',
    'bloblokasi', 'blok lokasi', 'bloklokasi',
    'blokpr', 'blok pr', 'blokprlk',
    'blokno', 'blok no', 'blokno',
    'blokkab', 'blok kab', 'blokkab',
    'blokno2', 'blokno2', 'blok no 2', 'blokno2',
    'aktivasi', 'actived', 'aktif'
  ];

  for (const nama of daftar) {
    const indeks = kepala.indexOf(nama);
    if (indeks !== -1) {
      peta[nama] = indeks;
    }
  }

  // tambahan: cari berdasarkan substring
  if (!peta['nokartu'] && !peta['nokartu']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('nokartu') || k.includes('no kartu') || k.includes('nokartu') || k === 'no') {
        peta['nokartu'] = i;
        break;
      }
    }
  }
  if (!peta['nma']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('nama') || k.includes('nma') || k === 'nama') {
        peta['nma'] = i;
        break;
      }
    }
  }
  if (!peta['nmtlahir']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('lahir') || k.includes('tempat') || k.includes('mtlahir') || k.includes('m lahir')) {
        peta['nmtlahir'] = i;
        break;
      }
    }
  }
  if (!peta['tglahir']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('tglahir') || k.includes('tgl') || k.includes('tanggal') || k.includes('lahir') || k.includes('tglahir') || k === 'tglahir') {
        peta['tglahir'] = i;
        break;
      }
    }
  }
  if (!peta['jk']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('jk') || k.includes('j') || k.includes('kel') || k.includes('jenis')) {
        peta['jk'] = i;
        break;
      }
    }
  }
  if (!peta['telpon']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('telp') || k.includes('telpon') || k.includes('nope') || k.includes('hp') || k.includes('nomer') || k.includes('no')) {
        peta['telpon'] = i;
        break;
      }
    }
  }
  if (!peta['aktpas']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('aktpas') || k.includes('passport') || k.includes('pas') || k.includes('aktpas')) {
        peta['aktpas'] = i;
        break;
      }
    }
  }
  if (!peta['aktp']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('aktp') || k.includes('ktp') || k.includes('aktp pas') || k.includes('aktp')) {
        peta['aktp'] = i;
        break;
      }
    }
  }
  if (!peta['kelurahan']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('kel') || k.includes('lurah') || k.includes('kelurahan') || k.includes('dus')) {
        peta['kelurahan'] = i;
        break;
      }
    }
  }
  if (!peta['kecamatan']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('kec') || k.includes('kecamatan') || k.includes('kec')) {
        peta['kecamatan'] = i;
        break;
      }
    }
  }
  if (!peta['kabupaten']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('kab') || k.includes('kabupaten') || k.includes('kab')) {
        peta['kabupaten'] = i;
        break;
      }
    }
  }
  if (!peta['provinsi']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('prov') || k.includes('provinsi') || k.includes('prov')) {
        peta['provinsi'] = i;
        break;
      }
    }
  }
  if (!peta['foto']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('foto') || k.includes('f') || k.includes('foto')) {
        peta['foto'] = i;
        break;
      }
    }
  }
  if (!peta['bloblokasi']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('bloblokasi') || k.includes('lokasi') || k.includes('blok lokasi') || k.includes('bloblokasi')) {
        peta['bloblokasi'] = i;
        break;
      }
    }
  }
  if (!peta['blokpr']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('blokpr') || k.includes('blok pr') || k.includes('blokpr')) {
        peta['blokpr'] = i;
        break;
      }
    }
  }
  if (!peta['blokno']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('blokno') || k.includes('blok no') || k.includes('blokno')) {
        peta['blokno'] = i;
        break;
      }
    }
  }
  if (!peta['blokkab']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('blokkab') || k.includes('blok kab') || k.includes('blokkab')) {
        peta['blokkab'] = i;
        break;
      }
    }
  }
  if (!peta['blokno2']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('blokno2') || k.includes('blok no 2') || k.includes('blokno2')) {
        peta['blokno2'] = i;
        break;
      }
    }
  }
  if (!peta['aktivasi']) {
    for (let i = 0; i < kepala.length; i++) {
      const k = kepala[i];
      if (!k) continue;
      if (k.includes('aktivasi') || k.includes('aktif') || k.includes('actived') || k.includes('aktivasi')) {
        peta['aktivasi'] = i;
        break;
      }
    }
  }

  return peta;
}

function normalisasiData(barisMesra, kolom) {
  const ambil = (nama) => {
    const ind = kolom[nama];
    if (ind === undefined || ind === null) return '';
    const v = barisMesra[ind];
    if (v === null || v === undefined) return '';
    return v.toString().trim();
  };
  return {
    nokartu: ambil('nokartu'),
    nma: ambil('nma'),
    nmtlahir: ambil('nmtlahir'),
    tglahir: ambil('tglahir'),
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
    aktivasi: ambil('aktivasi')
  };
}

module.exports = router;