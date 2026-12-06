# Panduan Pengujian Beban & Kesiapan Produksi (Load Testing Guide)

**Produk:** CBT RAYZEN v1.0.0 *(Internal Engine v9.3.0)*  
**Merek:** ZENPRO for Education  
**Hak Cipta:** `© 2026 Maher Zen. All Rights Reserved.`

---

## 1. Aturan Wajib Keamanan Pengujian

1. **DILARANG MENJALANKAN LOAD TEST PADA DATABASE PRODUKSI** (`data/tka_smk_pro.db`).
2. Skrip resmi (`scripts/load_test_cbt_rayzen.ts`) selalu membuat database SQLite terisolasi di direktori temporer (`/tmp/cbt-rayzen-loadtest-*`) dan menutup serta membersihkan seluruh berkas temporer setelah selesai.
3. Jangan pernah mengklaim hasil kapasitas tertentu (misalnya 500 pengguna bersamaan) sebelum tingkatan tersebut benar-benar diuji pada perangkat keras server produksi target.

---

## 2. Tahapan Beban Bertingkat (*Staged Concurrent Tiers*)

Lakukan pengujian secara bertahap pada perangkat server target sesuai urutan berikut:

| Tahap | Concurrent Users | Tujuan Evaluasi |
| :---: | :---: | :--- |
| Tier 1 | **25** | Validasi fungsional alur serentak dasar (1 ruang lab kecil). |
| Tier 2 | **50** | Validasi 1–2 ruang lab serentak & perilaku SQLite WAL write queue. |
| Tier 3 | **100** | Uji *login/start burst* dan *autosave* serentak menengah. |
| Tier 4 | **200** | Identifikasi batas CPU/event-loop dan latensi p95 saat submit massal. |
| Tier 5 | **300** | Evaluasi stabilitas *write contention* (`SQLITE_BUSY` / `busy_timeout`). |
| Tier 6 | **500** | Pengujian beban puncak tinggi sebelum keputusan pembagian sesi ujian. |

---

## 3. Skenario Alur Ujian yang Disimulasikan

Setiap peserta virtual menjalankan seluruh siklus ujian nyata melalui endpoint HTTP asli aplikasi:

1. **Login Peserta** (`POST /api/auth/login`)
2. **Mulai Ujian** (`POST /api/cbt/start`) — termasuk pembuatan sesi, pengacakan, dan penetapan deadline server
3. **Ambil Soal Ujian** (`GET /api/cbt/session/:id`)
4. **Simpan Jawaban Awal** (`POST /api/cbt/session/:id/answer`)
5. **Autosave / Ubah Jawaban** (`POST /api/cbt/session/:id/answer` dengan versi berikutnya & idempotency key unik)
6. **Sinkronisasi Timer / Heartbeat** (`POST /api/cbt/session/:id/sync-timer`)
7. **Submit Ujian** (`POST /api/cbt/session/:id/submit`)
8. **Verifikasi Hasil & Konsistensi Skor** (memastikan `0` jawaban hilang dan skor hasil akurat 100% sesuai kunci jawaban di database)

---

## 4. Metrik yang Diukur

- **Throughput & Error Rate**: Jumlah permintaan berhasil vs gagal (`HTTP >= 400` atau timeout).
- **Latensi API**: Minimum, Rata-rata, **p50**, **p95**, dan **Maksimum** (ms) per fase (`login`, `start`, `saveAnswer`, `submit`).
- **Tekanan Memori & CPU**: `process.memoryUsage().rss`, `heapUsed`, dan durasi CPU user/system selama pengujian.
- **SQLite Write Contention**: Deteksi error `SQLITE_BUSY` / database locked dan integritas akhir (`PRAGMA integrity_check` + `PRAGMA foreign_key_check`).
- **Integritas Data Ujian**: Jumlah jawaban hilang (`answerLossCount`, target `0`) dan ketidakkonsistenan skor (`scoreMismatchCount`, target `0`).

---

## 5. Cara Menjalankan Skrip Load Testing Terisolasi

```bash
# Contoh menjalankan tahap 25 dan 50 peserta simultan (aman pada mesin pengembangan)
npx --yes tsx scripts/load_test_cbt_rayzen.ts --tiers=25,50

# Contoh menjalankan skala penuh pada server staging/produksi target sebelum hari ujian
npx --yes tsx scripts/load_test_cbt_rayzen.ts --tiers=25,50,100,200,300,500
```

### Interpretasi Hasil & Keputusan Operasional
- Jika pada suatu tier ditemukan `errorRate > 0%`, `answerLossCount > 0`, atau `p95 > 2000ms`, **turunkan target peserta per sesi** (misalnya bagi ke dalam Sesi 1 dan Sesi 2 menggunakan fitur *Atur Ruang / Sesi*) atau tingkatkan spesifikasi CPU/RAM/NVMe server sesuai [`docs/SERVER_REQUIREMENTS.md`](./SERVER_REQUIREMENTS.md).
- Catatan: Karena autentikasi `scrypt` bersifat *CPU/memory-hard* demi keamanan kata sandi, lonjakan login serentak ratusan akun pada detik yang persis sama secara alami membutuhkan CPU lebih tinggi; di lapangan, pembukaan ruangan secara bergelombang (jeda 1–2 menit antar ruang) secara drastis menurunkan lonjakan CPU saat login.
