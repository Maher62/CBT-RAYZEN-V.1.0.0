# PANDUAN PENCADANGAN & PEMULIHAN (BACKUP & RESTORE GUIDE)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. PENDAHULUAN
Prosedur pencadangan (*backup*) dan pemulihan (*restore*) adalah fondasi mitigasi risiko (*Disaster Recovery Plan*) untuk menjamin tidak ada data ujian, bank soal, atau nilai siswa yang hilang apabila terjadi kegagalan perangkat keras (*harddisk failure*), lonjakan listrik (*power outage*), atau infeksi malware pada server sekolah.

---

## 2. METODE PENCADANGAN DI CBT RAYZEN

### Metode A: Pencadangan Berkas Fisik SQLite (Cold Backup)
Basis data utama tersimpan pada satu berkas file sistem:
```
data/tka_smk_pro.db
```
Saat mode WAL aktif, terdapat 2 berkas pendamping:
```
data/tka_smk_pro.db-wal
data/tka_smk_pro.db-shm
```
- **Cara Backup Fisik**:
1. **Hentikan server aplikasi secara aman** (`pm2 stop cbt-rayzen` atau tekan `Ctrl + C` di terminal server) sehingga SQLite menyelesaikan penulisan WAL.
2. Salin seluruh isi folder `/data` (termasuk `tka_smk_pro.db`, `.db-wal`, `.db-shm`) ke flashdisk atau media penyimpanan luar.
3. Nyalakan kembali aplikasi (`pm2 start cbt-rayzen` atau `npm start`).

### Metode B: Pencadangan Logikal Aplikasi (Hot Backup via UI)
Dapat dilakukan kapan saja secara *live* tanpa menghentikan server dan tanpa mengganggu siswa yang sedang ujian:
1. Masuk sebagai **Administrator** (`admin`).
2. Buka menu **Backup & Restore**.
3. Klik tombol **Buat Cadangan Baru (Export Backup)**.
4. Sistem mengekstrak 23 tabel basis data menjadi berkas JSON portabel ke folder `data/backups` (terkait langsung ke lokasi proyek atau env var `BACKUP_DIR`) lengkap dengan *SHA-256 checksum* integritas.
5. Berkas cadangan dapat diunduh kapan saja dengan otorisasi Bearer aman dan tercatat di tabel `backup_history` (retensi melindungi minimal 1 arsip terakhir agar tidak terhapus).

---

## 3. PROSEDUR PEMULIHAN DATA (RESTORATION PROCEDURE)

Jika terjadi insiden server rusak atau perlu pindah komputer server:

1. Siapkan mesin server pengganti yang telah terinstal **Node.js v22.5+ LTS**.
2. Ekstrak kode aplikasi CBT RAYZEN dan jalankan `npm install && npm run build`.
3. Jalankan server produksi: `npm start`.
4. Buka browser di komputer admin, login sebagai Administrator.
5. Akses menu **Backup & Restore**.
6. Pilih berkas `.json` cadangan melalui unggah file atau tempelkan konten JSON ke area pemulihan.
7. Klik tombol **Pulihkan Database (Restore)** dan konfirmasikan pada modal peringatan. Server akan:
   - Memvalidasi struktur `_meta` JSON.
   - Membuka transaksi database atomik (`BEGIN TRANSACTION;`) — jika terjadi error Foreign Key atau JSON rusak, transaksi otomatis di-`ROLLBACK`.
   - Memulihkan **19 tabel operasional inti** (pengaturan sekolah, akun pengguna, rombel, bank soal, jadwal, sesi ujian, jawaban, nilai, dan log pelanggaran) sambil tetap mempertahankan definisi hak akses sistem (`roles`, `permissions`, `role_permissions`) dan `audit_logs` saat ini.
   - Melakukan commit transaksi (`COMMIT;`).
8. Tampil notifikasi hijau berhasil. Seluruh data operasional sekolah kembali utuh.

---

## 4. JADWAL PENCADANGAN DISARANKAN (SOP SEKOLAH)
- **Sebelum Ujian (H-1)**: Cadangkan seluruh data setelah master siswa dan bank soal selesai diinput.
- **Sesi Ujian Berjalan**: Sistem secara otomatis menulis ke disk dengan *Write-Ahead Logging* setiap kali jawaban masuk.
- **Setelah Ujian Selesai (Hari H)**: Lakukan Ekspor Cadangan untuk mengarsipkan seluruh nilai dan log integritas siswa.

---

## 5. PENCADANGAN OTOMATIS SEBELUM RESET SISTEM (AUTO-BACKUP ON RESET)
Sistem memiliki mekanisme perlindungan otomatis pada modul **Reset Data Sistem** (`/system-reset`):
1. **Pemicuan Otomatis:** Setiap kali administrator mengeksekusi reset sistem (Opsi A, B, C, maupun D), server **secara otomatis membuat duplikasi penuh berkas basis data SQLite** di direktori backup ber-timestamp (contoh: `backup_pre_reset_exam_data_1730950000000.sqlite`).
2. **Mitigasi Kegagalan Backup:** Jika proses penulisan berkas cadangan otomatis mengalami kegagalan (misalnya kapasitas disk penuh atau permission denied), server langsung **membatalkan operasi reset secara total** (*aborted*) sebelum tabel mana pun tersentuh.
3. **Mekanisme Rollback Atomik:** Seluruh operasi penghapusan data dibungkus dalam blok `BEGIN TRANSACTION` ... `COMMIT`. Jika terdapat galat constraint referensial atau I/O, perintah `ROLLBACK` langsung dieksekusi sehingga database kembali persis seperti kondisi sebelum tombol ditekan.
