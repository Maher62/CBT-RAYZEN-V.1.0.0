import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { ActiveAnnouncementsBanner } from '../../components/common/ActiveAnnouncementsBanner';
import { StudentProfileData, StudentExamHistoryItem } from '../../types';
import {
  GraduationCap,
  CalendarCheck,
  Clock,
  PlayCircle,
  AlertCircle,
  FileText,
  History,
  UserCircle2,
  Lock,
  CheckCircle2,
  KeyRound,
  DoorOpen,
  Award
} from 'lucide-react';

type StudentTab = 'overview' | 'history' | 'profile';

export const StudentDashboard: React.FC<{ onNavigate: (view: string) => void }> = ({ onNavigate }) => {
  const { user, refreshUser } = useAuth();
  const { applicationName, schoolName } = useAppSettings();
  const { success: toastSuccess, error: toastError } = useToast();

  const [tab, setTab] = useState<StudentTab>('overview');
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [profile, setProfile] = useState<StudentProfileData | null>(null);
  const [history, setHistory] = useState<StudentExamHistoryItem[]>([]);

  // Self-service password change modal
  const [isPassModalOpen, setIsPassModalOpen] = useState(false);
  const [passForm, setPassForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [savingPass, setSavingPass] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const [schedData, profData, histData] = await Promise.all([
          api.getExamSchedules().catch(() => []),
          api.getStudentProfile().catch(() => null),
          api.getStudentExamHistory().catch(() => [])
        ]);
        setSchedules(schedData);
        setProfile(profData);
        setHistory(histData);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passForm.newPassword.length < 8) {
      toastError('Kata Sandi Terlalu Pendek', 'Kata sandi baru minimal 8 karakter dengan kombinasi huruf besar, huruf kecil, dan angka.');
      return;
    }
    if (passForm.newPassword !== passForm.confirmPassword) {
      toastError('Konfirmasi Tidak Cocok', 'Kata sandi baru dan konfirmasi tidak sama.');
      return;
    }
    setSavingPass(true);
    try {
      await api.changePassword(passForm.currentPassword, passForm.newPassword);
      toastSuccess('Kata Sandi Diperbarui', 'Kata sandi akun CBT Anda berhasil diperbarui.');
      setPassForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setIsPassModalOpen(false);
      await refreshUser();
    } catch (err: unknown) {
      toastError('Gagal Mengubah Kata Sandi', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPass(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Portal Peserta Didik" subtitle="Memuat jadwal, profil, dan riwayat ujian Anda..." />
        <LoadingSkeleton count={3} height="h-28" />
      </div>
    );
  }

  const completedCount = history.filter((h) => h.session_status === 'SUBMITTED').length;
  const releasedCount = history.filter((h) => h.result_status === 'DIRILIS').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Portal Asesmen Peserta Didik"
        subtitle={`Selamat datang di ${applicationName} • ${schoolName}`}
        breadcrumb={['Home', 'Peserta']}
      />

      {/* Student Identity Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 p-6 text-white border border-slate-800 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-96 bg-cyan-500/10 blur-3xl pointer-events-none" />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600 to-cyan-500 flex items-center justify-center text-white text-xl font-bold shadow-lg shadow-cyan-500/20 ring-2 ring-white/10">
              {user?.fullName?.charAt(0) || 'S'}
            </div>
            <div>
              <span className="text-[11px] font-bold text-cyan-400 tracking-wider uppercase">
                Peserta Ujian Resmi {profile?.participant_number ? `• ${profile.participant_number}` : ''}
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-white">{user?.fullName}</h2>
              <p className="text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Username: <b className="font-mono text-cyan-300">{user?.username}</b>
                </span>
                {profile?.class_name && (
                  <span>
                    Kelas: <b className="text-white">{profile.class_name}</b>
                  </span>
                )}
                {profile?.room_name && (
                  <span>
                    Ruang: <b className="text-emerald-300">{profile.room_name}</b>
                  </span>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1.5 rounded-xl bg-white/10 text-xs font-semibold border border-white/10 flex items-center gap-1.5">
              <GraduationCap className="w-4 h-4 text-cyan-400" />
              <span>{schoolName}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Active Exam Announcements */}
      <ActiveAnnouncementsBanner />

      {/* Student Portal Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'overview' as StudentTab, label: `Jadwal Ujian (${schedules.length})`, icon: CalendarCheck },
          { id: 'history' as StudentTab, label: `Riwayat & Hasil (${history.length})`, icon: History },
          { id: 'profile' as StudentTab, label: 'Profil & Kartu Ruang', icon: UserCircle2 }
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                active
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW & AVAILABLE EXAMS */}
      {tab === 'overview' && (
        <div className="space-y-5">
          {/* Exam Guidelines Callout */}
          <div className="p-4 rounded-xl bg-blue-50/80 border border-blue-200/80 text-blue-950 text-xs flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <h4 className="font-bold text-blue-900">Petunjuk Pelaksanaan Asesmen:</h4>
              <p className="mt-1 leading-relaxed text-blue-800">
                Pastikan Anda telah menerima <b>Token Ujian 6 Karakter</b> dari Pengawas Ruang Lab. Waktu pengerjaan akan otomatis berjalan setelah Anda menekan tombol Mulai Ujian. Jangan keluar dari jendela browser atau berpindah tab agar sesi ujian tidak terkunci oleh sistem.
              </p>
            </div>
          </div>

          {/* Available Exam Schedules for Student */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Daftar Asesmen Tersedia</h3>
                <p className="text-xs text-slate-500">Pilih paket ujian untuk memasukkan token dan memulai pengerjaan</p>
              </div>
              <button
                onClick={() => onNavigate('student-portal')}
                className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
              >
                <span>Buka Ruang Ujian</span> &rarr;
              </button>
            </div>

            {schedules.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">Tidak ada jadwal ujian aktif untuk kelas Anda saat ini.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {schedules.map((sched) => (
                  <div
                    key={sched.id}
                    className="p-5 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-white hover:shadow-md transition-all flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] font-mono font-bold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded">
                          {sched.code}
                        </span>
                        <Badge variant="success">Tersedia</Badge>
                      </div>
                      <h4 className="text-base font-bold text-slate-900">{sched.title}</h4>
                      <div className="space-y-1 mt-2 text-xs text-slate-600">
                        <p className="flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-slate-400" />
                          <span>Mata Pelajaran: <b>{sched.subject_name}</b></span>
                        </p>
                        <p className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>Alokasi Durasi: <b>{sched.duration_minutes} Menit</b></span>
                        </p>
                        <p className="flex items-center gap-1.5">
                          <CalendarCheck className="w-3.5 h-3.5 text-slate-400" />
                          <span>Tahun Ajaran: <b>{sched.academic_year_name}</b></span>
                        </p>
                      </div>
                    </div>

                    <div className="mt-5 pt-4 border-t border-slate-200/80 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 font-medium">Memerlukan Token Pengawas</span>
                      <button
                        onClick={() => onNavigate('student-portal')}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
                      >
                        <PlayCircle className="w-4 h-4" />
                        <span>Masuk Ruang Ujian</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: EXAM HISTORY & RESULTS (STRICTLY RESPECTS show_results) */}
      {tab === 'history' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">Riwayat &amp; Hasil Ujian Saya</h3>
              <p className="text-xs text-slate-500">
                Nilai akhir hanya ditampilkan apabila sekolah mengaktifkan rilis hasil pada jadwal ujian terkait.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <Badge variant="cyan">{completedCount} Selesai</Badge>
              <Badge variant="success">{releasedCount} Nilai Dirilis</Badge>
            </div>
          </div>

          {history.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-xs space-y-2">
              <Award className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="font-bold text-slate-700">Belum Ada Riwayat Ujian</p>
              <p>Riwayat pengerjaan ujian Anda akan tampil otomatis setelah Anda mengikuti asesmen.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {history.map((item) => (
                <div
                  key={item.session_id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded">
                        {item.schedule_code}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">{item.subject_name}</span>
                      <span className="text-slate-300">&bull;</span>
                      <span className="text-xs text-slate-500">{item.academic_year_name}</span>
                    </div>
                    <h4 className="text-sm font-bold text-slate-900">{item.schedule_title}</h4>
                    <p className="text-[11px] text-slate-500">
                      Status Sesi:{' '}
                      <strong className="text-slate-700">
                        {item.session_status === 'SUBMITTED'
                          ? item.auto_submitted
                            ? 'Selesai (Auto-Submit)'
                            : 'Selesai Diserahkan'
                          : item.session_status}
                      </strong>
                      {item.finished_at && (
                        <> &bull; Selesai: {new Date(item.finished_at).toLocaleString('id-ID')}</>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {item.result_status === 'DIRILIS' && item.total_score !== null ? (
                      <div className="flex items-center gap-3 bg-white border border-slate-200 rounded-xl px-4 py-2.5">
                        <div className="text-right">
                          <span className="text-[10px] font-bold uppercase text-slate-400 block">Nilai Akhir</span>
                          <span className="text-xl font-black font-mono text-slate-900 tabular-nums">
                            {item.total_score.toFixed(1)}
                          </span>
                          <span className="text-[10px] text-slate-400 block">KKM {item.kkm}</span>
                        </div>
                        <Badge variant={item.is_passed ? 'success' : 'warning'}>
                          <span className="inline-flex items-center gap-1">
                            {item.is_passed && <CheckCircle2 className="w-3 h-3" />}
                            {item.is_passed ? 'TUNTAS' : 'REMEDIAL'}
                          </span>
                        </Badge>
                      </div>
                    ) : item.result_status === 'MENUNGGU_RILIS' ? (
                      <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        <span>Menunggu Rilis Nilai oleh Sekolah</span>
                      </div>
                    ) : (
                      <Badge variant="neutral">Belum Selesai</Badge>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: STUDENT PROFILE & ROOM/SESSION INFO */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <UserCircle2 className="w-4 h-4 text-blue-600" />
                <span>Identitas Peserta Didik</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsPassModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                <span>Ganti Kata Sandi</span>
              </button>
            </div>
            {profile ? (
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-slate-400">Nama Lengkap</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">{profile.full_name}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Username Login</dt>
                  <dd className="font-mono font-bold text-blue-700 mt-0.5">{profile.username}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">NIS</dt>
                  <dd className="font-mono font-semibold text-slate-800 mt-0.5">{profile.nis}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">NISN</dt>
                  <dd className="font-mono font-semibold text-slate-800 mt-0.5">{profile.nisn || '-'}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Kelas / Rombel</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">{profile.class_name}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Kompetensi Keahlian</dt>
                  <dd className="font-semibold text-slate-800 mt-0.5">{profile.department_name}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-slate-400">Data profil peserta tidak tersedia.</p>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
            <div className="pb-3 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <DoorOpen className="w-4 h-4 text-emerald-600" />
                <span>Penempatan Ruang &amp; Sesi Ujian</span>
              </h3>
            </div>
            {profile ? (
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-slate-400">Nomor Peserta</dt>
                  <dd className="font-mono font-black text-blue-700 text-sm mt-0.5">
                    {profile.participant_number || 'Belum Ditetapkan'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Tahun Pelajaran</dt>
                  <dd className="font-semibold text-slate-800 mt-0.5">{profile.academic_year_name || '-'}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Ruang Ujian</dt>
                  <dd className="font-bold text-slate-900 mt-0.5">{profile.room_name || 'Belum Ditetapkan'}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Nomor Kursi / Komputer</dt>
                  <dd className="font-mono font-bold text-slate-800 mt-0.5">
                    {profile.seat_number ? `Kursi #${profile.seat_number}` : '-'}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-400">Sesi &amp; Waktu Ujian</dt>
                  <dd className="font-semibold text-slate-800 mt-0.5">
                    {profile.session_name
                      ? `${profile.session_name}${profile.session_time ? ` (${profile.session_time})` : ''}`
                      : 'Belum Ditetapkan'}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-slate-400">Informasi ruang dan sesi belum tersedia.</p>
            )}
          </div>
        </div>
      )}

      {/* Self-Service Change Password Modal */}
      <Modal isOpen={isPassModalOpen} onClose={() => setIsPassModalOpen(false)} title="Ganti Kata Sandi Akun CBT" maxWidth="sm">
        <form onSubmit={handleChangePassword} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kata Sandi Saat Ini *</label>
            <input
              type="password"
              required
              value={passForm.currentPassword}
              onChange={(e) => setPassForm({ ...passForm, currentPassword: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Kata Sandi Baru *</label>
            <input
              type="password"
              required
              value={passForm.newPassword}
              onChange={(e) => setPassForm({ ...passForm, newPassword: e.target.value })}
              placeholder="Minimal 8 karakter (A-Z, a-z, 0-9)"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">Konfirmasi Kata Sandi Baru *</label>
            <input
              type="password"
              required
              value={passForm.confirmPassword}
              onChange={(e) => setPassForm({ ...passForm, confirmPassword: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsPassModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingPass}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
            >
              {savingPass ? 'Menyimpan...' : 'Simpan Kata Sandi'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
