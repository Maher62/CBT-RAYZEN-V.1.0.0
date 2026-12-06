import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';
import { ExamScheduleItem } from '../../types';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  PlayCircle,
  ArrowLeft,
  ArrowRight,
  ShieldAlert,
  Send,
  Loader2,
  HelpCircle,
  Maximize2,
  Minimize2,
  Wifi,
  WifiOff,
  Database,
  Lock,
  RefreshCw
} from 'lucide-react';

interface QueuedAnswer {
  sessionId: number;
  questionId: number;
  studentAnswer: string | null;
  isDoubtful: boolean;
  answerVersion: number;
  idempotencyKey: string;
  queuedAt: number;
}

function getOrCreateDeviceFingerprint(): string {
  const key = 'tka_device_fp';
  let fp = localStorage.getItem(key);
  if (!fp) {
    fp = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `fp-${crypto.randomUUID()}`
      : `fp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, fp);
  }
  return fp;
}

export const StudentExamPortalView: React.FC = () => {
  const { user } = useAuth();
  const { applicationName, schoolName, settings } = useAppSettings();
  const { success: toastSuccess, error: toastError, warning: toastWarning } = useToast();

  const [loading, setLoading] = useState(true);
  const [schedules, setSchedules] = useState<ExamScheduleItem[]>([]);
  const [selectedScheduleId, setSelectedScheduleId] = useState<number>(0);
  const [tokenInput, setTokenInput] = useState('');
  const [starting, setStarting] = useState(false);

  // Active Exam Session State
  const [activeSession, setActiveSession] = useState<any | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [isFinishModalOpen, setIsFinishModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [examResult, setExamResult] = useState<any | null>(null);

  // Phase 4 Resilience & Anti-Cheat State
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [violationCount, setViolationCount] = useState(0);
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [warningMessage, setWarningMessage] = useState('');
  const [syncStatus, setSyncStatus] = useState<'SYNCED' | 'SAVING' | 'OFFLINE_BUFFER' | 'LOCKED'>('SYNCED');
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);

  const answerVersionsRef = useRef<Record<number, number>>({});
  const isFlushingQueueRef = useRef(false);
  const remainingSecondsRef = useRef<number>(0);
  const isLockedRef = useRef<boolean>(false);
  const submittingRef = useRef<boolean>(false);
  const handleFinishExamRef = useRef<(isAutoFinish?: boolean) => Promise<void>>(async () => {});

  remainingSecondsRef.current = remainingSeconds;
  isLockedRef.current = isLocked;
  submittingRef.current = submitting;

  // Get storage keys for offline queue & active session recovery
  const getQueueKey = (sessId: number) => `tka_offline_queue_${sessId}`;
  const getRecoveryKey = useCallback(() => `tka_active_cbt_${user?.userId || 'student'}`, [user?.userId]);

  const getOfflineQueue = useCallback((sessId: number): QueuedAnswer[] => {
    try {
      const raw = localStorage.getItem(getQueueKey(sessId));
      return raw ? (JSON.parse(raw) as QueuedAnswer[]) : [];
    } catch {
      return [];
    }
  }, []);

  // Flush offline buffer queue
  const flushOfflineQueue = useCallback(async (sessId: number) => {
    if (isFlushingQueueRef.current) return;
    const key = getQueueKey(sessId);
    const raw = localStorage.getItem(key);
    if (!raw) return;

    try {
      isFlushingQueueRef.current = true;
      const queue: QueuedAnswer[] = JSON.parse(raw);
      if (queue.length === 0) return;

      setSyncStatus('SAVING');
      const remaining: QueuedAnswer[] = [];

      for (const item of queue) {
        try {
          await api.saveAnswer(
            item.sessionId,
            item.questionId,
            item.studentAnswer,
            item.isDoubtful,
            item.answerVersion,
            item.idempotencyKey
          );
        } catch {
          remaining.push(item);
        }
      }

      if (remaining.length > 0) {
        localStorage.setItem(key, JSON.stringify(remaining));
        setOfflineQueueCount(remaining.length);
        setSyncStatus('OFFLINE_BUFFER');
      } else {
        localStorage.removeItem(key);
        setOfflineQueueCount(0);
        setSyncStatus('SYNCED');
        toastSuccess('Buffer Tersinkronisasi', 'Semua jawaban offline telah berhasil terkirim ke server.');
      }
    } catch {
      // Ignore
    } finally {
      isFlushingQueueRef.current = false;
    }
  }, [toastSuccess]);

  // Handle Online Event to auto-flush
  useEffect(() => {
    const handleOnline = () => {
      toastSuccess('Koneksi Pulih', 'Jaringan LAN sekolah kembali terhubung. Mengirim buffer jawaban...');
      if (activeSession) {
        flushOfflineQueue(activeSession.sessionId);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [activeSession, flushOfflineQueue, toastSuccess]);

  // Fullscreen state listener
  useEffect(() => {
    const handleFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);

      if (!fs && activeSession && !isLocked) {
        handleReportViolation('FULLSCREEN_EXIT', 'Peserta keluar dari mode layar penuh (Fullscreen)');
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, [activeSession, isLocked]);

  // Anti-Cheat: Visibility change & Window Blur
  const handleReportViolation = async (eventType: string, details: string) => {
    if (!activeSession || isLocked) return;

    try {
      const res = await api.logViolation(activeSession.sessionId, eventType, 'WARNING', details);
      setViolationCount(res.totalViolations);

      if (res.isLocked) {
        setIsLocked(true);
        setSyncStatus('LOCKED');
      } else {
        setWarningMessage(`Peringatan Integritas (${res.totalViolations}/3): ${details}. Ujian akan terkunci otomatis bila mencapai 3 kali peringatan.`);
        setShowWarningModal(true);
      }
    } catch {
      // Offline fallback
    }
  };

  useEffect(() => {
    if (!activeSession || isLocked) return;

    const handleVisibility = () => {
      if (document.hidden) {
        handleReportViolation('TAB_SWITCH', 'Peserta berpindah tab atau meminimalkan jendela ujian');
      }
    };

    const handleBlur = () => {
      handleReportViolation('WINDOW_BLUR', 'Fokus jendela ujian hilang (klik di luar browser)');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
    };
  }, [activeSession, isLocked]);

  // Heartbeat & Server Authoritative Timer Sync every 15s (keyed only by sessionId so timer ticks do not cancel the interval)
  const activeSessionId = activeSession?.sessionId as number | undefined;
  const activeSessionToken = activeSession?.sessionToken as string | undefined;

  useEffect(() => {
    if (!activeSessionId) return;

    const syncInterval = setInterval(async () => {
      try {
        const sync = await api.syncTimer(
          activeSessionId,
          activeSessionToken,
          !document.hidden
        );

        if (sync.autoSubmitted) {
          handleFinishExamRef.current(true);
          return;
        }

        if (sync.isLocked && !isLockedRef.current) {
          isLockedRef.current = true;
          setIsLocked(true);
          setSyncStatus('LOCKED');
        } else if (!sync.isLocked && isLockedRef.current) {
          isLockedRef.current = false;
          setIsLocked(false);
          setSyncStatus('SYNCED');
          toastSuccess('Sesi Dibuka', 'Pengawas telah membuka kunci sesi ujian Anda.');
        }

        if (typeof sync.violationCount === 'number') {
          setViolationCount(sync.violationCount);
        }

        // Authoritatively update timer if divergence > 2s
        if (Math.abs(remainingSecondsRef.current - sync.remainingSeconds) > 2) {
          remainingSecondsRef.current = sync.remainingSeconds;
          setRemainingSeconds(sync.remainingSeconds);
        }

        // Also attempt to flush offline queue if any
        flushOfflineQueue(activeSessionId);
      } catch {
        // LAN interrupted
        setSyncStatus('OFFLINE_BUFFER');
      }
    }, 15000);

    return () => clearInterval(syncInterval);
  }, [activeSessionId, activeSessionToken, flushOfflineQueue, toastSuccess]);

  // Local Timer tick (runs smoothly once per second per active session)
  useEffect(() => {
    if (!activeSessionId) return;
    const interval = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 0) return 0;
        if (prev === 1) {
          clearInterval(interval);
          handleFinishExamRef.current(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [activeSessionId]);

  const applyRestoredSession = useCallback((data: any, preferredIndex = 0) => {
    setActiveSession(data);
    setRemainingSeconds(data.remainingSeconds);
    const maxIdx = Math.max(0, (data.questions?.length || 1) - 1);
    setCurrentIndex(Math.min(Math.max(0, preferredIndex), maxIdx));
    setIsLocked(Boolean(data.isLocked));

    const versions: Record<number, number> = {};
    (data.questions || []).forEach((q: any) => {
      versions[q.question_id] = q.answer_version || 1;
    });
    answerVersionsRef.current = versions;

    const pendingCount = getOfflineQueue(data.sessionId).length;
    setOfflineQueueCount(pendingCount);
    if (data.isLocked) {
      setSyncStatus('LOCKED');
    } else if (pendingCount > 0) {
      setSyncStatus('OFFLINE_BUFFER');
    } else {
      setSyncStatus('SYNCED');
    }
  }, [getOfflineQueue]);

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const data = await api.getExamSchedules();
        setSchedules(data);
        if (data.length > 0) {
          setSelectedScheduleId(data[0].id);
        }

        // Auto-recover active IN_PROGRESS session on browser refresh (F5)
        const recoveryKey = getRecoveryKey();
        const savedRaw = sessionStorage.getItem(recoveryKey);
        if (savedRaw) {
          try {
            const saved = JSON.parse(savedRaw) as {
              sessionId: number;
              scheduleId: number;
              sessionToken?: string;
              currentIndex?: number;
            };
            if (saved.sessionId) {
              const recovered = await api.getSessionData(saved.sessionId);
              if (recovered && recovered.status === 'IN_PROGRESS') {
                applyRestoredSession(recovered, saved.currentIndex || 0);
                if (saved.scheduleId) setSelectedScheduleId(saved.scheduleId);
                return;
              }
            }
          } catch {
            sessionStorage.removeItem(recoveryKey);
          }
        }

        // Fallback: resume any IN_PROGRESS session returned directly by backend
        const inProgressExam = data.find((ex) => ex.my_session_status === 'IN_PROGRESS' && ex.my_session_id);
        if (inProgressExam && inProgressExam.my_session_id) {
          try {
            const recovered = await api.getSessionData(inProgressExam.my_session_id);
            if (recovered && recovered.status === 'IN_PROGRESS') {
              applyRestoredSession(recovered, 0);
              setSelectedScheduleId(inProgressExam.id);
              sessionStorage.setItem(
                recoveryKey,
                JSON.stringify({
                  sessionId: recovered.sessionId,
                  scheduleId: inProgressExam.id,
                  sessionToken: recovered.sessionToken,
                  currentIndex: 0
                })
              );
            }
          } catch {
            // Keep token form accessible
          }
        }
      } catch {
        // Ignore
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [getRecoveryKey, applyRestoredSession]);

  // Persist current question index on navigation so F5 returns to same item
  useEffect(() => {
    if (!activeSession) return;
    try {
      const recoveryKey = getRecoveryKey();
      const raw = sessionStorage.getItem(recoveryKey);
      const prev = raw ? JSON.parse(raw) : {};
      sessionStorage.setItem(
        recoveryKey,
        JSON.stringify({
          ...prev,
          sessionId: activeSession.sessionId,
          scheduleId: activeSession.schedule?.id || selectedScheduleId,
          sessionToken: activeSession.sessionToken,
          currentIndex
        })
      );
    } catch {
      // Ignore storage errors
    }
  }, [activeSession, currentIndex, selectedScheduleId, getRecoveryKey]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const selectedSchedule = schedules.find((s) => s.id === selectedScheduleId);
  const requiresToken = selectedSchedule ? selectedSchedule.require_token !== 0 : true;

  const handleStartExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (schedules.length === 0 || !selectedScheduleId) {
      toastError('Tidak Ada Jadwal', 'Belum ada jadwal ujian yang tersedia untuk kelas Anda saat ini.');
      return;
    }
    if (requiresToken && !tokenInput.trim()) {
      toastError('Token Kosong', 'Harap masukkan token ujian dari pengawas');
      return;
    }
    setStarting(true);
    try {
      const recoveryKey = getRecoveryKey();
      const savedRaw = sessionStorage.getItem(recoveryKey);
      const savedSessionToken = savedRaw ? JSON.parse(savedRaw)?.sessionToken : undefined;
      const data = await api.startExam(
        selectedScheduleId,
        tokenInput.trim(),
        getOrCreateDeviceFingerprint(),
        savedSessionToken
      );
      if (data.status === 'SUBMITTED') {
        sessionStorage.removeItem(recoveryKey);
        setExamResult(data);
        setActiveSession(null);
        toastSuccess('Ujian Telah Selesai', data.message);
      } else {
        applyRestoredSession(data, 0);
        sessionStorage.setItem(
          recoveryKey,
          JSON.stringify({
            sessionId: data.sessionId,
            scheduleId: selectedScheduleId,
            sessionToken: data.sessionToken,
            currentIndex: 0
          })
        );

        // Try requesting fullscreen for proctored mode
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().catch(() => {});
        }

        toastSuccess('Sesi Ujian Dimulai', 'Selamat mengerjakan, kerjakan dengan jujur dan teliti.');
      }
    } catch (err: unknown) {
      toastError('Gagal Masuk Ujian', err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const currentQuestion = activeSession?.questions?.[currentIndex];

  const enqueueOfflineItem = useCallback((sessId: number, item: QueuedAnswer) => {
    const key = getQueueKey(sessId);
    const existing = getOfflineQueue(sessId);
    const filtered = existing.filter((q) => q.questionId !== item.questionId);
    filtered.push(item);
    localStorage.setItem(key, JSON.stringify(filtered));
    setOfflineQueueCount(filtered.length);
    setSyncStatus('OFFLINE_BUFFER');
  }, [getOfflineQueue]);

  const handleAnswerChange = async (answerValue: string) => {
    if (!activeSession || !currentQuestion || isLocked) return;

    const qId = currentQuestion.question_id;
    const nextVer = (answerVersionsRef.current[qId] || 1) + 1;
    answerVersionsRef.current[qId] = nextVer;

    const idempotencyKey = `ans-${activeSession.sessionId}-${qId}-${Date.now()}`;

    // Optimistically update local questions state
    const updatedQuestions = [...activeSession.questions];
    updatedQuestions[currentIndex] = {
      ...currentQuestion,
      student_answer: answerValue,
      answer_version: nextVer
    };
    setActiveSession({ ...activeSession, questions: updatedQuestions });

    setSyncStatus('SAVING');

    try {
      const res = await api.saveAnswer(
        activeSession.sessionId,
        qId,
        answerValue,
        currentQuestion.is_doubtful === 1,
        nextVer,
        idempotencyKey
      );

      if (res && res.stale) {
        toastWarning('Konflik Versi', res.message);
      } else {
        const remainingCount = getOfflineQueue(activeSession.sessionId).length;
        setOfflineQueueCount(remainingCount);
        setSyncStatus(remainingCount > 0 ? 'OFFLINE_BUFFER' : 'SYNCED');
      }
    } catch {
      enqueueOfflineItem(activeSession.sessionId, {
        sessionId: activeSession.sessionId,
        questionId: qId,
        studentAnswer: answerValue,
        isDoubtful: currentQuestion.is_doubtful === 1,
        answerVersion: nextVer,
        idempotencyKey,
        queuedAt: Date.now()
      });
    }
  };

  const handleToggleDoubtful = async () => {
    if (!activeSession || !currentQuestion || isLocked) return;
    const newDoubtful = currentQuestion.is_doubtful === 1 ? 0 : 1;
    const qId = currentQuestion.question_id;
    const nextVer = (answerVersionsRef.current[qId] || 1) + 1;
    answerVersionsRef.current[qId] = nextVer;

    const idempotencyKey = `doubt-${activeSession.sessionId}-${qId}-${Date.now()}`;

    const updatedQuestions = [...activeSession.questions];
    updatedQuestions[currentIndex] = {
      ...currentQuestion,
      is_doubtful: newDoubtful,
      answer_version: nextVer
    };
    setActiveSession({ ...activeSession, questions: updatedQuestions });
    setSyncStatus('SAVING');

    try {
      await api.saveAnswer(
        activeSession.sessionId,
        qId,
        currentQuestion.student_answer,
        newDoubtful === 1,
        nextVer,
        idempotencyKey
      );
      const remainingCount = getOfflineQueue(activeSession.sessionId).length;
      setOfflineQueueCount(remainingCount);
      setSyncStatus(remainingCount > 0 ? 'OFFLINE_BUFFER' : 'SYNCED');
    } catch {
      enqueueOfflineItem(activeSession.sessionId, {
        sessionId: activeSession.sessionId,
        questionId: qId,
        studentAnswer: currentQuestion.student_answer,
        isDoubtful: newDoubtful === 1,
        answerVersion: nextVer,
        idempotencyKey,
        queuedAt: Date.now()
      });
    }
  };

  const handleFinishExam = async (_isAutoFinish = false) => {
    if (!activeSession || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await flushOfflineQueue(activeSession.sessionId);
      const res = await api.finishExam(activeSession.sessionId);
      sessionStorage.removeItem(getRecoveryKey());
      toastSuccess('Ujian Berhasil Diserahkan', 'Seluruh jawaban Anda telah disimpan ke server.');
      setIsFinishModalOpen(false);
      setExamResult(res);
      setActiveSession(null);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    } catch (err: unknown) {
      toastError('Gagal Mengakhiri Ujian', err instanceof Error ? err.message : String(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };
  handleFinishExamRef.current = handleFinishExam;

  const formatTimer = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // 1. Initial State: Token Input Entry
  if (!activeSession) {
    return (
      <div className="space-y-6 max-w-2xl mx-auto">
        <PageHeader
          title="Ruang Konfirmasi Pelaksanaan Ujian"
          subtitle="Masukkan token ujian yang diberikan oleh Pengawas Lab untuk memulai tes"
          breadcrumb={['Peserta', 'Konfirmasi Ujian']}
        />

        {examResult && (
          <div className="p-6 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
            <h3 className="text-lg font-bold text-emerald-900">Ujian Telah Berhasil Diserahkan!</h3>
            <p className="text-xs text-emerald-800">
              Jawaban Anda telah tersimpan secara permanen pada basis data server CBT sekolah.
            </p>
            {examResult.result ? (
              <div className="inline-block p-4 rounded-xl bg-white border border-emerald-200 mt-2 shadow-xs">
                <span className="text-xs text-slate-500 font-bold uppercase block">Nilai Anda:</span>
                <span className="text-3xl font-black text-blue-700">{examResult.result.total_score}</span>
              </div>
            ) : (
              <p className="text-[11px] text-emerald-700 font-medium bg-white/80 inline-block px-3 py-1.5 rounded-lg border border-emerald-200">
                Nilai ujian dirahasiakan dan akan diumumkan oleh Panitia / Guru sesuai jadwal sekolah.
              </p>
            )}
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm">
            <LoadingSkeleton count={3} height="h-12" />
          </div>
        ) : schedules.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/80 p-8 shadow-sm text-center space-y-2">
            <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto" />
            <h3 className="text-sm font-bold text-slate-900">Belum Ada Jadwal Ujian Aktif untuk Kelas Anda</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Saat ini belum tersedia ujian aktif yang disetujui untuk rombongan belajar Anda, atau waktu pelaksanaan ujian berada di luar rentang jadwal.
            </p>
          </div>
        ) : (
          <form onSubmit={handleStartExam} className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-8 shadow-sm space-y-5">
            <div className="border-b border-slate-100 pb-4">
              <h3 className="text-base font-bold text-slate-900">Konfirmasi Lembar Asesmen &mdash; {applicationName}</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {schoolName} &bull; Tahun Ajaran {settings?.academic_year || '2026/2027'}
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Pilih Paket Ujian yang Diikuti *</label>
              <select
                value={selectedScheduleId}
                onChange={(e) => setSelectedScheduleId(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold focus:outline-none focus:border-blue-500"
              >
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.subject_name}) - {s.duration_minutes} Menit
                    {s.my_session_status === 'IN_PROGRESS' ? ' [Lanjutkan Sesi]' : s.my_session_status === 'SUBMITTED' ? ' [Sudah Selesai]' : ''}
                  </option>
                ))}
              </select>
            </div>

            {requiresToken ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Token Ujian 6 Karakter (Dari Pengawas) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value.toUpperCase())}
                  placeholder="CONTOH: TKASM1"
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 font-mono text-center tracking-widest text-lg font-black text-blue-700 uppercase focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                />
                <p className="text-[11px] text-slate-400 mt-1 text-center">
                  Token bersifat rahasia dan dirilis oleh pengawas di ruang laboratorium.
                </p>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-cyan-50 border border-cyan-200 text-cyan-800 text-xs text-center font-medium">
                Paket ujian ini tidak memerlukan token pengawas. Anda dapat langsung memulai pengerjaan soal.
              </div>
            )}

            <div className="pt-2">
              <button
                type="submit"
                disabled={starting || schedules.length === 0}
                className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 via-blue-700 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-bold text-sm shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
              >
                {starting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Memverifikasi Token & Mempersiapkan Soal...</span>
                  </>
                ) : (
                  <>
                    <PlayCircle className="w-5 h-5" />
                    <span>{selectedSchedule?.my_session_status === 'IN_PROGRESS' ? 'Lanjutkan Mengerjakan Ujian' : 'Mulai Mengerjakan Ujian'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  // 2. Active Exam Session Interface
  const answeredCount = activeSession.questions.filter((q: any) => q.student_answer !== null && q.student_answer !== '').length;

  return (
    <div className="space-y-4 max-w-6xl mx-auto selection:bg-cyan-500 selection:text-white">
      {/* Session Locked Full-Screen Overlay */}
      {isLocked && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-8 max-w-lg w-full text-center space-y-4 shadow-2xl border border-rose-200">
            <div className="w-16 h-16 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
              <Lock className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-black text-slate-900">Sesi Ujian Anda Terkunci</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Terdeteksi peringatan perpindahan jendela atau aktivitas di luar layar ujian yang telah mencapai batas maksimum (3 kali).
            </p>
            <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 text-amber-800 text-xs font-semibold">
              Silakan angkat tangan dan panggil Pengawas Lab untuk memverifikasi dan membuka kunci ujian Anda.
            </div>
            <div className="pt-2">
              <button
                onClick={async () => {
                  try {
                    const sync = await api.syncTimer(activeSession.sessionId, activeSession.sessionToken);
                    if (!sync.isLocked) {
                      setIsLocked(false);
                      setSyncStatus('SYNCED');
                      toastSuccess('Kunci Dibuka', 'Sesi Anda telah dibuka oleh pengawas.');
                    } else {
                      toastWarning('Masih Terkunci', 'Pengawas belum membuka kunci sesi Anda.');
                    }
                  } catch {
                    // Ignore
                  }
                }}
                className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md"
              >
                <RefreshCw className="w-4 h-4 text-cyan-400" />
                <span>Cek Status Pembukaan Kunci</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Warning Alert Modal */}
      <Modal
        isOpen={showWarningModal}
        onClose={() => setShowWarningModal(false)}
        title="Peringatan Integritas Ujian"
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="text-xs font-bold text-amber-900 block">Pelanggaran Terdeteksi</span>
              <p className="text-xs text-amber-800 leading-relaxed">{warningMessage}</p>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Sistem pengawasan merekam seluruh perpindahan fokus tab dan jendela. Jika pelanggaran mencapai 3 kali, ujian akan terkunci secara otomatis.
          </p>
          <div className="flex justify-end pt-2">
            <button
              onClick={() => setShowWarningModal(false)}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
            >
              Saya Mengerti & Lanjutkan
            </button>
          </div>
        </div>
      </Modal>

      {/* Sticky Exam Top Bar */}
      <div className="sticky top-16 z-20 bg-slate-900 text-white p-3.5 sm:p-4 rounded-2xl shadow-lg border border-slate-800 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-600 text-white font-black text-sm flex items-center justify-center shadow-xs">
            {currentIndex + 1}
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-white truncate max-w-xs sm:max-w-md">
              {activeSession.schedule.title}
            </h3>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-[11px] text-cyan-400 font-semibold">{activeSession.schedule.subject_name}</span>

              {/* Sync Status Indicator */}
              {syncStatus === 'SAVING' && (
                <span className="inline-flex items-center gap-1 text-[10px] text-blue-300 font-semibold bg-blue-950 px-2 py-0.5 rounded-full border border-blue-800 animate-pulse">
                  <Loader2 className="w-2.5 h-2.5 animate-spin" /> Menyimpan...
                </span>
              )}
              {syncStatus === 'OFFLINE_BUFFER' && (
                <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 font-semibold bg-amber-950 px-2 py-0.5 rounded-full border border-amber-800">
                  <Database className="w-2.5 h-2.5" /> Buffer Lokal ({offlineQueueCount})
                </span>
              )}
              {syncStatus === 'SYNCED' && (
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 font-semibold bg-emerald-950 px-2 py-0.5 rounded-full border border-emerald-800">
                  <CheckCircle2 className="w-2.5 h-2.5" /> Tersimpan di Server
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Server Clock Countdown & Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={toggleFullscreen}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs transition-colors cursor-pointer"
            title={isFullscreen ? 'Keluar Layar Penuh' : 'Mode Layar Penuh'}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border font-mono font-bold text-xs sm:text-sm shadow-xs ${
              remainingSeconds < 300
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse'
                : 'bg-slate-800 text-cyan-400 border-slate-700'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Sisa Waktu: {formatTimer(remainingSeconds)}</span>
          </div>

          <button
            onClick={() => setIsFinishModalOpen(true)}
            className="px-3 sm:px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Kirim Jawaban</span>
          </button>
        </div>
      </div>

      {/* Main Exam Grid: Question Body & Number Palette */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
        {/* Left Column: Question Stimulus, Text, Options */}
        <div className="lg:col-span-3 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 shadow-sm space-y-5">
            {/* Question Type Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold border border-blue-200">
                  {currentQuestion?.question_type === 1 && 'Pilihan Ganda (PG)'}
                  {currentQuestion?.question_type === 2 && 'Pilihan Ganda Kompleks (PGK)'}
                  {currentQuestion?.question_type === 3 && 'Menjodohkan (Matching)'}
                  {currentQuestion?.question_type === 4 && 'Isian Singkat'}
                  {currentQuestion?.question_type === 5 && 'Uraian / Esai'}
                </span>
                <span className="text-xs text-slate-400">Bobot: {currentQuestion?.points} Poin</span>
              </div>

              <button
                onClick={handleToggleDoubtful}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  currentQuestion?.is_doubtful === 1
                    ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-amber-50 hover:text-amber-700'
                }`}
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{currentQuestion?.is_doubtful === 1 ? 'Ragu-ragu (Ditandai)' : 'Ragu-ragu'}</span>
              </button>
            </div>

            {/* Stimulus */}
            {currentQuestion?.stimulus && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed rz-question-content">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Wacana / Stimulus:
                </span>
                <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(currentQuestion.stimulus) }} />
              </div>
            )}

            {/* Question Media Image */}
            {currentQuestion?.media_url && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex justify-center">
                <img
                  src={currentQuestion.media_url}
                  alt="Media Gambar Soal"
                  className="max-h-72 rounded-lg object-contain bg-white p-1"
                />
              </div>
            )}

            {/* Question Text */}
            <div className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed rz-question-content">
              <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(currentQuestion?.question_text || '') }} />
            </div>

            {/* Dynamic Interactive Input per Question Type */}
            <div className="pt-2">
              {/* 1. Single Choice (PG) */}
              {currentQuestion?.question_type === 1 && (
                <div className="space-y-2.5">
                  {currentQuestion.options?.map((opt: any) => {
                    const isSelected = currentQuestion.student_answer === opt.label;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => handleAnswerChange(opt.label)}
                        className={`w-full text-left p-3.5 sm:p-4 rounded-xl border flex items-center gap-3 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50/80 border-blue-500 text-blue-900 shadow-xs ring-1 ring-blue-500'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`w-7 h-7 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 border ${
                            isSelected
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {opt.label}
                        </div>
                        <span className="text-xs sm:text-sm font-medium">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 2. Complex Multiple Choice (PGK) */}
              {currentQuestion?.question_type === 2 && (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-400 italic">Pilihlah satu atau lebih jawaban yang benar:</p>
                  {currentQuestion.options?.map((opt: any) => {
                    const selectedList: string[] = currentQuestion.student_answer
                      ? JSON.parse(currentQuestion.student_answer)
                      : [];
                    const isSelected = selectedList.includes(opt.label);

                    const toggleChoice = () => {
                      const next = isSelected
                        ? selectedList.filter((x) => x !== opt.label)
                        : [...selectedList, opt.label];
                      handleAnswerChange(JSON.stringify(next));
                    };

                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={toggleChoice}
                        className={`w-full text-left p-3.5 sm:p-4 rounded-xl border flex items-center gap-3 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-cyan-50/80 border-cyan-500 text-cyan-900 shadow-xs ring-1 ring-cyan-500'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border text-xs font-bold ${
                            isSelected
                              ? 'bg-cyan-600 text-white border-cyan-600'
                              : 'bg-white text-transparent border-slate-300'
                          }`}
                        >
                          ✓
                        </div>
                        <span className="font-bold text-xs text-slate-600 w-5">{opt.label}.</span>
                        <span className="text-xs sm:text-sm font-medium">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* 3. Menjodohkan (Matching) */}
              {currentQuestion?.question_type === 3 && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-400 italic">Pasangkan premis di kiri dengan target di kanan:</p>
                  {currentQuestion.matching_pairs?.premises?.map((premise: string) => {
                    const studentMap = currentQuestion.student_answer ? JSON.parse(currentQuestion.student_answer) : {};
                    const selectedTarget = studentMap[premise] || '';

                    return (
                      <div
                        key={premise}
                        className="p-3 sm:p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <span className="text-xs sm:text-sm font-bold text-slate-800">{premise}</span>
                        <select
                          value={selectedTarget}
                          onChange={(e) => {
                            const next = { ...studentMap, [premise]: e.target.value };
                            handleAnswerChange(JSON.stringify(next));
                          }}
                          className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white font-semibold focus:outline-none focus:border-cyan-500"
                        >
                          <option value="">-- Pilih Pasangan Cocok --</option>
                          {currentQuestion.matching_pairs?.availableTargets?.map((tgt: string) => (
                            <option key={tgt} value={tgt}>
                              {tgt}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 4. Short Answer */}
              {currentQuestion?.question_type === 4 && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-600">Jawaban Singkat Anda:</label>
                  <input
                    type="text"
                    value={currentQuestion.student_answer || ''}
                    onChange={(e) => handleAnswerChange(e.target.value)}
                    placeholder="Ketik jawaban singkat Anda di sini..."
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm font-semibold focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
                  />
                </div>
              )}

              {/* 5. Essay / Uraian */}
              {currentQuestion?.question_type === 5 && (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-600">Uraian Jawaban Anda:</label>
                  <textarea
                    rows={6}
                    value={currentQuestion.student_answer || ''}
                    onChange={(e) => handleAnswerChange(e.target.value)}
                    placeholder="Tuliskan analisis, langkah penyelesaian, dan penjelasan lengkap Anda..."
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 text-sm font-normal focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Navigation Controls */}
          <div className="flex items-center justify-between gap-3">
            <button
              onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
              disabled={currentIndex === 0}
              className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Sebelumnya</span>
            </button>

            <span className="text-xs font-bold text-slate-500">
              Butir {currentIndex + 1} dari {activeSession.questions.length}
            </span>

            <button
              onClick={() => setCurrentIndex((prev) => Math.min(activeSession.questions.length - 1, prev + 1))}
              disabled={currentIndex === activeSession.questions.length - 1}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
            >
              <span>Berikutnya</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Right Column: Interactive Question Palette */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">Navigasi Soal</h4>
            <span className="text-xs font-bold text-cyan-600">
              {answeredCount}/{activeSession.questions.length} Selesai
            </span>
          </div>

          {/* Palette Grid */}
          <div className="grid grid-cols-5 gap-2 max-h-72 overflow-y-auto pr-1">
            {activeSession.questions.map((q: any, idx: number) => {
              const hasAnswer = q.student_answer !== null && q.student_answer !== '';
              const isCurrent = idx === currentIndex;
              const isDoubtful = q.is_doubtful === 1;

              let btnStyle = 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200';
              if (hasAnswer) btnStyle = 'bg-blue-600 text-white border-blue-600';
              if (isDoubtful) btnStyle = 'bg-amber-500 text-white border-amber-500';
              if (isCurrent) btnStyle += ' ring-2 ring-cyan-400 ring-offset-2';

              return (
                <button
                  key={q.question_id}
                  onClick={() => setCurrentIndex(idx)}
                  className={`h-9 rounded-xl font-bold text-xs flex items-center justify-center transition-all cursor-pointer border ${btnStyle}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-500">
            <div className="flex items-center gap-2">
              <div className="w-3.5 h-3.5 rounded bg-blue-600" />
              <span>Sudah Dijawab ({answeredCount})</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3.5 h-3.5 rounded bg-amber-500" />
              <span>Ragu-ragu</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3.5 h-3.5 rounded bg-slate-100 border border-slate-300" />
              <span>Belum Dijawab</span>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Modal to Finish Exam */}
      <Modal
        isOpen={isFinishModalOpen}
        onClose={() => setIsFinishModalOpen(false)}
        title="Konfirmasi Selesai Ujian"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Apakah Anda yakin ingin menyelesaikan dan mengirimkan seluruh lembar jawaban ujian ini ke server?
          </p>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Total Butir Soal:</span>
              <span className="font-bold text-slate-800">{activeSession.questions.length}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Sudah Terjawab:</span>
              <span className="font-bold text-emerald-600">{answeredCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Belum Terjawab:</span>
              <span className="font-bold text-rose-600">{activeSession.questions.length - answeredCount}</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              onClick={() => setIsFinishModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Lanjutkan Mengerjakan
            </button>
            <button
              onClick={() => handleFinishExam(false)}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Mengirimkan...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Ya, Selesaikan Ujian</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
