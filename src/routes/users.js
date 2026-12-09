const express = require('express');
const { CONFIG } = require('../config');
const { requireRole, setFlash } = require('../middleware/auth');
const {
  listStaffAccounts,
  listGenerusAccounts,
  masihPasswordBawaan,
  hitungPasswordBawaan,
  periksaPasswordBawaanTertunda,
  createUser,
  updateUser,
  updateUserPassword,
  deleteUser,
  getUserById,
  createGenerusAccounts,
} = require('../services/authService');
const { getDb } = require('../db');
const { writeLog } = require('../services/logService');
const { getReference } = require('../services/generusService');
const { tujuanAman } = require('../utils/kembali');

const router = express.Router();
router.use(requireRole(CONFIG.ROLES.SUPER_ADMIN));

router.get('/', async (req, res, next) => {
  try {
    // Ingat tab terakhir. Membuka /pengguna tanpa parameter kembali ke tab itu.
    const kueri = req.originalUrl.split('?')[1] || '';
    if (!kueri && req.session && req.session.penggunaTerakhir) {
      return res.redirect(req.session.penggunaTerakhir);
    }
    if (kueri && req.session) req.session.penggunaTerakhir = '/pengguna?' + kueri;
    const jenis = req.query.jenis === 'generus' ? 'generus' : 'staf';
    const cari = String(req.query.cari || '').trim();
    const db = getDb();
    const totalGenerus = db.prepare('SELECT COUNT(*) AS c FROM generus').get().c;
    const akunGenerus = db
      .prepare('SELECT COUNT(*) AS c FROM pengguna WHERE peran = ?')
      .get(CONFIG.ROLES.GENERUS).c;
    const generus = jenis === 'generus'
      ? listGenerusAccounts({ cari, halaman: req.query.halaman, ukuran: req.query.ukuran })
      : null;
    if (generus) {
      for (const u of generus.rows) {
        u.passwordBawaan = await masihPasswordBawaan(u);
        delete u.password_hash;
      }
    }
    // Periksa sedikit akun yang belum bertanda, supaya angka cepat lengkap.
    await periksaPasswordBawaanTertunda(10);
    const passwordAwal = hitungPasswordBawaan();
    return res.render('users/list', {
      title: 'Kelola Pengguna',
      jenis,
      cari,
      daftar: jenis === 'generus' ? [] : listStaffAccounts(),
      generus,
      totalGenerus,
      akunGenerus,
      passwordAwal,
    });
  } catch (err) {
    return next(err);
  }
});

// Buat akun login untuk semua generus yang belum punya. Aman diulang.
router.post('/akun-generus', async (req, res, next) => {
  try {
    const hasil = await createGenerusAccounts();
    setFlash(
      req,
      'success',
      hasil.dibuat
        ? `${hasil.dibuat} akun generus dibuat. Username = ID generus, password = tanggal lahir (DDMMYYYY).`
        : 'Semua generus sudah punya akun.'
    );
    return res.redirect('/pengguna?jenis=generus');
  } catch (err) {
    return next(err);
  }
});

router.get('/baru', (req, res) => {
  res.render('users/form', {
    title: 'Tambah Pengguna',
    mode: 'baru',
    data: { id: '', email: '', nama: '', peran: CONFIG.ROLES.VIEWER, desa: '', kelompok: '', aktif: true },
    error: null,
    referensi: getReference(),
    kembali: tujuanAman(req.query.kembali, '/pengguna'),
  });
});

router.get('/:id/ubah', (req, res, next) => {
  const user = getUserById(req.params.id);
  if (!user) return next(new Error('Pengguna tidak ditemukan.'));
  return res.render('users/form', {
    title: `Ubah ${user.nama}`,
    mode: 'ubah',
    data: user,
    error: null,
    referensi: getReference(),
    kembali: tujuanAman(req.query.kembali, '/pengguna'),
  });
});

router.post('/simpan', async (req, res, next) => {
  const id = String(req.body.id || '').trim();
  const email = String(req.body.email || '').trim();
  const password = String(req.body.password || '');
  const kembali = tujuanAman(req.body.kembali, '/pengguna');
  try {
    if (id) {
      updateUser(id, { ...req.body, currentEmail: res.locals.currentUser.email });
      if (password) await updateUserPassword(Number(id), password);
      writeLog({ email: res.locals.currentUser.email, aksi: CONFIG.ACTIONS.UPDATE, targetId: null, detail: `Ubah pengguna ${email}` });
      setFlash(req, 'success', `Pengguna ${email} tersimpan.`);
      return res.redirect(kembali);
    }
    if (!password || password.length < 6) throw new Error('Password minimal 6 karakter.');
    await createUser({ ...req.body, email });
    writeLog({ email: res.locals.currentUser.email, aksi: CONFIG.ACTIONS.CREATE, targetId: null, detail: `Tambah pengguna ${email}` });
    setFlash(req, 'success', `Pengguna ${email} dibuat.`);
    return res.redirect(kembali);
  } catch (err) {
    return res.status(400).render('users/form', {
      title: id ? 'Ubah Pengguna' : 'Tambah Pengguna',
      mode: id ? 'ubah' : 'baru',
      data: { ...req.body, id, email, aktif: req.body.aktif === 'on' || req.body.aktif === 'true' },
      error: err.message,
      referensi: getReference(),
      kembali,
    });
  }
});

router.post('/:id/aktif', (req, res, next) => {
  try {
    const target = getUserById(req.params.id);
    if (!target) throw new Error('Pengguna tidak ditemukan.');
    updateUser(target.id, {
      nama: target.nama,
      peran: target.peran,
      desa: target.desa,
      kelompok: target.kelompok,
      aktif: req.body.aktif === 'true',
      currentEmail: res.locals.currentUser.email,
    });
    setFlash(req, 'success', req.body.aktif === 'true' ? 'Pengguna diaktifkan.' : 'Pengguna dinonaktifkan.');
    return res.redirect(tujuanAman(req.body.kembali, target.peran === CONFIG.ROLES.GENERUS ? '/pengguna?jenis=generus' : '/pengguna'));
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/hapus', (req, res, next) => {
  try {
    const target = getUserById(req.params.id);
    if (!target) throw new Error('Pengguna tidak ditemukan.');
    deleteUser(target.id, res.locals.currentUser.email);
    writeLog({ email: res.locals.currentUser.email, aksi: CONFIG.ACTIONS.DELETE, targetId: null, detail: `Hapus pengguna ${target.email}` });
    setFlash(req, 'success', `Pengguna ${target.email} dihapus.`);
    return res.redirect(tujuanAman(req.body.kembali, target.peran === CONFIG.ROLES.GENERUS ? '/pengguna?jenis=generus' : '/pengguna'));
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
