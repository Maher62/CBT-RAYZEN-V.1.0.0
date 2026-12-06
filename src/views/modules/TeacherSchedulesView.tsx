import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { ExamScheduleItem, ExamPackageItem, QuestionBankItem, ClassItem } from '../../types';
import { formatJakartaDateTimeLocal, jakartaLocalToIso } from '../../utils/datetime';
import {
  CalendarCheck,
  Plus,
  Send,
  Edit2,
  Clock,
  AlertCircle,
  CheckCircle2,
  XCircle,
  FileText,
  Trash2
} from 'lucide-react';

export const TeacherSchedulesView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [packages, setPackages] = useState<ExamPackageItem[]>([]);
  const [mySubjects, setMySubjects] = useState<any[]>([]);
  const [questionBanks, setQuestionBanks] = useState<QuestionBankItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ExamScheduleItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [submittingId, setSubmittingId] = useState<number | null>(null);
  const [clashTitlesModal, setClashTitlesModal] = useState<string | null>(null);

  // Delete modal states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [scheduleToDelete, setScheduleToDelete] = useState<ExamScheduleItem | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);

  const [formData, setFormData] = useState({
    code: '',
    title: '',
    question_bank_id: 0,
    exam_package_id: null as number | null,
    start_time: formatJakartaDateTimeLocal(new Date()),
    end_time: formatJakartaDateTimeLocal(new Date(Date.now() + 48 * 3600 * 1000)),
    duration_minutes: 60,
    target_class_ids: [] as number[],
    shuffle_questions: true,
    shuffle_options: true,
    require_token: true
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [sch, subjs, banks, cls, pkgs] = await Promise.all([
        api.getTeacherSchedules(),
        api.getTeacherSubjects(),
        api.getQuestionBanks(),
        api.getClasses(),
        api.getExamPackages().catch(() => [])
      ]);
      setSchedules(sch);
      setMySubjects(subjs);
      setClasses(cls);
      setPackages(pkgs);

      // Filter banks to only those belonging to teacher's subjects
      const teacherSubjectIds = new Set(subjs.map((s: any) => s.id));
      const relevantBanks = banks.filter((b) => teacherSubjectIds.has(b.subject_id));
      setQuestionBanks(relevantBanks);

      if (relevantBanks.length > 0 && formData.question_bank_id === 0) {
        setFormData((prev) => ({ ...prev, question_bank_id: relevantBanks[0].id }));
      }
    } catch (err: unknown) {
      toastError('Gagal Memuat Data', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateModal = () => {
    setEditingSchedule(null);
    setFormData({
      code: `TKA-GURU-${Date.now().toString().slice(-4)}`,
      title: '',
      question_bank_id: questionBanks.length > 0 ? questionBanks[0].id : 0,
      exam_package_id: null,
      start_time: formatJakartaDateTimeLocal(new Date()),
      end_time: formatJakartaDateTimeLocal(new Date(Date.now() + 48 * 3600 * 1000)),
      duration_minutes: 60,
      target_class_ids: classes.map((c) => c.id),
      shuffle_questions: true,
      shuffle_options: true,
      require_token: true
    });
    setIsModalOpen(true);
  };

  const openEditModal = (sch: ExamScheduleItem) => {
    if (sch.approval_status !== 'draft' && sch.approval_status !== 'rejected') {
      toastError('Akses Dibatasi', 'Jadwal yang sudah diajukan atau disetujui tidak dapat diedit langsung.');
      return;
    }
    setEditingSchedule(sch);
    setFormData({
      code: sch.code,
      title: sch.title,
      question_bank_id: sch.question_bank_id,
      exam_package_id: sch.exam_package_id ?? null,
      start_time: formatJakartaDateTimeLocal(sch.start_time),
      end_time: formatJakartaDateTimeLocal(sch.end_time),
      duration_minutes: sch.duration_minutes,
      target_class_ids: Array.isArray(sch.target_class_ids)
        ? (sch.target_class_ids as any)
        : typeof sch.target_class_ids === 'string'
          ? (JSON.parse(sch.target_class_ids || '[]') as number[])
          : [],
      shuffle_questions: sch.shuffle_questions === 1,
      shuffle_options: sch.shuffle_options === 1,
      require_token: sch.require_token === 1
    });
    setIsModalOpen(true);
  };

  const executeSave = async () => {
    setSaving(true);
    try {
      const payload = {
        ...formData,
        start_time: jakartaLocalToIso(formData.start_time),
        end_time: jakartaLocalToIso(formData.end_time)
      };
      if (editingSchedule) {
        await api.updateTeacherSchedule(editingSchedule.id, payload);
        toastSuccess('Jadwal Diperbarui', 'Perubahan jadwal ujian berhasil disimpan.');
      } else {
        await api.createTeacherSchedule(payload);
        toastSuccess('Jadwal Dibuat', 'Jadwal draf berhasil dibuat. Silakan ajukan ke Administrator/Operator untuk persetujuan.');
      }
      setIsModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const startIso = jakartaLocalToIso(formData.start_time);
    const endIso = jakartaLocalToIso(formData.end_time);
    if (new Date(startIso) >= new Date(endIso)) {
      toastError('Rentang Waktu Tidak Valid', 'Waktu mulai ujian harus lebih awal daripada waktu selesai.');
      return;
    }
    setSaving(true);
    try {
      try {
        const conflictCheck = await api.checkScheduleConflict({
          target_class_ids: formData.target_class_ids,
          start_time: startIso,
          end_time: endIso,
          exclude_schedule_id: editingSchedule?.id
        });
        if (conflictCheck.hasClash) {
          const clashTitles = conflictCheck.clashes.map((c) => c.title).join(', ');
          setSaving(false);
          setClashTitlesModal(clashTitles);
          return;
        }
      } catch {
        // Fallback silently if conflict check fails
      }
      await executeSave();
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitForApproval = async (id: number) => {
    setSubmittingId(id);
    try {
      await api.submitTeacherSchedule(id);
      toastSuccess('Jadwal Diajukan', 'Jadwal ujian berhasil diajukan ke Administrator / Operator untuk persetujuan verifikasi.');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengajukan Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setSubmittingId(null);
    }
  };

  const openDeleteModal = (s: ExamScheduleItem) => {
    if (s.approval_status !== 'draft' && s.approval_status !== 'rejected') {
      toastError('Akses Dibatasi', 'Hanya jadwal berstatus Draf atau Ditolak yang dapat dihapus oleh Guru.');
      return;
    }
    setScheduleToDelete(s);
    setDeleteModalOpen(true);
  };

  const handleDeleteSubmit = async () => {
    if (!scheduleToDelete) return;
    setDeletingLoading(true);
    try {
      const res = await api.deleteTeacherSchedule(scheduleToDelete.id);
      toastSuccess('Jadwal Dihapus', res.message || 'Jadwal draf berhasil dihapus.');
      setDeleteModalOpen(false);
      setScheduleToDelete(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingLoading(false);
    }
  };

  const renderApprovalBadge = (status?: string) => {
    switch (status) {
      case 'approved':
        return (
          <Badge variant="success">
            <CheckCircle2 className="w-3 h-3" />
            <span>Disetujui</span>
          </Badge>
        );
      case 'pending_approval':
        return (
          <Badge variant="warning">
            <Clock className="w-3 h-3" />
            <span>Menunggu Verifikasi</span>
          </Badge>
        );
      case 'rejected':
        return (
          <Badge variant="danger">
            <XCircle className="w-3 h-3" />
            <span>Ditolak / Revisi</span>
          </Badge>
        );
      case 'draft':
      default:
        return (
          <Badge variant="neutral">
            <FileText className="w-3 h-3" />
            <span>Draf</span>
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jadwal Ujian Mata Pelajaran Saya"
        subtitle="Kelola jadwal ujian untuk mata pelajaran yang Anda ampu dan ajukan persetujuan ke Admin/Operator"
        breadcrumb={['Guru', 'Jadwal Ujian']}
        action={
          <button
            onClick={openCreateModal}
            disabled={questionBanks.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Usulan Jadwal</span>
          </button>
        }
      />

      {/* Info Card Mata Pelajaran yang Diampu */}
      <div className="bg-gradient-to-r from-blue-900 to-indigo-950 rounded-2xl p-5 text-white shadow-sm border border-blue-800">
        <h3 className="text-sm font-bold flex items-center gap-2">
          <CalendarCheck className="w-4 h-4 text-cyan-400" />
          Kewenangan Mengampu Guru
        </h3>
        <p className="text-xs text-blue-200 mt-1">
          Anda hanya diizinkan membuat jadwal ujian untuk mata pelajaran dan bank soal yang ditugaskan kepada Anda.
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          {mySubjects.length === 0 ? (
            <span className="text-xs text-amber-300 italic">Belum ada mata pelajaran yang ditugaskan ke akun Anda. Hubungi Administrator.</span>
          ) : (
            mySubjects.map((sub: any) => (
              <span key={sub.id} className="px-3 py-1 bg-white/10 rounded-lg text-xs font-semibold backdrop-blur-xs border border-white/15">
                {sub.code} — {sub.name} (Tingkat {sub.level || 'Semua'})
              </span>
            ))
          )}
        </div>
      </div>

      {/* Table Schedules */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={4} height="h-12" />
          </div>
        ) : schedules.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <CalendarCheck className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-bold text-slate-700">Belum Ada Usulan Jadwal Ujian</p>
            <p className="text-xs text-slate-400 mt-1">
              Klik &quot;Buat Usulan Jadwal&quot; untuk mengajukan jadwal ujian mata pelajaran Anda.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Kode & Judul Ujian</th>
                  <th className="py-3 px-4">Bank Soal & Mapel</th>
                  <th className="py-3 px-4">Durasi & Waktu</th>
                  <th className="py-3 px-4">Token Server</th>
                  <th className="py-3 px-4">Status Approval</th>
                  <th className="py-3 px-4 text-center">Aksi Guru</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <span className="font-mono text-[10px] font-bold text-blue-700 block">{s.code}</span>
                      <span className="font-bold text-slate-900 text-sm">{s.title}</span>
                      {s.rejection_reason && (
                        <div className="mt-1 flex items-start gap-1 p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px]">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span><strong>Alasan Ditolak:</strong> {s.rejection_reason}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-slate-800">{s.subject_name}</span>
                      <span className="block text-[10px] text-slate-400">{s.question_bank_title}</span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-mono font-bold text-slate-700 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-cyan-600" />
                        {s.duration_minutes} Menit
                      </span>
                      <span className="block text-[10px] text-slate-400">
                        {new Date(s.start_time).toLocaleDateString('id-ID')}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono">
                      {s.approval_status === 'approved' ? (
                        <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-bold border border-blue-200">
                          {s.current_token}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic text-[11px]">Rilis pasca approval</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {renderApprovalBadge(s.approval_status)}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="inline-flex items-center gap-1.5">
                        {(s.approval_status === 'draft' || s.approval_status === 'rejected') && (
                          <>
                            <button
                              onClick={() => openEditModal(s)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
                              title="Edit Jadwal"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-blue-600" />
                            </button>
                            <button
                              onClick={() => openDeleteModal(s)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-600 transition-colors cursor-pointer"
                              title="Hapus Usulan Draf"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                            </button>
                            <button
                              onClick={() => handleSubmitForApproval(s.id)}
                              disabled={submittingId === s.id}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                              title="Ajukan ke Admin"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{submittingId === s.id ? 'Mengajukan...' : 'Ajukan'}</span>
                            </button>
                          </>
                        )}
                        {s.approval_status === 'pending_approval' && (
                          <span className="text-[11px] text-amber-600 font-medium italic">Sedang diverifikasi Admin</span>
                        )}
                        {s.approval_status === 'approved' && (
                          <span className="text-[11px] text-emerald-600 font-bold">Siap diuji</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Form Tambah / Edit */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingSchedule ? `Edit Usulan Jadwal (${editingSchedule.code})` : 'Buat Usulan Jadwal Ujian Baru'}
        maxWidth="xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kode Jadwal *</label>
            <input
              type="text"
              required
              value={formData.code}
              onChange={(e) => setFormData({ ...formData, code: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Judul / Nama Ujian *</label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="Contoh: Asesmen Sumatif Akhir Semester - TKJ"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Pilih Bank Soal Mata Pelajaran Anda *</label>
              <select
                value={formData.question_bank_id}
                onChange={(e) => setFormData({ ...formData, question_bank_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
              >
                {questionBanks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.subject_name || 'Mapel Anda'}) — {b.question_count || b.total_questions || 0} Soal
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kelompok Paket Ujian (Opsional)</label>
              <select
                value={formData.exam_package_id ?? ''}
                onChange={(e) =>
                  setFormData({ ...formData, exam_package_id: e.target.value ? Number(e.target.value) : null })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
              >
                <option value="">-- Tanpa Kelompok Paket --</option>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Waktu Mulai *</label>
              <input
                type="datetime-local"
                required
                value={formData.start_time}
                onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Waktu Selesai *</label>
              <input
                type="datetime-local"
                required
                value={formData.end_time}
                onChange={(e) => setFormData({ ...formData, end_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Durasi Pengerjaan (Menit) *</label>
              <input
                type="number"
                min="10"
                max="300"
                required
                value={formData.duration_minutes}
                onChange={(e) => setFormData({ ...formData, duration_minutes: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex flex-col justify-end space-y-2 pb-1">
              <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={formData.shuffle_questions}
                  onChange={(e) => setFormData({ ...formData, shuffle_questions: e.target.checked })}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                Acak Urutan Soal
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={formData.shuffle_options}
                  onChange={(e) => setFormData({ ...formData, shuffle_options: e.target.checked })}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                Acak Pilihan Jawaban
              </label>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Target Kelas Ujian *</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200 max-h-36 overflow-y-auto">
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-2 cursor-pointer text-slate-700">
                  <input
                    type="checkbox"
                    checked={formData.target_class_ids.includes(c.id)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setFormData({ ...formData, target_class_ids: [...formData.target_class_ids, c.id] });
                      } else {
                        setFormData({
                          ...formData,
                          target_class_ids: formData.target_class_ids.filter((id) => id !== c.id)
                        });
                      }
                    }}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editingSchedule ? 'Simpan Perubahan' : 'Simpan Draf Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus Usulan Jadwal Guru */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setScheduleToDelete(null);
        }}
        title="Hapus Usulan Jadwal Ujian"
        maxWidth="sm"
      >
        <div className="space-y-4 text-xs">
          {scheduleToDelete && (
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
              <span className="font-mono text-[10px] font-bold text-blue-700">{scheduleToDelete.code}</span>
              <p className="font-bold text-slate-800 text-sm mt-0.5">{scheduleToDelete.title}</p>
              <p className="text-slate-500 text-[11px] mt-1">
                {scheduleToDelete.subject_name} • {scheduleToDelete.duration_minutes} Menit
              </p>
            </div>
          )}

          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <p className="font-bold">Konfirmasi Penghapusan</p>
              <p className="text-[11px] text-amber-700 mt-0.5">
                Apakah Anda yakin ingin menghapus usulan draf jadwal ini? Tindakan ini tidak dapat dibatalkan.
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => {
                setDeleteModalOpen(false);
                setScheduleToDelete(null);
              }}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deletingLoading}
              onClick={handleDeleteSubmit}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {deletingLoading ? 'Menghapus...' : 'Ya, Hapus Draf'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Konfirmasi Bentrok Jadwal Guru */}
      <Modal
        isOpen={Boolean(clashTitlesModal)}
        onClose={() => setClashTitlesModal(null)}
        title="Peringatan Potensi Bentrok Jadwal"
        maxWidth="sm"
      >
        {clashTitlesModal && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Jadwal Bersamaan Terdeteksi</p>
                <p className="mt-1 leading-relaxed text-[11px]">
                  Kelas target memiliki irisan waktu dengan jadwal: <strong>{clashTitlesModal}</strong>. Tetap lanjutkan penyimpanan draf jadwal ini?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setClashTitlesModal(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Periksa Ulang
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setClashTitlesModal(null);
                  await executeSave();
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                Tetap Simpan Draf
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
