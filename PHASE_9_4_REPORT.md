# PHASE 9.4 REPORT — ZENPRO EDUCATION LICENSE v1.1 & OFFICIAL CONTACT INTEGRATION

**Product Release:** CBT RAYZEN v1.0.0 *(unchanged — preserved)*  
**Internal Engine Version:** v9.3.0 *(unchanged)*  
**Product Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)  
**License Name & Version:** ZENPRO EDUCATION LICENSE — Version 1.1 (2026) *(Custom Proprietary Educational License — Non-OSI)*  
**Database Schema Version:** `v13` *(safe additive upgrade from `v12`)*  
**Report Date:** 2026-12-05

---

## 1. Ringkasan Audit Awal (Read-Only)

Sebelum perubahan kode atau dokumentasi dilakukan, audit menyeluruh terhadap repositori dan basis data menghasilkan temuan berikut:

- **Dokumen Lisensi & Hak Cipta Baseline:** `LICENSE`, `COPYRIGHT`, `docs/ZENPRO_EDUCATION_LICENSE.md`, dan `README.md` berada pada `ZENPRO Education License Version 1.0 (2026)` dan belum mencakup klausul rinci modifikasi internal, ruang lingkup yayasan multi-sekolah, penunjukan teknisi IT pihak ketiga, pemisahan data sekolah berdasarkan UU Nomor 27 Tahun 2022 (UU PDP), mekanisme *cure period* 30 hari, inventaris lisensi pihak ketiga (`docs/THIRD_PARTY_LICENSES.md`), maupun kontak resmi WhatsApp ZENPRO.
- **Konfigurasi Kontak & Popup Admin Baseline:** Tabel `zenpro_contact_settings` dan `admin_promotion_settings` sudah tersedia sejak Migration `v12`. Pada database produksi awal (`v12`), `zenpro_contact_settings.official_whatsapp` masih bernilai `NULL` (`updated_by = NULL`), dan endpoint `GET /api/admin/promotion/active` belum menyertakan objek kontak WhatsApp resmi ZENPRO.
- **RBAC & Keamanan Baseline:** Endpoint `/api/admin/zenpro-contact` (`GET`/`PUT`) dan `/api/admin/promotion/*` sudah terlindungi oleh middleware autentikasi + role `admin` saja.
- **Inventaris Dependensi Pihak Ketiga Aktual:** Audit langsung terhadap `package.json` (20 dependensi langsung) dan `node_modules` (167 paket terpasang) menemukan dependensi non-MIT aktual (`BSD-2-Clause`, `Apache-2.0`, `ISC`, `BSD-3-Clause`, `MPL-2.0`, `CC-BY-4.0`, `(MIT OR GPL-3.0-or-later)`, `(MIT AND Zlib)`).
- **Status Git:** Lingkungan kontainer tidak memiliki folder `.git` lokal (`fatal: not a git repository`), sehingga kontrol integritas file dijaga menggunakan backup database + checksum rilis `SHA256SUMS.txt`.
- **Database Produksi Baseline (`data/tka_smk_pro.db`):** Skema `v12`, `PRAGMA integrity_check = ok`, `PRAGMA foreign_key_check = []`, profil sekolah aktif `SMK AL IHSAN KRIAN` (NPSN `69990338`, `SMK`), dan 7 akun pengguna utuh.

---

## 2. Backup Pra-Implementasi yang Dibuat

Dua lapis backup diverifikasi sebelum menjalankan migrasi atau perubahan kode:

1. **Logical JSON Backup (`backupService.createDatabaseBackup`):**
   - Path: `data/backups/backup_tka_smk_2026-12-05T14-01-59-609Z_cb15f3.json`
   - SHA-256: `c01a4c2eea68dae45115a7b82d89b8ed02412f6e63e06a2addb09d51ec078ac2`
2. **SQLite Online Binary Snapshot (`VACUUM INTO`):**
   - Path: `data/backups/sqlite-snapshots/snapshot_phase9_4_pre_v12.db`
   - SHA-256: `9891ccd83766f9147da81ec6ca40fa5eb3aa7bbc8aaab10bb5e5bad0507bc431`

Tidak ada reset database, penghapusan data produksi, atau perubahan konfigurasi Dapodik / profil sekolah.

---

## 3. Ringkasan Pembaruan Lisensi (Version 1.0 → Version 1.1)

Lisensi diperbarui menjadi **ZENPRO EDUCATION LICENSE — Version 1.1 (2026)** dengan status tetap sebagai **Custom Proprietary Educational License** (bukan Open Source yang disetujui OSI, bukan MIT, bukan Apache 2.0, bukan GPL, bukan BSD) dan disinkronkan di seluruh dokumen resmi:

- **Hak Penggunaan Pendidikan (C.1):** Instalasi mandiri, ujian/asesmen/e-learning/administrasi internal, pengaturan profil sekolah & Dapodik, serta audit kode sumber internal.
- **Hak Modifikasi Internal (C.2):** Diizinkan untuk kebutuhan operasional internal lembaga pendidikan, wajib mempertahankan hak cipta & atribusi asli Maher Zen / ZENPRO for Education, dilarang dipasarkan ulang sebagai produk sendiri, dilarang dijual/didistribusikan ke luar tanpa izin tertulis Maher Zen, dan modifikasi internal tidak menimbulkan kewajiban dukungan teknis dari ZENPRO.
- **Ruang Lingkup Sekolah & Yayasan Pendidikan (C.3):** Diizinkan multi-lingkungan internal (*production*, *staging*, *backup*, *development*) serta seluruh sekolah/unit di bawah satu yayasan pendidikan yang sama; dilarang dioperasikan sebagai layanan SaaS berbayar pihak ketiga.
- **Teknisi IT & Penyedia Jasa (C.4):** Lembaga pendidikan boleh menunjuk teknisi IT/vendor untuk instalasi, konfigurasi, backup, dan pemeliharaan atas nama lembaga tanpa mengalihkan kepemilikan hak cipta.
- **Salinan Cadangan / Backup Internal (C.5):** Diizinkan membuat salinan backup internal yang wajar untuk pemulihan bencana (*disaster recovery*).
- **Pembatasan Komersial (C.6):** Melarang penjualan ulang, *white-labeling*, penyewaan lisensi, dan SaaS komersial tanpa izin tertulis; mengklarifikasi bahwa jasa instalasi/pemeliharaan teknis yang wajar tidak otomatis merupakan penjualan ulang perangkat lunak.
- **Pemisahan Data Sekolah & Pelindungan Data Pribadi (C.7):** Menegaskan seluruh data sekolah, peserta didik, GTK, Dapodik, bank soal, dan nilai adalah milik dan tanggung jawab penuh institusi pengguna dengan mengacu pada **UU Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP)**; peran pengendali/prosesor ditentukan berdasarkan pemrosesan aktual; pengakhiran lisensi tidak menghilangkan kepemilikan data lembaga dan memberi kesempatan ekspor yang wajar.
- **Penafian Garansi & Batasan Tanggung Jawab (C.8):** Menggunakan frasa standar *"To the maximum extent permitted by applicable law"* dan menegaskan tidak mengecualikan kewajiban yang dilarang dikecualikan oleh hukum yang berlaku.
- **Pengakhiran Lisensi & *Cure Period* (C.9):** Pemberitahuan tertulis dengan masa perbaikan **30 hari kalender** untuk pelanggaran yang dapat diperbaiki, mekanisme penanganan pelanggaran komersial berat, jaminan hak ekspor data lembaga, serta keberlangsungan lisensi komponen pihak ketiga.
- **Hukum yang Berlaku & Penyelesaian Sengketa (C.10):** Hukum Republik Indonesia, mengutamakan musyawarah untuk mufakat, dilanjutkan mediasi atau penyelesaian sengketa sesuai hukum yang berlaku (tanpa mencantumkan nomor pasal yang tidak terverifikasi).
- **Non-Retroaktivitas & Catatan Peninjauan Hukum:** Menegaskan perubahan versi lisensi tidak berlaku surut secara sepihak dan mencantumkan pernyataan terbuka bahwa teks lisensi **belum ditinjau atau disahkan secara formal oleh konsultan hukum independen**.

---

## 4. Ringkasan Sinkronisasi Dokumen

Seluruh file identitas & lisensi telah diselaraskan ke **CBT RAYZEN v1.0.0** + **ZENPRO Education License Version 1.1 (2026)** + **WhatsApp Resmi `0895327630045`**:

| File | Perubahan Utama |
| :--- | :--- |
| `LICENSE` | Pembaruan penuh ke `ZENPRO EDUCATION LICENSE Version 1.1 (2026)` (Pasal 1–17) + kontak resmi WhatsApp `0895327630045`. |
| `COPYRIGHT` | Penyelarasan dengan License v1.1 (2026), pemisahan data sekolah (UU PDP), atribusi pihak ketiga, dan kontak resmi ZENPRO. |
| `docs/ZENPRO_EDUCATION_LICENSE.md` | Dokumentasi dwibahasa (Indonesia & Inggris) selaras penuh dengan `LICENSE` v1.1. |
| `docs/THIRD_PARTY_LICENSES.md` | Baru — inventaris SPDX faktual dari 20 dependensi langsung `package.json` dan distribusi 167 paket terpasang di `node_modules`. |
| `README.md` | Pembaruan ringkasan Lisensi v1.1, bagian Kontak Resmi ZENPRO (`0895327630045`), dan tautan `docs/THIRD_PARTY_LICENSES.md`. |
| `SHA256SUMS.txt` | Diregenerasi mencakup seluruh 124 file rilis resmi termasuk dokumen Phase 9.4. |

---

## 5. Inventaris Lisensi Pihak Ketiga

Dibuat secara faktual dari `package.json` dan `node_modules` pada `docs/THIRD_PARTY_LICENSES.md`:

- **Total dependensi langsung (`package.json`):** 20 paket (11 runtime + 9 devDependencies).
- **Dependensi langsung non-MIT yang tercatat eksplisit:**
  - `dotenv` (`17.4.2`) — `BSD-2-Clause`
  - `mammoth` (`1.13.0`) — `BSD-2-Clause`
  - `lucide-react` (`0.546.0`) — `ISC`
  - `xlsx` (`0.18.5`) — `Apache-2.0`
  - `typescript` (`7.0.2`) — `Apache-2.0`
- **Distribusi seluruh 167 paket terpasang (`node_modules`):** `MIT` (134), `Apache-2.0` (13), `ISC` (6), `BSD-2-Clause` (5), `BSD-3-Clause` (3), `MPL-2.0` (2 — `lightningcss`), `BSD` (1 — `duck`), `CC-BY-4.0` (1 — `caniuse-lite`), `(MIT OR GPL-3.0-or-later)` (1 — `jszip`), `(MIT AND Zlib)` (1 — `pako`).

---

## 6. Implementasi Konfigurasi Kontak Resmi ZENPRO

- **Sumber Kebenaran Tunggal (Single Source of Truth):**
  - Konstanta default & fungsi murni terpusat pada `shared/productIdentity.ts`:
    - `DEFAULT_ZENPRO_WHATSAPP_NUMBER = '0895327630045'`
    - `DEFAULT_ZENPRO_WHATSAPP_MESSAGE = 'Halo ZENPRO, saya ingin bertanya mengenai aplikasi CBT RAYZEN.'`
    - `normalizeWhatsappNumber()` — memvalidasi dan menormalisasi nomor lokal Indonesia (`08...` → `628...`) maupun internasional (`+62...` / `62...` / E.164), menolak input tidak valid/skrip/terlalu pendek/terlalu panjang.
    - `buildZenproWhatsappUrl()` — membentuk URL aman `https://wa.me/62895327630045?text=Halo%20ZENPRO%2C%20saya%20ingin%20bertanya%20mengenai%20aplikasi%20CBT%20RAYZEN.` dan mengembalikan `null` jika nomor kosong atau tidak valid.
- **Database & API (`server/services/productService.ts`):**
  - `zenpro_contact_settings.official_whatsapp` menjadi sumber penyimpanan tunggal.
  - `GET /api/product-identity` dan `GET /api/admin/zenpro-contact` mengembalikan `officialWhatsapp`, `officialWhatsappInternational`, dan `officialWhatsappUrl` secara dinamis.
  - `PUT /api/admin/zenpro-contact` (khusus `admin`) memvalidasi nomor via `normalizeWhatsappNumber()` (mengembalikan HTTP `400` untuk format tidak valid) dan mengizinkan string kosong `""` untuk menyembunyikan tombol WhatsApp dengan rapi.
  - Tidak ada data kontak/donasi fiktif: `officialWebsite`, `officialEmail`, `donationAccountNumber`, `donationQrisUrl` tetap kosong dan `donationEnabled = false`.

---

## 7. Perubahan Database Migration (`v13`)

- Ditambahkan migrasi aditif dan idempoten **Migration `v13` (`phase9_4_zenpro_whatsapp_default_seed`)** di `server/db/migrations.ts`:
  - Memastikan baris konfigurasi `id = 1` tersedia dengan default `'0895327630045'`.
  - Hanya mengisi `official_whatsapp = '0895327630045'` apabila `official_whatsapp IS NULL OR TRIM(official_whatsapp) = ''` **DAN** `updated_by IS NULL`.
  - Menjamin perubahan manual oleh Admin (termasuk jika Admin sengaja mengosongkan nomor WhatsApp) **tidak pernah tertimpa** saat migrasi dijalankan ulang.
- **Verifikasi Upgrade Produksi Nyata (`v12 → v13` pada `data/tka_smk_pro.db`):**
  - `MAX(version) = 13`
  - `PRAGMA integrity_check = ok`
  - `PRAGMA foreign_key_check = []` (0 pelanggaran)
  - `official_whatsapp = '0895327630045'`, `official_email = null`, `website_url = null`, `donation_enabled = 0`, `updated_by = null`
  - Profil sekolah tetap `SMK AL IHSAN KRIAN`, NPSN `69990338`, 7 akun pengguna utuh.

---

## 8. Integrasi Popup Admin (`AdminPromoModal`)

- **Tetap Menggunakan Popup Admin Eksisting:** Tidak ada popup kedua yang ditambahkan.
- **Endpoint `GET /api/admin/promotion/active`** kini menyertakan objek `contact` langsung dari database (`brandName`, `officialWhatsapp`, `officialWhatsappInternational`, `officialWhatsappUrl`).
- **Tampilan di `src/components/common/AdminPromoModal.tsx`:**
  - Menampilkan kartu kontak resmi `KONTAK RESMI • ZENPRO FOR EDUCATION`, `WhatsApp: 0895327630045`, dan tombol **`Hubungi ZENPRO via WhatsApp`** berupa tautan eksternal aman (`<a href="..." target="_blank" rel="noopener noreferrer">`).
  - Apabila nomor WhatsApp dikosongkan atau tidak valid, bagian tombol WhatsApp disembunyikan secara rapi tanpa memunculkan tautan rusak.
  - Tombol `Tutup`, pembatasan eksklusif Admin (HTTP `403` untuk role lain), dan cooldown server-side `>= 60 menit` tetap berjalan utuh.
  - Penambahan pengamanan view kritis (`live-proctoring`, `proctoring`, `student-exam-portal`) agar popup tidak mengganggu sesi operasional ujian.
- **Panel Konfigurasi Admin (`src/views/modules/ZenproAdminConfigView.tsx`):**
  - Menampilkan validasi frontend + pratinjau normalisasi `wa.me/62895327630045` secara real-time di bawah input WhatsApp, serta blok kontak WhatsApp di dalam modal **Pratinjau Popup**.

---

## 9. Integrasi Halaman Tentang Aplikasi (`AboutProductView`)

- Memperbarui tampilan lisensi ke **`ZENPRO EDUCATION LICENSE v1.1 (2026)`** (`NON-OSI PROPRIETARY`), ringkasan hak pendidikan/yayasan/modifikasi internal, pemisahan data sekolah berdasarkan **UU Nomor 27 Tahun 2022 (UU PDP)**, rujukan `docs/THIRD_PARTY_LICENSES.md`, serta `Catatan Hukum` yang jujur.
- Menampilkan kartu **`KONTAK RESMI ZENPRO`** (`ZENPRO for Education`) dengan nomor `WhatsApp: 0895327630045` dan tombol CTA **`Hubungi ZENPRO via WhatsApp`** yang mengarah ke `https://wa.me/62895327630045?text=Halo%20ZENPRO%2C%20saya%20ingin%20bertanya%20mengenai%20aplikasi%20CBT%20RAYZEN.` (`target="_blank" rel="noopener noreferrer"`).
- Menambahkan kelas `.bg-emerald-50\/70` pada `src/index.css` agar kartu WhatsApp tetap memiliki kontras optimal di tema **LIGHT**, **DIM**, dan **DARK**.

---

## 10. Audit Keamanan & RBAC

- **Otorisasi Endpoint:** Diverifikasi melalui uji otomatis (`phase9_4_license_and_whatsapp.test.ts` & `phase9_3_cbt_rayzen.test.ts`) bahwa role `operator`, `guru`, `pengawas`, dan `peserta` semuanya menerima **HTTP 403** saat mengakses `GET/PUT /api/admin/zenpro-contact` maupun `/api/admin/promotion/*`.
- **Keamanan Tautan Eksternal:** Seluruh tautan WhatsApp hanya menerima format nomor tervalidasi yang menghasilkan URL `https://wa.me/<digits>?text=...` dengan atribut `target="_blank" rel="noopener noreferrer"`. Skema berbahaya seperti `javascript:` atau input non-numerik ditolak di frontend dan backend (`HTTP 400`).
- **Kerahasiaan & Keterpisahan Identitas:** Versi rilis produk tetap `CBT RAYZEN v1.0.0` (engine `v9.3.0`), hak cipta produk tetap `© 2026 Maher Zen. All Rights Reserved.`, sedangkan profil sekolah `SMK AL IHSAN KRIAN` (NPSN `69990338`) tetap terpisah pada `school_settings`.

---

## 11. Daftar File yang Ditambahkan & Dimodifikasi

**File Baru:**
- `docs/THIRD_PARTY_LICENSES.md`
- `server/tests/phase9_4_license_and_whatsapp.test.ts`
- `PHASE_9_4_REPORT.md`

**File Dimodifikasi:**
- `LICENSE`
- `COPYRIGHT`
- `docs/ZENPRO_EDUCATION_LICENSE.md`
- `README.md`
- `shared/productIdentity.ts`
- `server/db/migrations.ts`
- `server/services/productService.ts`
- `src/types/index.ts`
- `src/components/common/AdminPromoModal.tsx`
- `src/views/modules/AboutProductView.tsx`
- `src/views/modules/ZenproAdminConfigView.tsx`
- `src/index.css`
- `server/tests/phase9_3_cbt_rayzen.test.ts`
- `SHA256SUMS.txt`

---

## 12. Hasil Pengujian yang Benar-Benar Dijalankan

| Pengujian | Status | Detail Aktual |
| :--- | :--- | :--- |
| TypeScript Check (`npm run lint` / `tsc --noEmit`) | **PASS** | 0 error. |
| Production Frontend Build (`npm run build` / `vite build`) | **PASS** | Kompilasi bersih tanpa error. |
| Suite Khusus Phase 9.4 (`server/tests/phase9_4_license_and_whatsapp.test.ts`, isolated `/tmp` DB) | **PASS** | 6/6 test lulus (normalisasi & URL builder WhatsApp, identitas `v1.0.0` vs lisensi `v1.1`, audit dokumen & SPDX pihak ketiga, RBAC `403` + cooldown 60 menit + payload kontak popup, CRUD validasi/pengosongan + proteksi non-overwrite Migration `v13`, integritas SQLite & isolasi sekolah). |
| Seluruh Suite Regresi (`npm test`, isolated `/tmp` DB) | **PASS** | **178/178 test lulus di 18 suite**, 0 gagal, 0 dilewati. |
| Upgrade Produksi Nyata (`v12 → v13` pada `data/tka_smk_pro.db`) | **PASS** | `integrity_check = ok`, `foreign_key_check = []`, `schemaVersion = 13`, `official_whatsapp = '0895327630045'`, profil `SMK AL IHSAN KRIAN` (`69990338`) utuh. |
| Verifikasi Browser End-to-End (`playwright-cli`, Chromium `1440×900`) | **PASS** | Admin login menampilkan `AdminPromoModal` dengan tombol **`Hubungi ZENPRO via WhatsApp`** (`href` persis sesuai spesifikasi, `target="_blank"`, `rel="noopener noreferrer"`), tombol `Tutup` menutup popup dengan bersih, reload mematuhi cooldown 60 menit; halaman `Tentang Aplikasi` diverifikasi visual pada mode **LIGHT**, **DIM**, dan **DARK**; `Promosi & Kontak ZENPRO` menampilkan pratinjau `wa.me/62895327630045` & `Pratinjau Popup` bersih di mode **DARK**; login **Guru** (`guru.tkj`) diverifikasi tidak memunculkan popup promo & tidak menampilkan menu admin promo, namun dapat mengakses `Tentang Aplikasi` dengan kontak WhatsApp resmi. **0 console error, 0 console warning.** |

---

## 13. Pengujian yang Belum Dijalankan (Transparansi)

- **Uji Beban 500 Peserta Serentak (*Load Testing*):** Tidak dijalankan pada fase ini karena fokus Phase 9.4 adalah pembaruan lisensi v1.1 dan integrasi kontak resmi WhatsApp (panduan tetap tersedia di `docs/LOAD_TESTING_GUIDE.md`).
- **Uji Buka Aplikasi WhatsApp Eksternal pada Perangkat Seluler/Desktop Nyata:** Lingkungan headless Chromium memverifikasi atribut DOM tautan (`href`, `target="_blank"`, `rel="noopener noreferrer"`) dan format URL `https://wa.me/62895327630045?text=...`, namun tidak menavigasi keluar ke layanan eksternal `wa.me` pihak ketiga.
- **Git Commit / Git Push Otomatis:** Tidak dilakukan; tidak ada repositori `.git` lokal di dalam workspace kontainer.

---

## 14. Catatan Keterbatasan Hukum & Lisensi

- Teks **ZENPRO EDUCATION LICENSE — Version 1.1 (2026)** disusun sebagai dokumen kebijakan lisensi perangkat lunak pendidikan yang terstruktur dan transparan, namun **belum ditinjau, disahkan, atau disertifikasi secara formal oleh konsultan hukum independen**.
- Disarankan melakukan peninjauan oleh konsultan hukum Indonesia yang berkompeten sebelum menggunakan teks lisensi ini sebagai dasar kontrak komersial bernilai besar atau langkah penegakan hukum formal.

---

## 15. Rekomendasi Langkah Berikutnya

1. Lakukan peninjauan hukum (*legal review*) terhadap `LICENSE` v1.1 dan `docs/ZENPRO_EDUCATION_LICENSE.md` sebelum penandatanganan kerja sama lisensi komersial resmi.
2. Saat memublikasikan repositori ke GitHub, sertakan tag rilis `v1.0.0` bersama file `SHA256SUMS.txt` agar sekolah pengguna dapat memverifikasi keaslian distribusi resmi CBT RAYZEN.
3. Simpan salinan cadangan `data/backups/sqlite-snapshots/snapshot_phase9_4_pre_v12.db` dan `backup_tka_smk_2026-12-05T14-01-59-609Z_cb15f3.json` di media eksternal sesuai SOP operasional sekolah.
