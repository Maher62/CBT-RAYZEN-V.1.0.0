import React, { useEffect, useState, useRef } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import {
  ClassItem,
  SubjectItem,
  AssessmentPolicyData,
  AssessmentIndicatorItem,
  GradeEntryItem
} from '../../types';
import {
  Save,
  Plus,
  Trash2,
  Lock,
  Unlock,
  History,
  FileSpreadsheet,
  Upload,
  Download,
  Award,
  Printer,
  Layers,
  CheckCircle2,
  AlertTriangle
} from 'lucide-react';

interface Props {
  mode: 'daily-grades' | 'kkm' | 'indicators' | 'input' | 'rapor';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas Excel.'));
    reader.readAsDataURL(file);
  });
}

export const AssessmentHubView: React.FC<Props> = ({ mode }) => {
  const { user } = useAuth();
  const { levelMeta, schoolName } = useAppSettings();
  const { success: toastSuccess, error: toastError } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');

  // KKM & Bobot state
  const [policyBundle, setPolicyBundle] = useState<{ defaultPolicy: AssessmentPolicyData; policies: AssessmentPolicyData[] } | null>(null);
  const [policySubjectId, setPolicySubjectId] = useState<string>(''); // '' = default sekolah
  const [policyForm, setPolicyForm] = useState<AssessmentPolicyData | null>(null);

  // Indicators state
  const [indicators, setIndicators] = useState<AssessmentIndicatorItem[]>([]);
  const [indModalOpen, setIndModalOpen] = useState(false);
  const [indForm, setIndForm] = useState({
    subject_id: '',
    level: levelMeta.gradeLevels[0] || 'XII',
    code: 'IND-A',
    title: 'Capaian Sangat Baik',
    competency_desc: '',
    min_score: 90,
    max_score: 100,
    predicate: 'A',
    achievement_desc: 'Menunjukkan penguasaan materi sangat baik dan mampu menerapkan konsep secara mandiri.'
  });

  // Input Nilai / Nilai Harian state
  const [componentType, setComponentType] = useState<'HARIAN' | 'TUGAS' | 'UJIAN_CBT' | 'PRAKTIK' | 'PROYEK'>(
    mode === 'daily-grades' ? 'HARIAN' : 'HARIAN'
  );
  const [gradeTitle, setGradeTitle] = useState('Penilaian Harian 1');
  const [isReleased, setIsReleased] = useState(true);
  const [classStudents, setClassStudents] = useState<any[]>([]);
  const [gradeEntries, setGradeEntries] = useState<GradeEntryItem[]>([]);
  const [batchScores, setBatchScores] = useState<Record<number, { score: string; notes: string }>>({});
  const [historyModal, setHistoryModal] = useState<{ entry: GradeEntryItem; rows: any[] } | null>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  // CBT Grade Import Modal state
  const [cbtModalOpen, setCbtModalOpen] = useState(false);
  const [cbtSchedules, setCbtSchedules] = useState<any[]>([]);
  const [selectedCbtScheduleId, setSelectedCbtScheduleId] = useState<string>('');
  const [cbtPreview, setCbtPreview] = useState<any | null>(null);
  const [cbtImporting, setCbtImporting] = useState(false);

  // Data Rapor state
  const [raporDataset, setRaporDataset] = useState<any | null>(null);
  const [raporSemester, setRaporSemester] = useState<'Ganjil' | 'Genap' | ''>('');
  const [activeRaporStudent, setActiveRaporStudent] = useState<any | null>(null);
  const [homeroomNotesDraft, setHomeroomNotesDraft] = useState('');
  const [homeroomStatusDraft, setHomeroomStatusDraft] = useState<'DRAFT' | 'FINALIZED'>('DRAFT');
  const [homeroomPublishDraft, setHomeroomPublishDraft] = useState(false);

  useEffect(() => {
    Promise.all([api.getClasses().catch(() => []), api.getSubjects().catch(() => [])]).then(([cls, sub]) => {
      setClasses(cls);
      setSubjects(sub);
      if (cls.length > 0 && !selectedClassId) setSelectedClassId(String(cls[0].id));
      if (sub.length > 0 && !selectedSubjectId) setSelectedSubjectId(String(sub[0].id));
    });
  }, []);

  const loadModeData = async () => {
    try {
      setLoading(true);
      if (mode === 'kkm') {
        const bundle = await api.getAssessmentPolicies();
        setPolicyBundle(bundle);
        const sid = policySubjectId ? Number(policySubjectId) : null;
        const found = sid ? bundle.policies.find((p: AssessmentPolicyData) => p.subject_id === sid) : bundle.defaultPolicy;
        setPolicyForm(found ? { ...found, subject_id: sid } : { ...bundle.defaultPolicy, subject_id: sid });
      } else if (mode === 'indicators') {
        const list = await api.getAssessmentIndicators({
          subjectId: selectedSubjectId ? Number(selectedSubjectId) : undefined
        });
        setIndicators(list);
      } else if (mode === 'daily-grades' || mode === 'input') {
        if (!selectedClassId || !selectedSubjectId) {
          setClassStudents([]);
          setGradeEntries([]);
          return;
        }
        const [sts, entries] = await Promise.all([
          api.getClassStudents(Number(selectedClassId)).catch(() => []),
          api.getGradeEntries({
            classId: Number(selectedClassId),
            subjectId: Number(selectedSubjectId),
            componentType
          })
        ]);
        setClassStudents(sts);
        setGradeEntries(entries);
        const map: Record<number, { score: string; notes: string }> = {};
        for (const st of sts) {
          map[st.id] = { score: '', notes: '' };
        }
        setBatchScores(map);
      } else if (mode === 'rapor') {
        if (!selectedClassId) {
          setRaporDataset(null);
          return;
        }
        const ds = await api.getReportCardDataset(Number(selectedClassId), raporSemester || undefined);
        setRaporDataset(ds);
      }
    } catch (err: unknown) {
      toastError('Gagal Memuat Data Penilaian', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadModeData();
  }, [mode, selectedClassId, selectedSubjectId, componentType, policySubjectId, raporSemester]);

  // --- KKM & BOBOT HANDLER ---
  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyForm) return;
    setSaving(true);
    try {
      await api.upsertAssessmentPolicy({
        ...policyForm,
        subject_id: policySubjectId ? Number(policySubjectId) : null
      });
      toastSuccess('Kebijakan Disimpan', 'KKM/KKTP dan bobot penilaian berhasil diperbarui.');
      await loadModeData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Kebijakan', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // --- INDICATOR HANDLERS ---
  const handleCreateIndicator = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createAssessmentIndicator({
        ...indForm,
        subject_id: Number(indForm.subject_id || selectedSubjectId)
      });
      toastSuccess('Indikator Ditambahkan', 'Indikator capaian kompetensi berhasil disimpan.');
      setIndModalOpen(false);
      await loadModeData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Indikator', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteIndicator = async (id: number) => {
    try {
      await api.deleteAssessmentIndicator(id);
      toastSuccess('Indikator Dihapus', 'Indikator penilaian telah dihapus.');
      await loadModeData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  // --- INPUT NILAI HANDLERS ---
  const handleSaveBatchGrades = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClassId || !selectedSubjectId) return;
    const entries = Object.entries(batchScores)
      .filter(([, val]) => val.score !== '' && val.score !== undefined)
      .map(([sid, val]) => ({
        student_id: Number(sid),
        score: Number(val.score),
        notes: val.notes
      }));
    if (entries.length === 0) {
      toastError('Belum Ada Nilai Diisi', 'Isi minimal satu skor siswa terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.saveGradeEntriesBatch({
        class_id: Number(selectedClassId),
        subject_id: Number(selectedSubjectId),
        component_type: componentType,
        title: gradeTitle.trim(),
        is_released: isReleased,
        entries
      });
      toastSuccess('Nilai Tersimpan', `Berhasil menyimpan ${res.inserted} nilai baru dan ${res.updated} pembaruan.`);
      await loadModeData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Nilai', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleFinalizeToggle = async (finalize: boolean) => {
    if (!selectedClassId || !selectedSubjectId) return;
    setSaving(true);
    try {
      const res = await api.finalizeGrades({
        class_id: Number(selectedClassId),
        subject_id: Number(selectedSubjectId),
        finalize
      });
      toastSuccess(
        finalize ? 'Nilai Difinalisasi' : 'Kunci Finalisasi Dibuka',
        `${res.affectedCount} entri nilai telah ${finalize ? 'dikunci' : 'dibuka kembali'}.`
      );
      await loadModeData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status Finalisasi', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenHistory = async (entry: GradeEntryItem) => {
    try {
      const rows = await api.getGradeEntryHistory(entry.id);
      setHistoryModal({ entry, rows });
    } catch (err: unknown) {
      toastError('Gagal Memuat Riwayat', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadTemplate = async () => {
    if (!selectedClassId) return;
    try {
      const blob = await api.downloadGradeTemplateExcel(Number(selectedClassId));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Template_Nilai_Kelas_${selectedClassId}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      toastError('Gagal Unduh Template', err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportGrades = async () => {
    try {
      const blob = await api.downloadGradeEntriesExcel({
        classId: selectedClassId ? Number(selectedClassId) : undefined,
        subjectId: selectedSubjectId ? Number(selectedSubjectId) : undefined,
        componentType
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Daftar_Nilai_${componentType}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      toastError('Gagal Ekspor Excel', err instanceof Error ? err.message : String(err));
    }
  };

  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedClassId) return;
    try {
      const base64Data = await readFileAsBase64(file);
      const preview = await api.previewGradeExcelImport(Number(selectedClassId), base64Data);
      const nextMap = { ...batchScores };
      let filled = 0;
      for (const r of preview.rows || []) {
        if (r.isValid && r.student_id) {
          nextMap[r.student_id] = { score: String(r.score), notes: r.notes || '' };
          filled++;
        }
      }
      setBatchScores(nextMap);
      toastSuccess(
        'Impor Excel Dimuat ke Formulir',
        `${filled} baris nilai valid terisi otomatis (${preview.invalidCount || 0} baris tidak valid dilewati). Klik "Simpan Nilai Batch" untuk menyimpan.`
      );
    } catch (err: unknown) {
      toastError('Gagal Membaca Excel', err instanceof Error ? err.message : String(err));
    } finally {
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  };

  // --- CBT GRADE IMPORT HANDLERS ---
  const handleOpenCbtImport = async () => {
    setCbtModalOpen(true);
    setCbtPreview(null);
    setSelectedCbtScheduleId('');
    try {
      const list = await api.getEligibleCbtSchedulesForImport();
      setCbtSchedules(list);
      if (list.length > 0) {
        setSelectedCbtScheduleId(String(list[0].id));
        if (selectedClassId) {
          const prev = await api.previewCbtGradeImport(Number(list[0].id), Number(selectedClassId), 'UJIAN_CBT');
          setCbtPreview(prev);
        }
      }
    } catch (err: unknown) {
      toastError('Gagal Memuat Jadwal CBT', err instanceof Error ? err.message : String(err));
    }
  };

  const handlePreviewCbt = async (scheduleId: string) => {
    setSelectedCbtScheduleId(scheduleId);
    setCbtPreview(null);
    if (!scheduleId || !selectedClassId) return;
    try {
      const prev = await api.previewCbtGradeImport(Number(scheduleId), Number(selectedClassId), 'UJIAN_CBT');
      setCbtPreview(prev);
    } catch (err: unknown) {
      toastError('Gagal Pratinjau Nilai CBT', err instanceof Error ? err.message : String(err));
    }
  };

  const handleCommitCbtImport = async () => {
    if (!selectedCbtScheduleId || !selectedClassId) return;
    setCbtImporting(true);
    try {
      const res = await api.commitCbtGradeImport({
        exam_schedule_id: Number(selectedCbtScheduleId),
        class_id: Number(selectedClassId),
        subject_id: selectedSubjectId ? Number(selectedSubjectId) : undefined,
        component_type: 'UJIAN_CBT'
      });
      toastSuccess(
        'Impor Nilai CBT Berhasil',
        `${res.importedCount} nilai CBT berhasil masuk ke daftar nilai tanpa mengubah data asli ujian.`
      );
      setCbtModalOpen(false);
      setComponentType('UJIAN_CBT');
      await loadModeData();
    } catch (err: unknown) {
      toastError('Gagal Impor Nilai CBT', err instanceof Error ? err.message : String(err));
    } finally {
      setCbtImporting(false);
    }
  };

  // --- RAPOR RECORD HANDLER ---
  const handleOpenRaporStudent = (stReport: any) => {
    setActiveRaporStudent(stReport);
    setHomeroomNotesDraft(stReport.homeroom_notes || '');
    setHomeroomStatusDraft(stReport.status === 'FINALIZED' ? 'FINALIZED' : 'DRAFT');
    setHomeroomPublishDraft(Boolean(stReport.published_to_student));
  };

  const handleSaveRaporRecord = async () => {
    if (!activeRaporStudent || !selectedClassId) return;
    setSaving(true);
    try {
      await api.upsertReportCardRecord({
        class_id: Number(selectedClassId),
        student_id: activeRaporStudent.student.id,
        homeroom_teacher_name: activeRaporStudent.homeroom_teacher_name,
        homeroom_notes: homeroomNotesDraft,
        status: homeroomStatusDraft,
        published_to_student: homeroomPublishDraft
      });
      toastSuccess('Data Rapor Diperbarui', `Catatan & status rapor ${activeRaporStudent.student.full_name} disimpan.`);
      setActiveRaporStudent(null);
      await loadModeData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Rapor', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // ============================================================================
  // RENDER: MODE KKM & BOBOT
  // ============================================================================
  if (mode === 'kkm') {
    const totalWeight = policyForm
      ? Number(policyForm.weight_tugas || 0) +
        Number(policyForm.weight_harian || 0) +
        Number(policyForm.weight_ujian || 0) +
        Number(policyForm.weight_praktik || 0) +
        Number(policyForm.weight_proyek || 0)
      : 0;

    return (
      <div className="space-y-6 max-w-4xl">
        <PageHeader
          title="KKM / KKTP dan Bobot Penilaian"
          subtitle="Konfigurasi batas ketuntasan belajar, pembobotan komponen nilai akhir, dan aturan pembulatan"
          breadcrumb={['Penilaian', 'KKM dan Bobot']}
        />

        {loading || !policyForm ? (
          <LoadingSkeleton count={3} height="h-24" />
        ) : (
          <form onSubmit={handleSavePolicy} className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Cakupan Kebijakan</label>
                <select
                  value={policySubjectId}
                  onChange={(e) => setPolicySubjectId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-bold"
                >
                  <option value="">Kebijakan Default Sekolah (Semua Mapel)</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>Override Khusus Mapel: {s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Istilah Ketuntasan</label>
                <select
                  value={policyForm.grading_term}
                  onChange={(e) => setPolicyForm({ ...policyForm, grading_term: e.target.value as 'KKM' | 'KKTP' })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold"
                >
                  <option value="KKM">KKM (Kriteria Ketuntasan Minimal)</option>
                  <option value="KKTP">KKTP (Kriteria Ketercapaian Tujuan Pembelajaran)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nilai {policyForm.grading_term} (0–100)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={policyForm.kkm}
                  onChange={(e) => setPolicyForm({ ...policyForm, kkm: Number(e.target.value) })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Jika Komponen Kosong</label>
                <select
                  value={policyForm.empty_score_policy}
                  onChange={(e) => setPolicyForm({ ...policyForm, empty_score_policy: e.target.value as 'IGNORE' | 'ZERO' })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white"
                >
                  <option value="IGNORE">Abaikan (Proporsional Bobot Terisi)</option>
                  <option value="ZERO">Hitung Sebagai Nilai 0</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mode Pembulatan Nilai Akhir</label>
                <select
                  value={policyForm.rounding_mode}
                  onChange={(e) => setPolicyForm({ ...policyForm, rounding_mode: e.target.value as any })}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white"
                >
                  <option value="ROUND">Pembulatan Standar (ROUND)</option>
                  <option value="CEIL">Pembulatan Ke Atas (CEIL)</option>
                  <option value="FLOOR">Pembulatan Ke Bawah (FLOOR)</option>
                </select>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-800">Pembobotan Komponen Nilai (%)</h4>
                <span
                  className={`px-2.5 py-0.5 rounded font-mono font-bold ${
                    totalWeight === 100 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  Total Bobot: {totalWeight}%
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { key: 'weight_tugas', label: 'Tugas (%)' },
                  { key: 'weight_harian', label: 'Harian (%)' },
                  { key: 'weight_ujian', label: 'Ujian / CBT (%)' },
                  { key: 'weight_praktik', label: 'Praktik (%)' },
                  { key: 'weight_proyek', label: 'Proyek (%)' }
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">{f.label}</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={(policyForm as any)[f.key]}
                      onChange={(e) => setPolicyForm({ ...policyForm, [f.key]: Number(e.target.value) || 0 })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono font-bold"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Kebijakan Penilaian'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  // ============================================================================
  // RENDER: MODE INDIKATOR NILAI
  // ============================================================================
  if (mode === 'indicators') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Indikator Nilai & Capaian Kompetensi"
          subtitle="Kelola rentang skor, predikat, dan deskripsi capaian kompetensi yang digunakan pada Data Rapor"
          breadcrumb={['Penilaian', 'Indikator Nilai']}
          action={
            <button
              type="button"
              onClick={() => {
                setIndForm((prev) => ({
                  ...prev,
                  subject_id: selectedSubjectId || (subjects[0]?.id ? String(subjects[0].id) : ''),
                  level: levelMeta.gradeLevels[0] || 'XII'
                }));
                setIndModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Indikator</span>
            </button>
          }
        />

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs">
          <select
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
          >
            <option value="">Semua Mata Pelajaran</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        {loading ? (
          <LoadingSkeleton count={3} height="h-20" />
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left font-bold">Kode</th>
                  <th className="px-4 py-3 text-left font-bold">Mapel &amp; Tingkat</th>
                  <th className="px-4 py-3 text-center font-bold">Rentang Skor</th>
                  <th className="px-4 py-3 text-center font-bold">Predikat</th>
                  <th className="px-4 py-3 text-left font-bold">Deskripsi Capaian</th>
                  <th className="px-4 py-3 text-right font-bold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {indicators.map((ind) => (
                  <tr key={ind.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-blue-700">{ind.code}</td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900 block">{ind.subject_name}</span>
                      <span className="text-[11px] text-slate-500">Tingkat {ind.level}</span>
                    </td>
                    <td className="px-4 py-3 text-center font-mono font-bold">
                      {ind.min_score} – {ind.max_score}
                    </td>
                    <td className="px-4 py-3 text-center font-black text-emerald-700">{ind.predicate}</td>
                    <td className="px-4 py-3 text-slate-700 max-w-md">{ind.achievement_desc}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteIndicator(ind.id)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
                {indicators.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      Belum ada indikator nilai. Rapor akan menggunakan predikat dan deskripsi standar KKM/KKTP.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <Modal isOpen={indModalOpen} onClose={() => setIndModalOpen(false)} title="Tambah Indikator Nilai">
          <form onSubmit={handleCreateIndicator} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mata Pelajaran *</label>
                <select
                  required
                  value={indForm.subject_id}
                  onChange={(e) => setIndForm({ ...indForm, subject_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Tingkat Kelas *</label>
                <select
                  value={indForm.level}
                  onChange={(e) => setIndForm({ ...indForm, level: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  {levelMeta.gradeLevels.map((lv) => (
                    <option key={lv} value={lv}>Kelas {lv}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kode *</label>
                <input
                  type="text"
                  required
                  value={indForm.code}
                  onChange={(e) => setIndForm({ ...indForm, code: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Skor Min</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={indForm.min_score}
                  onChange={(e) => setIndForm({ ...indForm, min_score: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Skor Maks</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={indForm.max_score}
                  onChange={(e) => setIndForm({ ...indForm, max_score: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Predikat *</label>
                <input
                  type="text"
                  required
                  value={indForm.predicate}
                  onChange={(e) => setIndForm({ ...indForm, predicate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Judul Indikator *</label>
                <input
                  type="text"
                  required
                  value={indForm.title}
                  onChange={(e) => setIndForm({ ...indForm, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Deskripsi Capaian Kompetensi *</label>
              <textarea
                rows={3}
                required
                value={indForm.achievement_desc}
                onChange={(e) => setIndForm({ ...indForm, achievement_desc: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setIndModalOpen(false)} className="px-4 py-2 rounded-xl text-slate-600 font-semibold cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-blue-600 text-white font-bold cursor-pointer">
                Simpan Indikator
              </button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // ============================================================================
  // RENDER: MODE DATA RAPOR
  // ============================================================================
  if (mode === 'rapor') {
    const reports = raporDataset?.students || [];
    return (
      <div className="space-y-6">
        <PageHeader
          title="Data Rapor Peserta Didik"
          subtitle="Kompilasi nilai akhir tertimbang, predikat, deskripsi capaian, kehadiran, ekstrakurikuler, dan catatan wali kelas"
          breadcrumb={['Penilaian', 'Data Rapor']}
          action={
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer print:hidden"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Rapor</span>
            </button>
          }
        />

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs print:hidden">
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            value={raporSemester}
            onChange={(e) => setRaporSemester(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
          >
            <option value="">Semester Aktif ({raporDataset?.academicYear?.semester || '-'})</option>
            <option value="Ganjil">Semester Ganjil</option>
            <option value="Genap">Semester Genap</option>
          </select>
          <span className="ml-auto text-slate-500 font-semibold">
            Wali Kelas: {raporDataset?.classInfo?.homeroom_teacher_name || '-'}
          </span>
        </div>

        {loading ? (
          <LoadingSkeleton count={4} height="h-24" />
        ) : reports.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
            Belum ada siswa aktif pada kelas terpilih.
          </div>
        ) : (
          <div className="space-y-4">
            {reports.map((rep: any) => (
              <div key={rep.student.id} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-4 text-xs break-inside-avoid">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <h4 className="text-sm font-black text-slate-900">{rep.student.full_name}</h4>
                    <p className="text-[11px] text-slate-500">
                      NIS: {rep.student.nis} &bull; {raporDataset?.classInfo?.name} &bull; {schoolName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 print:hidden">
                    <span
                      className={`px-2.5 py-1 rounded-lg font-bold text-[11px] ${
                        rep.status === 'FINALIZED'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {rep.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleOpenRaporStudent(rep)}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                    >
                      Catatan &amp; Status
                    </button>
                  </div>
                </div>

                {rep.subjects.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 text-left font-bold">Mata Pelajaran</th>
                          <th className="px-3 py-2 text-center font-bold">KKM/KKTP</th>
                          <th className="px-3 py-2 text-center font-bold">Nilai Akhir</th>
                          <th className="px-3 py-2 text-center font-bold">Predikat</th>
                          <th className="px-3 py-2 text-left font-bold">Capaian Kompetensi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rep.subjects.map((sub: any) => (
                          <tr key={sub.subject_id}>
                            <td className="px-3 py-2 font-bold text-slate-800">{sub.subject_name}</td>
                            <td className="px-3 py-2 text-center font-mono">{sub.kkm}</td>
                            <td className="px-3 py-2 text-center font-mono font-black text-blue-700">{sub.final_score ?? '-'}</td>
                            <td className="px-3 py-2 text-center font-bold">{sub.predicate}</td>
                            <td className="px-3 py-2 text-slate-600">{sub.achievement_desc}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-slate-400 italic">Belum ada komponen nilai yang diinput pada semester ini.</p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-[11px]">
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="font-bold text-slate-700 block">Rata-rata Keseluruhan</span>
                    <span className="text-base font-black text-slate-900 font-mono">{rep.overall_average ?? '-'}</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="font-bold text-slate-700 block">Kehadiran Semester</span>
                    <span>
                      Hadir: {rep.attendance.HADIR} &bull; Sakit: {rep.attendance.SAKIT} &bull; Izin: {rep.attendance.IZIN} &bull; Alpa: {rep.attendance.ALPA}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="font-bold text-slate-700 block">Catatan Wali Kelas</span>
                    <span className="text-slate-600">{rep.homeroom_notes || 'Belum diisi'}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <Modal
          isOpen={Boolean(activeRaporStudent)}
          onClose={() => setActiveRaporStudent(null)}
          title={`Catatan & Status Rapor: ${activeRaporStudent?.student?.full_name || ''}`}
        >
          <div className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Catatan Wali Kelas</label>
              <textarea
                rows={4}
                value={homeroomNotesDraft}
                onChange={(e) => setHomeroomNotesDraft(e.target.value)}
                placeholder="Tuliskan apresiasi, motivasi, atau saran perkembangan peserta didik..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Status Rapor</label>
                <select
                  value={homeroomStatusDraft}
                  onChange={(e) => setHomeroomStatusDraft(e.target.value as 'DRAFT' | 'FINALIZED')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
                >
                  <option value="DRAFT">Draft</option>
                  <option value="FINALIZED">Finalisasi (Siap Cetak)</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={homeroomPublishDraft}
                    onChange={(e) => setHomeroomPublishDraft(e.target.checked)}
                  />
                  <span>Rilis ringkasan ke siswa</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setActiveRaporStudent(null)} className="px-4 py-2 rounded-xl text-slate-600 font-semibold cursor-pointer">
                Batal
              </button>
              <button type="button" onClick={handleSaveRaporRecord} disabled={saving} className="px-5 py-2 rounded-xl bg-blue-600 text-white font-bold cursor-pointer">
                Simpan Rapor
              </button>
            </div>
          </div>
        </Modal>
      </div>
    );
  }

  // ============================================================================
  // RENDER: MODE INPUT NILAI & NILAI HARIAN + INTEGRASI CBT
  // ============================================================================
  const anyFinalized = gradeEntries.some((g) => Number(g.is_finalized) === 1);

  return (
    <div className="space-y-6">
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx"
        onChange={handleExcelFileSelected}
        className="hidden"
      />

      <PageHeader
        title={mode === 'daily-grades' ? 'Nilai Harian' : 'Input Nilai & Integrasi CBT'}
        subtitle="Input nilai batch per kelas, impor nilai dari Excel atau hasil Ujian CBT resmi, riwayat perubahan, dan finalisasi"
        breadcrumb={[mode === 'daily-grades' ? 'Menu E-Learning' : 'Penilaian', mode === 'daily-grades' ? 'Nilai Harian' : 'Input Nilai']}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleOpenCbtImport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
            >
              <Layers className="w-4 h-4" />
              <span>Impor Nilai CBT</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Template Excel</span>
            </button>
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Impor Excel</span>
            </button>
            <button
              type="button"
              onClick={handleExportGrades}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Ekspor</span>
            </button>
          </div>
        }
      />

      {/* Selector Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs">
        <select
          value={selectedClassId}
          onChange={(e) => setSelectedClassId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={selectedSubjectId}
          onChange={(e) => setSelectedSubjectId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select
          value={componentType}
          onChange={(e) => setComponentType(e.target.value as any)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold text-blue-700"
        >
          <option value="HARIAN">Komponen: Nilai Harian</option>
          <option value="TUGAS">Komponen: Nilai Tugas</option>
          <option value="UJIAN_CBT">Komponen: Ujian / CBT</option>
          <option value="PRAKTIK">Komponen: Praktik</option>
          <option value="PROYEK">Komponen: Proyek</option>
        </select>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleFinalizeToggle(true)}
            disabled={saving || gradeEntries.length === 0}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer disabled:opacity-40"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Finalisasi Nilai</span>
          </button>
          {anyFinalized && user?.roleName === 'admin' && (
            <button
              type="button"
              onClick={() => handleFinalizeToggle(false)}
              disabled={saving}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold cursor-pointer"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Buka Kunci (Admin)</span>
            </button>
          )}
        </div>
      </div>

      {/* Batch Input Card */}
      <form onSubmit={handleSaveBatchGrades} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">Judul / Label Penilaian *</label>
              <input
                type="text"
                required
                value={gradeTitle}
                onChange={(e) => setGradeTitle(e.target.value)}
                placeholder="Contoh: UH 1 / Praktik Bab 2"
                className="px-3 py-2 rounded-xl border border-slate-200 font-bold w-64"
              />
            </div>
            <label className="flex items-center gap-2 pt-5 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isReleased}
                onChange={(e) => setIsReleased(e.target.checked)}
              />
              <span>Rilis langsung ke menu &quot;Nilai Saya&quot; siswa</span>
            </label>
          </div>
          <button
            type="submit"
            disabled={saving || classStudents.length === 0}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Nilai Batch'}</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 text-left font-bold">NIS</th>
                <th className="px-3 py-2.5 text-left font-bold">Nama Siswa</th>
                <th className="px-3 py-2.5 text-left font-bold w-32">Nilai (0–100)</th>
                <th className="px-3 py-2.5 text-left font-bold">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classStudents.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    Belum ada siswa aktif terdaftar di kelas ini. Pilih kelas lain pada filter di atas.
                  </td>
                </tr>
              ) : (
              classStudents.map((st) => (
                <tr key={st.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2 font-mono text-slate-500">{st.nis}</td>
                  <td className="px-3 py-2 font-bold text-slate-900">{st.full_name}</td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={batchScores[st.id]?.score ?? ''}
                      onChange={(e) =>
                        setBatchScores((prev) => ({
                          ...prev,
                          [st.id]: { score: e.target.value, notes: prev[st.id]?.notes || '' }
                        }))
                      }
                      placeholder="0–100"
                      className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono font-bold"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      value={batchScores[st.id]?.notes ?? ''}
                      onChange={(e) =>
                        setBatchScores((prev) => ({
                          ...prev,
                          [st.id]: { score: prev[st.id]?.score || '', notes: e.target.value }
                        }))
                      }
                      placeholder="Catatan opsional..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                    />
                  </td>
                </tr>
              ))
              )}
            </tbody>
          </table>
        </div>
      </form>

      {/* Saved Grade Entries List */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between text-xs">
          <h4 className="font-bold text-slate-900 flex items-center gap-2">
            <Award className="w-4 h-4 text-blue-600" />
            <span>Daftar Nilai Tersimpan ({gradeEntries.length})</span>
          </h4>
        </div>
        {loading ? (
          <div className="p-4"><LoadingSkeleton count={3} height="h-12" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 text-left font-bold">Siswa</th>
                  <th className="px-3 py-2.5 text-left font-bold">Judul</th>
                  <th className="px-3 py-2.5 text-center font-bold">Sumber</th>
                  <th className="px-3 py-2.5 text-center font-bold">Skor</th>
                  <th className="px-3 py-2.5 text-center font-bold">Status</th>
                  <th className="px-3 py-2.5 text-right font-bold">Riwayat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {gradeEntries.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-bold text-slate-900">
                      {g.student_name} <span className="font-mono text-slate-400 font-normal">({g.nis})</span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{g.title}</td>
                    <td className="px-3 py-2.5 text-center">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                        {g.source_type}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono font-black text-blue-700">{g.score}</td>
                    <td className="px-3 py-2.5 text-center">
                      {Number(g.is_finalized) === 1 ? (
                        <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-bold text-[10px]">FINAL</span>
                      ) : Number(g.is_released) === 1 ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px]">DIRILIS</span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-bold text-[10px]">TERSEMBUNYI</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleOpenHistory(g)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>Riwayat</span>
                      </button>
                    </td>
                  </tr>
                ))}
                {gradeEntries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                      Belum ada entri nilai pada filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* CBT Import Modal */}
      <Modal isOpen={cbtModalOpen} onClose={() => setCbtModalOpen(false)} title="Integrasi & Impor Nilai dari Ujian CBT" maxWidth="lg">
        <div className="space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900">
            Impor nilai CBT menyalin skor akhir siswa ke komponen <strong>UJIAN_CBT</strong> tanpa mengubah data asli hasil ujian CBT dan mencegah impor ganda otomatis.
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Pilih Jadwal Ujian CBT</label>
            <select
              value={selectedCbtScheduleId}
              onChange={(e) => handlePreviewCbt(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white font-semibold"
            >
              <option value="">-- Pilih Jadwal CBT --</option>
              {cbtSchedules.map((sch) => (
                <option key={sch.id} value={sch.id}>
                  [{sch.code}] {sch.title} ({sch.subject_name} • {sch.graded_count} hasil)
                </option>
              ))}
            </select>
          </div>

          {cbtPreview && (
            <div className="space-y-3">
              {cbtPreview.alreadyImported ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Nilai dari jadwal CBT ini untuk kelas terpilih sudah pernah diimpor sebelumnya (duplikasi dicegah).</span>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Ditemukan {cbtPreview.totalStudentsWithCbtScore} skor siswa siap diimpor.{' '}
                    {cbtPreview.resultsReleasedToStudents
                      ? 'Nilai akan tampil ke siswa sesuai pengaturan jadwal CBT.'
                      : 'Jadwal CBT belum merilis hasil — nilai impor otomatis disembunyikan dari siswa.'}
                  </span>
                </div>
              )}

              {cbtPreview.rows?.length > 0 && (
                <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2 text-left font-bold">NIS</th>
                        <th className="px-3 py-2 text-left font-bold">Nama Siswa</th>
                        <th className="px-3 py-2 text-center font-bold">Skor CBT</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {cbtPreview.rows.map((r: any) => (
                        <tr key={r.student_id}>
                          <td className="px-3 py-2 font-mono">{r.nis}</td>
                          <td className="px-3 py-2 font-semibold">{r.full_name}</td>
                          <td className="px-3 py-2 text-center font-mono font-bold text-blue-700">{r.total_score}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setCbtModalOpen(false)} className="px-4 py-2 rounded-xl text-slate-600 font-semibold cursor-pointer">
              Tutup
            </button>
            <button
              type="button"
              onClick={handleCommitCbtImport}
              disabled={cbtImporting || !cbtPreview || cbtPreview.alreadyImported || cbtPreview.totalStudentsWithCbtScore === 0}
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {cbtImporting ? 'Mengimpor...' : 'Konfirmasi Impor Nilai CBT'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Grade History Modal */}
      <Modal
        isOpen={Boolean(historyModal)}
        onClose={() => setHistoryModal(null)}
        title={`Riwayat Perubahan Nilai: ${historyModal?.entry.student_name || ''}`}
      >
        {historyModal && (
          <div className="space-y-2 text-xs">
            {historyModal.rows.map((h) => (
              <div key={h.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-slate-900">
                    {h.old_score !== null ? `${h.old_score} → ${h.new_score}` : `Input Awal: ${h.new_score}`}
                  </p>
                  <p className="text-slate-600">{h.reason || '-'}</p>
                </div>
                <div className="text-right text-[11px] text-slate-500">
                  <p className="font-semibold">{h.changed_by_name || 'Sistem'}</p>
                  <p className="font-mono">{new Date(h.changed_at).toLocaleString('id-ID')}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
};
