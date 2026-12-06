import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAppSettings } from '../context/AppSettingsContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { DigitalNetworkCanvas } from '../components/network/DigitalNetworkCanvas';
import { ThemeSwitcher } from '../components/common/ThemeSwitcher';
import { PRODUCT_IDENTITY } from '../../shared/productIdentity';
import { ShieldCheck, User, Lock, Eye, EyeOff, ArrowRight, Loader2, Server, GraduationCap, Wifi } from 'lucide-react';

export const LoginView: React.FC = () => {
  const { login } = useAuth();
  const { applicationName, schoolName, logoUrl } = useAppSettings();
  const { theme } = useTheme();
  const { error: toastError, success: toastSuccess } = useToast();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isLight = theme === 'light';
  const isDim = theme === 'dim';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!username.trim()) {
      setErrorMessage('Username wajib diisi');
      return;
    }
    if (!password) {
      setErrorMessage('Kata sandi wajib diisi');
      return;
    }

    setLoading(true);
    try {
      const user = await login(username.trim(), password);
      toastSuccess(`Selamat datang, ${user.fullName}`, `Berhasil masuk sebagai ${user.roleDisplayName}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal melakukan autentikasi';
      setErrorMessage(msg);
      toastError('Login Gagal', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`relative min-h-screen w-full flex items-center justify-center overflow-hidden px-4 py-10 selection:bg-cyan-500 selection:text-white transition-colors duration-200 ${
        isLight
          ? 'bg-gradient-to-br from-slate-100 via-blue-50/60 to-slate-100 text-slate-900'
          : isDim
            ? 'bg-[#22272e] text-slate-100'
            : 'bg-slate-950 text-white'
      }`}
    >
      {/* Dynamic Digital Network Canvas (subtle on light, vivid on dim/dark) */}
      <div className={isLight ? 'opacity-20 pointer-events-none' : isDim ? 'opacity-45 pointer-events-none' : 'opacity-100 pointer-events-none'}>
        <DigitalNetworkCanvas />
      </div>

      {/* Top-Right Theme Switcher */}
      <div className="absolute top-4 right-4 z-20">
        <ThemeSwitcher tone={isLight ? 'auto' : 'dark-surface'} />
      </div>

      {/* Radial Glow Accents */}
      <div className="absolute w-[500px] h-[500px] rounded-full bg-cyan-600/10 blur-[120px] pointer-events-none -top-20 -left-20" />
      <div className="absolute w-[600px] h-[600px] rounded-full bg-blue-600/10 blur-[140px] pointer-events-none -bottom-24 -right-24" />

      <div className="relative z-10 w-full max-w-md">
        {/* Brand Header */}
        <div className="text-center mb-7">
          <div
            className={`inline-flex items-center justify-center w-18 h-18 rounded-2xl shadow-xl mb-4 p-2 ${
              isLight
                ? 'bg-white border border-slate-200 shadow-blue-900/10'
                : isDim
                  ? 'bg-[#2d333b] border border-[#444c56] shadow-black/25'
                  : 'bg-slate-900 border border-slate-800 shadow-cyan-500/20 ring-1 ring-white/15'
            }`}
          >
            {logoUrl ? (
              <img
                src={logoUrl}
                alt="Logo Sekolah"
                className="w-full h-full object-contain"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = '/logo-smk.png';
                }}
              />
            ) : (
              <GraduationCap className="w-8 h-8 text-cyan-500 drop-shadow" />
            )}
          </div>
          <p className={`text-[11px] font-extrabold uppercase tracking-[0.18em] ${isLight ? 'text-blue-700' : 'text-cyan-400'}`}>
            {PRODUCT_IDENTITY.brandName}
          </p>
          <h1
            className={`text-2xl sm:text-3xl font-extrabold tracking-tight break-words mt-1 ${
              isLight ? 'text-slate-900' : 'text-white'
            }`}
          >
            {applicationName}
          </h1>
          <p className={`text-sm font-semibold mt-1 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
            {schoolName}
          </p>
          <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
            {PRODUCT_IDENTITY.productCategory}
          </p>
          <div className="flex items-center justify-center gap-2 mt-3 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-xs font-semibold border ${
                isLight
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              LAN &amp; Cloudflare Ready
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-semibold border ${
                isLight
                  ? 'bg-white text-slate-700 border-slate-200'
                  : 'bg-slate-800/80 text-slate-200 border-slate-700/80'
              }`}
            >
              <Server className="w-3 h-3 text-cyan-500" /> {PRODUCT_IDENTITY.productReleaseLabel}
            </span>
          </div>
        </div>

        {/* Login Card */}
        <div
          className={`rounded-2xl shadow-2xl p-6 sm:p-8 border transition-colors ${
            isLight
              ? 'bg-white border-slate-200/90 shadow-slate-900/10'
              : isDim
                ? 'bg-[#2d333b]/95 border-[#444c56] shadow-black/30'
                : 'bg-slate-900/90 backdrop-blur-xl border-slate-800 ring-1 ring-white/10'
          }`}
        >
          <div className="mb-6">
            <h2 className={`text-lg font-bold flex items-center gap-2 ${isLight ? 'text-slate-900' : 'text-white'}`}>
              <ShieldCheck className="w-5 h-5 text-cyan-500" /> Masuk ke Portal Asesmen
            </h2>
            <p className={`text-xs mt-1 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              Gunakan akun resmi sekolah (Administrator, Operator, Guru, Pengawas, atau Peserta).
            </p>
          </div>

          {errorMessage && (
            <div
              className={`mb-5 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                isLight
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              }`}
            >
              <div className="w-1.5 h-1.5 rounded-full bg-rose-500 mt-1.5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                className={`block text-xs font-semibold mb-1.5 ${isLight ? 'text-slate-700' : 'text-slate-200'}`}
                htmlFor="username"
              >
                Username / NISN
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username atau NIS..."
                  className={`rz-login-input w-full pl-10 pr-4 py-2.5 rounded-xl text-sm border focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition-all ${
                    isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
                      : isDim
                        ? 'bg-[#22272e] border-[#444c56] text-slate-100 placeholder-slate-400'
                        : 'bg-slate-950/70 border-slate-700 text-white placeholder-slate-500'
                  }`}
                  disabled={loading}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  className={`block text-xs font-semibold ${isLight ? 'text-slate-700' : 'text-slate-200'}`}
                  htmlFor="password"
                >
                  Kata Sandi
                </label>
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className={`rz-login-input w-full pl-10 pr-11 py-2.5 rounded-xl text-sm border focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition-all ${
                    isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder-slate-400'
                      : isDim
                        ? 'bg-[#22272e] border-[#444c56] text-slate-100 placeholder-slate-400'
                        : 'bg-slate-950/70 border-slate-700 text-white placeholder-slate-500'
                  }`}
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className={`absolute inset-y-0 right-0 pr-3.5 flex items-center focus:outline-none transition-colors cursor-pointer ${
                    isLight ? 'text-slate-500 hover:text-slate-800' : 'text-slate-400 hover:text-slate-200'
                  }`}
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 via-blue-500 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-semibold text-sm shadow-lg shadow-blue-500/20 focus:outline-none focus:ring-2 focus:ring-cyan-400/40 active:scale-[0.99] transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memverifikasi kredensial...</span>
                </>
              ) : (
                <>
                  <span>Masuk ke Sistem</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>

        {/* Official Product & Copyright Footer */}
        <div className={`text-center mt-6 text-xs space-y-1 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
          <p className="flex items-center justify-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-cyan-500" />
            <span>{PRODUCT_IDENTITY.productReleaseLabel} &mdash; {PRODUCT_IDENTITY.brandName}</span>
          </p>
          <p className="font-medium">{PRODUCT_IDENTITY.copyrightNotice}</p>
        </div>
      </div>
    </div>
  );
};
