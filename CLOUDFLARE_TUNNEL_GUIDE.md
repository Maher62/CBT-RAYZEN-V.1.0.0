# PANDUAN CLOUDFLARE TUNNEL ZERO TRUST — CBT RAYZEN v1.0.0
## Akses HTTPS Publik Aman untuk CBT & E-Learning Sekolah (*by ZENPRO for Education*)

---

## 1. PENGENALAN & PRINSIP KEAMANAN

Banyak sekolah di Indonesia menggunakan jaringan internet dengan IP dinamis atau berada di balik CGNAT ISP sehingga tidak dapat membuka *port forwarding* di router. **Cloudflare Tunnel (`cloudflared`)** memungkinkan server lokal sekolah (`http://localhost:3000`) diakses secara aman dari internet melalui domain HTTPS resmi (misalnya `https://cbt.sekolahanda.sch.id`) tanpa IP statis dan tanpa membuka port masuk pada firewall sekolah.

**Prinsip Keamanan Arsitektur CBT RAYZEN:**
- Aplikasi **tidak pernah menyimpan token/kredensial Cloudflare** di antarmuka web maupun browser.
- Aplikasi **tidak pernah mengeksekusi perintah shell `cloudflared`** dari server web.
- Layanan `cloudflared` dijalankan secara independen sebagai service sistem operasi (Windows Service / Linux `systemd`).
- Halaman **Koneksi & Akses → Cloudflare Tunnel** di panel Administrator bertugas menyimpan domain HTTPS publik resmi sekolah, menyediakan tombol salin origin lokal (`http://localhost:3000`), serta menyediakan **Uji Koneksi** yang aman terhadap SSRF (hanya mengizinkan domain publik HTTPS).

---

## 2. PRASYARAT

1. Domain aktif yang dikelola melalui DNS Cloudflare (contoh: `sekolahanda.sch.id`).
2. Server lokal sekolah sudah menjalankan platform CBT & E-Learning pada port `3000` (`npm start`).
3. Akses Administrator pada sistem operasi server (Windows Server / Ubuntu / Debian) untuk memasang `cloudflared`.

---

## 3. INSTALASI & KONFIGURASI `cloudflared`

### A. Linux (Ubuntu / Debian)
```bash
curl -L --output cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i cloudflared.deb
cloudflared tunnel login
cloudflared tunnel create cbt-sekolah
```

### B. Windows Server
1. Unduh `cloudflared-windows-amd64.msi` dari halaman rilis resmi GitHub Cloudflare (`cloudflare/cloudflared`).
2. Buka PowerShell sebagai Administrator:
   ```powershell
   cloudflared tunnel login
   cloudflared tunnel create cbt-sekolah
   ```

### C. Berkas Konfigurasi (`config.yml`)
Simpan di `~/.cloudflared/config.yml` (Linux) atau `C:\Users\<User>\.cloudflared\config.yml` (Windows):
```yaml
tunnel: <TUNNEL_UUID_ANDA>
credentials-file: /path/ke/<TUNNEL_UUID_ANDA>.json

ingress:
  - hostname: cbt.sekolahanda.sch.id
    service: http://localhost:3000
    originRequest:
      connectTimeout: 30s
  - service: http_status:404
```

### D. Arahkan DNS CNAME & Jalankan Sebagai Service
```bash
cloudflared tunnel route dns cbt-sekolah cbt.sekolahanda.sch.id
sudo cloudflared service install
sudo systemctl enable --now cloudflared
```
*(Pada Windows: `cloudflared service install` lalu `net start cloudflared`.)*

---

## 4. KONFIGURASI DI PANEL ADMIN APLIKASI (CBT RAYZEN v1.0.0)

> **Catatan Reverse Proxy & HSTS:** Jika `cloudflared` berjalan pada mesin yang sama (`localhost`), konfigurasi default `TRUST_PROXY="loopback"` di `.env` sudah aman dan server otomatis mengaktifkan header `Strict-Transport-Security` hanya untuk trafik HTTPS melalui tunnel (tanpa mengganggu akses HTTP di jaringan LAN lokal).

1. Masuk sebagai **Administrator**.
2. Buka menu **Koneksi & Akses → Cloudflare Tunnel**.
3. Pastikan layanan `cloudflared` mengarah ke **Target Origin Lokal** (`http://localhost:3000`).
4. Masukkan **Public Domain / URL Cloudflare Tunnel** dengan awalan wajib `https://` (contoh: `https://cbt.sekolahanda.sch.id`).
5. Isi catatan operasional / PIC jaringan bila perlu, lalu klik **Simpan Pengaturan Cloudflare**.
6. Klik **Uji Koneksi** untuk memverifikasi resolusi DNS publik dan respons HTTPS server Anda secara langsung.
   - **Terjangkau (HTTPS OK)**: Domain publik berhasil dihubungi melalui HTTPS.
   - **Gagal / Tidak Terjangkau**: Periksa apakah layanan `cloudflared` aktif, DNS CNAME sudah terpropagasi, atau firewall keluar (*outbound* TCP/UDP 7844) mengizinkan koneksi ke edge Cloudflare.
   - **Belum Dikonfigurasi**: Aplikasi beroperasi penuh pada mode jaringan lokal (LAN).

---

## 5. TROUBLESHOOTING CEPAT

| Gejala | Penyebab Umum | Solusi |
| :--- | :--- | :--- |
| URL ditolak saat disimpan | Menggunakan `http://`, `localhost`, atau alamat IP | Gunakan domain publik valid berawalan `https://`. |
| Uji Koneksi gagal (`DNS` / `Blocked`) | Domain mengarah ke IP privat atau belum dipropagasi | Pastikan CNAME Cloudflare aktif (mode Proxied / awan oranye) dan tunggu propagasi DNS. |
| Browser menampilkan `502 Bad Gateway` | `cloudflared` aktif tetapi aplikasi port `3000` berhenti | Jalankan ulang aplikasi (`npm start` atau `pm2 restart`). |
| Unggahan file besar gagal lewat tunnel | Batas ukuran unggahan di *E-Learning Setting* terlampaui | Periksa batas MB pada menu **E-Learning → E-Learning Setting**. |
