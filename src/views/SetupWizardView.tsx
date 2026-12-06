import React, { useState } from 'react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import {
  ShieldCheck,
  School,
  UserCog,
  KeyRound,
  CheckCircle2,
  Loader2,
  Eye,
  EyeOff,
  Sparkles
} from 'lucide-react';
import { PRODUCT_IDENTITY } from '../../shared/productIdentity';

interface SetupWizardViewProps {
  appVersion: string;
  onCompleted: () => void;
}

export const SetupWizardView: React.FC<SetupWizardViewProps> = ({ appVersion, onCompleted }) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [form, setForm] = useState({
    school_name: '',
    npsn: '',
    address: '',
    headmaster: '',
    phone: '',
    email: '',
    education_level: 'SMK',
    institution_type: 'Swasta',
    curriculum: 'Kurikulum Merdeka SMK',
    application_name: PRODUCT_IDENTITY.productName as string,
    application_short_name: PRODUCT_IDENTITY.productShortName as string,
    academic_year: '2026/2027',
    semester: 'Ganjil' as 'Ganjil' | 'Genap',
    admin_full_name: 'Administrator Utama',
    admin_username: '',
    admin_password: '',
    confirm_password: ''
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.school_name.trim().length < 3) {
      toastError('Data Belum Lengkap', 'Nama resmi sekolah wajib diisi minimal 3 karakter.');
      return;
    }
    if (!/^[a-z0-9._-]{4,32}$/.test(form.admin_username.trim().toLowerCase())) {
      toastError(
        'Username Tidak Valid',
        'Username Administrator harus 4–32 karakter (huruf kecil, angka, titik, garis bawah, atau strip).'
      );
      return;
    }
    if (form.admin_password.length < 8) {
      toastError('Kata Sandi Terlalu Pendek', 'Kata sandi Administrator minimal 8 karakter dengan kombinasi huruf besar, huruf kecil, dan angka.');
      return;
    }
    if (form.admin_password !== form.confirm_password) {
      toastError('Konfirmasi Tidak Cocok', 'Kata sandi dan konfirmasi kata sandi tidak sama.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.initializeFirstRunSetup({
        school_name: form.school_name.trim(),
        npsn: form.npsn.trim() || undefined,
        address: form.address.trim() || undefined,
        headmaster: form.headmaster.trim() || undefined,
        phone: form.phone.trim() || undefined,
        email: form.email.trim() || undefined,
        education_level: form.education_level,
        institution_type: form.institution_type,
        curriculum: form.curriculum.trim() || undefined,
        application_name: form.application_name.trim() || undefined,
        application_short_name: form.application_short_name.trim() || undefined,
        academic_year: form.academic_year.trim() || '2026/2027',
        semester: form.semester,
        admin_username: form.admin_username.trim().toLowerCase(),
        admin_full_name: form.admin_full_name.trim(),
        admin_password: form.admin_password
      } as any);
      toastSuccess(
        'Instalasi Awal Selesai',
        `Sekolah "${res.schoolName}" siap digunakan. Silakan login sebagai "${res.adminUsername}".`
      );
      onCompleted();
    } catch (err: unknown) {
      toastError('Gagal Menyelesaikan Setup', err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-900 flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-3xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 px-6 sm:px-8 py-6 text-white">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
                <Sparkles className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-cyan-400">
                  {PRODUCT_IDENTITY.productReleaseLabel} &bull; {PRODUCT_IDENTITY.brandName} (Engine v{appVersion})
                </p>
                <h1 className="text-xl sm:text-2xl font-black text-white mt-0.5">
                  Konfigurasi Awal {PRODUCT_IDENTITY.productName}
                </h1>
              </div>
            </div>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
              <ShieldCheck className="w-4 h-4" />
              <span>Instalasi Bersih</span>
            </span>
          </div>
          <p className="text-xs text-slate-300 mt-3 leading-relaxed">
            Halaman ini hanya tampil satu kali pada instalasi baru tanpa akun Administrator. Setelah disimpan, wizard akan terkunci permanen demi keamanan server sekolah Anda.
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6 text-xs">
          {/* Step 1: School Identity */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-200">
              <School className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-bold text-slate-900">1. Identitas Sekolah &amp; Aplikasi</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Resmi Sekolah *</label>
                <input
                  type="text"
                  required
                  value={form.school_name}
                  onChange={(e) => setForm({ ...form, school_name: e.target.value })}
                  placeholder="Contoh: SMK Negeri 1 Nusantara"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">NPSN</label>
                <input
                  type="text"
                  value={form.npsn}
                  onChange={(e) => setForm({ ...form, npsn: e.target.value })}
                  placeholder="Contoh: 20501234"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Jenjang Satuan Pendidikan *</label>
                <select
                  value={form.education_level}
                  onChange={(e) => setForm({ ...form, education_level: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold focus:outline-none focus:border-blue-500"
                >
                  <option value="SD">SD (Sekolah Dasar)</option>
                  <option value="MI">MI (Madrasah Ibtidaiyah)</option>
                  <option value="SMP">SMP (Sekolah Menengah Pertama)</option>
                  <option value="MTs">MTs (Madrasah Tsanawiyah)</option>
                  <option value="SMA">SMA (Sekolah Menengah Atas)</option>
                  <option value="MA">MA (Madrasah Aliyah)</option>
                  <option value="SMK">SMK (Sekolah Menengah Kejuruan)</option>
                  <option value="LAINNYA">Satuan Pendidikan Lainnya</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Status &amp; Kurikulum</label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={form.institution_type}
                    onChange={(e) => setForm({ ...form, institution_type: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="Negeri">Negeri</option>
                    <option value="Swasta">Swasta</option>
                    <option value="Madrasah">Madrasah</option>
                    <option value="PKBM">PKBM / Lainnya</option>
                  </select>
                  <input
                    type="text"
                    value={form.curriculum}
                    onChange={(e) => setForm({ ...form, curriculum: e.target.value })}
                    placeholder="Kurikulum Merdeka"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Aplikasi</label>
                <input
                  type="text"
                  value={form.application_name}
                  onChange={(e) => setForm({ ...form, application_name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Singkat (Sidebar)</label>
                <input
                  type="text"
                  maxLength={30}
                  value={form.application_short_name}
                  onChange={(e) => setForm({ ...form, application_short_name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kepala Sekolah</label>
                <input
                  type="text"
                  value={form.headmaster}
                  onChange={(e) => setForm({ ...form, headmaster: e.target.value })}
                  placeholder="Nama lengkap beserta gelar"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tahun Pelajaran</label>
                  <input
                    type="text"
                    value={form.academic_year}
                    onChange={(e) => setForm({ ...form, academic_year: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Semester</label>
                  <select
                    value={form.semester}
                    onChange={(e) => setForm({ ...form, semester: e.target.value as 'Ganjil' | 'Genap' })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Alamat Sekolah</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Jl. Pendidikan No. 1, Kota..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Step 2: Super Admin Account */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-200">
              <UserCog className="w-4 h-4 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900">2. Akun Administrator Utama</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap Administrator *</label>
                <input
                  type="text"
                  required
                  value={form.admin_full_name}
                  onChange={(e) => setForm({ ...form, admin_full_name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Username Administrator *</label>
                <input
                  type="text"
                  required
                  value={form.admin_username}
                  onChange={(e) => setForm({ ...form, admin_username: e.target.value })}
                  placeholder="Contoh: admin.smkn1"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kata Sandi Kuat *</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={form.admin_password}
                    onChange={(e) => setForm({ ...form, admin_password: e.target.value })}
                    placeholder="Minimal 8 karakter (A-Z, a-z, 0-9)"
                    className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Konfirmasi Kata Sandi *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={form.confirm_password}
                  onChange={(e) => setForm({ ...form, confirm_password: e.target.value })}
                  placeholder="Ulangi kata sandi di atas"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500">
              Kata sandi disimpan menggunakan hashing kriptografi <span className="font-mono font-semibold">scrypt</span> dengan salt unik.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-lg shadow-blue-600/20 cursor-pointer disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{submitting ? 'Menyimpan Konfigurasi...' : 'Selesaikan Instalasi & Buka Login'}</span>
            </button>
          </div>
        </form>
        <div className="px-6 sm:px-8 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>{PRODUCT_IDENTITY.productReleaseLabel} &mdash; {PRODUCT_IDENTITY.brandName}</span>
          <span>{PRODUCT_IDENTITY.copyrightNotice}</span>
        </div>
      </div>
    </div>
  );
};
