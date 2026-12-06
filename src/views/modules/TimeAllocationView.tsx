import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { ExamScheduleItem, ExamTimeSessionItem } from '../../types';
import { Timer, Save } from 'lucide-react';

function toLocalDateTimeInput(val: string): string {
  if (!val) return '';
  return val.replace(' ', 'T').slice(0, 16);
}

export const TimeAllocationView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const canEdit = user?.roleName === 'admin' || user?.roleName === 'operator';

  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [sessions, setSessions] = useState<ExamTimeSessionItem[]>([]);
  const [edits, setEdits] = useState<Record<number, { start_time: string; end_time: string; duration_minutes: number }>>({});
  const [savingId, setSavingId] = useState<number | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      const [schedList, sessList] = await Promise.all([
        api.getExamSchedules(),
        api.getExamTimeSessions().catch(() => [])
      ]);
      setSchedules(schedList);
      setSessions(sessList);
      const nextEdits: Record<number, { start_time: string; end_time: string; duration_minutes: number }> = {};
      for (const s of schedList) {
        nextEdits[s.id] = {
          start_time: toLocalDateTimeInput(s.start_time),
          end_time: toLocalDateTimeInput(s.end_time),
          duration_minutes: s.duration_minutes
        };
      }
      setEdits(nextEdits);
    } catch (err: unknown) {
      toastError('Gagal Memuat Alokasi Waktu', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const applySessionTemplate = (scheduleId: number, sessionId: string) => {
    const sess = sessions.find((s) => s.id === Number(sessionId));
    const curr = edits[scheduleId];
    if (!sess || !curr) return;
    const datePrefix = curr.start_time.slice(0, 10) || new Date().toISOString().slice(0, 10);
    const [sh, sm] = sess.start_time.split(':').map(Number);
    const [eh, em] = sess.end_time.split(':').map(Number);
    const diffMin = Math.max(15, (eh * 60 + em) - (sh * 60 + sm));
    setEdits((prev) => ({
      ...prev,
      [scheduleId]: {
        start_time: `${datePrefix}T${sess.start_time}`,
        end_time: `${datePrefix}T${sess.end_time}`,
        duration_minutes: diffMin
      }
    }));
  };

  const handleSave = async (schedule: ExamScheduleItem) => {
    const row = edits[schedule.id];
    if (!row) return;
    setSavingId(schedule.id);
    try {
      await api.updateExamSchedule(schedule.id, {
        start_time: row.start_time.replace('T', ' '),
        end_time: row.end_time.replace('T', ' '),
        duration_minutes: Number(row.duration_minutes)
      });
      toastSuccess('Alokasi Waktu Disimpan', `Jadwal "${schedule.title}" berhasil diperbarui.`);
      await loadData();
    } catch (err: unknown) {
      toastError('Gagal Memperbarui Waktu', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alokasi Waktu Ujian"
        subtitle="Penyelarasan jendela waktu buka/tutup dan durasi pengerjaan seluruh jadwal ujian secara terpusat"
        breadcrumb={['Data Ujian', 'Alokasi Waktu']}
      />

      {loading ? (
        <LoadingSkeleton count={5} />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase">
                  <th className="py-3.5 px-4">Jadwal & Mapel</th>
                  <th className="py-3.5 px-4">Status</th>
                  {canEdit && sessions.length > 0 && <th className="py-3.5 px-4">Terapkan Template Sesi</th>}
                  <th className="py-3.5 px-4">Waktu Mulai</th>
                  <th className="py-3.5 px-4">Waktu Selesai</th>
                  <th className="py-3.5 px-4">Durasi (Menit)</th>
                  {canEdit && <th className="py-3.5 px-4 text-right">Simpan</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      <Timer className="w-9 h-9 mx-auto mb-2 opacity-40" />
                      Belum ada jadwal ujian terdaftar. Buat jadwal terlebih dahulu pada menu Jadwal.
                    </td>
                  </tr>
                ) : (
                  schedules.map((s) => {
                    const ed = edits[s.id] || {
                      start_time: toLocalDateTimeInput(s.start_time),
                      end_time: toLocalDateTimeInput(s.end_time),
                      duration_minutes: s.duration_minutes
                    };
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4">
                          <p className="font-bold text-slate-900">{s.title}</p>
                          <p className="text-xs text-slate-500">
                            {s.code} • {s.subject_name || '-'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <Badge variant={s.is_active ? 'success' : s.approval_status === 'approved' ? 'info' : 'neutral'}>
                            {s.is_active ? 'Aktif' : s.approval_status === 'approved' ? 'Disetujui' : 'Nonaktif'}
                          </Badge>
                        </td>
                        {canEdit && sessions.length > 0 && (
                          <td className="py-3.5 px-4">
                            <select
                              defaultValue=""
                              onChange={(e) => {
                                if (e.target.value) applySessionTemplate(s.id, e.target.value);
                                e.target.value = '';
                              }}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                            >
                              <option value="">-- Pilih Sesi --</option>
                              {sessions.map((ss) => (
                                <option key={ss.id} value={ss.id}>
                                  {ss.name} ({ss.start_time}-{ss.end_time})
                                </option>
                              ))}
                            </select>
                          </td>
                        )}
                        <td className="py-3.5 px-4">
                          {canEdit ? (
                            <input
                              type="datetime-local"
                              value={ed.start_time}
                              onChange={(e) =>
                                setEdits((prev) => ({ ...prev, [s.id]: { ...ed, start_time: e.target.value } }))
                              }
                              className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono"
                            />
                          ) : (
                            <span className="font-mono text-xs">{s.start_time}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {canEdit ? (
                            <input
                              type="datetime-local"
                              value={ed.end_time}
                              onChange={(e) =>
                                setEdits((prev) => ({ ...prev, [s.id]: { ...ed, end_time: e.target.value } }))
                              }
                              className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono"
                            />
                          ) : (
                            <span className="font-mono text-xs">{s.end_time}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {canEdit ? (
                            <input
                              type="number"
                              min={5}
                              max={360}
                              value={ed.duration_minutes}
                              onChange={(e) =>
                                setEdits((prev) => ({ ...prev, [s.id]: { ...ed, duration_minutes: Number(e.target.value) } }))
                              }
                              className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono tabular-nums"
                            />
                          ) : (
                            <span className="font-mono text-xs tabular-nums">{s.duration_minutes} mnt</span>
                          )}
                        </td>
                        {canEdit && (
                          <td className="py-3.5 px-4 text-right">
                            <button
                              onClick={() => handleSave(s)}
                              disabled={savingId === s.id}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>{savingId === s.id ? '...' : 'Simpan'}</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
