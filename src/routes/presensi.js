const express = require('express');
const { CONFIG } = require('../config');
const { requireAuth, requireRole, requireManageData, requireStaff, setFlash } = require('../middleware/auth');
const { findRow } = require('../services/generusService');
const {
  listAcara,
  getAcara,
  createAcara,
  setAcaraAktif,
  deleteAcara,
  tokenAcara,
  tokenAcaraValid,
  sisaDetik,
  urlAcara,
  qrDataUrl,
  kodeGenerus,
  cariGenerusDariKode,
  catatHadir,
  rekapAcara,
  riwayatGenerus,
  rekapCsv,
  rekapIzinCsv,
  ringkasanIzin,
  acaraTerbukaUntuk,
  ajukanIzin,
  putusIzin,
  setJamMulai,
  bisaLihatAcara,
  bisaKelolaAcara,
  rekapTahunan,
  tindakLanjut,
  pengingatAcara,
} = require('../services/presensiService');
const { masihPasswordBawaan } = require('../services/authService');
const { rekapKehadiranWa, teksAcaraWa } = require('../services/rekapShareService');

const router = express.Router();

function dataSaya(user) {
  const row = findRow(user.generusId);
  if (!row) throw new Error('Data generus untuk akun ini tidak ditemukan.');
  return row;
}

function galat(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Acara yang boleh dibuka user. Di luar wilayah = tidak ditemukan. */
function acaraTerlihat(user, id) {
  const acara = getAcara(id);
  if (!bisaLihatAcara(user, acara)) {
    throw galat(403, 'Acara ini di luar wilayah Anda. Hanya pembuat acara dan Admin Respati yang bisa membukanya.');
  }
  return acara;
}

function pastikanKelola(user, acara) {
  if (!bisaKelolaAcara(user, acara)) {
    throw galat(403, 'Acara ini bukan acara Anda. Admin desa dan kelompok hanya mengelola acara wilayahnya sendiri.');
  }
}

// ---------- Halaman generus ----------

router.get('/saya', requireAuth, requireRole(CONFIG.ROLES.GENERUS), async (req, res, next) => {
  try {
    const row = dataSaya(res.locals.currentUser);
    const qr = await qrDataUrl(kodeGenerus(row), 460);
    const akun = require('../db')
      .getDb()
      .prepare('SELECT id, generus_id, password_hash, password_bawaan FROM pengguna WHERE id = ?')
      .get(res.locals.currentUser.id);
    const passwordBawaan = akun ? await masihPasswordBawaan(akun) : false;
    return res.render('presensi/saya', {
      title: 'Presensi Saya',
      baris: row,
      qr,
      riwayat: riwayatGenerus(row.id),
      acaraTerbuka: acaraTerbukaUntuk(row.id),
      pengingat: pengingatAcara(row.id),
      passwordBawaan,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/acara/:id', requireAuth, requireRole(CONFIG.ROLES.GENERUS), (req, res, next) => {
  try {
    const acara = getAcara(req.params.id);
    const token = String(req.query.t || '');
    const sah = acara.aktif && tokenAcaraValid(acara.id, token);
    return res.render('presensi/acara', {
      title: `Presensi ${acara.nama}`,
      acara,
      token,
      sah,
      sudah: Boolean(
        require('../db')
          .getDb()
          .prepare('SELECT 1 FROM presensi WHERE acara_id = ? AND generus_id = ?')
          .get(acara.id, res.locals.currentUser.generusId)
      ),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/acara/:id', requireAuth, requireRole(CONFIG.ROLES.GENERUS), (req, res, next) => {
  try {
    const acara = getAcara(req.params.id);
    if (!tokenAcaraValid(acara.id, req.body.t)) {
      setFlash(req, 'danger', 'Kode QR sudah kedaluwarsa. Pindai lagi QR acara yang baru.');
      return res.redirect('/presensi/saya');
    }
    const hasil = catatHadir(acara.id, res.locals.currentUser.generusId, 'MANDIRI', res.locals.currentUser.email);
    setFlash(
      req,
      'success',
      hasil.baru ? `Presensi ${acara.nama} tercatat. Terima kasih.` : `Anda sudah tercatat hadir di ${acara.nama}.`
    );
    return res.redirect('/presensi/saya');
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/presensi/saya');
  }
});

// Generus mengajukan izin bila tidak bisa hadir. Admin Respati yang mengesahkan.
router.post('/acara/:id/izin', requireAuth, requireRole(CONFIG.ROLES.GENERUS), (req, res, next) => {
  try {
    ajukanIzin(req.params.id, res.locals.currentUser.generusId, req.body.alasan);
    setFlash(req, 'success', 'Izin terkirim. Menunggu pengesahan Admin Respati.');
    return res.redirect('/presensi/saya');
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/presensi/saya');
  }
});

router.post('/:id/izin/:izinId', requireAuth, requireManageData, (req, res, next) => {
  try {
    const acara = acaraTerlihat(res.locals.currentUser, req.params.id);
    pastikanKelola(res.locals.currentUser, acara);
    putusIzin(res.locals.currentUser, req.params.id, req.params.izinId, String(req.body.status || ''), String(req.body.catatan || ''));
    setFlash(req, 'success', req.body.status === 'SAH' ? 'Izin disahkan.' : 'Izin ditolak.');
    return res.redirect(`/presensi/${req.params.id}`);
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect(`/presensi/${req.params.id}`);
  }
});

// Pindai QR acara dari HP generus. Hasil pindai langsung dicatat.
router.get('/pindai', requireAuth, requireRole(CONFIG.ROLES.GENERUS), (req, res) => {
  return res.render('presensi/pindai', { title: 'Pindai QR Acara' });
});

// ---------- Halaman staf ----------

router.get('/', requireAuth, requireStaff, (req, res) => {
  return res.render('presensi/index', {
    title: 'Presensi Acara',
    daftar: listAcara(res.locals.currentUser),
    ringkasanIzin: ringkasanIzin(res.locals.currentUser),
  });
});

router.post('/acara', requireAuth, requireManageData, (req, res, next) => {
  try {
    const id = createAcara(res.locals.currentUser, req.body);
    setFlash(req, 'success', 'Acara dibuat sesuai wilayah Anda. QR presensi sudah siap.');
    return res.redirect(`/presensi/${id}`);
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/presensi');
  }
});

// Laporan persentase kehadiran per generus per tahun.
router.get('/rekap-tahunan', requireAuth, requireStaff, (req, res, next) => {
  try {
    const data = rekapTahunan(res.locals.currentUser, req.query.tahun);
    return res.render('presensi/rekap-tahunan', { title: 'Rekap Kehadiran Tahunan', data });
  } catch (err) {
    return next(err);
  }
});

// Teks rekap kehadiran siap tempel di WhatsApp.
router.get('/rekap-wa', requireAuth, requireStaff, (req, res, next) => {
  try {
    const data = rekapKehadiranWa(res.locals.currentUser, req.query.tahun);
    return res.render('presensi/rekap-wa', { title: 'Rekap WhatsApp', data });
  } catch (err) {
    return next(err);
  }
});

// Halaman cetak/simpan PDF untuk rekap tahunan.
router.get('/rekap-tahunan/cetak', requireAuth, requireStaff, (req, res, next) => {
  try {
    const data = rekapTahunan(res.locals.currentUser, req.query.tahun);
    return res.render('presensi/rekap-tahunan-cetak', {
      title: `Rekap Kehadiran ${data.tahun}`,
      data,
      layout: false,
    });
  } catch (err) {
    return next(err);
  }
});

// Daftar generus yang tidak hadir 3 kali berturut-turut.
router.get('/tindak-lanjut', requireAuth, requireStaff, (req, res, next) => {
  try {
    return res.render('presensi/tindak-lanjut', {
      title: 'Tindak Lanjut Kehadiran',
      data: tindakLanjut(res.locals.currentUser),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/qr.json', requireAuth, requireStaff, async (req, res, next) => {
  try {
    const acara = acaraTerlihat(res.locals.currentUser, req.params.id);
    pastikanKelola(res.locals.currentUser, acara);
    const token = tokenAcara(acara.id);
    // QR harus berisi alamat lengkap supaya kamera HP bisa membukanya.
    const base = `${req.protocol}://${req.get('host')}`;
    const url = urlAcara(acara.id, token, base);
    const dataUrl = await qrDataUrl(url, 520);
    return res.json({ ok: true, dataUrl, token, sisa: sisaDetik(), url });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/scan', requireAuth, requireStaff, (req, res, next) => {
  try {
    const acara = acaraTerlihat(res.locals.currentUser, req.params.id);
    pastikanKelola(res.locals.currentUser, acara);
    return res.render('presensi/scan', { title: `Pindai ${acara.nama}`, acara });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/scan', requireAuth, requireStaff, (req, res, next) => {
  try {
    const acara = acaraTerlihat(res.locals.currentUser, req.params.id);
    pastikanKelola(res.locals.currentUser, acara);
    const kode = String(req.body.kode || '').trim();
    let row = cariGenerusDariKode(kode);
    if (!row && /^GNR-\d+$/i.test(kode)) row = findRow(kode.toUpperCase());
    if (!row) return res.status(404).json({ ok: false, pesan: 'QR tidak dikenal. Coba pindai lagi.' });
    if (!row.aktif) return res.status(400).json({ ok: false, pesan: `${row.nama} berstatus nonaktif.` });
    const hasil = catatHadir(acara.id, row.id, 'ADMIN', res.locals.currentUser.email);
    return res.json({
      ok: true,
      baru: hasil.baru,
      nama: row.nama,
      id: row.id,
      desa: row.desa || '',
      kelompok: row.kelompok || '',
      waktu: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
      pesan: hasil.baru ? `${row.nama} tercatat hadir.` : `${row.nama} sudah tercatat hadir.`,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/cetak', requireAuth, requireStaff, (req, res, next) => {
  try {
    acaraTerlihat(res.locals.currentUser, req.params.id);
    const data = rekapAcara(req.params.id, res.locals.currentUser);
    return res.render('presensi/cetak', { title: `Rekap ${data.acara.nama}`, data, layout: false });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/rekap.csv', requireAuth, requireStaff, (req, res, next) => {
  try {
    acaraTerlihat(res.locals.currentUser, req.params.id);
    const hasil = rekapCsv(req.params.id, res.locals.currentUser);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${hasil.nama.replace(/"/g, '')}"`);
    return res.send(hasil.isi);
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/jam-mulai', requireAuth, requireStaff, (req, res, next) => {
  try {
    const acara = acaraTerlihat(res.locals.currentUser, req.params.id);
    pastikanKelola(res.locals.currentUser, acara);
    const hasil = setJamMulai(res.locals.currentUser, req.params.id, req.body.jamMulai);
    setFlash(req, 'success', hasil.jamMulai ? `Jam mulai disimpan: ${hasil.jamMulai.replace(':', '.')} WIB.` : 'Jam mulai dihapus dari acara.');
    return res.redirect(`/presensi/${req.params.id}`);
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect(`/presensi/${req.params.id}`);
  }
});

router.post('/:id/aktif', requireAuth, requireStaff, (req, res, next) => {
  try {
    const acara = acaraTerlihat(res.locals.currentUser, req.params.id);
    pastikanKelola(res.locals.currentUser, acara);
    setAcaraAktif(res.locals.currentUser, req.params.id, req.body.aktif === 'true');
    setFlash(req, 'success', req.body.aktif === 'true' ? 'Acara dibuka lagi.' : 'Acara ditutup. Presensi baru tidak diterima.');
    return res.redirect(`/presensi/${req.params.id}`);
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/presensi');
  }
});

router.post('/:id/hapus', requireAuth, requireStaff, (req, res, next) => {
  try {
    const acara = acaraTerlihat(res.locals.currentUser, req.params.id);
    pastikanKelola(res.locals.currentUser, acara);
    deleteAcara(res.locals.currentUser, req.params.id);
    setFlash(req, 'success', 'Acara dan daftar presensinya dihapus.');
    return res.redirect('/presensi');
  } catch (err) {
    setFlash(req, 'danger', err.message);
    return res.redirect('/presensi');
  }
});

router.get('/:id', requireAuth, requireStaff, async (req, res, next) => {
  try {
    acaraTerlihat(res.locals.currentUser, req.params.id);
    const data = rekapAcara(req.params.id, res.locals.currentUser);
    const bolehKelola = bisaKelolaAcara(res.locals.currentUser, data.acara);
    const token = tokenAcara(data.acara.id);
    const base = `${req.protocol}://${req.get('host')}`;
    const qr = bolehKelola ? await qrDataUrl(urlAcara(data.acara.id, token, base), 520) : null;
    return res.render('presensi/detail', {
      title: data.acara.nama,
      data,
      qr,
      token,
      sisa: sisaDetik(),
      bolehKelola,
      teksWa: teksAcaraWa(res.locals.currentUser, data),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
