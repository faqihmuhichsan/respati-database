// .env menang atas variabel lingkungan mesin lokal. Di Docker/Fly file ini tidak ada.
require('dotenv').config({ override: true });

const fs = require('fs');
const path = require('path');
const express = require('express');
const cookieSession = require('cookie-session');
const { CONFIG, ROOT_DIR } = require('./config');
const { getDb } = require('./db');
const { injectUser, requireAuth } = require('./middleware/auth');

const app = express();

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(ROOT_DIR, 'views'));
app.disable('x-powered-by');

app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.json({ limit: '1mb' }));
// Service worker selalu diperiksa ulang, supaya pembaruan cepat sampai.
app.get('/sw.js', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  const isi = fs.readFileSync(path.join(ROOT_DIR, 'public', 'sw.js'), 'utf8');
  return res.type('application/javascript').send(isi.replace(/const CACHE = .*/, `const CACHE = 'respati-tampilan-${CONFIG.APP_VERSION}';`));
});
app.use(express.static(path.join(ROOT_DIR, 'public'), { maxAge: CONFIG.NODE_ENV === 'production' ? '7d' : 0 }));
app.use(
  cookieSession({
    name: 'respati.sid',
    keys: [CONFIG.SESSION_SECRET],
    maxAge: 6 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax',
    secure: CONFIG.NODE_ENV === 'production',
  })
);
app.use(injectUser);

app.use('/', require('./routes/auth'));
app.use('/', require('./routes/dashboard'));
app.use('/generus', require('./routes/generus'));
app.use('/pengguna', require('./routes/users'));
app.use('/akun', require('./routes/akun'));
app.use('/export', require('./routes/export'));
app.use('/presensi', require('./routes/presensi'));
app.use('/push', require('./routes/push'));
app.use('/api/notifikasi', require('./routes/notifikasi'));
app.use('/formulir', require('./routes/formulir'));
app.use('/', require('./routes/import'));

// Jangan pernah langsung 403/400 saat sesi berakhir atau data hilang.
// Buka halaman terang dengan pesan dan tombol kembali.
function pesanGalat(status) {
  if (status === 403) return 'Anda tidak punya akses untuk halaman ini.';
  if (status === 404) return 'Data sudah tidak terdaftar di database generus muda-mudi purwokerto. Kalau memang perlu diperbaiki, hubungi admin respati. Kalau tidak, silakan lanjut.';
  if (status === 400 || status === 422) return 'Permintaan tidak benar. Bisa karena klik salah atau data sudah dihapus. Coba muat ulang halaman.';
  if (status === 429) return 'Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.';
  return 'Terjadi kesalahan saat memproses permintaan. Coba muat ulang halaman atau hubungi admin respati.';
}

// Nama file unduhan dari nama generus. Buang karakter yang dilarang sistem.
function namaUnduhan(req, ext) {
  const dasar = String(req.query.nama || 'foto-generus')
    .replace(/[\\/:*?"<>|\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'foto-generus';
  return `${dasar}${ext}`;
}

// Unduh foto hanya untuk admin. Viewer tetap bisa melihat foto di halaman.
function bolehUnduh(req, res) {
  const user = res.locals.currentUser;
  if (!user) return false;
  return [CONFIG.ROLES.SUPER_ADMIN, CONFIG.ROLES.ADMIN_DESA, CONFIG.ROLES.ADMIN_KELOMPOK].includes(user.peran);
}

function kirimFoto(req, res, filePath, type) {
  if (req.query.unduh === '1') {
    if (!bolehUnduh(req, res)) return res.status(403).end();
    const ext = path.extname(filePath) || (type === 'image/png' ? '.png' : '.jpg');
    res.setHeader('Content-Disposition', `attachment; filename="${namaUnduhan(req, ext)}"`);
  }
  if (type) res.type(type);
  return res.sendFile(filePath);
}

app.get('/foto/:file', requireAuth, (req, res) => {
  const name = path.basename(req.params.file);
  const filePath = path.join(CONFIG.UPLOAD_DIR, name);
  if (!fs.existsSync(filePath)) return res.status(404).end();
  return kirimFoto(req, res, filePath, undefined);
});

// Foto Drive diambil lewat server. Browser memblokir tautan lh3 langsung.
const FOTO_DRIVE_CACHE = path.join(CONFIG.UPLOAD_DIR, 'drive-cache');
const fotoDriveGagal = new Map();

app.get('/foto-drive/:id', requireAuth, async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) return res.status(400).end();
  const gagal = fotoDriveGagal.get(id);
  if (gagal && Date.now() - gagal < 60 * 60 * 1000) return res.status(404).end();

  const cacheFile = path.join(FOTO_DRIVE_CACHE, `${id}.jpg`);
  if (fs.existsSync(cacheFile)) {
    res.setHeader('Cache-Control', 'private, max-age=604800');
    return kirimFoto(req, res, cacheFile, 'image/jpeg');
  }

  try {
    const response = await fetch(`https://drive.google.com/thumbnail?id=${id}&sz=w400`, {
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    const type = response.headers.get('content-type') || '';
    if (!response.ok || !type.startsWith('image/')) throw new Error('Bukan gambar');
    const buffer = Buffer.from(await response.arrayBuffer());
    fs.mkdirSync(FOTO_DRIVE_CACHE, { recursive: true });
    fs.writeFileSync(cacheFile, buffer);
    fotoDriveGagal.delete(id);
    res.setHeader('Cache-Control', 'private, max-age=604800');
    if (req.query.unduh === '1') {
      if (!bolehUnduh(req, res)) return res.status(403).end();
      res.setHeader('Content-Disposition', `attachment; filename="${namaUnduhan(req, '.jpg')}"`);
    }
    return res.type(type).send(buffer);
  } catch (err) {
    fotoDriveGagal.set(id, Date.now());
    return res.status(404).end();
  }
});

app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Tidak ditemukan',
    status: 404,
    message: 'Halaman atau data ini tidak ditemukan. Data sudah tidak terdaftar di database generus muda-mudi purwokerto. Kalau memang perlu diperbaiki, hubungi admin respati. Kalau tidak, silakan lanjut.',
  });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  let status = err.status || 500;
  // Data yang sudah dihapus nonaktifkan jangan memunculkan 400/500 mentah.
  // Pesan galat tidak hanya angka, tapi juga teks yang dianggap kesalahan.
  if (/tidak ditemukan|tidak ada data|ananta|403/i.test(err.message || '')) status = status === 500 ? 404 : status;
  if (status >= 500) console.error(err);
  return res.status(status).render('error', {
    title: status === 404 ? 'Tidak ditemukan' : 'Galat',
    status,
    message: pesanGalat(status),
  });
});
getDb();
// Akun generus tanpa data generus tidak bisa login. Hapus supaya hitungan akun benar.
const akunTerbuang = require('./services/authService').bersihkanAkunGenerusTanpaData();
if (akunTerbuang) console.log(`${akunTerbuang} akun generus tanpa data dihapus.`);
app.listen(CONFIG.PORT, '0.0.0.0', () => {
  console.log(`${CONFIG.APP_NAME} berjalan di http://127.0.0.1:${CONFIG.PORT}`);
  // Isi penanda password awal di latar belakang. Hasilnya muncul di Kelola Pengguna.
  require('./services/authService')
    .lengkapiPasswordBawaan()
    .catch((err) => console.error('Gagal memeriksa password awal:', err.message));
  // Penjadwal push notifikasi HP (H-3, H-1, 1 jam, 15 menit sebelum acara).
  try {
    require('./services/pushService').mulaiPenjadwal();
  } catch (err) {
    console.error('Penjadwal push tidak mulai:', err.message);
  }
});

module.exports = app;
