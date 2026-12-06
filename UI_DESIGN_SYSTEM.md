# DESIGN SYSTEM & DESIGN SPECIFICATIONS
## CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

---

## 1. DESIGN PHILOSOPHY & PALETTE

Sistem Asesmen Berbasis Komputer **CBT RAYZEN** dirancang dengan standar **Enterprise Education Technology** (mendukung 3 mode tema **LIGHT**, **DIM**, dan **DARK** per akun). Tampilan mengedepankan keterbacaan tinggi (*high legibility*), konsistensi tipografi, hierarki visual yang jelas, serta performa rendering instan untuk mendukung operasional simultan di laboratorium LAN sekolah maupun akses Cloudflare Tunnel Zero Trust.

### A. Palet Warna Utama (Strict Tokens)

| Token Nama | Kode Hex | Peran / Penggunaan |
| :--- | :--- | :--- |
| **Navy Dark** | `#0F172A` | Background utama sidebar, login hero canvas, card kontras tinggi |
| **Deep Slate** | `#1E293B` | Elemen navigasi sekunder, border panel login, surface gelap |
| **Royal Blue** | `#1D4ED8` | Aksen primer, tombol aksi utama (*Primary CTA*), active sidebar indicator |
| **Accent Cyan** | `#06B6D4` | Glow particle koneksi digital, timer highlight, status aktif jaringan |
| **Emerald Green** | `#10B981` | Tombol submit ujian, status terkirim, tingkat kesukaran mudah, skor aman |
| **Amber Gold** | `#F59E0B` | Status ragu-ragu, peringatan proktor, tingkat kesukaran sedang |
| **Rose Red** | `#EF4444` | Hapus data, status terkunci, peringatan batas waktu, tingkat sukar |
| **Slate Gray** | `#64748B` | Label sekunder, ikon netral, placeholder, status belum dikerjakan |
| **Neutral White** | `#FFFFFF` | Background card, surface modal, kontras teks pada warna gelap |
| **Canvas Background** | `#F8FAFC` | Latar belakang seluruh halaman aplikasi (anti-fatigue soft tint) |

---

## 2. TYPOGRAPHIC HIERARCHY

Menggunakan font sistem sans-serif modern (`Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`) untuk memastikan nol latensi font loading di jaringan LAN offline:

- **Display / App Title**: `text-2xl font-black tracking-tight` (Header Login & Brand)
- **H1 (Page Header Title)**: `text-2xl font-extrabold text-slate-900 tracking-tight`
- **H2 (Section Header / Card Title)**: `text-lg font-bold text-slate-900`
- **H3 (Metric Values / Modal Title)**: `text-2xl font-black text-slate-900`
- **Body Regular (Konteks Soal / Stimulus)**: `text-sm sm:text-base leading-relaxed text-slate-800`
- **Caption / Meta Information**: `text-xs font-medium text-slate-500`
- **Button Labels**: `text-sm font-semibold tracking-wide`

---

## 3. ELEMEN VISUAL KHAS

### A. Canvas Jaringan Digital (Digital Network Animation)
- Terletak pada halaman login untuk merefleksikan arsitektur koneksi jaringan sekolah.
- 55 node partikel bergerak dengan kecepatan acak terkontrol.
- Garis koneksi dinamis menghubungkan node dengan jarak interaksi < 140px.
- Pulse cahaya cyan (`#06B6D4`) yang berdenyut lembut pada 40fps.

### B. Glassmorphism Login Panel
- Card login menggunakan latar semi-transparan (`bg-slate-900/80 backdrop-blur-xl border border-slate-700/60 shadow-2xl`).
- Mencegah kebocoran visual dengan kontras teks putih yang dioptimalkan WCAG AAA.

### C. Live Clock & Server Synchronization Badge
- Header aplikasi menampilkan jam waktu nyata zona `Asia/Jakarta (WIB)`.
- Indikator `LAN Synchronized` berwarna hijau emerald berdenyut menunjukkan konektivitas aktif ke server backend.

---

## 4. FORM AND INTERACTION TOKENS

- **Inputs**: Radius `rounded-xl`, border `border-slate-300 focus:border-blue-600 focus:ring-4 focus:ring-blue-100`, transisi halus `transition-all duration-200`.
- **Buttons Primary**: `bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-sm hover:shadow active:scale-[0.98]`.
- **Badges**: Pill radius `rounded-full px-2.5 py-0.5 text-xs font-semibold`.
- **Status Palet Soal**:
  - Hijau emerald: Sudah dijawab
  - Kuning amber: Ragu-ragu (Doubtful flag)
  - Slate netral: Belum dijawab
  - Biru royal border: Soal yang sedang aktif dibuka
