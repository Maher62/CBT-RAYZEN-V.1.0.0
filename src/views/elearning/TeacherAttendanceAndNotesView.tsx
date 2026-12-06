import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { ClassItem, SubjectItem, TeacherNoteItem } from '../../types';
import {
  Save,
  CheckCheck,
  FileSpreadsheet,
  Printer,
  Plus,
  Trash2,
  Lock,
  Eye,
  MessageSquareText
} from 'lucide-react';

interface Props {
  mode: 'daily' | 'monthly' | 'notes';
}

const ATT_STATUSES = ['HADIR', 'TERLAMBAT', 'IZIN', 'SAKIT', 'ALPA'] as const;

export const TeacherAttendanceAndNotesView: React.FC<Props> = ({ mode }) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');

  // Daily Attendance state
  const [attendanceDate, setAttendanceDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [dailyRows, setDailyRows] = useState<any[]>([]);
  const [dailyDraft, setDailyDraft] = useState<Record<number, { status: string; notes: string }>>({});

  // Monthly Attendance state
  const now = new Date();
  const [month, setMonth] = useState<number>(now.getMonth() + 1);
  const [year, setYear] = useState<number>(now.getFullYear());
  const [monthlyRows, setMonthlyRows] = useState<any[]>([]);

  // Teacher Notes state
  const [notes, setNotes] = useState<TeacherNoteItem[]>([]);
  const [classStudents, setClassStudents] = useState<any[]>([]);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteForm, setNoteForm] = useState({
    class_id: '',
    student_id: '',
    subject_id: '',
    category: 'PERKEMBANGAN' as 'PERKEMBANGAN' | 'PERILAKU' | 'AKADEMIK' | 'TINDAK_LANJUT',
    title: '',
    content: '',
    visibility: 'INTERNAL' as 'INTERNAL' | 'STUDENT_VISIBLE',
    note_date: new Date().toISOString().slice(0, 10)
  });

  useEffect(() => {
    Promise.all([api.getClasses().catch(() => []), api.getSubjects().catch(() => [])]).then(([cls, sub]) => {
      setClasses(cls);
      setSubjects(sub);
      if (cls.length > 0 && !selectedClassId) {
        setSelectedClassId(String(cls[0].id));
      }
    });
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      if (mode === 'daily') {
        if (!selectedClassId) {
          setDailyRows([]);
          return;
        }
        const res = await api.getDailyAttendance(
          Number(selectedClassId),
          attendanceDate,
          selectedSubjectId ? Number(selectedSubjectId) : undefined
        );
        setDailyRows(res.rows || []);
        const draft: Record<number, { status: string; notes: string }> = {};
        for (const r of res.rows || []) {
          draft[r.student_id] = { status: r.status || 'HADIR', notes: r.notes || '' };
        }
        setDailyDraft(draft);
      } else if (mode === 'monthly') {
        const res = await api.getMonthlyAttendance({
          classId: selectedClassId ? Number(selectedClassId) : undefined,
          year,
          month,
          subjectId: selectedSubjectId ? Number(selectedSubjectId) : undefined
        });
        setMonthlyRows(res.rows || []);
      } else {
        const res = await api.getTeacherNotes({
          classId: selectedClassId ? Number(selectedClassId) : undefined
        });
        setNotes(res);
      }
    } catch (err: unknown) {
      toastError('Gagal Memuat Data', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode, selectedClassId, selectedSubjectId, attendanceDate, month, year]);

  const handleMarkAllPresent = () => {
    const next: Record<number, { status: string; notes: string }> = {};
    for (const r of dailyRows) {
      next[r.student_id] = { status: 'HADIR', notes: dailyDraft[r.student_id]?.notes || '' };
    }
    setDailyDraft(next);
  };

  const handleSaveDaily = async () => {
    if (!selectedClassId || dailyRows.length === 0) return;
    setSaving(true);
    try {
      const entries = dailyRows.map((r) => ({
        student_id: r.student_id,
        status: dailyDraft[r.student_id]?.status || 'HADIR',
        notes: dailyDraft[r.student_id]?.notes || ''
      }));
      await api.saveDailyAttendance({
        class_id: Number(selectedClassId),
        attendance_date: attendanceDate,
        subject_id: selectedSubjectId ? Number(selectedSubjectId) : null,
        entries
      });
      toastSuccess('Kehadiran Tersimpan', `Presensi tanggal ${attendanceDate} berhasil disimpan.`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Presensi', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleExportMonthlyExcel = async () => {
    try {
      const blob = await api.downloadMonthlyAttendanceExcel({
        classId: selectedClassId ? Number(selectedClassId) : undefined,
        year,
        month
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Kehadiran_Bulanan_${year}_${String(month).padStart(2, '0')}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toastSuccess('Ekspor Berhasil', 'Rekap kehadiran bulanan Excel berhasil diunduh.');
    } catch (err: unknown) {
      toastError('Gagal Ekspor', err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenCreateNote = async () => {
    const cid = selectedClassId || (classes[0]?.id ? String(classes[0].id) : '');
    setNoteForm({
      class_id: cid,
      student_id: '',
      subject_id: '',
      category: 'PERKEMBANGAN',
      title: '',
      content: '',
      visibility: 'INTERNAL',
      note_date: new Date().toISOString().slice(0, 10)
    });
    if (cid) {
      const sts = await api.getClassStudents(Number(cid)).catch(() => []);
      setClassStudents(sts);
      if (sts.length > 0) setNoteForm((prev) => ({ ...prev, student_id: String(sts[0].id) }));
    }
    setNoteModalOpen(true);
  };

  const handleNoteClassChange = async (cid: string) => {
    setNoteForm((prev) => ({ ...prev, class_id: cid, student_id: '' }));
    if (cid) {
      const sts = await api.getClassStudents(Number(cid)).catch(() => []);
      setClassStudents(sts);
      if (sts.length > 0) setNoteForm((prev) => ({ ...prev, student_id: String(sts[0].id) }));
    } else {
      setClassStudents([]);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createTeacherNote({
        student_id: Number(noteForm.student_id),
        subject_id: noteForm.subject_id ? Number(noteForm.subject_id) : null,
        category: noteForm.category,
        title: noteForm.title.trim(),
        content: noteForm.content.trim(),
        visibility: noteForm.visibility,
        note_date: noteForm.note_date
      });
      toastSuccess('Catatan Disimpan', 'Catatan guru berhasil ditambahkan.');
      setNoteModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Catatan', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteNote = async (id: number) => {
    try {
      await api.deleteTeacherNote(id);
      toastSuccess('Catatan Dihapus', 'Catatan guru berhasil dihapus.');
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  if (mode === 'daily') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Kehadiran Harian Siswa"
          subtitle="Catat dan koreksi presensi harian siswa per kelas dan tanggal"
          breadcrumb={['Menu E-Learning', 'Kehadiran Harian']}
          action={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleMarkAllPresent}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
              >
                <CheckCheck className="w-4 h-4 text-emerald-600" />
                <span>Tandai Semua Hadir</span>
              </button>
              <button
                type="button"
                onClick={handleSaveDaily}
                disabled={saving || dailyRows.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Kehadiran'}</span>
              </button>
            </div>
          }
        />

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs">
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input
            type="date"
            value={attendanceDate}
            onChange={(e) => setAttendanceDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 font-mono font-semibold"
          />
          <select
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
          >
            <option value="">Presensi Harian Umum (Semua Mapel)</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        {loading ? (
          <LoadingSkeleton count={4} height="h-16" />
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left font-bold">NIS</th>
                  <th className="px-4 py-3 text-left font-bold">Nama Siswa</th>
                  <th className="px-4 py-3 text-left font-bold">Status Kehadiran</th>
                  <th className="px-4 py-3 text-left font-bold">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dailyRows.map((r) => {
                  const current = dailyDraft[r.student_id] || { status: 'HADIR', notes: '' };
                  return (
                    <tr key={r.student_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-slate-500">{r.nis}</td>
                      <td className="px-4 py-2.5 font-bold text-slate-900">{r.full_name}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {ATT_STATUSES.map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() =>
                                setDailyDraft((prev) => ({
                                  ...prev,
                                  [r.student_id]: { ...current, status: st }
                                }))
                              }
                              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border cursor-pointer transition-all ${
                                current.status === st
                                  ? st === 'HADIR'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : st === 'ALPA'
                                      ? 'bg-rose-600 text-white border-rose-600'
                                      : 'bg-amber-500 text-white border-amber-500'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="text"
                          value={current.notes}
                          onChange={(e) =>
                            setDailyDraft((prev) => ({
                              ...prev,
                              [r.student_id]: { ...current, notes: e.target.value }
                            }))
                          }
                          placeholder="Catatan opsional..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                        />
                      </td>
                    </tr>
                  );
                })}
                {dailyRows.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                      Belum ada siswa aktif pada kelas terpilih.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'monthly') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Rekap Kehadiran Bulanan"
          subtitle="Persentase kehadiran dan rekapitulasi Hadir, Terlambat, Izin, Sakit, dan Alpa per bulan"
          breadcrumb={['Menu E-Learning', 'Kehadiran Bulanan']}
          action={
            <div className="flex items-center gap-2 print:hidden">
              <button
                type="button"
                onClick={handleExportMonthlyExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Ekspor Excel</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak</span>
              </button>
            </div>
          }
        />

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs print:hidden">
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
          >
            <option value="">Semua Kelas</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Bulan {String(m).padStart(2, '0')}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={2020}
            max={2100}
            value={year}
            onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
            className="w-24 px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold"
          />
        </div>

        {loading ? (
          <LoadingSkeleton count={4} height="h-20" />
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-3 py-3 text-left font-bold">NIS</th>
                  <th className="px-3 py-3 text-left font-bold">Nama Siswa</th>
                  <th className="px-3 py-3 text-left font-bold">Kelas</th>
                  <th className="px-3 py-3 text-center font-bold text-emerald-700">Hadir</th>
                  <th className="px-3 py-3 text-center font-bold text-amber-700">Terlambat</th>
                  <th className="px-3 py-3 text-center font-bold text-blue-700">Izin</th>
                  <th className="px-3 py-3 text-center font-bold text-indigo-700">Sakit</th>
                  <th className="px-3 py-3 text-center font-bold text-rose-700">Alpa</th>
                  <th className="px-3 py-3 text-center font-bold">Kehadiran (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monthlyRows.map((r) => (
                  <tr key={r.student_id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 font-mono text-slate-500">{r.nis}</td>
                    <td className="px-3 py-2.5 font-bold text-slate-900">{r.full_name}</td>
                    <td className="px-3 py-2.5 text-slate-600">{r.class_name}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums font-bold text-emerald-700">{r.HADIR}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums">{r.TERLAMBAT}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums">{r.IZIN}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums">{r.SAKIT}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums font-bold text-rose-600">{r.ALPA}</td>
                    <td className="px-3 py-2.5 text-center tabular-nums font-black text-slate-900">
                      {r.attendance_percent}%
                    </td>
                  </tr>
                ))}
                {monthlyRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                      Belum ada data kehadiran pada periode ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // TEACHER NOTES MODE
  return (
    <div className="space-y-6">
      <PageHeader
        title="Catatan Guru"
        subtitle="Dokumentasi perkembangan belajar, perilaku, dan tindak lanjut siswa dengan kontrol privasi ketat"
        breadcrumb={['Menu E-Learning', 'Catatan Guru']}
        action={
          <button
            type="button"
            onClick={handleOpenCreateNote}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Catatan</span>
          </button>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs">
        <select
          value={selectedClassId}
          onChange={(e) => setSelectedClassId(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          <option value="">Semua Kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <span className="text-[11px] text-slate-500">
          Catatan berstatus <strong>INTERNAL</strong> tidak pernah ditampilkan ke akun siswa.
        </span>
      </div>

      {loading ? (
        <LoadingSkeleton count={3} height="h-24" />
      ) : notes.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500 space-y-2">
          <MessageSquareText className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="font-bold text-slate-700">Belum ada catatan guru</p>
        </div>
      ) : (
        <div className="space-y-3">
          {notes.map((n) => (
            <div key={n.id} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-black text-slate-900 text-sm">{n.title}</span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                    {n.category}
                  </span>
                  {n.visibility === 'INTERNAL' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px]">
                      <Lock className="w-3 h-3" /> INTERNAL (PRIVAT GURU)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
                      <Eye className="w-3 h-3" /> TAMPIL KE SISWA
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteNote(n.id)}
                  className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">{n.content}</p>
              <p className="text-[11px] text-slate-500">
                Siswa: <strong>{n.student_name}</strong> ({n.class_name}) &bull; Guru: {n.teacher_name} &bull; Tanggal: {n.note_date}
              </p>
            </div>
          ))}
        </div>
      )}

      <Modal isOpen={noteModalOpen} onClose={() => setNoteModalOpen(false)} title="Tambah Catatan Guru">
        <form onSubmit={handleSaveNote} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kelas *</label>
              <select
                required
                value={noteForm.class_id}
                onChange={(e) => handleNoteClassChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">Pilih Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Siswa *</label>
              <select
                required
                value={noteForm.student_id}
                onChange={(e) => setNoteForm({ ...noteForm, student_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">Pilih Siswa</option>
                {classStudents.map((st) => (
                  <option key={st.id} value={st.id}>{st.full_name} ({st.nis})</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Kategori</label>
              <select
                value={noteForm.category}
                onChange={(e) => setNoteForm({ ...noteForm, category: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="PERKEMBANGAN">Perkembangan Belajar</option>
                <option value="AKADEMIK">Akademik</option>
                <option value="PERILAKU">Perilaku / Sikap</option>
                <option value="TINDAK_LANJUT">Tindak Lanjut / Pembinaan</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Visibilitas Privasi *</label>
              <select
                value={noteForm.visibility}
                onChange={(e) => setNoteForm({ ...noteForm, visibility: e.target.value as any })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-bold"
              >
                <option value="INTERNAL">Internal Guru / Admin (Privat)</option>
                <option value="STUDENT_VISIBLE">Tampilkan ke Akun Siswa</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Judul Catatan *</label>
            <input
              type="text"
              required
              value={noteForm.title}
              onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })}
              placeholder="Contoh: Peningkatan Praktik Jaringan"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-semibold"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Isi Catatan *</label>
            <textarea
              rows={4}
              required
              value={noteForm.content}
              onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })}
              placeholder="Tuliskan catatan observasi atau rekomendasi pembinaan..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setNoteModalOpen(false)}
              className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Catatan'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
