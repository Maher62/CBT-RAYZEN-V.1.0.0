# Server Requirements & Deployment Recommendations

**CBT RAYZEN v1.0.0 — by ZENPRO for Education** *(Internal Engine v9.3.0)*  
`© 2026 Maher Zen. All Rights Reserved.`

Dokumen ini menyajikan panduan resmi mengenai estimasi kebutuhan spesifikasi server, jaringan, perangkat lunak, penyimpanan basis data, virtualisasi, serta perencanaan kapasitas (*capacity planning*) untuk pemasangan mandiri (*self-hosted*) aplikasi **CBT RAYZEN** di lingkungan sekolah atau institusi pendidikan.

---

## A. Minimum System Requirements

Bagian ini membedakan **persyaratan minimum instalasi** (sekadar agar aplikasi dapat dipasang, dijalankan, dan diuji pada skala sangat kecil) dengan **rekomendasi untuk pelaksanaan ujian bersamaan (*concurrent exams*)**.

### 1. Persyaratan Minimum Instalasi & Pengujian Dasar

| Komponen | Persyaratan Minimum | Keterangan |
| :--- | :--- | :--- |
| **Arsitektur Sistem** | 64-bit (`x86_64` / `amd64`) | Wajib 64-bit untuk dukungan runtime Node.js v22 LTS dan pengalamatan memori optimal. |
| **CPU Minimum** | 2 Core (64-bit, setara Intel Core i3 / AMD Ryzen 3 atau prosesor server 2 vCPU) | Cukup untuk instalasi, input bank soal, konfigurasi awal, dan simulasi ringan. |
| **RAM Minimum** | 2 GB (sangat disarankan minimal 4 GB untuk stabilitas OS + Node.js) | Kebutuhan dasar OS modern, proses server Node.js, dan cache file sistem SQLite. |
| **Penyimpanan (SSD)** | SSD lokal minimal 64 GB ruang kosong (disarankan SSD 128 GB) | Wajib media penyimpanan lokal (SSD sangat dianjurkan dibanding HDD mekanik). |
| **Sistem Operasi (Windows)** | Windows 10 / 11 (64-bit) atau Windows Server 2019 / 2022 (64-bit) | Kompatibel dengan instalasi Node.js langsung maupun Laragon/service Windows. |
| **Sistem Operasi (Linux)** | Ubuntu Server 22.04 / 24.04 LTS (64-bit) atau Debian 12 (64-bit) | Direkomendasikan untuk server produksi jangka panjang karena overhead OS lebih rendah. |
| **Runtime Node.js** | **Node.js v22.5+ LTS** | **Wajib minimal v22.5.0** karena backend menggunakan modul bawaan `node:sqlite` (`DatabaseSync` & online backup API). |
| **Package Manager** | **npm** (bawaan distribusi resmi Node.js v22 LTS) | Digunakan untuk instalasi dependensi (`npm install`), kompilasi produksi (`npm run build`), dan menjalankan server (`npm start`). |
| **Database Engine** | **SQLite** (terintegrasi melalui modul bawaan Node.js `node:sqlite`) | Tidak memerlukan instalasi server database eksternal terpisah (MySQL/PostgreSQL). |
| **Mode Jurnal Database** | **SQLite WAL (*Write-Ahead Logging*)** | Diaktifkan otomatis oleh aplikasi (`PRAGMA journal_mode = WAL;`) untuk konkurensi baca/tulis yang lebih baik. |
| **Browser Klien** | Google Chrome 100+, Microsoft Edge 100+, atau Mozilla Firefox 100+ (versi modern terbaru disarankan) | Diperlukan untuk dukungan tampilan modern, fullscreen API, dan autosave lokal di klien. |

### 2. Perbedaan Persyaratan Minimum vs. Penggunaan Ujian Bersamaan

- **Persyaratan Minimum Instalasi** hanya ditujukan untuk kebutuhan evaluasi, penyiapan bank soal oleh guru/operator, atau uji coba terbatas dengan sedikit pengguna aktif.
- **Pelaksanaan Ujian Bersamaan (*Concurrent Users*)** menimbulkan lonjakan permintaan baca soal, *heartbeat* timer, autosave jawaban, unggahan/unduhan lampiran E-Learning, serta pembacaan monitoring pengawas secara serentak. Oleh karena itu, untuk ujian resmi gunakan **Recommended Configuration** pada Bagian B dengan minimal **2 Core CPU, 4 GB RAM, dan SSD 128 GB** (bahkan untuk skala 1–25 peserta), serta naikkan spesifikasi seiring bertambahnya jumlah pengguna bersamaan.

---

## B. Recommended Server Requirements by Concurrent Users

Tabel berikut menyajikan **Estimated Server Requirements / Recommended Configuration** berdasarkan jumlah pengguna aktif yang mengakses aplikasi pada waktu bersamaan (*concurrent users*), seperti peserta ujian yang sedang mengerjakan soal secara serentak bersama guru/pengawas yang memantau sistem.

| Concurrent Users | CPU | RAM | Storage |
|---|---|---|---|
| 1–25 | 2 Core | 4 GB | SSD 128 GB |
| 26–50 | 2–4 Core | 8 GB | SSD 128–256 GB |
| 51–100 | 4 Core | 8–16 GB | SSD 256 GB |
| 101–150 | 4–6 Core | 16 GB | SSD 256 GB |
| 151–200 | 6 Core | 16 GB | SSD 256–512 GB |
| 201–300 | 8 Core | 16–32 GB | NVMe 512 GB |
| 301–400 | 8 Core | 32 GB | NVMe 512 GB |
| 401–500 | 8–12 Core | 32–64 GB | NVMe 512 GB–1 TB |
| 501–750 | 12–16 Core | 64 GB | NVMe 1 TB |
| 751–1.000 | 16 Core atau lebih | 64–128 GB | NVMe 1–2 TB |

### Catatan Teknis atas Tabel Rekomendasi

- Tabel di atas merupakan **estimasi rekomendasi perangkat (*Estimated Server Requirements / Recommended Configuration*)** untuk membantu perencanaan pengadaan dan konfigurasi server, **bukan klaim hasil benchmark atau bukti kapasitas yang telah diuji pada semua rentang**.
- Rentang angka pada tabel **bukan merupakan batas maksimum aplikasi**, melainkan panduan alokasi sumber daya perangkat keras yang proporsional.
- Kapasitas aktual di lapangan sangat dipengaruhi oleh:
  - **Pola penggunaan**: apakah peserta memulai ujian secara serentak tepat pada detik yang sama (*login/start spike*) atau bertahap per ruang/sesi.
  - **Beban API & autosave**: frekuensi perubahan jawaban, detak sinkronisasi (*heartbeat*), koreksi, serta refresh halaman monitoring proktor.
  - **Karakteristik basis data & disk I/O**: kecepatan IOPS SSD/NVMe lokal dan pengaturan durabilitas SQLite (`SQLITE_SYNCHRONOUS=FULL` sebagai default aman vs. `NORMAL`).
  - **Karakteristik soal & konten E-Learning**: ukuran gambar/stimulus soal, jumlah soal per sesi, serta aktivitas unduh/unggah berkas lampiran di modul E-Learning (`data/elearning_files/`).
  - **Kualitas jaringan lokal**: kapasitas switch, kabel, dan stabilitas Wi-Fi/LAN.
- Untuk beban besar (khususnya mendekati 500 pengguna bersamaan atau lebih), lakukan validasi menggunakan tahapan *load testing* (lihat Bagian H) dan evaluasi arsitektur operasional (misalnya pembagian sesi ujian atau penyesuaian topologi).

---

## C. Network Requirements

Kualitas jaringan lokal (LAN) sering menjadi faktor penentu utama kelancaran ujian berbasis komputer, bahkan ketika spesifikasi server sudah memadai.

| Aspek Jaringan | Rekomendasi |
| :--- | :--- |
| **Antarmuka Jaringan Server (NIC)** | **Gigabit Ethernet 1 Gbps** (minimal 1000BASE-T penuh, hindari koneksi Wi-Fi pada komputer server). |
| **Switch Jaringan** | **Switch Gigabit (1 Gbps)** *unmanaged* atau *managed* dengan kapasitas *backplane* memadai untuk seluruh komputer lab. |
| **Kabel Jaringan** | **Cat5e minimum** (mendukung 1 Gbps jarak pendek/standar), **Cat6 sangat disarankan** untuk ketahanan interferensi dan stabilitas lab baru. |
| **Pengalamatan IP Server** | **IP Lokal Statis** (contoh: `192.0.2.100` atau subnet LAN sekolah Anda) atau **DHCP Reservation** di router agar alamat server tidak pernah berubah saat restart. |
| **Koneksi Klien Peserta** | **LAN kabel (Ethernet)** sangat direkomendasikan untuk komputer/laptop laboratorium karena latensi stabil (`< 1 ms`) dan bebas interferensi radio. |
| **Penggunaan Wi-Fi / Access Point** | Jika menggunakan laptop/tablet/smartphone via Wi-Fi, gunakan **Access Point (AP) kelas bisnis/enterprise** berstandar minimal Wi-Fi 5 (802.11ac) atau Wi-Fi 6 (802.11ax) pada pita **5 GHz**. Batasi idealnya **25–35 perangkat aktif per Access Point** (sesuai spesifikasi radio AP) agar tidak terjadi antrean paket atau pemutusan sesi. Hindari mengandalkan router rumahan tunggal untuk puluhan peserta sekaligus. |
| **Isolasi / Pemisahan Jaringan** | Jika tersedia *managed switch* atau router sekolah (misal MikroTik), disarankan memisahkan jaringan ujian menggunakan **VLAN atau subnet khusus ujian** untuk mencegah gangguan trafik lain (streaming, unduhan besar, atau perangkat non-peserta). |
| **Ketergantungan Koneksi Internet** | **Koneksi internet BUKAN syarat** untuk pelaksanaan ujian CBT di jaringan LAN lokal. Koneksi internet hanya diperlukan apabila sekolah mengaktifkan fitur eksternal seperti akses jarak jauh via **Cloudflare Tunnel**, atau pembaruan paket perangkat lunak saat pemeliharaan. |

---

## D. Software Requirements

Seluruh kebutuhan perangkat lunak berikut diverifikasi berdasarkan konfigurasi aktual proyek (`package.json`, `server.ts`, `server/db/connection.ts`, dan panduan instalasi resmi proyek):

1. **Sistem Operasi yang Didukung (64-bit)**:
   - **Linux (Direkomendasikan untuk Produksi)**: Ubuntu Server 22.04 LTS, Ubuntu Server 24.04 LTS, atau Debian 12.
   - **Windows**: Windows 10 (64-bit), Windows 11 (64-bit), Windows Server 2019 (64-bit), atau Windows Server 2022 (64-bit).
2. **Runtime & Manajer Paket**:
   - **Node.js v22.5+ LTS** *(wajib v22.5 ke atas karena aplikasi bergantung pada modul bawaan `node:sqlite`; tidak kompatibel dengan Node.js v18 atau v20)*.
   - **npm** (versi bawaan distribusi resmi Node.js v22 LTS).
3. **Basis Data & Konfigurasi Jurnal**:
   - **SQLite** melalui modul bawaan **`node:sqlite` (`DatabaseSync`)** tanpa instalasi daemon database terpisah.
   - **SQLite WAL (*Write-Ahead Logging*)** aktif otomatis dengan konfigurasi aktual server:
     - `PRAGMA foreign_keys = ON`
     - `PRAGMA journal_mode = WAL`
     - `PRAGMA wal_autocheckpoint = 1000`
     - `PRAGMA synchronous = FULL` *(default aman di `.env.example`, dapat dikonfigurasi ke `NORMAL` melalui `SQLITE_SYNCHRONOUS` sesuai kebijakan durabilitas)*
     - `PRAGMA temp_store = MEMORY`
     - `PRAGMA busy_timeout = 15000` (15 detik)
4. **Browser Klien Modern**:
   - Google Chrome versi 100+, Microsoft Edge versi 100+, atau Mozilla Firefox versi 100+ (disarankan selalu menggunakan versi stabil terbaru untuk keamanan dan kompatibilitas penuh).
   - Resolusi layar klien disarankan minimal `1024×768` piksel (atau layar perangkat seluler modern untuk akses E-Learning).
5. **Runtime & Dependensi Utama Aplikasi (dari `package.json` v9.2.0)**:
   - **Backend & Server**: Express (`^4.21.2`), `tsx` (`^4.21.0`), `dotenv` (`^17.2.3`), TypeScript (`^7.0.2`), dijalankan sebagai **proses tunggal (*single-process*)** pada port `3000` (`npm start` → `tsx server.ts --prod`) agar manajemen sesi dan *rate limiter* tetap konsisten.
   - **Frontend (dikompilasi ke `dist/` saat `npm run build`)**: React (`^19.0.1`), React DOM (`^19.0.1`), Vite (`^8.3.0`), Tailwind CSS (`^4.3.3`), Lucide React (`^0.546.0`).
   - **Pengolahan Dokumen & Spreadsheet**: `xlsx` (`^0.18.5`), `docx` (`^9.15.3`), `mammoth` (`^1.13.0`).
6. **Perangkat Lunak Pendukung Opsional**:
   - **Process Manager** seperti `PM2` (`--instances 1`) atau `systemd` (Linux) / Windows Service untuk menjaga server tetap menyala otomatis.
   - **`cloudflared`** (hanya jika sekolah ingin membuka akses HTTPS publik melalui Cloudflare Tunnel).

---

## E. Database & Storage Recommendations

Karena aplikasi menyimpan seluruh data CBT, E-Learning, penilaian, dan audit pada SQLite WAL serta berkas lampiran lokal, tata kelola penyimpanan sangat menentukan keandalan data:

1. **Mode SQLite WAL (*Write-Ahead Logging*)**:
   - Aplikasi secara otomatis menggunakan berkas utama `data/tka_smk_pro.db` beserta dua berkas pendamping sementara `data/tka_smk_pro.db-wal` dan `data/tka_smk_pro.db-shm` selama server berjalan.
   - **Jangan pernah menghapus berkas `-wal` atau `-shm` secara manual**, terutama setelah listrik padam, karena transaksi terbaru yang belum di-checkpoint tersimpan di berkas `-wal`.
2. **Wajib Penyimpanan Lokal Server**:
   - Berkas database (`data/tka_smk_pro.db` atau lokasi `DATABASE_PATH`) dan folder lampiran (`data/elearning_files/`, `uploads/`) **wajib berada di disk lokal server** tempat proses Node.js berjalan.
3. **Larangan Menempatkan Database Aktif di SMB / Network Share**:
   - **Jangan menempatkan database SQLite aktif di folder berbagi jaringan (SMB/CIFS, Windows Shared Folder, NFS, atau folder sinkronisasi cloud seperti Google Drive/OneDrive/Dropbox).** Mekanisme *shared-memory locking* (`-shm`) pada SQLite WAL tidak aman pada sistem berkas jaringan dan berisiko tinggi menimbulkan *database locked* permanen maupun kerusakan (*corruption*) basis data.
4. **Rekomendasi Media Penyimpanan (SSD / NVMe)**:
   - Gunakan **SSD SATA** minimal untuk skala kecil–menengah (1–200 pengguna bersamaan) dan **SSD NVMe** untuk skala lebih besar (>200 pengguna bersamaan) guna meminimalkan latensi penulisan (`fsync`) saat autosave jawaban massal berlangsung dengan `PRAGMA synchronous = FULL`.
   - Sediakan ruang kosong tambahan untuk pertumbuhan file backup, snapshot SQLite, dan unggahan berkas materi/tugas E-Learning (`data/elearning_files/`).
5. **Mekanisme Backup yang Aman untuk SQLite WAL**:
   - **Jangan menyalin berkas `.db` secara mentah (`cp` / Copy-Paste) saat server sedang berjalan**, karena hasil salinan bisa tidak konsisten dengan berkas `-wal`.
   - Gunakan mekanisme resmi yang sudah tersedia di aplikasi:
     - **Online SQLite Snapshot (WAL-safe)**: melalui menu **Backup & Restore** atau jadwal otomatis (`AUTO_BACKUP_INTERVAL_MINUTES` di `.env`), yang memanfaatkan API online backup bawaan `node:sqlite.backup()` (dengan fallback `VACUUM INTO`) dan verifikasi checksum SHA-256.
     - **Export Backup JSON Konsisten**: berbasis transaksi baca tunggal SQLite dengan checksum SHA-256.
     - **Cold Backup Fisik**: hentikan server terlebih dahulu secara aman (*graceful shutdown* agar `WAL TRUNCATE` selesai), baru salin direktori `data/` dan `uploads/`.
6. **Penyimpanan Backup Terpisah**:
   - Salin hasil backup secara berkala ke media terpisah dari disk utama server (misalnya drive eksternal USB, NAS sekolah, atau penyimpanan cadangan luar lokasi) untuk melindungi data jika disk utama server rusak total.
7. **Pemeriksaan Integritas Database**:
   - Aplikasi secara otomatis menjalankan `PRAGMA quick_check` dan `PRAGMA foreign_key_check` setiap kali startup dan memaparkan statusnya pada panel **Pengaturan Sekolah → Informasi Produk & Kesiapan Server Produksi** (`/api/system/info`). Jika terjadi anomali integritas, startup dihentikan secara protektif tanpa merusak file database.
8. **Pengujian Pemulihan Backup (*Restore Drill*)**:
   - Backup belum dianggap berhasil sebelum diuji pemulihannya. Lakukan uji *restore* secara berkala (minimal menjelang masa ujian semester) pada mesin/lingkungan uji terpisah untuk memastikan berkas cadangan utuh dan dapat dipakai kembali.

---

## F. Production Deployment Recommendations

Untuk operasional ujian resmi dan pembelajaran harian yang stabil di lingkungan produksi sekolah:

1. **Server Khusus (*Dedicated Server*) untuk Kapasitas Besar**:
   - Untuk kapasitas menengah ke atas (>50–100 pengguna bersamaan), gunakan komputer/server khusus yang tidak dipakai bersamaan untuk pekerjaan berat lain (seperti *rendering*, browsing harian, atau game/aplikasi lab lain).
2. **Gunakan UPS (*Uninterruptible Power Supply*)**:
   - Pasang UPS pada komputer server dan *switch* utama jaringan lab. UPS mencegah pemadaman mendadak saat ratusan siswa sedang menulis jawaban serta memberi waktu bagi operator melakukan *graceful shutdown* bila listrik padam berkepanjangan.
3. **Aktifkan Backup Otomatis Terjadwal**:
   - Atur variabel `AUTO_BACKUP_INTERVAL_MINUTES` (misalnya `60` menit saat masa ujian) dan `AUTO_BACKUP_RETENTION_COUNT` (default `14`) di berkas `.env`, disertai penyalinan berkala folder `data/backups/` dan `data/elearning_files/` ke media eksternal.
4. **Selalu Gunakan *Graceful Shutdown***:
   - Aplikasi telah mendukung penutupan aman terhadap sinyal `SIGINT`, `SIGTERM`, dan `SIGBREAK` (`Ctrl+C`, `pm2 stop`, atau `systemctl stop`). Saat menerima sinyal tersebut, server menolak koneksi baru (`503`), menyelesaikan request aktif (batas default `SHUTDOWN_TIMEOUT_MS=10000`), menjalankan `PRAGMA wal_checkpoint(TRUNCATE)`, dan menutup SQLite dengan bersih. **Hindari menutup paksa jendela terminal atau mematikan listrik secara langsung.**
5. **Pemantauan Sumber Daya (CPU, RAM, Disk & Database)**:
   - Pantau pemakaian CPU, RAM, kapasitas sisa disk (usahakan minimal 20–30% ruang SSD tetap kosong), serta ukuran berkas `data/tka_smk_pro.db` dan `data/tka_smk_pro.db-wal` selama ujian berlangsung (menggunakan *Task Manager / Resource Monitor* di Windows atau `htop`, `df -h`, `iotop` di Linux).
6. **Prosedur Pemulihan Setelah Listrik Padam (*Unclean Shutdown*)**:
   - Jika server mati mendadak karena listrik padam:
     1. Nyalakan kembali server dan **jangan hapus berkas `.db-wal` atau `.db-shm`**.
     2. Jalankan aplikasi kembali (`npm start` / `pm2 start` / `systemctl start`).
     3. Biarkan proses startup aplikasi menjalankan pemulihan WAL otomatis dan pemeriksaan integritas (`quick_check` + `foreign_key_check`).
     4. Verifikasi log startup menunjukkan integritas `ok`, lalu segera buat backup baru setelah layanan kembali normal.
7. **Checklist Persiapan Sebelum Ujian (H-1 & Hari-H)**:
   - Pastikan server berjalan dalam mode produksi (`npm run build && npm start`), 1 proses tunggal (`--instances 1`), dan `SEED_DEMO_DATA="false"`.
   - Verifikasi sinkronisasi jam sistem operasi server (`Asia/Jakarta` / zona waktu lokal yang tepat).
   - Lakukan backup penuh H-1 setelah data peserta, ruang, sesi, dan bank soal final.
   - Uji akses dari beberapa PC klien di tiap ruang lab (`ping` latensi `< 1 ms`, `0% packet loss`, halaman login dan favicon terbuka normal).
8. **Pemisahan Lingkungan Pengujian dan Produksi**:
   - Jangan melakukan eksperimen konfigurasi, impor data acak, atau uji beban di server/database produksi yang menyimpan nilai resmi siswa. Gunakan mesin atau direktori instalasi terpisah untuk pengujian (*staging/testing*).

---

## G. Virtualization Environment

Aplikasi dapat dijalankan pada hypervisor virtualisasi seperti **Proxmox VE**, **VMware ESXi**, **Microsoft Hyper-V**, atau **KVM/QEMU** dengan memperhatikan praktik terbaik berikut:

1. **Alokasi vCPU**:
   - Sesuaikan jumlah vCPU dengan estimasi *concurrent users* pada Bagian B. Pada Proxmox/KVM, gunakan tipe CPU `host` apabila tidak memerlukan *live migration* lintas generasi prosesor agar performa instruksi kriptografi (`scrypt`, `AES-256-GCM`) dan Node.js optimal.
2. **Alokasi RAM Statis**:
   - Alokasikan RAM tetap (*fixed memory*) sesuai kebutuhan target dan hindari *memory ballooning* yang agresif pada saat ujian berlangsung agar sistem operasi tidak melakukan *swapping* ke disk.
3. **Penyimpanan Lokal SSD / NVMe**:
   - Simpan disk virtual VM (misalnya format `raw` / ZFS / LVM-Thin dengan controller `VirtIO SCSI single`) pada penyimpanan **SSD atau NVMe lokal host**. Hindari menempatkan disk VM yang menjalankan database SQLite WAL aktif pada penyimpanan jaringan berlatensi tinggi.
4. **Hindari *Overcommit* Berlebihan**:
   - Jangan melakukan *overcommit* CPU maupun RAM secara berlebihan pada host hypervisor selama jam ujian. Keterlambatan penjadwalan vCPU (*CPU steal time*) dapat memperlambat respons API dan menyebabkan antrean autosave.
5. **Pertimbangkan VM & Layanan Lain pada Host yang Sama**:
   - Jika satu server fisik menjalankan banyak VM lain (misalnya server Dapodik, web sekolah, e-Rapor, atau media server), pastikan jadwal tugas berat (backup VM, antivirus scan, update OS) di VM lain tidak berjalan bersamaan dengan jadwal ujian CBT.
6. **Backup VM dan Backup Database Secara Terpisah**:
   - Snapshot VM di level hypervisor tetap bermanfaat untuk pemulihan cepat sistem operasi, namun **tetap jalankan backup database WAL-safe di dalam aplikasi** (snapshot SQLite / JSON backup terverifikasi SHA-256) dan simpan salinannya di luar host hypervisor tersebut.

---

## H. Capacity Planning & Load Testing

Sebelum menyelenggarakan ujian berskala besar dengan perangkat keras baru, administrator atau teknisi IT sangat dianjurkan melakukan pengujian beban bertahap (*staged load testing*) sesuai target peserta sekolah.

### 1. Tabel Target Pengujian Bertahap

| Tahap Pengujian | Target Pengguna Bersamaan | Fokus Pengujian |
| :---: | :---: | :--- |
| **Tahap 1** | **25 pengguna** | Validasi fungsional penuh: login serentak, mulai sesi, autosave 5 tipe soal, dan pengumpulan akhir. |
| **Tahap 2** | **50 pengguna** | Evaluasi stabilitas 1–2 ruang lab bersamaan, latensi jaringan lokal, dan aktivitas monitoring proktor. |
| **Tahap 3** | **100 pengguna** | Pengujian lonjakan awal (*login/start spike*), penulisan WAL bersamaan, dan pemakaian RAM/CPU. |
| **Tahap 4** | **200 pengguna** | Pengujian konsistensi autosave berkelanjutan pada beberapa lab paralel serta potensi *write contention*. |
| **Tahap 5** | **300 pengguna** | Evaluasi ketahanan I/O NVMe, pertumbuhan file `-wal`, dan durasi checkpoint selama sesi aktif. |
| **Tahap 6** | **500 pengguna** | Target perencanaan skala besar: uji puncak beban *concurrent* penuh, kestabilan *event loop* Node.js, dan uji pemulihan gangguan jaringan. |
| **Tahap 7** | **750–1.000 pengguna** | Pengujian batas arsitektur lanjutan untuk menentukan apakah beban dapat dilayani 1 server atau perlu pemecahan sesi/jadwal dan evaluasi arsitektur tambahan. |

### 2. Parameter Wajib yang Harus Diukur Saat Pengujian

1. **CPU dan RAM**: persentase penggunaan rata-rata dan puncak CPU (serta *CPU steal* bila di VM) dan konsumsi memori proses Node.js sepanjang sesi.
2. **API Response Time**: latensi rata-rata, persentil p95, dan p99 untuk endpoint kritis (login, muat soal, simpan jawaban, submit ujian, monitoring).
3. **Kecepatan Autosave**: waktu penyelesaian permintaan simpan jawaban saat puluhan hingga ratusan siswa memilih jawaban secara bersamaan.
4. **Database Write Contention**: ada tidaknya antrean penulisan SQLite saat terjadi lonjakan simpan jawaban atau submit massal.
5. **Database Busy Timeout**: pemantauan apakah pernah muncul galat `SQLITE_BUSY` melampaui batas `busy_timeout = 15000 ms`.
6. **Persentase Request Gagal**: rasio respons HTTP `4xx`/`5xx` atau *connection timeout* dibandingkan total permintaan.
7. **Konsistensi Jawaban**: verifikasi bahwa seluruh jawaban yang dikirim simulasi klien tersimpan identik dan utuh di tabel `student_answers` tanpa kehilangan atau duplikasi.
8. **Ketepatan Pengumpulan Ujian**: validasi bahwa seluruh sesi selesai (*submitted* maupun *auto-submitted*) menghasilkan skor dan entri `exam_results` yang akurat.
9. **Pemulihan Setelah Koneksi Terputus**: pengujian saat jaringan klien diputus sesaat lalu disambungkan kembali (*offline buffer* & sinkronisasi ulang idempoten).
10. **Stabilitas Aplikasi Selama Ujian Berlangsung**: ketahanan proses Node.js tanpa kebocoran memori (*memory leak*), *crash*, atau penurunan respons signifikan sepanjang durasi ujian penuh (misalnya 60–120 menit).

> **PERINGATAN WAJIB PENGUJIAN:** Seluruh kegiatan *load testing* **wajib menggunakan database, direktori kerja, dan akun simulasi yang sepenuhnya terpisah dari data produksi**. Jangan pernah mengarahkan skrip uji beban ke server atau database ujian produksi sekolah.

---

## I. Important Notes

Harap perhatikan ketentuan dan batasan perencanaan berikut secara saksama sebelum menentukan spesifikasi server:

- **Spesifikasi merupakan estimasi rekomendasi, bukan jaminan kapasitas.** Performa nyata bergantung pada kombinasi perangkat keras aktual, sistem operasi, jaringan lab, jenis soal, dan pola akses pengguna.
- ***Concurrent users* berbeda dari jumlah akun terdaftar.** Sebagai contoh, sekolah dengan 1.000 siswa terdaftar tetapi melaksanakan ujian dalam 4 sesi bergantian masing-masing 250 siswa hanya memiliki target sekitar **250 *concurrent users*** (ditambah beberapa guru/pengawas aktif), bukan 1.000.
- **Kapasitas aktual harus dibuktikan melalui *load testing*.** Sebelum ujian resmi berskala besar, lakukan uji beban bertahap pada lingkungan simulasi dengan spesifikasi server dan jaringan yang identik dengan produksi.
- **Kapasitas 500 pengguna bersamaan merupakan target perencanaan, bukan klaim performa terverifikasi.** Sekolah yang merencanakan ≥300–500 peserta serentak dianjurkan menguji kestabilan terlebih dahulu dan mempertimbangkan strategi pembagian gelombang/sesi atau *staggered start* (jeda mulai 1–2 menit antar ruang).
- **Kapasitas di atas 500 memerlukan evaluasi arsitektur dan pengujian tambahan.** Mengingat arsitektur saat ini menggunakan proses tunggal Node.js dan SQLite WAL (*single-writer*), beban di atas 500 pengguna serentak perlu dievaluasi secara menyeluruh—termasuk opsi penjadwalan multi-sesi, pemisahan server per gedung/jenjang, atau evaluasi arsitektur database terdistribusi bila benar-benar dibutuhkan.

---

## J. Deployment Architecture

### 1. Arsitektur Dasar LAN Sekolah (Mode Standar — Tanpa Ketergantungan Internet)

```text
+-------------------------------------------------------------------+
|                     LOCAL SCHOOL SERVER (LAN)                     |
|  +-----------------------------+    +--------------------------+  |
|  |     Node.js Application     |--->|     SQLite Database      |  |
|  |  Express + CBT & E-Learning |    |  (WAL Mode, Local SSD)   |  |
|  |   Single Process : Port 3000|    |  data/tka_smk_pro.db     |  |
|  +--------------+--------------+    +--------------------------+  |
+-----------------|-------------------------------------------------+
                  | Gigabit Ethernet (1 Gbps) via Switch Gigabit Lab
                  v
+-------------------------------------------------------------------+
|               LAN CLIENTS (PC Lab / Laptop / Tablet)              |
|        Peserta Ujian CBT • Pengawas Ruang • Guru • Admin          |
+-------------------------------------------------------------------+
```

Alur utama:
**`Local Server → Node.js Application → SQLite Database → LAN Clients`**

Pada mode ini, seluruh lalu lintas ujian CBT, autosave jawaban, bank soal, dan E-Learning berlangsung sepenuhnya di dalam jaringan lokal sekolah dengan latensi rendah dan **tidak bergantung pada koneksi internet**.

### 2. Opsi Akses Eksternal Melalui Cloudflare Tunnel (Opsional)

```text
+-------------------------------------------------------------------+
|                     LOCAL SCHOOL SERVER (LAN)                     |
|  +-----------------------+      +------------------------------+  |
|  |  cloudflared Service  |----->|     Node.js Application      |  |
|  |  (OS Service Terpisah)|      |   http://localhost:3000      |  |
|  +-----------+-----------+      +--------------+---------------+  |
|              | Outbound TLS                    |                  |
|              |                                 v                  |
|              |                  +------------------------------+  |
|              |                  |   SQLite Database (WAL)      |  |
|              |                  +------------------------------+  |
+--------------|---------------------------------+------------------+
               |                                 | LAN Gigabit (Tetap Aktif)
               v                                 v
   [ Cloudflare Edge (HTTPS) ]         [ LAN Clients di Lab Sekolah ]
               |
               v
   [ Pengguna Eksternal (Guru/Siswa dari Rumah — E-Learning / Remote) ]
```

- **Opsional & Non-Blocking**: Jika sekolah mengaktifkan **Cloudflare Tunnel** (`cloudflared` sebagai layanan OS terpisah menuju `http://localhost:3000` dan domain HTTPS dicatat di menu **Koneksi & Akses → Cloudflare Tunnel**), guru dan siswa tetap dapat mengakses E-Learning atau portal dari luar sekolah secara aman tanpa *port forwarding* router.
- **Tetap Tangguh untuk Ujian Lokal**: Apabila koneksi internet sekolah sedang terputus, seluruh klien di jaringan LAN lokal tetap dapat mengakses server melalui IP lokal (`http://<IP-SERVER>:3000`) tanpa hambatan. Lihat panduan detail pada [`CLOUDFLARE_TUNNEL_GUIDE.md`](../CLOUDFLARE_TUNNEL_GUIDE.md) dan [`LAN_DEPLOYMENT_GUIDE.md`](../LAN_DEPLOYMENT_GUIDE.md).
