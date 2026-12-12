const { getDb } = require('../db');
const { nowIso, trimStr } = require('../utils/helpers');
const { scopeGenerusWhere } = require('./authService');
const { kirimKeGenerus } = require('./pushService');

function listForms(user) {
  const db = getDb();
  let where = '1=1';
  const params = [];
  if (user.peran !== 'SUPER_ADMIN' && user.peran !== 'VIEWER') {
    if (user.desa) { where += ' AND (desa IS NULL OR desa = ?)'; params.push(user.desa); }
    if (user.kelompok) { where += ' AND (kelompok IS NULL OR kelompok = ?)'; params.push(user.kelompok); }
  }
  return db.prepare(`SELECT * FROM formulir WHERE ${where} ORDER BY waktu_buat DESC, id DESC`).all(...params);
}

function getForm(id) {
  const db = getDb();
  const form = db.prepare('SELECT * FROM formulir WHERE id = ?').get(id);
  if (!form) return null;
  const questions = db.prepare('SELECT * FROM formulir_pertanyaan WHERE formulir_id = ? ORDER BY urutan ASC, id ASC').all(id);
  return { ...form, questions };
}

function createForm(user, body) {
  const db = getDb();
  const judul = trimStr(body.judul);
  if (!judul) throw new Error('Judul formulir wajib diisi.');
  const deskripsi = trimStr(body.deskripsi);
  const jenis = trimStr(body.jenis) || 'aspirasi';
  const desa = user.peran === 'SUPER_ADMIN' ? (trimStr(body.desa) || null) : (user.desa || null);
  const kelompok = user.peran === 'SUPER_ADMIN' ? (trimStr(body.kelompok) || null) : (user.kelompok || null);
  const info = db.prepare('INSERT INTO formulir (judul, deskripsi, jenis, desa, kelompok, pembuat_id, aktif, waktu_buat) VALUES (?, ?, ?, ?, ?, ?, 1, ?)')
    .run(judul, deskripsi, jenis, desa, kelompok, user.id, nowIso());
  return info.lastInsertRowid;
}

function addQuestion(formId, body) {
  const db = getDb();
  const label = trimStr(body.label);
  if (!label) throw new Error('Pertanyaan wajib diisi.');
  const tipe = trimStr(body.tipe) || 'teks';
  const opsi = trimStr(body.opsi) || null;
  const wajib = body.wajib ? 1 : 0;
  const urutan = Number(body.urutan) || 0;
  db.prepare('INSERT INTO formulir_pertanyaan (formulir_id, label, tipe, opsi, wajib, urutan) VALUES (?, ?, ?, ?, ?, ?)')
    .run(formId, label, tipe, opsi, wajib, urutan);
}

function deleteQuestion(id) {
  getDb().prepare('DELETE FROM formulir_pertanyaan WHERE id = ?').run(id);
}

function toggleAktif(id, aktif) {
  getDb().prepare('UPDATE formulir SET aktif = ? WHERE id = ?').run(aktif ? 1 : 0, id);
}

function deleteForm(id) {
  getDb().prepare('DELETE FROM formulir WHERE id = ?').run(id);
}

function generusInScope(user) {
  const db = getDb();
  const scope = scopeGenerusWhere(user);
  // scopeGenerusWhere expects user with peran; for staff it filters. For super admin no filter.
  return db.prepare(`SELECT id FROM generus WHERE aktif = 1 AND ${scope.clause}`).all(...scope.params).map((r) => r.id);
}

async function sendForm(formId, user) {
  const db = getDb();
  const form = getForm(formId);
  if (!form) throw new Error('Formulir tidak ditemukan.');
  const ids = generusInScope(user);
  const tautan = `/formulir/${formId}/isi`;
  for (const gid of ids) {
    try {
      db.prepare('INSERT INTO notifikasi (generus_id, jenis, judul, isi, tautan, waktu, dibaca) VALUES (?, ?, ?, ?, ?, ?, 0)')
        .run(gid, 'formulir', form.judul, form.deskripsi || 'Silakan isi formulir ini.', tautan, nowIso());
    } catch (e) {}
    // best-effort push
    try {
      await kirimKeGenerus(gid, { title: form.judul, body: form.deskripsi || 'Formulir baru tersedia.', url: tautan });
    } catch (e) {}
  }
  return ids.length;
}

function canManageForm(user, form) {
  if (!user || !form) return false;
  if (user.peran === 'SUPER_ADMIN' || user.peran === 'VIEWER') return true;
  if (user.peran === 'ADMIN_DESA') {
    if (form.desa && form.desa !== user.desa) return false;
    return true;
  }
  if (user.peran === 'ADMIN_KELOMPOK') {
    if (form.desa && form.desa !== user.desa) return false;
    if (form.kelompok && form.kelompok !== user.kelompok) return false;
    return true;
  }
  return false;
}

function listFormsForGenerus(generusId) {
  const db = getDb();
  const g = db.prepare('SELECT desa, kelompok FROM generus WHERE id = ?').get(generusId);
  if (!g) return [];
  const forms = db.prepare('SELECT * FROM formulir WHERE aktif = 1 ORDER BY waktu_buat DESC, id DESC').all();
  return forms
    .filter((f) => (!f.desa || f.desa === g.desa) && (!f.kelompok || f.kelompok === g.kelompok))
    .map((f) => {
      const sudah = db.prepare('SELECT id FROM formulir_jawaban WHERE formulir_id = ? AND generus_id = ?').get(f.id, generusId);
      return { ...f, sudah: !!sudah };
    });
}

function canFill(form, generusId) {
  const db = getDb();
  const g = db.prepare('SELECT desa, kelompok FROM generus WHERE id = ?').get(generusId);
  if (!g || !form || !form.aktif) return false;
  if (form.desa && form.desa !== g.desa) return false;
  if (form.kelompok && form.kelompok !== g.kelompok) return false;
  return true;
}

function submitAnswer(formId, generusId, answers, balasan) {
  const db = getDb();
  const form = getForm(formId);
  if (!form || !form.aktif) throw new Error('Formulir tidak tersedia.');
  if (!canFill(form, generusId)) throw new Error('Formulir ini bukan untuk wilayah Anda.');
  // one submission per generus
  const ada = db.prepare('SELECT id FROM formulir_jawaban WHERE formulir_id = ? AND generus_id = ?').get(formId, generusId);
  if (ada) throw new Error('Anda sudah mengisi formulir ini.');
  const info = db.prepare('INSERT INTO formulir_jawaban (formulir_id, generus_id, waktu, balasan) VALUES (?, ?, ?, ?)').run(formId, generusId, nowIso(), (balasan || '').trim() || null);
  const jawabanId = info.lastInsertRowid;
  const ins = db.prepare('INSERT INTO formulir_jawaban_detail (jawaban_id, pertanyaan_id, nilai) VALUES (?, ?, ?)');
  for (const q of form.questions) {
    const val = answers[String(q.id)] != null ? String(answers[String(q.id)]).trim() : '';
    if (q.wajib && !val) throw new Error(`Pertanyaan "${q.label}" wajib diisi.`);
    ins.run(jawabanId, q.id, val);
  }
  return jawabanId;
}

function recap(formId, user) {
  const db = getDb();
  const form = getForm(formId);
  if (!form) return null;
  const jawaban = db.prepare('SELECT j.*, g.nama, g.desa, g.kelompok FROM formulir_jawaban j JOIN generus g ON g.id = j.generus_id WHERE j.formulir_id = ? ORDER BY j.waktu DESC').all(formId);
  const details = db.prepare('SELECT * FROM formulir_jawaban_detail WHERE jawaban_id IN (SELECT id FROM formulir_jawaban WHERE formulir_id = ?)').all(formId);
  const byJawaban = {};
  for (const d of details) {
    if (!byJawaban[d.jawaban_id]) byJawaban[d.jawaban_id] = {};
    byJawaban[d.jawaban_id][d.pertanyaan_id] = d.nilai;
  }
  // counts per question for pilihan
  const counts = {};
  for (const q of form.questions) {
    if (q.tipe === 'pilihan') {
      counts[q.id] = {};
      for (const j of jawaban) {
        const val = (byJawaban[j.id] || {})[q.id] || '';
        if (val) counts[q.id][val] = (counts[q.id][val] || 0) + 1;
      }
    }
  }
  return { form, jawaban, byJawaban, counts };
}

function waText(formId, user) {
  const r = recap(formId, user);
  if (!r) return '';
  const lines = [];
  lines.push(`Rekap Formulir: ${r.form.judul}`);
  lines.push(`Jenis: ${r.form.jenis}`);
  lines.push(`Jumlah jawaban: ${r.jawaban.length}`);
  lines.push('');
  for (const q of r.form.questions) {
    lines.push(`Pertanyaan: ${q.label}`);
    if (q.tipe === 'pilihan') {
      const c = r.counts[q.id] || {};
      for (const [k, v] of Object.entries(c)) lines.push(`- ${k}: ${v}`);
    } else {
      lines.push(`(jawaban teks/angka: ${r.jawaban.length} entri)`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

module.exports = {
  listForms,
  listFormsForGenerus,
  canManageForm,
  getForm,
  createForm,
  addQuestion,
  deleteQuestion,
  toggleAktif,
  deleteForm,
  sendForm,
  canFill,
  submitAnswer,
  recap,
  waText,
  generusInScope,
};