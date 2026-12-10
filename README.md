# Database Generus Daerah Purwokerto

Aplikasi web untuk mencatat 413 data generus (muda-mudi) Daerah Purwokerto.
Server Node.js + Express, database SQLite, foto disimpan di folder server.
Gratis: tidak perlu layanan berbayar.

## Fitur

- Login email + password. Peran: SUPER_ADMIN, ADMIN_DESA, ADMIN_KELOMPOK, VIEWER, GENERUS.
- Presensi QR per acara: QR acara berganti tiap 30 detik, atau admin memindai QR pribadi generus.
- Akun generus: username = ID generus, password awal = tanggal lahir (DDMMYYYY).
- Ganti password sendiri untuk semua akun: menu akun > **Ganti password** (`/akun/password`).
- Tanda **Password awal** untuk akun yang masih memakai password tanggal lahir: di tab Akun generus dan di halaman Presensi Saya.
- Kelola Pengguna dibagi dua tab: **Staf** dan **Akun generus**. Tab akun generus punya pencarian dan halaman 25 baris.
- Rekap presensi per acara: hadir, belum hadir, CSV, dan halaman cetak.
- Dashboard: kartu angka bisa diklik untuk membuka daftar, rincian angka di bawah tiap grafik, per kelas dengan jumlah, ulang tahun bulan ini.
- Kartu Tanda Generus dari halaman detail atau Presensi Saya. Ukuran cetak 85,6 × 54 mm (kartu ATM), posisi mendatar. QR di kartu membuka halaman login dengan ID generus sudah terisi.
- Cetak kartu banyak sekaligus di **Data Generus** > **Kartu**: 10 kartu per lembar A4 dengan garis potong. Filter desa/kelompok berlaku. Satu halaman berisi sampai 200 kartu. Tombol **200 kartu berikutnya** membuka sisa kartu, jadi semua generus bisa dicetak tanpa memilih filter.
- Data generus: cari, filter desa/kelompok/kelas/status/jenis kelamin, urut, halaman di server.
- Tambah, ubah, nonaktifkan (soft delete), dan hapus permanen (SUPER_ADMIN).
- Kolom hobi / keterampilan (boleh kosong), ikut dicari dan diekspor.
- Foto generus: unggah JPG/PNG/WEBP/GIF maksimal 2 MB, atau tempel link Google Drive.
- Ambil foto banyak sekaligus dari folder Google Drive, dicocokkan dengan nama generus.
- Tampilan memakai warna logo Respati: hijau tua, hijau muda, kuning, dan merah.
- Export CSV, XLSX, dan halaman cetak. Filter ikut terbawa.
- Kelola pengguna (SUPER_ADMIN): peran, wilayah, aktif/nonaktif, ganti password.
- Log aktivitas: tambah, ubah, hapus, login.
- Sesi langsung mati bila akun dinonaktifkan, dihapus, atau password diganti.

Data lama dari Apps Script tetap ada di folder `legacy-appsscript/` sebagai arsip
dan sumber import 413 data awal.

## Menjalankan di komputer

Butuh Node.js 18 atau lebih baru.

```bash
npm install
cp .env.example .env        # Windows: copy .env.example .env
# isi SESSION_SECRET, ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD di .env
npm run seed:admin          # buat akun SUPER_ADMIN pertama
npm run import:awal         # isi 413 data awal
npm run dev                 # http://localhost:8080
```

Masuk dengan `ADMIN_EMAIL` dan `ADMIN_PASSWORD` dari `.env`.

Perintah lain:

```bash
npm start                         # jalankan server
npm run import:awal -- --replace  # ganti semua data generus dengan data awal
```

Bila port 8080 dipakai program lain, ubah `PORT` di `.env`.

## Foto dari Google Drive

**Satu orang:** buka data generus, klik Ubah, lalu isi kolom "Atau link foto Google Drive"
 dengan link berbagi (`https://drive.google.com/file/d/.../view`). Foto unggahan tetap dipakai lebih dulu.

**Banyak sekaligus:** buka halaman Data Generus sebagai SUPER_ADMIN, buka panel
"Ambil foto dari folder Google Drive", tempel link folder, lalu klik Sinkronkan foto.
Cara lain lewat terminal:

```bash
npm run sync:foto -- "https://drive.google.com/drive/folders/XXXX" --dry   # uji saja
npm run sync:foto -- "https://drive.google.com/drive/folders/XXXX"         # simpan
```

Syarat:

- Folder dibagikan "Siapa saja yang memiliki link".
- Nama file memakai nama generus, contoh `Salinan 123 - Budi Santoso.jpg`.
  Bagian setelah tanda ` - ` yang dicocokkan. Huruf besar/kecil dan spasi diabaikan.
- Foto yang sudah diunggah ke server tidak ditimpa.
- Foto Drive diambil lewat server (`/foto-drive/...`) supaya tidak diblokir browser,
  lalu disimpan di `data/uploads/drive-cache/`.
- Nama yang tidak cocok tidak diubah. Perbaiki nama file di Drive, lalu sinkronkan lagi.

## Pasang di HP

Buka alamat aplikasi di Chrome atau Safari, lalu pilih **Tambahkan ke layar utama**
(Chrome: menu tiga titik; Safari: tombol Bagikan). Ikon Respati muncul seperti aplikasi.
Aplikasi tetap butuh internet untuk data presensi. Berkas pendukung: `public/manifest.webmanifest`,
`public/sw.js`, dan ikon di `public/icons/`. Service worker hanya menyimpan berkas tampilan,
bukan data presensi.

## Presensi QR

1. Admin Respati (SUPER_ADMIN) membuka menu **Presensi Acara**, lalu membuat acara (nama, tanggal, jam mulai opsional, lokasi).
   Admin desa dan admin kelompok tidak bisa membuat acara atau memindai QR. Mereka hanya melihat rekap wilayahnya.
2. Halaman acara menampilkan QR besar. QR berganti otomatis tiap 30 detik.
3. Generus masuk dengan ID (contoh `GNR-0001`) dan password tanggal lahir (`DDMMYYYY`).
   Bila tanggal lahir kosong, password awal `respati123`.
4. Generus membuka **Pindai QR Acara** dari menu atau Presensi Saya, lalu memindai QR di layar Admin Respati.
   Kehadiran langsung tercatat. Bisa juga lewat kamera HP sampai halaman **Saya hadir**.
5. Admin Respati juga bisa memindai QR pribadi generus dari halaman acara. Buka **Pindai QR generus**.
6. Rekap acara bisa dilihat, diunduh sebagai CSV, atau dicetak. Admin desa/kelompok hanya melihat generus di desa/kelompoknya.

**Jam mulai acara lama.** Admin Respati dapat mengisi atau mengubah jam mulai di halaman detail acara
(form **Jam mulai acara**). Kosongkan jam lalu simpan untuk menghapusnya.

**Pengingat acara.** Halaman **Presensi Saya** menampilkan pengingat untuk acara yang masih dibuka
pada H-3, H-1, dan hari-H bila generus belum hadir dan izinnya belum disahkan. Bila jam mulai diisi,
terdapat teks "menit lagi" dalam 60 menit terakhir sebelum acara dan 2 jam setelahnya. Pada 15 menit
terakhir sebelum acara tampil hitung mundur berjalan (menit:detik) yang diperbarui tiap detik.

**Push notifikasi HP.** Generus dapat menekan **Aktifkan notifikasi** di Presensi Saya. Setelah izin
diberikan, server mengirim notifikasi H-3, H-1, 1 jam sebelum, dan 15 menit sebelum acara. Notifikasi
tidak dikirim bila generus sudah hadir atau izinnya sudah disahkan. Fitur ini perlu VAPID key di server
(`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) dan browser yang mendukung push.

**Izin tidak hadir.** Generus yang tidak bisa hadir membuka **Presensi Saya**, lalu mengisi alasan izin
pada acara yang masih dibuka. Izin berstatus *Menunggu*. Admin Respati mengesahkannya di halaman acara
(tombol **Sahkan** atau **Tolak**). Izin yang disahkan masuk hitungan **Izin sah** dan ikut tampil di
halaman cetak serta CSV. Admin desa/kelompok hanya melihat daftar izin wilayahnya.

Waktu ditampilkan dalam zona **Asia/Jakarta** (WIB), termasuk waktu cetak rekap.

SUPER_ADMIN membuat akun generus di **Kelola Pengguna** > **Buat akun yang belum ada**.
Setiap generus hanya bisa melihat data dan presensinya sendiri.

Setiap akun bisa mengganti password sendiri lewat menu akun (kanan bawah) > **Ganti password**,
atau tombol **Ganti password** di halaman Presensi Saya. Password lama harus benar.
Sesudah ganti, sesi di browser itu tetap masuk.

## Kembali ke halaman yang sama

Setiap halaman menjaga keadaan tampilannya:

- Tab, kata cari, dan nomor halaman ada di alamat. Refresh memuat tampilan yang sama.
  `/pengguna` tanpa parameter selalu membuka tab Staf.
- Tombol **Ubah**, **Batal**, **Simpan**, **Aktifkan**, dan **Hapus** membawa alamat
  kembali (`kembali=...`), jadi pengguna tidak kehilangan tab atau filter.
- Daftar generus: tombol **Lihat** membawa alamat kembali, sehingga **Kembali**
  dari halaman detail tetap memakai filter yang sama.
- Generus tidak boleh membuka daftar generus. **Kembali** dari kartu profil atau
  halaman detailnya menuju **Presensi Saya**.
- Alamat kembali hanya diterima bila dimulai dengan `/` dan bukan `//`.

## Ganti password sendiri

Halaman `/akun/password` terbuka untuk semua peran yang sudah masuk.
Isi password lama, password baru (minimal 6 karakter), lalu ulangi password baru.

Sistem menyimpan tanda `password_bawaan` di tabel `pengguna`:
1 = masih password awal, 0 = sudah diganti, kosong = belum diperiksa.
Pemeriksaan mencocokkan password dengan tanggal lahir (DDMMYYYY) atau `respati123`,
lalu hasilnya disimpan supaya tidak dihitung ulang.
Tanda muncul di tab **Akun generus** dan sebagai peringatan di halaman **Presensi Saya**.
Tanda hilang setelah password diganti lewat `/akun/password` atau oleh admin.

**Kelola Pengguna** juga menampilkan jumlah akun generus yang masih memakai password awal.
Penanda akun lama diisi otomatis di latar belakang sesudah server hidup, jadi angka
mula-mula kecil lalu naik sampai lengkap (sekitar 10 detik untuk 413 akun).

## Struktur

```
src/
  server.js            titik masuk Express
  config.js            konfigurasi dan daftar desa/kelompok
  db.js                koneksi SQLite + skema
  routes/              halaman: auth, dashboard, generus, pengguna, export
  services/            logika data: auth, generus, dashboard, export, log
  middleware/auth.js   cek sesi dan peran
  utils/helpers.js     fungsi bantu
views/                 template EJS
public/app.css         gaya tampilan
scripts/               seed admin dan import data awal
legacy-appsscript/     kode Apps Script lama (arsip)
Dockerfile, fly.toml   untuk deploy ke Fly.io
```

Database lokal: `data/data.db`. Foto: `data/uploads/`. Keduanya tidak masuk Git.

## Deploy ke Fly.io

Prasyarat: akun Fly.io dan `flyctl` sudah terpasang (`fly version`).

1. Masuk: `fly auth login`
2. Buat aplikasi (nama harus unik; samakan dengan `app` di `fly.toml`):
   ```bash
   fly apps create db-generus-purwokerto
   ```
3. Buat volume untuk database dan foto:
   ```bash
   fly volumes create data --region sin --size 1
   ```
4. Isi rahasia:
   ```bash
   fly secrets set SESSION_SECRET="$(openssl rand -hex 32)"
   fly secrets set ADMIN_EMAIL="email-anda@gmail.com" ADMIN_NAME="Admin Respati" ADMIN_PASSWORD="password-awal-yang-kuat"
   ```
5. Deploy:
   ```bash
   fly deploy
   ```
6. Isi akun admin dan 413 data awal (sekali saja, di server Fly):
   ```bash
   fly ssh console -C "npm run seed:admin"
   fly ssh console -C "npm run import:awal"
   ```
7. Buka `https://db-generus-purwokerto.fly.dev`.

Catatan:

- Volume `data` dipasang di `/data`. Database dan foto tetap ada saat deploy ulang.
- Jangan pakai lebih dari satu mesin: SQLite hanya untuk satu proses.
- `min_machines_running = 0` membuat mesin tidur saat tidak dipakai. Permintaan
  pertama setelah tidur lebih lambat beberapa detik.
- Setelah ganti password lewat menu Pengguna, sesi pengguna itu langsung berakhir.
- Ganti `ADMIN_PASSWORD` di `.env`/secrets lalu jalankan `seed:admin` lagi bila
  password admin perlu direset darurat.

## Push ke GitHub

```bash
git init
git add .
git commit -m "Aplikasi database generus Node.js + SQLite"
git branch -M main
git remote add origin https://github.com/USERNAME/NAMA-REPO.git
git push -u origin main
```

File `.env`, `data/*.db`, dan foto tidak ikut terkirim. Itu memang disengaja.

## Keamanan

- Password disimpan sebagai hash bcrypt.
- Cookie sesi ditandatangani `SESSION_SECRET`, berlaku 6 jam, HttpOnly.
- Semua peran dicek di server, bukan hanya di tampilan.
- Input ditampilkan dengan escape EJS. Teks sel CSV yang mirip rumus diberi awalan `'`.
- Login dibatasi 5 percobaan salah per 15 menit untuk satu email.
- Hapus permanen hanya untuk SUPER_ADMIN dan tidak bisa dibatalkan.
# respati-database
