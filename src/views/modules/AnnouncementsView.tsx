import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { ExamAnnouncementItem } from '../../types';
import { Megaphone, Plus, Edit2, Trash2 } from 'lucide-react';

const ROLE_LABELS: Record<string, string> = {
  ALL: 'Semua Pengguna',
  peserta: 'Peserta Didik (Siswa)',
  guru: 'Guru Pengampu',
  pengawas: 'Pengawas Ruang',
  operator: 'Operator'
};

export const AnnouncementsView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<ExamAnnouncementItem[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExamAnnouncementItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExamAnnouncementItem | null>(null);

  const [form, setForm] = useState({
    title: '',
    content: '',
    target_role: 'ALL',
    priority: 'NORMAL',
    is_active: true,
    expires_at: ''
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const data = await api.getAnnouncements();
      setItems(data);
    } catch (err: unknown) {
      toastError('Gagal Memuat Pengumuman', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ title: '', content: '', target_role: 'ALL', priority: 'NORMAL', is_active: true, expires_at: '' });
    setModalOpen(true);
  };

  const openEdit = (item: ExamAnnouncementItem) => {
    setEditing(item);
    setForm({
      title: item.title,
      content: item.content,
      target_role: item.target_role,
      priority: item.priority,
      is_active: item.is_active === 1,
      expires_at: item.expires_at ? item.expires_at.replace(' ', 'T').slice(0, 16) : ''
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        expires_at: form.expires_at ? form.expires_at.replace('T', ' ') : null
      };
      if (editing) {
        await api.updateAnnouncement(editing.id, payload);
        toastSuccess('Pengumuman Diperbarui', `"${form.title}" berhasil disimpan.`);
      } else {
        await api.createAnnouncement(payload);
        toastSuccess('Pengumuman Diterbitkan', `"${form.title}" kini tampil pada dashboard target.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Pengumuman', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteAnnouncement(deleteTarget.id);
      toastSuccess('Pengumuman Dihapus', `"${deleteTarget.title}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pengumuman & Informasi Ujian"
        subtitle="Publikasi instruksi tata tertib, perubahan jadwal, atau pengumuman penting bagi peserta, guru, dan pengawas"
        breadcrumb={['Data Ujian', 'Pengumuman']}
        action={
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Pengumuman</span>
          </button>
        }
      />

      {loading ? (
        <LoadingSkeleton count={4} />
      ) : items.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
          <Megaphone className="w-9 h-9 mx-auto mb-2 opacity-40" />
          Belum ada pengumuman ujian. Buat pengumuman baru agar tampil di dashboard peserta &amp; pengawas.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={item.priority === 'URGENT' ? 'danger' : item.priority === 'IMPORTANT' ? 'warning' : 'info'}>
                    {item.priority}
                  </Badge>
                  <Badge variant={item.is_active === 1 ? 'success' : 'neutral'}>
                    {item.is_active === 1 ? 'Tayang' : 'Nonaktif'}
                  </Badge>
                  <span className="text-xs font-semibold text-slate-500">
                    Target: {ROLE_LABELS[item.target_role] || item.target_role}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900">{item.title}</h3>
                <p className="text-sm text-slate-600 whitespace-pre-line">{item.content}</p>
                <p className="text-[11px] text-slate-400 pt-1">
                  Diterbitkan: {item.published_at} {item.creator_name ? `oleh ${item.creator_name}` : ''}
                  {item.expires_at ? ` • Berakhir: ${item.expires_at}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => openEdit(item)}
                  className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                  title="Edit"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setDeleteTarget(item)}
                  className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Hapus"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Pengumuman' : 'Buat Pengumuman Baru'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Judul Pengumuman *</label>
            <input
              type="text"
              required
              placeholder="Tata Tertib Pelaksanaan TKA Sesi 1"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Target Penerima</label>
              <select
                value={form.target_role}
                onChange={(e) => setForm({ ...form, target_role: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="ALL">Semua Pengguna</option>
                <option value="peserta">Peserta Didik (Siswa)</option>
                <option value="guru">Guru Pengampu</option>
                <option value="pengawas">Pengawas Ruang</option>
                <option value="operator">Operator</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Prioritas</label>
              <select
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="NORMAL">NORMAL</option>
                <option value="IMPORTANT">IMPORTANT (Penting)</option>
                <option value="URGENT">URGENT (Mendesak)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Isi Pengumuman *</label>
            <textarea
              required
              rows={4}
              placeholder="Peserta wajib hadir 15 menit sebelum sesi dimulai dan membawa kartu ujian..."
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Batas Tayang (Opsional)</label>
            <input
              type="datetime-local"
              value={form.expires_at}
              onChange={(e) => setForm({ ...form, expires_at: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_active}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            />
            <span>Aktifkan dan tampilkan sekarang</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
              Batal
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
              {saving ? 'Menyimpan...' : 'Simpan Pengumuman'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Hapus Pengumuman">
        <p className="text-sm text-slate-600">
          Hapus pengumuman <strong>{deleteTarget?.title}</strong>?
        </p>
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={() => setDeleteTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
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
