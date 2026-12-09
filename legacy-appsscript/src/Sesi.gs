/**
 * Sesi.gs — login dengan email + kode akses, token sesi, dan batas percobaan.
 *
 * Kenapa bukan Session.getActiveUser():
 * Web app berjalan sebagai pemilik (USER_DEPLOYING). Pada pengaturan itu Google
 * hanya memberi email pengunjung bila pengunjung ada di domain Google Workspace
 * yang sama dengan pemilik. Akun Gmail pribadi selalu mendapat string kosong.
 * Jadi identitas diperiksa di sini dengan kode akses per pengguna.
 *
 * Kode akses tidak pernah disimpan. Yang disimpan hanya salt dan hash SHA-256.
 */

/** Lama sesi token di cache (detik). CacheService maksimal 6 jam. */
const SESI_DETIK = 21600;
/** Pemisah email dan versi sesi di nilai cache. */
const PEMISAH_SESI = '|';
/** Jumlah percobaan salah sebelum email dikunci sementara. */
const BATAS_GAGAL_MASUK = 5;
/** Lama kunci percobaan salah (detik). */
const DETIK_GAGAL_MASUK = 900;

/**
 * Huruf kode akses. Tanpa 0/O dan 1/I supaya tidak salah baca.
 * @return {string} Daftar huruf.
 */
function hurufKode_() {
  return 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
}

/**
 * Kode akses acak 10 huruf, ditulis 5-5. Contoh: ABCDE-FGHIJ.
 * @return {string} Kode akses.
 */
function buatKodeAcak_() {
  const huruf = hurufKode_();
  const byte = Utilities.getRandomBytes(10);
  let kode = '';
  for (let i = 0; i < byte.length; i++) {
    kode += huruf.charAt((byte[i] & 0xff) % huruf.length);
  }
  return kode.slice(0, 5) + '-' + kode.slice(5, 10);
}

/**
 * Rapikan kode yang diketik: huruf besar, tanpa spasi dan tanda hubung.
 * @param {*} nilai Kode mentah.
 * @return {string} Kode ternormalisasi.
 */
function normalisasiKode_(nilai) {
  return normalisasiTeks_(nilai).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Hash kode akses dengan salt.
 * @param {string} kode Kode yang sudah dinormalisasi.
 * @param {string} salt Salt unik per pengguna.
 * @return {string} Hash hex.
 */
function hashKode_(kode, salt) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    salt + ':' + kode,
    Utilities.Charset.UTF_8
  );
  return bytes.map(function (b) {
    return ('0' + (b & 0xff).toString(16)).slice(-2);
  }).join('');
}

/**
 * Buat kode baru dan nilai yang disimpan di sheet.
 * @return {{kode: string, tersimpan: string}} Kode untuk pengguna dan nilai hash.
 */
function buatKodeTersimpan_() {
  const kode = buatKodeAcak_();
  const salt = Utilities.getUuid().replace(/-/g, '') +
    Utilities.getUuid().replace(/-/g, '');
  return { kode: kode, tersimpan: salt + '$' + hashKode_(normalisasiKode_(kode), salt) };
}

/**
 * Cek kode terhadap nilai hash yang tersimpan.
 * @param {string} kode Kode yang diketik pengguna.
 * @param {string} tersimpan Nilai "salt$hash" dari sheet.
 * @return {boolean} True bila cocok.
 */
function cocokKode_(kode, tersimpan) {
  const bagian = String(tersimpan || '').split('$');
  if (bagian.length !== 2 || !bagian[0] || !bagian[1]) return false;
  const hasil = hashKode_(normalisasiKode_(kode), bagian[0]);
  if (hasil.length !== bagian[1].length) return false;
  let beda = 0;
  for (let i = 0; i < hasil.length; i++) {
    beda |= hasil.charCodeAt(i) ^ bagian[1].charCodeAt(i);
  }
  return beda === 0;
}

/**
 * Kunci cache untuk satu token.
 * @param {string} token Token sesi.
 * @return {string} Kunci cache.
 */
function kunciSesi_(token) {
  return 'sesi_v1_' + normalisasiTeks_(token);
}

/**
 * Kunci cache berisi daftar token milik satu email.
 * @param {string} email Email pengguna.
 * @return {string} Kunci cache.
 */
function kunciSesiEmail_(email) {
  return 'sesi_email_v1_' + normalisasiEmail_(email);
}

/**
 * Kunci cache penghitung percobaan salah.
 * @param {string} email Email pengguna.
 * @return {string} Kunci cache.
 */
function kunciGagal_(email) {
  return 'gagal_v1_' + normalisasiEmail_(email);
}

/**
 * Token sesi acak.
 * @return {string} Token.
 */
function buatToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

/**
 * Daftar token milik satu email, dari cache.
 * @param {string} email Email pengguna.
 * @return {Array<string>} Daftar token.
 */
function bacaDaftarToken_(email) {
  try {
    const teks = CacheService.getScriptCache().get(kunciSesiEmail_(email));
    const daftar = teks ? JSON.parse(teks) : [];
    return Array.isArray(daftar) ? daftar : [];
  } catch (err) {
    return [];
  }
}

/**
 * Simpan token sesi di cache. Token lama tetap berlaku, maksimal 5 per email.
 * @param {string} token Token baru.
 * @param {string} email Email pengguna.
 * @param {string} versi Versi sesi pengguna saat masuk.
 */
function simpanSesi_(token, email, versi) {
  const emailBersih = normalisasiEmail_(email);
  const cache = CacheService.getScriptCache();
  try {
    cache.put(kunciSesi_(token), emailBersih + PEMISAH_SESI + normalisasiTeks_(versi),
      SESI_DETIK);
    const daftar = bacaDaftarToken_(emailBersih);
    daftar.push(token);
    cache.put(kunciSesiEmail_(emailBersih), JSON.stringify(daftar.slice(-5)), SESI_DETIK);
  } catch (err) {
    throw new Error('Sesi tidak bisa dibuat. Coba lagi sebentar.');
  }
}

/**
 * Baca isi token: email dan versi sesi.
 * @param {string} token Token sesi.
 * @return {{email: string, versi: string}|null} Isi token, atau null.
 */
function bacaSesi_(token) {
  const kunci = normalisasiTeks_(token);
  if (!kunci) return null;
  try {
    const nilai = CacheService.getScriptCache().get(kunciSesi_(kunci));
    if (!nilai) return null;
    const bagian = String(nilai).split(PEMISAH_SESI);
    return {
      email: normalisasiEmail_(bagian[0]),
      versi: normalisasiTeks_(bagian.slice(1).join(PEMISAH_SESI))
    };
  } catch (err) {
    return null;
  }
}

/**
 * Email pemilik token. String kosong bila token tidak ada atau sudah kedaluwarsa.
 * @param {string} token Token sesi.
 * @return {string} Email, atau string kosong.
 */
function emailDariToken_(token) {
  const sesi = bacaSesi_(token);
  return sesi ? sesi.email : '';
}

/**
 * Versi sesi pengguna. Versi berubah saat kode direset atau akun dinonaktifkan,
 * jadi token lama langsung ditolak walau daftar token di cache hilang.
 * Baris lama tanpa kolom SesiVersi memakai hash kode tersimpan sebagai versi.
 * @param {Object} pengguna Data pengguna dari sheet.
 * @return {string} Versi sesi.
 */
function versiSesi_(pengguna) {
  const tersimpan = normalisasiTeks_(pengguna.sesiVersi);
  if (tersimpan) return tersimpan;
  return 'kode_' + normalisasiTeks_(pengguna.kodeTersimpan).slice(-32);
}

/**
 * Versi sesi baru yang acak.
 * @return {string} Versi sesi.
 */
function buatVersiSesi_() {
  return Utilities.getUuid().replace(/-/g, '');
}

/**
 * Hapus satu token sesi.
 * @param {string} token Token sesi.
 */
function hapusSesi_(token) {
  const kunci = normalisasiTeks_(token);
  if (!kunci) return;
  const cache = CacheService.getScriptCache();
  const email = emailDariToken_(kunci);
  try {
    cache.remove(kunciSesi_(kunci));
  } catch (err) {
    // Cache bisa gagal; tidak apa-apa.
  }
  if (!email) return;
  const sisa = bacaDaftarToken_(email).filter(function (t) {
    return t !== kunci;
  });
  try {
    if (sisa.length) {
      cache.put(kunciSesiEmail_(email), JSON.stringify(sisa), SESI_DETIK);
    } else {
      cache.remove(kunciSesiEmail_(email));
    }
  } catch (err) {
    // Cache bisa gagal; tidak apa-apa.
  }
}

/**
 * Hapus semua sesi satu email. Dipakai saat kode direset atau akun dinonaktifkan.
 * @param {string} email Email pengguna.
 */
function hapusSemuaSesi_(email) {
  const emailBersih = normalisasiEmail_(email);
  if (!emailBersih) return;
  const cache = CacheService.getScriptCache();
  bacaDaftarToken_(emailBersih).forEach(function (token) {
    try {
      cache.remove(kunciSesi_(token));
    } catch (err) {
      // Cache bisa gagal; tidak apa-apa.
    }
  });
  try {
    cache.remove(kunciSesiEmail_(emailBersih));
  } catch (err) {
    // Cache bisa gagal; tidak apa-apa.
  }
}

/**
 * Tolak bila email sudah terlalu banyak salah kode.
 * @param {string} email Email pengguna.
 */
function cekBatasGagal_(email) {
  const jumlah = Number(CacheService.getScriptCache().get(kunciGagal_(email))) || 0;
  if (jumlah >= BATAS_GAGAL_MASUK) {
    throw new Error('Terlalu banyak percobaan. Coba lagi dalam 15 menit.');
  }
}

/**
 * Tambah satu percobaan salah.
 * @param {string} email Email pengguna.
 */
function catatGagal_(email) {
  try {
    const cache = CacheService.getScriptCache();
    const kunci = kunciGagal_(email);
    const jumlah = (Number(cache.get(kunci)) || 0) + 1;
    cache.put(kunci, String(jumlah), DETIK_GAGAL_MASUK);
  } catch (err) {
    // Cache bisa gagal; login tetap ditolak.
  }
}

/**
 * Catat satu kali percobaan saat akun sedang terkunci. Tanpa ini, orang yang
 * mengulang percobaan terus-menerus bisa memenuhi sheet log.
 * @param {string} email Email pengguna.
 */
function catatLogTerblokir_(email) {
  const kunci = 'blokir_log_v1_' + normalisasiEmail_(email);
  try {
    const cache = CacheService.getScriptCache();
    if (cache.get(kunci)) return;
    cache.put(kunci, '1', DETIK_GAGAL_MASUK);
  } catch (err) {
    return;
  }
  catatLog_('LOGIN_GAGAL', '', 'Percobaan saat akun terkunci', email);
}

/**
 * Hapus penghitung percobaan salah setelah berhasil masuk.
 * @param {string} email Email pengguna.
 */
function hapusGagal_(email) {
  try {
    CacheService.getScriptCache().remove(kunciGagal_(email));
  } catch (err) {
    // Cache bisa gagal; tidak apa-apa.
  }
}

/**
 * Masuk dengan email + kode akses.
 * @param {string} email Email yang terdaftar di sheet pengguna.
 * @param {string} kode Kode akses dari SUPER_ADMIN.
 * @return {Object} {ok, token, pengguna}.
 */
function masuk(email, kode) {
  const emailBersih = normalisasiEmail_(email);
  const kodeBersih = normalisasiKode_(kode);
  if (!emailBersih || !kodeBersih) {
    throw new Error('Email dan kode akses wajib diisi.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailBersih)) {
    throw new Error('Format email tidak benar.');
  }

  try {
    cekBatasGagal_(emailBersih);
  } catch (err) {
    catatLogTerblokir_(emailBersih);
    throw err;
  }

  const baris = bacaPengguna_().filter(function (p) {
    return p.email === emailBersih;
  })[0];

  // Pesan sama untuk email tidak terdaftar dan kode salah.
  // Jangan beri tahu siapa saja yang punya akun.
  if (!baris || !cocokKode_(kodeBersih, baris.kodeTersimpan)) {
    catatGagal_(emailBersih);
    catatLog_('LOGIN_GAGAL', '', baris ? 'Kode akses salah' : 'Email tidak terdaftar',
      emailBersih);
    throw new Error('Email atau kode akses salah.');
  }
  if (!baris.aktif) {
    catatLog_('LOGIN_GAGAL', '', 'Akun nonaktif', emailBersih);
    throw new Error('Akun Anda dinonaktifkan. Hubungi SUPER_ADMIN.');
  }

  hapusGagal_(emailBersih);
  const token = buatToken_();
  simpanSesi_(token, emailBersih, versiSesi_(baris));
  catatLog_('LOGIN', '', 'Masuk aplikasi', emailBersih);
  return { ok: true, token: token, pengguna: ringkasPengguna_(baris) };
}

/**
 * Keluar: hapus token di server.
 * @param {string} token Token sesi.
 * @return {Object} {ok}.
 */
function keluar(token) {
  hapusSesi_(token);
  return { ok: true };
}

/**
 * Periksa satu token terhadap sheet pengguna. Versi sesi harus sama dengan
 * versi di sheet, supaya reset kode dan nonaktif langsung berlaku.
 * @param {string} token Token sesi.
 * @return {{ok: boolean, pengguna: (Object|undefined), pesan: (string|undefined)}} Hasil.
 */
function periksaSesi_(token) {
  const sesi = bacaSesi_(token);
  if (!sesi || !sesi.email) {
    return { ok: false, pesan: 'Sesi berakhir. Masuk lagi.' };
  }

  const baris = bacaPengguna_().filter(function (p) {
    return p.email === sesi.email;
  })[0];
  if (!baris) {
    return { ok: false, pesan: 'Akun Anda tidak terdaftar lagi. Hubungi SUPER_ADMIN.' };
  }
  if (!baris.aktif) {
    hapusSesi_(token);
    return { ok: false, pesan: 'Akun Anda dinonaktifkan. Hubungi SUPER_ADMIN.' };
  }
  if (sesi.versi !== versiSesi_(baris)) {
    hapusSesi_(token);
    return { ok: false, pesan: 'Sesi berakhir. Masuk lagi.' };
  }
  return { ok: true, pengguna: baris };
}

/**
 * Sesi dari token. Dipanggil klien saat halaman dibuka.
 * @param {string} token Token sesi.
 * @return {Object} {masuk, pengguna} atau {masuk: false, pesan}.
 */
function ambilSesi(token) {
  const hasil = periksaSesi_(token);
  if (!hasil.ok) return { masuk: false, pesan: hasil.pesan };
  return { masuk: true, pengguna: ringkasPengguna_(hasil.pengguna) };
}
