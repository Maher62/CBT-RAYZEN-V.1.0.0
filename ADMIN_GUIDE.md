# PANDUAN ADMINISTRATOR (ADMINISTRATOR MANUAL)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. TANGGUNG JAWAB UTAMA ADMINISTRATOR
Administrator memegang kewenangan mutlak tertinggi atas integritas infrastruktur perangkat lunak, konfigurasi identitas sekolah, manajemen akun pengguna staf, keamanan basis data, dan kontinuitas operasional ujian (*disaster recovery*).

---

## 2. PENGATURAN IDENTITAS SEKOLAH
Modul ini diakses melalui menu **Pengaturan Sekolah** (`/school-settings`).
Data ini dijadikan rujukan resmi pada kartu peserta, lembar ujian, rekap nilai, dan berita acara:

1. **Nama Resmi Sekolah**: Isi sesuai nama resmi satuan pendidikan Anda (misalnya pada *Pengaturan Sekolah*)
2. **NPSN**: Nomor Pokok Sekolah Nasional (8 digit).
3. **Alamat Lengkap**: Alamat fisik kampus sekolah untuk kop dokumen resmi.
4. **Nama Kepala Sekolah**: Nama lengkap beserta gelar akademik untuk titimangsa dokumen pengesahan.
5. **Tahun Ajaran & Semester**: Mengatur periode aktif pelaksanaan tes (misal: `2026/2027` - `Ganjil`).
6. **Zona Waktu Server**: Dipatok pada `Asia/Jakarta` (WIB) untuk sinkronisasi timer ujian *server-authoritative*.

---

## 3. MANAJEMEN PENGGUNA & RBAC (ROLE-BASED ACCESS CONTROL)
Modul ini diakses melalui menu **Pengguna Sistem** (`/users`).

### Tingkatan Peran (Roles):
| Kode Role | Nama Peran | Deskripsi Kewenangan |
|---|---|---|
| `admin` | Administrator | Akses mutlak seluruh modul sistem, pengaturan, audit, dan backup. |
| `operator` | Operator TKA | Manajemen data master, peserta, jadwal, dan pencetakan. |
| `guru` | Guru Pengampu | Pembuatan bank soal, butir asesmen 5 tipe, koreksi esai, item analisis. |
| `pengawas` | Pengawas Lab | Pemantauan lab waktu nyata, rilis token, reset sesi, cetak presensi. |
| `peserta` | Siswa | Mengerjakan simulasi dan ujian CBT sesuai jadwal kelasnya. |

### Kebijakan Keamanan Kata Sandi:
- Seluruh kata sandi pengguna dienkripsi searah menggunakan algoritma standar kriptografi modern `scrypt` dengan kombinasi *random salt* 16-byte unik per pengguna.
- Sistem **tidak pernah** menyimpan kata sandi dalam bentuk teks polos (*plaintext*).
- Untuk mereset kata sandi staf yang lupa: buka detail pengguna, masukkan kata sandi baru minimal 8 karakter, dan simpan.

---

## 4. AUDIT TRAIL & LOG KEAMANAN
Modul ini diakses melalui menu **Audit Trail** (`/audit-logs`).
Setiap tindakan administratif maupun operasional dicatat secara permanen:
- **Timestamp**: Waktu presisi kejadian (ISO 8601).
- **Pengguna**: User ID dan username pelaku.
- **Aksi**: Jenis tindakan (`LOGIN`, `CREATE_SCHEDULE`, `UPDATE_SETTINGS`, `BACKUP_EXPORT`, `RESTORE_DATABASE`, dll).
- **Modul**: Sub-sistem yang diakses.
- **Alamat IP**: IP lokal komputer pengakses untuk investigasi forensik jaringan lab.

---

## 5. PENCADANGAN & PEMULIHAN (BACKUP & RESTORE)
Modul ini diakses melalui menu **Backup & Restore** (`/backup-restore`).

### A. Melakukan Ekspor Cadangan Manual:
1. Klik tombol **Buat Cadangan Baru (Export Backup)**.
2. Server akan menghasilkan berkas cadangan JSON yang mencakup seluruh skema dan relasi data:
   - Data pengaturan sekolah.
   - Akun pengguna dan roles.
   - Master jurusan, kelas, dan mapel.
   - Seluruh bank soal dan butir asesmen.
   - Jadwal ujian, sesi ujian, lembar jawaban siswa, dan hasil penilaian.
3. Berkas akan terunduh dengan format: `TKA_SMK_BACKUP_YYYY-MM-DD_HHMMSS.json`.
4. Simpan berkas cadangan ini di media penyimpanan eksternal aman (Flashdisk panitia / Google Drive sekolah).

### B. Memulihkan Database (Disaster Recovery):
1. Jika server mengalami kerusakan fatal atau migrasi ke mesin baru: pasang aplikasi CBT RAYZEN.
2. Buka menu **Backup & Restore**.
3. Buka berkas JSON cadangan menggunakan text editor, salin seluruh isinya.
4. Tempelkan teks JSON pada area formulir pemulihan.
5. Klik tombol **Pulihkan Database (Restore)**.
6. Server akan menjalankan transaksi pemulihan atomik. Seluruh data sekolah akan pulih 100% tanpa inkonsistensi relasi.

---

## 6. PEMELIHARAAN SISTEM BERKALA (MAINTENANCE)
1. **Pembersihan Log Usang**: Lakukan arsip audit log setelah satu semester selesai.
2. **Integritas Database**: Database SQLite menggunakan mode WAL (`Write-Ahead Logging`). Berkas basis data tersimpan di `/data/tka_smk_pro.db`.
3. **Pemberian Izin Folder**: Pastikan direktori `/data` memiliki izin baca-tulis penuh bagi proses Node.js.

---

## 7. RESET DATA SISTEM & PERSIAPAN SEMESTER BARU
Modul ini diakses melalui menu **Reset Sistem** (`/system-reset`).
Modul ini dirancang khusus untuk administrator dengan proteksi keamanan berlapis:

### A. Panel Statistik Real-Time Sistem:
Pada bagian atas halaman, administrator dapat memantau data aktif sistem:
- **Total Siswa Terdaftar**
- **Riwayat Jawaban Siswa**
- **Sesi Ujian Berjalan & Selesai**
- **Jadwal Ujian Aktif**
- **Bank Soal Institusi**
- **Berkas Cadangan Database**
- Tombol **"Segarkan Status Sistem"** untuk memperbarui counter secara instan.

### B. Pilihan Tingkat Pembersihan (Opsi A, B, C, D):
1. **Opsi A (Reset Hasil Ujian Saja):**
   - Membersihkan jawaban siswa, hasil nilai, sesi ujian, dan log aktivitas ujian.
   - Mempertahankan Bank Soal, Jadwal Ujian, Data Siswa, Kelas, Guru, dan Pengaturan.
   - *Rekomendasi:* Pasca simulasi/gladi bersih ujian.
2. **Opsi B (Reset Jadwal & Sesi):**
   - Menghapus jadwal ujian, paket soal, sesi peserta, jawaban, hasil nilai, dan token ujian.
   - Mempertahankan Bank Soal, Data Siswa, Kelas, Jurusan, Guru, dan Pengaturan.
   - *Rekomendasi:* Menjelang pelaksanaan asesmen semester baru.
3. **Opsi C (Reset Data Operasional & Siswa):**
   - Menghapus seluruh data siswa, kelas, jadwal, dan riwayat ujian.
   - Mempertahankan Bank Soal, Guru, Mapel, Akun Admin, dan Pengaturan Sekolah.
   - *Rekomendasi:* Pergantian tahun pelajaran (kenaikan/kelulusan).
4. **Opsi D (Reset Total / Factory Reset):**
   - Mengembalikan sistem ke kondisi instalasi awal.
   - Tetap mempertahankan 1 akun Super Administrator (`admin`) dan pengaturan dasar.

### C. Protokol Keamanan & Ketahanan Multi-Siklus:
- **Auto-Backup Bebas Kolisi:** Server secara otomatis mencadangkan database SQLite ke folder backup dengan penamaan ber-entropi unik (`backup_auto_reset_<scope>_<timestamp>_<entropy>.db`). Jika backup gagal, reset dibatalkan total.
- **Konfirmasi Cepat & Toleransi Huruf:** Input otomatis mengkapitalisasi teks konfirmasi. Disediakan tombol satu-klik **"Salin Teks Cepat"** untuk memasukkan kata `RESET DATA` secara instan tanpa hambatan Caps Lock.
- **Transaksi ACID Atomik:** Transaksi dibungkus dalam mekanisme database atomik dengan rollback otomatis terlindungi jika terjadi gangguan.
- **Dapat Dijalankan Berulang Kali:** Sistem teruji secara otomatis mampu menjalankan siklus reset beruntun tanpa inaktivasi tombol atau kegagalan Foreign Key.

---

## 8. MANAJEMEN PAKET & JADWAL UJIAN
Modul ini diakses melalui menu **Paket & Jadwal Ujian** (`/exam-schedules`).

### A. Fitur Edit Jadwal Ujian:
- Klik tombol **Edit** (ikon pensil) pada baris jadwal yang ingin diubah.
- Seluruh informasi (nama ujian, durasi, tanggal mulai/selesai, target rombel, acak soal/opsi, tampilkan nilai) terisi otomatis.
- **Proteksi Integritas Relasional:** Jika jadwal telah memiliki riwayat sesi peserta didik (`total_participants > 0`), sistem mengunci opsi pergantian bank soal demi mencegah korupsi data nomor soal dan jawaban siswa.
- **Deteksi Bentrok Jadwal:** Sistem secara otomatis memvalidasi apakah kelas sasaran yang dipilih bertabrakan jamnya dengan jadwal ujian lain yang aktif.

### B. Fitur Hapus Jadwal Ujian:
- Klik tombol **Hapus** (ikon tempat sampah) pada baris jadwal.
- **Verifikasi Status Peserta:**
  - *Jika belum ada peserta yang mengerjakan (`total_participants === 0`):* Jadwal dapat dihapus secara permanen dari basis data.
  - *Jika sudah memiliki riwayat sesi selesai:* Sistem menolak penghapusan permanen guna melindungi integritas rekap nilai dan buku nilai siswa, serta menyarankan tombol alternatif **"Nonaktifkan Jadwal"**.
  - *Jika ada peserta yang sedang mengerjakan (`status = IN_PROGRESS`):* Sistem melarang keras penghapusan dengan peringatan tegas.

### C. Alur Persetujuan (Workflow Approval) Jadwal Guru:
- Jadwal yang dirancang oleh guru mata pelajaran berstatus awal `pending_approval` (atau `draft`).
- **Setujui (Approve):** Klik tombol centang hijau "Setujui". Jadwal langsung berstatus `approved`, token server digenerate, dan ujian otomatis muncul di portal peserta.
- **Tolak (Reject):** Klik tombol silang merah "Tolak" dan masukkan catatan revisi (misal: "Durasi ujian perlu disesuaikan dengan kurikulum"). Jadwal akan kembali ke panel guru untuk diperbaiki.

---

## 9. INTEGRASI DAPODIK WEB SERVICE (PHASE 7)
Modul ini diakses melalui menu **Integrasi Dapodik** khusus peran **Administrator** dan **Operator TKA** (lihat panduan operasional lengkap pada `DAPODIK_INTEGRATION_GUIDE.md`).

### A. Pembagian Kewenangan Admin vs Operator:
- **Administrator:** Berwenang menyimpan/memperbarui konfigurasi host LAN, port (`5774`), NPSN resmi sekolah (`69990338`), dan **Token Web Service** (*write-only*, terenkripsi `AES-256-GCM`), serta menjalankan seluruh fitur probe, *dry-run preview*, *apply sync*, dan pemetaan.
- **Operator TKA:** Dapat melihat status koneksi (*read-only* dengan lencana `Hanya Admin dapat mengubah token`), menjalankan **Probe Kontrak**, **Tarik Data & Dry-Run Preview**, **Apply Sync**, mengelola **Antrean Akun Manual**, menyelesaikan **Pemetaan & Konflik**, serta memetakan **Referensi Mapel Terisolasi**.

### B. Proteksi Wajib Sebelum Sinkronisasi:
1. **Validasi NPSN 3-Arah:** Sistem menolak sinkronisasi apabila NPSN `getSekolah` tidak identik dengan `69990338`.
2. **Wajib Dry-Run Preview & Auto-Backup:** Setiap entitas (`SCHOOL → ROMBELS → TEACHERS → STUDENTS → SUBJECT_REFERENCES`) wajib melalui pratinjau *Dry-Run* terlebih dahulu sebelum menerapkan perubahan.
3. **Blokir Ujian CBT Aktif:** Tombol *Apply* dinonaktifkan dan ditolak (HTTP 409) bila terdapat peserta berstatus `IN_PROGRESS`.
4. **Kebijakan Akun Manual:** Sinkronisasi **tidak pernah** membuat akun login `users` secara otomatis; pembuatan akun siswa/guru baru tetap dilakukan secara manual oleh Operator.
5. **Keamanan Backup & Reset:** Tabel `dapodik_configs` dikecualikan dari ekspor JSON cadangan agar token terenkripsi tidak pernah bocor, dan dipertahankan lintas mode reset sistem.

---

## 10. FITUR TERPADU v9.2.0 (MULTI-JENJANG, FAVICON, E-LEARNING & CLOUDFLARE)

### A. Multi-Jenjang Pendidikan & Favicon Browser Tab
Buka menu **Sistem & Pengaturan → Pengaturan Sekolah**:
1. **Favicon Browser Tab**:
   - Unggah ikon tab browser resmi sekolah berformat `PNG`, `ICO`, atau `SVG` aman (maks. 1 MB).
   - Pratinjau mini tab browser tampil langsung dan ikon tab browser langsung diperbarui tanpa perlu clear cache manual.
   - Klik **Reset Favicon** kapan saja untuk kembali ke ikon default `/favicon.svg`.
2. **Jenjang Satuan Pendidikan**:
   - Pilih jenjang (`SD`, `MI`, `SMP`, `MTs`, `SMA`, `MA`, `SMK`, atau `LAINNYA`), status lembaga (`Negeri`/`Swasta`), dan kurikulum.
   - Pilihan tingkat kelas pada *Kelas/Rombel* otomatis menyesuaikan (`I–VI`, `VII–IX`, `X–XII`). Menu Jurusan tampil wajib pada `SMK`, opsional pada `SMA/MA`, dan otomatis disembunyikan pada `SD/MI/SMP/MTs` tanpa menghapus data Jurusan yang sudah ada.

### B. E-Learning Setting & Monitoring E-Learning
Buka kelompok menu **E-LEARNING**:
1. **E-Learning Setting**:
   - Aktifkan/nonaktifkan modul E-Learning secara global, atau atur akses portal Guru & Siswa secara terpisah.
   - Atur daftar ekstensi berkas lampiran yang diizinkan (ekstensi berbahaya seperti `exe`, `sh`, `js`, `html`, `php` otomatis ditolak server) serta batas ukuran unggahan (MB).
   - Kelola kategori materi ajar dan jenis tugas default.
2. **Monitoring E-Learning**:
   - Pantau jumlah materi terbit, tugas aktif, tingkat pengumpulan siswa, kehadiran harian, serta progres baca materi lintas kelas secara waktu nyata.

### C. Pengaturan Cloudflare Tunnel
Buka menu **Koneksi & Akses → Cloudflare Tunnel**:
- Masukkan domain publik HTTPS sekolah (wajib `https://`, tanpa menyimpan token tunnel di web).
- Salin alamat origin lokal (`http://localhost:3000`) untuk konfigurasi `cloudflared` di server OS.
- Klik **Uji Koneksi** untuk memverifikasi apakah domain publik dapat dijangkau melalui HTTPS dengan aman.
