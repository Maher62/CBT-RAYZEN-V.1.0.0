# PANDUAN PENGGUNA (USER GUIDE)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. PENDAHULUAN
**CBT RAYZEN** adalah platform asesmen berbasis komputer (*Computer Based Test* - CBT) dan E-Learning terpadu yang dirancang untuk semua jenjang pendidikan (**SD/MI, SMP/MTs, SMA/MA, SMK, dan Lainnya**). Aplikasi ini melayani lima peran pengguna utama:
1. **Administrator**
2. **Operator CBT**
3. **Guru Pengampu Mata Pelajaran**
4. **Pengawas Ujian Laboratorium**
5. **Peserta Didik (Siswa)**

---

## 2. AKSES APLIKASI & NAVIGASI DASAR

### A. Membuka Aplikasi
1. Buka peramban web modern (*Google Chrome*, *Microsoft Edge*, atau *Mozilla Firefox*).
2. Masukkan alamat server CBT sekolah:
   - Jaringan Lokal (LAN Lab): `http://<IP_SERVER_LAN>:3000` (sesuaikan dengan IP server lab sekolah Anda).
   - Akses Internet (Cloudflare Zero Trust): `https://cbt.example.test` (ganti dengan domain resmi sekolah Anda).
3. Anda akan disambut halaman login dengan visual animasi jaringan digital (*Digital Connection Canvas*).

### B. Masuk ke Akun (Login)
1. Masukkan **Username** dan **Password** yang telah dibagikan oleh panitia/operator sekolah.
2. Klik tombol **Masuk ke Portal**.
3. Sistem akan secara otomatis mengarahkan Anda ke dasbor yang sesuai dengan hak akses peran (*Role-Based Access Control*).

### C. Navigasi Panel & Tata Letak
- **Sidebar Kiri**: Berisi menu-menu utama sesuai peran Anda. Di perangkat seluler atau tablet pengawas, sidebar dapat dibuka/tutup menggunakan tombol hamburger di pojok kiri atas.
- **Top Header**: Menampilkan nama instansi sekolah Anda, pengalih tema (**LIGHT / DIM / DARK**), status koneksi server, nama pengguna aktif, dan tombol profil/logout.
- **Area Kerja Utama**: Berisi halaman modul, tabel data, filter pencarian, dan tombol tindakan.

---

## 3. PANDUAN RINGKAS BERDASARKAN PERAN

### A. Administrator
- Mengelola data identitas sekolah, logo instansi, kepala sekolah, NPSN, tahun ajaran, dan zona waktu di menu **Pengaturan Sekolah**.
- Mengelola akun staf di menu **Pengguna Sistem** serta akun pendidik di **Data Guru & Pengawas**.
- Memantau log keamanan dan aktivitas operasional di menu **Audit Trail**.
- Melakukan ekspor cadangan database terenkripsi, unduh berkas, dan restore di menu **Backup & Restore**.
- Memantau metrik counter data aktif sistem (*Live System Stats*) dan membersihkan data dengan proteksi auto-backup serta shortcut salin teks cepat di menu **Reset Data / Persiapan Ujian Baru**.

### B. Operator TKA
- Mengelola master **Jurusan** (TKJ, RPL, DKV) dan **Kelas** (XII TKJ 1, XII RPL 1, dll) dengan proteksi relasi integritas siswa.
- Mengelola data **Peserta Didik** (Siswa) lengkap dengan NISN unik, profil, paginasi, pencarian, dan impor/ekspor Excel.
- Mencetak **Kartu Peserta Ujian** satuan maupun massal format A4 lengkap dengan foto, kop sekolah, dan QR identitas non-kredensial.
- Menyusun **Jadwal Ujian**, mengedit dan menghapus jadwal dengan proteksi sesi aktif, mendeteksi bentrok jadwal otomatis, memverifikasi usulan draf jadwal guru (Approve / Reject), dan merilis token ujian.

### C. Guru Pengampu
- Membuat dan mengelola **Bank Soal** dengan bobot KKM dan persentase penilaian 5 tipe soal.
- Mengunduh template naskah resmi dan **mengimpor butir soal secara massal dari berkas Excel (.xlsx) dan Word (.docx)** dengan pratinjau validasi interaktif.
- Menyusun, mengedit, dan menghapus draf jadwal asesmen mandiri untuk kelas binaan di menu **Jadwal Ujian Mapel Saya** serta mengajukannya ke operator/admin.
- Menyusun 5 tipe butir soal asesmen:
  1. *Pilihan Ganda (PG)*: Memilih satu dari opsi A–E.
  2. *Pilihan Ganda Kompleks (PGK)*: Memilih satu atau beberapa jawaban benar dengan penskoran proporsional.
  3. *Menjodohkan (Matching)*: Memasangkan premis kiri dan target kanan.
  4. *Isian Singkat*: Mengetikkan jawaban teks ringkas.
  5. *Uraian / Esai*: Memberikan stimulus narasi/studi kasus kejuruan.
- Melakukan koreksi manual lembar jawaban esai siswa di menu **Koreksi Esai**.
- Menganalisis daya pembeda ($D$) dan tingkat kesukaran ($P$) butir soal di menu **Analisis Butir Soal**.

### D. Pengawas Ujian
- Memantau aktivitas peserta didik secara *real-time* di menu **Monitoring Lab**.
- Membagikan **Token Ujian 6 Karakter** yang ditampilkan pada header monitoring.
- Mengamati indikator integritas anti-cheat (jumlah peringatan tab switch/jendela blur).
- Menangani kendala teknis siswa dengan tombol aksi darurat:
  - **+5m / +10m**: Menambahkan durasi pengerjaan siswa.
  - **Buka Kunci (Unlock)**: Membuka sesi siswa yang otomatis terkunci karena peringatan anti-cheat.
  - **Paksa Selesai**: Mengakhiri dan langsung menilai ujian siswa yang berhalangan atau selesai lebih awal.
- Mencetak **Daftar Hadir & Berita Acara Ujian**.

### E. Peserta Didik (Siswa)
- Memilih paket ujian yang dijadwalkan dan memasukkan token 6 karakter dari pengawas.
- Membaca petunjuk pengerjaan dan memulai tes.
- Menggunakan palet navigasi nomor soal untuk berpindah butir soal dengan cepat.
- Menandai tombol **Ragu-ragu** berwarna kuning pada soal yang belum yakin.
- Mengamati indikator sinkronisasi jawaban:
  - *Hijau*: Jawaban tersimpan di server sekolah.
  - *Biru Berkedip*: Sedang mengirim jawaban.
  - *Amber*: Disimpan di buffer lokal komputer (mode tahan gangguan LAN).
- Mengonfirmasi penyerahan ujian saat seluruh soal telah selesai dikerjakan.

---

## 4. KELUAR DARI SISTEM (LOGOUT)
Setelah selesai menggunakan aplikasi, selalu klik tombol **Keluar (Logout)** di sudut kanan atas untuk menghancurkan token sesi aktif demi menjaga keamanan akun institusi Anda.
