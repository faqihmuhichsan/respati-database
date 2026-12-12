/**
 * Export CSV/XLSX dan data cetak. Filter sama dengan daftar, peran dihormati.
 */
const XLSX = require('xlsx');
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const { trimStr, escapeCsv, toISODate } = require('../utils/helpers');
const { canViewSensitive } = require('./authService');
const { buildFilter, mapRow } = require('./generusService');
const bidangTambahan = require('./bidangTambahanService');
const fieldForm = require('./fieldFormService');

function fetchRows(user, filters = {}) {
  const db = getDb();
  const { where, params } = buildFilter(user, filters);
  const sort = trimStr(filters.urut);
  const dir = trimStr(filters.arah).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const column = ['nama', 'desa', 'kelompok', 'kelas', 'status', 'id'].includes(sort) ? sort : 'nama';
  return db
    .prepare(`SELECT * FROM generus WHERE ${where} ORDER BY ${column} ${dir}, nama ASC`)
    .all(...params)
    .map((row) => {
      const r = mapRow(row);
      r.bidangNilai = bidangTambahan.getNilai(row.id);
      return r;
    });
}

const EXPORT_KEYS = new Set([
  'nama', 'email', 'tempatLahir', 'tanggalLahir', 'jenisKelamin',
  'status', 'kelas', 'desa', 'kelompok', 'keterampilan', 'noHP',
  'catatan', 'aktif',
]);
const SENSITIVE_KEYS = new Set(['email', 'tanggalLahir', 'noHP']);

function columnsFor(user) {
  const sensitive = canViewSensitive(user);
  const columns = [{ key: 'id', label: 'ID' }];
  const fieldMap = fieldForm.getFieldFormMap();
  // Field bawaan yang aktif dan boleh diekspor.
  const builtIn = fieldForm.listFieldForm()
    .filter((f) => f.aktif && EXPORT_KEYS.has(f.kunci))
    .sort((a, b) => (a.urutan || 0) - (b.urutan || 0));
  for (const f of builtIn) {
    if (SENSITIVE_KEYS.has(f.kunci) && !sensitive) continue;
    columns.push({ key: f.kunci, label: f.label || f.kunci });
    if (f.kunci === 'tanggalLahir') columns.push({ key: 'usia', label: 'Usia' });
  }
  // Bidang tambahan yang aktif untuk pengguna ini.
  for (const b of bidangTambahan.listBidangAktif(user)) {
    columns.push({ key: `bidang_${b.id}`, label: b.label || b.nama });
  }
  // Kolom turunan tetap.
  columns.push({ key: 'kemungkinanDuplikat', label: 'Kemungkinan Duplikat' });
  return columns;
}

function valueOf(row, key) {
  if (key === 'aktif') return row.aktif ? 'Aktif' : 'Nonaktif';
  if (key === 'kemungkinanDuplikat') return row.kemungkinanDuplikat ? 'Ya' : 'Tidak';
  if (key === 'usia') return row.usia === null || row.usia === undefined ? '' : row.usia;
  if (String(key).startsWith('bidang_')) {
    const id = String(key).slice('bidang_'.length);
    const val = row.bidangNilai ? row.bidangNilai[id] : '';
    return val === null || val === undefined ? '' : String(val);
  }
  const value = row[key];
  return value === null || value === undefined ? '' : String(value);
}

function filterTitle(filters = {}) {
  const parts = [];
  if (trimStr(filters.cari)) parts.push(`cari "${trimStr(filters.cari)}"`);
  for (const [key, label] of [['desa', 'Desa'], ['kelompok', 'Kelompok'], ['kelas', 'Kelas'], ['status', 'Status']]) {
    if (trimStr(filters[key])) parts.push(`${label} ${trimStr(filters[key])}`);
  }
  if (trimStr(filters.jenisKelamin)) parts.push(trimStr(filters.jenisKelamin));
  if (filters.aktif === 'true') parts.push('hanya aktif');
  if (filters.aktif === 'false') parts.push('hanya nonaktif');
  if (trimStr(filters.foto) === 'kosong') parts.push('belum ada foto');
  if (filters.duplikat === 'true' || filters.duplikat === true) parts.push('kemungkinan duplikat');
  return parts.length ? `Filter: ${parts.join(', ')}` : 'Semua data';
}

function fileDate() {
  return toISODate(new Date());
}

function getExport(user, filters = {}) {
  const rows = fetchRows(user, filters);
  return {
    total: rows.length,
    columns: columnsFor(user),
    rows,
    title: filterTitle(filters),
    fileName: `Data Generus ${fileDate()}`,
    ringkasan: {
      aktif: rows.filter((row) => row.aktif).length,
      nonaktif: rows.filter((row) => !row.aktif).length,
      lakiLaki: rows.filter((row) => row.jenisKelamin === 'Laki-Laki').length,
      perempuan: rows.filter((row) => row.jenisKelamin === 'Perempuan').length,
    },
    dicetakPada: new Date().toLocaleString('id-ID', {
      day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }),
  };
}

function toCsv(user, filters = {}) {
  const data = getExport(user, filters);
  const lines = [data.columns.map((col) => col.label)];
  for (const row of data.rows) lines.push(data.columns.map((col) => valueOf(row, col.key)));
  const text = lines
    .map((line) =>
      line
        .map((cell) => {
          const value = cell === null || cell === undefined ? '' : String(cell);
          // Cegah Excel membaca isi sel sebagai rumus.
          const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
          return escapeCsv(safe);
        })
        .join(',')
    )
    .join('\r\n');
  return { fileName: `${data.fileName}.csv`, mimeType: 'text/csv; charset=utf-8', body: `\uFEFF${text}` };
}

function toXlsx(user, filters = {}) {
  const data = getExport(user, filters);
  const matrix = [data.columns.map((col) => col.label)];
  for (const row of data.rows) matrix.push(data.columns.map((col) => valueOf(row, col.key)));
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  sheet['!cols'] = data.columns.map((col) => ({ wch: Math.max(12, col.label.length + 2) }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Generus');
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  return {
    fileName: `${data.fileName}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    body: buffer,
  };
}

module.exports = { getExport, toCsv, toXlsx, filterTitle };
