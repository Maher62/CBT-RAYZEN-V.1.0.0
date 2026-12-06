# ROUTE & VIEW ARCHITECTURE
## CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

Aplikasi CBT RAYZEN menggunakan arsitektur Single Page Application (SPA) reaktif berbasis React 19 dan TypeScript, yang didukung state routing internal terpusat melalui `src/App.tsx`. Seluruh modul terhubung langsung dengan REST API backend via `src/services/api.ts`.

---

## 1. ROUTE MAP & ROLE MAPPING

| View Identifier | Komponen Tampilan | Hak Akses Peran (Roles) | Deskripsi Fungsional |
| :--- | :--- | :--- | :--- |
| `login` | `LoginView` | Publik / Unauthenticated | Halaman masuk dengan animasi koneksi digital, proteksi brute-force, dan otentikasi scrypt. |
| `dashboard` | Multi-Dashboard Resolver | Semua Peran | Menampilkan salah satu dari 5 dashboard khusus: `AdminDashboard`, `OperatorDashboard`, `TeacherDashboard`, `ProctorDashboard`, atau `StudentDashboard`. |
| `students` | `StudentsView` | Administrator, Operator | Manajemen data induk peserta didik, NIS/NISN, kelas, jurusan SMK, dan status keaktifan. |
| `classes` | `ClassesView` | Administrator, Operator | Manajemen rombongan belajar (Rombel), tingkatan (X, XI, XII), dan konsentrasi keahlian. |
| `subjects` | `SubjectsView` | Administrator, Operator, Guru | Manajemen mata pelajaran umum dan kejuruan satuan pendidikan. |
| `question-banks` | `QuestionBanksView` | Administrator, Operator, Guru | Bank Soal standar dengan penampil & editor 5 tipe soal asesmen (PG, PGK, Jodohkan, Isian, Esai). |
| `exam-schedules` | `ExamSchedulesView` | Administrator, Operator, Guru | Manajemen jadwal ujian, alokasi waktu, target kelas, aktivasi, dan token pengawas. |
| `proctor-monitor` | `ProctorMonitorView` | Administrator, Operator, Pengawas | Monitoring real-time pengawasan ruang ujian, auto-refresh 8 detik, unlock session, dan paksa selesai. |
| `results` | `ResultsView` | Administrator, Operator, Guru | Rekapitulasi perolehan nilai peserta ujian dengan indikator kelulusan KKM mata pelajaran. |
| `item-analysis` | `ItemAnalysisView` | Administrator, Operator, Guru | Analisis psikometri butir soal: Tingkat Kesukaran ($P$) dan Daya Pembeda ($D$) empiris. |
| `exam-portal` | `StudentExamPortalView` | Peserta (Siswa) | Ruang ujian siswa dengan countdown timer server, pencegahan tab blur, tombol ragu-ragu, dan palet soal. |
| `users` | `UsersView` | Administrator | Manajemen akun pengguna aplikasi, hak akses, email, telepon, dan status aktif. |
| `backup-restore` | `BackupRestoreView` | Administrator | Pencadangan dan pemulihan basis data SQLite dengan verifikasi checksum SHA-256. |
| `audit-logs` | `AuditLogsView` | Administrator | Log jejak audit keamanan seluruh aktivitas sistem, IP address, dan timestamp. |
| `school-settings` | `SchoolSettingsView` | Administrator | Pengaturan identitas sekolah, alamat, kepala sekolah, tahun ajaran aktif, dan zona waktu. |

---

## 2. DATA SYNCHRONIZATION & STATE FLOW

1. **Autentikasi**:
   - `POST /api/auth/login` memvalidasi kredensial dan mengembalikan token session serta data user & role.
   - Session disimpan pada `localStorage` dan diinject via header `Authorization: Bearer <token>` pada setiap panggilan API.
   - Saat sesi berakhir atau 401 Unauthorized diterima, `AuthContext` otomatis membersihkan token dan mengarahkan kembali ke halaman login.
2. **Ujian Siswa (Exam Room Execution)**:
   - Siswa memasukkan token jadwal pada `StudentExamPortalView`.
   - `POST /api/cbt/session/start` menginisiasi sesi ujian dan mengembalikan daftar butir soal yang telah diacak per-siswa (Fisher-Yates) beserta sisa detik timer otoritatif server.
   - Setiap pilihan jawaban atau perubahan status ragu-ragu otomatis disimpan via `POST /api/cbt/session/save-answer` (Autosave).
   - Pengawas memantau kemajuan secara berkala melalui `GET /api/cbt/proctor/live-sessions?schedule_id=<id>`.
   - Siswa mengonfirmasi selesai via `POST /api/cbt/session/finalize` yang langsung memicu perhitungan skor instan via `scoringService.ts`.
