# REUSABLE UI COMPONENTS CATALOG
## CBT RAYZEN v1.0.0 — by ZENPRO for Education
`© 2026 Maher Zen. All Rights Reserved.`

Dokumen ini merinci pustaka komponen antarmuka mandiri (*atomic reusable components*) yang dibangun pada direktori `/src/components/common/` untuk mendukung konsistensi arsitektur UI/UX platform asesmen.

---

## 1. COMPONENT MANIFEST

| Komponen | Lokasi File | Peran & Deskripsi Fungsional |
| :--- | :--- | :--- |
| `PageHeader` | `src/components/common/PageHeader.tsx` | Breadcrumb terstruktur, judul halaman H1, deskripsi operasional, dan slot tombol aksi (CTA). |
| `StatCard` | `src/components/common/StatCard.tsx` | Kartu metrik ringkas statistik operasional dengan varian aksen (blue, green, amber, red, purple, cyan). |
| `Badge` | `src/components/common/Badge.tsx` | Penanda status berwarna (info, success, warning, danger, neutral, purple). |
| `Modal` | `src/components/common/Modal.tsx` | Dialog pop-up modular dengan header, tombol tutup silang/esc, backdrop blur, dan animasi kemunculan. |
| `LoadingSkeleton` | `src/components/common/LoadingSkeleton.tsx` | Skeleton loading state adaptif dengan animasi pulse halus untuk tabel, kartu, atau teks saat proses fetch. |
| `EmptyState` | `src/components/common/EmptyState.tsx` | Tampilan informatif ketika data kosong atau belum ada entri, dilengkapi tombol aksi pembuatan data baru. |
| `Navbar` | `src/components/layout/Navbar.tsx` | Bar navigasi atas memuat nama sekolah, jam live Asia/Jakarta, status LAN Synchronized, dan profil pengguna. |
| `Sidebar` | `src/components/layout/Sidebar.tsx` | Menu navigasi vertikal berbasis peran (RBAC) dengan filter menu cerdas dan drawer responsif pada mobile. |
| `DigitalNetworkCanvas` | `src/components/common/DigitalNetworkCanvas.tsx` | Animasi kanvas partikel HTML5 koneksi node jaringan digital untuk halaman login. |

---

## 2. SPESIFIKASI API & PROPS

### A. PageHeader
```typescript
interface PageHeaderProps {
  title: string;
  subtitle?: string;
  breadcrumbs?: Array<{ label: string; href?: string }>;
  actions?: React.ReactNode;
}
```

### B. StatCard
```typescript
interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  variant?: 'blue' | 'green' | 'amber' | 'red' | 'purple' | 'cyan';
  trend?: {
    value: string;
    isPositive: boolean;
  };
}
```

### C. Badge
```typescript
interface BadgeProps {
  children: React.ReactNode;
  variant?: 'info' | 'success' | 'warning' | 'danger' | 'neutral' | 'purple';
  size?: 'sm' | 'md';
  className?: string;
}
```

### D. Modal
```typescript
interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
}
```

---

## 3. ACCESS CONTROL NAVIGATION (RBAC MATRIX)

Sidebar secara otomatis memfilter menu navigasi sesuai peran akun pengguna yang tersimpan dalam `AuthContext`:

| ID Menu | Administrator | Operator TKA | Guru | Pengawas | Peserta (Siswa) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `dashboard` | Ya | Ya | Ya | Ya | Ya |
| `students` | Ya | Ya | - | - | - |
| `classes` | Ya | Ya | - | - | - |
| `subjects` | Ya | Ya | Ya | - | - |
| `question-banks` | Ya | Ya | Ya | - | - |
| `exam-schedules` | Ya | Ya | Ya | - | - |
| `proctor-monitor` | Ya | Ya | - | Ya | - |
| `results` | Ya | Ya | Ya | - | - |
| `item-analysis` | Ya | Ya | Ya | - | - |
| `exam-portal` | - | - | - | - | Ya |
| `users` | Ya | - | - | - | - |
| `backup-restore` | Ya | - | - | - | - |
| `audit-logs` | Ya | - | - | - | - |
| `school-settings` | Ya | - | - | - | - |
