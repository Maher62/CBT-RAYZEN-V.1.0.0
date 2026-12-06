# CBT RAYZEN — by ZENPRO for Education

**CBT RAYZEN v1.0.0** *(Internal Engine v9.3.0)*  
**Professional Computer Based Test & Integrated E-Learning Platform**

Created by **Maher Zen**  
`© 2026 Maher Zen. All Rights Reserved.`

---

## Tentang CBT RAYZEN

**CBT RAYZEN** adalah platform asesmen berbasis komputer (*Computer Based Test*) dan **E-Learning** terpadu yang dirancang khusus untuk sekolah, madrasah, dan lembaga pendidikan multi-jenjang (**SD, MI, SMP, MTs, SMA, MA, SMK, dan Lainnya**). Dibangun dengan arsitektur *server-authoritative* berbasis **Node.js (`node:sqlite` WAL)** + **React 19 + TypeScript**, CBT RAYZEN berjalan cepat pada jaringan LAN lokal sekolah tanpa ketergantungan internet, serta siap diakses secara publik melalui **Cloudflare Tunnel** bila dibutuhkan.

> **Histori Produk:** CBT RAYZEN v1.0.0 merupakan rilis identitas produk independen di bawah merek **ZENPRO for Education**, berevolusi dengan kompatibilitas penuh (*zero-data-loss*) dari baseline internal stabil `v9.2.0` (*CBT TKA SMK PROFESSIONAL*). Lihat [Panduan Migrasi Identitas](./docs/PRODUCT_REBRANDING_MIGRATION.md) dan [CHANGELOG.md](./CHANGELOG.md).

---

## Fitur Utama

### 1. Mesin Ujian CBT Profesional (*Server-Authoritative*)
- Mendukung **5 tipe soal** standar AKM/TKA: Pilihan Ganda (PG), Pilihan Ganda Kompleks (PGK), Menjodohkan (*Matching*), Isian Singkat, dan Uraian/Esai.
- Timer dan batas waktu otoritatif di sisi server, autosave + buffer offline klien, idempotensi simpan jawaban, dan kontrol konkurensi (*optimistic versioning*).
- Pengawasan *anti-cheat* transparan berbasis integritas browser (deteksi perpindahan tab, kehilangan fokus, layar penuh, auto-lock 3 pelanggaran, pembukaan kunci oleh pengawas).
- Pusat Cetak administrasi ujian (Kartu Peserta, Kartu Meja/Ruang, Daftar Hadir, Berita Acara, dan Rekap Nilai).

### 2. E-Learning & Pengolahan Nilai / Rapor Terpadu
- **Admin E-Learning**: Pengaturan modul global, batas unggahan, dan monitoring aktivitas belajar.
- **Portal Guru**: Jadwal Pelajaran, Materi Pembelajaran (HTML tersanitasi + lampiran privat), Tugas & Penilaian, Kalender Belajar, Kehadiran Harian & Bulanan (ekspor Excel), Catatan Guru (`INTERNAL` vs `STUDENT_VISIBLE`), KKM/KKTP & Bobot, Indikator Nilai, Impor Nilai CBT resmi, dan Data Rapor.
- **Portal Siswa**: Dashboard Belajar, Ruang Ujian CBT, Materi, Tugas, Jadwal, Nilai Rilis, Kehadiran, Catatan Pembelajaran, dan Profil.

### 3. Tiga Mode Tema Tampilan (Per Akun Pengguna)
- **LIGHT** (Terang), **DIM** (Redup / Abu-abu lembut), dan **DARK** (Gelap profesional).
- Preferensi tema disimpan secara persisten **per akun pengguna** di server sehingga setiap akun (Admin, Operator, Guru, Pengawas, Siswa) memiliki pilihan tema independen.
- Keterbacaan soal (teks HTML, tabel, rumus, dan gambar) serta tampilan cetak putih bersih dijaga pada seluruh tema.

### 4. Multi-Jenjang, Dapodik Opsional & Cloudflare Tunnel
- Adaptif untuk jenjang `SD/MI`, `SMP/MTs`, `SMA/MA`, `SMK`, dan `LAINNYA` dengan **First-Run Setup Wizard** pada instalasi baru yang aman secara default (`SEED_DEMO_DATA=false`).
- Integrasi opsional **Dapodik lokal** dengan enkripsi token lokal dan pembuatan akun terkelola.
- Pengaturan **Favicon Browser Tab** (PNG/ICO/SVG tersanitasi) dan **Cloudflare Tunnel** (uji konektivitas HTTPS anti-SSRF).
- Identitas resmi **ZENPRO for Education** permanen pada halaman **Tentang Aplikasi** serta popup informasi resmi khusus Administrator (cooldown server minimal 60 menit) dengan pesan dukungan sukarela yang tidak mengunci fitur.

---

## Prasyarat Sistem

- **Node.js v22.5+ LTS** *(wajib untuk modul bawaan `node:sqlite`)*
- **npm** *(package manager standar repositori ini dengan `package-lock.json`)*
- **RAM**: Minimal 2 GB untuk uji coba dasar; disarankan **4 GB+** untuk pelaksanaan ujian bersamaan.
- Lihat estimasi kebutuhan perangkat keras berdasarkan jumlah *concurrent users*, jaringan LAN, dan SQLite WAL pada [Server Requirements & Deployment Recommendations](./docs/SERVER_REQUIREMENTS.md).

---

## Panduan Cepat Instalasi

```bash
# 1. Klon repositori resmi dan pasang dependensi
git clone <https://github.com/Maher62/CBT-RAYZEN-V.1.0.0.git>
cd cbt-rayzen
npm install

# 2. Salin konfigurasi lingkungan
cp .env.example .env
# Catatan Keamanan:
# Secara default SEED_DEMO_DATA bernilai "false" (tidak membuat akun demo maupun password default).
# Hanya atur SEED_DEMO_DATA="true" jika ingin memuat data uji sintetis di lingkungan non-produksi.

# 3. Bangun aset produksi dan jalankan server
npm run build
npm start
```

Buka `http://localhost:3000` (atau alamat IP LAN server). Pada database baru (dengan `SEED_DEMO_DATA="false"`), **Wizard Instalasi Awal CBT RAYZEN** akan tampil satu kali untuk mengatur profil sekolah dan membuat akun Super Admin pertama dengan sandi kuat pilihan Anda.

---

## Pengujian Otomatis yang Aman Terhadap Database Produksi

Seluruh pengujian otomatis dijalankan melalui runner terisolasi (`npm test`) yang menegakkan mode `CBT_DB_MODE=test` serta database sementara di direktori `/tmp` sehingga tidak pernah menyentuh database produksi (`data/tka_smk_pro.db`):

```bash
npm test            # Menjalankan seluruh rangkaian pengujian terisolasi
npm run test:safety # Verifikasi khusus lapisan pengaman database (Phase 10.0A)
npm run lint        # Pengecekan tipe TypeScript (tsc --noEmit)
npm run build       # Kompilasi produksi Vite
```

Lihat detail pengamanan pengujian pada [`docs/TEST_DATABASE_SAFETY.md`](./docs/TEST_DATABASE_SAFETY.md).

---

## Upgrade dari Instalasi v9.2.0

Instalasi lama (`CBT TKA SMK PROFESSIONAL v9.2.0`) dapat diperbarui langsung ke **CBT RAYZEN v1.0.0** tanpa menghapus atau mereset database produksi:
1. Buat backup melalui menu **Backup & Restore** sebelum upgrade.
2. Tarik pembaruan kode, jalankan `npm install && npm run build`, lalu jalankan `npm start`.
3. Migrasi aditif `v12` akan otomatis berjalan sambil mempertahankan seluruh data sekolah, NPSN, Dapodik, bank soal, ujian, dan e-learning Anda.

Detail lengkap tersedia pada [docs/PRODUCT_REBRANDING_MIGRATION.md](./docs/PRODUCT_REBRANDING_MIGRATION.md).

---

## Lisensi & Hak Cipta

**CBT RAYZEN** dilisensikan di bawah **ZENPRO Education License — Version 1.1 (2026)**, yaitu lisensi pendidikan *proprietary* khusus (**bukan** lisensi Open Source OSI, bukan MIT, bukan Apache 2.0, bukan GPL, dan bukan BSD).

- `© 2026 Maher Zen. All Rights Reserved.`
- Lembaga pendidikan (termasuk satu yayasan untuk beberapa sekolah yang secara sah dikelolanya) diizinkan memasang, mengoperasikan, membuat *backup* internal, menunjuk teknisi IT, dan melakukan modifikasi internal untuk kebutuhan pendidikan dengan tetap mempertahankan pemberitahuan hak cipta serta identitas **CBT RAYZEN — ZENPRO for Education**.
- Data sekolah dan peserta didik tetap berada dalam kendali lembaga pengguna (memperhatikan UU Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi / UU PDP), terpisah dari hak cipta perangkat lunak.
- Dilarang memperjualbelikan ulang, menyewakan, mengemas ulang (*white-label*), menawarkan layanan SaaS komersial bagi pihak ketiga, atau meredistribusikan secara tidak sah tanpa izin tertulis dari pemegang hak cipta (**Maher Zen**).
- Selengkapnya baca [`LICENSE`](./LICENSE), [`COPYRIGHT`](./COPYRIGHT), [`docs/ZENPRO_EDUCATION_LICENSE.md`](./docs/ZENPRO_EDUCATION_LICENSE.md), dan inventaris lisensi pihak ketiga [`docs/THIRD_PARTY_LICENSES.md`](./docs/THIRD_PARTY_LICENSES.md).

### Kontak Resmi & Dukungan Sukarela
- **Kontak Resmi ZENPRO for Education:** WhatsApp **0895327630045** ([`https://wa.me/62895327630045`](https://wa.me/62895327630045)) — ditetapkan secara permanen sebagai kontak resmi pengembang pada halaman **Tentang Aplikasi** dan popup informasi Administrator untuk pertanyaan produk, dukungan teknis, kerja sama pendidikan, dan informasi lisensi.
- **Donasi Sukarela:** Dukungan atau donasi untuk pengembangan **ZENPRO for Education** bersifat **100% sukarela**, tidak wajib, dan tidak memengaruhi hak penggunaan maupun kelengkapan fitur CBT RAYZEN di sekolah.

---

## Indeks Dokumentasi Resmi

| Dokumen | Ringkasan |
| :--- | :--- |
| [`LICENSE`](./LICENSE) & [`COPYRIGHT`](./COPYRIGHT) | Teks kanonis **ZENPRO Education License Version 1.1 (2026)** dan pernyataan hak cipta Maher Zen. |
| [`SECURITY.md`](./SECURITY.md) | Kebijakan pelaporan kerentanan, arsitektur keamanan, & mitigasi dependensi. |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | Panduan kontribusi & batas kepatuhan lisensi proprietary ZENPRO. |
| [`docs/ZENPRO_EDUCATION_LICENSE.md`](./docs/ZENPRO_EDUCATION_LICENSE.md) | Dokumentasi penjelasan lisensi v1.1 (Bahasa Indonesia & Inggris), hak modifikasi internal, yayasan, & UU PDP. |
| [`docs/THIRD_PARTY_LICENSES.md`](./docs/THIRD_PARTY_LICENSES.md) | Inventaris aktual lisensi pustaka sumber terbuka pihak ketiga (`package-lock.json`). |
| [`docs/TEST_DATABASE_SAFETY.md`](./docs/TEST_DATABASE_SAFETY.md) | Arsitektur pengaman database produksi & isolasi test suite (Phase 10.0A). |
| [`docs/PUBLIC_DATA_PRIVACY_AUDIT.md`](./docs/PUBLIC_DATA_PRIVACY_AUDIT.md) | Audit privasi publik, sanitasi data sekolah, dan proteksi `.gitignore` (Phase 10.1). |
| [`docs/XLSX_SECURITY_HARDENING.md`](./docs/XLSX_SECURITY_HARDENING.md) | Resolusi advisory `xlsx`, arsitektur engine OOXML/CSV aman, & batas validasi (Phase 10.2). |
| [`docs/GITHUB_RELEASE_CHECKLIST.md`](./docs/GITHUB_RELEASE_CHECKLIST.md) | Daftar periksa wajib sebelum publikasi rilis ke GitHub publik. |
| [`docs/PRODUCT_REBRANDING_MIGRATION.md`](./docs/PRODUCT_REBRANDING_MIGRATION.md) | Panduan migrasi dari v9.2.0 ke CBT RAYZEN v1.0.0 tanpa kehilangan data. |
| [`docs/RELEASE_INTEGRITY.md`](./docs/RELEASE_INTEGRITY.md) | Verifikasi SHA-256 (`SHA256SUMS.txt`), signed releases, & kebijakan GitHub. |
| [`docs/SERVER_REQUIREMENTS.md`](./docs/SERVER_REQUIREMENTS.md) | Estimasi spesifikasi server berdasarkan *concurrent users*, jaringan, & WAL. |
| [`docs/LOAD_TESTING_GUIDE.md`](./docs/LOAD_TESTING_GUIDE.md) | Metodologi dan skrip *load testing* terisolasi (`25`–`500` pengguna bertahap). |
| [`INSTALLATION_GUIDE.md`](./INSTALLATION_GUIDE.md) | Panduan instalasi Windows (Laragon), Linux (Ubuntu/Debian), & `.env`. |
| [`SECURITY_GUIDE.md`](./SECURITY_GUIDE.md) | Arsitektur keamanan, RBAC, hashing `scrypt` asinkron, anti-cheat, & sanitasi. |
| [`CHANGELOG.md`](./CHANGELOG.md) | Riwayat lengkap versi `v9.1.0`, `v9.2.0`, dan `CBT RAYZEN v1.0.0` (Phase 9.3–10.2). |
| [`PHASE_10_0A_REPORT.md`](./PHASE_10_0A_REPORT.md) | Laporan pengamanan database & isolasi pengujian otomatis (Phase 10.0A). |
| [`PHASE_10_1_REPORT.md`](./PHASE_10_1_REPORT.md) | Laporan kesiapan repositori publik, keamanan, & audit privasi (Phase 10.1). |
| [`PHASE_10_2_REPORT.md`](./PHASE_10_2_REPORT.md) | Laporan resolusi advisory `xlsx` & penguatan keamanan spreadsheet (Phase 10.2). |
