# Rancangan Arsitektur Lisensi Komersial (Per-Sekolah)
## CBT RAYZEN v1.0.0 — Architectural Blueprint (*by ZENPRO for Education*)

Dokumen ini merupakan rancangan arsitektur opsional (*blueprint*) lisensi per sekolah (berbasis NPSN & *machine fingerprint*) untuk pengembangan lanjutan **CBT RAYZEN** — baik di laboratorium LAN offline penuh maupun server yang terhubung internet — tanpa memutus operasional ujian saat jaringan internet mati. *(Catatan: Lisensi resmi aktif produk saat ini adalah **ZENPRO Education License Version 1.1 (2026)** sebagaimana tercantum pada [`LICENSE`](./LICENSE)).*

> **Status Implementasi v9.1.0:** Dokumen ini adalah rancangan arsitektur (*design blueprint*). Versi v9.1.0 tidak menambahkan halaman lisensi palsu atau penguncian artifisial. Implementasi kode aktivasi penuh dijadwalkan pada fase distribusi komersial berikutnya.

---

## 1. Prinsip Desain Lisensi untuk Lingkungan Sekolah (LAN / Offline-First)

1. **Zero Exam Disruption**: Ujian yang sedang berjalan **tidak pernah** dihentikan di tengah sesi hanya karena server kehilangan koneksi internet atau masa langganan baru saja berakhir.
2. **Offline-First Cryptographic Verification**: Validasi lisensi menggunakan tanda tangan asimetris **Ed25519** (`node:crypto`). Kunci publik (*public key*) tertanam di server aplikasi; kunci privat (*private key*) hanya disimpan di server penerbit vendor.
3. **Grace Period 14 Hari**: Jika masa berlaku dukungan/lisensi habis, administrator mendapat peringatan halus selama masa tenggang 14 hari; setelah itu fitur pembuatan jadwal baru dapat dibatasi namun data historis, ekspor nilai, dan backup tetap dapat diakses penuh (tidak ada penyanderaan data sekolah).

---

## 2. Struktur File Lisensi Offline (`license.cbtkey`)

Vendor menerbitkan payload JSON yang ditandatangani secara kriptografis menggunakan Ed25519:

```json
{
  "payload": {
    "licenseId": "LIC-SMK-2026-0042",
    "edition": "PRO_SCHOOL",
    "npsn": "69990338",
    "schoolName": "SATUAN PENDIDIKAN CONTOH",
    "maxConcurrentStudents": 500,
    "modules": ["CBT_CORE", "DAPODIK_SYNC", "QUESTION_EXPORT", "REPORT_RECAP"],
    "machineBindingHash": "sha256(optional-host-fingerprint)",
    "issuedAt": "2026-07-01T00:00:00Z",
    "expiresAt": "2027-07-01T23:59:59Z"
  },
  "signature": "<base64-ed25519-signature>"
}
```

### Keamanan Verifikasi
- Canonical JSON serialization (`JSON.stringify` dengan urutan kunci terurut) diverifikasi dengan `crypto.verify(null, Buffer.from(canonicalPayload), VENDOR_PUBLIC_KEY, Buffer.from(signature, 'base64'))`.
- Perubahan satu karakter pada `npsn`, `expiresAt`, atau `maxConcurrentStudents` otomatis menggagalkan verifikasi tanda tangan.
- Untuk mencegah manipulasi mundur jam sistem (*clock rollback*), server menyimpan `last_seen_monotonic_utc` di tabel `license_state` (diperbarui berkala setiap hari).

---

## 3. Rancangan Skema Database Aditif (Migrasi Masa Depan v11)

```sql
CREATE TABLE IF NOT EXISTS license_activations (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  license_id TEXT NOT NULL,
  edition TEXT NOT NULL,
  npsn TEXT NOT NULL,
  school_name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  signature_b64 TEXT NOT NULL,
  activated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  last_verified_utc DATETIME DEFAULT CURRENT_TIMESTAMP,
  last_online_check_at DATETIME,
  status TEXT NOT NULL DEFAULT 'ACTIVE'
);
```

---

## 4. Alur Aktivasi (Mode Offline & Online)

### A. Mode Offline (Lab LAN Tanpa Internet)
1. Admin sekolah menyalin **Request Code** (berisi NPSN + fingerprint server non-PII) dari menu Pengaturan.
2. Vendor menghasilkan file `license.cbtkey` bertanda tangan Ed25519.
3. Admin mengunggah `license.cbtkey` di aplikasi; server memverifikasi tanda tangan lokal secara instan tanpa koneksi internet.

### B. Mode Online (Opsional)
1. Admin memasukkan *Activation Key* satu kali.
2. Server aplikasi menghubungi endpoint penerbit vendor (`POST /v1/activate`) untuk mengunduh blob bertanda tangan `license.cbtkey` dan menyimpannya di SQLite lokal.
3. Pembaruan otomatis (*refresh*) bersifat opsional dan latar belakang — kegagalan koneksi internet tidak pernah memengaruhi jalannya ujian.

---

## 5. Model Edisi Komersial yang Disarankan

| Edisi | Target Sekolah | Cakupan Fitur |
| :--- | :--- | :--- |
| **Community / Trial** | Uji coba / evaluasi | Seluruh modul inti CBT dengan batas kuota peserta uji coba |
| **Standard SMK** | Sekolah 1–4 lab komputer | Peserta tak terbatas, 5 tipe soal, impor/ekspor aman, pusat cetak |
| **Pro SMK + Dapodik** | Sekolah penuh / multi-jurusan | Semua fitur Standard + Integrasi Dapodik + dukungan pembaruan tahunan |
| **Enterprise / Yayasan** | Multi-cabang / dinas | Lisensi multi-NPSN, dukungan teknis prioritas, paket installer terkelola |
