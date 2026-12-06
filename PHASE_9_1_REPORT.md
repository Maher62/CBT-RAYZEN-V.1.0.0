# LAPORAN FINAL PHASE 9.1 — CBT TKA SMK PROFESSIONAL
## Product Hardening, Data Cleanup, Feature Completion & Commercial Readiness (`v9.1.0-rc`)

**Tanggal Rilis Kandidat:** 2026-12-01  
**Versi Produk:** `9.1.0` (`Commercial Release Candidate`)  
**Skema Database:** SQLite WAL `v10` (Additive, Backward-Compatible, `PRAGMA foreign_key_check = []`, `PRAGMA integrity_check = ok`)

---

## RINGKASAN EKSEKUTIF CHECKPOINT 1–8

| Checkpoint | Lingkup Pekerjaan | Status | Bukti Utama |
| :---: | :--- | :---: | :--- |
| **CP 1** | Baseline Audit & Separate Backup | **SELESAI** | Backup terpisah diamankan di `/tmp/cbt_tka_phase9_1_backup/` sebelum perubahan |
| **CP 2** | Data Cleanup & Distribution Optimization | **SELESAI** | `data/` menyusut dari **511 MB → ~3.0 MB** (671 backup uji sintetis dibersihkan, DB di-`VACUUM`, 40 dokumen sementara dihapus, paket tak terpakai `@google/genai` & `motion` dicopot) |
| **CP 3** | Critical Security Hardening | **SELESAI** | Impor siswa 2-tahap tanpa sandi statis & tanpa fallback `classId=1`, proteksi Formula Injection, sanitasi HTML server+client, redaksi nilai server-side |
| **CP 4** | Student & Teacher Portal Completion | **SELESAI** | Portal Siswa (Riwayat & Hasil + Profil & Kartu Ruang + Ganti Sandi), Portal Guru (Pengumuman + Profil + **Nilai Kelas Saya** + ekspor Excel aman) |
| **CP 5** | Question Bank Professional | **SELESAI** | Duplikasi Soal, Ekspor Excel (`.xlsx`), Ekspor Word (`.docx`), dan Modal Pratinjau & Cetak/PDF Naskah Bank Soal |
| **CP 6** | Operational Print & CRUD Completion | **SELESAI** | Pusat Cetak kini dilengkapi tab **Daftar Ruang & Pengawas** dan **Rekap Pelaksanaan Ujian** siap cetak A4 |
| **CP 7** | Commercial Readiness & First-Run Wizard | **SELESAI** | Mode produksi bersih (`SEED_DEMO_DATA=false`), **First-Run Setup Wizard** terkunci permanen, kartu **Informasi Produk & Kesiapan Server Produksi** (`/api/system/info`), dokumen arsitektur lisensi (`COMMERCIAL_LICENSING_DESIGN.md`) |
| **CP 8** | Automated QA, Live Browser UAT & RC Report | **SELESAI** | `58/58` automated tests PASS, `tsc --noEmit` & `vite build` bersih, Live Chromium UAT 3 peran (Admin, Guru, Siswa) 0 error |

---

## DETAIL PERUBAHAN PER CHECKPOINT (12-ITEM VERIFICATION)

### 1. Audit Baseline & Perlindungan Data (Checkpoint 1 & 2)
- **Backup Terpisah:** Seluruh source code penting dan snapshot database pra-perubahan disimpan utuh di `/tmp/cbt_tka_phase9_1_backup/`.
- **Optimasi Ukuran & Data Minimal:**
  - `data/backups/`: 671 berkas backup sintetis hasil pengujian otomatis dibersihkan (menghemat ~508 MB).
  - `data/tka_smk_pro.db`: Dibersihkan dalam transaksi ACID bervalidasi foreign key + `WAL TRUNCATE` + `VACUUM` menjadi **~2.4 MB** dengan dataset demonstrasi fiktif minimal (7 akun peran, 3 siswa, 1 guru, 1 pengawas, 1 bank soal berisi 6 butir 5 tipe, 1 jadwal, 1 sesi, 1 ruang, 1 pengumuman).
  - **Repository Hygiene:** `.gitignore` diperketat (`data/*.db*`, `data/backups/`, `.playwright-cli/`), `.env.example` dibersihkan dari variabel yang tidak terpakai dan ditambahkan `PORT=3000` serta `SEED_DEMO_DATA="false"`. Dependensi tidak terpakai (`@google/genai`, `motion`) dihapus dari `package.json`.

### 2. Penguatan Keamanan Kritis (Checkpoint 3)
- **Impor Peserta Didik Aman (`server/services/importExportService.ts`, `src/views/modules/StudentsView.tsx`):**
  - Tidak ada lagi kata sandi default statis atau fallback diam-diam ke `classId = 1`.
  - Alur 2-tahap: `POST /api/import/students/preview` → `POST /api/import/students/commit` (mendukung mode `CREATE_ONLY` dan `UPSERT_EXISTING`, batas 5 MB / 2.000 baris, *idempotency key*, dan unduhan CSV laporan baris gagal).
  - Setiap akun baru dibuat dengan sandi acak kriptografis 12 karakter + `must_change_password = 1`, dan daftar kredensial awal hanya dapat diunduh **satu kali** (`POST /api/credentials/:batchToken/consume`).
  - Pemblokiran mutlak terhadap tabrakan username dengan peran `admin`, `operator`, `guru`, atau `pengawas`.
- **Proteksi Formula Injection (`server/services/securityUtils.ts`):**
  - `sanitizeSpreadsheetCell` & `sanitizeSpreadsheetRow` diterapkan di seluruh ekspor Excel/CSV (Data Siswa, Rekap Nilai, Bank Soal, Nilai Kelas Saya, dan CSV Kredensial Awal).
- **Sanitasi HTML Kaya (`server/services/securityUtils.ts`, `src/utils/sanitizeHtml.ts`):**
  - Disanitasi di server saat tambah/edit soal dan di browser pada seluruh render `dangerouslySetInnerHTML` (`StudentExamPortalView`, `ResultsView`, `QuestionBankWorkspaceView`).

### 3. Kelengkapan Portal Peserta Didik & Guru (Checkpoint 4)
- **Portal Peserta Didik (`GET /api/student/profile`, `GET /api/student/history`, `StudentDashboard.tsx`):**
  - Tab **Jadwal Ujian**, **Riwayat & Hasil Ujian** (redaksi nilai mutlak di server bila `show_results = 0`), **Profil & Kartu Ruang**, pengumuman aktif, serta modal ubah kata sandi mandiri.
- **Portal Guru (`GET /api/teacher/profile`, `GET /api/teacher/class-grades`, `GET /api/teacher/class-grades/export`, `TeacherDashboard.tsx`, `TeacherClassGradesView.tsx`):**
  - Banner pengumuman aktif, ringkasan profil guru, tombol cepat & halaman **Nilai Kelas Saya** (khusus kelas/jadwal guru terkait) dengan filter Mapel, Kelas, Jadwal, toggle *Hanya Siswa Perlu Remedial*, dan ekspor Excel aman.

### 4. Bank Soal Profesional & Pusat Cetak Operasional (Checkpoint 5 & 6)
- **Bank Soal (`POST /api/questions/:id/duplicate`, `GET /api/question-banks/:id/export/excel`, `GET /api/question-banks/:id/export/word`, `GET /api/question-banks/:id/print-manuscript`):**
  - Duplikasi butir soal 1-klik, ekspor Excel & Word terstruktur, dan modal Pratinjau & Cetak/PDF Naskah Bank Soal (opsi tampilkan Kunci Jawaban & Pembahasan) dengan validasi kepemilikan guru (`403` lintas guru).
- **Pusat Cetak (`GET /api/print/room-supervisors`, `GET /api/print/exam-execution-summary`, `PrintCenterView.tsx`):**
  - Tab baru **Daftar Ruang & Pengawas** serta **Rekap Pelaksanaan Ujian** siap cetak A4.

### 5. Kesiapan Produk Komersial (Checkpoint 7)
- **First-Run Setup Wizard (`GET /api/setup/status`, `POST /api/setup/initialize`, `SetupWizardView.tsx`):**
  - Otomatis tampil pada instalasi baru tanpa akun admin (`SEED_DEMO_DATA=false`), berjalan dalam transaksi `BEGIN IMMEDIATE`, memvalidasi kompleksitas sandi, dan **terkunci permanen (`HTTP 403`)** setelah selesai.
- **Diagnostik Produksi (`GET /api/system/info`, `SchoolSettingsView.tsx`):**
  - Menampilkan versi aplikasi (`v9.1.0`), kompatibilitas skema (`v10/v10`), status integritas SQLite (`ok`, mode `wal`), ukuran DB, jumlah backup, versi Node.js, dan status integrasi opsional Dapodik.
- **Dokumentasi Diperbarui:** `README.md`, `INSTALLATION_GUIDE.md`, `SECURITY_GUIDE.md`, dan blueprint baru `COMMERCIAL_LICENSING_DESIGN.md`.

---

## HASIL PENGUJIAN & VERIFIKASI (CHECKPOINT 8)

1. **Kompilasi & Pemeriksaan Tipe:**
   - `npm run build` (Vite production bundle): **PASS (0 errors)**
   - `npm run lint` (`tsc --noEmit`): **PASS (0 errors)**
2. **Pengujian Otomatis (Isolated `/tmp` SQLite DB):**
   - `server/tests/phase9_1_hardening_and_commercial.test.ts`: **6 / 6 PASS**
   - Regresi penuh 6 suite (`phase9_1`, `phase9`, `phase8_0`, `phase7_9`, `phase7_8`, `phase5_8`): **58 / 58 PASS (0 gagal)**
3. **Live Browser UAT (Playwright Headless Chromium, 1440×900):**
   - **Administrator**: Modal Impor Siswa Aman 2-Tahap, Modal Pratinjau & Cetak/PDF Naskah Bank Soal, Pusat Cetak (Daftar Ruang & Pengawas + Rekap Pelaksanaan), Kartu Informasi Produk & Kesiapan Server Produksi (`v9.1.0`, `v10/v10`, `OK`).
   - **Guru (`guru.tkj`)**: Dashboard Guru (Profil + tombol Nilai Kelas Saya) dan halaman **Nilai Kelas Saya** (KPI, filter, matriks siswa, Ekspor Excel).
   - **Peserta (`siswa.tkj1`)**: Portal Peserta (Banner Pengumuman, Tab Riwayat & Hasil, Tab Profil & Kartu Ruang + tombol Ganti Kata Sandi).
   - **Console / Page / Network Errors:** **0 console errors, 0 page errors, 0 HTTP 4xx/5xx errors**.
   - **Perbaikan Pasca-Inspeksi Visual:** Ditemukan hitungan `0 Mapel Diampu` di strip profil guru saat `subjects.teacher_id` kosong (padahal guru memiliki bank soal untuk mapel tersebut) — diperbaiki langsung di `getTeacherProfile` (`studentPortalService.ts`) dan badge versi halaman login diperbarui dari `v2.4` menjadi `v9.1.0`.

---

## CATATAN RILIS (`v9.1.0-rc`) & KNOWN ISSUES

### Known Issues & Rencana Tindak Lanjut
1. **SheetJS `xlsx@0.18.5` Upstream Advisory:** Paket `xlsx@0.18.5` (versi terakhir yang tersedia di npm registry publik) memiliki 2 catatan advisory hulu pada parsing berkas spreadsheet tidak tepercaya. **Mitigasi aktif di v9.1.0:** seluruh rute impor hanya dapat diakses oleh pengguna terautentikasi berwenang (`admin`/`operator`/`guru`), dibatasi ukuran maksimal 5 MB dan 2.000 baris, divalidasi ketat per kolom, serta seluruh ekspor dilindungi netralisasi Formula Injection. Migrasi ke pustaka alternatif terkelola (`exceljs`) dijadwalkan pada rilis minor berikutnya.
2. **Modul Lisensi Aktivasi Komersial:** Arsitektur lisensi offline/online berbasis Ed25519 telah terdokumentasi lengkap pada `COMMERCIAL_LICENSING_DESIGN.md` dan siap diimplementasikan sebagai migrasi aditif `v11` saat paket distribusi komersial diluncurkan.
