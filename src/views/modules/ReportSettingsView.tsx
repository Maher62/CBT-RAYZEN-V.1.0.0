import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { AcademicYearDetailedItem, ReportCardSettingsData, ReportCardSettingsResponse } from '../../types';
import { Save, CheckCircle2, AlertTriangle, Database } from 'lucide-react';

export const ReportSettingsView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const isAdmin = user?.roleName === 'admin';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [academicYears, setAcademicYears] = useState<AcademicYearDetailedItem[]>([]);
  const [selectedAyId, setSelectedAyId] = useState<number | undefined>(undefined);
  const [payload, setPayload] = useState<ReportCardSettingsResponse | null>(null);
  const [form, setForm] = useState<ReportCardSettingsData | null>(null);

  useEffect(() => {
    api.getAcademicYearsDetailed().then(setAcademicYears).catch(() => {});
  }, []);

  const loadSettings = async (ayId?: number) => {
    try {
      setLoading(true);
      const data = await api.getReportCardSettings(ayId);
      setPayload(data);
      setForm(data.settings);
      setSelectedAyId(data.academicYear.id);
    } catch (err: unknown) {
      toastError('Gagal Memuat Setting Rapor', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings(selectedAyId);
  }, []);

  const handleChangeAy = (ayId: number) => {
    setSelectedAyId(ayId);
    loadSettings(ayId);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const updated = await api.updateReportCardSettings(form);
      setPayload(updated);
      setForm(updated.settings);
      toastSuccess('Setting Rapor Tersimpan', `Konfigurasi penilaian & rapor TA ${updated.academicYear.name} berhasil disimpan.`);
    } catch (err: unknown) {
      toastError('Validasi / Simpan Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const weightTotal = form
    ? Math.round((Number(form.weight_daily || 0) + Number(form.weight_midterm || 0) + Number(form.weight_final || 0)) * 100) / 100
    : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Setting Rapor & Parameter Penilaian"
        subtitle="Konfigurasi KKM/KKTP, bobot komponen penilaian, ambang predikat, dan identitas penandatanganan rapor per Tahun Pelajaran"
        breadcrumb={['Rapor', 'Setting Rapor']}
        action={
          <select
            value={selectedAyId || ''}
            onChange={(e) => handleChangeAy(Number(e.target.value))}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700"
          >
            {academicYears.map((ay) => {
              const label = ay.name.toLowerCase().includes(ay.semester.toLowerCase())
                ? ay.name
                : `${ay.name} • ${ay.semester}`;
              return (
                <option key={ay.id} value={ay.id}>
                  TA {label} {ay.is_active ? '(Aktif)' : ''}
                </option>
              );
            })}
          </select>
        }
      />

      {loading || !form || !payload ? (
        <LoadingSkeleton count={6} />
      ) : (
        <>
          {/* Real Data Readiness Audit Strip */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Kesiapan Sumber Data Penilaian Aktual (TA{' '}
                  {payload.academicYear.name.toLowerCase().includes(payload.academicYear.semester.toLowerCase())
                    ? payload.academicYear.name
                    : `${payload.academicYear.name} • ${payload.academicYear.semester}`}
                  )
                </h2>
              </div>
              <Badge variant={payload.isConfigured ? 'success' : 'warning'}>
                {payload.isConfigured ? 'Konfigurasi Tersimpan' : 'Menggunakan Default Sistem'}
              </Badge>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                <p className="text-slate-500">Siswa Aktif</p>
                <p className="text-lg font-black text-slate-900 tabular-nums mt-0.5">{payload.readiness.totalActiveStudents}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                <p className="text-slate-500">Rekaman Hasil Ujian</p>
                <p className="text-lg font-black text-blue-700 tabular-nums mt-0.5">{payload.readiness.totalExamResults}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                <p className="text-slate-500">Mapel Terjadwal</p>
                <p className="text-lg font-black text-slate-900 tabular-nums mt-0.5">{payload.readiness.totalScheduledSubjects}</p>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                <p className="text-slate-500">Data Ekstrakurikuler</p>
                <p className="text-lg font-black text-slate-900 tabular-nums mt-0.5">{payload.readiness.totalExtracurricularEnrollments}</p>
              </div>
            </div>
            <p className="text-[11px] text-slate-500 mt-3">
              Parameter KKM dan batas predikat di halaman ini langsung diterapkan secara real-time pada modul <strong>Pelaksanaan Ujian &rarr; Rekap Nilai</strong>.
            </p>
          </div>

          <form onSubmit={handleSave} className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Identitas & Penandatanganan */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
                <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                  Identitas Dokumen &amp; Penandatanganan
                </h3>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Judul Rapor *</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={form.report_title}
                    onChange={(e) => setForm({ ...form, report_title: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Label Kurikulum *</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    value={form.curriculum_label}
                    onChange={(e) => setForm({ ...form, curriculum_label: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Nama Kepala Sekolah</label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={form.principal_name || ''}
                      onChange={(e) => setForm({ ...form, principal_name: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">NIP / NIY Kepala Sekolah</label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={form.principal_nip || ''}
                      onChange={(e) => setForm({ ...form, principal_nip: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono disabled:bg-slate-50"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Kota / Kabupaten *</label>
                    <input
                      type="text"
                      required
                      disabled={!isAdmin}
                      value={form.city_name}
                      onChange={(e) => setForm({ ...form, city_name: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Tanggal Titi Mangsa Rapor</label>
                    <input
                      type="date"
                      disabled={!isAdmin}
                      value={form.issue_date || ''}
                      onChange={(e) => setForm({ ...form, issue_date: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                    />
                  </div>
                </div>
                <div className="pt-1 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isAdmin}
                      checked={form.show_extracurricular}
                      onChange={(e) => setForm({ ...form, show_extracurricular: e.target.checked })}
                    />
                    <span>Tampilkan rekap Ekstrakurikuler pada komponen rapor</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isAdmin}
                      checked={form.show_attendance}
                      onChange={(e) => setForm({ ...form, show_attendance: e.target.checked })}
                    />
                    <span>Tampilkan rekap kehadiran peserta didik</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isAdmin}
                      checked={form.show_rank}
                      onChange={(e) => setForm({ ...form, show_rank: e.target.checked })}
                    />
                    <span>Tampilkan peringkat kelas (opsional sesuai kebijakan sekolah)</span>
                  </label>
                </div>
              </div>

              {/* Aturan Penilaian, Bobot & Predikat */}
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
                <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                  Aturan KKM, Bobot Komponen &amp; Skala Predikat
                </h3>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">KKM / KKTP Default (1–100) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    disabled={!isAdmin}
                    value={form.kkm_default}
                    onChange={(e) => setForm({ ...form, kkm_default: Number(e.target.value) })}
                    className="w-36 rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold tabular-nums disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-slate-700">Bobot Komponen Nilai (Wajib Total 100%)</span>
                    <span
                      className={`text-xs font-bold inline-flex items-center gap-1 tabular-nums ${
                        Math.abs(weightTotal - 100) < 0.01 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {Math.abs(weightTotal - 100) < 0.01 ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      Total: {weightTotal}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">Harian / Tugas (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={!isAdmin}
                        value={form.weight_daily}
                        onChange={(e) => setForm({ ...form, weight_daily: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">PTS / Tengah (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={!isAdmin}
                        value={form.weight_midterm}
                        onChange={(e) => setForm({ ...form, weight_midterm: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">PAS / TKA Akhir (%)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={!isAdmin}
                        value={form.weight_final}
                        onChange={(e) => setForm({ ...form, weight_final: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-700 mb-1.5">Ambang Minimum Predikat (A &gt; B &gt; C)</span>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-emerald-700 font-semibold mb-1">Min. Predikat A</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={!isAdmin}
                        value={form.grade_a_min}
                        onChange={(e) => setForm({ ...form, grade_a_min: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-blue-700 font-semibold mb-1">Min. Predikat B</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={!isAdmin}
                        value={form.grade_b_min}
                        onChange={(e) => setForm({ ...form, grade_b_min: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-amber-700 font-semibold mb-1">Min. Predikat C</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={!isAdmin}
                        value={form.grade_c_min}
                        onChange={(e) => setForm({ ...form, grade_c_min: Number(e.target.value) })}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Catatan Kebijakan Penilaian</label>
                  <textarea
                    rows={2}
                    disabled={!isAdmin}
                    placeholder="Contoh: Remedial dilakukan bagi peserta dengan nilai di bawah KKTP..."
                    value={form.notes || ''}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
              </div>
            </div>

            {isAdmin ? (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? 'Menyimpan...' : 'Simpan Setting Rapor'}</span>
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500 text-right">
                Mode baca-saja: perubahan Setting Rapor hanya dapat dilakukan oleh Administrator.
              </p>
            )}
          </form>
        </>
      )}
    </div>
  );
};
