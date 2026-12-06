# Panduan Migrasi Identitas Produk: CBT TKA SMK PROFESSIONAL → CBT RAYZEN

**Identitas Rilis Baru:** `CBT RAYZEN v1.0.0`  
**Merek Resmi:** `ZENPRO for Education`  
**Pencipta & Pemegang Hak Cipta:** `Maher Zen` (`© 2026 Maher Zen. All Rights Reserved.`)  
**Versi Engine Internal:** `v9.3.0` (berlanjut tanpa putus dari baseline stabil `v9.2.0`)

---

## 1. Tujuan & Prinsip Migrasi

Transformasi dari **CBT TKA SMK PROFESSIONAL v9.2.0** menjadi **CBT RAYZEN v1.0.0 (by ZENPRO for Education)** dirancang dengan prinsip **zero-data-loss** dan **backward compatibility penuh**:

1. **Database Produksi Tidak Direset**: Berkas SQLite WAL (`data/tka_smk_pro.db`) tetap dipertahankan agar instalasi lama langsung ter-upgrade otomatis tanpa kehilangan satu pun data sekolah, siswa, guru, bank soal, ujian, nilai, atau e-learning.
2. **Migrasi Skema Bersifat Aditif (`v11` → `v12`)**:
   - Menambahkan kolom `users.theme_preference` (default `'light'`) untuk preferensi tema per akun (`LIGHT`, `DIM`, `DARK`).
   - Menambahkan tabel `admin_promotion_settings` dan `admin_promotion_impressions` untuk popup informasi khusus Administrator dengan cooldown minimal 60 menit berbasis server.
   - Menambahkan tabel `zenpro_contact_settings` untuk konfigurasi kanal kontak resmi & donasi sukarela ZENPRO (default kosong/aman tanpa nomor rekayasa).
3. **Pembaruan Nama Aplikasi Default Secara Aman**:
   - Jika instalasi lama masih menggunakan nama aplikasi bawaan `'TKA SMK PROFESSIONAL'`, migrasi `v12` otomatis memperbaruinya menjadi `'CBT RAYZEN'`.
   - Jika sekolah sebelumnya telah mengkustomisasi `application_name` secara manual, nama kustom sekolah tersebut **tetap dipertahankan**.
4. **Profil Sekolah Tetap Utuh**:
   - `school_name` (mis. `SMK AL IHSAN KRIAN`), `npsn` (mis. `69990338`), logo sekolah, favicon, dan seluruh konfigurasi Dapodik **tidak diubah dan tidak dihapus**.
   - Hanya pemberitahuan hak cipta produk yang dipindahkan dari profil sekolah ke pencipta produk resmi: `© 2026 Maher Zen. All Rights Reserved.`

---

## 2. Tabel Pemetaan Versi (Product Version vs. Internal Engine Version)

| Tahap | Identitas Produk | Versi Produk | Versi Engine Internal | Versi Skema SQLite |
| :--- | :--- | :---: | :---: | :---: |
| Phase 9.1 | CBT TKA SMK PROFESSIONAL | v9.1.0 | `9.1.0` | `v10` |
| Phase 9.2 | CBT TKA SMK PROFESSIONAL | v9.2.0 | `9.2.0` | `v11` |
| **Phase 9.3** | **CBT RAYZEN — by ZENPRO for Education** | **v1.0.0** | **`9.3.0`** | **`v12`** |

---

## 3. Langkah Upgrade Instalasi Lama (v9.2.0 → CBT RAYZEN v1.0.0)

1. **Buat Cadangan (Backup) Wajib**:
   - Lakukan backup JSON dan SQLite snapshot dari menu **Backup & Restore** (atau salin berkas `data/tka_smk_pro.db` saat server berhenti).
2. **Perbarui Kode Sumber & Bangun Aset**:
   ```bash
   git pull origin main
   npm install
   npm run build
   ```
3. **Jalankan Server**:
   ```bash
   npm start
   ```
   Migrasi aditif `v12` akan otomatis berjalan pada startup pertama tanpa menghapus data apa pun.
4. **Verifikasi Pasca-Upgrade**:
   - Buka halaman login: pastikan tampil identitas **CBT RAYZEN**, **ZENPRO for Education**, dan `© 2026 Maher Zen. All Rights Reserved.`.
   - Masuk sebagai Administrator → cek **Pengaturan Sekolah** untuk memastikan Nama Sekolah, NPSN, dan konfigurasi Dapodik tetap utuh.
   - Uji pemilih tema **Light / Dim / Dark** pada bilah atas dan buka menu **Tentang Aplikasi**.
