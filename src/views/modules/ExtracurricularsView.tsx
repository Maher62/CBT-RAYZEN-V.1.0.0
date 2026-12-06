import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { ExtracurricularItem, ExtracurricularMemberItem, StudentItem, TeacherItem } from '../../types';
import { Award, Plus, Edit2, Trash2, Users, UserPlus } from 'lucide-react';

export const ExtracurricularsView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const canEdit = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ExtracurricularItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);
  const [students, setStudents] = useState<StudentItem[]>([]);

  // Master modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExtracurricularItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExtracurricularItem | null>(null);
  const [form, setForm] = useState({
    code: '',
    name: '',
    coach_teacher_id: '' as string,
    schedule_info: '',
    description: '',
    is_active: true
  });

  // Member modal
  const [selectedEkskul, setSelectedEkskul] = useState<ExtracurricularItem | null>(null);
  const [members, setMembers] = useState<ExtracurricularMemberItem[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberForm, setMemberForm] = useState({
    student_id: '',
    predicate: 'B',
    notes: ''
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [ekskulList, teacherList] = await Promise.all([
        api.getExtracurriculars(),
        canEdit ? api.getTeachers().catch(() => []) : Promise.resolve([])
      ]);
      setItems(ekskulList);
      setTeachers(teacherList);
    } catch (err: unknown) {
      toastError('Gagal Memuat Ekstrakurikuler', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ code: '', name: '', coach_teacher_id: '', schedule_info: '', description: '', is_active: true });
    setModalOpen(true);
  };

  const openEdit = (item: ExtracurricularItem) => {
    setEditing(item);
    setForm({
      code: item.code,
      name: item.name,
      coach_teacher_id: item.coach_teacher_id ? String(item.coach_teacher_id) : '',
      schedule_info: item.schedule_info || '',
      description: item.description || '',
      is_active: item.is_active === 1
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: form.code,
        name: form.name,
        coach_teacher_id: form.coach_teacher_id ? Number(form.coach_teacher_id) : null,
        schedule_info: form.schedule_info,
        description: form.description,
        is_active: form.is_active ? 1 : 0
      };
      if (editing) {
        await api.updateExtracurricular(editing.id, payload);
        toastSuccess('Ekstrakurikuler Diperbarui', `${form.name} berhasil diperbarui.`);
      } else {
        await api.createExtracurricular(payload);
        toastSuccess('Ekstrakurikuler Ditambahkan', `${form.name} berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteExtracurricular(deleteTarget.id);
      toastSuccess('Ekstrakurikuler Dihapus', `${deleteTarget.name} berhasil dihapus.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  const openMembers = async (ekskul: ExtracurricularItem) => {
    setSelectedEkskul(ekskul);
    setLoadingMembers(true);
    try {
      const [mList, sList] = await Promise.all([
        api.getExtracurricularMembers(ekskul.id),
        canEdit && students.length === 0 ? api.getStudents().catch(() => []) : Promise.resolve(students)
      ]);
      setMembers(mList);
      if (sList.length > 0 && students.length === 0) setStudents(sList);
      setMemberForm({ student_id: '', predicate: 'B', notes: '' });
    } catch (err: unknown) {
      toastError('Gagal Memuat Anggota', err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEkskul || !memberForm.student_id) return;
    try {
      await api.upsertExtracurricularMember(selectedEkskul.id, {
        student_id: Number(memberForm.student_id),
        predicate: memberForm.predicate,
        notes: memberForm.notes
      });
      toastSuccess('Anggota Tersimpan', 'Keanggotaan dan predikat siswa berhasil disimpan.');
      const updated = await api.getExtracurricularMembers(selectedEkskul.id);
      setMembers(updated);
      setMemberForm({ student_id: '', predicate: 'B', notes: '' });
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menambahkan Anggota', err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveMember = async (memberId: number) => {
    if (!selectedEkskul) return;
    try {
      await api.removeExtracurricularMember(memberId);
      toastSuccess('Anggota Dihapus', 'Siswa dikeluarkan dari ekstrakurikuler.');
      const updated = await api.getExtracurricularMembers(selectedEkskul.id);
      setMembers(updated);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus Anggota', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ekstrakurikuler Sekolah"
        subtitle="Master kegiatan ekstrakurikuler, guru pembina, dan rekap keanggotaan beserta predikat untuk sumber data Rapor"
        breadcrumb={['Data Umum', 'Ekstrakurikuler']}
        action={
          canEdit ? (
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Ekstrakurikuler</span>
            </button>
          ) : undefined
        }
      />

      {loading ? (
        <LoadingSkeleton count={5} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3.5 px-4">Kode</th>
                  <th className="py-3.5 px-4">Nama Ekstrakurikuler</th>
                  <th className="py-3.5 px-4">Pembina</th>
                  <th className="py-3.5 px-4">Jadwal Latihan</th>
                  <th className="py-3.5 px-4 text-center">Anggota</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      <Award className="w-9 h-9 mx-auto mb-2 opacity-40" />
                      Belum ada ekstrakurikuler terdaftar. Klik &ldquo;Tambah Ekstrakurikuler&rdquo; untuk memulai.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-700">{item.code}</td>
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-slate-900">{item.name}</p>
                        {item.description && <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{item.description}</p>}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700">{item.coach_name || <span className="text-slate-400">Belum ditetapkan</span>}</td>
                      <td className="py-3.5 px-4 text-slate-600 text-xs">{item.schedule_info || '-'}</td>
                      <td className="py-3.5 px-4 text-center tabular-nums font-semibold text-slate-800">{item.member_count ?? 0}</td>
                      <td className="py-3.5 px-4">
                        <Badge variant={item.is_active === 1 ? 'success' : 'neutral'}>
                          {item.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => openMembers(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Anggota</span>
                          </button>
                          {canEdit && (
                            <>
                              <button
                                onClick={() => openEdit(item)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                title="Edit"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setDeleteTarget(item)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Hapus"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Tambah/Edit */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Ekstrakurikuler' : 'Tambah Ekstrakurikuler Baru'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Kode *</label>
              <input
                type="text"
                required
                placeholder="PRAMUKA / FUTSAL"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Nama Kegiatan *</label>
              <input
                type="text"
                required
                placeholder="Pramuka Wajib"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Guru Pembina</label>
            <select
              value={form.coach_teacher_id}
              onChange={(e) => setForm({ ...form, coach_teacher_id: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            >
              <option value="">-- Belum Ditentukan --</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name} {t.nip ? `(${t.nip})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Jadwal Latihan</label>
            <input
              type="text"
              placeholder="Contoh: Jumat, 14:30 - 16:30 WIB"
              value={form.schedule_info}
              onChange={(e) => setForm({ ...form, schedule_info: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Deskripsi</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            />
            <span>Aktif pada Tahun Pelajaran berjalan</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Anggota */}
      <Modal
        isOpen={Boolean(selectedEkskul)}
        onClose={() => setSelectedEkskul(null)}
        title={`Anggota & Predikat — ${selectedEkskul?.name || ''}`}
        maxWidth="2xl"
      >
        <div className="space-y-4">
          {canEdit && (
            <form onSubmit={handleAddMember} className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-5">
                <label className="block text-xs font-bold text-slate-700 mb-1">Pilih Siswa</label>
                <select
                  required
                  value={memberForm.student_id}
                  onChange={(e) => setMemberForm({ ...memberForm, student_id: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="">-- Pilih Siswa --</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name} ({st.nis} • {st.class_name})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Predikat</label>
                <select
                  value={memberForm.predicate}
                  onChange={(e) => setMemberForm({ ...memberForm, predicate: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  <option value="A">A (Sangat Baik)</option>
                  <option value="B">B (Baik)</option>
                  <option value="C">C (Cukup)</option>
                  <option value="D">D (Kurang)</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-bold text-slate-700 mb-1">Catatan</label>
                <input
                  type="text"
                  placeholder="Aktif & disiplin"
                  value={memberForm.notes}
                  onChange={(e) => setMemberForm({ ...memberForm, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Simpan</span>
                </button>
              </div>
            </form>
          )}

          {loadingMembers ? (
            <LoadingSkeleton count={3} />
          ) : (
            <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase">
                  <tr>
                    <th className="py-2.5 px-3">NIS</th>
                    <th className="py-2.5 px-3">Nama Siswa</th>
                    <th className="py-2.5 px-3">Kelas</th>
                    <th className="py-2.5 px-3 text-center">Predikat</th>
                    <th className="py-2.5 px-3">Catatan</th>
                    {canEdit && <th className="py-2.5 px-3 text-right">Hapus</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.length === 0 ? (
                    <tr>
                      <td colSpan={canEdit ? 6 : 5} className="py-6 text-center text-slate-400">
                        Belum ada siswa terdaftar pada ekstrakurikuler ini.
                      </td>
                    </tr>
                  ) : (
                    members.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2.5 px-3 font-mono">{m.nis}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{m.full_name}</td>
                        <td className="py-2.5 px-3">{m.class_name}</td>
                        <td className="py-2.5 px-3 text-center">
                          <Badge variant={m.predicate === 'A' ? 'success' : m.predicate === 'B' ? 'info' : 'warning'}>
                            {m.predicate}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{m.notes || '-'}</td>
                        {canEdit && (
                          <td className="py-2.5 px-3 text-right">
                            <button
                              onClick={() => handleRemoveMember(m.id)}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Ekstrakurikuler"
      >
        <p className="text-sm text-slate-600">
          Hapus ekstrakurikuler <strong>{deleteTarget?.name}</strong> beserta seluruh catatan keanggotaannya?
        </p>
        <div className="flex justify-end gap-2 mt-5">
          <button
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
          >
            Batal
          </button>
          <button
            onClick={handleDelete}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Hapus
          </button>
        </div>
      </Modal>
    </div>
  );
};
