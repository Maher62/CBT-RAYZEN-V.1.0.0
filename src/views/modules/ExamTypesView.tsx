import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { ExamPackageItem, ExamScheduleItem } from '../../types';
import { Layers, Plus, Edit2, Trash2 } from 'lucide-react';

export const ExamTypesView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const canEdit = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [loading, setLoading] = useState(true);
  const [packages, setPackages] = useState<ExamPackageItem[]>([]);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExamPackageItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExamPackageItem | null>(null);

  const [form, setForm] = useState({
    code: '',
    title: '',
    description: ''
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [pkgs, scheds] = await Promise.all([
        api.getExamPackages(),
        api.getExamSchedules().catch(() => [])
      ]);
      setPackages(pkgs);
      setSchedules(scheds);
    } catch (err: unknown) {
      toastError('Gagal Memuat Jenis Ujian', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ code: '', title: '', description: '' });
    setModalOpen(true);
  };

  const openEdit = (pkg: ExamPackageItem) => {
    setEditing(pkg);
    setForm({
      code: pkg.code,
      title: pkg.title,
      description: pkg.description || ''
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.updateExamPackage(editing.id, form);
        toastSuccess('Jenis Ujian Diperbarui', `${form.title} berhasil disimpan.`);
      } else {
        await api.createExamPackage(form);
        toastSuccess('Jenis Ujian Ditambahkan', `${form.title} berhasil dibuat.`);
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
      await api.deleteExamPackage(deleteTarget.id);
      toastSuccess('Jenis Ujian Dihapus', `${deleteTarget.title} berhasil dihapus.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  const scheduleCountByPkg = (pkgId: number) =>
    schedules.filter((s) => s.exam_package_id === pkgId).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Jenis & Paket Ujian"
        subtitle="Master klasifikasi evaluasi (TKA, PAS, PTS, Try Out, US) yang terhubung langsung dengan tabel Paket & Jadwal Ujian"
        breadcrumb={['Data Ujian', 'Jenis Ujian']}
        action={
          canEdit ? (
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Jenis Ujian</span>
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
                  <th className="py-3.5 px-4">Kode</th>
                  <th className="py-3.5 px-4">Nama Jenis / Paket Ujian</th>
                  <th className="py-3.5 px-4">Keterangan</th>
                  <th className="py-3.5 px-4 text-center">Jadwal Terkait</th>
                  {canEdit && <th className="py-3.5 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {packages.length === 0 ? (
                  <tr>
                    <td colSpan={canEdit ? 5 : 4} className="py-10 text-center text-slate-400">
                      <Layers className="w-8 h-8 mx-auto mb-2 opacity-40" />
                      Belum ada jenis/paket ujian terdaftar.
                    </td>
                  </tr>
                ) : (
                  packages.map((pkg) => (
                    <tr key={pkg.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-blue-700">{pkg.code}</td>
                      <td className="py-3.5 px-4 font-bold text-slate-900">{pkg.title}</td>
                      <td className="py-3.5 px-4 text-slate-600 text-xs">{pkg.description || '-'}</td>
                      <td className="py-3.5 px-4 text-center">
                        <Badge variant={scheduleCountByPkg(pkg.id) > 0 ? 'info' : 'neutral'}>
                          {scheduleCountByPkg(pkg.id)} jadwal
                        </Badge>
                      </td>
                      {canEdit && (
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => openEdit(pkg)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                              title="Edit"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => setDeleteTarget(pkg)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Hapus"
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

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Jenis Ujian' : 'Tambah Jenis Ujian'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Kode Jenis Ujian *</label>
            <input
              type="text"
              required
              placeholder="Contoh: TKA-2026 / PAS / PTS"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Nama Jenis Ujian *</label>
            <input
              type="text"
              required
              placeholder="Tes Kemampuan Akademik SMK"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Keterangan</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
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

      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Hapus Jenis Ujian"
      >
        <p className="text-sm text-slate-600">
          Apakah Anda yakin ingin menghapus jenis ujian <strong>{deleteTarget?.title}</strong>?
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
