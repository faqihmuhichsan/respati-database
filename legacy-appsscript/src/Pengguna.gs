/**
 * Pengguna.gs — kelola akun aplikasi: email, peran, lingkup desa/kelompok, status.
 *
 * Login tetap memakai akun Google. Di sini hanya didaftarkan email mana yang
 * boleh masuk dan perannya apa. Semua fungsi hanya untuk SUPER_ADMIN.
 */

/**
 * Daftar peran yang sah. Dibuat di dalam fungsi supaya tidak bergantung
 * pada urutan muat file.
 * @return {Array<string>} Kode peran.
 */
function peranSah_() {
  return [
    CONFIG.PERAN.SUPER_ADMIN,
    CONFIG.PERAN.ADMIN_DESA,
    CONFIG.PERAN.ADMIN_KELOMPOK,
    CONFIG.PERAN.VIEWER
  ];
}

/**
 * Baca seluruh sheet pengguna.
 * @return {Array<Object>} Daftar pengguna, termasuk nomor baris sheet.
 */
function bacaPengguna_() {
  const sheet = getSheet_(CONFIG.SHEET.PENGGUNA);
  const nilai = sheet.getDataRange().getValues();
  if (nilai.length < 2) return [];
  const idx = headerIndex_(CONFIG.KOLOM.PENGGUNA);
  const hasil = [];

  for (let i = 1; i < nilai.length; i++) {
    const baris = nilai[i];
    const email = normalisasiEmail_(baris[idx.Email]);
    if (!email) continue;
    const peran = normalisasiTeks_(baris[idx.Peran]).toUpperCase();
    const desa = normalisasiTeks_(baris[idx.Desa]);
    const kelompok = normalisasiTeks_(baris[idx.Kelompok]);
    hasil.push({
      _baris: i + 1,
      email: email,
      nama: normalisasiTeks_(baris[idx.Nama]) || email,
      peran: peran,
      desa: desa,
      kelompok: kelompok,
      aktif: bacaBoolean_(baris[idx.Aktif], true),
      kodeTersimpan: normalisasiTeks_(baris[idx.KodeAkses]),
      sesiVersi: normalisasiTeks_(baris[idx.SesiVersi]),
      punyaKode: Boolean(normalisasiTeks_(baris[idx.KodeAkses])),
      labelPeran: labelPeran_(peran),
      lingkup: labelLingkup_({ peran: peran, desa: desa, kelompok: kelompok })
    });
  }
  return hasil;
}

/**
 * Daftar pengguna untuk halaman kelola pengguna.
 * @return {Object} {baris, bolehKelola}.
 */
function ambilDaftarPengguna(token) {
  wajibSuperAdmin_(token);
  const baris = bacaPengguna_().map(function (p) {
    return {
      email: p.email,
      nama: p.nama,
      peran: p.peran,
      desa: p.desa,
      kelompok: p.kelompok,
      aktif: p.aktif,
      punyaKode: p.punyaKode,
      labelPeran: p.labelPeran,
      lingkup: p.lingkup
    };
  });
  return { baris: baris, bolehKelola: true };
}

/**
 * Tambah pengguna baru atau ubah pengguna yang sudah ada.
 * Email adalah kunci. Email pengguna lama tidak bisa diganti, hanya ditambah baru.
 * @param {Object} data {emailLama, email, nama, peran, desa, kelompok, aktif}.
 * @return {Object} {ok, email}.
 */
function simpanPengguna(data, token) {
  const pengguna = wajibSuperAdmin_(token);
  const d = data || {};
  const emailLama = normalisasiEmail_(d.emailLama);
  let email = normalisasiEmail_(d.email);
  const nama = toTitleCase_(d.nama) || email;
  const peran = normalisasiTeks_(d.peran).toUpperCase();
  let desa = normalisasiTeks_(d.desa);
  let kelompok = normalisasiTeks_(d.kelompok);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Email tidak benar. Contoh: nama@gmail.com');
  }
  if (nama.length < 2) throw new Error('Nama minimal 2 huruf.');
  if (peranSah_().indexOf(peran) < 0) throw new Error('Peran tidak dikenal.');

  const referensi = ambilReferensi_();
  if (peran === CONFIG.PERAN.ADMIN_DESA) {
    if (!desa) throw new Error('Admin Desa harus punya desa.');
    if (referensi.DESA.indexOf(desa) < 0) {
      throw new Error('Desa "' + desa + '" tidak ada di daftar referensi.');
    }
    kelompok = '';
  } else if (peran === CONFIG.PERAN.ADMIN_KELOMPOK) {
    if (!kelompok) throw new Error('Admin Kelompok harus punya kelompok.');
    if (referensi.KELOMPOK.indexOf(kelompok) < 0) {
      throw new Error('Kelompok "' + kelompok + '" tidak ada di daftar referensi.');
    }
    desa = referensi.KELOMPOK_INDUK[kelompok] || desa;
  } else {
    desa = '';
    kelompok = '';
  }

  const aktif = d.aktif === undefined ? true : bacaBoolean_(d.aktif, true);

  const kunci = LockService.getScriptLock();
  if (!kunci.tryLock(20000)) {
    throw new Error('Data sedang dipakai pengguna lain. Coba lagi sebentar.');
  }

  try {
    const sheet = getSheet_(CONFIG.SHEET.PENGGUNA);
    const idx = headerIndex_(CONFIG.KOLOM.PENGGUNA);
    const semua = bacaPengguna_();
    const lama = semua.filter(function (p) {
      return p.email === (emailLama || email);
    })[0];

    if (emailLama && !lama) throw new Error('Pengguna tidak ditemukan.');
    if (!emailLama && lama) throw new Error('Email ini sudah terdaftar.');
    if (emailLama) email = lama.email;

    // Akun sendiri tidak boleh dinonaktifkan atau diturunkan perannya.
    if (email === pengguna.email && (!aktif || peran !== CONFIG.PERAN.SUPER_ADMIN)) {
      throw new Error('Anda tidak bisa menonaktifkan atau menurunkan peran akun sendiri.');
    }

    // Jangan sampai tidak ada SUPER_ADMIN aktif yang tersisa.
    if (lama && lama.peran === CONFIG.PERAN.SUPER_ADMIN && lama.aktif) {
      const tetapSuper = peran === CONFIG.PERAN.SUPER_ADMIN && aktif;
      const superLain = semua.filter(function (p) {
        return p.email !== email && p.peran === CONFIG.PERAN.SUPER_ADMIN && p.aktif;
      }).length;
      if (!tetapSuper && superLain === 0) {
        throw new Error('Harus ada minimal satu SUPER_ADMIN aktif. Ubah pengguna lain dulu.');
      }
    }

    // Kode akses hanya dibuat sekali. Kode baru hanya lewat aturUlangKode().
    let kodeBaru = '';
    let kodeTersimpan = lama ? lama.kodeTersimpan : '';
    if (!kodeTersimpan) {
      const dibuat = buatKodeTersimpan_();
      kodeBaru = dibuat.kode;
      kodeTersimpan = dibuat.tersimpan;
    }

    // Versi sesi berubah saat akun dinonaktifkan, supaya token lama mati walau
    // daftar token di cache sudah hilang.
    let sesiVersi = lama ? lama.sesiVersi : '';
    if (!sesiVersi) sesiVersi = buatVersiSesi_();
    if (lama && lama.aktif && !aktif) sesiVersi = buatVersiSesi_();

    const baris = new Array(CONFIG.KOLOM.PENGGUNA.length).fill('');
    baris[idx.Email] = email;
    baris[idx.Nama] = nama;
    baris[idx.Peran] = peran;
    baris[idx.Desa] = desa;
    baris[idx.Kelompok] = kelompok;
    baris[idx.Aktif] = aktif;
    baris[idx.KodeAkses] = kodeTersimpan;
    baris[idx.SesiVersi] = sesiVersi;

    if (lama) {
      sheet.getRange(lama._baris, 1, 1, baris.length).setValues([baris]);
      catatLog_('UBAH', '', 'Ubah pengguna ' + email + ' menjadi ' + labelPeran_(peran) +
        (aktif ? '' : ' (nonaktif)'), pengguna.email);
      if (!aktif) hapusSemuaSesi_(email);
    } else {
      sheet.getRange(sheet.getLastRow() + 1, 1, 1, baris.length).setValues([baris]);
      catatLog_('TAMBAH', '', 'Tambah pengguna ' + email + ' sebagai ' + labelPeran_(peran),
        pengguna.email);
    }

    return { ok: true, email: email, kode: kodeBaru };
  } finally {
    kunci.releaseLock();
  }
}

/**
 * Hapus satu pengguna. Akun sendiri dan SUPER_ADMIN aktif terakhir ditolak.
 * @param {string} email Email pengguna.
 * @return {Object} {ok, email}.
 */
function hapusPengguna(email, token) {
  const pengguna = wajibSuperAdmin_(token);
  const kode = normalisasiEmail_(email);
  if (!kode) throw new Error('Email pengguna kosong.');

  const kunci = LockService.getScriptLock();
  if (!kunci.tryLock(20000)) {
    throw new Error('Data sedang dipakai pengguna lain. Coba lagi sebentar.');
  }

  try {
    const sheet = getSheet_(CONFIG.SHEET.PENGGUNA);
    const semua = bacaPengguna_();
    const target = semua.filter(function (p) {
      return p.email === kode;
    })[0];

    if (!target) throw new Error('Pengguna tidak ditemukan.');
    if (target.email === pengguna.email) throw new Error('Anda tidak bisa menghapus akun sendiri.');

    if (target.peran === CONFIG.PERAN.SUPER_ADMIN && target.aktif) {
      const superLain = semua.filter(function (p) {
        return p.email !== kode && p.peran === CONFIG.PERAN.SUPER_ADMIN && p.aktif;
      }).length;
      if (superLain === 0) {
        throw new Error('Harus ada minimal satu SUPER_ADMIN aktif.');
      }
    }

    sheet.deleteRow(target._baris);
    hapusSemuaSesi_(target.email);
    catatLog_('HAPUS', '', 'Hapus pengguna ' + target.email, pengguna.email);
    return { ok: true, email: target.email };
  } finally {
    kunci.releaseLock();
  }
}

/**
 * Buat kode akses baru untuk satu pengguna. Sesi lama langsung dihapus.
 * @param {string} email Email pengguna.
 * @param {string} token Token sesi SUPER_ADMIN.
 * @return {Object} {ok, email, kode}.
 */
function aturUlangKode(email, token) {
  const pengguna = wajibSuperAdmin_(token);
  const kodeEmail = normalisasiEmail_(email);
  if (!kodeEmail) throw new Error('Email pengguna kosong.');

  const kunci = LockService.getScriptLock();
  if (!kunci.tryLock(20000)) {
    throw new Error('Data sedang dipakai pengguna lain. Coba lagi sebentar.');
  }

  try {
    const sheet = getSheet_(CONFIG.SHEET.PENGGUNA);
    const idx = headerIndex_(CONFIG.KOLOM.PENGGUNA);
    const target = bacaPengguna_().filter(function (p) {
      return p.email === kodeEmail;
    })[0];
    if (!target) throw new Error('Pengguna tidak ditemukan.');

    const baru = buatKodeTersimpan_();
    // Satu kali tulis: kode baru dan versi sesi baru. Versi baru membuat semua
    // token lama langsung ditolak di server. Kolom KodeAkses dan SesiVersi
    // bersebelahan sesuai CONFIG.KOLOM.PENGGUNA.
    sheet.getRange(target._baris, idx.KodeAkses + 1, 1, 2)
      .setValues([[baru.tersimpan, buatVersiSesi_()]]);
    hapusSemuaSesi_(kodeEmail);
    // Kode baru juga membuka kunci akibat percobaan salah.
    hapusGagal_(kodeEmail);
    catatLog_('UBAH', '', 'Atur ulang kode akses ' + target.email, pengguna.email);
    return { ok: true, email: target.email, kode: baru.kode };
  } finally {
    kunci.releaseLock();
  }
}
