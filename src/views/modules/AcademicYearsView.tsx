import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { AcademicYearDetailedItem } from '../../types';
import { CalendarDays, Plus, Edit2, Trash2, CheckCircle2, Star } from 'lucide-react';

export const AcademicYearsView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const canEdit = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<AcademicYearDetailedItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AcademicYearDetailedItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AcademicYearDetailedItem | null>(null);

  const [form, setForm] = useState({
    code: '',
    name: '',
    semester: 'Ganjil',
    is_active: false
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const data = await api.getAcademicYearsDetailed();
      setItems(data);
    } catch (err: unknown) {
      toastError('Gagal Memuat Tahun Pelajaran', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ code: '', name: '', semester: 'Ganjil', is_active: false });
    setModalOpen(true);
  };

  const openEdit = (row: AcademicYearDetailedItem) => {
    setEditing(row);
    setForm({
      code: row.code,
      name: row.name,
      semester: row.semester,
      is_active: Boolean(row.is_active)
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.updateAcademicYear(editing.id, {
          code: form.code,
          name: form.name,
          semester: form.semester
        });
        toastSuccess('Tahun Pelajaran Diperbarui', `${form.name} (${form.semester}) berhasil disimpan.`);
      } else {
        await api.createAcademicYear(form);
        toastSuccess('Tahun Pelajaran Ditambahkan', `${form.name} (${form.semester}) berhasil dibuat.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (row: AcademicYearDetailedItem) => {
    try {
      await api.activateAcademicYear(row.id);
      toastSuccess('Tahun Pelajaran Aktif', `${row.name} Semester ${row.semester} ditetapkan sebagai tahun aktif.`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Mengaktifkan', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteAcademicYear(deleteTarget.id);
      toastSuccess('Tahun Pelajaran Dihapus', `${deleteTarget.name} (${deleteTarget.semester}) telah dihapus.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  const activeItem = items.find((i) => i.is_active === 1);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tahun Pelajaran & Semester"
        subtitle="Pengelolaan periode akademik aktif yang terhubung ke bank soal, jadwal ujian, penempatan ruang, dan setting rapor"
        breadcrumb={['Data Umum', 'Tahun Pelajaran']}
        action={
          canEdit ? (
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Tahun Pelajaran</span>
            </button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tahun Aktif Saat Ini</p>
          <p className="text-xl font-black text-blue-700 mt-1 tabular-nums">
            {activeItem
              ? activeItem.name.toLowerCase().includes(activeItem.semester.toLowerCase())
                ? activeItem.name
                : `${activeItem.name} • ${activeItem.semester}`
              : '-'}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Periode Tercatat</p>
          <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">{items.length}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Jadwal pada Tahun Aktif</p>
          <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">{activeItem?.schedule_count ?? 0}</p>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton count={5} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase tracking-wider">
                  <th className="py-3.5 px-4">Kode</th>
                  <th className="py-3.5 px-4">Tahun Pelajaran</th>
                  <th className="py-3.5 px-4">Semester</th>
                  <th className="py-3.5 px-4 text-center">Bank Soal</th>
                  <th className="py-3.5 px-4 text-center">Jadwal Ujian</th>
                  <th className="py-3.5 px-4">Status</th>
                  {canEdit && <th className="py-3.5 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={canEdit ? 7 : 6} className="py-10 text-center text-slate-400">
                      <CalendarDays className="w-8 h-8 mx-auto mb-2 opacity-50" />
                      Belum ada data Tahun Pelajaran.
                    </td>
                  </tr>
                ) : (
                  items.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-slate-700">{row.code}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">{row.name}</td>
                      <td className="py-3.5 px-4 text-slate-700">{row.semester}</td>
                      <td className="py-3.5 px-4 text-center tabular-nums text-slate-700">{row.bank_count ?? 0}</td>
                      <td className="py-3.5 px-4 text-center tabular-nums text-slate-700">{row.schedule_count ?? 0}</td>
                      <td className="py-3.5 px-4">
                        {row.is_active === 1 ? (
                          <Badge variant="success">Aktif</Badge>
                        ) : (
                          <Badge variant="neutral">Arsip</Badge>
                        )}
                      </td>
                      {canEdit && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {row.is_active !== 1 && (
                              <button
                                onClick={() => handleActivate(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold cursor-pointer"
                                title="Aktifkan Tahun Pelajaran ini"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Aktifkan</span>
                              </button>
                            )}
                            <button
                              onClick={() => openEdit(row)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                              title="Edit"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            {row.is_active !== 1 && (
                              <button
                                onClick={() => setDeleteTarget(row)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Hapus"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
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

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Tahun Pelajaran' : 'Tambah Tahun Pelajaran Baru'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Kode Periode *</label>
            <input
              type="text"
              required
              placeholder="Contoh: 2026-2"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Nama Tahun Pelajaran *</label>
            <input
              type="text"
              required
              placeholder="Contoh: 2026/2027"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Semester *</label>
            <select
              value={form.semester}
              onChange={(e) => setForm({ ...form, semester: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            >
              <option value="Ganjil">Ganjil</option>
              <option value="Genap">Genap</option>
            </select>
          </div>
          {!editing && (
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                className="rounded border-slate-300"
              />
              <span className="inline-flex items-center gap-1">
                <Star className="w-3.5 h-3.5 text-amber-500" />
                Tetapkan langsung sebagai Tahun Pelajaran Aktif
              </span>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer"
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

      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Konfirmasi Hapus Tahun Pelajaran"
      >
        <p className="text-sm text-slate-600">
          Apakah Anda yakin ingin menghapus periode <strong>{deleteTarget?.name} ({deleteTarget?.semester})</strong>?
          Operasi ditolak otomatis jika masih memiliki jadwal ujian atau bank soal terkait.
        </p>
        <div className="flex justify-end gap-2 mt-5">
          <button
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 cursor-pointer"
          >
            Batal
          </button>
          <button
            onClick={handleDelete}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
          >
            Hapus Permanen
          </button>
        </div>
      </Modal>
    </div>
  );
};
