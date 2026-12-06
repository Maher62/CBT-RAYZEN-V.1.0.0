import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useAppSettings } from '../../context/AppSettingsContext';
import { StatCard } from '../../components/common/StatCard';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { ActiveAnnouncementsBanner } from '../../components/common/ActiveAnnouncementsBanner';
import { TeacherProfileData } from '../../types';
import { BookOpen, FileQuestion, Award, BarChart3, PlusCircle, GraduationCap, UserCircle2 } from 'lucide-react';

export const TeacherDashboard: React.FC<{
  onNavigate: (view: string) => void;
  onOpenWorkspace?: (bankId: number) => void;
}> = ({ onNavigate, onOpenWorkspace }) => {
  const { applicationName } = useAppSettings();
  const [loading, setLoading] = useState(true);
  const [banks, setBanks] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [profile, setProfile] = useState<TeacherProfileData | null>(null);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const [b, s, sch, prof] = await Promise.all([
          api.getQuestionBanks().catch(() => []),
          api.getSubjects().catch(() => []),
          api.getExamSchedules().catch(() => []),
          api.getTeacherProfile().catch(() => null)
        ]);
        setBanks(b);
        setSubjects(s);
        setSchedules(sch);
        setProfile(prof);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Dashboard Guru Pengampu" subtitle="Memuat data pengajaran..." />
        <LoadingSkeleton count={3} height="h-28" />
      </div>
    );
  }

  const totalQuestions = banks.reduce((acc, b) => acc + (b.question_count || 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard Guru Pengampu"
        subtitle={`${applicationName} • Manajemen Asesmen, Perakitan Butir Soal & Evaluasi Siswa`}
        breadcrumb={['Home', 'Guru']}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onNavigate('question-banks')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Kelola Bank Soal</span>
            </button>
            <button
              onClick={() => onNavigate('teacher-class-grades')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <GraduationCap className="w-4 h-4" />
              <span>Nilai Kelas Saya</span>
            </button>
            <button
              onClick={() => onNavigate('item-analysis')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <BarChart3 className="w-4 h-4" />
              <span>Analisis Butir Soal</span>
            </button>
          </div>
        }
      />

      {/* Active Announcements for Teachers */}
      <ActiveAnnouncementsBanner />

      {/* Teacher Profile Strip */}
      {profile && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
              <UserCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">{profile.full_name}</h3>
              <p className="text-slate-500 font-mono text-[11px]">
                Username: {profile.username}
                {profile.nip ? ` • NIP: ${profile.nip}` : ''}
                {profile.nuptk ? ` • NUPTK: ${profile.nuptk}` : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="cyan">{profile.subject_count} Mapel Diampu</Badge>
            <Badge variant="neutral">{profile.bank_count} Bank Soal</Badge>
            <Badge variant="success">{profile.schedule_count} Jadwal Ujian</Badge>
          </div>
        </div>
      )}

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Mata Pelajaran" value={subjects.length} subtitle="Mata pelajaran diampu" icon={BookOpen} color="blue" />
        <StatCard title="Bank Soal Aktif" value={banks.length} subtitle="Kompilasi bank soal" icon={FileQuestion} color="indigo" />
        <StatCard title="Total Butir Soal" value={totalQuestions} subtitle="5 Tipe asesmen standar" icon={Award} color="cyan" />
        <StatCard title="Jadwal Asesmen" value={schedules.length} subtitle="Paket ujian berlangsung" icon={BarChart3} color="emerald" />
      </div>

      {/* Question Banks List with 5 Question Types Indicator */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">Bank Soal &amp; Distribusi Tipe Soal</h3>
            <p className="text-xs text-slate-500">Standar 5 format asesmen kompetensi SMK</p>
          </div>
          <button
            onClick={() => onNavigate('question-banks')}
            className="text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
          >
            Buka Bank Soal &rarr;
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {banks.map((b) => (
            <div key={b.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:shadow-md transition-all">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-mono font-bold text-cyan-700 bg-cyan-100/60 px-2 py-0.5 rounded">
                    {b.code}
                  </span>
                  <h4 className="text-sm font-bold text-slate-800 mt-1.5">{b.title}</h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {b.subject_name} &bull; {b.level ? `Kelas ${b.level}` : 'Kelas belum dipetakan'}
                    {b.department_code ? ` (${b.department_code})` : ''} &bull; Target: {b.target_questions || 40} soal
                  </p>
                </div>
                <Badge variant="cyan">{b.question_count || 0} Butir</Badge>
              </div>

              {/* 5-type distribution */}
              <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-3 border-t border-slate-200/60 text-[11px] font-semibold text-slate-600">
                <div className="flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-blue-100/70 text-blue-800">PG: {b.total_pg || 0}</span>
                  <span className="px-2 py-0.5 rounded bg-indigo-100/70 text-indigo-800">PGK: {b.total_pgk || 0}</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-100/70 text-emerald-800">Jodohkan: {b.total_matching || 0}</span>
                  <span className="px-2 py-0.5 rounded bg-amber-100/70 text-amber-800">Isian: {b.total_short || 0}</span>
                  <span className="px-2 py-0.5 rounded bg-rose-100/70 text-rose-800">Esai: {b.total_essay || 0}</span>
                </div>
                {onOpenWorkspace && (
                  <button
                    onClick={() => onOpenWorkspace(b.id)}
                    className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Kelola Soal &rarr;
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
