/**
 * Buat akun SUPER_ADMIN pertama dari .env, atau perbarui bila sudah ada.
 * Jalankan: npm run seed:admin
 */
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { getDb } = require('../src/db');
const { CONFIG } = require('../src/config');
const { normalizeEmail, trimStr, nowIso } = require('../src/utils/helpers');

async function main() {
  const email = normalizeEmail(process.env.ADMIN_EMAIL);
  const nama = trimStr(process.env.ADMIN_NAME) || 'Admin Respati';
  const password = String(process.env.ADMIN_PASSWORD || '');

  if (!email || !password) {
    console.error('Isi ADMIN_EMAIL dan ADMIN_PASSWORD di file .env dulu.');
    process.exit(1);
  }
  if (password.length < 6) {
    console.error('ADMIN_PASSWORD minimal 6 karakter.');
    process.exit(1);
  }

  const db = getDb();
  const hash = await bcrypt.hash(password, 10);
  const stamp = nowIso();
  const lama = db.prepare('SELECT id FROM pengguna WHERE email = ?').get(email);

  if (lama) {
    db.prepare('UPDATE pengguna SET nama = ?, password_hash = ?, peran = ?, desa = NULL, kelompok = NULL, aktif = 1, diubah_pada = ? WHERE id = ?')
      .run(nama, hash, CONFIG.ROLES.SUPER_ADMIN, stamp, lama.id);
    console.log(`Akun ${email} diperbarui sebagai SUPER_ADMIN.`);
  } else {
    db.prepare(
      `INSERT INTO pengguna (email, nama, password_hash, peran, desa, kelompok, aktif, dibuat_pada, diubah_pada)
       VALUES (?, ?, ?, ?, NULL, NULL, 1, ?, ?)`
    ).run(email, nama, hash, CONFIG.ROLES.SUPER_ADMIN, stamp, stamp);
    console.log(`Akun ${email} dibuat sebagai SUPER_ADMIN.`);
  }
  console.log('Sekarang masuk lewat halaman /login dengan password itu.');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
