import React, { useEffect, useState, useRef } from 'react';
import { api, getStoredToken } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { BackupHistoryItem } from '../../types';
import {
  Database,
  Download,
  UploadCloud,
  ShieldAlert,
  CheckCircle2,
  Trash2,
  CheckSquare,
  Square,
  FileText,
  AlertTriangle,
  FolderDown,
  RotateCcw,
  Search,
  Tag,
  Plus,
  Clock
} from 'lucide-react';

export const BackupRestoreView: React.FC = () => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [history, setHistory] = useState<BackupHistoryItem[]>([]);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Search Filter
  const [searchQuery, setSearchQuery] = useState('');

  // Selection & Bulk Delete
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [deletingBulk, setDeletingBulk] = useState(false);

  // Create Backup Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [backupNotes, setBackupNotes] = useState('');

  // Restore Modal State
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);
  const [restoreJson, setRestoreJson] = useState('');
  const [selectedFilenameForRestore, setSelectedFilenameForRestore] = useState<string | null>(null);
  const restoreFileInputRef = useRef<HTMLInputElement>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'delete-single' | 'delete-bulk' | 'restore';
    title: string;
    message: string;
    confirmLabel: string;
    item?: BackupHistoryItem;
  } | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const h = await api.getBackupHistory();
      setHistory(h);
    } catch (err: unknown) {
      toastError('Gagal Memuat Riwayat', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredHistory = history.filter((h) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const matchesFilename = h.filename.toLowerCase().includes(q);
    const matchesNotes = h.notes ? h.notes.toLowerCase().includes(q) : false;
    const matchesCreator = h.creator_username ? h.creator_username.toLowerCase().includes(q) : false;
    return matchesFilename || matchesNotes || matchesCreator;
  });

  const handleOpenCreateModal = () => {
    const dateStr = new Date().toLocaleDateString('id-ID');
    setBackupNotes(`Cadangan Rutin TKA (${dateStr})`);
    setIsCreateModalOpen(true);
  };

  const handleCreateBackup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setBackingUp(true);
    try {
      const res = await api.exportBackup(backupNotes.trim() || undefined);
      toastSuccess('Backup Berhasil Dibuat', `File: ${res.filename} (${Math.round(res.fileSize / 1024)} KB)`);
      setIsCreateModalOpen(false);
      setBackupNotes('');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Membuat Backup', err instanceof Error ? err.message : String(err));
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestoreFromArchive = async (item: BackupHistoryItem) => {
    try {
      setRestoring(true);
      const token = getStoredToken();
      const response = await fetch(`/api/backup/${item.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!response.ok) {
        throw new Error('Gagal mengunduh berkas arsip dari server');
      }
      const text = await response.text();
      setRestoreJson(text);
      setSelectedFilenameForRestore(item.filename);
      setIsRestoreModalOpen(true);
    } catch (err: unknown) {
      toastError('Gagal Memuat Berkas', err instanceof Error ? err.message : String(err));
    } finally {
      setRestoring(false);
    }
  };

  const handleDownloadBackup = async (item: BackupHistoryItem) => {
    try {
      const token = getStoredToken();
      const response = await fetch(`/api/backup/${item.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      });
      if (!response.ok) {
        throw new Error('Gagal mengunduh berkas cadangan dari server');
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      toastSuccess('Unduhan Dimulai', `Berkas ${item.filename} berhasil diunduh.`);
    } catch (err: unknown) {
      toastError('Gagal Mengunduh', err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteSingle = (item: BackupHistoryItem) => {
    if (history.length <= 1) {
      toastError('Aksi Ditolak', 'Minimal 1 arsip cadangan harus tersisa demi keselamatan data sistem!');
      return;
    }
    setConfirmAction({
      type: 'delete-single',
      title: 'Hapus Berkas Cadangan',
      message: `Hapus berkas cadangan "${item.filename}"? Tindakan ini bersifat permanen dan tidak dapat dibatalkan.`,
      confirmLabel: 'Ya, Hapus Arsip',
      item
    });
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;

    if (history.length <= 1) {
      toastError('Aksi Ditolak', 'Minimal 1 arsip cadangan harus tersisa demi keselamatan data sistem!');
      return;
    }

    setConfirmAction({
      type: 'delete-bulk',
      title: 'Hapus Massal Berkas Cadangan',
      message: `Hapus ${selectedIds.length} berkas cadangan yang dipilih? Arsip terbaru akan otomatis dilindungi jika seluruh berkas terpilih.`,
      confirmLabel: `Ya, Hapus (${selectedIds.length})`
    });
  };

  const allSelected = history.length > 0 && history.every((h) => selectedIds.includes(h.id));

  const handleToggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(history.map((h) => h.id));
    }
  };

  const handleToggleSelectRow = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleRestoreFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const content = evt.target?.result as string;
      setRestoreJson(content);
      toastSuccess('Berkas Dimuat', `File ${file.name} berhasil dibaca ke formulir.`);
    };
    reader.readAsText(file);
  };

  const handleRestore = (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreJson.trim()) {
      toastError('Format Kosong', 'Konten JSON file cadangan wajib diisi');
      return;
    }
    setConfirmAction({
      type: 'restore',
      title: 'Konfirmasi Pemulihan Database (Restore)',
      message:
        'PERINGATAN KRITIS: Memulihkan database akan menimpa seluruh data saat ini dengan data arsip snapshot yang dipilih. Lanjutkan proses pemulihan?',
      confirmLabel: 'Ya, Pulihkan Sekarang'
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);

    if (action.type === 'delete-single' && action.item) {
      try {
        const res = await api.deleteBackup(action.item.id);
        toastSuccess('Arsip Dihapus', res.message);
        setSelectedIds((prev) => prev.filter((id) => id !== action.item!.id));
        await loadData();
      } catch (err: unknown) {
        toastError('Gagal Menghapus Cadangan', err instanceof Error ? err.message : String(err));
      }
      return;
    }

    if (action.type === 'delete-bulk') {
      setDeletingBulk(true);
      try {
        const res = await api.bulkDeleteBackups(selectedIds);
        toastSuccess('Arsip Dihapus', `Berhasil menghapus ${res.deletedCount} berkas cadangan.`);
        setSelectedIds([]);
        await loadData();
      } catch (err: unknown) {
        toastError('Gagal Menghapus Massal', err instanceof Error ? err.message : String(err));
      } finally {
        setDeletingBulk(false);
      }
      return;
    }

    if (action.type === 'restore') {
      setRestoring(true);
      try {
        const res = await api.restoreBackup(restoreJson.trim());
        toastSuccess('Database Dipulihkan', res.message);
        setIsRestoreModalOpen(false);
        setRestoreJson('');
        await loadData();
      } catch (err: unknown) {
        toastError('Gagal Memulihkan', err instanceof Error ? err.message : String(err));
      } finally {
        setRestoring(false);
      }
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pencadangan & Pemulihan Basis Data (Backup & Restore)"
        subtitle="Manajemen snapshot relasional, validasi checksum SHA-256, unduh arsip, dan pemulihan ACID rollback aman"
        breadcrumb={['Sistem', 'Backup & Restore']}
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={handleOpenCreateModal}
              disabled={backingUp}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{backingUp ? 'Membuat Cadangan...' : 'Buat Backup Baru'}</span>
            </button>
            <button
              onClick={() => {
                setSelectedFilenameForRestore(null);
                setRestoreJson('');
                setIsRestoreModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-md transition-all cursor-pointer"
            >
              <UploadCloud className="w-4 h-4 text-cyan-400" />
              <span>Pulihkan Database (Restore)</span>
            </button>
          </div>
        }
      />

      {/* Safety Notice Callout */}
      <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <h4 className="font-bold text-amber-900">Perlindungan Integritas Database & Kebijakan Retensi:</h4>
          <p className="mt-0.5 text-amber-800 leading-relaxed">
            Setiap file backup diverifikasi menggunakan tanda tangan <b>SHA-256 Checksum</b>. Saat proses pemulihan (restore) dijalankan, sistem menggunakan transaksi atomik (<i>ACID Rollback</i>).
            Sistem secara ketat menerapkan kebijakan retensi: <b>minimal 1 arsip cadangan tersisa</b> untuk menjamin kemampuan pemulihan jika terjadi gangguan perangkat keras.
          </p>
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Cari arsip cadangan berdasarkan nama berkas, catatan, atau pembuat..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Floating Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-slate-900 text-white shadow-xl flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="w-6 h-6 rounded-lg bg-blue-600 flex items-center justify-center font-bold text-white text-xs">
              {selectedIds.length}
            </span>
            <span className="font-semibold">Berkas Cadangan Terpilih</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleBulkDelete}
              disabled={deletingBulk}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{deletingBulk ? 'Menghapus...' : 'Hapus Terpilih'}</span>
            </button>
            <button
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 rounded-xl text-slate-400 hover:text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Backup History Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-800">Riwayat Berkas Cadangan</h3>
          <span className="text-xs text-slate-500 font-medium">Total: {history.length} Arsip Tersimpan</span>
        </div>

        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={4} height="h-10" />
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <Database className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700">Belum ada riwayat backup database yang cocok.</p>
            <p className="text-slate-400 mt-1">Klik tombol &ldquo;Buat Backup Baru&rdquo; untuk membuat arsip snapshot pertama.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 w-10 text-center">
                    <button
                      type="button"
                      onClick={handleToggleSelectAll}
                      className="text-slate-500 hover:text-blue-600 cursor-pointer"
                      title={allSelected ? 'Batalkan pilihan semua' : 'Pilih semua berkas'}
                    >
                      {allSelected ? (
                        <CheckSquare className="w-4 h-4 text-blue-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-4">Nama Berkas</th>
                  <th className="py-3 px-4">Catatan / Label</th>
                  <th className="py-3 px-4">Pembuat</th>
                  <th className="py-3 px-4">Ukuran</th>
                  <th className="py-3 px-4">SHA-256 Checksum</th>
                  <th className="py-3 px-4">Waktu Dibuat</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredHistory.map((item) => {
                  const isSelected = selectedIds.includes(item.id);
                  const isOnlyBackup = history.length <= 1;

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        isSelected ? 'bg-blue-50/40' : ''
                      }`}
                    >
                      <td className="py-3 px-4 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectRow(item.id)}
                          className="rounded text-blue-600 w-4 h-4 cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-blue-700 flex items-center gap-2">
                        <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{item.filename}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-700 font-medium">
                        {item.notes ? (
                          <span className="inline-flex items-center gap-1 text-slate-800 font-semibold bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                            <Tag className="w-3 h-3 text-cyan-600" />
                            <span>{item.notes}</span>
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">Cadangan Rutin</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-600 font-medium">
                        {item.creator_username || 'Administrator'}
                      </td>
                      <td className="py-3 px-4 text-slate-700 font-mono">
                        {Math.round(item.file_size / 1024)} KB
                      </td>
                      <td
                        className="py-3 px-4 font-mono text-[10px] text-slate-500 max-w-xs truncate"
                        title={item.checksum || ''}
                      >
                        {item.checksum ? item.checksum.substring(0, 20) + '...' : '-'}
                      </td>
                      <td className="py-3 px-4 text-slate-600 font-mono">
                        {new Date(item.created_at).toLocaleString('id-ID')}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant="success">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{item.status}</span>
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => handleDownloadBackup(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold transition-colors cursor-pointer"
                            title="Unduh berkas JSON cadangan"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Unduh</span>
                          </button>
                          <button
                            onClick={() => handleRestoreFromArchive(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold transition-colors cursor-pointer"
                            title="Pulihkan database langsung dari arsip ini"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Pulihkan</span>
                          </button>
                          <button
                            onClick={() => handleDeleteSingle(item)}
                            disabled={isOnlyBackup}
                            className={`p-1.5 rounded-lg transition-colors ${
                              isOnlyBackup
                                ? 'text-slate-300 cursor-not-allowed'
                                : 'text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer'
                            }`}
                            title={
                              isOnlyBackup
                                ? 'Minimal 1 arsip cadangan harus dipertahankan demi keselamatan data'
                                : 'Hapus arsip cadangan ini'
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Buat Backup Baru dengan Catatan */}
      <Modal isOpen={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} title="Buat Snapshot Cadangan Baru">
        <form onSubmit={handleCreateBackup} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Catatan / Label Keterangan Cadangan
            </label>
            <input
              type="text"
              value={backupNotes}
              onChange={(e) => setBackupNotes(e.target.value)}
              placeholder="Contoh: Persiapan Ujian TKA Semester Ganjil"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-medium focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <span className="text-[11px] font-semibold text-slate-500 block mb-1.5">Saran Label Cepat:</span>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Persiapan Ujian TKA',
                'Sebelum Reset Data',
                'Cadangan Rutin Mingguan',
                'Snapshot Pemeliharaan Server'
              ].map((suggestion) => (
                <button
                  type="button"
                  key={suggestion}
                  onClick={() => setBackupNotes(suggestion)}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-medium transition-colors cursor-pointer"
                >
                  + {suggestion}
                </button>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-[11px] space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-blue-600" />
              <span>Informasi Snapshot Basis Data:</span>
            </p>
            <p className="text-blue-800 leading-relaxed">
              Seluruh tabel relasional (konfigurasi sekolah, bank soal, jadwal ujian, hasil nilai, log audit, dan pengguna) akan disimpan secara konsisten dengan verifikasi SHA-256 Checksum.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsCreateModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={backingUp}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {backingUp ? 'Memproses Cadangan...' : 'Buat Snapshot Sekarang'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Restore */}
      <Modal isOpen={isRestoreModalOpen} onClose={() => setIsRestoreModalOpen(false)} title="Pulihkan Database dari JSON" maxWidth="xl">
        <form onSubmit={handleRestore} className="space-y-4 text-xs">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-semibold text-slate-700">
                Pilih Berkas JSON Cadangan atau Tempel Konten *
              </label>
              <button
                type="button"
                onClick={() => restoreFileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
              >
                <FolderDown className="w-3.5 h-3.5 text-blue-600" />
                <span>Pilih Berkas JSON</span>
              </button>
            </div>
            <input
              type="file"
              ref={restoreFileInputRef}
              onChange={handleRestoreFileSelected}
              accept=".json,application/json"
              className="hidden"
            />
            <textarea
              rows={8}
              required
              value={restoreJson}
              onChange={(e) => setRestoreJson(e.target.value)}
              placeholder="Tempelkan isi berkas JSON cadangan di sini atau pilih file di atas..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-[11px] focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <b>Peringatan Keamanan Kritis:</b>
              <p className="mt-0.5 leading-relaxed">
                Tindakan pemulihan akan menimpa seluruh database saat ini dengan data snapshot berkas cadangan. Pastikan Anda telah membuat backup terkini sebelum melanjutkan.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t">
            <button
              type="button"
              onClick={() => setIsRestoreModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={restoring}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {restoring ? 'Memulihkan Basis Data...' : 'Konfirmasi Pemulihan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Konfirmasi Backup / Restore */}
      <Modal
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.title || 'Konfirmasi Aksi'}
        maxWidth="md"
      >
        {confirmAction && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed font-medium">{confirmAction.message}</p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                {confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
