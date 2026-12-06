import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { ItemAnalysisReport, ExamScheduleItem } from '../../types';
import { BarChart3, CheckCircle2, AlertTriangle, XCircle, Info } from 'lucide-react';

export const ItemAnalysisView: React.FC = () => {
  const { error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [selectedScheduleId, setSelectedScheduleId] = useState<number>(0);
  const [analysis, setAnalysis] = useState<ItemAnalysisReport | null>(null);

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
        if (targetId > 0) {
          const rep = await api.getItemAnalysis(targetId);
          setAnalysis(rep);
        } else {
          setAnalysis(null);
        }
      } catch (err: unknown) {
        toastError('Gagal Memuat Analisis', err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [selectedScheduleId, toastError]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analisis Butir Soal (Psikometri Asesmen)"
        subtitle="Evaluasi mutu empiris butir soal: Tingkat Kesukaran (P), Daya Pembeda (D), dan Rekomendasi Tindak Lanjut"
        breadcrumb={['Evaluasi', 'Analisis Butir Soal']}
      />

      {/* Schedule Selector */}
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
        <div className="text-xs text-slate-500 font-semibold">
          Sampel Responden: <b>{analysis?.schedule?.totalParticipants || 0} Siswa</b>
        </div>
      </div>

      {/* Formula Explanatory Card */}
      <div className="p-4 rounded-xl bg-slate-900 text-white text-xs border border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1">
          <h4 className="font-bold text-cyan-400 flex items-center gap-1.5">
            <Info className="w-4 h-4" /> 1. Tingkat Kesukaran (P = B / N)
          </h4>
          <p className="text-slate-300 leading-relaxed">
            Proporsi peserta yang menjawab benar. <b>P &ge; 0.70</b>: Mudah &bull; <b>0.30 &le; P &lt; 0.70</b>: Sedang &bull; <b>P &lt; 0.30</b>: Sukar.
          </p>
        </div>
        <div className="space-y-1">
          <h4 className="font-bold text-cyan-400 flex items-center gap-1.5">
            <Info className="w-4 h-4" /> 2. Daya Pembeda (D = (BA - BB) / (0.5 * N))
          </h4>
          <p className="text-slate-300 leading-relaxed">
            Kemampuan butir membedakan kelompok atas (27%) dan kelompok bawah (27%). <b>D &ge; 0.40</b>: Sangat Baik &bull; <b>0.30 - 0.39</b>: Baik &bull; <b>&lt; 0.20</b>: Buruk.
          </p>
        </div>
      </div>

      {/* Analysis Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={5} height="h-10" />
          </div>
        ) : !analysis || analysis.questions.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <BarChart3 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700">Belum ada data respons untuk menganalisis butir soal ini.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">No.</th>
                  <th className="py-3 px-4">Tipe Soal</th>
                  <th className="py-3 px-4">Redaksi Pertanyaan</th>
                  <th className="py-3 px-4">Kesukaran (P)</th>
                  <th className="py-3 px-4">Daya Pembeda (D)</th>
                  <th className="py-3 px-4">Rekomendasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analysis.questions.map((item: any) => (
                  <tr key={item.questionId} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-slate-700">#{item.number}</td>
                    <td className="py-3 px-4">
                      <Badge variant="cyan">
                        {item.type === 1 ? 'PG' : item.type === 2 ? 'PGK' : item.type === 3 ? 'Jodohkan' : item.type === 4 ? 'Isian' : 'Esai'}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 max-w-sm">
                      <p className="font-medium text-slate-900 truncate">{item.text}</p>
                      <span className="text-[10px] text-slate-400">Dijawab: {item.totalAnswered} &bull; Benar: {item.totalCorrect}</span>
                    </td>
                    <td className="py-3 px-4 font-mono font-bold">
                      <span className="text-slate-900">{item.difficultyIndex}</span>
                      <span className="block text-[10px] text-slate-500 font-normal">{item.difficultyCategory}</span>
                    </td>
                    <td className="py-3 px-4 font-mono font-bold">
                      <span className="text-slate-900">{item.discriminationIndex}</span>
                      <span className="block text-[10px] text-slate-500 font-normal">{item.discriminationCategory}</span>
                    </td>
                    <td className="py-3 px-4">
                      {item.recommendation.includes('Pertahankan') ? (
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Pertahankan
                        </span>
                      ) : item.recommendation.includes('Revisi') ? (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5" /> Revisi
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-bold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200">
                          <XCircle className="w-3.5 h-3.5" /> Tinjau / Buang
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
