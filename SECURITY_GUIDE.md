# PANDUAN KEAMANAN SISTEM (SECURITY GUIDE)
## CBT RAYZEN v1.0.0 — by ZENPRO for Education
**Professional Computer Based Test & Integrated E-Learning Platform** *(Internal Engine v9.3.0)*  
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. PENDAHULUAN & PRINSIP KEAMANAN

Platform **CBT RAYZEN** dirancang dengan filosofi *Defense-in-Depth* dan *Zero Trust Architecture* untuk menjamin kerahasiaan, integritas, dan ketersediaan data ujian akademik berskala institusi.

Prinsip keamanan utama:
1. **Server-Authoritative Control**: Semua logika penilaian, validasi token, penentuan deadline, dan status sesi dikontrol secara mutlak oleh backend server. Klien (browser) tidak dapat memanipulasi waktu ujian atau skor.
2. **Transparent Anti-Cheat (Privasi Terjaga)**: Sistem pengawasan berbasis integritas browser (Page Visibility API, window focus, fullscreen enforcement) tanpa menggunakan spyware atau rekaman webcam/mic yang melanggar privasi peserta didik.
3. **Idempotensi & Data Integrity**: Penanganan concurrency tinggi pada jaringan LAN lab komputer sekolah dengan SQLite WAL mode, transaksionalitas ACID, dan pencegahan duplikasi simpan jawaban.

---

## 2. MANAJEMEN AUTENTIKASI & KREDENSIAL

### 2.1 Algoritma Hashing Sandi (scrypt)
Sistem tidak pernah menyimpan kata sandi dalam bentuk teks terbuka (*plaintext*). Seluruh sandi pengguna di-hash menggunakan algoritma bawaan Node.js `crypto.scrypt`:

```typescript
// Implementasi pada server/services/authService.ts
const salt = crypto.randomBytes(16).toString('hex');
const derivedKey = crypto.scryptSync(password, salt, 64);
const hash = `${salt}:${derivedKey.toString('hex')}`;
```

Karakteristik keamanan:
- **Salt Unik 16-byte**: Mencegah serangan *Rainbow Table* dan serangan kamus lintas pengguna.
- **Memory-Hard KDF (Key Derivation Function)**: Kebal terhadap serangan akselerasi perangkat keras (GPU / ASIC cracking).
- **Timing-Safe Comparison**: Verifikasi sandi menggunakan `crypto.timingSafeEqual` untuk mencegah *Timing Attacks* (eksploitasi perbedaan waktu komparasi string):
  ```typescript
  const isValid = crypto.timingSafeEqual(keyBuffer, originalBuffer);
  ```

### 2.2 Sesi Kredensial & Token Sesi
- **Device Fingerprint Binding**: Sesi login dan sesi ujian mencatat hash `User-Agent` dan IP jaringan.
- **Single Active Session**: Mencegah login ganda pada akun siswa yang sama secara bersamaan selama ujian berlangsung.

---

## 3. ROLE-BASED ACCESS CONTROL (RBAC)

Aplikasi menerapkan sistem otorisasi berlapis berdasarkan 5 peran utama:

| Peran (Role) | Hak Akses Utama | Batasan Keamanan |
| :--- | :--- | :--- |
| **Administrator** | Manajemen pengguna, pengaturan sekolah, backup & restore, migrasi DB, audit log | Hak penuh institusi |
| **Operator TKA** | Manajemen peserta, cetak kartu, sinkronisasi LAN, jadwal ujian, monitoring live | Tidak dapat mengubah konfigurasi sensitif database master |
| **Guru** | Bank soal, pembuatan butir soal 5 tipe, rubrik esai, koreksi nilai | Hanya dapat mengakses bank soal & jadwal miliknya sendiri |
| **Pengawas** | Monitoring ruang ujian, input berita acara, buka kunci peserta, tambah waktu perorangan | Tidak dapat melihat kunci jawaban atau mengedit butir soal |
| **Peserta (Siswa)** | Mengikuti ujian aktif sesuai jadwal & token, melihat instruksi, simpan jawaban | Hanya dapat mengakses sesi ujian miliknya sendiri |

Middleware `authMiddleware` dan fungsi validasi peran di backend memverifikasi kepemilikan token pada setiap *endpoint* API (`/api/cbt/*`, `/api/admin/*`, `/api/import/*`).

---

## 4. INTEGRITAS MESIN CBT & PERLINDUNGAN JAWABAN

### 4.1 Server-Authoritative Timer & Deadline
- Saat siswa mengonfirmasi mulai ujian, server menghitung `deadline_at`:
  $$\text{deadline\_at} = \text{server\_started\_at} + (\text{duration\_minutes} \times 60 \times 1000)$$
- Setiap interval *heartbeat* (15 detik), klien mengirim waktu lokal dan server menghitung sisa waktu nyata:
  $$\text{remaining\_seconds} = \max\left(0, \left\lfloor \frac{\text{deadline\_at} - \text{server\_now}}{1000} \right\rfloor\right)$$
- Jika waktu telah habis di server, status sesi otomatis diubah menjadi `completed` dengan penanda `auto_submitted = 1`.

### 4.2 Idempotensi Simpan Jawaban
Untuk mengatasi transmisi ulang akibat jaringan lab sekolah yang fluktuatif:
- Klien menghasilkan UUID unik `idempotency_key` untuk setiap interaksi perubahan jawaban.
- Backend memeriksa apakah `idempotency_key` yang sama sudah diproses dalam 60 detik terakhir. Jika ya, backend mengembalikan status *cached success* tanpa melakukan operasi tulis ganda.

### 4.3 Optimistic Concurrency Control (Answer Versioning)
Setiap baris pada tabel `student_answers` memiliki kolom integer `answer_version`. 
- Klien mengirim versi terakhir yang diketahui.
- Backend menolak pembaruan data jika versi yang dikirim lebih rendah daripada versi yang tersimpan di server, mencegah *race condition* atau penimpaan data yang sudah usang.

---

## 5. MEKANISME ANTI-CHEAT TRANSPARAN

Sistem dilengkapi proteksi integritas ujian sisi peramban (*browser-side client security*):

```
       [ Event Pelanggaran Browser ]
 (Fullscreen Exit / Tab Switch / Window Blur)
                     │
                     ▼
       [ Validasi Klien: Counter + 1 ]
                     │
                     ▼
  [ Kirim API ke Server: /api/cbt/session/log-violation ]
                     │
                     ▼
  [ Simpan ke Tabel exam_violations & Audit Log ]
                     │
                     ▼
        Jumlah Pelanggaran >= 3 ?
           ├── YA  ──> Set is_locked = 1 (Terkunci Otomatis)
           │            Klien Menampilkan Layar Peringatan Merah
           │            Memerlukan Pembukaan Kunci oleh Pengawas
           └── TIDAK ──> Tampilkan Modal Peringatan Sementara
```

1. **Fullscreen Enforcement**: Ujian wajib berjalan dalam mode layar penuh (*HTML5 Fullscreen API*).
2. **Page Visibility API**: Mendeteksi perpindahan tab atau pembukaan aplikasi lain.
3. **Window Blur Listener**: Mendeteksi kursor keluar dari jendela browser atau tombol Alt+Tab.
4. **DevTools / Right Click Blocker**: Mencegah menu konteks klik kanan, pintasan tombol inspect (`F12`, `Ctrl+Shift+I`), dan seleksi teks liar.
5. **Auto-Lock Rule**: Pelanggaran ke-3 secara otomatis mengunci lembar ujian peserta dan mengirimkan notifikasi *real-time* ke dashboard pengawas.

---

## 6. KEAMANAN DATABASE & KONEKTIVITAS LAN

### 6.1 Parameter SQLite SQLite WAL Mode
```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 15000;
PRAGMA foreign_keys = ON;
```
- **Write-Ahead Logging (WAL)**: Mengizinkan pembacaan simultan oleh ratusan peserta tanpa terblokir oleh transaksi penulisan jawaban.
- **Busy Timeout**: Mencegah galat `database is locked` saat terjadi lonjakan simpan jawaban bersamaan.

### 6.2 Sanitasi Input & Parameterized Queries
Semua pemanggilan SQL menggunakan *Prepared Statements* / *Parameterized Queries* (`db.prepare('...').run(param1, param2)`). Tidak ada penggabungan string (*string concatenation*) yang rentan terhadap **SQL Injection**.

### 6.3 Perlindungan Eksternal (Cloudflare Tunnel Zero Trust)
Untuk pelaksanaan ujian online atau monitoring jarak jauh:
- Server lokal tidak perlu membuka port publik (tanpa *port forwarding*).
- Menggunakan Cloudflare Tunnel dengan sertifikat SSL/TLS terenkripsi penuh.
- Perlindungan dari serangan DDoS dan penyaringan lalu lintas berbahaya pada layer edge.

---

## 7. AUDIT LOGGING & FORENSIK DIGITAL

Setiap tindakan penting dicatat pada tabel `audit_logs`:
- Waktu kejadian berstandar ISO 8601 UTC / WIB.
- ID Pengguna dan nama pengguna.
- Kategori aksi (LOGIN, EXAM_START, ANSWER_SUBMIT, VIOLATION, PROCTOR_OVERRIDE, BACKUP).
- Detail perubahan dalam format JSON terstruktur.
- Alamat IP dan User-Agent perangkat.

Data log ini bersifat *append-only* untuk keperluan verifikasi dan transparansi integritas akademik.

---

## 8. KEAMANAN MASTER DATA, PENGUNGGAHAN BERKAS, & PENCEGAHAN IDOR (PHASE 5.5)

### 8.1 Pencegahan IDOR (*Insecure Direct Object References*) pada Jadwal Guru
- Pada endpoint pembaruan jadwal `PUT /api/teacher/schedules/:id`, backend secara ketat memeriksa kepemilikan:
  ```typescript
  if (schedule.created_by_teacher_id !== currentTeacher.id) {
    throw new Error('Akses Ditolak: Anda tidak diizinkan mengubah jadwal milik guru lain.');
  }
  ```
- Guru hanya diperbolehkan memilih bank soal dari mata pelajaran yang secara sah ditugaskan kepadanya oleh kurikulum.
- Jadwal yang telah disetujui (`approved`) dikunci dari pengeditan sepihak untuk mencegah manipulasi soal atau durasi saat siswa bersiap mengikuti ujian.

### 8.2 Keamanan Pengunggahan Berkas Logo (*Secure File Upload*)
- **Validasi MIME Type**: Membatasi unggahan berkas logo hanya pada format gambar terverifikasi (`image/png`, `image/jpeg`, `image/jpg`).
- **Batasan Ukuran**: Maksimal 5 MB per berkas untuk mencegah serangan *Denial of Service (DoS)* via kehabisan ruang disk.
- **Penyimpanan Aman**: Disimpan sebagai data URI base64 terenkod atau nama berkas aman ber-UUID yang terisolasi dari eksekusi script web server, sepenuhnya kebal dari eksploitasi *Path Traversal* (`../`) dan *Remote Code Execution*.

### 8.3 Perlindungan Kredensial pada Dokumen Fisik Kartu Peserta
- **Zero-Credential QR Code**: QR Code yang dicetak pada Kartu Peserta Ujian TKA hanya berisi metadata identitas publik:
  ```json
  { "student_id": 101, "nis": "20260101", "nisn": "0081234567", "full_name": "Ahmad Rizky", "class": "XII TKJ 1" }
  ```
  QR Code **dilarang keras** memuat kata sandi login, token sesi, atau kunci rahasia.
- **Anti-Credential Leak**: Dokumen cetak tidak memuat password permanen siswa; akun baru menggunakan kata sandi sementara yang disosialisasikan secara tertutup oleh proktor.

### 8.4 Transaksionalitas Berlapis Modul Reset Sistem
- Operasi reset sistem mewajibkan otorisasi tingkat tertinggi (`admin`).
- Mewajibkan masukan verifikasi manual bertuliskan `"RESET DATA"`.
- Server secara mandiri memicu *auto-backup* fisik database sebelum memulai transaksi `DELETE`.
- Kegagalan pencadangan atau anomali basis data secara instan membatalkan seluruh perubahan (`ROLLBACK`), menjamin data master sekolah tidak pernah hilang tanpa jejak cadangan yang valid.

---

## 9. ARSITEKTUR KEAMANAN INTEGRASI DAPODIK WEB SERVICE (PHASE 7)

Integrasi CBT RAYZEN dengan Web Service Lokal Dapodik mengikuti prinsip *Least Privilege* dan *Defense-in-Depth*:

### 9.1 Enkripsi Token Server-Side (`AES-256-GCM`) & Kebijakan Write-Only
- Token Web Service Dapodik dienkripsi di server menggunakan `AES-256-GCM` dengan *random IV* 12-byte dan *authentication tag* 16-byte sebelum disimpan pada `dapodik_configs.token_encrypted`.
- Token asli **tidak pernah** dikirim kembali ke frontend (`GET /api/dapodik/config` hanya mengembalikan status `hasToken` dan masking), tidak dicatat di `dapodik_sync_logs` maupun `audit_logs`, dan **dikecualikan mutlak** dari berkas ekspor JSON `Backup & Restore`.

### 9.2 Pertahanan Anti-SSRF, Allowlist Endpoint & Redirect Blocking
- Klien HTTP Dapodik (`server/services/dapodikClient.ts`) hanya mengizinkan koneksi ke alamat loopback (`127.0.0.1`, `localhost`) atau IP privat LAN RFC1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) setelah verifikasi resolusi DNS.
- Hanya endpoint Web Service resmi pada daftar izin (*allowlist*) yang boleh dipanggil (`getSekolah`, `getPesertaDidik`, `getGtk`, `getPTK`, `getRombonganBelajar`, `getMataPelajaran`).
- Seluruh HTTP Redirect (`3xx`) ditolak otomatis (`REDIRECT_BLOCKED`), batas payload dibatasi maksimal `25 MB`, *connection timeout* `5.000 ms`, *response timeout* `15.000–25.000 ms`, dan `MAX_DAPODIK_RETRIES = 0` untuk mencegah *retry storm*.

### 9.3 Penyensoran PII, RBAC 5 Peran & Proteksi Ujian CBT
- **Redaksi PII:** Field sensitif seperti NIK, nomor telepon, alamat, email, dan nama pada laporan *Contract Probe* serta log kesalahan otomatis disensor.
- **RBAC Ketat:** `PUT /api/dapodik/config` dibatasi mutlak untuk `admin` saja; operasi *probe*, *preview*, *apply*, dan pemetaan hanya untuk `admin` dan `operator`; peran `guru`, `pengawas`, dan `peserta` ditolak dengan **HTTP 403 Forbidden** pada seluruh 13 endpoint `/api/dapodik/*`.
- **Validasi NPSN 3-Arah & Guard CBT Aktif:** Sinkronisasi ditolak apabila NPSN tidak cocok atau terdapat sesi CBT aktif (`IN_PROGRESS`, mengembalikan **HTTP 409 Conflict**).
- **Zero Auto-Account Creation tanpa Kontrol:** Akun awal yang disediakan selalu menggunakan kata sandi acak kriptografis + wajib ganti sandi saat login pertama (`must_change_password = 1`).

---

## 10. PENGUATAN KEAMANAN PRODUK KOMERSIAL (PHASE 9.1 — v9.1.0)

### 10.1 Impor Peserta Didik Aman (2-Tahap Preview & Commit)
- **Tanpa Kata Sandi Statis**: Impor Excel/CSV tidak lagi menggunakan kata sandi default tetap. Setiap akun baru menerima kata sandi acak kriptografis 12 karakter (`generateStrongInitialPassword`) dengan `must_change_password = 1`.
- **Unduhan Kredensial 1x Pakai (*Burn-After-Read*)**: Daftar sandi awal disimpan sementara di memori server dengan token sekali pakai (`POST /api/credentials/:batchToken/consume`) dan segera dihapus permanen setelah diunduh pertama kali.
- **Validasi Kelas Ketat & Blokir Tabrakan Role**: Baris dengan nama/kode kelas tidak dikenal ditolak (tidak pernah dialihkan ke kelas default). Username yang bertabrakan dengan akun `admin`, `operator`, `guru`, atau `pengawas` otomatis ditolak.
- **Batas Payload & Idempotensi**: Batas unggahan 5 MB / 2.000 baris serta dukungan *idempotency key* untuk mencegah impor ganda saat koneksi tidak stabil.

### 10.2 Perlindungan Formula Injection pada Seluruh Ekspor Spreadsheet
- Seluruh ekspor Excel/CSV (Data Siswa, Rekap Nilai, Bank Soal, Nilai Kelas Guru, dan CSV Kredensial Awal) melewati fungsi `sanitizeSpreadsheetCell` (`server/services/securityUtils.ts`) yang menetralkan nilai berawalan `=`, `+`, `-`, `@`, tab, atau carriage return agar tidak dieksekusi sebagai formula berbahaya saat dibuka di Microsoft Excel atau LibreOffice Calc.

### 10.3 Sanitasi HTML Kaya Server-Side & Client-Side
- Konten soal (`stimulus`, `question_text`, `discussion`) disanitasi di server (`sanitizeRichHtmlServer`) sebelum disimpan ke SQLite dan kembali disanitasi di browser (`src/utils/sanitizeHtml.ts`) sebelum dirender, menghilangkan tag eksekusi (`<script>`, `<iframe>`, `<svg>`, `<object>`), atribut event (`onerror`, `onload`, `onclick`), serta skema URL berbahaya (`javascript:`, `vbscript:`) sambil tetap mempertahankan tabel, gambar aman, dan format matematika.

### 10.4 Redaksi Nilai Peserta di Sisi Server & Isolasi Portal Guru
- Endpoint `/api/student/history` secara mutlak mengembalikan `total_score = null` dan status `MENUNGGU_RILIS` apabila `exam_schedules.show_results != 1`, sehingga nilai belum dirilis tidak pernah terkirim ke browser peserta.
- Endpoint `/api/teacher/class-grades` dan operasi duplikasi/ekspor bank soal memverifikasi kepemilikan guru secara ketat (`HTTP 403` lintas guru).
- Endpoint `/api/setup/initialize` dilindungi transaksi `BEGIN IMMEDIATE` dan terkunci permanen (`HTTP 403`) segera setelah akun Administrator pertama terbentuk.

---

## 11. KEAMANAN PLATFORM TERPADU E-LEARNING, FAVICON & CLOUDFLARE (PHASE 9.2 — v9.2.0)

### 11.1 Penyimpanan Lampiran E-Learning Privat & Otorisasi Unduhan
- Seluruh berkas lampiran materi dan pengumpulan tugas siswa disimpan pada direktori privat `data/elearning_files/` di luar folder statis `/uploads`, sehingga tidak dapat ditebak atau diakses secara publik tanpa sesi login.
- Unduhan berkas hanya dilayani melalui `GET /api/elearning/files/:id/download` yang memverifikasi:
  1. Autentikasi sesi aktif (`Bearer` token atau query token terverifikasi untuk unduhan).
  2. Status aktivasi E-Learning (`elearning_settings`).
  3. Kepemilikan kelas / siswa: siswa **diblokir (`HTTP 403`)** bila mencoba mengunduh lampiran kelas lain, materi berstatus `DRAFT`, atau berkas pengumpulan tugas milik siswa lain.
- Ekstensi berbahaya (`exe`, `sh`, `js`, `html`, `php`, `bat`, `svg`, dll.) ditolak secara mutlak di server dan dibatasi oleh whitelist *E-Learning Setting* serta batas ukuran file (MB).

### 11.2 Sanitasi & Isolasi Favicon SVG
- Unggahan favicon (`POST /api/school/favicon`, khusus `admin`) memvalidasi *magic bytes* asli untuk `PNG` dan `ICO`.
- Untuk berkas `SVG`, server memblokir tag `<script>`, `<foreignObject>`, `<iframe>`, handler event `on*`, dan URI `javascript:` (`HTTP 400`).
- Seluruh berkas SVG favicon disajikan oleh server dengan header `Content-Security-Policy: sandbox` dan `X-Content-Type-Options: nosniff`.

### 11.3 Privasi Catatan Guru, Visibilitas Nilai & Kunci Finalisasi
- **Catatan Guru**: Catatan dengan `visibility = 'INTERNAL'` disaring mutlak pada query SQL endpoint `/api/elearning/student/notes`; hanya catatan `STUDENT_VISIBLE` yang dapat dibaca siswa bersangkutan.
- **Impor Nilai CBT & Visibilitas Rilis**: Saat mengimpor skor resmi dari `exam_results` ke `grade_entries`, sistem mencegah duplikasi per `(student_id, source_exam_schedule_id)` dan mematuhi `exam_schedules.show_results`: nilai dari jadwal CBT yang belum dirilis otomatis ditandai `is_released = 0`.
- **Finalisasi Nilai**: Setelah guru/admin memfinalisasi nilai suatu kelas & mapel, perubahan dan penimpaan nilai diblokir di backend hingga dibuka kembali dengan pencatatan audit.

### 11.4 Proteksi Anti-SSRF & Zero-Secret pada Pengaturan Cloudflare Tunnel
- Endpoint `/api/settings/cloudflare*` dibatasi khusus untuk peran `admin` (`HTTP 403` untuk peran lain).
- URL publik wajib menggunakan skema `https://` dan menolak `localhost`, IP literal, loopback, link-local, RFC1918, dan host metadata cloud — termasuk setelah resolusi DNS aktual sebelum *probe* HTTPS dilakukan.
- Aplikasi **tidak pernah** menyimpan token tunnel Cloudflare di antarmuka web/database dan **tidak pernah** menjalankan perintah shell `cloudflared`.

---

## 12. PENGUATAN KEAMANAN REPOSITORI PUBLIK & ISOLASI DATABASE (PHASE 10.0A & 10.1)

### 12.1 Instalasi Baru Aman Secara Default (`SEED_DEMO_DATA=false`)
- Pada instalasi baru dengan database kosong, `SEED_DEMO_DATA` bernilai `false` secara default sehingga seeder tidak pernah membuat akun pengguna maupun kata sandi bawaan.
- **First-Run Setup Wizard** otomatis aktif untuk menetapkan identitas sekolah dan membuat akun Super Admin pertama dengan sandi kuat pilihan Administrator.
- Seluruh pembuatan atau reset akun manual pada `academicService.ts` menghasilkan sandi sementara acak kriptografis (`crypto.randomBytes`) dengan kewajiban ganti sandi saat login pertama (`must_change_password = 1`).

### 12.2 Header Keamanan HTTP, Framing Terkendali & Proxy (`TRUST_PROXY`)
- Pada mode **produksi (`NODE_ENV=production`)** dan **pengembangan lokal biasa**, setiap respons server selalu mengirimkan `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, dan `Content-Security-Policy` dengan `frame-ancestors 'self'` (mengabaikan `CSP_FRAME_ANCESTORS` maupun `APP_URL`).
- Khusus lingkungan **Google AI Studio Preview non-produksi terverifikasi** (`NODE_ENV !== 'production'` dan `APP_URL` sesuai pola resmi `ais-(dev|pre)-*.asia-southeast1.run.app`), aplikasi hanya mengizinkan `frame-ancestors 'self' https://aistudio.google.com https://makersuite.google.com` (tanpa `X-Frame-Options: SAMEORIGIN`) agar iframe Preview tidak terblokir oleh irisan ganda CSP Nginx, sambil menolak wildcard, HTTP, origin sembarang, dan injeksi direktif CSP (*fail closed*).
- `Strict-Transport-Security` (HSTS) hanya dikirimkan ketika koneksi benar-benar HTTPS (`req.secure` atau `x-forwarded-proto: https`) agar akses LAN HTTP lokal tidak rusak.
- Pengaturan `TRUST_PROXY` (default: `loopback`) memungkinkan pembatasan IP klien yang akurat di balik reverse proxy/Cloudflare Tunnel tanpa mempercayai header spoofing dari sumber tidak tepercaya.

### 12.3 Hashing `scrypt` Asinkron & Bounded Rate Limiter
- Alur login dan penggantian sandi menggunakan `authenticateAsync` / `verifyPasswordAsync` / `changeOwnPasswordAsync` berbasis `crypto.scrypt` asinkron agar beban login serentak tidak memblokir *event loop* Node.js (tetap kompatibel 100% dengan hash sandi yang sudah ada).
- Pembatas laju login dan validasi token CBT menggunakan `BoundedSlidingWindowLimiter` (`server/services/rateLimitUtils.ts`) yang membersihkan entri kedaluwarsa (*TTL*) dan menerapkan batas maksimum kunci (eviksi LRU) untuk mencegah pertumbuhan memori tanpa batas.
- Sesi login disimpan di memori server proses tunggal (disertai pembersihan sesi kedaluwarsa otomatis), sehingga **CBT RAYZEN wajib dijalankan pada 1 instance proses (`--instances 1`)** per node server.

### 12.4 Pengamanan Database Produksi Terhadap Test Suite
- `server/db/safetyGuard.ts` dan `scripts/run_safe_tests.ts` menegakkan isolasi mutlak antara mode produksi dan pengujian (`CBT_DB_MODE=test` di direktori `/tmp`), memblokir setiap upaya tes yang mencoba membuka atau memodifikasi `data/tka_smk_pro.db`. Lihat [`docs/TEST_DATABASE_SAFETY.md`](./docs/TEST_DATABASE_SAFETY.md) dan [`SECURITY.md`](./SECURITY.md).

---

## 13. PENGUATAN KEAMANAN SPREADSHEET & RESOLUSI ADVISORY XLSX (PHASE 10.2)

- **Penghapusan Penuh `xlsx@0.18.5`:** Dependensi SheetJS lama dengan advisory HIGH (`GHSA-4r6h-8v6p-xvw6` & `GHSA-5pgg-2g8v-p4x9`) dihapus total dari `package.json` dan `package-lock.json`, menghasilkan **`npm audit`: `0 vulnerabilities`**.
- **Engine OOXML/CSV Native Terproteksi (`server/services/spreadsheetEngine.ts`):** Dibangun di atas `fflate@0.8.3` (MIT) dan `saxen@12.0.1` (MIT) dengan validasi magic bytes, penolakan `.xls` OLE2 / `.xlsm` / `vbaProject.bin` / `externalLinks` / XXE / ZIP bomb / Zip-Slip / Prototype Pollution, penonaktifan eksekusi formula saat baca, netralisasi formula injection pada seluruh ekspor, batas ketat ukuran/sheet/baris/kolom/sel/timeout, serta header `X-Content-Type-Options: nosniff` dan `Content-Disposition` aman. Rincian lengkap tersedia di [`docs/XLSX_SECURITY_HARDENING.md`](./docs/XLSX_SECURITY_HARDENING.md).

