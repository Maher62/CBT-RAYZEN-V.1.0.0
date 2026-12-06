import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAppSettings } from '../../context/AppSettingsContext';
import { StatCard } from '../../components/common/StatCard';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { Users, School, BookOpen, CalendarCheck, FileQuestion, Activity, PlusCircle } from 'lucide-react';

export const OperatorDashboard: React.FC<{ onNavigate: (view: string) => void }> = ({ onNavigate }) => {
  const { applicationName, schoolName } = useAppSettings();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    students: [] as any[],
    classes: [] as any[],
    schedules: [] as any[],
    banks: [] as any[]
  });

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const [students, classes, schedules, banks] = await Promise.all([
          api.getStudents().catch(() => []),
          api.getClasses().catch(() => []),
          api.getExamSchedules().catch(() => []),
          api.getQuestionBanks().catch(() => [])
        ]);
        setData({ students, classes, schedules, banks });
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard Operator TKA" subtitle="Memuat data operasional..." />
        <LoadingSkeleton count={3} height="h-28" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Operator"
        subtitle={`${applicationName} • Panel Operasional Data Peserta & Penjadwalan Lab (${schoolName})`}
        breadcrumb={['Home', 'Operator']}
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => onNavigate('exam-schedules')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Buat Jadwal Baru</span>
            </button>
            <button
              onClick={() => onNavigate('students')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <Users className="w-4 h-4" />
              <span>Kelola Peserta</span>
            </button>
          </div>
        }
      />

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Data Peserta Didik" value={data.students.length} subtitle="Siswa terverifikasi" icon={Users} color="blue" />
        <StatCard title="Rombongan Belajar" value={data.classes.length} subtitle="Kelas aktif SMK" icon={School} color="cyan" />
        <StatCard title="Bank Soal Terdaftar" value={data.banks.length} subtitle="Siap diujikan" icon={FileQuestion} color="indigo" />
        <StatCard title="Paket Ujian Aktif" value={data.schedules.length} subtitle="Jadwal tersinkronisasi" icon={CalendarCheck} color="emerald" />
      </div>

      {/* Operational Summary */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
        <h3 className="text-base font-bold text-slate-900 mb-1">Status Kesiapan Sesi Ujian</h3>
        <p className="text-xs text-slate-500 mb-4">Pastikan data kelas dan token telah diverifikasi sebelum jam ujian dimulai</p>

        <div className="divide-y divide-slate-100">
          {data.schedules.map((sched) => (
            <div key={sched.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-800">{sched.title}</h4>
                <div className="flex items-center gap-3 text-xs text-slate-500 mt-1">
                  <span>Mata Pelajaran: <b>{sched.subject_name}</b></span>
                  <span>&bull;</span>
                  <span>Durasi: <b>{sched.duration_minutes} Menit</b></span>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-slate-100 font-bold text-slate-800 border">
                  Token: {sched.current_token}
                </span>
                <Badge variant={sched.is_active ? 'success' : 'neutral'}>
                  {sched.is_active ? 'Siap' : 'Nonaktif'}
                </Badge>
                <button
                  onClick={() => onNavigate('proctor-monitor')}
                  className="px-3 py-1.5 rounded-lg bg-cyan-50 text-cyan-700 hover:bg-cyan-100 text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Pantau</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
