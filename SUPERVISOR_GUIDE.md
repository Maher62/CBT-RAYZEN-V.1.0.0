# PANDUAN PENGAWAS UJIAN (SUPERVISOR / PROCTOR MANUAL)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. PERAN PENGAWAS LABORATORIUM
Pengawas Ruang Laboratorium bertindak sebagai garda terdepan penegak ketertiban, kejujuran, dan kelancaran teknis pelaksanaan asesmen berbasis komputer (**CBT RAYZEN**) bagi peserta didik.

---

## 2. PROSEDUR STANDAR SEBELUM UJIAN DIMULAI (H-30 MENIT)
1. Nyalakan laptop/PC pengawas di meja proktor lab.
2. Buka browser dan login menggunakan akun pengawas (misal `pengawas1`).
3. Masuk ke menu **Monitoring Lab** (`/proctor-monitor`).
4. Pilih paket ujian yang sedang berlangsung pada dropdown.
5. Perhatikan **Token Ujian 6 Karakter** yang tertera di bagian atas panel (misal `TKASM1`).
6. Tuliskan token ujian di papan tulis lab komputer saat waktu ujian tepat dimulai.
7. Jika token perlu diperbarui karena kekhawatiran bocor ke luar lab, klik tombol **Rilis Token Baru**.

---

## 3. PEMANTAUAN WAKTU NYATA (REAL-TIME MONITORING)
Tabel pemantauan menyajikan data live per siswa:

| Kolom | Indikator yang Dipantau |
|---|---|
| **Nama Peserta / NIS** | Identitas siswa beserta alamat IP komputer lab yang digunakan. |
| **Kelas** | Ruang kelas siswa (XII-TKJ-1, XII-RPL-1, dll). |
| **Kemajuan Jawaban** | Progres pengerjaan (misal: `18/20`) disertai penanda jumlah soal ragu-ragu. |
| **Sisa Waktu** | Hitung mundur sisa waktu server peserta secara akurat. |
| **Integritas / Anti-Cheat** | Badge peringatan aktivitas: Bersih (0), Amber (1-2), Merah Berkedip (3+). |
| **Status Sesi** | `IN_PROGRESS` (aktif), `SUBMITTED` (selesai), atau `TERKUNCI`. |

---

## 4. PENANGANAN PERINGATAN INTEGRITAS & ANTI-CHEAT

### Jenis Pelanggaran yang Terekam Otomatis:
1. `TAB_SWITCH`: Siswa berpindah ke tab lain atau membuka jendela lain.
2. `WINDOW_BLUR`: Fokus jendela browser hilang (klik di luar area browser).
3. `FULLSCREEN_EXIT`: Siswa keluar dari mode layar penuh ujian.
4. `MULTIPLE_SESSION`: Percobaan login akun yang sama di komputer kedua.

### Tindakan Pengawas Terhadap Sesi Terkunci:
- Ketika pelanggaran siswa mencapai **3 kali**, server otomatis mengunci sesi siswa (`is_locked = 1`).
- Pada layar siswa akan muncul pesan: *"Sesi Ujian Anda Terkunci. Hubungi Pengawas Ruang"*.
- **Langkah Verifikasi Pengawas:**
  1. Datangi meja komputer siswa yang bersangkutan.
  2. Buka tombol **Lihat Riwayat Pelanggaran** (ikon mata) di baris siswa pada tabel monitoring.
  3. Periksa catatan waktu dan jenis pelanggaran yang terjadi.
  4. Lakukan teguran lisan dan pastikan tidak ada aplikasi terlarang (chat, catatan, WhatsApp Web, peramban lain).
  5. Jika siswa telah diverifikasi dapat melanjutkan, klik tombol hijau **Buka Kunci (Unlock)**.
  6. Sesi siswa akan terbuka kembali seketika tanpa kehilangan jawaban yang telah dikerjakan.

---

## 5. PENANGANAN KENDALA TEKNIS (EMERGENCY CONTROLS)

### A. Komputer Siswa Mati / Restart / Jaringan Terputus:
- Siswa dapat berpindah ke komputer cadangan atau menyalakan kembali komputernya.
- Siswa cukup login kembali dengan username dan password yang sama.
- Sistem akan mendeteksi sesi lama dan melanjutkan ujian dengan sisa waktu server yang sebenarnya. Seluruh jawaban yang tersimpan tidak akan hilang.

### B. Siswa Membutuhkan Tambahan Waktu (Kompensasi Kendala Hardware):
- Jika siswa kehilangan waktu pengerjaan 10 menit akibat komputer macet:
- Klik tombol **+5m** atau **+10m** pada baris siswa di tabel monitoring.
- Server akan secara instan memperpanjang `deadline_at` siswa dan menambah hitung mundur timer.

### C. Siswa Sakit atau Selesai Lebih Awal tapi Lupa Mengirim:
- Klik tombol merah **Paksa Selesai (Force Submit)**.
- Konfirmasi tindakan. Sistem akan mengunci sesi siswa, menandai seluruh jawaban yang ada, dan langsung memproses penilaian.

---

## 6. PROSEDUR PENUTUPAN UJIAN
1. Pastikan seluruh siswa di tabel monitoring telah berstatus **Selesai Dikirim (`SUBMITTED`)**.
2. Klik tombol **Daftar Hadir** di sudut kanan atas menu rekapitulasi.
3. Cetak formulir **Daftar Hadir & Berita Acara Ujian**.
4. Mintakan tanda tangan peserta ujian dan tanda tangan pengawas ruang.
5. Serahkan berkas berita acara cetak kepada Panitia TKA Sekolah.
