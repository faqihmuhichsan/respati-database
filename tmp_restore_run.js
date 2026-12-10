'use strict';
const fs = require('fs');
const path = require('path');

const base = '/data';
const file = path.join(base, fs.readdirSync(base).filter((f) => f.endsWith('.db'))[0]);
const d = require('better-sqlite3')(file);

const rows = JSON.parse(fs.readFileSync('/tmp/backup_generus.json', 'utf8'));

// Buang sisa data uji (tanpa id) dulu.
const hapusUji = d.prepare('DELETE FROM generus WHERE id is null').run().changes;

const sekarang = new Date().toISOString();
const sisip = d.prepare(
  `INSERT OR IGNORE INTO generus
     (id, nama, email, tempat_lahir, tanggal_lahir, jenis_kelamin, status, kelas, desa, kelompok,
      foto_id, foto_path, no_hp, aktif, catatan, kemungkinan_duplikat, dibuat_pada, diubah_pada, diubah_oleh, keterampilan, qr_token)
   VALUES (@id, @nama, @email, @tempat_lahir, @tanggal_lahir, @jenis_kelamin, @status, @kelas, @desa, @kelompok,
      @foto_id, @foto_path, @no_hp, @aktif, @catatan, @kemungkinan_duplikat, @dibuat_pada, @diubah_pada, @diubah_oleh, @keterampilan, @qr_token)`
);

let masuk = 0;
let gagal = 0;
for (const r of rows) {
  const nilai = {
    id: r.id,
    nama: r.nama || '',
    email: r.email || null,
    tempat_lahir: r.tempat_lahir || null,
    tanggal_lahir: r.tanggal_lahir || null,
    jenis_kelamin: r.jenis_kelamin || null,
    status: r.status || null,
    kelas: r.kelas || null,
    desa: r.desa || null,
    kelompok: r.kelompok || null,
    foto_id: r.foto_id || null,
    foto_path: r.foto_path || null,
    no_hp: r.no_hp || null,
    aktif: r.aktif === 0 ? 0 : 1,
    catatan: r.catatan || null,
    kemungkinan_duplikat: r.kemungkinan_duplikat || 0,
    dibuat_pada: r.dibuat_pada || sekarang,
    diubah_pada: r.diubah_pada || sekarang,
    diubah_oleh: r.diubah_oleh || null,
    keterampilan: r.keterampilan || null,
    qr_token: r.qr_token || null,
  };
  try {
    if (sisip.run(nilai).changes) masuk += 1;
  } catch (err) {
    gagal += 1;
    console.log('gagal:', nilai.id, err.message);
  }
}

console.log('hapus uji:', hapusUji, 'masuk:', masuk, 'gagal:', gagal);
console.log('total sekarang:', d.prepare('SELECT COUNT(*) AS c FROM generus').get().c);
console.log('contoh:', JSON.stringify(d.prepare('SELECT id,nama,desa,kelompok,email FROM generus ORDER BY id LIMIT 2').all()));