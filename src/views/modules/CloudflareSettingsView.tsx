import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { useToast } from '../../context/ToastContext';
import { CloudflareSettingsResponse } from '../../types';
import {
  Cloud,
  Save,
  Copy,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  Server,
  Trash2,
  Terminal,
  Globe
} from 'lucide-react';

export const CloudflareSettingsView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [data, setData] = useState<CloudflareSettingsResponse | null>(null);
  const [publicUrl, setPublicUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [lastTestDetail, setLastTestDetail] = useState<string | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const res = (await api.getCloudflareSettings()) as CloudflareSettingsResponse;
      setData(res);
      setPublicUrl(res.public_url || '');
      setNotes(res.notes || '');
    } catch (err: unknown) {
      toastError('Gagal Memuat Konfigurasi', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const validateClientUrl = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null; // empty allowed to clear
    if (!trimmed.toLowerCase().startsWith('https://')) {
      return 'Alamat publik Cloudflare Tunnel wajib menggunakan HTTPS (contoh: https://cbt.sekolahanda.sch.id).';
    }
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        /^\d+\.\d+\.\d+\.\d+$/.test(host)
      ) {
        return 'Gunakan domain publik yang valid, bukan localhost atau alamat IP mentah.';
      }
      if (!host.includes('.')) {
        return 'Nama domain publik tidak valid.';
      }
    } catch {
      return 'Format URL tidak valid.';
    }
    return null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateClientUrl(publicUrl);
    if (err) {
      setUrlError(err);
      return;
    }
    setUrlError(null);
    setSaving(true);
    try {
      const updated = (await api.updateCloudflareSettings({
        public_url: publicUrl.trim() || null,
        notes: notes.trim() || null
      })) as CloudflareSettingsResponse;
      setData(updated);
      setPublicUrl(updated.public_url || '');
      setNotes(updated.notes || '');
      toastSuccess(
        'Konfigurasi Tersimpan',
        updated.public_url
          ? `Domain publik ${updated.public_url} berhasil disimpan.`
          : 'Konfigurasi domain publik Cloudflare dikosongkan.'
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setUrlError(msg);
      toastError('Gagal Menyimpan', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    setUrlError(null);
    try {
      const updated = (await api.updateCloudflareSettings({
        public_url: null,
        notes: notes.trim() || null
      })) as CloudflareSettingsResponse;
      setData(updated);
      setPublicUrl('');
      setLastTestDetail(null);
      toastSuccess('Alamat Dikosongkan', 'Konfigurasi domain Cloudflare Tunnel telah dihapus.');
    } catch (e: unknown) {
      toastError('Gagal Menghapus', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toastSuccess('Tersalin', `${label} berhasil disalin ke clipboard.`);
    } catch {
      toastError('Gagal Menyalin', 'Browser tidak mengizinkan penyalinan otomatis.');
    }
  };

  const handleTestConnection = async () => {
    const target = publicUrl.trim() || data?.public_url || '';
    const err = validateClientUrl(target);
    if (!target || err) {
      setUrlError(err || 'Masukkan alamat HTTPS publik terlebih dahulu sebelum menguji koneksi.');
      return;
    }
    setUrlError(null);
    setTesting(true);
    setLastTestDetail(null);
    try {
      const res = await api.testCloudflareConnection(target);
      if (res.settings) {
        setData(res.settings);
      } else {
        await loadData();
      }
      setLastTestDetail(res.message || null);
      if (res.reachable) {
        toastSuccess('Pemeriksaan Koneksi Berhasil', res.message || 'Endpoint publik dapat dijangkau.');
      } else {
        toastError('Pemeriksaan Koneksi Gagal', res.message || 'Endpoint publik belum dapat dijangkau.');
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setLastTestDetail(msg);
      toastError('Gagal Menguji Koneksi', msg);
    } finally {
      setTesting(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Pengaturan Cloudflare Tunnel" subtitle="Memuat konfigurasi akses publik..." />
        <LoadingSkeleton count={3} height="h-28" />
      </div>
    );
  }

  const activePublicUrl = data.public_url || '';
  const statusStyles: Record<CloudflareSettingsResponse['status'], { bg: string; icon: React.ReactNode }> = {
    UNCONFIGURED: {
      bg: 'bg-slate-100 text-slate-700 border-slate-200',
      icon: <AlertTriangle className="w-4 h-4 text-slate-500" />
    },
    SAVED: {
      bg: 'bg-blue-50 text-blue-800 border-blue-200',
      icon: <Cloud className="w-4 h-4 text-blue-600" />
    },
    REACHABLE: {
      bg: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />
    },
    UNREACHABLE: {
      bg: 'bg-rose-50 text-rose-800 border-rose-200',
      icon: <XCircle className="w-4 h-4 text-rose-600" />
    }
  };

  const currentStatusStyle = statusStyles[data.status] || statusStyles.UNCONFIGURED;

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Cloudflare Tunnel & Akses Publik"
        subtitle="Konfigurasi alamat HTTPS publik (Cloudflare Tunnel) untuk akses guru & siswa dari luar jaringan LAN sekolah"
        breadcrumb={['Koneksi & Akses', 'Cloudflare Tunnel']}
      />

      {/* Honest Status Banner */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${currentStatusStyle.bg}`}>
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0">{currentStatusStyle.icon}</div>
          <div className="text-xs space-y-1">
            <div className="font-bold text-sm">{data.status_label}</div>
            <p className="opacity-90 leading-relaxed">
              {lastTestDetail ||
                data.last_check_message ||
                (data.public_url
                  ? 'Alamat publik telah tersimpan. Klik "Uji Koneksi" untuk memverifikasi keterjangkauan HTTPS dari server.'
                  : 'Aplikasi saat ini beroperasi pada mode jaringan lokal (LAN). Anda dapat menambahkan domain Cloudflare Tunnel kapan saja.')}
            </p>
            {data.last_checked_at && (
              <p className="text-[11px] opacity-75 font-mono">
                Terakhir diuji: {new Date(data.last_checked_at).toLocaleString('id-ID')}
                {data.last_check_http_status ? ` • HTTP ${data.last_check_http_status}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {activePublicUrl && (
            <>
              <button
                type="button"
                onClick={() => handleCopy(activePublicUrl, 'Link Publik Cloudflare')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/90 hover:bg-white text-slate-800 border border-slate-200 text-xs font-bold shadow-xs cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin Link</span>
              </button>
              <a
                href={activePublicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/90 hover:bg-white text-blue-700 border border-blue-200 text-xs font-bold shadow-xs"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Link</span>
              </a>
            </>
          )}
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing || (!publicUrl.trim() && !activePublicUrl)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            <span>{testing ? 'Menguji...' : 'Uji Koneksi'}</span>
          </button>
        </div>
      </div>

      {/* Main Configuration Form */}
      <form
        onSubmit={handleSave}
        className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-5 text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Globe className="w-4 h-4 text-blue-600" />
            <span>Alamat Domain Publik Cloudflare Tunnel</span>
          </h3>
          <span className="text-[11px] font-mono text-slate-500">HTTPS Only • Proteksi SSRF Aktif</span>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor="cf_public_url" className="block font-semibold text-slate-700 mb-1">
              Public Domain / URL Cloudflare Tunnel
            </label>
            <input
              id="cf_public_url"
              type="url"
              value={publicUrl}
              onChange={(e) => {
                setPublicUrl(e.target.value);
                setUrlError(null);
              }}
              placeholder="https://cbt.sekolahanda.sch.id"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono text-slate-900 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Masukkan domain HTTPS yang telah diarahkan melalui Cloudflare Tunnel (<code className="font-mono">cloudflared</code>) ke port lokal server ini.
            </p>
            {urlError && (
              <div className="mt-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
                {urlError}
              </div>
            )}
          </div>

          <div>
            <label htmlFor="cf_notes" className="block font-semibold text-slate-700 mb-1">
              Catatan Operasional / PIC Jaringan (Opsional)
            </label>
            <textarea
              id="cf_notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Dijalankan via systemd cloudflared di Server Lab 1 — PIC Pak Budi"
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-slate-100 flex-wrap gap-2">
          <button
            type="button"
            onClick={handleClear}
            disabled={saving || !data.public_url}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold cursor-pointer disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus Alamat Publik</span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan Cloudflare'}</span>
          </button>
        </div>
      </form>

      {/* Local Server & LAN Access Info */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-3">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Server className="w-4 h-4 text-cyan-600" />
            <span>Target Origin Lokal (Untuk cloudflared)</span>
          </h4>
          <div className="space-y-2">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Localhost Origin</span>
                <span className="font-mono font-bold text-slate-900">{data.local_info.localhost_url}</span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(data.local_info.localhost_url, 'URL Localhost')}
                className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                title="Salin Localhost URL"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>

            {data.local_info.lan_addresses.length > 0 && (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <span className="text-[10px] font-bold uppercase text-slate-400 block">Alamat LAN Sekolah</span>
                {data.local_info.lan_addresses.map((addr) => (
                  <div key={addr} className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-800">{addr}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(addr, 'Alamat LAN')}
                      className="text-blue-600 hover:underline text-[11px] font-semibold cursor-pointer"
                    >
                      Salin
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">{data.local_info.service_status_note}</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-3">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>Panduan Keamanan &amp; Arsitektur</span>
          </h4>
          <ul className="space-y-2 text-[11px] text-slate-600 leading-relaxed list-disc pl-4">
            <li>
              Token atau kredensial <code className="font-mono text-slate-800">cloudflared</code> <strong>tidak pernah disimpan</strong> di browser atau antarmuka web ini demi keamanan server sekolah.
            </li>
            <li>
              Jalankan layanan <code className="font-mono text-slate-800">cloudflared</code> secara terpisah di OS server sekolah dan arahkan ingress HTTP ke{' '}
              <code className="font-mono text-slate-800">{data.local_info.localhost_url}</code>.
            </li>
            <li>
              Aplikasi tidak mengeksekusi perintah shell dari browser. Fitur <strong>Uji Koneksi</strong> hanya memverifikasi DNS publik (anti-SSRF) dan respons HTTPS dari domain Anda.
            </li>
          </ul>
          <div className="p-2.5 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] flex items-start gap-2">
            <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
            <span className="break-all">cloudflared tunnel --url {data.local_info.localhost_url}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
