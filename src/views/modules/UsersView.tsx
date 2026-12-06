import React, { useEffect, useState, useMemo } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { UserAccountItem } from '../../types';
import {
  Shield,
  Plus,
  KeyRound,
  Trash2,
  Check,
  X,
  ToggleLeft,
  ToggleRight,
  Edit3,
  Search,
  CheckSquare,
  Square,
  CheckCircle2,
  XCircle,
  Users,
  UserCheck,
  UserX,
  ShieldAlert,
  UserCog,
  Eye,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  Info
} from 'lucide-react';

type RoleTab = 'all' | 'admin' | 'operator' | 'guru' | 'pengawas' | 'peserta';

export const UsersView: React.FC = () => {
  const { user: currentUser } = useAuth();
  const isOperator = currentUser?.roleName === 'operator';
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<UserAccountItem[]>([]);

  // Tabs & Search
  const [activeTab, setActiveTab] = useState<RoleTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'DAPODIK_AUTO' | 'LOCAL'>('all');

  // Selection & Bulk
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [bulkProcessing, setBulkProcessing] = useState(false);

  // Modals
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [detailUser, setDetailUser] = useState<UserAccountItem | null>(null);
  const [isResetPassOpen, setIsResetPassOpen] = useState(false);
  const [targetUserId, setTargetUserId] = useState<number | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetMustChangePassword, setResetMustChangePassword] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'bulk-status' | 'delete';
    title: string;
    message: string;
    confirmLabel: string;
    isDanger?: boolean;
    isActive?: boolean;
    userId?: number;
    username?: string;
  } | null>(null);

  // Pagination & Sorting
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [sortBy, setSortBy] = useState<'username' | 'name' | 'role' | 'status'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Create Form State
  const [formData, setFormData] = useState({
    username: '',
    full_name: '',
    role_id: isOperator ? 5 : 2,
    password: '',
    email: '',
    phone: '',
    must_change_password: false
  });

  // Edit Form State
  const [editFormData, setEditFormData] = useState({
    id: 0,
    username: '',
    full_name: '',
    role_id: 3,
    email: '',
    phone: '',
    is_active: 1,
    new_password: '',
    must_change_password: true
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const data = await api.getUsers();
      setUsers(data);
    } catch (err: unknown) {
      toastError('Gagal Memuat Pengguna', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Filtered Users
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      // Role Tab Filter
      if (activeTab !== 'all' && u.role_name !== activeTab) {
        return false;
      }

      // Status Filter
      if (statusFilter === 'active' && u.is_active !== 1) return false;
      if (statusFilter === 'inactive' && u.is_active !== 0) return false;

      // Account Source Filter (Phase 7.8)
      const accSource = u.account_source === 'DAPODIK_AUTO' ? 'DAPODIK_AUTO' : 'LOCAL';
      if (sourceFilter !== 'all' && accSource !== sourceFilter) return false;

      // Search Query (username, full_name, email, phone, NISN, NIPD/NIS, NIP, NUPTK, class)
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const haystacks = [
          u.username,
          u.full_name,
          u.email,
          u.phone,
          u.student_nis,
          u.student_nisn,
          u.student_class_name,
          u.teacher_nip,
          u.teacher_nuptk
        ];
        if (!haystacks.some((val) => val && val.toLowerCase().includes(query))) {
          return false;
        }
      }

      return true;
    });
  }, [users, activeTab, statusFilter, sourceFilter, searchQuery]);

  // Reset page when filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, searchQuery, statusFilter, sourceFilter, pageSize]);

  // Tab Counts
  const tabCounts = useMemo(() => {
    return {
      all: users.length,
      admin: users.filter((u) => u.role_name === 'admin').length,
      operator: users.filter((u) => u.role_name === 'operator').length,
      guru: users.filter((u) => u.role_name === 'guru').length,
      pengawas: users.filter((u) => u.role_name === 'pengawas').length,
      peserta: users.filter((u) => u.role_name === 'peserta').length
    };
  }, [users]);

  // Sorted Users
  const sortedUsers = useMemo(() => {
    return [...filteredUsers].sort((a, b) => {
      let comparison = 0;
      if (sortBy === 'username') {
        comparison = a.username.localeCompare(b.username);
      } else if (sortBy === 'name') {
        comparison = a.full_name.localeCompare(b.full_name);
      } else if (sortBy === 'role') {
        comparison = (a.role_display || '').localeCompare(b.role_display || '');
      } else if (sortBy === 'status') {
        comparison = b.is_active - a.is_active;
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });
  }, [filteredUsers, sortBy, sortOrder]);

  const totalPages = Math.ceil(sortedUsers.length / pageSize) || 1;
  const paginatedUsers = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return sortedUsers.slice(startIndex, startIndex + pageSize);
  }, [sortedUsers, currentPage, pageSize]);

  // Checkbox Selection on Page
  const allCurrentPageSelected =
    paginatedUsers.length > 0 && paginatedUsers.every((u) => selectedUserIds.includes(u.id));

  const allFilteredSelected =
    filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserIds.includes(u.id));

  const handleToggleSelectAll = () => {
    if (allCurrentPageSelected) {
      const pageIds = new Set(paginatedUsers.map((u) => u.id));
      setSelectedUserIds((prev) => prev.filter((id) => !pageIds.has(id)));
    } else {
      const combined = new Set([...selectedUserIds, ...paginatedUsers.map((u) => u.id)]);
      setSelectedUserIds(Array.from(combined));
    }
  };

  const handleSelectAllFiltered = () => {
    setSelectedUserIds(filteredUsers.map((u) => u.id));
  };

  const handleToggleSelectRow = (id: number) => {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSort = (field: 'username' | 'name' | 'role' | 'status') => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  const handleOpenDetail = (u: UserAccountItem) => {
    setDetailUser(u);
    setIsDetailOpen(true);
  };

  // Bulk Status Update (Activate / Deactivate)
  const handleBulkStatusChange = (isActive: boolean) => {
    if (selectedUserIds.length === 0) return;

    const confirmMessage = isActive
      ? `Aktifkan ${selectedUserIds.length} akun yang dipilih?`
      : `Nonaktifkan ${selectedUserIds.length} akun yang dipilih? (Catatan: Akun Administrator Utama dilindungi dan akan tetap aktif).`;

    setConfirmAction({
      type: 'bulk-status',
      title: isActive ? 'Aktifkan Akun Terpilih' : 'Nonaktifkan Akun Terpilih',
      message: confirmMessage,
      confirmLabel: isActive ? 'Ya, Aktifkan' : 'Ya, Nonaktifkan',
      isDanger: !isActive,
      isActive
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createUser(formData);
      toastSuccess('Akun Dibuat', `Pengguna ${formData.username} berhasil didaftarkan`);
      setIsCreateOpen(false);
      setFormData({
        username: '',
        full_name: '',
        role_id: isOperator ? 5 : 2,
        password: '',
        email: '',
        phone: '',
        must_change_password: false
      });
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Membuat Akun', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenEdit = (user: UserAccountItem) => {
    setEditFormData({
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role_id: user.role_id,
      email: user.email || '',
      phone: user.phone || '',
      is_active: user.is_active,
      new_password: '',
      must_change_password: true
    });
    setIsEditOpen(true);
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editFormData.id) return;

    setSaving(true);
    try {
      const payload: any = {
        username: editFormData.username.trim(),
        full_name: editFormData.full_name.trim(),
        role_id: editFormData.role_id,
        email: editFormData.email.trim() || null,
        phone: editFormData.phone.trim() || null,
        is_active: editFormData.is_active
      };

      if (editFormData.new_password.trim() !== '') {
        payload.password = editFormData.new_password.trim();
        payload.must_change_password = editFormData.must_change_password;
      }

      await api.updateUser(editFormData.id, payload);
      toastSuccess('Akun Diperbarui', `Informasi akun ${editFormData.username} berhasil disimpan.`);
      setIsEditOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Memperbarui Akun', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetUserId || !newPassword) return;
    setSaving(true);
    try {
      await api.updateUser(targetUserId, {
        password: newPassword,
        must_change_password: resetMustChangePassword
      });
      toastSuccess(
        'Kata Sandi Diperbarui',
        resetMustChangePassword
          ? 'Kata sandi di-reset. Pengguna wajib mengganti sandi saat login berikutnya.'
          : 'Kata sandi pengguna berhasil diubah.'
      );
      setIsResetPassOpen(false);
      setNewPassword('');
      setResetMustChangePassword(true);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Kata Sandi', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (id: number, currentActive: number) => {
    if (id === 1) {
      toastError('Aksi Ditolak', 'Akun Administrator Utama tidak boleh dinonaktifkan demi stabilitas sistem!');
      return;
    }
    try {
      await api.updateUser(id, { is_active: currentActive === 1 ? 0 : 1 });
      toastSuccess('Status Akun Berubah', currentActive === 1 ? 'Akun dinonaktifkan' : 'Akun diaktifkan');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = (id: number, username: string) => {
    if (id === 1) {
      toastError('Aksi Ditolak', 'Akun Administrator Utama tidak boleh dihapus!');
      return;
    }
    setConfirmAction({
      type: 'delete',
      title: 'Hapus Akun Pengguna',
      message: `Hapus akun pengguna "${username}"? Tindakan ini permanen dan tidak dapat dibatalkan.`,
      confirmLabel: 'Ya, Hapus Akun',
      isDanger: true,
      userId: id,
      username
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);

    if (action.type === 'bulk-status') {
      const isActive = Boolean(action.isActive);
      const actionText = isActive ? 'mengaktifkan' : 'menonaktifkan';
      setBulkProcessing(true);
      try {
        const res = await api.bulkUpdateUserStatus(selectedUserIds, isActive);
        toastSuccess(
          'Status Berhasil Diperbarui',
          `Berhasil ${actionText} ${res.updatedCount} akun terpilih.`
        );
        setSelectedUserIds([]);
        await loadData();
      } catch (err: unknown) {
        toastError('Gagal Memperbarui Status Akun', err instanceof Error ? err.message : String(err));
      } finally {
        setBulkProcessing(false);
      }
      return;
    }

    if (action.type === 'delete' && action.userId && action.username) {
      try {
        await api.deleteUser(action.userId);
        toastSuccess('Akun Dihapus', `Akun ${action.username} berhasil dihapus`);
        setSelectedUserIds((prev) => prev.filter((item) => item !== action.userId));
        await loadData();
      } catch (err: unknown) {
        toastError('Gagal Menghapus Akun', err instanceof Error ? err.message : String(err));
      }
    }
  };

  const getRoleBadgeVariant = (roleName: string) => {
    switch (roleName) {
      case 'admin':
        return 'primary';
      case 'operator':
        return 'cyan';
      case 'guru':
        return 'info';
      case 'pengawas':
        return 'warning';
      case 'peserta':
        return 'success';
      default:
        return 'neutral';
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Manajemen Pengguna & Hak Akses (RBAC)"
        subtitle="Kelola akun Administrator, Operator TKA, Guru Pengampu, Pengawas, dan Peserta Ujian"
        breadcrumb={['Keamanan', 'Manajemen Akun']}
        action={
          <button
            onClick={() => setIsCreateOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Akun Baru</span>
          </button>
        }
      />

      {isOperator && (
        <div className="p-3.5 rounded-2xl bg-blue-50 border border-blue-200 text-xs text-blue-950 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Mode Operator Terproteksi:</strong> Anda dapat mengelola, mengedit, mengaktifkan/nonaktifkan, dan mereset kata sandi akun Guru, Pengawas, dan Peserta (termasuk akun hasil sinkronisasi otomatis Dapodik). Akun Administrator dan Operator hanya dapat dikelola oleh Administrator.
          </p>
        </div>
      )}

      {/* Role Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-200 text-xs">
        {[
          { key: 'all', label: 'Semua Akun', count: tabCounts.all },
          ...(!isOperator
            ? [
                { key: 'admin', label: 'Administrator', count: tabCounts.admin },
                { key: 'operator', label: 'Operator', count: tabCounts.operator }
              ]
            : []),
          { key: 'guru', label: 'Guru Pengampu', count: tabCounts.guru },
          { key: 'pengawas', label: 'Pengawas Ujian', count: tabCounts.pengawas },
          { key: 'peserta', label: 'Peserta (Siswa)', count: tabCounts.peserta }
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => {
              setActiveTab(tab.key as RoleTab);
              setSelectedUserIds([]);
            }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl font-bold whitespace-nowrap transition-all cursor-pointer ${
              activeTab === tab.key
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                activeTab === tab.key ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Search and Filters Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Cari akun pengguna"
            placeholder="Cari username, nama, NISN, NIPD, NIP, NUPTK, kelas, atau email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-blue-500"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <select
            aria-label="Filter sumber akun"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | 'DAPODIK_AUTO' | 'LOCAL')}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:border-blue-500"
          >
            <option value="all">Semua Sumber</option>
            <option value="DAPODIK_AUTO">Dibuat Dapodik</option>
            <option value="LOCAL">Lokal / Manual</option>
          </select>
          <select
            aria-label="Filter status akun"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold focus:outline-none focus:border-blue-500"
          >
            <option value="all">Semua Status</option>
            <option value="active">Hanya Aktif</option>
            <option value="inactive">Hanya Nonaktif</option>
          </select>
        </div>
      </div>

      {/* Floating Bulk Action Bar */}
      {selectedUserIds.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-slate-900 text-white shadow-xl flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="w-6 h-6 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-white text-xs">
              {selectedUserIds.length}
            </span>
            <span className="font-semibold">Akun Terpilih</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleBulkStatusChange(true)}
              disabled={bulkProcessing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Aktifkan Terpilih</span>
            </button>
            <button
              onClick={() => handleBulkStatusChange(false)}
              disabled={bulkProcessing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <UserX className="w-3.5 h-3.5" />
              <span>Nonaktifkan Terpilih</span>
            </button>
            <button
              onClick={() => setSelectedUserIds([])}
              className="px-2.5 py-1.5 rounded-xl text-slate-400 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Table Container */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={5} height="h-10" />
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700">Tidak ada akun yang sesuai dengan filter.</p>
            <p className="text-slate-400 mt-1">Coba sesuaikan kata kunci pencarian atau ubah tab peran.</p>
          </div>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4 w-10 text-center">
                      <button
                        type="button"
                        onClick={handleToggleSelectAll}
                        className="text-slate-500 hover:text-blue-600 cursor-pointer"
                        title={allCurrentPageSelected ? 'Batalkan pilihan halaman ini' : 'Pilih semua di halaman ini'}
                      >
                        {allCurrentPageSelected ? (
                          <CheckSquare className="w-4 h-4 text-blue-600" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                    <th
                      className="py-3 px-4 cursor-pointer hover:text-slate-900 transition-colors select-none"
                      onClick={() => handleSort('username')}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Username</span>
                        <ArrowUpDown className={`w-3.5 h-3.5 ${sortBy === 'username' ? 'text-blue-600' : 'text-slate-400'}`} />
                      </div>
                    </th>
                    <th
                      className="py-3 px-4 cursor-pointer hover:text-slate-900 transition-colors select-none"
                      onClick={() => handleSort('name')}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Nama Lengkap</span>
                        <ArrowUpDown className={`w-3.5 h-3.5 ${sortBy === 'name' ? 'text-blue-600' : 'text-slate-400'}`} />
                      </div>
                    </th>
                    <th
                      className="py-3 px-4 cursor-pointer hover:text-slate-900 transition-colors select-none"
                      onClick={() => handleSort('role')}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Peran (Role)</span>
                        <ArrowUpDown className={`w-3.5 h-3.5 ${sortBy === 'role' ? 'text-blue-600' : 'text-slate-400'}`} />
                      </div>
                    </th>
                    <th className="py-3 px-4">Kontak</th>
                    <th
                      className="py-3 px-4 cursor-pointer hover:text-slate-900 transition-colors select-none"
                      onClick={() => handleSort('status')}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Status</span>
                        <ArrowUpDown className={`w-3.5 h-3.5 ${sortBy === 'status' ? 'text-blue-600' : 'text-slate-400'}`} />
                      </div>
                    </th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedUsers.map((u) => {
                    const isSelected = selectedUserIds.includes(u.id);
                    const isSuperAdmin = u.id === 1;

                    return (
                      <tr
                        key={u.id}
                        className={`hover:bg-slate-50/80 transition-colors ${
                          isSelected ? 'bg-blue-50/40' : ''
                        }`}
                      >
                        <td className="py-3 px-4 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectRow(u.id)}
                            className="rounded text-blue-600 w-4 h-4 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-800">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{u.username}</span>
                            {isSuperAdmin && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                ROOT
                              </span>
                            )}
                            {u.account_source === 'DAPODIK_AUTO' && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-sans font-bold bg-cyan-50 text-cyan-800 border border-cyan-200">
                                Dapodik
                              </span>
                            )}
                            {u.must_change_password === 1 && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[9px] font-sans font-bold bg-amber-50 text-amber-800 border border-amber-200"
                                title="Wajib ganti kata sandi pada login berikutnya"
                              >
                                Ganti Sandi
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{u.full_name}</div>
                          {(u.student_nisn || u.student_nis || u.student_class_name || u.teacher_nip || u.teacher_nuptk) && (
                            <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                              {u.role_name === 'peserta' &&
                                [
                                  u.student_nis ? `NIPD: ${u.student_nis}` : null,
                                  u.student_nisn ? `NISN: ${u.student_nisn}` : null,
                                  u.student_class_name ? u.student_class_name : null
                                ]
                                  .filter(Boolean)
                                  .join(' • ')}
                              {u.role_name === 'guru' &&
                                [
                                  u.teacher_nip ? `NIP: ${u.teacher_nip}` : null,
                                  u.teacher_nuptk ? `NUPTK: ${u.teacher_nuptk}` : null
                                ]
                                  .filter(Boolean)
                                  .join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <Badge variant={getRoleBadgeVariant(u.role_name)} size="sm">
                            {u.role_display}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-slate-500">
                          <div>{u.email || '-'}</div>
                          <div className="text-[11px] text-slate-400">{u.phone || ''}</div>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            onClick={() => handleToggleActive(u.id, u.is_active)}
                            disabled={isSuperAdmin}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${
                              isSuperAdmin
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-300 cursor-default'
                                : u.is_active === 1
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer border border-rose-200'
                            }`}
                            title={
                              isSuperAdmin
                                ? 'Akun Super Administrator selalu aktif'
                                : 'Klik untuk ubah status aktif/nonaktif'
                            }
                          >
                            {u.is_active === 1 ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Aktif</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                <span>Nonaktif</span>
                              </>
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => handleOpenDetail(u)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                              title="Lihat detail lengkap akun"
                            >
                              <Eye className="w-4 h-4 text-cyan-600" />
                            </button>
                            <button
                              onClick={() => handleOpenEdit(u)}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-blue-50 hover:text-blue-600 transition-colors cursor-pointer"
                              title="Edit informasi akun"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => {
                                setTargetUserId(u.id);
                                setNewPassword('');
                                setIsResetPassOpen(true);
                              }}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-amber-50 hover:text-amber-600 transition-colors cursor-pointer"
                              title="Reset kata sandi"
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>
                            {!isSuperAdmin && (
                              <button
                                onClick={() => handleDelete(u.id, u.username)}
                                className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                                title="Hapus akun"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Table Pagination Bar */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-3">
                <span>
                  Menampilkan <b>{sortedUsers.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}</b> -{' '}
                  <b>{Math.min(currentPage * pageSize, sortedUsers.length)}</b> dari{' '}
                  <b>{sortedUsers.length}</b> akun
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">| Baris:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white font-semibold text-xs"
                  >
                    <option value={10}>10</option>
                    <option value={15}>15</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Halaman Sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <span className="px-3 py-1 font-semibold text-slate-700">
                  Halaman {currentPage} dari {totalPages}
                </span>

                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="Halaman Selanjutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Tambah Akun Baru */}
      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="Tambah Akun Pengguna Baru">
        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Username *</label>
            <input
              type="text"
              required
              value={formData.username}
              onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              placeholder="Contoh: op_smk atau guru_tkj"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap *</label>
            <input
              type="text"
              required
              value={formData.full_name}
              onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
              placeholder="Contoh: Budi Santoso, S.Kom"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Peran (Role) *</label>
              <select
                value={formData.role_id}
                onChange={(e) => setFormData({ ...formData, role_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                {!isOperator && <option value={1}>Administrator</option>}
                {!isOperator && <option value={2}>Operator</option>}
                <option value={3}>Guru</option>
                <option value={4}>Pengawas</option>
                <option value={5}>Peserta (Siswa)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kata Sandi Awal</label>
              <input
                type="text"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder="Default: TkaSmk2026!"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                placeholder="email@sekolah.sch.id"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nomor Telepon</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                placeholder="080000000000"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Buat Akun'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Edit Akun Pengguna */}
      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title="Edit Akun Pengguna">
        <form onSubmit={handleUpdateUser} className="space-y-4 text-xs">
          {editFormData.id === 1 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Akun Administrator Utama (ID 1)</p>
                <p className="text-[11px] text-amber-800">
                  Peran Super Admin dan status aktif dikunci demi keamanan dan integritas operasional server.
                </p>
              </div>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Username *</label>
            <input
              type="text"
              required
              value={editFormData.username}
              onChange={(e) => setEditFormData({ ...editFormData, username: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 font-bold"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap *</label>
            <input
              type="text"
              required
              value={editFormData.full_name}
              onChange={(e) => setEditFormData({ ...editFormData, full_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Peran (Role)</label>
              <select
                disabled={editFormData.id === 1}
                value={editFormData.role_id}
                onChange={(e) => setEditFormData({ ...editFormData, role_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
              >
                {!isOperator && <option value={1}>Administrator</option>}
                {!isOperator && <option value={2}>Operator</option>}
                <option value={3}>Guru</option>
                <option value={4}>Pengawas</option>
                <option value={5}>Peserta (Siswa)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status Akun</label>
              <select
                disabled={editFormData.id === 1}
                value={editFormData.is_active}
                onChange={(e) => setEditFormData({ ...editFormData, is_active: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value={1}>Aktif (Bisa Login)</option>
                <option value={0}>Nonaktif (Diblokir)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={editFormData.email}
                onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nomor Telepon</label>
              <input
                type="text"
                value={editFormData.phone}
                onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label className="block font-semibold text-slate-700">Ubah Kata Sandi (Opsional)</label>
            <input
              type="text"
              value={editFormData.new_password}
              onChange={(e) => setEditFormData({ ...editFormData, new_password: e.target.value })}
              placeholder="Kosongkan jika tidak ingin mengubah kata sandi..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white font-mono focus:outline-none focus:border-blue-500 text-xs"
            />
            {editFormData.new_password.trim() !== '' && (
              <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editFormData.must_change_password}
                  onChange={(e) =>
                    setEditFormData({ ...editFormData, must_change_password: e.target.checked })
                  }
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Wajib ganti kata sandi saat login berikutnya</span>
              </label>
            )}
            <p className="text-[10px] text-slate-400">
              Username yang diubah manual dilindungi dan tidak akan ditimpa oleh sinkronisasi Dapodik berikutnya.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsEditOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Cepat Reset Password */}
      <Modal isOpen={isResetPassOpen} onClose={() => setIsResetPassOpen(false)} title="Reset Kata Sandi Pengguna">
        <form onSubmit={handleResetPassword} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kata Sandi Baru *</label>
            <input
              type="text"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Masukkan kata sandi baru (min. 8 karakter)..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={resetMustChangePassword}
              onChange={(e) => setResetMustChangePassword(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Wajib ganti kata sandi saat login pertama</span>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsResetPassOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Perbarui Kata Sandi'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Detail Informasi Pengguna */}
      <Modal isOpen={isDetailOpen} onClose={() => setIsDetailOpen(false)} title="Detail Informasi Akun Pengguna">
        {detailUser && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-blue-700 to-cyan-500 text-white font-bold text-lg flex items-center justify-center shadow-md shadow-blue-500/20">
                {detailUser.full_name?.charAt(0) || 'U'}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h4 className="font-extrabold text-sm text-slate-900 truncate">{detailUser.full_name}</h4>
                  {detailUser.id === 1 && (
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                      ROOT ADMIN
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <Badge variant={getRoleBadgeVariant(detailUser.role_name)} size="sm">
                    {detailUser.role_display}
                  </Badge>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      detailUser.is_active === 1
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}
                  >
                    {detailUser.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl border border-slate-200 bg-white">
              <div>
                <span className="text-[11px] text-slate-400 block font-semibold">User ID Sistem</span>
                <span className="font-mono font-bold text-slate-800">#{detailUser.id}</span>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block font-semibold">Username Login</span>
                <span className="font-mono font-bold text-blue-700">{detailUser.username}</span>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block font-semibold">Email Terdaftar</span>
                <span className="text-slate-800 font-medium">{detailUser.email || 'Belum diatur'}</span>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block font-semibold">Nomor Telepon</span>
                <span className="font-mono text-slate-800">{detailUser.phone || 'Belum diatur'}</span>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block font-semibold">Sumber Akun</span>
                <span className="font-bold text-slate-800">
                  {detailUser.account_source === 'DAPODIK_AUTO' ? 'Otomatis Dapodik' : 'Lokal / Manual'}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-slate-400 block font-semibold">Kebijakan Sandi</span>
                <span className="font-semibold text-slate-800">
                  {detailUser.must_change_password === 1 ? 'Wajib Ganti Saat Login' : 'Sudah Disesuaikan'}
                </span>
              </div>
            </div>

            {detailUser.id === 1 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2 text-[11px]">
                <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Akun Super Administrator Utama dilindungi oleh kebijakan keamanan sistem dan tidak dapat dinonaktifkan atau dihapus.
                </span>
              </div>
            )}

            <div className="flex justify-between items-center pt-3 border-t border-slate-200">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsDetailOpen(false);
                    handleOpenEdit(detailUser);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold border border-blue-200 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Akun</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsDetailOpen(false);
                    setTargetUserId(detailUser.id);
                    setNewPassword('');
                    setIsResetPassOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 font-bold border border-amber-200 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Reset Password</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setIsDetailOpen(false)}
                className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Konfirmasi Aksi Pengguna */}
      <Modal
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.title || 'Konfirmasi'}
        maxWidth="sm"
      >
        {confirmAction && (
          <div className="space-y-4 text-xs">
            <div
              className={`p-3.5 rounded-xl border flex items-start gap-2.5 ${
                confirmAction.isDanger
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
            >
              <ShieldAlert
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  confirmAction.isDanger ? 'text-rose-600' : 'text-blue-600'
                }`}
              />
              <p className="leading-relaxed font-medium">{confirmAction.message}</p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className={`px-4 py-2 rounded-xl text-white font-bold cursor-pointer ${
                  confirmAction.isDanger
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
