import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { SubjectItem, Department, TeacherItem } from '../../types';
import { BookOpen, Plus, Tag, Edit2, Trash2, ToggleLeft, ToggleRight, User } from 'lucide-react';

export const SubjectsView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SubjectItem | null>(null);
  const [subjectToDelete, setSubjectToDelete] = useState<SubjectItem | null>(null);
  const [saving, setSaving] = useState(false);

  const [formData, setFormData] = useState({
    code: '',
    name: '',
    department_id: null as number | null,
    level: 'XII',
    group_type: 'Muatan Kejuruan',
    teacher_id: null as number | null,
    is_active: 1
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [s, d, t] = await Promise.all([
        api.getSubjects(),
        api.getDepartments(),
        api.getTeachers().catch(() => [])
      ]);
      setSubjects(s);
      setDepartments(d);
      setTeachers(t);
    } catch (err: unknown) {
      toastError('Gagal Memuat Data', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenCreate = () => {
    setEditingSubject(null);
    setFormData({
      code: '',
      name: '',
      department_id: null,
      level: 'XII',
      group_type: 'Muatan Kejuruan',
      teacher_id: null,
      is_active: 1
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (sub: SubjectItem) => {
    setEditingSubject(sub);
    setFormData({
      code: sub.code,
      name: sub.name,
      department_id: sub.department_id || null,
      level: sub.level || 'XII',
      group_type: sub.group_type || 'Muatan Kejuruan',
      teacher_id: sub.teacher_id || null,
      is_active: sub.is_active ?? 1
    });
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingSubject) {
        await api.updateSubject(editingSubject.id, formData);
        toastSuccess('Mapel Diperbarui', `Mata pelajaran ${formData.name} berhasil diperbarui`);
      } else {
        await api.createSubject(formData);
        toastSuccess('Mapel Ditambahkan', `Mata pelajaran ${formData.name} berhasil disimpan`);
      }
      setIsModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Mapel', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (sub: SubjectItem) => {
    setSubjectToDelete(sub);
  };

  const executeDelete = async () => {
    if (!subjectToDelete) return;
    const sub = subjectToDelete;
    setSubjectToDelete(null);
    try {
      await api.deleteSubject(sub.id);
      toastSuccess('Mapel Dihapus', `Mata pelajaran ${sub.name} berhasil dihapus`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggle = async (sub: SubjectItem) => {
    try {
      const nextStatus = sub.is_active === 0 ? 1 : 0;
      await api.updateSubject(sub.id, { is_active: nextStatus });
      toastSuccess('Status Berubah', nextStatus === 1 ? 'Mata pelajaran diaktifkan' : 'Mata pelajaran dinonaktifkan');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Status', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mata Pelajaran Asesmen"
        subtitle="Daftar mata pelajaran, kelompok kurikulum, dan guru pengampu aktif pada satuan pendidikan"
        breadcrumb={['Master Data', 'Mata Pelajaran']}
        action={
          <button
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Mata Pelajaran</span>
          </button>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={4} height="h-10" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Kode Mapel</th>
                  <th className="py-3 px-4">Nama Mata Pelajaran</th>
                  <th className="py-3 px-4">Kelompok & Kategori</th>
                  <th className="py-3 px-4">Tingkat</th>
                  <th className="py-3 px-4">Guru Pengampu</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subjects.map((sub) => (
                  <tr key={sub.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-blue-700">{sub.code}</td>
                    <td className="py-3 px-4 font-bold text-slate-900">{sub.name}</td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-slate-700 block">{sub.group_type || 'Muatan Kejuruan'}</span>
                      {sub.department_name ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-cyan-800 bg-cyan-50 px-2 py-0.2 rounded border border-cyan-100 text-[10px]">
                          <Tag className="w-2.5 h-2.5 text-cyan-600" />
                          {sub.department_name}
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[10px]">Muatan Umum</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-700">Tingkat {sub.level || 'Semua'}</td>
                    <td className="py-3 px-4">
                      {sub.teacher_name ? (
                        <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                          <User className="w-3.5 h-3.5 text-blue-600" />
                          <span>{sub.teacher_name}</span>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">Belum ditentukan</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <button
                        onClick={() => handleToggle(sub)}
                        className="cursor-pointer"
                        title={sub.is_active !== 0 ? 'Nonaktifkan' : 'Aktifkan'}
                      >
                        {sub.is_active !== 0 ? (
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
                          onClick={() => handleOpenEdit(sub)}
                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                          title="Edit Mata Pelajaran"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDelete(sub)}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Hapus Mata Pelajaran"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* Modal Add / Edit Subject */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingSubject ? `Edit Mapel ${editingSubject.name}` : 'Tambah Mata Pelajaran Baru'}
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kode Mata Pelajaran *</label>
            <input
              type="text"
              required
              value={formData.code}
              onChange={(e) => setFormData({ ...formData, code: e.target.value })}
              placeholder="Contoh: TKA-TKJ atau MTK-SMK"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono focus:outline-none focus:border-blue-500 uppercase"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Mata Pelajaran *</label>
            <input
              type="text"
              required
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder="Contoh: Administrasi Infrastruktur Jaringan"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 font-medium"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kelompok Mapel</label>
              <select
                value={formData.group_type}
                onChange={(e) => setFormData({ ...formData, group_type: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="Muatan Nasional (A)">Muatan Nasional (Kelompok A)</option>
                <option value="Muatan Kewilayahan (B)">Muatan Kewilayahan (Kelompok B)</option>
                <option value="Muatan Kejuruan (C)">Muatan Kejuruan (Kelompok C)</option>
                <option value="Muatan Lokal">Muatan Lokal</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tingkat Kelas</label>
              <select
                value={formData.level}
                onChange={(e) => setFormData({ ...formData, level: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="Semua">Semua Tingkat (X - XII)</option>
                <option value="X">Kelas X</option>
                <option value="XI">Kelas XI</option>
                <option value="XII">Kelas XII</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kategori Jurusan (Opsional)</label>
              <select
                value={formData.department_id || ''}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    department_id: e.target.value ? Number(e.target.value) : null
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="">Muatan Umum (Semua Jurusan)</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">Guru Pengampu</label>
              <select
                value={formData.teacher_id || ''}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    teacher_id: e.target.value ? Number(e.target.value) : null
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="">-- Belum Ditugaskan --</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editingSubject ? 'Simpan Perubahan' : 'Buat Mapel'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Hapus Mata Pelajaran */}
      <Modal
        isOpen={Boolean(subjectToDelete)}
        onClose={() => setSubjectToDelete(null)}
        title="Hapus Mata Pelajaran"
        maxWidth="sm"
      >
        {subjectToDelete && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
              <p className="font-bold">Konfirmasi Penghapusan</p>
              <p className="mt-1 leading-relaxed">
                Hapus mata pelajaran &ldquo;{subjectToDelete.name}&rdquo;? Pastikan tidak ada Bank Soal aktif yang menggunakannya.
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSubjectToDelete(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                Ya, Hapus Mapel
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
