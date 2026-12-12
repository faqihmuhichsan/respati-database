/**
 * Data generus: daftar (cari, filter, urut, halaman), detail, simpan,
 * aktif/nonaktif, dan hapus permanen. Semua batas peran dicek di sini.
 */
const { getDb } = require('../db');
const { CONFIG } = require('../config');
const {
  trimStr,
  normalizeSpaces,
  toTitleCase,
  normalizeEmail,
  calcAge,
  toISODate,
  nowIso,
  parseGenerusNumber,
  extractDriveFileId,
} = require('../utils/helpers');
const { writeLog, listLogsByTarget } = require('./logService');
const { canViewSensitive, scopeGenerusWhere } = require('./authService');
const bidangTambahan = require('./bidangTambahanService');

let referenceCache = null;

/** Daftar nilai referensi dari tabel referensi. */
function getReference() {
  if (referenceCache) return referenceCache;
  const db = getDb();
  const rows = db.prepare('SELECT kategori, nilai, parent FROM referensi WHERE aktif = 1 ORDER BY urutan, nilai').all();
  const ref = { DESA: [], KELOMPOK: [], KELAS: [], STATUS: [], JENIS_KELAMIN: [], KELOMPOK_INDUK: {} };
  for (const row of rows) {
    if (!ref[row.kategori]) continue;
    ref[row.kategori].push(row.nilai);
    if (row.kategori === 'KELOMPOK' && row.parent) ref.KELOMPOK_INDUK[row.nilai] = row.parent;
  }
  referenceCache = ref;
  return ref;
}

function resetReferenceCache() {
  referenceCache = null;
}

/** Ubah baris DB menjadi objek untuk tampilan. */
function mapRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    nama: row.nama,
    email: row.email || '',
    tempatLahir: row.tempat_lahir || '',
    tanggalLahir: row.tanggal_lahir || '',
    jenisKelamin: row.jenis_kelamin || '',
    status: row.status || '',
    kelas: row.kelas || '',
    desa: row.desa || '',
    kelompok: row.kelompok || '',
    fotoId: row.foto_id || '',
    fotoPath: row.foto_path || '',
    noHP: row.no_hp || '',
    adaFoto: Boolean((row.foto_path || '') || (row.foto_id || '')),
    aktif: Boolean(row.aktif),
    catatan: row.catatan || '',
    keterampilan: row.keterampilan || '',
    kemungkinanDuplikat: Boolean(row.kemungkinan_duplikat),
    dibuatPada: row.dibuat_pada,
    diubahPada: row.diubah_pada,
    diubahOleh: row.diubah_oleh || '',
    usia: calcAge(row.tanggal_lahir),
  };
}

function buildFilter(user, f = {}) {
  const scope = scopeGenerusWhere(user);
  const clauses = [scope.clause];
  const params = [...scope.params];
  const cari = trimStr(f.cari);
  if (cari) {
    if (canViewSensitive(user)) {
      clauses.push('(nama LIKE ? OR email LIKE ? OR keterampilan LIKE ?)');
      params.push(`%${cari}%`, `%${cari}%`, `%${cari}%`);
    } else {
      clauses.push('(nama LIKE ? OR keterampilan LIKE ?)');
      params.push(`%${cari}%`, `%${cari}%`);
    }
  }
  if (trimStr(f.desa)) {
    clauses.push('desa = ?');
    params.push(trimStr(f.desa));
  }
  if (trimStr(f.kelompok)) {
    clauses.push('kelompok = ?');
    params.push(trimStr(f.kelompok));
  }
  if (trimStr(f.kelas)) {
    clauses.push('kelas = ?');
    params.push(trimStr(f.kelas));
  }
  if (trimStr(f.status)) {
    clauses.push('status = ?');
    params.push(trimStr(f.status));
  }
  if (trimStr(f.jenisKelamin)) {
    clauses.push('jenis_kelamin = ?');
    params.push(trimStr(f.jenisKelamin));
  }
  if (f.aktif === 'true' || f.aktif === true) {
    clauses.push('aktif = 1');
  } else if (f.aktif === 'false' || f.aktif === false) {
    clauses.push('aktif = 0');
  }
  if (f.duplikat === 'true' || f.duplikat === true) {
    clauses.push('kemungkinan_duplikat = 1');
  }
  if (trimStr(f.foto) === 'kosong') {
    clauses.push("(COALESCE(foto_path, '') = '' AND COALESCE(foto_id, '') = '')");
  }
  return { where: clauses.join(' AND '), params };
}

const SORT_COLUMNS = {
  id: 'id',
  nama: 'nama',
  desa: 'desa',
  kelompok: 'kelompok',
  kelas: 'kelas',
  status: 'status',
  usia: 'tanggal_lahir',
  tanggalLahir: 'tanggal_lahir',
  dibuatPada: 'dibuat_pada',
};

function buildOrder(sort, dir) {
  const column = SORT_COLUMNS[trimStr(sort)] || 'nama';
  const arah = trimStr(dir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  // Tanggal lahir terbaru berarti usia paling muda.
  if (column === 'tanggal_lahir') return `tanggal_lahir ${arah === 'DESC' ? 'ASC' : 'DESC'}, nama ASC`;
  return `${column} ${arah}, nama ASC`;
}

/** Batasi ukuran halaman. */
function clampPageSize(value) {
  const n = Number(value);
  if (!n || Number.isNaN(n)) return CONFIG.PAGE_SIZE_DEFAULT;
  return Math.min(Math.max(Math.round(n), 5), CONFIG.PAGE_SIZE_MAX);
}

function listGenerus(user, filters = {}) {
  const db = getDb();
  const { where, params } = buildFilter(user, filters);
  const size = clampPageSize(filters.ukuran);
  const total = db.prepare(`SELECT COUNT(*) AS c FROM generus WHERE ${where}`).get(...params).c;
  const totalPages = Math.max(1, Math.ceil(total / size));
  let page = Math.max(1, Number(filters.halaman) || 1);
  page = Math.min(page, totalPages);
  const rows = db
    .prepare(`SELECT * FROM generus WHERE ${where} ORDER BY ${buildOrder(filters.urut, filters.arah)} LIMIT ? OFFSET ?`)
    .all(...params, size, (page - 1) * size);
  return {
    rows: rows.map(mapRow),
    total,
    page,
    pageSize: size,
    totalPages,
    bolehUbah: bolehUbahData(user),
  };
}

/** Hanya staf admin yang boleh mengubah data. */
function bolehUbahData(user) {
  if (!user) return false;
  return [CONFIG.ROLES.SUPER_ADMIN, CONFIG.ROLES.ADMIN_DESA, CONFIG.ROLES.ADMIN_KELOMPOK].includes(user.peran);
}

/** Cek desa/kelompok terhadap lingkup peran. */
function inScope(user, desa, kelompok) {
  if (!user) return false;
  if (user.peran === CONFIG.ROLES.SUPER_ADMIN || user.peran === CONFIG.ROLES.VIEWER) return true;
  if (user.peran === CONFIG.ROLES.ADMIN_DESA) return desa === (user.desa || '');
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) {
    return desa === (user.desa || '') && kelompok === (user.kelompok || '');
  }
  return false;
}

function findRow(id) {
  return getDb().prepare('SELECT * FROM generus WHERE id = ?').get(trimStr(id));
}

function getGenerus(user, id) {
  const row = findRow(id);
  if (!row) throw new Error(`Data dengan ID ${trimStr(id)} tidak ditemukan.`);
  const scope = scopeGenerusWhere(user);
  const allowed = getDb()
    .prepare(`SELECT COUNT(*) AS c FROM generus WHERE id = ? AND ${scope.clause}`)
    .get(row.id, ...scope.params).c;
  if (!allowed) throw new Error('Anda tidak berhak melihat data ini.');
  return {
    baris: mapRow(row),
    riwayat: listLogsByTarget(row.id, 20),
    bolehUbah: bolehUbahData(user),
    bidangList: bidangTambahan.listBidangAktif(user),
    bidangNilai: bidangTambahan.getNilai(row.id),
  };
}

function validateData(data) {
  const errors = [];
  if (!data.nama || data.nama.length < 2) errors.push('Nama wajib diisi, minimal 2 huruf.');
  const iso = toISODate(data.tanggalLahir);
  if (!iso) {
    errors.push('Tanggal lahir wajib diisi dengan format yang benar.');
  } else {
    const age = calcAge(iso);
    if (age === null || age < 5 || age > 100) errors.push('Tanggal lahir tidak wajar. Periksa tahunnya.');
  }
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.push('Format email tidak benar.');
  if (data.noHP && !/^[0-9+\-\s]{8,20}$/.test(data.noHP)) errors.push('Nomor HP hanya boleh angka, 8 sampai 20 karakter.');
  if (data.keterampilan && data.keterampilan.length > 80) errors.push('Hobi atau keterampilan maksimal 80 huruf.');

  const ref = getReference();
  const map = {
    jenisKelamin: ref.JENIS_KELAMIN,
    status: ref.STATUS,
    kelas: ref.KELAS,
    desa: ref.DESA,
    kelompok: ref.KELOMPOK,
  };
  for (const key of Object.keys(map)) {
    const value = data[key];
    if (!value) continue;
    if (!map[key].includes(value)) errors.push(`Nilai ${key} "${value}" tidak ada di daftar referensi.`);
  }
  if (data.kelompok && data.desa) {
    const parent = ref.KELOMPOK_INDUK[data.kelompok];
    if (parent && parent !== data.desa) {
      errors.push(`Kelompok ${data.kelompok} masuk Desa ${parent}, bukan ${data.desa}.`);
    }
  }
  return errors;
}

function normalizeInput(input) {
  const d = input || {};
  return {
    id: trimStr(d.id),
    nama: toTitleCase(d.nama),
    email: normalizeEmail(d.email),
    tempatLahir: toTitleCase(d.tempatLahir),
    tanggalLahir: toISODate(d.tanggalLahir) || '',
    jenisKelamin: normalizeSpaces(d.jenisKelamin),
    status: normalizeSpaces(d.status),
    kelas: normalizeSpaces(d.kelas),
    desa: normalizeSpaces(d.desa),
    kelompok: normalizeSpaces(d.kelompok),
    noHP: trimStr(d.noHP),
    catatan: trimStr(d.catatan),
    keterampilan: trimStr(d.keterampilan),
    aktif: d.aktif === undefined ? true : d.aktif === true || d.aktif === 'true' || d.aktif === 'on' || d.aktif === '1',
  };
}

function duplicateWarnings(data, exceptId) {
  const db = getDb();
  const warnings = [];
  if (data.email) {
    const same = db.prepare('SELECT id, nama FROM generus WHERE email = ? AND id <> ?').all(data.email, exceptId || '');
    for (const row of same) warnings.push(`Email sama dengan ${row.nama} (${row.id}).`);
  }
  if (data.nama && data.tanggalLahir) {
    const same = db
      .prepare('SELECT id, nama FROM generus WHERE lower(nama) = lower(?) AND tanggal_lahir = ? AND id <> ?')
      .all(data.nama, data.tanggalLahir, exceptId || '');
    for (const row of same) warnings.push(`Nama dan tanggal lahir sama dengan ${row.nama} (${row.id}).`);
  }
  return warnings;
}

function nextId() {
  const db = getDb();
  const rows = db.prepare('SELECT id FROM generus').all();
  let max = 0;
  for (const row of rows) max = Math.max(max, parseGenerusNumber(row.id));
  return `GNR-${String(max + 1).padStart(4, '0')}`;
}

/** Simpan data baru atau ubah data lama. */
function saveGenerus(user, input, fotoPath) {
  if (!bolehUbahData(user)) throw new Error('Peran Anda hanya boleh melihat data.');
  const db = getDb();
  const data = normalizeInput(input);
  const ref = getReference();

  if (user.peran === CONFIG.ROLES.ADMIN_DESA && !data.desa) data.desa = user.desa || '';
  if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK && !data.kelompok) data.kelompok = user.kelompok || '';
  if (!data.desa && data.kelompok && ref.KELOMPOK_INDUK[data.kelompok]) data.desa = ref.KELOMPOK_INDUK[data.kelompok];

  let old = null;
  if (data.id) {
    old = findRow(data.id);
    if (!old) throw new Error(`Data dengan ID ${data.id} tidak ditemukan.`);
    const scope = scopeGenerusWhere(user);
    const allowed = db.prepare(`SELECT COUNT(*) AS c FROM generus WHERE id = ? AND ${scope.clause}`).get(old.id, ...scope.params).c;
    if (!allowed) throw new Error('Anda tidak berhak mengubah data ini.');

    if (!canViewSensitive(user)) {
      data.email = old.email || '';
      data.noHP = old.no_hp || '';
      data.tanggalLahir = old.tanggal_lahir || '';
    }
    if (user.peran === CONFIG.ROLES.ADMIN_KELOMPOK) {
      data.desa = old.desa || '';
      data.kelompok = old.kelompok || '';
    } else if (user.peran === CONFIG.ROLES.ADMIN_DESA) {
      data.desa = old.desa || '';
    }
  } else if (!inScope(user, data.desa, data.kelompok)) {
    throw new Error('Anda hanya boleh menambah data untuk wilayah Anda.');
  }

  const errors = validateData(data);
  if (errors.length) throw new Error(errors.join(' '));

  // Foto unggahan menang. Bila kosong, link Drive yang diisi dipakai.
  let fotoPathFinal = fotoPath || (old ? old.foto_path : '') || '';
  let fotoIdFinal = old ? old.foto_id || '' : '';
  const linkId = extractDriveFileId(input.fotoLink);
  if (linkId) {
    fotoIdFinal = linkId;
    fotoPathFinal = '';
  }
  const warnings = duplicateWarnings(data, data.id);
  const dup = warnings.length ? 1 : 0;
  const stamp = nowIso();
  const email = user.email;

  let id = data.id;
  if (old) {
    db.prepare(
      `UPDATE generus SET nama=?, email=?, tempat_lahir=?, tanggal_lahir=?, jenis_kelamin=?,
        status=?, kelas=?, desa=?, kelompok=?, foto_path=?, foto_id=?, no_hp=?, aktif=?, catatan=?,
        keterampilan=?, kemungkinan_duplikat=?, diubah_pada=?, diubah_oleh=? WHERE id=?`
    ).run(
      data.nama, data.email, data.tempatLahir, data.tanggalLahir, data.jenisKelamin,
      data.status, data.kelas, data.desa, data.kelompok, fotoPathFinal, fotoIdFinal, data.noHP,
      data.aktif ? 1 : 0, data.catatan, data.keterampilan, dup, stamp, email, old.id
    );
    writeLog({ email, aksi: CONFIG.ACTIONS.UPDATE, targetId: old.id, detail: `Ubah data ${data.nama}` });
  } else {
    id = nextId();
    db.prepare(
      `INSERT INTO generus (id, nama, email, tempat_lahir, tanggal_lahir, jenis_kelamin, status,
        kelas, desa, kelompok, foto_path, foto_id, no_hp, aktif, catatan, keterampilan,
        kemungkinan_duplikat, dibuat_pada, diubah_pada, diubah_oleh)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id, data.nama, data.email, data.tempatLahir, data.tanggalLahir, data.jenisKelamin,
      data.status, data.kelas, data.desa, data.kelompok, fotoPathFinal, fotoIdFinal, data.noHP,
      data.aktif ? 1 : 0, data.catatan, data.keterampilan, dup, stamp, stamp, email
    );
    writeLog({ email, aksi: CONFIG.ACTIONS.CREATE, targetId: id, detail: `Tambah data ${data.nama}` });
  }
  // Simpan nilai bidang tambahan yang boleh diisi pengguna ini.
  const allowedBidang = bidangTambahan.listBidangAktif(user);
  const nilaiBaru = {};
  for (const b of allowedBidang) {
    const key = `bidang_${b.id}`;
    if (Object.prototype.hasOwnProperty.call(input || {}, key)) nilaiBaru[b.id] = input[key];
  }
  bidangTambahan.saveNilai(id, nilaiBaru, allowedBidang.map((b) => b.id));

  return { ok: true, id, peringatan: warnings };
}

function setActive(user, id, aktif) {
  if (!bolehUbahData(user)) throw new Error('Peran Anda hanya boleh melihat data.');
  const db = getDb();
  const row = findRow(id);
  if (!row) throw new Error('Data tidak ditemukan.');
  const scope = scopeGenerusWhere(user);
  const allowed = db.prepare(`SELECT COUNT(*) AS c FROM generus WHERE id = ? AND ${scope.clause}`).get(row.id, ...scope.params).c;
  if (!allowed) throw new Error('Anda tidak berhak mengubah data ini.');
  const value = aktif === true || aktif === 'true' || aktif === 'on' || aktif === '1';
  db.prepare('UPDATE generus SET aktif = ?, diubah_pada = ?, diubah_oleh = ? WHERE id = ?').run(value ? 1 : 0, nowIso(), user.email, row.id);
  writeLog({
    email: user.email,
    aksi: value ? CONFIG.ACTIONS.UPDATE : CONFIG.ACTIONS.DELETE,
    targetId: row.id,
    detail: `${value ? 'Aktifkan kembali' : 'Nonaktifkan'} ${row.nama}`,
  });
  return { ok: true, id: row.id, aktif: value };
}

function deletePermanent(user, id) {
  if (!user || user.peran !== CONFIG.ROLES.SUPER_ADMIN) throw new Error('Hapus permanen hanya boleh dilakukan SUPER_ADMIN.');
  const row = findRow(id);
  if (!row) throw new Error('Data sudah tidak terdaftar di database generus. Hubungi admin respati.');
  bidangTambahan.deleteNilaiForGenerus(row.id);
  getDb().prepare('DELETE FROM generus WHERE id = ?').run(row.id);
  writeLog({ email: user.email, aksi: CONFIG.ACTIONS.DELETE, targetId: row.id, detail: `Hapus permanen ${row.nama}` });
  return { ok: true, id: row.id };
}

module.exports = {
  getReference,
  resetReferenceCache,
  listGenerus,
  getGenerus,
  saveGenerus,
  setActive,
  deletePermanent,
  mapRow,
  buildFilter,
  findRow,
};
