# PANDUAN STRUKTUR BASIS DATA (DATABASE GUIDE)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. IKHTISAR ARSITEKTUR DATABASE
Database CBT RAYZEN dirancang dengan standar RDBMS relasional yang memprioritaskan:
1. **Integritas Relasional Penuh**: Menegakkan *Foreign Keys*, *Unique Constraints*, dan *Cascading Actions*.
2. **Konkurensi Skala Tinggi**: Menggunakan engine SQLite v3 dengan mode **WAL (Write-Ahead Logging)**, memungkinkan ratusan komputer klien lab membaca soal secara serentak tanpa mengunci proses penulisan autosave jawaban.
3. **Migrasi Atomik Berversi**: Seluruh perubahan skema dikelola melalui tabel `migrations` yang dieksekusi di dalam transaksi aman (`BEGIN TRANSACTION ... COMMIT`).

Lokasi file database:
```
/data/tka_smk_pro.db
```

---

## 2. PENGATURAN PRAGMA INTI
Dikonfigurasi otomatis pada saat koneksi dibuat (`server/db/connection.ts`):
- `PRAGMA foreign_keys = ON;` : Menolak operasi insert/update/delete yang melanggar referensi foreign key.
- `PRAGMA journal_mode = WAL;` : Mengaktifkan Write-Ahead Logging untuk konkurensi multi-klien tanpa table locking.
- `PRAGMA synchronous = NORMAL;` : Optimalisasi I/O disk SSD dengan tetap menjamin ketahanan ACID.
- `PRAGMA temp_store = MEMORY;` : Menyimpan tabel sementara dan sorting di RAM untuk kecepatan maksimal.
- `PRAGMA busy_timeout = 15000;` : Menunggu hingga 15 detik jika terjadi konkurensi transaksi tulis simultan sebelum mengembalikan error.

---

## 3. RELASI & SKEMA TABEL LENGKAP

### A. Autentikasi & RBAC
- **`roles`**: Peran sistem (`admin`, `operator`, `guru`, `pengawas`, `peserta`).
- **`permissions`**: Daftar izin akses fitur per modul.
- **`role_permissions`**: Tabel relasi *many-to-many* antara peran dan izin.
- **`users`**: Entitas akun login:
  - `username` (UNIQUE, Indexed)
  - `password_hash` (scrypt 64-byte key)
  - `salt` (16-byte random salt)
  - `role_id` (FK -> `roles.id`)

### B. Master Institusi & Akademik
- **`school_settings`**: Data identitas satuan pendidikan (Nama Sekolah, NPSN, Jenjang, Alamat, Kepala Sekolah, Tahun Ajaran, Zona Waktu, `logo_url`, `favicon_url`).
- **`academic_years`**: Tahun ajaran dan semester aktif.
- **`departments`**: Program keahlian / jurusan (TKJ, RPL, DKV) dengan kolom `is_active`.
- **`classes`**: Rombongan belajar dengan FK ke `departments.id`, `homeroom_teacher_id` (FK -> `teachers.id`), dan `is_active`.
- **`subjects`**: Mata pelajaran dengan `group_type` (Muatan Kejuruan / Nasional), `teacher_id` (Guru Pengampu), dan `is_active`.
- **`students`**: Data peserta didik:
  - `nis` (UNIQUE), `nisn` (UNIQUE), `full_name`, `gender`, `class_id`, `department_id`, `user_id`.
  - Kolom profil: `birth_place`, `birth_date`, `address`, `phone`, `email`, `photo_url`.
- **`teachers`**: Data dewan guru pengampu mapel dengan kolom `is_active`.
- **`supervisors`**: Data pengawas ruang lab ujian dengan kolom `is_active`, `email`, dan `room_assignment`.

### C. Bank Soal & Butir Asesmen
- **`question_banks`**: Paket bank soal, kkm, bobot 5 tipe soal (`weight_pg`, `weight_pgk`, `weight_matching`, `weight_short`, `weight_essay`), pengelompokan (`academic_year_id`, `department_id`, `class_id`, `level`, `subject_id`, `teacher_id`), serta pelacakan progres & tinjauan (`target_questions`, `compilation_status`, `submitted_at`, `reviewed_at`, `reviewed_by`, `revision_notes`).
- **`questions`**: Butir soal asesmen:
  - `question_type` (1=PG, 2=PGK, 3=Menjodohkan, 4=Isian, 5=Esai).
  - `stimulus` (Teks narasi/studi kasus HTML).
  - `question_text` (Pertanyaan utama).
  - `answer_key` (Kunci jawaban string / JSON).
  - `media_url` (Lampiran gambar/ilustrasi butir soal opsional).
  - `points` (Bobot butir soal).
- **`question_options`**: Opsi pilihan jawaban A–E untuk tipe PG dan PGK.

### D. Mesin Ujian & Sesi Peserta (CBT Engine)
- **`exam_packages`**: Pengelompokan paket ujian induk (kode, judul, deskripsi, `is_active`).
- **`exam_schedules`**: Jadwal ujian, `exam_package_id`, waktu mulai & selesai, durasi menit, target kelas, shuffle questions, shuffle options, `show_results`, token aktif (`current_token`), serta status persetujuan (`created_by_teacher_id`, `approval_status`, `rejection_reason`).
- **`exam_sessions`**: Status sesi pengerjaan ujian siswa:
  - `status` (`NOT_STARTED`, `IN_PROGRESS`, `SUBMITTED`, `BLOCKED`).
  - `started_at`, `deadline_at`, `finished_at`.
  - `remaining_seconds` (authoritative).
  - `is_locked`, `reset_count`, `auto_submitted`.
  - `session_token`, `device_fingerprint`, `ip_address`.
  - `bank_config_snapshot_json` (Snapshot KKM dan bobot 5 tipe soal saat sesi ujian dimulai).
- **`student_answers`**: Rekaman lembar jawaban siswa:
  - `exam_session_id`, `question_id`, `student_id`.
  - `question_alias_number` (nomor urut acak per siswa).
  - `option_order_alias` (urutan opsi acak per siswa).
  - `question_snapshot_json` (Snapshot teks soal, stimulus, tipe, kunci, opsi jawaban, media, dan target menjodohkan agar perubahan bank soal tidak memengaruhi peserta aktif).
  - `student_answer` (jawaban siswa teks/JSON).
  - `is_doubtful` (penanda ragu-ragu 0/1).
  - `answer_version` (nomor versi optimistik penangkal out-of-order write).
  - `idempotency_key` (UUID unik pencegah duplikasi).
  - `is_correct`, `score_awarded`, `is_manually_graded`.
- **`exam_results`**: Rekapitulasi nilai akhir komposit:
  - `pg_score`, `pgk_score`, `matching_score`, `short_score`, `essay_score`, `total_score`, `is_passed`.
- **`exam_violations`**: Catatan riwayat audit integritas anti-cheat:
  - `event_type` (`TAB_SWITCH`, `WINDOW_BLUR`, `FULLSCREEN_EXIT`, `MULTIPLE_SESSION`).
  - `severity` (`INFORMATIONAL`, `WARNING`, `CRITICAL`).
  - `details`, `ip_address`, `created_at`.

### E. Audit & Cadangan
- **`audit_logs`**: Log administratif staf.
- **`backup_history`**: Riwayat pencadangan data dan checksum integritas berkas.

---

## 4. DAFTAR INDEKS PERFORMA
Indeks dibangun pada kolom-kolom pencarian frekuensi tinggi:
- `idx_users_username` on `users(username)`
- `idx_users_role` on `users(role_id)`
- `idx_students_nis` on `students(nis)`
- `idx_classes_dept` on `classes(department_id)`
- `idx_questions_bank` on `questions(question_bank_id)`
- `idx_options_question` on `question_options(question_id)`
- `idx_sessions_schedule` on `exam_sessions(exam_schedule_id)`
- `idx_sessions_schedule_status` on `exam_sessions(exam_schedule_id, status)`
- `idx_sessions_student` on `exam_sessions(student_id)`
- `idx_answers_session` on `student_answers(exam_session_id)`
- `idx_answers_session_question` on `student_answers(exam_session_id, question_id)`
- `idx_results_schedule` on `exam_results(exam_schedule_id)`
- `idx_exam_violations_session` on `exam_violations(exam_session_id)`
- `idx_qb_academic_year`, `idx_qb_department`, `idx_qb_class`, `idx_qb_teacher`, `idx_qb_status` on `question_banks`

---

## 5. SKEMA INTEGRASI DAPODIK (MIGRASI v6 & v7 — PHASE 7)

### A. Kolom Identitas Eksternal Aditif pada Tabel Master
Ditambahkan secara idempotent pada Migrasi v7 tanpa menghapus/membangun ulang tabel produksi:
- `school_settings`: `dapodik_school_id`, `dapodik_semester_id`, `dapodik_last_synced_at`
- `academic_years`: `dapodik_semester_id`
- `departments`: `dapodik_jurusan_id`, `dapodik_sync_status`, `dapodik_last_synced_at`
- `classes`: `dapodik_rombel_id`, `dapodik_jenis_rombel`, `dapodik_semester_id`, `dapodik_sync_status`, `dapodik_last_synced_at`
- `subjects`: `dapodik_subject_id` *(indeks non-unik karena beberapa mapel lokal dapat merujuk satu ID referensi Dapodik)*, `dapodik_sync_status`, `dapodik_last_synced_at`
- `students`: `dapodik_student_id`, `dapodik_rombel_id`, `dapodik_sync_status`, `dapodik_last_synced_at`
- `teachers`: `dapodik_ptk_id`, `nuptk`, `dapodik_sync_status`, `dapodik_last_synced_at`

### B. Tabel Khusus Integrasi Dapodik
- **`dapodik_configs`** *(Migrasi v6 — dikecualikan dari JSON Backup)*: Menyimpan host/port LAN, NPSN, semester, versi Dapodik, dan `token_encrypted` (`AES-256-GCM`).
- **`dapodik_sync_logs`** *(Migrasi v6)*: Riwayat ter-sanitasi hasil *probe*, *dry-run preview*, dan *apply sync* (bebas token & PII).
- **`dapodik_entity_mappings`** *(Migrasi v7)*: Registri pemetaan identitas (`MAPPED`, `PENDING`, `CONFLICT`, `MISSING_IN_DAPODIK`, `IGNORED`) dan metode pencocokan deterministik.
- **`dapodik_rombel_members`** *(Migrasi v7)*: Relasi keanggotaan `anggota_rombel` per semester (`ON DELETE SET NULL`).
- **`dapodik_pembelajaran`** *(Migrasi v7)*: Daftar pembelajaran aktif sekolah dari `getRombonganBelajar` yang menandai mapel aktif sekolah (`is_active_in_school = 1`).
- **`dapodik_subject_references`** *(Migrasi v7)*: Katalog terisolasi untuk ribuan referensi nasional `getMataPelajaran` (~5.544 record) agar tidak mencemari master `subjects` TKA.
- **`dapodik_pending_master_records`** *(Migrasi v7)*: Antrean siswa dan GTK Dapodik berstatus `AWAITING_MANUAL_ACCOUNT` untuk pembuatan akun manual oleh Operator (kebijakan 0 auto-create `users`).

### C. Partial UNIQUE Indexes Anti-Duplikasi (Aman terhadap `NULL`)
- `idx_students_dapodik_id_unique` on `students(dapodik_student_id) WHERE dapodik_student_id IS NOT NULL`
- `idx_teachers_dapodik_ptk_id_unique` on `teachers(dapodik_ptk_id) WHERE dapodik_ptk_id IS NOT NULL`
- `idx_teachers_nuptk_unique` on `teachers(nuptk) WHERE nuptk IS NOT NULL AND TRIM(nuptk) != ''`
- `idx_classes_dapodik_rombel_id_unique` on `classes(dapodik_rombel_id) WHERE dapodik_rombel_id IS NOT NULL`
- `idx_departments_dapodik_jurusan_id_unique` on `departments(dapodik_jurusan_id) WHERE dapodik_jurusan_id IS NOT NULL`
- `idx_academic_years_dapodik_semester_unique` on `academic_years(dapodik_semester_id) WHERE dapodik_semester_id IS NOT NULL`

---

## 6. SKEMA E-LEARNING, MULTI-JENJANG, PENILAIAN & CLOUDFLARE (MIGRASI v11 — v9.2.0)

Migrasi `v11` (`phase9_2_elearning_multilevel_favicon_cloudflare`) bersifat **aditif dan idempoten**, menambahkan kolom & tabel baru tanpa mengubah atau menghapus tabel CBT v1–v10:

### A. Kolom Aditif pada `school_settings`
- `education_level` (`SD`, `MI`, `SMP`, `MTs`, `SMA`, `MA`, `SMK`, `LAINNYA`)
- `institution_type` (`NEGERI`, `SWASTA`)
- `curriculum` (mis. `Kurikulum Merdeka`)
- `favicon_url` (path aktif favicon, default `/favicon.svg`)
- `favicon_updated_at` (timestamp untuk cache-busting `?v=`)

### B. Tabel E-Learning & Pembelajaran
- **`elearning_settings`**: Kebijakan global aktivasi modul, akses portal guru & siswa, whitelist ekstensi lampiran, batas ukuran file (MB), kategori materi, dan jenis tugas.
- **`lesson_schedules`**: Jadwal pelajaran per tahun pelajaran, semester, kelas, mapel, guru, hari (`1`–`7`), jam mulai/selesai, dan ruang.
- **`learning_materials`**: Materi ajar (judul, deskripsi, konten HTML tersanitasi, kategori, tautan video, status `DRAFT`/`PUBLISHED`/`ARCHIVED`, penjadwalan).
- **`learning_attachments`**: Metadata lampiran privat yang menunjuk berkas fisik pada `data/elearning_files/` (terkait materi atau pengumpulan tugas).
- **`material_read_receipts`**: Pelacakan progres baca siswa per materi (`UNIQUE(material_id, student_id)`).
- **`assignments`**: Tugas kelas (instruksi, jenis tugas, tenggat waktu, skor maksimal, izin keterlambatan, kontrol rilis nilai).
- **`assignment_submissions`**: Pengumpulan tugas siswa (jawaban teks, status `SUBMITTED`/`LATE`/`GRADED`, skor, umpan balik guru, waktu penilaian).
- **`student_attendance`**: Kehadiran harian siswa per kelas, mapel (opsional), dan tanggal (`HADIR`, `IZIN`, `SAKIT`, `ALPHA`).
- **`teacher_notes`**: Catatan guru untuk siswa/kelas dengan kontrol visibilitas ketat (`INTERNAL` vs `STUDENT_VISIBLE`).

### C. Tabel Penilaian, Integrasi CBT & Rapor
- **`assessment_policies`**: Kebijakan KKM/KKTP & bobot komponen nilai (Tugas, Harian, Ujian CBT, Praktik, Proyek, custom) default maupun per mapel.
- **`assessment_indicators`**: Indikator rentang nilai, predikat (`A`–`D`), dan deskripsi capaian per mapel/tingkat.
- **`grade_entries`**: Entri nilai terpadu (`HARIAN`, `TUGAS`, `UJIAN_CBT`, `PRAKTIK`, `PROYEK`), mencatat `source_exam_schedule_id` (anti-duplikasi impor CBT), `is_released`, dan status kunci `is_finalized`.
- **`grade_entry_history`**: Jejak audit perubahan skor (nilai lama, nilai baru, pengubah, alasan, waktu).
- **`report_card_notes`**: Catatan wali kelas & ringkasan semester untuk kompilasi **Data Rapor**.

### D. Tabel Koneksi Publik
- **`cloudflare_settings`**: Menyimpan URL publik HTTPS Cloudflare Tunnel, catatan operasional, status & waktu uji koneksi terakhir (tanpa menyimpan token/rahasia).
