/**
 * Ambil daftar foto dari folder Google Drive yang dibagikan "siapa saja
 * yang memiliki link", lalu cocokkan nama file dengan nama generus.
 */
const { getDb } = require('../db');
const { nowIso } = require('../utils/helpers');
const { writeLog } = require('./logService');

const FOLDER_RE = /\/folders\/([A-Za-z0-9_-]{10,})/;
const FILE_RE = /\/file\/d\/([A-Za-z0-9_-]{10,})/;
const IMAGE_RE = /\.(jpe?g|png|webp|gif)$/i;

function folderIdFromInput(input) {
  const text = String(input || '').trim();
  if (!text) throw new Error('Link folder Drive masih kosong.');
  const match = text.match(FOLDER_RE);
  const id = match ? match[1] : (/^[A-Za-z0-9_-]{10,}$/.test(text) ? text : '');
  if (!id) throw new Error('Link folder Drive tidak dikenali. Contoh: https://drive.google.com/drive/folders/xxxx');
  return id;
}

function decodeHtml(text) {
  return String(text)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** Baca daftar file gambar dari halaman folder Drive. */
async function fetchFolderFiles(folderInput) {
  const folderId = folderIdFromInput(folderInput);
  const url = `https://drive.google.com/drive/folders/${folderId}?usp=sharing`;
  const response = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
      'accept-language': 'id-ID,id;q=0.9,en;q=0.8',
    },
  });
  if (!response.ok) throw new Error(`Folder Drive tidak bisa dibuka (HTTP ${response.status}).`);
  const html = await response.text();
  if (/ServiceLogin|accounts\.google\.com\/ServiceLogin/.test(html) && !/data-id="/.test(html)) {
    throw new Error('Folder Drive tidak bisa dibaca. Ubah akses folder menjadi "Siapa saja yang memiliki link".');
  }

  const files = [];
  const seen = new Set();
  for (const row of html.split('<tr ').slice(1)) {
    const id = (row.match(/data-id="([A-Za-z0-9_-]{20,})"/) || [])[1];
    const name = (row.match(/data-tooltip="([^"]+?)\s+Image"/) || [])[1];
    if (!id || !name || !IMAGE_RE.test(name) || seen.has(id)) continue;
    seen.add(id);
    files.push({ id, name: decodeHtml(name) });
  }
  if (!files.length) {
    throw new Error('Tidak ada foto di folder itu. Pastikan folder berisi gambar dan dibagikan "Siapa saja yang memiliki link".');
  }
  return { folderId, files };
}

function normalName(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Nama orang dari nama file: ambil bagian setelah tanda " - ". */
function personNameFromFile(fileName) {
  const base = fileName.replace(/\.[^.]+$/, '');
  const parts = base.split(/\s+-\s+/);
  return parts[parts.length - 1].trim();
}

function buildFileMap(files) {
  const map = new Map();
  for (const file of files) {
    const key = normalName(personNameFromFile(file.name));
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(file);
  }
  return map;
}

/**
 * Cocokkan foto folder dengan generus, lalu isi kolom foto_id.
 * Foto yang diunggah ke server (foto_path) tidak ditimpa.
 */
async function syncPhotosFromFolder(folderInput, options = {}) {
  const dryRun = Boolean(options.dryRun);
  const { folderId, files } = await fetchFolderFiles(folderInput);
  const db = getDb();
  const generus = db.prepare('SELECT id, nama, foto_id, foto_path FROM generus').all();
  const byName = buildFileMap(files);

  const matched = [];
  const ambiguous = [];
  const tanpaFoto = [];
  const update = db.prepare('UPDATE generus SET foto_id = ?, diubah_pada = ? WHERE id = ?');

  for (const orang of generus) {
    if (orang.foto_path) continue;
    const candidates = byName.get(normalName(orang.nama));
    if (!candidates || !candidates.length) {
      tanpaFoto.push(orang.nama);
      continue;
    }
    if (candidates.length > 1) ambiguous.push({ nama: orang.nama, file: candidates.map((f) => f.name) });
    const pilih = candidates.slice().sort((a, b) => a.name.length - b.name.length)[0];
    matched.push({ id: orang.id, nama: orang.nama, file: pilih.name, fileId: pilih.id, fotoIdLama: orang.foto_id || '' });
    if (!dryRun && pilih.id !== orang.foto_id) update.run(pilih.id, nowIso(), orang.id);
  }

  if (!dryRun && matched.length) {
    writeLog({
      email: options.email || 'sistem',
      aksi: 'UBAH',
      targetId: null,
      detail: `Sinkron foto Drive: ${matched.length} foto dicocokkan dari folder ${folderId}`,
    });
  }

  return {
    folderId,
    totalFile: files.length,
    totalGenerus: generus.length,
    matched,
    ambiguous,
    tanpaFoto,
    dryRun,
    updated: dryRun ? 0 : matched.length,
  };
}

module.exports = {
  folderIdFromInput,
  fetchFolderFiles,
  personNameFromFile,
  normalName,
  syncPhotosFromFolder,
};
