# PHASE 10.4 REPORT — WINDOWS LARAGON INSTALLATION & ROLLDOWN NATIVE BINDING FIX

**Product:** CBT RAYZEN v1.0.0  
**Internal Application Engine:** v9.3.0  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)  
**License:** ZENPRO Education License Version 1.1 (2026)  
**Status Akhir:** **COMPLETE WITH MANUAL VERIFICATION REQUIRED** *(root cause diperbaiki tuntas dan terverifikasi via simulasi instalasi Windows x64 `--os=win32 --cpu=x64` serta build & test penuh di Linux x64; eksekusi biner `.node` native pada host Windows Laragon asli memerlukan 1 langkah verifikasi manual di mesin Windows karena lingkungan ini berjalan pada kernel Linux x86_64).*

---

## 1. Ringkasan Masalah

Pada instalasi **Windows x64 + Laragon + Node.js v22.21.1 + npm 10.9.4** di `C:\laragon\www\cbt-rayzen`:

1. `npm install` selesai dengan `151 packages added` (0 vulnerabilities), namun paket biner native Windows x64 tidak terpasang (`npm ls @rolldown/binding-win32-x64-msvc` -> `(empty)`).
2. `npm install --include=optional` tetap tidak memasang paket native Windows.
3. `npm run build` gagal dengan `Error: Cannot find native binding.` (terkait `@rolldown/binding-win32-x64-msvc` / `@rolldown/binding-wasm32-wasi`).
4. `npm start` tanpa hasil build memicu `ENOENT: no such file or directory, stat 'C:\laragon\www\cbt-rayzen\dist\index.html'`.

---

## 2. Akar Penyebab yang Ditemukan

Hasil audit langsung terhadap `package-lock.json` sebelum perbaikan membuktikan akar masalah **100% berasal dari `package-lock.json` yang tidak lengkap lintas platform** (dipicu oleh pembuatan lockfile sebelumnya di atas direktori `node_modules` yang sudah terisi khusus Linux x64, dikombinasikan dengan perilaku terkenal npm lockfile `npm/cli#4828`):

1. **158 dari 187 entri** di `package-lock.json` lama **tidak memiliki field `resolved` maupun `integrity`** karena disalin dari `node_modules` lokal Linux.
2. **53 `optionalDependencies` lintas platform HILANG sama sekali** dari `package-lock.json` lama, termasuk seluruh biner native Windows x64 yang wajib ada untuk build & type-check:
   - `@rolldown/binding-win32-x64-msvc@1.2.16` *(dibutuhkan `rolldown` / `vite`)* — **HILANG**
   - `@tailwindcss/oxide-win32-x64-msvc@4.3.4` *(dibutuhkan `@tailwindcss/oxide` / `@tailwindcss/vite`)* — **HILANG**
   - `lightningcss-win32-x64-msvc@1.33.0` *(dibutuhkan `lightningcss` / `vite` / Tailwind v4)* — **HILANG**
   - `@typescript/typescript-win32-x64@7.0.2` *(dibutuhkan `typescript@7.0.2`)* — **HILANG**
3. Ketika pengguna Windows menjalankan `npm install` (atau `npm install --include=optional`) terhadap `package-lock.json` tersebut, npm melihat paket induk (`rolldown`, `@tailwindcss/oxide`, `lightningcss`, `typescript`) sudah terkunci di lockfile sehingga **tidak pernah mengunduh optionalDependencies platform Windows yang absen dari pohon lockfile**, sementara entri Linux (`os: ["linux"]`) otomatis dilewati.
4. Metadata registry npm resmi membuktikan bahwa seluruh paket biner Windows x64 (`@rolldown/binding-win32-x64-msvc`, `@tailwindcss/oxide-win32-x64-msvc`, `lightningcss-win32-x64-msvc`, `@typescript/typescript-win32-x64`) tersedia resmi dan kompatibel penuh dengan **Windows x64 + Node.js 22 LTS (`>=22.12.0`) + npm 10**.

---

## 3. Bukti Teknis Sebelum vs Sesudah Perbaikan

### Sebelum Perbaikan (`package-lock.json` lama — 187 entri)
- Entri tanpa URL `resolved`: **`158 / 187`**
- `optionalDependencies` hilang di lockfile: **`53`** (termasuk seluruh `win32-x64-msvc`, `win32-arm64-msvc`, `linux-arm64-*`, `linux-x64-musl`, `darwin-*` untuk `rolldown`, `@tailwindcss/oxide`, `lightningcss`, `typescript`)
- Simulasi bersih `npm install --os=win32 --cpu=x64` di direktori terisolasi `/tmp`:
  - `@rolldown/binding-win32-x64-msvc`: **TIDAK TERPASANG**
  - `@tailwindcss/oxide-win32-x64-msvc`: **TIDAK TERPASANG**
  - `lightningcss-win32-x64-msvc`: **TIDAK TERPASANG**
  - `@typescript/typescript-win32-x64`: **TIDAK TERPASANG**

### Sesudah Perbaikan (`package-lock.json` lintas platform bersih — 242 entri)
- Entri non-bundled tanpa `resolved` / `integrity`: **`0 / 236`** *(6 entri sisanya adalah sub-paket `inBundle: true` di dalam `@tailwindcss/oxide-wasm32-wasi` sesuai standar npm)*
- `optionalDependencies` hilang di lockfile: **`0`**
- Simulasi bersih `npm install --os=win32 --cpu=x64` di direktori terisolasi `/tmp`:
  - `added 156 packages in 8s`
  - `@rolldown/binding-win32-x64-msvc@1.3.4` (`rolldown-binding.win32-x64-msvc.node`, `24,348,160` bytes) — **TERPASANG**
  - `@tailwindcss/oxide-win32-x64-msvc@4.3.5` (`tailwindcss-oxide.win32-x64-msvc.node`, `3,245,056` bytes) — **TERPASANG**
  - `lightningcss-win32-x64-msvc@1.33.0` (`lightningcss.win32-x64-msvc.node`, `9,484,800` bytes) — **TERPASANG**
  - `@esbuild/win32-x64@0.28.2` (`esbuild.exe`, `11,694,592` bytes) — **TERPASANG**
  - `@typescript/typescript-win32-x64@7.0.2` — **TERPASANG**
  - Biner Linux terpasang di simulasi Windows: **`0`** (`ZERO_LINUX_BINDINGS_ON_WIN32_OK`)
- Simulasi bersih `npm install --os=linux --cpu=x64 --libc=glibc` di direktori terisolasi `/tmp`:
  - `added 158 packages in 8s`
  - `@rolldown/binding-linux-x64-gnu@1.3.4`, `@tailwindcss/oxide-linux-x64-gnu@4.3.5`, `lightningcss-linux-x64-gnu@1.33.0`, `@esbuild/linux-x64@0.28.2`, `@typescript/typescript-linux-x64@7.0.2` — **TERPASANG**
  - Biner Windows terpasang di simulasi Linux: **`0`** (`ZERO_WIN32_BINDINGS_ON_LINUX_OK`)

---

## 4. File yang Diubah

| File | Perubahan |
|---|---|
| `package.json` | Menyelaraskan `engines.node` dari `>=22.5.0` menjadi `>=22.12.0` agar sesuai persyaratan resmi Vite 8 / Rolldown 1 (`^20.19.0 \|\| >=22.12.0`) dan `node:sqlite`. Tidak ada perubahan nama paket, versi (`9.3.0`), dependensi langsung, maupun skrip. |
| `package-lock.json` | Diregenerasi bersih dari registry npm (`npm install --package-lock-only` pada direktori bersih) sehingga 100% `optionalDependencies` lintas platform (Windows x64/ARM64, Linux x64/ARM64 GNU/musl, macOS) tercatat lengkap dengan `resolved`, `integrity` SHA-512, dan filter `os`/`cpu`. |
| `server/tests/phase10_1_public_readiness.test.ts` | Menambahkan **Test #11** (`Phase 10.4`) sebagai guard regresi permanen yang memverifikasi `0` `optionalDependencies` hilang, `0` entri non-bundled tanpa `resolved`/`integrity`, serta keberadaan eksplisit seluruh binding native Windows x64 dan Linux x64 di `package-lock.json`. |
| `INSTALLATION_GUIDE.md` | Memperbarui syarat minimum Node.js ke `v22.12+ LTS`, menambahkan catatan verifikasi `npm ls @rolldown/binding-win32-x64-msvc` serta prosedur hapus `node_modules` (tanpa menyentuh `data\`) saat upgrade dari instalasi lama di Windows Laragon, dan menambahkan Linux Mint pada panduan Linux. |
| `docs/THIRD_PARTY_LICENSES.md` | Menyelaraskan versi terkunci dan inventaris distribusi lisensi aktual untuk seluruh `242` entri di `package-lock.json`. |
| `CHANGELOG.md` | Menambahkan catatan rilis Phase 10.4 di bawah CBT RAYZEN v1.0.0. |
| `SHA256SUMS.txt` | Diregenerasi dan diverifikasi (`136/136 OK`). |
| `PHASE_10_4_REPORT.md` | Laporan teknis lengkap Phase 10.4 ini. |

---

## 5. Dependency yang Ditambah, Dihapus, atau Diubah

- **Dependensi langsung di `package.json`:** **0 ditambah, 0 dihapus, 0 diubah rentang semver-nya.**
- **Pembaruan minor/patch terkunci otomatis saat regenerasi lockfile bersih (seluruhnya dalam rentang `^` yang sudah disetujui di `package.json`):**
  - `vite`: `8.3.5` -> `8.4.1` *(Rolldown transitif: `1.2.16` -> `1.3.4`)*
  - `@tailwindcss/vite` & `tailwindcss` & `@tailwindcss/oxide`: `4.3.4` -> `4.3.5`
  - `@vitejs/plugin-react`: `6.2.1` -> `6.3.1`
  - `docx`: `9.15.3` -> `9.16.2`
  - `mammoth`: `1.13.0` -> `1.13.1`
  - `@types/node`: `22.20.5` -> `22.20.7`
  - `@types/react`: `19.3.0` -> `19.3.3`
- **Entri `optionalDependencies` lintas platform yang dipulihkan di `package-lock.json`:** `53` paket biner native opsional (termasuk `@rolldown/binding-win32-x64-msvc@1.3.4`, `@tailwindcss/oxide-win32-x64-msvc@4.3.5`, `lightningcss-win32-x64-msvc@1.33.0`, `@typescript/typescript-win32-x64@7.0.2`, serta varian `win32-arm64`, `linux-arm64`, `linux-x64-musl`, dan `darwin`).

---

## 6. Alasan Pemilihan Solusi

Dipilih **Opsi 1 — Memperbaiki Dependency Resolution & Regenerasi Lockfile Lintas-Platform Bersih**:
- Menangani akar penyebab sesungguhnya (bukan gejala) tanpa mengubah bundler (Vite 8 + Rolldown tetap dipertahankan), tanpa downgrade mayor yang tidak perlu, dan tanpa menambah paket biner Windows secara paksa ke `dependencies` atau `node_modules` Linux.
- Memperbaiki **empat** paket native Windows x64 sekaligus (`@rolldown/binding-win32-x64-msvc`, `@tailwindcss/oxide-win32-x64-msvc`, `lightningcss-win32-x64-msvc`, dan `@typescript/typescript-win32-x64`), bukan hanya Rolldown saja.
- Tetap 100% standar npm (`package-lock.json` tunggal, reproducible di Windows maupun Linux).

---

## 7. Hasil Pengujian

| Pemeriksaan | Hasil |
|---|---|
| Validasi sintaks `package.json` & `package-lock.json` | **PASS** (`lockfileVersion: 3`, 242 entri, 0 `optionalDependencies` hilang) |
| Instalasi bersih lokal Linux x64 (`npm ci`) | **PASS** (`added 158 packages`, seluruh binding `linux-x64-gnu` terpasang) |
| Simulasi instalasi bersih Windows x64 (`npm install --os=win32 --cpu=x64`) | **PASS** (`added 156 packages`, 5/5 binding native `win32-x64` + `.node`/`.exe` terpasang, 0 biner Linux) |
| `npm run build` (`vite build` v8.4.1 / `rolldown` v1.3.4) | **PASS** (`✓ built in 1.06s`, 1.732 modul terkompilasi, 0 error; peringatan non-kritis `__dirname` & chunk >500 kB saja) |
| `dist/index.html` terbentuk | **PASS** (`dist/index.html`, 1.403 bytes + aset CSS/JS di `dist/assets/`) |
| Full test suite (`npm test` via `scripts/run_safe_tests.ts`) | **PASS** (**27/27 suite**, **219/219 test**, 0 fail, 0 skip, termasuk Test #11 lockfile guard) |
| Type-check & Lint (`npm run lint` / `tsc --noEmit`) | **PASS** (0 error) |
| `npm audit` | **PASS** (`found 0 vulnerabilities` — 0 Critical, 0 High, 0 Moderate, 0 Low) |
| Verifikasi checksum (`sha256sum -c SHA256SUMS.txt`) | **PASS** (`136/136 OK`) |

---

## 8. Status Kompatibilitas Windows

- **Lockfile & Resolusi Dependensi Windows x64:** **TERVERIFIKASI PENUH** — `npm install --os=win32 --cpu=x64` memasang seluruh biner native Windows x64 (`@rolldown/binding-win32-x64-msvc@1.3.4`, `@tailwindcss/oxide-win32-x64-msvc@4.3.5`, `lightningcss-win32-x64-msvc@1.33.0`, `@typescript/typescript-win32-x64@7.0.2`, `@esbuild/win32-x64@0.28.2`) tanpa biner Linux.
- **Eksekusi Native Windows Laragon:** **SIAP UNTUK VERIFIKASI MANUAL DI HOST WINDOWS** (lihat Bagian 11 & 12).

---

## 9. Status Kompatibilitas Linux (Ubuntu / Linux Mint / Debian)

- **TERVERIFIKASI PENUH** — `npm ci`, `npm run build`, `npm run lint`, dan seluruh `27/27` suite pengujian berjalan lancar di Linux x86_64 dengan Node.js 22 LTS & npm 10; simulasi `--os=linux --cpu=x64 --libc=glibc` memasang hanya biner Linux (`0` biner Windows).

---

## 10. Status Database Produksi

Database produksi SQLite **100% TIDAK TERSENTUH** (dibuktikan lewat SHA-256 sebelum dan sesudah seluruh rangkaian perbaikan & pengujian):

| Berkas | SHA-256 Sebelum | SHA-256 Sesudah | Status |
|---|---|---|---|
| `data/tka_smk_pro.db` | `89a2318c76452be80e1d743f163f3dd96623b2b05604aa06985c6b5501238362` | `89a2318c76452be80e1d743f163f3dd96623b2b05604aa06985c6b5501238362` | **IDENTIK (Untouched)** |
| `data/tka_smk_pro.db-wal` | `2ce85401948507806e36b4f9b16cf3ec3dbebeec64f31c6fe9ed39407ba8205f` | `2ce85401948507806e36b4f9b16cf3ec3dbebeec64f31c6fe9ed39407ba8205f` | **IDENTIK (Untouched)** |
| `data/tka_smk_pro.db-shm` | `168c0e8e46bd88c9370af9adbebede923194c8222ae167b1809d43d719b7c32c` | `168c0e8e46bd88c9370af9adbebede923194c8222ae167b1809d43d719b7c32c` | **IDENTIK (Untouched)** |

- Pemeriksaan read-only `PRAGMA integrity_check`: **`ok`**.
- Seluruh 27 suite test berjalan terisolasi di `/tmp` (`CBT_DB_MODE=test`), dan `npm start` tidak dijalankan terhadap database produksi.

---

## 11. Keterbatasan Pengujian

Lingkungan container Google AI Studio berjalan pada **Linux x86_64 (`Node.js v22.23.5`, `npm 10.9.9`)** dan tidak memiliki runtime/kernel Windows native. Oleh karena itu:
- Resolusi, pengunduhan, integritas SHA-512, dan ekstraksi biner `.node`/`.exe` Windows x64 telah diverifikasi secara nyata menggunakan `npm install --os=win32 --cpu=x64`.
- Eksekusi runtime biner `rolldown-binding.win32-x64-msvc.node` saat `npm run build` di atas OS Windows 10/11 Laragon **belum dieksekusi langsung di kernel Windows** dan wajib diverifikasi 1 kali pada mesin Windows Laragon pengguna.

---

## 12. Instruksi Instalasi & Verifikasi Final di Windows Laragon

Jalankan langkah berikut di Terminal Laragon (`C:\laragon\www\cbt-rayzen`) setelah mengambil versi terbaru `package.json` dan `package-lock.json` (**jangan hapus folder `data\`**):

```cmd
cd C:\laragon\www\cbt-rayzen

REM 1. Pastikan versi Node.js >= 22.12.0 dan npm 10+
node -v
npm -v

REM 2. Hapus node_modules lama agar instalasi bersih (JANGAN sentuh folder data\)
if exist node_modules rmdir /s /q node_modules

REM 3. Pasang dependensi menggunakan package-lock.json lintas platform yang baru
npm install

REM 4. Verifikasi binding native Windows x64 terpasang (harus menampilkan @1.3.4, BUKAN empty)
npm ls @rolldown/binding-win32-x64-msvc
npm ls @tailwindcss/oxide-win32-x64-msvc
npm ls lightningcss-win32-x64-msvc

REM 5. Jalankan build produksi dan pastikan dist\index.html terbentuk
npm run build
dir dist\index.html

REM 6. Jalankan server produksi
npm start
```
