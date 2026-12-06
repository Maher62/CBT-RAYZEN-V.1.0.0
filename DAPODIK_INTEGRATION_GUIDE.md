# PANDUAN OPERASIONAL INTEGRASI DAPODIK WEB SERVICE
## CBT RAYZEN v1.0.0 — by ZENPRO for Education

- **Produk:** CBT RAYZEN v1.0.0 *(Internal Engine v9.3.0)*
- **Target Web Service:** Dapodik Lokal Sekolah (`http://<IP_LAN_DAPODIK>:5774` atau `http://127.0.0.1:5774` bila satu mesin)
- **NPSN Validasi 3-Arah:** Mengikuti `school_settings.npsn` (8 digit resmi satuan pendidikan Anda)
- **Skema Basis Data:** SQLite WAL **Schema v12** (tabel pemetaan Dapodik aktif sejak `v7`)
- **Akses Modul:** Administrator (Konfigurasi, Token & Sinkronisasi) dan Operator CBT (Probe, Dry-Run, Sinkronisasi & Pemetaan)

---

## 1. PRINSIP & KEBIJAKAN RESMI SEKOLAH

Sebelum menjalankan sinkronisasi pertama di jaringan LAN sekolah, pahami 5 aturan wajib yang ditegakkan langsung oleh sistem:

1. **Sinkronisasi Hanya Memperbarui Data Master — DILARANG Membuat Akun Login Otomatis:**
   - Proses *Apply Sync* **tidak pernah** membuat baris baru pada tabel `users`.
   - Peserta didik dan GTK Dapodik yang belum memiliki akun di TKA masuk ke **Tab 3 → Antrean Akun Manual** (`dapodik_pending_master_records`).
   - Pembuatan dan aktivasi akun login dilakukan secara manual oleh Operator melalui menu **Manajemen Akun / Data Peserta Didik / Data Guru**, lalu ditautkan di Tab 3.
2. **Wajib Dry-Run Preview & Auto-Backup Sebelum Apply:**
   - Tombol *Terapkan Perubahan (Apply)* hanya dapat diakses melalui **Modal Pratinjau Dry-Run** setelah Administrator/Operator meninjau jumlah data baru, pembaruan, antrean akun manual, dan konflik.
   - Opsi *Auto-Backup Pra-Sinkronisasi* aktif secara default dan menyimpan cadangan JSON bebas token sebelum menulis ke database.
3. **Pemblokiran Otomatis Saat Ujian CBT Aktif (`IN_PROGRESS`):**
   - Jika terdapat minimal 1 peserta dengan status sesi `IN_PROGRESS`, tombol *Apply* dinonaktifkan dan server mengembalikan **HTTP 409 Conflict** agar performa autosave lab tidak terganggu dan rombel siswa tidak berubah di tengah ujian.
   - Mode *Dry-Run Preview* (baca-saja) tetap diizinkan untuk peninjauan.
4. **Isolasi Katalog 5.544 Referensi Mata Pelajaran (`getMataPelajaran`):**
   - Endpoint `getMataPelajaran` di server Dapodik memuat ribuan referensi nasional (~5.544 baris). Sistem menyimpannya secara terisolasi pada `dapodik_subject_references` dan **tidak pernah** mengimpor otomatis ke master `subjects` CBT RAYZEN.
   - Tab 3 menampilkan filter **`Hanya Mapel Aktif Sekolah`** (aktif secara default) berdasarkan data `pembelajaran` rombel sekolah Anda.
5. **Non-Destruktif (Tidak Pernah Menghapus Data Historis):**
   - Siswa, guru, atau rombel lokal yang tidak lagi ditemukan di Dapodik **tidak dihapus** (agar riwayat nilai `exam_results` dan kepemilikan bank soal tetap utuh), melainkan ditandai status `MISSING_IN_DAPODIK`.

---

## 2. PRASYARAT DI SERVER DAPODIK & LARAGON WINDOWS

1. **Daftarkan Aplikasi pada Dapodik Sekolah:**
   - Login ke aplikasi Dapodik sebagai Operator Sekolah.
   - Buka menu **Pengaturan → Web Service**, lalu klik **Tambah**.
   - Isi **Nama Aplikasi:** `CBT_RAYZEN` *(sesuaikan dengan nama aplikasi yang Anda daftarkan di Dapodik)*.
   - Isi **IP Address:** IP LAN statis server CBT RAYZEN (atau `127.0.0.1` bila terpasang pada mesin yang sama).
   - Simpan dan salin **Key / Token Web Service**.
2. **Jaringan & Firewall Internal LAN:**
   - Pastikan port **`5774`** pada server Dapodik (`<IP_LAN_DAPODIK>`) dapat diakses dari server CBT RAYZEN (khusus subnet LAN privat sekolah — jangan membuka port `5774` ke internet publik!).
   - CBT RAYZEN menerapkan proteksi **Anti-SSRF**: hanya alamat loopback (`127.0.0.1` / `localhost`) dan alamat IP LAN privat RFC1918 (`10.x.x.x`, `172.16–31.x.x`, `192.168.x.x`) yang diizinkan.
3. **Kunci Enkripsi Server (`DAPODIK_SECRET_KEY`):**
   - Pastikan variabel `DAPODIK_SECRET_KEY` pada file `.env` server CBT RAYZEN terisi dan dijaga kerahasiaannya (minimal 32 karakter acak). Jangan pernah membagikan file `.env` atau menyalin token ke grup chat.

---

## 3. LANGKAH OPERASIONAL SINKRONISASI (SOP 5 LANGKAH)

### Tahap A — Konfigurasi Awal & Validasi Koneksi (Admin)
1. Login sebagai **Administrator**, buka menu **Integrasi Dapodik → Tab 1 (Konfigurasi)**.
2. Masukkan:
   - **Host / IP Server Dapodik:** `<IP_LAN_DAPODIK>` (sesuai IP LAN server Dapodik aktif di sekolah Anda, misalnya `127.0.0.1` bila satu mesin)
   - **Port Web Service:** `5774`
   - **NPSN Sekolah (8 Digit):** `<NPSN_SEKOLAH_ANDA>` (harus sama dengan NPSN pada *Pengaturan Sekolah*)
   - **Nama Aplikasi di Dapodik:** `CBT_RAYZEN`
   - **Token / Key Web Service:** tempel token dari Dapodik *(bersifat write-only — setelah disimpan, token asli tidak pernah dikirim kembali ke browser)*.
3. Klik **Simpan Konfigurasi**.
4. Klik **Tes Koneksi Dapodik**, pastikan status menjadi **Terhubung** dan NPSN cocok 3-arah (`school_settings` = `dapodik_configs` = `getSekolah.npsn`).
5. Buka **Tab 4 (Probe Kontrak)** dan klik **Jalankan Live Probe** untuk memverifikasi status endpoint (`getSekolah`, `getRombonganBelajar`, `getGtk` sebagai endpoint utama GTK, `getPesertaDidik`, `getMataPelajaran`; `getPTK` berstatus *Opsional* apabila HTTP 404).

### Tahap B — Tarik Data Bertahap dengan Dry-Run Wajib (Admin / Operator)
Buka **Tab 2 (Tarik Data & Dry-Run)**, pastikan tidak ada jadwal CBT aktif, lalu jalankan secara **berurutan dari Langkah 1 hingga 5**:

| Urutan | Entitas | Endpoint Dapodik | Dampak pada Database CBT RAYZEN |
|---|---|---|---|
| **Langkah 1** | **Identitas Sekolah & Semester** | `getSekolah` | Menautkan UUID `sekolah_id` dan kode semester aktif setelah validasi NPSN 3-arah. |
| **Langkah 2** | **Jurusan, Rombel, Anggota & Pembelajaran** | `getRombonganBelajar` | Sinkronisasi jurusan/program, rombongan belajar (`classes`), relasi `dapodik_rombel_members`, dan daftar `dapodik_pembelajaran` (sekaligus menandai mapel aktif sekolah). |
| **Langkah 3** | **Data GTK / Guru** | `getGtk` *(utama)* | Mencocokkan guru lokal secara deterministik (`UUID → NIP → NUPTK` untuk guru swasta tanpa NIP). GTK belum tertaut masuk **Antrean Akun Manual**. |
| **Langkah 4** | **Peserta Didik** | `getPesertaDidik` | Mencocokkan siswa lokal (`UUID → NISN → NIPD`), memperbarui kelas bila mutasi tanpa menghapus nilai lama. Siswa baru masuk **Antrean Akun Manual**. |
| **Langkah 5** | **Referensi Mata Pelajaran** | `getMataPelajaran` | Mengisi katalog terisolasi `dapodik_subject_references` (aman untuk 5.544+ record tanpa mengubah tabel `subjects`). |

Untuk setiap langkah:
1. Klik **Dry-Run Preview**.
2. Periksa ringkasan jumlah (*Baru*, *Perbarui*, *Antrean Akun Manual*, *Konflik*, *Dilewati*) dan sampel baris di modal pratinjau.
3. Pastikan *checkbox* **Buat Auto-Backup Sebelum Apply** tetap tercentang (khususnya pada sinkronisasi pertama semester).
4. Klik **Terapkan Perubahan (Apply)**.

### Tahap C — Aktivasi Akun Manual & Resolusi Pemetaan (Tab 3)
1. **Antrean Akun Manual:**
   - Tinjau daftar siswa/GTK baru dari Dapodik.
   - Buat akun pengguna secara manual melalui menu **Data Peserta Didik** / **Data Guru** / **Manajemen Akun**, lalu kembali ke Tab 3 untuk menekan **Tautkan ke Lokal** (atau jalankan ulang sinkronisasi siswa/GTK agar tertaut otomatis via NISN/NIP/NUPTK).
2. **Pemetaan & Konflik:**
   - Filter status **Konflik** atau **Menunggu**, lalu klik **Selesaikan** untuk menautkan ke data lokal eksisting atau menandai **Abaikan (`IGNORED`)**.
3. **Referensi Mapel Terisolasi:**
   - Biarkan *checkbox* **`Hanya Mapel Aktif Sekolah`** tercentang.
   - Pilih mata pelajaran TKA yang sesuai pada kolom *Tautkan ke Mapel TKA*, lalu klik **Simpan**.

---

## 4. PROSEDUR ROLLBACK & PEMULIHAN DARURAT

Jika setelah sinkronisasi ditemukan ketidaksesuaian data master:
1. Buka menu **Backup & Restore** sebagai Administrator.
2. Temukan arsip cadangan otomatis berlabel `Auto-backup pra-sinkronisasi Dapodik (<ENTITAS>)` tepat sebelum sinkronisasi dijalankan.
3. Unduh atau gunakan fitur **Pulihkan Database (Restore)** untuk mengembalikan seluruh data master dan tabel pemetaan secara atomik.
4. Catatan keamanan: berkas JSON backup **tidak menyimpan token rahasia Dapodik** (`dapodik_configs` dipertahankan di server host), sehingga koneksi Web Service tetap aman tanpa membocorkan kredensial ke arsip cadangan.

---

## 5. TROUBLESHOOTING CEPAT

| Gejala / Kode Error | Penyebab | Solusi |
|---|---|---|
| **HTTP 409 Conflict saat Apply** | Ada peserta sedang mengerjakan ujian CBT (`IN_PROGRESS`) atau sinkronisasi lain sedang berjalan (*single-flight lock*). | Tunggu seluruh sesi ujian selesai (`SUBMITTED`), lalu jalankan ulang Apply. |
| **NPSN Mismatch** | NPSN yang dikembalikan `getSekolah` tidak sama dengan NPSN pada konfigurasi lokal. | Periksa kembali IP server Dapodik tujuan dan pastikan konfigurasi NPSN di `Pengaturan Sekolah` & Tab 1 sudah sesuai dengan NPSN resmi sekolah Anda. |
| **HTTP 401 Unauthorized dari Dapodik** | Token Web Service salah, kadaluarsa, atau IP server CBT RAYZEN belum masuk whitelist Web Service Dapodik. | Periksa whitelist IP di menu *Pengaturan → Web Service* Dapodik, salin ulang token, lalu simpan kembali di Tab 1 sebagai Admin. |
| **Timeout (`CONNECT_TIMEOUT` / `RESPONSE_TIMEOUT`)** | Server Dapodik sedang mati, port `5774` diblokir firewall Windows, atau jaringan LAN terputus. | Pastikan layanan Dapodik aktif di `<IP_LAN_DAPODIK>:5774` dan izinkan port TCP `5774` pada Windows Defender Firewall (profil Private/Domain). |
| **`getPTK` menunjukkan HTTP 404** | Perilaku normal pada versi Dapodik sekolah yang hanya mengaktifkan `getGtk`. | Abaikan — `getPTK` berstatus **Opsional** dan sistem otomatis memakai `getGtk`. |
