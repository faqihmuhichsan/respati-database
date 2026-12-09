# Checklist Uji Manual

Centang setiap baris setelah hasilnya sesuai. Tulis nama penguji dan tanggal di bawah.

Penguji: ____________  Tanggal: ____________  URL web app: ____________

## 1. Persiapan

- [ ] `setupDatabase()` dijalankan. Sheet `generus`, `pengguna`, `referensi`, `log` ada.
- [ ] Kolom `KodeAkses` ada di sheet `pengguna`.
- [ ] Kode akses awal SUPER_ADMIN disalin dari **Execution log**.
- [ ] `importDataAwal()` dijalankan. Sheet `generus` berisi 413 baris.
- [ ] Script Property `SPREADSHEET_ID` terisi.
- [ ] Script Property `FOTO_FOLDER_ID` terisi.
- [ ] Deploy: Execute as **Me**, Who has access **Anyone with a Google account**.
- [ ] Web app terbuka tanpa error.

## 2. Masuk, kode akses, dan peran

- [ ] Tanpa token, layar **Masuk** tampil. Data tidak terlihat.
- [ ] Email + kode benar membuka aplikasi.
- [ ] Email benar + kode salah ditolak dengan pesan "Email atau kode akses salah".
- [ ] Email tidak terdaftar memakai pesan yang sama.
- [ ] Kode bisa diketik dengan huruf kecil dan tanpa tanda hubung.
- [ ] Lima kali salah kode mengunci email itu selama 15 menit.
- [ ] Tombol keluar menghapus sesi dan menampilkan layar **Masuk** lagi.
- [ ] Sesi habis saat aplikasi dipakai mengembalikan ke layar **Masuk** tanpa muat ulang.
- [ ] Percobaan masuk yang salah tercatat di sheet `log` dengan aksi `LOGIN_GAGAL`.
- [ ] Kode baru mematikan sesi lama dan kode lama.
- [ ] Kolom `SesiVersi` di sheet `pengguna` berisi 32 huruf untuk setiap baris.
- [ ] Nonaktifkan pengguna langsung mematikan sesinya, lalu aktifkan lagi: sesi lama tetap mati.
- [ ] Setelah kode direset, perangkat lain yang masih terbuka kembali ke layar Masuk pada klik berikutnya.
- [ ] Sheet `log` mencatat email pengguna, bukan `sistem`.
- [ ] SUPER_ADMIN melihat semua data dan tombol Tambah.
- [ ] ADMIN_DESA hanya melihat data desanya. Jumlah baris cocok dengan sheet.
- [ ] ADMIN_KELOMPOK hanya melihat data kelompoknya.
- [ ] VIEWER melihat data, tetapi tombol Tambah/Ubah/Nonaktifkan tidak ada.
- [ ] ADMIN_KELOMPOK dan VIEWER tidak melihat email, No HP, dan tanggal lahir di detail dan form.
- [ ] ADMIN_KELOMPOK mengubah data: email, No HP, tanggal lahir, dan foto lama tetap ada di sheet.
- [ ] ADMIN_KELOMPOK tidak bisa memindah data ke kelompok lain.
- [ ] ADMIN_DESA tidak bisa memindah data ke desa lain.

## 3. Dashboard

- [ ] Kartu Total, Aktif, Laki-laki, Perempuan, Ulang Tahun, Duplikat tampil.
- [ ] Angka Total sama dengan jumlah baris yang boleh dilihat.
- [ ] Grafik kelas, desa, kelompok, usia, dan status tampil.
- [ ] Jumlah tiap grafik sama dengan total.
- [ ] Daftar ulang tahun bulan ini masuk akal.
- [ ] Dashboard ADMIN_DESA hanya menghitung desanya.

## 4. Daftar dan pencarian

- [ ] Daftar memuat 20 baris pertama.
- [ ] Cari nama dengan huruf kecil menemukan data.
- [ ] Cari email hanya berhasil untuk SUPER_ADMIN dan ADMIN_DESA.
- [ ] Filter desa, kelompok, kelas, status, jenis kelamin, dan status data bekerja.
- [ ] Dua filter sekaligus bekerja bersama.
- [ ] Reset mengosongkan semua filter.
- [ ] Klik judul kolom mengurutkan naik, klik lagi menurun.
- [ ] Tombol halaman berikutnya dan sebelumnya bekerja.
- [ ] Ganti ukuran halaman menjadi 50 dan 100 bekerja.
- [ ] Ketik cepat di kotak cari: hasil akhir cocok dengan kata terakhir, tidak tertukar.
- [ ] Klik halaman berikutnya dua kali cepat: nomor halaman dan isi tetap cocok.
- [ ] Filter tanpa hasil menampilkan "Tidak ada data yang cocok".

## 5. Detail

- [ ] Klik Lihat membuka detail dengan foto dan data lengkap.
- [ ] Usia dihitung dari tanggal lahir.
- [ ] Riwayat perubahan tampil, terbaru di atas.
- [ ] Foto yang gagal dimuat diganti inisial nama.
- [ ] Tombol Ubah membuka form tanpa dua lapisan modal.

## 6. Tambah dan ubah

- [ ] Tambah tanpa nama ditolak dengan pesan.
- [ ] Tambah tanpa tanggal lahir ditolak.
- [ ] Email salah format ditolak.
- [ ] Kelas di luar daftar referensi ditolak.
- [ ] Kelompok yang tidak cocok dengan desa ditolak.
- [ ] Tambah data baru berhasil dan mendapat ID baru.
- [ ] Nama dobel dengan tanggal lahir sama memberi peringatan, data tetap tersimpan.
- [ ] Ubah data menyimpan perubahan dan menambah baris di sheet `log`.
- [ ] Batal menutup form tanpa menyimpan.

## 7. Foto

- [ ] Unggah JPG di bawah 2 MB berhasil dan foto tampil.
- [ ] File lebih dari 2 MB ditolak dengan pesan.
- [ ] File bukan gambar ditolak.
- [ ] Foto baru menggantikan foto lama.
- [ ] Ubah data tanpa memilih foto: foto lama tetap ada.

## 8. Nonaktifkan

- [ ] Nonaktifkan meminta konfirmasi.
- [ ] Setelah nonaktif, data hilang dari filter "Aktif" tetapi masih ada di "Semua".
- [ ] Aktifkan kembali mengembalikan data.
- [ ] Setiap aksi tercatat di sheet `log`.

## 9. Export dan cetak

- [ ] Tombol CSV mengunduh berkas dan isinya sesuai filter.
- [ ] CSV dibuka di Excel tanpa huruf rusak.
- [ ] Tombol XLSX mengunduh berkas dan bisa dibuka.
- [ ] Jumlah baris export sama dengan total hasil filter, bukan hanya satu halaman.
- [ ] Export oleh VIEWER tidak memuat email, tanggal lahir, dan No HP.
- [ ] Cetak menampilkan judul, keterangan filter, dan tabel.
- [ ] Cetak tidak menampilkan menu, tombol, atau modal.
- [ ] Cetak tanpa hasil menampilkan pesan "Tidak ada data untuk dicetak".

## 10. Tampilan HP

- [ ] Tabel berubah menjadi kartu.
- [ ] Navigasi bawah muncul dan berpindah halaman.
- [ ] Form bisa diisi dan disimpan.
- [ ] Tombol besar dan mudah ditekan.
- [ ] Tidak ada halaman yang melebar ke samping.

## 11. Data kosong dan dobel

- [ ] Filter yang tidak menghasilkan data tidak membuat halaman error.
- [ ] Data bertanda "Kemungkinan duplikat" terlihat di detail.
- [ ] 7 tanggal lahir tidak wajar masih ada dan bisa diperbaiki lewat form.

## 12. Log

- [ ] Sheet `log` bertambah setelah tambah, ubah, nonaktifkan, dan unggah foto.
- [ ] Kolom Waktu, Email, Aksi, ID, dan Detail terisi.

## 13. Kelola pengguna (SUPER_ADMIN)

- [ ] Menu **Kelola Pengguna** hanya terlihat oleh SUPER_ADMIN.
- [ ] ADMIN_DESA, ADMIN_KELOMPOK, dan VIEWER tidak melihat menu itu.
- [ ] Tambah pengguna baru dengan email Gmail lain. Email itu bisa masuk setelah login.
- [ ] Email yang belum terdaftar tetap ditolak di layar "Akses ditolak".
- [ ] Admin Desa tanpa desa ditolak dengan pesan yang jelas.
- [ ] Admin Kelompok tanpa kelompok ditolak.
- [ ] Mengubah peran langsung mengubah menu dan hak data setelah halaman dimuat ulang.
- [ ] Nonaktifkan pengguna: email itu tidak bisa masuk lagi, tetapi barisnya masih ada.
- [ ] SUPER_ADMIN tidak bisa menonaktifkan, menurunkan peran, atau menghapus akun sendiri.
- [ ] Hapus pengguna meminta konfirmasi dan barisnya hilang dari sheet `pengguna`.
- [ ] Setiap tambah, ubah, dan hapus pengguna tercatat di sheet `log`.

## 14. Batas dan performa

- [ ] Daftar 413 baris terbuka di bawah 5 detik.
- [ ] Export 413 baris selesai di bawah 30 detik.
- [ ] Tidak ada pesan error di console browser (F12).
