import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { ExamTimeSessionItem } from '../../types';
import { Clock, Plus, Edit2, Trash2 } from 'lucide-react';

export const ExamSessionsMasterView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const canEdit = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ExamTimeSessionItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExamTimeSessionItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExamTimeSessionItem | null>(null);

  const [form, setForm] = useState({
    code: '',
    name: '',
    start_time: '07:30',
    end_time: '09:30',
    is_active: true
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const data = await api.getExamTimeSessions();
      setItems(data);
    } catch (err: unknown) {
      toastError('Gagal Memuat Sesi', err instanceof Error ? err.message : String(err));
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
      code: `SESI-${items.length + 1}`,
      name: `Sesi ${items.length + 1}`,
      start_time: items.length === 0 ? '07:30' : '10:00',
      end_time: items.length === 0 ? '09:30' : '12:00',
      is_active: true
    });
    setModalOpen(true);
  };

  const openEdit = (item: ExamTimeSessionItem) => {
    setEditing(item);
    setForm({
      code: item.code,
      name: item.name,
      start_time: item.start_time,
      end_time: item.end_time,
      is_active: item.is_active === 1
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.updateExamTimeSession(editing.id, form);
        toastSuccess('Sesi Diperbarui', `${form.name} berhasil disimpan.`);
      } else {
        await api.createExamTimeSession(form);
        toastSuccess('Sesi Ditambahkan', `${form.name} berhasil dibuat.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Sesi', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteExamTimeSession(deleteTarget.id);
      toastSuccess('Sesi Dihapus', `${deleteTarget.name} berhasil dihapus.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus Sesi', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Master Sesi Ujian"
        subtitle="Pengaturan pembagian gelombang/sesi waktu pelaksanaan ujian untuk distribusi peserta dan kartu ujian"
        breadcrumb={['Data Ujian', 'Sesi']}
        action={
          canEdit ? (
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Sesi</span>
            </button>
          ) : undefined
        }
      />

      {loading ? (
        <LoadingSkeleton count={4} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3.5 px-4">Kode Sesi</th>
                  <th className="py-3.5 px-4">Nama Sesi</th>
                  <th className="py-3.5 px-4">Rentang Waktu</th>
                  <th className="py-3.5 px-4 text-center">Peserta Terplot</th>
                  <th className="py-3.5 px-4">Status</th>
                  {canEdit && <th className="py-3.5 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={canEdit ? 6 : 5} className="py-12 text-center text-slate-400">
                      <Clock className="w-9 h-9 mx-auto mb-2 opacity-40" />
                      Belum ada master sesi ujian. Tambahkan Sesi 1, Sesi 2, dst. untuk mulai mengatur pembagian peserta.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-blue-700">{item.code}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">{item.name}</td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {item.start_time} – {item.end_time} WIB
                      </td>
                      <td className="py-3.5 px-4 text-center tabular-nums font-semibold text-slate-800">
                        {item.assigned_count ?? 0}
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge variant={item.is_active === 1 ? 'success' : 'neutral'}>
                          {item.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                      {canEdit && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => openEdit(item)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setDeleteTarget(item)}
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

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Sesi Ujian' : 'Tambah Sesi Ujian'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Kode Sesi *</label>
              <input
                type="text"
                required
                placeholder="SESI-1"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Nama Sesi *</label>
              <input
                type="text"
                required
                placeholder="Sesi 1 (Pagi)"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Jam Mulai *</label>
              <input
                type="time"
                required
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Jam Selesai *</label>
              <input
                type="time"
                required
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            />
            <span>Sesi aktif untuk penempatan peserta</span>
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

      <Modal isOpen={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Hapus Sesi Ujian">
        <p className="text-sm text-slate-600">
          Hapus sesi <strong>{deleteTarget?.name}</strong>? Sesi tidak dapat dihapus bila masih memiliki peserta terdaftar.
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
