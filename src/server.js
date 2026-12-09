// .env menang atas variabel lingkungan mesin lokal. Di Docker/Fly file ini tidak ada.
require('dotenv').config({ override: true });

const fs = require('fs');
const path = require('path');
const express = require('express');
const cookieSession = require('cookie-session');
const { CONFIG, ROOT_DIR } = require('./config');
const { getDb } = require('./db');
const { injectUser } = require('./middleware/auth');
const { requireAuth } = require('./middleware/auth');

const app = express();

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', path.join(ROOT_DIR, 'views'));
app.disable('x-powered-by');

app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.static(path.join(ROOT_DIR, 'public'), { maxAge: '1h' }));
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
app.use('/export', require('./routes/export'));

app.get('/foto/:file', requireAuth, (req, res) => {
  const name = path.basename(req.params.file);
  const filePath = path.join(CONFIG.UPLOAD_DIR, name);
  if (!fs.existsSync(filePath)) return res.status(404).end();
  return res.sendFile(filePath);
});

app.use((req, res) => {
  res.status(404).render('error', { title: 'Tidak ditemukan', message: 'Halaman tidak ditemukan.' });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || 400;
  const message = err.message || 'Terjadi kesalahan. Coba lagi.';
  if (status >= 500) console.error(err);
  return res.status(status).render('error', { title: 'Galat', message });
});

getDb();
app.listen(CONFIG.PORT, '0.0.0.0', () => {
  console.log(`${CONFIG.APP_NAME} berjalan di http://127.0.0.1:${CONFIG.PORT}`);
});

module.exports = app;
