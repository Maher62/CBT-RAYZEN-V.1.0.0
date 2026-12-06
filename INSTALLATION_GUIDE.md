# PANDUAN INSTALASI & DEPLOYMENT (INSTALLATION GUIDE)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
**Professional Computer Based Test & Integrated E-Learning Platform** *(Internal Engine v9.3.0)*  
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. PERSYARATAN SISTEM MINIMUM

### Server Komputer (Proktor / Lab Server):
- **Prosesor**: Intel Core i3 Gen 8 / AMD Ryzen 3 (Disarankan Intel Core i5 / Xeon untuk >100 klien simultan).
- **RAM**: Minimal 4 GB (Disarankan 8 GB atau 16 GB).
- **Penyimpanan**: Minimal 20 GB SSD kosong.
- **Kartu Jaringan (NIC)**: Gigabit Ethernet 1000 Mbps terhubung ke switch lab.
- **Sistem Operasi**: Windows 10/11 (x64), Windows Server 2019/2022, Ubuntu Server 22.04/24.04 LTS, Linux Mint, atau Debian 12.
- **Runtime Lingkungan**: **Node.js versi 22.12+ LTS** & **npm 10+** *(wajib v22.12 ke atas karena backend memakai `node:sqlite` dan bundler Vite 8 / Rolldown memerlukan `>=22.12.0`)*.

### Klien Komputer / Laptop Peserta:
- Browser web modern: Google Chrome versi 100+, Microsoft Edge 100+, atau Firefox 100+.
- Layar minimal resolusi 1024x768 piksel.

---

## 2. INSTALASI DI WINDOWS MENGGUNAKAN LARAGON

Laragon adalah lingkungan server lokal paling populer di sekolah-sekolah SMK di Indonesia:

1. **Unduh & Pasang Node.js v22.12+ LTS (x64)**:
   - Pastikan versi Node.js pada Laragon minimal **`v22.12.0`** (disarankan v22 LTS terbaru, cek via `node -v` dan `npm -v`). Unduh Node.js v22 LTS x64 dari [nodejs.org](https://nodejs.org) dan arahkan PATH Laragon jika masih memakai Node versi lama.
2. **Salin Folder Proyek**:
   - Letakkan folder proyek aplikasi di `C:\laragon\www\cbt-rayzen`.
3. **Buka Terminal Laragon**:
   - Klik tombol **Terminal** di jendela Laragon.
   - Pindah ke direktori proyek:
     ```cmd
     cd C:\laragon\www\cbt-rayzen
     ```
4. **Pasang Dependensi (Instalasi Bersih)**:
   ```cmd
   npm install
   ```
   > **Catatan Upgrade dari Instalasi Sebelumnya (Phase 10.4):** Jika sebelumnya Anda pernah menjalankan `npm install` memakai lockfile lama dan mengalami error `Cannot find native binding` (`@rolldown/binding-win32-x64-msvc`), hapus folder `node_modules` terlebih dahulu (`rmdir /s /q node_modules` di CMD atau `Remove-Item -Recurse -Force node_modules` di PowerShell) **tanpa menghapus folder `data\`**, pastikan `package-lock.json` sudah versi terbaru, lalu jalankan ulang `npm install`. Verifikasi binding Windows terpasang dengan:
   > ```cmd
   > npm ls @rolldown/binding-win32-x64-msvc
   > ```
   > Pastikan hasilnya menampilkan `@rolldown/binding-win32-x64-msvc@1.3.4` (bukan `(empty)`).
5. **Kompilasi Frontend (Production Build)**:
   ```cmd
   npm run build
   ```
   Pastikan folder `dist\` dan berkas `dist\index.html` berhasil terbentuk sebelum menjalankan `npm start`.
6. **Inisialisasi Database & First-Run Setup**:
   - Basis data SQLite akan dibuat otomatis di `C:\laragon\www\cbt-rayzen\data\tka_smk_pro.db` (nama file dipertahankan demi kompatibilitas upgrade *zero-data-loss* dari v9.2.0, dan path ditambatkan relatif ke lokasi proyek).
   - Secara default `SEED_DEMO_DATA` bernilai `false` sehingga tidak ada akun atau sandi bawaan. Saat pertama kali dibuka di browser, **Wizard Instalasi Awal CBT RAYZEN** akan memandu Anda mengisi profil sekolah dan membuat akun Super Admin pertama.
7. **Jalankan & Hentikan Server Produksi**:
   ```cmd
   npm start
   ```
   Perintah `npm start` menjalankan `tsx server.ts --prod` yang otomatis mengaktifkan mode produksi (`dist/`), membaca `.env` bila tersedia, dan mengikat port `3000` (`http://0.0.0.0:3000`).  
   > **Catatan Operasional:** Jalankan **1 proses tunggal** saja agar sesi login memori & rate limiter tetap konsisten. Untuk menghentikan server secara aman agar berkas WAL SQLite tersinkron sempurna, tekan **`Ctrl + C`** di terminal (hindari menutup terminal paksa ketika sesi ujian sedang berjalan).

### Membuat Shortcut Otomatis Windows (`start-cbt.bat`):
Buat berkas teks baru bernama `start-cbt.bat` di folder utama aplikasi:
```bat
@echo off
title CBT RAYZEN SERVER — ZENPRO for Education
color 0B
echo ========================================================
echo   MENJALANKAN SERVER CBT RAYZEN (PRODUKSI)
echo   by ZENPRO for Education
echo ========================================================
cd /d "%~dp0"
npm start
pause
```
Proktor sekolah cukup mengklik ganda (*double click*) berkas `start-cbt.bat` untuk menyalakan server ujian.

---

## 3. INSTALASI DI UBUNTU SERVER / LINUX MINT / DEBIAN

Untuk server rackmount dedicated atau komputer proktor berbasis Linux (Ubuntu / Linux Mint / Debian):

1. **Perbarui Repositori OS**:
   ```bash
   sudo apt update && sudo apt upgrade -y
   sudo apt install -y curl git build-essential
   ```
2. **Pasang Node.js v22 LTS**:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   node -v  # Pastikan minimal v22.12+ LTS
   ```
3. **Klon / Salin Repositori Proyek**:
   ```bash
   cd /var/www
   sudo git clone <URL_REPOSITORI_RESMI_CBT_RAYZEN> cbt-rayzen
   cd cbt-rayzen
   sudo chown -R $USER:$USER /var/www/cbt-rayzen
   ```
4. **Pasang Dependensi & Bangun Proyek**:
   ```bash
   npm install
   npm run build
   ```
5. **Pasang Process Manager PM2 (Proses Tunggal / Fork)**:
   ```bash
   sudo npm install -g pm2
   pm2 start "npm start" --name "cbt-rayzen" --instances 1
   pm2 save
   pm2 startup
   ```
6. **Buka Port Firewall UFW**:
   ```bash
   sudo ufw allow 3000/tcp comment "CBT RAYZEN LAN Port"
   sudo ufw reload
   ```

---

## 4. KONFIGURASI LINGKUNGAN (`.env`) & FIRST-RUN SETUP WIZARD (CBT RAYZEN v1.0.0)

Untuk pemasangan produksi di sekolah baru (bersih tanpa data demo):

1. Salin berkas templat lingkungan:
   ```bash
   cp .env.example .env
   ```
2. Pastikan nilai berikut di `.env`:
   ```env
   PORT=3000
   SEED_DEMO_DATA="false"
   ```
   *(Opsional: atur `DATABASE_PATH` dan `BACKUP_DIR` jika ingin menyimpan database pada partisi SSD terpisah.)*
3. Jalankan server (`npm start`) lalu buka `http://localhost:3000`.
4. Karena belum ada akun Administrator pada database baru, aplikasi otomatis menampilkan **Wizard Instalasi Awal**:
   - Isi **Identitas Resmi Sekolah**, pilih **Jenjang Pendidikan** (`SD`, `MI`, `SMP`, `MTs`, `SMA`, `MA`, `SMK`, atau `LAINNYA`), status lembaga, kurikulum, nama aplikasi kustom, serta Tahun Pelajaran & Semester aktif.
   - Buat **Akun Administrator Utama** dengan kata sandi kuat (minimal 8 karakter kombinasi huruf dan angka).
   - Setelah diselesaikan, Wizard Instalasi **terkunci permanen** di server (`HTTP 403` untuk percobaan ulang) dan Anda langsung diarahkan ke halaman login.

> **Penyimpanan Berkas E-Learning Privat:** Lampiran materi dan berkas tugas siswa disimpan otomatis di `data/elearning_files/` (di luar direktori statis `/uploads`) dan hanya dapat diakses melalui endpoint terotorisasi. Pastikan direktori `data/` memiliki hak tulis (*read/write*) dan dicadangkan secara berkala.

> **Mode Evaluasi / Demo:** Jika ingin menguji dengan dataset contoh minimal, jalankan pada database kosong dengan `SEED_DEMO_DATA="true"`. Jangan gunakan `SEED_DEMO_DATA="true"` pada server produksi sekolah.

---

## 5. VERIFIKASI INSTALASI & KESIAPAN PRODUKSI

1. Login sebagai Administrator melalui `http://localhost:3000`.
2. Pastikan ikon tab browser (**Favicon**) tampil otomatis (`/favicon.svg` & `/favicon.ico` mengembalikan HTTP 200). Anda dapat menggantinya dengan ikon resmi sekolah melalui **Sistem & Pengaturan → Pengaturan Sekolah → Favicon Browser Tab**.
3. Periksa panel **Informasi Produk & Kesiapan Server Produksi** pada *Pengaturan Sekolah* atau halaman **Tentang Aplikasi**:
   - Versi Produk: `CBT RAYZEN v1.0.0` *(Internal Engine `v9.3.0`)*
   - Skema Database: `v12 / v12 (Kompatibel)`
   - Integritas SQLite: `OK` (Mode `wal`)
4. Konfigurasikan kebijakan E-Learning pada **E-Learning → E-Learning Setting** dan (opsional) alamat domain HTTPS publik pada **Koneksi & Akses → Cloudflare Tunnel**.
5. Lakukan uji backup perdana melalui menu **Backup & Restore** sebelum pelaksanaan pembelajaran atau ujian dimulai.
