import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import {
  AcademicYearDetailedItem,
  ClassItem,
  Department,
  ExamPackageItem,
  GradeRecapResponse,
  SubjectItem
} from '../../types';
import { FileSpreadsheet, Download, BarChart2 } from 'lucide-react';

export const GradeRecapView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [academicYears, setAcademicYears] = useState<AcademicYearDetailedItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [packages, setPackages] = useState<ExamPackageItem[]>([]);

  const [filterAyId, setFilterAyId] = useState('');
  const [filterDeptId, setFilterDeptId] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [filterSubjectId, setFilterSubjectId] = useState('');
  const [filterPkgId, setFilterPkgId] = useState('');

  const [recap, setRecap] = useState<GradeRecapResponse | null>(null);

  useEffect(() => {
    const loadMasters = async () => {
      try {
        const [ays, depts, cls, subs, pkgs] = await Promise.all([
          api.getAcademicYearsDetailed().catch(() => []),
          api.getDepartments().catch(() => []),
          api.getClasses().catch(() => []),
          api.getSubjects().catch(() => []),
          api.getExamPackages().catch(() => [])
        ]);
        setAcademicYears(ays);
        setDepartments(depts);
        setClasses(cls);
        setSubjects(subs);
        setPackages(pkgs);
      } catch (err: unknown) {
        toastError('Gagal Memuat Filter', err instanceof Error ? err.message : String(err));
      }
    };
    loadMasters();
  }, []);

  const loadRecap = async () => {
    try {
      setLoading(true);
      const data = await api.getGradeRecap({
        academicYearId: filterAyId ? Number(filterAyId) : undefined,
        departmentId: filterDeptId ? Number(filterDeptId) : undefined,
        classId: filterClassId ? Number(filterClassId) : undefined,
        subjectId: filterSubjectId ? Number(filterSubjectId) : undefined,
        examPackageId: filterPkgId ? Number(filterPkgId) : undefined
      });
      setRecap(data);
    } catch (err: unknown) {
      toastError('Gagal Memuat Rekap Nilai', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRecap();
  }, [filterAyId, filterDeptId, filterClassId, filterSubjectId, filterPkgId]);

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await api.downloadGradeRecapExcel({
        academicYearId: filterAyId ? Number(filterAyId) : undefined,
        departmentId: filterDeptId ? Number(filterDeptId) : undefined,
        classId: filterClassId ? Number(filterClassId) : undefined,
        subjectId: filterSubjectId ? Number(filterSubjectId) : undefined,
        examPackageId: filterPkgId ? Number(filterPkgId) : undefined
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Rekap_Nilai_TKA_SMK_${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toastSuccess('Ekspor Berhasil', 'Rekap nilai Excel berhasil diunduh.');
    } catch (err: unknown) {
      toastError('Ekspor Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rekap Nilai Lintas Ujian"
        subtitle="Agregasi nilai aktual peserta lintas mata pelajaran dan jadwal ujian dengan evaluasi KKM & predikat dari Setting Rapor"
        breadcrumb={['Pelaksanaan Ujian', 'Rekap Nilai']}
        action={
          <button
            onClick={handleExport}
            disabled={exporting || !recap}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm disabled:opacity-60 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{exporting ? 'Mengekspor...' : 'Unduh Excel (.xlsx)'}</span>
          </button>
        }
      />

      {/* Summary KPIs */}
      {recap && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 uppercase">Total Peserta</p>
            <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">{recap.summary.totalStudents}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 uppercase">Sudah Memiliki Nilai</p>
            <p className="text-xl font-black text-blue-700 mt-1 tabular-nums">{recap.summary.studentsWithScores}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <p className="text-xs font-semibold text-emerald-700 uppercase">Tuntas (≥ {recap.kkm})</p>
            <p className="text-xl font-black text-emerald-700 mt-1 tabular-nums">{recap.summary.passedCount}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <p className="text-xs font-semibold text-rose-700 uppercase">Belum Tuntas</p>
            <p className="text-xl font-black text-rose-700 mt-1 tabular-nums">{recap.summary.failedCount}</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
            <p className="text-xs font-semibold text-slate-500 uppercase">Rata-Rata Kelas</p>
            <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">
              {recap.summary.classAverage !== null ? recap.summary.classAverage.toFixed(2) : '-'}
            </p>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <select value={filterAyId} onChange={(e) => setFilterAyId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white">
          <option value="">Tahun Pelajaran Aktif</option>
          {academicYears.map((ay) => {
            const label = ay.name.toLowerCase().includes(ay.semester.toLowerCase())
              ? ay.name
              : `${ay.name} (${ay.semester})`;
            return (
              <option key={ay.id} value={ay.id}>
                {label} {ay.is_active ? '★' : ''}
              </option>
            );
          })}
        </select>
        <select value={filterDeptId} onChange={(e) => setFilterDeptId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white">
          <option value="">Semua Jurusan</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
          ))}
        </select>
        <select value={filterClassId} onChange={(e) => setFilterClassId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white">
          <option value="">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select value={filterSubjectId} onChange={(e) => setFilterSubjectId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white">
          <option value="">Semua Mata Pelajaran</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select value={filterPkgId} onChange={(e) => setFilterPkgId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white">
          <option value="">Semua Jenis Ujian</option>
          {packages.map((p) => (
            <option key={p.id} value={p.id}>{p.title}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton count={6} />
      ) : !recap || recap.rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
          <FileSpreadsheet className="w-9 h-9 mx-auto mb-2 opacity-40" />
          Belum ada data siswa atau nilai pada filter ini.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                  <th className="py-3 px-3 sticky left-0 bg-slate-50 z-10">Peserta Didik</th>
                  <th className="py-3 px-3">Kelas</th>
                  {recap.schedules.map((sched) => (
                    <th key={sched.id} className="py-3 px-3 text-center min-w-28" title={`${sched.subject_name} — ${sched.title}`}>
                      <div className="font-mono text-[10px] text-blue-700">{sched.subject_code || sched.code}</div>
                      <div className="truncate max-w-28 font-semibold text-slate-700">{sched.subject_name}</div>
                    </th>
                  ))}
                  <th className="py-3 px-3 text-center bg-slate-100/70">Rata-Rata</th>
                  <th className="py-3 px-3 text-center bg-slate-100/70">Predikat</th>
                  <th className="py-3 px-3 text-center bg-slate-100/70">Status KKM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recap.rows.map((r) => (
                  <tr key={r.student_id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 sticky left-0 bg-white">
                      <p className="font-bold text-slate-900">{r.full_name}</p>
                      <p className="font-mono text-[10px] text-slate-500">{r.participant_number} • NIS {r.nis}</p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{r.class_name}</td>
                    {recap.schedules.map((sched) => {
                      const val = r.scores[sched.id];
                      return (
                        <td key={sched.id} className="py-2.5 px-3 text-center font-mono tabular-nums">
                          {val !== null && val !== undefined ? (
                            <span className={val >= recap.kkm ? 'font-bold text-slate-900' : 'font-bold text-rose-600'}>
                              {val.toFixed(1)}
                            </span>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-3 text-center font-mono font-black text-slate-900 tabular-nums bg-slate-50/60">
                      {r.average_score !== null ? r.average_score.toFixed(2) : '-'}
                    </td>
                    <td className="py-2.5 px-3 text-center bg-slate-50/60">
                      {r.predicate !== '-' ? (
                        <Badge variant={r.predicate === 'A' ? 'success' : r.predicate === 'B' ? 'info' : r.predicate === 'C' ? 'warning' : 'danger'}>
                          {r.predicate}
                        </Badge>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center bg-slate-50/60">
                      {r.kkm_status === 'TUNTAS' ? (
                        <Badge variant="success">Tuntas</Badge>
                      ) : r.kkm_status === 'BELUM_TUNTAS' ? (
                        <Badge variant="danger">Belum Tuntas</Badge>
                      ) : (
                        <Badge variant="neutral">Belum Ada Nilai</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {recap.schedules.length === 0 && (
            <div className="p-4 border-t border-slate-100 bg-amber-50/50 text-xs text-amber-800 flex items-center gap-2">
              <BarChart2 className="w-4 h-4 shrink-0" />
              <span>Belum ada jadwal ujian pada filter Tahun Pelajaran / Mapel yang dipilih.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
