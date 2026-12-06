# Spreadsheet Security Hardening Architecture (Phase 10.2)
## CBT RAYZEN v1.0.0 — by ZENPRO for Education

**Product:** CBT RAYZEN v1.0.0 *(Internal Engine v9.3.0)*  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)  
**License:** ZENPRO Education License — Version 1.1 (2026)  
**Official WhatsApp:** `0895327630045` ([`https://wa.me/62895327630045`](https://wa.me/62895327630045))

---

## 1. Latar Belakang Advisory Keamanan (`xlsx@0.18.5`)

Pada audit Phase 10.1, `npm audit` melaporkan **1 kerentanan berstatus HIGH** yang berasal dari paket SheetJS lama di registri npm publik (`xlsx@0.18.5`):

| Advisory | CVE | Kategori | Keparahan | Status di npm Publik |
| :--- | :--- | :--- | :---: | :--- |
| `GHSA-4r6h-8v6p-xvw6` | `CVE-2023-30533` | Prototype Pollution | **HIGH** | `fixAvailable: false` (SheetJS berhenti memublikasikan rilis baru ke npm) |
| `GHSA-5pgg-2g8v-p4x9` | `CVE-2024-22363` | Regular Expression Denial of Service (ReDoS) | **HIGH** | `fixAvailable: false` |

Seluruh layanan spreadsheet di CBT RAYZEN (5 modul layanan backend, 6 endpoint impor, 12 endpoint template/ekspor) sebelumnya bergantung pada `xlsx@0.18.5`.

---

## 2. Evaluasi Alternatif & Keputusan Arsitektur

Sebelum memilih implementasi akhir, dilakukan evaluasi teknis terhadap kandidat utama:

| Kandidat | Status Keamanan & Pemeliharaan | Kesimpulan |
| :--- | :--- | :--- |
| **`exceljs@4.4.0`** | Pemeliharaan hulu melambat sejak 2023/2024; membawa 9 dependensi transitif lama serta beberapa CVE baru di 2026 (`CVE-2026-78207`, `CVE-2026-78208`, `CVE-2026-78209`, `CVE-2026-128342`, `CVE-2026-128343`). API bersifat asinkron sehingga berdampak luas. | **Ditolak** |
| **`@cj-tech-master/excelts`** | Secara resmi ditandai *deprecated* oleh pengelolanya. | **Ditolak** |
| **SheetJS `0.20.3` CDN Tarball** | Menambal CVE lama, namun bergantung pada URL tarball eksternal di luar npm publik (`cdn.sheetjs.com`), rawan terblokir proxy jaringan sekolah/institusi, serta sering memicu *false positive* scanner pada nama paket `xlsx`. | **Tidak Dipilih** |
| **Engine OOXML/CSV Native Terproteksi (`fflate@0.8.3` + `saxen@12.0.1`)** | 2 pustaka kecil berlisensi **MIT**, **0 dependensi transitif**, tersedia di registri npm publik standar, **`npm audit` = 0 vulnerabilities**, API 100% sinkron berbasis `Buffer`, kontrol penuh atas ZIP-bomb, XXE, makro, Prototype Pollution, dan batas sumber daya. | **DIPILIH** |

---

## 3. Arsitektur Engine Spreadsheet Aman (`server/services/spreadsheetEngine.ts`)

CBT RAYZEN kini menggunakan modul tunggal terpusat **`server/services/spreadsheetEngine.ts`** untuk seluruh pembacaan dan penulisan berkas `.xlsx` (ECMA-376 OOXML) dan `.csv` (RFC 4180).

### 3.1 Batas Sumber Daya Bawaan (`SPREADSHEET_LIMITS`)

| Parameter | Batas Default | Tujuan Keamanan |
| :--- | :--- | :--- |
| `MAX_UPLOAD_BYTES` | `5 MB` (ceiling absolut `10 MB`) | Mencegah *memory exhaustion* saat dekode Base64/upload |
| `MAX_WORKSHEETS` | `10` sheet per workbook | Mencegah amplifikasi pembacaan banyak sheet |
| `MAX_ROWS` | `5.000` baris per sheet | Mencegah beban CPU/memori berlebih |
| `MAX_COLS` | `60` kolom per sheet | Mencegah tabel sangat lebar / sparse-column bomb |
| `MAX_CELLS` | `100.000` sel per workbook | Membatasi alokasi objek total |
| `MAX_CELL_TEXT_LENGTH` | `65.536` karakter per sel | Mencegah payload teks raksasa per sel |
| `MAX_ZIP_ENTRIES` | `200` entri ZIP | Mencegah *ZIP entry flood* |
| `MAX_SINGLE_UNCOMPRESSED_BYTES` | `15 MB` per entri | Proteksi ZIP bomb per entri |
| `MAX_TOTAL_UNCOMPRESSED_BYTES` | `25 MB` total arsip | Proteksi ZIP bomb total |
| `MAX_COMPRESSION_RATIO` | `100x` (untuk entri > 100 KB) | Mendeteksi & memblokir ZIP bomb sebelum dekompresi penuh |
| `PARSE_TIMEOUT_MS` | `5.000 ms` | Batas waktu eksekusi parser XML & CSV |

### 3.2 Lapisan Validasi & Perlindungan

1. **Validasi Base64 & Batas Ukuran Sebelum Alokasi (`decodeBase64SpreadsheetUpload`)**:
   - Memperkirakan ukuran biner sebelum membuat `Buffer`, menolak payload melebihi batas dengan `HTTP 413` (`FILE_TOO_LARGE`).
2. **Validasi Berlapis File (`validateSpreadsheetUpload`)**:
   - Memeriksa nama berkas (menolak `..`, `/`, `\`, NUL `\0`, CRLF `\r\n`).
   - Menolak ekstensi bermakro (`.xlsm`, `.xlsb`, `.xltm`, `.xlam`) dan format biner lama `.xls`.
   - Memeriksa *magic bytes*: menolak header biner OLE2 (`D0 CF 11 E0 A1 B1 1A E1`) meskipun diubah namanya menjadi `.xlsx`, dan mewajibkan signature arsip ZIP (`PK\x03\x04` / `PK\x05\x06`) untuk `.xlsx`.
   - Menolak tipe MIME berbahaya (`text/html`, `application/pdf`, `application/javascript`, `application/x-msdownload`, dll.) serta berkas CSV berisi byte NUL, HTML, atau PDF.
3. **Proteksi Arsip ZIP (`extractSafeXlsxEntries`)**:
   - Memeriksa setiap entri di filter `fflate.unzipSync` sebelum dekompresi: menolak *Zip-Slip* (`../`, path absolut), menolak `vbaProject.bin`, `xl/externalLinks/*`, `xl/activeX/*`, `xl/embeddings/*`, dan file eksekusi tertanam.
   - Hanya mengekstrak file XML OOXML yang relevan (`workbook.xml`, `workbook.xml.rels`, `sharedStrings.xml`, `styles.xml`, `worksheets/*.xml`) dan memverifikasi ulang ukuran aktual pasca-dekompresi.
4. **Proteksi XXE & ReDoS (`parseXmlSafely`)**:
   - Menolak keras XML yang memuat deklarasi `<!DOCTYPE` atau `<!ENTITY` (`XML_XXE_REJECTED`).
   - Menggunakan parser SAX linear **`saxen`** (tanpa regex *catastrophic backtracking*) dan *state-machine* karakter-per-karakter untuk CSV.
5. **Proteksi Prototype Pollution**:
   - Menolak/membuang kunci berbahaya (`__proto__`, `constructor`, `prototype`) pada header kolom, atribut XML, dan nama sheet; seluruh properti baris ditetapkan aman melalui `Object.defineProperty`.
6. **Nonaktif Eksekusi Formula & Mitigasi Formula Injection**:
   - Saat membaca `.xlsx`, elemen `<f>` (formula) diabaikan sepenuhnya dan tidak pernah dievaluasi; hanya nilai tersimpan (`<v>` / `<is>`) yang dibaca.
   - Saat mengekspor `.xlsx` dan `.csv`, seluruh sel string yang diawali `=`, `+`, `-`, `@`, `\t`, `\r`, atau `\n` otomatis dinetralkan dengan prefiks kutip tunggal (`'`), sementara angka riil (`number`) tetap disimpan sebagai tipe numerik Excel asli.
7. **Pemrosesan In-Memory & Pembersihan File Temporer Terkendali**:
   - Seluruh impor/ekspor standar berjalan 100% di memori (*in-memory `Buffer`*) tanpa menulis berkas unggahan ke disk. Helper `withSafeTempFile` disediakan dengan direktori terisolasi (`os.tmpdir()/cbt-rayzen-spreadsheet-tmp`), nama acak kriptografis, dan pembersihan terjamin pada blok `finally`.
8. **Keamanan Header Unduhan HTTP & RBAC**:
   - Seluruh endpoint unduhan spreadsheet menyertakan `X-Content-Type-Options: nosniff`, `Content-Type` tepat, dan `Content-Disposition` dengan nama berkas tersanitasi (`sanitizeDownloadFilename`).
   - Seluruh endpoint impor/ekspor menegakkan autentikasi dan otorisasi peran (RBAC) secara ketat di sisi server.

---

## 4. Layanan & Endpoint yang Dimigrasi

| Layanan Backend | Fungsi Spreadsheet | Format |
| :--- | :--- | :--- |
| `server/services/importExportService.ts` | Template & impor/ekspor Siswa, Template & impor/ekspor Bank Soal, Ekspor Hasil Ujian, Ekspor Monitoring Bank Soal | `.xlsx`, `.csv` |
| `server/services/examOperationsService.ts` | Ekspor Rekap Nilai Ujian (`Rekap Nilai`) | `.xlsx` |
| `server/services/assessmentService.ts` | Template Input Nilai, Preview Impor Nilai Excel, Ekspor Daftar Nilai | `.xlsx` |
| `server/services/studentPortalService.ts` | Ekspor Nilai Kelas Guru (`Nilai_Kelas_Saya`) | `.xlsx` |
| `server/services/elearningService.ts` | Ekspor Kehadiran Bulanan & Ekspor Rekap Nilai Tugas | `.xlsx` |

---

## 5. Kompatibilitas Format untuk Pengguna Sekolah

- **Didukung Penuh:** Microsoft Excel modern (`.xlsx` — Excel 2007/2010/2013/2016/2019/2021/365, LibreOffice Calc, Google Sheets, WPS Office) serta `.csv` (UTF-8, pemisah koma `,` atau titik koma `;`, untuk impor/ekspor data siswa dan ekspor hasil ujian).
- **Ditolak Demi Keamanan:** Format Excel biner lama (`.xls` / OLE2) dan format bermakro (`.xlsm`, `.xlsb`). Jika sekolah masih memiliki file `.xls` lama, cukup buka di Excel/LibreOffice lalu pilih **Save As → Excel Workbook (.xlsx)**.

---

## 6. Verifikasi Pengujian

Suite pengujian khusus **`server/tests/phase10_2_spreadsheet_security.test.ts`** memverifikasi:
- Penghapusan `xlsx` dari `package.json` & `package-lock.json` serta kehadiran `fflate` (MIT) + `saxen` (MIT).
- Kompatibilitas `.xlsx`/`.csv` valid (multi-sheet, tanggal Excel serial 1900, rich-text `sharedStrings`, Unicode, sel kosong, semua template resmi).
- Penolakan file invalid (kosong, palsu HTML/PDF/JSON/teks, `.xls` OLE2, `.xlsm`/`.xlsb`, ZIP rusak, oversized `413`, batas sheet/baris/kolom/sel/panjang teks, MIME berbahaya).
- Pengujian eksploitasi (Prototype Pollution, XXE/DTD, makro VBA tertanam, externalLinks, Zip-Slip, path traversal nama berkas, ZIP bomb, ketahanan ReDoS, formula injection, rollback transaksi DB, dan isolasi RBAC HTTP `401`/`403`).
