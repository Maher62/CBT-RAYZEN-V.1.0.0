# PANDUAN DEPLOYMENT JARINGAN LAN SEKOLAH (LAN DEPLOYMENT GUIDE)
# CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. TOPOLOGI JARINGAN LABORATORIUM UJIAN
Untuk menjamin stabilitas transmisi paket autosave dan timer tanpa jitter, disarankan menggunakan topologi *Star* berbasis kabel UTP/STP Cat5e/Cat6 Gigabit:

```
                  +-----------------------------------+
                  |         ROUTER UTAMA LAB          |
                  |          (MikroTik / etc)         |
                  |      Contoh GW: 192.0.2.1         |
                  +-----------------+-----------------+
                                    | (Uplink Gigabit)
                  +-----------------+-----------------+
                  |       SWITCH GIGABIT LAB          |
                  |       (24 / 48 Port 1 Gbps)       |
                  +-----+---------+---------+---------+
                        |         |         |         |
      +-----------------+   +-----+-----+   |   +-----+-----+
      |                     |           |   |   |           |
+-----+-----+         +-----+-----+     |   |   +-----+-----+
|  SERVER   |         |  PC KLIEN |     |   |   |  PC KLIEN |
|CBT RAYZEN |         |   LAB 01  |     |   |   |   LAB 02  |
| 192.0.2.  |         | 192.0.2.  |     |   |   | 192.0.2.  |
|    100    |         |    11     |     |   |   |    12     |
+-----------+         +-----------+     |   |   +-----------+
                                        |   |
                                  (Klien Lab lainnya...)
```

---

## 2. PENGATURAN ALAMAT IP STATIS PADA SERVER LAB

Server CBT **wajib memiliki IP statis** agar alamat tidak berubah saat router lab menyala ulang:

### Pada Windows Server / PC Proktor:
1. Buka `Control Panel > Network and Internet > Network Connections`.
2. Klik kanan kartu jaringan Ethernet, pilih **Properties**.
3. Pilih **Internet Protocol Version 4 (TCP/IPv4)** > **Properties**.
4. Pilih **Use the following IP address**:
   - **IP Address**: `192.0.2.100` *(ganti sesuai subnet LAN sekolah Anda, misal `10.x.x.100` atau `192.168.x.100`)*
   - **Subnet Mask**: `255.255.255.0`
   - **Default Gateway**: `192.0.2.1`
   - **Preferred DNS**: `1.1.1.1` (atau `8.8.8.8`)
5. Klik **OK** dan terapkan pengaturan.

### Pada Ubuntu / Linux Server (`/etc/netplan/01-netcfg.yaml`):
```yaml
network:
  version: 2
  renderer: networkd
  ethernets:
    eth0:
      dhcp4: no
      addresses:
        - 192.0.2.100/24
      routes:
        - to: default
          via: 192.0.2.1
      nameservers:
        addresses: [1.1.1.1, 8.8.8.8]
```
Terapkan: `sudo netplan apply`.

---

## 3. PENGATURAN DHCP SERVER LAB (ROUTER MIKROTIK)
Agar seluruh komputer klien siswa otomatis mendapatkan IP yang satu subnet dengan server:
1. Buat DHCP Pool: `192.0.2.10 - 192.0.2.200` *(sesuaikan dengan subnet LAN lab sekolah Anda)*.
2. Atur Lease Time: `8 Hours` (mencegah renewal IP di tengah jam ujian).
3. Pastikan tidak ada benturan IP dengan IP server `192.0.2.100`.

---

## 4. KONFIGURASI FIREWALL WINDOWS SERVER
Windows Defender Firewall secara bawaan dapat memblokir koneksi masuk dari komputer lab lain. Buka port `3000` dengan langkah berikut:

1. Buka PowerShell sebagai Administrator.
2. Jalankan perintah pembuatan aturan masuk (*Inbound Rule*):
   ```powershell
   New-NetFirewallRule -DisplayName "CBT RAYZEN Server (Port 3000)" `
                       -Direction Inbound `
                       -LocalPort 3000 `
                       -Protocol TCP `
                       -Action Allow
   ```
3. Uji koneksi dari salah satu PC klien dengan mengetikkan:
   `http://<IP_SERVER_LAN>:3000` *(contoh: `http://192.0.2.100:3000`)*

---

## 5. PENGUJIAN KESIAPAN JARINGAN LAB (PRE-EXAM PING TEST)
Sebelum ujian dimulai, lakukan verifikasi koneksi dari meja pengawas ke 3 komputer klien acak:
```cmd
ping 192.0.2.11 -n 10
```
- **Latensi Ideal**: `< 1 ms` (kabel Gigabit).
- **Packet Loss**: `0%`.
- Jika latensi > 10 ms atau terjadi packet loss, periksa konektor RJ45 atau switch hub lab Anda.
