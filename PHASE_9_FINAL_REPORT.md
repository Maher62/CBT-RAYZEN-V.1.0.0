# LAPORAN AKHIR EXPERIMENT PHASE 9 — REORGANISASI MENU TKA SMK PROFESSIONAL
**SMK AL-IHSAN KRIAN — NPSN 69990338**
**Tanggal Penyelesaian**: 1 Desember 2026
**Status**: SELESAI & TERVERIFIKASI (Build, Lint, Regresi 19 Suite, dan Verifikasi Browser Live)

---

## 1. Ringkasan Audit & Pemetaan

Sebelum melakukan perubahan kode, audit menyeluruh terhadap seluruh struktur navigasi, modul UI, rute API backend, layanan database SQLite, integrasi Dapodik, dan kebijakan RBAC telah didokumentasikan pada dokumen terpisah `/PHASE_9_AUDIT_AND_MAPPING_REPORT.md`.

Ringkasan hasil pemetaan 24 menu target CBT Garuda terhadap aplikasi **TKA SMK PROFESSIONAL**:

| Kategori Pemetaan | Jumlah | Modul |
| --- | :---: | --- |
| **EXISTING** (Sudah ada & dipetakan langsung) | 10 | Mata Pelajaran, Siswa, Kelas / Rombel, Bank Soal, Jadwal, Status Siswa, Hasil Ujian, Analisis Soal, serta 6 modul Sistem & Pengaturan (Dapodik, Akun, Pengaturan Sekolah, Backup/Restore, Reset Data, Log Audit) |
| **EXISTING NEEDS INTEGRATION** (Tersedia, dihubungkan ke navigasi baru) | 5 | Jurusan (`ClassesView` tab Jurusan), Guru & Pengawas (`TeachersSupervisorsView` terpisah per tab), Jenis Ujian (`exam_packages`), Alokasi Waktu (edit durasi/jendela jadwal & preset sesi), Token (`exam_schedules.current_token` + rotasi & proyektor) |
| **EXISTING NEEDS IMPROVEMENT** (Disempurnakan agar utuh) | 2 | Tahun Pelajaran (CRUD lengkap + sinkronisasi `school_settings`), Cetak (Pusat Cetak terintegrasi dengan Nomor Peserta, Ruang, dan Sesi aktual) |
| **NEW FEATURE** (Dibangun penuh: DB + API + UI + Validasi + RBAC + Audit) | 7 | Ekstrakurikuler (+ keanggotaan siswa & predikat), Sesi (Master Sesi Ujian), Ruang (Master Ruang / Lab CBT), Atur Ruang / Sesi (distribusi otomatis & manual anti-duplikasi), Nomor Peserta (generator batch unik), Pengumuman (CRUD & feed aktif per role), Rekap Nilai (agregasi lintas jadwal dari `exam_results` + ekspor `.xlsx`), Setting Rapor (parameter KKM, bobot 100%, ambang predikat & audit kesiapan data aktual) |

Tidak ada satu pun fitur existing yang dihapus, diganti arsitekturnya, ataupun diduplikasi tabelnya.

---

## 2. Perubahan Struktur Menu & Navigasi

Komponen navigasi utama (`src/components/common/Sidebar.tsx`) dan router tampilan (`src/App.tsx`) telah ditata ulang mengadopsi struktur **4 Kelompok Menu Utama** bergaya CBT Garuda dengan tetap mempertahankan identitas visual navy-biru profesional **TKA SMK PROFESSIONAL**:

1. **Menu Tunggal Utama**: `Dashboard`, `Ruang Ujian Siswa` (khusus Peserta Didik).
2. **DATA UMUM** *(collapsible / expandable)*:
   - Tahun Pelajaran (`academic_years`)
   - Mata Pelajaran (`subjects`)
   - Jurusan (`departments`)
   - Siswa (`students`)
   - Kelas / Rombel (`classes`)
   - Ekstrakurikuler (`extracurriculars`)
   - Guru (`teachers`)
3. **DATA UJIAN** *(collapsible / expandable)*:
   - Jenis Ujian (`exam_types`)
   - Sesi (`exam_sessions_master`)
   - Ruang (`exam_rooms`)
   - Atur Ruang / Sesi (`room_session_allocation`)
   - Nomor Peserta (`participant_numbers`)
   - Bank Soal (`question_banks`)
   - Jadwal (`schedules`)
   - Alokasi Waktu (`time_allocation`)
   - Pengawas (`supervisors`)
   - Token (`exam_tokens`)
   - Pengumuman (`announcements`)
4. **PELAKSANAAN UJIAN** *(collapsible / expandable)*:
   - Cetak (`print_center`)
   - Status Siswa (`proctoring`)
   - Hasil Ujian (`results`)
   - Analisis Soal (`item_analysis`)
   - Rekap Nilai (`grade_recap`)
5. **RAPOR** *(collapsible / expandable)*:
   - Setting Rapor (`report_settings`)
6. **SISTEM & PENGATURAN** *(collapsible / expandable, mempertahankan 100% fitur operasional admin/operator)*:
   - Integrasi Dapodik, Manajemen Akun, Pengaturan Sekolah, Backup & Restore, Reset Data / Persiapan, Log Audit.

**Fitur UX Navigasi**:
- Setiap kelompok dapat diperluas/diperkecil dengan atribut aksesibilitas `aria-expanded` dan terbuka otomatis mengikuti halaman aktif.
- Breadcrumb kontekstual (`Data Umum / ...`, `Data Ujian / ...`, `Pelaksanaan Ujian / ...`, `Rapor / ...`) dipertahankan di seluruh halaman.
- Responsif penuh pada layar desktop (`1440×900`) dan laci geser (*mobile drawer*) pada perangkat kecil (`390×844`), serta otomatis tersembunyi pada mode cetak (`print:hidden`).

---

## 3. Modul Existing yang Dipertahankan & Diintegrasikan

- **Integrasi Dapodik (`dapodikService` & `DapodikSyncView`)**: Tetap utuh 100% beserta sinkronisasi siswa, PTK/guru, rombel, dan auto-provisioning akun.
- **Data Master Akademik (`ClassesView`, `SubjectsView`, `StudentsView`, `TeachersSupervisorsView`)**: Tetap menggunakan tabel & API existing tanpa duplikasi. `ClassesView` mendukung prop `defaultTab` (`classes` | `departments`), dan `TeachersSupervisorsView` mendukung `defaultTab` (`teachers` | `supervisors`) dengan pembatasan tombol mutasi sesuai RBAC backend (`admin` saja untuk tulis, `operator` baca-saja).
- **CBT Engine, Bank Soal, Jadwal, Pengawasan & Analisis (`QuestionBankView`, `ExamSchedulesView`, `ProctoringView`, `ResultsView`, `ItemAnalysisView`, `StudentExamRoom`)**: Seluruh alur asesmen, 5 tipe soal, penilaian otomatis/esai, validasi bentrok jadwal, token, dan anti-kecurangan tetap berjalan tanpa perubahan destruktif.
- **Kartu Peserta & Daftar Hadir (`importExportService.ts`)**: Ditingkatkan agar secara otomatis mengambil `participant_number`, `room_name`, `session_name`, dan `seat_number` aktual dari `exam_participant_assignments` (termasuk filter `?roomId=` pada daftar hadir) dengan fallback aman bagi siswa yang belum diplot.

---

## 4. Fitur Baru yang Dibangun (End-to-End)

Seluruh fitur baru dibangun lengkap dari skema database, layanan backend, endpoint REST dengan audit log & RBAC, hingga antarmuka React:

1. **Tahun Pelajaran (`AcademicYearsView` + `schoolModulesService`)**: CRUD tahun pelajaran/semester, aktivasi satu klik yang otomatis menyinkronkan `school_settings.academic_year` & `semester`, serta proteksi penghapusan tahun aktif atau tahun yang masih memiliki jadwal ujian.
2. **Ekstrakurikuler (`ExtracurricularsView` + `schoolModulesService`)**: CRUD master ekstrakurikuler (terhubung pembina dari tabel `teachers`), pendaftaran/penghapusan peserta siswa per tahun pelajaran, serta input predikat (`Sangat Baik` / `Baik` / `Cukup` / `Kurang`) dan catatan pembina.
3. **Master Sesi & Master Ruang (`ExamSessionsMasterView`, `ExamRoomsView` + `examOperationsService`)**: Manajemen slot waktu sesi ujian (`HH:MM`) dan ruang/lab CBT beserta kapasitas kursi dan pengawas default.
4. **Atur Ruang / Sesi (`RoomSessionAllocationView` + `examOperationsService`)**: Distribusi otomatis berdasarkan kelas/jurusan yang mematuhi batas kapasitas setiap ruang×sesi dengan jaminan **nol duplikasi** (`UNIQUE(student_id, academic_year_id)`), plus penyesuaian manual per siswa dan aksi kosongkan plot.
5. **Nomor Peserta (`ParticipantNumbersView` + `examOperationsService`)**: Generator batch nomor peserta berbasis pola prefix + urutan zero-padded dengan jaminan unik per tahun pelajaran, dilengkapi edit manual per peserta.
6. **Alokasi Waktu & Token Ujian (`TimeAllocationView`, `ExamTokensView`)**: Pengelolaan durasi/jendela waktu jadwal menggunakan preset Master Sesi serta pusat pantau, salin, rotasi, dan tampilan proyektor layar penuh (*spotlight*) token ujian.
7. **Pengumuman (`AnnouncementsView` + `ActiveAnnouncementsBanner`)**: Pengelolaan pengumuman ujian dengan target peran (`ALL`, `peserta`, `guru`, `pengawas`, `operator`), jadwal tayang, status pin, serta banner aktif pada Dashboard Peserta Didik.
8. **Pusat Cetak (`PrintCenterView`)**: Pratinjau & cetak langsung Kartu Peserta (dilengkapi ruang, sesi, kursi, dan nomor peserta aktual), Daftar Hadir Peserta per jadwal & filter ruang, serta Berita Acara Pelaksanaan Ujian.
9. **Rekap Nilai Lintas Ujian (`GradeRecapView` + `examOperationsService`)**: Matriks agregasi nilai aktual lintas jadwal ujian yang membaca langsung `exam_results.total_score`, menghitung rata-rata, predikat, dan ketuntasan berdasarkan konfigurasi KKM di **Setting Rapor**, mendukung filter tahun/jurusan/kelas/mapel/jenis ujian, *teacher scoping* untuk Guru, serta ekspor Excel (`.xlsx`).
10. **Setting Rapor (`ReportSettingsView` + `schoolModulesService`)**: Konfigurasi KKM/KKTP default, bobot komponen penilaian (validasi ketat total wajib 100%), ambang predikat (`100 ≥ A > B > C ≥ 0`), identitas penandatanganan rapor, dan panel audit kesiapan sumber data aktual dari database.

---

## 5. Perubahan Database Additive (Migration v10)

Diterapkan melalui `server/db/migrations.ts` versi **10 (`phase9_menu_reorg_and_exam_ops`)** secara *additive* (`CREATE TABLE IF NOT EXISTS` & `CREATE INDEX IF NOT EXISTS`), idempoten, dan aman terhadap seluruh data produksi lama (tidak ada `DROP TABLE`, tidak ada `ALTER` destruktif, tidak ada reset database):

1. `extracurriculars` — Master ekstrakurikuler (FK ke `teachers`).
2. `student_extracurriculars` — Keanggotaan, predikat, dan catatan ekstrakurikuler siswa (`UNIQUE(extracurricular_id, student_id, academic_year_id)`).
3. `exam_time_sessions` — Master sesi waktu ujian (`code` unik, `start_time`, `end_time`).
4. `exam_rooms` — Master ruang/lab CBT (`code` unik, `capacity`, `default_supervisor_id` FK ke `supervisors`).
5. `exam_participant_assignments` — Pemetaan peserta ke ruang, sesi, nomor kursi, dan nomor peserta (`UNIQUE(student_id, academic_year_id)` serta partial unique index `idx_epa_unique_number` pada `(academic_year_id, participant_number)`).
6. `exam_announcements` — Pengumuman ujian ter-target peran (`target_role`, `priority`, `is_pinned`, `is_active`, rentang tanggal tayang).
7. `report_card_settings` — Parameter penilaian & identitas rapor per tahun pelajaran (`UNIQUE(academic_year_id)`).

Verifikasi produksi: `/api/health` melaporkan `"schemaVersion": 10` dan seluruh data produksi (`151` siswa aktif, `946` bank soal, `143` kelas/rombel, `468` mata pelajaran) tetap utuh 100%.

---

## 6. Matriks Hak Akses (RBAC) Frontend & Backend

Seluruh hak akses ditegakkan berlapis pada `Sidebar.tsx`, guard `VIEW_ROLE_ACCESS` di `App.tsx`, **dan** middleware `requireRoles([...])` di `server/routes/api.ts`:

| Modul / Endpoint | Admin / Super Admin | Operator | Guru | Pengawas | Peserta Didik |
| --- | :---: | :---: | :---: | :---: | :---: |
| Tahun Pelajaran (`/api/academic-years`) | CRUD + Aktifkan | CRUD + Aktifkan | Baca | Baca | Baca |
| Jurusan, Kelas, Siswa, Mapel | CRUD | CRUD | Baca (Mapel) | - | - |
| Ekstrakurikuler (`/api/extracurriculars`) | CRUD + Anggota | CRUD + Anggota | Baca | - | - |
| Guru & Pengawas (`/api/teachers`, `/api/supervisors`) | CRUD | Baca-saja | - | - | - |
| Jenis Ujian, Sesi, Ruang, Atur Ruang/Sesi, No. Peserta, Alokasi Waktu | CRUD / Eksekusi | CRUD / Eksekusi | Baca (Jenis Ujian) | Baca (Sesi/Ruang/Plot/No. Peserta) | - |
| Bank Soal & Jadwal | Penuh | Penuh | Sesuai kepemilikan mapel/bank | - | - |
| Token (`/api/exam-schedules/:id/refresh-token`) | Lihat + Rotasi | Lihat + Rotasi | - | Lihat + Rotasi | - |
| Pengumuman (`/api/announcements`) | CRUD | CRUD | Baca Feed Aktif | Baca Feed Aktif | Baca Feed Aktif |
| Cetak (Kartu, Daftar Hadir, Berita Acara) | Penuh | Penuh | - | Daftar Hadir & Berita Acara | - |
| Status Siswa, Hasil Ujian, Analisis Soal, Rekap Nilai | Penuh | Penuh | Terbatas jadwal/bank miliknya | Status Siswa | - |
| Setting Rapor (`/api/report-settings`) | Baca & Simpan | Baca-saja | Baca-saja | - | - |
| Sistem & Pengaturan (Dapodik, Akun, Backup, Reset, Audit) | Penuh | Sesuai RBAC existing | Ditolak (403) | Ditolak (403) | Ditolak (403) |

---

## 7. Hasil Pengujian Regresi & Automated Test Suite

- **Kompilasi Produksi (`vite build`)**: SUKSES (`compile_applet`).
- **Pemeriksaan Tipe TypeScript (`tsc --noEmit`)**: SUKSES tanpa error (`lint_applet`).
- **Suite Otomatis Phase 9 (`server/tests/phase9_menu_reorg_and_modules.test.ts`)**: **7/7 LULUS** pada SQLite terisolasi:
  1. Migration v10 idempoten & lolos `PRAGMA foreign_key_check`.
  2. CRUD Tahun Pelajaran, sinkronisasi `school_settings`, proteksi hapus tahun aktif.
  3. CRUD Ekstrakurikuler, pendaftaran anggota + predikat, penolakan RBAC non-berwenang (`403`).
  4. Master Sesi & Ruang, Auto-Allocation sesuai kapasitas tanpa duplikasi, keunikan Nomor Peserta, serta integrasi data Kartu Peserta.
  5. CRUD Pengumuman & pemfilteran feed aktif berdasarkan peran pengguna.
  6. Validasi ketat Setting Rapor (bobot ≠ 100% ditolak `400`, non-admin ditolak `403`) & Rekap Nilai teragregasi dari `exam_results` aktual.
  7. Backup & Restore JSON mempertahankan seluruh 7 tabel Phase 9 tanpa pelanggaran Foreign Key.
- **Regresi Penuh Seluruh Suite Existing (`server/tests/phase2_backend.test.ts` s.d. `phase9_menu_reorg_and_modules.test.ts`)**: **19/19 berkas uji LULUS (100%)**.

---

## 8. Hasil Verifikasi Browser (Playwright Headless Chromium)

Pengujian langsung dilakukan terhadap server berjalan (`http://localhost:3000`, `schemaVersion: 10`) pada resolusi desktop (`1440×900`) dan mobile (`390×844`):

- **Login Admin & Navigasi Seluruh 4 Kelompok Menu**: Seluruh 24 submenu target (`DATA UMUM`, `DATA UJIAN`, `PELAKSANAAN UJIAN`, `RAPOR`) serta kelompok `SISTEM & PENGATURAN` tampil rapi, dapat diperluas/diperkecil, terbuka dengan judul halaman & breadcrumb tepat, **0 console error**, **0 uncaught exception**, dan **0 failed HTTP request (`>= 400`)**.
- **Verifikasi Visual & Perbaikan Round 2**:
  - Memperbaiki duplikasi label semester pada dropdown & header kesiapan data (`TA 2026/2027 - Ganjil`) di `ReportSettingsView`, `GradeRecapView`, dan `AcademicYearsView`.
  - Memperbaiki pembungkusan teks (*wrapping*) badge status `Belum Lengkap` pada tabel `RoomSessionAllocationView` agar konsisten satu baris.
- **Verifikasi RBAC Peran Non-Admin (Guru Pengampu)**: Login sebagai `guru.tkj` hanya menampilkan menu yang diizinkan (menyembunyikan seluruh kelompok `SISTEM & PENGATURAN` serta menu administrasi ruang/token/pengawas).
- **Verifikasi Responsif Mobile (`390×844`)**: Laci navigasi mobile berfungsi lancar tanpa *horizontal overflow* atau pemotongan elemen.

---

## 9. Kompatibilitas Backup/Restore, Reset Data & Dapodik

- **`backupService.ts`**: Ke-7 tabel baru Phase 9 telah terdaftar pada ekspor JSON maupun urutan pemulihan *parent-to-child* yang aman terhadap relasi Foreign Key.
- **`resetService.ts`**: Opsi Reset C (Data Operasional Siswa & Kelas) dan Opsi Reset D (Reset Total Sistem) telah diperbarui agar membersihkan tabel anak Phase 9 dalam urutan FK-safe tanpa mengganggu pengaturan sekolah maupun konfigurasi Dapodik.
- **Dapodik & Graceful Shutdown**: Tidak ada perubahan destruktif pada modul sinkronisasi Dapodik maupun mekanisme *crash recovery* / *graceful shutdown* SQLite WAL.

---

## 10. Kesimpulan & Kesiapan Operasional

Reorganisasi menu **TKA SMK PROFESSIONAL — SMK AL-IHSAN KRIAN (NPSN 69990338)** pada Phase 9 telah selesai dan siap digunakan untuk operasional sekolah. Seluruh 4 kelompok navigasi CBT Garuda terintegrasi penuh dengan modul existing dan fitur baru berbasis database SQLite aktual, terlindungi oleh validasi input, audit log, serta penegakan RBAC frontend-backend, dan telah lulus pengujian build, lint, regresi 19 suite, serta verifikasi browser langsung.
