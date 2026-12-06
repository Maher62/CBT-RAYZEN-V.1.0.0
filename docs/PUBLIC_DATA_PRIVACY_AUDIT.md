# Public Data & Privacy Audit — CBT RAYZEN v1.0.0

**Product:** CBT RAYZEN v1.0.0 *(Internal Engine v9.3.0)*  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)  
**License:** ZENPRO Education License — Version 1.1 (2026)  
**Audit Phase:** Phase 10.1 — Public Repository Readiness, Security & Privacy Hardening

---

## 1. Prinsip Pemisahan Identitas & Privasi (UU PDP & Kesiapan GitHub Publik)

Repositori **CBT RAYZEN** berasal dari pengembangan dan operasional nyata di lingkungan pendidikan. Sebelum dipublikasikan ke repositori GitHub publik, seluruh berkas kode sumber, dokumentasi, aset statis, dan konfigurasi telah diaudit untuk memisahkan secara tegas:

1. **Identitas Produk Resmi** (`CBT RAYZEN`, `ZENPRO for Education`, `Maher Zen`, `© 2026 Maher Zen. All Rights Reserved.`, `ZENPRO Education License v1.1 (2026)`, WhatsApp Resmi `0895327630045`) — **DIPERTAHANKAN UTUH**.
2. **Data Sekolah Produksi Lokal** (`data/tka_smk_pro.db`, `data/backups/`, `data/elearning_files/`, `uploads/`, `.env`) — **DIPERTAHANKAN UTUH DI SERVER LOKAL, DIBLOKIR DARI GIT PUBLIK VIA `.gitignore`**.
3. **Kode Sumber, Seeder, Placeholder UI, & Panduan Publik** — **DISANITASI & DINETRALKAN** dari data pribadi, IP LAN aktual, domain operasional sekolah, dan kata sandi bawaan.

---

## 2. Kategori Temuan & Tindakan Audit

### A. Kebocoran Privasi Kritis yang Ditemukan & Dihapus (*Deleted Leak Artifacts*)
| Berkas | Risiko yang Ditemukan | Tindakan |
| :--- | :--- | :--- |
| `public/assets/aistudio/dapodik_contract_probe_69990338_1794898494220_dcba13d6.json` | Berkas JSON hasil probe Dapodik langsung yang berada di dalam folder statis `public/` (dapat diakses HTTP tanpa login). Memuat IP LAN internal (`192.168.1.55`), nama GTK nyata (`ANISAH DIANAH`), dusun alamat sekolah, jumlah peserta didik & GTK nyata, situs sekolah, dan potongan UUID. | **DIHAPUS PERMANEN** dari workspace; diverifikasi 0 referensi kode; seluruh direktori `public/assets/aistudio/` diblokir pada `.gitignore`. |

### B. Data & Kredensial yang Disanitasi (*Sanitized in Source & Docs*)
| Area | Kondisi Sebelumnya | Kondisi Setelah Phase 10.1 |
| :--- | :--- | :--- |
| `server/db/seeder.ts` | Mengandung sandi hardcoded (`AdminTKA2026!`, `Operator2026!`, `Guru2026!`, `Pengawas2026!`, `Siswa2026!`), default `SEED_DEMO_DATA` aktif, serta email/telepon/nama sekolah nyata (`smkalihsan`, `(031) 8971234`, `Syahroni`). | `SEED_DEMO_DATA` **default OFF (`false`)**; instalasi baru membuat 0 user dan profil netral (`Satuan Pendidikan`, `npsn: '-'`). Bila `SEED_DEMO_DATA=true`, sandi dibuat acak kriptografis (`crypto.randomBytes`) dengan `must_change_password=1`, memakai persona & domain sintetis (`*@example.test`, `080000000000`). |
| `server/services/academicService.ts` | Fallback sandi statis `'Siswa2026!'`, `'Guru2026!'`, `'Pengawas2026!'` pada pembuatan/reset akun. | Seluruh fallback statis dihapus; diganti generator sandi acak kuat (`crypto.randomBytes`) + `must_change_password=1`. |
| Frontend UI (`src/context/AppSettingsContext.tsx`, `TeachersSupervisorsView.tsx`, `StudentsView.tsx`, `UsersView.tsx`, `DapodikIntegrationView.tsx`, `DapodikSyncTab.tsx`, `ExamAttendanceModal.tsx`) | Prefill sandi `'Guru2026!'`/`'Pengawas2026!'`, fallback kop cetak `SMK AL IHSAN KRIAN`, `(031) 8971234`, `smkalihsan.krian@sch.id`, NIP contoh, serta placeholder IP LAN. | Prefill sandi dihapus; seluruh placeholder & fallback kop menggunakan data dinamis `school_settings` dengan fallback netral (`Satuan Pendidikan`, `*@example.test`, `080000000000`). |
| Layanan Backend & Skrip (`importExportService.ts`, `dapodikSyncService.ts`, `schoolModulesService.ts`, `scripts/phase7_7_live_cutover_preflight.ts`) | Fallback nama sekolah/kota dan NPSN hardcoded. | Membaca dinamis dari `school_settings` / `process.env.EXPECTED_NPSN` dengan fallback netral. |
| Panduan Operasional (`DAPODIK_INTEGRATION_GUIDE.md`, `INSTALLATION_GUIDE.md`, `LAN_DEPLOYMENT_GUIDE.md`, `USER_GUIDE.md`, `API_DOCUMENTATION.md`, `BACKUP_RESTORE_GUIDE.md`, `STUDENT_GUIDE.md`, `TROUBLESHOOTING.md`, `docs/SERVER_REQUIREMENTS.md`, dll.) | Memuat IP LAN aktual (`192.168.1.98`, `192.168.1.100`), domain operasional (`tka.skalian.my.id`), URL repo lama (`smk-al-ihsan/tka-smk-pro`), contoh sandi `Siswa2026!`, dan referensi menu lama `Promosi & Kontak ZENPRO`. | Seluruh IP contoh diganti ke RFC 5737 (`192.0.2.x`) atau `<IP_SERVER_LAN>`/`<IP_LAN_DAPODIK>`; domain contoh ke `cbt.example.test`; contoh sandi ke placeholder `<KATA_SANDI_PENGGUNA>`; judul & nama proses PM2 diselaraskan ke `CBT RAYZEN` / `cbt-rayzen`. |

### C. Identitas Sekolah & Data Produksi yang Dipertahankan Lokal & Dikecualikan dari Publik (`.gitignore`)
| Jalur / Aset | Status di Server Lokal | Status di Repositori Publik |
| :--- | :--- | :--- |
| `data/tka_smk_pro.db` (+ `-wal`, `-shm`) | **UTUH 100%** (`737.280 bytes`, SHA-256 `36ae39ef16c263be9cfbf9e26f01c0cb8ba1d1c46818785d2c7fd9e4793c4da0`, `integrity_check: ok`, profil **SMK AL IHSAN KRIAN**, NPSN `69990338`) | **DIBLOKIR** oleh `.gitignore` (`data/*.db*`) |
| `data/backups/` & `data/elearning_files/` | **UTUH** | **DIBLOKIR** oleh `.gitignore` |
| `uploads/*` (kecuali `.gitkeep`) | **UTUH** | **DIBLOKIR** oleh `.gitignore` |
| `.env`, `.env.*` (kecuali `.env.example`) | Lokal per server | **DIBLOKIR** oleh `.gitignore` |
| `.aistudio/`, `.playwright-cli/`, `public/assets/aistudio/`, `logs/`, `*.key`, `*.pem`, tangkapan layar/ekspor lokal | Lokal sementara | **DIBLOKIR** oleh `.gitignore` |
| Catatan histori rilis (`PHASE_9_*_REPORT.md`, `PHASE_10_0A_REPORT.md`, `CHANGELOG.md`) | Catatan tonggak pengembangan | Referensi sejarah evolusi produk (*SMK AL IHSAN KRIAN* sebagai sekolah pilot/asal) dipertahankan sebatas yang diperbolehkan tanpa data pribadi peserta didik, GTK, token, atau IP internal. |

---

## 3. Verifikasi Pemindaian Akhir (*Zero-Leak Scan*)

Pemindaian teks lintas seluruh kode sumber produksi (`src/`, `server/` non-test, `scripts/`) dan seluruh panduan dokumentasi aktif (`*.md`, `docs/*.md`) setelah sanitasi mengonfirmasi **0 kemunculan** untuk pola sensitif berikut:
- `192.168.1.55`, `192.168.1.98`, `192.168.1.100`
- `ANISAH DIANAH`, `Syahroni`
- `tka.skalian.my.id`, `skalian`, `smkalihsan`, `8971234`
- `AdminTKA2026!`, `Operator2026!`, `Guru2026!`, `Pengawas2026!`, `Siswa2026!`
- Referensi aktif menu yang telah dihapus (`Promosi & Kontak ZENPRO` di `README.md`)

*(Catatan: Kredensial uji sintetis di dalam `server/tests/` hanya aktif pada lingkungan terisolasi `NODE_ENV=test` + `CBT_DB_MODE=test` terhadap database sementara `/tmp`, dan tidak pernah digunakan pada server produksi.)*

---

## 4. Tinjauan Manual Wajib Sebelum `git push` Pertama

Karena direktori workspace lokal saat audit ini **belum diinisialisasi sebagai repositori Git (`.git` belum ada)**:
1. Saat melakukan `git init` dan `git add` pertama kali, verifikasi dengan `git status --ignored` bahwa **tidak ada satu pun** file di `data/`, `uploads/` (selain `.gitkeep`), `.env`, atau `.aistudio/` yang ikut masuk *staging*.
2. Apabila sudah terdapat repositori GitHub eksternal dengan riwayat commit lama dari fase sebelumnya, lakukan audit riwayat commit (`git log -S ...`) sebelum mengubah visibilitas repositori menjadi *Public* dan lakukan rotasi *token* Dapodik / kredensial server jika pernah tersentuh di riwayat lama.
