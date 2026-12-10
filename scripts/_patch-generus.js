const fs = require('fs');
const p = 'src/routes/generus.js';
let s = fs.readFileSync(p, 'utf8');

const blokForm = `      return res.status(400).render('generus/form', {
        title: req.body.id ? 'Ubah Generus' : 'Tambah Generus',
        mode: req.body.id ? 'ubah' : 'baru',
        data: { ...req.body, aktif: req.body.aktif === 'on', fotoPath: '' },
        error: uploadErr.message,`;
if (!s.includes(blokForm)) throw new Error('blok upload tidak ditemukan');
s = s.replace(blokForm, '      return renderForm(req, res, uploadErr.message);');

const blokSimpan = `      return res.status(400).render('generus/form', {
        title: req.body.id ? 'Ubah Generus' : 'Tambah Generus',
        mode: req.body.id ? 'ubah' : 'baru',
        data: { ...req.body, aktif: req.body.aktif === 'on', fotoPath: '' },
        error: err.message,`;
if (!s.includes(blokSimpan)) throw new Error('blok simpan tidak ditemukan');
s = s.replace(blokSimpan, '      return renderForm(req, res, err.message);');

const i = s.indexOf('function filtersFromQuery');
if (i < 0) throw new Error('filtersFromQuery tidak ditemukan');
const helper = `/** Form kembali dengan pesan galat. Tidak ada halaman error 400. */
function renderForm(req, res, pesan) {
  const data = req.body || {};
  const mode = data.id ? 'ubah' : 'baru';
  return res.status(400).render('generus/form', {
    title: (mode === 'ubah' ? 'Ubah ' : 'Tambah ') + (data.nama || 'generus'),
    mode,
    data: { ...data, aktif: data.aktif === 'on' || data.aktif === true },
    error: pesan,
    peringatan: [],
    referensi: getReference(),
  });
}

`;
s = s.slice(0, i) + helper + s.slice(i);
fs.writeFileSync(p, s);
console.log('helper form tersambung');
