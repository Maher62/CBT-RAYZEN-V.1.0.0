import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import {
  ClassItem,
  Department,
  ExamRoomItem,
  ExamTimeSessionItem,
  ParticipantAssignmentRow
} from '../../types';
import { Shuffle, Search, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';

export const RoomSessionAllocationView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const canEdit = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ParticipantAssignmentRow[]>([]);
  const [summary, setSummary] = useState({ totalStudents: 0, assignedRoomSession: 0, withParticipantNumber: 0 });
  const [rooms, setRooms] = useState<ExamRoomItem[]>([]);
  const [sessions, setSessions] = useState<ExamTimeSessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  // Filters
  const [filterClassId, setFilterClassId] = useState('');
  const [filterDeptId, setFilterDeptId] = useState('');
  const [filterRoomId, setFilterRoomId] = useState('');
  const [filterSessionId, setFilterSessionId] = useState('');
  const [search, setSearch] = useState('');
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);

  // Auto-allocate modal
  const [autoModalOpen, setAutoModalOpen] = useState(false);
  const [autoOverwrite, setAutoOverwrite] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [savingStudentId, setSavingStudentId] = useState<number | null>(null);

  const loadMasterAndRows = async () => {
    try {
      setLoading(true);
      const [assignmentRes, roomList, sessionList, classList, deptList] = await Promise.all([
        api.getParticipantAssignments({
          classId: filterClassId ? Number(filterClassId) : undefined,
          departmentId: filterDeptId ? Number(filterDeptId) : undefined,
          roomId: filterRoomId ? Number(filterRoomId) : undefined,
          sessionId: filterSessionId ? Number(filterSessionId) : undefined,
          search: search.trim() || undefined,
          onlyUnassigned
        }),
        api.getExamRooms(),
        api.getExamTimeSessions(),
        api.getClasses(),
        api.getDepartments()
      ]);
      setRows(assignmentRes.rows);
      setSummary(assignmentRes.summary);
      setRooms(roomList);
      setSessions(sessionList);
      setClasses(classList);
      setDepartments(deptList);
    } catch (err: unknown) {
      toastError('Gagal Memuat Penempatan', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMasterAndRows();
  }, [filterClassId, filterDeptId, filterRoomId, filterSessionId, onlyUnassigned]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadMasterAndRows();
  };

  const handleManualUpdate = async (
    studentId: number,
    patch: { exam_room_id?: number | null; exam_time_session_id?: number | null; seat_number?: number | null }
  ) => {
    setSavingStudentId(studentId);
    try {
      await api.updateParticipantAssignment(studentId, patch);
      toastSuccess('Tersimpan', 'Penempatan ruang/sesi peserta berhasil diperbarui.');
      await loadMasterAndRows();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Penempatan', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingStudentId(null);
    }
  };

  const handleAutoAllocate = async () => {
    setProcessing(true);
    try {
      const res = await api.autoAllocateRoomSession({
        classId: filterClassId ? Number(filterClassId) : undefined,
        departmentId: filterDeptId ? Number(filterDeptId) : undefined,
        overwriteExisting: autoOverwrite
      });
      toastSuccess('Distribusi Selesai', res.message);
      setAutoModalOpen(false);
      await loadMasterAndRows();
    } catch (err: unknown) {
      toastError('Distribusi Otomatis Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setProcessing(false);
    }
  };

  const handleClearAllocations = async () => {
    setProcessing(true);
    try {
      const res = await api.clearRoomSessionAllocations({
        classId: filterClassId ? Number(filterClassId) : undefined,
        roomId: filterRoomId ? Number(filterRoomId) : undefined
      });
      toastSuccess('Penempatan Dikosongkan', `${res.clearedCount} penempatan ruang/sesi dikosongkan.`);
      await loadMasterAndRows();
    } catch (err: unknown) {
      toastError('Gagal Mengosongkan', err instanceof Error ? err.message : String(err));
    } finally {
      setProcessing(false);
    }
  };

  const activeRooms = rooms.filter((r) => r.is_active === 1);
  const activeSessions = sessions.filter((s) => s.is_active === 1);
  const unassignedCount = Math.max(0, summary.totalStudents - summary.assignedRoomSession);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Atur Ruang & Sesi Peserta"
        subtitle="Distribusi peserta ujian ke ruang dan sesi secara otomatis atau manual dengan validasi kapasitas & anti-duplikasi"
        breadcrumb={['Data Ujian', 'Atur Ruang / Sesi']}
        action={
          canEdit ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleClearAllocations}
                disabled={processing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Kosongkan Plot</span>
              </button>
              <button
                onClick={() => setAutoModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                <Shuffle className="w-4 h-4" />
                <span>Distribusi Otomatis</span>
              </button>
            </div>
          ) : undefined
        }
      />

      {/* Readiness Notice if rooms or sessions missing */}
      {(activeRooms.length === 0 || activeSessions.length === 0) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-900">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Master Ruang atau Sesi Belum Lengkap</p>
            <p className="text-xs text-amber-800 mt-0.5">
              Ruang aktif: <strong>{activeRooms.length}</strong>, Sesi aktif: <strong>{activeSessions.length}</strong>.
              Lengkapi terlebih dahulu menu <strong>Data Ujian &rarr; Ruang</strong> dan <strong>Sesi</strong> agar distribusi peserta dapat dijalankan.
            </p>
          </div>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 uppercase">Total Peserta (Filter)</p>
          <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">{summary.totalStudents}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-emerald-700 uppercase">Sudah Terplot Ruang & Sesi</p>
          <p className="text-xl font-black text-emerald-700 mt-1 tabular-nums">{summary.assignedRoomSession}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <p className="text-xs font-semibold text-amber-700 uppercase">Belum Terplot</p>
          <p className="text-xl font-black text-amber-700 mt-1 tabular-nums">{unassignedCount}</p>
        </div>
      </div>

      {/* Filters */}
      <form onSubmit={handleSearchSubmit} className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-center">
        <select
          value={filterDeptId}
          onChange={(e) => setFilterDeptId(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
        >
          <option value="">Semua Jurusan</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
          ))}
        </select>
        <select
          value={filterClassId}
          onChange={(e) => setFilterClassId(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
        >
          <option value="">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={filterRoomId}
          onChange={(e) => setFilterRoomId(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
        >
          <option value="">Semua Ruang</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>{r.code} - {r.name}</option>
          ))}
        </select>
        <select
          value={filterSessionId}
          onChange={(e) => setFilterSessionId(e.target.value)}
          className="rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
        >
          <option value="">Semua Sesi</option>
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>{s.name} ({s.start_time}-{s.end_time})</option>
          ))}
        </select>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            type="text"
            placeholder="Cari nama / NIS..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 pl-8 pr-2.5 py-2 text-xs"
          />
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={onlyUnassigned}
            onChange={(e) => setOnlyUnassigned(e.target.checked)}
          />
          <span>Hanya belum terplot</span>
        </label>
      </form>

      {loading ? (
        <LoadingSkeleton count={6} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase">
                  <th className="py-3 px-4">No. Peserta / NIS</th>
                  <th className="py-3 px-4">Nama Peserta</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Ruang Ujian</th>
                  <th className="py-3 px-4">Sesi</th>
                  <th className="py-3 px-4 text-center">No. Kursi</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      Tidak ada peserta yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => {
                    const isComplete = Boolean(r.exam_room_id && r.exam_time_session_id);
                    return (
                      <tr key={r.student_id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs font-bold text-blue-700">{r.participant_number || '-'}</div>
                          <div className="font-mono text-[11px] text-slate-500">NIS: {r.nis}</div>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900">{r.full_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-700">{r.class_name}</td>
                        <td className="py-3 px-4">
                          {canEdit ? (
                            <select
                              disabled={savingStudentId === r.student_id}
                              value={r.exam_room_id || ''}
                              onChange={(e) =>
                                handleManualUpdate(r.student_id, {
                                  exam_room_id: e.target.value ? Number(e.target.value) : null
                                })
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs w-44"
                            >
                              <option value="">-- Belum Diatur --</option>
                              {rooms.map((rm) => (
                                <option key={rm.id} value={rm.id}>
                                  {rm.code} - {rm.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs font-medium text-slate-700">{r.room_name || '-'}</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {canEdit ? (
                            <select
                              disabled={savingStudentId === r.student_id}
                              value={r.exam_time_session_id || ''}
                              onChange={(e) =>
                                handleManualUpdate(r.student_id, {
                                  exam_time_session_id: e.target.value ? Number(e.target.value) : null
                                })
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs w-44"
                            >
                              <option value="">-- Belum Diatur --</option>
                              {sessions.map((ss) => (
                                <option key={ss.id} value={ss.id}>
                                  {ss.name} ({ss.start_time}-{ss.end_time})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs font-medium text-slate-700">{r.session_name || '-'}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center font-mono text-xs tabular-nums">
                          {r.seat_number ?? '-'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {isComplete ? (
                            <Badge variant="success">
                              <span className="whitespace-nowrap inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" />
                                Siap
                              </span>
                            </Badge>
                          ) : (
                            <Badge variant="warning">
                              <span className="whitespace-nowrap">Belum Lengkap</span>
                            </Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        isOpen={autoModalOpen}
        onClose={() => setAutoModalOpen(false)}
        title="Distribusi Otomatis Ruang & Sesi"
      >
        <div className="space-y-4 text-sm text-slate-700">
          <p>
            Sistem akan membagi peserta aktif ke seluruh <strong>Ruang Ujian aktif ({activeRooms.length})</strong> dan{' '}
            <strong>Sesi aktif ({activeSessions.length})</strong> dengan mematuhi kapasitas tiap ruang dan menjamin setiap siswa hanya terdaftar pada 1 ruang &amp; sesi.
          </p>
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={autoOverwrite}
              onChange={(e) => setAutoOverwrite(e.target.checked)}
              className="mt-0.5"
            />
            <span className="text-xs text-slate-700">
              <strong>Atur ulang seluruh peserta pada filter ini</strong> (jika tidak dicentang, hanya mengisi peserta yang belum memiliki ruang/sesi).
            </span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button onClick={() => setAutoModalOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 cursor-pointer">
              Batal
            </button>
            <button
              onClick={handleAutoAllocate}
              disabled={processing}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
            >
              {processing ? 'Memproses...' : 'Jalankan Distribusi'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
