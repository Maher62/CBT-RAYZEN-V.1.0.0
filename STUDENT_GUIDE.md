# PANDUAN PESERTA DIDIK (STUDENT EXAM GUIDE)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. SELAMAT DATANG PESERTA DIDIK!
Aplikasi **CBT RAYZEN** dirancang untuk memberikan pengalaman ujian berbasis komputer yang modern, cepat, adil, dan transparan bagi seluruh peserta didik pada semua jenjang pendidikan.

---

## 2. LANGKAH-LANGKAH MASUK KE RUANG UJIAN

1. **Nyalakan Komputer Lab**: Pastikan kabel LAN dan koneksi internet lab terpasang dengan baik.
2. **Buka Browser**: Gunakan Google Chrome atau Microsoft Edge.
3. **Akses Alamat Server**: Ketikkan alamat yang diarahkan oleh pengawas (misal: `http://<IP_SERVER_LAN>:3000`).
4. **Login**:
   - Masukkan **Username** (NIS atau nama pengguna yang tertera pada kartu peserta resmi sekolah).
   - Masukkan **Kata Sandi** yang diberikan oleh panitia/proktor sekolah (segera ganti kata sandi Anda pada login pertama demi keamanan akun).
5. **Konfirmasi Lembar Asesmen**:
   - Pilih paket ujian yang Anda ikuti pada daftar dropdown.
   - Masukkan **Token Ujian 6 Karakter** yang dituliskan oleh pengawas di papan tulis lab (contoh: `TKASM1`).
   - Klik tombol **Mulai Mengerjakan Ujian**.

---

## 3. TATA CARA MENGERJAKAN 5 TIPE SOAL

### A. Pilihan Ganda Biasa (PG)
- Klik pada salah satu bulatan opsi (A, B, C, D, atau E).
- Pilihan yang terpilih akan berubah warna menjadi biru dengan lingkaran centang.

### B. Pilihan Ganda Kompleks (PGK)
- Soal ini memiliki kotak centang (*checkbox*).
- Anda dapat memilih **lebih dari satu jawaban** yang menurut Anda benar.
- Baca petunjuk soal dengan cermat. Nilai Anda akan dihitung secara proporsional.

### C. Menjodohkan (Matching Pairs)
- Pada bagian kiri tertera pernyataan premis, dan di bagian kanan terdapat dropdown pilihan.
- Klik dropdown dan pilih pasangan yang tepat untuk masing-masing premis.

### D. Isian Singkat
- Ketikkan jawaban ringkas Anda pada kolom teks yang disediakan.
- Jangan menambahkan tanda baca atau spasi yang tidak perlu.

### E. Uraian / Esai
- Ketikkan uraian pemikiran, analisis teknis, atau rancangan langkah kejuruan Anda pada kotak teks besar yang tersedia.
- Jawaban esai Anda akan dinilai langsung oleh Bapak/Ibu Guru pengampu mata pelajaran.

---

## 4. NAVIGASI NOMOR SOAL & STATUS JAWABAN

- **Palet Navigasi (Sisi Kanan)**:
  - Kotak **Biru**: Soal sudah dijawab.
  - Kotak **Kuning (Oranye)**: Soal ditandai "Ragu-ragu".
  - Kotak **Abu-abu**: Soal belum dijawab.
- **Tombol Ragu-ragu**: Jika Anda belum yakin dengan jawaban yang dipilih, klik tombol **Ragu-ragu** di kanan atas soal. Jawaban Anda tetap tersimpan, namun nomor soal akan ditandai oranye agar mudah ditemukan kembali.
- **Tombol Sebelumnya & Berikutnya**: Gunakan untuk berpindah soal secara berurutan. Anda juga dapat langsung mengklik nomor soal pada palet.

---

## 5. INDIKATOR SINKRONISASI JAWABAN (LAN RESILIENCE)
Perhatikan indikator kecil di bilah atas ujian:
- **Hijau ("Tersimpan di Server")**: Jawaban Anda telah tersimpan secara aman di database server sekolah.
- **Biru Berkedip ("Menyimpan...")**: Sedang mengirim jawaban ke server.
- **Amber ("Buffer Lokal")**: Terjadi gangguan kabel/switch LAN sesaat. **Jangan panik!** Jawaban Anda aman tersimpan di memori lokal komputer Anda dan akan otomatis terkirim ke server begitu jaringan lab pulih.

---

## 6. TATA TERTIB INTEGRITAS & PENCEGAHAN KECURANGAN (ANTI-CHEAT)
Sistem dilengkapi sensor pendeteksi aktivitas layar otomatis:
1. **Dilarang Berpindah Tab**: Membuka tab baru atau peramban lain akan memicu peringatan `TAB_SWITCH`.
2. **Dilarang Membuka Aplikasi Lain**: Mengklik di luar jendela ujian akan memicu peringatan `WINDOW_BLUR`.
3. **Gunakan Mode Layar Penuh (Fullscreen)**: Keluar dari mode layar penuh akan memicu peringatan `FULLSCREEN_EXIT`.
4. **Batas Peringatan (Maksimal 3 Kali)**:
   - Pelanggaran ke-1: Muncul kotak dialog peringatan.
   - Pelanggaran ke-2: Peringatan keras terakhir.
   - Pelanggaran ke-3: **Ujian Anda akan otomatis TERKUNCI**. Anda tidak dapat melanjutkan ujian sebelum diverifikasi langsung oleh Pengawas Ruang.

---

## 7. MENYELESAIKAN & MENGIRIM UJIAN
1. Sebelum menyelesaikan, periksa kembali palet nomor soal. Pastikan tidak ada soal yang berwarna abu-abu (belum dijawab) atau kuning (masih ragu-ragu).
2. Klik tombol hijau **Kirim Jawaban** di sudut kanan atas.
3. Kotak konfirmasi akan menampilkan ringkasan jumlah soal yang telah dijawab.
4. Klik **Ya, Selesaikan Ujian**.
5. Sistem akan menampilkan konfirmasi penyerahan berhasil. Silakan tinggalkan ruang lab dengan tertib sesuai instruksi pengawas.

---

## 8. PORTAL E-LEARNING SAYA (v9.2.0)

Selain mengikuti ujian CBT pada menu **Ruang Ujian Siswa**, peserta didik memiliki kelompok menu **E-LEARNING SAYA** untuk pembelajaran harian:
1. **Dashboard Belajar**: Ringkasan jadwal pelajaran hari ini, jumlah materi tersedia, tugas yang perlu dikumpulkan, nilai yang sudah dirilis, dan persentase kehadiran bulan berjalan.
2. **Jadwal Pelajaran**: Daftar jadwal mata pelajaran resmi kelas Anda dari Senin hingga Sabtu.
3. **Materi Pembelajaran**: Baca modul ajar dari guru, buka tautan video, unduh lampiran berkas secara aman, dan tandai materi sudah dipelajari.
4. **Tugas Saya**: Lihat instruksi & tenggat tugas, kumpulkan jawaban teks dan/atau unggah berkas lampiran, serta lihat skor & umpan balik guru setelah nilai dirilis.
5. **Jadwal Materi & Tugas**: Daftar kronologis seluruh jadwal materi dan tenggat tugas kelas Anda.
6. **Nilai Saya**: Lihat nilai harian, tugas, dan ujian CBT yang telah resmi dirilis oleh guru.
7. **Kehadiran Saya**: Pantau riwayat kehadiran bulanan (`Hadir`, `Izin`, `Sakit`, `Alpha`).
8. **Catatan Pembelajaran**: Baca umpan balik atau catatan perkembangan yang dibagikan guru khusus untuk Anda.
9. **Profil Saya**: Lihat informasi identitas siswa, kelas, serta akses cepat ubah kata sandi mandiri.

