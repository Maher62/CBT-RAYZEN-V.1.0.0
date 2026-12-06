# Panduan Integritas Rilis & Keaslian Distribusi (Release Integrity Guide)

**Produk:** CBT RAYZEN (`v1.0.0`)  
**Merek:** ZENPRO for Education  
**Pemegang Hak Cipta:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)

---

## 1. Prinsip Realistis Perlindungan Integritas

Pada perangkat lunak berbasis kode sumber JavaScript/TypeScript yang dipublikasikan secara terbuka, tidak ada skrip atau proteksi klien yang secara absolut mustahil dimodifikasi oleh pihak berniat buruk. Oleh karena itu, CBT RAYZEN menerapkan pendekatan perlindungan berlapis yang **jujur, transparan, dan berstandar industri**:

1. **Sumber Kebenaran Identitas Terpusat**: Seluruh identitas produk (`shared/productIdentity.ts`), lisensi (`/LICENSE`), dan hak cipta (`/COPYRIGHT`) terpusat dan terverifikasi dalam pengujian otomatis.
2. **Verifikasi Checksum SHA-256**: Setiap rilis resmi dilengkapi daftar hash SHA-256 (`SHA256SUMS.txt`) untuk mendeteksi perubahan tidak sah pada berkas inti, lisensi, dan kode sumber rilis.
3. **Penandatanganan Rilis (*Signed Releases*)**: Pemegang hak cipta menandatangani tag rilis Git dan arsip rilis menggunakan GPG key atau Sigstore/Cosign resmi.
4. **Tata Kelola Repositori GitHub**: Proteksi cabang `main`, *signed tags*, serta pemisahan kanal rilis resmi GitHub Releases.
5. **Perlindungan Hukum**: Lisensi resmi (`ZENPRO EDUCATION LICENSE`) dan pemberitahuan hak cipta `© 2026 Maher Zen. All Rights Reserved.` sebagai dasar perlindungan hak kekayaan intelektual.

---

## 2. Menghasilkan Manifest Checksum SHA-256 Rilis

Proyek menyediakan skrip resmi untuk menghitung checksum deterministik seluruh berkas inti rilis:

```bash
npx --yes tsx scripts/generate_release_checksums.ts
```

Skrip ini menghasilkan berkas `SHA256SUMS.txt` berisi daftar hash SHA-256 terurut (alfabetis) dari:
- Berkas identitas & lisensi: `LICENSE`, `COPYRIGHT`, `package.json`, `index.html`, `public/manifest.json`, `public/favicon.svg`, `shared/productIdentity.ts`
- Kode inti backend & frontend: `server.ts`, `server/**/*.ts` (non-test), `src/**/*.{ts,tsx,css}`
- Dokumentasi resmi: `README.md`, `CHANGELOG.md`, `docs/*.md`

---

## 3. Memverifikasi Keaslian Distribusi (Untuk Administrator Sekolah)

Sebelum memasang arsip rilis CBT RAYZEN di server produksi sekolah:

### Linux / macOS
```bash
sha256sum -c SHA256SUMS.txt
```

### Windows (PowerShell)
```powershell
Get-Content SHA256SUMS.txt | ForEach-Object {
  $parts = $_ -split '  '
  $expected = $parts[0]
  $file = $parts[1]
  $actual = (Get-FileHash -Algorithm SHA256 $file).Hash.ToLower()
  if ($actual -ne $expected) { Write-Error "MISMATCH: $file" }
}
```

### Verifikasi Tanda Tangan Rilis GPG (Direkomendasikan Saat Publikasi Rilis)
```bash
# 1. Buat tag rilis bertanda tangan (oleh Pemegang Hak Cipta)
git tag -s v1.0.0 -m "CBT RAYZEN v1.0.0 — ZENPRO for Education"

# 2. Tandatangani SHA256SUMS.txt
gpg --armor --detach-sign SHA256SUMS.txt

# 3. Verifikasi oleh pengguna / sekolah
gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
```

---

## 4. Rekomendasi Kebijakan Repositori GitHub Publik

Saat memublikasikan repositori CBT RAYZEN ke GitHub publik, aktifkan kebijakan berikut pada pengaturan repositori:

1. **Branch Protection pada `main`**:
   - Wajib *Pull Request* dengan tinjauan pemilik repositori.
   - Larang *force push* dan penghapusan cabang `main`.
   - Aktifkan *Require signed commits* (opsional namun sangat disarankan).
2. **Tag Protection (`v*`)**:
   - Hanya pemilik repositori (Maher Zen) yang dapat membuat atau memublikasikan tag rilis `v*`.
3. **GitHub Releases**:
   - Lampirkan `SHA256SUMS.txt`, tanda tangan `.asc`, dan catatan rilis dari `CHANGELOG.md` pada setiap rilis resmi.
4. **Higiene Repositori**:
   - Pastikan `.gitignore` selalu memblokir `.env`, `data/*.db*`, `data/backups/`, `data/.dapodik_master.key`, dan kunci privat lainnya.
