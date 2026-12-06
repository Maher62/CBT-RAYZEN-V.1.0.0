# PANDUAN GURU PENGAMPU (TEACHER GUIDE)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. PENDAHULUAN UNTUK GURU
Sebagai Guru Pengampu Mata Pelajaran pada platform **CBT RAYZEN**, peran Anda adalah menyusun instrumen asesmen berkualitas, merakit butir soal berbasis kompetensi, mengelola pembelajaran E-Learning, melakukan evaluasi jawaban esai, dan meninjau mutu psikometri butir soal.

---

## 2. MANAJEMEN BANK SOAL
Akses menu **Bank Soal** (`/question-banks`) pada panel samping kiri.

### A. Membuat Paket Bank Soal Baru:
1. Klik tombol **Buat Bank Soal Baru**.
2. Masukkan parameter bank soal:
   - **Kode Bank Soal**: Misal `BS-TKJ-XII-01` atau `BS-RPL-XII-WEB`.
   - **Judul Asesmen**: Misal `Asesmen Keahlian Teknik Komputer Jaringan XII`.
   - **Mata Pelajaran**: Pilih mapel kejuruan terkait (Administrasi Infrastruktur Jaringan, Pemrograman Web, dll).
   - **Tingkat Kelas**: Pilih `XII`.
   - **Standar KKM**: Nilai Kriteria Ketuntasan Minimal (standar kejuruan: `75.0`).
   - **Jumlah Pilihan**: `5 Pilihan (A, B, C, D, E)`.
   - **Bobot Tipe Soal**: Tentukan persentase kontribusi nilai untuk 5 tipe soal (misal PG: 40%, PGK: 20%, Menjodohkan: 15%, Isian: 15%, Esai: 10%). Total bobot harus berjumlah 100%.

---

## 3. PANDUAN PENULISAN 5 TIPE SOAL ASESMEN

### Tipe 1: Pilihan Ganda Biasa (PG)
- **Karakteristik**: Peserta memilih tepat 1 jawaban benar dari pilihan A sampai E.
- **Kunci Jawaban**: Berupa 1 huruf kapital (`A`, `B`, `C`, `D`, atau `E`).
- **Skor**: Biner ($1.0$ jika benar, $0$ jika salah).

### Tipe 2: Pilihan Ganda Kompleks (PGK)
- **Karakteristik**: Peserta dapat mencentang lebih dari satu pilihan jawaban yang benar (format multi-checkbox).
- **Format Kunci Jawaban**: Array JSON string, contoh: `["A", "C", "E"]`.
- **Formulasi Penskoran Proporsional**:
  $$\text{Skor} = \max\left(0, \frac{\text{Jumlah Pilihan Benar Dipilih} - \text{Pilihan Salah Dipilih}}{\text{Total Kunci Jawaban Benar}}\right) \times \text{Poin}$$
  *Sistem secara adil memberikan nilai sebagian (partial credit) sekaligus mengurangi penalti bila siswa mencentang pilihan yang keliru.*

### Tipe 3: Menjodohkan (Matching Pairs)
- **Karakteristik**: Siswa memasangkan pernyataan premis di kolom kiri dengan target yang sesuai di kolom kanan.
- **Format Kunci Jawaban**: JSON dengan array `pairs`:
  ```json
  {
    "pairs": [
      { "premise": "Router", "target": "Perangkat Layer 3 Network" },
      { "premise": "Switch", "target": "Perangkat Layer 2 Data Link" },
      { "premise": "Hub", "target": "Perangkat Layer 1 Physical" }
    ]
  }
  ```
- **Formulasi Penskoran**:
  $$\text{Skor} = \left(\frac{\text{Jumlah Pasangan yang Benar}}{\text{Total Pasangan}}\right) \times \text{Poin}$$

### Tipe 4: Isian Singkat (Short Answer)
- **Karakteristik**: Siswa mengetikkan frasa atau istilah singkat.
- **Format Kunci Jawaban**: String langsung atau JSON dengan variasi jawaban yang diterima:
  ```json
  {
    "accepted": ["mikrotik", "router mikrotik", "routerboard"]
  }
  ```
- **Pencocokan Cerdas**: Sistem membersihkan spasi berlebih dan mengabaikan huruf besar/kecil (*case-insensitive*), sehingga siswa yang mengetik `MikroTik` atau `mikrotik` sama-sama dinilai benar.

### Tipe 5: Uraian / Esai
- **Karakteristik**: Menuntut siswa menguraikan analisis pemecahan masalah, rancangan konfigurasi jaringan, atau logika algoritma pemrograman.
- **Kunci Jawaban**: Rubrik penilaian guru dan pembahasan kunci.
- **Penilaian**: Memerlukan koreksi langsung oleh guru di menu **Koreksi Esai**.

---

## 4. KOREKSI LEMBAR JAWABAN ESAI
Akses menu **Koreksi Esai**:
1. Pilih jadwal ujian yang telah diselesaikan peserta.
2. Sistem akan menampilkan daftar jawaban esai siswa yang belum dinilai.
3. Baca stimulus soal dan teks jawaban siswa.
4. Masukkan skor perolehan siswa (rentang `0.0` sampai skor maksimum butir soal).
5. Klik **Simpan Nilai Esai**.
6. Nilai akhir komposit siswa akan otomatis dihitung ulang seketika (*auto-recalculated*).

---

## 5. ANALISIS PSIKOMETRI BUTIR SOAL (ITEM ANALYSIS)
Akses menu **Analisis Butir Soal** (`/reports/item-analysis`):

### A. Indeks Tingkat Kesukaran ($P$):
$$P = \frac{\text{Jumlah Siswa Menjawab Benar}}{\text{Total Siswa Peserta}}$$
- $P > 0.70$: **Mudah**
- $0.30 \le P \le 0.70$: **Sedang** (Ideal untuk asesmen standar)
- $P < 0.30$: **Sukar**

### B. Indeks Daya Pembeda ($D$):
Diperoleh dengan membandingkan proporsi keberhasilan 27% kelompok siswa skor atas ($P_A$) dengan 27% kelompok siswa skor bawah ($P_B$):
$$D = P_A - P_B$$
- $D \ge 0.40$: **Sangat Baik** (Dapat langsung dipertahankan di bank soal).
- $0.30 \le D < 0.40$: **Baik** (Dapat digunakan tanpa revisi).
- $0.20 \le D < 0.30$: **Cukup** (Perlu revisi minor pada distraktor opsi).
- $D < 0.20$: **Buruk** (Sebaiknya dibuang atau ditulis ulang karena tidak mampu membedakan siswa yang kompeten).

---

## 3. UNGGAH SOAL MASSAL VIA TEMPLATE EXCEL & WORD
Aplikasi menyediakan fasilitas impor naskah soal berbasis berkas Excel (`.xlsx`) dan Word (`.docx`) untuk memudahkan guru menyusun naskah ujian tanpa harus mengetik satu per satu.

### A. Mengunduh Template Resmi
1. Buka menu **Bank Soal TKA**.
2. Klik tombol dropdown **Unduh Template**:
   - **Download Template Excel (.xlsx)**: Berkas spreadsheet dengan kolom terstandar dan lembar `Petunjuk_Pengisian`.
   - **Download Template Word (.docx)**: Dokumen naskah resmi ber-kop sekolah dengan format penanda baku.

### B. Format Pengisian Template Excel (.xlsx):
- Buka sheet **`Format_Soal_TKA`**.
- Kolom wajib:
  - `NO`: Nomor urut soal.
  - `TIPE_SOAL`: Angka `1` (PG), `2` (PG Kompleks), `3` (Menjodohkan), `4` (Isian Singkat), `5` (Uraian/Esai).
  - `TINGKAT_KESUKARAN`: `1` (Mudah), `2` (Sedang), `3` (Sukar).
  - `BOBOT`: Bobot nilai butir soal (misal: `2.0` atau `5.0`).
  - `STIMULUS`: Teks bacaan, tabel, atau pengantar soal (opsional).
  - `SOAL`: Redaksi pokok pertanyaan.
  - `OPSI_A`, `OPSI_B`, `OPSI_C`, `OPSI_D`, `OPSI_E`: Pilihan jawaban (khusus tipe PG dan PGK).
  - `KUNCI`:
    - Tipe 1 (PG): Huruf tunggal kapital (`A`, `B`, `C`, `D`, atau `E`).
    - Tipe 2 (PGK): Daftar huruf dipisah koma (misal: `A, C` atau `B, D, E`).
    - Tipe 3 (Menjodohkan): Pasangan premis dan target dipisah koma (misal: `1-A, 2-B, 3-C`).
    - Tipe 4 (Isian): Kunci kata/frasa jawaban singkat.
    - Tipe 5 (Esai): Rubrik penilaian pengajar atau kata kunci pokok bahasan.
  - `PEMBAHASAN`: Uraian penjelasan untuk guru dan pembahasan ujian.

### C. Format Naskah Word (.docx):
Naskah disusun menggunakan penanda terstruktur (*standard delimiter markers*):
```text
=== SOAL 1 ===
TIPE: 1
KESUKARAN: 2
BOBOT: 2.0
STIMULUS: Topologi jaringan komputer kampus sekolah kejuruan.
SOAL: Perangkat jaringan manakah yang berfungsi menghubungkan dua subnet IP yang berbeda?
A: Switch Unmanaged
B: Router
C: Access Point
D: Repeater
E: Hub Pasif
KUNCI: B
PEMBAHASAN: Router bekerja pada Layer 3 (Network Layer) untuk routing antar subnet.
---------------------------------------------------------------------------------
```

### D. Tahapan Impor di Aplikasi:
1. Klik tombol **"Upload Soal (Excel/Word)"** pada bank soal yang dituju.
2. **Langkah 1 (Unggah):** Tarik atau pilih berkas naskah Anda.
3. **Langkah 2 (Pratinjau & Validasi):** Sistem memeriksa setiap baris. Amati jumlah soal valid dan baris yang mengalami galat. Anda dapat memfilter tab *Valid* atau *Bermasalah*.
4. **Langkah 3 (Konfirmasi):** Klik **"Konfirmasi & Simpan ke Bank Soal"**. Data butir soal disimpan secara atomik ke dalam basis data.

---

## 4. PENGELOLAAN JADWAL UJIAN MATA PELAJARAN SAYA
Menu ini diakses melalui panel samping: **Jadwal Ujian Mapel Saya** (`/teacher/schedules`).

### Fitur Mandiri untuk Guru:
1. **Melihat Mapel Binaan:** Guru hanya dapat melihat dan memilih bank soal dari mata pelajaran yang ditugaskan kepadanya oleh kurikulum.
2. **Membuat Jadwal Draf Baru:**
   - Klik **Buat Jadwal Baru**.
   - Masukkan kode ujian dan judul ujian (misal: `UH 1 Administrasi Infrastruktur Jaringan`).
   - Pilih Bank Soal yang telah berstatus `ACTIVE`.
   - Pilih Kelas Sasaran (misal: XII TKJ 1 dan XII TKJ 2).
   - Tentukan Rentang Waktu (Tanggal Mulai, Jam Selesai, dan Durasi Ujian dalam menit).
   - Tentukan Aturan Pengerjaan: Acak Soal, Acak Opsi, Rilis Nilai Langsung, Wajibkan Token.
3. **Mengedit Draf Jadwal:**
   - Jadwal berstatus `Draft` atau `Ditolak` dapat diedit kapan saja melalui tombol ikon pensil (**Edit**).
4. **Menghapus Draf Jadwal:**
   - Jadwal usulan yang belum disetujui atau dibatalkan dapat dihapus menggunakan tombol ikon tempat sampah (**Hapus**).
5. **Mengajukan Jadwal ke Admin/Operator:**
   - Klik tombol **Ajukan Persetujuan** (`Send`).
   - Status berubah menjadi `Menunggu Persetujuan (Pending Approval)`.
6. **Melihat Status Persetujuan & Revisi:**
   - **Disetujui (Approved):** Jadwal telah divalidasi oleh panitia ujian, token aktif diterbitkan, dan ujian otomatis dijadwalkan pada portal peserta.
   - **Ditolak (Rejected):** Catatan revisi dari admin akan tampil (misal: "Durasi waktu bentrok atau terlalu pendek"). Guru dapat mengedit kembali jadwal draf tersebut dan mengajukan ulang.
7. **Batasan Otorisasi Keamanan (Strict Backend Rules):**
   - Guru tidak dapat memilih bank soal dari guru atau mata pelajaran lain.
   - Guru tidak dapat mengubah atau menghapus jadwal milik guru lain.
   - Jadwal yang telah berstatus `approved` terkunci dari perubahan sepihak demi integritas asesmen.

---

## 5. MENU E-LEARNING GURU (v9.2.0)

Kelompok menu **MENU E-LEARNING** pada sidebar kiri menyediakan 9 alat pembelajaran digital terpadu:
1. **Jadwal Pelajaran**: Kelola jadwal tatap muka/daring per kelas, mapel, hari, jam, dan ruang.
2. **Materi**: Buat dan terbitkan modul ajar, ringkasan, tautan video, dan unggah lampiran privat (PDF/DOCX/PPTX/gambar) yang hanya dapat diunduh siswa kelas terkait.
3. **Tugas**: Terbitkan tugas dengan tenggat waktu, skor maksimal, aturan keterlambatan, pantau berkas/jawaban pengumpulan siswa, berikan skor & umpan balik, dan kendalikan kapan nilai dirilis ke siswa.
4. **Jadwal Materi / Tugas**: Kalender terpadu materi terjadwal dan tenggat tugas seluruh kelas yang diampu.
5. **Nilai Harian**: Pintasan cepat input nilai harian kelas.
6. **Kehadiran Harian**: Catat presensi seluruh siswa dalam satu kelas secara massal (`Hadir`, `Izin`, `Sakit`, `Alpha`) beserta catatan.
7. **Kehadiran Bulanan**: Rekap persentase kehadiran per bulan dan ekspor ke Excel aman.
8. **Rekap Nilai Tugas**: Matriks nilai tugas per siswa dalam satu kelas dengan tombol ekspor Excel dan cetak.
9. **Catatan Guru**: Catat perkembangan siswa dengan pilihan visibilitas ketat:
   - **`INTERNAL` (Khusus Guru/Admin)**: Tidak pernah tampil di akun siswa.
   - **`STUDENT_VISIBLE` (Tampil ke Siswa)**: Muncul pada menu *Catatan Pembelajaran* siswa terkait.

---

## 6. PENILAIAN, IMPOR NILAI CBT & DATA RAPOR (v9.2.0)

Kelompok menu **PENILAIAN** menyatukan nilai E-Learning dan hasil resmi Ujian CBT:
1. **KKM dan Bobot**: Tetapkan istilah (`KKM`/`KKTP`), skor ketuntasan, serta bobot komponen (`Tugas`, `Harian`, `Ujian CBT`, `Praktik`, `Proyek`) secara global maupun per mata pelajaran.
2. **Indikator Nilai**: Definisikan rentang skor, predikat (`A`, `B`, `C`, `D`), dan deskripsi capaian untuk rapor otomatis.
3. **Input Nilai**:
   - Input skor batch per kelas & mapel untuk komponen Harian, Tugas, Praktik, atau Proyek.
   - Unduh **Template Excel**, unggah **Impor Excel**, atau **Ekspor** daftar nilai.
   - Klik **Impor Nilai CBT** untuk menarik skor resmi dari jadwal Ujian CBT yang selesai (sistem otomatis mencegah duplikasi impor dan menjaga nilai tetap tersembunyi bila jadwal CBT belum dirilis).
   - Klik **Finalisasi Nilai** untuk mengunci nilai semester dari perubahan tidak disengaja; seluruh perubahan sebelumnya tercatat pada **Riwayat**.
4. **Data Rapor**: Lihat hasil kompilasi nilai akhir berbobot, predikat otomatis, rekap kehadiran, ekstrakurikuler, serta simpan catatan wali kelas siap cetak.
