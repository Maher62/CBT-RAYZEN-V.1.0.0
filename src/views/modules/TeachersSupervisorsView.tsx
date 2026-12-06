import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { TeacherItem, SupervisorItem } from '../../types';
import {
  GraduationCap,
  Shield,
  Plus,
  Edit2,
  Trash2,
  KeyRound,
  ToggleLeft,
  ToggleRight,
  BookOpen,
  School,
  Phone,
  Mail,
  UserCheck
} from 'lucide-react';

interface TeachersSupervisorsViewProps {
  defaultTab?: 'teachers' | 'supervisors';
}

export const TeachersSupervisorsView: React.FC<TeachersSupervisorsViewProps> = ({ defaultTab = 'teachers' }) => {
  const { user } = useAuth();
  const isAdmin = user?.roleName === 'admin';
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'teachers' | 'supervisors'>(defaultTab);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  const [teachers, setTeachers] = useState<TeacherItem[]>([]);
  const [supervisors, setSupervisors] = useState<SupervisorItem[]>([]);

  // Modals
  const [isTeacherModalOpen, setIsTeacherModalOpen] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<TeacherItem | null>(null);
  const [teacherForm, setTeacherForm] = useState({
    username: '',
    password: '',
    full_name: '',
    nip: '',
    email: '',
    phone: '',
    is_active: 1
  });

  const [isSupervisorModalOpen, setIsSupervisorModalOpen] = useState(false);
  const [editingSupervisor, setEditingSupervisor] = useState<SupervisorItem | null>(null);
  const [supervisorForm, setSupervisorForm] = useState({
    username: '',
    password: '',
    full_name: '',
    nip: '',
    room_assignment: '',
    email: '',
    phone: '',
    is_active: 1
  });

  const [isResetPassModalOpen, setIsResetPassModalOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<{ id: number; name: string; type: 'teacher' | 'supervisor' } | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string; type: 'teacher' | 'supervisor' } | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    try {
      setLoading(true);
      const [t, s] = await Promise.all([api.getTeachers(), api.getSupervisors()]);
      setTeachers(t);
      setSupervisors(s);
    } catch (err: unknown) {
      toastError('Gagal Memuat Data', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Teacher Handlers
  const handleOpenCreateTeacher = () => {
    setEditingTeacher(null);
    setTeacherForm({
      username: '',
      password: '',
      full_name: '',
      nip: '',
      email: '',
      phone: '',
      is_active: 1
    });
    setIsTeacherModalOpen(true);
  };

  const handleOpenEditTeacher = (t: TeacherItem) => {
    setEditingTeacher(t);
    setTeacherForm({
      username: t.username,
      password: '',
      full_name: t.full_name,
      nip: t.nip || '',
      email: t.email || '',
      phone: t.phone || '',
      is_active: t.is_active ?? 1
    });
    setIsTeacherModalOpen(true);
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingTeacher) {
        await api.updateTeacher(editingTeacher.id, teacherForm);
        toastSuccess('Guru Diperbarui', `Data ${teacherForm.full_name} berhasil disimpan`);
      } else {
        await api.createTeacher(teacherForm);
        toastSuccess('Guru Ditambahkan', `Akun guru ${teacherForm.full_name} berhasil dibuat`);
      }
      setIsTeacherModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Guru', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTeacher = (t: TeacherItem) => {
    if ((t.class_count || 0) > 0) {
      toastError('Aksi Ditolak', `Guru ini masih ditugaskan sebagai wali kelas di ${t.class_count} rombel.`);
      return;
    }
    setDeleteTarget({ id: t.id, name: t.full_name, type: 'teacher' });
  };

  const handleToggleTeacher = async (t: TeacherItem) => {
    try {
      const nextStatus = t.is_active === 0 ? 1 : 0;
      await api.updateTeacher(t.id, { is_active: nextStatus });
      toastSuccess('Status Berubah', nextStatus === 1 ? 'Akun guru diaktifkan' : 'Akun guru dinonaktifkan');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status', err instanceof Error ? err.message : String(err));
    }
  };

  // Supervisor Handlers
  const handleOpenCreateSupervisor = () => {
    setEditingSupervisor(null);
    setSupervisorForm({
      username: '',
      password: '',
      full_name: '',
      nip: '',
      room_assignment: 'Lab Komputer 1',
      email: '',
      phone: '',
      is_active: 1
    });
    setIsSupervisorModalOpen(true);
  };

  const handleOpenEditSupervisor = (s: SupervisorItem) => {
    setEditingSupervisor(s);
    setSupervisorForm({
      username: s.username,
      password: '',
      full_name: s.full_name,
      nip: s.nip || '',
      room_assignment: s.room_assignment || '',
      email: s.email || '',
      phone: s.phone || '',
      is_active: s.is_active ?? 1
    });
    setIsSupervisorModalOpen(true);
  };

  const handleSaveSupervisor = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingSupervisor) {
        await api.updateSupervisor(editingSupervisor.id, supervisorForm);
        toastSuccess('Pengawas Diperbarui', `Data ${supervisorForm.full_name} berhasil disimpan`);
      } else {
        await api.createSupervisor(supervisorForm);
        toastSuccess('Pengawas Ditambahkan', `Akun pengawas ${supervisorForm.full_name} berhasil dibuat`);
      }
      setIsSupervisorModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Pengawas', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSupervisor = (s: SupervisorItem) => {
    setDeleteTarget({ id: s.id, name: s.full_name, type: 'supervisor' });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      if (deleteTarget.type === 'teacher') {
        await api.deleteTeacher(deleteTarget.id);
        toastSuccess('Guru Dihapus', `Data ${deleteTarget.name} berhasil dihapus`);
      } else {
        await api.deleteSupervisor(deleteTarget.id);
        toastSuccess('Pengawas Dihapus', `Data ${deleteTarget.name} berhasil dihapus`);
      }
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSupervisor = async (s: SupervisorItem) => {
    try {
      const nextStatus = s.is_active === 0 ? 1 : 0;
      await api.updateSupervisor(s.id, { is_active: nextStatus });
      toastSuccess('Status Berubah', nextStatus === 1 ? 'Akun pengawas diaktifkan' : 'Akun pengawas dinonaktifkan');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status', err instanceof Error ? err.message : String(err));
    }
  };

  // Password Reset Handler
  const handleOpenResetPassword = (id: number, name: string, type: 'teacher' | 'supervisor') => {
    setResetTarget({ id, name, type });
    setNewPassword('');
    setIsResetPassModalOpen(true);
  };

  const handleExecuteResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || !newPassword.trim()) return;
    setSaving(true);
    try {
      if (resetTarget.type === 'teacher') {
        const res = await api.resetTeacherPassword(resetTarget.id, newPassword.trim());
        toastSuccess('Password Direset', res.message);
      } else {
        const res = await api.resetSupervisorPassword(resetTarget.id, newPassword.trim());
        toastSuccess('Password Direset', res.message);
      }
      setIsResetPassModalOpen(false);
    } catch (err: unknown) {
      toastError('Gagal Reset Password', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={activeTab === 'supervisors' ? 'Manajemen Pengawas Ruang Ujian' : 'Manajemen Data & Akun Guru'}
        subtitle={
          activeTab === 'supervisors'
            ? 'Pengelolaan akun pengawas ruang ujian, penugasan ruang lab, dan kontrol akses pengawasan'
            : 'Pengelolaan akun autentikasi guru, NIP/NUPTK, integrasi GTK Dapodik, dan penugasan mata pelajaran'
        }
        breadcrumb={activeTab === 'supervisors' ? ['Data Ujian', 'Pengawas'] : ['Data Umum', 'Guru']}
        action={
          isAdmin ? (
            activeTab === 'teachers' ? (
              <button
                onClick={handleOpenCreateTeacher}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Guru Pengampu</span>
              </button>
            ) : (
              <button
                onClick={handleOpenCreateSupervisor}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Pengawas Lab</span>
              </button>
            )
          ) : undefined
        }
      />

      {/* Tabs */}
      <div className="flex border-b border-slate-200">
        <button
          onClick={() => setActiveTab('teachers')}
          className={`flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
            activeTab === 'teachers'
              ? 'border-blue-600 text-blue-600 bg-blue-50/50'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <GraduationCap className="w-4 h-4" />
          <span>Guru Pengampu Mata Pelajaran ({teachers.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('supervisors')}
          className={`flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
            activeTab === 'supervisors'
              ? 'border-blue-600 text-blue-600 bg-blue-50/50'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Shield className="w-4 h-4" />
          <span>Pengawas & Proktor Lab ({supervisors.length})</span>
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton count={4} height="h-24" />
      ) : activeTab === 'teachers' ? (
        /* TEACHERS LIST */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {teachers.map((t) => (
            <div
              key={t.id}
              className={`p-5 rounded-2xl bg-white border ${
                t.is_active === 0 ? 'border-slate-200 opacity-60 bg-slate-50' : 'border-slate-200/80 shadow-xs hover:shadow-md'
              } transition-all flex flex-col justify-between text-xs`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono text-[10px] text-slate-400 font-bold">NIP: {t.nip || '-'}</span>
                  <Badge variant={t.is_active !== 0 ? 'success' : 'neutral'}>
                    {t.is_active !== 0 ? 'Aktif' : 'Nonaktif'}
                  </Badge>
                </div>
                <h4 className="text-base font-bold text-slate-900">{t.full_name}</h4>
                <p className="font-mono text-[11px] text-blue-700 font-bold mt-0.5">@{t.username}</p>

                <div className="mt-3 pt-2 border-t border-slate-100 space-y-1 text-slate-500 text-[11px]">
                  {t.email && (
                    <div className="flex items-center gap-1.5 truncate">
                      <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate">{t.email}</span>
                    </div>
                  )}
                  {t.phone && (
                    <div className="flex items-center gap-1.5 font-mono">
                      <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>{t.phone}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-3 pt-1 text-[11px] font-semibold text-slate-700">
                    <span className="flex items-center gap-1">
                      <BookOpen className="w-3 h-3 text-blue-500" /> {t.subject_count || 0} Mapel Diampu
                    </span>
                    <span className="flex items-center gap-1">
                      <School className="w-3 h-3 text-cyan-500" /> {t.class_count || 0} Wali Kelas
                    </span>
                  </div>
                </div>
              </div>

              {isAdmin && (
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <button
                    onClick={() => handleToggleTeacher(t)}
                    className="cursor-pointer"
                    title={t.is_active !== 0 ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                  >
                    {t.is_active !== 0 ? (
                      <span className="flex items-center gap-1 text-emerald-600 font-semibold text-[11px]">
                        <ToggleRight className="w-5 h-5 text-emerald-500" /> Aktif
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-slate-400 font-semibold text-[11px]">
                        <ToggleLeft className="w-5 h-5 text-slate-400" /> Nonaktif
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleOpenResetPassword(t.id, t.full_name, 'teacher')}
                      className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 cursor-pointer"
                      title="Reset Password"
                    >
                      <KeyRound className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleOpenEditTeacher(t)}
                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                      title="Edit Guru"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteTeacher(t)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                      title="Hapus Guru"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        /* SUPERVISORS LIST */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {supervisors.map((s) => (
            <div
              key={s.id}
              className={`p-5 rounded-2xl bg-white border ${
                s.is_active === 0 ? 'border-slate-200 opacity-60 bg-slate-50' : 'border-slate-200/80 shadow-xs hover:shadow-md'
              } transition-all flex flex-col justify-between text-xs`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono text-[10px] text-slate-400 font-bold">NIP: {s.nip || '-'}</span>
                  <Badge variant={s.is_active !== 0 ? 'success' : 'neutral'}>
                    {s.is_active !== 0 ? 'Aktif' : 'Nonaktif'}
                  </Badge>
                </div>
                <h4 className="text-base font-bold text-slate-900">{s.full_name}</h4>
                <p className="font-mono text-[11px] text-cyan-700 font-bold mt-0.5">@{s.username}</p>

                <div className="mt-3 pt-2 border-t border-slate-100 space-y-1 text-slate-500 text-[11px]">
                  <div className="flex items-center gap-1.5 text-blue-800 font-semibold bg-blue-50/70 px-2 py-1 rounded-lg">
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Ruang: {s.room_assignment || 'Seluruh Ruang Lab'}</span>
                  </div>
                  {s.phone && (
                    <div className="flex items-center gap-1.5 font-mono pt-1">
                      <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>{s.phone}</span>
                    </div>
                  )}
                </div>
              </div>

              {isAdmin && (
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <button
                    onClick={() => handleToggleSupervisor(s)}
                    className="cursor-pointer"
                    title={s.is_active !== 0 ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                  >
                    {s.is_active !== 0 ? (
                      <span className="flex items-center gap-1 text-emerald-600 font-semibold text-[11px]">
                        <ToggleRight className="w-5 h-5 text-emerald-500" /> Aktif
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-slate-400 font-semibold text-[11px]">
                        <ToggleLeft className="w-5 h-5 text-slate-400" /> Nonaktif
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleOpenResetPassword(s.id, s.full_name, 'supervisor')}
                      className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-50 cursor-pointer"
                      title="Reset Password"
                    >
                      <KeyRound className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleOpenEditSupervisor(s)}
                      className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                      title="Edit Pengawas"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteSupervisor(s)}
                      className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                      title="Hapus Pengawas"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Modal Add / Edit Teacher */}
      <Modal
        isOpen={isTeacherModalOpen}
        onClose={() => setIsTeacherModalOpen(false)}
        title={editingTeacher ? `Edit Data ${editingTeacher.full_name}` : 'Tambah Guru Pengampu Baru'}
      >
        <form onSubmit={handleSaveTeacher} className="space-y-4 text-xs">
          {!editingTeacher && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Username Login *</label>
              <input
                type="text"
                required
                value={teacherForm.username}
                onChange={(e) => setTeacherForm({ ...teacherForm, username: e.target.value })}
                placeholder="Contoh: guru.rpl1"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap & Gelar *</label>
            <input
              type="text"
              required
              value={teacherForm.full_name}
              onChange={(e) => setTeacherForm({ ...teacherForm, full_name: e.target.value })}
              placeholder="Contoh: Dewi Lestari, S.Kom., M.T."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NIP / NUPTK</label>
              <input
                type="text"
                value={teacherForm.nip}
                onChange={(e) => setTeacherForm({ ...teacherForm, nip: e.target.value })}
                placeholder="18 Digit NIP"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nomor WhatsApp / HP</label>
              <input
                type="text"
                value={teacherForm.phone}
                onChange={(e) => setTeacherForm({ ...teacherForm, phone: e.target.value })}
                placeholder="080000000000"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Email Resmi</label>
            <input
              type="email"
              value={teacherForm.email}
              onChange={(e) => setTeacherForm({ ...teacherForm, email: e.target.value })}
              placeholder="guru@example.test"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>

          {!editingTeacher && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Password Awal Akun (Kosongkan untuk acak otomatis)</label>
              <input
                type="text"
                value={teacherForm.password}
                onChange={(e) => setTeacherForm({ ...teacherForm, password: e.target.value })}
                placeholder="Minimal 8 karakter (huruf & angka) atau kosongkan"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono bg-slate-50 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsTeacherModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editingTeacher ? 'Simpan Perubahan' : 'Buat Akun Guru'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Add / Edit Supervisor */}
      <Modal
        isOpen={isSupervisorModalOpen}
        onClose={() => setIsSupervisorModalOpen(false)}
        title={editingSupervisor ? `Edit Data ${editingSupervisor.full_name}` : 'Tambah Pengawas / Proktor Baru'}
      >
        <form onSubmit={handleSaveSupervisor} className="space-y-4 text-xs">
          {!editingSupervisor && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Username Login *</label>
              <input
                type="text"
                required
                value={supervisorForm.username}
                onChange={(e) => setSupervisorForm({ ...supervisorForm, username: e.target.value })}
                placeholder="Contoh: pengawas2"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap Pengawas *</label>
            <input
              type="text"
              required
              value={supervisorForm.full_name}
              onChange={(e) => setSupervisorForm({ ...supervisorForm, full_name: e.target.value })}
              placeholder="Contoh: Bambang Kusuma, S.Pd."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">NIP / Identitas</label>
              <input
                type="text"
                value={supervisorForm.nip}
                onChange={(e) => setSupervisorForm({ ...supervisorForm, nip: e.target.value })}
                placeholder="NIP atau No Identitas"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Penugasan Ruang Lab</label>
              <input
                type="text"
                value={supervisorForm.room_assignment}
                onChange={(e) => setSupervisorForm({ ...supervisorForm, room_assignment: e.target.value })}
                placeholder="Contoh: Lab Komputer 2 (Lab RPL)"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Nomor WhatsApp / HP</label>
              <input
                type="text"
                value={supervisorForm.phone}
                onChange={(e) => setSupervisorForm({ ...supervisorForm, phone: e.target.value })}
                placeholder="080000000000"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={supervisorForm.email}
                onChange={(e) => setSupervisorForm({ ...supervisorForm, email: e.target.value })}
                placeholder="pengawas@example.test"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {!editingSupervisor && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Password Awal Akun (Kosongkan untuk acak otomatis)</label>
              <input
                type="text"
                value={supervisorForm.password}
                onChange={(e) => setSupervisorForm({ ...supervisorForm, password: e.target.value })}
                placeholder="Minimal 8 karakter (huruf & angka) atau kosongkan"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono bg-slate-50 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsSupervisorModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editingSupervisor ? 'Simpan Perubahan' : 'Buat Akun Pengawas'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal isOpen={isResetPassModalOpen} onClose={() => setIsResetPassModalOpen(false)} title="Reset Kata Sandi" maxWidth="sm">
        <form onSubmit={handleExecuteResetPassword} className="space-y-4 text-xs">
          <div>
            <p className="text-slate-600 mb-2">
              Reset kata sandi untuk {resetTarget?.type === 'teacher' ? 'Guru' : 'Pengawas'}: <b>{resetTarget?.name}</b>:
            </p>
            <label className="block font-semibold text-slate-700 mb-1">Kata Sandi Baru *</label>
            <input
              type="text"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t">
            <button
              type="button"
              onClick={() => setIsResetPassModalOpen(false)}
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

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Konfirmasi Hapus ${deleteTarget?.type === 'teacher' ? 'Guru Pengampu' : 'Pengawas Lab'}`}
        maxWidth="sm"
      >
        {deleteTarget && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
              <p className="font-bold text-rose-900">Hapus {deleteTarget.name}?</p>
              <p className="mt-1 text-[11px] leading-relaxed">
                Akun login terkait juga akan dihapus secara permanen dari sistem.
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
                onClick={confirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
