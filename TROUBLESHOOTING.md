# PANDUAN PEMECAHAN MASALAH (TROUBLESHOOTING GUIDE)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. DAFTAR MASALAH UMUM & SOLUSI CEPAT

### Kasus 1: "Siswa Tidak Bisa Membuka Halaman Ujian di Komputer Lab"
- **Gejala**: Browser memunculkan pesan *ERR_CONNECTION_REFUSED* atau *Site can't be reached*.
- **Penyebab**:
  1. Komputer server belum dinyalakan atau proses server berhenti.
  2. Firewall Windows di komputer server memblokir port `3000`.
  3. Komputer klien berada di segmen IP / subnet yang berbeda.
- **Solusi**:
  1. Periksa terminal di komputer server, pastikan muncul tulisan:
     `[Server] CBT RAYZEN v1.0.0 is running on http://0.0.0.0:3000`
  2. Buka PowerShell di server sebagai Administrator dan jalankan:
     ```powershell
     New-NetFirewallRule -DisplayName "CBT RAYZEN Port 3000" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow
     ```
  3. Lakukan ping dari klien ke server: `ping <IP_SERVER_LAN>` (contoh: `ping 192.0.2.100`). Pastikan statusnya `Reply from <IP_SERVER_LAN>`.

---

### Kasus 2: "Token Ujian Dinyatakan Tidak Valid Saat Siswa Mulai Tes"
- **Gejala**: Muncul pesan *Token ujian tidak valid atau telah diperbarui oleh Pengawas*.
- **Penyebab**:
  1. Siswa salah mengetikkan karakter (misal angka 0 tertukar dengan huruf O).
  2. Pengawas tidak sengaja mengklik tombol "Rilis Token Baru" di menu monitoring lab.
- **Solusi**:
  1. Pengawas memeriksa kode token aktif terbaru di bilah atas menu **Monitoring Lab**.
  2. Siswa mengetikkan kembali token 6 karakter tersebut dengan huruf kapital.

---

### Kasus 3: "Sesi Ujian Siswa Terkunci (Layar Penuh Terkunci)"
- **Gejala**: Layar siswa terhalang kotak hitam *"Sesi Ujian Anda Terkunci"*.
- **Penyebab**: Siswa terdeteksi melakukan pelanggaran integritas anti-cheat (berpindah tab, meminimalkan jendela, keluar dari fullscreen) sebanyak 3 kali berturut-turut.
- **Solusi**:
  1. Pengawas memeriksa baris siswa tersebut di menu **Monitoring Lab**.
  2. Klik ikon mata untuk melihat riwayat pelanggaran dan jam terjadinya.
  3. Setelah diverifikasi dan diperingatkan secara lisan, klik tombol hijau **Buka Kunci (Unlock)**.
  4. Siswa mengklik tombol **Cek Status Pembukaan Kunci** di layarnya, dan ujian akan langsung aktif kembali.

---

### Kasus 4: "Komputer Siswa Tiba-Tiba Mati Lampu / Restart di Tengah Ujian"
- **Gejala**: Siswa khawatir seluruh jawabannya hilang dan waktunya habis.
- **Penjelasan**:
  - CBT RAYZEN menggunakan **Server-Authoritative Clock** dan **Autosave Real-Time**.
  - Setiap pilihan jawaban yang diklik siswa langsung tersimpan ke basis data server sekolah.
- **Solusi**:
  1. Nyalakan kembali komputer siswa atau pindahkan siswa ke PC lab cadangan.
  2. Minta siswa login kembali dengan username dan password yang sama.
  3. Pilih paket ujian yang sedang berjalan.
  4. Sistem akan otomatis menyambungkan sesi lama (*Resume Session*). Seluruh nomor soal yang sudah dikerjakan tetap terisi lengkap.
  5. Jika siswa kehilangan waktu karena komputer lambat menyala, pengawas cukup mengklik tombol **+5m** atau **+10m** di panel proktor.

---

### Kasus 5: "Koneksi Jaringan LAN Terputus Saat Siswa Mengklik Jawaban"
- **Gejala**: Indikator di bilah atas siswa berwarna kuning bertuliskan *"Buffer Lokal (Offline)"*.
- **Penjelasan**: Fitur **LAN Resilience** sistem secara otomatis mengamankan jawaban di memori browser lokal (*localStorage queue*).
- **Solusi**:
  - Siswa **dapat terus melanjutkan membaca dan memilih jawaban** secara normal tanpa panik.
  - Periksa kabel LAN atau switch lab yang kendor.
  - Begitu kabel tersambung kembali, sistem otomatis mem-flush antrean jawaban ke server, dan status berubah kembali menjadi hijau (*"Tersimpan di Server"*).

---

### Kasus 6: "Nilai Ujian Tidak Muncul Setelah Siswa Selesai"
- **Penyebab**: Pada jadwal ujian, opsi *"Tampilkan Hasil ke Peserta"* dinonaktifkan oleh administrator/guru untuk menjaga kerahasiaan sebelum seluruh sesi selesai.
- **Solusi**: Nilai tetap tersimpan aman di database dan dapat dilihat langsung oleh guru/pengawas di menu **Rekap Nilai**.

---

### Kasus 7: "Tombol Reset Data Nonaktif atau Tidak Dapat Diklik pada Eksekusi Kedua"
- **Gejala**: Administrator telah sukses melakukan reset pertama, namun saat mencoba mereset kembali untuk simulasi kedua, tombol *"RESET DATA SEKARANG"* tetap berwarna abu-abu (*disabled*).
- **Penyebab**: Perbedaan perlakuan CSS `uppercase` visual dengan state teks internal, atau state dialog sebelumnya belum di-reset.
- **Solusi**:
  1. Klik tombol bantuan satu-klik **"Salin Teks Cepat"** pada modal konfirmasi, atau ketik teks `RESET DATA`. Sistem secara otomatis mengkapitalisasi input.
  2. Tombol akan aktif seketika dan dapat diklik.
  3. Setiap eksekusi reset menghasilkan berkas cadangan otomatis dengan nama berkas unik ber-entropi acak (`backup_auto_reset_<scope>_<timestamp>_<entropy>.db`) sehingga tidak ada tabrakan berkas di penyimpanan.

---

### Kasus 8: "Gagal Mengimpor Soal dari Berkas Excel atau Word"
- **Gejala**: Berkas ditolak saat diunggah atau tidak ada butir soal yang terbaca di tabel pratinjau.
- **Penyebab**:
  1. Menggunakan format berkas di luar `.xlsx` atau `.docx` (misal `.doc` lama atau `.xls`).
  2. Pada berkas Excel: nama sheet telah diubah dari nama bawaan `Format_Soal_TKA`.
  3. Pada berkas Word: penanda butir soal tidak mengikuti sintaks baku `=== SOAL [Nomor] ===`.
  4. Ukuran berkas melebihi ambang batas aman 10 MB.
- **Solusi**:
  1. Selalu unduh berkas contoh resmi melalui menu dropdown **"Unduh Template"** (pilihan Excel atau Word) di pojok kanan atas halaman Bank Soal.
  2. Pastikan kolom wajib (`TIPE_SOAL`, `SOAL`, `KUNCI`, `BOBOT`) terisi lengkap.
  3. Periksa tabel pratinjau (Langkah 2) dan buka tab *"Bermasalah"* untuk melihat nomor baris dan keterangan galat spesifik.

---

### Kasus 9: "Jadwal Ujian Tidak Bisa Dihapus atau Bank Soal Terkunci Tidak Bisa Diganti"
- **Gejala**: Muncul peringatan *"Tidak dapat menghapus jadwal yang telah memiliki riwayat sesi"* atau dropdown bank soal berwarna abu-abu terkunci saat diedit.
- **Penyebab**: **Proteksi Integritas Relasional Basis Data**. Sistem CBT secara ketat mencegah penghapusan atau penggantian bank soal jika jadwal tersebut telah dikerjakan oleh siswa atau memiliki sesi ujian. Mengubah bank soal pada jadwal yang sudah ada jawabannya akan mengorupsi pemetaan nomor butir dan kunci penilaian.
- **Solusi**:
  1. Jika ingin menonaktifkan ujian agar siswa tidak dapat lagi mengakses: klik tombol **Edit** lalu nonaktifkan sakelar *"Jadwal Aktif"*, atau gunakan tombol alternatif **"Nonaktifkan Jadwal"** pada dialog konfirmasi hapus.
  2. Penghapusan jadwal secara permanen hanya diizinkan untuk jadwal yang belum pernah diikuti oleh peserta mana pun (`total_participants = 0`).

---

### Kasus 10: "Guru Tidak Bisa Memilih Bank Soal / Draf Jadwal Ditolak"
- **Gejala**: Pada panel guru (`/teacher/schedules`), dropdown pilihan bank soal kosong, atau usulan jadwal berstatus *Rejected*.
- **Penyebab**:
  1. Guru belum ditugaskan sebagai pengampu mata pelajaran yang bersangkutan pada menu master **Data Mata Pelajaran**.
  2. Admin atau operator menolak usulan jadwal karena alokasi waktu bentrok atau durasi tidak sesuai.
- **Solusi**:
  1. Hubungi Administrator untuk memastikan akun guru Anda telah dipetakan ke mata pelajaran kejuruan yang diampu.
  2. Buka baris jadwal yang ditolak, klik tombol **Lihat Catatan Revisi**, sesuaikan tanggal atau durasi pengerjaan, lalu klik tombol **Ajukan Persetujuan** kembali.
