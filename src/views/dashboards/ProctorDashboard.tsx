import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAppSettings } from '../../context/AppSettingsContext';
import { StatCard } from '../../components/common/StatCard';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { useToast } from '../../context/ToastContext';
import { Activity, Users, ShieldAlert, KeyRound, RefreshCw, Clock } from 'lucide-react';

export const ProctorDashboard: React.FC<{ onNavigate: (view: string) => void }> = ({ onNavigate }) => {
  const { applicationName } = useAppSettings();
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState<number | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const sch = await api.getExamSchedules();
      setSchedules(sch);
    } catch {
      // Ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRefreshToken = async (scheduleId: number) => {
    try {
      setRefreshing(scheduleId);
      const res = await api.refreshToken(scheduleId);
      toastSuccess('Token Diperbarui', `Token baru: ${res.token}`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Rilis Token', err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard Pengawas Lab" subtitle="Memuat status ruang ujian..." />
        <LoadingSkeleton count={3} height="h-28" />
      </div>
    );
  }

  const totalActive = schedules.reduce((acc, s) => acc + (s.active_participants || 0), 0);
  const totalCompleted = schedules.reduce((acc, s) => acc + (s.completed_participants || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Pengawas Lab (Proktor)"
        subtitle={`${applicationName} • Pengawasan Waktu Nyata, Rilis Token Ujian & Penanganan Sesi`}
        breadcrumb={['Home', 'Pengawas']}
        action={
          <button
            onClick={() => onNavigate('proctor-monitor')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
          >
            <Activity className="w-4 h-4" />
            <span>Buka Monitoring Lab Lengkap</span>
          </button>
        }
      />

      {/* Proctor Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Sedang Mengerjakan" value={totalActive} subtitle="Peserta aktif di lab" icon={Activity} color="cyan" trend="Real-time Online" />
        <StatCard title="Peserta Selesai" value={totalCompleted} subtitle="Jawaban tersubmit" icon={Users} color="emerald" trend="Nilai tersimpan" />
        <StatCard title="Peringatan Tab Blur" value={0} subtitle="Kehilangan fokus jendela" icon={ShieldAlert} color="amber" trend="Anti-Cheat System" />
        <StatCard title="Paket Ujian Terbuka" value={schedules.length} subtitle="Sesi lab aktif" icon={Clock} color="blue" trend="Token Validated" />
      </div>

      {/* Live Exam Room & Token Cards */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
        <h3 className="text-base font-bold text-slate-900 mb-1">Rilis Token & Kontrol Ruang Ujian</h3>
        <p className="text-xs text-slate-500 mb-4">Pengawas dapat merilis ulang token ujian 6 karakter alfanumerik kapan saja</p>

        <div className="space-y-3">
          {schedules.map((sched) => (
            <div
              key={sched.id}
              className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div>
                <span className="text-[10px] font-mono font-bold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded">
                  {sched.code}
                </span>
                <h4 className="text-sm font-bold text-slate-800 mt-1">{sched.title}</h4>
                <div className="flex items-center gap-3 text-xs text-slate-500 mt-1">
                  <span>Mata Pelajaran: <b>{sched.subject_name}</b></span>
                  <span>&bull;</span>
                  <span>Durasi: <b>{sched.duration_minutes} Menit</b></span>
                  <span>&bull;</span>
                  <span>Aktif di Lab: <b className="text-cyan-700">{sched.active_participants || 0} Siswa</b></span>
                </div>
              </div>

              {/* Token & Action Box */}
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Token Sesi</span>
                  <span className="text-lg font-black font-mono tracking-widest text-blue-700 bg-white px-3 py-1 rounded-lg border border-slate-200 shadow-xs inline-block">
                    {sched.current_token}
                  </span>
                </div>
                <button
                  onClick={() => handleRefreshToken(sched.id)}
                  disabled={refreshing === sched.id}
                  className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  title="Generate Token Baru"
                >
                  <RefreshCw className={`w-4 h-4 text-cyan-600 ${refreshing === sched.id ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Rilis Token</span>
                </button>
                <button
                  onClick={() => onNavigate('proctor-monitor')}
                  className="px-3.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Activity className="w-4 h-4" />
                  <span>Pantau Peserta</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
