# Changelog — CBT RAYZEN (by ZENPRO for Education)

Seluruh riwayat pengembangan produk dipertahankan secara utuh dan transparan dari baseline internal sebelumnya hingga rilis resmi **CBT RAYZEN v1.0.0**.

`© 2026 Maher Zen. All Rights Reserved.`

---

## CBT RAYZEN v1.0.0 (Internal Application Engine v9.3.0) — 2026

**Rilis Resmi Identitas Produk Independen — by ZENPRO for Education**

### Phase 10.4 — Perbaikan Instalasi Windows Laragon & Cross-Platform Native Binding (`package-lock.json`)
- **Resolusi Kegagalan Build Windows (`Cannot find native binding`):** Mengidentifikasi akar masalah pada `package-lock.json` sebelumnya yang dihasilkan dari `node_modules` khusus Linux x64 (158/187 entri tanpa URL `resolved` dan 53 `optionalDependencies` lintas-platform hilang, termasuk `@rolldown/binding-win32-x64-msvc`, `@tailwindcss/oxide-win32-x64-msvc`, `lightningcss-win32-x64-msvc`, dan `@typescript/typescript-win32-x64`).
- **Regenerasi Lockfile Lintas-Platform Bersih (Opsi 1):** Meregenerasi `package-lock.json` secara bersih dari registry npm sehingga seluruh 242 entri (termasuk 100% binding opsional Windows x64 & Linux x64/ARM64/musl) tercatat lengkap dengan `resolved`, `integrity` SHA-512, serta filter `os`/`cpu` (`0 vulnerabilities` pada `npm audit`, tanpa mengubah bundler maupun arsitektur aplikasi).
- **Penyelarasan `engines.node` & Guard Regresi Otomatis:** Menyelaraskan `engines.node` ke `>=22.12.0` (sesuai syarat Vite 8 / Rolldown 1 / Node.js 22 LTS), menambahkan uji regresi lockfile lintas-platform pada `phase10_1_public_readiness.test.ts` (Test #11), serta memperbarui `INSTALLATION_GUIDE.md`, `docs/THIRD_PARTY_LICENSES.md`, dan `PHASE_10_4_REPORT.md`.

### Phase 10.3 — Perbaikan Kompatibilitas Framing Google AI Studio Preview
- **Resolusi Regresi CSP `frame-ancestors` Phase 10.1:** Menambahkan sanitasi origin HTTPS ketat (`sanitizeFrameAncestors`), verifikasi lingkungan Preview (`isVerifiedAiStudioPreviewEnvironment`), dan kebijakan framing berbasis lingkungan (`resolveFramingSecurityPolicy`) di `server/services/rateLimitUtils.ts` dan `server.ts`.
- **Proteksi Produksi & Dev Lokal Tetap Mutlak:** Mode produksi (`NODE_ENV=production`) dan pengembangan lokal biasa tetap mewajibkan `frame-ancestors 'self'` serta `X-Frame-Options: SAMEORIGIN`, dan mengabaikan `CSP_FRAME_ANCESTORS` maupun `APP_URL`.
- **Kompatibilitas Preview Non-Produksi Terverifikasi:** Hanya pada lingkungan Preview Google AI Studio non-produksi terverifikasi, Express mengizinkan `https://aistudio.google.com` dan `https://makersuite.google.com` dalam satu header CSP aplikasi dan meniadakan `X-Frame-Options: SAMEORIGIN`, sementara nilai tidak valid/wildcard/HTTP/injeksi direktif otomatis ditolak (*fail closed*).

### Phase 10.2 — Resolusi Advisory Keamanan XLSX & Penguatan Keamanan Spreadsheet
- **Penghapusan Penuh `xlsx@0.18.5` (`npm audit`: `0 vulnerabilities`):** Menghapus permanen dependensi SheetJS lama yang memiliki advisory HIGH (`GHSA-4r6h-8v6p-xvw6` Prototype Pollution & `GHSA-5pgg-2g8v-p4x9` ReDoS) beserta 8 dependensi transitifnya dari `package.json` dan `package-lock.json`.
- **Engine OOXML (`.xlsx`) & CSV (`.csv`) Native Terproteksi:** Mengimplementasikan `server/services/spreadsheetEngine.ts` berbasis `fflate@0.8.3` (MIT, 0 dependensi) dan `saxen@12.0.1` (MIT, 0 dependensi) dengan validasi magic bytes, penolakan `.xls` OLE2 / `.xlsm` / makro VBA (`vbaProject.bin`) / `externalLinks` / XXE (`<!DOCTYPE`/`<!ENTITY>`) / ZIP bomb / Zip-Slip / Prototype Pollution, penonaktifan eksekusi formula saat baca, netralisasi formula injection otomatis saat tulis, dan batas sumber daya ketat.
- **Migrasi Menyeluruh & Penguatan Endpoint:** Memigrasikan seluruh 5 layanan backend (`importExportService`, `examOperationsService`, `assessmentService`, `studentPortalService`, `elearningService`), memperketat seluruh endpoint impor/ekspor di `server/routes/api.ts` (dekode base64 berbatas ukuran, `HTTP 413`, `X-Content-Type-Options: nosniff`, sanitasi `Content-Disposition`), memperbarui filter format unggahan UI ke `.xlsx` (dan `.csv` untuk siswa), serta menambahkan suite uji `phase10_2_spreadsheet_security.test.ts` dan dokumentasi `docs/XLSX_SECURITY_HARDENING.md`.

### Phase 10.1 — Kesiapan Repositori Publik, Penguatan Keamanan & Audit Privasi
- **Default Aman Instalasi Baru (`SEED_DEMO_DATA=false`):** Seeder demo kini nonaktif secara default. Database baru selalu memulai dari profil sekolah netral tanpa akun/sandi bawaan sehingga **First-Run Setup Wizard** aktif untuk membuat Super Admin pertama dengan sandi kuat pilihan sekolah.
- **Penghapusan Sandi Hardcoded & Generator Sandi Acak:** Menghapus sandi statis bawaan pada `seeder.ts` maupun `academicService.ts` (pembuatan/reset akun siswa, guru, pengawas kini menghasilkan sandi sementara acak kuat berbasis `crypto.randomBytes` dengan `must_change_password = 1`).
- **Audit Privasi & Sanitasi Data Publik:** Menghapus berkas artefak probe Dapodik live (`public/assets/aistudio/...`) yang terekspos di direktori statis, menetralkan placeholder/fallback data sekolah pribadi pada kode sumber dan panduan operasional, serta memperkuat `.gitignore` untuk melindungi database produksi, backup, file e-learning, uploads, `.env*`, dan artefak uji.
- **Penguatan Keamanan HTTP, Autentikasi & Rate Limiter:** Menambahkan header `Content-Security-Policy`, `Permissions-Policy`, dan `Strict-Transport-Security` (khusus HTTPS / `x-forwarded-proto: https`); menambahkan `TRUST_PROXY` (`loopback` default); mengupgrade verifikasi sandi `scrypt` login ke mode asinkron non-blocking (`authenticateAsync` / `verifyPasswordAsync`); serta memperketat pembatas laju login & token CBT menggunakan `BoundedSlidingWindowLimiter` dengan batas kunci maksimum dan pembersihan TTL otomatis.
- **Penyelarasan Dependensi & Dokumentasi Tata Kelola:** Standarisasi package manager ke **npm** (`package-lock.json`, penghapusan `bun.lock`, pembersihan `autoprefixer` dan `esbuild@^0.25.0` yang tidak terpakai/konflik), pembaruan `docs/THIRD_PARTY_LICENSES.md`, serta penambahan `SECURITY.md`, `CONTRIBUTING.md`, `docs/PUBLIC_DATA_PRIVACY_AUDIT.md`, `docs/GITHUB_RELEASE_CHECKLIST.md`, dan suite uji `phase10_1_public_readiness.test.ts`.

### Phase 10.0A — Pengamanan Database Produksi & Isolasi Test Suite
- Implementasi lapisan pengaman multi-lapis (`server/db/safetyGuard.ts`, `server/tests/helpers/testDbHarness.ts`, `scripts/run_safe_tests.ts`) yang menolak eksekusi test terhadap database produksi (`data/tka_smk_pro.db`) dengan hard-fail.
- Migrasi seluruh test suite agar menggunakan database SQLite sementara terisolasi di `/tmp` dengan pembersihan otomatis (`docs/TEST_DATABASE_SAFETY.md`).

### Phase 9.5 — Identitas ZENPRO Permanen & Pesan Donasi Sukarela
- Penetapan identitas resmi **CBT RAYZEN — ZENPRO for Education**, nomor WhatsApp resmi **0895327630045** (`https://wa.me/62895327630045`), dan pesan dukungan/donasi sukarela secara permanen pada konstanta terpusat kode sumber (`src/config/productIdentity.ts` & `server/config/productIdentity.ts`).
- Penghapusan menu dan konfigurasi Admin *Promosi & Kontak ZENPRO* (`ZenproAdminConfigView.tsx`) agar konten resmi tidak dapat diubah dari panel Admin, sambil menjaga popup khusus Admin (cooldown server minimal 60 menit) dan halaman **Tentang Aplikasi** tetap aktif, transparan, dan tidak mengganggu ujian.

### Phase 9.4 — ZENPRO Education License v1.1 & Integrasi Kontak Resmi
- Penyempurnaan teks kanonis **ZENPRO Education License Version 1.1 (2026)** (`/LICENSE`, `/COPYRIGHT`, `docs/ZENPRO_EDUCATION_LICENSE.md`) yang memperjelas hak penggunaan yayasan, modifikasi internal, pemisahan data sekolah (UU PDP), serta inventaris lisensi pihak ketiga (`docs/THIRD_PARTY_LICENSES.md`).
- Integrasi nomor WhatsApp resmi ZENPRO **0895327630045** pada popup informasi dan halaman Tentang Aplikasi.

### Phase 9.3 — Rebranding Resmi, Sistem Tema 3 Mode & Kesiapan Rilis
- Rebranding resmi dari *CBT TKA SMK PROFESSIONAL* menjadi **CBT RAYZEN — by ZENPRO for Education** dengan pencipta & pemegang hak cipta resmi **Maher Zen** (`© 2026 Maher Zen. All Rights Reserved.`).
- Pemisahan tegas antara hak cipta produk dan profil sekolah pengguna (kompatibilitas *zero-data-loss* terhadap instalasi sekolah produksi yang sudah berjalan).
- Penambahan **Sistem Tema 3 Mode (LIGHT, DIM, DARK)** yang tersimpan persisten **per akun pengguna** di server (migrasi aditif `v12`: kolom `users.theme_preference`) dengan proteksi lembar cetak putih bersih (`.print-surface`).
- Penambahan halaman **Tentang Aplikasi**, pembaruan manifest (`/manifest.json`), favicon resmi (`/favicon.svg`), generator checksum SHA-256 (`scripts/generate_release_checksums.ts`), dan skrip *load testing* terisolasi (`scripts/load_test_cbt_rayzen.ts`).

---

## v9.2.0 (Internal Baseline — CBT TKA SMK PROFESSIONAL)

- Dukungan **Multi-Jenjang Pendidikan** (`SD`, `MI`, `SMP`, `MTs`, `SMA`, `MA`, `SMK`, `LAINNYA`).
- Modul **E-Learning Terpadu** untuk Admin, Guru (`MENU E-LEARNING`), dan Siswa (`E-LEARNING SAYA`) dengan penyimpanan berkas privat terotorisasi (`data/elearning_files/`).
- Modul **Penilaian & Data Rapor** (`PENILAIAN`) dengan KKM/KKTP, indikator, input batch/Excel, **Impor Nilai CBT**, riwayat perubahan, dan penguncian finalisasi.
- Pengaturan **Favicon Browser Tab** (PNG/ICO/SVG tersanitasi) dan **Cloudflare Tunnel** (anti-SSRF).
- Dokumentasi spesifikasi server (`docs/SERVER_REQUIREMENTS.md`) dan skema database `v11`.

---

## v9.1.0 (Internal Baseline — CBT TKA SMK PROFESSIONAL)

- **First-Run Setup Wizard** untuk instalasi produksi bersih tanpa data demo.
- Penguatan keamanan produksi: hashing sandi `scrypt`, sesi server-authoritative, RBAC 5 peran, anti-cheat transparan, backup online SQLite WAL + SHA-256, dan skema database `v10`.
