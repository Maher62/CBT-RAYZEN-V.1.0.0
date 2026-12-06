import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { ExamScheduleItem, ExamPackageItem, QuestionBankItem, ClassItem, StudentCardItem } from '../../types';
import { formatJakartaDateTimeLocal, jakartaLocalToIso } from '../../utils/datetime';
import { ExamAttendanceModal } from '../../components/exam/ExamAttendanceModal';
import {
  CalendarCheck,
  Plus,
  RefreshCw,
  Clock,
  Users,
  ToggleLeft,
  ToggleRight,
  CheckCircle,
  XCircle,
  AlertCircle,
  CreditCard,
  Printer,
  ClipboardList,
  Edit2,
  Trash2,
  ShieldAlert
} from 'lucide-react';

export const ExamSchedulesView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [packages, setPackages] = useState<ExamPackageItem[]>([]);
  const [banks, setBanks] = useState<QuestionBankItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshingId, setRefreshingId] = useState<number | null>(null);

  // Paket Ujian Modal states
  const [packageModalOpen, setPackageModalOpen] = useState(false);
  const [newPackageForm, setNewPackageForm] = useState({ code: '', title: '', description: '' });
  const [savingPackage, setSavingPackage] = useState(false);

  // Clash confirmation Modal (replaces window.confirm)
  const [clashModal, setClashModal] = useState<{ mode: 'create' | 'edit'; clashTitles: string } | null>(null);

  // Edit Schedule Modal states
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ExamScheduleItem | null>(null);
  const [editFormData, setEditFormData] = useState({
    code: '',
    title: '',
    question_bank_id: 1,
    exam_package_id: null as number | null,
    academic_year_id: 1,
    start_time: '',
    end_time: '',
    duration_minutes: 45,
    target_class_ids: [] as number[],
    shuffle_questions: true,
    shuffle_options: true,
    show_results: false,
    require_token: true,
    allow_proctor_reset: true,
    is_active: true,
    approval_status: 'approved' as 'draft' | 'pending_approval' | 'approved' | 'rejected'
  });

  // Delete Schedule Modal states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [scheduleToDelete, setScheduleToDelete] = useState<ExamScheduleItem | null>(null);
  const [deletingLoading, setDeletingLoading] = useState(false);

  // Approval Modal states
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectingScheduleId, setRejectingScheduleId] = useState<number | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [approvalActionLoading, setApprovalActionLoading] = useState(false);

  // Cards Modal state
  const [cardsModalOpen, setCardsModalOpen] = useState(false);
  const [cardData, setCardData] = useState<StudentCardItem[]>([]);
  const [loadingCards, setLoadingCards] = useState(false);

  // Attendance & Berita Acara Modal state
  const [attendanceModalOpen, setAttendanceModalOpen] = useState(false);
  const [selectedAttendanceScheduleId, setSelectedAttendanceScheduleId] = useState<number>(0);

  const [formData, setFormData] = useState({
    code: '',
    title: '',
    question_bank_id: 1,
    exam_package_id: null as number | null,
    academic_year_id: 1,
    start_time: formatJakartaDateTimeLocal(new Date()),
    end_time: formatJakartaDateTimeLocal(new Date(Date.now() + 48 * 3600 * 1000)),
    duration_minutes: 45,
    target_class_ids: [] as number[],
    shuffle_questions: true,
    shuffle_options: true,
    show_results: false,
    require_token: true
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [sch, b, c, pkgs] = await Promise.all([
        api.getExamSchedules(),
        api.getQuestionBanks(),
        api.getClasses(),
        api.getExamPackages().catch(() => [])
      ]);
      setSchedules(sch);
      setBanks(b);
      setClasses(c);
      setPackages(pkgs);
      if (b.length > 0) setFormData((prev) => ({ ...prev, question_bank_id: b[0].id }));
      if (c.length > 0) setFormData((prev) => ({ ...prev, target_class_ids: c.map((cls) => cls.id) }));
    } catch (err: unknown) {
      toastError('Gagal Memuat Data', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const executeCreate = async () => {
    setSaving(true);
    try {
      const payload = {
        ...formData,
        start_time: jakartaLocalToIso(formData.start_time),
        end_time: jakartaLocalToIso(formData.end_time)
      };
      const res = await api.createExamSchedule(payload);
      toastSuccess('Jadwal Dibuat', `Jadwal ${formData.title} berhasil dibuat. Token: ${res.current_token}`);
      setIsModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Membuat Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const startIso = jakartaLocalToIso(formData.start_time);
    const endIso = jakartaLocalToIso(formData.end_time);
    if (new Date(startIso) >= new Date(endIso)) {
      toastError('Rentang Waktu Tidak Valid', 'Waktu mulai ujian harus lebih awal daripada waktu selesai ujian.');
      return;
    }
    setSaving(true);
    try {
      try {
        const conflictCheck = await api.checkScheduleConflict({
          target_class_ids: formData.target_class_ids,
          start_time: startIso,
          end_time: endIso
        });
        if (conflictCheck.hasClash) {
          const clashTitles = conflictCheck.clashes.map((c) => c.title).join(', ');
          setSaving(false);
          setClashModal({ mode: 'create', clashTitles });
          return;
        }
      } catch {
        // Fallback silently if conflict check fails
      }
      await executeCreate();
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (s: ExamScheduleItem) => {
    setEditingSchedule(s);
    let targetClassIds: number[] = [];
    try {
      targetClassIds = Array.isArray(s.target_class_ids)
        ? (s.target_class_ids as any)
        : typeof s.target_class_ids === 'string'
        ? JSON.parse(s.target_class_ids || '[]')
        : [];
    } catch {
      targetClassIds = [];
    }

    setEditFormData({
      code: s.code,
      title: s.title,
      question_bank_id: s.question_bank_id,
      exam_package_id: s.exam_package_id ?? null,
      academic_year_id: s.academic_year_id || 1,
      start_time: formatJakartaDateTimeLocal(s.start_time),
      end_time: formatJakartaDateTimeLocal(s.end_time),
      duration_minutes: s.duration_minutes,
      target_class_ids: targetClassIds,
      shuffle_questions: s.shuffle_questions === 1,
      shuffle_options: s.shuffle_options === 1,
      show_results: s.show_results === 1,
      require_token: s.require_token === 1,
      allow_proctor_reset: s.allow_proctor_reset === 1,
      is_active: s.is_active === 1,
      approval_status: s.approval_status || 'approved'
    });
    setIsEditModalOpen(true);
  };

  const executeEditSubmit = async () => {
    if (!editingSchedule) return;
    setSaving(true);
    try {
      const payload = {
        ...editFormData,
        start_time: jakartaLocalToIso(editFormData.start_time),
        end_time: jakartaLocalToIso(editFormData.end_time)
      };
      await api.updateExamSchedule(editingSchedule.id, payload);
      toastSuccess('Jadwal Diperbarui', `Jadwal "${editFormData.title}" berhasil diperbarui.`);
      setIsEditModalOpen(false);
      setEditingSchedule(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Memperbarui Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;
    const startIso = jakartaLocalToIso(editFormData.start_time);
    const endIso = jakartaLocalToIso(editFormData.end_time);
    if (new Date(startIso) >= new Date(endIso)) {
      toastError('Rentang Waktu Tidak Valid', 'Waktu mulai ujian harus lebih awal daripada waktu selesai ujian.');
      return;
    }
    setSaving(true);
    try {
      try {
        const conflictCheck = await api.checkScheduleConflict({
          target_class_ids: editFormData.target_class_ids,
          start_time: startIso,
          end_time: endIso,
          exclude_schedule_id: editingSchedule.id
        });
        if (conflictCheck.hasClash) {
          const clashTitles = conflictCheck.clashes.map((c) => c.title).join(', ');
          setSaving(false);
          setClashModal({ mode: 'edit', clashTitles });
          return;
        }
      } catch {
        // Fallback silently if conflict check fails
      }
      await executeEditSubmit();
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPackageForm.code.trim() || !newPackageForm.title.trim()) return;
    setSavingPackage(true);
    try {
      await api.createExamPackage({
        code: newPackageForm.code.trim(),
        title: newPackageForm.title.trim(),
        description: newPackageForm.description.trim() || undefined,
        academic_year_id: 1
      });
      toastSuccess('Paket Ujian Dibuat', `Paket "${newPackageForm.title}" berhasil ditambahkan.`);
      setNewPackageForm({ code: '', title: '', description: '' });
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Membuat Paket', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPackage(false);
    }
  };

  const handleDeletePackage = async (id: number) => {
    try {
      await api.deleteExamPackage(id);
      toastSuccess('Paket Dihapus', 'Paket ujian berhasil dihapus.');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus Paket', err instanceof Error ? err.message : String(err));
    }
  };

  const openDeleteModal = (s: ExamScheduleItem) => {
    setScheduleToDelete(s);
    setDeleteModalOpen(true);
  };

  const handleDeleteSubmit = async () => {
    if (!scheduleToDelete) return;
    setDeletingLoading(true);
    try {
      const res = await api.deleteExamSchedule(scheduleToDelete.id);
      toastSuccess('Jadwal Dihapus', res.message || `Jadwal "${scheduleToDelete.title}" berhasil dihapus permanen.`);
      setDeleteModalOpen(false);
      setScheduleToDelete(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingLoading(false);
    }
  };

  const handleRefreshToken = async (id: number) => {
    try {
      setRefreshingId(id);
      const res = await api.refreshToken(id);
      toastSuccess('Token Baru Dirilis', `Token ujian: ${res.token}`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Rilis Token', err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshingId(null);
    }
  };

  const handleToggle = async (id: number, currentActive: number) => {
    try {
      await api.toggleSchedule(id, currentActive !== 1);
      toastSuccess('Status Diubah', currentActive === 1 ? 'Jadwal dinonaktifkan' : 'Jadwal diaktifkan');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status', err instanceof Error ? err.message : String(err));
    }
  };

  const handleApprove = async (id: number) => {
    try {
      setApprovalActionLoading(true);
      await api.approveSchedule(id);
      toastSuccess('Jadwal Disetujui', 'Jadwal ujian berhasil disetujui dan kini siap diakses peserta.');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyetujui Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setApprovalActionLoading(false);
    }
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingScheduleId) return;
    try {
      setApprovalActionLoading(true);
      await api.rejectSchedule(rejectingScheduleId, rejectionReason);
      toastSuccess('Jadwal Ditolak', 'Jadwal dikembalikan ke status draf dengan catatan revisi.');
      setRejectModalOpen(false);
      setRejectionReason('');
      setRejectingScheduleId(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menolak Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setApprovalActionLoading(false);
    }
  };

  const handlePrintCards = async (scheduleId: number) => {
    try {
      setLoadingCards(true);
      const data = await api.getStudentCards({ scheduleId });
      setCardData(data);
      setCardsModalOpen(true);
    } catch (err: unknown) {
      toastError('Gagal Memuat Kartu Peserta', err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingCards(false);
    }
  };

  const renderApprovalBadge = (status?: string) => {
    switch (status) {
      case 'approved':
        return <Badge variant="success">Disetujui</Badge>;
      case 'pending_approval':
        return <Badge variant="warning">Menunggu Persetujuan</Badge>;
      case 'rejected':
        return <Badge variant="danger">Ditolak</Badge>;
      case 'draft':
        return <Badge variant="neutral">Draf</Badge>;
      default:
        return <Badge variant="success">Aktif</Badge>;
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Paket & Jadwal Pelaksanaan Ujian"
        subtitle="Alokasi sesi ujian, verifikasi usulan jadwal guru, rilis token server, dan cetak kartu ujian"
        breadcrumb={['Asesmen', 'Jadwal Ujian']}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setPackageModalOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-all cursor-pointer"
            >
              <CalendarCheck className="w-4 h-4 text-blue-600" />
              <span>Kelola Paket ({packages.length})</span>
            </button>
            <button
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Jadwal Baru</span>
            </button>
          </div>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={4} height="h-12" />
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
                  <th className="py-3 px-4">Approval</th>
                  <th className="py-3 px-4">Status & Peserta</th>
                  <th className="py-3 px-4 text-center">Aksi Manajemen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <span className="font-mono text-[10px] font-bold text-blue-700 block">{s.code}</span>
                      <span className="font-bold text-slate-900 text-sm">{s.title}</span>
                      <div className="flex flex-wrap gap-1 mt-0.5">
                        {s.exam_package_title && (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-cyan-50 text-cyan-700 font-semibold text-[10px] border border-cyan-100">
                            {s.exam_package_title}
                          </span>
                        )}
                        {s.created_by_teacher_id ? (
                          <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium text-[10px]">
                            Usulan Guru
                          </span>
                        ) : null}
                      </div>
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
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-blue-700 font-black text-sm tracking-wider border border-slate-200 inline-block shadow-2xs">
                        {s.current_token}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      {renderApprovalBadge(s.approval_status)}
                      {s.rejection_reason && (
                        <span className="block text-[10px] text-rose-500 font-medium mt-0.5 max-w-[140px] truncate" title={s.rejection_reason}>
                          Revisi: {s.rejection_reason}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleToggle(s.id, s.is_active)}
                          className="cursor-pointer"
                          title={s.is_active ? 'Klik untuk nonaktifkan' : 'Klik untuk aktifkan'}
                        >
                          {s.is_active ? (
                            <span className="flex items-center gap-1 text-emerald-600 font-semibold">
                              <ToggleRight className="w-5 h-5 text-emerald-500" />
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-slate-400 font-semibold">
                              <ToggleLeft className="w-5 h-5 text-slate-400" />
                            </span>
                          )}
                        </button>
                        <Badge variant={s.active_participants > 0 ? 'cyan' : 'neutral'}>
                          <Users className="w-3 h-3" />
                          <span>{s.active_participants || 0} Aktif</span>
                        </Badge>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="inline-flex items-center gap-1.5 flex-wrap justify-center">
                        {/* Approval buttons if pending */}
                        {s.approval_status === 'pending_approval' && (
                          <>
                            <button
                              onClick={() => handleApprove(s.id)}
                              disabled={approvalActionLoading}
                              className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                              title="Setujui Usulan Jadwal"
                            >
                              <CheckCircle className="w-3 h-3" />
                              <span>Setujui</span>
                            </button>
                            <button
                              onClick={() => {
                                setRejectingScheduleId(s.id);
                                setRejectionReason('');
                                setRejectModalOpen(true);
                              }}
                              disabled={approvalActionLoading}
                              className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10px] flex items-center gap-1 transition-colors cursor-pointer"
                              title="Tolak Usulan Jadwal"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>Tolak</span>
                            </button>
                          </>
                        )}

                        {/* Token Refresh */}
                        <button
                          onClick={() => handleRefreshToken(s.id)}
                          disabled={refreshingId === s.id}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
                          title="Rilis Token Baru"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 text-cyan-600 ${refreshingId === s.id ? 'animate-spin' : ''}`} />
                        </button>

                        {/* Print Cards for Schedule */}
                        <button
                          onClick={() => handlePrintCards(s.id)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
                          title="Cetak Kartu Ujian Sesi Ini"
                        >
                          <CreditCard className="w-3.5 h-3.5 text-blue-600" />
                        </button>

                        {/* Print Attendance List & Berita Acara for Schedule */}
                        <button
                          onClick={() => {
                            setSelectedAttendanceScheduleId(s.id);
                            setAttendanceModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
                          title="Cetak Daftar Hadir & Berita Acara Sesi Ini"
                        >
                          <ClipboardList className="w-3.5 h-3.5 text-emerald-600" />
                        </button>

                        {/* Edit Schedule */}
                        <button
                          onClick={() => openEditModal(s)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-600 transition-colors cursor-pointer"
                          title="Edit Jadwal Pelaksanaan Ujian"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-blue-600" />
                        </button>

                        {/* Delete Schedule */}
                        <button
                          onClick={() => openDeleteModal(s)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-600 transition-colors cursor-pointer"
                          title="Hapus Jadwal Ujian"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Reject Schedule */}
      <Modal isOpen={rejectModalOpen} onClose={() => setRejectModalOpen(false)} title="Tolak Usulan Jadwal Ujian" maxWidth="sm">
        <form onSubmit={handleRejectSubmit} className="space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <p>Jadwal akan dikembalikan ke Guru pengusul dalam status draf dengan catatan revisi.</p>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Alasan Penolakan / Catatan Revisi *</label>
            <textarea
              required
              rows={3}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="Contoh: Waktu ujian bentrok dengan simulasi TKA utama / bank soal perlu penyesuaian durasi."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-rose-500 font-medium"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t">
            <button
              type="button"
              onClick={() => setRejectModalOpen(false)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={approvalActionLoading || !rejectionReason.trim()}
              className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {approvalActionLoading ? 'Memproses...' : 'Tolak Usulan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Cetak Kartu Peserta Ujian */}
      <Modal isOpen={cardsModalOpen} onClose={() => setCardsModalOpen(false)} title="Cetak Kartu Peserta Ujian" maxWidth="2xl">
        <div className="space-y-4 text-xs">
          <div className="flex justify-between items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div>
              <p className="font-bold text-slate-800">Total Kartu: {cardData.length} Siswa</p>
              <p className="text-[11px] text-slate-500">Format A4 Grid (8 kartu per halaman) siap cetak fisik.</p>
            </div>
            <button
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Sekarang</span>
            </button>
          </div>

          <div className="max-h-[60vh] overflow-y-auto p-2 bg-slate-100 rounded-xl space-y-3">
            {cardData.map((c) => (
              <div key={c.student_id} className="print-surface bg-white border-2 border-slate-300 rounded-xl p-3 shadow-xs flex gap-3 text-slate-800">
                <div className="w-12 h-12 shrink-0 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden">
                  <img src={c.logo_url || '/logo-smk.png'} alt="Logo" className="w-10 h-10 object-contain" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="border-b pb-1 mb-1">
                    <p className="text-[10px] font-black tracking-wider uppercase text-blue-900">{c.school_name || 'Sekolah'}</p>
                    <p className="text-[9px] text-slate-500 font-semibold uppercase">
                      KARTU PESERTA &bull; {c.application_name || 'CBT RAYZEN'} ({c.academic_year || '2026/2027'})
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[11px]">
                    <div><span className="text-slate-500">Nama:</span> <strong className="text-slate-900">{c.full_name}</strong></div>
                    <div><span className="text-slate-500">Kelas:</span> <strong>{c.class_name}</strong></div>
                    <div><span className="text-slate-500">NISN / NIS:</span> <span className="font-mono">{c.nisn || '-'} / {c.nis}</span></div>
                    <div><span className="text-slate-500">Username:</span> <strong className="font-mono text-blue-700">{c.username}</strong></div>
                    <div><span className="text-slate-500">Ruang / Sesi:</span> <span>{c.room} / {c.session_name}</span></div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Modal Tambah Jadwal Baru (Admin) */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Buat Jadwal Pelaksanaan Ujian Baru" maxWidth="xl">
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kode Jadwal *</label>
              <input
                type="text"
                required
                value={formData.code}
                onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                placeholder="Contoh: JADWAL-TKA-TKJ-02"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kelompok Paket Ujian</label>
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

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama / Judul Ujian *</label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="Contoh: Simulasi TKA Kejuruan TKJ 2026/2027"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Pilih Bank Soal</label>
              <select
                value={formData.question_bank_id}
                onChange={(e) => setFormData({ ...formData, question_bank_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
              >
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.question_count} Butir)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Durasi Pengerjaan (Menit)</label>
              <input
                type="number"
                min={5}
                max={300}
                value={formData.duration_minutes}
                onChange={(e) => setFormData({ ...formData, duration_minutes: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Waktu Mulai Buka</label>
              <input
                type="datetime-local"
                value={formData.start_time}
                onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Waktu Selesai Tutup</label>
              <input
                type="datetime-local"
                value={formData.end_time}
                onChange={(e) => setFormData({ ...formData, end_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">Kelas Target yang Diizinkan Mengikuti Ujian</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 max-h-36 overflow-y-auto">
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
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
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t text-xs font-semibold text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.shuffle_questions}
                onChange={(e) => setFormData({ ...formData, shuffle_questions: e.target.checked })}
              />
              <span>Acak Urutan Butir Soal</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.shuffle_options}
                onChange={(e) => setFormData({ ...formData, shuffle_options: e.target.checked })}
              />
              <span>Acak Pilihan Opsi (A-E)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.require_token}
                onChange={(e) => setFormData({ ...formData, require_token: e.target.checked })}
              />
              <span>Wajib Token Pengawas</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.show_results}
                onChange={(e) => setFormData({ ...formData, show_results: e.target.checked })}
              />
              <span>Tampilkan Nilai ke Siswa</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Jadwal Ujian'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Edit Jadwal (Admin/Operator) */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingSchedule(null);
        }}
        title={`Edit Jadwal Pelaksanaan Ujian (${editingSchedule?.code || ''})`}
        maxWidth="xl"
      >
        <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
          {editingSchedule && (editingSchedule.total_participants > 0 || editingSchedule.active_participants > 0) && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div>
                <p className="font-bold">Jadwal Memiliki Riwayat Sesi Peserta</p>
                <p className="text-[11px] text-amber-700 mt-0.5">
                  Terdapat {editingSchedule.total_participants} peserta / sesi ujian tercatat. Pilihan bank soal dikunci demi menjaga integritas butir soal peserta didik.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kode Jadwal *</label>
              <input
                type="text"
                required
                value={editFormData.code}
                onChange={(e) => setEditFormData({ ...editFormData, code: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kelompok Paket Ujian</label>
              <select
                value={editFormData.exam_package_id ?? ''}
                onChange={(e) =>
                  setEditFormData({ ...editFormData, exam_package_id: e.target.value ? Number(e.target.value) : null })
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

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama / Judul Ujian *</label>
            <input
              type="text"
              required
              value={editFormData.title}
              onChange={(e) => setEditFormData({ ...editFormData, title: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Pilih Bank Soal {editingSchedule && editingSchedule.total_participants > 0 && <span className="text-amber-600 font-normal">(Dikunci)</span>}
              </label>
              <select
                disabled={Boolean(editingSchedule && editingSchedule.total_participants > 0)}
                value={editFormData.question_bank_id}
                onChange={(e) => setEditFormData({ ...editFormData, question_bank_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium disabled:bg-slate-100 disabled:text-slate-500"
              >
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.question_count} Butir)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Durasi Pengerjaan (Menit)</label>
              <input
                type="number"
                min={5}
                max={300}
                required
                value={editFormData.duration_minutes}
                onChange={(e) => setEditFormData({ ...editFormData, duration_minutes: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Waktu Mulai Buka *</label>
              <input
                type="datetime-local"
                required
                value={editFormData.start_time}
                onChange={(e) => setEditFormData({ ...editFormData, start_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Waktu Selesai Tutup *</label>
              <input
                type="datetime-local"
                required
                value={editFormData.end_time}
                onChange={(e) => setEditFormData({ ...editFormData, end_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">Kelas Target yang Diizinkan Mengikuti Ujian</label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50 max-h-36 overflow-y-auto">
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editFormData.target_class_ids.includes(c.id)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setEditFormData({ ...editFormData, target_class_ids: [...editFormData.target_class_ids, c.id] });
                      } else {
                        setEditFormData({
                          ...editFormData,
                          target_class_ids: editFormData.target_class_ids.filter((id) => id !== c.id)
                        });
                      }
                    }}
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t text-xs font-semibold text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editFormData.shuffle_questions}
                onChange={(e) => setEditFormData({ ...editFormData, shuffle_questions: e.target.checked })}
              />
              <span>Acak Urutan Soal</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editFormData.shuffle_options}
                onChange={(e) => setEditFormData({ ...editFormData, shuffle_options: e.target.checked })}
              />
              <span>Acak Pilihan Opsi</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editFormData.require_token}
                onChange={(e) => setEditFormData({ ...editFormData, require_token: e.target.checked })}
              />
              <span>Wajib Token Server</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editFormData.show_results}
                onChange={(e) => setEditFormData({ ...editFormData, show_results: e.target.checked })}
              />
              <span>Tampilkan Nilai ke Siswa</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editFormData.allow_proctor_reset}
                onChange={(e) => setEditFormData({ ...editFormData, allow_proctor_reset: e.target.checked })}
              />
              <span>Izinkan Reset Pengawas</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={editFormData.is_active}
                onChange={(e) => setEditFormData({ ...editFormData, is_active: e.target.checked })}
              />
              <span className={editFormData.is_active ? 'text-emerald-700 font-bold' : 'text-slate-500'}>
                {editFormData.is_active ? 'Status: Aktif' : 'Status: Nonaktif'}
              </span>
            </label>
          </div>

          <div className="pt-2 border-t">
            <label className="block font-semibold text-slate-700 mb-1">Status Persetujuan (Approval)</label>
            <select
              value={editFormData.approval_status}
              onChange={(e) => setEditFormData({ ...editFormData, approval_status: e.target.value as any })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold focus:outline-none focus:border-blue-500"
            >
              <option value="approved">Disetujui (Approved) - Siap Diakses Peserta</option>
              <option value="pending_approval">Menunggu Persetujuan (Pending)</option>
              <option value="draft">Draf (Draft)</option>
              <option value="rejected">Ditolak (Rejected) / Revisi Guru</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => {
                setIsEditModalOpen(false);
                setEditingSchedule(null);
              }}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan Jadwal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus Jadwal (Admin/Operator) */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => {
          setDeleteModalOpen(false);
          setScheduleToDelete(null);
        }}
        title="Konfirmasi Hapus Jadwal Ujian"
        maxWidth="md"
      >
        <div className="space-y-4 text-xs">
          {scheduleToDelete && (
            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 space-y-2">
              <div className="flex justify-between items-start">
                <div>
                  <span className="font-mono text-[10px] font-bold text-blue-700">{scheduleToDelete.code}</span>
                  <h4 className="font-bold text-slate-900 text-sm">{scheduleToDelete.title}</h4>
                </div>
                <Badge variant={scheduleToDelete.is_active ? 'success' : 'neutral'}>
                  {scheduleToDelete.is_active ? 'Aktif' : 'Nonaktif'}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] pt-2 border-t border-slate-200/80 text-slate-600">
                <div>
                  <span className="text-slate-400 block text-[10px]">Mata Pelajaran:</span>
                  <strong className="text-slate-800">{scheduleToDelete.subject_name}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Bank Soal:</span>
                  <span className="truncate block font-medium">{scheduleToDelete.question_bank_title}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Alokasi Waktu:</span>
                  <span>{scheduleToDelete.duration_minutes} Menit</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Riwayat Peserta:</span>
                  <strong className={scheduleToDelete.total_participants > 0 ? 'text-amber-700' : 'text-slate-700'}>
                    {scheduleToDelete.total_participants || 0} Sesi Tercatat
                  </strong>
                </div>
              </div>
            </div>
          )}

          {scheduleToDelete && (scheduleToDelete.total_participants || 0) > 0 ? (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
              <div>
                <p className="font-bold text-rose-900">Penghapusan Permanen Ditolak Sistem</p>
                <p className="text-[11px] text-rose-700 mt-1 leading-relaxed">
                  Jadwal ini telah memiliki riwayat pelaksanaan ujian ({scheduleToDelete.total_participants} sesi peserta didik). Demi menjaga keaslian nilai, lembar jawaban, dan rekapan audit, jadwal ini <strong>tidak dapat dihapus secara permanen</strong>.
                </p>
                <p className="text-[11px] text-rose-700 mt-1">
                  Sebagai alternatif yang aman, Anda dapat menonaktifkan jadwal agar tidak lagi muncul di portal peserta.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="font-bold">Konfirmasi Penghapusan Permanen</p>
                <p className="text-[11px] text-amber-700 mt-0.5">
                  Jadwal ini belum memiliki riwayat pengerjaan siswa. Apakah Anda yakin ingin menghapus alokasi jadwal dan token server ini secara permanen?
                </p>
              </div>
            </div>
          )}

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

            {scheduleToDelete && (scheduleToDelete.total_participants || 0) > 0 ? (
              <button
                type="button"
                onClick={async () => {
                  if (!scheduleToDelete) return;
                  await handleToggle(scheduleToDelete.id, 1);
                  setDeleteModalOpen(false);
                  setScheduleToDelete(null);
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer transition-colors"
              >
                Nonaktifkan Jadwal
              </button>
            ) : (
              <button
                type="button"
                disabled={deletingLoading}
                onClick={handleDeleteSubmit}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50 transition-colors"
              >
                {deletingLoading ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* Modal Konfirmasi Bentrok Jadwal */}
      <Modal
        isOpen={Boolean(clashModal)}
        onClose={() => setClashModal(null)}
        title="Peringatan Potensi Bentrok Jadwal"
        maxWidth="sm"
      >
        {clashModal && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Jadwal Bersamaan Terdeteksi</p>
                <p className="mt-1 leading-relaxed text-[11px]">
                  Kelas target memiliki irisan waktu dengan jadwal: <strong>{clashModal.clashTitles}</strong>. Tetap lanjutkan penyimpanan jadwal ini?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setClashModal(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Periksa Ulang
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  const mode = clashModal.mode;
                  setClashModal(null);
                  if (mode === 'create') {
                    await executeCreate();
                  } else {
                    await executeEditSubmit();
                  }
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                Tetap Simpan
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Kelola Paket Ujian */}
      <Modal
        isOpen={packageModalOpen}
        onClose={() => setPackageModalOpen(false)}
        title="Kelola Kelompok Paket Ujian"
        maxWidth="lg"
      >
        <div className="space-y-4 text-xs">
          <form onSubmit={handleCreatePackage} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <p className="font-bold text-slate-800">Tambah Paket Ujian Baru</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                placeholder="Kode (cth: TKA-UTAMA-2026)"
                value={newPackageForm.code}
                onChange={(e) => setNewPackageForm({ ...newPackageForm, code: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 font-mono bg-white"
              />
              <input
                type="text"
                required
                placeholder="Nama Paket Ujian"
                value={newPackageForm.title}
                onChange={(e) => setNewPackageForm({ ...newPackageForm, title: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPackage}
                className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {savingPackage ? 'Menyimpan...' : '+ Tambah Paket'}
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-60 overflow-y-auto">
            {packages.length === 0 ? (
              <p className="p-4 text-center text-slate-400">Belum ada paket ujian.</p>
            ) : (
              packages.map((p) => (
                <div key={p.id} className="p-3 flex items-center justify-between gap-2 bg-white">
                  <div>
                    <span className="font-mono text-[10px] font-bold text-blue-700">{p.code}</span>
                    <p className="font-bold text-slate-900">{p.title}</p>
                    <span className="text-[10px] text-slate-400">{p.schedule_count || 0} Jadwal terhubung</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeletePackage(p.id)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                    title="Hapus Paket"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* Modal Daftar Hadir & Berita Acara Resmi */}
      {selectedAttendanceScheduleId > 0 && (
        <ExamAttendanceModal
          isOpen={attendanceModalOpen}
          onClose={() => setAttendanceModalOpen(false)}
          scheduleId={selectedAttendanceScheduleId}
        />
      )}
    </div>
  );
};

