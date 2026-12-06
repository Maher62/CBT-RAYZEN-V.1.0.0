import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { useToast } from '../../context/ToastContext';
import { ElearningSettingsData } from '../../types';
import {
  Save,
  Sliders,
  Activity,
  BookOpen,
  ClipboardList,
  CheckCircle2,
  Users,
  CalendarDays,
  FileText,
  RefreshCw,
  ShieldCheck
} from 'lucide-react';

interface ElearningAdminViewProps {
  mode: 'settings' | 'monitoring';
}

export const ElearningAdminView: React.FC<ElearningAdminViewProps> = ({ mode }) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Settings state
  const [settings, setSettings] = useState<ElearningSettingsData | null>(null);
  const [allowedTypesText, setAllowedTypesText] = useState('');
  const [categoriesText, setCategoriesText] = useState('');
  const [assignmentTypesText, setAssignmentTypesText] = useState('');

  // Monitoring state
  const [monitoring, setMonitoring] = useState<any | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      if (mode === 'settings') {
        const res = (await api.getElearningSettings()) as ElearningSettingsData;
        setSettings(res);
        setAllowedTypesText((res.allowed_file_types || []).join(', '));
        setCategoriesText((res.material_categories || []).join(', '));
        setAssignmentTypesText((res.assignment_types || []).join(', '));
      } else {
        const res = await api.getElearningMonitoring();
        setMonitoring(res);
      }
    } catch (err: unknown) {
      toastError('Gagal Memuat Data E-Learning', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    try {
      const payload = {
        ...settings,
        allowed_file_types: allowedTypesText
          .split(',')
          .map((x) => x.trim().toLowerCase().replace(/^\./, ''))
          .filter(Boolean),
        material_categories: categoriesText
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        assignment_types: assignmentTypesText
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
      };
      const updated = (await api.updateElearningSettings(payload)) as ElearningSettingsData;
      setSettings(updated);
      setAllowedTypesText(updated.allowed_file_types.join(', '));
      setCategoriesText(updated.material_categories.join(', '));
      setAssignmentTypesText(updated.assignment_types.join(', '));
      toastSuccess('Pengaturan Disimpan', 'Kebijakan modul E-Learning aktif diterapkan ke seluruh akun.');
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Pengaturan', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={mode === 'settings' ? 'E-Learning Setting' : 'Monitoring E-Learning'}
          subtitle="Memuat data modul pembelajaran..."
        />
        <LoadingSkeleton count={4} height="h-24" />
      </div>
    );
  }

  if (mode === 'settings' && settings) {
    return (
      <div className="space-y-6 max-w-4xl">
        <PageHeader
          title="E-Learning Setting"
          subtitle="Pengaturan global akses, batas upload berkas, status publikasi, dan kebijakan tugas modul E-Learning"
          breadcrumb={['E-Learning', 'E-Learning Setting']}
        />

        <form onSubmit={handleSaveSettings} className="space-y-6 text-xs">
          {/* Status & Akses */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-blue-600" />
                <span>Aktivasi Modul &amp; Hak Akses Peran</span>
              </h3>
              <span
                className={`px-2.5 py-1 rounded-lg font-bold text-[11px] ${
                  settings.enabled
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}
              >
                {settings.enabled ? 'Modul Aktif' : 'Modul Nonaktif'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <div>
                  <span className="font-bold text-slate-900 block">Aktifkan E-Learning</span>
                  <span className="text-[11px] text-slate-500">
                    Jika nonaktif, endpoint guru &amp; siswa otomatis diblokir oleh backend.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.teacher_access_enabled}
                  onChange={(e) => setSettings({ ...settings, teacher_access_enabled: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <div>
                  <span className="font-bold text-slate-900 block">Akses Portal Guru</span>
                  <span className="text-[11px] text-slate-500">Izinkan guru mengelola materi, tugas, absensi &amp; nilai.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.student_access_enabled}
                  onChange={(e) => setSettings({ ...settings, student_access_enabled: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-600"
                />
                <div>
                  <span className="font-bold text-slate-900 block">Akses Portal Siswa</span>
                  <span className="text-[11px] text-slate-500">Izinkan siswa membaca materi &amp; mengumpulkan tugas.</span>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nama Modul E-Learning *</label>
                <input
                  type="text"
                  required
                  value={settings.module_name}
                  onChange={(e) => setSettings({ ...settings, module_name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-bold focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Periode Pembelajaran</label>
                <input
                  type="text"
                  value={settings.learning_period}
                  onChange={(e) => setSettings({ ...settings, learning_period: e.target.value })}
                  placeholder="Contoh: Semester Ganjil 2025/2026"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Deskripsi Modul</label>
              <textarea
                rows={2}
                value={settings.description}
                onChange={(e) => setSettings({ ...settings, description: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Kebijakan Upload, Materi & Tugas */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Kebijakan Berkas Lampiran, Materi &amp; Pengumpulan Tugas</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  Ekstensi Berkas Diizinkan (pisahkan dengan koma)
                </label>
                <input
                  type="text"
                  value={allowedTypesText}
                  onChange={(e) => setAllowedTypesText(e.target.value)}
                  placeholder="pdf, doc, docx, ppt, pptx, xls, xlsx, png, jpg, jpeg"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Ekstensi berbahaya (exe, sh, js, html, svg, php, dll.) otomatis ditolak server.
                </p>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Batas Ukuran File (MB)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={settings.max_file_size_mb}
                  onChange={(e) => setSettings({ ...settings, max_file_size_mb: Number(e.target.value) || 10 })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono font-bold focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Status Default Materi</label>
                <select
                  value={settings.default_material_status}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      default_material_status: e.target.value as 'DRAFT' | 'PUBLISHED'
                    })
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold"
                >
                  <option value="PUBLISHED">Langsung Terbit (PUBLISHED)</option>
                  <option value="DRAFT">Simpan sebagai Draft (DRAFT)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Skor Maksimal Default Tugas</label>
                <input
                  type="number"
                  min={10}
                  max={1000}
                  value={settings.grading_policy.defaultMaxScore}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      grading_policy: {
                        ...settings.grading_policy,
                        defaultMaxScore: Number(e.target.value) || 100
                      }
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono font-bold"
                />
              </div>
              <div className="flex flex-col justify-center gap-2 pt-2">
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={settings.allow_teacher_schedule_manage}
                    onChange={(e) => setSettings({ ...settings, allow_teacher_schedule_manage: e.target.checked })}
                  />
                  <span>Izinkan guru kelola jadwal sendiri</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={settings.default_allow_late_submission}
                    onChange={(e) => setSettings({ ...settings, default_allow_late_submission: e.target.checked })}
                  />
                  <span>Default izinkan kumpul terlambat</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kategori Materi (pisahkan koma)</label>
                <input
                  type="text"
                  value={categoriesText}
                  onChange={(e) => setCategoriesText(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Jenis Tugas (pisahkan koma)</label>
                <input
                  type="text"
                  value={assignmentTypesText}
                  onChange={(e) => setAssignmentTypesText(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200"
                />
              </div>
            </div>

            <div className="flex items-center justify-end pt-3 border-t border-slate-100">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-sm cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan E-Learning'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  // MONITORING MODE
  const s = monitoring?.summary || {};
  return (
    <div className="space-y-6">
      <PageHeader
        title="Monitoring E-Learning"
        subtitle={`Pemantauan aktivitas pembelajaran aktif • ${monitoring?.academicYear?.name || ''} (${monitoring?.academicYear?.semester || ''})`}
        breadcrumb={['E-Learning', 'Monitoring E-Learning']}
        action={
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Segarkan Data</span>
          </button>
        }
      />

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Jadwal Aktif</span>
            <CalendarDays className="w-4 h-4 text-blue-600" />
          </div>
          <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">{s.totalSchedules ?? 0}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Materi Terbit</span>
            <BookOpen className="w-4 h-4 text-indigo-600" />
          </div>
          <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {s.publishedMaterials ?? 0}
            <span className="text-xs font-semibold text-slate-400"> / {s.totalMaterials ?? 0}</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Tugas &amp; Kumpul</span>
            <ClipboardList className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {s.totalAssignments ?? 0}
            <span className="text-xs font-semibold text-slate-400"> ({s.totalSubmissions ?? 0} kumpul)</span>
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Menunggu Dinilai</span>
            <Activity className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-2xl font-black text-rose-600 mt-1 tabular-nums">{s.pendingGrading ?? 0}</p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
            <span>Kehadiran &amp; Nilai</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">{s.totalAttendanceRecords ?? 0}</p>
          <span className="text-[11px] text-slate-500">{s.totalGradeEntries ?? 0} entri nilai tersimpan</span>
        </div>
      </div>

      {/* Class Overview Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Ringkasan Aktivitas E-Learning per Kelas</span>
          </h3>
          <span className="text-xs text-slate-500">{(monitoring?.classOverview || []).length} kelas aktif</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-3 text-left font-bold">Kelas</th>
                <th className="px-4 py-3 text-center font-bold">Tingkat</th>
                <th className="px-4 py-3 text-center font-bold">Siswa</th>
                <th className="px-4 py-3 text-center font-bold">Materi Terbit</th>
                <th className="px-4 py-3 text-center font-bold">Tugas Aktif</th>
                <th className="px-4 py-3 text-center font-bold">Pengumpulan</th>
                <th className="px-4 py-3 text-center font-bold">Catatan Absensi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(monitoring?.classOverview || []).map((row: any) => (
                <tr key={row.class_id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-bold text-slate-900">{row.class_name}</td>
                  <td className="px-4 py-3 text-center font-mono">{row.level}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{row.student_count}</td>
                  <td className="px-4 py-3 text-center tabular-nums font-semibold text-indigo-700">{row.materials_count}</td>
                  <td className="px-4 py-3 text-center tabular-nums font-semibold text-amber-700">{row.assignments_count}</td>
                  <td className="px-4 py-3 text-center tabular-nums font-semibold text-emerald-700">{row.submissions_count}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{row.attendance_count}</td>
                </tr>
              ))}
              {(!monitoring?.classOverview || monitoring.classOverview.length === 0) && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    Belum ada kelas aktif yang terdaftar.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Materials & Assignments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-3">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-indigo-600" />
            <span>Materi Terbaru</span>
          </h4>
          <div className="divide-y divide-slate-100">
            {(monitoring?.recentMaterials || []).map((m: any) => (
              <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 truncate">{m.title}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {m.subject_name} &bull; {m.class_name} &bull; {m.teacher_name}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px] shrink-0">
                  {m.status}
                </span>
              </div>
            ))}
            {(!monitoring?.recentMaterials || monitoring.recentMaterials.length === 0) && (
              <p className="py-4 text-slate-400 text-center">Belum ada materi pembelajaran yang dibuat.</p>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-3">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-amber-600" />
            <span>Tugas Terbaru</span>
          </h4>
          <div className="divide-y divide-slate-100">
            {(monitoring?.recentAssignments || []).map((a: any) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 truncate">{a.title}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {a.subject_name} &bull; {a.class_name} &bull; Tenggat: {new Date(a.due_at).toLocaleDateString('id-ID')}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px] shrink-0">
                  {a.submitted_count} kumpul
                </span>
              </div>
            ))}
            {(!monitoring?.recentAssignments || monitoring.recentAssignments.length === 0) && (
              <p className="py-4 text-slate-400 text-center">Belum ada tugas yang diterbitkan.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
