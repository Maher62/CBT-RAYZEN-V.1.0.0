# PHASE 9 — LAPORAN AUDIT DAN PEMETAAN MENU TKA SMK PROFESSIONAL
## SMK AL-IHSAN KRIAN (NPSN: 69990338)

Dokumen ini merupakan hasil **Tahap 1 (Audit dan Pemetaan)** sebelum dilakukan perubahan kode apa pun untuk eksperimen reorganisasi navigasi aplikasi **TKA SMK PROFESSIONAL** mengadopsi pengelompokan menu bergaya **CBT Garuda**, tanpa merusak fitur, data produksi, arsitektur, integrasi Dapodik, maupun kebijakan keamanan RBAC yang sudah berjalan.

---

## 1. Ringkasan Arsitektur Existing

- **Frontend**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Lucide React. Navigasi menggunakan state `activeView` di `src/App.tsx` (dengan deep-link `/guru/bank-soal/kelola/:id` untuk workspace Bank Soal) dan layout responsif (`Sidebar.tsx`, `Navbar.tsx`, `PageHeader.tsx`).
- **Backend**: Node.js + Express (`server.ts`, `server/routes/api.ts`) dengan service modular di `server/services/`.
- **Database**: SQLite native (`node:sqlite` / `DatabaseSync`) di `/data/tka_smk_pro.db`, WAL mode aktif, `PRAGMA foreign_keys = ON`, skema termigrasi sampai **versi 9** (`phase8_0_customizable_application_name`).
- **Role RBAC Existing (5 Role di tabel `roles`)**:
  1. `admin` — Administrator / Super Administrator (akses penuh sistem & manajemen akun)
  2. `operator` — Operator TKA (master akademik, jadwal, monitoring, hasil, cetak, sinkronisasi Dapodik, akun terbatas non-admin)
  3. `guru` — Guru Pengampu (bank soal, jadwal mapel sendiri, hasil ujian, analisis soal)
  4. `pengawas` — Pengawas Ujian (daftar jadwal ujian, token, monitoring ruang & status siswa, unlock/tambah waktu)
  5. `peserta` — Peserta Didik / Siswa (portal ruang ujian siswa & pengerjaan CBT)
- **Integrasi & Infrastruktur Existing yang Wajib Dipertahankan 100%**:
  - Integrasi Dapodik Live WebService (`dapodik_*` tables, `dapodikSyncService`, auto-provisioning akun)
  - CBT Engine (`exam_sessions`, `student_answers`, `exam_results`, `exam_violations`, autosave, anti-cheat lock/unlock, grading essay)
  - Audit Log (`audit_logs`)
  - Backup & Restore Snapshot (`backupService.ts`)
  - Reset Data Terkontrol Opsi A/B/C/D (`resetService.ts`)
  - Graceful Shutdown & Crash Recovery (`server.ts`, `db/connection.ts`)
  - Pengaturan Identitas Sekolah & Nama Aplikasi (`school_settings`)

---

## 2. Inventaris Menu Existing (`src/components/common/Sidebar.tsx`)

Sidebar saat ini memiliki **18 item datar (flat)** tanpa pengelompokan collapsible:

| No | View ID Existing | Label Existing | Role Diizinkan | Modul / Komponen |
|---|---|---|---|---|
| 1 | `dashboard` | Dashboard | Semua role | `*Dashboard.tsx` |
| 2 | `student-portal` | Ruang Ujian Siswa | `peserta` | `StudentDashboard.tsx` |
| 3 | `students` | Data Siswa | `admin`, `operator` | `StudentsView.tsx` |
| 4 | `classes` | Kelas & Jurusan | `admin`, `operator` | `ClassesView.tsx` |
| 5 | `subjects` | Mata Pelajaran | `admin`, `operator`, `guru` | `SubjectsView.tsx` |
| 6 | `teachers` | Guru & Pengawas | `admin`, `operator` | `TeachersSupervisorsView.tsx` |
| 7 | `question-banks` | Bank Soal | `admin`, `guru` | `QuestionBanksView.tsx` + `QuestionBankWorkspaceView.tsx` |
| 8 | `teacher-schedules` | Jadwal Ujian Mapel Saya | `guru` | `TeacherSchedulesView.tsx` |
| 9 | `exam-schedules` | Jadwal & Paket Ujian | `admin`, `operator`, `pengawas` | `ExamSchedulesView.tsx` |
| 10 | `proctor-monitor` | Monitoring Ruang Ujian | `admin`, `operator`, `pengawas` | `ProctorMonitorView.tsx` |
| 11 | `results` | Hasil & Nilai Ujian | `admin`, `operator`, `guru` | `ResultsView.tsx` |
| 12 | `item-analysis` | Analisis Butir Soal | `admin`, `operator`, `guru` | `ItemAnalysisView.tsx` |
| 13 | `school-settings` | Pengaturan Sekolah | `admin` | `SchoolSettingsView.tsx` |
| 14 | `user-management` | Manajemen Akun | `admin`, `operator` | `UserManagementView.tsx` |
| 15 | `backup-restore` | Backup & Restore | `admin` | `BackupRestoreView.tsx` |
| 16 | `system-reset` | Reset Data / Persiapan Ujian | `admin` | `SystemResetView.tsx` |
| 17 | `dapodik-integration` | Integrasi Dapodik | `admin`, `operator` | `DapodikIntegrationView.tsx` |
| 18 | `audit-logs` | Audit Log & Anti-Cheat | `admin` | `AuditLogsView.tsx` |

---

## 3. Tabel Pemetaan Struktur Menu Baru (CBT Garuda -> TKA SMK PROFESSIONAL)

Kategori pemetaan:
- **EXISTING**: Fitur sudah tersedia dan berfungsi penuh.
- **EXISTING NEEDS INTEGRATION**: Fitur/tabel/API sudah ada, perlu dihubungkan atau diarahkan ke item menu baru tanpa duplikasi modul.
- **EXISTING NEEDS IMPROVEMENT**: Fondasi data/API sudah ada, perlu penyempurnaan API/UI agar fungsional lengkap sesuai menu baru.
- **NEW FEATURE**: Belum ada tabel, API, dan UI di codebase; akan dibangun secara penuh (additive migration, service, REST API, RBAC, audit log, UI).
- **NOT APPLICABLE**: Tidak relevan atau tidak sesuai arsitektur aplikasi.

### Kelompok 1: DATA UMUM

| Menu Target | Kategori | Kondisi Existing (DB / API / UI) | Rencana Implementasi Tanpa Duplikasi | Role RBAC |
|---|---|---|---|---|
| **Tahun Pelajaran** | `EXISTING NEEDS IMPROVEMENT` | Tabel `academic_years` & `GET /api/academic-years` sudah ada, tetapi belum ada endpoint CRUD (`POST/PUT/DELETE/activate`) dan belum ada halaman khusus. | Tambah CRUD & aktivasi Tahun Pelajaran di `schoolModulesService.ts` + REST API + `AcademicYearsView.tsx`. Sinkronkan tahun aktif dengan `school_settings`. | Read: `admin`, `operator`, `guru`; Write: `admin`, `operator` (hapus/aktivasi aman FK) |
| **Mata Pelajaran** | `EXISTING` | Tabel `subjects`, CRUD lengkap, referensi Dapodik, `SubjectsView.tsx`. | Hubungkan langsung ke menu `Data Umum -> Mata Pelajaran`. | `admin`, `operator`, `guru` (read-only untuk guru seperti existing) |
| **Jurusan** | `EXISTING NEEDS INTEGRATION` | Tabel `departments` & CRUD lengkap sudah ada, sebelumnya digabung sebagai tab di `ClassesView.tsx`. | Arahkan ke `ClassesView.tsx` dengan `defaultTab="departments"` agar membuka tab Jurusan langsung tanpa duplikasi tabel/komponen. | `admin`, `operator` |
| **Siswa** | `EXISTING` | Tabel `students`, CRUD, import/export Excel, kartu peserta, sinkronisasi Dapodik, `StudentsView.tsx`. | Hubungkan langsung ke `Data Umum -> Siswa`. | `admin`, `operator` |
| **Kelas / Rombel** | `EXISTING NEEDS INTEGRATION` | Tabel `classes` (terintegrasi Dapodik rombel), CRUD lengkap, `ClassesView.tsx`. | Arahkan ke `ClassesView.tsx` dengan `defaultTab="classes"`. | `admin`, `operator` |
| **Ekstrakurikuler** | `NEW FEATURE` | Belum ada tabel, API, maupun UI. | Tambah tabel additive `extracurriculars` & `student_extracurriculars` (Migration v10), CRUD + manajemen anggota siswa + predikat di `schoolModulesService.ts`, REST API ber-RBAC + audit log, `ExtracurricularsView.tsx`. | Read: `admin`, `operator`, `guru`; Write: `admin`, `operator` |
| **Guru** | `EXISTING NEEDS INTEGRATION` | Tabel `teachers` (terintegrasi Dapodik GTK), CRUD lengkap, sebelumnya digabung dengan Pengawas di `TeachersSupervisorsView.tsx`. | Arahkan ke `TeachersSupervisorsView.tsx` dengan `defaultTab="teachers"`. | `admin`, `operator` |

### Kelompok 2: DATA UJIAN

| Menu Target | Kategori | Kondisi Existing (DB / API / UI) | Rencana Implementasi Tanpa Duplikasi | Role RBAC |
|---|---|---|---|---|
| **Jenis Ujian** | `EXISTING NEEDS IMPROVEMENT` | Tabel `exam_packages` & CRUD `/api/exam-packages` sudah ada dan berelasi ke `exam_schedules.exam_package_id`, sebelumnya hanya berupa modal kecil di dalam `ExamSchedulesView.tsx`. | Pertahankan tabel `exam_packages` & endpoint existing; tambah halaman khusus `ExamTypesView.tsx` agar pengelolaan Jenis / Paket Ujian lebih terstruktur dan menampilkan jumlah jadwal terkait. | Read: `admin`, `operator`, `pengawas`, `guru`; Write: `admin`, `operator` |
| **Sesi** | `NEW FEATURE` | Belum ada master tabel sesi waktu ujian (sebelumnya `importExportService.ts` men-generate teks statis `Sesi 1 / Sesi 2`). *Catatan: tabel `exam_sessions` existing adalah sesi pengerjaan CBT siswa, TIDAK BOLEH diubah/diganti.* | Tambah tabel additive `exam_time_sessions` (kode, nama, jam mulai, jam selesai, status aktif) + CRUD API + `ExamSessionsMasterView.tsx`. | Read: `admin`, `operator`, `pengawas`; Write: `admin`, `operator` |
| **Ruang** | `NEW FEATURE` | Belum ada master tabel ruang ujian (sebelumnya `importExportService.ts` memakai fallback statis `Ruang Lab 0X`). | Tambah tabel additive `exam_rooms` (kode, nama, lokasi, kapasitas, pengawas default opsional, status aktif) + CRUD API + `ExamRoomsView.tsx`. | Read: `admin`, `operator`, `pengawas`; Write: `admin`, `operator` |
| **Atur Ruang / Sesi** | `NEW FEATURE` | Belum ada pemetaan permanen siswa ke ruang & sesi. | Tambah tabel additive `exam_participant_assignments` (`UNIQUE(student_id, academic_year_id)` agar anti-duplikasi, validasi kapasitas ruang per sesi). Sediakan distribusi otomatis per kelas/jurusan & edit manual di `RoomSessionAllocationView.tsx`. | Read: `admin`, `operator`, `pengawas`; Write: `admin`, `operator` |
| **Nomor Peserta** | `EXISTING NEEDS IMPROVEMENT` | Sebelumnya dihasilkan on-the-fly (`TKA-2026-{NIS}`) saat cetak kartu tanpa persistensi. | Simpan unik (`UNIQUE(participant_number)`) di `exam_participant_assignments` dengan fitur generate batch terkontrol (prefix + tahun + nomor urut), edit individual tervalidasi unik, & integrasikan otomatis ke cetak kartu peserta & daftar hadir (`importExportService.ts` dengan fallback aman untuk siswa yang belum dipetakan). | Read: `admin`, `operator`, `pengawas`; Write: `admin`, `operator` |
| **Bank Soal** | `EXISTING` | Tabel `question_banks`, `questions`, `question_options`, CRUD lengkap, import Word/Excel, `QuestionBanksView.tsx` + `QuestionBankWorkspaceView.tsx`. | Hubungkan langsung ke `Data Ujian -> Bank Soal`. | `admin`, `guru` (sesuai RBAC existing) |
| **Jadwal** | `EXISTING` | Tabel `exam_schedules`, validasi bentrok, approval, `ExamSchedulesView.tsx` (`admin`/`operator`/`pengawas`) dan `TeacherSchedulesView.tsx` (`guru`). | Hubungkan langsung ke `Data Ujian -> Jadwal` (render `TeacherSchedulesView` saat role `guru`, dan `ExamSchedulesView` untuk `admin`/`operator`/`pengawas`). | `admin`, `operator`, `pengawas`, `guru` |
| **Alokasi Waktu** | `EXISTING NEEDS INTEGRATION` | Kolom `start_time`, `end_time`, `duration_minutes` sudah ada di `exam_schedules`, ditambah master jam di `exam_time_sessions`. | Buat tampilan terfokus `TimeAllocationView.tsx` yang membaca & memperbarui jadwal existing (`GET/PUT /api/exam-schedules`) serta menyinkronkan dengan slot `exam_time_sessions` tanpa duplikasi tabel. | Read: `admin`, `operator`, `pengawas`; Write: `admin`, `operator` |
| **Pengawas** | `EXISTING NEEDS INTEGRATION` | Tabel `supervisors` & API `/api/supervisors` sudah ada di `TeachersSupervisorsView.tsx`. | Arahkan ke `TeachersSupervisorsView.tsx` dengan `defaultTab="supervisors"`. Pertahankan RBAC existing (`GET`: `admin`/`operator`, `POST/PUT/DELETE`: `admin`). | `admin`, `operator` (mutasi tetap `admin` only) |
| **Token** | `EXISTING NEEDS INTEGRATION` | Kolom `exam_schedules.current_token` & endpoint `POST /api/exam-schedules/:id/refresh-token` sudah berfungsi. | Buat halaman khusus `ExamTokensView.tsx` untuk memantau token jadwal aktif/terjadwal, salin token, tampilan proyektor besar, dan rotasi token dengan audit log. | `admin`, `operator`, `pengawas` |
| **Pengumuman** | `NEW FEATURE` | Belum ada tabel atau fitur pengumuman ujian. | Tambah tabel additive `exam_announcements` (judul, isi, target role, prioritas, status aktif, jadwal tayang/kedaluwarsa) + CRUD API + endpoint `GET /api/announcements/active` + `AnnouncementsView.tsx` + banner pengumuman aktif di Dashboard Siswa/Guru/Pengawas. | Manage: `admin`, `operator`; Active feed read: semua user terautentikasi sesuai role target |

### Kelompok 3: PELAKSANAAN UJIAN

| Menu Target | Kategori | Kondisi Existing (DB / API / UI) | Rencana Implementasi Tanpa Duplikasi | Role RBAC |
|---|---|---|---|---|
| **Cetak** | `EXISTING NEEDS INTEGRATION` | Endpoint `GET /api/print/student-cards` dan `GET /api/print/attendance-list/:scheduleId` sudah tersedia, sebelumnya tersebar di modal masing-masing menu. | Bangun pusat cetak terpadu `PrintCenterView.tsx` (Kartu Peserta menggunakan ruang/sesi/nomor peserta aktual, Daftar Hadir Per Jadwal/Ruang, Berita Acara Pelaksanaan Ujian, Label/Kartu Ruang). | `admin`, `operator`, `pengawas` |
| **Status Siswa** | `EXISTING NEEDS INTEGRATION` | `ProctorMonitorView.tsx` & API `/api/exam-schedules/:id/proctor-monitor` (status `NOT_STARTED`, `IN_PROGRESS`, `SUBMITTED`, `BLOCKED`, `is_locked`, unlock, tambah waktu, force submit, reset) sudah berjalan penuh. | Integrasikan langsung sebagai `Pelaksanaan Ujian -> Status Siswa` (mempertahankan seluruh kontrol pengawasan real-time dan menambahkan info ruang/sesi/nomor peserta jika sudah dipetakan). | `admin`, `operator`, `pengawas` |
| **Hasil Ujian** | `EXISTING` | `ResultsView.tsx`, tabel `exam_results` & `exam_sessions`, penilaian esai manual, ekspor Excel/CSV. | Hubungkan langsung ke `Pelaksanaan Ujian -> Hasil Ujian`. | `admin`, `operator`, `guru` |
| **Analisis Soal** | `EXISTING` | `ItemAnalysisView.tsx` & `GET /api/reports/item-analysis/:scheduleId` (tingkat kesukaran, daya pembeda, distribusi opsi, rekomendasi). | Hubungkan langsung ke `Pelaksanaan Ujian -> Analisis Soal`. | `admin`, `operator`, `guru` |
| **Rekap Nilai** | `EXISTING NEEDS IMPROVEMENT` | `ResultsView.tsx` saat ini menampilkan nilai per satu jadwal ujian; belum ada rekap lintas jadwal/mapel per kelas/siswa. | Tambah endpoint agregasi nyata `GET /api/reports/grade-recap` dan `GET /api/export/grade-recap` (berbasis data aktual `exam_results` + `exam_schedules` + `students` + KKM dari `report_card_settings`) dan halaman `GradeRecapView.tsx`. | `admin`, `operator`, `guru` |

### Kelompok 4: RAPOR

| Menu Target | Kategori | Kondisi Existing (DB / API / UI) | Rencana Implementasi Tanpa Duplikasi | Role RBAC |
|---|---|---|---|---|
| **Setting Rapor** | `NEW FEATURE` | Belum ada konfigurasi bobot nilai, predikat, KKM, dan penandatanganan rapor. | Tambah tabel additive `report_card_settings` (terkait `academic_years`) + API `GET/PUT /api/report-settings` dengan validasi ketat (total bobot 100%, ambang predikat `A > B > C >= 0`) + ringkasan kesiapan sumber data aktual (`exam_results` & `student_extracurriculars`) di `ReportSettingsView.tsx`. Tidak membuat cetak rapor fiktif. | Read: `admin`, `operator`, `guru`; Write: `admin` |

### Kelompok Tambahan: PERTAHANKAN FITUR EXISTING (SISTEM & PENGATURAN + PORTAL SISWA)

Agar **tidak satu pun fitur existing hilang**, menu berikut dipertahankan secara rapi:
- **Menu Utama (Atas)**: `Dashboard` (semua role), `Ruang Ujian Siswa` (`peserta`).
- **Kelompok `SISTEM & PENGATURAN`** (collapsible di bawah Rapor, hanya tampil bagi role yang berwenang):
  - `Integrasi Dapodik` (`admin`, `operator`) — `EXISTING`
  - `Manajemen Akun` (`admin`, `operator`) — `EXISTING`
  - `Pengaturan Sekolah` (`admin`) — `EXISTING`
  - `Backup & Restore` (`admin`) — `EXISTING`
  - `Reset Data / Persiapan Ujian` (`admin`) — `EXISTING`
  - `Audit Log & Anti-Cheat` (`admin`) — `EXISTING`

---

## 4. Ringkasan Statistik Pemetaan

- **EXISTING**: 6 fitur utama (`Mata Pelajaran`, `Siswa`, `Bank Soal`, `Jadwal`, `Hasil Ujian`, `Analisis Soal`) + 6 fitur Sistem & Portal Siswa existing yang dipertahankan penuh.
- **EXISTING NEEDS INTEGRATION**: 8 fitur (`Jurusan`, `Kelas / Rombel`, `Guru`, `Alokasi Waktu`, `Pengawas`, `Token`, `Cetak`, `Status Siswa`).
- **EXISTING NEEDS IMPROVEMENT**: 4 fitur (`Tahun Pelajaran`, `Jenis Ujian`, `Nomor Peserta`, `Rekap Nilai`).
- **NEW FEATURE**: 6 fitur nyata berbasis backend & database (`Ekstrakurikuler`, `Sesi`, `Ruang`, `Atur Ruang / Sesi`, `Pengumuman`, `Setting Rapor`).
- **NOT APPLICABLE**: 0 fitur (seluruh menu target CBT Garuda berhasil dipetakan secara realistis dan terintegrasi dengan arsitektur TKA SMK PROFESSIONAL tanpa duplikasi).

---

## 5. Rencana Migration Additive (Versi 10 — Non-Destruktif & Idempotent)

Seluruh perubahan skema hanya memakai `CREATE TABLE IF NOT EXISTS` dan indeks tambahan di Migration v10 (`phase9_menu_reorg_and_exam_ops`):
1. `extracurriculars`
2. `student_extracurriculars`
3. `exam_time_sessions`
4. `exam_rooms`
5. `exam_participant_assignments`
6. `exam_announcements`
7. `report_card_settings`

Tidak ada perintah `DROP TABLE`, tidak ada perubahan kolom destruktif pada tabel produksi existing, dan seluruh tabel baru turut didaftarkan dalam `backupService.ts` dan `resetService.ts` agar konsistensi Foreign Key dan snapshot backup tetap 100% terjaga.
