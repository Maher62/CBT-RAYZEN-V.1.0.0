import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAppSettings } from '../../context/AppSettingsContext';
import { StatCard } from '../../components/common/StatCard';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import {
  Users,
  GraduationCap,
  School,
  FileQuestion,
  CalendarCheck,
  Activity,
  Clock,
  PlayCircle
} from 'lucide-react';

export const AdminDashboard: React.FC<{ onNavigate: (view: string) => void }> = ({ onNavigate }) => {
  const { applicationName, schoolName } = useAppSettings();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    students: 0,
    classes: 0,
    subjects: 0,
    questionBanks: 0,
    schedules: 0,
    activeSessions: 0,
    completedSessions: 0
  });
  const [recentSchedules, setRecentSchedules] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  useEffect(() => {
    async function loadData() {
      try {
        setLoading(true);
        const [students, classes, subjects, banks, schedules, logs] = await Promise.all([
          api.getStudents().catch(() => []),
          api.getClasses().catch(() => []),
          api.getSubjects().catch(() => []),
          api.getQuestionBanks().catch(() => []),
          api.getExamSchedules().catch(() => []),
          api.getAuditLogs().catch(() => [])
        ]);

        const activeCount = schedules.reduce((acc, s) => acc + (s.active_participants || 0), 0);
        const completedCount = schedules.reduce((acc, s) => acc + (s.completed_participants || 0), 0);

        setStats({
          students: students.length,
          classes: classes.length,
          subjects: subjects.length,
          questionBanks: banks.length,
          schedules: schedules.length,
          activeSessions: activeCount,
          completedSessions: completedCount
        });

        setRecentSchedules(schedules.slice(0, 5));
        setAuditLogs(logs.slice(0, 6));
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard Administrator" subtitle="Memuat data statistik sekolah..." />
        <LoadingSkeleton count={4} height="h-28" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Administrator"
        subtitle={`${applicationName} • ${schoolName}`}
        breadcrumb={['Home', 'Administrator']}
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => onNavigate('exam-schedules')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <CalendarCheck className="w-4 h-4" />
              <span>Kelola Jadwal Ujian</span>
            </button>
            <button
              onClick={() => onNavigate('proctor-monitor')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <Activity className="w-4 h-4" />
              <span>Monitoring Lab</span>
            </button>
          </div>
        }
      />

      {/* Primary Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Peserta Didik"
          value={stats.students}
          subtitle="Siswa terdaftar aktif"
          icon={Users}
          color="blue"
          trend="Semua Jurusan SMK"
        />
        <StatCard
          title="Bank Soal TKA"
          value={stats.questionBanks}
          subtitle="5 Tipe asesmen standar"
          icon={FileQuestion}
          color="indigo"
          trend="Kurikulum Merdeka SMK"
        />
        <StatCard
          title="Peserta Mengerjakan"
          value={stats.activeSessions}
          subtitle="Sesi aktif di lab saat ini"
          icon={Activity}
          color="cyan"
          trend="Server Authoritative Clock"
        />
        <StatCard
          title="Paket Jadwal Ujian"
          value={stats.schedules}
          subtitle="Simulasi & Ujian Resmi"
          icon={CalendarCheck}
          color="emerald"
          trend="Token & LAN Ready"
        />
      </div>

      {/* Secondary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard title="Rombel / Kelas" value={stats.classes} subtitle="TKJ, RPL, AKL, TBSM" icon={School} color="amber" />
        <StatCard title="Mata Pelajaran" value={stats.subjects} subtitle="Kejuruan & Umum" icon={GraduationCap} color="rose" />
        <StatCard title="Ujian Selesai" value={stats.completedSessions} subtitle="Hasil terarsip di sistem" icon={PlayCircle} color="emerald" />
      </div>

      {/* Content Columns: Active Schedules & Recent Audit Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Active Schedules Table */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Jadwal Ujian Aktif</h3>
              <p className="text-xs text-slate-500">Daftar paket ujian dan token yang sedang dibuka</p>
            </div>
            <button
              onClick={() => onNavigate('exam-schedules')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors"
            >
              Lihat Semua &rarr;
            </button>
          </div>

          {recentSchedules.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Belum ada jadwal ujian yang dibuat.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                    <th className="pb-2.5">Judul Ujian</th>
                    <th className="pb-2.5">Mata Pelajaran</th>
                    <th className="pb-2.5">Durasi</th>
                    <th className="pb-2.5">Token</th>
                    <th className="pb-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentSchedules.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 font-bold text-slate-800">{s.title}</td>
                      <td className="py-3 text-slate-600">{s.subject_name}</td>
                      <td className="py-3 text-slate-600 font-mono flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {s.duration_minutes} Menit
                      </td>
                      <td className="py-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-mono font-bold text-blue-700 border border-slate-200">
                          {s.current_token}
                        </span>
                      </td>
                      <td className="py-3">
                        <Badge variant={s.is_active ? 'success' : 'neutral'}>
                          {s.is_active ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Audit Trail Log Feed */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Aktivitas Sistem</h3>
              <p className="text-xs text-slate-500">Log audit aksi pengguna</p>
            </div>
            <button
              onClick={() => onNavigate('audit-logs')}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800"
            >
              Semua &rarr;
            </button>
          </div>

          <div className="space-y-3 flex-1 overflow-y-auto max-h-[300px]">
            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">Belum ada log audit.</p>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-800 mb-1">
                    <span className="font-mono text-blue-600">{log.action}</span>
                    <span className="text-[10px] text-slate-400 font-normal">
                      {new Date(log.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{log.details || log.module}</p>
                  <p className="text-[10px] text-slate-400 mt-1">Oleh: {log.full_name || log.username || 'System'}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
