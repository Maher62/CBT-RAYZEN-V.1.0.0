import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import {
  DapodikFullApplyResult,
  DapodikFullPreviewResult,
  DapodikSchemaStatusResponse,
  DapodikSyncApplyResult,
  DapodikSyncEntity,
  DapodikSyncPreviewResult,
  OneTimeCredentialBatchMeta
} from '../../types';
import {
  Building2,
  Layers,
  GraduationCap,
  Users,
  BookMarked,
  Play,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Database,
  RefreshCw,
  ArrowRight,
  Lock,
  Download,
  KeyRound,
  FileJson,
  Sparkles
} from 'lucide-react';

interface DapodikSyncTabProps {
  isConfigured: boolean;
  defaultSemesterCode?: string;
  schemaStatus: DapodikSchemaStatusResponse | null;
  onSyncCompleted: () => Promise<void>;
  onJumpToMapping: () => void;
}

interface SyncStepConfig {
  step: number;
  entityType: DapodikSyncEntity;
  title: string;
  endpointLabel: string;
  description: string;
  policyTag: string;
  icon: React.ComponentType<{ className?: string }>;
  getMetric: (s: DapodikSchemaStatusResponse | null) => string;
}

const SYNC_STEPS: SyncStepConfig[] = [
  {
    step: 1,
    entityType: 'SCHOOL',
    title: 'Profil Sekolah & Semester Aktif',
    endpointLabel: 'getSekolah',
    description:
      'Memperbarui nama sekolah, alamat, kontak, tahun ajaran, dan tautan UUID sekolah setelah validasi NPSN 3-arah. Logo sekolah lokal tetap dipertahankan.',
    policyTag: 'Validasi NPSN Wajib',
    icon: Building2,
    getMetric: (s) =>
      s?.schoolIdentity.dapodikSchoolIdLinked
        ? `Tertaut (NPSN ${s.schoolIdentity.npsn} • Sem ${s.schoolIdentity.dapodikSemesterId || '-'})`
        : `Belum tertaut (NPSN ${s?.schoolIdentity.npsn || '-'})`
  },
  {
    step: 2,
    entityType: 'ROMBELS',
    title: 'Jurusan, Rombel, Anggota & Mapel Aktif',
    endpointLabel: 'getRombonganBelajar',
    description:
      'Sinkronisasi jurusan SMK, kelas/rombel, anggota rombel, serta pembuatan otomatis mata pelajaran aktif sekolah langsung dari nested pembelajaran.',
    policyTag: 'Mapel Aktif Pembelajaran',
    icon: Layers,
    getMetric: (s) =>
      s
        ? `${s.counts.classesLinkedDapodik}/${s.counts.classesTotal} kelas • ${s.counts.subjectsLinkedDapodik}/${s.counts.subjectsTotal} mapel aktif`
        : '-'
  },
  {
    step: 3,
    entityType: 'TEACHERS',
    title: 'Guru Pengajar & Provisi Akun Otomatis',
    endpointLabel: 'getGtk (fallback getPTK)',
    description:
      'Memasukkan guru pengajar (termasuk guru swasta tanpa NIP/NUPTK) beserta akun login guru otomatis (wajib ganti sandi). Tendik non-pengajar tidak dibuatkan akun.',
    policyTag: 'Auto-Akun Guru',
    icon: GraduationCap,
    getMetric: (s) =>
      s ? `${s.counts.teachersLinkedDapodik}/${s.counts.teachersTotal} guru tertaut` : '-'
  },
  {
    step: 4,
    entityType: 'STUDENTS',
    title: 'Peserta Didik & Provisi Akun Otomatis',
    endpointLabel: 'getPesertaDidik',
    description:
      'Memasukkan dan memperbarui peserta didik via peserta_didik_id, NISN, dan NIPD beserta akun login peserta otomatis. Perpindahan rombel aman terhadap riwayat ujian.',
    policyTag: 'Auto-Akun Siswa',
    icon: Users,
    getMetric: (s) =>
      s ? `${s.counts.studentsLinkedDapodik}/${s.counts.studentsTotal} siswa tertaut` : '-'
  },
  {
    step: 5,
    entityType: 'SUBJECT_REFERENCES',
    title: 'Katalog Referensi Mata Pelajaran Nasional',
    endpointLabel: 'getMataPelajaran',
    description:
      'Menarik 5.544+ referensi kurikulum nasional ke tabel terisolasi dapodik_subject_references. Tidak pernah mengimpor massal ke master mapel aktif sekolah.',
    policyTag: 'Tabel Terisolasi',
    icon: BookMarked,
    getMetric: (s) =>
      s
        ? `${s.counts.subjectReferencesTotal} referensi terisolasi`
        : '-'
  }
];

function triggerBrowserDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

export const DapodikSyncTab: React.FC<DapodikSyncTabProps> = ({
  isConfigured,
  defaultSemesterCode = '',
  schemaStatus,
  onSyncCompleted,
  onJumpToMapping
}) => {
  const { success: toastSuccess, error: toastError } = useToast();

  // Semester selector & Full-Sync state
  const [semesterOverride, setSemesterOverride] = useState(defaultSemesterCode);
  const [includeSubjectRefsInFull, setIncludeSubjectRefsInFull] = useState(false);
  const [fullPreviewLoading, setFullPreviewLoading] = useState(false);
  const [fullPreviewData, setFullPreviewData] = useState<DapodikFullPreviewResult | null>(null);
  const [fullApplying, setFullApplying] = useState(false);

  // Single-entity state
  const [previewLoadingEntity, setPreviewLoadingEntity] = useState<DapodikSyncEntity | null>(null);
  const [previewData, setPreviewData] = useState<DapodikSyncPreviewResult | null>(null);
  const [createAutoBackup, setCreateAutoBackup] = useState(true);
  const [applying, setApplying] = useState(false);

  // Post-apply result & RAM-only one-time credential export
  const [lastApplySummary, setLastApplySummary] = useState<{
    title: string;
    summaryMessage: string;
    backupFilename: string | null;
    credentialBatch: OneTimeCredentialBatchMeta | null;
    rawReportPayload: DapodikSyncApplyResult | DapodikFullApplyResult;
  } | null>(null);
  const [downloadingCredentials, setDownloadingCredentials] = useState(false);
  const [consumedBatchTokens, setConsumedBatchTokens] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (defaultSemesterCode && !semesterOverride) {
      setSemesterOverride(defaultSemesterCode);
    }
  }, [defaultSemesterCode]);

  const handleFullPreview = async () => {
    setFullPreviewLoading(true);
    try {
      const result = await api.previewAllDapodikSync({
        semesterCode: semesterOverride.trim() || undefined,
        includeSubjectReferences: includeSubjectRefsInFull
      });
      setFullPreviewData(result);
    } catch (err: unknown) {
      toastError('Preview Penuh Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setFullPreviewLoading(false);
    }
  };

  const handleConfirmFullApply = async () => {
    if (!fullPreviewData) return;
    setFullApplying(true);
    try {
      const res = await api.applyAllDapodikSync({
        createAutoBackup,
        semesterCode: semesterOverride.trim() || undefined,
        includeSubjectReferences: includeSubjectRefsInFull
      });
      setFullPreviewData(null);
      setLastApplySummary({
        title: `Sinkronisasi Penuh Dapodik (NPSN ${res.schoolIdentity.npsn})`,
        summaryMessage: res.summaryMessage,
        backupFilename: res.backupFilename,
        credentialBatch: res.credentialBatch,
        rawReportPayload: res
      });
      toastSuccess(
        'Sinkronisasi Penuh Selesai',
        res.credentialBatch
          ? `${res.summaryMessage} Unduh berkas kredensial awal 1x pakai sekarang.`
          : res.summaryMessage
      );
      await onSyncCompleted();
    } catch (err: unknown) {
      toastError('Sinkronisasi Penuh Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setFullApplying(false);
    }
  };

  const handlePreview = async (entityType: DapodikSyncEntity) => {
    setPreviewLoadingEntity(entityType);
    try {
      const result = await api.previewDapodikSync(entityType, semesterOverride.trim() || undefined);
      setPreviewData(result);
    } catch (err: unknown) {
      toastError('Dry-Run Preview Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewLoadingEntity(null);
    }
  };

  const handleConfirmApply = async () => {
    if (!previewData) return;
    setApplying(true);
    try {
      const res = await api.applyDapodikSync(
        previewData.entityType,
        createAutoBackup,
        semesterOverride.trim() || undefined
      );
      setPreviewData(null);
      setLastApplySummary({
        title: `Sinkronisasi ${res.entityType} (${res.endpointUsed})`,
        summaryMessage: res.summaryMessage,
        backupFilename: res.backupFilename,
        credentialBatch: res.credentialBatch,
        rawReportPayload: res
      });
      toastSuccess(
        `Sinkronisasi ${res.entityType} Selesai`,
        res.backupFilename
          ? `${res.summaryMessage} (Auto-backup: ${res.backupFilename})`
          : res.summaryMessage
      );
      await onSyncCompleted();
    } catch (err: unknown) {
      toastError('Sinkronisasi Apply Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  const handleDownloadOneTimeCredentials = async (batch: OneTimeCredentialBatchMeta) => {
    if (consumedBatchTokens[batch.batchToken]) return;
    setDownloadingCredentials(true);
    try {
      const res = await api.consumeDapodikCredentialBatch(batch.batchToken);
      const filename = `kredensial_awal_dapodik_${new Date().toISOString().slice(0, 10)}_${res.meta.count}akun.csv`;
      triggerBrowserDownload(`\uFEFF${res.csv}`, filename, 'text/csv;charset=utf-8;');
      setConsumedBatchTokens((prev) => ({ ...prev, [batch.batchToken]: true }));
      toastSuccess(
        'Kredensial Awal Diunduh (1x Pakai)',
        `${res.meta.count} kredensial akun baru berhasil diunduh dan langsung dihapus dari memori server.`
      );
    } catch (err: unknown) {
      toastError('Gagal Mengunduh Kredensial', err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingCredentials(false);
    }
  };

  const handleDownloadSyncReportJson = () => {
    if (!lastApplySummary) return;
    // Strip batchToken before exporting report JSON (never export secret/token artifacts)
    const { credentialBatch: _omitted, ...safePayload } = lastApplySummary.rawReportPayload as any;
    const report = {
      exportedAt: new Date().toISOString(),
      ...safePayload,
      oneTimeCredentialCount: lastApplySummary.credentialBatch?.count ?? 0
    };
    triggerBrowserDownload(
      JSON.stringify(report, null, 2),
      `laporan_sinkronisasi_dapodik_${Date.now()}.json`,
      'application/json'
    );
    toastSuccess('Laporan Diunduh', 'Ringkasan laporan sinkronisasi (tanpa sandi/token) berhasil diunduh.');
  };

  const renderActionBadge = (action: string) => {
    switch (action) {
      case 'CREATE':
        return <Badge variant="info">Baru</Badge>;
      case 'CREATE_ACCOUNT':
        return <Badge variant="primary">Baru + Auto-Akun</Badge>;
      case 'UPDATE':
        return <Badge variant="success">Perbarui</Badge>;
      case 'SKIP_NON_TEACHING_GTK':
        return <Badge variant="neutral">Tendik (Tanpa Login)</Badge>;
      case 'STAGE_MANUAL_ACCOUNT':
        return <Badge variant="warning">Menunggu</Badge>;
      case 'CONFLICT':
        return <Badge variant="danger">Konflik</Badge>;
      case 'INVALID':
        return <Badge variant="danger">Tidak Valid</Badge>;
      case 'SKIP_IGNORED':
        return <Badge variant="neutral">Diabaikan</Badge>;
      default:
        return <Badge variant="neutral">Tetap</Badge>;
    }
  };

  const conflictsAndMissing =
    (schemaStatus?.counts.conflictsTotal ?? 0) + (schemaStatus?.counts.missingInDapodikTotal ?? 0);

  return (
    <div className="space-y-6 text-xs">
      {/* Complete Phase 7.8 Master Data KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Peserta Didik</p>
          <p className="text-base font-bold text-slate-900 mt-1">
            {schemaStatus?.counts.studentsLinkedDapodik ?? 0}{' '}
            <span className="text-xs font-normal text-slate-400">/ {schemaStatus?.counts.studentsTotal ?? 0}</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">Tertaut Dapodik</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Guru Pengajar</p>
          <p className="text-base font-bold text-slate-900 mt-1">
            {schemaStatus?.counts.teachersLinkedDapodik ?? 0}{' '}
            <span className="text-xs font-normal text-slate-400">/ {schemaStatus?.counts.teachersTotal ?? 0}</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Tendik non-ajar: {schemaStatus?.counts.nonTeachingGtkCount ?? 0}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Rombel &amp; Jurusan</p>
          <p className="text-base font-bold text-slate-900 mt-1">
            {schemaStatus?.counts.classesTotal ?? 0} Rombel
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {schemaStatus?.counts.departmentsTotal ?? 0} Jurusan SMK
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Mapel Aktif Sekolah</p>
          <p className="text-base font-bold text-slate-900 mt-1">
            {schemaStatus?.counts.subjectsTotal ?? 0} Mapel
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {schemaStatus?.counts.pembelajaranTotal ?? 0} Pembelajaran
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Akun Otomatis Dapodik</p>
          <p className="text-base font-bold text-blue-700 mt-1">
            {schemaStatus?.counts.autoProvisionedAccountsTotal ?? 0} Akun
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Wajib ganti sandi: {schemaStatus?.counts.mustChangePasswordTotal ?? 0}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm">
          <p className="text-[11px] font-semibold text-slate-500">Konflik / Hilang</p>
          <p
            className={`text-base font-bold mt-1 ${
              conflictsAndMissing > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {schemaStatus?.counts.conflictsTotal ?? 0} / {schemaStatus?.counts.missingInDapodikTotal ?? 0}
          </p>
          <button
            type="button"
            onClick={onJumpToMapping}
            className="text-[11px] font-bold text-blue-600 hover:underline mt-0.5 inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Lihat Pemetaan</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Mandatory Safeguard Notice */}
      {!isConfigured && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-amber-950">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Konfigurasi Server Dapodik Belum Lengkap</p>
            <p className="text-amber-800/90 mt-0.5">
              Minta Administrator menyimpan Host, Port, NPSN sekolah (8 digit), dan Token Web Service pada Tab 1 terlebih dahulu sebelum menjalankan Preview atau Sinkronisasi.
            </p>
          </div>
        </div>
      )}

      {/* Full Atomic Sync Control Card (Phase 7.8 Primary Action) */}
      <div className="bg-white rounded-2xl border border-blue-200/90 p-6 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <h2 className="text-sm font-extrabold text-slate-900">
                Sinkronisasi Penuh Master Data &amp; Provisi Akun Otomatis
              </h2>
              <Badge variant="info">Transaksi Atomik SQLite</Badge>
            </div>
            <p className="text-slate-600 leading-relaxed max-w-3xl">
              Tarik sekaligus <strong>Profil Sekolah &rarr; Jurusan, Rombel &amp; Mapel Aktif &rarr; Guru Pengajar &rarr; Peserta Didik</strong> dalam satu transaksi atomik. Seluruh siswa dan guru pengajar baru otomatis mendapatkan akun login siap pakai dengan sandi acak kuat.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3 shrink-0">
            <div>
              <label htmlFor="dapodik-semester-input" className="block text-[11px] font-bold text-slate-600 mb-1">
                Semester Target (Opsional)
              </label>
              <input
                id="dapodik-semester-input"
                type="text"
                value={semesterOverride}
                onChange={(e) => setSemesterOverride(e.target.value)}
                placeholder="mis. 20261"
                className="w-32 px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs focus:outline-none focus:border-blue-500"
              />
            </div>

            <button
              type="button"
              disabled={!isConfigured || fullPreviewLoading || Boolean(previewLoadingEntity)}
              onClick={handleFullPreview}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer disabled:opacity-50"
            >
              {fullPreviewLoading ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              <span>{fullPreviewLoading ? 'Menyiapkan Preview...' : 'Preview Semua Entitas'}</span>
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={includeSubjectRefsInFull}
              onChange={(e) => setIncludeSubjectRefsInFull(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Sertakan pembaruan katalog referensi nasional getMataPelajaran (tetap terisolasi)</span>
          </label>
          <span className="text-slate-500">
            Skema DB v{schemaStatus?.schemaVersion ?? '-'} &bull; NPSN{' '}
            <strong className="font-mono text-slate-800">{schemaStatus?.schoolIdentity.npsn || '-'}</strong>
          </span>
        </div>
      </div>

      {/* Post-Apply Result & One-Time Initial Credential Download Banner */}
      {lastApplySummary && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-5 space-y-3 text-emerald-950">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold text-sm">{lastApplySummary.title}</p>
                <p className="text-emerald-900/90 leading-relaxed">{lastApplySummary.summaryMessage}</p>
                {lastApplySummary.backupFilename && (
                  <p className="text-[11px] font-mono text-emerald-800">
                    Auto-backup tersimpan: {lastApplySummary.backupFilename}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastApplySummary(null)}
              className="text-emerald-700 hover:text-emerald-900 font-bold text-[11px] cursor-pointer self-end sm:self-start"
            >
              Tutup
            </button>
          </div>

          <div className="pt-2 border-t border-emerald-200/80 flex flex-wrap items-center gap-2.5">
            {lastApplySummary.credentialBatch && (
              <button
                type="button"
                disabled={
                  downloadingCredentials ||
                  Boolean(consumedBatchTokens[lastApplySummary.credentialBatch.batchToken])
                }
                onClick={() => handleDownloadOneTimeCredentials(lastApplySummary.credentialBatch!)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <KeyRound className="w-4 h-4" />
                <span>
                  {consumedBatchTokens[lastApplySummary.credentialBatch.batchToken]
                    ? 'Kredensial Awal Sudah Diunduh (Hangus)'
                    : downloadingCredentials
                    ? 'Mengunduh CSV...'
                    : `Unduh Kredensial Awal (1x Pakai — ${lastApplySummary.credentialBatch.count} Akun CSV)`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadSyncReportJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100/70 text-emerald-900 border border-emerald-300 font-bold cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>Unduh Laporan Sinkronisasi (JSON)</span>
            </button>
          </div>

          {lastApplySummary.credentialBatch &&
            !consumedBatchTokens[lastApplySummary.credentialBatch.batchToken] && (
              <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                <strong>Penting:</strong> Berkas CSV berisi kata sandi awal acak hanya tersimpan sementara di memori server (berlaku 15 menit) dan langsung dihapus permanen begitu selesai diunduh. Semua akun baru wajib mengganti sandi saat login pertama.
              </p>
            )}
        </div>
      )}

      {/* Ordered 5-Step Per-Entity Sync Workflow */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-600" />
              <span>Sinkronisasi Parsial Per Entitas (Opsional)</span>
            </h2>
            <p className="text-slate-500 mt-0.5">
              Gunakan bila Anda hanya ingin memperbarui entitas tertentu secara bertahap dengan pratinjau Dry-Run terlebih dahulu.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {SYNC_STEPS.map((item) => {
            const Icon = item.icon;
            const isLoadingThis = previewLoadingEntity === item.entityType;
            return (
              <div
                key={item.entityType}
                className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-xl border border-slate-200/90 hover:border-blue-200 hover:bg-slate-50/50 transition-all"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center font-bold shrink-0">
                    {item.step}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Icon className="w-4 h-4 text-slate-700 shrink-0" />
                      <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {item.endpointLabel}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100">
                        {item.policyTag}
                      </span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">{item.description}</p>
                    <p className="text-[11px] font-semibold text-slate-500">
                      Status saat ini: <span className="text-slate-800">{item.getMetric(schemaStatus)}</span>
                    </p>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-2 self-end md:self-center">
                  <button
                    type="button"
                    disabled={!isConfigured || Boolean(previewLoadingEntity) || fullPreviewLoading}
                    onClick={() => handlePreview(item.entityType)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold shadow-sm transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isLoadingThis ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4" />
                    )}
                    <span>{isLoadingThis ? 'Memuat Preview...' : 'Preview Entitas'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal 1: Full Multi-Entity Preview & Atomic Apply Confirmation */}
      <Modal
        isOpen={Boolean(fullPreviewData)}
        onClose={() => !fullApplying && setFullPreviewData(null)}
        title="Pratinjau Sinkronisasi Penuh Dapodik (Phase 7.8)"
        maxWidth="4xl"
      >
        {fullPreviewData && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="space-y-0.5">
                <p className="font-bold text-slate-900">
                  {fullPreviewData.schoolIdentity.schoolName || 'Sekolah Terverifikasi'} &bull; NPSN{' '}
                  <span className="font-mono">{fullPreviewData.schoolIdentity.npsn}</span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Semester Target: <strong className="font-mono">{fullPreviewData.semesterCode || 'Default Dapodik'}</strong>
                </p>
              </div>
              <Badge variant={fullPreviewData.canApplyNow ? 'success' : 'danger'}>
                {fullPreviewData.canApplyNow
                  ? 'Aman untuk Apply (0 CBT Aktif)'
                  : `${fullPreviewData.activeCbtSessionsCount} Ujian CBT IN_PROGRESS`}
              </Badge>
            </div>

            {!fullPreviewData.canApplyNow && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Sinkronisasi Diblokir Sementara (Proteksi CBT Aktif)</p>
                  <p className="mt-0.5">
                    Terdapat {fullPreviewData.activeCbtSessionsCount} sesi ujian sedang berjalan (IN_PROGRESS). Selesaikan sesi ujian terlebih dahulu.
                  </p>
                </div>
              </div>
            )}

            {/* Full Preview KPI Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[11px] text-slate-500">Siswa / Guru Sumber</p>
                <p className="text-base font-bold font-mono text-slate-900">
                  {fullPreviewData.kpi.totalStudents} / {fullPreviewData.kpi.totalTeachers}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                <p className="text-[11px] text-blue-700">Akun Otomatis Baru</p>
                <p className="text-base font-bold font-mono text-blue-900">
                  +{fullPreviewData.kpi.newAccountsToCreate}
                </p>
                <p className="text-[10px] text-blue-700">
                  Eksisting: {fullPreviewData.kpi.existingAccounts}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-[11px] text-emerald-700">Rombel &amp; Mapel Aktif</p>
                <p className="text-base font-bold font-mono text-emerald-900">
                  {fullPreviewData.kpi.totalRombels} Rbl &bull; {fullPreviewData.kpi.totalActiveSubjectsFromPembelajaran} Mpl
                </p>
                <p className="text-[10px] text-emerald-700">
                  Jurusan baru: +{fullPreviewData.kpi.totalDepartmentsToCreate}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-[11px] text-amber-800">Tendik / Konflik / Invalid</p>
                <p className="text-base font-bold font-mono text-amber-900">
                  {fullPreviewData.kpi.nonTeachingGtkSkipped} / {fullPreviewData.kpi.conflicts} /{' '}
                  {fullPreviewData.kpi.invalidRows}
                </p>
              </div>
            </div>

            {/* Per-entity breakdown table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <tr>
                    <th className="py-2 px-3">Entitas</th>
                    <th className="py-2 px-3">Sumber</th>
                    <th className="py-2 px-3">Baru / Update</th>
                    <th className="py-2 px-3">Auto-Akun</th>
                    <th className="py-2 px-3">Konflik / Hilang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {(['SCHOOL', 'ROMBELS', 'TEACHERS', 'STUDENTS'] as const).map((k) => {
                    const ent = fullPreviewData.entities[k];
                    return (
                      <tr key={k}>
                        <td className="py-2 px-3 font-sans font-bold text-slate-800">{k}</td>
                        <td className="py-2 px-3">{ent.counts.totalSource}</td>
                        <td className="py-2 px-3 text-blue-700">
                          +{ent.counts.toCreate} / ~{ent.counts.toUpdate}
                        </td>
                        <td className="py-2 px-3 text-emerald-700">+{ent.counts.toCreateAccounts}</td>
                        <td className="py-2 px-3 text-rose-700">
                          {ent.counts.conflicts} / {ent.counts.missingInDapodik}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {fullPreviewData.policyNotices.length > 0 && (
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-blue-900 space-y-1">
                {fullPreviewData.policyNotices.map((n, idx) => (
                  <p key={idx} className="leading-relaxed">&bull; {n}</p>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-slate-700 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={createAutoBackup}
                  onChange={(e) => setCreateAutoBackup(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Buat Auto-Backup database sebelum Apply (Direkomendasikan)</span>
              </label>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={fullApplying}
                  onClick={() => setFullPreviewData(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={fullApplying || !fullPreviewData.canApplyNow}
                  onClick={handleConfirmFullApply}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {fullApplying ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : !fullPreviewData.canApplyNow ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>
                    {fullApplying
                      ? 'Menjalankan Sinkronisasi...'
                      : 'Konfirmasi & Jalankan Sinkronisasi Penuh'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal 2: Single-Entity Dry-Run Preview Modal before Apply */}
      <Modal
        isOpen={Boolean(previewData)}
        onClose={() => !applying && setPreviewData(null)}
        title={`Pratinjau Dry-Run Sinkronisasi: ${previewData?.entityType || ''}`}
        maxWidth="4xl"
      >
        {previewData && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="space-y-0.5">
                <p className="font-bold text-slate-900">
                  {previewData.schoolIdentity.schoolName || 'Sekolah Terverifikasi'} &bull; NPSN{' '}
                  <span className="font-mono">{previewData.schoolIdentity.npsn}</span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Endpoint: <code className="font-mono">{previewData.endpointUsed}</code> &bull;{' '}
                  {previewData.pagesFetched} halaman ({previewData.paginationStoppedReason})
                </p>
              </div>
              <Badge variant={previewData.canApplyNow ? 'success' : 'danger'}>
                {previewData.canApplyNow
                  ? 'Aman untuk Apply (0 CBT Aktif)'
                  : `${previewData.activeCbtSessionsCount} Ujian CBT IN_PROGRESS`}
              </Badge>
            </div>

            {!previewData.canApplyNow && (
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Tombol Apply Dinonaktifkan Sementara (Proteksi CBT Aktif)</p>
                  <p className="mt-0.5">
                    Terdapat {previewData.activeCbtSessionsCount} peserta didik yang sedang mengerjakan ujian (IN_PROGRESS). Tunggu seluruh sesi ujian selesai sebelum menerapkan perubahan data master.
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[11px] text-slate-500">Total Sumber</p>
                <p className="text-base font-bold font-mono text-slate-900">{previewData.counts.totalSource}</p>
              </div>
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                <p className="text-[11px] text-blue-700">Baru / Perbarui</p>
                <p className="text-base font-bold font-mono text-blue-900">
                  +{previewData.counts.toCreate} / ~{previewData.counts.toUpdate}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-[11px] text-emerald-700">Akun Otomatis Baru</p>
                <p className="text-base font-bold font-mono text-emerald-900">
                  +{previewData.counts.toCreateAccounts}
                </p>
                {previewData.counts.nonTeachingGtkSkipped > 0 && (
                  <p className="text-[10px] text-emerald-800">
                    Tendik non-ajar: {previewData.counts.nonTeachingGtkSkipped}
                  </p>
                )}
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                <p className="text-[11px] text-rose-700">Konflik / Hilang</p>
                <p className="text-base font-bold font-mono text-rose-900">
                  {previewData.counts.conflicts} / {previewData.counts.missingInDapodik}
                </p>
              </div>
            </div>

            {previewData.entityType === 'ROMBELS' && (
              <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 flex flex-wrap gap-4">
                <span>Jurusan baru: <strong>{previewData.counts.departmentsToCreate ?? 0}</strong></span>
                <span>Mapel aktif baru/update: <strong>+{previewData.counts.subjectsToCreate ?? 0} / ~{previewData.counts.subjectsToUpdate ?? 0}</strong></span>
                <span>Nested anggota_rombel: <strong>{previewData.counts.nestedRombelMembers ?? 0}</strong></span>
                <span>Nested pembelajaran: <strong>{previewData.counts.nestedPembelajaran ?? 0}</strong></span>
              </div>
            )}

            {previewData.policyNotices.length > 0 && (
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-blue-900 space-y-1">
                {previewData.policyNotices.map((n, idx) => (
                  <p key={idx} className="leading-relaxed">&bull; {n}</p>
                ))}
              </div>
            )}

            {previewData.sampleItems.length > 0 && (
              <div className="space-y-1.5">
                <p className="font-bold text-slate-800">
                  Sampel Rencana Perubahan ({previewData.sampleItems.length} baris pertama)
                </p>
                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2 px-3">Label / Nama</th>
                        <th className="py-2 px-3">Kunci Sekunder</th>
                        <th className="py-2 px-3">Aksi</th>
                        <th className="py-2 px-3">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {previewData.sampleItems.map((row) => (
                        <tr key={row.dapodikId}>
                          <td className="py-2 px-3 font-semibold text-slate-800">{row.label}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{row.secondaryKey || '-'}</td>
                          <td className="py-2 px-3">{renderActionBadge(row.action)}</td>
                          <td className="py-2 px-3 text-slate-600">{row.note || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-slate-700 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={createAutoBackup}
                  onChange={(e) => setCreateAutoBackup(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Buat Auto-Backup database sebelum Apply (Direkomendasikan)</span>
              </label>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => setPreviewData(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={applying || !previewData.canApplyNow}
                  onClick={handleConfirmApply}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {applying ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : !previewData.canApplyNow ? (
                    <Lock className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>{applying ? 'Menerapkan...' : 'Terapkan Sinkronisasi (Apply)'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
