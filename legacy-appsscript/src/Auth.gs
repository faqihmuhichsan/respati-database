/**
 * Auth.gs — cek sesi, cek peran, dan pembatasan data per peran.
 * Identitas diperiksa dengan kode akses di Sesi.gs, bukan akun Google.
 *
 * Peran:
 * - SUPER_ADMIN   : semua data, boleh lihat data sensitif, boleh hapus permanen.
 * - ADMIN_DESA    : hanya data desanya, boleh lihat data sensitif.
 * - ADMIN_KELOMPOK: hanya data kelompoknya, data sensitif disamarkan.
 * - VIEWER        : semua data, hanya lihat, data sensitif disamarkan.
 *
 * Semua pembatasan dicek di sini (sisi server), bukan hanya di tampilan.
 */

/**
 * Data pengguna yang aman dikirim ke klien.
 * @param {Object} pengguna Data pengguna dari sheet.
 * @return {Object} Data ringkas.
 */
function ringkasPengguna_(pengguna) {
  return {
    email: pengguna.email,
    nama: pengguna.nama,
    peran: pengguna.peran,
    desa: pengguna.desa,
    kelompok: pengguna.kelompok,
    labelPeran: labelPeran_(pengguna.peran),
    bolehUbah: bolehUbah_(pengguna),
    bolehSensitif: bolehSensitif_(pengguna),
    bolehHapusPermanen: pengguna.peran === CONFIG.PERAN.SUPER_ADMIN,
    bolehKelolaPengguna: pengguna.peran === CONFIG.PERAN.SUPER_ADMIN,
    lingkup: labelLingkup_(pengguna)
  };
}

/**
 * Nama peran untuk tampilan.
 * @param {string} peran Kode peran.
 * @return {string} Nama peran.
 */
function labelPeran_(peran) {
  const peta = {};
  peta[CONFIG.PERAN.SUPER_ADMIN] = 'Super Admin';
  peta[CONFIG.PERAN.ADMIN_DESA] = 'Admin Desa';
  peta[CONFIG.PERAN.ADMIN_KELOMPOK] = 'Admin Kelompok';
  peta[CONFIG.PERAN.VIEWER] = 'Viewer';
  return peta[peran] || 'Tidak dikenal';
}

/**
 * Keterangan batas data pengguna.
 * @param {Object} pengguna Data pengguna.
 * @return {string} Contoh: "Desa Barat" atau "Semua data".
 */
function labelLingkup_(pengguna) {
  if (pengguna.peran === CONFIG.PERAN.ADMIN_DESA) {
    return pengguna.desa ? 'Desa ' + pengguna.desa : 'Desa belum diisi';
  }
  if (pengguna.peran === CONFIG.PERAN.ADMIN_KELOMPOK) {
    return pengguna.kelompok ? 'Kelompok ' + pengguna.kelompok : 'Kelompok belum diisi';
  }
  return 'Semua data';
}

/**
 * Wajib SUPER_ADMIN. Dipakai fungsi kelola pengguna.
 * @return {Object} Data pengguna yang sedang masuk.
 */
function wajibSuperAdmin_(token) {
  const pengguna = wajibMasuk_(token);
  if (pengguna.peran !== CONFIG.PERAN.SUPER_ADMIN) {
    throw new Error('Hanya SUPER_ADMIN yang boleh mengelola pengguna.');
  }
  return pengguna;
}

/**
 * Wajib sudah login. Dipakai di awal setiap fungsi publik.
 * @return {Object} Data pengguna.
 */
function wajibMasuk_(token) {
  const hasil = periksaSesi_(token);
  if (!hasil.ok) {
    const pesan = /^Sesi berakhir/.test(hasil.pesan) ? hasil.pesan : 'Akses ditolak. ' + hasil.pesan;
    throw new Error(pesan);
  }
  return hasil.pengguna;
}

/**
 * Boleh mengubah data? VIEWER tidak boleh.
 * @param {Object} pengguna Data pengguna.
 * @return {boolean} True bila boleh.
 */
function bolehUbah_(pengguna) {
  return pengguna.peran !== CONFIG.PERAN.VIEWER;
}

/**
 * Boleh melihat email, No HP, dan tanggal lahir lengkap?
 * @param {Object} pengguna Data pengguna.
 * @return {boolean} True bila boleh.
 */
function bolehSensitif_(pengguna) {
  return pengguna.peran === CONFIG.PERAN.SUPER_ADMIN ||
    pengguna.peran === CONFIG.PERAN.ADMIN_DESA;
}

/**
 * Boleh melihat satu baris data?
 * @param {Object} pengguna Data pengguna.
 * @param {Object} baris Data generus (punya desa dan kelompok).
 * @return {boolean} True bila boleh.
 */
function bolehLihatBaris_(pengguna, baris) {
  if (pengguna.peran === CONFIG.PERAN.ADMIN_DESA) {
    return Boolean(pengguna.desa) && baris.desa === pengguna.desa;
  }
  if (pengguna.peran === CONFIG.PERAN.ADMIN_KELOMPOK) {
    return Boolean(pengguna.kelompok) && baris.kelompok === pengguna.kelompok;
  }
  return pengguna.peran === CONFIG.PERAN.SUPER_ADMIN ||
    pengguna.peran === CONFIG.PERAN.VIEWER;
}

/**
 * Buang data sensitif untuk peran yang tidak berhak.
 * Usia tetap dikirim karena dihitung dari tanggal lahir.
 * @param {Object} pengguna Data pengguna.
 * @param {Object} baris Data generus.
 * @return {Object} Data untuk klien.
 */
function untukKlien_(pengguna, baris) {
  const sensitif = bolehSensitif_(pengguna);
  return {
    id: baris.id,
    nama: baris.nama,
    email: sensitif ? baris.email : '',
    tempatLahir: baris.tempatLahir,
    tanggalLahir: sensitif ? baris.tanggalLahir : '',
    jenisKelamin: baris.jenisKelamin,
    status: baris.status,
    kelas: baris.kelas,
    desa: baris.desa,
    kelompok: baris.kelompok,
    fotoId: baris.fotoId,
    noHP: sensitif ? baris.noHP : '',
    aktif: baris.aktif,
    catatan: baris.catatan,
    kemungkinanDuplikat: baris.kemungkinanDuplikat,
    usia: baris.usia,
    diubahPada: baris.diubahPada,
    diubahOleh: baris.diubahOleh
  };
}
