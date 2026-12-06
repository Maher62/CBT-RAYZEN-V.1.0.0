import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { useToast } from '../../context/ToastContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import {
  ClassItem,
  Department,
  ExamRoomItem,
  ExamScheduleItem,
  StudentCardItem,
  RoomSupervisorRosterResponse,
  ExamExecutionSummaryResponse
} from '../../types';
import { Printer, CreditCard, ClipboardList, FileText, DoorOpen, Users, BarChart3 } from 'lucide-react';

type PrintTab = 'cards' | 'attendance' | 'berita-acara' | 'room-cards' | 'room-supervisors' | 'execution-summary';

export const PrintCenterView: React.FC = () => {
  const { settings: school } = useAppSettings();
  const { error: toastError } = useToast();

  const [tab, setTab] = useState<PrintTab>('cards');
  const [loading, setLoading] = useState(true);

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [rooms, setRooms] = useState<ExamRoomItem[]>([]);

  // Filters
  const [filterClassId, setFilterClassId] = useState('');
  const [filterDeptId, setFilterDeptId] = useState('');
  const [selectedScheduleId, setSelectedScheduleId] = useState<number>(0);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');

  // Loaded printable datasets
  const [cards, setCards] = useState<StudentCardItem[]>([]);
  const [attendance, setAttendance] = useState<{ schedule?: any; students: any[] }>({ students: [] });
  const [roomRoster, setRoomRoster] = useState<RoomSupervisorRosterResponse | null>(null);
  const [execSummary, setExecSummary] = useState<ExamExecutionSummaryResponse | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);

  useEffect(() => {
    const init = async () => {
      try {
        setLoading(true);
        const [cls, depts, scheds, rms] = await Promise.all([
          api.getClasses().catch(() => []),
          api.getDepartments().catch(() => []),
          api.getExamSchedules().catch(() => []),
          api.getExamRooms().catch(() => [])
        ]);
        setClasses(cls);
        setDepartments(depts);
        setSchedules(scheds);
        setRooms(rms);
        if (scheds.length > 0) setSelectedScheduleId(scheds[0].id);
      } catch (err: unknown) {
        toastError('Gagal Memuat Master Cetak', err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    };
    init();
  }, []);

  useEffect(() => {
    if (loading) return;
    const loadDoc = async () => {
      setLoadingDoc(true);
      try {
        if (tab === 'cards' || tab === 'room-cards') {
          const data = await api.getStudentCards({
            classId: filterClassId ? Number(filterClassId) : undefined,
            departmentId: filterDeptId ? Number(filterDeptId) : undefined
          });
          setCards(data);
        } else if ((tab === 'attendance' || tab === 'berita-acara') && selectedScheduleId) {
          const data = await api.getAttendanceListByRoom(
            selectedScheduleId,
            selectedRoomId ? Number(selectedRoomId) : undefined
          );
          setAttendance(data);
        } else if (tab === 'room-supervisors') {
          const data = await api.getRoomSupervisorRoster();
          setRoomRoster(data);
        } else if (tab === 'execution-summary') {
          const data = await api.getExamExecutionSummary();
          setExecSummary(data);
        }
      } catch (err: unknown) {
        toastError('Gagal Memuat Dokumen', err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingDoc(false);
      }
    };
    loadDoc();
  }, [tab, filterClassId, filterDeptId, selectedScheduleId, selectedRoomId, loading]);

  const handlePrint = () => {
    window.print();
  };

  const selectedRoomObj = rooms.find((r) => r.id === Number(selectedRoomId));

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <PageHeader
          title="Pusat Cetak Administrasi Ujian"
          subtitle="Cetak Kartu Peserta, Daftar Hadir, Berita Acara Pelaksanaan, dan Kartu Meja berbasis data ruang & sesi aktual"
          breadcrumb={['Pelaksanaan Ujian', 'Cetak']}
          action={
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Dokumen</span>
            </button>
          }
        />

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 mb-4">
          {[
            { id: 'cards' as PrintTab, label: 'Kartu Peserta', icon: CreditCard },
            { id: 'attendance' as PrintTab, label: 'Daftar Hadir', icon: ClipboardList },
            { id: 'berita-acara' as PrintTab, label: 'Berita Acara', icon: FileText },
            { id: 'room-cards' as PrintTab, label: 'Kartu Meja / Ruang', icon: DoorOpen },
            { id: 'room-supervisors' as PrintTab, label: 'Daftar Ruang & Pengawas', icon: Users },
            { id: 'execution-summary' as PrintTab, label: 'Rekap Pelaksanaan Ujian', icon: BarChart3 }
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Filter Bar */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center gap-3">
          {(tab === 'room-supervisors' || tab === 'execution-summary') ? (
            <div className="flex items-center justify-between w-full text-xs text-slate-600">
              <span>
                {tab === 'room-supervisors'
                  ? `Menampilkan ${roomRoster?.rooms.length || 0} ruang ujian dan ${roomRoster?.sessions.length || 0} sesi aktif.`
                  : `Menampilkan ringkasan pelaksanaan dari ${execSummary?.schedules.length || 0} jadwal ujian.`}
              </span>
              <span className="text-[11px] text-slate-400">Siap cetak langsung (A4) atau simpan ke PDF via dialog cetak browser</span>
            </div>
          ) : (tab === 'cards' || tab === 'room-cards') ? (
            <>
              <select
                value={filterDeptId}
                onChange={(e) => setFilterDeptId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">Semua Jurusan</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.code} - {d.name}</option>
                ))}
              </select>
              <select
                value={filterClassId}
                onChange={(e) => setFilterClassId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <span className="text-xs text-slate-500 ml-auto">
                Menampilkan <strong className="text-slate-900 tabular-nums">{cards.length}</strong> peserta
              </span>
            </>
          ) : (
            <>
              <select
                value={selectedScheduleId}
                onChange={(e) => setSelectedScheduleId(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white min-w-60"
              >
                {schedules.length === 0 ? (
                  <option value={0}>Belum ada jadwal ujian</option>
                ) : (
                  schedules.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.code})
                    </option>
                  ))
                )}
              </select>
              <select
                value={selectedRoomId}
                onChange={(e) => setSelectedRoomId(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">Semua Ruang</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code} - {r.name}
                  </option>
                ))}
              </select>
              <span className="text-xs text-slate-500 ml-auto">
                Total peserta: <strong className="text-slate-900 tabular-nums">{attendance.students.length}</strong>
              </span>
            </>
          )}
        </div>
      </div>

      {loading || loadingDoc ? (
        <LoadingSkeleton count={6} />
      ) : tab === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:grid-cols-2">
          {cards.length === 0 ? (
            <div className="col-span-2 bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-400">
              Tidak ada data peserta untuk dicetak.
            </div>
          ) : (
            cards.map((c) => (
              <div
                key={c.student_id}
                className="print-surface bg-white rounded-xl border-2 border-slate-800 p-4 break-inside-avoid shadow-xs print:shadow-none"
              >
                <div className="flex items-center gap-3 border-b-2 border-slate-800 pb-2.5 mb-3">
                  <img
                    src={c.logo_url || school?.logo_url || '/logo-smk.png'}
                    alt="Logo Sekolah"
                    className="w-10 h-10 object-contain shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-black uppercase tracking-wider text-slate-900 leading-tight">
                      KARTU PESERTA UJIAN — {c.application_short_name || school?.application_short_name || 'CBT RAYZEN'}
                    </p>
                    <p className="text-xs font-bold text-slate-700 truncate">{c.school_name}</p>
                    <p className="text-[10px] text-slate-500">Tahun Pelajaran {c.academic_year}</p>
                  </div>
                </div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-1 text-slate-500 w-32">No. Peserta</td>
                      <td className="py-1 font-mono font-black text-blue-700">{c.participant_number}</td>
                    </tr>
                    <tr>
                      <td className="py-1 text-slate-500">Nama Peserta</td>
                      <td className="py-1 font-bold text-slate-900">{c.full_name}</td>
                    </tr>
                    <tr>
                      <td className="py-1 text-slate-500">NIS / Kelas</td>
                      <td className="py-1 text-slate-800">{c.nis} / {c.class_name}</td>
                    </tr>
                    <tr>
                      <td className="py-1 text-slate-500">Ruang / Sesi</td>
                      <td className="py-1 font-semibold text-slate-900">{c.room} • {c.session_name}</td>
                    </tr>
                    <tr>
                      <td className="py-1 text-slate-500">Username Login</td>
                      <td className="py-1 font-mono font-bold text-slate-900">{c.username}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ))
          )}
        </div>
      ) : tab === 'room-cards' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 print:grid-cols-3">
          {cards.map((c) => (
            <div key={c.student_id} className="print-surface bg-white border-2 border-slate-900 rounded-xl p-4 text-center break-inside-avoid">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{c.room}</p>
              <p className="text-lg font-black font-mono text-blue-700 mt-1">{c.participant_number}</p>
              <p className="text-sm font-bold text-slate-900 mt-1 truncate">{c.full_name}</p>
              <p className="text-xs text-slate-600 mt-0.5">{c.class_name} • {c.session_name}</p>
            </div>
          ))}
        </div>
      ) : tab === 'attendance' ? (
        <div className="print-surface bg-white rounded-xl border border-slate-200 p-6 shadow-xs print:border-0 print:p-0">
          <div className="flex items-center gap-4 border-b-2 border-slate-900 pb-4 mb-5">
            <img
              src={attendance.schedule?.logo_url || school?.logo_url || '/logo-smk.png'}
              alt="Logo"
              className="w-14 h-14 object-contain"
            />
            <div>
              <h2 className="text-lg font-black uppercase text-slate-900">
                DAFTAR HADIR PESERTA UJIAN ({attendance.schedule?.application_short_name || 'CBT RAYZEN'})
              </h2>
              <p className="text-sm font-bold text-slate-700">{attendance.schedule?.school_name || school?.school_name}</p>
              <p className="text-xs text-slate-500">
                Mata Pelajaran: <strong>{attendance.schedule?.subject_name || '-'}</strong> • Jadwal:{' '}
                <strong>{attendance.schedule?.title || '-'}</strong>
                {selectedRoomObj ? ` • Ruang: ${selectedRoomObj.name}` : ''}
              </p>
            </div>
          </div>

          <table className="w-full text-left border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 py-2 px-2.5 w-10 text-center">No</th>
                <th className="border border-slate-300 py-2 px-2.5">No. Peserta</th>
                <th className="border border-slate-300 py-2 px-2.5">Nama Peserta Didik</th>
                <th className="border border-slate-300 py-2 px-2.5">Kelas</th>
                <th className="border border-slate-300 py-2 px-2.5">Ruang / Sesi</th>
                <th className="border border-slate-300 py-2 px-2.5 w-36 text-center">Tanda Tangan</th>
              </tr>
            </thead>
            <tbody>
              {attendance.students.length === 0 ? (
                <tr>
                  <td colSpan={6} className="border border-slate-300 py-8 text-center text-slate-400">
                    Tidak ada peserta pada jadwal/ruang yang dipilih.
                  </td>
                </tr>
              ) : (
                attendance.students.map((st, idx) => (
                  <tr key={`${st.nis}-${idx}`}>
                    <td className="border border-slate-300 py-2 px-2.5 text-center tabular-nums">{idx + 1}</td>
                    <td className="border border-slate-300 py-2 px-2.5 font-mono font-semibold">{st.participant_number}</td>
                    <td className="border border-slate-300 py-2 px-2.5 font-semibold text-slate-900">{st.full_name}</td>
                    <td className="border border-slate-300 py-2 px-2.5">{st.class_name}</td>
                    <td className="border border-slate-300 py-2 px-2.5">
                      {st.room_name ? `${st.room_name} (${st.session_name || '-'})` : '-'}
                    </td>
                    <td className="border border-slate-300 py-2 px-2.5 text-slate-400">{idx + 1}. ..............</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div className="grid grid-cols-2 gap-8 mt-8 text-xs text-slate-700">
            <div>
              <p>Pengawas Ruang,</p>
              <div className="h-16" />
              <p className="font-bold underline">{selectedRoomObj?.supervisor_name || '(.......................................)'}</p>
            </div>
            <div className="text-right">
              <p>Mengetahui, Kepala Sekolah</p>
              <div className="h-16" />
              <p className="font-bold underline">{attendance.schedule?.headmaster || school?.headmaster || '(Kepala Sekolah)'}</p>
            </div>
          </div>
        </div>
      ) : tab === 'room-supervisors' ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs print:border-0 print:p-0 space-y-6">
          <div className="flex items-center gap-4 border-b-2 border-slate-900 pb-4">
            <img
              src={roomRoster?.school?.logo_url || school?.logo_url || '/logo-smk.png'}
              alt="Logo"
              className="w-14 h-14 object-contain"
            />
            <div>
              <h2 className="text-lg font-black uppercase text-slate-900">
                DAFTAR RUANG UJIAN, SESI &amp; PENGAWAS RUANG
              </h2>
              <p className="text-sm font-bold text-slate-700">{roomRoster?.school?.school_name || school?.school_name}</p>
              <p className="text-xs text-slate-500">
                Tahun Pelajaran: <strong>{roomRoster?.academicYear?.name || school?.academic_year || '-'}</strong>
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">1. Daftar Ruang Ujian &amp; Pengawas</h3>
            <table className="w-full text-left border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 py-2 px-2.5 w-10 text-center">No</th>
                  <th className="border border-slate-300 py-2 px-2.5">Kode</th>
                  <th className="border border-slate-300 py-2 px-2.5">Nama Ruang</th>
                  <th className="border border-slate-300 py-2 px-2.5">Lokasi</th>
                  <th className="border border-slate-300 py-2 px-2.5 text-center">Kapasitas</th>
                  <th className="border border-slate-300 py-2 px-2.5 text-center">Peserta Terplot</th>
                  <th className="border border-slate-300 py-2 px-2.5">Pengawas Ruang</th>
                </tr>
              </thead>
              <tbody>
                {(roomRoster?.rooms || []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="border border-slate-300 py-6 text-center text-slate-400">
                      Belum ada master ruang ujian.
                    </td>
                  </tr>
                ) : (
                  (roomRoster?.rooms || []).map((r, idx) => (
                    <tr key={r.id}>
                      <td className="border border-slate-300 py-2 px-2.5 text-center tabular-nums">{idx + 1}</td>
                      <td className="border border-slate-300 py-2 px-2.5 font-mono font-bold">{r.code}</td>
                      <td className="border border-slate-300 py-2 px-2.5 font-semibold text-slate-900">{r.name}</td>
                      <td className="border border-slate-300 py-2 px-2.5">{r.location || '-'}</td>
                      <td className="border border-slate-300 py-2 px-2.5 text-center tabular-nums">{r.capacity}</td>
                      <td className="border border-slate-300 py-2 px-2.5 text-center font-bold tabular-nums">{r.assigned_students}</td>
                      <td className="border border-slate-300 py-2 px-2.5">
                        <span className="font-semibold text-slate-900 block">{r.supervisor_name || 'Belum Ditugaskan'}</span>
                        {r.supervisor_nip && <span className="text-[10px] font-mono text-slate-500">NIP: {r.supervisor_nip}</span>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">2. Jadwal Sesi Ujian</h3>
            <table className="w-full text-left border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 py-2 px-2.5 w-10 text-center">No</th>
                  <th className="border border-slate-300 py-2 px-2.5">Kode Sesi</th>
                  <th className="border border-slate-300 py-2 px-2.5">Nama Sesi</th>
                  <th className="border border-slate-300 py-2 px-2.5 text-center">Rentang Waktu</th>
                  <th className="border border-slate-300 py-2 px-2.5 text-center">Peserta Terplot</th>
                </tr>
              </thead>
              <tbody>
                {(roomRoster?.sessions || []).map((ses, idx) => (
                  <tr key={ses.id}>
                    <td className="border border-slate-300 py-2 px-2.5 text-center tabular-nums">{idx + 1}</td>
                    <td className="border border-slate-300 py-2 px-2.5 font-mono font-bold">{ses.code}</td>
                    <td className="border border-slate-300 py-2 px-2.5 font-semibold text-slate-900">{ses.name}</td>
                    <td className="border border-slate-300 py-2 px-2.5 text-center font-mono">
                      {ses.start_time} - {ses.end_time}
                    </td>
                    <td className="border border-slate-300 py-2 px-2.5 text-center font-bold tabular-nums">{ses.assigned_students}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === 'execution-summary' ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs print:border-0 print:p-0 space-y-5">
          <div className="flex items-center gap-4 border-b-2 border-slate-900 pb-4">
            <img
              src={execSummary?.school?.logo_url || school?.logo_url || '/logo-smk.png'}
              alt="Logo"
              className="w-14 h-14 object-contain"
            />
            <div>
              <h2 className="text-lg font-black uppercase text-slate-900">REKAPITULASI PELAKSANAAN UJIAN CBT</h2>
              <p className="text-sm font-bold text-slate-700">{execSummary?.school?.school_name || school?.school_name}</p>
              <p className="text-xs text-slate-500">
                Dicetak pada: {new Date().toLocaleString('id-ID')}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-300 py-2 px-2 text-center w-9">No</th>
                  <th className="border border-slate-300 py-2 px-2.5">Jadwal &amp; Mapel</th>
                  <th className="border border-slate-300 py-2 px-2 text-center">Target</th>
                  <th className="border border-slate-300 py-2 px-2 text-center">Selesai</th>
                  <th className="border border-slate-300 py-2 px-2 text-center">Berjalan</th>
                  <th className="border border-slate-300 py-2 px-2 text-center">Belum Mulai</th>
                  <th className="border border-slate-300 py-2 px-2 text-center">Pelanggaran</th>
                  <th className="border border-slate-300 py-2 px-2 text-center">Rata-Rata</th>
                  <th className="border border-slate-300 py-2 px-2 text-center">Tuntas</th>
                </tr>
              </thead>
              <tbody>
                {(execSummary?.schedules || []).length === 0 ? (
                  <tr>
                    <td colSpan={9} className="border border-slate-300 py-8 text-center text-slate-400">
                      Belum ada jadwal ujian untuk direkap.
                    </td>
                  </tr>
                ) : (
                  (execSummary?.schedules || []).map((sch, idx) => (
                    <tr key={sch.id}>
                      <td className="border border-slate-300 py-2 px-2 text-center tabular-nums">{idx + 1}</td>
                      <td className="border border-slate-300 py-2 px-2.5">
                        <span className="font-bold text-slate-900 block">{sch.title}</span>
                        <span className="text-[10px] text-slate-500">
                          {sch.subject_name} • {sch.code} • KKM {sch.kkm}
                        </span>
                      </td>
                      <td className="border border-slate-300 py-2 px-2 text-center tabular-nums font-semibold">{sch.target_students}</td>
                      <td className="border border-slate-300 py-2 px-2 text-center tabular-nums font-bold text-emerald-700">{sch.submitted_count}</td>
                      <td className="border border-slate-300 py-2 px-2 text-center tabular-nums text-blue-700">{sch.in_progress_count}</td>
                      <td className="border border-slate-300 py-2 px-2 text-center tabular-nums text-slate-500">{sch.not_started_count}</td>
                      <td className="border border-slate-300 py-2 px-2 text-center tabular-nums text-rose-600 font-semibold">{sch.violation_count}</td>
                      <td className="border border-slate-300 py-2 px-2 text-center font-mono tabular-nums font-bold">
                        {sch.avg_score !== null && sch.avg_score !== undefined ? Number(sch.avg_score).toFixed(1) : '-'}
                      </td>
                      <td className="border border-slate-300 py-2 px-2 text-center tabular-nums font-bold text-emerald-700">{sch.passed_count}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Berita Acara */
        <div className="print-surface bg-white rounded-xl border border-slate-200 p-8 shadow-xs max-w-3xl mx-auto print:border-0 print:p-0">
          <div className="text-center border-b-2 border-slate-900 pb-4 mb-6">
            <h2 className="text-lg font-black uppercase text-slate-900">BERITA ACARA PELAKSANAAN UJIAN</h2>
            <p className="text-sm font-bold text-slate-700">{attendance.schedule?.school_name || school?.school_name}</p>
            <p className="text-xs text-slate-500">NPSN: {attendance.schedule?.npsn || school?.npsn || '-'}</p>
          </div>
          <div className="space-y-4 text-sm text-slate-800 leading-relaxed">
            <p>
              Pada hari ini telah diselenggarakan ujian berbasis komputer pada sistem{' '}
              <strong>{attendance.schedule?.application_name || school?.application_name || 'CBT RAYZEN'}</strong> dengan rincian sebagai berikut:
            </p>
            <table className="w-full text-sm border-collapse">
              <tbody>
                <tr>
                  <td className="py-1.5 w-52 text-slate-600">Nama Ujian / Jadwal</td>
                  <td className="py-1.5 font-bold">: {attendance.schedule?.title || '-'}</td>
                </tr>
                <tr>
                  <td className="py-1.5 text-slate-600">Mata Pelajaran</td>
                  <td className="py-1.5 font-bold">: {attendance.schedule?.subject_name || '-'}</td>
                </tr>
                <tr>
                  <td className="py-1.5 text-slate-600">Ruang Ujian</td>
                  <td className="py-1.5 font-bold">: {selectedRoomObj ? `${selectedRoomObj.code} - ${selectedRoomObj.name}` : 'Semua Ruang'}</td>
                </tr>
                <tr>
                  <td className="py-1.5 text-slate-600">Waktu Pelaksanaan</td>
                  <td className="py-1.5 font-mono text-xs">: {attendance.schedule?.start_time || '-'} s/d {attendance.schedule?.end_time || '-'}</td>
                </tr>
                <tr>
                  <td className="py-1.5 text-slate-600">Jumlah Peserta Terdaftar</td>
                  <td className="py-1.5 font-bold tabular-nums">: {attendance.students.length} peserta</td>
                </tr>
                <tr>
                  <td className="py-1.5 text-slate-600">Jumlah Peserta Hadir</td>
                  <td className="py-1.5 font-bold tabular-nums">
                    : {attendance.students.filter((s) => s.status && s.status !== 'TERDAFTAR').length} peserta
                  </td>
                </tr>
              </tbody>
            </table>
            <div className="border border-slate-300 rounded-lg p-4 min-h-24">
              <p className="text-xs font-bold uppercase text-slate-500 mb-2">Catatan Selama Pelaksanaan Ujian:</p>
              <p className="text-xs text-slate-400">....................................................................................................</p>
            </div>
            <div className="grid grid-cols-2 gap-8 pt-8 text-xs">
              <div>
                <p>Proktor / Operator,</p>
                <div className="h-16" />
                <p className="font-bold underline">(.......................................)</p>
              </div>
              <div>
                <p>Pengawas Ruang,</p>
                <div className="h-16" />
                <p className="font-bold underline">{selectedRoomObj?.supervisor_name || '(.......................................)'}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
