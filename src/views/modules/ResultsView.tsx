import React, { useEffect, useState, useCallback } from 'react';
import { api, downloadAuthorizedFile } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { ExamScheduleItem, ProctorLiveSession, EssayAnswerForGradingItem } from '../../types';
import { ExamAttendanceModal } from '../../components/exam/ExamAttendanceModal';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import {
  Award,
  Printer,
  Download,
  FileSpreadsheet,
  ClipboardList,
  PenLine,
  CheckCircle2,
  Save
} from 'lucide-react';

export const ResultsView: React.FC = () => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [selectedScheduleId, setSelectedScheduleId] = useState<number>(0);
  const [results, setResults] = useState<ProctorLiveSession[]>([]);
  const [exporting, setExporting] = useState(false);

  // Attendance Sheet Modal
  const [attendanceModalOpen, setAttendanceModalOpen] = useState(false);

  // Essay Grading Modal
  const [essayModalOpen, setEssayModalOpen] = useState(false);
  const [loadingEssays, setLoadingEssays] = useState(false);
  const [essayAnswers, setEssayAnswers] = useState<EssayAnswerForGradingItem[]>([]);
  const [essayDraftScores, setEssayDraftScores] = useState<Record<number, string>>({});
  const [savingEssayId, setSavingEssayId] = useState<number | null>(null);

  const canGradeEssays = user?.roleName === 'admin' || user?.roleName === 'guru';

  const loadScheduleResults = useCallback(async (schedId: number) => {
    if (!schedId) {
      setResults([]);
      return;
    }
    const res = await api.getProctorMonitor(schedId);
    setResults(res.filter((r) => r.status === 'SUBMITTED'));
  }, []);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const sch = await api.getExamSchedules();
        setSchedules(sch);
        const targetId =
          selectedScheduleId > 0 && sch.some((s) => s.id === selectedScheduleId)
            ? selectedScheduleId
            : sch[0]?.id || 0;
        if (targetId !== selectedScheduleId) {
          setSelectedScheduleId(targetId);
          return;
        }
        await loadScheduleResults(targetId);
      } catch (err: unknown) {
        toastError('Gagal Memuat Hasil', err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [selectedScheduleId, loadScheduleResults, toastError]);

  // Statistics
  const scores = results.map((r) => r.total_score || 0);
  const avgScore = scores.length > 0 ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : 0;
  const maxScore = scores.length > 0 ? Math.max(...scores) : 0;
  const minScore = scores.length > 0 ? Math.min(...scores) : 0;
  const passedCount = results.filter((r) => r.is_passed === 1).length;
  const passRate = results.length > 0 ? Math.round((passedCount / results.length) * 100) : 0;

  const handleExport = async (format: 'xlsx' | 'csv') => {
    if (!selectedScheduleId) return;
    setExporting(true);
    try {
      await downloadAuthorizedFile(
        `/api/export/results/${selectedScheduleId}?format=${format}`,
        `Rekap_Nilai_TKA_Jadwal_${selectedScheduleId}.${format}`
      );
      toastSuccess('Ekspor Berhasil', `Rekap nilai format ${format.toUpperCase()} berhasil diunduh.`);
    } catch (err: unknown) {
      toastError('Gagal Mengekspor', err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleOpenEssayGrading = async () => {
    if (!selectedScheduleId) return;
    setEssayModalOpen(true);
    setLoadingEssays(true);
    try {
      const items = await api.getEssayAnswers(selectedScheduleId);
      setEssayAnswers(items);
      const initialDrafts: Record<number, string> = {};
      items.forEach((item) => {
        initialDrafts[item.answer_id] = String(item.score_awarded ?? 0);
      });
      setEssayDraftScores(initialDrafts);
    } catch (err: unknown) {
      toastError('Gagal Memuat Jawaban Esai', err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingEssays(false);
    }
  };

  const handleSaveEssayScore = async (item: EssayAnswerForGradingItem) => {
    const parsedScore = Number(essayDraftScores[item.answer_id]);
    if (Number.isNaN(parsedScore) || parsedScore < 0 || parsedScore > item.max_points) {
      toastError('Skor Tidak Valid', `Skor harus berada antara 0 sampai ${item.max_points}.`);
      return;
    }

    setSavingEssayId(item.answer_id);
    try {
      await api.gradeEssay(item.answer_id, parsedScore);
      toastSuccess('Nilai Esai Disimpan', `Skor esai untuk ${item.student_name} berhasil diperbarui & nilai akhir dihitung ulang.`);
      const [updatedEssays] = await Promise.all([
        api.getEssayAnswers(selectedScheduleId),
        loadScheduleResults(selectedScheduleId)
      ]);
      setEssayAnswers(updatedEssays);
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Nilai', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingEssayId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rekapitulasi Hasil & Nilai Ujian"
        subtitle="Perolehan skor asesmen terotentikasi, koreksi soal uraian/esai, perbandingan KKM, dan status kelulusan peserta"
        breadcrumb={['Laporan', 'Rekap Nilai']}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            {canGradeEssays && (
              <button
                onClick={handleOpenEssayGrading}
                disabled={!selectedScheduleId}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                title="Koreksi & Beri Skor Jawaban Esai Siswa"
              >
                <PenLine className="w-3.5 h-3.5" />
                <span>Nilai Esai (Uraian)</span>
              </button>
            )}

            <button
              onClick={() => handleExport('xlsx')}
              disabled={!selectedScheduleId || exporting}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              title="Unduh Rekap Nilai Excel (.xlsx)"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Ekspor Excel</span>
            </button>

            <button
              onClick={() => handleExport('csv')}
              disabled={!selectedScheduleId || exporting}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              title="Unduh Rekap Nilai CSV"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
              <span>Ekspor CSV</span>
            </button>

            <button
              onClick={() => setAttendanceModalOpen(true)}
              disabled={!selectedScheduleId}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              title="Cetak Berita Acara / Daftar Hadir"
            >
              <ClipboardList className="w-3.5 h-3.5 text-cyan-600" />
              <span>Daftar Hadir</span>
            </button>

            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
            >
              <Printer className="w-4 h-4 text-cyan-400" />
              <span>Cetak / PDF</span>
            </button>
          </div>
        }
      />

      {/* Schedule Picker */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
        <div className="flex items-center gap-3">
          <label className="text-xs font-bold text-slate-500 uppercase">Pilih Paket Ujian:</label>
          <select
            value={selectedScheduleId}
            onChange={(e) => setSelectedScheduleId(Number(e.target.value))}
            disabled={schedules.length === 0}
            className="text-xs font-bold text-slate-800 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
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
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold text-slate-400 uppercase">Rata-rata Nilai</p>
          <h3 className="text-2xl font-black text-slate-900 mt-1">{avgScore}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">Skor keseluruhan</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold text-slate-400 uppercase">Nilai Tertinggi</p>
          <h3 className="text-2xl font-black text-emerald-600 mt-1">{maxScore}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">Skor maksimal</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold text-slate-400 uppercase">Nilai Terendah</p>
          <h3 className="text-2xl font-black text-rose-600 mt-1">{minScore}</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">Skor minimal</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
          <p className="text-[11px] font-bold text-slate-400 uppercase">Ketuntasan KKM</p>
          <h3 className="text-2xl font-black text-blue-600 mt-1">{passRate}%</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">{passedCount} dari {results.length} Siswa Lulus</p>
        </div>
      </div>

      {/* Results Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={4} height="h-10" />
          </div>
        ) : results.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <Award className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700">Belum ada peserta yang menyelesaikan ujian pada paket ini.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Peringkat</th>
                  <th className="py-3 px-4">Nama Peserta / NIS</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Total Nilai</th>
                  <th className="py-3 px-4">Status Ketuntasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...results]
                  .sort((a, b) => (b.total_score || 0) - (a.total_score || 0))
                  .map((res, index) => (
                    <tr key={res.session_id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-bold font-mono text-slate-500">#{index + 1}</td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-slate-900 block">{res.student_name}</span>
                        <span className="font-mono text-[10px] text-slate-400">NIS: {res.nis}</span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-700">{res.class_name}</td>
                      <td className="py-3 px-4 font-mono font-black text-sm text-blue-700">
                        {res.total_score ?? '-'}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant={res.is_passed === 1 ? 'success' : 'danger'}>
                          {res.is_passed === 1 ? 'Tuntas KKM' : 'Remidial'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Essay Grading Modal */}
      <Modal
        isOpen={essayModalOpen}
        onClose={() => setEssayModalOpen(false)}
        title="Penilaian Jawaban Esai / Uraian Peserta"
        maxWidth="2xl"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600 leading-relaxed">
            Berikan skor manual pada setiap jawaban uraian peserta. Nilai akhir ujian peserta dan statistik ketuntasan otomatis diperbarui saat skor disimpan.
          </p>

          {loadingEssays ? (
            <LoadingSkeleton count={3} height="h-24" />
          ) : essayAnswers.length === 0 ? (
            <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-xl border border-slate-200">
              <PenLine className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">Tidak ada jawaban soal esai yang ditemukan untuk jadwal ini.</p>
              <p className="text-[11px] mt-1">Pastikan peserta telah menyelesaikan ujian dan paket bank soal memuat butir tipe Uraian / Esai.</p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
              {essayAnswers.map((item) => (
                <div key={item.answer_id} className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div>
                      <span className="font-bold text-slate-900 text-sm">{item.student_name}</span>
                      <span className="text-[11px] text-slate-500 ml-2 font-mono">
                        NIS: {item.nis} &bull; {item.class_name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={item.is_manually_graded === 1 ? 'success' : 'warning'}>
                        {item.is_manually_graded === 1 ? (
                          <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Sudah Dinilai</span>
                        ) : (
                          'Menunggu Koreksi'
                        )}
                      </Badge>
                      <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                        Soal #{item.question_number} (Maks {item.max_points} Poin)
                      </span>
                    </div>
                  </div>

                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-200/80 space-y-1">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Pertanyaan:</span>
                    <div className="text-slate-800 font-medium" dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.question_text) }} />
                    {item.answer_key && (
                      <p className="text-[11px] text-emerald-700 pt-1 border-t border-slate-200/60 mt-1">
                        <b>Rubrik / Kunci Referensi:</b> {item.answer_key}
                      </p>
                    )}
                  </div>

                  <div className="bg-blue-50/40 p-3 rounded-lg border border-blue-100 space-y-1">
                    <span className="text-[10px] font-bold uppercase text-blue-600 block">Jawaban Peserta:</span>
                    <p className="text-slate-900 whitespace-pre-wrap leading-relaxed">
                      {item.student_answer && item.student_answer.trim() ? item.student_answer : <i className="text-slate-400">Peserta tidak mengisi jawaban.</i>}
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <label className="font-semibold text-slate-700">Skor Diberikan (0 - {item.max_points}):</label>
                    <input
                      type="number"
                      min={0}
                      max={item.max_points}
                      step="0.5"
                      value={essayDraftScores[item.answer_id] ?? String(item.score_awarded ?? 0)}
                      onChange={(e) => setEssayDraftScores((prev) => ({ ...prev, [item.answer_id]: e.target.value }))}
                      className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono font-bold text-center focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      disabled={savingEssayId === item.answer_id}
                      onClick={() => handleSaveEssayScore(item)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingEssayId === item.answer_id ? 'Menyimpan...' : 'Simpan Nilai'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end pt-2 border-t">
            <button
              type="button"
              onClick={() => setEssayModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold cursor-pointer"
            >
              Selesai & Tutup
            </button>
          </div>
        </div>
      </Modal>

      {/* Attendance & Berita Acara Modal */}
      {selectedScheduleId > 0 && (
        <ExamAttendanceModal
          isOpen={attendanceModalOpen}
          onClose={() => setAttendanceModalOpen(false)}
          scheduleId={selectedScheduleId}
        />
      )}
    </div>
  );
};
