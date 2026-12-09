/**
 * Generus.gs — daftar (cari, filter, urut, halaman), detail, tambah, ubah,
 * nonaktifkan, dan hapus permanen data generus.
 *
 * Semua fungsi publik dipanggil dari klien lewat google.script.run.
 * Setiap fungsi memeriksa peran pengguna di sisi server.
 */

/** Kolom yang boleh dipakai untuk mengurutkan daftar. */
const KOLOM_URUT = Object.freeze({
  id: 'id',
  nama: 'nama',
  usia: 'usia',
  kelas: 'kelas',
  desa: 'desa',
  kelompok: 'kelompok',
  status: 'status',
  jenisKelamin: 'jenisKelamin',
  tanggalLahir: 'tanggalLahir',
  dibuatPada: 'dibuatPada'
});

/** Ukuran halaman daftar. */
const UKURAN_HALAMAN_BAWAAN = 20;
const UKURAN_HALAMAN_MAKS = 100;

/* ------------------------------------------------------------------------ */
/* REFERENSI                                                                */
/* ------------------------------------------------------------------------ */

/**
 * Daftar nilai dropdown dari sheet referensi. Disimpan di cache 6 jam.
 * Dipanggil dari klien untuk mengisi filter dan form.
 * @return {Object} Contoh: { DESA: ['Barat'], KELOMPOK: ['Cilongok'], KELOMPOK_INDUK: {Cilongok: 'Barat'} }.
 */
function ambilReferensi(token) {
  wajibMasuk_(token);
  return ambilReferensi_();
}

/**
 * Baca sheet referensi, pakai cache bila ada.
 * @return {Object} Daftar nilai per jenis.
 */
function ambilReferensi_() {
  const cache = CacheService.getScriptCache();
  const kunciCache = 'referensi_v1';
  const tersimpan = cache.get(kunciCache);
  if (tersimpan) {
    try {
      return JSON.parse(tersimpan);
    } catch (err) {
      // Cache rusak, baca ulang dari sheet.
    }
  }

  const sheet = getSheet_(CONFIG.SHEET.REFERENSI);
  const nilai = sheet.getDataRange().getValues();
  const hasil = {
    DESA: [],
    KELOMPOK: [],
    KELOMPOK_INDUK: {},
    STATUS: [],
    KELAS: [],
    JENIS_KELAMIN: []
  };

  for (let i = 1; i < nilai.length; i++) {
    const jenis = normalisasiTeks_(nilai[i][0]).toUpperCase();
    const isi = normalisasiTeks_(nilai[i][1]);
    const induk = normalisasiTeks_(nilai[i][2]);
    const aktif = bacaBoolean_(nilai[i][4], true);
    if (!jenis || !isi || !aktif || !hasil[jenis]) continue;
    hasil[jenis].push(isi);
    if (jenis === CONFIG.REFERENSI.KELOMPOK && induk) {
      hasil.KELOMPOK_INDUK[isi] = induk;
    }
  }

  try {
    cache.put(kunciCache, JSON.stringify(hasil), 21600);
  } catch (err) {
    Logger.log('Gagal menyimpan cache referensi: %s', err.message);
  }
  return hasil;
}

/* ------------------------------------------------------------------------ */
/* BACA DATA                                                                */
/* ------------------------------------------------------------------------ */

/**
 * Baca seluruh sheet generus menjadi daftar objek.
 * Satu kali getValues untuk semua baris.
 * @return {Array<Object>} Daftar generus.
 */
function bacaGenerus_() {
  const sheet = getSheet_(CONFIG.SHEET.GENERUS);
  const nilai = sheet.getDataRange().getValues();
  if (nilai.length < 2) return [];
  const idx = headerIndex_(CONFIG.KOLOM.GENERUS);
  const hasil = [];
  for (let i = 1; i < nilai.length; i++) {
    const baris = nilai[i];
    if (!normalisasiTeks_(baris[idx.ID])) continue;
    hasil.push(barisKeObjek_(baris, idx, i + 1));
  }
  return hasil;
}

/**
 * Ubah satu baris sheet menjadi objek.
 * @param {Array} baris Nilai satu baris.
 * @param {Object} idx Peta nama kolom ke indeks.
 * @param {number} nomorBaris Nomor baris di sheet.
 * @return {Object} Data generus.
 */
function barisKeObjek_(baris, idx, nomorBaris) {
  const tanggal = parseTanggalLahir_(baris[idx.TanggalLahir]);
  return {
    _baris: nomorBaris,
    _mentah: baris.slice(),
    id: normalisasiTeks_(baris[idx.ID]),
    nama: normalisasiTeks_(baris[idx.Nama]),
    email: normalisasiEmail_(baris[idx.Email]),
    tempatLahir: normalisasiTeks_(baris[idx.TempatLahir]),
    tanggalLahir: tanggal ? formatTanggalKunci_(tanggal) : '',
    jenisKelamin: normalisasiTeks_(baris[idx.JenisKelamin]),
    status: normalisasiTeks_(baris[idx.Status]),
    kelas: normalisasiTeks_(baris[idx.Kelas]),
    desa: normalisasiTeks_(baris[idx.Desa]),
    kelompok: normalisasiTeks_(baris[idx.Kelompok]),
    fotoId: normalisasiTeks_(baris[idx.FotoID]),
    noHP: normalisasiTeks_(baris[idx.NoHP]),
    aktif: bacaBoolean_(baris[idx.Aktif], true),
    catatan: normalisasiTeks_(baris[idx.Catatan]),
    kemungkinanDuplikat: bacaBoolean_(baris[idx.KemungkinanDuplikat], false),
    dibuatPada: formatWaktu_(baris[idx.DibuatPada]),
    diubahPada: formatWaktu_(baris[idx.DiubahPada]),
    diubahOleh: normalisasiTeks_(baris[idx.DiubahOleh]),
    usia: hitungUsia_(tanggal)
  };
}

/* ------------------------------------------------------------------------ */
/* DAFTAR: CARI, FILTER, URUT, HALAMAN                                      */
/* ------------------------------------------------------------------------ */

/**
 * Daftar generus dengan pencarian, filter, urut, dan halaman di server.
 * @param {Object=} permintaan {cari, desa, kelompok, kelas, status, jenisKelamin,
 *   aktif, duplikat, urut, arah, halaman, ukuran}.
 * @return {Object} {baris, total, halaman, ukuranHalaman, totalHalaman, bolehUbah, bolehSensitif}.
 */
function ambilDaftarGenerus(permintaan, token) {
  const pengguna = wajibMasuk_(token);
  const p = permintaan || {};

  const terlihat = bacaGenerus_().filter(function (baris) {
    return bolehLihatBaris_(pengguna, baris);
  });
  const tersaring = terlihat.filter(function (baris) {
    return cocokFilter_(baris, p, pengguna);
  });
  const urut = urutkanBaris_(tersaring, p.urut, p.arah);

  const ukuran = batasiUkuranHalaman_(p.ukuran);
  const total = urut.length;
  const totalHalaman = Math.max(1, Math.ceil(total / ukuran));
  const halaman = Math.min(Math.max(1, Number(p.halaman) || 1), totalHalaman);
  const mulai = (halaman - 1) * ukuran;

  return {
    baris: urut.slice(mulai, mulai + ukuran).map(function (baris) {
      return untukKlien_(pengguna, baris);
    }),
    total: total,
    halaman: halaman,
    ukuranHalaman: ukuran,
    totalHalaman: totalHalaman,
    bolehUbah: bolehUbah_(pengguna),
    bolehSensitif: bolehSensitif_(pengguna)
  };
}

/**
 * Cek satu baris terhadap semua filter.
 * @param {Object} baris Data generus.
 * @param {Object} p Permintaan filter.
 * @param {Object} pengguna Data pengguna.
 * @return {boolean} True bila cocok.
 */
function cocokFilter_(baris, p, pengguna) {
  const cari = normalisasiTeks_(p.cari).toLowerCase();
  if (cari) {
    const cocokNama = baris.nama.toLowerCase().indexOf(cari) >= 0;
    const cocokEmail = bolehSensitif_(pengguna) && baris.email.indexOf(cari) >= 0;
    if (!cocokNama && !cocokEmail) return false;
  }
  if (p.desa && baris.desa !== p.desa) return false;
  if (p.kelompok && baris.kelompok !== p.kelompok) return false;
  if (p.kelas && baris.kelas !== p.kelas) return false;
  if (p.status && baris.status !== p.status) return false;
  if (p.jenisKelamin && baris.jenisKelamin !== p.jenisKelamin) return false;

  const aktif = bacaBoolean_(p.aktif, null);
  if (aktif !== null && baris.aktif !== aktif) return false;
  if (bacaBoolean_(p.duplikat, false) && !baris.kemungkinanDuplikat) return false;
  return true;
}

/**
 * Urutkan daftar. Nama kolom di luar daftar putih diabaikan.
 * @param {Array<Object>} daftar Data generus.
 * @param {string} kolom Nama kolom.
 * @param {string} arah 'asc' atau 'desc'.
 * @return {Array<Object>} Daftar baru yang sudah diurutkan.
 */
function urutkanBaris_(daftar, kolom, arah) {
  const kunci = KOLOM_URUT[normalisasiTeks_(kolom)] || 'nama';
  const turun = normalisasiTeks_(arah).toLowerCase() === 'desc';
  const hasil = daftar.slice();
  hasil.sort(function (a, b) {
    const kiri = a[kunci];
    const kanan = b[kunci];
    let banding = 0;
    if (typeof kiri === 'number' && typeof kanan === 'number') {
      banding = kiri - kanan;
    } else {
      banding = String(kiri === null || kiri === undefined ? '' : kiri)
        .localeCompare(String(kanan === null || kanan === undefined ? '' : kanan), 'id');
    }
    if (banding === 0) banding = a.id.localeCompare(b.id, 'id');
    return turun ? -banding : banding;
  });
  return hasil;
}

/**
 * Batasi ukuran halaman.
 * @param {*} nilai Permintaan klien.
 * @return {number} Ukuran halaman 5 sampai 100.
 */
function batasiUkuranHalaman_(nilai) {
  const angka = Number(nilai);
  if (!angka || isNaN(angka)) return UKURAN_HALAMAN_BAWAAN;
  return Math.min(Math.max(Math.round(angka), 5), UKURAN_HALAMAN_MAKS);
}

/* ------------------------------------------------------------------------ */
/* DETAIL                                                                   */
/* ------------------------------------------------------------------------ */

/**
 * Detail satu generus beserta riwayat perubahan dari sheet log.
 * @param {string} id ID generus, contoh GNR-0001.
 * @return {Object} {baris, riwayat, bolehUbah}.
 */
function ambilDetailGenerus(id, token) {
  const pengguna = wajibMasuk_(token);
  const kode = normalisasiTeks_(id);
  const baris = bacaGenerus_().filter(function (item) {
    return item.id === kode;
  })[0];

  if (!baris) throw new Error('Data dengan ID ' + kode + ' tidak ditemukan.');
  if (!bolehLihatBaris_(pengguna, baris)) {
    throw new Error('Anda tidak berhak melihat data ini.');
  }

  return {
    baris: untukKlien_(pengguna, baris),
    riwayat: ambilRiwayat_(kode),
    bolehUbah: bolehUbah_(pengguna)
  };
}

/**
 * Riwayat perubahan satu generus dari sheet log, terbaru di atas.
 * @param {string} id ID generus.
 * @return {Array<Object>} Maksimal 20 catatan.
 */
function ambilRiwayat_(id) {
  try {
    const sheet = getSheet_(CONFIG.SHEET.LOG);
    const nilai = sheet.getDataRange().getValues();
    if (nilai.length < 2) return [];
    const idx = headerIndex_(CONFIG.KOLOM.LOG);
    const hasil = [];
    for (let i = nilai.length - 1; i >= 1 && hasil.length < 20; i--) {
      if (normalisasiTeks_(nilai[i][idx.ID]) !== id) continue;
      hasil.push({
        waktu: formatWaktu_(nilai[i][idx.Waktu]),
        email: normalisasiEmail_(nilai[i][idx.Email]),
        aksi: normalisasiTeks_(nilai[i][idx.Aksi]),
        detail: normalisasiTeks_(nilai[i][idx.Detail])
      });
    }
    return hasil;
  } catch (err) {
    Logger.log('Gagal membaca riwayat: %s', err.message);
    return [];
  }
}

/* ------------------------------------------------------------------------ */
/* TAMBAH DAN UBAH                                                          */
/* ------------------------------------------------------------------------ */

/**
 * Tambah atau ubah satu generus.
 * @param {Object} data {id (kosong untuk data baru), nama, email, tempatLahir,
 *   tanggalLahir, jenisKelamin, status, kelas, desa, kelompok, fotoId, noHP, aktif, catatan}.
 * @return {Object} {ok, id, peringatan}.
 */
function simpanGenerus(data, token) {
  const pengguna = wajibMasuk_(token);
  if (!bolehUbah_(pengguna)) {
    throw new Error('Peran Anda hanya boleh melihat data.');
  }

  const masukan = normalisasiInputGenerus_(data);
  const referensi = ambilReferensi_();

  // Isi desa/kelompok sesuai batas peran bila kosong.
  if (pengguna.peran === CONFIG.PERAN.ADMIN_DESA && !masukan.desa) {
    masukan.desa = pengguna.desa;
  }
  if (pengguna.peran === CONFIG.PERAN.ADMIN_KELOMPOK && !masukan.kelompok) {
    masukan.kelompok = pengguna.kelompok;
  }
  if (!masukan.desa && masukan.kelompok && referensi.KELOMPOK_INDUK[masukan.kelompok]) {
    masukan.desa = referensi.KELOMPOK_INDUK[masukan.kelompok];
  }

  const kunci = LockService.getScriptLock();
  if (!kunci.tryLock(20000)) {
    throw new Error('Data sedang dipakai pengguna lain. Coba lagi sebentar.');
  }

  try {
    const sheet = getSheet_(CONFIG.SHEET.GENERUS);
    const idx = headerIndex_(CONFIG.KOLOM.GENERUS);
    const semua = bacaGenerus_();

    let lama = null;
    if (masukan.id) {
      lama = semua.filter(function (item) {
        return item.id === masukan.id;
      })[0];
      if (!lama) throw new Error('Data dengan ID ' + masukan.id + ' tidak ditemukan.');
      if (!bolehLihatBaris_(pengguna, lama)) {
        throw new Error('Anda tidak berhak mengubah data ini.');
      }

      // Peran yang tidak berhak tidak menerima email, No HP, dan tanggal lahir.
      // Form mengirim nilai kosong, jadi nilai lama harus dipertahankan.
      if (!bolehSensitif_(pengguna)) {
        masukan.email = lama.email;
        masukan.noHP = lama.noHP;
        masukan.tanggalLahir = lama.tanggalLahir;
      }

      // Data tidak boleh pindah keluar dari lingkup peran.
      if (pengguna.peran === CONFIG.PERAN.ADMIN_KELOMPOK) {
        masukan.kelompok = lama.kelompok;
        masukan.desa = lama.desa;
      } else if (pengguna.peran === CONFIG.PERAN.ADMIN_DESA) {
        masukan.desa = lama.desa;
      }

      // Form hanya mengirim foto baru. Bila kosong, pakai foto lama.
      if (!masukan.fotoId) {
        masukan.fotoId = lama.fotoId;
      }
    } else if (!bolehLihatBaris_(pengguna, masukan)) {
      throw new Error('Anda hanya boleh menambah data untuk ' + labelLingkup_(pengguna) + '.');
    }

    const galat = validasiGenerus_(masukan, referensi);
    if (galat.length) throw new Error(galat.join(' '));

    const peringatan = cariDuplikat_(semua, masukan, masukan.id);
    masukan.kemungkinanDuplikat = peringatan.length > 0;
    const sekarang = new Date();
    let id = masukan.id;

    if (lama) {
      const baris = susunBarisUbah_(lama, masukan, idx, sekarang, pengguna.email);
      sheet.getRange(lama._baris, 1, 1, baris.length).setValues([baris]);
      sheet.getRange(lama._baris, idx.TanggalLahir + 1).setNumberFormat('yyyy-mm-dd');
      catatLog_('UBAH', id, 'Ubah data ' + masukan.nama +
        (peringatan.length ? ' (peringatan duplikat)' : ''), pengguna.email);
    } else {
      id = buatIdGenerus_(nomorIdTertinggi_(semua.map(function (item) {
        return item.id;
      })) + 1);
      masukan.id = id;
      const baris = susunBarisBaru_(masukan, idx, sekarang, pengguna.email);
      sheet.getRange(sheet.getLastRow() + 1, 1, 1, baris.length).setValues([baris]);
      sheet.getRange(sheet.getLastRow(), idx.TanggalLahir + 1).setNumberFormat('yyyy-mm-dd');
      catatLog_('TAMBAH', id, 'Tambah data ' + masukan.nama, pengguna.email);
    }

    return { ok: true, id: id, peringatan: peringatan };
  } finally {
    kunci.releaseLock();
  }
}

/**
 * Rapikan data masukan dari form.
 * @param {Object} data Data mentah.
 * @return {Object} Data bersih.
 */
function normalisasiInputGenerus_(data) {
  const d = data || {};
  return {
    id: normalisasiTeks_(d.id),
    nama: toTitleCase_(d.nama),
    email: normalisasiEmail_(d.email),
    tempatLahir: toTitleCase_(d.tempatLahir),
    tanggalLahir: normalisasiTeks_(d.tanggalLahir),
    jenisKelamin: normalisasiTeks_(d.jenisKelamin),
    status: normalisasiTeks_(d.status),
    kelas: normalisasiTeks_(d.kelas),
    desa: normalisasiTeks_(d.desa),
    kelompok: normalisasiTeks_(d.kelompok),
    fotoId: ekstrakFotoId_(d.fotoId) || normalisasiTeks_(d.fotoId),
    noHP: normalisasiTeks_(d.noHP),
    aktif: d.aktif === undefined ? true : bacaBoolean_(d.aktif, true),
    catatan: normalisasiTeks_(d.catatan),
    kemungkinanDuplikat: false
  };
}

/**
 * Validasi data generus.
 * @param {Object} data Data bersih.
 * @param {Object} referensi Daftar nilai referensi.
 * @return {Array<string>} Daftar pesan galat. Kosong berarti valid.
 */
function validasiGenerus_(data, referensi) {
  const galat = [];

  if (!data.nama || data.nama.length < 2) {
    galat.push('Nama wajib diisi, minimal 2 huruf.');
  }
  const tanggal = parseTanggalLahir_(data.tanggalLahir);
  if (!tanggal) {
    galat.push('Tanggal lahir wajib diisi dengan format yang benar.');
  } else {
    const usia = hitungUsia_(tanggal);
    if (usia === null || usia < 0 || usia > 100) {
      galat.push('Tanggal lahir tidak wajar. Periksa tahunnya.');
    }
  }
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    galat.push('Format email tidak benar.');
  }
  if (data.noHP && !/^[0-9+\-\s]{8,20}$/.test(data.noHP)) {
    galat.push('Nomor HP hanya boleh angka, 8 sampai 20 karakter.');
  }

  const peta = {
    jenisKelamin: CONFIG.REFERENSI.JENIS_KELAMIN,
    status: CONFIG.REFERENSI.STATUS,
    kelas: CONFIG.REFERENSI.KELAS,
    desa: CONFIG.REFERENSI.DESA,
    kelompok: CONFIG.REFERENSI.KELOMPOK
  };
  Object.keys(peta).forEach(function (kunci) {
    const nilai = data[kunci];
    if (!nilai) return;
    const daftar = referensi[peta[kunci]] || [];
    if (daftar.indexOf(nilai) < 0) {
      galat.push('Nilai ' + kunci + ' "' + nilai + '" tidak ada di daftar referensi.');
    }
  });

  if (data.kelompok && data.desa) {
    const induk = referensi.KELOMPOK_INDUK[data.kelompok];
    if (induk && induk !== data.desa) {
      galat.push('Kelompok ' + data.kelompok + ' masuk Desa ' + induk + ', bukan ' + data.desa + '.');
    }
  }
  return galat;
}

/**
 * Cari data yang mirip: email sama, atau nama + tanggal lahir sama.
 * @param {Array<Object>} semua Semua generus.
 * @param {Object} data Data baru.
 * @param {string} idKecuali ID yang sedang diubah.
 * @return {Array<string>} Daftar peringatan.
 */
function cariDuplikat_(semua, data, idKecuali) {
  const peringatan = [];
  const namaKunci = data.nama.toLowerCase();
  const tanggalKunci = data.tanggalLahir ? formatTanggalKunci_(parseTanggalLahir_(data.tanggalLahir)) : '';

  semua.forEach(function (baris) {
    if (baris.id === idKecuali) return;
    if (data.email && baris.email && baris.email === data.email) {
      peringatan.push('Email sama dengan ' + baris.nama + ' (' + baris.id + ').');
      return;
    }
    if (namaKunci && tanggalKunci && baris.nama.toLowerCase() === namaKunci &&
      baris.tanggalLahir === tanggalKunci) {
      peringatan.push('Nama dan tanggal lahir sama dengan ' + baris.nama + ' (' + baris.id + ').');
    }
  });
  return peringatan;
}

/**
 * Susun baris sheet untuk data baru.
 * @param {Object} data Data bersih.
 * @param {Object} idx Peta kolom.
 * @param {Date} sekarang Waktu sekarang.
 * @param {string} email Email pengubah.
 * @return {Array} Satu baris siap tulis.
 */
function susunBarisBaru_(data, idx, sekarang, email) {
  const baris = new Array(CONFIG.KOLOM.GENERUS.length).fill('');
  baris[idx.ID] = data.id;
  baris[idx.Nama] = data.nama;
  baris[idx.Email] = data.email;
  baris[idx.TempatLahir] = data.tempatLahir;
  baris[idx.TanggalLahir] = parseTanggalLahir_(data.tanggalLahir);
  baris[idx.JenisKelamin] = data.jenisKelamin;
  baris[idx.Status] = data.status;
  baris[idx.Kelas] = data.kelas;
  baris[idx.Desa] = data.desa;
  baris[idx.Kelompok] = data.kelompok;
  baris[idx.FotoID] = data.fotoId;
  baris[idx.NoHP] = data.noHP;
  baris[idx.Aktif] = data.aktif;
  baris[idx.Catatan] = data.catatan;
  baris[idx.KemungkinanDuplikat] = data.kemungkinanDuplikat;
  baris[idx.DibuatPada] = sekarang;
  baris[idx.DiubahPada] = '';
  baris[idx.DiubahOleh] = email;
  return baris;
}

/**
 * Susun baris sheet untuk data yang diubah. Nilai lama yang tidak diubah tetap.
 * @param {Object} lama Data lama.
 * @param {Object} data Data baru.
 * @param {Object} idx Peta kolom.
 * @param {Date} sekarang Waktu sekarang.
 * @param {string} email Email pengubah.
 * @return {Array} Satu baris siap tulis.
 */
function susunBarisUbah_(lama, data, idx, sekarang, email) {
  const baris = lama._mentah.slice();
  baris[idx.Nama] = data.nama;
  baris[idx.Email] = data.email;
  baris[idx.TempatLahir] = data.tempatLahir;
  baris[idx.TanggalLahir] = parseTanggalLahir_(data.tanggalLahir);
  baris[idx.JenisKelamin] = data.jenisKelamin;
  baris[idx.Status] = data.status;
  baris[idx.Kelas] = data.kelas;
  baris[idx.Desa] = data.desa;
  baris[idx.Kelompok] = data.kelompok;
  baris[idx.FotoID] = data.fotoId;
  baris[idx.NoHP] = data.noHP;
  baris[idx.Aktif] = data.aktif;
  baris[idx.Catatan] = data.catatan;
  baris[idx.KemungkinanDuplikat] = data.kemungkinanDuplikat;
  baris[idx.DiubahPada] = sekarang;
  baris[idx.DiubahOleh] = email;
  return baris;
}

/* ------------------------------------------------------------------------ */
/* NONAKTIFKAN DAN HAPUS                                                    */
/* ------------------------------------------------------------------------ */

/**
 * Nonaktifkan atau aktifkan kembali satu generus (soft delete).
 * @param {string} id ID generus.
 * @param {boolean} aktif False untuk menonaktifkan.
 * @return {Object} {ok, id, aktif}.
 */
function ubahStatusAktif(id, aktif, token) {
  const pengguna = wajibMasuk_(token);
  if (!bolehUbah_(pengguna)) {
    throw new Error('Peran Anda hanya boleh melihat data.');
  }

  const kunci = LockService.getScriptLock();
  if (!kunci.tryLock(20000)) {
    throw new Error('Data sedang dipakai pengguna lain. Coba lagi sebentar.');
  }

  try {
    const sheet = getSheet_(CONFIG.SHEET.GENERUS);
    const idx = headerIndex_(CONFIG.KOLOM.GENERUS);
    const baris = bacaGenerus_().filter(function (item) {
      return item.id === normalisasiTeks_(id);
    })[0];

    if (!baris) throw new Error('Data tidak ditemukan.');
    if (!bolehLihatBaris_(pengguna, baris)) {
      throw new Error('Anda tidak berhak mengubah data ini.');
    }

    const nilaiBaru = bacaBoolean_(aktif, false);
    sheet.getRange(baris._baris, idx.Aktif + 1).setValue(nilaiBaru);
    sheet.getRange(baris._baris, idx.DiubahPada + 1).setValue(new Date());
    sheet.getRange(baris._baris, idx.DiubahOleh + 1).setValue(pengguna.email);
    catatLog_(nilaiBaru ? 'UBAH' : 'HAPUS', baris.id,
      (nilaiBaru ? 'Aktifkan kembali ' : 'Nonaktifkan ') + baris.nama, pengguna.email);

    return { ok: true, id: baris.id, aktif: nilaiBaru };
  } finally {
    kunci.releaseLock();
  }
}

/**
 * Hapus permanen satu baris. Hanya SUPER_ADMIN.
 * @param {string} id ID generus.
 * @return {Object} {ok, id}.
 */
function hapusPermanenGenerus(id, token) {
  const pengguna = wajibMasuk_(token);
  if (pengguna.peran !== CONFIG.PERAN.SUPER_ADMIN) {
    throw new Error('Hapus permanen hanya boleh dilakukan SUPER_ADMIN.');
  }

  const kunci = LockService.getScriptLock();
  if (!kunci.tryLock(20000)) {
    throw new Error('Data sedang dipakai pengguna lain. Coba lagi sebentar.');
  }

  try {
    const sheet = getSheet_(CONFIG.SHEET.GENERUS);
    const baris = bacaGenerus_().filter(function (item) {
      return item.id === normalisasiTeks_(id);
    })[0];
    if (!baris) throw new Error('Data tidak ditemukan.');

    sheet.deleteRow(baris._baris);
    catatLog_('HAPUS', baris.id, 'Hapus permanen ' + baris.nama, pengguna.email);
    return { ok: true, id: baris.id };
  } finally {
    kunci.releaseLock();
  }
}

/* ------------------------------------------------------------------------ */
/* FOTO                                                                     */
/* ------------------------------------------------------------------------ */

/**
 * Unggah foto generus ke folder Drive dari Script Property FOTO_FOLDER_ID.
 * @param {Object} data {nama, tipe, dataBase64}.
 * @return {Object} {ok, fileId}.
 */
function unggahFoto(data, token) {
  const pengguna = wajibMasuk_(token);
  if (!bolehUbah_(pengguna)) {
    throw new Error('Peran Anda hanya boleh melihat data.');
  }

  const d = data || {};
  const tipe = normalisasiTeks_(d.tipe).toLowerCase();
  const tipeBoleh = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (tipeBoleh.indexOf(tipe) < 0) {
    throw new Error('File harus gambar JPG, PNG, WEBP, atau GIF.');
  }

  const base64 = String(d.dataBase64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!base64) throw new Error('Isi file kosong.');

  const byte = Utilities.base64Decode(base64);
  if (byte.length > CONFIG.BATAS_FOTO_BYTE) {
    throw new Error('Ukuran foto maksimal 2 MB.');
  }

  const folderId = getProps_().getProperty(CONFIG.PROP.FOTO_FOLDER_ID);
  if (!folderId) {
    throw new Error('Folder foto belum diatur. Isi Script Property FOTO_FOLDER_ID dulu.');
  }

  const ekstensi = tipe === 'image/png' ? 'png' : tipe === 'image/webp' ? 'webp' :
    tipe === 'image/gif' ? 'gif' : 'jpg';
  const namaFile = 'Foto ' + toTitleCase_(d.nama || 'Generus') + ' ' +
    formatTanggalKunci_(new Date()) + '.' + ekstensi;
  const file = DriveApp.getFolderById(folderId)
    .createFile(Utilities.newBlob(byte, tipe, namaFile));

  // Foto harus bisa dibuka lewat tautan supaya thumbnail tampil.
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    Logger.log('Gagal mengatur izin foto: %s', err.message);
  }

  catatLog_('UBAH', '', 'Unggah foto ' + namaFile, pengguna.email);
  return { ok: true, fileId: file.getId() };
}
