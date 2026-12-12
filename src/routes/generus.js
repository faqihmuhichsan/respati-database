const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { CONFIG } = require('../config');
const { requireAuth, requireManageData, requireRole, requireStaff, setFlash } = require('../middleware/auth');
const {
  listGenerus,
  getGenerus,
  saveGenerus,
  setActive,
  deletePermanent,
  getReference,
} = require('../services/generusService');
const bidangTambahan = require('../services/bidangTambahanService');
const fieldForm = require('../services/fieldFormService');
const referensiService = require('../services/referensiService');
const { qrDataUrl } = require('../services/presensiService');
const { syncPhotosFromFolder } = require('../services/driveFolderService');
const { daftarAkunWa } = require('../services/rekapShareService');
const { tujuanAman } = require('../utils/kembali');

/** Alamat kembali: generus ke presensinya, staf ke daftar atau detail. */
function kembaliBawaan(user, id = '') {
  if (user && user.peran === CONFIG.ROLES.GENERUS) return '/presensi/saya';
  return id ? `/generus/${encodeURIComponent(id)}` : '/generus';
}

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    fs.mkdirSync(CONFIG.UPLOAD_DIR, { recursive: true });
    cb(null, CONFIG.UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' }[file.mimetype] || '.jpg';
    cb(null, `foto-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: CONFIG.MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.mimetype)) return cb(new Error('File harus gambar JPG, PNG, WEBP, atau GIF.'));
    return cb(null, true);
  },
});

/** Form kembali dengan pesan galat. Tidak ada halaman error 400. */
function renderForm(req, res, pesan) {
  const data = req.body || {};
  const mode = data.id ? 'ubah' : 'baru';
  const user = res.locals.currentUser;
  const bidangList = bidangTambahan.listBidangAktif(user);
  const bidangNilai = {};
  for (const b of bidangList) {
    const key = `bidang_${b.id}`;
    if (Object.prototype.hasOwnProperty.call(data, key)) bidangNilai[b.id] = data[key];
  }
  return res.status(400).render('generus/form', {
    title: (mode === 'ubah' ? 'Ubah ' : 'Tambah ') + (data.nama || 'generus'),
    mode,
    data: { ...data, aktif: data.aktif === 'on' || data.aktif === true },
    error: pesan,
    peringatan: [],
    referensi: getReference(),
    bidangList,
    bidangNilai,
    fieldForm: fieldForm.getFieldFormMap(),
  });
}

function filtersFromQuery(query) {
  return {
    cari: query.cari || '',
    desa: query.desa || '',
    kelompok: query.kelompok || '',
    kelas: query.kelas || '',
    status: query.status || '',
    jenisKelamin: query.jenisKelamin || '',
    aktif: query.aktif || '',
    duplikat: query.duplikat || '',
    foto: query.foto || '',
    urut: query.urut || 'nama',
    arah: query.arah || 'asc',
    halaman: query.halaman || 1,
    ukuran: query.ukuran || 20,
  };
}

router.get('/', requireAuth, requireStaff, (req, res) => {
  const filters = filtersFromQuery(req.query);
  const hasil = listGenerus(res.locals.currentUser, filters);
  return res.render('generus/list', { title: 'Data Generus', filters, hasil });
});

// Daftar akun generus sebagai teks siap tempel di WhatsApp.
router.get('/akun-wa', requireAuth, requireStaff, (req, res, next) => {
  try {
    const alamat = `${req.protocol}://${req.get('host')}`;
    const data = daftarAkunWa(res.locals.currentUser, alamat);
    return res.render('generus/akun-wa', { title: 'Daftar Akun WhatsApp', data });
  } catch (err) {
    return next(err);
  }
});

// Cetak banyak kartu sekaligus: 10 kartu 85,6 x 54 mm per lembar A4.
const KARTU_PER_LEMBAR = 10;
const BATAS_KARTU = 200;
// QR login tidak berubah. Simpan agar halaman berikutnya tidak membuat ulang.
const qrLoginCache = new Map();

async function qrLoginUntuk(req, baris) {
  const base = `${req.protocol}://${req.get('host')}`;
  const kunci = `${base}|${baris.id}`;
  if (qrLoginCache.has(kunci)) return qrLoginCache.get(kunci);
  const dataUrl = await qrDataUrl(`${base}/login?u=${encodeURIComponent(baris.id)}`, 240);
  qrLoginCache.set(kunci, dataUrl);
  return dataUrl;
}

router.get('/kartu-cetak', requireAuth, requireStaff, async (req, res, next) => {
  try {
    const filters = filtersFromQuery(req.query);
    filters.ukuran = BATAS_KARTU;
    const hasil = listGenerus(res.locals.currentUser, filters);
    const rows = [];
    for (const baris of hasil.rows) {
      rows.push({ ...baris, qrLogin: await qrLoginUntuk(req, baris) });
    }
    const params = new URLSearchParams();
    for (const key of ['cari', 'desa', 'kelompok', 'kelas', 'status', 'jenisKelamin', 'aktif', 'duplikat', 'foto', 'urut', 'arah']) {
      const value = filters[key];
      if (value !== '' && value !== null && value !== undefined) params.set(key, value);
    }
    return res.render('generus/kartu-cetak', {
      title: 'Cetak Kartu',
      hasil: { ...hasil, rows },
      filters,
      kembali: tujuanAman(req.query.kembali, '/generus'),
      jumlah: rows.length,
      total: hasil.total,
      totalPages: hasil.totalPages,
      halaman: hasil.page,
      mulai: hasil.total ? (hasil.page - 1) * hasil.pageSize + 1 : 0,
      selesai: hasil.total ? Math.min(hasil.page * hasil.pageSize, hasil.total) : 0,
      filterQs: params.toString(),
      lembar: Math.ceil(rows.length / KARTU_PER_LEMBAR),
      layout: false,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/baru', requireAuth, requireStaff, requireManageData, (req, res) => {
  const data = {
    id: '', nama: '', email: '', tempatLahir: '', tanggalLahir: '', jenisKelamin: '',
    status: '', kelas: '', desa: res.locals.currentUser.desa || '', kelompok: '', noHP: '',
    catatan: '', aktif: true, fotoPath: '',
  };
  return res.render('generus/form', {
    title: 'Tambah Generus',
    mode: 'baru',
    data,
    error: null,
    peringatan: [],
    referensi: getReference(),
    bidangList: bidangTambahan.listBidangAktif(res.locals.currentUser),
    bidangNilai: {},
    fieldForm: fieldForm.getFieldFormMap(),
  });
});

// Pengelolaan bidang tambahan (hanya super admin).
router.get('/bidang', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res) => {
  return res.render('generus/bidang', {
    title: 'Bidang Tambahan Data Generus',
    daftar: bidangTambahan.listBidang(),
  });
});

router.get('/bidang/baru', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res) => {
  return res.render('generus/bidang-form', {
    title: 'Tambah Bidang Tambahan',
    mode: 'baru',
    data: { id: '', nama: '', label: '', tipe: 'teks', urutan: 0, aktif: true, boleh_lokal: false },
    error: null,
  });
});

router.get('/bidang/:id/ubah', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res, next) => {
  try {
    const row = bidangTambahan.getBidang(req.params.id);
    if (!row) throw new Error('Bidang tidak ditemukan.');
    return res.render('generus/bidang-form', {
      title: `Ubah ${row.label || row.nama}`,
      mode: 'ubah',
      data: {
        id: row.id,
        nama: row.nama,
        label: row.label,
        tipe: row.tipe,
        urutan: row.urutan,
        aktif: Boolean(row.aktif),
        boleh_lokal: Boolean(row.boleh_lokal),
      },
      error: null,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/bidang/simpan', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res, next) => {
  try {
    bidangTambahan.saveBidang(res.locals.currentUser, req.body);
    setFlash(req, 'success', 'Bidang tambahan disimpan.');
    return res.redirect('/generus/bidang');
  } catch (err) {
    return res.status(400).render('generus/bidang-form', {
      title: 'Bidang Tambahan',
      mode: req.body.id ? 'ubah' : 'baru',
      data: {
        id: req.body.id || '',
        nama: req.body.nama || '',
        label: req.body.label || '',
        tipe: req.body.tipe || 'teks',
        urutan: req.body.urutan || 0,
        aktif: req.body.aktif === 'on' || req.body.aktif === 'true' || req.body.aktif === '1',
        boleh_lokal: req.body.boleh_lokal === 'on' || req.body.boleh_lokal === 'true' || req.body.boleh_lokal === '1',
      },
      error: err.message,
    });
  }
});

router.post('/bidang/:id/hapus', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res, next) => {
  try {
    bidangTambahan.deleteBidang(res.locals.currentUser, req.params.id);
    setFlash(req, 'success', 'Bidang tambahan dihapus.');
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  return res.redirect('/generus/bidang');
});

// Pengelolaan field bawaan formulir (hanya super admin).
router.get('/field', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res) => {
  return res.render('generus/field', {
    title: 'Field Formulir Generus',
    daftar: fieldForm.listFieldForm(),
  });
});

router.post('/field/simpan', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res, next) => {
  try {
    fieldForm.saveField(res.locals.currentUser, req.body);
    setFlash(req, 'success', 'Field formulir disimpan.');
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  return res.redirect('/generus/field');
});

// Pengelolaan opsi pilihan (referensi) dropdown formulir.
router.get('/referensi', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res) => {
  const rows = referensiService.listAll();
  const grouped = {};
  for (const k of referensiService.KATEGORI) grouped[k] = [];
  for (const r of rows) {
    if (!grouped[r.kategori]) grouped[r.kategori] = [];
    grouped[r.kategori].push(r);
  }
  const desaList = (grouped.DESA || []).map((r) => r.nilai);
  return res.render('generus/referensi', {
    title: 'Opsi Pilihan Formulir',
    grouped,
    desaList,
    kategoriLabel: referensiService.LABEL,
  });
});

router.post('/referensi/simpan', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res) => {
  try {
    referensiService.saveReferensi(res.locals.currentUser, req.body);
    setFlash(req, 'success', 'Opsi pilihan disimpan.');
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  return res.redirect('/generus/referensi');
});

router.post('/referensi/:id/hapus', requireAuth, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res) => {
  try {
    referensiService.deleteReferensi(res.locals.currentUser, req.params.id);
    setFlash(req, 'success', 'Opsi pilihan dihapus.');
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  return res.redirect('/generus/referensi');
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const detail = getGenerus(res.locals.currentUser, req.params.id);
    // Kembali ke daftar dengan filter yang sama. Generus kembali ke presensinya.
    return res.render('generus/detail', {
      title: detail.baris.nama,
      detail,
      kembali: tujuanAman(req.query.kembali, kembaliBawaan(res.locals.currentUser)),
      fieldForm: fieldForm.getFieldFormMap(),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/kartu', requireAuth, async (req, res, next) => {
  try {
    const detail = getGenerus(res.locals.currentUser, req.params.id);
    const baris = { ...detail.baris, qrLogin: await qrLoginUntuk(req, detail.baris) };
    return res.render('generus/kartu', {
      title: `Kartu ${detail.baris.nama}`,
      baris,
      layout: false,
      kembali: tujuanAman(req.query.kembali, kembaliBawaan(res.locals.currentUser, detail.baris.id)),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/ubah', requireAuth, requireStaff, requireManageData, (req, res, next) => {
  try {
    const detail = getGenerus(res.locals.currentUser, req.params.id);
    return res.render('generus/form', {
      title: `Ubah ${detail.baris.nama}`,
      mode: 'ubah',
      data: detail.baris,
      error: null,
      peringatan: [],
      referensi: getReference(),
      bidangList: detail.bidangList || bidangTambahan.listBidangAktif(res.locals.currentUser),
      bidangNilai: detail.bidangNilai || {},
      fieldForm: fieldForm.getFieldFormMap(),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/simpan', requireAuth, requireStaff, requireManageData, (req, res, next) => {
  upload.single('foto')(req, res, (uploadErr) => {
    if (uploadErr) {
      return renderForm(req, res, uploadErr.message);
    }
    const fotoPath = req.file ? path.basename(req.file.filename) : '';
    try {
      const hasil = saveGenerus(res.locals.currentUser, req.body, fotoPath);
      setFlash(req, 'success', `Data ${hasil.id} tersimpan.`);
      if (hasil.peringatan.length) setFlash(req, 'warning', `Peringatan: ${hasil.peringatan.join(' ')}`);
      return res.redirect(`/generus/${encodeURIComponent(hasil.id)}`);
    } catch (err) {
      if (req.file) {
        try {
          fs.unlinkSync(req.file.path);
        } catch (unlinkErr) {
          // Abaikan: file sementara sudah tidak ada.
        }
      }
      return renderForm(req, res, err.message);
    }
  });
});

router.post('/sinkron-foto', requireAuth, requireStaff, requireRole(CONFIG.ROLES.SUPER_ADMIN), async (req, res) => {
  try {
    const hasil = await syncPhotosFromFolder(req.body.folder, { dryRun: false, email: res.locals.currentUser.email });
    setFlash(
      req,
      'success',
      `Sinkron foto selesai: ${hasil.matched.length} foto cocok dari ${hasil.totalFile} foto di folder. ${hasil.tanpaFoto.length} generus belum punya foto cocok.`
    );
  } catch (err) {
    setFlash(req, 'danger', err.message);
  }
  res.redirect('/generus');
});

router.post('/:id/aktif', requireAuth, requireStaff, requireManageData, (req, res, next) => {
  try {
    const aktif = req.body.aktif === 'true';
    setActive(res.locals.currentUser, req.params.id, aktif);
    setFlash(req, 'success', aktif ? 'Data diaktifkan kembali.' : 'Data dinonaktifkan.');
    return res.redirect(req.get('referer') || '/generus');
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/hapus', requireAuth, requireStaff, requireRole(CONFIG.ROLES.SUPER_ADMIN), (req, res, next) => {
  // Kembali ke daftar dengan filter yang sama, bukan ke halaman detail data yang dihapus.
  const referer = String(req.get('referer') || '');
  const kembali = referer.includes('/generus/' + encodeURIComponent(req.params.id)) ? '/generus' : (referer || '/generus');
  try {
    deletePermanent(res.locals.currentUser, req.params.id);
    setFlash(req, 'success', 'Data generus dihapus permanen.');
    return res.redirect(kembali);
  } catch (err) {
    // Data yang sudah dihapus tidak membuat halaman galat.
    setFlash(req, 'warning', err.message);
    return res.redirect(kembali);
  }
});


module.exports = router;
