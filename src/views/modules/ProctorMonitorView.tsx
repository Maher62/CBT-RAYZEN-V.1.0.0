import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { ProctorLiveSession, ExamScheduleItem } from '../../types';
import {
  Activity,
  RefreshCw,
  Unlock,
  PlusCircle,
  CheckCircle,
  Clock,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  Eye,
  History,
  Lock
} from 'lucide-react';

export const ProctorMonitorView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [selectedScheduleId, setSelectedScheduleId] = useState<number>(0);
  const [sessions, setSessions] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  // Violation Audit Modal
  const [violationModalOpen, setViolationModalOpen] = useState(false);
  const [selectedStudentName, setSelectedStudentName] = useState('');
  const [studentViolations, setStudentViolations] = useState<any[]>([]);
  const [loadingViolations, setLoadingViolations] = useState(false);

  // Force Submit Confirmation Modal
  const [forceSubmitTarget, setForceSubmitTarget] = useState<any | null>(null);

  const loadData = async (schedId?: number) => {
    try {
      const sch = await api.getExamSchedules();
      setSchedules(sch);
      const activeId =
        schedId ||
        (selectedScheduleId > 0 && sch.some((s) => s.id === selectedScheduleId)
          ? selectedScheduleId
          : sch[0]?.id || 0);
      if (activeId !== selectedScheduleId) {
        setSelectedScheduleId(activeId);
        return;
      }
      const sess = activeId ? await api.getProctorMonitor(activeId).catch(() => []) : [];
      setSessions(sess);
    } catch (err: unknown) {
      toastError('Gagal Memuat Monitor', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedScheduleId]);

  // Periodic polling every 8s if autoRefresh is enabled
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      if (selectedScheduleId) {
        api.getProctorMonitor(selectedScheduleId).then(setSessions).catch(() => {});
      }
    }, 8000);
    return () => clearInterval(interval);
  }, [autoRefresh, selectedScheduleId]);

  const handleProctorAction = async (sessionId: number, action: string, extraMinutes?: number) => {
    try {
      if (action === 'ADD_TIME') {
        await api.proctorAddTime(sessionId, extraMinutes || 5);
        toastSuccess('Waktu Ditambahkan', `Berhasil menambahkan ${extraMinutes || 5} menit.`);
      } else if (action === 'UNLOCK') {
        await api.proctorUnlock(sessionId);
        toastSuccess('Kunci Dibuka', 'Sesi peserta berhasil diaktifkan kembali.');
      } else if (action === 'FORCE_SUBMIT') {
        await api.proctorForceSubmit(sessionId);
        toastSuccess('Sesi Diakhiri', 'Ujian telah diakhiri dan dinilai.');
      } else {
        await api.resetProctorSession(sessionId, action, extraMinutes);
        toastSuccess('Aksi Berhasil', `Pengawas menjalankan: ${action}`);
      }
      const updated = await api.getProctorMonitor(selectedScheduleId);
      setSessions(updated);
    } catch (err: unknown) {
      toastError('Gagal Menjalankan Aksi', err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenViolations = async (ses: any) => {
    setSelectedStudentName(ses.student_name);
    setViolationModalOpen(true);
    setLoadingViolations(true);
    try {
      const allViolations = await api.getViolations(selectedScheduleId);
      const filtered = allViolations.filter((v: any) => v.student_id === ses.student_id);
      setStudentViolations(filtered);
    } catch (err: unknown) {
      toastError('Gagal Mengambil Riwayat', err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingViolations(false);
    }
  };

  const getStatusBadge = (status: string, isLocked: number, autoSubmitted: number) => {
    if (isLocked === 1) return <Badge variant="danger">Terkunci (Anti-Cheat)</Badge>;
    if (status === 'SUBMITTED' && autoSubmitted === 1) return <Badge variant="warning">Selesai (Auto-Submit)</Badge>;
    switch (status) {
      case 'IN_PROGRESS':
        return <Badge variant="cyan">Sedang Mengerjakan</Badge>;
      case 'SUBMITTED':
        return <Badge variant="success">Selesai Dikirim</Badge>;
      case 'BLOCKED':
        return <Badge variant="danger">Diblokir</Badge>;
      default:
        return <Badge variant="neutral">Belum Masuk</Badge>;
    }
  };

  const formatRemaining = (seconds: number | null) => {
    if (seconds === null || seconds === undefined) return '-';
    if (seconds <= 0) return '00:00 (Habis)';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const currentSchedule = schedules.find((s) => s.id === selectedScheduleId);

  // Summary Metrics
  const totalEntered = sessions.length;
  const inProgress = sessions.filter((s) => s.status === 'IN_PROGRESS' && s.is_locked === 0).length;
  const completed = sessions.filter((s) => s.status === 'SUBMITTED').length;
  const lockedCount = sessions.filter((s) => s.is_locked === 1).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Monitoring Pengawasan Lab Waktu Nyata"
        subtitle="Pemantauan live integritas LAN, timer server, audit peringatan anti-cheat, dan kontrol darurat"
        breadcrumb={['Pengawas', 'Monitoring Lab']}
        action={
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-white px-3 py-2 rounded-xl border border-slate-200 cursor-pointer shadow-xs">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              <span>Auto-refresh (8s)</span>
            </label>
            <button
              onClick={() => {
                setRefreshing(true);
                loadData();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
          </div>
        }
      />

      {/* Stats Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <span className="text-xs text-slate-500 font-semibold uppercase block">Total Peserta Sesi</span>
          <span className="text-2xl font-black text-slate-800 mt-1 block">{totalEntered}</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-cyan-200 bg-cyan-50/20 shadow-xs">
          <span className="text-xs text-cyan-700 font-semibold uppercase block">Sedang Mengerjakan</span>
          <span className="text-2xl font-black text-cyan-600 mt-1 block">{inProgress}</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-emerald-200 bg-emerald-50/20 shadow-xs">
          <span className="text-xs text-emerald-700 font-semibold uppercase block">Selesai / Terkirim</span>
          <span className="text-2xl font-black text-emerald-600 mt-1 block">{completed}</span>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-rose-200 bg-rose-50/20 shadow-xs">
          <span className="text-xs text-rose-700 font-semibold uppercase block">Terkunci / Pelanggaran</span>
          <span className="text-2xl font-black text-rose-600 mt-1 block">{lockedCount}</span>
        </div>
      </div>

      {/* Select Schedule Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
            Pilih Paket Ujian yang Dipantau:
          </label>
          <select
            value={selectedScheduleId}
            onChange={(e) => setSelectedScheduleId(Number(e.target.value))}
            disabled={schedules.length === 0}
            className="text-sm font-bold text-slate-800 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:outline-none focus:border-blue-500"
          >
            {schedules.length === 0 ? (
              <option value={0}>Belum ada jadwal ujian</option>
            ) : (
              schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.code}) - Token: {s.current_token}
                </option>
              ))
            )}
          </select>
        </div>

        {currentSchedule && (
          <div className="flex items-center gap-3 text-xs bg-blue-50/70 p-3 rounded-xl border border-blue-100">
            <div>
              <span className="text-[10px] text-blue-600 font-bold uppercase block">Token Ujian Aktif</span>
              <span className="text-base font-black font-mono text-blue-800 tracking-wider">
                {currentSchedule.current_token}
              </span>
            </div>
            <div className="border-l border-blue-200 pl-3">
              <span className="text-[10px] text-blue-600 font-bold uppercase block">Durasi Sesi</span>
              <span className="text-sm font-bold text-slate-700">{currentSchedule.duration_minutes} Menit</span>
            </div>
          </div>
        )}
      </div>

      {/* Live Monitor Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={5} height="h-12" />
          </div>
        ) : sessions.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <Activity className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700">Belum ada peserta yang memulai sesi pada jadwal ujian ini.</p>
            <p className="text-slate-400 mt-1">Pastikan token telah dibagikan dan peserta telah login di komputernya.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Nama Peserta / NIS</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Kemajuan Jawaban</th>
                  <th className="py-3 px-4">Sisa Waktu</th>
                  <th className="py-3 px-4">Integritas / Anti-Cheat</th>
                  <th className="py-3 px-4">Status Sesi</th>
                  <th className="py-3 px-4 text-center">Tindakan Pengawas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((ses) => {
                  const warnings = ses.warning_count || 0;
                  return (
                    <tr key={ses.session_id} className={`hover:bg-slate-50/70 transition-colors ${ses.is_locked ? 'bg-rose-50/40' : ''}`}>
                      <td className="py-3 px-4">
                        <span className="font-bold text-slate-900 block">{ses.student_name}</span>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="font-mono text-[10px] text-slate-400 font-normal">NIS: {ses.nis}</span>
                          {ses.ip_address && (
                            <span className="font-mono text-[9px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded">
                              {ses.ip_address}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-700">{ses.class_name}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className="h-full bg-cyan-500 rounded-full transition-all"
                              style={{
                                width: `${ses.total_questions > 0 ? (ses.answered_count / ses.total_questions) * 100 : 0}%`
                              }}
                            />
                          </div>
                          <span className="font-mono font-bold text-slate-700">
                            {ses.answered_count}/{ses.total_questions}
                          </span>
                        </div>
                        {ses.doubtful_count > 0 && (
                          <span className="text-[10px] text-amber-600 font-semibold mt-0.5 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> {ses.doubtful_count} Ragu
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-700">
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-cyan-600" />
                          {formatRemaining(ses.remaining_seconds)}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          {warnings === 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <ShieldCheck className="w-3 h-3 text-emerald-600" /> Bersih (0)
                            </span>
                          ) : (
                            <button
                              onClick={() => handleOpenViolations(ses)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer ${
                                warnings >= 3
                                  ? 'bg-rose-100 text-rose-800 border-rose-300 animate-pulse'
                                  : 'bg-amber-100 text-amber-800 border-amber-300'
                              }`}
                            >
                              <ShieldAlert className="w-3 h-3" />
                              <span>{warnings} Peringatan</span>
                            </button>
                          )}
                          {warnings > 0 && (
                            <button
                              onClick={() => handleOpenViolations(ses)}
                              className="text-slate-400 hover:text-blue-600 p-1"
                              title="Lihat Log Pelanggaran"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {getStatusBadge(ses.status, ses.is_locked, ses.auto_submitted)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 flex-wrap">
                          {ses.is_locked === 1 && (
                            <button
                              onClick={() => handleProctorAction(ses.session_id, 'UNLOCK')}
                              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 shadow-xs cursor-pointer"
                              title="Buka kunci sesi siswa"
                            >
                              <Unlock className="w-3 h-3" />
                              <span>Buka Kunci</span>
                            </button>
                          )}
                          {ses.status === 'IN_PROGRESS' && (
                            <>
                              <button
                                onClick={() => handleProctorAction(ses.session_id, 'ADD_TIME', 5)}
                                className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 text-[11px] font-semibold flex items-center gap-0.5 cursor-pointer"
                                title="Tambah 5 Menit"
                              >
                                <PlusCircle className="w-3 h-3" />
                                <span>+5m</span>
                              </button>
                              <button
                                onClick={() => handleProctorAction(ses.session_id, 'ADD_TIME', 10)}
                                className="px-2 py-1 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 text-[11px] font-semibold flex items-center gap-0.5 cursor-pointer"
                                title="Tambah 10 Menit"
                              >
                                <PlusCircle className="w-3 h-3" />
                                <span>+10m</span>
                              </button>
                              <button
                                onClick={() => setForceSubmitTarget(ses)}
                                className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 text-[11px] font-semibold flex items-center gap-0.5 cursor-pointer"
                                title="Paksa Selesai"
                              >
                                <CheckCircle className="w-3 h-3" />
                                <span>Paksa Selesai</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Violation History Modal */}
      <Modal
        isOpen={violationModalOpen}
        onClose={() => setViolationModalOpen(false)}
        title={`Riwayat Audit Pelanggaran: ${selectedStudentName}`}
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Catatan kronologis aktivitas tidak wajar atau perpindahan jendela yang terekam secara otomatis oleh server:
          </p>

          {loadingViolations ? (
            <LoadingSkeleton count={3} height="h-10" />
          ) : studentViolations.length === 0 ? (
            <div className="p-6 text-center text-slate-400 text-xs">
              <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">Tidak ada riwayat pelanggaran tercatat.</p>
              <p className="text-slate-400 mt-0.5">Peserta mengerjakan ujian dengan tertib dan fokus.</p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 text-xs">
              {studentViolations.map((v) => (
                <div key={v.id} className="p-3 flex items-start justify-between gap-3 bg-slate-50/50">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded font-mono font-bold text-[10px] ${
                        v.severity === 'CRITICAL'
                          ? 'bg-rose-600 text-white'
                          : v.severity === 'WARNING'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}>
                        {v.event_type}
                      </span>
                      <span className="font-semibold text-slate-800">{v.details}</span>
                    </div>
                    {v.ip_address && (
                      <span className="text-[10px] text-slate-400 font-mono block">IP Address: {v.ip_address}</span>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                    {new Date(v.created_at).toLocaleTimeString('id-ID')}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              onClick={() => setViolationModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-semibold hover:bg-slate-700 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>

      {/* Force Submit Confirmation Modal */}
      <Modal
        isOpen={Boolean(forceSubmitTarget)}
        onClose={() => setForceSubmitTarget(null)}
        title="Konfirmasi Paksa Selesai Ujian"
        maxWidth="sm"
      >
        {forceSubmitTarget && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
              <p className="font-bold text-rose-900">Akhiri Sesi Peserta: {forceSubmitTarget.student_name}</p>
              <p className="mt-1 leading-relaxed text-[11px]">
                Ujian akan langsung diakhiri oleh pengawas dan seluruh jawaban tersimpan akan langsung dihitung nilainya.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setForceSubmitTarget(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = forceSubmitTarget.session_id;
                  setForceSubmitTarget(null);
                  await handleProctorAction(targetId, 'FORCE_SUBMIT');
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                Ya, Paksa Selesai
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
