const express = require('express');
const { CONFIG } = require('../config');
const { requireAuth, requireManageData, requireRole, setFlash } = require('../middleware/auth');
const fieldForm = require('../services/fieldFormService');
const { getDb } = require('../db');
const {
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
} = require('../services/formulirService');

const router = express.Router();

// ---------- Admin / staff ----------
router.get('/', requireAuth, requireManageData, (req, res) => {
  const daftar = listForms(res.locals.currentUser);
  return res.render('formulir/index', { title: 'Formulir', daftar });
});

router.get('/baru', requireAuth, requireManageData, (req, res) => {
  const { CONFIG } = require('../config');
  const { getReference } = require('../services/generusService');
  const ref = getReference();
  const desaList = (ref && Array.isArray(ref.DESA) && ref.DESA.length) ? ref.DESA : CONFIG.DESA_LIST;
  const kelompokList = (ref && Array.isArray(ref.KELOMPOK) && ref.KELOMPOK.length) ? ref.KELOMPOK : CONFIG.KELOMPOK_LIST.map((x) => x.kelompok);
  return res.render('formulir/form', { title: 'Buat Formulir', form: null, desaList, kelompokList });
});

router.post('/', requireAuth, requireManageData, (req, res, next) => {
  try {
    const id = createForm(res.locals.currentUser, req.body);
    setFlash(req, 'success', 'Formulir dibuat. Tambahkan pertanyaan lalu kirim ke generus.');
    return res.redirect(`/formulir/${id}`);
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/formulir/baru');
  }
});

router.get('/saya', requireAuth, (req, res) => {
  if (res.locals.currentUser.peran !== CONFIG.ROLES.GENERUS) return res.redirect('/formulir');
  const daftar = listFormsForGenerus(res.locals.currentUser.generusId);
  return res.render('formulir/saya', { title: 'Formulir Saya', daftar });
});

// ---------- Field formulir (pindah dari menu Data Generus) ----------
router.get('/field', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res) => {
  return res.render('generus/field', {
    title: 'Field Formulir Generus',
    daftar: fieldForm.listFieldForm(),
  });
});

router.post('/field/simpan', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res) => {
  try {
    fieldForm.saveField(res.locals.currentUser, req.body);
    setFlash(req, 'success', 'Field formulir disimpan.');
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  return res.redirect('/formulir/field');
});

router.get('/:id', requireAuth, requireManageData, (req, res, next) => {
  try {
    const form = getForm(req.params.id);
    if (!form) throw new Error('Formulir tidak ditemukan.');
    if (!canManageForm(res.locals.currentUser, form)) throw new Error('Formulir ini di luar wilayah Anda.');
    return res.render('formulir/detail', { title: form.judul, form });
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/formulir');
  }
});

router.post('/:id/pertanyaan', requireAuth, requireManageData, (req, res, next) => {
  try {
    const form = getForm(req.params.id);
    if (!form || !canManageForm(res.locals.currentUser, form)) throw new Error('Formulir ini di luar wilayah Anda.');
    addQuestion(req.params.id, req.body);
    setFlash(req, 'success', 'Pertanyaan ditambahkan.');
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  return res.redirect(`/formulir/${req.params.id}`);
});

router.post('/:id/pertanyaan/:qid/hapus', requireAuth, requireManageData, (req, res) => {
  const form = getForm(req.params.id);
  if (!form || !canManageForm(res.locals.currentUser, form)) { setFlash(req, 'danger', 'Formulir ini di luar wilayah Anda.'); return res.redirect('/formulir'); }
  deleteQuestion(req.params.qid);
  setFlash(req, 'success', 'Pertanyaan dihapus.');
  return res.redirect(`/formulir/${req.params.id}`);
});

router.post('/:id/kirim', requireAuth, requireManageData, async (req, res, next) => {
  try {
    const form = getForm(req.params.id);
    if (!form || !canManageForm(res.locals.currentUser, form)) throw new Error('Formulir ini di luar wilayah Anda.');
    const n = await sendForm(req.params.id, res.locals.currentUser);
    setFlash(req, 'success', `Formulir dikirim ke ${n} akun generus.`);
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  return res.redirect(`/formulir/${req.params.id}`);
});

router.post('/:id/aktif', requireAuth, requireManageData, (req, res) => {
  const form = getForm(req.params.id);
  if (!form || !canManageForm(res.locals.currentUser, form)) { setFlash(req, 'danger', 'Formulir ini di luar wilayah Anda.'); return res.redirect('/formulir'); }
  toggleAktif(req.params.id, req.body.aktif === '1');
  setFlash(req, 'success', 'Status formulir diperbarui.');
  return res.redirect(`/formulir/${req.params.id}`);
});

router.post('/:id/hapus', requireAuth, requireManageData, (req, res) => {
  const form = getForm(req.params.id);
  if (!form || !canManageForm(res.locals.currentUser, form)) { setFlash(req, 'danger', 'Formulir ini di luar wilayah Anda.'); return res.redirect('/formulir'); }
  deleteForm(req.params.id);
  setFlash(req, 'success', 'Formulir dihapus.');
  return res.redirect('/formulir');
});

router.get('/:id/rekap', requireAuth, requireManageData, (req, res, next) => {
  try {
    const form = getForm(req.params.id);
    if (!form || !canManageForm(res.locals.currentUser, form)) throw new Error('Formulir ini di luar wilayah Anda.');
    const r = recap(req.params.id, res.locals.currentUser);
    if (!r) throw new Error('Formulir tidak ditemukan.');
    const teks = waText(req.params.id, res.locals.currentUser);
    return res.render('formulir/rekap', { title: `Rekap ${r.form.judul}`, r, teks });
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/formulir');
  }
});

// ---------- Generus ----------
router.get('/:id/isi', requireAuth, (req, res, next) => {
  if (res.locals.currentUser.peran !== CONFIG.ROLES.GENERUS) return res.redirect('/formulir');
  try {
    const form = getForm(req.params.id);
    if (!form || !form.aktif) throw new Error('Formulir tidak tersedia.');
    if (!canFill(form, res.locals.currentUser.generusId)) throw new Error('Formulir ini bukan untuk wilayah Anda.');
    const db = getDb();
    const sudah = db.prepare('SELECT id FROM formulir_jawaban WHERE formulir_id = ? AND generus_id = ?').get(form.id, res.locals.currentUser.generusId);
    return res.render('formulir/isi', { title: form.judul, form, sudah: !!sudah });
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/dashboard');
  }
});

router.post('/:id/isi', requireAuth, (req, res, next) => {
  if (res.locals.currentUser.peran !== CONFIG.ROLES.GENERUS) return res.redirect('/formulir');
  try {
    submitAnswer(req.params.id, res.locals.currentUser.generusId, req.body, req.body.balasan);
    setFlash(req, 'success', 'Jawaban formulir tersimpan. Terima kasih.');
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  return res.redirect('/dashboard');
});

module.exports = router;