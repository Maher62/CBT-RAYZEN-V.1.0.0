import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { ClassItem, Department, ParticipantAssignmentRow } from '../../types';
import { Hash, Wand2, Search, Check, Edit2 } from 'lucide-react';

export const ParticipantNumbersView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const canEdit = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ParticipantAssignmentRow[]>([]);
  const [summary, setSummary] = useState({ totalStudents: 0, assignedRoomSession: 0, withParticipantNumber: 0 });
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [filterClassId, setFilterClassId] = useState('');
  const [filterDeptId, setFilterDeptId] = useState('');
  const [search, setSearch] = useState('');

  // Batch generator modal
  const [genModalOpen, setGenModalOpen] = useState(false);
  const [genForm, setGenForm] = useState({
    prefix: 'TKA-2026',
    startSequence: 1,
    paddingLength: 4,
    overwriteExisting: false
  });
  const [processing, setProcessing] = useState(false);

  // Inline edit
  const [editingStudentId, setEditingStudentId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');

  const loadData = async () => {
    try {
      setLoading(true);
      const [res, cls, depts] = await Promise.all([
        api.getParticipantAssignments({
          classId: filterClassId ? Number(filterClassId) : undefined,
          departmentId: filterDeptId ? Number(filterDeptId) : undefined,
          search: search.trim() || undefined
        }),
        api.getClasses(),
        api.getDepartments()
      ]);
      setRows(res.rows);
      setSummary(res.summary);
      setClasses(cls);
      setDepartments(depts);
    } catch (err: unknown) {
      toastError('Gagal Memuat Nomor Peserta', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filterClassId, filterDeptId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setProcessing(true);
    try {
      const res = await api.generateParticipantNumbers({
        prefix: genForm.prefix,
        startSequence: Number(genForm.startSequence),
        paddingLength: Number(genForm.paddingLength),
        classId: filterClassId ? Number(filterClassId) : undefined,
        departmentId: filterDeptId ? Number(filterDeptId) : undefined,
        overwriteExisting: genForm.overwriteExisting
      });
      toastSuccess('Nomor Peserta Dibuat', res.message);
      setGenModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Generate Nomor', err instanceof Error ? err.message : String(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleSaveInline = async (studentId: number) => {
    try {
      await api.updateParticipantAssignment(studentId, { participant_number: editValue.trim() || null });
      toastSuccess('Nomor Diperbarui', 'Nomor peserta unik berhasil disimpan.');
      setEditingStudentId(null);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Nomor', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nomor Peserta Ujian"
        subtitle="Penerbitan dan pengelolaan identitas nomor peserta unik yang tersinkronisasi langsung dengan Kartu Peserta dan Daftar Hadir"
        breadcrumb={['Data Ujian', 'Nomor Peserta']}
        action={
          canEdit ? (
            <button
              onClick={() => setGenModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Wand2 className="w-4 h-4" />
              <span>Generate Nomor Otomatis</span>
            </button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase">Total Peserta Aktif</p>
          <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">{summary.totalStudents}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-emerald-700 uppercase">Sudah Bernomor Peserta</p>
          <p className="text-xl font-black text-emerald-700 mt-1 tabular-nums">{summary.withParticipantNumber}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-amber-700 uppercase">Belum Bernomor</p>
          <p className="text-xl font-black text-amber-700 mt-1 tabular-nums">
            {Math.max(0, summary.totalStudents - summary.withParticipantNumber)}
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadData();
        }}
        className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-4 gap-3"
      >
        <select value={filterDeptId} onChange={(e) => setFilterDeptId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white">
          <option value="">Semua Jurusan</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
          ))}
        </select>
        <select value={filterClassId} onChange={(e) => setFilterClassId(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white">
          <option value="">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            type="text"
            placeholder="Cari nama, NIS, atau nomor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-2 text-xs"
          />
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer">
          Cari Peserta
        </button>
      </form>

      {loading ? (
        <LoadingSkeleton count={6} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase">
                  <th className="py-3 px-4">Nomor Peserta</th>
                  <th className="py-3 px-4">NIS / NISN</th>
                  <th className="py-3 px-4">Nama Peserta Didik</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Ruang & Sesi</th>
                  {canEdit && <th className="py-3 px-4 text-right">Ubah</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={canEdit ? 6 : 5} className="py-10 text-center text-slate-400">
                      <Hash className="w-8 h-8 mx-auto mb-2 opacity-40" />
                      Tidak ada data peserta.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.student_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        {editingStudentId === r.student_id ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              className="rounded-lg border border-blue-400 px-2 py-1 font-mono text-xs w-40 focus:outline-none"
                            />
                            <button
                              onClick={() => handleSaveInline(r.student_id)}
                              className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                              title="Simpan"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : r.participant_number ? (
                          <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-md">
                            {r.participant_number}
                          </span>
                        ) : (
                          <Badge variant="warning">Belum Diterbitkan</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">
                        {r.nis}
                        {r.nisn ? <span className="text-slate-400"> / {r.nisn}</span> : null}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{r.full_name}</td>
                      <td className="py-3 px-4 text-xs text-slate-700">{r.class_name}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {r.room_name ? `${r.room_name} • ${r.session_name || '-'}` : <span className="text-slate-400">Belum diplot</span>}
                      </td>
                      {canEdit && (
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => {
                              setEditingStudentId(r.student_id);
                              setEditValue(r.participant_number || '');
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                            title="Edit Nomor Peserta"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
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

      <Modal isOpen={genModalOpen} onClose={() => setGenModalOpen(false)} title="Generate Nomor Peserta Otomatis">
        <form onSubmit={handleGenerate} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Prefix Nomor Peserta *</label>
            <input
              type="text"
              required
              value={genForm.prefix}
              onChange={(e) => setGenForm({ ...genForm, prefix: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              placeholder="TKA-2026"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Contoh hasil: <code className="font-mono font-bold text-blue-700">{genForm.prefix || 'TKA-2026'}-{String(genForm.startSequence || 1).padStart(genForm.paddingLength, '0')}</code>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Nomor Awal</label>
              <input
                type="number"
                min={1}
                value={genForm.startSequence}
                onChange={(e) => setGenForm({ ...genForm, startSequence: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Jumlah Digit Urut</label>
              <select
                value={genForm.paddingLength}
                onChange={(e) => setGenForm({ ...genForm, paddingLength: Number(e.target.value) })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value={3}>3 digit (001)</option>
                <option value={4}>4 digit (0001)</option>
                <option value={5}>5 digit (00001)</option>
              </select>
            </div>
          </div>
          <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer p-3 rounded-xl bg-slate-50 border border-slate-200">
            <input
              type="checkbox"
              checked={genForm.overwriteExisting}
              onChange={(e) => setGenForm({ ...genForm, overwriteExisting: e.target.checked })}
              className="mt-0.5"
            />
            <span>Timpa nomor peserta yang sudah ada pada filter aktif (menjamin keunikan tanpa duplikasi).</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setGenModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
              Batal
            </button>
            <button type="submit" disabled={processing} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer">
              {processing ? 'Memproses...' : 'Generate Nomor'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
