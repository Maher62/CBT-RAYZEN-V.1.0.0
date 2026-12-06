import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { ClassItem, SubjectItem, TeacherItem, LearningScheduleItem } from '../../types';
import { CalendarDays, Clock, Plus, Trash2, BookOpen, ClipboardList, MapPin } from 'lucide-react';

const DAYS = [
  { value: 1, label: 'Senin' },
  { value: 2, label: 'Selasa' },
  { value: 3, label: 'Rabu' },
  { value: 4, label: 'Kamis' },
  { value: 5, label: 'Jumat' },
  { value: 6, label: 'Sabtu' },
  { value: 7, label: 'Minggu' }
];

interface Props {
  mode: 'schedules' | 'calendar';
}

export const TeacherSchedulesAndCalendarView: React.FC<Props> = ({ mode }) => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherItem[]>([]);
  const [filterClassId, setFilterClassId] = useState<string>('');
  const [filterSubjectId, setFilterSubjectId] = useState<string>('');
  const [filterDay, setFilterDay] = useState<string>('');

  const [schedules, setSchedules] = useState<LearningScheduleItem[]>([]);
  const [events, setEvents] = useState<any[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    class_id: '',
    subject_id: '',
    teacher_id: '',
    day_of_week: 1,
    start_time: '07:30',
    end_time: '09:00',
    room_location: '',
    notes: ''
  });

  const loadMasterAndData = async () => {
    try {
      setLoading(true);
      const [clsRes, subRes, tRes] = await Promise.all([
        api.getClasses().catch(() => []),
        api.getSubjects().catch(() => []),
        user?.roleName === 'guru' ? Promise.resolve([]) : api.getTeachers().catch(() => [])
      ]);
      setClasses(clsRes);
      setSubjects(subRes);
      setTeachers(tRes);

      if (mode === 'schedules') {
        const list = await api.getLearningSchedules({
          classId: filterClassId ? Number(filterClassId) : undefined,
          subjectId: filterSubjectId ? Number(filterSubjectId) : undefined,
          dayOfWeek: filterDay ? Number(filterDay) : undefined
        });
        setSchedules(list);
      } else {
        const cal = await api.getLearningCalendar({
          classId: filterClassId ? Number(filterClassId) : undefined,
          subjectId: filterSubjectId ? Number(filterSubjectId) : undefined
        });
        setEvents(cal.events || []);
      }
    } catch (err: unknown) {
      toastError('Gagal Memuat Data', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMasterAndData();
  }, [mode, filterClassId, filterSubjectId, filterDay]);

  const handleOpenAdd = () => {
    setForm({
      class_id: classes[0]?.id ? String(classes[0].id) : '',
      subject_id: subjects[0]?.id ? String(subjects[0].id) : '',
      teacher_id: teachers[0]?.id ? String(teachers[0].id) : '',
      day_of_week: 1,
      start_time: '07:30',
      end_time: '09:00',
      room_location: '',
      notes: ''
    });
    setModalOpen(true);
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createLearningSchedule({
        class_id: Number(form.class_id),
        subject_id: Number(form.subject_id),
        teacher_id: form.teacher_id ? Number(form.teacher_id) : undefined,
        day_of_week: Number(form.day_of_week),
        start_time: form.start_time,
        end_time: form.end_time,
        room_location: form.room_location,
        notes: form.notes
      });
      toastSuccess('Jadwal Ditambahkan', 'Jadwal pelajaran berhasil disimpan.');
      setModalOpen(false);
      await loadMasterAndData();
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Jadwal', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSchedule = async (id: number) => {
    try {
      await api.deleteLearningSchedule(id);
      toastSuccess('Jadwal Dihapus', 'Entri jadwal pelajaran berhasil dihapus.');
      await loadMasterAndData();
    } catch (err: unknown) {
      toastError('Gagal Menghapus', err instanceof Error ? err.message : String(err));
    }
  };

  if (mode === 'calendar') {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Jadwal Materi & Tugas"
          subtitle="Kalender agenda publikasi materi pembelajaran dan tenggat pengumpulan tugas siswa"
          breadcrumb={['Menu E-Learning', 'Jadwal Materi / Tugas']}
        />

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs">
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
            <option value="">Semua Mata Pelajaran</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <span className="ml-auto text-slate-500 font-semibold">{events.length} agenda ditemukan</span>
        </div>

        {loading ? (
          <LoadingSkeleton count={4} height="h-20" />
        ) : events.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
            Belum ada jadwal publikasi materi atau tenggat tugas pada filter ini.
          </div>
        ) : (
          <div className="space-y-3">
            {events.map((ev, idx) => (
              <div
                key={`${ev.type}_${ev.id}_${idx}`}
                className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      ev.type === 'ASSIGNMENT'
                        ? 'bg-amber-50 text-amber-600 border border-amber-200'
                        : 'bg-indigo-50 text-indigo-600 border border-indigo-200'
                    }`}
                  >
                    {ev.type === 'ASSIGNMENT' ? <ClipboardList className="w-5 h-5" /> : <BookOpen className="w-5 h-5" />}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 text-sm">{ev.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          ev.type === 'ASSIGNMENT' ? 'bg-amber-100 text-amber-800' : 'bg-indigo-100 text-indigo-800'
                        }`}
                      >
                        {ev.type === 'ASSIGNMENT' ? 'TENGGAT TUGAS' : 'MATERI'}
                      </span>
                    </div>
                    <p className="text-slate-500 mt-0.5">
                      {ev.subject_name} &bull; {ev.class_name} &bull; {ev.teacher_name}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <span className="font-mono font-bold text-slate-800 block">
                    {ev.event_date ? new Date(ev.event_date).toLocaleString('id-ID') : '-'}
                  </span>
                  <span className="text-[11px] text-slate-500">Status: {ev.status}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // SCHEDULES MODE
  return (
    <div className="space-y-6">
      <PageHeader
        title="Jadwal Pelajaran"
        subtitle="Pengelolaan jadwal mengajar mingguan per kelas dan mata pelajaran"
        breadcrumb={['Menu E-Learning', 'Jadwal Pelajaran']}
        action={
          <button
            type="button"
            onClick={handleOpenAdd}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Tambah Jadwal</span>
          </button>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-wrap items-center gap-3 text-xs">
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
          <option value="">Semua Mata Pelajaran</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select
          value={filterDay}
          onChange={(e) => setFilterDay(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
        >
          <option value="">Semua Hari</option>
          {DAYS.map((d) => (
            <option key={d.value} value={d.value}>{d.label}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingSkeleton count={4} height="h-20" />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {DAYS.map((day) => {
            const dayItems = schedules.filter((s) => Number(s.day_of_week) === day.value);
            if (filterDay && Number(filterDay) !== day.value) return null;
            return (
              <div key={day.value} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <CalendarDays className="w-4 h-4 text-blue-600" />
                    <span>{day.label}</span>
                  </h4>
                  <span className="text-[11px] font-bold text-slate-400">{dayItems.length} sesi</span>
                </div>
                {dayItems.length === 0 ? (
                  <p className="text-xs text-slate-400 italic py-4 text-center">Tidak ada jadwal</p>
                ) : (
                  <div className="space-y-2">
                    {dayItems.map((item) => (
                      <div key={item.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-blue-700 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {item.start_time} - {item.end_time}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteSchedule(item.id)}
                            className="text-rose-500 hover:bg-rose-50 p-1 rounded cursor-pointer"
                            title="Hapus jadwal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="font-bold text-slate-900">{item.subject_name}</p>
                        <p className="text-slate-600 font-medium">
                          {item.class_name} {item.teacher_name ? `• ${item.teacher_name}` : ''}
                        </p>
                        {item.room_location && (
                          <p className="text-[11px] text-slate-500 flex items-center gap-1">
                            <MapPin className="w-3 h-3" /> {item.room_location}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal isOpen={modalOpen} onClose={() => setModalOpen(false)} title="Tambah Jadwal Pelajaran">
        <form onSubmit={handleCreateSchedule} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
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
                <option value="">Pilih Mapel</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
          </div>

          {user?.roleName !== 'guru' && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Guru Pengampu</label>
              <select
                value={form.teacher_id}
                onChange={(e) => setForm({ ...form, teacher_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">Opsional / Pilih Guru</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>{t.full_name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Hari *</label>
              <select
                value={form.day_of_week}
                onChange={(e) => setForm({ ...form, day_of_week: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                {DAYS.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jam Mulai *</label>
              <input
                type="time"
                required
                value={form.start_time}
                onChange={(e) => setForm({ ...form, start_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jam Selesai *</label>
              <input
                type="time"
                required
                value={form.end_time}
                onChange={(e) => setForm({ ...form, end_time: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Ruang / Lokasi (Opsional)</label>
            <input
              type="text"
              value={form.room_location}
              onChange={(e) => setForm({ ...form, room_location: e.target.value })}
              placeholder="Contoh: Ruang Teori 04 / Lab Komputer 1"
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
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
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Jadwal'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
