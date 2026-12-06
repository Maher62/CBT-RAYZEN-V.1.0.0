import React, { useEffect, useState, useRef } from 'react';
import { api, downloadAuthorizedFile } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import {
  StudentItem,
  ClassItem,
  Department,
  StudentCardItem,
  ExamScheduleItem,
  StudentImportMode,
  StudentImportPreviewResult,
  StudentImportCommitResult
} from '../../types';
import {
  Users,
  Plus,
  Search,
  Trash2,
  KeyRound,
  Upload,
  Download,
  Printer,
  Edit2,
  Eye,
  ToggleLeft,
  ToggleRight,
  CheckCircle2,
  XCircle,
  QrCode,
  ShieldCheck,
  AlertTriangle,
  FileSpreadsheet,
  RefreshCw
} from 'lucide-react';

function generateClientStrongPassword(length: number = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;
  const pick = (pool: string) => {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return pool[arr[0] % pool.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    const j = arr[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function downloadTextCsv(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

export const StudentsView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isResetPassOpen, setIsResetPassOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  const [selectedStudent, setSelectedStudent] = useState<StudentItem | null>(null);
  const [cardsData, setCardsData] = useState<StudentCardItem[]>([]);
  const [printFilter, setPrintFilter] = useState({
    scope: 'all' as 'all' | 'single' | 'class' | 'department' | 'schedule',
    classId: '',
    departmentId: '',
    scheduleId: ''
  });

  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Phase 9.1: Hardened 2-step Student Import Modal states
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importMode, setImportMode] = useState<StudentImportMode>('CREATE_ONLY');
  const [importBase64, setImportBase64] = useState<string | null>(null);
  const [importFilename, setImportFilename] = useState<string>('');
  const [importIdemKey, setImportIdemKey] = useState<string>('');
  const [importPreview, setImportPreview] = useState<StudentImportPreviewResult | null>(null);
  const [importCommitResult, setImportCommitResult] = useState<StudentImportCommitResult | null>(null);
  const [downloadingCreds, setDownloadingCreds] = useState(false);
  const [credsDownloaded, setCredsDownloaded] = useState(false);

  // Form Data for Create & Edit
  const [formData, setFormData] = useState({
    nis: '',
    nisn: '',
    full_name: '',
    gender: 'L' as 'L' | 'P',
    class_id: 1,
    department_id: 1,
    birth_place: '',
    birth_date: '',
    address: '',
    phone: '',
    email: '',
    photo_url: '',
    password: '',
    is_active: 1
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [s, c, d, sch] = await Promise.all([
        api.getStudents(),
        api.getClasses(),
        api.getDepartments(),
        api.getExamSchedules().catch(() => [])
      ]);
      setStudents(s);
      setClasses(c);
      setDepartments(d);
      setSchedules(sch);
      if (c.length > 0 && !formData.class_id) {
        setFormData((prev) => ({ ...prev, class_id: c[0].id, department_id: c[0].department_id }));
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

  // Create Student
  const handleOpenCreate = () => {
    setFormData({
      nis: '',
      nisn: '',
      full_name: '',
      gender: 'L',
      class_id: classes[0]?.id || 1,
      department_id: classes[0]?.department_id || departments[0]?.id || 1,
      birth_place: '',
      birth_date: '',
      address: '',
      phone: '',
      email: '',
      photo_url: '',
      password: generateClientStrongPassword(12),
      is_active: 1
    });
    setIsCreateOpen(true);
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.nis.trim() || !formData.full_name.trim()) {
      toastError('Validasi Gagal', 'NIS dan Nama Lengkap wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      await api.createStudent(formData);
      toastSuccess('Peserta Ditambahkan', `Siswa ${formData.full_name} berhasil didaftarkan`);
      setIsCreateOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menambah Siswa', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // Edit Student
  const handleOpenEdit = (s: StudentItem) => {
    setSelectedStudent(s);
    setFormData({
      nis: s.nis,
      nisn: s.nisn || '',
      full_name: s.full_name,
      gender: s.gender,
      class_id: s.class_id,
      department_id: s.department_id,
      birth_place: s.birth_place || '',
      birth_date: s.birth_date || '',
      address: s.address || '',
      phone: s.phone || s.user_phone || '',
      email: s.email || s.user_email || '',
      photo_url: s.photo_url || '',
      password: '',
      is_active: s.is_active ?? 1
    });
    setIsEditOpen(true);
  };

  const handleUpdateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    setSaving(true);
    try {
      await api.updateStudent(selectedStudent.id, formData);
      toastSuccess('Data Diperbarui', `Identitas ${formData.full_name} berhasil diperbarui.`);
      setIsEditOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Memperbarui Siswa', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // Detail Student
  const handleOpenDetail = (s: StudentItem) => {
    setSelectedStudent(s);
    setIsDetailOpen(true);
  };

  // Toggle Active Status
  const handleToggleStatus = async (s: StudentItem) => {
    try {
      const nextStatus = s.is_active === 0;
      await api.toggleStudentStatus(s.id, nextStatus);
      toastSuccess('Status Berubah', nextStatus ? 'Akun siswa diaktifkan' : 'Akun siswa dinonaktifkan');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status', err instanceof Error ? err.message : String(err));
    }
  };

  // Reset Password
  const handleOpenResetPass = (s: StudentItem) => {
    setSelectedStudent(s);
    setNewPasswordInput(generateClientStrongPassword(12));
    setIsResetPassOpen(true);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    setSaving(true);
    try {
      const res = await api.resetStudentPassword(selectedStudent.id, newPasswordInput);
      toastSuccess('Kata Sandi Direset', res.message);
      setIsResetPassOpen(false);
    } catch (err: unknown) {
      toastError('Gagal Mereset Kata Sandi', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // Delete Student
  const handleDelete = (id: number, name: string) => {
    setDeleteTarget({ id, name });
  };

  const confirmDeleteStudent = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await api.deleteStudent(deleteTarget.id);
      toastSuccess('Peserta Dihapus', `Data ${deleteTarget.name} berhasil dihapus`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  // Hardened 2-step Import / Export
  const handleOpenImportModal = () => {
    setImportBase64(null);
    setImportFilename('');
    setImportIdemKey('');
    setImportPreview(null);
    setImportCommitResult(null);
    setCredsDownloaded(false);
    setIsImportModalOpen(true);
  };

  const handleDownloadImportTemplate = async () => {
    try {
      await downloadAuthorizedFile('/api/templates/students/excel', 'Template_Import_Siswa_CBT.xlsx');
      toastSuccess('Template Diunduh', 'Template impor siswa (.xlsx) berhasil diunduh.');
    } catch (err: unknown) {
      toastError('Gagal Mengunduh Template', err instanceof Error ? err.message : String(err));
    }
  };

  const runPreviewForFile = async (base64: string, filename: string, mode: StudentImportMode) => {
    setImporting(true);
    try {
      const preview = await api.previewStudentImport({ base64Data: base64, filename, mode });
      setImportPreview(preview);
      setImportCommitResult(null);
    } catch (err: unknown) {
      toastError('Gagal Validasi Berkas', err instanceof Error ? err.message : String(err));
      setImportPreview(null);
    } finally {
      setImporting(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toastError('Berkas Terlalu Besar', 'Maksimal ukuran berkas impor siswa adalah 5 MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async (evt) => {
      const raw = String(evt.target?.result || '');
      const base64 = raw.includes(',') ? raw.split(',')[1] : raw;
      const idemKey = `stu_imp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      setImportBase64(base64);
      setImportFilename(file.name);
      setImportIdemKey(idemKey);
      setCredsDownloaded(false);
      await runPreviewForFile(base64, file.name, importMode);
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsDataURL(file);
  };

  const handleChangeImportMode = async (nextMode: StudentImportMode) => {
    setImportMode(nextMode);
    if (importBase64 && importFilename) {
      await runPreviewForFile(importBase64, importFilename, nextMode);
    }
  };

  const handleCommitStudentImport = async () => {
    if (!importBase64 || !importPreview) return;
    setImporting(true);
    try {
      const result = await api.commitStudentImport({
        base64Data: importBase64,
        filename: importFilename,
        mode: importMode,
        idempotencyKey: importIdemKey
      });
      setImportCommitResult(result);
      toastSuccess(
        'Impor Siswa Selesai',
        `+${result.imported} baru, ~${result.updated ?? 0} diperbarui, ${result.skipped} dilewati, ${result.failed ?? 0} ditolak.`
      );
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Impor', err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadOneTimeCredentials = async () => {
    const token = importCommitResult?.credentialBatch?.batchToken;
    if (!token) return;
    setDownloadingCreds(true);
    try {
      const res = await api.consumeInitialCredentialBatch(token);
      downloadTextCsv(`Kredensial_Awal_Siswa_${new Date().toISOString().slice(0, 10)}.csv`, res.csv);
      setCredsDownloaded(true);
      toastSuccess(
        'Kredensial Awal Diunduh',
        `${res.meta.count} kata sandi acak awal berhasil diunduh (hanya 1x pakai demi keamanan).`
      );
    } catch (err: unknown) {
      toastError('Gagal Mengunduh Kredensial', err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingCreds(false);
    }
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    try {
      await downloadAuthorizedFile(
        `/api/export/students?format=${format}`,
        `Data_Siswa_TKA_SMK.${format}`
      );
      toastSuccess('Ekspor Berhasil', `Data peserta didik format ${format.toUpperCase()} berhasil diunduh.`);
    } catch (err: unknown) {
      toastError('Gagal Mengekspor', err instanceof Error ? err.message : String(err));
    }
  };

  // Printable Cards
  const handleOpenPrintCards = async (singleStudentId?: number) => {
    try {
      let params: any = {};
      if (singleStudentId) {
        params.studentId = singleStudentId;
        setPrintFilter({ scope: 'single', classId: '', departmentId: '', scheduleId: '' });
      } else if (printFilter.scope === 'class' && printFilter.classId) {
        params.classId = Number(printFilter.classId);
      } else if (printFilter.scope === 'department' && printFilter.departmentId) {
        params.departmentId = Number(printFilter.departmentId);
      } else if (printFilter.scope === 'schedule' && printFilter.scheduleId) {
        params.scheduleId = Number(printFilter.scheduleId);
      }

      const res = await api.getStudentCards(params);
      setCardsData(res);
      setIsPrintModalOpen(true);
    } catch {
      toastError('Gagal Mengambil Kartu', 'Tidak dapat memuat data kartu ujian.');
    }
  };

  const filteredStudents = students.filter((s) => {
    const matchesSearch =
      s.full_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.nis.includes(searchQuery) ||
      (s.nisn && s.nisn.includes(searchQuery)) ||
      s.username.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.class_name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesClass = selectedClass === 'ALL' || String(s.class_id) === selectedClass;
    const matchesDept = selectedDept === 'ALL' || String(s.department_id) === selectedDept;
    return matchesSearch && matchesClass && matchesDept;
  });

  const totalPages = Math.ceil(filteredStudents.length / pageSize) || 1;
  const paginatedStudents = filteredStudents.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // Reset to page 1 if current page exceeds total pages
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [filteredStudents.length, totalPages, currentPage]);

  return (
    <div className="space-y-6">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".xlsx,.csv"
        className="hidden"
      />

      <PageHeader
        title="Manajemen Peserta Didik"
        subtitle="Data identitas siswa, akun autentikasi CBT, penempatan rombel, dan cetak kartu ujian resmi"
        breadcrumb={['Master Data', 'Peserta Didik']}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleOpenImportModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              title="Impor Peserta Didik (Excel / CSV dengan Validasi & Preview)"
            >
              <Upload className="w-3.5 h-3.5 text-blue-600" />
              <span>Impor Excel</span>
            </button>

            <button
              onClick={() => handleExport('xlsx')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
              title="Unduh Data Siswa (.xlsx)"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Ekspor Excel</span>
            </button>

            <button
              onClick={() => handleOpenPrintCards()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-50 hover:bg-cyan-100 text-cyan-800 border border-cyan-200 text-xs font-bold transition-colors cursor-pointer"
              title="Cetak Kartu Peserta Ujian TKA"
            >
              <Printer className="w-3.5 h-3.5 text-cyan-700" />
              <span>Cetak Kartu Ujian</span>
            </button>

            <button
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Siswa</span>
            </button>
          </div>
        }
      />

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm flex flex-col lg:flex-row items-center justify-between gap-3 text-xs">
        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari nama, NIS, NISN, kelas..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <div className="flex items-center gap-3 w-full lg:w-auto flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <span className="font-semibold text-slate-500 whitespace-nowrap">Jurusan:</span>
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700 font-medium focus:outline-none focus:border-blue-500 w-full sm:w-auto"
            >
              <option value="ALL">Semua Jurusan</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.code})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <span className="font-semibold text-slate-500 whitespace-nowrap">Kelas:</span>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700 font-medium focus:outline-none focus:border-blue-500 w-full sm:w-auto"
            >
              <option value="ALL">Semua Kelas ({students.length})</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Table Data */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={6} height="h-10" />
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700">Tidak ada data peserta didik yang cocok.</p>
            <p className="text-slate-400 mt-1">Coba sesuaikan kata kunci pencarian atau filter kelas & jurusan.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">No</th>
                  <th className="py-3 px-4">NIS / NISN</th>
                  <th className="py-3 px-4">Nama Lengkap</th>
                  <th className="py-3 px-4">JK</th>
                  <th className="py-3 px-4">Kelas & Jurusan</th>
                  <th className="py-3 px-4">Akun CBT</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedStudents.map((s, idx) => {
                  const itemIndex = (currentPage - 1) * pageSize + idx + 1;
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-mono text-slate-400">{itemIndex}</td>
                      <td className="py-3 px-4">
                        <span className="font-mono font-bold text-slate-800 block">{s.nis}</span>
                        <span className="font-mono text-[10px] text-slate-400">{s.nisn || '-'}</span>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900">{s.full_name}</td>
                      <td className="py-3 px-4 font-semibold text-slate-600">{s.gender}</td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-blue-700 block">{s.class_name}</span>
                        <span className="text-[10px] text-slate-500">{s.department_name}</span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md w-fit">
                          <KeyRound className="w-3 h-3 text-cyan-600" />
                          <span>{s.username}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <button
                          onClick={() => handleToggleStatus(s)}
                          className="cursor-pointer"
                          title={s.is_active ? 'Klik untuk nonaktifkan' : 'Klik untuk aktifkan'}
                        >
                          {s.is_active ? (
                            <span className="flex items-center gap-1 text-emerald-600 font-semibold">
                              <ToggleRight className="w-5 h-5 text-emerald-500" /> Aktif
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 text-slate-400 font-semibold">
                              <ToggleLeft className="w-5 h-5 text-slate-400" /> Nonaktif
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => handleOpenDetail(s)}
                            className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            title="Lihat Detail Peserta"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenEdit(s)}
                            className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            title="Edit Peserta"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenResetPass(s)}
                            className="p-1.5 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer"
                            title="Reset Password"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleOpenPrintCards(s.id)}
                            className="p-1.5 text-cyan-600 hover:text-cyan-800 hover:bg-cyan-50 rounded-lg transition-colors cursor-pointer"
                            title="Cetak Kartu Ujian Siswa Ini"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDelete(s.id, s.full_name)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Hapus Peserta"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Toolbar */}
        {filteredStudents.length > 0 && (
          <div className="bg-slate-50/80 border-t border-slate-200 px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-slate-500">
              <span>Menampilkan</span>
              <span className="font-bold text-slate-800">
                {(currentPage - 1) * pageSize + 1}
              </span>
              <span>sampai</span>
              <span className="font-bold text-slate-800">
                {Math.min(currentPage * pageSize, filteredStudents.length)}
              </span>
              <span>dari</span>
              <span className="font-bold text-slate-800">{filteredStudents.length}</span>
              <span>peserta</span>

              <span className="text-slate-300 mx-1">|</span>

              <span className="text-slate-500">Baris:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white font-medium text-slate-700 focus:outline-none"
              >
                <option value={10}>10</option>
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-white text-slate-700 font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                Sebelumnya
              </button>

              <div className="flex items-center gap-1 px-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1)
                  .map((p, i, arr) => (
                    <React.Fragment key={p}>
                      {i > 0 && arr[i - 1] !== p - 1 && <span className="text-slate-400 px-1">...</span>}
                      <button
                        onClick={() => setCurrentPage(p)}
                        className={`w-7 h-7 rounded-lg font-bold text-xs transition-colors cursor-pointer ${
                          currentPage === p
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {p}
                      </button>
                    </React.Fragment>
                  ))}
              </div>

              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-white text-slate-700 font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
              >
                Selanjutnya
              </button>
            </div>
          </div>
        )}
      </div>

      {/* DETAIL MODAL */}
      <Modal isOpen={isDetailOpen} onClose={() => setIsDetailOpen(false)} title="Profil Lengkap Peserta Didik">
        {selectedStudent && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="w-14 h-14 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-black text-xl border border-blue-200">
                {selectedStudent.full_name.charAt(0)}
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">{selectedStudent.full_name}</h3>
                <p className="text-slate-500 font-mono text-[11px]">NIS: {selectedStudent.nis} &bull; NISN: {selectedStudent.nisn || '-'}</p>
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant="cyan">{selectedStudent.class_name}</Badge>
                  <span className="text-slate-400 font-semibold">{selectedStudent.department_name}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-white border border-slate-200/80">
              <div>
                <span className="text-slate-400 block text-[11px]">Tempat, Tgl Lahir</span>
                <span className="font-semibold text-slate-800">
                  {selectedStudent.birth_place || '-'}, {selectedStudent.birth_date || '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Jenis Kelamin</span>
                <span className="font-semibold text-slate-800">
                  {selectedStudent.gender === 'L' ? 'Laki-laki (L)' : 'Perempuan (P)'}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-slate-400 block text-[11px]">Alamat Lengkap</span>
                <span className="font-semibold text-slate-800">{selectedStudent.address || '-'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Nomor WhatsApp / HP</span>
                <span className="font-semibold text-slate-800">{selectedStudent.phone || selectedStudent.user_phone || '-'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Email</span>
                <span className="font-semibold text-slate-800">{selectedStudent.email || selectedStudent.user_email || '-'}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Username CBT</span>
                <span className="font-mono font-bold text-blue-700">{selectedStudent.username}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Status Akun</span>
                <Badge variant={selectedStudent.is_active ? 'success' : 'neutral'}>
                  {selectedStudent.is_active ? 'Aktif Mengikuti Ujian' : 'Nonaktif'}
                </Badge>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsDetailOpen(false);
                  handleOpenPrintCards(selectedStudent.id);
                }}
                className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Kartu Ujian</span>
              </button>
              <button
                type="button"
                onClick={() => setIsDetailOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* CREATE MODAL */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="Tambah Peserta Didik Baru" maxWidth="lg">
        <form onSubmit={handleCreateStudent} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NIS (Nomor Induk Siswa) *</label>
              <input
                type="text"
                required
                value={formData.nis}
                onChange={(e) => setFormData({ ...formData, nis: e.target.value })}
                placeholder="Contoh: 20260105"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NISN (10 Digit Unik)</label>
              <input
                type="text"
                value={formData.nisn}
                onChange={(e) => setFormData({ ...formData, nisn: e.target.value })}
                placeholder="Contoh: 0089123456"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap Siswa *</label>
            <input
              type="text"
              required
              value={formData.full_name}
              onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
              placeholder="Contoh: Muhammad Fajar Shadiq"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jenis Kelamin</label>
              <select
                value={formData.gender}
                onChange={(e) => setFormData({ ...formData, gender: e.target.value as 'L' | 'P' })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="L">Laki-laki (L)</option>
                <option value="P">Perempuan (P)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Rombel Kelas *</label>
              <select
                value={formData.class_id}
                onChange={(e) => {
                  const cId = Number(e.target.value);
                  const cls = classes.find((c) => c.id === cId);
                  setFormData({
                    ...formData,
                    class_id: cId,
                    department_id: cls?.department_id || formData.department_id
                  });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jurusan</label>
              <select
                value={formData.department_id}
                onChange={(e) => setFormData({ ...formData, department_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tempat Lahir</label>
              <input
                type="text"
                value={formData.birth_place}
                onChange={(e) => setFormData({ ...formData, birth_place: e.target.value })}
                placeholder="Contoh: Kota / Kabupaten"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tanggal Lahir</label>
              <input
                type="date"
                value={formData.birth_date}
                onChange={(e) => setFormData({ ...formData, birth_date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Alamat Domisili Siswa</label>
            <input
              type="text"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              placeholder="Jalan, RT/RW, Desa/Kelurahan..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nomor WhatsApp / HP</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="080000000000"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email (Opsional)</label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="siswa@example.test"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-semibold text-slate-700">Kata Sandi Awal Akun CBT *</label>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, password: generateClientStrongPassword(12) })}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Acak Sandi Kuat</span>
              </button>
            </div>
            <input
              type="text"
              required
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              className="w-full px-3 py-2 font-mono rounded-xl border border-slate-200 bg-slate-50 focus:outline-none focus:border-blue-500"
            />
            <p className="text-[11px] text-slate-400 mt-0.5">
              Gunakan kata sandi acak unik. Password disimpan aman dengan hashing scrypt.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-md shadow-blue-600/20 cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Siswa'}
            </button>
          </div>
        </form>
      </Modal>

      {/* EDIT MODAL */}
      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title={`Edit Data ${selectedStudent?.full_name}`} maxWidth="lg">
        <form onSubmit={handleUpdateStudent} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NIS *</label>
              <input
                type="text"
                required
                value={formData.nis}
                onChange={(e) => setFormData({ ...formData, nis: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NISN</label>
              <input
                type="text"
                value={formData.nisn}
                onChange={(e) => setFormData({ ...formData, nisn: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap Siswa *</label>
            <input
              type="text"
              required
              value={formData.full_name}
              onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jenis Kelamin</label>
              <select
                value={formData.gender}
                onChange={(e) => setFormData({ ...formData, gender: e.target.value as 'L' | 'P' })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="L">Laki-laki (L)</option>
                <option value="P">Perempuan (P)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kelas *</label>
              <select
                value={formData.class_id}
                onChange={(e) => {
                  const cId = Number(e.target.value);
                  const cls = classes.find((c) => c.id === cId);
                  setFormData({
                    ...formData,
                    class_id: cId,
                    department_id: cls?.department_id || formData.department_id
                  });
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-semibold"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jurusan</label>
              <select
                value={formData.department_id}
                onChange={(e) => setFormData({ ...formData, department_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tempat Lahir</label>
              <input
                type="text"
                value={formData.birth_place}
                onChange={(e) => setFormData({ ...formData, birth_place: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tanggal Lahir</label>
              <input
                type="date"
                value={formData.birth_date}
                onChange={(e) => setFormData({ ...formData, birth_date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Alamat Lengkap</label>
            <input
              type="text"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nomor WhatsApp / HP</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Status Keaktifan Akun</label>
            <select
              value={formData.is_active}
              onChange={(e) => setFormData({ ...formData, is_active: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value={1}>Aktif (Bisa Login & Mengikuti Ujian)</option>
              <option value={0}>Nonaktif (Diblokir)</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsEditOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-md shadow-blue-600/20 cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* RESET PASSWORD MODAL */}
      <Modal isOpen={isResetPassOpen} onClose={() => setIsResetPassOpen(false)} title="Reset Kata Sandi Siswa" maxWidth="sm">
        <form onSubmit={handleResetPassword} className="space-y-4 text-xs">
          <div>
            <p className="text-slate-600 mb-2">
              Reset kata sandi untuk siswa <b>{selectedStudent?.full_name}</b> ({selectedStudent?.username}):
            </p>
            <div className="flex items-center justify-between mb-1">
              <label className="font-semibold text-slate-700">Kata Sandi Baru *</label>
              <button
                type="button"
                onClick={() => setNewPasswordInput(generateClientStrongPassword(12))}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Acak Sandi</span>
              </button>
            </div>
            <input
              type="text"
              required
              value={newPasswordInput}
              onChange={(e) => setNewPasswordInput(e.target.value)}
              placeholder="Minimal 8 karakter (A-Z, a-z, 0-9)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t">
            <button
              type="button"
              onClick={() => setIsResetPassOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Mereset...' : 'Konfirmasi Reset'}
            </button>
          </div>
        </form>
      </Modal>

      {/* PRINTABLE CARDS MODAL (MULTI-CARD A4 FORMAT) */}
      <Modal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title="Cetak Kartu Peserta Ujian TKA (Format A4 Resmi)"
        maxWidth="2xl"
      >
        <div className="space-y-4 text-xs">
          {/* Print Filter Toolbar (Hidden on actual print) */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 print:hidden">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">Cakupan Kartu yang Dicetak:</span>
              <button
                onClick={() => window.print()}
                className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Lembar A4 (Print / PDF)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
              <div>
                <select
                  value={printFilter.scope}
                  onChange={(e) => {
                    setPrintFilter({ ...printFilter, scope: e.target.value as any });
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-medium"
                >
                  <option value="all">Semua Siswa</option>
                  <option value="class">Berdasarkan Kelas</option>
                  <option value="department">Berdasarkan Jurusan</option>
                  <option value="schedule">Berdasarkan Jadwal</option>
                </select>
              </div>

              {printFilter.scope === 'class' && (
                <div className="sm:col-span-2">
                  <select
                    value={printFilter.classId}
                    onChange={(e) => {
                      setPrintFilter({ ...printFilter, classId: e.target.value });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">-- Pilih Kelas --</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {printFilter.scope === 'department' && (
                <div className="sm:col-span-2">
                  <select
                    value={printFilter.departmentId}
                    onChange={(e) => {
                      setPrintFilter({ ...printFilter, departmentId: e.target.value });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">-- Pilih Jurusan --</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {printFilter.scope === 'schedule' && (
                <div className="sm:col-span-2">
                  <select
                    value={printFilter.scheduleId}
                    onChange={(e) => {
                      setPrintFilter({ ...printFilter, scheduleId: e.target.value });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="">-- Pilih Jadwal Ujian --</option>
                    {schedules.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => handleOpenPrintCards()}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold hover:bg-slate-900 cursor-pointer"
                >
                  Terapkan Filter
                </button>
              </div>
            </div>
          </div>

          <div className="text-slate-500 font-semibold flex justify-between items-center px-1">
            <span>Dihasilkan {cardsData.length} Kartu Ujian (Tata letak 4 kartu per lembar A4):</span>
            <span className="text-[11px] text-slate-400">Gunakan opsi &quot;Background graphics&quot; pada dialog cetak</span>
          </div>

          {/* Cards A4 Grid Preview Container */}
          <div className="max-h-[500px] overflow-y-auto p-3 bg-slate-100 rounded-xl space-y-4 print:bg-white print:p-0 print:max-h-none print:overflow-visible">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:grid-cols-2 print:gap-4 print:w-full">
              {cardsData.map((c, i) => (
                <div
                  key={i}
                  className="border-2 border-slate-400 rounded-xl p-3.5 bg-white shadow-xs text-xs space-y-2 relative print:shadow-none print:border-slate-800 break-inside-avoid"
                >
                  {/* Card Kop */}
                  <div className="flex items-center gap-2.5 border-b-2 border-slate-800 pb-2">
                    <img
                      src={c.logo_url || '/logo-smk.png'}
                      alt="Logo"
                      className="w-10 h-10 object-contain shrink-0"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = '/logo-smk.png';
                      }}
                    />
                    <div className="leading-tight text-center flex-1">
                      <span className="font-extrabold text-[11px] text-blue-900 uppercase block tracking-wider">
                        {c.school_name}
                      </span>
                      <span className="font-bold text-[10px] text-slate-800 uppercase block">
                        KARTU PESERTA &bull; {c.application_name || 'CBT RAYZEN'}
                      </span>
                      <span className="text-[9px] text-slate-500 font-medium">
                        TAHUN PELAJARAN {c.academic_year}
                      </span>
                    </div>
                  </div>

                  {/* Body Content */}
                  <div className="flex items-start gap-3 pt-1">
                    {/* Photo / Avatar Placeholder */}
                    <div className="w-16 h-20 rounded border border-slate-300 bg-slate-50 flex flex-col items-center justify-center shrink-0 text-slate-400 text-center p-1">
                      {c.photo_url ? (
                        <img src={c.photo_url} alt="Foto" className="w-full h-full object-cover rounded" />
                      ) : (
                        <>
                          <Users className="w-6 h-6 text-slate-300" />
                          <span className="text-[8px] font-bold mt-1">FOTO 3X4</span>
                        </>
                      )}
                    </div>

                    {/* Table Data */}
                    <div className="grid grid-cols-3 gap-y-0.5 text-[11px] flex-1">
                      <span className="text-slate-500">No. Peserta</span>
                      <span className="col-span-2 font-mono font-bold text-slate-900">{c.participant_number}</span>

                      <span className="text-slate-500">NIS / NISN</span>
                      <span className="col-span-2 font-mono text-slate-800">
                        {c.nis} {c.nisn ? `/ ${c.nisn}` : ''}
                      </span>

                      <span className="text-slate-500">Nama Siswa</span>
                      <span className="col-span-2 font-bold text-slate-900 truncate">{c.full_name}</span>

                      <span className="text-slate-500">Kelas / Jur</span>
                      <span className="col-span-2 text-slate-800">
                        {c.class_name} ({c.department_code})
                      </span>

                      <span className="text-slate-500">Username CBT</span>
                      <span className="col-span-2 font-mono font-bold text-blue-700">{c.username}</span>

                      <span className="text-slate-500">Ruang & Sesi</span>
                      <span className="col-span-2 font-semibold text-slate-800">
                        {c.room} &bull; {c.session_name}
                      </span>
                    </div>
                  </div>

                  {/* Footer & QR */}
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[9px] text-slate-500">
                    <div className="flex items-center gap-1.5 font-mono">
                      <QrCode className="w-4 h-4 text-slate-700" />
                      <span>{c.participant_number}</span>
                    </div>
                    <div className="text-right">
                      <span>Kepala Sekolah: <b>{c.headmaster}</b></span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-2 print:hidden">
            <button
              onClick={() => setIsPrintModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Konfirmasi Hapus Peserta Didik"
        maxWidth="sm"
      >
        {deleteTarget && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
              <p className="font-bold text-rose-900">Hapus data peserta didik {deleteTarget.name}?</p>
              <p className="mt-1 text-[11px] leading-relaxed">
                Tindakan ini akan menghapus akun login CBT siswa terkait secara permanen.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={confirmDeleteStudent}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Menghapus...' : 'Ya, Hapus Siswa'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* HARDENED 2-STEP STUDENT IMPORT MODAL (PHASE 9.1) */}
      <Modal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        title="Impor Peserta Didik (Validasi & Pratinjau Aman)"
        maxWidth="2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Standar Keamanan Impor Siswa:</p>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-blue-800">
                <li>Dapodik tetap menjadi sumber utama; impor ini adalah jalur alternatif terkontrol (maks. 5 MB / 2.000 baris).</li>
                <li>Kolom <strong>KELAS</strong> wajib cocok dengan master Kelas/Rombel (tidak pernah diarahkan otomatis ke kelas default).</li>
                <li>Akun baru otomatis mendapat <strong>kata sandi acak unik</strong> + wajib ganti sandi saat login pertama (<code>must_change_password</code>).</li>
              </ul>
            </div>
          </div>

          {/* Step 1 Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadImportTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>Unduh Template (.xlsx)</span>
              </button>

              <button
                type="button"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{importing ? 'Memproses...' : importFilename ? 'Ganti Berkas...' : 'Pilih Berkas Excel / CSV'}</span>
              </button>
              {importFilename && <span className="font-mono text-[11px] text-slate-600">{importFilename}</span>}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-500 font-semibold">Mode Duplikat NIS:</span>
              <select
                value={importMode}
                onChange={(e) => handleChangeImportMode(e.target.value as StudentImportMode)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-700"
              >
                <option value="CREATE_ONLY">Lewati NIS Existing (Create Only)</option>
                <option value="UPSERT_EXISTING">Perbarui Data Existing (Upsert)</option>
              </select>
            </div>
          </div>

          {/* Step 2: Validation Preview Table */}
          {importPreview && !importCommitResult && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] uppercase text-slate-500 block">Total Baris</span>
                  <span className="text-base font-black text-slate-900 tabular-nums">{importPreview.totalRows}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[10px] uppercase text-emerald-700 block">Siswa Baru</span>
                  <span className="text-base font-black text-emerald-700 tabular-nums">{importPreview.createCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200">
                  <span className="text-[10px] uppercase text-blue-700 block">Diperbarui</span>
                  <span className="text-base font-black text-blue-700 tabular-nums">{importPreview.updateCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                  <span className="text-[10px] uppercase text-amber-700 block">Dilewati</span>
                  <span className="text-base font-black text-amber-700 tabular-nums">{importPreview.skipCount}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                  <span className="text-[10px] uppercase text-rose-700 block">Ditolak / Error</span>
                  <span className="text-base font-black text-rose-700 tabular-nums">{importPreview.errorCount}</span>
                </div>
              </div>

              <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="bg-slate-100 sticky top-0 text-slate-600 uppercase">
                    <tr>
                      <th className="py-2 px-2.5">Baris</th>
                      <th className="py-2 px-2.5">NIS</th>
                      <th className="py-2 px-2.5">Nama</th>
                      <th className="py-2 px-2.5">Kelas</th>
                      <th className="py-2 px-2.5">Username</th>
                      <th className="py-2 px-2.5">Status</th>
                      <th className="py-2 px-2.5">Catatan Validasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importPreview.rows.slice(0, 100).map((r) => (
                      <tr key={r.rowNum} className={r.action === 'ERROR' ? 'bg-rose-50/50' : ''}>
                        <td className="py-1.5 px-2.5 font-mono text-slate-500">#{r.rowNum}</td>
                        <td className="py-1.5 px-2.5 font-mono font-semibold">{r.nis || '-'}</td>
                        <td className="py-1.5 px-2.5 font-semibold text-slate-900">{r.fullName || '-'}</td>
                        <td className="py-1.5 px-2.5">{r.resolvedClassName || r.classInput || '-'}</td>
                        <td className="py-1.5 px-2.5 font-mono">{r.username || '-'}</td>
                        <td className="py-1.5 px-2.5">
                          {r.action === 'CREATE' && <Badge variant="success">Baru</Badge>}
                          {r.action === 'UPDATE' && <Badge variant="cyan">Update</Badge>}
                          {r.action === 'SKIP' && <Badge variant="neutral">Lewati</Badge>}
                          {r.action === 'ERROR' && <Badge variant="warning">Ditolak</Badge>}
                        </td>
                        <td className="py-1.5 px-2.5 text-rose-700">{r.errors.join(' ') || 'Valid'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={importing || importPreview.createCount + importPreview.updateCount === 0}
                  onClick={handleCommitStudentImport}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {importing
                      ? 'Menyimpan...'
                      : `Konfirmasi & Simpan (${importPreview.createCount + importPreview.updateCount} Valid)`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Commit Result & One-Time Initial Credentials Download */}
          {importCommitResult && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-1">
                <p className="font-bold text-sm flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Impor Selesai Diproses</span>
                </p>
                <p className="text-xs">
                  Siswa baru: <strong>{importCommitResult.imported}</strong> &bull; Diperbarui:{' '}
                  <strong>{importCommitResult.updated ?? 0}</strong> &bull; Dilewati:{' '}
                  <strong>{importCommitResult.skipped}</strong> &bull; Ditolak:{' '}
                  <strong>{importCommitResult.failed ?? 0}</strong>
                </p>
              </div>

              {importCommitResult.credentialBatch && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">
                        Unduh Kredensial Awal ({importCommitResult.credentialBatch.count} Akun Siswa Baru — Hanya 1x Pakai)
                      </p>
                      <p className="text-[11px] text-amber-800 mt-0.5">
                        Kata sandi acak hanya disimpan sementara di memori server dan otomatis dihapus setelah diunduh sekali. Simpan berkas CSV ini untuk dibagikan kepada peserta didik.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={downloadingCreds || credsDownloaded}
                    onClick={handleDownloadOneTimeCredentials}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>
                      {credsDownloaded
                        ? 'Kredensial Sudah Diunduh'
                        : downloadingCreds
                        ? 'Mengunduh...'
                        : 'Unduh CSV Kredensial Awal (1x Pakai)'}
                    </span>
                  </button>
                </div>
              )}

              {importCommitResult.errorReportCsv && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3">
                  <div className="text-rose-900">
                    <p className="font-bold flex items-center gap-1.5">
                      <XCircle className="w-4 h-4 text-rose-600" />
                      <span>Terdapat {importCommitResult.failed ?? importCommitResult.errors.length} baris yang ditolak</span>
                    </p>
                    <p className="text-[11px] text-rose-700">Unduh laporan error baris demi baris untuk diperbaiki di Excel.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextCsv(
                        `Laporan_Error_Import_Siswa_${new Date().toISOString().slice(0, 10)}.csv`,
                        importCommitResult.errorReportCsv!
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh Error CSV</span>
                  </button>
                </div>
              )}

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
                >
                  Selesai &amp; Tutup
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
