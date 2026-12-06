import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { api, getStoredToken } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import {
  AcademicYearItem,
  ClassItem,
  CompilationStatus,
  Department,
  MonitoringDashboardResponse,
  QuestionBankFilters,
  QuestionBankItem,
  QuestionItem,
  SubjectItem,
  TeacherItem
} from '../../types';
import {
  FileQuestion,
  Plus,
  Eye,
  Trash2,
  CheckCircle2,
  Edit3,
  Search,
  Filter,
  ExternalLink,
  Download,
  Users,
  BookOpen,
  Clock,
  AlertTriangle,
  RotateCcw,
  Check,
  SlidersHorizontal,
  ArrowRight,
  LockOpen
} from 'lucide-react';

interface QuestionBanksViewProps {
  onOpenWorkspace: (bankId: number) => void;
}

const STATUS_LABELS: Record<CompilationStatus, { label: string; className: string }> = {
  BELUM_MULAI: { label: 'Belum Mulai', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  SEDANG_DIKERJAKAN: { label: 'Sedang Dikerjakan', className: 'bg-blue-50 text-blue-700 border-blue-200' },
  MENUNGGU_PEMERIKSAAN: { label: 'Menunggu Pemeriksaan', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  PERLU_REVISI: { label: 'Perlu Revisi', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  SELESAI: { label: 'Selesai', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
};

export const QuestionBanksView: React.FC<QuestionBanksViewProps> = ({ onOpenWorkspace }) => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();

  const isAdmin = user?.roleName === 'admin';
  const isAdminOrOperator = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [activeMode, setActiveMode] = useState<'monitoring' | 'banks'>(isAdminOrOperator ? 'monitoring' : 'banks');
  const [loading, setLoading] = useState(true);

  // Reference master data
  const [academicYears, setAcademicYears] = useState<AcademicYearItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);

  // Data lists
  const [banks, setBanks] = useState<QuestionBankItem[]>([]);
  const [monitoring, setMonitoring] = useState<MonitoringDashboardResponse | null>(null);

  // Cascading Filter state (draft + applied)
  const [draftFilters, setDraftFilters] = useState<QuestionBankFilters>({
    academicYearId: '',
    level: 'all',
    departmentId: '',
    classId: '',
    subjectId: '',
    teacherId: '',
    status: 'all',
    search: ''
  });
  const [appliedFilters, setAppliedFilters] = useState<QuestionBankFilters>({});

  // Create / Map Bank Modal
  const [isCreateBankOpen, setIsCreateBankOpen] = useState(false);
  const [mappingBank, setMappingBank] = useState<QuestionBankItem | null>(null);
  const [savingBank, setSavingBank] = useState(false);
  const [bankForm, setBankForm] = useState({
    code: '',
    title: '',
    academic_year_id: '' as number | '',
    level: 'XII',
    department_id: '' as number | '',
    class_id: '' as number | '',
    subject_id: '' as number | '',
    teacher_id: '' as number | '',
    target_questions: 40,
    kkm: 75.0,
    option_count: 5,
    weight_pg: 40.0,
    weight_pgk: 20.0,
    weight_matching: 15.0,
    weight_short: 15.0,
    weight_essay: 10.0
  });

  // Delete Bank Modal
  const [deleteTargetBank, setDeleteTargetBank] = useState<QuestionBankItem | null>(null);
  const [deletingBank, setDeletingBank] = useState(false);

  // Monitoring Detail Modal
  const [detailRow, setDetailRow] = useState<QuestionBankItem | null>(null);
  const [detailQuestions, setDetailQuestions] = useState<QuestionItem[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [targetInput, setTargetInput] = useState<number>(40);
  const [reviewNotes, setReviewNotes] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  const loadMasterData = useCallback(async () => {
    try {
      const [ay, dept, cls, subj, tchr] = await Promise.all([
        api.getAcademicYears().catch(() => []),
        api.getDepartments().catch(() => []),
        api.getClasses().catch(() => []),
        api.getSubjects().catch(() => []),
        isAdminOrOperator ? api.getTeachers().catch(() => []) : Promise.resolve([])
      ]);
      setAcademicYears(ay);
      setDepartments(dept);
      setClasses(cls);
      setSubjects(subj);
      setTeachers(tchr);

      const activeAy = ay.find((y) => y.is_active === 1) || ay[0];
      setBankForm((prev) => ({
        ...prev,
        academic_year_id: prev.academic_year_id || activeAy?.id || '',
        subject_id: prev.subject_id || subj[0]?.id || ''
      }));
    } catch {
      // handled in data fetch
    }
  }, [isAdminOrOperator]);

  const loadQuestionBankData = useCallback(
    async (filtersToUse: QuestionBankFilters) => {
      try {
        setLoading(true);
        if (isAdminOrOperator) {
          const mon = await api.getQuestionBankMonitoring(filtersToUse);
          setMonitoring(mon);
          setBanks(mon.rows);
        } else {
          const list = await api.getQuestionBanks(filtersToUse);
          setBanks(list);
        }
      } catch (err: unknown) {
        toastError('Gagal Memuat Bank Soal', err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [isAdminOrOperator, toastError]
  );

  useEffect(() => {
    loadMasterData();
  }, [loadMasterData]);

  useEffect(() => {
    loadQuestionBankData(appliedFilters);
  }, [appliedFilters, loadQuestionBankData]);

  useEffect(() => {
    setActiveMode(isAdminOrOperator ? 'monitoring' : 'banks');
  }, [isAdminOrOperator]);

  // Cascading filter dropdown options
  const filteredClassesForFilter = useMemo(() => {
    return classes.filter((c) => {
      if (draftFilters.level && draftFilters.level !== 'all' && c.level !== draftFilters.level) return false;
      if (draftFilters.departmentId && Number(c.department_id) !== Number(draftFilters.departmentId)) return false;
      return true;
    });
  }, [classes, draftFilters.level, draftFilters.departmentId]);

  const filteredSubjectsForFilter = useMemo(() => {
    return subjects.filter((s) => {
      if (draftFilters.departmentId && s.department_id && Number(s.department_id) !== Number(draftFilters.departmentId)) {
        return false;
      }
      if (draftFilters.teacherId && s.teacher_id && Number(s.teacher_id) !== Number(draftFilters.teacherId)) {
        return false;
      }
      return true;
    });
  }, [subjects, draftFilters.departmentId, draftFilters.teacherId]);

  const filteredClassesForForm = useMemo(() => {
    return classes.filter((c) => {
      if (bankForm.level && c.level !== bankForm.level) return false;
      if (bankForm.department_id && Number(c.department_id) !== Number(bankForm.department_id)) return false;
      return true;
    });
  }, [classes, bankForm.level, bankForm.department_id]);

  const filteredSubjectsForForm = useMemo(() => {
    return subjects.filter((s) => {
      if (user?.roleName === 'guru' && user.teacherId && s.teacher_id && Number(s.teacher_id) !== Number(user.teacherId)) {
        return false;
      }
      if (bankForm.department_id && s.department_id && Number(s.department_id) !== Number(bankForm.department_id)) {
        return false;
      }
      return true;
    });
  }, [subjects, bankForm.department_id, user]);

  const handleApplyFilters = (e?: React.FormEvent) => {
    e?.preventDefault();
    setAppliedFilters({ ...draftFilters });
  };

  const handleResetFilters = () => {
    const clean: QuestionBankFilters = {
      academicYearId: '',
      level: 'all',
      departmentId: '',
      classId: '',
      subjectId: '',
      teacherId: '',
      status: 'all',
      search: ''
    };
    setDraftFilters(clean);
    setAppliedFilters({});
  };

  const openCreateModal = () => {
    const activeAy = academicYears.find((y) => y.is_active === 1) || academicYears[0];
    setMappingBank(null);
    setBankForm({
      code: '',
      title: '',
      academic_year_id: activeAy?.id || '',
      level: 'XII',
      department_id: '',
      class_id: '',
      subject_id: filteredSubjectsForForm[0]?.id || subjects[0]?.id || '',
      teacher_id: user?.roleName === 'guru' && user.teacherId ? user.teacherId : '',
      target_questions: 40,
      kkm: 75.0,
      option_count: 5,
      weight_pg: 40.0,
      weight_pgk: 20.0,
      weight_matching: 15.0,
      weight_short: 15.0,
      weight_essay: 10.0
    });
    setIsCreateBankOpen(true);
  };

  const openMappingModal = (bank: QuestionBankItem) => {
    const activeAy = academicYears.find((y) => y.is_active === 1) || academicYears[0];
    setMappingBank(bank);
    setBankForm({
      code: bank.code,
      title: bank.title,
      academic_year_id: bank.academic_year_id || activeAy?.id || '',
      level: bank.level || 'XII',
      department_id: bank.department_id || '',
      class_id: bank.class_id || '',
      subject_id: bank.subject_id,
      teacher_id: bank.teacher_id || '',
      target_questions: bank.target_questions || 40,
      kkm: bank.kkm || 75.0,
      option_count: bank.option_count || 5,
      weight_pg: bank.weight_pg || 40.0,
      weight_pgk: bank.weight_pgk || 20.0,
      weight_matching: bank.weight_matching || 15.0,
      weight_short: bank.weight_short || 15.0,
      weight_essay: bank.weight_essay || 10.0
    });
    setIsCreateBankOpen(true);
  };

  const handleSaveBankModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankForm.subject_id) {
      toastError('Validasi', 'Pilih mata pelajaran terlebih dahulu.');
      return;
    }
    setSavingBank(true);
    try {
      const payload: any = {
        title: bankForm.title,
        subject_id: Number(bankForm.subject_id),
        academic_year_id: bankForm.academic_year_id ? Number(bankForm.academic_year_id) : null,
        department_id: bankForm.department_id ? Number(bankForm.department_id) : null,
        class_id: bankForm.class_id ? Number(bankForm.class_id) : null,
        level: bankForm.level,
        teacher_id: bankForm.teacher_id ? Number(bankForm.teacher_id) : null,
        kkm: Number(bankForm.kkm),
        option_count: Number(bankForm.option_count),
        weight_pg: Number(bankForm.weight_pg),
        weight_pgk: Number(bankForm.weight_pgk),
        weight_matching: Number(bankForm.weight_matching),
        weight_short: Number(bankForm.weight_short),
        weight_essay: Number(bankForm.weight_essay)
      };
      if (isAdmin) {
        payload.target_questions = Number(bankForm.target_questions);
      }

      if (mappingBank) {
        await api.updateQuestionBank(mappingBank.id, payload);
        toastSuccess('Pemetaan Disimpan', `Pengelompokan bank soal "${bankForm.title}" berhasil diperbarui.`);
      } else {
        payload.code = bankForm.code;
        await api.createQuestionBank(payload);
        toastSuccess('Bank Soal Dibuat', `Bank soal "${bankForm.title}" berhasil dibuat.`);
      }
      setIsCreateBankOpen(false);
      await loadQuestionBankData(appliedFilters);
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Bank Soal', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingBank(false);
    }
  };

  const handleConfirmDeleteBank = async () => {
    if (!deleteTargetBank) return;
    try {
      setDeletingBank(true);
      await api.deleteQuestionBank(deleteTargetBank.id);
      toastSuccess('Bank Soal Dihapus', `Bank soal "${deleteTargetBank.title}" telah dihapus.`);
      setDeleteTargetBank(null);
      await loadQuestionBankData(appliedFilters);
    } catch (err: unknown) {
      toastError('Gagal Menghapus Bank Soal', err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingBank(false);
    }
  };

  const handleOpenMonitoringDetail = async (row: QuestionBankItem) => {
    setDetailRow(row);
    setTargetInput(row.target_questions || 40);
    setReviewNotes(row.revision_notes || '');
    setDetailQuestions([]);
    try {
      setDetailLoading(true);
      const res = await api.getQuestionBankById(row.id);
      setDetailRow(res.bank);
      setDetailQuestions(res.questions || []);
    } catch (err: unknown) {
      toastError('Gagal Memuat Detail', err instanceof Error ? err.message : String(err));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveTarget = async () => {
    if (!detailRow) return;
    try {
      setActionBusy(true);
      const updated = await api.setQuestionBankTarget(detailRow.id, targetInput);
      setDetailRow(updated);
      toastSuccess('Target Soal Diperbarui', `Target minimal bank soal diubah menjadi ${targetInput} butir.`);
      await loadQuestionBankData(appliedFilters);
    } catch (err: unknown) {
      toastError('Gagal Mengatur Target', err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const handleApproveBank = async () => {
    if (!detailRow) return;
    try {
      setActionBusy(true);
      const updated = await api.approveQuestionBank(detailRow.id, reviewNotes);
      setDetailRow(updated);
      toastSuccess('Penyusunan Disetujui', `Bank soal "${detailRow.title}" kini berstatus SELESAI.`);
      await loadQuestionBankData(appliedFilters);
    } catch (err: unknown) {
      toastError('Gagal Menyetujui', err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestRevision = async () => {
    if (!detailRow) return;
    if (!reviewNotes.trim()) {
      toastError('Catatan Revisi Wajib Diisi', 'Tuliskan arahan atau catatan revisi untuk guru pengampu terlebih dahulu.');
      return;
    }
    try {
      setActionBusy(true);
      const updated = await api.reviseQuestionBank(detailRow.id, reviewNotes);
      setDetailRow(updated);
      toastSuccess('Dikembalikan untuk Revisi', 'Status bank soal diubah menjadi PERLU REVISI dengan catatan.');
      await loadQuestionBankData(appliedFilters);
    } catch (err: unknown) {
      toastError('Gagal Mengirim Revisi', err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const handleReopenBank = async () => {
    if (!detailRow) return;
    try {
      setActionBusy(true);
      const updated = await api.reopenQuestionBank(detailRow.id, reviewNotes);
      setDetailRow(updated);
      toastSuccess('Kunci Dibuka Kembali', 'Guru pengampu dapat kembali menyunting butir soal pada bank ini.');
      await loadQuestionBankData(appliedFilters);
    } catch (err: unknown) {
      toastError('Gagal Membuka Kembali', err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  };

  const handleExportMonitoringExcel = async () => {
    try {
      setExportingExcel(true);
      const token = getStoredToken();
      const url = api.getQuestionBankMonitoringExportUrl(appliedFilters);
      const res = await fetch(url, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
      });
      if (!res.ok) throw new Error(`Gagal mengekspor Excel (${res.status})`);
      const blob = await res.blob();
      const dlUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `Rekap_Monitoring_Bank_Soal_TKA_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(dlUrl);
      toastSuccess('Ekspor Berhasil', 'Rekap monitoring penyusunan soal (.xlsx) telah diunduh.');
    } catch (err: unknown) {
      toastError('Gagal Ekspor Excel', err instanceof Error ? err.message : String(err));
    } finally {
      setExportingExcel(false);
    }
  };

  const unmappedCount = useMemo(() => banks.filter((b) => b.needs_mapping).length, [banks]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bank Soal TKA & Monitoring"
        subtitle={
          isAdminOrOperator
            ? 'Pengelompokan Kelas & Jurusan, Monitoring Progres Guru Pengampu, dan Verifikasi Penyusunan Soal'
            : 'Daftar Penugasan Bank Soal Anda Berdasarkan Kelas, Jurusan, dan Mata Pelajaran'
        }
        breadcrumb={['Home', 'Asesmen', 'Bank Soal TKA']}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {isAdminOrOperator && (
              <button
                type="button"
                disabled={exportingExcel}
                onClick={handleExportMonitoringExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4 text-emerald-600" />
                <span>{exportingExcel ? 'Mengekspor...' : 'Ekspor Monitoring Excel'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Bank Soal Baru</span>
            </button>
          </div>
        }
      />

      {/* Mode Switcher for Admin & Operator */}
      {isAdminOrOperator && (
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveMode('monitoring')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer border transition-colors ${
              activeMode === 'monitoring'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Dashboard Monitoring Penyusunan Soal</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('banks')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer border transition-colors ${
              activeMode === 'banks'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <FileQuestion className="w-4 h-4" />
            <span>Tampilan Kartu Bank Soal ({banks.length})</span>
          </button>
        </div>
      )}

      {/* 6 Summary Stat Cards (Monitoring Admin & Operator — Real DB Figures) */}
      {isAdminOrOperator && monitoring && (
        <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold">Guru Ditugaskan</span>
              <Users className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-2xl font-bold text-slate-900 tabular-nums">{monitoring.summary.totalAssignedTeachers}</p>
            <span className="text-[11px] text-slate-500 block tabular-nums">{monitoring.summary.totalBanks} paket bank soal</span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold">Belum Mulai</span>
              <Clock className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-2xl font-bold text-slate-900 tabular-nums">{monitoring.summary.notStartedCount}</p>
            <span className="text-[11px] text-slate-500 block tabular-nums">{monitoring.summary.teachersNotStarted} guru belum input</span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold">Sedang Dikerjakan</span>
              <Edit3 className="w-4 h-4 text-blue-600" />
            </div>
            <p className="text-2xl font-bold text-blue-700 tabular-nums">{monitoring.summary.inProgressCount}</p>
            <span className="text-[11px] text-slate-500 block tabular-nums">
              {monitoring.summary.waitingReviewCount} tunggu periksa · {monitoring.summary.revisionCount} revisi
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold">Selesai &amp; Disetujui</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-bold text-emerald-700 tabular-nums">{monitoring.summary.completedCount}</p>
            <span className="text-[11px] text-slate-500 block tabular-nums">{monitoring.summary.teachersCompleted} guru tuntas</span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold">Mata Pelajaran</span>
              <BookOpen className="w-4 h-4 text-indigo-600" />
            </div>
            <p className="text-2xl font-bold text-slate-900 tabular-nums">{monitoring.summary.totalSubjects}</p>
            <span className="text-[11px] text-slate-500 block">Mapel aktif terpantau</span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold">Total Butir Soal</span>
              <FileQuestion className="w-4 h-4 text-cyan-600" />
            </div>
            <p className="text-2xl font-bold text-slate-900 tabular-nums">{monitoring.summary.totalQuestions}</p>
            <span className="text-[11px] text-emerald-700 font-medium block tabular-nums">
              {monitoring.summary.totalValidQuestions} butir valid siap uji
            </span>
          </div>
        </section>
      )}

      {/* Unmapped Legacy Banks Notice */}
      {isAdminOrOperator && unmappedCount > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong>{unmappedCount} Bank Soal Lama</strong> belum memiliki pemetaan jurusan atau guru pengampu secara lengkap. Anda dapat melengkapi pemetaan secara bertahap tanpa menghapus butir soal yang ada.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAppliedFilters({ onlyUnmapped: true })}
            className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            Tampilkan Yang Belum Dipetakan
          </button>
        </div>
      )}

      {/* Cascading Interconnected Filter Bar */}
      <form onSubmit={handleApplyFilters} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
            <Filter className="w-3.5 h-3.5 text-blue-600" />
            Filter Pengelompokan Bank Soal
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Terapkan Filter</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2.5 text-xs">
          <select
            value={draftFilters.academicYearId || ''}
            onChange={(e) => setDraftFilters({ ...draftFilters, academicYearId: e.target.value ? Number(e.target.value) : '' })}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
          >
            <option value="">Semua Tahun Ajaran</option>
            {academicYears.map((ay) => (
              <option key={ay.id} value={ay.id}>
                {ay.name}
              </option>
            ))}
          </select>

          <select
            value={draftFilters.level || 'all'}
            onChange={(e) => setDraftFilters({ ...draftFilters, level: e.target.value, classId: '' })}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
          >
            <option value="all">Semua Tingkat (X–XII)</option>
            <option value="X">Kelas X</option>
            <option value="XI">Kelas XI</option>
            <option value="XII">Kelas XII</option>
          </select>

          <select
            value={draftFilters.departmentId || ''}
            onChange={(e) =>
              setDraftFilters({
                ...draftFilters,
                departmentId: e.target.value ? Number(e.target.value) : '',
                classId: '',
                subjectId: ''
              })
            }
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
          >
            <option value="">Semua Jurusan</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>

          <select
            value={draftFilters.classId || ''}
            onChange={(e) => setDraftFilters({ ...draftFilters, classId: e.target.value ? Number(e.target.value) : '' })}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
          >
            <option value="">Semua Kelas Rombel</option>
            {filteredClassesForFilter.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {isAdminOrOperator && (
            <select
              value={draftFilters.teacherId || ''}
              onChange={(e) => setDraftFilters({ ...draftFilters, teacherId: e.target.value ? Number(e.target.value) : '' })}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
            >
              <option value="">Semua Guru Pengampu</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name}
                </option>
              ))}
            </select>
          )}

          <select
            value={draftFilters.subjectId || ''}
            onChange={(e) => setDraftFilters({ ...draftFilters, subjectId: e.target.value ? Number(e.target.value) : '' })}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
          >
            <option value="">Semua Mata Pelajaran</option>
            {filteredSubjectsForFilter.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            value={draftFilters.status || 'all'}
            onChange={(e) => setDraftFilters({ ...draftFilters, status: e.target.value })}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
          >
            <option value="all">Semua Status Penyusunan</option>
            <option value="BELUM_MULAI">Belum Mulai</option>
            <option value="SEDANG_DIKERJAKAN">Sedang Dikerjakan</option>
            <option value="MENUNGGU_PEMERIKSAAN">Menunggu Pemeriksaan</option>
            <option value="PERLU_REVISI">Perlu Revisi</option>
            <option value="SELESAI">Selesai</option>
          </select>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={draftFilters.search || ''}
            onChange={(e) => setDraftFilters({ ...draftFilters, search: e.target.value })}
            placeholder="Cari judul bank soal, kode bank, mata pelajaran, guru pengampu, atau jurusan..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
          />
        </div>
      </form>

      {/* Main Content */}
      {loading ? (
        <LoadingSkeleton count={4} height="h-24" />
      ) : activeMode === 'monitoring' && isAdminOrOperator ? (
        /* ============================================================ */
        /* ADMIN & OPERATOR: MONITORING TABLE                           */
        /* ============================================================ */
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold w-12 text-center">No</th>
                  <th className="py-3 px-3 font-semibold">Guru Pengampu</th>
                  <th className="py-3 px-3 font-semibold">Mata Pelajaran &amp; Paket</th>
                  <th className="py-3 px-3 font-semibold w-24">Kelas</th>
                  <th className="py-3 px-3 font-semibold w-32">Jurusan</th>
                  <th className="py-3 px-3 font-semibold w-24 text-center">Jumlah Soal</th>
                  <th className="py-3 px-3 font-semibold w-24 text-center">Target Soal</th>
                  <th className="py-3 px-3 font-semibold w-36">Progres</th>
                  <th className="py-3 px-3 font-semibold w-40">Status</th>
                  <th className="py-3 px-4 font-semibold w-52 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {banks.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-slate-500">
                      Tidak ada data bank soal sesuai filter yang dipilih.
                    </td>
                  </tr>
                ) : (
                  banks.map((b, idx) => {
                    const st = STATUS_LABELS[b.compilation_status || 'BELUM_MULAI'] || STATUS_LABELS.BELUM_MULAI;
                    const validCount = b.valid_question_count ?? b.question_count ?? 0;
                    const targetCount = b.target_questions || 40;
                    const pct = b.progress_percent ?? 0;
                    return (
                      <tr key={b.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 text-center font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                        <td className="py-3 px-3">
                          <span className="font-semibold text-slate-900 block">
                            {b.teacher_name || <span className="text-amber-700">Belum Ditugaskan</span>}
                          </span>
                          {b.teacher_nip && <span className="text-[11px] text-slate-500 font-mono">NIP {b.teacher_nip}</span>}
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-semibold text-slate-900 block">{b.subject_name}</span>
                          <span className="text-[11px] text-slate-500">
                            {b.title} &middot; <span className="font-mono">{b.code}</span>
                          </span>
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-800 whitespace-nowrap">
                          {b.class_name ? `${b.level} (${b.class_name})` : `Tingkat ${b.level}`}
                        </td>
                        <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                          {b.department_code || b.department_name || (
                            <span className="text-amber-700 font-medium">Belum Dipetakan</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold text-slate-900 tabular-nums">
                          {validCount}
                          {b.question_count !== validCount && (
                            <span className="block text-[10px] font-normal text-slate-500">({b.question_count} total)</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-semibold text-slate-700 tabular-nums">
                          {targetCount}
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className={`h-full ${
                                  pct >= 100 ? 'bg-emerald-600' : pct >= 50 ? 'bg-blue-600' : 'bg-amber-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="font-mono font-semibold text-slate-800 tabular-nums w-9 text-right">{pct}%</span>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-block px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${st.className}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenMonitoringDetail(b)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold whitespace-nowrap cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Lihat Detail</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenWorkspace(b.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold whitespace-nowrap cursor-pointer"
                            >
                              <span>Kelola Soal</span>
                            </button>
                            <a
                              href={`/guru/bank-soal/kelola/${b.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Buka Ruang Kerja di Tab Baru"
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        /* ============================================================ */
        /* GROUPED CARDS VIEW (GURU PENUGASAN / ADMIN BANK LIST)        */
        /* ============================================================ */
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {banks.length === 0 ? (
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
              <FileQuestion className="w-10 h-10 text-slate-300 mx-auto" />
              <h3 className="text-sm font-bold text-slate-800">Belum Ada Bank Soal Ditemukan</h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Buat bank soal baru sesuai mata pelajaran, kelas, dan jurusan Anda atau ubah filter pencarian di atas.
              </p>
            </div>
          ) : (
            banks.map((b) => {
              const st = STATUS_LABELS[b.compilation_status || 'BELUM_MULAI'] || STATUS_LABELS.BELUM_MULAI;
              const validCount = b.valid_question_count ?? b.question_count ?? 0;
              const targetCount = b.target_questions || 40;
              const pct = b.progress_percent ?? 0;

              return (
                <article
                  key={b.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors shadow-xs"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500">
                          <span className="font-mono font-bold text-slate-700">{b.code}</span>
                          <span>&middot;</span>
                          <span>TA {b.academic_year_name || '-'}</span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 mt-1">{b.title}</h3>
                        <p className="text-xs text-slate-600 mt-1">
                          {b.subject_name} &middot; Kelas {b.level}
                          {b.class_name ? ` (${b.class_name})` : ''} &middot;{' '}
                          {b.department_code || b.department_name || 'Umum / Belum Dipetakan'}
                        </p>
                        {b.teacher_name && (
                          <p className="text-xs text-slate-500 mt-0.5">Guru Pengampu: {b.teacher_name}</p>
                        )}
                      </div>

                      <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 ${st.className}`}>
                        {st.label}
                      </span>
                    </div>

                    {b.compilation_status === 'PERLU_REVISI' && b.revision_notes && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900">
                        <strong>Catatan Revisi Admin:</strong> {b.revision_notes}
                      </div>
                    )}

                    {/* Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 tabular-nums">
                          Soal Valid: <strong className="text-slate-900">{validCount}</strong> / {targetCount} target ({b.question_count} total)
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">{pct}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            pct >= 100 ? 'bg-emerald-600' : pct >= 50 ? 'bg-blue-600' : 'bg-amber-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Concise 5-Type Metadata Strip (no card clutter) */}
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      PG: <strong className="text-slate-800">{b.total_pg || 0}</strong> &middot;{' '}
                      PGK: <strong className="text-slate-800">{b.total_pgk || 0}</strong> &middot;{' '}
                      Jodohkan: <strong className="text-slate-800">{b.total_matching || 0}</strong> &middot;{' '}
                      Isian: <strong className="text-slate-800">{b.total_short || 0}</strong> &middot;{' '}
                      Esai: <strong className="text-slate-800">{b.total_essay || 0}</strong>
                    </p>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openMappingModal(b)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        {b.needs_mapping ? 'Lengkapi Pemetaan' : 'Edit Info'}
                      </button>
                      {(isAdminOrOperator ||
                        (b.compilation_status !== 'MENUNGGU_PEMERIKSAAN' && b.compilation_status !== 'SELESAI')) && (
                        <button
                          type="button"
                          onClick={() => setDeleteTargetBank(b)}
                          className="p-2 rounded-xl border border-rose-200 bg-rose-50/60 hover:bg-rose-100 text-rose-700 cursor-pointer"
                          title="Hapus Bank Soal"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <a
                        href={`/guru/bank-soal/kelola/${b.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap"
                        title="Buka di Tab Browser Baru"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Tab Baru</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => onOpenWorkspace(b.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <span>Lihat &amp; Kelola Soal</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>
      )}

      {/* ============================================================ */}
      {/* MODAL: DETAIL MONITORING & ADMIN REVIEW (CHECKPOINT 3 & 5)   */}
      {/* ============================================================ */}
      <Modal
        isOpen={!!detailRow}
        onClose={() => setDetailRow(null)}
        title={detailRow ? `Detail Progres Penyusunan — ${detailRow.code}` : 'Detail Bank Soal'}
        maxWidth="4xl"
      >
        {detailRow && (
          <div className="space-y-5 text-xs">
            {/* Teacher & Grouping Summary */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="space-y-1">
                <span className="text-[11px] text-slate-500 block">Guru Pengampu</span>
                <strong className="text-sm text-slate-900 block">{detailRow.teacher_name || 'Belum Ditugaskan'}</strong>
                <span className="text-slate-600 block">
                  Mapel: {detailRow.subject_name} &middot; TA {detailRow.academic_year_name || '-'}
                </span>
              </div>
              <div className="space-y-1">
                <span className="text-[11px] text-slate-500 block">Kelas &amp; Jurusan</span>
                <strong className="text-sm text-slate-900 block">
                  Kelas {detailRow.level} {detailRow.class_name ? `(${detailRow.class_name})` : ''} &mdash;{' '}
                  {detailRow.department_name || 'Umum / Belum Dipetakan'}
                </strong>
                <span className="text-slate-600 block tabular-nums">
                  Pembaruan Terakhir:{' '}
                  {detailRow.last_updated ? new Date(detailRow.last_updated).toLocaleString('id-ID') : '-'}
                </span>
              </div>
            </div>

            {/* Progress & Target Setter (Admin) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Capaian Soal</span>
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                      (STATUS_LABELS[detailRow.compilation_status || 'BELUM_MULAI'] || STATUS_LABELS.BELUM_MULAI).className
                    }`}
                  >
                    {(STATUS_LABELS[detailRow.compilation_status || 'BELUM_MULAI'] || STATUS_LABELS.BELUM_MULAI).label}
                  </span>
                </div>
                <p className="text-lg font-bold text-slate-900 tabular-nums">
                  {detailRow.valid_question_count ?? detailRow.question_count} Soal Valid{' '}
                  <span className="text-xs font-normal text-slate-500">/ {detailRow.target_questions || 40} Target</span>
                </p>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-blue-600"
                    style={{ width: `${detailRow.progress_percent ?? 0}%` }}
                  />
                </div>
              </div>

              {isAdmin && (
                <div className="p-4 rounded-xl border border-slate-200 space-y-2">
                  <label className="block font-bold text-slate-800">Atur Target Jumlah Soal (Khusus Admin)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={targetInput}
                      onChange={(e) => setTargetInput(Number(e.target.value))}
                      className="w-28 px-3 py-2 rounded-xl border border-slate-200 font-semibold tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleSaveTarget}
                      className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Simpan Target
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Question List Snapshot */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-slate-800">Daftar Butir Soal ({detailQuestions.length})</h4>
                <button
                  type="button"
                  onClick={() => {
                    const id = detailRow.id;
                    setDetailRow(null);
                    onOpenWorkspace(id);
                  }}
                  className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                >
                  <span>Buka Ruang Kerja Bank Soal</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {detailLoading ? (
                <LoadingSkeleton count={2} height="h-12" />
              ) : detailQuestions.length === 0 ? (
                <p className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-500 text-center">
                  Belum ada butir soal yang disusun pada bank ini.
                </p>
              ) : (
                <div className="max-h-52 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {detailQuestions.map((q) => (
                    <div key={q.id} className="p-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-slate-700 mr-2">#{q.question_number}</span>
                        <span className="text-slate-900 line-clamp-1 inline">{q.question_text}</span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                          q.is_valid !== false ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {q.is_valid !== false ? 'Valid' : 'Perlu Cek'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Admin Review Actions */}
            {isAdmin && (
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                <label className="block font-bold text-slate-800">Catatan Pemeriksaan / Arahan Revisi</label>
                <textarea
                  rows={2}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Tuliskan catatan apresiasi atau poin yang perlu diperbaiki oleh guru pengampu..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500"
                />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {(detailRow.compilation_status === 'SELESAI' ||
                    detailRow.compilation_status === 'MENUNGGU_PEMERIKSAAN') && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleReopenBank}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer"
                    >
                      <LockOpen className="w-3.5 h-3.5" />
                      <span>Buka Kembali Kunci</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleRequestRevision}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Kembalikan untuk Revisi</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleApproveBank}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Setujui Penyusunan (SELESAI)</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* ============================================================ */}
      {/* MODAL: CREATE / MAP GROUPING BANK SOAL                       */}
      {/* ============================================================ */}
      <Modal
        isOpen={isCreateBankOpen}
        onClose={() => setIsCreateBankOpen(false)}
        title={mappingBank ? `Lengkapi Pengelompokan Bank Soal (${mappingBank.code})` : 'Buat Bank Soal Baru'}
        maxWidth="2xl"
      >
        <form onSubmit={handleSaveBankModal} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kode Bank Soal *</label>
              <input
                type="text"
                required
                disabled={!!mappingBank}
                value={bankForm.code}
                onChange={(e) => setBankForm({ ...bankForm, code: e.target.value })}
                placeholder="Misal: BNK-X-DKV-DDK"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 disabled:bg-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tahun Ajaran *</label>
              <select
                value={bankForm.academic_year_id}
                onChange={(e) => setBankForm({ ...bankForm, academic_year_id: e.target.value ? Number(e.target.value) : '' })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">-- Pilih Tahun Ajaran --</option>
                {academicYears.map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    {ay.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Judul Paket Bank Soal *</label>
            <input
              type="text"
              required
              value={bankForm.title}
              onChange={(e) => setBankForm({ ...bankForm, title: e.target.value })}
              placeholder="Contoh: Bank Soal TKA Dasar-Dasar DKV Kelas X"
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tingkat Kelas *</label>
              <select
                value={bankForm.level}
                onChange={(e) => setBankForm({ ...bankForm, level: e.target.value, class_id: '' })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="X">Kelas X</option>
                <option value="XI">Kelas XI</option>
                <option value="XII">Kelas XII</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jurusan / Program Keahlian</label>
              <select
                value={bankForm.department_id}
                onChange={(e) =>
                  setBankForm({
                    ...bankForm,
                    department_id: e.target.value ? Number(e.target.value) : '',
                    class_id: ''
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">-- Umum / Semua Jurusan --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Rombel Spesifik (Opsional)</label>
              <select
                value={bankForm.class_id}
                onChange={(e) => {
                  const cid = e.target.value ? Number(e.target.value) : '';
                  const cls = classes.find((c) => c.id === cid);
                  setBankForm({
                    ...bankForm,
                    class_id: cid,
                    level: cls ? cls.level : bankForm.level,
                    department_id: cls ? cls.department_id : bankForm.department_id
                  });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">-- Berlaku untuk Tingkat --</option>
                {filteredClassesForForm.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Mata Pelajaran *</label>
              <select
                required
                value={bankForm.subject_id}
                onChange={(e) => {
                  const sid = e.target.value ? Number(e.target.value) : '';
                  const subj = subjects.find((s) => s.id === sid);
                  setBankForm({
                    ...bankForm,
                    subject_id: sid,
                    teacher_id:
                      user?.roleName === 'guru' && user.teacherId
                        ? user.teacherId
                        : subj?.teacher_id || bankForm.teacher_id
                  });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">-- Pilih Mata Pelajaran --</option>
                {filteredSubjectsForForm.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>

            {isAdminOrOperator && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Guru Pengampu Penyusun Soal</label>
                <select
                  value={bankForm.teacher_id}
                  onChange={(e) => setBankForm({ ...bankForm, teacher_id: e.target.value ? Number(e.target.value) : '' })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  <option value="">-- Belum Ditentukan --</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">KKM</label>
              <input
                type="number"
                value={bankForm.kkm}
                onChange={(e) => setBankForm({ ...bankForm, kkm: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jumlah Opsi PG</label>
              <select
                value={bankForm.option_count}
                onChange={(e) => setBankForm({ ...bankForm, option_count: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value={4}>4 Opsi (A–D)</option>
                <option value={5}>5 Opsi (A–E)</option>
              </select>
            </div>
            {isAdmin && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Target Minimal Soal</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={bankForm.target_questions}
                  onChange={(e) => setBankForm({ ...bankForm, target_questions: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 tabular-nums"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsCreateBankOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingBank}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingBank ? 'Menyimpan...' : mappingBank ? 'Simpan Pengelompokan' : 'Simpan Bank Soal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ============================================================ */}
      {/* MODAL: CONFIRM DELETE BANK SOAL                              */}
      {/* ============================================================ */}
      <Modal
        isOpen={!!deleteTargetBank}
        onClose={() => setDeleteTargetBank(null)}
        title="Konfirmasi Hapus Bank Soal"
        maxWidth="md"
      >
        {deleteTargetBank && (
          <div className="space-y-4 text-xs">
            <p className="text-slate-700 leading-relaxed">
              Apakah Anda yakin ingin menghapus bank soal <strong>{deleteTargetBank.title}</strong> ({deleteTargetBank.code}) beserta seluruh{' '}
              <strong>{deleteTargetBank.question_count} butir soal</strong> di dalamnya? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetBank(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingBank}
                onClick={handleConfirmDeleteBank}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {deletingBank ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
