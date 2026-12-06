# PHASE 10.2 REPORT — XLSX SECURITY ADVISORY RESOLUTION & SPREADSHEET HARDENING
## CBT RAYZEN v1.0.0 — by ZENPRO for Education

**Product:** CBT RAYZEN v1.0.0 *(Internal Application Engine v9.3.0)*  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen  
**Copyright Notice:** `© 2026 Maher Zen. All Rights Reserved.`  
**License:** ZENPRO Education License — Version 1.1 (2026)  
**Official ZENPRO WhatsApp:** `0895327630045` ([`https://wa.me/62895327630045`](https://wa.me/62895327630045))  
**Baseline:** Phase 10.1 — Public Repository Readiness, Security & Privacy Hardening

---

## 1. Ringkasan Eksekutif

Phase 10.2 berhasil **menghapus 100%** dependensi spreadsheet lama yang rentan (`xlsx@0.18.5` beserta 8 sub-dependensi transitif SheetJS) dan menggantinya dengan **Engine OOXML (`.xlsx`) & RFC 4180 (`.csv`) Native Terproteksi** (`server/services/spreadsheetEngine.ts`) yang dibangun di atas **`fflate@0.8.3`** (MIT, 0 dependensi) dan **`saxen@12.0.1`** (MIT, 0 dependensi).

Hasil akhir yang terverifikasi:
- **`npm audit`:** **`found 0 vulnerabilities`** (turun dari `1 high severity vulnerability` pada Phase 10.1 menjadi `0 Critical / 0 High / 0 Moderate / 0 Low`).
- **`npm ci --ignore-scripts`:** Lulus bersih (`added 155 packages, and audited 162 packages`).
- **`npm test`:** Lulus **27/27 suite (215/215 test, 0 fail, 0 skip)** pada lingkungan `/tmp` terisolasi.
- **`npm run lint` (`tsc --noEmit`) & `npm run build` (`vite build`):** Lulus tanpa error.
- **Identitas Produk, Lisensi, Kontak WhatsApp Permanen, Popup Admin, RBAC, dan Fitur Inti:** 100% utuh tanpa regresi.

---

## 2. Kondisi Awal Advisory Keamanan (`xlsx@0.18.5`)

- **Paket Rentan:** `xlsx@0.18.5` (SheetJS publik di npm).
- **Advisory Teridentifikasi:**
  - `GHSA-4r6h-8v6p-xvw6` / `CVE-2023-30533` — *Prototype Pollution* (**HIGH**).
  - `GHSA-5pgg-2g8v-p4x9` / `CVE-2024-22363` — *Regular Expression Denial of Service (ReDoS)* (**HIGH**).
- **Status di npm Publik:** `fixAvailable: false` (SheetJS berhenti memublikasikan rilis baru ke npm registry publik).
- **Dampak Baseline:** `npm audit` melaporkan `1 high severity vulnerability`.

---

## 3. Pemetaan Menyeluruh Penggunaan Spreadsheet di Repository

Seluruh titik penggunaan `xlsx` pada kode sumber berhasil dipetakan dan dimigrasi tuntas:

### 3.1 Layanan Backend (5 Modul)
1. `server/services/importExportService.ts`:
   - `generateStudentImportTemplate()` (`Template_Siswa`, `Petunjuk`)
   - `previewStudentImportFromBuffer()` (`.xlsx` & `.csv`)
   - `exportStudentsToBuffer()` (`Data Peserta TKA` / `.csv`)
   - `generateQuestionBankExcelTemplate()` (`Format_Soal_TKA`, `Petunjuk_Pengisian`)
   - `parseQuestionsFromExcelBuffer()` (`.xlsx`)
   - `exportExamResultsToBuffer()` (`Rekapitulasi Nilai TKA` / `.csv`)
   - `exportQuestionBankMonitoringToBuffer()` (`Monitoring Penyusunan Soal`)
   - `exportQuestionBankToExcelBuffer()` (`Format_Soal_TKA`, `Identitas_Bank_Soal`)
2. `server/services/examOperationsService.ts`:
   - `exportGradeRecapToBuffer()` (`Rekap Nilai`)
3. `server/services/assessmentService.ts`:
   - `generateGradeImportTemplate()` (`Template_Input_Nilai`)
   - `previewGradeExcelImport()` (`.xlsx`)
   - `exportGradeEntriesExcel()` (`Daftar_Nilai`)
4. `server/services/studentPortalService.ts`:
   - `exportTeacherClassGradesToBuffer()` (`Nilai_Kelas_Saya`)
5. `server/services/elearningService.ts`:
   - `exportMonthlyAttendanceExcel()` (`Kehadiran_YYYY-MM`)
   - `exportAssignmentRecapExcel()` (`Rekap_Nilai_Tugas`)

### 3.2 Endpoint API (`server/routes/api.ts`)
- **6 Endpoint Upload / Impor:**
  - `POST /api/import/students/preview`, `POST /api/import/students/commit`, `POST /api/import/students`
  - `POST /api/import/question-bank/:bankId/preview`, `POST /api/import/question-bank/:bankId`
  - `POST /api/assessment/grades/import-preview`
- **12 Endpoint Template / Ekspor:**
  - `GET /api/templates/students/excel`, `GET /api/export/students`, `GET /api/templates/question-bank/excel`, `GET /api/question-banks/:id/export/excel`, `GET /api/question-banks/monitoring/export`, `GET /api/export/results/:scheduleId`, `GET /api/reports/grade-recap/export`, `GET /api/teacher/class-grades/export`, `GET /api/elearning/attendance/monthly/export`, `GET /api/elearning/assignments-recap/export`, `GET /api/assessment/grades/template`, `GET /api/assessment/grades/export`.

### 3.3 Antarmuka Frontend (3 File)
- `src/views/modules/StudentsView.tsx` (`accept=".xlsx,.csv"`)
- `src/views/modules/QuestionBankWorkspaceView.tsx` (`accept=".xlsx"`, validasi klien `.xlsx` & batas 5 MB)
- `src/views/elearning/AssessmentHubView.tsx` (`accept=".xlsx"`)

### 3.4 Test Suite Lama (4 File)
- `server/tests/phase5_import_export.test.ts`
- `server/tests/phase5_7_checkpoint2.test.ts`
- `server/tests/phase5_8_question_bank_workspace.test.ts`
- `server/tests/phase9_1_hardening_and_commercial.test.ts`

---

## 4. Evaluasi Alternatif & Alasan Pemilihan Solusi

- **`exceljs@4.4.0` (Ditolak):** Pemeliharaan upstream melambat, membawa 9 dependensi transitif lama, serta memiliki beberapa CVE baru tahun 2026 (`CVE-2026-78207`, `CVE-2026-78208`, `CVE-2026-78209`, `CVE-2026-128342`, `CVE-2026-128343`).
- **`@cj-tech-master/excelts` (Ditolak):** Berstatus *deprecated* oleh pengelolanya.
- **SheetJS `0.20.3` CDN Tarball (Tidak Dipilih):** Bergantung pada URL CDN eksternal di luar npm publik (`cdn.sheetjs.com`), rentan diblokir proxy jaringan sekolah, dan berpotensi memicu *false positive* scanner pada nama paket `xlsx`.
- **Engine OOXML/CSV Native Terproteksi (`fflate@0.8.3` + `saxen@12.0.1`) — DIPILIH:**
  - Keduanya berlisensi **MIT**, memiliki **0 dependensi transitif**, tersedia di registri npm publik standar, dan menghasilkan **`npm audit`: `0 vulnerabilities`**.
  - API 100% sinkron berbasis `Buffer` sehingga kompatibel tanpa perubahan kontrak dengan seluruh layanan dan pengujian existing.
  - Memberikan kendali keamanan penuh atas validasi ZIP sebelum dekompresi, penolakan makro/XXE/ZIP-bomb, pencegahan Prototype Pollution, dan batas sumber daya.

---

## 5. Rincian Penguatan Keamanan Spreadsheet (`server/services/spreadsheetEngine.ts`)

1. **Validasi Base64 & Batas Ukuran Pra-Alokasi (`decodeBase64SpreadsheetUpload`):** Memeriksa perkiraan byte sebelum alokasi `Buffer`, menolak file melebihi `5 MB` (default) / `10 MB` (ceiling absolut) dengan `HTTP 413` (`FILE_TOO_LARGE`).
2. **Validasi File Berlapis (`validateSpreadsheetUpload`):**
   - Menolak karakter path traversal (`..`, `/`, `\`, NUL `\0`, `\r\n`) pada nama berkas.
   - Menolak ekstensi bermakro (`.xlsm`, `.xlsb`, `.xltm`, `.xlam`) dan format biner lama `.xls`.
   - Memeriksa *magic bytes*: menolak OLE2 (`D0 CF 11 E0 A1 B1 1A E1`) walau diubah ekstensi menjadi `.xlsx`; mewajibkan signature PK ZIP untuk `.xlsx`; menolak NUL byte / HTML / PDF pada `.csv`.
   - Memvalidasi sinyal MIME berbahaya (`text/html`, `application/pdf`, `application/javascript`, dll.).
3. **Proteksi Arsip ZIP & Anti-Makro (`extractSafeXlsxEntries`):**
   - Menolak entri *Zip-Slip* (`../`, path absolut), `vbaProject.bin`, `xl/externalLinks/*`, `xl/activeX/*`, `xl/embeddings/*`, dan file eksekusi tertanam.
   - Membatasi entri ZIP (`<= 200`), ukuran tidak terkompresi per entri (`<= 15 MB`), total tidak terkompresi (`<= 25 MB`), dan rasio kompresi (`<= 100x` untuk entri > 100 KB) baik sebelum maupun sesudah dekompresi.
4. **Anti-XXE & Anti-ReDoS (`parseXmlSafely`):**
   - Menolak deklarasi `<!DOCTYPE` dan `<!ENTITY` (`XML_XXE_REJECTED`).
   - Parsing XML linear menggunakan `saxen` (tanpa backtracking regex) + parsing CSV *state-machine* + *deadline guard* (`5.000 ms`).
5. **Anti-Prototype Pollution:** Memblokir/membuang kunci `__proto__`, `constructor`, dan `prototype` pada header, atribut XML, dan nama sheet serta menetapkan properti baris melalui `Object.defineProperty`.
6. **Nonaktif Formula & Netralisasi Formula Injection:**
   - Elemen `<f>` diabaikan saat pembacaan (formula tidak pernah dieksekusi).
   - Seluruh ekspor `.xlsx` dan `.csv` menetralkan sel string berawalan `=`, `+`, `-`, `@`, `\t`, `\r`, `\n` dengan prefiks `'`, sambil mempertahankan nilai numerik riil (`number`) sebagai sel angka Excel asli.
7. **In-Memory Processing & Safe Temp-File Cleanup:** Pembacaan standar berlangsung 100% di memori tanpa menulis unggahan ke disk; helper `withSafeTempFile` menjaga pembersihan terjamin pada direktori terisolasi.
8. **Keamanan HTTP & RBAC:** Seluruh endpoint ekspor menyertakan `X-Content-Type-Options: nosniff` dan nama berkas tersanitasi (`sanitizeDownloadFilename`); seluruh endpoint impor/ekspor mempertahankan penegakan RBAC (`401`/`403`) dan *rollback* transaksi database penuh saat terjadi galat.

---

## 6. Perubahan Dependensi & Inventaris Lisensi

- **Dihapus:** `xlsx@^0.18.5` (beserta 8 dependensi transitif Apache-2.0 SheetJS: `adler-32`, `cfb`, `codepage`, `crc-32`, `frac`, `ssf`, `wmf`, `word`).
- **Ditambahkan:**
  - `fflate@^0.8.3` (terkunci `0.8.3`, lisensi **MIT**, 0 dependensi transitif).
  - `saxen@^12.0.1` (terkunci `12.0.1`, lisensi **MIT**, 0 dependensi transitif).
- **Lockfile:** `package-lock.json` (`lockfileVersion: 3`, **187 paket total**; `bun.lock` tidak ada).
- **Dokumentasi Lisensi:** `docs/THIRD_PARTY_LICENSES.md` diperbarui sesuai pohon paket aktual di `package-lock.json`.

---

## 7. Ringkasan Hasil Verifikasi & Pengujian

| Pemeriksaan | Perintah | Hasil Aktual |
| :--- | :--- | :--- |
| Clean Reproducible Install | `npm ci --ignore-scripts` | **PASS** (`added 155 packages, audited 162 packages`) |
| Security Dependency Audit | `npm audit` | **PASS** — **`found 0 vulnerabilities`** (`0 Critical, 0 High, 0 Moderate, 0 Low`) |
| Phase 10.2 Security Suite | `server/tests/phase10_2_spreadsheet_security.test.ts` | **PASS** — **12/12 test lulus** (valid `.xlsx`/`.csv`, dates/rich-text, invalid files, limits, Prototype Pollution, XXE, macros, externalLinks, Zip-Slip, ZIP bomb, ReDoS, formula injection, RBAC `401`/`403`, `413` oversized, DB rollback, 5-service regression) |
| Full Automated Test Suite | `npm test` | **PASS** — **27/27 suite, 215/215 test lulus, 0 gagal, 0 skip** (seluruhnya terisolasi di `/tmp`) |
| TypeScript Type Check | `npm run lint` (`tsc --noEmit`) | **PASS** — `0 errors` |
| Production Frontend Build | `npm run build` (`vite build`) | **PASS** — build sukses |
| Release Checksums | `npx tsx scripts/generate_release_checksums.ts` & `sha256sum -c SHA256SUMS.txt` | **PASS** — seluruh berkas rilis terverifikasi valid, tanpa mengindeks DB/backup/rahasia |
| Database Safety Check | Read-only check pada `data/tka_smk_pro.db` | **PASS** — `PRAGMA integrity_check: ok`, tidak disentuh oleh test suite selama seluruh eksekusi Phase 10.2 |

---

## 8. File yang Dibuat & Diperbarui

### File Baru
- `server/services/spreadsheetEngine.ts` — Engine OOXML (`.xlsx`) & CSV (`.csv`) native terproteksi.
- `server/types/saxen.d.ts` — Deklarasi tipe TypeScript untuk `saxen`.
- `server/tests/phase10_2_spreadsheet_security.test.ts` — Suite pengujian keamanan & regresi spreadsheet Phase 10.2.
- `docs/XLSX_SECURITY_HARDENING.md` — Dokumentasi arsitektur keamanan spreadsheet.
- `PHASE_10_2_REPORT.md` — Laporan lengkap Phase 10.2.

### File Diperbarui
- `package.json`, `package-lock.json`
- `server/services/importExportService.ts`
- `server/services/examOperationsService.ts`
- `server/services/assessmentService.ts`
- `server/services/studentPortalService.ts`
- `server/services/elearningService.ts`
- `server/routes/api.ts`
- `src/views/modules/StudentsView.tsx`
- `src/views/modules/QuestionBankWorkspaceView.tsx`
- `src/views/elearning/AssessmentHubView.tsx`
- `server/tests/phase5_import_export.test.ts`
- `server/tests/phase5_7_checkpoint2.test.ts`
- `server/tests/phase5_8_question_bank_workspace.test.ts`
- `server/tests/phase9_1_hardening_and_commercial.test.ts`
- `docs/THIRD_PARTY_LICENSES.md`, `SECURITY.md`, `SECURITY_GUIDE.md`, `README.md`, `CHANGELOG.md`, `docs/GITHUB_RELEASE_CHECKLIST.md`, `SHA256SUMS.txt`

---

## 9. Batasan Diketahui & Catatan Operasional

1. **Format `.xls` Biner Lama (Excel 97–2003) Ditolak Sengaja:** Demi keamanan (format biner OLE2 rentan terhadap eksploitasi dan makro), pengguna yang masih memiliki file `.xls` cukup menyimpannya ulang sebagai **`.xlsx`** di Microsoft Excel atau LibreOffice Calc.
2. **Eksekusi Formula Dinonaktifkan:** Saat mengimpor `.xlsx`, engine membaca nilai tersimpan (*cached value*) dan tidak mengevaluasi formula. Pastikan file yang mengandung rumus telah disimpan ulang di Excel agar nilai terhitung (*cached value*) tersedia.
3. **Publikasi GitHub Tetap Manual:** Tidak ada perintah `git commit` atau `git push` otomatis yang dijalankan; maintainer meninjau `docs/GITHUB_RELEASE_CHECKLIST.md` sebelum publikasi resmi.
