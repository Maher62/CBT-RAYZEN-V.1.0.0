import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import { ClassItem, SubjectItem, LearningMaterialItem } from '../../types';
import {
  BookOpen,
  Plus,
  Edit2,
  Trash2,
  Eye,
  Paperclip,
  Download,
  ExternalLink,
  Search,
  Video
} from 'lucide-react';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas lampiran.'));
    reader.readAsDataURL(file);
  });
}

export const TeacherMaterialsView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [materials, setMaterials] = useState<LearningMaterialItem[]>([]);
  const [categories, setCategories] = useState<string[]>([
    'Modul Ajar',
    'Ringkasan Materi',
    'LKPD',
    'Video Pembelajaran',
    'Referensi Tambahan'
  ]);

  const [filterClassId, setFilterClassId] = useState('');
  const [filterSubjectId, setFilterSubjectId] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LearningMaterialItem | null>(null);
  const [previewItem, setPreviewItem] = useState<LearningMaterialItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);

  const [form, setForm] = useState({
    class_id: '',
    subject_id: '',
    topic: '',
    category: 'Modul Ajar',
    title: '',
    content_html: '',
    video_url: '',
    external_url: '',
    status: 'PUBLISHED' as 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED',
    publish_at: ''
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const [clsRes, subRes, elSet, matRes] = await Promise.all([
        api.getClasses().catch(() => []),
        api.getSubjects().catch(() => []),
        api.getElearningSettings().catch(() => null),
        api.getLearningMaterials({
          classId: filterClassId ? Number(filterClassId) : undefined,
          subjectId: filterSubjectId ? Number(filterSubjectId) : undefined,
          status: filterStatus !== 'ALL' ? filterStatus : undefined,
          search: search.trim() || undefined
        })
      ]);
      setClasses(clsRes);
      setSubjects(subRes);
      if (elSet?.material_categories?.length) setCategories(elSet.material_categories);
      setMaterials(matRes);
    } catch (err: unknown) {
      toastError('Gagal Memuat Materi', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filterClassId, filterSubjectId, filterStatus]);

  const handleOpenCreate = () => {
    setEditing(null);
    setAttachedFile(null);
    setForm({
      class_id: classes[0]?.id ? String(classes[0].id) : '',
      subject_id: subjects[0]?.id ? String(subjects[0].id) : '',
      topic: '',
      category: categories[0] || 'Modul Ajar',
      title: '',
      content_html: '',
      video_url: '',
      external_url: '',
      status: 'PUBLISHED',
      publish_at: ''
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (item: LearningMaterialItem) => {
    setEditing(item);
    setAttachedFile(null);
    setForm({
      class_id: String(item.class_id),
      subject_id: String(item.subject_id),
      topic: item.topic || '',
      category: item.category || 'Modul Ajar',
      title: item.title,
      content_html: item.content_html || '',
      video_url: item.video_url || '',
      external_url: item.external_url || '',
      status: item.status,
      publish_at: item.publish_at ? item.publish_at.slice(0, 16) : ''
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      let attachment: { filename: string; base64Data: string } | null = null;
      if (attachedFile) {
        const base64Data = await readFileAsBase64(attachedFile);
        attachment = { filename: attachedFile.name, base64Data };
      }

      const payload = {
        class_id: Number(form.class_id),
        subject_id: Number(form.subject_id),
        topic: form.topic.trim() || 'Umum',
        category: form.category,
        title: form.title.trim(),
        content_html: form.content_html,
        video_url: form.video_url.trim() || null,
        external_url: form.external_url.trim() || null,
        status: form.status,
        publish_at: form.status === 'SCHEDULED' ? form.publish_at : null,
        attachment
      };

      if (editing) {
        await api.updateLearningMaterial(editing.id, payload);
        toastSuccess('Materi Diperbarui', `Materi "${payload.title}" berhasil diperbarui.`);
      } else {
        await api.createLearningMaterial(payload);
        toastSuccess('Materi Ditambahkan', `Materi "${payload.title}" berhasil disimpan.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Materi', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: LearningMaterialItem) => {
    try {
      await api.deleteLearningMaterial(item.id);
      toastSuccess('Materi Dihapus', `Materi "${item.title}" telah dihapus.`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadAttachment = async (attId: number, filename: string) => {
    try {
      await api.downloadPrivateElearningFile(attId, filename);
    } catch (err: unknown) {
      toastError('Gagal Mengunduh Lampiran', err instanceof Error ? err.message : String(err));
    }
  };

  const statusBadge = (st: string) => {
    switch (st) {
      case 'PUBLISHED':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'SCHEDULED':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'ARCHIVED':
        return 'bg-slate-100 text-slate-600 border-slate-200';
      default:
        return 'bg-amber-50 text-amber-700 border-amber-200';
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Materi Pembelajaran"
        subtitle="Kelola modul ajar, ringkasan, tautan video, dan berkas lampiran terproteksi untuk siswa"
        breadcrumb={['Menu E-Learning', 'Materi']}
        action={
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Materi Baru</span>
          </button>
        }
      />

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadData()}
            placeholder="Cari judul atau topik materi..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
          />
        </div>
        <select
          value={filterClassId}
          onChange={(e) => setFilterClassId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          <option value="">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={filterSubjectId}
          onChange={(e) => setFilterSubjectId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          <option value="">Semua Mapel</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          <option value="ALL">Semua Status</option>
          <option value="PUBLISHED">Terbit</option>
          <option value="DRAFT">Draft</option>
          <option value="SCHEDULED">Terjadwal</option>
          <option value="ARCHIVED">Arsip</option>
        </select>
        <button
          type="button"
          onClick={loadData}
          className="px-3.5 py-2 rounded-xl bg-slate-900 text-white font-bold cursor-pointer"
        >
          Cari
        </button>
      </div>

      {loading ? (
        <LoadingSkeleton count={4} height="h-24" />
      ) : materials.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500 space-y-2">
          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="font-bold text-slate-700">Belum ada materi pembelajaran</p>
          <p>Klik &quot;Tambah Materi Baru&quot; untuk mulai membagikan modul ajar ke siswa.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {materials.map((m) => (
            <div
              key={m.id}
              className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-4 text-xs"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 font-bold text-[10px]">
                    {m.category}
                  </span>
                  <span className={`px-2 py-0.5 rounded border font-bold text-[10px] ${statusBadge(m.status)}`}>
                    {m.status}
                  </span>
                </div>
                <h4 className="text-sm font-black text-slate-900">{m.title}</h4>
                <p className="text-slate-600 font-medium">
                  {m.subject_name} &bull; {m.class_name} &bull; Topik: {m.topic}
                </p>
                <p className="text-[11px] text-slate-500">
                  Guru: {m.teacher_name} &bull; Dibaca oleh <strong>{m.read_count ?? 0}</strong> siswa
                </p>

                {m.attachments?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {m.attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => handleDownloadAttachment(att.id, att.original_filename)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
                      >
                        <Paperclip className="w-3 h-3" />
                        <span className="truncate max-w-[160px]">{att.original_filename}</span>
                        <Download className="w-3 h-3 text-blue-600" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[10px] text-slate-400">
                  {new Date(m.created_at).toLocaleDateString('id-ID')}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewItem(m)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Pratinjau</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(m)}
                    className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 cursor-pointer"
                    title="Edit Materi"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(m)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                    title="Hapus Materi"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Create / Edit */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Materi Pembelajaran' : 'Tambah Materi Pembelajaran'}
        maxWidth="lg"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kelas *</label>
              <select
                required
                value={form.class_id}
                onChange={(e) => setForm({ ...form, class_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">Pilih Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Mata Pelajaran *</label>
              <select
                required
                value={form.subject_id}
                onChange={(e) => setForm({ ...form, subject_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">Pilih Mata Pelajaran</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Judul Materi *</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Contoh: Bab 1 — Dasar Jaringan Komputer"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Topik / Bab</label>
              <input
                type="text"
                value={form.topic}
                onChange={(e) => setForm({ ...form, topic: e.target.value })}
                placeholder="Contoh: Pertemuan 1"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kategori</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status Publikasi</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
              >
                <option value="PUBLISHED">Terbitkan Sekarang</option>
                <option value="DRAFT">Simpan Draft</option>
                <option value="SCHEDULED">Terjadwal</option>
                <option value="ARCHIVED">Arsipkan</option>
              </select>
            </div>
            {form.status === 'SCHEDULED' && (
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Jadwal Terbit *</label>
                <input
                  type="datetime-local"
                  required
                  value={form.publish_at}
                  onChange={(e) => setForm({ ...form, publish_at: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Isi Materi / Ringkasan</label>
            <textarea
              rows={5}
              value={form.content_html}
              onChange={(e) => setForm({ ...form, content_html: e.target.value })}
              placeholder="Tuliskan penjelasan materi, poin-poin penting, atau instruksi belajar..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tautan Video (Opsional)</label>
              <input
                type="url"
                value={form.video_url}
                onChange={(e) => setForm({ ...form, video_url: e.target.value })}
                placeholder="https://youtube.com/..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tautan Referensi Eksternal (Opsional)</label>
              <input
                type="url"
                value={form.external_url}
                onChange={(e) => setForm({ ...form, external_url: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Unggah Lampiran Berkas (Opsional — Tersimpan Privat)</label>
            <input
              type="file"
              onChange={(e) => setAttachedFile(e.target.files?.[0] || null)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            />
            {attachedFile && (
              <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                Siap diunggah: {attachedFile.name} ({(attachedFile.size / 1024).toFixed(1)} KB)
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Materi'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Preview Modal */}
      <Modal
        isOpen={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        title={previewItem?.title || 'Pratinjau Materi'}
        maxWidth="lg"
      >
        {previewItem && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
              <span className="px-2 py-0.5 rounded bg-slate-100 font-bold">{previewItem.subject_name}</span>
              <span className="px-2 py-0.5 rounded bg-slate-100 font-bold">{previewItem.class_name}</span>
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold">{previewItem.category}</span>
            </div>
            <div
              className="prose prose-sm max-w-none bg-slate-50 border border-slate-200 rounded-xl p-4 whitespace-pre-wrap"
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(previewItem.content_html || 'Tidak ada isi teks.') }}
            />
            {(previewItem.video_url || previewItem.external_url) && (
              <div className="flex flex-wrap gap-2">
                {previewItem.video_url && (
                  <a
                    href={previewItem.video_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Buka Video Pembelajaran</span>
                  </a>
                )}
                {previewItem.external_url && (
                  <a
                    href={previewItem.external_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-bold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Buka Referensi</span>
                  </a>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
