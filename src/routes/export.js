const express = require('express');
const { requireAuth, requireStaff } = require('../middleware/auth');
const { getExport, toCsv, toXlsx } = require('../services/exportService');

const router = express.Router();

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
  };
}

router.get('/csv', requireAuth, requireStaff, (req, res) => {
  const hasil = toCsv(res.locals.currentUser, filtersFromQuery(req.query));
  res.setHeader('Content-Type', hasil.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${hasil.fileName}"`);
  res.send(hasil.body);
});

router.get('/xlsx', requireAuth, requireStaff, (req, res) => {
  const hasil = toXlsx(res.locals.currentUser, filtersFromQuery(req.query));
  res.setHeader('Content-Type', hasil.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${hasil.fileName}"`);
  res.send(hasil.body);
});

router.get('/cetak', requireAuth, requireStaff, (req, res) => {
  const data = getExport(res.locals.currentUser, filtersFromQuery(req.query));
  res.render('print', { title: 'Cetak Data Generus', data, layout: false });
});

module.exports = router;
