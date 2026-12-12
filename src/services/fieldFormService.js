const { getDb } = require('../db');

function rowToObj(row) {
  if (!row) return null;
  return {
    kunci: row.kunci,
    label: row.label,
    tipe: row.tipe,
    urutan: row.urutan,
    aktif: Boolean(row.aktif),
    wajib: Boolean(row.wajib),
    boleh_lokal: Boolean(row.boleh_lokal),
  };
}

function listFieldForm() {
  return getDb()
    .prepare('SELECT * FROM field_form ORDER BY urutan ASC, kunci ASC')
    .all()
    .map(rowToObj);
}

function getFieldFormMap() {
  const map = {};
  for (const f of listFieldForm()) map[f.kunci] = f;
  return map;
}

function getAktifSet(user) {
  // Field bawaan aktif selalu bisa diisi staf. Super admin mengatur aktif/nonaktif.
  const set = new Set();
  for (const f of listFieldForm()) {
    if (f.aktif) set.add(f.kunci);
  }
  return set;
}

function saveField(user, body) {
  const kunci = String(body.kunci || '').trim();
  if (!kunci) throw new Error('Kunci field wajib diisi.');
  const ada = getDb().prepare('SELECT kunci FROM field_form WHERE kunci = ?').get(kunci);
  if (!ada) throw new Error('Field tidak ditemukan.');
  const label = String(body.label || '').trim();
  if (!label) throw new Error('Label wajib diisi.');
  const urutan = Number(body.urutan) || 0;
  const aktif = body.aktif === 'on' || body.aktif === 'true' || body.aktif === '1';
  const wajib = body.wajib === 'on' || body.wajib === 'true' || body.wajib === '1';
  const boleh_lokal = body.boleh_lokal === 'on' || body.boleh_lokal === 'true' || body.boleh_lokal === '1';
  // Field wajib tidak boleh dinonaktifkan.
  const wajibPaksa = (kunci === 'nama' || kunci === 'tanggalLahir');
  const finalWajib = wajibPaksa ? true : wajib;
  const row = getDb().prepare('SELECT wajib FROM field_form WHERE kunci = ?').get(kunci);
  const finalAktif = (row && row.wajib) || wajibPaksa ? true : aktif;
  getDb().prepare(`
    UPDATE field_form
    SET label = ?, urutan = ?, aktif = ?, wajib = ?, boleh_lokal = ?
    WHERE kunci = ?
  `).run(label, urutan, finalAktif ? 1 : 0, finalWajib ? 1 : 0, boleh_lokal ? 1 : 0, kunci);
}

module.exports = {
  listFieldForm,
  getFieldFormMap,
  getAktifSet,
  saveField,
};