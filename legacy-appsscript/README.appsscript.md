# Database Generus Daerah Purwokerto

Aplikasi pengelolaan data generus (muda-mudi) Daerah Purwokerto. Google Apps Script + Google Sheets. Gratis, tanpa server dan tanpa database eksternal.

**Status:** Tahap 1 sampai 5 selesai, ditambah halaman kelola pengguna dan login kode akses. Tampilan belum diuji di browser sungguhan.

---

## 1. Isi folder

```
src/
├── appsscript.json   # manifest web app
├── Code.gs           # CONFIG, doGet, helper spreadsheet
├── Utils.gs          # helper teks, tanggal, usia, ID, foto, log
├── Setup.gs          # setupDatabase(), importDataAwal(), DATA_AWAL 413 baris
├── Auth.gs           # cek peran dan batas data per peran
├── Sesi.gs           # login kode akses, token sesi, batas percobaan
├── Generus.gs        # daftar, detail, tambah, ubah, nonaktifkan, hapus, unggah foto
├── Dashboard.gs      # agregasi statistik
├── Export.gs         # export CSV/XLSX dan data untuk cetak
├── Pengguna.gs       # kelola pengguna (khusus SUPER_ADMIN)
├── index.html        # kerangka halaman (Bootstrap 5)
├── css.html          # tema hijau teal, mobile-first, gaya cetak
└── js.html           # logika tampilan dan panggilan google.script.run
.claspignore
README.md
CHECKLIST-UJI.md      # checklist uji manual 13 kelompok
```

## 2. Yang disiapkan aplikasi

`setupDatabase()` membuat 4 sheet di satu spreadsheet:

| Sheet | Isi |
|---|---|
| `generus` | 18 kolom data generus. Dilindungi dari edit manual. |
| `pengguna` | Email, Nama, Peran, Desa, Kelompok, Aktif, KodeAkses (salt + hash), SesiVersi. |
| `referensi` | 49 nilai dropdown: 6 Desa, 29 Kelompok (+ desa induk), 9 Status, 3 Kelas, 2 Jenis Kelamin. |
| `log` | Catatan setiap perubahan. Hanya ditambah, tidak diubah. |

Kolom `generus`: `ID, Nama, Email, TempatLahir, TanggalLahir, JenisKelamin, Status, Kelas, Desa, Kelompok, FotoID, NoHP, Aktif, Catatan, KemungkinanDuplikat, DibuatPada, DiubahPada, DiubahOleh`.

Kolom `KemungkinanDuplikat` ditambahkan supaya data dobel bisa ditandai tanpa dihapus, sesuai keputusan Anda.

## 3. Cara pasang (pakai clasp, disarankan)

Jalankan di komputer, sekali saja.

1. Pakai akun **respatidatabase@gmail.com** untuk semua langkah ini. Akun ini menjadi pemilik spreadsheet dan SUPER_ADMIN.
2. Pasang Node.js, lalu:
   ```
   npm install -g @google/clasp
   clasp login
   ```
3. Masuk ke folder proyek ini, lalu buat proyek Apps Script:
   ```
   clasp create --type webapp --title "Database Generus Purwokerto" --rootDir src
   ```
   Perintah ini membuat file `.clasp.json`. Jangan di-commit.
4. Kirim kode:
   ```
   clasp push
   ```
5. Buka editor:
   ```
   clasp open
   ```
6. Di editor, pilih fungsi **`setupDatabase`** lalu **Run**. Izinkan akses saat Google meminta (Review permissions → Advanced → Go to project). Selesai run, buka **Execution log**: ada tautan spreadsheet yang baru dibuat.
   - Spreadsheet disimpan di Google Drive akun itu. ID-nya disimpan di Script Properties, bukan di kode.
7. Pilih fungsi **`importDataAwal`** lalu **Run**. Tunggu beberapa detik. Lihat **Execution log** untuk laporan import.
8. Deploy: **Deploy → New deployment → Web app**.
   - Execute as: **Me (respatidatabase@gmail.com)**
   - Who has access: **Anyone with a Google account**
   - Klik Deploy, salin URL web app. Itu tautan aplikasi untuk pengurus.
9. Setiap kali kode berubah: `clasp push`, lalu **Deploy → Manage deployments → Edit → Version: New version → Deploy**. URL tetap sama.

### Cara tanpa clasp (alternatif)

1. Buka <https://script.google.com> dengan akun respatidatabase@gmail.com → **New project**.
2. Buat file `Code.gs`, `Utils.gs`, `Setup.gs` di editor, lalu salin isi file dari folder `src/`.
3. Buka **Project Settings → Show "appsscript.json" manifest file**, lalu salin isi `src/appsscript.json`.
4. Lanjut dari langkah 6 di atas.

## 4. Hasil import data awal

Sudah diuji dengan data tiruan di komputer:

- 413 baris masuk, ID `GNR-0001` sampai `GNR-0413`.
- 0 baris gagal, 0 baris dilewati pada import pertama.
- `importDataAwal()` aman dijalankan dua kali: baris yang sudah ada tidak digandakan.
- 2 tanggal lahir yang salah tulis diperbaiki otomatis: `3/16/0003` → `2003-03-16`, `11/4/0004` → `2004-11-04`.
- 8 baris (4 pasang) ditandai **kemungkinan duplikat**, tidak dihapus:
  - `Miftahul Huda` (2 orang, desa dan tanggal lahir berbeda — mungkin memang beda orang)
  - email `sofii.berliantii@gmail.com` (2 baris)
  - email `selynukha@gmail.com` (2 baris)
  - `Fauzan Abdillah` (2 baris, nama dan tanggal lahir sama)
- 7 baris punya tanggal lahir tidak wajar (usia 1–4 tahun). Data tetap masuk, diberi catatan "Tanggal lahir tidak wajar, mohon diperiksa". Mohon dicek manual, kemungkinan salah isi tahun.

Periksa hasilnya di sheet `generus`: filter kolom `KemungkinanDuplikat` = TRUE dan kolom `Catatan` yang tidak kosong.

## 5. Backend Tahap 3

Tiga file baru. Semua fungsi dipanggil dari klien lewat `google.script.run` dan memeriksa peran di server.

| File | Fungsi publik | Guna |
|---|---|---|
| `Auth.gs` | - | Cek peran dan batas data. Dipakai semua fungsi lain lewat `wajibMasuk_(token)`. |
| `Sesi.gs` | `masuk(email, kode)`, `keluar(token)`, `ambilSesi(token)` | Login kode akses, token sesi di server, batas 5 percobaan salah. |
| `Generus.gs` | `ambilDaftarGenerus(permintaan)`, `ambilDetailGenerus(id)`, `simpanGenerus(data)`, `ubahStatusAktif(id, aktif)`, `hapusPermanenGenerus(id)`, `ambilReferensi()` | Daftar dengan cari/filter/urut/halaman, detail + riwayat, tambah/ubah, nonaktifkan, hapus permanen. |
| `Dashboard.gs` | `ambilDashboard()` | Total, per jenis kelamin, kelas, desa, kelompok (10 besar), status, rentang usia, ulang tahun bulan ini. |

Aturan peran yang dicek di server:

| Peran | Data yang terlihat | Ubah | Data sensitif | Hapus permanen |
|---|---|---|---|---|
| SUPER_ADMIN | semua | ya | ya | ya |
| ADMIN_DESA | desanya saja | ya | ya | tidak |
| ADMIN_KELOMPOK | kelompoknya saja | ya | tidak | tidak |
| VIEWER | semua | tidak | tidak | tidak |

Data sensitif = email, No HP, tanggal lahir lengkap. Untuk peran yang tidak berhak, kolom itu dikirim kosong. Usia tetap dikirim karena dihitung dari tanggal lahir.

Cara pakai dari klien (Tahap 4):

```js
google.script.run.withSuccessHandler(tampilkan).ambilDaftarGenerus({
  cari: 'erza', desa: 'Barat', kelas: 'Pra Nikah',
  urut: 'nama', arah: 'asc', halaman: 1, ukuran: 20
});
```

Hasil: `{baris, total, halaman, ukuranHalaman, totalHalaman, bolehUbah, bolehSensitif}`.

Catatan teknis:

- Satu `getValues()` untuk semua baris, lalu filter di memori. Cukup untuk 413 baris dan masih aman sampai beberapa ribu baris.
- Referensi dropdown disimpan di `CacheService` 6 jam.
- Tulis data memakai `LockService` supaya dua pengguna tidak bentrok.
- ID baru = nomor tertinggi + 1 (`GNR-0414`, dan seterusnya).
- Setiap tambah/ubah/nonaktifkan/hapus dicatat di sheet `log`.
- Pencarian email hanya untuk peran yang boleh melihat data sensitif.
- Kolom urut dibatasi daftar putih; nama kolom asing diabaikan.
- Kelompok harus cocok dengan desa induknya di sheet `referensi`.
- Saat ADMIN_KELOMPOK atau VIEWER mengubah data, form tidak mengirim email, No HP, dan tanggal lahir. Server mengambil nilai lama dari sheet, jadi nilai itu tidak terhapus.
- Foto lama juga dipertahankan bila form tidak mengirim foto baru.
- Data tidak bisa dipindah keluar dari lingkup peran. ADMIN_KELOMPOK tetap di kelompoknya, ADMIN_DESA tetap di desanya.

### Cara menguji tanpa antarmuka

Di editor Apps Script, pilih fungsi lalu Run. Email yang dipakai adalah email pemilik skrip (Anda), jadi hasilnya seperti SUPER_ADMIN. Lihat **Execution log**.

1. `masuk('respatidatabase@gmail.com', 'KODE-ANDA')` → `{ok: true, token, pengguna}`. Kode awal hanya ada di log `setupDatabase()`.
2. `ambilDaftarGenerus({}, TOKEN)` → total 413, 20 baris.
3. `ambilDaftarGenerus({cari: 'erza'}, TOKEN)` → 1 baris.
4. `ambilDashboard(TOKEN)` → total 413.

Semua fungsi publik sekarang menerima `token` sebagai argumen terakhir.

Untuk menguji peran lain, buat pengguna dan kodenya dari menu **Kelola Pengguna**, lalu masuk dengan akun itu.

Hasil uji lokal (Sheets tiruan, data 413 baris): 73 pemeriksaan lulus. Termasuk batas peran, pencarian, filter, urutan, halaman, validasi, peringatan duplikat, nonaktifkan, hapus permanen, dan jumlah dashboard.

## 6. Tampilan web (Tahap 4)

File: `index.html`, `css.html`, `js.html`. `doGet` sekarang memuat `index.html` lewat template.

Isi tampilan:

- **Masuk**: email + kode akses. Tanpa kode yang benar, data tidak bisa dibuka.
- **Dashboard**: 6 kartu angka, 5 grafik (kelas, desa, kelompok 10 besar, rentang usia, status), dan daftar ulang tahun bulan ini.
- **Data Generus**: pencarian nama, filter desa/kelompok/kelas/status/jenis kelamin/status data, urut kolom, 20 baris per halaman. Di HP tabel berubah menjadi kartu.
- **Detail**: foto, semua data, usia, dan riwayat perubahan.
- **Form tambah/ubah**: validasi, peringatan duplikat, unggah foto.
- **Nonaktifkan**: dengan konfirmasi. Data tidak dihapus.
- Tampilan menyesuaikan peran: tombol tambah/ubah hilang untuk VIEWER. Email, No HP, dan tanggal lahir disembunyikan untuk ADMIN_KELOMPOK dan VIEWER.

### Unggah foto

Foto baru disimpan ke folder Drive dari Script Property `FOTO_FOLDER_ID`. Isi dulu:

1. Buka **Project Settings → Script Properties**.
2. Tambah properti `FOTO_FOLDER_ID` dengan ID folder foto Drive.
3. Simpan.

Batas: 2 MB, tipe JPG/PNG/WEBP/GIF. File baru diberi izin "siapa pun yang punya tautan boleh melihat" supaya thumbnail tampil. Tanpa properti ini, unggah foto gagal dengan pesan yang jelas.

### Cara menguji

1. `clasp push`.
2. **Deploy → Manage deployments → Edit → New version → Deploy**.
3. Buka URL web app dengan akun Anda.
4. Cek dashboard, daftar, cari, filter, halaman, detail, tambah, ubah, dan nonaktifkan.
5. Buka di HP: tabel harus berubah menjadi kartu dan navigasi bawah muncul.
6. Tambah satu data uji dengan foto, lalu nonaktifkan setelah selesai.

Bila simpan berhasil tetapi tampilan gagal dimuat ulang, aplikasi memberi peringatan kuning, bukan pesan gagal simpan. Data sudah masuk ke sheet.

Catatan: tampilan belum saya lihat di browser. Yang sudah diuji hanya sintaks, kecocokan ID HTML–JS, dan logika backend.

## 7. Export, cetak, dan checklist (Tahap 5)

File baru: `Export.gs` dan `CHECKLIST-UJI.md`.

- **Export CSV**: tombol CSV di halaman Data Generus. Isi mengikuti filter yang aktif, bukan hanya halaman yang terlihat.
- **Export XLSX**: tombol XLSX. Server menulis data ke spreadsheet sementara, mengunduhnya sebagai XLSX, lalu menghapus spreadsheet itu.
- **Cetak**: tombol Cetak menyiapkan tabel semua baris hasil filter, lalu membuka dialog cetak browser. Ukuran kertas A4 landscape.
- Kolom sensitif (email, tanggal lahir, No HP) hanya muncul untuk SUPER_ADMIN dan ADMIN_DESA.
- Nama berkas: `Data Generus YYYY-MM-DD.csv` atau `.xlsx`.

Catatan: export XLSX memakai `UrlFetchApp` dan `ScriptApp.getOAuthToken()`. Saat deploy pertama, Google mungkin meminta izin tambahan. Setujui.

Checklist uji manual ada di `CHECKLIST-UJI.md`. Isinya 14 kelompok: persiapan, masuk dan peran, dashboard, daftar, detail, tambah/ubah, foto, nonaktifkan, export, cetak, HP, data kosong/dobel, log, dan kelola pengguna.

Perbaikan dari review Tahap 5:
- Teks pencarian yang baru diketik tidak lagi tertinggal. Tombol CSV, XLSX, dan Cetak membaca isi kotak pencarian saat tombol ditekan, bukan filter lama dari jeda 350 ms.
- Nama yang diawali `=`, `+`, `-`, atau `@` diberi awalan `'` di CSV supaya Excel tidak membacanya sebagai rumus.
- Detail yang dibuka berganti-ganti cepat tidak lagi menampilkan data baris lama (nomor permintaan detail).

## 8. Foto

Semua 413 baris sudah punya tautan foto Drive. Saya uji 3 tautan dengan `https://drive.google.com/thumbnail?id=ID&sz=w400`: gambar tampil tanpa login. Jadi foto langsung dipakai dari Drive, tanpa menyalin file.

Catatan penting: folder foto itu **publik** (siapa pun yang punya tautan bisa membuka). Jangan unggah foto yang tidak boleh dilihat publik.

## 9. Aturan yang dipakai

- **Kelas** di data awal disimpan apa adanya dari Google Form. Aturan otomatis yang Anda pilih (`< 15` Pra Remaja, `15–18` Remaja, `19+` Pra Nikah) dipakai di fitur **pratinjau kenaikan kelas** pada tahap lanjut, bukan menimpa data saat import. Alasannya: kalau aturan usia langsung diterapkan hari ini, 157 dari 413 baris berubah kelas, dan 7 baris punya tanggal lahir yang salah.
- **Usia** tidak disimpan. Usia dihitung dari `TanggalLahir` setiap kali ditampilkan.
- **Nama** disimpan Title Case untuk tampilan. Pencarian nanti tidak membedakan huruf besar/kecil.
- **Kelompok** dirapikan spasinya. Setiap kelompok punya satu desa induk di sheet `referensi`.
- **Data sensitif** (email, No HP, tanggal lahir lengkap) hanya untuk SUPER_ADMIN dan ADMIN_DESA, sesuai pilihan Anda.

## 10. Asumsi

1. Satu spreadsheet untuk semua data. ID-nya di Script Properties `SPREADSHEET_ID`.
2. ID folder foto disimpan di Script Properties `FOTO_FOLDER_ID` dan baru dipakai pada Tahap 4 (upload foto).
3. `log` juga dilindungi dari edit manual, bukan hanya `generus`, karena log adalah bukti audit.
4. Waktu memakai zona `Asia/Jakarta`.
5. Tahun di bawah 100 pada tanggal lahir dianggap 2000-an bila < 30, selain itu 1900-an.
6. Data awal disimpan di dalam `Setup.gs` (`DATA_AWAL`) supaya import tidak perlu unggah file. Bila nanti ada jawaban Form baru, tambahkan lewat aplikasi.

## 11. Tahap berikutnya

- **Tahap 3:** selesai. Lihat bagian 5.
- **Tahap 4:** selesai. Lihat bagian 6.
- **Tahap 5:** selesai. Lihat bagian 7.
- **Kelola pengguna:** selesai. Lihat bagian 13.
- **Tahap 6+:** pendaftaran publik, kenaikan kelas massal, pengingat ulang tahun, rekap PDF, cadangan otomatis.

## 12. Batas gratis Apps Script

- Satu panggilan maksimal 6 menit. Import 413 baris selesai jauh di bawah itu.
- Baca/tulis sheet per batch, bukan per sel.
- Kuota harian akun gratis lebih dari cukup untuk puluhan pengurus.

## 13. Kelola pengguna (SUPER_ADMIN)

Menu **Kelola Pengguna** hanya muncul untuk SUPER_ADMIN, di sidebar dan navigasi bawah.

- Isi: daftar email yang boleh masuk, nama, peran, lingkup, dan status aktif.
- **Tambah Pengguna**: isi email akun Google, nama, dan peran. Untuk Admin Desa pilih desa. Untuk Admin Kelompok pilih kelompok; desanya diisi otomatis dari desa induk kelompok itu.
- **Ubah**: email tidak bisa diganti karena email adalah kunci. Untuk memakai email lain, tambah pengguna baru lalu hapus yang lama.
- **Hapus**: menghapus baris dari sheet `pengguna`. Email itu langsung tidak bisa masuk.
- **Nonaktifkan**: hilangkan centang Aktif, lalu Simpan. Riwayat di sheet tetap ada.

Pengaman di sisi server:
- Hanya SUPER_ADMIN yang boleh memanggil fungsi pengguna. Peran lain ditolak.
- Akun sendiri tidak bisa dinonaktifkan, diturunkan perannya, atau dihapus.
- Sistem menolak perubahan yang membuat tidak ada SUPER_ADMIN aktif.
- Setiap perubahan dicatat di sheet `log`.
- Sheet `pengguna` sekarang ikut dilindungi dari edit manual, sama seperti `generus` dan `log`. Jalankan `setupDatabase()` sekali lagi untuk memasang proteksi itu. Pemilik spreadsheet tetap bisa mengedit.

Bila terkunci di luar, buka sheet `pengguna` sebagai pemilik spreadsheet dan tambah baris `email | Nama | SUPER_ADMIN | | | TRUE | (kolom KodeAkses kosong) | (kolom SesiVersi kosong)`. Jalankan `setupDatabase()` sekali. Kode baru muncul di **Execution log**. Kode lama tidak bisa dibaca karena yang disimpan hanya hash.

Setelah update versi sesi, semua sesi lama berakhir. Setiap pengguna harus masuk lagi satu kali.

## 14. Login kode akses, deploy, dan uji dengan Gmail kedua

Mengapa tidak memakai akun Google langsung: web app berjalan sebagai pemilik (`executeAs: USER_DEPLOYING`). Pada pengaturan itu Google hanya memberi email pengunjung bila pengunjung ada di domain Google Workspace yang sama dengan pemilik. Akun Gmail pribadi selalu mendapat string kosong. Jadi identitas diperiksa dengan kode akses per pengguna.

Cara kerja:

- SUPER_ADMIN membuat kode 10 huruf untuk tiap pengguna. Yang disimpan hanya salt dan hash SHA-256 di kolom `KodeAkses`.
- Pengguna masuk dengan email + kode. Server membuat token acak dan menyimpannya di `CacheService` selama 6 jam.
- Setiap panggilan membawa token. Server membaca ulang baris pengguna, jadi perubahan peran atau nonaktif langsung berlaku.
- Setiap token menyimpan versi sesi. Reset kode dan nonaktif menulis versi baru di kolom `SesiVersi`, jadi semua token lama langsung ditolak. Ini tetap berlaku walau daftar token di cache Google hilang.
- Hapus pengguna langsung mematikan sesinya karena barisnya tidak ada lagi.
- Sheet `log` mencatat email dari sesi, bukan `sistem`.
- Sesi habis saat aplikasi dipakai: layar kembali ke Masuk tanpa muat ulang.
- Percobaan masuk yang salah tercatat di sheet `log` dengan aksi `LOGIN_GAGAL`.

### Langkah deploy

1. `clasp push`.
2. Buka editor Apps Script, pilih fungsi `setupDatabase`, lalu **Run**. Fungsi ini menambah kolom `KodeAkses` dan menulis kode awal SUPER_ADMIN di **Execution log**. Salin kodenya sekarang.
3. **Deploy → Manage deployments → Edit → New version → Deploy**. Execute as **Me**, Who has access **Anyone with a Google account**.
4. Buka URL web app. Masuk dengan `respatidatabase@gmail.com` dan kode dari langkah 2.
5. Buka **Kelola Pengguna**. Tambah pengguna lain. Kode barunya muncul sekali di kotak dialog. Salin dan berikan ke orang itu.
6. Untuk pengguna lama yang belum punya kode, tombolnya bertuliskan **Buat kode**.

### Uji dengan Gmail kedua

1. Siapkan satu akun Gmail lain yang belum terdaftar.
2. Buka URL web app di jendela privat (Ctrl+Shift+N) dengan akun itu. Harus muncul layar **Masuk**.
3. Coba kode asal, misalnya `AAAAA-BBBBB`. Harus muncul "Email atau kode akses salah".
4. Dari akun SUPER_ADMIN, tambah Gmail itu sebagai **Viewer**. Salin kodenya.
5. Di jendela privat, masuk dengan email dan kode itu. Data harus terbuka, tetapi tombol Tambah/Ubah tidak ada.
6. Tutup jendela privat, buka lagi. Sesi masih ada selama token belum kedaluwarsa (6 jam).
7. Tekan tombol keluar di kanan atas. Layar **Masuk** muncul lagi.
8. Dari akun SUPER_ADMIN, tekan **Kode baru** untuk pengguna itu. Sesi lama langsung mati. Kode lama tidak berlaku lagi.

Catatan: siapa pun yang punya URL dan akun Google bisa membuka halaman **Masuk**. Tanpa kode yang benar, data tidak bisa dibaca. Kode berlaku seperti kata sandi. Jangan kirim kode di grup umum.
