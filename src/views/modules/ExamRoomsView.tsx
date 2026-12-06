import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { ExamRoomItem, SupervisorItem } from '../../types';
import { DoorOpen, Plus, Edit2, Trash2 } from 'lucide-react';

export const ExamRoomsView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const canEdit = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [loading, setLoading] = useState(true);
  const [rooms, setRooms] = useState<ExamRoomItem[]>([]);
  const [supervisors, setSupervisors] = useState<SupervisorItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExamRoomItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExamRoomItem | null>(null);

  const [form, setForm] = useState({
    code: '',
    name: '',
    location: '',
    capacity: 36,
    supervisor_id: '',
    is_active: true
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [roomList, supList] = await Promise.all([
        api.getExamRooms(),
        canEdit ? api.getSupervisors().catch(() => []) : Promise.resolve([])
      ]);
      setRooms(roomList);
      setSupervisors(supList);
    } catch (err: unknown) {
      toastError('Gagal Memuat Ruang Ujian', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({
      code: `LAB-0${rooms.length + 1}`,
      name: `Ruang Lab Komputer 0${rooms.length + 1}`,
      location: 'Gedung Utama Lt. 1',
      capacity: 36,
      supervisor_id: '',
      is_active: true
    });
    setModalOpen(true);
  };

  const openEdit = (room: ExamRoomItem) => {
    setEditing(room);
    setForm({
      code: room.code,
      name: room.name,
      location: room.location || '',
      capacity: room.capacity,
      supervisor_id: room.supervisor_id ? String(room.supervisor_id) : '',
      is_active: room.is_active === 1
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
        location: form.location,
        capacity: Number(form.capacity),
        supervisor_id: form.supervisor_id ? Number(form.supervisor_id) : null,
        is_active: form.is_active
      };
      if (editing) {
        await api.updateExamRoom(editing.id, payload);
        toastSuccess('Ruang Diperbarui', `${form.name} berhasil disimpan.`);
      } else {
        await api.createExamRoom(payload);
        toastSuccess('Ruang Ditambahkan', `${form.name} berhasil dibuat.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Ruang', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteExamRoom(deleteTarget.id);
      toastSuccess('Ruang Dihapus', `${deleteTarget.name} berhasil dihapus.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus Ruang', err instanceof Error ? err.message : String(err));
    }
  };

  const totalCapacity = rooms.filter((r) => r.is_active === 1).reduce((sum, r) => sum + r.capacity, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Master Ruang Ujian / Lab CBT"
        subtitle="Pengelolaan ruangan, kapasitas kursi per sesi, lokasi gedung, dan pengawas penanggung jawab"
        breadcrumb={['Data Ujian', 'Ruang']}
        action={
          canEdit ? (
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Ruang Ujian</span>
            </button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Ruang Aktif</p>
          <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">
            {rooms.filter((r) => r.is_active === 1).length}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Kapasitas / Sesi</p>
          <p className="text-xl font-black text-blue-700 mt-1 tabular-nums">{totalCapacity} kursi</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Peserta Terplot</p>
          <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">
            {rooms.reduce((sum, r) => sum + (r.assigned_count ?? 0), 0)}
          </p>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton count={4} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3.5 px-4">Kode</th>
                  <th className="py-3.5 px-4">Nama Ruang</th>
                  <th className="py-3.5 px-4">Lokasi</th>
                  <th className="py-3.5 px-4 text-center">Kapasitas/Sesi</th>
                  <th className="py-3.5 px-4">Pengawas Utama</th>
                  <th className="py-3.5 px-4 text-center">Terplot</th>
                  <th className="py-3.5 px-4">Status</th>
                  {canEdit && <th className="py-3.5 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {rooms.length === 0 ? (
                  <tr>
                    <td colSpan={canEdit ? 8 : 7} className="py-12 text-center text-slate-400">
                      <DoorOpen className="w-9 h-9 mx-auto mb-2 opacity-40" />
                      Belum ada ruang ujian terdaftar. Tambahkan Ruang Lab/Kelas untuk pembagian peserta.
                    </td>
                  </tr>
                ) : (
                  rooms.map((room) => (
                    <tr key={room.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-blue-700">{room.code}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">{room.name}</td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">{room.location || '-'}</td>
                      <td className="py-3.5 px-4 text-center tabular-nums font-bold text-slate-800">{room.capacity}</td>
                      <td className="py-3.5 px-4 text-slate-700 text-xs">
                        {room.supervisor_name || <span className="text-slate-400">Belum ditetapkan</span>}
                      </td>
                      <td className="py-3.5 px-4 text-center tabular-nums font-semibold text-slate-700">
                        {room.assigned_count ?? 0}
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge variant={room.is_active === 1 ? 'success' : 'neutral'}>
                          {room.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                      {canEdit && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => openEdit(room)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setDeleteTarget(room)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Ruang Ujian' : 'Tambah Ruang Ujian'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Kode Ruang *</label>
              <input
                type="text"
                required
                placeholder="LAB-01"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Kapasitas Kursi / Sesi *</label>
              <input
                type="number"
                required
                min={1}
                max={500}
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Nama Ruang *</label>
            <input
              type="text"
              required
              placeholder="Ruang Lab Komputer 01"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Lokasi / Gedung</label>
            <input
              type="text"
              placeholder="Gedung Lab TKJ Lantai 2"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Pengawas Penanggung Jawab</label>
            <select
              value={form.supervisor_id}
              onChange={(e) => setForm({ ...form, supervisor_id: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">-- Belum Ditentukan --</option>
              {supervisors.map((sup) => (
                <option key={sup.id} value={sup.id}>
                  {sup.full_name} {sup.nip ? `(${sup.nip})` : ''}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            />
            <span>Ruang aktif dan siap digunakan</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer">
              Batal
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Hapus Ruang Ujian">
        <p className="text-sm text-slate-600">
          Hapus ruang <strong>{deleteTarget?.name}</strong>? Ruang tidak dapat dihapus bila masih berisi peserta terdaftar.
        </p>
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={() => setDeleteTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer">
            Batal
          </button>
          <button onClick={handleDelete} className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer">
            Hapus
          </button>
        </div>
      </Modal>
    </div>
  );
};
