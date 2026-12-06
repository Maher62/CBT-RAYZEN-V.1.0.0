import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import { LearningMaterialItem, LearningAssignmentItem, StudentProfileData } from '../../types';
import {
  BookOpen,
  ClipboardList,
  CalendarDays,
  Award,
  CheckCircle2,
  Clock,
  Paperclip,
  Download,
  ExternalLink,
  Video,
  MessageSquareText,
  UserCircle,
  Lock,
  Send
} from 'lucide-react';

export type StudentElearningSection =
  | 'dashboard'
  | 'schedules'
  | 'materials'
  | 'assignments'
  | 'calendar'
  | 'grades'
  | 'attendance'
  | 'notes'
  | 'profile';

interface Props {
  section: StudentElearningSection;
  onNavigate?: (view: string) => void;
}

const DAY_NAMES: Record<number, string> = {
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
  7: 'Minggu'
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file lampiran.'));
    reader.readAsDataURL(file);
  });
}

export const StudentElearningView: React.FC<Props> = ({ section, onNavigate }) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [disabledMessage, setDisabledMessage] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<any | null>(null);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [materials, setMaterials] = useState<LearningMaterialItem[]>([]);
  const [assignments, setAssignments] = useState<LearningAssignmentItem[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<any[]>([]);
  const [gradesData, setGradesData] = useState<any | null>(null);
  const [attendanceData, setAttendanceData] = useState<any | null>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [profile, setProfile] = useState<StudentProfileData | null>(null);

  // Filters & interactive modals
  const now = new Date();
  const [attYear, setAttYear] = useState(now.getFullYear());
  const [attMonth, setAttMonth] = useState(now.getMonth() + 1);
  const [readingMaterial, setReadingMaterial] = useState<LearningMaterialItem | null>(null);
  const [submittingAssignment, setSubmittingAssignment] = useState<LearningAssignmentItem | null>(null);
  const [submitForm, setSubmitForm] = useState({ answer_text: '', submission_url: '' });
  const [submitFile, setSubmitFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Password form on Profile
  const [pwForm, setPwForm] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' });
  const [savingPw, setSavingPw] = useState(false);

  const loadSection = async () => {
    try {
      setLoading(true);
      setDisabledMessage(null);
      if (section === 'dashboard') {
        setDashboard(await api.getStudentLearningDashboard());
      } else if (section === 'schedules') {
        setSchedules(await api.getStudentLearningSchedules());
      } else if (section === 'materials') {
        setMaterials(await api.getStudentLearningMaterials());
      } else if (section === 'assignments') {
        setAssignments(await api.getStudentLearningAssignments());
      } else if (section === 'calendar') {
        const cal = await api.getStudentLearningCalendar();
        setCalendarEvents(cal.events || []);
      } else if (section === 'grades') {
        setGradesData(await api.getStudentReleasedGrades());
      } else if (section === 'attendance') {
        setAttendanceData(await api.getStudentAttendance(attYear, attMonth));
      } else if (section === 'notes') {
        setNotes(await api.getStudentLearningNotes());
      } else if (section === 'profile') {
        setProfile(await api.getStudentProfile());
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('dinonaktifkan')) {
        setDisabledMessage(msg);
      } else {
        toastError('Gagal Memuat Data Belajar', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSection();
  }, [section, attYear, attMonth]);

  const handleOpenMaterial = async (m: LearningMaterialItem) => {
    setReadingMaterial(m);
    if (!m.is_read) {
      try {
        await api.markMaterialRead(m.id);
        setMaterials((prev) => prev.map((item) => (item.id === m.id ? { ...item, is_read: true } : item)));
      } catch {
        // non-blocking
      }
    }
  };

  const handleOpenSubmit = (a: LearningAssignmentItem) => {
    setSubmittingAssignment(a);
    setSubmitFile(null);
    setSubmitForm({
      answer_text: a.my_submission?.answer_text || '',
      submission_url: a.my_submission?.submission_url || ''
    });
  };

  const handleSubmitAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submittingAssignment) return;
    setSubmitting(true);
    try {
      let attachment: { filename: string; base64Data: string } | null = null;
      if (submitFile) {
        attachment = { filename: submitFile.name, base64Data: await readFileAsBase64(submitFile) };
      }
      await api.submitAssignment(submittingAssignment.id, {
        answer_text: submitForm.answer_text.trim() || null,
        submission_url: submitForm.submission_url.trim() || null,
        attachment
      });
      toastSuccess('Tugas Dikumpulkan', `Jawaban untuk "${submittingAssignment.title}" berhasil dikirim.`);
      setSubmittingAssignment(null);
      await loadSection();
    } catch (err: unknown) {
      toastError('Gagal Mengumpulkan Tugas', err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      toastError('Konfirmasi Tidak Cocok', 'Kata sandi baru dan konfirmasi harus sama.');
      return;
    }
    setSavingPw(true);
    try {
      await api.changePassword(pwForm.oldPassword, pwForm.newPassword);
      setPwForm({ oldPassword: '', newPassword: '', confirmPassword: '' });
      toastSuccess('Kata Sandi Diperbarui', 'Kata sandi akun Anda berhasil diubah.');
    } catch (err: unknown) {
      toastError('Gagal Mengubah Sandi', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPw(false);
    }
  };

  if (disabledMessage) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center space-y-2 max-w-xl mx-auto mt-8">
        <Lock className="w-8 h-8 text-amber-600 mx-auto" />
        <h3 className="text-base font-bold text-amber-950">E-Learning Sedang Tidak Aktif</h3>
        <p className="text-xs text-amber-800">{disabledMessage}</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="E-Learning Siswa" subtitle="Memuat informasi pembelajaran..." />
        <LoadingSkeleton count={4} height="h-24" />
      </div>
    );
  }

  // 1. DASHBOARD BELAJAR
  if (section === 'dashboard' && dashboard) {
    const sum = dashboard.summary || {};
    return (
      <div className="space-y-6">
        <PageHeader
          title="Dashboard Belajar"
          subtitle={`${dashboard.module_name || 'E-Learning Sekolah'} • Ringkasan jadwal hari ini, materi terbaru, tugas, dan kehadiran`}
          breadcrumb={['E-Learning Saya', 'Dashboard Belajar']}
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onNavigate?.('sel-materials')}
            className="text-left bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs hover:border-blue-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Materi Tersedia</span>
              <BookOpen className="w-4 h-4 text-indigo-600" />
            </div>
            <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">{sum.total_materials ?? 0}</p>
            <span className="text-[11px] text-emerald-700 font-semibold">{sum.read_materials ?? 0} sudah dibaca</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate?.('sel-assignments')}
            className="text-left bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs hover:border-amber-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Tugas Belum Kumpul</span>
              <ClipboardList className="w-4 h-4 text-amber-600" />
            </div>
            <p className="text-2xl font-black text-amber-600 mt-1 tabular-nums">{sum.unsubmitted_assignments ?? 0}</p>
            <span className="text-[11px] text-slate-500">{sum.graded_assignments ?? 0} sudah dinilai</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate?.('sel-grades')}
            className="text-left bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs hover:border-emerald-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Nilai Dirilis</span>
              <Award className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-2xl font-black text-emerald-700 mt-1 tabular-nums">{sum.released_grades_count ?? 0}</p>
            <span className="text-[11px] text-slate-500">Catatan guru: {sum.visible_notes_count ?? 0}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate?.('sel-attendance')}
            className="text-left bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs hover:border-cyan-300 transition-all cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>Kehadiran Bulan Ini</span>
              <CheckCircle2 className="w-4 h-4 text-cyan-600" />
            </div>
            <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
              {sum.attendance?.attendance_percent ?? 0}%
            </p>
            <span className="text-[11px] text-slate-500">Hadir {sum.attendance?.HADIR ?? 0} hari</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-blue-600" />
              <span>Jadwal Hari Ini ({DAY_NAMES[dashboard.today_day_of_week] || ''})</span>
            </h4>
            {(dashboard.today_schedules || []).length === 0 ? (
              <p className="text-slate-400 italic py-4 text-center">Tidak ada jadwal pelajaran terdaftar hari ini.</p>
            ) : (
              <div className="space-y-2">
                {dashboard.today_schedules.map((sch: any) => (
                  <div key={sch.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <div>
                      <p className="font-bold text-slate-900">{sch.subject_name}</p>
                      <p className="text-[11px] text-slate-500">{sch.teacher_name || '-'}</p>
                    </div>
                    <span className="font-mono font-bold text-blue-700">{sch.start_time} - {sch.end_time}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3">
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              <span>Tenggat Tugas Mendatang</span>
            </h4>
            {(dashboard.upcoming_deadlines || []).length === 0 ? (
              (dashboard.summary?.total_assignments || 0) === 0 ? (
                <p className="text-slate-400 italic py-4 text-center">Belum ada tugas yang diterbitkan untuk kelas Anda.</p>
              ) : (
                <p className="text-emerald-700 font-semibold py-4 text-center">Semua tugas yang diterbitkan sudah dikumpulkan!</p>
              )
            ) : (
              <div className="space-y-2">
                {dashboard.upcoming_deadlines.map((a: any) => (
                  <div key={a.id} className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/80 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{a.title}</p>
                      <p className="text-[11px] text-slate-600">{a.subject_name}</p>
                    </div>
                    <span className="font-mono text-[11px] font-bold text-amber-800 shrink-0">
                      {new Date(a.due_at).toLocaleDateString('id-ID')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 2. JADWAL PELAJARAN
  if (section === 'schedules') {
    return (
      <div className="space-y-6">
        <PageHeader title="Jadwal Pelajaran" subtitle="Jadwal pelajaran mingguan kelas Anda" breadcrumb={['E-Learning Saya', 'Jadwal Pelajaran']} />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((day) => {
            const list = schedules.filter((s) => Number(s.day_of_week) === day);
            return (
              <div key={day} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-2.5 text-xs">
                <h4 className="text-sm font-black text-slate-900 border-b border-slate-100 pb-2">{DAY_NAMES[day]}</h4>
                {list.length === 0 ? (
                  <p className="text-slate-400 italic text-center py-3">Tidak ada jadwal</p>
                ) : (
                  list.map((item) => (
                    <div key={item.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-0.5">
                      <span className="font-mono font-bold text-blue-700">{item.start_time} - {item.end_time}</span>
                      <p className="font-bold text-slate-900">{item.subject_name}</p>
                      <p className="text-[11px] text-slate-500">{item.teacher_name || '-'} {item.room_location ? `• ${item.room_location}` : ''}</p>
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 3. MATERI PEMBELAJARAN
  if (section === 'materials') {
    return (
      <div className="space-y-6">
        <PageHeader title="Materi Pembelajaran" subtitle="Baca modul ajar dan unduh lampiran dari guru mata pelajaran Anda" breadcrumb={['E-Learning Saya', 'Materi Pembelajaran']} />
        {materials.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
            Belum ada materi pembelajaran yang diterbitkan untuk kelas Anda.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {materials.map((m) => (
              <div key={m.id} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between gap-3 text-xs">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold text-[10px]">{m.category}</span>
                    {m.is_read ? (
                      <span className="text-[10px] font-bold text-emerald-700 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Sudah Dibaca
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-blue-600">Materi Baru</span>
                    )}
                  </div>
                  <h4 className="text-sm font-black text-slate-900">{m.title}</h4>
                  <p className="text-slate-600 font-medium">{m.subject_name} &bull; {m.teacher_name}</p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="text-[11px] text-slate-400">{m.attachments?.length || 0} lampiran</span>
                  <button
                    type="button"
                    onClick={() => handleOpenMaterial(m)}
                    className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                  >
                    Buka Materi
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <Modal isOpen={Boolean(readingMaterial)} onClose={() => setReadingMaterial(null)} title={readingMaterial?.title || 'Materi'} maxWidth="lg">
          {readingMaterial && (
            <div className="space-y-4 text-xs">
              <div className="text-slate-500 font-semibold">
                {readingMaterial.subject_name} &bull; Topik: {readingMaterial.topic} &bull; Guru: {readingMaterial.teacher_name}
              </div>
              <div
                className="prose prose-sm max-w-none bg-slate-50 border border-slate-200 rounded-xl p-4 whitespace-pre-wrap"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(readingMaterial.content_html || 'Tidak ada teks materi.') }}
              />
              {(readingMaterial.video_url || readingMaterial.external_url) && (
                <div className="flex flex-wrap gap-2">
                  {readingMaterial.video_url && (
                    <a href={readingMaterial.video_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-bold">
                      <Video className="w-3.5 h-3.5" /> Tonton Video
                    </a>
                  )}
                  {readingMaterial.external_url && (
                    <a href={readingMaterial.external_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                      <ExternalLink className="w-3.5 h-3.5" /> Buka Tautan Referensi
                    </a>
                  )}
                </div>
              )}
              {readingMaterial.attachments?.length > 0 && (
                <div className="space-y-1.5">
                  <p className="font-bold text-slate-700">Lampiran Berkas:</p>
                  <div className="flex flex-wrap gap-2">
                    {readingMaterial.attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => api.downloadPrivateElearningFile(att.id, att.original_filename)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold cursor-pointer"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>{att.original_filename}</span>
                        <Download className="w-3.5 h-3.5 text-blue-600" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Modal>
      </div>
    );
  }

  // 4. TUGAS SAYA
  if (section === 'assignments') {
    return (
      <div className="space-y-6">
        <PageHeader title="Tugas Saya" subtitle="Lihat instruksi tugas, kumpulkan jawaban, dan pantau hasil penilaian guru" breadcrumb={['E-Learning Saya', 'Tugas Saya']} />
        {assignments.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
            Belum ada tugas aktif untuk kelas Anda.
          </div>
        ) : (
          <div className="space-y-4">
            {assignments.map((a) => {
              const sub = a.my_submission;
              return (
                <div key={a.id} className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-bold text-[10px]">{a.subject_name} &bull; {a.assignment_type}</span>
                      <h4 className="text-sm font-black text-slate-900 mt-1">{a.title}</h4>
                      <p className="text-[11px] text-slate-500">
                        Guru: {a.teacher_name} &bull; Tenggat: <strong>{new Date(a.due_at).toLocaleString('id-ID')}</strong>
                      </p>
                    </div>
                    {sub ? (
                      <span className={`px-2.5 py-1 rounded-lg font-bold text-[11px] ${sub.status === 'GRADED' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-blue-50 text-blue-700 border border-blue-200'}`}>
                        {sub.status === 'GRADED' ? 'Sudah Dinilai' : sub.status === 'REVISION_REQUESTED' ? 'Perlu Revisi' : 'Sudah Dikumpulkan'}
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[11px]">
                        Belum Dikumpulkan
                      </span>
                    )}
                  </div>

                  {a.description && <p className="text-slate-700 whitespace-pre-wrap">{a.description}</p>}

                  {a.attachments?.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {a.attachments.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => api.downloadPrivateElearningFile(att.id, att.original_filename)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold cursor-pointer"
                        >
                          <Paperclip className="w-3 h-3" /> {att.original_filename} <Download className="w-3 h-3 text-blue-600" />
                        </button>
                      ))}
                    </div>
                  )}

                  {sub && (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                      <p className="font-bold text-slate-700">
                        Pengumpulan Anda ({new Date(sub.submitted_at).toLocaleString('id-ID')}):
                      </p>
                      {sub.status === 'GRADED' && !sub.grade_hidden && sub.score !== null && (
                        <p className="text-emerald-700 font-black text-sm">Nilai: {sub.score} / {a.max_score}</p>
                      )}
                      {sub.grade_hidden && (
                        <p className="text-slate-500 italic">Nilai sedang menunggu dirilis oleh guru.</p>
                      )}
                      {sub.feedback && <p className="text-slate-700">Umpan balik guru: <strong>{sub.feedback}</strong></p>}
                    </div>
                  )}

                  <div className="flex justify-end pt-2 border-t border-slate-100">
                    {(!sub || Number(a.allow_resubmit) === 1 || sub.status === 'REVISION_REQUESTED') && (
                      <button
                        type="button"
                        onClick={() => handleOpenSubmit(a)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{sub ? 'Kirim Ulang / Revisi' : 'Kumpulkan Tugas'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Modal isOpen={Boolean(submittingAssignment)} onClose={() => setSubmittingAssignment(null)} title={`Kumpulkan Tugas: ${submittingAssignment?.title || ''}`}>
          <form onSubmit={handleSubmitAssignment} className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Jawaban Teks</label>
              <textarea
                rows={4}
                value={submitForm.answer_text}
                onChange={(e) => setSubmitForm({ ...submitForm, answer_text: e.target.value })}
                placeholder="Tuliskan jawaban Anda di sini..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tautan URL (Opsional)</label>
              <input
                type="url"
                value={submitForm.submission_url}
                onChange={(e) => setSubmitForm({ ...submitForm, submission_url: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Unggah Berkas Jawaban (Opsional)</label>
              <input
                type="file"
                onChange={(e) => setSubmitFile(e.target.files?.[0] || null)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setSubmittingAssignment(null)} className="px-4 py-2 rounded-xl text-slate-600 font-semibold cursor-pointer">
                Batal
              </button>
              <button type="submit" disabled={submitting} className="px-5 py-2 rounded-xl bg-blue-600 text-white font-bold cursor-pointer disabled:opacity-50">
                {submitting ? 'Mengirim...' : 'Kirim Jawaban'}
              </button>
            </div>
          </form>
        </Modal>
      </div>
    );
  }

  // 5. JADWAL MATERI & TUGAS
  if (section === 'calendar') {
    return (
      <div className="space-y-6">
        <PageHeader title="Jadwal Materi & Tugas" subtitle="Agenda urutan materi baru dan tenggat pengumpulan tugas kelas Anda" breadcrumb={['E-Learning Saya', 'Jadwal Materi & Tugas']} />
        {calendarEvents.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">Belum ada agenda pembelajaran.</div>
        ) : (
          <div className="space-y-3 text-xs">
            {calendarEvents.map((ev, i) => (
              <div key={`${ev.type}_${ev.id}_${i}`} className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between gap-3">
                <div>
                  <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${ev.type === 'ASSIGNMENT' ? 'bg-amber-100 text-amber-800' : 'bg-indigo-100 text-indigo-800'}`}>
                    {ev.type === 'ASSIGNMENT' ? 'TENGGAT TUGAS' : 'MATERI'}
                  </span>
                  <p className="font-bold text-slate-900 text-sm mt-1">{ev.title}</p>
                  <p className="text-slate-500">{ev.subject_name} &bull; {ev.teacher_name}</p>
                </div>
                <span className="font-mono font-bold text-slate-800">{ev.event_date ? new Date(ev.event_date).toLocaleString('id-ID') : '-'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 6. NILAI SAYA
  if (section === 'grades') {
    const summary = gradesData?.subjectSummary || [];
    const entries = gradesData?.gradeEntries || [];
    const asgGrades = gradesData?.assignmentGrades || [];
    return (
      <div className="space-y-6">
        <PageHeader title="Nilai Saya" subtitle="Rekap nilai harian, tugas, dan ujian resmi yang telah dirilis oleh guru" breadcrumb={['E-Learning Saya', 'Nilai Saya']} />

        {summary.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {summary.map((s: any) => (
              <div key={s.subject_id} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-1">
                <p className="font-bold text-slate-900 text-sm">{s.subject_name}</p>
                <div className="flex items-baseline justify-between">
                  <span className="text-2xl font-black text-blue-700 font-mono">{s.average}</span>
                  <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${s.is_passed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                    {s.is_passed ? 'TUNTAS' : 'PERLU PERBAIKAN'} (KKM {s.kkm})
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-x-auto">
          <div className="px-5 py-3.5 border-b border-slate-200 font-bold text-sm text-slate-900">Rincian Nilai Dirilis ({entries.length + asgGrades.length})</div>
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 text-left font-bold">Mata Pelajaran</th>
                <th className="px-4 py-2.5 text-left font-bold">Penilaian</th>
                <th className="px-4 py-2.5 text-center font-bold">Komponen</th>
                <th className="px-4 py-2.5 text-center font-bold">Skor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entries.map((e: any) => (
                <tr key={`g_${e.id}`}>
                  <td className="px-4 py-2.5 font-bold text-slate-900">{e.subject_name}</td>
                  <td className="px-4 py-2.5 text-slate-700">{e.title}</td>
                  <td className="px-4 py-2.5 text-center font-mono text-[11px]">{e.component_type}</td>
                  <td className="px-4 py-2.5 text-center font-mono font-black text-blue-700">{e.score}</td>
                </tr>
              ))}
              {asgGrades.map((a: any) => (
                <tr key={`a_${a.id}`}>
                  <td className="px-4 py-2.5 font-bold text-slate-900">{a.subject_name}</td>
                  <td className="px-4 py-2.5 text-slate-700">{a.title}</td>
                  <td className="px-4 py-2.5 text-center font-mono text-[11px]">TUGAS</td>
                  <td className="px-4 py-2.5 text-center font-mono font-black text-emerald-700">{a.score} / {a.max_score}</td>
                </tr>
              ))}
              {entries.length === 0 && asgGrades.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">Belum ada nilai yang dirilis.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 7. KEHADIRAN SAYA
  if (section === 'attendance') {
    const rec = attendanceData?.rows?.[0] || { HADIR: 0, TERLAMBAT: 0, IZIN: 0, SAKIT: 0, ALPA: 0, attendance_percent: 0, details: [] };
    return (
      <div className="space-y-6">
        <PageHeader title="Kehadiran Saya" subtitle="Rekap presensi bulanan dan riwayat kehadiran harian Anda" breadcrumb={['E-Learning Saya', 'Kehadiran Saya']} />
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center gap-3 text-xs">
          <select value={attMonth} onChange={(e) => setAttMonth(Number(e.target.value))} className="px-3 py-2 rounded-xl border border-slate-200 bg-white font-semibold">
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>Bulan {String(m).padStart(2, '0')}</option>
            ))}
          </select>
          <input type="number" value={attYear} onChange={(e) => setAttYear(Number(e.target.value) || now.getFullYear())} className="w-24 px-3 py-2 rounded-xl border border-slate-200 font-mono font-bold" />
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 text-center text-xs">
          {[
            { label: 'Hadir', val: rec.HADIR, color: 'text-emerald-700' },
            { label: 'Terlambat', val: rec.TERLAMBAT, color: 'text-amber-700' },
            { label: 'Izin', val: rec.IZIN, color: 'text-blue-700' },
            { label: 'Sakit', val: rec.SAKIT, color: 'text-indigo-700' },
            { label: 'Alpa', val: rec.ALPA, color: 'text-rose-700' },
            { label: 'Persentase', val: `${rec.attendance_percent}%`, color: 'text-slate-900' }
          ].map((k) => (
            <div key={k.label} className="bg-white rounded-2xl border border-slate-200 p-3.5">
              <span className="text-[11px] text-slate-500 font-semibold block">{k.label}</span>
              <span className={`text-xl font-black font-mono ${k.color}`}>{k.val}</span>
            </div>
          ))}
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 text-left font-bold">Tanggal</th>
                <th className="px-4 py-2.5 text-left font-bold">Status</th>
                <th className="px-4 py-2.5 text-left font-bold">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(rec.details || []).map((d: any, i: number) => (
                <tr key={i}>
                  <td className="px-4 py-2.5 font-mono">{d.attendance_date}</td>
                  <td className="px-4 py-2.5 font-bold">{d.status}</td>
                  <td className="px-4 py-2.5 text-slate-600">{d.notes || '-'}</td>
                </tr>
              ))}
              {(!rec.details || rec.details.length === 0) && (
                <tr><td colSpan={3} className="px-4 py-8 text-center text-slate-400">Belum ada catatan kehadiran pada bulan ini.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 8. CATATAN PEMBELAJARAN (ONLY STUDENT_VISIBLE)
  if (section === 'notes') {
    return (
      <div className="space-y-6">
        <PageHeader title="Catatan Pembelajaran" subtitle="Catatan perkembangan dan umpan balik resmi dari guru untuk Anda" breadcrumb={['E-Learning Saya', 'Catatan Pembelajaran']} />
        {notes.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500 space-y-2">
            <MessageSquareText className="w-8 h-8 text-slate-300 mx-auto" />
            <p>Belum ada catatan pembelajaran dari guru.</p>
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {notes.map((n) => (
              <div key={n.id} className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-900 text-sm">{n.title}</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px]">{n.category}</span>
                </div>
                <p className="text-slate-700 whitespace-pre-wrap">{n.content}</p>
                <p className="text-[11px] text-slate-500">Dari: {n.teacher_name} &bull; {n.note_date}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 9. PROFIL SAYA
  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="Profil Saya" subtitle="Identitas peserta didik dan pengaturan kata sandi akun" breadcrumb={['E-Learning Saya', 'Profil Saya']} />

      {profile && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs">
          <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-600/10 text-blue-700 flex items-center justify-center font-black text-lg">
              <UserCircle className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900">{profile.full_name}</h3>
              <p className="text-slate-500 font-mono">NIS: {profile.nis} {profile.nisn ? `• NISN: ${profile.nisn}` : ''}</p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Kelas</span>
              <span className="font-bold text-slate-900">{profile.class_name}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Program / Jurusan</span>
              <span className="font-bold text-slate-900">{profile.department_name}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Username Login</span>
              <span className="font-mono font-bold text-slate-900">{profile.username}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Nomor Peserta Ujian</span>
              <span className="font-mono font-bold text-blue-700">{profile.participant_number || '-'}</span>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={handleChangePassword} className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs">
        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-200 pb-3">
          <Lock className="w-4 h-4 text-blue-600" />
          <span>Ubah Kata Sandi Akun</span>
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kata Sandi Lama *</label>
            <input type="password" required value={pwForm.oldPassword} onChange={(e) => setPwForm({ ...pwForm, oldPassword: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kata Sandi Baru *</label>
            <input type="password" required minLength={8} value={pwForm.newPassword} onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Konfirmasi Sandi Baru *</label>
            <input type="password" required minLength={8} value={pwForm.confirmPassword} onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200" />
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={savingPw} className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50">
            {savingPw ? 'Menyimpan...' : 'Simpan Kata Sandi'}
          </button>
        </div>
      </form>
    </div>
  );
};
