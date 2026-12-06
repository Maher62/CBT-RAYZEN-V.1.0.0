import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { ClassItem, Department, TeacherItem } from '../../types';
import { School, Plus, BookOpen, Users, Edit2, Trash2, ToggleLeft, ToggleRight, UserCheck } from 'lucide-react';

interface ClassesViewProps {
  defaultTab?: 'classes' | 'departments';
}

export const ClassesView: React.FC<ClassesViewProps> = ({ defaultTab = 'classes' }) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const { levelMeta } = useAppSettings();
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'classes' | 'departments'>(
    defaultTab === 'departments' && levelMeta.hasDepartments ? 'departments' : 'classes'
  );

  useEffect(() => {
    setActiveTab(defaultTab === 'departments' && levelMeta.hasDepartments ? 'departments' : 'classes');
  }, [defaultTab, levelMeta.hasDepartments]);

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);

  // Class Modal state
  const [isClassModalOpen, setIsClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  const [classForm, setClassForm] = useState({
    code: '',
    name: '',
    level: 'XII',
    department_id: 1,
    homeroom_teacher_id: null as number | null,
    academic_year_id: 1,
    is_active: 1
  });

  // Department Modal state
  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [deptForm, setDeptForm] = useState({
    code: '',
    name: '',
    description: '',
    is_active: 1
  });

  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<
    | { type: 'class'; item: ClassItem }
    | { type: 'dept'; item: Department }
    | null
  >(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const [c, d, t] = await Promise.all([
        api.getClasses(),
        api.getDepartments(),
        api.getTeachers().catch(() => [])
      ]);
      setClasses(c);
      setDepartments(d);
      setTeachers(t);
      if (d.length > 0 && !classForm.department_id) {
        setClassForm((prev) => ({ ...prev, department_id: d[0].id }));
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

  // Class Handlers
  const handleOpenCreateClass = () => {
    setEditingClass(null);
    setClassForm({
      code: '',
      name: '',
      level: levelMeta.gradeLevels[0] || 'XII',
      department_id: departments[0]?.id || 0,
      homeroom_teacher_id: null,
      academic_year_id: 1,
      is_active: 1
    });
    setIsClassModalOpen(true);
  };

  const handleOpenEditClass = (cls: ClassItem) => {
    setEditingClass(cls);
    setClassForm({
      code: cls.code,
      name: cls.name,
      level: cls.level,
      department_id: cls.department_id,
      homeroom_teacher_id: cls.homeroom_teacher_id || null,
      academic_year_id: cls.academic_year_id,
      is_active: cls.is_active ?? 1
    });
    setIsClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingClass) {
        await api.updateClass(editingClass.id, classForm);
        toastSuccess('Kelas Diperbarui', `Kelas ${classForm.name} berhasil diperbarui`);
      } else {
        await api.createClass(classForm);
        toastSuccess('Kelas Ditambahkan', `Kelas ${classForm.name} berhasil disimpan`);
      }
      setIsClassModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Kelas', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClass = (cls: ClassItem) => {
    if (cls.student_count > 0) {
      toastError(
        'Penghapusan Ditolak',
        `Kelas ${cls.name} masih memiliki ${cls.student_count} peserta didik. Pindahkan peserta didik ke kelas lain terlebih dahulu.`
      );
      return;
    }
    setConfirmDelete({ type: 'class', item: cls });
  };

  const handleToggleClass = async (cls: ClassItem) => {
    try {
      const nextStatus = cls.is_active === 0 ? 1 : 0;
      await api.updateClass(cls.id, { is_active: nextStatus });
      toastSuccess('Status Berubah', nextStatus === 1 ? 'Kelas diaktifkan' : 'Kelas dinonaktifkan');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status', err instanceof Error ? err.message : String(err));
    }
  };

  // Department Handlers
  const handleOpenCreateDept = () => {
    setEditingDept(null);
    setDeptForm({ code: '', name: '', description: '', is_active: 1 });
    setIsDeptModalOpen(true);
  };

  const handleOpenEditDept = (dept: Department) => {
    setEditingDept(dept);
    setDeptForm({
      code: dept.code,
      name: dept.name,
      description: dept.description || '',
      is_active: dept.is_active ?? 1
    });
    setIsDeptModalOpen(true);
  };

  const handleSaveDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingDept) {
        await api.updateDepartment(editingDept.id, deptForm);
        toastSuccess('Jurusan Diperbarui', `Jurusan ${deptForm.name} berhasil diperbarui`);
      } else {
        await api.createDepartment(deptForm);
        toastSuccess('Jurusan Ditambahkan', `Jurusan ${deptForm.name} berhasil dibuat`);
      }
      setIsDeptModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Jurusan', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDept = (dept: Department) => {
    if ((dept.class_count || 0) > 0 || (dept.student_count || 0) > 0) {
      toastError(
        'Penghapusan Ditolak',
        `Jurusan ${dept.name} masih digunakan oleh ${dept.class_count || 0} kelas dan ${dept.student_count || 0} siswa.`
      );
      return;
    }
    setConfirmDelete({ type: 'dept', item: dept });
  };

  const executeConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    if (target.type === 'class') {
      try {
        await api.deleteClass(target.item.id);
        toastSuccess('Kelas Dihapus', `Kelas ${target.item.name} berhasil dihapus`);
        await loadData();
      } catch (err: unknown) {
        toastError('Gagal Menghapus Kelas', err instanceof Error ? err.message : String(err));
      }
      return;
    }
    try {
      await api.deleteDepartment(target.item.id);
      toastSuccess('Jurusan Dihapus', `Jurusan ${target.item.name} berhasil dihapus`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus Jurusan', err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleDept = async (dept: Department) => {
    try {
      const nextStatus = dept.is_active === 0 ? 1 : 0;
      await api.updateDepartment(dept.id, { is_active: nextStatus });
      toastSuccess('Status Berubah', nextStatus === 1 ? 'Jurusan diaktifkan' : 'Jurusan dinonaktifkan');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          activeTab === 'departments'
            ? `Manajemen ${levelMeta.departmentLabel}`
            : `Manajemen ${levelMeta.classLabel} (${levelMeta.shortLabel})`
        }
        subtitle={`Struktur rombongan belajar jenjang ${levelMeta.label}, alokasi wali kelas, dan integrasi Dapodik`}
        breadcrumb={['Data Umum', activeTab === 'departments' ? levelMeta.departmentShortLabel : levelMeta.classLabel]}
        action={
          <div className="flex items-center gap-2">
            {activeTab === 'classes' ? (
              <button
                onClick={handleOpenCreateClass}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah Kelas Baru</span>
              </button>
            ) : (
              <button
                onClick={handleOpenCreateDept}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tambah {levelMeta.departmentShortLabel} Baru</span>
              </button>
            )}
          </div>
        }
      />

      {/* Navigation Tabs */}
      <div className="flex border-b border-slate-200">
        <button
          onClick={() => setActiveTab('classes')}
          className={`flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
            activeTab === 'classes'
              ? 'border-blue-600 text-blue-600 bg-blue-50/50'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <School className="w-4 h-4" />
          <span>{levelMeta.classLabel} ({classes.length})</span>
        </button>
        {levelMeta.hasDepartments && (
          <button
            onClick={() => setActiveTab('departments')}
            className={`flex items-center gap-2 px-5 py-3 text-xs font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'departments'
                ? 'border-blue-600 text-blue-600 bg-blue-50/50'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>{levelMeta.departmentLabel} ({departments.length})</span>
          </button>
        )}
      </div>

      {loading ? (
        <LoadingSkeleton count={4} height="h-24" />
      ) : activeTab === 'classes' ? (
        /* CLASSES TAB */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {classes.map((cls) => (
            <div
              key={cls.id}
              className={`p-5 rounded-2xl bg-white border ${
                cls.is_active === 0 ? 'border-slate-200 opacity-60 bg-slate-50' : 'border-slate-200/80 shadow-xs hover:shadow-md'
              } transition-all flex flex-col justify-between`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-500">Tingkat {cls.level}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="cyan">
                      <Users className="w-3 h-3" />
                      <span>{cls.student_count || 0} Siswa</span>
                    </Badge>
                  </div>
                </div>
                <h4 className="text-lg font-black text-slate-900">{cls.name}</h4>
                <p className="text-xs text-slate-600 mt-0.5 font-medium">{cls.department_name}</p>

                {cls.homeroom_teacher_name ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-blue-700 font-semibold mt-2.5 bg-blue-50/80 px-2.5 py-1 rounded-lg border border-blue-100">
                    <UserCheck className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Wali: {cls.homeroom_teacher_name}</span>
                  </div>
                ) : (
                  <span className="block text-[10px] text-slate-400 mt-2 italic">Belum ada wali kelas</span>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="font-mono text-[11px] text-slate-400 font-bold">{cls.code}</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleToggleClass(cls)}
                    className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    title={cls.is_active !== 0 ? 'Nonaktifkan' : 'Aktifkan'}
                  >
                    {cls.is_active !== 0 ? (
                      <ToggleRight className="w-5 h-5 text-emerald-500" />
                    ) : (
                      <ToggleLeft className="w-5 h-5 text-slate-400" />
                    )}
                  </button>
                  <button
                    onClick={() => handleOpenEditClass(cls)}
                    className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                    title="Edit Kelas"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDeleteClass(cls)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 transition-colors cursor-pointer"
                    title="Hapus Kelas"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* DEPARTMENTS TAB */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((dept) => (
            <div
              key={dept.id}
              className={`p-5 rounded-2xl bg-white border ${
                dept.is_active === 0 ? 'border-slate-200 opacity-60 bg-slate-50' : 'border-slate-200/80 shadow-xs hover:shadow-md'
              } transition-all flex flex-col justify-between`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                    {dept.code}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-500">{dept.class_count || 0} Kelas</span>
                    <span className="text-slate-300">&bull;</span>
                    <span className="text-[11px] font-semibold text-slate-500">{dept.student_count || 0} Siswa</span>
                  </div>
                </div>
                <h4 className="text-base font-bold text-slate-900">{dept.name}</h4>
                <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                  {dept.description || 'Tidak ada deskripsi'}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[10px] text-slate-400">Status: {dept.is_active !== 0 ? 'Aktif' : 'Nonaktif'}</span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleToggleDept(dept)}
                    className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    title={dept.is_active !== 0 ? 'Nonaktifkan' : 'Aktifkan'}
                  >
                    {dept.is_active !== 0 ? (
                      <ToggleRight className="w-5 h-5 text-emerald-500" />
                    ) : (
                      <ToggleLeft className="w-5 h-5 text-slate-400" />
                    )}
                  </button>
                  <button
                    onClick={() => handleOpenEditDept(dept)}
                    className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                    title="Edit Jurusan"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleDeleteDept(dept)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 transition-colors cursor-pointer"
                    title="Hapus Jurusan"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Add / Edit Class */}
      <Modal
        isOpen={isClassModalOpen}
        onClose={() => setIsClassModalOpen(false)}
        title={editingClass ? `Edit Rombel ${editingClass.name}` : 'Tambah Rombel Kelas Baru'}
      >
        <form onSubmit={handleSaveClass} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kode Kelas *</label>
            <input
              type="text"
              required
              value={classForm.code}
              onChange={(e) => setClassForm({ ...classForm, code: e.target.value })}
              placeholder={levelMeta.sampleCodePlaceholder}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Tampilan Kelas *</label>
            <input
              type="text"
              required
              value={classForm.name}
              onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
              placeholder={levelMeta.sampleClassPlaceholder}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className={`grid ${levelMeta.hasDepartments ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tingkat / Jenjang ({levelMeta.shortLabel})</label>
              <select
                value={classForm.level}
                onChange={(e) => setClassForm({ ...classForm, level: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                {Array.from(new Set([...levelMeta.gradeLevels, classForm.level].filter(Boolean))).map((lv) => (
                  <option key={lv} value={lv}>
                    Kelas {lv}
                  </option>
                ))}
              </select>
            </div>
            {levelMeta.hasDepartments && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {levelMeta.departmentLabel} {!levelMeta.departmentRequired && '(Opsional)'}
                </label>
                <select
                  value={classForm.department_id || ''}
                  onChange={(e) => setClassForm({ ...classForm, department_id: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
                >
                  {!levelMeta.departmentRequired && <option value="">Program Umum (Default)</option>}
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Wali Kelas (Opsional)</label>
            <select
              value={classForm.homeroom_teacher_id || ''}
              onChange={(e) =>
                setClassForm({
                  ...classForm,
                  homeroom_teacher_id: e.target.value ? Number(e.target.value) : null
                })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="">-- Pilih Guru Sebagai Wali Kelas --</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name} {t.nip ? `(NIP: ${t.nip})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsClassModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editingClass ? 'Simpan Perubahan' : 'Buat Kelas'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Add / Edit Department */}
      <Modal
        isOpen={isDeptModalOpen}
        onClose={() => setIsDeptModalOpen(false)}
        title={editingDept ? `Edit Jurusan ${editingDept.name}` : 'Tambah Jurusan / Konsentrasi Baru'}
      >
        <form onSubmit={handleSaveDept} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kode Jurusan *</label>
            <input
              type="text"
              required
              value={deptForm.code}
              onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
              placeholder="Contoh: DKV atau TKJ"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 uppercase"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap Jurusan *</label>
            <input
              type="text"
              required
              value={deptForm.name}
              onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
              placeholder="Contoh: Desain Komunikasi Visual"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Deskripsi Ringkas</label>
            <textarea
              rows={3}
              value={deptForm.description}
              onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
              placeholder="Profil kompetensi keahlian..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsDeptModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editingDept ? 'Simpan Perubahan' : 'Buat Jurusan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus Kelas / Jurusan */}
      <Modal
        isOpen={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title={confirmDelete?.type === 'class' ? 'Hapus Rombongan Belajar' : 'Hapus Konsentrasi Keahlian'}
        maxWidth="sm"
      >
        {confirmDelete && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
              <p className="font-bold">Konfirmasi Penghapusan</p>
              <p className="mt-1 leading-relaxed">
                {confirmDelete.type === 'class'
                  ? `Hapus rombel kelas "${confirmDelete.item.name}"? Tindakan ini bersifat permanen.`
                  : `Hapus konsentrasi keahlian "${confirmDelete.item.name}"?`}
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                Ya, Hapus Permanen
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
