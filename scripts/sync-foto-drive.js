/**
 * Isi foto generus dari folder Google Drive, dicocokkan dengan nama file.
 * Jalankan: npm run sync:foto -- "https://drive.google.com/drive/folders/xxxx"
 * Uji tanpa menyimpan: npm run sync:foto -- "URL" --dry
 */
require('dotenv').config({ override: true });
const { syncPhotosFromFolder } = require('../src/services/driveFolderService');

async function main() {
  const args = process.argv.slice(2);
  const link = args.find((arg) => arg.startsWith('http') || /^[A-Za-z0-9_-]{20,}$/.test(arg));
  const dryRun = args.includes('--dry');
  if (!link) {
    console.error('Isi link folder Drive. Contoh: npm run sync:foto -- "https://drive.google.com/drive/folders/xxxx"');
    process.exit(1);
  }

  const hasil = await syncPhotosFromFolder(link, { dryRun, email: 'sistem' });
  console.log(`Folder: ${hasil.folderId}`);
  console.log(`Foto di folder: ${hasil.totalFile}`);
  console.log(`Generus: ${hasil.totalGenerus}`);
  console.log(`${dryRun ? 'Akan cocok' : 'Cocok dan disimpan'}: ${hasil.matched.length}`);
  if (hasil.ambiguous.length) console.log(`Nama ganda: ${hasil.ambiguous.length}`);
  console.log(`Tanpa foto cocok: ${hasil.tanpaFoto.length}`);
  if (hasil.matched.length) {
    console.log('Contoh cocok:');
    hasil.matched.slice(0, 10).forEach((m) => console.log(`- ${m.nama} <- ${m.file}`));
  }
  if (dryRun) console.log('Mode uji: database tidak diubah.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
