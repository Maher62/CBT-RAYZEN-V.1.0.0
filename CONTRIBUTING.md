# Panduan Kontribusi — CBT RAYZEN

**Product:** CBT RAYZEN v1.0.0 *(Internal Engine v9.3.0)*  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen (`© 2026 Maher Zen. All Rights Reserved.`)  
**License:** ZENPRO Education License — Version 1.1 (2026)

---

## 1. Status Lisensi Repositori (Harap Dibaca Terlebih Dahulu)

CBT RAYZEN dipublikasikan di GitHub agar sekolah, madrasah, teknisi IT pendidikan, dan komunitas pendidikan dapat mengunduh, memverifikasi integritas kode sumber, melaporkan bug, serta menggunakannya secara transparan.

Namun, perlu dipahami bahwa **CBT RAYZEN bukan proyek Open Source berlisensi OSI** (bukan MIT, Apache 2.0, GPL, maupun BSD). Seluruh kode sumber asli dilindungi oleh **ZENPRO Education License — Version 1.1 (2026)**:

- **Diizinkan:** Pemasangan, pengoperasian, backup internal, dan modifikasi internal oleh lembaga pendidikan untuk kebutuhan pendidikan sendiri dengan tetap mempertahankan hak cipta serta identitas **CBT RAYZEN — ZENPRO for Education**.
- **Dilarang tanpa izin tertulis:** Penjualan ulang, penyewaan, *white-labeling*, penghapusan hak cipta/identitas resmi, atau redistribusi publik/komersial tidak sah.
- Baca teks lengkap pada [`LICENSE`](./LICENSE), [`COPYRIGHT`](./COPYRIGHT), dan [`docs/ZENPRO_EDUCATION_LICENSE.md`](./docs/ZENPRO_EDUCATION_LICENSE.md).

---

## 2. Bentuk Kontribusi yang Diterima

Kami sangat menghargai kontribusi dari sekolah, guru, operator, dan pengembang pendidikan berupa:

1. **Laporan Bug & Regresi:** Sertakan langkah reproduksi, versi Node.js, peran akun terkait, serta log error (pastikan **tidak** melampirkan data pribadi siswa, token, atau kredensial!).
2. **Saran Peningkatan Fitur Pendidikan:** Masukan untuk stabilitas LAN, aksebilitas, tipe soal, laporan cetak, atau E-Learning.
3. **Pull Request Perbaikan Bug / Dokumentasi:** Sebelum mengirimkan perubahan besar, diskusikan terlebih dahulu melalui *Issue* atau hubungi kontak resmi **ZENPRO for Education** (WhatsApp `0895327630045`).

Dengan mengirimkan *Pull Request* atau saran kode ke repositori resmi ini, kontributor menyatakan bahwa kode tersebut merupakan karya orisinal atau berasal dari pustaka dengan lisensi yang kompatibel, bebas dari data pribadi/rahasia sekolah, serta diizinkan untuk digabungkan ke dalam distribusi resmi **CBT RAYZEN** di bawah pemeliharaan pemegang hak cipta.

---

## 3. Standar Pengembangan & Pengujian Lokal

### Prasyarat
- **Node.js v22.5+ LTS**
- **npm** *(repositori ini menggunakan `package-lock.json` — jangan menambahkan `bun.lock`, `yarn.lock`, atau `pnpm-lock.yaml`)*

### Instalasi Lingkungan Pengembangan
```bash
npm install
cp .env.example .env
# Untuk pengujian fitur lokal dengan data uji sintetis (HANYA non-produksi):
# Atur SEED_DEMO_DATA="true" di .env lokal Anda (jangan pernah commit .env!)
```

### Wajib Jalankan Pemeriksaan Sebelum Mengirim PR
```bash
npm run lint    # Pastikan 0 error TypeScript
npm run build   # Pastikan build produksi Vite sukses
npm test        # Pastikan seluruh test suite terisolasi lulus 100%
```

---

## 4. Aturan Mutlak Keamanan & Privasi Kontribusi

1. **DILARANG menyentuh database produksi dalam test:** Seluruh test suite wajib menggunakan helper terisolasi (`server/tests/helpers/testDbHarness.ts`) dan dijalankan via `npm test` (`CBT_DB_MODE=test`). Lihat [`docs/TEST_DATABASE_SAFETY.md`](./docs/TEST_DATABASE_SAFETY.md).
2. **DILARANG meng-commit file sensitif atau data sekolah nyata:** Jangan pernah memasukkan `.env`, `data/*.db*`, `data/backups/`, `data/elearning_files/`, `uploads/`, kunci enkripsi, token Dapodik, IP LAN internal sekolah, nama/NISN/NIK peserta didik nyata, atau foto/dokumen sekolah.
3. **DILARANG memasukkan sandi hardcoded atau akun backdoor:** Semua contoh uji atau data sintetis harus memakai domain RFC 2606 (`example.test`) dan sandi acak atau variabel lingkungan uji terisolasi.
4. **DILARANG menghapus atau mengubah identitas resmi:** Jangan menghapus pemberitahuan hak cipta `© 2026 Maher Zen. All Rights Reserved.`, berkas `LICENSE`/`COPYRIGHT`, ataupun konfigurasi identitas permanen **ZENPRO for Education** (`0895327630045`).

---

## 5. Kontak Resmi

- **WhatsApp Resmi ZENPRO for Education:** `0895327630045` ([`https://wa.me/62895327630045`](https://wa.me/62895327630045))
