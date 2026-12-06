import React, { useEffect, useState, useRef } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { useAppSettings, DEFAULT_APPLICATION_NAME, DEFAULT_APPLICATION_SHORT_NAME } from '../../context/AppSettingsContext';
import { SchoolSettings, SystemInfoResponse } from '../../types';
import { EDUCATION_LEVEL_OPTIONS, getEducationLevelMeta } from '../../utils/educationLevels';
import { PRODUCT_IDENTITY } from '../../../shared/productIdentity';
import { Save, School, Upload, Image, RotateCcw, Sparkles, Monitor, X, ShieldCheck, Database, Globe, GraduationCap } from 'lucide-react';

export const SchoolSettingsView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const { applySettings } = useAppSettings();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingAppName, setSavingAppName] = useState(false);
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfoResponse | null>(null);
  const [confirmResetLogoOpen, setConfirmResetLogoOpen] = useState(false);
  const [confirmResetFaviconOpen, setConfirmResetFaviconOpen] = useState(false);

  // Identitas Aplikasi draft state (independent Save & Cancel controls)
  const [appNameDraft, setAppNameDraft] = useState<string>(DEFAULT_APPLICATION_NAME);
  const [appShortNameDraft, setAppShortNameDraft] = useState<string>(DEFAULT_APPLICATION_SHORT_NAME);
  const [appNameError, setAppNameError] = useState<string | null>(null);

  // Logo upload & preview
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Favicon upload & preview (Phase 9.2)
  const [faviconPreview, setFaviconPreview] = useState<string>('/favicon.svg');
  const [faviconFile, setFaviconFile] = useState<File | null>(null);
  const [savingFavicon, setSavingFavicon] = useState(false);
  const faviconInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const [data, sysInfo] = await Promise.all([
          api.getSchoolSettings(),
          api.getSystemInfo().catch(() => null)
        ]);
        setSettings(data);
        setSystemInfo(sysInfo);
        setAppNameDraft(data.application_name || DEFAULT_APPLICATION_NAME);
        setAppShortNameDraft(data.application_short_name || DEFAULT_APPLICATION_SHORT_NAME);
        setLogoPreview(data.logo_url || '/logo-smk.png');
        const favBase = data.favicon_url || '/favicon.svg';
        const favStamp = data.favicon_updated_at ? `?v=${encodeURIComponent(data.favicon_updated_at)}` : '';
        setFaviconPreview(favBase.startsWith('data:') ? favBase : `${favBase}${favStamp}`);
      } catch (err: unknown) {
        toastError('Gagal Memuat Pengaturan', err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const handleSaveApplicationName = async (e: React.FormEvent) => {
    e.preventDefault();
    setAppNameError(null);

    const trimmedName = appNameDraft.trim().replace(/\s+/g, ' ');
    const trimmedShort = appShortNameDraft.trim().replace(/\s+/g, ' ');

    if (!trimmedName) {
      setAppNameError('Nama aplikasi tidak boleh kosong.');
      return;
    }
    if (trimmedName.length < 3) {
      setAppNameError('Nama aplikasi minimal terdiri dari 3 karakter.');
      return;
    }
    if (trimmedName.length > 80) {
      setAppNameError('Nama aplikasi maksimal terdiri dari 80 karakter.');
      return;
    }
    if (/[<>]/.test(trimmedName) || /javascript:/i.test(trimmedName)) {
      setAppNameError('Nama aplikasi tidak boleh mengandung tag HTML atau script.');
      return;
    }
    if (trimmedShort.length > 30) {
      setAppNameError('Nama singkat aplikasi maksimal 30 karakter.');
      return;
    }

    setSavingAppName(true);
    try {
      const updated = await api.updateApplicationName({
        application_name: trimmedName,
        application_short_name: trimmedShort
      });
      setSettings(updated);
      setAppNameDraft(updated.application_name || trimmedName);
      setAppShortNameDraft(updated.application_short_name || '');
      applySettings(updated);
      toastSuccess('Nama Aplikasi Diperbarui', `Identitas aplikasi kini menggunakan "${updated.application_name}"`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setAppNameError(msg);
      toastError('Gagal Menyimpan Nama Aplikasi', msg);
    } finally {
      setSavingAppName(false);
    }
  };

  const handleCancelApplicationName = () => {
    setAppNameError(null);
    setAppNameDraft(settings?.application_name || DEFAULT_APPLICATION_NAME);
    setAppShortNameDraft(settings?.application_short_name || DEFAULT_APPLICATION_SHORT_NAME);
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate type: PNG, JPG, JPEG
    const validTypes = ['image/png', 'image/jpeg', 'image/jpg'];
    if (!validTypes.includes(file.type)) {
      toastError('Format File Tidak Valid', 'Logo harus berformat PNG, JPG, atau JPEG.');
      return;
    }

    // Validate size: max 5 MB
    if (file.size > 5 * 1024 * 1024) {
      toastError('Ukuran Terlalu Besar', 'Ukuran file logo maksimal 5 MB.');
      return;
    }

    setLogoFile(file);
    const reader = new FileReader();
    reader.onload = (evt) => {
      setLogoPreview(evt.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveLogo = async () => {
    if (!logoPreview) return;
    setSaving(true);
    try {
      const updated = await api.uploadSchoolLogo(logoPreview);
      setSettings(updated);
      setLogoPreview(updated.logo_url || '/logo-smk.png');
      setLogoFile(null);
      applySettings(updated);
      toastSuccess('Logo Disimpan', 'Logo instansi berhasil diperbarui dan diterapkan ke seluruh sistem');
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Logo', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaultLogo = () => {
    setConfirmResetLogoOpen(true);
  };

  const executeResetDefaultLogo = async () => {
    setConfirmResetLogoOpen(false);
    setSaving(true);
    try {
      const updated = await api.resetSchoolLogo();
      setSettings(updated);
      setLogoPreview('/logo-smk.png');
      setLogoFile(null);
      applySettings(updated);
      toastSuccess('Logo Direset', 'Logo sekolah berhasil dikembalikan ke default');
    } catch (err: unknown) {
      toastError('Gagal Mereset Logo', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleFaviconFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validTypes = [
      'image/png',
      'image/x-icon',
      'image/vnd.microsoft.icon',
      'image/svg+xml'
    ];
    const ext = file.name.toLowerCase().split('.').pop() || '';
    if (!validTypes.includes(file.type) && !['png', 'ico', 'svg'].includes(ext)) {
      toastError('Format Favicon Tidak Valid', 'Favicon harus berformat PNG, ICO, atau SVG.');
      return;
    }

    if (file.size > 1024 * 1024) {
      toastError('Ukuran Terlalu Besar', 'Ukuran file favicon maksimal 1 MB.');
      return;
    }

    setFaviconFile(file);
    const reader = new FileReader();
    reader.onload = (evt) => {
      setFaviconPreview(String(evt.target?.result || '/favicon.svg'));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveFavicon = async () => {
    if (!faviconFile || !faviconPreview) return;
    setSavingFavicon(true);
    try {
      const updated = await api.uploadSchoolFavicon(faviconPreview);
      setSettings(updated);
      const favBase = updated.favicon_url || '/favicon.svg';
      const favStamp = updated.favicon_updated_at ? `?v=${encodeURIComponent(updated.favicon_updated_at)}` : '';
      setFaviconPreview(`${favBase}${favStamp}`);
      setFaviconFile(null);
      if (faviconInputRef.current) faviconInputRef.current.value = '';
      applySettings(updated);
      toastSuccess('Favicon Disimpan', 'Ikon tab browser berhasil diperbarui dan diterapkan langsung.');
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Favicon', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingFavicon(false);
    }
  };

  const executeResetDefaultFavicon = async () => {
    setConfirmResetFaviconOpen(false);
    setSavingFavicon(true);
    try {
      const updated = await api.resetSchoolFavicon();
      setSettings(updated);
      const favStamp = updated.favicon_updated_at ? `?v=${encodeURIComponent(updated.favicon_updated_at)}` : '';
      setFaviconPreview(`/favicon.svg${favStamp}`);
      setFaviconFile(null);
      if (faviconInputRef.current) faviconInputRef.current.value = '';
      applySettings(updated);
      toastSuccess('Favicon Direset', 'Favicon dikembalikan ke ikon default aplikasi.');
    } catch (err: unknown) {
      toastError('Gagal Mereset Favicon', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingFavicon(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const updated = await api.updateSchoolSettings({
        ...settings,
        logo_url: logoPreview || settings.logo_url
      });
      setSettings(updated);
      applySettings(updated);
      toastSuccess('Pengaturan Disimpan', 'Data identitas resmi sekolah berhasil diperbarui');
    } catch (err: unknown) {
      toastError('Gagal Menyimpan', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="space-y-6">
        <PageHeader title="Pengaturan Identitas Sekolah" subtitle="Memuat profil instansi..." />
        <LoadingSkeleton count={4} height="h-20" />
      </div>
    );
  }

  const previewAppName = appNameDraft.trim() || settings.application_name || DEFAULT_APPLICATION_NAME;
  const previewShortName =
    appShortNameDraft.trim() ||
    (previewAppName.length <= 24 ? previewAppName : settings.application_short_name || DEFAULT_APPLICATION_SHORT_NAME);
  const appNameChanged =
    appNameDraft.trim() !== (settings.application_name || DEFAULT_APPLICATION_NAME).trim() ||
    appShortNameDraft.trim() !== (settings.application_short_name || DEFAULT_APPLICATION_SHORT_NAME).trim();

  return (
    <div className="space-y-6 max-w-4xl">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleLogoFileChange}
        accept="image/png,image/jpeg,image/jpg"
        className="hidden"
      />
      <input
        type="file"
        ref={faviconInputRef}
        onChange={handleFaviconFileChange}
        accept=".png,.ico,.svg,image/png,image/x-icon,image/vnd.microsoft.icon,image/svg+xml"
        className="hidden"
      />

      <PageHeader
        title="Pengaturan Identitas & Logo Sekolah"
        subtitle={`Konfigurasi identitas aplikasi dan data resmi ${settings.school_name} pada kop kartu peserta, berita acara, dashboard, dan laporan nilai`}
        breadcrumb={['Pengaturan', 'Profil Sekolah']}
      />

      {/* Identitas Aplikasi (Phase 8.0 Customizable Application Name) */}
      <form
        onSubmit={handleSaveApplicationName}
        className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-5 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-600" />
            <span>Identitas Aplikasi (Edit Nama Aplikasi)</span>
          </h3>
          <span className="text-[11px] text-slate-500">
            Tidak mengubah NPSN, nama sekolah, logo, atau konten soal
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="application_name_input" className="font-semibold text-slate-700">
                Nama Aplikasi *
              </label>
              <span className="text-[11px] text-slate-400 font-mono">
                {appNameDraft.trim().length}/80
              </span>
            </div>
            <input
              id="application_name_input"
              type="text"
              required
              maxLength={80}
              value={appNameDraft}
              onChange={(e) => {
                setAppNameDraft(e.target.value);
                setAppNameError(null);
              }}
              placeholder="Contoh: CBT RAYZEN"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-bold text-slate-900 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Ditampilkan pada halaman login, header aplikasi, judul tab browser, dashboard, kartu ujian, dan kop laporan cetak.
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="application_short_name_input" className="font-semibold text-slate-700">
                Nama Singkat Aplikasi (Opsional — Sidebar/Layar Sempit)
              </label>
              <span className="text-[11px] text-slate-400 font-mono">
                {appShortNameDraft.trim().length}/30
              </span>
            </div>
            <input
              id="application_short_name_input"
              type="text"
              maxLength={30}
              value={appShortNameDraft}
              onChange={(e) => {
                setAppShortNameDraft(e.target.value);
                setAppNameError(null);
              }}
              placeholder="Contoh: CBT RAYZEN (kosongkan untuk otomatis)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-semibold text-slate-800 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Digunakan pada header sidebar agar tetap rapi pada layar sempit tanpa memotong nama secara acak.
            </p>
          </div>
        </div>

        {appNameError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-medium">
            {appNameError}
          </div>
        )}

        {/* Live Preview Tampilan Nama Aplikasi */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
            <Monitor className="w-3.5 h-3.5 text-cyan-600" />
            <span>Preview Tampilan Nama Aplikasi</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Sidebar & Login Dark Preview */}
            <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 p-1 flex items-center justify-center shrink-0">
                <img
                  src={logoPreview || '/logo-smk.png'}
                  alt="Preview Logo"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Sidebar &amp; Login</p>
                <p className="text-sm font-extrabold text-white truncate" title={previewAppName}>
                  {previewShortName}
                </p>
                <p className="text-[11px] text-cyan-400 truncate">{previewAppName}</p>
              </div>
            </div>

            {/* Header & Document Title Preview */}
            <div className="rounded-xl bg-white border border-slate-200 p-3.5 flex flex-col justify-center">
              <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Header &amp; Judul Tab Browser</p>
              <p className="text-sm font-black text-slate-900 truncate mt-0.5">{settings.school_name}</p>
              <p className="text-[11px] font-bold text-cyan-700 uppercase tracking-wide truncate">{previewAppName}</p>
              <p className="text-[10px] text-slate-500 mt-1 truncate font-mono">
                Tab: {previewAppName} - {settings.school_name}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleCancelApplicationName}
            disabled={savingAppName || !appNameChanged}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-all"
          >
            <X className="w-3.5 h-3.5" />
            <span>Batal</span>
          </button>
          <button
            type="submit"
            disabled={savingAppName || !appNameDraft.trim()}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-bold shadow-sm cursor-pointer disabled:opacity-50 transition-all"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingAppName ? 'Menyimpan...' : 'Simpan Nama Aplikasi'}</span>
          </button>
        </div>
      </form>

      {/* Logo Management Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Image className="w-4 h-4 text-blue-600" />
            <span>Logo Resmi Sekolah (Kop Dokumen &amp; Cetak)</span>
          </h3>
          <span className="text-[11px] text-slate-500">Format: PNG, JPG, JPEG (Maks. 5 MB)</span>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-6">
          <div className="relative w-28 h-28 rounded-2xl border-2 border-dashed border-slate-300 p-2 bg-slate-50 flex items-center justify-center shrink-0 overflow-hidden shadow-inner">
            {logoPreview ? (
              <img
                src={logoPreview}
                alt="Logo Sekolah"
                className="max-h-full max-w-full object-contain"
                onError={() => setLogoPreview('/logo-smk.png')}
              />
            ) : (
              <span className="text-[11px] text-slate-400 font-semibold text-center">Belum Ada Logo</span>
            )}
          </div>

          <div className="space-y-2 flex-1 text-center sm:text-left">
            <h4 className="font-bold text-slate-800 text-sm">Logo Identitas Asesmen</h4>
            <p className="text-slate-500 text-[11px] leading-relaxed">
              Logo ini otomatis ditampilkan pada header dashboard, panel login, kop Kartu Peserta Ujian, Berita Acara pelaksanaan ujian, dan dokumen cetak resmi.
            </p>

            <div className="flex items-center gap-2 pt-1 flex-wrap justify-center sm:justify-start">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 font-bold transition-all cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Pilih Berkas Logo...</span>
              </button>

              {logoFile && (
                <button
                  type="button"
                  onClick={handleSaveLogo}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 font-bold shadow-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Logo Ini</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleResetDefaultLogo}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold border border-slate-200 transition-all cursor-pointer"
                title="Kembalikan ke Logo Default Sekolah"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span>Reset ke Default</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Favicon Browser Tab Card (Phase 9.2) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Globe className="w-4 h-4 text-indigo-600" />
            <span>Favicon Browser Tab (Ikon Situs)</span>
          </h3>
          <span className="text-[11px] text-slate-500">Format: PNG, ICO, atau SVG aman (Maks. 1 MB)</span>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-6">
          <div className="space-y-2 shrink-0 flex flex-col items-center">
            <div className="w-20 h-20 rounded-2xl border-2 border-dashed border-indigo-200 bg-slate-50 flex items-center justify-center p-3 shadow-inner">
              <img
                src={faviconPreview}
                alt="Preview Favicon"
                className="w-12 h-12 object-contain"
                onError={() => setFaviconPreview('/favicon.svg')}
              />
            </div>
            {/* Live Browser Tab Mockup */}
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-t-lg bg-slate-100 border border-slate-300 text-[11px] text-slate-700 font-semibold max-w-[200px]">
              <img
                src={faviconPreview}
                alt="Tab Icon"
                className="w-4 h-4 object-contain shrink-0"
                onError={() => setFaviconPreview('/favicon.svg')}
              />
              <span className="truncate">{previewShortName}</span>
            </div>
          </div>

          <div className="space-y-2 flex-1 text-center sm:text-left">
            <h4 className="font-bold text-slate-800 text-sm">Ikon Tab &amp; Bookmark Browser</h4>
            <p className="text-slate-500 text-[11px] leading-relaxed">
              Favicon ditampilkan pada tab browser, bookmark, dan pintasan layar utama di seluruh halaman (Login, Admin, Guru, Pengawas, dan Siswa). Perubahan langsung memperbarui tag <code className="font-mono text-slate-700">&lt;link rel=&quot;icon&quot;&gt;</code> dengan cache-busting otomatis.
            </p>
            <div className="text-[11px] text-slate-500 font-mono bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 inline-block">
              Aktif: {settings.favicon_url || '/favicon.svg'}
            </div>

            <div className="flex items-center gap-2 pt-1 flex-wrap justify-center sm:justify-start">
              <button
                type="button"
                onClick={() => faviconInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 font-bold transition-all cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Pilih Berkas Favicon...</span>
              </button>

              {faviconFile && (
                <button
                  type="button"
                  onClick={handleSaveFavicon}
                  disabled={savingFavicon}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 font-bold shadow-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingFavicon ? 'Menyimpan...' : 'Simpan Favicon Ini'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setConfirmResetFaviconOpen(true)}
                disabled={savingFavicon}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold border border-slate-200 transition-all cursor-pointer"
                title="Kembalikan ke Favicon Default Aplikasi"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span>Reset Favicon</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Identity Form */}
      <form onSubmit={handleSave} className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-6 text-xs">
        <div className="border-b border-slate-200 pb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <School className="w-4 h-4 text-blue-600" />
            <span>Identitas Resmi Lembaga Pendidikan</span>
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Resmi Sekolah *</label>
            <input
              type="text"
              required
              value={settings.school_name}
              onChange={(e) => setSettings({ ...settings, school_name: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-bold focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">NPSN Sekolah *</label>
            <input
              type="text"
              required
              value={settings.npsn}
              onChange={(e) => setSettings({ ...settings, npsn: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Multi-Level Education Foundation (Phase 9.2) */}
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h4 className="font-bold text-indigo-950 flex items-center gap-1.5">
              <GraduationCap className="w-4 h-4 text-indigo-600" />
              <span>Jenjang Satuan Pendidikan &amp; Kurikulum (Multi-Jenjang)</span>
            </h4>
            <span className="text-[11px] text-indigo-700 font-semibold">
              Tingkat Kelas: {getEducationLevelMeta(settings.education_level, settings.custom_levels_json).gradeLevels.join(', ')}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jenjang Pendidikan *</label>
              <select
                value={settings.education_level || 'SMK'}
                onChange={(e) => {
                  const nextLevel = e.target.value as SchoolSettings['education_level'];
                  const meta = getEducationLevelMeta(nextLevel);
                  setSettings({
                    ...settings,
                    education_level: nextLevel,
                    curriculum: settings.curriculum || meta.defaultCurriculum
                  });
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 focus:outline-none focus:border-indigo-500"
              >
                {EDUCATION_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status Lembaga</label>
              <select
                value={settings.institution_type || 'SWASTA'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    institution_type: e.target.value as 'NEGERI' | 'SWASTA'
                  })
                }
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold text-slate-800 focus:outline-none focus:border-indigo-500"
              >
                <option value="SWASTA">Swasta / Yayasan</option>
                <option value="NEGERI">Negeri</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kurikulum Aktif</label>
              <input
                type="text"
                value={settings.curriculum || ''}
                onChange={(e) => setSettings({ ...settings, curriculum: e.target.value })}
                placeholder={getEducationLevelMeta(settings.education_level).defaultCurriculum}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Pengaturan jenjang secara adaptif menyesuaikan pilihan tingkat kelas dan label {getEducationLevelMeta(settings.education_level).departmentLabel}. Mengubah jenjang tidak akan menghapus data jurusan atau kelas yang sudah tersimpan.
          </p>
        </div>

        <div>
          <label className="block font-semibold text-slate-700 mb-1">Alamat Lengkap Sekolah</label>
          <input
            type="text"
            value={settings.address}
            onChange={(e) => setSettings({ ...settings, address: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Kepala Sekolah</label>
            <input
              type="text"
              value={settings.headmaster}
              onChange={(e) => setSettings({ ...settings, headmaster: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Zona Waktu Sistem CBT</label>
            <select
              value={settings.timezone}
              onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-semibold"
            >
              <option value="Asia/Jakarta">WIB (Asia/Jakarta) &bull; UTC+7</option>
              <option value="Asia/Makassar">WITA (Asia/Makassar) &bull; UTC+8</option>
              <option value="Asia/Jayapura">WIT (Asia/Jayapura) &bull; UTC+9</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Tahun Pelajaran Aktif</label>
            <input
              type="text"
              value={settings.academic_year}
              onChange={(e) => setSettings({ ...settings, academic_year: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Semester Aktif</label>
            <select
              value={settings.semester}
              onChange={(e) => setSettings({ ...settings, semester: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="Ganjil">Semester Ganjil</option>
              <option value="Genap">Semester Genap</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nomor Telepon Sekolah</label>
            <input
              type="text"
              value={settings.phone}
              onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email Resmi Sekolah</label>
            <input
              type="email"
              value={settings.email}
              onChange={(e) => setSettings({ ...settings, email: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-md shadow-blue-600/20 cursor-pointer disabled:opacity-50 transition-all"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan Perubahan...' : 'Simpan Pengaturan Sekolah'}</span>
          </button>
        </div>
      </form>

      {/* Product Version & Production Readiness Card */}
      {systemInfo && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Informasi Produk &amp; Kesiapan Server Produksi</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {systemInfo.productReleaseLabel || PRODUCT_IDENTITY.productReleaseLabel} &bull; {systemInfo.brandName || PRODUCT_IDENTITY.brandName} &bull; {systemInfo.copyrightNotice || PRODUCT_IDENTITY.copyrightNotice}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-cyan-300 font-mono text-[11px] font-bold">
              {systemInfo.productReleaseLabel || PRODUCT_IDENTITY.productReleaseLabel} (Engine v{systemInfo.appVersion})
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">Skema Database</span>
              <span className="text-sm font-black text-slate-900 font-mono mt-0.5 block">
                v{systemInfo.schemaVersion} / v{systemInfo.expectedSchemaVersion}
              </span>
              <span className={`text-[10px] font-bold ${systemInfo.schemaCompatible ? 'text-emerald-600' : 'text-rose-600'}`}>
                {systemInfo.schemaCompatible ? 'Kompatibel' : 'Perlu Migrasi'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">Integritas SQLite</span>
              <span className="text-sm font-black text-emerald-700 font-mono mt-0.5 block uppercase">
                {systemInfo.dbIntegrity}
              </span>
              <span className="text-[10px] text-slate-500 font-mono">
                Mode: {systemInfo.journalMode} &bull; {(systemInfo.dbSizeBytes / (1024 * 1024)).toFixed(2)} MB
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">Cadangan Database</span>
              <span className="text-sm font-black text-slate-900 font-mono mt-0.5 block tabular-nums">
                {systemInfo.backupCount} Berkas
              </span>
              <span className="text-[10px] text-slate-500 truncate block">
                {systemInfo.lastBackup ? `Terakhir: ${new Date(systemInfo.lastBackup.created_at).toLocaleDateString('id-ID')}` : 'Belum ada backup'}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] font-semibold text-slate-500 uppercase block">Runtime &amp; Integrasi</span>
              <span className="text-sm font-black text-slate-900 font-mono mt-0.5 block">
                Node {systemInfo.nodeVersion}
              </span>
              <span className="text-[10px] text-slate-500 flex items-center gap-1">
                <Database className="w-3 h-3 text-blue-600" />
                <span>Dapodik: {systemInfo.dapodikConfigured ? 'Terkonfigurasi' : 'Opsional'}</span>
              </span>
            </div>
          </div>
        </div>
      )}

      <Modal
        isOpen={confirmResetLogoOpen}
        onClose={() => setConfirmResetLogoOpen(false)}
        title="Reset Logo Sekolah ke Default"
        maxWidth="sm"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
            <p className="font-bold">Konfirmasi Reset Logo</p>
            <p className="mt-1 leading-relaxed">
              Kembalikan logo sekolah ke logo default instalasi? Logo kustom yang saat ini terpasang akan diganti.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setConfirmResetLogoOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={executeResetDefaultLogo}
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              Ya, Reset Logo
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={confirmResetFaviconOpen}
        onClose={() => setConfirmResetFaviconOpen(false)}
        title="Reset Favicon ke Default"
        maxWidth="sm"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
            <p className="font-bold">Konfirmasi Reset Favicon</p>
            <p className="mt-1 leading-relaxed">
              Kembalikan favicon tab browser ke ikon default aplikasi?
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setConfirmResetFaviconOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={executeResetDefaultFavicon}
              disabled={savingFavicon}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              Ya, Reset Favicon
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
