import React, { useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useToast } from '../../context/ToastContext';
import { ShieldCheck, KeyRound, Eye, EyeOff, LogOut, CheckCircle2, AlertCircle } from 'lucide-react';

export const ForcePasswordChangeScreen: React.FC = () => {
  const { user, logout, refreshUser } = useAuth();
  const { applicationName, schoolName } = useAppSettings();
  const { success: toastSuccess, error: toastError } = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hasMinLen = newPassword.length >= 8;
  const hasLetter = /[A-Za-z]/.test(newPassword);
  const hasDigit = /\d/.test(newPassword);
  const matchesConfirm = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit = hasMinLen && hasLetter && hasDigit && matchesConfirm && currentPassword.length > 0 && !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (newPassword !== confirmPassword) {
      setErrorMessage('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }

    setSubmitting(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      toastSuccess('Kata Sandi Diperbarui', `Kata sandi baru berhasil disimpan. Selamat datang di ${applicationName}.`);
      await refreshUser();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg);
      toastError('Gagal Memperbarui Kata Sandi', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200/80 overflow-hidden">
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 p-6 text-white">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight">Wajib Ganti Kata Sandi Awal</h1>
              <p className="text-xs text-slate-300 mt-0.5">
                {applicationName} &bull; {schoolName}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200/80 text-blue-950 space-y-1">
            <p className="font-bold">
              Halo, {user?.fullName} (<span className="font-mono">{user?.username}</span>)
            </p>
            <p className="text-blue-800/90 leading-relaxed">
              Akun Anda menggunakan kata sandi awal atau baru saja di-reset. Demi melindungi ujian dan data akademik Anda, silakan buat kata sandi pribadi sebelum melanjutkan ke dashboard.
            </p>
          </div>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="font-medium">{errorMessage}</span>
            </div>
          )}

          <div>
            <label htmlFor="current-password" className="block font-bold text-slate-700 mb-1">
              Kata Sandi Awal / Saat Ini *
            </label>
            <div className="relative">
              <input
                id="current-password"
                type={showCurrent ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Masukkan kata sandi awal Anda"
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                aria-label={showCurrent ? 'Sembunyikan kata sandi saat ini' : 'Tampilkan kata sandi saat ini'}
              >
                {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="new-password" className="block font-bold text-slate-700 mb-1">
              Kata Sandi Baru *
            </label>
            <div className="relative">
              <input
                id="new-password"
                type={showNew ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 8 karakter (huruf & angka)"
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                aria-label={showNew ? 'Sembunyikan kata sandi baru' : 'Tampilkan kata sandi baru'}
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="confirm-password" className="block font-bold text-slate-700 mb-1">
              Ulangi Kata Sandi Baru *
            </label>
            <input
              id="confirm-password"
              type={showNew ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Ketik ulang kata sandi baru"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Live strength checklist */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-[11px]">
            <p className="font-bold text-slate-700">Syarat Kata Sandi Baru:</p>
            <div className={`flex items-center gap-1.5 ${hasMinLen ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
              <CheckCircle2 className={`w-3.5 h-3.5 ${hasMinLen ? 'text-emerald-600' : 'text-slate-300'}`} />
              <span>Minimal 8 karakter</span>
            </div>
            <div className={`flex items-center gap-1.5 ${hasLetter && hasDigit ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
              <CheckCircle2 className={`w-3.5 h-3.5 ${hasLetter && hasDigit ? 'text-emerald-600' : 'text-slate-300'}`} />
              <span>Kombinasi huruf dan angka</span>
            </div>
            <div className={`flex items-center gap-1.5 ${matchesConfirm ? 'text-emerald-700 font-semibold' : 'text-slate-500'}`}>
              <CheckCircle2 className={`w-3.5 h-3.5 ${matchesConfirm ? 'text-emerald-600' : 'text-slate-300'}`} />
              <span>Konfirmasi kata sandi cocok</span>
            </div>
          </div>

          <div className="pt-2 flex flex-col gap-2">
            <button
              type="submit"
              disabled={!canSubmit}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <KeyRound className="w-4 h-4" />
              <span>{submitting ? 'Menyimpan Kata Sandi...' : 'Simpan Kata Sandi & Masuk'}</span>
            </button>

            <button
              type="button"
              onClick={() => logout()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar &amp; Ganti Akun</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
