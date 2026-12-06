import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { ExamScheduleItem } from '../../types';
import { KeyRound, RefreshCw, Copy, Maximize2, X } from 'lucide-react';

export const ExamTokensView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [refreshingId, setRefreshingId] = useState<number | null>(null);
  const [spotlightSchedule, setSpotlightSchedule] = useState<ExamScheduleItem | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const data = await api.getExamSchedules();
      setSchedules(data);
    } catch (err: unknown) {
      toastError('Gagal Memuat Token', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRefreshToken = async (schedule: ExamScheduleItem) => {
    setRefreshingId(schedule.id);
    try {
      const res = await api.refreshToken(schedule.id);
      toastSuccess('Token Diperbarui', `Token baru untuk ${schedule.title}: ${res.token}`);
      await loadData();
      if (spotlightSchedule?.id === schedule.id) {
        setSpotlightSchedule({ ...schedule, current_token: res.token });
      }
    } catch (err: unknown) {
      toastError('Gagal Rotasi Token', err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshingId(null);
    }
  };

  const handleCopy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      toastSuccess('Disalin', `Token "${token}" disalin ke clipboard.`);
    } catch {
      toastError('Gagal Menyalin', 'Clipboard tidak tersedia di browser ini.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Token Ujian CBT"
        subtitle="Pantau, tampilkan di layar ruang ujian, dan rotasi token masuk peserta secara real-time"
        breadcrumb={['Data Ujian', 'Token']}
        action={
          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Muat Ulang</span>
          </button>
        }
      />

      {loading ? (
        <LoadingSkeleton count={4} />
      ) : schedules.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
          <KeyRound className="w-10 h-10 mx-auto mb-2 opacity-40" />
          Belum ada jadwal ujian yang memiliki token.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {schedules.map((s) => (
            <div
              key={s.id}
              className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] font-bold text-slate-500">{s.code}</span>
                    <h3 className="text-sm font-bold text-slate-900 mt-0.5">{s.title}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">{s.subject_name || '-'}</p>
                  </div>
                  <Badge variant={s.is_active ? 'success' : s.approval_status === 'approved' ? 'info' : 'neutral'}>
                    {s.is_active ? 'Aktif' : s.approval_status === 'approved' ? 'Disetujui' : 'Nonaktif'}
                  </Badge>
                </div>

                <div className="mt-4 p-4 rounded-xl bg-slate-900 text-white text-center">
                  <p className="text-[10px] uppercase tracking-widest text-slate-400 font-bold">Token Akses Ujian</p>
                  <p className="text-3xl font-black font-mono tracking-[0.25em] text-cyan-300 mt-1 select-all">
                    {s.current_token || '------'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1.5 font-mono">
                    {s.start_time} • {s.duration_minutes} menit
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleCopy(s.current_token || '')}
                  disabled={!s.current_token}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Salin</span>
                </button>
                <button
                  onClick={() => setSpotlightSchedule(s)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                  title="Tampilkan Layar Penuh untuk Proyektor"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleRefreshToken(s)}
                  disabled={refreshingId === s.id}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshingId === s.id ? 'animate-spin' : ''}`} />
                  <span>Rotasi Token</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Spotlight Projector View */}
      {spotlightSchedule && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 flex flex-col items-center justify-center p-6 text-white">
          <button
            onClick={() => setSpotlightSchedule(null)}
            className="absolute top-6 right-6 p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Tutup tampilan proyektor"
          >
            <X className="w-6 h-6" />
          </button>
          <p className="text-sm font-bold uppercase tracking-[0.2em] text-cyan-400">TOKEN UJIAN AKTIF</p>
          <h2 className="text-2xl sm:text-3xl font-black mt-2 text-center">{spotlightSchedule.title}</h2>
          <p className="text-slate-400 text-sm mt-1">
            {spotlightSchedule.subject_name} • Durasi {spotlightSchedule.duration_minutes} Menit
          </p>
          <div className="mt-8 px-12 py-8 rounded-3xl bg-slate-900 border border-cyan-500/30">
            <p className="text-6xl sm:text-8xl font-black font-mono tracking-[0.3em] text-cyan-300 select-all">
              {spotlightSchedule.current_token}
            </p>
          </div>
          <button
            onClick={() => handleRefreshToken(spotlightSchedule)}
            className="mt-8 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-sm font-bold cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Buat Token Baru</span>
          </button>
        </div>
      )}
    </div>
  );
};
