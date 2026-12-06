# Third-Party Open-Source Licenses Inventory
## CBT RAYZEN v1.0.0 — ZENPRO for Education

Dokumen ini mencatat inventaris aktual dependensi pihak ketiga yang digunakan pada **CBT RAYZEN v1.0.0** (*Internal Engine* `v9.3.0`) berdasarkan metadata aktual `package.json` dan `package-lock.json` (`lockfileVersion: 3`, standar package manager **npm**).

> **Pemisahan Hak Cipta:** Lisensi proprietary **ZENPRO Education License Version 1.1 (2026)** (`© 2026 Maher Zen. All Rights Reserved.`) hanya berlaku pada kode sumber asli, skema, dokumentasi, dan aset identitas yang dimiliki atau dikendalikan oleh **Maher Zen**. Seluruh pustaka pihak ketiga di bawah ini tetap menjadi milik masing-masing pencipta/pemegang hak ciptanya dan tunduk penuh pada lisensi masing-masing.

---

## 1. Direct Runtime Dependencies (`dependencies` di `package.json`)

| Paket | Rentang `package.json` | Versi Terkunci (`package-lock.json`) | Lisensi Aktual (SPDX) | Referensi / Repositori | Catatan Atribusi & Kewajiban |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@tailwindcss/vite` | `^4.3.3` | `4.3.5` | **MIT** | https://github.com/tailwindlabs/tailwindcss | Pertahankan pemberitahuan hak cipta & izin MIT. |
| `@vitejs/plugin-react` | `^6.1.1` | `6.3.1` | **MIT** | https://github.com/vitejs/vite-plugin-react | Pertahankan pemberitahuan hak cipta & izin MIT. |
| `docx` | `^9.15.3` | `9.16.2` | **MIT** | https://github.com/dolanmiu/docx | Pertahankan pemberitahuan hak cipta & izin MIT (Dolan Miu). |
| `dotenv` | `^17.2.3` | `17.4.2` | **BSD-2-Clause** | https://github.com/motdotla/dotenv | Pertahankan pemberitahuan hak cipta, syarat, & penafian BSD-2-Clause. |
| `express` | `^4.21.2` | `4.22.3` | **MIT** | https://github.com/expressjs/express | Pertahankan pemberitahuan hak cipta & izin MIT. |
| `fflate` | `^0.8.3` | `0.8.3` | **MIT** | https://github.com/101arrowz/fflate | Kompresi/dekompresi ZIP OOXML untuk engine spreadsheet native (`0` dependensi transitif). Pertahankan hak cipta & izin MIT. |
| `lucide-react` | `^0.546.0` | `0.546.0` | **ISC** | https://github.com/lucide-icons/lucide | Pertahankan pemberitahuan hak cipta & teks izin ISC pada distribusi salinan. |
| `mammoth` | `^1.13.0` | `1.13.1` | **BSD-2-Clause** | https://github.com/mwilliamson/mammoth.js | Pertahankan pemberitahuan hak cipta, syarat, & penafian BSD-2-Clause (Michael Williamson). |
| `react` | `^19.0.1` | `19.3.1` | **MIT** | https://github.com/facebook/react | Pertahankan pemberitahuan hak cipta & izin MIT. |
| `react-dom` | `^19.0.1` | `19.3.1` | **MIT** | https://github.com/facebook/react | Pertahankan pemberitahuan hak cipta & izin MIT. |
| `saxen` | `^12.0.1` | `12.0.1` | **MIT** | https://github.com/nikku/saxen | Parser SAX XML linear bebas ReDoS untuk engine spreadsheet native (`0` dependensi transitif). Pertahankan hak cipta & izin MIT. |
| `tsx` | `^4.21.0` | `4.23.15` | **MIT** | https://github.com/privatenumber/tsx | Pertahankan pemberitahuan hak cipta & izin MIT (Hiroki Osame). |
| `vite` | `^8.3.0` | `8.4.1` | **MIT** | https://github.com/vitejs/vite | Pertahankan pemberitahuan hak cipta & izin MIT (Evan You & contributors). |

> **Catatan Migrasi Phase 10.2:** Dependensi lama `xlsx@0.18.5` (Apache-2.0) beserta 8 dependensi transitif SheetJS (`adler-32`, `cfb`, `codepage`, `crc-32`, `frac`, `ssf`, `wmf`, `word`) telah **dihapus permanen** dari `package.json` dan `package-lock.json` untuk menuntaskan advisory keamanan HIGH (`GHSA-4r6h-8v6p-xvw6` & `GHSA-5pgg-2g8v-p4x9`), dan digantikan oleh engine OOXML/CSV native terproteksi (`server/services/spreadsheetEngine.ts`) berbasis `fflate@0.8.3` (MIT) dan `saxen@12.0.1` (MIT).

---

## 2. Direct Development & Build Dependencies (`devDependencies` di `package.json`)

| Paket | Rentang `package.json` | Versi Terkunci (`package-lock.json`) | Lisensi Aktual (SPDX) | Referensi / Repositori | Catatan Atribusi & Kewajiban |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `@types/express` | `^4.17.21` | `4.17.25` | **MIT** | https://github.com/DefinitelyTyped/DefinitelyTyped | Type definitions (waktu kompilasi saja). |
| `@types/node` | `^22.14.0` | `22.20.7` | **MIT** | https://github.com/DefinitelyTyped/DefinitelyTyped | Type definitions (waktu kompilasi saja). |
| `@types/react` | `^19.3.0` | `19.3.3` | **MIT** | https://github.com/DefinitelyTyped/DefinitelyTyped | Type definitions (waktu kompilasi saja). |
| `@types/react-dom` | `^19.3.0` | `19.3.0` | **MIT** | https://github.com/DefinitelyTyped/DefinitelyTyped | Type definitions (waktu kompilasi saja). |
| `tailwindcss` | `^4.3.3` | `4.3.5` | **MIT** | https://github.com/tailwindlabs/tailwindcss | Framework CSS utility (Tailwind Labs). |
| `typescript` | `^7.0.2` | `7.0.2` | **Apache-2.0** | https://github.com/microsoft/TypeScript | Compiler TypeScript (Microsoft Corp.); tunduk pada Apache-2.0. |

> **Catatan Pembersihan Phase 10.1, 10.2 & 10.4:** `autoprefixer`, `esbuild@^0.25.0`, `bun.lock`, serta `xlsx@0.18.5` (dan 8 sub-dependensinya) telah dihapus, dan pada Phase 10.4 `package-lock.json` diregenerasi bersih lintas platform sehingga seluruh 53+ paket opsional native (Windows x64/ARM64, Linux x64/ARM64 GNU/musl, macOS) tercatat lengkap dengan metadata `resolved`/`integrity` untuk instalasi yang konsisten di Windows Laragon maupun Linux Ubuntu/Mint.

---

## 3. Distribusi Lisensi Pohon Dependensi Terkunci (`package-lock.json`)

Audit otomatis atas seluruh **242 paket** (termasuk dependensi transitif dan seluruh paket opsional lintas platform Windows/Linux/macOS) pada `package-lock.json` menunjukkan distribusi lisensi sebagai berikut:

| Lisensi (SPDX) | Jumlah Paket | Catatan |
| :--- | :---: | :--- |
| `MIT` | 191 | Lisensi permisif standar dengan kewajiban atribusi hak cipta (mencakup `react`, `express`, `fflate`, `saxen`, `vite`, `rolldown` beserta seluruh `@rolldown/binding-*`, `@tailwindcss/oxide-*`, `tsx`, `docx`, `tailwindcss`, `esbuild` transitif `tsx`, dan pustaka pendukung lainnya). |
| `Apache-2.0` | 22 | `typescript@7.0.2` beserta seluruh 18 paket biner platform `@typescript/typescript-*`, `detect-libc@2.1.2`, dan utilitas transitif terkait. |
| `MPL-2.0` | 12 | `lightningcss@1.33.0` beserta seluruh 11 paket biner platform `lightningcss-*` — dependensi *build-time* Tailwind CSS v4 & Vite (CBT RAYZEN tidak memodifikasi berkas `lightningcss`). |
| `BSD-2-Clause` | 5 | `dotenv@17.4.2`, `mammoth@1.13.1`, `dingbat-to-unicode@1.0.2`, `lop@0.4.2`, `option@0.2.4`. |
| `ISC` | 4 | `lucide-react@0.546.0`, `inherits@2.0.4`, `picocolors@1.1.1`, `setprototypeof@1.2.0`. |
| `BSD-3-Clause` | 2 | `qs@6.16.2`, `source-map-js@1.2.2`. |
| `0BSD` | 1 | `tslib@2.8.1` (terbundel di bawah `@tailwindcss/oxide-wasm32-wasi`, paket opsional *build-time*). |
| `PSF-2.0` | 1 | `argparse@3.0.4` (dependensi transitif `mammoth`). |
| `BSD` | 1 | `duck@0.1.12` (dependensi transitif `mammoth`). |
| `BlueOak-1.0.0` | 1 | `graceful-fs@4.2.12` (lisensi permisif modern, dependensi transitif `mammoth`/`bluebird`). |
| `(MIT OR GPL-3.0-or-later)` | 1 | `jszip@3.10.2` — lisensi ganda; digunakan dalam proyek ini di bawah opsi **MIT License**. |
| `(MIT AND Zlib)` | 1 | `pako@1.0.11` — lisensi kombinasi permisif MIT & Zlib. |

---

## 4. Runtime Standar

- **Node.js (v22.12+ LTS, termasuk modul bawaan `node:sqlite`):** Didistribusikan secara terpisah oleh OpenJS Foundation / Node.js contributors di bawah **MIT License** (dengan SQLite Public Domain di dalam runtime Node.js).

---

## 5. Catatan Audit Keamanan Dependensi (`npm audit`)

Hasil pemindaian `npm audit` pada **Phase 10.2 & 10.4** terhadap `package-lock.json`:
- **Critical:** `0` | **High:** `0` | **Moderate:** `0` | **Low:** `0` (**Total: `0 vulnerabilities`**)
- Kerentanan HIGH sebelumnya pada `xlsx@0.18.5` (`GHSA-4r6h-8v6p-xvw6` Prototype Pollution & `GHSA-5pgg-2g8v-p4x9` ReDoS) telah **diselesaikan secara permanen** melalui penghapusan penuh paket `xlsx` dan penerapan engine spreadsheet OOXML/CSV native terproteksi berbasis `fflate@0.8.3` (MIT) dan `saxen@12.0.1` (MIT). Rincian teknis tersedia di [`docs/XLSX_SECURITY_HARDENING.md`](./XLSX_SECURITY_HARDENING.md).

---

## 6. Kepatuhan Distribusi

1. Jangan menghapus berkas `LICENSE`, `COPYRIGHT`, maupun metadata lisensi di dalam `node_modules` saat mendistribusikan atau memasang aplikasi.
2. Apabila rilis biner atau *bundle* produksi menyertakan kode pihak ketiga, pertahankan pemberitahuan hak cipta dan rujukan ke [`docs/THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md).
3. Apabila suatu dependensi ditambahkan atau diperbarui pada `package.json`, perbarui `package-lock.json` dan dokumen ini berdasarkan metadata paket aktual yang terpasang.
