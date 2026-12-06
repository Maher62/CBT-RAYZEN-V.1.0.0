# ZENPRO Education License — Version 1.1 (2026)
## Dokumentasi Lisensi Resmi (Bahasa Indonesia & English)

- **Produk (*Product*):** CBT RAYZEN (`CBT RAYZEN v1.0.0`, *Internal Engine* `v9.3.0`)
- **Merek (*Brand*):** ZENPRO for Education
- **Pencipta & Pemegang Hak Cipta (*Creator & Copyright Holder*):** Maher Zen
- **Pemberitahuan Hak Cipta (*Copyright Notice*):** `© 2026 Maher Zen. All Rights Reserved.`
- **Versi Lisensi (*License Version*):** **Version 1.1 (2026)** *(berlaku untuk rilis yang menyertainya; tidak mengubah secara retroaktif ketentuan rilis terdahulu tanpa dasar yang sah)*
- **Teks Lisensi Kanonis (*Canonical License Text*):** [`/LICENSE`](../LICENSE)
- **Pernyataan Hak Cipta (*Copyright Statement*):** [`/COPYRIGHT`](../COPYRIGHT)
- **Inventaris Lisensi Pihak Ketiga (*Third-Party Licenses*):** [`/docs/THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md)

> **Catatan Hirarki Dokumen:** Dokumen ini adalah ringkasan penjelasan dalam Bahasa Indonesia dan Bahasa Inggris. Apabila terdapat perbedaan penafsiran, teks kanonis pada [`/LICENSE`](../LICENSE) yang berlaku. Dokumen ini **belum ditinjau atau disahkan oleh konsultan hukum** dan bukan merupakan nasihat hukum resmi.

---

# BAGIAN I — BAHASA INDONESIA

## 1. Sifat Lisensi (Custom Proprietary Educational License)

**ZENPRO Education License Version 1.1 (2026)** adalah **lisensi pendidikan proprietary khusus (*Custom Proprietary Educational License*)**.

- **BUKAN** lisensi Open Source yang disetujui *Open Source Initiative* (OSI).
- **BUKAN** MIT, Apache 2.0, GPL, maupun BSD.
- Repositori GitHub dapat bersifat publik agar *source code* dapat dilihat untuk transparansi, audit keamanan, pembelajaran, dan pemasangan mandiri (*self-hosted*). Namun, akses publik **tidak** memindahkan kepemilikan hak cipta dan **tidak** memberikan hak distribusi bebas atau penjualan komersial.
- Lisensi proprietary ini **hanya berlaku pada komponen asli yang dimiliki atau dikendalikan oleh Maher Zen** dan tidak mengubah hak maupun lisensi paket pihak ketiga ([`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md)).

## 2. Hak Penggunaan Pendidikan & Cakupan Instalasi

Sekolah, madrasah, dan institusi pendidikan diperbolehkan:
- Mengunduh CBT RAYZEN dari distribusi resmi dan memasangnya pada server atau jaringan lokal (LAN / *self-hosted*) sendiri.
- Menggunakannya untuk ujian, asesmen, e-learning, penilaian, dan administrasi pendidikan internal.
- Mengatur profil sekolah (nama sekolah, NPSN, alamat, logo, favicon, dan integrasi Dapodik).
- Memeriksa *source code* untuk audit keamanan dan *troubleshooting*.

### Cakupan Multi-Lingkungan & Yayasan
- **Satu institusi pendidikan** boleh memiliki beberapa instalasi internal untuk: *production server*, *backup server*, *disaster recovery*, *staging server*, *testing environment*, dan *internal development environment*.
- **Satu yayasan atau organisasi pendidikan yang sama** boleh menggunakan CBT RAYZEN pada beberapa sekolah yang secara sah berada di bawah pengelolaan atau operasinya untuk kegiatan pendidikan internal.
- **Dilarang** mengoperasikan aplikasi sebagai layanan **SaaS komersial berbayar** bagi sekolah atau organisasi pihak ketiga di luar lingkup tersebut tanpa perjanjian komersial terpisah.

## 3. Hak Modifikasi Internal

Sekolah diperbolehkan memeriksa, memodifikasi, memperbaiki *bug*, dan menyesuaikan *source code* CBT RAYZEN untuk kebutuhan internal institusinya **tanpa harus meminta izin tertulis untuk setiap perubahan**, misalnya:
- Menyesuaikan format laporan dan cetakan;
- Menyesuaikan kop sekolah dan tampilan alur kerja;
- Memperbaiki *bug* lokal atau menambahkan penyesuaian internal.

**Syarat wajib modifikasi internal:**
1. Identitas pencipta dan hak cipta asli (`Maher Zen`, `ZENPRO for Education`, `© 2026 Maher Zen. All Rights Reserved.`) wajib dipertahankan.
2. Hasil modifikasi tidak boleh dipasarkan sebagai produk milik sekolah/pihak lain.
3. Hasil modifikasi tidak boleh dijual.
4. Hasil modifikasi tidak boleh didistribusikan kepada pihak luar tanpa izin tertulis Maher Zen.
5. ZENPRO for Education tidak berkewajiban memberikan dukungan teknis atas versi yang telah dimodifikasi secara internal.

## 4. Teknisi IT, Penyedia Jasa & Salinan Backup

- Sekolah boleh menunjuk **teknisi internal, konsultan, atau penyedia layanan IT** untuk instalasi, konfigurasi, pemeliharaan, *backup/restore*, *troubleshooting*, perbaikan *bug*, dan penyesuaian internal atas nama institusi. Teknisi hanya bertindak mewakili institusi dan **tidak** memperoleh hak kepemilikan, penjualan, atau distribusi aplikasi.
- **Biaya jasa teknisi IT yang wajar** untuk instalasi dan pemeliharaan tidak otomatis dianggap sebagai penjualan ulang perangkat lunak selama tidak melanggar ketentuan lisensi lainnya.
- Pembuatan **salinan internal yang wajar** untuk *backup*, migrasi, *staging*, pengembangan internal, dan pemulihan bencana diizinkan, tetapi tidak untuk distribusi publik atau komersial tanpa izin.

## 5. Larangan Komersial Tanpa Izin Tertulis

Tanpa izin tertulis dari Maher Zen, dilarang keras melakukan:
- Penjualan ulang (*reselling*), *sublicensing*, penyewaan (*renting/leasing*);
- *White-label* atau *rebranding* sebagai produk sendiri;
- Penjualan *source code* atau *installer* tidak resmi;
- Penyediaan layanan SaaS komersial berbayar kepada pihak ketiga;
- Pengklaiman kepemilikan atas CBT RAYZEN atau identitas ZENPRO for Education.

## 6. Pemisahan Data Sekolah & Pelindungan Data Pribadi

- Hak cipta kode sumber aplikasi berada pada masing-masing pemegang hak cipta (Maher Zen untuk kode asli CBT RAYZEN; pembuat masing-masing untuk dependensi pihak ketiga).
- **Data sekolah dan peserta didik** (data siswa, guru/GTK, bank soal buatan sekolah, jawaban ujian, nilai, kehadiran, dokumen, serta profil/Dapodik) tetap berada dalam kendali dan tanggung jawab institusi terkait sesuai hukum yang berlaku. ZENPRO tidak otomatis memiliki data sekolah.
- Penghentian lisensi tidak otomatis menghapus atau memindahkan kepemilikan data sekolah; sekolah tetap memperoleh kesempatan wajar untuk mengekspor dan mengambil data miliknya.
- Pengelolaan data pribadi wajib memperhatikan **UU Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP)** dan peraturan Indonesia yang relevan. Peran masing-masing pihak ditentukan berdasarkan aktivitas pemrosesan data yang sebenarnya — tidak ada klaim bahwa seluruh kewajiban hukum otomatis berpindah sepenuhnya kepada satu pihak.

## 7. Garansi, Tanggung Jawab, Penghentian & Hukum yang Berlaku

- **Garansi & Pembatasan Tanggung Jawab:** Berlaku *"to the maximum extent permitted by applicable law"* (sejauh maksimum yang diizinkan hukum yang berlaku); ketentuan tidak menghapus tanggung jawab hukum yang menurut hukum wajib tidak dapat dikecualikan.
- **Penghentian (*Termination*):** Dimulai dengan pemberitahuan pelanggaran material dan kesempatan perbaikan **30 hari kalender** jika pelanggaran dapat diperbaiki. Untuk pelanggaran serius/komersial disengaja, penghentian dapat dilakukan sesuai ketentuan hukum. Sekolah tetap diberi kesempatan wajar untuk mengekspor data dan *backup*. Hak atas komponen pihak ketiga tetap mengikuti lisensi masing-masing.
- **Hukum yang Berlaku:** Ditafsirkan berdasarkan **hukum Republik Indonesia** dengan memperhatikan ketentuan hukum wajib yang berlaku, mengutamakan penyelesaian secara **musyawarah**, kemudian mediasi atau mekanisme hukum yang sah.

## 8. Donasi Sukarela & Kontak Resmi ZENPRO

- Donasi bersifat **100% sukarela** dan bukan syarat penggunaan pendidikan.
- **Kontak Resmi ZENPRO for Education:** WhatsApp **0895327630045** ([`https://wa.me/62895327630045`](https://wa.me/62895327630045)).

---

# PART II — ENGLISH SUMMARY

## 1. Nature of License
**ZENPRO Education License Version 1.1 (2026)** is a **Custom Proprietary Educational License**. It is **NOT** an OSI-approved open-source license and is **NOT** MIT, Apache 2.0, GPL, or BSD. Public repository visibility enables transparency, security auditing, educational inspection, and self-hosting, without transferring copyright ownership or granting free commercial resale or redistribution rights. Proprietary terms apply only to original components owned or controlled by **Maher Zen**; third-party dependencies remain governed by their respective licenses (see [`THIRD_PARTY_LICENSES.md`](./THIRD_PARTY_LICENSES.md)).

## 2. Permitted Educational Use, Internal Modification & Foundation Scope
- **Educational Use:** Schools and educational institutions may download official distributions, self-host CBT RAYZEN for internal exams, e-learning, grading, and school administration, configure school profiles (name, NPSN, logo, favicon, Dapodik), and inspect source code for security auditing and troubleshooting.
- **Internal Modifications:** Institutions may modify, fix bugs in, and customize the source code internally (e.g., report formats, school headers, UI/workflows) without seeking written permission per change, provided original creator/copyright attribution is retained, modified builds are not marketed as the school's own product, are not sold, and are not externally redistributed without written permission from Maher Zen. ZENPRO has no obligation to support internally modified builds.
- **Installation Scope:** One institution may run production, backup, disaster recovery, staging, testing, and internal development installations. A single educational foundation/organization may deploy across multiple schools legitimately under its operation for internal educational use, excluding third-party commercial SaaS.
- **IT Technicians & Backups:** Institutions may hire internal staff, consultants, or IT service providers to install, configure, maintain, back up, troubleshoot, or customize internally on the institution's behalf (reasonable service fees for genuine IT services are not automatically software resale), and may keep reasonable internal backups.

## 3. Commercial Restrictions, School Data & Legal Terms
- **Commercial Prohibitions:** Reselling, sublicensing, renting/leasing, white-labeling, rebranding as one's own product, selling source code or unofficial installers, offering paid third-party SaaS, or claiming ownership of CBT RAYZEN / ZENPRO for Education are prohibited without Maher Zen's written permission.
- **School & Student Data:** Institutional data remains under the deploying institution's control and responsibility; ZENPRO does not automatically own school/student data, and termination does not forfeit institutional data (reasonable export opportunity is preserved). Data processing must observe Indonesia's Law No. 27 of 2022 on Personal Data Protection (UU PDP) based on each party's actual processing role.
- **Warranty, Liability, Termination & Governing Law:** Warranty disclaimers and liability limitations apply *to the maximum extent permitted by applicable law*. Material breaches carry written notice and a 30-day cure period where curable (with distinct handling for serious breaches), preserving school data export and third-party license rights. Interpreted under the laws of the Republic of Indonesia, prioritizing amicable settlement (*musyawarah*), followed by mediation or lawful resolution.
- **Legal Review Notice:** This Version 1.1 policy has **not** been formally reviewed or certified by legal counsel.
- **Official Contact:** ZENPRO for Education — WhatsApp `0895327630045` (`https://wa.me/62895327630045`).
