# GitHub Public Release Checklist — CBT RAYZEN v1.0.0

**Product:** CBT RAYZEN v1.0.0 *(Internal Engine v9.3.0)*  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)  
**License:** ZENPRO Education License — Version 1.1 (2026)

Gunakan daftar periksa ini **setiap kali** akan melakukan publikasi awal atau merilis tag versi baru ke repositori GitHub publik.

---

## 1. Status Kesiapan Otomatis (Terverifikasi hingga Phase 10.2)

- [x] **Identitas Produk & Lisensi Resmi Utuh:** `LICENSE` (`ZENPRO Education License Version 1.1 (2026)`), `COPYRIGHT` (`© 2026 Maher Zen. All Rights Reserved.`), `docs/ZENPRO_EDUCATION_LICENSE.md`, dan nomor WhatsApp permanen `0895327630045` terverifikasi konsisten.
- [x] **Instalasi Baru Aman Secara Default:** `SEED_DEMO_DATA` bernilai `false` secara default; database kosong memicu **First-Run Setup Wizard** tanpa akun/sandi bawaan.
- [x] **Bebas Sandi Hardcoded di Produksi:** `server/db/seeder.ts` dan `server/services/academicService.ts` memakai generator sandi acak kriptografis (`crypto.randomBytes`) dengan `must_change_password = 1`.
- [x] **Artefak Kebocoran Privasi Dihapus:** `public/assets/aistudio/dapodik_contract_probe_*.json` telah dihapus permanen dan direktori `public/assets/aistudio/` diblokir di `.gitignore`.
- [x] **Perlindungan `.gitignore` Ketat:** Memblokir `.env*` (kecuali `.env.example`), `data/*.db*`, `data/backups/`, `data/elearning_files/`, `uploads/*` (kecuali `.gitkeep`), `.aistudio/`, `.playwright-cli/`, `logs/`, `*.key`, `*.pem`.
- [x] **Lockfile & Dependensi Bersih (`npm audit`: `0 vulnerabilities`):** `package.json` (`"name": "cbt-rayzen"`, `"engines": { "node": ">=22.5.0" }`), `package-lock.json` (`lockfileVersion: 3`, 187 paket) tersinkron tanpa konflik `ERESOLVE`, `bun.lock` dihapus, paket rentan `xlsx@0.18.5` dihapus penuh dan diganti engine OOXML/CSV native (`fflate@0.8.3` MIT + `saxen@12.0.1` MIT), `docs/THIRD_PARTY_LICENSES.md` diperbarui.
- [x] **Tata Kelola & Dokumentasi Publik Lengkap:** `README.md`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `docs/PUBLIC_DATA_PRIVACY_AUDIT.md`, `docs/XLSX_SECURITY_HARDENING.md`, `docs/TEST_DATABASE_SAFETY.md`, dan panduan pengguna/instalasi selaras dengan CBT RAYZEN v1.0.0.
- [x] **Pengujian Otomatis & Build Lulus 100%:** `npm test` (27/27 suite, 215/215 test), `npm run lint` (0 error), `npm run build` (sukses), `npm audit` (0 vulnerabilities), database produksi `data/tka_smk_pro.db` tidak tersentuh (`integrity_check: ok`).
- [x] **Integritas Berkas Rilis Diperbarui:** `SHA256SUMS.txt` diregenerasi tanpa mengindeks database produksi, backup, atau rahasia.

---

## 2. Tindakan Manual Wajib Maintainer Sebelum `git push` ke GitHub Publik

> **Catatan:** Workspace lokal belum memiliki direktori `.git`. Langkah-langkah di bawah ini **wajib** dijalankan manual oleh maintainer sebelum publikasi.

1. **Inisialisasi / Verifikasi Staging Git (Zero-Secret Check):**
   ```bash
   git init -b main   # lewati bila repositori Git sudah ada
   git status --ignored
   ```
   Pastikan daftar *untracked/staged files* **TIDAK** memuat:
   - `.env` atau `.env.local`
   - `data/tka_smk_pro.db`, `data/*.db-wal`, `data/*.db-shm`
   - `data/backups/*`, `data/elearning_files/*`
   - `uploads/*` selain `.gitkeep`
   - `.aistudio/*` atau `.playwright-cli/*`

2. **Audit Riwayat Commit (Jika Meneruskan Repo Git Lama):**
   - Jika repositori GitHub sudah pernah menerima commit sebelumnya, periksa apakah pernah ada file `.env`, `data/*.db`, atau `public/assets/aistudio/*` di riwayat lama (`git log --all --stat -- data/ .env public/assets/aistudio/`).
   - Bila pernah ada, bersihkan riwayat sebelum mengubah repositori menjadi *Public* dan lakukan rotasi `DAPODIK_SECRET_KEY` serta token Web Service Dapodik di server produksi.

3. **Status Audit Dependensi (`npm audit` = 0 Vulnerabilities):**
   - Advisory HIGH sebelumnya pada `xlsx@0.18.5` telah **selesai 100%** pada Phase 10.2 (`found 0 vulnerabilities`).
   - Jalankan `npm audit` secara berkala sebelum setiap tag rilis lanjutan.

4. **Pengaturan Repositori GitHub & Pembuatan Release `v1.0.0`:**
   - Pastikan **GitHub Secret Scanning** dan **Push Protection** diaktifkan pada *Repository Settings → Code security and analysis*.
   - Aktifkan **Branch Protection** pada branch `main` (wajib PR / review, blokir *force push*).
   - Buat tag rilis bertanda tangan (GPG/SSH):
     ```bash
     git tag -s v1.0.0 -m "CBT RAYZEN v1.0.0 — by ZENPRO for Education"
     git push origin main --tags
     ```
   - Lampirkan `SHA256SUMS.txt` pada halaman **GitHub Releases** beserta ringkasan `CHANGELOG.md` dan pengingat lisensi **ZENPRO Education License Version 1.1 (2026)**.
   - Verifikasi ulang dari hasil clone bersih di folder terpisah:
     ```bash
     git clone <URL_REPO> /tmp/verify-cbt-rayzen
     cd /tmp/verify-cbt-rayzen
     npm ci
     npm run lint
     npm run build
     npm test
     sha256sum -c SHA256SUMS.txt
     ```
