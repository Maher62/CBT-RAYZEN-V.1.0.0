import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { SystemStats, ResetPreview, ResetResult } from '../../types';
import {
  AlertTriangle,
  RotateCcw,
  ShieldAlert,
  Database,
  CheckCircle2,
  FileSpreadsheet,
  Trash2,
  RefreshCw,
  Calendar,
  Users,
  BookOpen,
  Archive,
  Clock,
  ShieldCheck,
  Loader2,
  Link2
} from 'lucide-react';

interface ResetOptionCard {
  resetType: 'EXAM_DATA' | 'SCHEDULES_SESSIONS' | 'OPERATIONAL_DATA' | 'TOTAL_SYSTEM';
  code: 'A' | 'B' | 'C' | 'D';
  title: string;
  badge: string;
  badgeColor: string;
  description: string;
  requiredConfirmation: string;
  cleared: string[];
  preserved: string[];
}

function generateIdempotencyKey(resetType: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `reset-${resetType.toLowerCase()}-${crypto.randomUUID()}`;
  }
  return `reset-${resetType.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const SystemResetView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [selectedOption, setSelectedOption] = useState<ResetOptionCard | null>(null);
  const [preview, setPreview] = useState<ResetPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [resultModalOpen, setResultModalOpen] = useState(false);
  const [resultData, setResultData] = useState<(ResetResult & { optionTitle: string; optionCode: string }) | null>(null);

  // Live System Statistics State
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);

  const loadStats = async () => {
    try {
      setStatsLoading(true);
      const data = await api.getSystemStats();
      setStats(data);
    } catch {
      // Non-blocking error for stats
    } finally {
      setStatsLoading(false);
    }
  };

  useEffect(() => {
    loadStats();
  }, []);

  const resetOptions: ResetOptionCard[] = [
    {
      resetType: 'EXAM_DATA',
      code: 'A',
      title: 'Reset Data Hasil Ujian Saja',
      badge: 'Direkomendasikan Pasca Simulasi',
      badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
      description: 'Menghapus seluruh jawaban peserta, hasil nilai, sesi ujian, log aktivitas ujian, dan pelanggaran ujian tanpa menyentuh jadwal, bank soal, atau master data.',
      requiredConfirmation: 'RESET HASIL',
      cleared: [
        'Jawaban siswa (student_answers)',
        'Hasil & rekap nilai (exam_results)',
        'Sesi ujian peserta (exam_sessions)',
        'Log aktivitas ujian (exam_logs)',
        'Catatan pelanggaran ujian (exam_violations)'
      ],
      preserved: [
        'Jadwal & Paket Ujian (exam_schedules, exam_packages)',
        'Bank Soal & seluruh butir soal',
        'Peserta didik, kelas/rombel, jurusan & mapel',
        'Seluruh akun (Admin, Operator, Guru, Pengawas, Siswa)',
        'Identitas sekolah & konfigurasi Dapodik'
      ]
    },
    {
      resetType: 'SCHEDULES_SESSIONS',
      code: 'B',
      title: 'Reset Jadwal, Sesi & Hasil Ujian',
      badge: 'Persiapan Ujian / Semester Baru',
      badgeColor: 'bg-orange-100 text-orange-800 border-orange-300',
      description: 'Menghapus seluruh jadwal ujian, paket ujian, token rilis, sesi peserta, jawaban, hasil nilai, log ujian, dan pelanggaran tanpa menyentuh Bank Soal atau data sekolah.',
      requiredConfirmation: 'RESET JADWAL',
      cleared: [
        'Jadwal ujian & token rilis (exam_schedules)',
        'Paket ujian (exam_packages)',
        'Sesi ujian peserta (exam_sessions)',
        'Jawaban siswa & hasil nilai (student_answers, exam_results)',
        'Log aktivitas ujian & pelanggaran (exam_logs, exam_violations)'
      ],
      preserved: [
        'Bank Soal & seluruh butir/opsi soal (TETAP UTUH)',
        'Data Peserta Didik, Kelas/Rombel & Akun Siswa',
        'Mata Pelajaran, Jurusan SMK, Guru & Pengawas',
        'Seluruh akun pengguna (Admin, Operator, Guru, Pengawas, Siswa)',
        'Identitas sekolah & data integrasi Dapodik'
      ]
    },
    {
      resetType: 'OPERATIONAL_DATA',
      code: 'C',
      title: 'Reset Data Operasional & Siswa',
      badge: 'Peralihan Tahun Ajaran Baru',
      badgeColor: 'bg-rose-100 text-rose-800 border-rose-300',
      description: 'Menghapus data peserta didik, akun login siswa, kelas/rombel, serta seluruh jadwal dan riwayat ujian sambil tetap melindungi Bank Soal, Guru, Mapel, Jurusan, dan akun staf.',
      requiredConfirmation: 'RESET SISWA',
      cleared: [
        'Data Peserta Didik & akun login khusus Siswa (role peserta)',
        'Data Kelas / Rombel & anggota rombel Dapodik',
        'Jadwal ujian, paket ujian & seluruh riwayat/hasil ujian',
        'Staging & pemetaan Dapodik khusus siswa/rombel'
      ],
      preserved: [
        'Bank Soal & seluruh butir/opsi soal (TETAP UTUH)',
        'Jurusan (departments) & Mata Pelajaran (subjects)',
        'Data Guru & Pengawas beserta akun login staf',
        'Akun Administrator & Operator Sekolah',
        'Identitas sekolah, konfigurasi Dapodik & log audit'
      ]
    },
    {
      resetType: 'TOTAL_SYSTEM',
      code: 'D',
      title: 'Reset Total (Factory Reset Default)',
      badge: 'Tindakan Kritis / Sangat Berbahaya',
      badgeColor: 'bg-red-200 text-red-900 border-red-400',
      description: 'Membersihkan seluruh data operasional, master akademik, bank soal, akun pengguna selain 1 Super Administrator, serta riwayat ujian untuk kembali ke kondisi bersih.',
      requiredConfirmation: 'RESET TOTAL',
      cleared: [
        'Seluruh siswa, kelas, jurusan, mapel, guru & pengawas',
        'Seluruh bank soal, butir soal, paket & jadwal ujian',
        'Seluruh sesi, jawaban, hasil nilai, log ujian & log audit',
        'Seluruh akun selain 1 Super Administrator utama & data sinkronisasi Dapodik'
      ],
      preserved: [
        '1 Akun Super Administrator Utama (tetap dapat login)',
        'Pengaturan Sekolah & Nama Aplikasi (school_settings)',
        'Konfigurasi koneksi Dapodik tersimpan (dapodik_configs)'
      ]
    }
  ];

  const loadPreviewForOption = async (opt: ResetOptionCard) => {
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const data = await api.getResetPreview(opt.resetType);
      setPreview(data);
    } catch (err: unknown) {
      setPreviewError(err instanceof Error ? err.message : 'Gagal memuat ringkasan data reset.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleOpenConfirm = (opt: ResetOptionCard) => {
    setSelectedOption(opt);
    setConfirmText('');
    setLoading(false);
    setIdempotencyKey(generateIdempotencyKey(opt.resetType));
    setModalOpen(true);
    void loadPreviewForOption(opt);
  };

  const handleCloseConfirmModal = () => {
    if (loading) return;
    setModalOpen(false);
    setConfirmText('');
    setSelectedOption(null);
    setPreview(null);
    setPreviewError(null);
    setIdempotencyKey('');
    setLoading(false);
  };

  const handleCloseResultModal = () => {
    setResultModalOpen(false);
    setResultData(null);
    setSelectedOption(null);
    setPreview(null);
    setConfirmText('');
    setIdempotencyKey('');
    setLoading(false);
    loadStats();
  };

  const expectedPhrase = (preview?.requiredConfirmation || selectedOption?.requiredConfirmation || 'RESET DATA').toUpperCase();
  const isOptionD = selectedOption?.code === 'D';
  const isConfirmed = Boolean(preview && !previewLoading && !previewError && confirmText.trim().toUpperCase() === expectedPhrase);

  const handleExecuteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOption || !preview || loading) return;

    const normalizedConfirmation = confirmText.trim().toUpperCase();
    if (normalizedConfirmation !== expectedPhrase) {
      toastError('Konfirmasi Tidak Sesuai', `Ketik frasa "${expectedPhrase}" secara persis untuk melanjutkan.`);
      return;
    }

    setLoading(true);
    try {
      const res = await api.executeSystemReset({
        resetType: selectedOption.resetType,
        confirmationText: normalizedConfirmation,
        idempotencyKey
      });

      setResultData({
        ...res,
        optionTitle: selectedOption.title,
        optionCode: selectedOption.code
      });
      setModalOpen(false);
      setConfirmText('');
      setPreview(null);
      setResultModalOpen(true);

      toastSuccess(
        `Opsi ${selectedOption.code} Berhasil Dieksekusi`,
        res.message || 'Sistem berhasil dibersihkan sesuai cakupan yang dipilih.'
      );
      await loadStats();
    } catch (err: unknown) {
      toastError('Gagal Mengeksekusi Reset', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reset Data & Persiapan Ujian Baru"
        subtitle="Modul pembersihan data terisolasi per cakupan dengan pratinjau record aktual, validasi Foreign Key, dan auto-backup terverifikasi"
        breadcrumb={['Pengaturan', 'Reset Sistem']}
        action={
          <button
            onClick={loadStats}
            disabled={statsLoading}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-all cursor-pointer shadow-xs"
            title="Segarkan data statistik sistem"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-blue-600 ${statsLoading ? 'animate-spin' : ''}`} />
            <span>Segarkan Status Sistem</span>
          </button>
        }
      />

      {/* Live System Status Overview */}
      {stats && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 mb-4">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-600" />
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Status Data Operasional Saat Ini
              </h3>
            </div>
            <span className="text-[11px] text-slate-400">
              {stats.lastBackupDate
                ? `Cadangan Terakhir: ${new Date(stats.lastBackupDate).toLocaleString('id-ID')}`
                : 'Belum ada cadangan dibuat'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-400 font-bold uppercase flex items-center gap-1">
                <Users className="w-3 h-3 text-blue-600" /> Siswa / Kelas
              </span>
              <span className="text-base font-black text-slate-900 mt-0.5 block">
                {stats.totalStudents} <span className="text-xs font-semibold text-slate-500">({stats.totalClasses} Kls)</span>
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-400 font-bold uppercase flex items-center gap-1">
                <Calendar className="w-3 h-3 text-indigo-600" /> Jadwal Ujian
              </span>
              <span className="text-base font-black text-slate-900 mt-0.5 block">{stats.totalSchedules}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-400 font-bold uppercase flex items-center gap-1">
                <Clock className="w-3 h-3 text-amber-600" /> Sesi Ujian
              </span>
              <span className="text-base font-black text-slate-900 mt-0.5 block">{stats.totalSessions}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-400 font-bold uppercase flex items-center gap-1">
                <BookOpen className="w-3 h-3 text-emerald-600" /> Bank Soal
              </span>
              <span className="text-base font-black text-slate-900 mt-0.5 block">
                {stats.totalQuestionBanks} <span className="text-xs font-semibold text-slate-500">({stats.totalQuestions} Soal)</span>
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-400 font-bold uppercase flex items-center gap-1">
                <FileSpreadsheet className="w-3 h-3 text-cyan-600" /> Jawaban / Hasil
              </span>
              <span className="text-base font-black text-slate-900 mt-0.5 block">
                {stats.totalAnswers} <span className="text-xs font-semibold text-slate-500">({stats.totalResults})</span>
              </span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-400 font-bold uppercase flex items-center gap-1">
                <Archive className="w-3 h-3 text-violet-600" /> File Backup
              </span>
              <span className="text-base font-black text-slate-900 mt-0.5 block">{stats.totalBackups} Arsip</span>
            </div>
          </div>
        </div>
      )}

      {/* Safety Notice Banner */}
      <div className="p-5 rounded-2xl bg-amber-50 border-2 border-amber-200/90 text-amber-900 shadow-sm flex items-start gap-4">
        <div className="p-2.5 rounded-xl bg-amber-100 border border-amber-200 text-amber-800 shrink-0 mt-0.5">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div className="space-y-1 text-xs leading-relaxed">
          <h3 className="text-sm font-bold text-amber-950 flex items-center gap-2">
            Protokol Keamanan, Isolasi Cakupan &amp; Auto-Backup Wajib
          </h3>
          <p>
            Setiap opsi reset menjalankan fungsi terpisah dengan batasan tabel yang ketat. Sebelum transaksi dimulai, server <strong>wajib membuat dan memverifikasi cadangan database (.json)</strong> di <code className="font-mono">data/backups/</code>. Jika proses backup gagal atau ditemukan pelanggaran integritas relasi, seluruh operasi dibatalkan (ROLLBACK).
          </p>
        </div>
      </div>

      {/* Option Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {resetOptions.map((opt) => (
          <div
            key={opt.resetType}
            className={`bg-white rounded-2xl border p-5 shadow-sm transition-all flex flex-col justify-between ${
              opt.code === 'D' ? 'border-red-200 hover:border-red-300' : 'border-slate-200/80 hover:border-slate-300'
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`w-7 h-7 rounded-lg text-white font-bold text-xs flex items-center justify-center shrink-0 ${
                      opt.code === 'D' ? 'bg-red-700' : 'bg-slate-900'
                    }`}
                  >
                    {opt.code}
                  </span>
                  <h4 className="font-bold text-slate-900 text-sm">{opt.title}</h4>
                </div>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${opt.badgeColor} shrink-0`}>
                  {opt.badge}
                </span>
              </div>

              <p className="text-xs text-slate-600 mb-4 leading-relaxed">{opt.description}</p>

              {/* Cleared vs Preserved */}
              <div className="space-y-2 mb-4 bg-slate-50 p-3 rounded-xl border border-slate-100 text-[11px]">
                <div>
                  <span className="font-bold text-rose-700 flex items-center gap-1 mb-1">
                    <Trash2 className="w-3.5 h-3.5" /> Data yang akan dihapus:
                  </span>
                  <ul className="list-disc list-inside text-slate-600 space-y-0.5 pl-1">
                    {opt.cleared.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="pt-2 border-t border-slate-200">
                  <span className="font-bold text-emerald-700 flex items-center gap-1 mb-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Data yang tetap dipertahankan:
                  </span>
                  <ul className="list-disc list-inside text-slate-600 space-y-0.5 pl-1">
                    {opt.preserved.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleOpenConfirm(opt)}
              disabled={loading}
              className={`w-full mt-2 py-2.5 px-4 rounded-xl border font-bold text-xs transition-colors cursor-pointer flex items-center justify-center gap-2 ${
                opt.code === 'D'
                  ? 'border-red-300 bg-red-50 hover:bg-red-700 text-red-800 hover:text-white'
                  : 'border-rose-200 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
              <span>Pratinjau &amp; Eksekusi Opsi {opt.code}</span>
            </button>
          </div>
        ))}
      </div>

      {/* Live Preview & Confirmation Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={handleCloseConfirmModal}
        title={`Konfirmasi Keamanan — Opsi ${selectedOption?.code}: ${selectedOption?.title || ''}`}
        maxWidth="2xl"
      >
        <form onSubmit={handleExecuteReset} className="space-y-3 text-xs">
          {previewLoading && (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-500">
              <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
              <p className="font-semibold">Menghitung estimasi record aktual dari database...</p>
            </div>
          )}

          {previewError && !previewLoading && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-2">
              <div className="flex items-center gap-2 font-bold text-rose-900">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span>Gagal Memuat Pratinjau Reset</span>
              </div>
              <p>{previewError}</p>
              {selectedOption && (
                <button
                  type="button"
                  onClick={() => void loadPreviewForOption(selectedOption)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer"
                >
                  Coba Muat Ulang
                </button>
              )}
            </div>
          )}

          {preview && !previewLoading && (
            <div className="space-y-2.5 max-h-[54vh] overflow-y-auto pr-1">
              {/* Warning Banner */}
              <div
                className={`p-3 rounded-xl border ${
                  isOptionD
                    ? 'bg-red-50 border-red-300 text-red-950'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-center gap-2 font-bold mb-0.5">
                  <AlertTriangle className={`w-4 h-4 shrink-0 ${isOptionD ? 'text-red-700' : 'text-rose-600'}`} />
                  <span>{isOptionD ? 'PERINGATAN KRITIS — RESET TOTAL SISTEM!' : `Ringkasan Dampak Opsi ${preview.code}`}</span>
                </div>
                <p className="leading-relaxed">{preview.warningMessage}</p>
              </div>

              {/* Tables to Delete & Live Counts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-rose-200/80">
                    <span className="font-bold text-rose-800 flex items-center gap-1.5">
                      <Trash2 className="w-3.5 h-3.5" /> Akan Dihapus
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white font-bold text-[10px]">
                      Total: {preview.totalRecordsToDelete.toLocaleString('id-ID')} record
                    </span>
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                    {preview.tablesToDelete.map((item) => (
                      <div
                        key={item.table}
                        className="flex items-center justify-between gap-2 py-1 px-2 rounded-lg bg-white border border-rose-100"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate">{item.label}</p>
                          <p className="text-[10px] font-mono text-slate-400 truncate">{item.table}</p>
                        </div>
                        <span
                          className={`font-mono font-bold text-[11px] shrink-0 px-1.5 py-0.5 rounded ${
                            item.count > 0 ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {item.count.toLocaleString('id-ID')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Preserved Categories */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-emerald-200/80">
                    <span className="font-bold text-emerald-800 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5" /> Tetap Dipertahankan
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px]">
                      Dilindungi
                    </span>
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                    {preview.preservedCategories.map((cat) => (
                      <div
                        key={cat.key}
                        className="flex items-center justify-between gap-2 py-1 px-2 rounded-lg bg-white border border-emerald-100"
                      >
                        <span className="font-semibold text-slate-700">{cat.label}</span>
                        {typeof cat.count === 'number' && (
                          <span className="font-mono font-bold text-[11px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0">
                            {cat.count.toLocaleString('id-ID')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Backup & Dapodik Policy */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 flex items-start gap-2 text-slate-700">
                  <Database className="w-4 h-4 text-cyan-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-slate-800">Auto-Backup Wajib &amp; Terverifikasi</p>
                    <p>
                      Disimpan di <code className="font-mono text-blue-700">{preview.backupStatus.backupDirectoryLabel}</code> ({preview.backupStatus.totalExistingBackups} arsip ada). Jika backup gagal, reset otomatis dibatalkan.
                    </p>
                  </div>
                </div>
                <div className="p-2.5 bg-blue-50/70 rounded-xl border border-blue-200 flex items-start gap-2 text-blue-900">
                  <Link2 className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold text-blue-950">Kebijakan Data Dapodik</p>
                    <p>{preview.dapodikPolicy}</p>
                  </div>
                </div>
              </div>

              {/* Explicit Confirmation Input */}
              <div className="pt-0.5">
                <label htmlFor="reset-confirm-input" className="block font-semibold text-slate-700 mb-1">
                  Ketik frasa konfirmasi{' '}
                  <strong className={`font-mono tracking-wider ${isOptionD ? 'text-red-700' : 'text-rose-600'}`}>
                    {expectedPhrase}
                  </strong>{' '}
                  untuk mengeksekusi Opsi {preview.code}:
                </label>
                <input
                  id="reset-confirm-input"
                  type="text"
                  required
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value.toUpperCase())}
                  placeholder={expectedPhrase}
                  autoComplete="off"
                  autoFocus
                  className={`w-full px-3 py-2 rounded-xl border-2 font-mono text-center text-sm font-bold tracking-widest uppercase focus:outline-none ${
                    isOptionD
                      ? 'border-red-300 focus:border-red-700 bg-red-50/30'
                      : 'border-slate-300 focus:border-rose-600'
                  }`}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  {isOptionD
                    ? 'Khusus Opsi D (Factory Reset), frasa RESET TOTAL wajib diketik manual.'
                    : 'Konfirmasi spesifik per opsi untuk mencegah salah pilih cakupan.'}
                </p>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={handleCloseConfirmModal}
              disabled={loading}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Batalkan
            </button>
            <button
              type="submit"
              disabled={loading || !isConfirmed}
              className={`px-5 py-2.5 rounded-xl text-white font-bold cursor-pointer disabled:bg-slate-300 disabled:cursor-not-allowed shadow-md flex items-center gap-2 transition-all ${
                isOptionD
                  ? 'bg-red-700 hover:bg-red-800 shadow-red-700/20'
                  : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/20'
              }`}
            >
              {loading && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>
                {loading
                  ? 'Membuat Backup & Mengeksekusi...'
                  : `Ya, Jalankan Opsi ${selectedOption?.code || ''}`}
              </span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Laporan Hasil Reset Data */}
      <Modal
        isOpen={resultModalOpen}
        onClose={handleCloseResultModal}
        title="Laporan Eksekusi Reset Data Berhasil"
        maxWidth="md"
      >
        {resultData && (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="font-bold text-sm text-emerald-900">
                  Opsi {resultData.optionCode}: {resultData.optionTitle}
                </h4>
                <p className="text-emerald-800 leading-relaxed">
                  {resultData.message || 'Data operasional telah dibersihkan secara aman sesuai opsi yang dipilih.'}
                </p>
              </div>
            </div>

            {resultData.deletedCounts && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Ringkasan Record Dihapus
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-900 text-white font-bold text-[10px]">
                    Total: {(resultData.totalDeleted || 0).toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto">
                  {Object.entries(resultData.deletedCounts).map(([table, count]) => (
                    <div key={table} className="flex items-center justify-between px-2 py-1 rounded bg-white border border-slate-200">
                      <span className="font-mono text-[10px] text-slate-600 truncate">{table}</span>
                      <span className="font-mono font-bold text-[11px] text-slate-900">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Informasi Cadangan Otomatis (Auto-Backup)
              </div>
              <div className="flex items-center gap-2 font-mono text-xs text-blue-700 bg-white p-2 rounded-lg border border-slate-200 truncate">
                <Database className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="truncate">{resultData.backupFilename || 'Cadangan database otomatis'}</span>
              </div>
              {resultData.backupChecksum && (
                <p className="text-[10px] font-mono text-slate-500 truncate">
                  SHA-256: {resultData.backupChecksum}
                </p>
              )}
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Snapshot basis data sebelum reset telah diamankan secara permanen di direktori <code className="font-mono text-slate-700">data/backups/</code> dan dapat dipulihkan kapan saja melalui menu <b>Backup &amp; Restore</b>.
              </p>
            </div>

            <div className="flex justify-end pt-2 border-t">
              <button
                type="button"
                onClick={handleCloseResultModal}
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer shadow-md shadow-blue-600/20"
              >
                Selesai &amp; Tutup Laporan
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
