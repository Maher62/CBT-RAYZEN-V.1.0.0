# Security Policy — CBT RAYZEN

**Product:** CBT RAYZEN v1.0.0 *(Internal Engine v9.3.0)*  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)

---

## 1. Versi yang Didukung (*Supported Versions*)

| Versi Produk | Internal Engine | Status Dukungan Keamanan |
| :--- | :--- | :--- |
| **CBT RAYZEN v1.0.0** | `v9.3.0` | **Didukung Aktif** |
| Legacy `v9.2.0` / `v9.1.0` | `v9.2.0` / `v9.1.0` | Disarankan upgrade langsung (*zero-data-loss*) ke **CBT RAYZEN v1.0.0** |

---

## 2. Pelaporan Kerentanan Keamanan (*Responsible Disclosure*)

Jika Anda menemukan celah keamanan, kebocoran data, bypass otorisasi, atau kerentanan pada CBT RAYZEN:

1. **Jangan** mempublikasikan rincian eksploitasi secara terbuka di *GitHub Issues*, forum publik, atau media sosial sebelum perbaikan tersedia.
2. Laporkan secara privat melalui kontak resmi **ZENPRO for Education**:
   - **WhatsApp Resmi:** `0895327630045` ([`https://wa.me/62895327630045`](https://wa.me/62895327630045))
3. Sertakan informasi berikut untuk mempercepat verifikasi:
   - Ringkasan celah keamanan dan dampak potensial.
   - Langkah reproduksi yang jelas (*proof-of-concept* pada lingkungan uji terisolasi — jangan menguji pada server ujian sekolah yang sedang aktif).
   - Versi aplikasi (`v1.0.0` / commit hash) dan versi Node.js yang digunakan.

Kami berkomitmen menanggapi laporan yang valid secara cepat dan memprioritaskan perbaikan untuk keamanan data sekolah dan peserta didik.

---

## 3. Gambaran Arsitektur Keamanan CBT RAYZEN

- **Instalasi Awal Aman (*Secure-by-Default*):** `SEED_DEMO_DATA` bernilai `false` secara default; tidak ada akun atau sandi bawaan yang dibuat pada instalasi baru. Administrator utama dibuat melalui **First-Run Setup Wizard** dengan syarat kekuatan sandi.
- **Hashing Sandi Asinkron (`scrypt`):** Seluruh sandi pengguna disimpan menggunakan `crypto.scrypt` dengan salt acak per akun dan perbandingan *timing-safe* (`crypto.timingSafeEqual`). Login utama dijalankan secara asinkron agar tidak memblokir *event loop* Node.js.
- **Kontrol Akses Berbasis Peran (RBAC):** Penegakan peran di sisi server untuk `SUPER_ADMIN`, `ADMIN_OPERATOR`, `TEACHER`, `SUPERVISOR`, dan `STUDENT`, ditambah pemisahan sesi berbasis token acak (`httpOnly` / Bearer).
- **Perlindungan Brute-Force Terbatas Memori:** Endpoint login dan token CBT dilindungi `BoundedSlidingWindowLimiter` dengan jendela waktu (*TTL*) dan batas maksimum kunci untuk mencegah kebocoran memori pada lalu lintas tinggi.
- **Header Keamanan HTTP:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Content-Security-Policy` (`frame-ancestors 'self'` secara mutlak pada mode produksi & pengembangan lokal biasa, serta pengecualian terbatas khusus Preview non-produksi terverifikasi untuk `https://aistudio.google.com` dan `https://makersuite.google.com`), serta `Strict-Transport-Security` yang hanya aktif pada koneksi HTTPS (`req.secure` atau `x-forwarded-proto: https`).
- **Enkripsi & Privasi Data:** Token integrasi Dapodik dienkripsi di penyimpanan lokal dengan kunci acak per instalasi; berkas E-Learning disimpan di luar direktori statis publik (`data/elearning_files/`) dan disajikan hanya melalui endpoint terotorisasi; seluruh HTML materi dan soal disanitasi dari skrip/XSS.
- **Anti-SSRF:** Fitur uji konektivitas Cloudflare Tunnel dan integrasi jaringan menerapkan validasi protokol/host untuk mencegah akses jaringan internal yang tidak semestinya.
- **Pemrosesan Spreadsheet Aman (Phase 10.2):** Seluruh impor dan ekspor `.xlsx`/`.csv` diproses melalui engine OOXML/CSV native terproteksi (`server/services/spreadsheetEngine.ts`) berbasis `fflate` (MIT) & `saxen` (MIT), tanpa eksekusi formula, menolak makro (`.xlsm`/`.xlsb`/`vbaProject.bin`), format biner lama (`.xls` OLE2), XXE (`<!DOCTYPE`/`<!ENTITY>`), ZIP bomb, Zip-Slip, Prototype Pollution, serta menetralkan *formula injection* pada seluruh ekspor.
- **Isolasi Database Produksi:** Test suite otomatis wajib berjalan di bawah `CBT_DB_MODE=test` dengan database sementara di `/tmp` (`server/db/safetyGuard.ts`).

---

## 4. Transparansi Audit Dependensi (`npm audit`)

Pada rilis **CBT RAYZEN v1.0.0** (Phase 10.2), pemindaian `npm audit` mencatat:
- **0 Critical**, **0 High**, **0 Moderate**, **0 Low** (**`found 0 vulnerabilities`**).
- Kerentanan HIGH sebelumnya dari `xlsx@0.18.5` (`GHSA-4r6h-8v6p-xvw6` Prototype Pollution & `GHSA-5pgg-2g8v-p4x9` ReDoS) telah **dihapus dan diselesaikan secara permanen** dengan migrasi ke engine spreadsheet native terproteksi berbasis `fflate@0.8.3` dan `saxen@12.0.1` (`docs/XLSX_SECURITY_HARDENING.md`).

---

## 5. Praktik Wajib Administrator Sekolah

1. **Jangan pernah** mengunggah berkas `.env`, `data/*.db*`, `data/backups/`, `data/elearning_files/`, atau `uploads/` ke repositori publik.
2. Segera ubah sandi sementara (*one-time generated password*) saat pertama kali masuk.
3. Jangan mengekspos port **Dapodik (`5774`)** ke internet publik; gunakan hanya di jaringan LAN privat sekolah.
4. Jika mengakses CBT RAYZEN melalui internet publik, gunakan **HTTPS** (misalnya via Cloudflare Tunnel atau reverse proxy TLS) dan atur `TRUST_PROXY` sesuai topologi proxy Anda.
5. Lakukan backup berkala melalui menu **Backup & Restore** dan simpan salinan cadangan di media terpisah yang aman.
