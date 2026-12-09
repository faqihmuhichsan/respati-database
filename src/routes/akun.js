const express = require('express');
const { CONFIG } = require('../config');
const { requireAuth, setFlash } = require('../middleware/auth');
const { getUserById, changeOwnPassword } = require('../services/authService');
const { writeLog } = require('../services/logService');

const router = express.Router();

router.use(requireAuth);

function halamanAwal(user) {
  return user && user.peran === CONFIG.ROLES.GENERUS ? '/presensi/saya' : '/dashboard';
}

router.get('/password', (req, res) => {
  return res.render('akun/password', { title: 'Ganti Password', error: null });
});

router.post('/password', async (req, res, next) => {
  const lama = String(req.body.password_lama || '');
  const baru = String(req.body.password_baru || '');
  const ulang = String(req.body.password_ulang || '');
  try {
    if (baru !== ulang) throw new Error('Ulangi password baru dengan benar.');
    const user = await changeOwnPassword(res.locals.currentUser.id, lama, baru);
    // Sidik password di sesi harus ikut berganti. Bila tidak, sesi ini langsung berakhir.
    const fp = String(user.password_hash).slice(-16);
    const accounts = Array.isArray(req.session.accounts) ? req.session.accounts : [];
    req.session.accounts = accounts.map((a) => (a.id === user.id ? { ...a, fp } : a));
    writeLog({
      email: user.email,
      aksi: CONFIG.ACTIONS.UPDATE,
      targetId: String(user.id),
      detail: 'Ganti password sendiri',
    });
    setFlash(req, 'success', 'Password sudah diganti. Pakai password baru saat masuk berikutnya.');
    return res.redirect(halamanAwal(res.locals.currentUser));
  } catch (err) {
    return res.status(400).render('akun/password', { title: 'Ganti Password', error: err.message });
  }
});

module.exports = router;
