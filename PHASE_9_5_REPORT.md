# PHASE 9.5 REPORT — PERMANENT ZENPRO IDENTITY, VOLUNTARY DONATION MESSAGE & ADMIN CLEANUP

**Product Release:** CBT RAYZEN v1.0.0 *(preserved — unchanged)*  
**Internal Engine Version:** v9.3.0 *(preserved — unchanged)*  
**Product Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)  
**License:** ZENPRO EDUCATION LICENSE — Version 1.1 (2026) *(preserved — unchanged)*  
**Official Permanent WhatsApp:** `0895327630045` (`62895327630045`)  
**Official Permanent WhatsApp URL:** `https://wa.me/62895327630045?text=Halo%20ZENPRO%2C%20saya%20ingin%20bertanya%20mengenai%20aplikasi%20CBT%20RAYZEN.`  
**Database Schema Version:** `v13` *(preserved — zero destructive migrations)*  
**Pre-Phase-9.5 SQLite Backup Snapshot:** `data/backups/sqlite-snapshots/snapshot_phase9_5_pre.db` (SHA-256: `7bb814a6483097ec0d795b3d75673410b0064fa853744cc5a4284ad43494fe6e`)  
**Report Date:** 2026-12-05

---

## 1. Ringkasan Perubahan

Phase 9.5 mengunci identitas resmi **ZENPRO for Education**, pesan misi pendidikan dan ajakan donasi sukarela, serta nomor WhatsApp resmi `0895327630045` menjadi **konstanta permanen di dalam source code aplikasi** (`shared/productIdentity.ts`). Seluruh mekanisme yang sebelumnya memungkinkan Administrator sekolah mengubah isi popup promosi atau nomor WhatsApp — termasuk menu **Promosi & Kontak ZENPRO**, halaman editor frontend, method client API, pembacaan/penulisan tabel konfigurasi lama di backend, serta endpoint mutasi — telah dihapus atau dinonaktifkan permanen di sisi server.

Versi produk tetap **CBT RAYZEN v1.0.0**, lisensi tetap **ZENPRO Education License Version 1.1 (2026)**, dan seluruh data sekolah produksi (**SMK AL IHSAN KRIAN**, NPSN `69990338`, Dapodik, akun pengguna, CBT, E-Learning, penilaian, dan backup) tetap utuh tanpa reset atau perubahan destruktif.

---

## 2. Status Popup Permanen

- **Komponen:** `src/components/common/AdminPromoModal.tsx` (tetap menggunakan komponen popup eksisting; tidak ada popup kedua).
- **Sifat Konten:** 100% permanen, dibaca langsung dari konstanta `Object.freeze(...)` `ZENPRO_PERMANENT_POPUP_CONTENT` dan `ZENPRO_OFFICIAL_CONTACT` di `shared/productIdentity.ts` (tidak dapat diedit oleh Admin sekolah maupun melalui database).
- **Pembatasan Role:** Eksklusif **Administrator** (dijaga di sisi server oleh `requireRoles(['admin'])` dan guard sisi klien `user.roleName === 'admin'`).
- **Cooldown & Pengamanan Ujian:**
  - Cooldown server-side minimal **60 menit** (`PERMANENT_ADMIN_POPUP_COOLDOWN_MINUTES = 60`) dicatat per akun Admin pada tabel `admin_promotion_impressions`.
  - Reload halaman dan perpindahan menu tidak memunculkan popup berulang dalam jendela 60 menit.
  - Tidak pernah muncul pada tampilan kritis (`system-reset`, `backup-restore`, `dapodik-integration`, `live-proctoring`, `proctoring`, `student-exam-portal`) dan tidak mengganggu autosave atau jalannya ujian.
  - Tombol `Tutup`, ikon `X`, dan tombol `Escape` menutup modal dengan bersih.
- **Tata Letak Responsif:** Header dan footer tetap terpaku (*sticky*), isi dapat di-scroll (`overflow-y-auto` pada `max-h-[90vh]`) di layar kecil/smartphone, dan tampil penuh di atas lipatan (*above the fold*) pada layar desktop `1440×900`.

---

## 3. Status Pesan Donasi

Seluruh isi pesan resmi **ZENPRO FOR EDUCATION — Berbagi Kebaikan, Menguatkan Pendidikan** tertanam permanen dan tampil konsisten di popup Admin maupun halaman Tentang Aplikasi:

- Lead statement: *"Pendidikan yang baik seharusnya dapat dijangkau oleh siapa saja."*
- Empat paragraf inti tentang ikhtiar CBT RAYZEN, nilai manfaat ilmu, ajakan donasi secara sukarela, serta penegasan tidak adanya kewajiban, tidak adanya nominal minimum, dan tidak adanya perbedaan layanan.
- Kalimat penekanan & refleksi: *"Sekecil apa pun kebaikan yang diberikan, semoga menjadi bagian dari manfaat yang lebih besar bagi dunia pendidikan."* dan *"Karena terkadang, sesuatu yang kita berikan dengan ikhlas dapat menjadi jalan kebaikan yang manfaatnya terus mengalir."*
- Highlight misi utama: *"Kami tidak ingin teknologi pendidikan hanya menjadi milik mereka yang mampu membayar mahal. Kami ingin teknologi ini juga membawa manfaat bagi mereka yang membutuhkan."*
- **Prinsip 100% Sukarela:** Tidak ada penguncian fitur, tidak ada nominal minimum, tidak ada tombol "Bayar Donasi", tidak ada nomor rekening/QRIS palsu, dan tidak ada sistem transaksi pembayaran otomatis.

---

## 4. Status Nomor WhatsApp Permanen

- **Sumber Tunggal (Single Source of Truth):** `shared/productIdentity.ts`
  - `OFFICIAL_ZENPRO_WHATSAPP_LOCAL = '0895327630045'`
  - `OFFICIAL_ZENPRO_WHATSAPP_INTERNATIONAL = '62895327630045'`
  - `OFFICIAL_ZENPRO_WHATSAPP_MESSAGE = 'Halo ZENPRO, saya ingin bertanya mengenai aplikasi CBT RAYZEN.'`
  - `OFFICIAL_ZENPRO_WHATSAPP_URL = 'https://wa.me/62895327630045?text=Halo%20ZENPRO%2C%20saya%20ingin%20bertanya%20mengenai%20aplikasi%20CBT%20RAYZEN.'`
- **Keamanan Tautan:** Menggunakan elemen `<a href="..." target="_blank" rel="noopener noreferrer">` dengan guard validasi `https://wa.me/` agar tidak pernah merender tautan rusak; tidak menggunakan WhatsApp Business API.
- **Immutability:** Nomor WhatsApp tidak dapat diubah melalui UI Admin, endpoint API, maupun modifikasi tabel database lama; pembaruan di masa depan hanya melalui rilis source code resmi ZENPRO.

---

## 5. Status Penghapusan Menu Promosi & Kontak ZENPRO

- **Sidebar (`src/components/common/Sidebar.tsx`):** Menu `Promosi & Kontak ZENPRO` (`zenpro-admin-config`) dan import ikon `Sparkles` yang tidak terpakai telah dihapus.
- **Routing & Role Map (`src/App.tsx`):** Import `ZenproAdminConfigView`, entri `VIEW_ALLOWED_ROLES['zenpro-admin-config']`, dan `case 'zenpro-admin-config':` telah dihapus.
- **Komponen Editor (`src/views/modules/ZenproAdminConfigView.tsx`):** File dihapus secara permanen.
- **Client API (`src/services/api.ts`) & Tipe (`src/types/index.ts`):** Method `getAdminPromotionConfig`, `updateAdminPromotionConfig`, `getZenproContactConfig`, `updateZenproContactConfig`, serta interface `AdminPromotionConfig` dihapus.
- **Permission Database:** Hasil audit pada tabel `permissions` menunjukkan hanya 8 permission inti sistem (`backup.manage`, `bank.manage`, `exam.participate`, `master.manage`, `proctor.monitor`, `report.view`, `schedule.manage`, `sys.all`) tanpa permission khusus promosi, sehingga tidak ada perubahan yang berisiko memengaruhi RBAC modul lain.

---

## 6. Status Penghapusan atau Penonaktifan Endpoint Lama

Diperiksa dan dikunci di sisi server (`server/routes/api.ts` & `server/services/productService.ts`):

| Endpoint | Status Phase 9.5 | Respons Non-Admin | Respons Admin |
| :--- | :--- | :--- | :--- |
| `GET /api/admin/promotion/active` | **Aktif (Read-Only Permanen)** | `403 Forbidden` | `200 OK` (pesan permanen + kontak permanen + cooldown 60 menit) |
| `POST /api/admin/promotion/ack` | **Aktif (Cooldown Tracker)** | `403 Forbidden` | `200 OK` (mencatat timestamp cooldown `SHOWN`/`DISMISSED`) |
| `ALL /api/admin/promotion/config` | **Dinonaktifkan Permanen** | `403 Forbidden` | `410 Gone` (`code: ZENPRO_IDENTITY_IMMUTABLE`) |
| `ALL /api/admin/zenpro-contact` | **Dinonaktifkan Permanen** | `403 Forbidden` | `410 Gone` (`code: ZENPRO_IDENTITY_IMMUTABLE`) |

Fungsi mutasi `updateAdminPromotionConfig()` dan `updateZenproContactConfig()` telah dihapus sepenuhnya dari `server/services/productService.ts` sehingga tidak ada jalur server tersembunyi untuk mengubah konten atau nomor WhatsApp.

---

## 7. Status Konfigurasi Database Lama

- **Decoupling Aman (Non-Destruktif):**
  - `server/services/productService.ts` tidak lagi membaca maupun menulis ke tabel `admin_promotion_settings` dan `zenpro_contact_settings`.
  - Tabel `admin_promotion_impressions` tetap digunakan secara eksklusif untuk melacak timestamp cooldown 60 menit per akun Administrator.
  - Tabel `admin_promotion_settings` dan `zenpro_contact_settings` sengaja **tidak di-DROP** agar paket backup/restore JSON dari skema `v12`/`v13` (`server/services/backupService.ts`) tetap 100% kompatibel tanpa error migrasi destruktif.
  - Diuji secara otomatis (`phase9_5_permanent_zenpro.test.ts` Test 4): meskipun baris pada `admin_promotion_settings` dan `zenpro_contact_settings` diubah langsung di SQLite, runtime API (`/api/product-identity` dan `/api/admin/promotion/active`) mengabaikannya sepenuhnya dan tetap mengembalikan identitas serta nomor WhatsApp permanen dari source code.
- **Audit Akhir Database Produksi (`data/tka_smk_pro.db`):**
  - `PRAGMA integrity_check = ok`, `PRAGMA foreign_key_check = []` (0 pelanggaran), `schemaVersion = 13`.
  - Profil sekolah tetap `SMK AL IHSAN KRIAN` (`NPSN: 69990338`, `SMK`), 7 akun pengguna utuh, seluruh preferensi tema bersih di `light`.

---

## 8. Status Halaman Tentang Aplikasi

- **File:** `src/views/modules/AboutProductView.tsx`
- Menampilkan secara read-only (tanpa form pengeditan maupun form pembayaran):
  - Identitas resmi **CBT RAYZEN v1.0.0** (`Internal Engine Build: v9.3.0`), **ZENPRO for Education**, **Maher Zen**, `© 2026 Maher Zen. All Rights Reserved.`, dan pemisahan profil sekolah aktif (`SMK AL IHSAN KRIAN`, NPSN `69990338`).
  - Ringkasan **ZENPRO EDUCATION LICENSE v1.1 (2026)** (Non-OSI Proprietary), pemisahan data sekolah berdasarkan UU PDP, dan catatan peninjauan hukum.
  - Kartu **Berbagi Kebaikan, Menguatkan Pendidikan (`100% SUKARELA`)** berisi misi pendidikan, ajakan donasi sukarela yang bijak, dan kutipan misi utama.
  - Kartu **KONTAK RESMI ZENPRO** menampilkan `WhatsApp: 0895327630045`, tombol **`Hubungi ZENPRO via WhatsApp`**, dan pernyataan komitmen layanan tanpa penguncian fitur.

---

## 9. Hasil Pengujian Semua Role

| Role | Uji API Server (Automated) | Uji Browser Nyata (`playwright-cli`) |
| :--- | :--- | :--- |
| **Admin** (`admin`) | `GET /api/admin/promotion/active` → `200` (konten & WhatsApp permanen + cooldown 60 menit); legacy `GET/PUT/POST/DELETE /api/admin/promotion/config` & `/api/admin/zenpro-contact` → `410 Gone`. | Popup permanen tampil otomatis, `Tutup` menutup bersih, reload mematuhi cooldown 60 menit, menu `Promosi & Kontak ZENPRO` tidak ada di sidebar, `Tentang Aplikasi` tampil lengkap. |
| **Operator** (`operator`) | `/api/admin/promotion/*` & legacy config endpoints → `403 Forbidden`. | Login `operator` diverifikasi tidak memunculkan popup. |
| **Guru** (`guru.tkj`) | `/api/admin/promotion/*` & legacy config endpoints → `403 Forbidden`. | Login `guru.tkj` diverifikasi tidak memunculkan popup; `Tentang Aplikasi` via footer menampilkan misi & WhatsApp resmi. |
| **Pengawas** (`pengawas1`) | `/api/admin/promotion/*` & legacy config endpoints → `403 Forbidden`. | Terlindung oleh guard klien `roleName !== 'admin'` & server `403` *(login browser individual tidak diulang terpisah karena memakai guard yang sama)*. |
| **Peserta / Siswa** (`siswa.tkj1`) | `/api/admin/promotion/*` & legacy config endpoints → `403 Forbidden`. | Terlindung oleh guard klien `roleName !== 'admin'` & server `403` *(login browser individual tidak diulang terpisah karena memakai guard yang sama)*. |

---

## 10. Hasil Pengujian Tiga Tema (`LIGHT`, `DIM`, `DARK`)

Diverifikasi secara visual menggunakan tangkapan layar Chromium headless (`1440×900`):

- **Popup Permanen ZENPRO (`AdminPromoModal`):** Diverifikasi pada tema **LIGHT**, **DIM**, dan **DARK** — seluruh isi pesan, kutipan misi (tinted blue), kartu WhatsApp resmi (tinted emerald), tombol **`Hubungi ZENPRO via WhatsApp`**, tanda tangan, badge kebijakan Admin-only 60 menit, dan tombol `Tutup` terbaca tajam tanpa clipping dan muat utuh di atas lipatan layar desktop.
- **Halaman Tentang Aplikasi (`AboutProductView`):** Diverifikasi penuh (*fullPage*) pada tema **LIGHT**, **DIM**, dan **DARK** — seluruh kartu identitas, lisensi v1.1, misi pendidikan, dan kontak WhatsApp resmi memiliki kontras konsisten dan nol console error.

---

## 11. Hasil Regresi

Seluruh pengujian otomatis dijalankan menggunakan database temp terisolasi (`mktemp -d`, `DATABASE_PATH` & `BACKUP_DIR` di `/tmp`) sehingga tidak menyentuh `data/tka_smk_pro.db`:

- **Total Suite Regresi (`npm test`):** **19 suite, 183 test — 183 PASS, 0 FAIL, 0 SKIPPED.**
- Cakupan suite yang lulus penuh mencakup: Authentication, RBAC, CBT Engine & Autosave, Exam Scheduling, Anti-Cheat, Dapodik Integration (Foundation, Probe, Identity, Mapping, Full Sync & Auto-Accounts), E-Learning (Admin, Teacher, Student Portal), Assessment & Rapor, Exam Operations & Menu Reorganization, Cloudflare Tunnel, Backup & Restore, Phase 9.3 CBT RAYZEN Identity & Themes, Phase 9.4 License v1.1 & WhatsApp, dan **Phase 9.5 Permanent ZENPRO Identity & Cleanup (`5/5 PASS`)**.
- **Browser Console:** `0` console error, `0` console warning.

---

## 12. Daftar File yang Diubah dan Dihapus

**File Dihapus:**
- `src/views/modules/ZenproAdminConfigView.tsx`

**File Baru:**
- `server/tests/phase9_5_permanent_zenpro.test.ts`
- `PHASE_9_5_REPORT.md`

**File Dimodifikasi:**
- `shared/productIdentity.ts`
- `server/services/productService.ts`
- `server/routes/api.ts`
- `src/types/index.ts`
- `src/services/api.ts`
- `src/App.tsx`
- `src/components/common/Sidebar.tsx`
- `src/components/common/AdminPromoModal.tsx`
- `src/views/modules/AboutProductView.tsx`
- `server/tests/phase9_3_cbt_rayzen.test.ts`
- `server/tests/phase9_4_license_and_whatsapp.test.ts`
- `SHA256SUMS.txt` *(diregenerasi untuk 123 file rilis resmi)*

---

## 13. Status Build dan TypeScript

- **TypeScript (`npm run lint` / `tsc --noEmit`):** **PASS** (0 error).
- **Frontend Production Build (`npm run build` / `vite build`):** **PASS** (kompilasi bersih).

---

## 14. Catatan Keamanan

- **Server-Side Enforcement:** Penghapusan menu frontend disertai penonaktifan permanen endpoint mutasi di backend (`410 Gone` untuk Admin, `403 Forbidden` untuk seluruh role non-Admin) serta penghapusan fungsi update dari `productService.ts`.
- **Anti-Tampering Konfigurasi DB:** Konten identitas, pesan donasi sukarela, dan nomor WhatsApp tidak lagi bergantung pada tabel SQLite yang dapat dimodifikasi, sehingga manipulasi langsung pada tabel lama tidak memengaruhi output aplikasi.
- **Keamanan Tautan Eksternal:** Tautan WhatsApp dibentuk dari konstanta yang telah divalidasi (`https://wa.me/62895327630045?text=...`) dengan atribut `target="_blank" rel="noopener noreferrer"`.

---

## 15. Masalah yang Belum Terselesaikan / Catatan Keterbatasan

- **Tidak ada defect fungsional maupun visual yang tersisa** pada lingkup Phase 9.5.
- **Catatan Transparansi Pengujian:**
  - Pengujian browser interaktif dilakukan pada viewport desktop `1440×900` untuk role Admin, Operator, dan Guru; untuk role Pengawas dan Siswa, verifikasi otorisasi (`403`) diuji penuh melalui suite pengujian HTTP otomatis (`phase9_5_permanent_zenpro.test.ts`) dan guard klien yang identik.
  - Headless browser tidak membuka aplikasi WhatsApp pihak ketiga di luar container, namun atribut DOM `href`, `target="_blank"`, dan `rel="noopener noreferrer"` telah terverifikasi persis.
  - Tidak dilakukan `git commit` / `git push` otomatis (lingkungan workspace tidak memiliki repositori `.git` lokal).
