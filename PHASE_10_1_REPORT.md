# PHASE 10.1 REPORT — PUBLIC REPOSITORY READINESS, SECURITY & PRIVACY HARDENING

**Product:** CBT RAYZEN v1.0.0 *(Internal Engine v9.3.0)*  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)  
**License:** ZENPRO Education License — Version 1.1 (2026)  
**Official ZENPRO Contact:** WhatsApp `0895327630045` (`https://wa.me/62895327630045`)  
**Previous Phase:** Phase 10.0A — Database & Test Safety Hardening  
**Final Status:** **COMPLETE WITH MANUAL ACTION REQUIRED** *(seluruh hardening kode, privasi, lockfile, dokumentasi, test 26/26, lint, dan build lulus 100%; namun direktori `.git` belum diinisialisasi di workspace ini sehingga verifikasi staging/history Git eksternal serta tinjauan pemeliharaan advisory `xlsx@0.18.5` wajib dilakukan manual sebelum publikasi GitHub)*

---

## 1. Ringkasan Eksekutif

Phase 10.1 menyelesaikan audit menyeluruh dan pengerasan kesiapan repositori publik untuk **CBT RAYZEN v1.0.0** tanpa membangun ulang aplikasi, tanpa mengubah arsitektur inti, tanpa mengubah identitas resmi produk/lisensi/WhatsApp ZENPRO, dan **tanpa menyentuh satu byte pun dari database produksi `data/tka_smk_pro.db`**.

---

## 2. Verifikasi Keselamatan Database Produksi (Before vs After)

| Metrik | Baseline Sebelum Phase 10.1 | Setelah Phase 10.1 (Read-Only Check) | Status |
| :--- | :--- | :--- | :--- |
| Berkas Database | `data/tka_smk_pro.db` | `data/tka_smk_pro.db` | **IDENTIK** |
| Ukuran Berkas | `737.280 bytes` | `737.280 bytes` | **IDENTIK** |
| SHA-256 | `36ae39ef16c263be9cfbf9e26f01c0cb8ba1d1c46818785d2c7fd9e4793c4da0` | `36ae39ef16c263be9cfbf9e26f01c0cb8ba1d1c46818785d2c7fd9e4793c4da0` | **IDENTIK (0 PERUBAHAN)** |
| `PRAGMA integrity_check` | `ok` | `ok` | **PASS** |
| `PRAGMA foreign_key_check` | `0 errors` | `0 errors` | **PASS** |
| Profil Sekolah Lokal | `SMK AL IHSAN KRIAN` (`NPSN 69990338`, `CBT RAYZEN`) | `SMK AL IHSAN KRIAN` (`NPSN 69990338`, `CBT RAYZEN`) | **UTUH** |
| Row Counts Utama | `users: 7, students: 3, teachers: 1, classes: 4, subjects: 3, question_banks: 1, questions: 6, exam_schedules: 1` | `users: 7, students: 3, teachers: 1, classes: 4, subjects: 3, question_banks: 1, questions: 6, exam_schedules: 1` | **UTUH** |

---

## 3. Pengamanan Seeder, Instalasi Baru & Penghapusan Sandi Hardcoded

1. **Seeder Demo Default OFF (`server/db/seeder.ts`):**
   - Menambahkan `isDemoSeedingEnabled(options)` yang bernilai `false` untuk nilai tidak disetel, kosong, `false`, `0`, `1`, `yes`, atau nilai tidak valid; dan hanya aktif bila `options.seedDemoData === true` atau `process.env.SEED_DEMO_DATA === 'true'` (case-insensitive).
   - Pada database baru (default OFF), hanya data inti (`roles`, `permissions`, `role_permissions`, `school_settings` netral `'Satuan Pendidikan'` / `npsn: '-'` / `application_name: 'CBT RAYZEN'`, dan `academic_years`) yang dibuat dengan **0 akun pengguna** sehingga **First-Run Setup Wizard** otomatis tampil untuk membuat Super Admin pertama dengan sandi kuat pilihan sekolah.
   - Bila `SEED_DEMO_DATA=true` tanpa `DEMO_SEED_PASSWORD`, seeder menghasilkan sandi acak kriptografis 16 karakter (`crypto.randomBytes`) dengan `must_change_password = 1`, serta menggunakan data persona, email (`*@example.test`), dan nomor telepon (`080000000000`) 100% sintetis.
   - Database produksi eksisting tidak pernah ditimpa.
2. **Penghapusan Sandi Fallback Statis (`server/services/academicService.ts`):**
   - Menghapus fallback `'Siswa2026!'`, `'Guru2026!'`, `'Pengawas2026!'` pada pembuatan dan reset akun siswa, guru, serta pengawas; digantikan generator sandi sementara acak kuat (`crypto.randomBytes`) dengan `must_change_password = 1`.
3. **Isolasi Kredensial Uji (`server/tests/helpers/testDbHarness.ts` & legacy suites):**
   - Seluruh kredensial uji terisolasi hanya aktif di bawah `NODE_ENV=test` + `CBT_DB_MODE=test` terhadap database `/tmp` sementara; kode produksi tidak lagi memuat sandi hardcoded.

---

## 4. Audit Privasi, Penghapusan Kebocoran & Sanitasi Data Sekolah

Detail lengkap terdokumentasi di [`docs/PUBLIC_DATA_PRIVACY_AUDIT.md`](./docs/PUBLIC_DATA_PRIVACY_AUDIT.md):
- **Kebocoran Kritis Dihapus:** `public/assets/aistudio/dapodik_contract_probe_69990338_1794898494220_dcba13d6.json` (memuat IP LAN live `192.168.1.55`, nama GTK nyata `ANISAH DIANAH`, dusun, situs sekolah, dan statistik aktual dalam direktori statis `public/`) telah **dihapus permanen** dan diblokir via `.gitignore` (`public/assets/aistudio/`).
- **UI & Layanan Disanitasi:** `AppSettingsContext.tsx`, `TeachersSupervisorsView.tsx`, `StudentsView.tsx`, `UsersView.tsx`, `DapodikIntegrationView.tsx`, `DapodikSyncTab.tsx`, `ExamAttendanceModal.tsx`, `importExportService.ts`, `dapodikSyncService.ts`, `schoolModulesService.ts`, dan `scripts/phase7_7_live_cutover_preflight.ts` telah dinetralkan dari prefill sandi, nama/telepon/email/NIP sekolah hardcoded, serta NPSN statis.
- **Zero-Leak Grep Scan Akhir:** 0 kemunculan `192.168.1.55`, `192.168.1.98`, `192.168.1.100`, `ANISAH DIANAH`, `Syahroni`, `skalian`, `smkalihsan`, `8971234`, `AdminTKA2026!`, `Operator2026!`, `Guru2026!`, `Pengawas2026!`, dan `Siswa2026!` pada seluruh kode sumber produksi (`src/`, `server/` non-test, `scripts/`) dan panduan dokumentasi aktif.

---

## 5. Penguatan Keamanan HTTP, Autentikasi Asinkron & Rate Limiting

- **Header Keamanan HTTP (`server.ts`, `server/services/rateLimitUtils.ts`):**
  - Menambahkan `Permissions-Policy`, `Content-Security-Policy` (ketat di produksi tanpa `unsafe-eval`, adaptif di mode dev Vite), serta `Strict-Transport-Security` yang hanya aktif pada koneksi HTTPS (`req.secure` atau `x-forwarded-proto: https`) agar akses LAN HTTP lokal tetap berjalan normal.
  - Menambahkan dukungan `TRUST_PROXY` (default `'loopback'`) di `.env.example` dan `server.ts`.
- **Hashing & Verifikasi `scrypt` Asinkron (`server/services/authService.ts`, `server/routes/api.ts`):**
  - Menambahkan `hashPasswordAsync`, `verifyPasswordAsync`, `authenticateAsync`, dan `changeOwnPasswordAsync` berbasis `crypto.scrypt` asinkron (kompatibel 100% dengan hash sandi lama), plus pembersihan otomatis sesi kedaluwarsa saat `activeSessions.size >= 5000`.
  - Endpoint `/api/auth/login` dan `/api/auth/change-password` kini menggunakan alur asinkron non-blocking.
- **Bounded Sliding-Window Rate Limiter (`server/services/rateLimitUtils.ts`, `server/routes/api.ts`):**
  - Mengganti `Map` tanpa batas pada limiter login dan token CBT dengan `BoundedSlidingWindowLimiter` (TTL otomatis + batas `maxKeys` + eviksi LRU) dengan lapisan ganda per `ip:username` dan per `ip`.

---

## 6. Penyelarasan `.gitignore`, Dependensi, Lockfile & Lisensi Pihak Ketiga

- **`.gitignore`:** Diperkuat untuk melindungi `.env*` (kecuali `.env.example`), `data/*.db*`, `data/backups/`, `data/elearning_files/`, `uploads/*` (dengan `.gitkeep` untuk menjaga struktur folder), `.aistudio/`, `.playwright-cli/`, `public/assets/aistudio/`, `logs/`, `*.key`, `*.pem`, tangkapan layar, video, dan ekspor lokal.
- **`package.json` & Standarisasi npm:**
  - `"name"` diperbarui menjadi `"cbt-rayzen"` dan ditambahkan `"engines": { "node": ">=22.5.0" }`.
  - Menghapus `bun.lock` serta menghapus `devDependencies` bermasalah/tidak terpakai: `autoprefixer` (tidak dipakai Tailwind CSS v4) dan `esbuild@^0.25.0` (sebelumnya menyebabkan error `ERESOLVE` pada `npm install` karena konflik peer dependency dengan `vite@8.3.5` dan `tsx@4.23.15`).
  - Menghasilkan `package-lock.json` (`lockfileVersion: 3`) yang tersinkron penuh (**195 paket terkunci**, 12 direct runtime deps, 6 direct dev deps, 0 konflik `ERESOLVE`).
- **Hasil Aktual `npm audit`:**
  - `Critical: 0`, `High: 1`, `Moderate: 0`, `Low: 0` (`total: 1`).
  - Satu-satunya temuan adalah `xlsx@0.18.5` (`GHSA-4r6h-8v6p-xvw6` Prototype Pollution & `GHSA-5pgg-2g8v-p4x9` ReDoS, `fixAvailable: false` di npm publik). Dimasukkan secara jujur ke `SECURITY.md`, `docs/THIRD_PARTY_LICENSES.md`, dan `docs/GITHUB_RELEASE_CHECKLIST.md` bersama mitigasi aktif (hanya rute impor/ekspor terautentikasi Admin/Operator/Guru) dan rencana migrasi pustaka spreadsheet.
- **Inventaris Lisensi Pihak Ketiga (`docs/THIRD_PARTY_LICENSES.md`):** Diregenerasi dari metadata aktual 195 paket `package-lock.json` (`MIT: 164`, `Apache-2.0: 12`, `BSD-2-Clause: 5`, `ISC: 5`, `BSD-3-Clause: 3`, `MPL-2.0: 2`, `0BSD: 1`, `BSD: 1`, `(MIT OR GPL-3.0-or-later): 1`, `(MIT AND Zlib): 1`).

---

## 7. Konsistensi Dokumentasi, Tata Kelola & Identitas Resmi ZENPRO

- **`LICENSE`, `COPYRIGHT`, `docs/ZENPRO_EDUCATION_LICENSE.md`:** Utuh 100% — **ZENPRO Education License Version 1.1 (2026)**, `© 2026 Maher Zen. All Rights Reserved.`, WhatsApp resmi `0895327630045` (tidak diubah menjadi MIT/OSI open-source).
- **`README.md` & `CHANGELOG.md`:** Menghapus referensi usang menu Admin *Promosi & Kontak ZENPRO* (yang sudah dihapus di Phase 9.5), mendokumentasikan default `SEED_DEMO_DATA=false`, standar npm, serta riwayat lengkap Phase 9.3–10.1.
- **Dokumen Tata Kelola Baru:** `SECURITY.md`, `CONTRIBUTING.md`, `docs/PUBLIC_DATA_PRIVACY_AUDIT.md`, `docs/GITHUB_RELEASE_CHECKLIST.md`.
- **19 Panduan Operasional Diselaraskan ke CBT RAYZEN v1.0.0:** `ADMIN_GUIDE.md`, `API_DOCUMENTATION.md`, `BACKUP_RESTORE_GUIDE.md`, `CLOUDFLARE_TUNNEL_GUIDE.md`, `COMMERCIAL_LICENSING_DESIGN.md`, `DAPODIK_INTEGRATION_GUIDE.md`, `DATABASE_GUIDE.md`, `INSTALLATION_GUIDE.md`, `LAN_DEPLOYMENT_GUIDE.md`, `ROUTE_STRUCTURE.md`, `SECURITY_GUIDE.md`, `STUDENT_GUIDE.md`, `SUPERVISOR_GUIDE.md`, `TEACHER_GUIDE.md`, `TROUBLESHOOTING.md`, `UI_COMPONENTS.md`, `UI_DESIGN_SYSTEM.md`, `USER_GUIDE.md`, dan `docs/SERVER_REQUIREMENTS.md`.

---

## 8. Hasil Verifikasi Pengujian, Lint, Build & Checksum Rilis

| Pemeriksaan | Perintah | Hasil Aktual |
| :--- | :--- | :--- |
| Full Isolated Test Suite | `npm test` | **PASS — 26/26 suites, 203/203 tests, 0 fail, 0 skip (89.48s)** |
| Phase 10.1 Public Readiness Suite | `server/tests/phase10_1_public_readiness.test.ts` | **PASS — 7/7 tests** |
| Database Safety Guard Suite | `server/tests/phase10_0a_database_safety.test.ts` | **PASS — 100%** |
| Permanent ZENPRO Identity Suite | `server/tests/phase9_5_permanent_zenpro.test.ts` | **PASS — 5/5 tests** |
| TypeScript Type Check | `npm run lint` (`tsc --noEmit`) | **PASS — 0 errors** |
| Production Build | `npm run build` (`vite build`) | **PASS — clean build** |
| Release Checksums | `npx --yes tsx scripts/generate_release_checksums.ts` | **PASS — `SHA256SUMS.txt` diregenerasi (tanpa DB/backup/rahasia)** |

---

## 9. Tindakan Manual yang Masih Diperlukan Sebelum `git push`

1. **Inisialisasi & Audit Staging Git:** Workspace ini tidak memiliki folder `.git`. Maintainer wajib menjalankan `git init` / `git status --ignored` secara lokal untuk memverifikasi nol file sensitif sebelum commit pertama (lihat [`docs/GITHUB_RELEASE_CHECKLIST.md`](./docs/GITHUB_RELEASE_CHECKLIST.md)).
2. **Audit Riwayat Repo Eksternal (Bila Ada):** Jika mempublikasikan ke repo GitHub yang sudah memiliki riwayat commit lama, periksa riwayat atas berkas `data/`, `.env`, dan `public/assets/aistudio/` sebelum mengubah ke publik dan rotasi token Dapodik bila pernah tercatat.
3. **Pemeliharaan Lanjutan `xlsx@0.18.5`:** Advisory `npm audit` (1 high, `fixAvailable: false` di npm publik) telah dimitigasi dan didokumentasikan; rencanakan migrasi pustaka spreadsheet pada rilis pemeliharaan berikutnya.
