/**
 * Impor 413 data awal dari legacy-appsscript/src/Setup.gs (DATA_AWAL).
 * Jalankan: npm run import:awal
 * Ganti semua data generus: npm run import:awal -- --replace
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { getDb } = require('../src/db');
const { CONFIG } = require('../src/config');
const { toISODate, toTitleCase, normalizeEmail, normalizeSpaces, calcAge, nowIso } = require('../src/utils/helpers');

function bacaDataAwal() {
  const file = path.join(__dirname, '..', 'legacy-appsscript', 'src', 'Setup.gs');
  const teks = fs.readFileSync(file, 'utf8');
  const mulai = teks.indexOf('var DATA_AWAL = [');
  if (mulai < 0) throw new Error('DATA_AWAL tidak ditemukan di Setup.gs');
  const buka = teks.indexOf('[', mulai);
  let tutup = -1;
  let depth = 0;
  for (let i = buka; i < teks.length; i++) {
    if (teks[i] === '[') depth += 1;
    else if (teks[i] === ']') {
      depth -= 1;
      if (depth === 0) {
        tutup = i;
        break;
      }
    }
  }
  if (tutup < 0) throw new Error('Akhir DATA_AWAL tidak ditemukan.');
  const isi = teks.slice(buka, tutup + 1);
  const sandbox = {};
  vm.runInNewContext(`hasil = ${isi};`, sandbox, { timeout: 2000 });
  return sandbox.hasil;
}

/** Samakan daftar desa/kelompok di tabel referensi dengan data yang ada. */
function syncReference(db) {
  const pairs = db
    .prepare('SELECT desa, kelompok, COUNT(*) AS c FROM generus WHERE desa <> \'\' AND kelompok <> \'\' GROUP BY desa, kelompok ORDER BY desa, kelompok')
    .all();
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM referensi WHERE kategori IN ('DESA', 'KELOMPOK')").run();
    const insertDesa = db.prepare("INSERT OR IGNORE INTO referensi (kategori, nilai, parent, urutan, aktif) VALUES ('DESA', ?, NULL, ?, 1)");
    const insertKel = db.prepare("INSERT OR IGNORE INTO referensi (kategori, nilai, parent, urutan, aktif) VALUES ('KELOMPOK', ?, ?, ?, 1)");
    const desa = [...new Set(pairs.map((p) => p.desa))];
    desa.forEach((nama, i) => insertDesa.run(nama, i + 1));
    pairs.forEach((p, i) => insertKel.run(p.kelompok, p.desa, i + 1));
    // Kelompok tambahan yang belum punya data generus: tetap tampil di pilihan.
    insertKel.run('Sumampir 2', 'Utara', pairs.length + 1);
  });
  tx();
  console.log(`Referensi disamakan: ${new Set(pairs.map((p) => p.desa)).size} desa, ${pairs.length} kelompok.`);
}

function main() {
  const replace = process.argv.includes('--replace');
  const rows = bacaDataAwal();
  const db = getDb();
  const jumlahLama = db.prepare('SELECT COUNT(*) AS c FROM generus').get().c;

  if (jumlahLama > 0 && !replace) {
    console.log(`Tabel generus sudah berisi ${jumlahLama} data.`);
    syncReference(db);
    console.log('Bila ingin mengganti semua data: npm run import:awal -- --replace');
    return;
  }

  const insert = db.prepare(
    `INSERT INTO generus (id, nama, email, tempat_lahir, tanggal_lahir, jenis_kelamin, status,
      kelas, desa, kelompok, foto_id, no_hp, aktif, catatan, kemungkinan_duplikat,
      dibuat_pada, diubah_pada, diubah_oleh)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 1, ?, ?, ?, ?, 'import')`
  );

  const tx = db.transaction((data) => {
    if (replace) db.prepare('DELETE FROM generus').run();
    const stamp = nowIso();
    const emailCount = {};
    const nameDateCount = {};
    const siap = [];

    for (const mentah of data) {
      const nama = toTitleCase(mentah[0]);
      const email = normalizeEmail(mentah[1]);
      const tanggal = toISODate(mentah[3]);
      if (!nama || !tanggal) continue;
      const key = `${nama.toLowerCase()}|${tanggal}`;
      if (email) emailCount[email] = (emailCount[email] || 0) + 1;
      nameDateCount[key] = (nameDateCount[key] || 0) + 1;
      siap.push({
        nama,
        email,
        tempatLahir: toTitleCase(mentah[2]),
        tanggal,
        jenisKelamin: normalizeSpaces(mentah[4]),
        status: normalizeSpaces(mentah[5]),
        kelas: normalizeSpaces(mentah[6]),
        desa: normalizeSpaces(mentah[7]),
        kelompok: normalizeSpaces(mentah[8]),
        fotoId: normalizeSpaces(mentah[9]),
      });
    }

    siap.forEach((item, index) => {
      const catatan = [];
      const usia = calcAge(item.tanggal);
      if (usia !== null && (usia < 10 || usia > 80)) catatan.push('Tanggal lahir tidak wajar, mohon diperiksa');
      const key = `${item.nama.toLowerCase()}|${item.tanggal}`;
      const dobel = (item.email && emailCount[item.email] > 1) || nameDateCount[key] > 1;
      if (dobel) catatan.push('Kemungkinan duplikat');
      insert.run(
        `GNR-${String(index + 1).padStart(4, '0')}`,
        item.nama,
        item.email,
        item.tempatLahir,
        item.tanggal,
        item.jenisKelamin,
        item.status,
        item.kelas,
        item.desa,
        item.kelompok,
        item.fotoId,
        catatan.join('; '),
        dobel ? 1 : 0,
        stamp,
        stamp
      );
    });
  });

  tx(rows);
  syncReference(db);
  const total = db.prepare('SELECT COUNT(*) AS c FROM generus').get().c;
  const dobel = db.prepare('SELECT COUNT(*) AS c FROM generus WHERE kemungkinan_duplikat = 1').get().c;
  console.log(`Impor selesai. ${total} data di tabel, ${dobel} ditandai kemungkinan duplikat.`);
  console.log(`Rentang ID: GNR-0001 sampai GNR-${String(total).padStart(4, '0')}.`);
  console.log(`Batas foto: ${CONFIG.MAX_UPLOAD_BYTES / 1024 / 1024} MB per file.`);
}

try {
  main();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
