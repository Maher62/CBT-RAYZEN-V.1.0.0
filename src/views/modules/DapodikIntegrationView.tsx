import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../../components/common/PageHeader';
import { Badge } from '../../components/common/Badge';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { DapodikSyncTab } from '../../components/dapodik/DapodikSyncTab';
import { DapodikMappingTab } from '../../components/dapodik/DapodikMappingTab';
import {
  DapodikConfigResponse,
  DapodikContractProbeReport,
  DapodikEndpointProbeResult,
  DapodikSchemaStatusResponse,
  DapodikSyncLogItem
} from '../../types';
import {
  Link2,
  Server,
  ShieldCheck,
  Wifi,
  FileSearch,
  History,
  Save,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  Lock,
  Eye,
  Info,
  RefreshCw,
  Database,
  GitCompare
} from 'lucide-react';

function formatDateTimeWIB(input?: string | null): string {
  if (!input) return '-';
  const trimmed = input.trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return trimmed;
  return `${new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(d)} WIB`;
}

type DapodikTab = 'config' | 'sync' | 'mapping' | 'probe' | 'logs';

export const DapodikIntegrationView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const isAdmin = user?.roleName === 'admin';

  const [activeTab, setActiveTab] = useState<DapodikTab>('config');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [probing, setProbing] = useState(false);

  const [config, setConfig] = useState<DapodikConfigResponse | null>(null);
  const [schemaStatus, setSchemaStatus] = useState<DapodikSchemaStatusResponse | null>(null);
  const [probeReport, setProbeReport] = useState<DapodikContractProbeReport | null>(null);
  const [logs, setLogs] = useState<DapodikSyncLogItem[]>([]);

  // Form state (token is strictly write-only)
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState('5774');
  const [npsn, setNpsn] = useState('');
  const [semesterCode, setSemesterCode] = useState('');
  const [dapodikVersion, setDapodikVersion] = useState('');
  const [appName, setAppName] = useState('TKA_SMK_PRO');
  const [tokenInput, setTokenInput] = useState('');

  // Inspection modals
  const [selectedEndpoint, setSelectedEndpoint] = useState<DapodikEndpointProbeResult | null>(null);
  const [selectedLog, setSelectedLog] = useState<DapodikSyncLogItem | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const [cfg, logList, schema] = await Promise.all([
        api.getDapodikConfig(),
        api.getDapodikLogs(50),
        api.getDapodikSchemaStatus()
      ]);
      setConfig(cfg);
      setSchemaStatus(schema);
      setHost(cfg.host || '127.0.0.1');
      setPort(String(cfg.port || 5774));
      setNpsn(cfg.npsn || '');
      setSemesterCode(cfg.semesterCode || '');
      setDapodikVersion(cfg.dapodikVersion || '');
      setAppName(cfg.appName || 'TKA_SMK_PRO');
      setProbeReport(cfg.lastProbeSummary || null);
      setLogs(logList);
    } catch (err: unknown) {
      toastError('Gagal Memuat Data Dapodik', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    try {
      const updated = await api.saveDapodikConfig({
        host: host.trim(),
        port: parseInt(port, 10),
        npsn: npsn.trim(),
        semesterCode: semesterCode.trim(),
        dapodikVersion: dapodikVersion.trim(),
        appName: appName.trim() || 'TKA_SMK_PRO',
        token: tokenInput.trim() || undefined
      });
      setConfig(updated);
      setTokenInput('');
      toastSuccess(
        'Konfigurasi Tersimpan',
        'Parameter Web Service dan token terenkripsi (AES-256-GCM) berhasil disimpan di server.'
      );
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Konfigurasi', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    try {
      const res = await api.testDapodikConnection();
      toastSuccess('Koneksi Dapodik Berhasil', res.message);
      await loadData();
    } catch (err: unknown) {
      toastError('Tes Koneksi Gagal', err instanceof Error ? err.message : String(err));
      await loadData();
    } finally {
      setTesting(false);
    }
  };

  const handleRunContractProbe = async () => {
    setProbing(true);
    try {
      const report = await api.probeDapodikContract();
      setProbeReport(report);
      setActiveTab('probe');
      toastSuccess(
        'Probe Kontrak Selesai',
        `Berhasil memeriksa endpoint Dapodik (${report.endpoints.filter((e) => e.available).length}/${report.endpoints.length} aktif).`
      );
      await loadData();
    } catch (err: unknown) {
      toastError('Probe Kontrak Gagal', err instanceof Error ? err.message : String(err));
      await loadData();
    } finally {
      setProbing(false);
    }
  };

  const handleDownloadContractJson = () => {
    if (!probeReport) return;
    const blob = new Blob([JSON.stringify(probeReport, null, 2)], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dapodik_contract_probe_${probeReport.npsn || 'smk'}_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
    toastSuccess('Laporan Kontrak Diunduh', 'Berkas JSON kontrak (PII tersamarkan) berhasil diunduh.');
  };

  const renderStatusBadge = (status?: string) => {
    switch (status) {
      case 'CONNECTED':
      case 'SUCCESS':
        return <Badge variant="success">Terhubung / Sukses</Badge>;
      case 'CONFIGURED':
        return <Badge variant="info">Terkonfigurasi (Belum Diuji)</Badge>;
      case 'PARTIAL':
        return <Badge variant="warning">Sebagian Aktif</Badge>;
      case 'FAILED':
        return <Badge variant="danger">Gagal</Badge>;
      default:
        return <Badge variant="neutral">Belum Dikonfigurasi</Badge>;
    }
  };

  if (loading && !config) {
    return (
      <div className="space-y-6">
        <PageHeader title="Integrasi Dapodik Web Service" subtitle="Memuat konfigurasi..." />
        <LoadingSkeleton count={4} height="h-24" />
      </div>
    );
  }

  const mappingAttentionCount =
    (schemaStatus?.counts.conflictsTotal ?? 0) + (schemaStatus?.counts.nonTeachingGtkCount ?? 0);

  return (
    <div className="space-y-6 max-w-6xl">
      <PageHeader
        title="Integrasi Dapodik Web Service"
        subtitle="Sumber utama data master sekolah, sinkronisasi atomik penuh, provisi akun otomatis terproteksi, dan audit resmi"
        breadcrumb={['Integrasi', 'Dapodik Web Service']}
        action={
          <div className="flex items-center gap-2">
            {renderStatusBadge(config?.lastTestStatus)}
          </div>
        }
      />

      {/* Security & Operational Policy Banner */}
      <div className="rounded-2xl border border-blue-200/80 bg-blue-50/70 p-4 text-xs text-blue-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              Dapodik Sebagai Sumber Utama Data Master &amp; Provisi Akun Otomatis Terproteksi
            </p>
            <p className="text-blue-800/90 leading-relaxed">
              Sinkronisasi atomik langsung memperbarui Profil Sekolah, Jurusan, Rombel, Mapel Aktif dari Pembelajaran, Guru Pengajar, dan Peserta Didik beserta akun login otomatis ber-sandi acak kuat (wajib ganti saat login pertama). Dilindungi enkripsi AES-256-GCM, auto-backup, proteksi CBT aktif, serta isolasi katalog 5.544 referensi mapel nasional.
            </p>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('config')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'config'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Server className="w-4 h-4" />
          <span>1. Konfigurasi</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sync')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'sync'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Database className="w-4 h-4" />
          <span>2. Tarik Data &amp; Sinkronisasi</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('mapping')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'mapping'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <GitCompare className="w-4 h-4" />
          <span>3. Pemetaan &amp; Pengecualian</span>
          {mappingAttentionCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                activeTab === 'mapping' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {mappingAttentionCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('probe')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'probe'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <FileSearch className="w-4 h-4" />
          <span>4. Probe Kontrak</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'logs'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          <History className="w-4 h-4" />
          <span>5. Riwayat ({logs.length})</span>
        </button>
      </div>

      {/* TAB 1: CONFIG & TEST CONNECTION */}
      {activeTab === 'config' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900">Parameter Web Service Lokal Dapodik</h2>
              </div>
              {!isAdmin && (
                <Badge variant="warning">
                  <Lock className="w-3 h-3" /> Hanya Admin dapat mengubah token
                </Badge>
              )}
            </div>

            <form onSubmit={handleSaveConfig} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Host / IP Server Dapodik *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="127.0.0.1 atau IP LAN Server Dapodik"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Hanya mengizinkan loopback (127.0.0.1/localhost) atau IP LAN privat sekolah.
                  </p>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Port Web Service *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={65535}
                    disabled={!isAdmin}
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">Default resmi: 5774</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">NPSN Sekolah (8 Digit) *</label>
                  <input
                    type="text"
                    required
                    maxLength={8}
                    disabled={!isAdmin}
                    value={npsn}
                    onChange={(e) => setNpsn(e.target.value)}
                    placeholder="Contoh: 12345678"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Kode Semester (Opsional)</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={semesterCode}
                    onChange={(e) => setSemesterCode(e.target.value)}
                    placeholder="mis. 20261"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Versi Dapodik Sekolah</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={dapodikVersion}
                    onChange={(e) => setDapodikVersion(e.target.value)}
                    placeholder="mis. 2027.b"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nama Aplikasi di Dapodik</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    placeholder="TKA_SMK_PRO"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Token / Key Web Service {config?.hasToken ? '(Tersimpan Terenkripsi)' : '*'}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    disabled={!isAdmin}
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder={
                      config?.hasToken
                        ? `Token aktif (${config.tokenMasked}) — kosongkan jika tidak diubah`
                        : 'Tempel Key Web Service dari Dapodik'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-500"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Write-only: token asli tidak pernah dikirim kembali ke browser setelah disimpan.
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={testing || !config?.isConfigured}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Wifi className={`w-4 h-4 ${testing ? 'animate-pulse' : ''}`} />
                    <span>{testing ? 'Menguji Koneksi...' : 'Tes Koneksi Dapodik'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRunContractProbe}
                    disabled={probing || !config?.isConfigured}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    <FileSearch className={`w-4 h-4 ${probing ? 'animate-spin' : ''}`} />
                    <span>{probing ? 'Memeriksa Kontrak...' : 'Probe Kontrak JSON'}</span>
                  </button>
                </div>

                {isAdmin && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'Menyimpan...' : 'Simpan Konfigurasi'}</span>
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Right Status & Instructions Panel */}
          <div className="space-y-4 text-xs">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-3">
              <h3 className="text-sm font-bold text-slate-900">Status Koneksi Terakhir</h3>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Status:</span>
                  {renderStatusBadge(config?.lastTestStatus)}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Token Server:</span>
                  <span className="font-mono font-bold text-slate-800">
                    {config?.hasToken ? config.tokenMasked : 'Belum Diset'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Uji Terakhir:</span>
                  <span className="font-medium text-slate-700">
                    {config?.lastTestedAt ? formatDateTimeWIB(config.lastTestedAt) : '-'}
                  </span>
                </div>
                {config?.lastTestMessage && (
                  <div
                    className={`p-3 rounded-xl border ${
                      config.lastTestStatus === 'FAILED'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    {config.lastTestMessage}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Info className="w-4 h-4 text-blue-600" />
                <span>Panduan Operator Dapodik</span>
              </h3>
              <ol className="list-decimal list-inside space-y-1.5 text-slate-600 leading-relaxed">
                <li>Buka Aplikasi Dapodik di server sekolah, masuk sebagai Operator.</li>
                <li>Buka menu <strong>Pengaturan &rarr; Web Service</strong>, klik <strong>Tambah</strong>.</li>
                <li>Isi Nama Aplikasi <code className="font-mono bg-slate-100 px-1 rounded">TKA_SMK_PRO</code> dan IP server TKA.</li>
                <li>Salin Key/Token yang muncul lalu minta Admin menempelkannya pada form di samping.</li>
                <li>Klik <strong>Tes Koneksi</strong>, lalu gunakan Tab <strong>2. Tarik Data &amp; Dry-Run</strong>.</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SYNC & DRY-RUN PREVIEW */}
      {activeTab === 'sync' && (
        <DapodikSyncTab
          isConfigured={Boolean(config?.isConfigured)}
          defaultSemesterCode={config?.semesterCode || ''}
          schemaStatus={schemaStatus}
          onSyncCompleted={loadData}
          onJumpToMapping={() => setActiveTab('mapping')}
        />
      )}

      {/* TAB 3: MAPPINGS, PENDING ACCOUNTS & SUBJECT REFERENCES */}
      {activeTab === 'mapping' && <DapodikMappingTab onMappingUpdated={loadData} />}

      {/* TAB 4: CONTRACT PROBE INSPECTOR */}
      {activeTab === 'probe' && (
        <div className="space-y-6 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Verifikasi Kontrak Endpoint &amp; Struktur JSON Dapodik
                </h2>
                <p className="text-slate-500 mt-0.5">
                  Menguji endpoint resmi secara read-only (<code className="font-mono">limit=5</code>) untuk memverifikasi kecocokan struktur JSON. Nilai PII otomatis disamarkan.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {probeReport && (
                  <button
                    type="button"
                    onClick={handleDownloadContractJson}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold border border-slate-200 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh JSON Kontrak</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRunContractProbe}
                  disabled={probing || !config?.isConfigured}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
                  <span>{probing ? 'Menjalankan Probe...' : 'Jalankan Probe Kontrak'}</span>
                </button>
              </div>
            </div>

            {!probeReport ? (
              <div className="p-8 text-center rounded-xl bg-slate-50 border border-dashed border-slate-300 text-slate-500 space-y-2">
                <FileSearch className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="font-bold text-slate-700">Belum Ada Hasil Probe Kontrak</p>
                <p className="max-w-lg mx-auto">
                  Simpan konfigurasi server Dapodik pada Tab 1, lalu klik <strong>Jalankan Probe Kontrak</strong> untuk memverifikasi versi, endpoint aktif, struktur field JSON, dan fitur SMK (<code className="font-mono">anggota_rombel</code>, <code className="font-mono">pembelajaran</code>, <code className="font-mono">jurusan_id</code>).
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Kecocokan NPSN</p>
                    <p className="font-bold text-slate-900 mt-1">
                      {probeReport.schoolMatch.matched ? 'COCOK' : 'TIDAK COCOK'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Endpoint PTK</p>
                    <p className="font-mono font-bold text-slate-900 mt-1">
                      {probeReport.compatibilitySummary.gtkEndpointUsed}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Nested anggota_rombel</p>
                    <p className="font-bold text-slate-900 mt-1">
                      {probeReport.compatibilitySummary.hasAnggotaRombelNested ? 'Tersedia' : 'Tidak Ada'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Nested pembelajaran</p>
                    <p className="font-bold text-slate-900 mt-1">
                      {probeReport.compatibilitySummary.hasPembelajaranNested ? 'Tersedia' : 'Tidak Ada'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Atribut jurusan_id</p>
                    <p className="font-bold text-slate-900 mt-1">
                      {probeReport.compatibilitySummary.hasJurusanIdInRombel ? 'Tersedia' : 'Tidak Ada'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <p className="text-[11px] text-slate-500">Pagination</p>
                    <p className="font-bold text-slate-900 mt-1">
                      {probeReport.compatibilitySummary.paginationDetected ? 'Terdeteksi' : 'Tunggal'}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                        <th className="py-3 px-4">Endpoint</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4">Latensi</th>
                        <th className="py-3 px-4">Total / Sampel</th>
                        <th className="py-3 px-4">Jumlah Field</th>
                        <th className="py-3 px-4 text-right">Inspeksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {probeReport.endpoints.map((ep) => (
                        <tr key={ep.endpoint} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4 font-mono font-bold text-slate-800">
                            <span>{ep.endpoint}</span>
                            {ep.optional && (
                              <span className="ml-2 text-[10px] font-sans font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                                Opsional
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {ep.available ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> HTTP {ep.httpStatus}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-600 font-semibold">
                                <XCircle className="w-3.5 h-3.5" /> Tidak Aktif
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600">
                            {ep.latencyMs !== null ? `${ep.latencyMs} ms` : '-'}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700">
                            {ep.available
                              ? `${ep.totalReported ?? ep.sampleCount} (diterima ${ep.rawRowCount ?? ep.sampleCount}, sampel ${ep.sampleCount})`
                              : ep.errorCategory || '-'}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700">{ep.fields.length}</td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedEndpoint(ep)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Lihat Skema</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {probeReport.recommendations.length > 0 && (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                    <p className="font-bold text-amber-900 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      <span>Catatan Teknis &amp; Rekomendasi</span>
                    </p>
                    <ul className="list-disc list-inside space-y-1 text-amber-900/90">
                      {probeReport.recommendations.map((rec, i) => (
                        <li key={i}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: SYNC & PROBE LOGS */}
      {activeTab === 'logs' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900">Riwayat Sinkronisasi, Preview &amp; Uji Koneksi Dapodik</h2>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Segarkan</span>
            </button>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <th className="py-3 px-4">Waktu (WIB)</th>
                  <th className="py-3 px-4">Mode / Entitas</th>
                  <th className="py-3 px-4">Statistik (+ / ~ / skip / err)</th>
                  <th className="py-3 px-4">Pelaksana</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      Belum ada riwayat uji koneksi atau sinkronisasi Dapodik.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                        {formatDateTimeWIB(log.started_at)}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-mono font-semibold text-slate-800">
                          {log.mode} &bull; {log.entity_type}
                        </p>
                        <p className="text-[11px] text-slate-500 max-w-sm truncate">{log.summary_message || '-'}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        +{log.inserted_count} / ~{log.updated_count} / {log.skipped_count} /{' '}
                        <span className={log.error_count > 0 ? 'text-rose-600 font-bold' : ''}>
                          {log.error_count}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {log.triggered_by_name || log.triggered_by_username || 'Sistem'}
                      </td>
                      <td className="py-3 px-4">{renderStatusBadge(log.status)}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedLog(log)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Detail</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Endpoint Field Schema Inspector */}
      <Modal
        isOpen={Boolean(selectedEndpoint)}
        onClose={() => setSelectedEndpoint(null)}
        title={`Skema JSON Endpoint: ${selectedEndpoint?.endpoint || ''}`}
        maxWidth="2xl"
      >
        {selectedEndpoint && (
          <div className="space-y-4 text-xs">
            {!selectedEndpoint.available ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
                <p className="font-bold">Endpoint Tidak Merespons Sukses</p>
                <p className="mt-1 font-mono">{selectedEndpoint.errorMessage}</p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                  <span>Top-level keys: <strong className="font-mono">{selectedEndpoint.topLevelKeys.join(', ') || '(Array)'}</strong></span>
                  <span>Latensi: <strong>{selectedEndpoint.latencyMs} ms</strong></span>
                </div>
                <div className="max-h-80 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">Nama Field</th>
                        <th className="py-2 px-3">Tipe</th>
                        <th className="py-2 px-3">Sampel Ter-redaksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedEndpoint.fields.map((f) => (
                        <tr key={f.field}>
                          <td className="py-2 px-3 font-mono font-semibold text-slate-800">{f.field}</td>
                          <td className="py-2 px-3 font-mono text-slate-500">{f.types.join(' | ')}</td>
                          <td className="py-2 px-3 font-mono text-slate-600 break-all">
                            {JSON.stringify(f.redactedSample)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {Object.entries(selectedEndpoint.nestedStructures || {}).map(([nestedName, info]) => (
                  <div key={nestedName} className="space-y-2 pt-2 border-t border-slate-100">
                    <p className="font-bold text-slate-800">
                      Nested Array: <code className="font-mono">{nestedName}</code> ({info.present ? `${info.sampleCount} sampel` : 'Tidak ditemukan'})
                    </p>
                    {info.fields.length > 0 && (
                      <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl">
                        <table className="w-full text-left border-collapse">
                          <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                            <tr>
                              <th className="py-1.5 px-3">Field</th>
                              <th className="py-1.5 px-3">Tipe</th>
                              <th className="py-1.5 px-3">Sampel Ter-redaksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {info.fields.map((nf) => (
                              <tr key={nf.field}>
                                <td className="py-1.5 px-3 font-mono font-semibold text-slate-800">{nf.field}</td>
                                <td className="py-1.5 px-3 font-mono text-slate-500">{nf.types.join(' | ')}</td>
                                <td className="py-1.5 px-3 font-mono text-slate-600 break-all">
                                  {JSON.stringify(nf.redactedSample)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </Modal>

      {/* Modal: Sync Log Details */}
      <Modal
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title={`Detail Log Dapodik #${selectedLog?.id || ''}`}
        maxWidth="xl"
      >
        {selectedLog && (
          <div className="space-y-3 text-xs">
            <p className="text-slate-700 font-semibold">{selectedLog.summary_message}</p>
            <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto max-h-96">
              {selectedLog.details_json
                ? JSON.stringify(JSON.parse(selectedLog.details_json), null, 2)
                : 'Tidak ada detail JSON tambahan.'}
            </pre>
          </div>
        )}
      </Modal>
    </div>
  );
};
