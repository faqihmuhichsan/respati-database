/**
 * Helper umum: normalisasi, usia, ID, foto, format.
 */

function trimStr(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function normalizeSpaces(value) {
  return trimStr(value).replace(/\s+/g, ' ');
}

function toTitleCase(value) {
  const s = normalizeSpaces(value).toLowerCase();
  if (!s) return '';
  return s.replace(/\b([a-zà-ÿ])/g, (m) => m.toUpperCase());
}

function normalizeEmail(value) {
  return trimStr(value).toLowerCase();
}

function normalizeKey(value) {
  return normalizeSpaces(value).toLowerCase();
}

/** Hitung usia (tahun) dari tanggal lahir (YYYY-MM-DD atau Date). */
function calcAge(dateValue, now = new Date()) {
  if (!dateValue) return null;
  const d = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(d.getTime())) return null;
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

function toISODate(value) {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const s = trimStr(value);
  if (!s) return null;
  // sudah YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  // format dd/mm/yyyy
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    const [, dd, mm, yyyy] = m;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  return null;
}

function isValidEmail(value) {
  const s = normalizeEmail(value);
  if (!s) return true; // kosong dianggap ok (opsional)
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function isValidDateStr(value) {
  const iso = toISODate(value);
  if (!iso) return false;
  const d = new Date(iso);
  return !Number.isNaN(d.getTime());
}

/** Ekstrak file ID Google Drive dari berbagai bentuk URL/ID. */
function extractDriveFileId(input) {
  const s = trimStr(input);
  if (!s) return null;
  // sudah ID polos
  if (/^[a-zA-Z0-9_-]{10,}$/.test(s) && !s.includes('/')) return s;
  const patterns = [
    /[?&]id=([a-zA-Z0-9_-]+)/,
    /\/file\/d\/([a-zA-Z0-9_-]+)/,
    /\/d\/([a-zA-Z0-9_-]+)/,
    /id=([a-zA-Z0-9_-]+)/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) return m[1];
  }
  return null;
}

function driveThumbnailUrl(fileId, size = 400) {
  const id = extractDriveFileId(fileId);
  if (!id) return null;
  return `https://drive.google.com/thumbnail?id=${id}&sz=w${size}`;
}

function makeInitials(name) {
  const parts = normalizeSpaces(name).split(' ').filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function nextGenerusId(currentMaxNumber) {
  const n = Number(currentMaxNumber || 0) + 1;
  return `GNR-${String(n).padStart(4, '0')}`;
}

function parseGenerusNumber(id) {
  const m = trimStr(id).match(/^GNR-(\d+)$/i);
  return m ? Number(m[1]) : 0;
}

function nowIso() {
  return new Date().toISOString();
}

function escapeCsv(value) {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) out[k] = obj[k];
  return out;
}

module.exports = {
  trimStr,
  normalizeSpaces,
  toTitleCase,
  normalizeEmail,
  normalizeKey,
  calcAge,
  toISODate,
  isValidEmail,
  isValidDateStr,
  extractDriveFileId,
  driveThumbnailUrl,
  makeInitials,
  nextGenerusId,
  parseGenerusNumber,
  nowIso,
  escapeCsv,
  pick,
};
