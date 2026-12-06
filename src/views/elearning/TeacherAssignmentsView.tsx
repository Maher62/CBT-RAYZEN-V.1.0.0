import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { ClassItem, SubjectItem, LearningAssignmentItem } from '../../types';
import {
  ClipboardList,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  Download,
  Paperclip,
  Users,
  Printer,
  FileSpreadsheet,
  ExternalLink
} from 'lucide-react';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas lampiran.'));
    reader.readAsDataURL(file);
  });
}

interface Props {
  mode: 'assignments' | 'recap';
}

export const TeacherAssignmentsView: React.FC<Props> = ({ mode }) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [filterClassId, setFilterClassId] = useState('');
  const [filterSubjectId, setFilterSubjectId] = useState('');

  // Assignments list
  const [assignments, setAssignments] = useState<LearningAssignmentItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LearningAssignmentItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);

  const [form, setForm] = useState({
    class_id: '',
    subject_id: '',
    title: '',
    description: '',
    instructions_html: '',
    assignment_type: 'Tugas Harian',
    answer_format: 'MIXED' as 'TEXT' | 'FILE' | 'LINK' | 'MIXED',
    due_at: '',
    weight: 1,
    max_score: 100,
    allow_resubmit: true,
    allow_late: false,
    show_grade_to_student: true,
    status: 'PUBLISHED' as 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED'
  });

  // Submissions Grading Modal
  const [gradingAssignment, setGradingAssignment] = useState<LearningAssignmentItem | null>(null);
  const [submissionsData, setSubmissionsData] = useState<any | null>(null);
  const [scoreInputs, setScoreInputs] = useState<Record<number, { score: string; feedback: string; status: string }>>({});
  const [gradingSavingId, setGradingSavingId] = useState<number | null>(null);

  // Recap state
  const [recap, setRecap] = useState<{ assignments: any[]; rows: any[] } | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const [clsRes, subRes] = await Promise.all([
        api.getClasses().catch(() => []),
        api.getSubjects().catch(() => [])
      ]);
      setClasses(clsRes);
      setSubjects(subRes);

      if (mode === 'assignments') {
        const list = await api.getLearningAssignments({
          classId: filterClassId ? Number(filterClassId) : undefined,
          subjectId: filterSubjectId ? Number(filterSubjectId) : undefined
        });
        setAssignments(list);
      } else {
        const rec = await api.getAssignmentRecap({
          classId: filterClassId ? Number(filterClassId) : undefined,
          subjectId: filterSubjectId ? Number(filterSubjectId) : undefined
        });
        setRecap(rec);
      }
    } catch (err: unknown) {
      toastError('Gagal Memuat Data Tugas', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode, filterClassId, filterSubjectId]);

  const handleOpenCreate = () => {
    const defaultDue = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
    setEditing(null);
    setAttachedFile(null);
    setForm({
      class_id: classes[0]?.id ? String(classes[0].id) : '',
      subject_id: subjects[0]?.id ? String(subjects[0].id) : '',
      title: '',
      description: '',
      instructions_html: '',
      assignment_type: 'Tugas Harian',
      answer_format: 'MIXED',
      due_at: defaultDue,
      weight: 1,
      max_score: 100,
      allow_resubmit: true,
      allow_late: false,
      show_grade_to_student: true,
      status: 'PUBLISHED'
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (item: LearningAssignmentItem) => {
    setEditing(item);
    setAttachedFile(null);
    setForm({
      class_id: String(item.class_id),
      subject_id: String(item.subject_id),
      title: item.title,
      description: item.description || '',
      instructions_html: item.instructions_html || '',
      assignment_type: item.assignment_type || 'Tugas Harian',
      answer_format: item.answer_format || 'MIXED',
      due_at: item.due_at ? item.due_at.slice(0, 16) : '',
      weight: item.weight || 1,
      max_score: item.max_score || 100,
      allow_resubmit: Number(item.allow_resubmit) === 1,
      allow_late: Number(item.allow_late) === 1,
      show_grade_to_student: Number(item.show_grade_to_student) === 1,
      status: item.status
    });
    setModalOpen(true);
  };

  const handleSaveAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      let attachment: { filename: string; base64Data: string } | null = null;
      if (attachedFile) {
        attachment = { filename: attachedFile.name, base64Data: await readFileAsBase64(attachedFile) };
      }

      const payload = {
        class_id: Number(form.class_id),
        subject_id: Number(form.subject_id),
        title: form.title.trim(),
        description: form.description.trim(),
        instructions_html: form.instructions_html,
        assignment_type: form.assignment_type,
        answer_format: form.answer_format,
        due_at: form.due_at,
        weight: Number(form.weight) || 1,
        max_score: Number(form.max_score) || 100,
        allow_resubmit: form.allow_resubmit,
        allow_late: form.allow_late,
        show_grade_to_student: form.show_grade_to_student,
        status: form.status,
        attachment
      };

      if (editing) {
        await api.updateLearningAssignment(editing.id, payload);
        toastSuccess('Tugas Diperbarui', `Tugas "${payload.title}" berhasil diperbarui.`);
      } else {
        await api.createLearningAssignment(payload);
        toastSuccess('Tugas Ditambahkan', `Tugas "${payload.title}" berhasil diterbitkan.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Tugas', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAssignment = async (item: LearningAssignmentItem) => {
    try {
      await api.deleteLearningAssignment(item.id);
      toastSuccess('Tugas Dihapus', `Tugas "${item.title}" berhasil dihapus.`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenSubmissions = async (item: LearningAssignmentItem) => {
    setGradingAssignment(item);
    setSubmissionsData(null);
    try {
      const res = await api.getAssignmentSubmissions(item.id);
      setSubmissionsData(res);
      const map: Record<number, { score: string; feedback: string; status: string }> = {};
      for (const row of res.rows || []) {
        if (row.submission) {
          map[row.submission.id] = {
            score: row.submission.score !== null && row.submission.score !== undefined ? String(row.submission.score) : '',
            feedback: row.submission.feedback || '',
            status: row.submission.status || 'GRADED'
          };
        }
      }
      setScoreInputs(map);
    } catch (err: unknown) {
      toastError('Gagal Memuat Pengumpulan', err instanceof Error ? err.message : String(err));
    }
  };

  const handleGradeSubmission = async (submissionId: number) => {
    const input = scoreInputs[submissionId];
    if (!input || input.score === '') {
      toastError('Nilai Kosong', 'Masukkan angka skor terlebih dahulu.');
      return;
    }
    setGradingSavingId(submissionId);
    try {
      await api.gradeAssignmentSubmission(submissionId, {
        score: Number(input.score),
        feedback: input.feedback,
        status: input.status === 'REVISION_REQUESTED' ? 'REVISION_REQUESTED' : 'GRADED'
      });
      toastSuccess('Nilai Tersimpan', 'Penilaian pengumpulan tugas berhasil disimpan.');
      if (gradingAssignment) {
        const refreshed = await api.getAssignmentSubmissions(gradingAssignment.id);
        setSubmissionsData(refreshed);
      }
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Nilai', err instanceof Error ? err.message : String(err));
    } finally {
      setGradingSavingId(null);
    }
  };

  const handleExportRecapExcel = async () => {
    try {
      const blob = await api.downloadAssignmentRecapExcel({
        classId: filterClassId ? Number(filterClassId) : undefined,
        subjectId: filterSubjectId ? Number(filterSubjectId) : undefined
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Rekap_Nilai_Tugas_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toastSuccess('Ekspor Berhasil', 'Berkas Excel Rekap Nilai Tugas telah diunduh.');
    } catch (err: unknown) {
      toastError('Gagal Ekspor Excel', err instanceof Error ? err.message : String(err));
    }
  };

  if (mode === 'recap') {
    const cols = recap?.assignments || [];
    const rows = recap?.rows || [];
    return (
      <div className="space-y-6">
        <PageHeader
          title="Rekap Nilai Tugas"
          subtitle="Matriks ketuntasan dan rata-rata nilai tugas seluruh siswa per kelas dan mata pelajaran"
          breadcrumb={['Menu E-Learning', 'Rekap Nilai Tugas']}
          action={
            <div className="flex items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={handleExportRecapExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Ekspor Excel</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak</span>
              </button>
            </div>
          }
        />

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs print:hidden">
          <select
            value={filterClassId}
            onChange={(e) => setFilterClassId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
          >
            <option value="">Semua Kelas</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            value={filterSubjectId}
            onChange={(e) => setFilterSubjectId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
          >
            <option value="">Semua Mata Pelajaran</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        {loading ? (
          <LoadingSkeleton count={4} height="h-24" />
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-3 text-left font-bold">NIS</th>
                  <th className="px-3 py-3 text-left font-bold">Nama Siswa</th>
                  <th className="px-3 py-3 text-left font-bold">Kelas</th>
                  {cols.map((a) => (
                    <th key={a.id} className="px-3 py-3 text-center font-bold min-w-[110px]">
                      <div className="truncate max-w-[140px]" title={a.title}>{a.title}</div>
                      <span className="text-[10px] font-normal text-slate-400">{a.subject_name}</span>
                    </th>
                  ))}
                  <th className="px-3 py-3 text-center font-bold">Rata-rata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.student_id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-mono text-slate-500">{r.nis}</td>
                    <td className="px-3 py-2.5 font-bold text-slate-900">{r.full_name}</td>
                    <td className="px-3 py-2.5 text-slate-600">{r.class_name}</td>
                    {cols.map((a) => {
                      const cell = r.cells?.[a.id];
                      return (
                        <td key={a.id} className="px-3 py-2.5 text-center tabular-nums">
                          {!cell || cell.status === 'BELUM_KUMPUL' ? (
                            <span className="text-slate-400">Belum</span>
                          ) : cell.score !== null ? (
                            <span className="font-bold text-emerald-700">{cell.score}</span>
                          ) : (
                            <span className="text-amber-600 font-semibold">Menunggu</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2.5 text-center font-black text-blue-700 tabular-nums">
                      {r.average_score ?? '-'}
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={4 + cols.length} className="px-4 py-8 text-center text-slate-400">
                      Belum ada data rekap tugas pada filter ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // ASSIGNMENTS MANAGEMENT MODE
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tugas Pembelajaran"
        subtitle="Buat tugas terstruktur, pantau pengumpulan siswa, dan berikan penilaian serta umpan balik"
        breadcrumb={['Menu E-Learning', 'Tugas']}
        action={
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Tugas Baru</span>
          </button>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs">
        <select
          value={filterClassId}
          onChange={(e) => setFilterClassId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          <option value="">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={filterSubjectId}
          onChange={(e) => setFilterSubjectId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          <option value="">Semua Mata Pelajaran</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton count={4} height="h-24" />
      ) : assignments.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500 space-y-2">
          <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="font-bold text-slate-700">Belum ada tugas yang dibuat</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {assignments.map((a) => (
            <div
              key={a.id}
              className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-4 text-xs"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[10px]">
                    {a.assignment_type} &bull; {a.answer_format}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    Tenggat: {new Date(a.due_at).toLocaleString('id-ID')}
                  </span>
                </div>
                <h4 className="text-sm font-black text-slate-900">{a.title}</h4>
                <p className="text-slate-600 font-medium">
                  {a.subject_name} &bull; {a.class_name} &bull; Skor Maks: {a.max_score}
                </p>
                {a.description && <p className="text-slate-500 line-clamp-2">{a.description}</p>}

                <div className="flex items-center gap-3 pt-1 text-[11px] font-semibold">
                  <span className="text-blue-700">
                    Kumpul: {a.submitted_count ?? 0} / {a.total_students ?? 0}
                  </span>
                  <span className="text-emerald-700">Dinilai: {a.graded_count ?? 0}</span>
                  <span className="text-slate-500">
                    {Number(a.show_grade_to_student) === 1 ? 'Nilai Tampil ke Siswa' : 'Nilai Disembunyikan'}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleOpenSubmissions(a)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Periksa &amp; Nilai ({a.submitted_count ?? 0})</span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(a)}
                    className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteAssignment(a)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Create / Edit Assignment */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Tugas Pembelajaran' : 'Buat Tugas Baru'}
        maxWidth="lg"
      >
        <form onSubmit={handleSaveAssignment} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kelas *</label>
              <select
                required
                value={form.class_id}
                onChange={(e) => setForm({ ...form, class_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">Pilih Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Mata Pelajaran *</label>
              <select
                required
                value={form.subject_id}
                onChange={(e) => setForm({ ...form, subject_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">Pilih Mapel</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Judul Tugas *</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Contoh: Latihan Subnetting IPv4"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Format Jawaban</label>
              <select
                value={form.answer_format}
                onChange={(e) => setForm({ ...form, answer_format: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="MIXED">Campuran (Teks/File/Link)</option>
                <option value="TEXT">Teks Langsung</option>
                <option value="FILE">Unggah Berkas</option>
                <option value="LINK">Tautan URL</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tenggat Waktu *</label>
              <input
                type="datetime-local"
                required
                value={form.due_at}
                onChange={(e) => setForm({ ...form, due_at: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Skor Maksimal</label>
              <input
                type="number"
                min={10}
                max={1000}
                value={form.max_score}
                onChange={(e) => setForm({ ...form, max_score: Number(e.target.value) || 100 })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Instruksi &amp; Deskripsi Tugas</label>
            <textarea
              rows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value, instructions_html: e.target.value })}
              placeholder="Jelaskan langkah pengerjaan tugas dan kriteria penilaian..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allow_resubmit}
                onChange={(e) => setForm({ ...form, allow_resubmit: e.target.checked })}
              />
              <span>Izinkan revisi / kirim ulang</span>
            </label>
            <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allow_late}
                onChange={(e) => setForm({ ...form, allow_late: e.target.checked })}
              />
              <span>Izinkan kumpul terlambat</span>
            </label>
            <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.show_grade_to_student}
                onChange={(e) => setForm({ ...form, show_grade_to_student: e.target.checked })}
              />
              <span>Tampilkan nilai ke siswa</span>
            </label>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Lampiran Soal / Lembar Kerja (Opsional)</label>
            <input
              type="file"
              onChange={(e) => setAttachedFile(e.target.files?.[0] || null)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Tugas'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Submissions & Grading */}
      <Modal
        isOpen={Boolean(gradingAssignment)}
        onClose={() => setGradingAssignment(null)}
        title={`Penilaian Tugas: ${gradingAssignment?.title || ''}`}
        maxWidth="xl"
      >
        {!submissionsData ? (
          <LoadingSkeleton count={3} height="h-16" />
        ) : (
          <div className="space-y-3 text-xs max-h-[70vh] overflow-y-auto pr-1">
            {(submissionsData.rows || []).map((row: any) => {
              const sub = row.submission;
              const inp = sub ? scoreInputs[sub.id] : null;
              return (
                <div key={row.student_id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900">{row.full_name}</span>
                      <span className="ml-2 font-mono text-slate-500">({row.nis})</span>
                    </div>
                    {sub ? (
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          sub.status === 'GRADED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : sub.is_late
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {sub.status} {sub.is_late ? '(Terlambat)' : ''}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-600 font-bold text-[10px]">
                        BELUM MENGUMPULKAN
                      </span>
                    )}
                  </div>

                  {sub && (
                    <>
                      {sub.answer_text && (
                        <div className="p-2.5 rounded-lg bg-white border border-slate-200 whitespace-pre-wrap text-slate-700">
                          {sub.answer_text}
                        </div>
                      )}
                      {sub.submission_url && (
                        <a
                          href={sub.submission_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>{sub.submission_url}</span>
                        </a>
                      )}
                      {sub.attachments?.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {sub.attachments.map((att: any) => (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => api.downloadPrivateElearningFile(att.id, att.original_filename)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 font-semibold cursor-pointer"
                            >
                              <Paperclip className="w-3 h-3" />
                              <span>{att.original_filename}</span>
                              <Download className="w-3 h-3 text-blue-600" />
                            </button>
                          ))}
                        </div>
                      )}

                      {inp && (
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-200 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">
                              Skor (0-{gradingAssignment?.max_score || 100})
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={gradingAssignment?.max_score || 100}
                              step="0.5"
                              value={inp.score}
                              onChange={(e) =>
                                setScoreInputs((prev) => ({
                                  ...prev,
                                  [sub.id]: { ...prev[sub.id], score: e.target.value }
                                }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono font-bold"
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">Umpan Balik Guru</label>
                            <input
                              type="text"
                              value={inp.feedback}
                              onChange={(e) =>
                                setScoreInputs((prev) => ({
                                  ...prev,
                                  [sub.id]: { ...prev[sub.id], feedback: e.target.value }
                                }))
                              }
                              placeholder="Catatan untuk siswa..."
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">Status</label>
                            <select
                              value={inp.status}
                              onChange={(e) =>
                                setScoreInputs((prev) => ({
                                  ...prev,
                                  [sub.id]: { ...prev[sub.id], status: e.target.value }
                                }))
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                            >
                              <option value="GRADED">Dinilai (GRADED)</option>
                              <option value="REVISION_REQUESTED">Minta Revisi</option>
                            </select>
                          </div>
                          <div className="sm:col-span-2">
                            <button
                              type="button"
                              onClick={() => handleGradeSubmission(sub.id)}
                              disabled={gradingSavingId === sub.id}
                              className="w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Simpan</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
};
