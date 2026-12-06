import React, { useState, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { useAppSettings } from '../../context/AppSettingsContext';
import { Printer, ClipboardList, FileText, CheckCircle2, AlertCircle } from 'lucide-react';

interface ExamAttendanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  scheduleId: number;
}

interface AttendancePayload {
  schedule?: {
    id: number;
    title: string;
    code: string;
    start_time: string;
    end_time: string;
    duration_minutes: number;
    subject_name: string;
    academic_year_name: string;
    school_name: string;
    application_name?: string;
    application_short_name?: string;
    npsn?: string;
    address?: string;
    headmaster?: string;
    logo_url?: string;
    school_academic_year?: string;
    semester?: string;
    phone?: string;
    email?: string;
  };
  students: Array<{
    nis: string;
    nisn?: string | null;
    full_name: string;
    class_name: string;
    status: string;
    started_at: string | null;
    ip_address: string | null;
  }>;
}

export const ExamAttendanceModal: React.FC<ExamAttendanceModalProps> = ({
  isOpen,
  onClose,
  scheduleId
}) => {
  const { applicationName } = useAppSettings();
  const [activeTab, setActiveTab] = useState<'attendance' | 'berita_acara'>('attendance');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<AttendancePayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Editable Berita Acara fields for proctors before printing
  const [roomName, setRoomName] = useState('Lab Komputer 01');
  const [proctor1, setProctor1] = useState('Pengawas Ruang 1');
  const [proctor2, setProctor2] = useState('Proktor Lab TKA');
  const [proctorNote, setProctorNote] = useState('Pelaksanaan asesmen berlangsung dengan tertib, aman, lancar, dan seluruh sistem LAN CBT berfungsi optimal.');

  useEffect(() => {
    if (!isOpen || !scheduleId) return;

    let mounted = true;
    setLoading(true);
    setError(null);

    const token = localStorage.getItem('tka_smk_token') || '';
    fetch(`/api/print/attendance-list/${scheduleId}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Gagal memuat data`);
        return res.json();
      })
      .then((resData: AttendancePayload) => {
        if (mounted) {
          setData(resData);
        }
      })
      .catch((err: unknown) => {
        if (mounted) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [isOpen, scheduleId]);

  if (!isOpen) return null;

  const schedule = data?.schedule;
  const students = data?.students || [];

  const totalRegistered = students.length;
  const totalPresent = students.filter(
    (s) => s.status === 'SUBMITTED' || s.status === 'IN_PROGRESS' || s.started_at !== null
  ).length;
  const totalAbsent = Math.max(0, totalRegistered - totalPresent);

  const examDate = schedule?.start_time ? new Date(schedule.start_time) : new Date();
  const daysIndo = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const monthsIndo = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  const formattedDay = daysIndo[examDate.getDay()];
  const formattedDate = `${examDate.getDate()} ${monthsIndo[examDate.getMonth()]} ${examDate.getFullYear()}`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Dokumen Administrasi Ujian Resmi"
      maxWidth="4xl"
    >
      <div className="space-y-4 text-xs">
        {/* Navigation Tabs & Print Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-3 print:hidden">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('attendance')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl font-bold transition-all cursor-pointer text-xs ${
                activeTab === 'attendance'
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/20'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              <span>Daftar Hadir Peserta ({students.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('berita_acara')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl font-bold transition-all cursor-pointer text-xs ${
                activeTab === 'berita_acara'
                  ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/20'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>Berita Acara Pelaksanaan</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold shadow-sm transition-all cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-cyan-400" />
              <span>Cetak / Cetak PDF</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-500 space-y-2">
            <div className="w-6 h-6 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="font-semibold text-xs">Memuat data dokumen ujian...</p>
          </div>
        ) : error ? (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            <p className="font-bold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-rose-600" />
              <span>Gagal Memuat Dokumen</span>
            </p>
            <p className="mt-1">{error}</p>
          </div>
        ) : (
          <div className="max-h-[70vh] overflow-y-auto p-4 bg-white rounded-xl border border-slate-200 print:border-none print:p-0 print:max-h-none print:overflow-visible">
            {/* ========================================================= */}
            {/* TAB 1: DAFTAR HADIR PESERTA */}
            {/* ========================================================= */}
            {activeTab === 'attendance' && (
              <div className="space-y-4 text-slate-900 print:text-black">
                {/* Official Kop Surat */}
                <div className="flex items-center gap-4 border-b-2 border-slate-900 pb-3">
                  <div className="w-20 h-20 shrink-0 flex items-center justify-center p-1">
                    <img
                      src={schedule?.logo_url || '/logo-smk.png'}
                      alt="Logo Sekolah"
                      className="max-h-full max-w-full object-contain"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = '/logo-smk.png';
                      }}
                    />
                  </div>
                  <div className="text-center flex-1 leading-tight">
                    <h3 className="font-bold text-sm tracking-wide text-slate-700 uppercase">
                      DINAS PENDIDIKAN &bull; SATUAN PENDIDIKAN
                    </h3>
                    <h2 className="font-black text-lg text-blue-950 uppercase tracking-wider mt-0.5">
                      {schedule?.school_name || 'SATUAN PENDIDIKAN'}
                    </h2>
                    <p className="text-[11px] text-slate-600 font-medium mt-0.5">
                      {schedule?.address || '-'} &bull; NPSN: {schedule?.npsn || '-'}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Telp: {schedule?.phone || '-'} &bull; Email: {schedule?.email || '-'}
                    </p>
                  </div>
                </div>

                {/* Document Subtitle */}
                <div className="text-center py-1">
                  <h3 className="font-extrabold text-sm uppercase underline decoration-2 underline-offset-4 tracking-wider text-slate-900">
                    DAFTAR HADIR PESERTA &mdash; {schedule?.application_name || applicationName}
                  </h3>
                  <p className="text-xs font-semibold text-slate-600 mt-1">
                    TAHUN PELAJARAN {schedule?.school_academic_year || schedule?.academic_year_name || '2026/2027'} &bull; SEMESTER {schedule?.semester || 'Ganjil'}
                  </p>
                </div>

                {/* Exam Metadata Grid */}
                <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs print:bg-white print:border-slate-300">
                  <div className="grid grid-cols-3">
                    <span className="text-slate-500">Mata Pelajaran</span>
                    <span className="col-span-2 font-bold text-slate-900">: {schedule?.subject_name}</span>
                  </div>
                  <div className="grid grid-cols-3">
                    <span className="text-slate-500">Hari, Tanggal</span>
                    <span className="col-span-2 font-semibold text-slate-800">: {formattedDay}, {formattedDate}</span>
                  </div>
                  <div className="grid grid-cols-3">
                    <span className="text-slate-500">Paket Asesmen</span>
                    <span className="col-span-2 font-mono font-bold text-blue-800">: {schedule?.title}</span>
                  </div>
                  <div className="grid grid-cols-3">
                    <span className="text-slate-500">Alokasi Waktu</span>
                    <span className="col-span-2 font-semibold text-slate-800">: {schedule?.duration_minutes} Menit</span>
                  </div>
                  <div className="grid grid-cols-3">
                    <span className="text-slate-500">Kode Jadwal</span>
                    <span className="col-span-2 font-mono text-slate-700">: {schedule?.code}</span>
                  </div>
                  <div className="grid grid-cols-3">
                    <span className="text-slate-500">Ruang Ujian</span>
                    <span className="col-span-2 font-semibold text-slate-800">: {roomName}</span>
                  </div>
                </div>

                {/* Student Attendance Table */}
                <div className="border border-slate-300 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-slate-800 font-bold border-b border-slate-300">
                      <tr>
                        <th className="p-2 border-r border-slate-300 text-center w-10">No</th>
                        <th className="p-2 border-r border-slate-300 w-28">NIS / NISN</th>
                        <th className="p-2 border-r border-slate-300">Nama Lengkap Peserta Didik</th>
                        <th className="p-2 border-r border-slate-300 w-28">Kelas</th>
                        <th className="p-2 border-r border-slate-300 text-center w-28">Status Kehadiran</th>
                        <th className="p-2 text-center w-36" colSpan={2}>Tanda Tangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {students.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-4 text-center text-slate-400 italic">
                            Belum ada data peserta yang terdaftar pada jadwal ini.
                          </td>
                        </tr>
                      ) : (
                        students.map((s, idx) => {
                          const isOdd = idx % 2 === 0;
                          return (
                            <tr key={idx} className="hover:bg-slate-50">
                              <td className="p-2 border-r border-slate-200 text-center font-mono font-medium">{idx + 1}</td>
                              <td className="p-2 border-r border-slate-200 font-mono text-slate-800">
                                {s.nis} {s.nisn ? `/ ${s.nisn}` : ''}
                              </td>
                              <td className="p-2 border-r border-slate-200 font-bold text-slate-900">{s.full_name}</td>
                              <td className="p-2 border-r border-slate-200 text-slate-700">{s.class_name}</td>
                              <td className="p-2 border-r border-slate-200 text-center">
                                {s.status === 'SUBMITTED' ? (
                                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                    HADIR
                                  </span>
                                ) : s.status === 'IN_PROGRESS' ? (
                                  <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                                    AKTIF
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-medium text-slate-500">
                                    ...................
                                  </span>
                                )}
                              </td>
                              {/* Standard Alternating Signature Columns */}
                              <td className="p-2 border-r border-slate-200 text-left w-18 h-9 align-top font-mono text-[10px] text-slate-400">
                                {isOdd ? `${idx + 1}. ...........` : ''}
                              </td>
                              <td className="p-2 text-left w-18 h-9 align-top font-mono text-[10px] text-slate-400">
                                {!isOdd ? `${idx + 1}. ...........` : ''}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Signatures Footer */}
                <div className="pt-6 grid grid-cols-2 gap-8 text-xs break-inside-avoid">
                  <div className="text-center space-y-16">
                    <p className="font-semibold text-slate-700">
                      Mengetahui,<br />
                      Kepala Sekolah
                    </p>
                    <div>
                      <p className="font-bold underline text-slate-900">{schedule?.headmaster || 'Kepala Sekolah'}</p>
                      <p className="text-[10px] text-slate-500">NIP. ........................................</p>
                    </div>
                  </div>

                  <div className="text-center space-y-16">
                    <p className="font-semibold text-slate-700">
                      Tanggal: {formattedDate}<br />
                      Pengawas Ruang Ujian
                    </p>
                    <div>
                      <p className="font-bold underline text-slate-900">{proctor1}</p>
                      <p className="text-[10px] text-slate-500">NIP. ........................................</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================= */}
            {/* TAB 2: BERITA ACARA PELAKSANAAN */}
            {/* ========================================================= */}
            {activeTab === 'berita_acara' && (
              <div className="print-surface space-y-4 text-slate-900 print:text-black">
                {/* Official Kop Surat */}
                <div className="flex items-center gap-4 border-b-2 border-slate-900 pb-3">
                  <div className="w-20 h-20 shrink-0 flex items-center justify-center p-1">
                    <img
                      src={schedule?.logo_url || '/logo-smk.png'}
                      alt="Logo Sekolah"
                      className="max-h-full max-w-full object-contain"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = '/logo-smk.png';
                      }}
                    />
                  </div>
                  <div className="text-center flex-1 leading-tight">
                    <h3 className="font-bold text-sm tracking-wide text-slate-700 uppercase">
                      DINAS PENDIDIKAN &bull; SATUAN PENDIDIKAN
                    </h3>
                    <h2 className="font-black text-lg text-blue-950 uppercase tracking-wider mt-0.5">
                      {schedule?.school_name || 'SATUAN PENDIDIKAN'}
                    </h2>
                    <p className="text-[11px] text-slate-600 font-medium mt-0.5">
                      {schedule?.address || '-'} &bull; NPSN: {schedule?.npsn || '-'}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Telp: {schedule?.phone || '-'} &bull; Email: {schedule?.email || '-'}
                    </p>
                  </div>
                </div>

                {/* Title */}
                <div className="text-center py-1">
                  <h3 className="font-extrabold text-sm uppercase underline decoration-2 underline-offset-4 tracking-wider text-slate-900">
                    BERITA ACARA PELAKSANAAN &mdash; {schedule?.application_name || applicationName}
                  </h3>
                  <p className="text-xs font-semibold text-slate-600 mt-1">
                    TAHUN PELAJARAN {schedule?.school_academic_year || schedule?.academic_year_name || '2026/2027'}
                  </p>
                </div>

                {/* Formal Statement Body */}
                <div className="space-y-3 leading-relaxed text-slate-800 text-xs">
                  <p>
                    Pada hari ini <b>{formattedDay}</b>, tanggal <b>{formattedDate}</b>, di <b>{schedule?.school_name || 'Satuan Pendidikan'}</b>, telah dilaksanakan asesmen berbasis komputer melalui <b>{schedule?.application_name || applicationName}</b> untuk mata pelajaran:
                  </p>

                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500">1. Mata Pelajaran:</span>{' '}
                      <b>{schedule?.subject_name}</b>
                    </div>
                    <div>
                      <span className="text-slate-500">2. Paket Ujian:</span>{' '}
                      <b className="font-mono text-blue-800">{schedule?.title}</b>
                    </div>
                    <div>
                      <span className="text-slate-500">3. Kode Jadwal:</span>{' '}
                      <span className="font-mono font-bold">{schedule?.code}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">4. Alokasi Waktu:</span>{' '}
                      <b>{schedule?.duration_minutes} Menit</b>
                    </div>
                    <div>
                      <span className="text-slate-500">5. Ruangan Ujian:</span>{' '}
                      <input
                        type="text"
                        value={roomName}
                        onChange={(e) => setRoomName(e.target.value)}
                        className="px-2 py-0.5 rounded border border-slate-300 font-semibold text-xs inline-block ml-1 print:border-none print:p-0"
                      />
                    </div>
                    <div>
                      <span className="text-slate-500">6. Sesi Pelaksanaan:</span>{' '}
                      <b>Sesi 01 &bull; Mode Jaringan LAN Semi-Online</b>
                    </div>
                  </div>

                  <p className="font-semibold text-slate-900 pt-1">
                    Rekapitulasi Kehadiran Peserta Ujian:
                  </p>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 rounded-xl border border-slate-200 bg-white text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Peserta Terdaftar</span>
                      <span className="text-xl font-black text-slate-900 mt-1 block">{totalRegistered}</span>
                      <span className="text-[10px] text-slate-500">Orang Siswa</span>
                    </div>
                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 text-center">
                      <span className="text-[10px] uppercase font-bold text-emerald-600 block">Peserta Hadir</span>
                      <span className="text-xl font-black text-emerald-700 mt-1 block">{totalPresent}</span>
                      <span className="text-[10px] text-emerald-600">Mengikuti Ujian</span>
                    </div>
                    <div className="p-3 rounded-xl border border-rose-200 bg-rose-50/50 text-center">
                      <span className="text-[10px] uppercase font-bold text-rose-500 block">Tidak Hadir / Izin</span>
                      <span className="text-xl font-black text-rose-700 mt-1 block">{totalAbsent}</span>
                      <span className="text-[10px] text-rose-500">Siswa Absen</span>
                    </div>
                  </div>

                  {/* Notes / Incident Area */}
                  <div className="pt-2">
                    <label className="block font-bold text-slate-700 mb-1">
                      Catatan Selama Pelaksanaan Asesmen (Kejadian / Integritas Anti-Cheat / Gangguan Jaringan):
                    </label>
                    <textarea
                      rows={3}
                      value={proctorNote}
                      onChange={(e) => setProctorNote(e.target.value)}
                      className="w-full p-2.5 rounded-xl border border-slate-200 text-xs font-medium focus:outline-none focus:border-blue-500 print:border-slate-300"
                    />
                  </div>

                  <p className="text-[11px] text-slate-600 italic pt-1">
                    Demikian Berita Acara ini dibuat dengan sebenar-benarnya untuk dipergunakan sebagaimana mestinya.
                  </p>
                </div>

                {/* Signatures 3 Columns: Pengawas 1, Pengawas 2, Kepala Sekolah */}
                <div className="pt-6 grid grid-cols-3 gap-4 text-xs break-inside-avoid text-center">
                  <div className="space-y-14">
                    <div>
                      <p className="font-semibold text-slate-700">Pengawas Ruang I</p>
                    </div>
                    <div>
                      <input
                        type="text"
                        value={proctor1}
                        onChange={(e) => setProctor1(e.target.value)}
                        className="font-bold underline text-center border-b border-dashed border-slate-400 w-full text-xs print:border-none"
                      />
                      <p className="text-[10px] text-slate-500 mt-0.5">NIP. ........................................</p>
                    </div>
                  </div>

                  <div className="space-y-14">
                    <div>
                      <p className="font-semibold text-slate-700">Proktor / Pengawas II</p>
                    </div>
                    <div>
                      <input
                        type="text"
                        value={proctor2}
                        onChange={(e) => setProctor2(e.target.value)}
                        className="font-bold underline text-center border-b border-dashed border-slate-400 w-full text-xs print:border-none"
                      />
                      <p className="text-[10px] text-slate-500 mt-0.5">NIP. ........................................</p>
                    </div>
                  </div>

                  <div className="space-y-14">
                    <div>
                      <p className="font-semibold text-slate-700">Mengetahui,</p>
                      <p className="font-semibold text-slate-700">Kepala Sekolah</p>
                    </div>
                    <div>
                      <p className="font-bold underline text-slate-900">{schedule?.headmaster || 'Kepala Sekolah, S.Pd., M.T.'}</p>
                      <p className="text-[10px] text-slate-500 mt-0.5">NIP. ........................................</p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-slate-200 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
          >
            Tutup Dokumen
          </button>
        </div>
      </div>
    </Modal>
  );
};
