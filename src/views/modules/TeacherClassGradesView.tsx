import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { StatCard } from '../../components/common/StatCard';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { TeacherClassGradesResponse } from '../../types';
import {
  Users,
  Award,
  CheckCircle2,
  AlertTriangle,
  Download,
  Filter,
  TrendingUp
} from 'lucide-react';

export const TeacherClassGradesView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [data, setData] = useState<TeacherClassGradesResponse | null>(null);

  const [classId, setClassId] = useState<string>('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [scheduleId, setScheduleId] = useState<string>('');
  const [onlyRemedial, setOnlyRemedial] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.getTeacherClassGrades({
        classId: classId ? Number(classId) : undefined,
        subjectId: subjectId ? Number(subjectId) : undefined,
        scheduleId: scheduleId ? Number(scheduleId) : undefined,
        onlyRemedial
      });
      setData(res);
    } catch (err: unknown) {
      toastError('Gagal Memuat Nilai Kelas', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [classId, subjectId, scheduleId, onlyRemedial, toastError]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const blob = await api.downloadTeacherClassGradesExcel({
        classId: classId ? Number(classId) : undefined,
        subjectId: subjectId ? Number(subjectId) : undefined,
        scheduleId: scheduleId ? Number(scheduleId) : undefined,
        onlyRemedial
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Nilai_Kelas_Saya_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toastSuccess('Ekspor Berhasil', 'Berkas Nilai Kelas Saya (.xlsx) berhasil diunduh.');
    } catch (err: unknown) {
      toastError('Gagal Mengekspor', err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nilai Kelas Saya"
        subtitle="Pantau ketuntasan belajar, rata-rata kelas, dan daftar peserta remedial khusus pada mata pelajaran serta kelas yang Anda ampu"
        breadcrumb={['Pelaksanaan Ujian', 'Nilai Kelas Saya']}
        action={
          <button
            onClick={handleExportExcel}
            disabled={exporting || !data}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{exporting ? 'Menyiapkan Excel...' : 'Ekspor Excel (.xlsx)'}</span>
          </button>
        }
      />

      {/* KPI Cards */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="Total Siswa Diampu"
            value={data.summary.totalStudents}
            subtitle={`${data.summary.gradedStudents} siswa sudah memiliki nilai`}
            icon={Users}
            color="blue"
          />
          <StatCard
            title="Ketuntasan Belajar"
            value={`${data.summary.passRatePercent}%`}
            subtitle={`${data.summary.passedStudents} siswa tuntas sesuai KKM`}
            icon={CheckCircle2}
            color="emerald"
          />
          <StatCard
            title="Perlu Remedial"
            value={data.summary.remedialStudents}
            subtitle="Di bawah batas KKM"
            icon={AlertTriangle}
            color="amber"
          />
          <StatCard
            title="Rata-Rata Nilai"
            value={data.summary.averageScore !== null ? data.summary.averageScore.toFixed(1) : '-'}
            subtitle={`Dari ${data.schedules.length} jadwal asesmen Anda`}
            icon={TrendingUp}
            color="indigo"
          />
        </div>
      )}

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm flex flex-wrap items-center gap-3 text-xs">
        <div className="flex items-center gap-1.5 text-slate-500 font-semibold">
          <Filter className="w-4 h-4 text-blue-600" />
          <span>Filter:</span>
        </div>

        <select
          value={subjectId}
          onChange={(e) => {
            setSubjectId(e.target.value);
            setScheduleId('');
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium text-slate-700 focus:outline-none focus:border-blue-500"
        >
          <option value="">Semua Mapel Saya</option>
          {(data?.teacher_subjects || []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} - {s.name}
            </option>
          ))}
        </select>

        <select
          value={classId}
          onChange={(e) => setClassId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium text-slate-700 focus:outline-none focus:border-blue-500"
        >
          <option value="">Semua Kelas Ampuan</option>
          {(data?.classes || []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={scheduleId}
          onChange={(e) => setScheduleId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-medium text-slate-700 focus:outline-none focus:border-blue-500 max-w-xs"
        >
          <option value="">Semua Jadwal Ujian Saya</option>
          {(data?.schedules || []).map((sch) => (
            <option key={sch.id} value={sch.id}>
              {sch.title} ({sch.subject_code})
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 ml-auto cursor-pointer select-none px-3 py-2 rounded-xl border border-amber-200 bg-amber-50/70 text-amber-900 font-semibold">
          <input
            type="checkbox"
            checked={onlyRemedial}
            onChange={(e) => setOnlyRemedial(e.target.checked)}
            className="rounded border-amber-400 text-amber-600 focus:ring-amber-500"
          />
          <span>Hanya Siswa Perlu Remedial</span>
        </label>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={5} height="h-10" />
          </div>
        ) : !data || data.rows.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs space-y-2">
            <Award className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="font-bold text-slate-700">
              {onlyRemedial
                ? 'Tidak ada siswa yang memerlukan remedial pada filter ini.'
                : 'Belum ada data nilai siswa untuk mata pelajaran/kelas yang Anda ampu.'}
            </p>
            <p className="text-slate-400">
              Pastikan Anda telah memiliki Bank Soal dan Jadwal Ujian yang aktif untuk kelas target.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 w-10">No</th>
                  <th className="py-3 px-4">NIS</th>
                  <th className="py-3 px-4">Nama Peserta Didik</th>
                  <th className="py-3 px-4">Kelas</th>
                  {data.schedules.map((sch) => (
                    <th key={sch.id} className="py-3 px-3 text-center whitespace-nowrap" title={sch.title}>
                      <span className="block font-bold text-slate-800">{sch.subject_code}</span>
                      <span className="text-[10px] font-normal text-slate-400 normal-case">
                        {sch.code} (KKM {sch.kkm})
                      </span>
                    </th>
                  ))}
                  <th className="py-3 px-4 text-center">Rata-Rata</th>
                  <th className="py-3 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r, idx) => (
                  <tr key={r.student_id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-700">{r.nis}</td>
                    <td className="py-3 px-4 font-bold text-slate-900">{r.full_name}</td>
                    <td className="py-3 px-4">
                      <Badge variant="cyan">{r.class_name}</Badge>
                    </td>
                    {data.schedules.map((sch) => {
                      const val = r.scores[sch.id];
                      const passed = val !== null && val !== undefined && val >= sch.kkm;
                      return (
                        <td key={sch.id} className="py-3 px-3 text-center font-mono tabular-nums">
                          {val !== null && val !== undefined ? (
                            <span className={`font-bold ${passed ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {val.toFixed(1)}
                            </span>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-3 px-4 text-center font-mono font-black text-slate-900 tabular-nums">
                      {r.average_score !== null ? r.average_score.toFixed(1) : '-'}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {r.status === 'TUNTAS' ? (
                        <Badge variant="success">Tuntas</Badge>
                      ) : r.status === 'REMEDIAL' ? (
                        <Badge variant="warning">Perlu Remedial</Badge>
                      ) : (
                        <Badge variant="neutral">Belum Ujian</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
