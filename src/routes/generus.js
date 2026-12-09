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
  findRow,
} = require('../services/generusService');
const { qrDataUrl, kodeGenerus } = require('../services/presensiService');
const { syncPhotosFromFolder } = require('../services/driveFolderService');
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
  });
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const detail = getGenerus(res.locals.currentUser, req.params.id);
    const row = findRow(detail.baris.id);
    const qr = row ? await qrDataUrl(kodeGenerus(row), 300) : '';
    // Kembali ke daftar dengan filter yang sama. Generus kembali ke presensinya.
    return res.render('generus/detail', {
      title: detail.baris.nama,
      detail,
      qr,
      kembali: tujuanAman(req.query.kembali, kembaliBawaan(res.locals.currentUser)),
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
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/simpan', requireAuth, requireStaff, requireManageData, (req, res, next) => {
  upload.single('foto')(req, res, (uploadErr) => {
    if (uploadErr) {
      return res.status(400).render('generus/form', {
        title: req.body.id ? 'Ubah Generus' : 'Tambah Generus',
        mode: req.body.id ? 'ubah' : 'baru',
        data: { ...req.body, aktif: req.body.aktif === 'on', fotoPath: '' },
        error: uploadErr.message,
        peringatan: [],
        referensi: getReference(),
      });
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
      return res.status(400).render('generus/form', {
        title: req.body.id ? 'Ubah Generus' : 'Tambah Generus',
        mode: req.body.id ? 'ubah' : 'baru',
        data: { ...req.body, aktif: req.body.aktif === 'on', fotoPath: '' },
        error: err.message,
        peringatan: [],
        referensi: getReference(),
      });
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
  try {
    deletePermanent(res.locals.currentUser, req.params.id);
    setFlash(req, 'success', 'Data dihapus permanen.');
    // Kembali ke daftar dengan filter yang sama.
    return res.redirect(req.get('referer') || '/generus');
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
