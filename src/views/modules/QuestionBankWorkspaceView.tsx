import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { api, getStoredToken, downloadAuthorizedFile } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Modal } from '../../components/common/Modal';
import { sanitizeHtml } from '../../utils/sanitizeHtml';
import {
  QuestionBankItem,
  QuestionItem,
  QuestionImportPreview,
  CompilationStatus,
  QuestionBankManuscriptResponse
} from '../../types';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Plus,
  Edit3,
  Trash2,
  Eye,
  Search,
  FileSpreadsheet,
  FileText,
  Upload,
  Download,
  Send,
  Lock,
  Check,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  X,
  ListChecks,
  Sparkles,
  Copy,
  Printer
} from 'lucide-react';

interface QuestionBankWorkspaceViewProps {
  bankId: number;
  onBack: () => void;
}

type WorkspaceTab = 'list' | 'form' | 'import-excel' | 'import-word' | 'preview' | 'progress';

interface MatchingPair {
  premise: string;
  target: string;
}

interface QuestionEditorState {
  question_type: 1 | 2 | 3 | 4 | 5;
  stimulus: string;
  question_text: string;
  answer_key: string;
  discussion: string;
  difficulty: number;
  points: number;
  media_url: string;
  options: Array<{ option_label: string; option_text: string; is_correct: number; sort_order: number }>;
  matchingPairs: MatchingPair[];
  shortAcceptedText: string;
}

const DEFAULT_OPTIONS = [
  { option_label: 'A', option_text: '', is_correct: 1, sort_order: 1 },
  { option_label: 'B', option_text: '', is_correct: 0, sort_order: 2 },
  { option_label: 'C', option_text: '', is_correct: 0, sort_order: 3 },
  { option_label: 'D', option_text: '', is_correct: 0, sort_order: 4 },
  { option_label: 'E', option_text: '', is_correct: 0, sort_order: 5 }
];

const DEFAULT_PAIRS: MatchingPair[] = [
  { premise: '', target: '' },
  { premise: '', target: '' },
  { premise: '', target: '' }
];

const TYPE_LABELS: Record<number, string> = {
  1: 'Pilihan Ganda',
  2: 'PG Kompleks',
  3: 'Menjodohkan',
  4: 'Isian Singkat',
  5: 'Uraian / Esai'
};

function formatAnswerKeyPreview(question: { question_type: number; answer_key: string }): string {
  const raw = (question.answer_key || '').trim();
  if (!raw) return '-';
  if (question.question_type === 3) {
    try {
      const parsed = JSON.parse(raw);
      const pairs = Array.isArray(parsed?.pairs) ? parsed.pairs : Array.isArray(parsed) ? parsed : [];
      if (pairs.length > 0) {
        return pairs
          .map((p: { premise?: string; target?: string }) => `${p.premise ?? ''} -> ${p.target ?? ''}`)
          .join(' | ');
      }
    } catch {
      return raw;
    }
  }
  if (question.question_type === 4) {
    try {
      const parsed = JSON.parse(raw);
      const accepted = Array.isArray(parsed?.accepted) ? parsed.accepted : Array.isArray(parsed) ? parsed : [];
      if (accepted.length > 0) {
        return accepted.join(' / ');
      }
    } catch {
      return raw;
    }
  }
  if (question.question_type === 2 && raw.startsWith('[')) {
    try {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return arr.join(', ');
    } catch {
      return raw;
    }
  }
  return raw;
}

const STATUS_META: Record<CompilationStatus, { label: string; badgeClass: string }> = {
  BELUM_MULAI: { label: 'Belum Mulai', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
  SEDANG_DIKERJAKAN: { label: 'Sedang Dikerjakan', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  MENUNGGU_PEMERIKSAAN: { label: 'Menunggu Pemeriksaan', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  PERLU_REVISI: { label: 'Perlu Revisi', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200' },
  SELESAI: { label: 'Selesai & Disetujui', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
};

function createEmptyEditorState(): QuestionEditorState {
  return {
    question_type: 1,
    stimulus: '',
    question_text: '',
    answer_key: 'A',
    discussion: '',
    difficulty: 2,
    points: 10,
    media_url: '',
    options: DEFAULT_OPTIONS.map((o) => ({ ...o })),
    matchingPairs: DEFAULT_PAIRS.map((p) => ({ ...p })),
    shortAcceptedText: ''
  };
}

function parseQuestionToEditor(q: QuestionItem): QuestionEditorState {
  const baseOptions = ['A', 'B', 'C', 'D', 'E'].map((label, idx) => {
    const found = q.options?.find((o) => o.option_label === label);
    return {
      option_label: label,
      option_text: found?.option_text || '',
      is_correct: found?.is_correct ? 1 : 0,
      sort_order: idx + 1
    };
  });

  // Sync PG / PGK is_correct from answer_key if options table had 0s
  if (q.question_type === 1) {
    const key = (q.answer_key || 'A').trim().toUpperCase();
    baseOptions.forEach((o) => {
      o.is_correct = o.option_label === key ? 1 : 0;
    });
  } else if (q.question_type === 2) {
    let keys: string[] = [];
    try {
      const parsed = JSON.parse(q.answer_key || '[]');
      if (Array.isArray(parsed)) keys = parsed.map((k) => String(k).trim().toUpperCase());
    } catch {
      keys = (q.answer_key || '').split(/[,;]+/).map((k) => k.trim().toUpperCase()).filter(Boolean);
    }
    baseOptions.forEach((o) => {
      o.is_correct = keys.includes(o.option_label) ? 1 : 0;
    });
  }

  let matchingPairs: MatchingPair[] = DEFAULT_PAIRS.map((p) => ({ ...p }));
  if (q.question_type === 3 && q.answer_key) {
    try {
      const parsed = JSON.parse(q.answer_key);
      if (parsed && Array.isArray(parsed.pairs) && parsed.pairs.length > 0) {
        matchingPairs = parsed.pairs.map((p: any) => ({
          premise: String(p.premise || ''),
          target: String(p.target || '')
        }));
      }
    } catch {
      // leave defaults
    }
  }

  let shortAcceptedText = '';
  if (q.question_type === 4 && q.answer_key) {
    try {
      const parsed = JSON.parse(q.answer_key);
      if (parsed && Array.isArray(parsed.accepted)) {
        shortAcceptedText = parsed.accepted.join(', ');
      } else {
        shortAcceptedText = q.answer_key;
      }
    } catch {
      shortAcceptedText = q.answer_key;
    }
  }

  return {
    question_type: q.question_type,
    stimulus: q.stimulus || '',
    question_text: q.question_text || '',
    answer_key: q.answer_key || '',
    discussion: q.discussion || '',
    difficulty: q.difficulty || 2,
    points: q.points || 10,
    media_url: q.media_url || '',
    options: baseOptions,
    matchingPairs,
    shortAcceptedText
  };
}

export const QuestionBankWorkspaceView: React.FC<QuestionBankWorkspaceViewProps> = ({ bankId, onBack }) => {
  const { user } = useAuth();
  const { success: toastSuccess, error: toastError } = useToast();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bank, setBank] = useState<QuestionBankItem | null>(null);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('list');

  // List tab states
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<number | 'all'>('all');
  const [filterValidity, setFilterValidity] = useState<'all' | 'valid' | 'invalid'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [inspectQuestion, setInspectQuestion] = useState<QuestionItem | null>(null);
  const [deleteTargetQuestion, setDeleteTargetQuestion] = useState<QuestionItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form tab states
  const [editingQuestionId, setEditingQuestionId] = useState<number | null>(null);
  const [editingQuestionNumber, setEditingQuestionNumber] = useState<number | null>(null);
  const [editor, setEditor] = useState<QuestionEditorState>(createEmptyEditorState());
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingActionAfterDiscard, setPendingActionAfterDiscard] = useState<(() => void) | null>(null);

  // Import Excel/Word tab states
  const [importPreview, setImportPreview] = useState<QuestionImportPreview | null>(null);
  const [importFilter, setImportFilter] = useState<'all' | 'valid' | 'invalid'>('all');
  const [importFilename, setImportFilename] = useState('');
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [isConfirmingImport, setIsConfirmingImport] = useState(false);
  const [importResult, setImportResult] = useState<{ totalRows: number; imported: number; skipped: number; errors: string[] } | null>(null);

  // Preview tab states
  const [previewIdx, setPreviewIdx] = useState(0);
  const [showPreviewKeys, setShowPreviewKeys] = useState(true);

  // Progress / submit workflow states
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [submittingBank, setSubmittingBank] = useState(false);

  // Phase 9.1: Duplicate & Export/Manuscript states
  const [duplicatingId, setDuplicatingId] = useState<number | null>(null);
  const [exportingType, setExportingType] = useState<'excel' | 'word' | null>(null);
  const [manuscriptOpen, setManuscriptOpen] = useState(false);
  const [manuscriptLoading, setManuscriptLoading] = useState(false);
  const [manuscript, setManuscript] = useState<QuestionBankManuscriptResponse | null>(null);
  const [manuscriptShowKeys, setManuscriptShowKeys] = useState(true);
  const [manuscriptShowDiscussion, setManuscriptShowDiscussion] = useState(false);

  const fetchBankDetail = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const data = await api.getQuestionBankById(bankId);
      setBank(data.bank);
      setQuestions(data.questions || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setLoadError(msg);
      toastError('Gagal Membuka Ruang Kerja Bank Soal', msg);
    } finally {
      setLoading(false);
    }
  }, [bankId, toastError]);

  useEffect(() => {
    fetchBankDetail();
  }, [fetchBankDetail]);

  // Browser navigation guard when editing unsaved question
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const isLockedForCurrentUser = useMemo(() => {
    if (!bank) return false;
    if (user?.roleName === 'admin' || user?.roleName === 'operator') return false;
    return bank.compilation_status === 'MENUNGGU_PEMERIKSAAN' || bank.compilation_status === 'SELESAI';
  }, [bank, user?.roleName]);

  const guardUnsaved = (action: () => void) => {
    if (isDirty && activeTab === 'form') {
      setPendingActionAfterDiscard(() => action);
      return;
    }
    action();
  };

  const switchTab = (nextTab: WorkspaceTab) => {
    if (nextTab === activeTab) return;
    guardUnsaved(() => {
      setIsDirty(false);
      setImportPreview(null);
      setImportResult(null);
      setImportFilename('');
      setActiveTab(nextTab);
    });
  };

  const handleStartNewQuestion = () => {
    if (isLockedForCurrentUser) {
      toastError('Bank Soal Terkunci', 'Status saat ini tidak mengizinkan penambahan soal baru.');
      return;
    }
    guardUnsaved(() => {
      setEditingQuestionId(null);
      setEditingQuestionNumber(null);
      setEditor(createEmptyEditorState());
      setIsDirty(false);
      setActiveTab('form');
    });
  };

  const handleEditQuestion = (q: QuestionItem) => {
    if (isLockedForCurrentUser) {
      toastError('Bank Soal Terkunci', 'Hubungi Admin apabila perlu membuka kembali penyusunan untuk revisi.');
      return;
    }
    guardUnsaved(() => {
      setEditingQuestionId(q.id);
      setEditingQuestionNumber(q.question_number);
      setEditor(parseQuestionToEditor(q));
      setIsDirty(false);
      setActiveTab('form');
    });
  };

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toastError('Format Gambar Tidak Valid', 'Pilih file gambar PNG, JPG, JPEG, atau WEBP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toastError('Ukuran Gambar Terlalu Besar', 'Maksimal ukuran gambar per butir soal adalah 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setEditor((prev) => ({ ...prev, media_url: String(reader.result || '') }));
      setIsDirty(true);
    };
    reader.readAsDataURL(file);
  };

  const buildQuestionPayload = () => {
    const qText = editor.question_text.trim();
    if (!qText) {
      throw new Error('Redaksi pertanyaan tidak boleh kosong.');
    }
    if (!Number.isFinite(Number(editor.points)) || Number(editor.points) <= 0) {
      throw new Error('Bobot poin harus lebih dari 0.');
    }

    let finalAnswerKey = editor.answer_key.trim();
    let finalOptions: Array<{ option_label: string; option_text: string; is_correct: number; sort_order: number }> = [];

    if (editor.question_type === 1) {
      finalOptions = editor.options.filter((o) => o.option_text.trim().length > 0);
      if (finalOptions.length < 3) {
        throw new Error('Pilihan Ganda minimal memiliki 3 opsi jawaban yang terisi (A, B, C).');
      }
      const chosen = finalOptions.find((o) => o.option_label === editor.answer_key);
      if (!chosen) {
        throw new Error(`Opsi kunci "${editor.answer_key}" belum diisi teks jawabannya.`);
      }
      finalAnswerKey = editor.answer_key;
      finalOptions = finalOptions.map((o, idx) => ({
        ...o,
        sort_order: idx + 1,
        is_correct: o.option_label === finalAnswerKey ? 1 : 0
      }));
    } else if (editor.question_type === 2) {
      finalOptions = editor.options.filter((o) => o.option_text.trim().length > 0);
      if (finalOptions.length < 3) {
        throw new Error('PG Kompleks minimal memiliki 3 opsi jawaban yang terisi.');
      }
      const selected = finalOptions.filter((o) => o.is_correct === 1).map((o) => o.option_label);
      if (selected.length === 0) {
        throw new Error('Centang minimal satu pilihan jawaban yang benar untuk PG Kompleks.');
      }
      finalAnswerKey = JSON.stringify(selected);
      finalOptions = finalOptions.map((o, idx) => ({ ...o, sort_order: idx + 1 }));
    } else if (editor.question_type === 3) {
      const cleanPairs = editor.matchingPairs
        .map((p) => ({ premise: p.premise.trim(), target: p.target.trim() }))
        .filter((p) => p.premise && p.target);
      if (cleanPairs.length < 2) {
        throw new Error('Soal Menjodohkan minimal memiliki 2 pasangan premis dan target yang terisi lengkap.');
      }
      finalAnswerKey = JSON.stringify({ pairs: cleanPairs });
    } else if (editor.question_type === 4) {
      const variants = editor.shortAcceptedText
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      if (variants.length === 0) {
        throw new Error('Kunci jawaban Isian Singkat wajib diisi.');
      }
      finalAnswerKey = variants.length > 1 ? JSON.stringify({ accepted: variants }) : variants[0];
    } else if (editor.question_type === 5) {
      if (!finalAnswerKey) {
        throw new Error('Pedoman rubrik penilaian Esai wajib diisi.');
      }
    }

    return {
      question_type: editor.question_type,
      stimulus: editor.stimulus.trim() || undefined,
      question_text: qText,
      answer_key: finalAnswerKey,
      discussion: editor.discussion.trim() || undefined,
      difficulty: editor.difficulty,
      points: Number(editor.points),
      media_url: editor.media_url.trim() || null,
      options: finalOptions
    };
  };

  const handleSaveQuestion = async (addAnother: boolean) => {
    try {
      const payload = buildQuestionPayload();
      setSaving(true);
      if (editingQuestionId) {
        await api.updateQuestion(editingQuestionId, payload);
        toastSuccess('Soal Diperbarui', `Butir soal #${editingQuestionNumber} berhasil disimpan.`);
      } else {
        const created = await api.addQuestion(bankId, payload);
        toastSuccess('Soal Tersimpan', `Butir soal #${created.question_number} berhasil ditambahkan ke bank soal.`);
      }

      setIsDirty(false);
      await fetchBankDetail();

      if (addAnother) {
        setEditingQuestionId(null);
        setEditingQuestionNumber(null);
        setEditor(createEmptyEditorState());
        setActiveTab('form');
      } else {
        setEditingQuestionId(null);
        setEditingQuestionNumber(null);
        setActiveTab('list');
      }
    } catch (err: unknown) {
      toastError('Gagal Menyimpan Soal', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteQuestion = async () => {
    if (!deleteTargetQuestion) return;
    try {
      setDeleting(true);
      await api.deleteQuestion(deleteTargetQuestion.id);
      toastSuccess('Soal Dihapus', `Butir soal #${deleteTargetQuestion.question_number} berhasil dihapus.`);
      setDeleteTargetQuestion(null);
      await fetchBankDetail();
    } catch (err: unknown) {
      toastError('Gagal Menghapus Soal', err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  const handleDuplicateQuestion = async (q: QuestionItem) => {
    if (isLockedForCurrentUser) {
      toastError('Bank Soal Terkunci', 'Status saat ini tidak mengizinkan duplikasi soal.');
      return;
    }
    setDuplicatingId(q.id);
    try {
      const created = await api.duplicateQuestion(q.id);
      toastSuccess('Soal Diduplikasi', `Salinan soal #${q.question_number} dibuat sebagai soal #${created.question_number}.`);
      await fetchBankDetail();
    } catch (err: unknown) {
      toastError('Gagal Menduplikasi Soal', err instanceof Error ? err.message : String(err));
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleExportBank = async (type: 'excel' | 'word') => {
    if (!bank) return;
    setExportingType(type);
    try {
      const safeCode = (bank.code || `BANK_${bank.id}`).replace(/[^A-Za-z0-9_-]/g, '_');
      if (type === 'excel') {
        await downloadAuthorizedFile(`/api/question-banks/${bank.id}/export/excel`, `${safeCode}_Bank_Soal.xlsx`);
        toastSuccess('Ekspor Excel Berhasil', 'Bank soal berhasil diunduh dalam format Excel (.xlsx).');
      } else {
        await downloadAuthorizedFile(
          `/api/question-banks/${bank.id}/export/word?includeAnswerKey=true&includeDiscussion=true`,
          `${safeCode}_Naskah_Soal.docx`
        );
        toastSuccess('Ekspor Word Berhasil', 'Naskah bank soal berhasil diunduh dalam format Word (.docx).');
      }
    } catch (err: unknown) {
      toastError('Gagal Mengekspor Bank Soal', err instanceof Error ? err.message : String(err));
    } finally {
      setExportingType(null);
    }
  };

  const handleOpenManuscriptModal = async () => {
    if (!bank) return;
    setManuscriptOpen(true);
    setManuscriptLoading(true);
    try {
      const data = await api.getQuestionBankManuscript(bank.id);
      setManuscript(data);
    } catch (err: unknown) {
      toastError('Gagal Memuat Naskah Ujian', err instanceof Error ? err.message : String(err));
      setManuscriptOpen(false);
    } finally {
      setManuscriptLoading(false);
    }
  };

  // Import Excel / Word handlers
  const handleDownloadTemplate = async (type: 'excel' | 'word') => {
    try {
      const token = getStoredToken();
      const endpoint = type === 'excel' ? api.downloadQuestionBankExcelTemplateUrl() : api.downloadQuestionBankWordTemplateUrl();
      const res = await fetch(endpoint, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
      });
      if (!res.ok) throw new Error(`Gagal mengunduh template (${res.status})`);
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = type === 'excel' ? 'Template_Bank_Soal_TKA_SMK.xlsx' : 'Template_Bank_Soal_TKA_SMK.docx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      toastSuccess('Template Diunduh', `Template ${type === 'excel' ? 'Excel' : 'Word'} berhasil diunduh.`);
    } catch (err: unknown) {
      toastError('Gagal Mengunduh Template', err instanceof Error ? err.message : String(err));
    }
  };

  const handleImportFileSelected = async (e: React.ChangeEvent<HTMLInputElement>, expectedType: 'excel' | 'word') => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (expectedType === 'excel' && !file.name.match(/\.xlsx$/i)) {
      toastError('Format Berkas Salah', 'Gunakan berkas Microsoft Excel (.xlsx). Format lama (.xls) tidak didukung demi keamanan.');
      return;
    }
    if (expectedType === 'word' && !file.name.match(/\.docx$/i)) {
      toastError('Format Berkas Salah', 'Gunakan berkas Microsoft Word (.docx).');
      return;
    }
    const maxBytes = expectedType === 'excel' ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
    if (file.size > maxBytes) {
      toastError('Berkas Terlalu Besar', `Maksimal ukuran berkas impor adalah ${expectedType === 'excel' ? '5 MB (.xlsx)' : '10 MB (.docx)'}.`);
      return;
    }

    setImportFilename(file.name);
    setImportResult(null);
    setIsParsingImport(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          resolve(result.includes(',') ? result.split(',')[1] : result);
        };
        reader.onerror = () => reject(new Error('Gagal membaca berkas.'));
        reader.readAsDataURL(file);
      });
      const preview = await api.previewQuestionBankImport(bankId, base64Data, file.name);
      setImportPreview(preview);
      setImportFilter('all');
    } catch (err: unknown) {
      toastError('Gagal Membaca Berkas', err instanceof Error ? err.message : String(err));
    } finally {
      setIsParsingImport(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    try {
      setIsConfirmingImport(true);
      const validRows = importPreview.questions.filter((q) => q.isValid);
      const res = await api.confirmQuestionBankImport(bankId, validRows);
      setImportResult(res);
      toastSuccess('Impor Soal Selesai', `${res.imported} butir soal valid berhasil disimpan ke bank soal.`);
      await fetchBankDetail();
    } catch (err: unknown) {
      toastError('Gagal Mengimpor Soal', err instanceof Error ? err.message : String(err));
    } finally {
      setIsConfirmingImport(false);
    }
  };

  const handleSubmitForReview = async () => {
    if (!bank) return;
    try {
      setSubmittingBank(true);
      await api.submitQuestionBankForReview(bank.id);
      toastSuccess('Penyusunan Dikirim', 'Bank soal berhasil dikirim untuk diperiksa oleh Admin.');
      setIsSubmitModalOpen(false);
      await fetchBankDetail();
    } catch (err: unknown) {
      toastError('Gagal Mengirim Penyusunan', err instanceof Error ? err.message : String(err));
    } finally {
      setSubmittingBank(false);
    }
  };

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (filterType !== 'all' && q.question_type !== filterType) return false;
      if (filterValidity === 'valid' && q.is_valid === false) return false;
      if (filterValidity === 'invalid' && q.is_valid !== false) return false;
      if (searchQuery.trim()) {
        const term = searchQuery.trim().toLowerCase();
        const hay = `${q.question_text} ${q.stimulus || ''} ${q.discussion || ''}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [questions, filterType, filterValidity, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredQuestions.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedQuestions = filteredQuestions.slice((safePage - 1) * pageSize, safePage * pageSize);

  const invalidQuestions = useMemo(() => questions.filter((q) => q.is_valid === false), [questions]);

  if (loading && !bank) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] p-6 max-w-7xl mx-auto space-y-6">
        <LoadingSkeleton count={4} height="h-24" />
      </div>
    );
  }

  if (loadError || !bank) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] p-6 max-w-4xl mx-auto flex items-center justify-center">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center max-w-md w-full space-y-4">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Tidak Dapat Membuka Bank Soal</h2>
          <p className="text-sm text-slate-600">{loadError || 'Data bank soal tidak ditemukan.'}</p>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Kembali ke Dashboard</span>
          </button>
        </div>
      </div>
    );
  }

  const statusInfo = STATUS_META[bank.compilation_status || 'BELUM_MULAI'] || STATUS_META.BELUM_MULAI;
  const targetQuestions = bank.target_questions || 40;
  const validCount = bank.valid_question_count ?? questions.filter((q) => q.is_valid !== false).length;
  const progressPercent = bank.progress_percent ?? (targetQuestions > 0 ? Math.min(100, Math.round((validCount / targetQuestions) * 100)) : 0);
  const canSubmitForReview =
    validCount >= targetQuestions &&
    (bank.compilation_status === 'SEDANG_DIKERJAKAN' || bank.compilation_status === 'PERLU_REVISI');

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'list', label: `1. Daftar Soal (${questions.length})`, icon: ListChecks },
    { id: 'form', label: editingQuestionId ? `2. Edit Soal #${editingQuestionNumber}` : '2. Tambah Soal', icon: Plus },
    { id: 'import-excel', label: '3. Import Excel', icon: FileSpreadsheet },
    { id: 'import-word', label: '4. Import Word', icon: FileText },
    { id: 'preview', label: '5. Pratinjau Soal', icon: Eye },
    { id: 'progress', label: '6. Progres Penyusunan', icon: Sparkles }
  ];

  const previewQuestion = questions[previewIdx] || null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 overflow-x-hidden">
      {/* Top Workspace Header (sticky on desktop lg+ only so mobile/tablet viewports preserve reading space) */}
      <header className="bg-white border-b border-slate-200 lg:sticky lg:top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={() => guardUnsaved(onBack)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Kembali ke Dashboard</span>
              </button>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold tracking-wider uppercase text-blue-700">
                    KELOLA BANK SOAL TKA
                  </span>
                  <span className="text-slate-300">&middot;</span>
                  <span className="text-xs font-mono text-slate-500">{bank.code}</span>
                </div>
                <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate mt-0.5">{bank.title}</h1>
                <p className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-slate-800">{bank.teacher_name || 'Guru Pengampu Belum Ditentukan'}</span>
                  <span className="text-slate-300">&middot;</span>
                  <span>{bank.subject_name}</span>
                  <span className="text-slate-300">&middot;</span>
                  <span>
                    Kelas {bank.level}
                    {bank.class_name ? ` (${bank.class_name})` : ''}
                    {bank.department_name ? ` — ${bank.department_code || bank.department_name}` : ''}
                  </span>
                  <span className="text-slate-300">&middot;</span>
                  <span>TA {bank.academic_year_name || '-'}</span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
              <span className={`px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap ${statusInfo.badgeClass}`}>
                {statusInfo.label}
              </span>
              <button
                type="button"
                disabled={exportingType !== null || questions.length === 0}
                onClick={() => handleExportBank('excel')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                title="Ekspor Bank Soal ke Microsoft Excel (.xlsx)"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{exportingType === 'excel' ? 'Mengekspor...' : 'Export Excel'}</span>
              </button>
              <button
                type="button"
                disabled={exportingType !== null || questions.length === 0}
                onClick={() => handleExportBank('word')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                title="Ekspor Naskah Soal ke Microsoft Word (.docx)"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{exportingType === 'word' ? 'Mengekspor...' : 'Export Word'}</span>
              </button>
              <button
                type="button"
                disabled={questions.length === 0}
                onClick={handleOpenManuscriptModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                title="Pratinjau & Cetak / Simpan PDF Naskah Ujian (dengan Gambar & Tabel)"
              >
                <Printer className="w-3.5 h-3.5 text-blue-600" />
                <span>Cetak / PDF Naskah</span>
              </button>
              {!isLockedForCurrentUser && (
                <button
                  type="button"
                  onClick={handleStartNewQuestion}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambah Soal</span>
                </button>
              )}
            </div>
          </div>

          {/* 4-Column Compact Metrics Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
              <span className="text-[11px] font-medium text-slate-500 block">Target Soal Minimal</span>
              <span className="text-base font-bold text-slate-900 tabular-nums">{targetQuestions} Butir</span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
              <span className="text-[11px] font-medium text-slate-500 block">Soal Tersusun (Valid)</span>
              <span className="text-base font-bold text-slate-900 tabular-nums">
                {validCount} <span className="text-xs font-normal text-slate-500">/ {questions.length} Total</span>
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 mb-1">
                <span>Progres Kelengkapan</span>
                <span className="font-bold text-slate-900 tabular-nums">{progressPercent}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    progressPercent >= 100 ? 'bg-emerald-600' : progressPercent >= 50 ? 'bg-blue-600' : 'bg-amber-500'
                  }`}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
            <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-medium text-slate-500 block">Aksi Pengajuan</span>
                <span className="text-xs font-semibold text-slate-800">
                  {canSubmitForReview ? 'Siap dikirim ke Admin' : bank.compilation_status === 'SELESAI' ? 'Telah Disetujui' : `Butuh ${Math.max(0, targetQuestions - validCount)} soal valid lagi`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => switchTab('progress')}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
              >
                Buka Progres
              </button>
            </div>
          </div>

          {/* 6 Clear Indonesian Tabs */}
          <nav className="flex items-center gap-1.5 overflow-x-auto pt-1 pb-0.5" aria-label="Navigasi Pengelolaan Bank Soal">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => switchTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                    isActive
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
        {/* Revision Notes Alert */}
        {bank.compilation_status === 'PERLU_REVISI' && bank.revision_notes && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-900 space-y-1">
              <h3 className="font-bold">Catatan Revisi dari Pemeriksa ({bank.reviewer_name || 'Administrator'})</h3>
              <p className="leading-relaxed">{bank.revision_notes}</p>
            </div>
          </div>
        )}

        {/* Lock Notice for Teacher */}
        {isLockedForCurrentUser && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-0.5">
              <h3 className="font-bold">Mode Baca-Saja (Penyusunan Terkunci)</h3>
              <p>
                {bank.compilation_status === 'MENUNGGU_PEMERIKSAAN'
                  ? 'Bank soal sedang menunggu pemeriksaan Admin. Anda tidak dapat menambah, mengubah, atau menghapus butir soal sementara waktu.'
                  : 'Bank soal telah disetujui dan berstatus SELESAI. Hubungi Admin jika perlu dibuka kembali untuk perbaikan.'}
              </p>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 1: DAFTAR SOAL                                           */}
        {/* ============================================================ */}
        {activeTab === 'list' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {/* Toolbar */}
            <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    placeholder="Cari pertanyaan, stimulus, atau pembahasan..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
                <select
                  value={filterType}
                  onChange={(e) => {
                    setFilterType(e.target.value === 'all' ? 'all' : Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium bg-white"
                >
                  <option value="all">Semua Tipe Soal</option>
                  <option value={1}>1. Pilihan Ganda</option>
                  <option value={2}>2. PG Kompleks</option>
                  <option value={3}>3. Menjodohkan</option>
                  <option value={4}>4. Isian Singkat</option>
                  <option value={5}>5. Uraian / Esai</option>
                </select>
                <select
                  value={filterValidity}
                  onChange={(e) => {
                    setFilterValidity(e.target.value as 'all' | 'valid' | 'invalid');
                    setCurrentPage(1);
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium bg-white"
                >
                  <option value="all">Semua Status Validasi</option>
                  <option value="valid">Valid ({validCount})</option>
                  <option value="invalid">Belum Lengkap ({questions.length - validCount})</option>
                </select>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0">
                <span>Tampilkan:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-700"
                >
                  <option value={10}>10</option>
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
              </div>
            </div>

            {/* Table */}
            {filteredQuestions.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
                <h3 className="text-sm font-bold text-slate-800">
                  {questions.length === 0 ? 'Belum Ada Butir Soal di Bank Ini' : 'Tidak Ada Soal Sesuai Filter'}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {questions.length === 0
                    ? 'Mulai tambahkan soal secara manual melalui tombol Tambah Soal atau unggah sekaligus via tab Import Excel / Import Word.'
                    : 'Ubah kata kunci pencarian atau pilih filter tipe soal yang lain.'}
                </p>
                {questions.length === 0 && !isLockedForCurrentUser && (
                  <div className="pt-2 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleStartNewQuestion}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Tambah Soal Pertama</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchTab('import-excel')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                      <span>Import dari Excel</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-3 px-4 font-semibold w-14 text-center">Nomor</th>
                        <th className="py-3 px-3 font-semibold w-36">Tipe Soal</th>
                        <th className="py-3 px-3 font-semibold">Ringkasan Pertanyaan</th>
                        <th className="py-3 px-3 font-semibold w-20 text-center">Bobot</th>
                        <th className="py-3 px-3 font-semibold w-32 text-center">Status Validasi</th>
                        <th className="py-3 px-3 font-semibold w-36">Terakhir Diubah</th>
                        <th className="py-3 px-4 font-semibold w-44 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedQuestions.map((q) => {
                        const isValid = q.is_valid !== false;
                        const lastMod = q.updated_at || q.created_at;
                        return (
                          <tr key={q.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-4 text-center font-mono font-bold text-slate-700 tabular-nums">
                              #{q.question_number}
                            </td>
                            <td className="py-3 px-3">
                              <span className="inline-block px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-semibold whitespace-nowrap">
                                {TYPE_LABELS[q.question_type] || 'Pilihan Ganda'}
                              </span>
                            </td>
                            <td className="py-3 px-3 max-w-md">
                              <p className="font-medium text-slate-900 line-clamp-2">{q.question_text}</p>
                              {q.stimulus && (
                                <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                                  Stimulus: {q.stimulus}
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-semibold text-slate-800 tabular-nums">
                              {q.points}
                            </td>
                            <td className="py-3 px-3 text-center">
                              {isValid ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold whitespace-nowrap">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Valid
                                </span>
                              ) : (
                                <span
                                  title={q.validation_errors?.join(', ') || 'Data belum lengkap'}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-50 text-rose-700 border border-rose-200 font-semibold whitespace-nowrap"
                                >
                                  <AlertCircle className="w-3.5 h-3.5" />
                                  Perlu Cek
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-slate-500 tabular-nums whitespace-nowrap">
                              {lastMod ? new Date(lastMod).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : '-'}
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setInspectQuestion(q)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer"
                                  title="Lihat Soal"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>Lihat</span>
                                </button>
                                {!isLockedForCurrentUser && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={duplicatingId === q.id}
                                      onClick={() => handleDuplicateQuestion(q)}
                                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-medium cursor-pointer disabled:opacity-50"
                                      title="Duplikasi Butir Soal"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleEditQuestion(q)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-blue-700 font-medium cursor-pointer"
                                      title="Edit Soal"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      <span>Edit</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeleteTargetQuestion(q)}
                                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 font-medium cursor-pointer"
                                      title="Hapus Soal"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="p-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
                  <span className="tabular-nums">
                    Menampilkan {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredQuestions.length)} dari{' '}
                    <strong>{filteredQuestions.length}</strong> butir soal
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Sebelumnya</span>
                    </button>
                    <span className="px-3 font-semibold tabular-nums">
                      Halaman {safePage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <span>Berikutnya</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 2: TAMBAH / EDIT SOAL (WIDE TEACHER-FRIENDLY EDITOR)     */}
        {/* ============================================================ */}
        {activeTab === 'form' && (
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main Form Column (2/3 width) */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    {editingQuestionId ? `Edit Butir Soal Nomor #${editingQuestionNumber}` : 'Tambah Butir Soal Baru'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Lengkapi pertanyaan dan kunci jawaban dengan jelas agar otomatis tervalidasi.
                  </p>
                </div>
                {isDirty && (
                  <span className="px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                    Perubahan belum disimpan
                  </span>
                )}
              </div>

              {/* 5 Easy Type Buttons */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">1. Pilih Tipe Soal</label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {([1, 2, 3, 4, 5] as const).map((t) => {
                    const active = editor.question_type === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={isLockedForCurrentUser}
                        onClick={() => {
                          setEditor((prev) => ({
                            ...prev,
                            question_type: t,
                            answer_key: t === 1 ? 'A' : prev.answer_key
                          }));
                          setIsDirty(true);
                        }}
                        className={`px-3 py-2.5 rounded-xl border text-xs font-semibold text-center transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {t}. {TYPE_LABELS[t]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Stimulus */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  2. Wacana / Stimulus Kontekstual (Opsional)
                </label>
                <textarea
                  rows={3}
                  disabled={isLockedForCurrentUser}
                  value={editor.stimulus}
                  onChange={(e) => {
                    setEditor({ ...editor, stimulus: e.target.value });
                    setIsDirty(true);
                  }}
                  placeholder="Tuliskan bacaan pengantar, studi kasus industri, atau informasi pendukung soal..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Media / Gambar Pendukung */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  3. Gambar / Media Pendukung Soal (Opsional)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    disabled={isLockedForCurrentUser}
                    value={editor.media_url.startsWith('data:') ? '[Gambar Lokal Terunggah]' : editor.media_url}
                    onChange={(e) => {
                      setEditor({ ...editor, media_url: e.target.value });
                      setIsDirty(true);
                    }}
                    placeholder="Tempel tautan URL gambar atau unggah file gambar dari komputer..."
                    className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                  <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer">
                    <ImageIcon className="w-4 h-4 text-blue-600" />
                    <span>Unggah Gambar</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={isLockedForCurrentUser}
                      onChange={handleImageFileSelect}
                      className="hidden"
                    />
                  </label>
                  {editor.media_url && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditor({ ...editor, media_url: '' });
                        setIsDirty(true);
                      }}
                      className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold cursor-pointer"
                    >
                      Hapus
                    </button>
                  )}
                </div>
                {editor.media_url && (
                  <div className="p-2 rounded-xl border border-slate-200 bg-slate-50 inline-block">
                    <img src={editor.media_url} alt="Pratinjau media soal" className="max-h-44 rounded-lg object-contain" />
                  </div>
                )}
              </div>

              {/* Redaksi Pertanyaan */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  4. Redaksi Pertanyaan <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={4}
                  required
                  disabled={isLockedForCurrentUser}
                  value={editor.question_text}
                  onChange={(e) => {
                    setEditor({ ...editor, question_text: e.target.value });
                    setIsDirty(true);
                  }}
                  placeholder="Tuliskan inti pertanyaan soal secara jelas untuk peserta didik..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Dynamic Answer Input Based on Type */}
              {editor.question_type === 1 && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">5. Pilihan Jawaban (A - E) & Pilih Kunci Benar</label>
                    <span className="text-[11px] text-slate-500">Minimal opsi A, B, dan C terisi</span>
                  </div>
                  {editor.options.map((opt, idx) => (
                    <div key={opt.option_label} className="flex items-center gap-2.5">
                      <span className="w-8 h-9 rounded-lg bg-slate-100 font-mono font-bold text-xs flex items-center justify-center text-slate-700 shrink-0">
                        {opt.option_label}
                      </span>
                      <input
                        type="text"
                        disabled={isLockedForCurrentUser}
                        value={opt.option_text}
                        onChange={(e) => {
                          const next = [...editor.options];
                          next[idx] = { ...next[idx], option_text: e.target.value };
                          setEditor({ ...editor, options: next });
                          setIsDirty(true);
                        }}
                        placeholder={`Isi teks pilihan ${opt.option_label}...`}
                        className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                      />
                      <label
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                          editor.answer_key === opt.option_label
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="radio"
                          name="workspace_pg_key"
                          disabled={isLockedForCurrentUser}
                          checked={editor.answer_key === opt.option_label}
                          onChange={() => {
                            const next = editor.options.map((o) => ({
                              ...o,
                              is_correct: o.option_label === opt.option_label ? 1 : 0
                            }));
                            setEditor({ ...editor, answer_key: opt.option_label, options: next });
                            setIsDirty(true);
                          }}
                        />
                        <span>Kunci</span>
                      </label>
                    </div>
                  ))}
                </div>
              )}

              {editor.question_type === 2 && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">5. Pilihan Jawaban Ganda Kompleks (Centang Lebih Dari Satu)</label>
                    <span className="text-[11px] text-slate-500">Centang semua pernyataan yang benar</span>
                  </div>
                  {editor.options.map((opt, idx) => (
                    <div key={opt.option_label} className="flex items-center gap-2.5">
                      <span className="w-8 h-9 rounded-lg bg-slate-100 font-mono font-bold text-xs flex items-center justify-center text-slate-700 shrink-0">
                        {opt.option_label}
                      </span>
                      <input
                        type="text"
                        disabled={isLockedForCurrentUser}
                        value={opt.option_text}
                        onChange={(e) => {
                          const next = [...editor.options];
                          next[idx] = { ...next[idx], option_text: e.target.value };
                          setEditor({ ...editor, options: next });
                          setIsDirty(true);
                        }}
                        placeholder={`Isi pernyataan ${opt.option_label}...`}
                        className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                      />
                      <label
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                          opt.is_correct === 1
                            ? 'bg-indigo-50 border-indigo-500 text-indigo-800'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={isLockedForCurrentUser}
                          checked={opt.is_correct === 1}
                          onChange={(e) => {
                            const next = [...editor.options];
                            next[idx] = { ...next[idx], is_correct: e.target.checked ? 1 : 0 };
                            setEditor({ ...editor, options: next });
                            setIsDirty(true);
                          }}
                        />
                        <span>Benar</span>
                      </label>
                    </div>
                  ))}
                </div>
              )}

              {editor.question_type === 3 && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800">5. Pasangan Premis & Target (Menjodohkan)</label>
                    <button
                      type="button"
                      disabled={isLockedForCurrentUser}
                      onClick={() => {
                        setEditor((prev) => ({
                          ...prev,
                          matchingPairs: [...prev.matchingPairs, { premise: '', target: '' }]
                        }));
                        setIsDirty(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Pasangan</span>
                    </button>
                  </div>
                  <div className="space-y-2">
                    {editor.matchingPairs.map((pair, idx) => (
                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-center">
                        <div className="sm:col-span-5">
                          <input
                            type="text"
                            disabled={isLockedForCurrentUser}
                            value={pair.premise}
                            onChange={(e) => {
                              const next = [...editor.matchingPairs];
                              next[idx] = { ...next[idx], premise: e.target.value };
                              setEditor({ ...editor, matchingPairs: next });
                              setIsDirty(true);
                            }}
                            placeholder={`Premis Kiri #${idx + 1} (misal: DNS)`}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div className="sm:col-span-1 text-center text-slate-400 font-bold">&rarr;</div>
                        <div className="sm:col-span-4">
                          <input
                            type="text"
                            disabled={isLockedForCurrentUser}
                            value={pair.target}
                            onChange={(e) => {
                              const next = [...editor.matchingPairs];
                              next[idx] = { ...next[idx], target: e.target.value };
                              setEditor({ ...editor, matchingPairs: next });
                              setIsDirty(true);
                            }}
                            placeholder={`Pasangan Kanan #${idx + 1}`}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                          />
                        </div>
                        <div className="sm:col-span-1 text-right">
                          {editor.matchingPairs.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = editor.matchingPairs.filter((_, i) => i !== idx);
                                setEditor({ ...editor, matchingPairs: next });
                                setIsDirty(true);
                              }}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Hapus Baris Pasangan"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {editor.question_type === 4 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <label className="block text-xs font-bold text-slate-800">
                    5. Kunci Jawaban Isian Singkat <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    disabled={isLockedForCurrentUser}
                    value={editor.shortAcceptedText}
                    onChange={(e) => {
                      setEditor({ ...editor, shortAcceptedText: e.target.value });
                      setIsDirty(true);
                    }}
                    placeholder="Contoh: 443, port 443 (pisahkan koma jika ada variasi jawaban benar)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                  <p className="text-[11px] text-slate-500">
                    Pemeriksaan otomatis tidak membedakan huruf besar dan huruf kecil.
                  </p>
                </div>
              )}

              {editor.question_type === 5 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <label className="block text-xs font-bold text-slate-800">
                    5. Pedoman Rubrik Penilaian Esai <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    rows={3}
                    disabled={isLockedForCurrentUser}
                    value={editor.answer_key}
                    onChange={(e) => {
                      setEditor({ ...editor, answer_key: e.target.value });
                      setIsDirty(true);
                    }}
                    placeholder="Tuliskan poin-poin jawaban dan bobot kriteria penilaian untuk guru pengoreksi..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              {/* Pembahasan */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-800">6. Pembahasan Soal (Opsional)</label>
                <textarea
                  rows={2}
                  disabled={isLockedForCurrentUser}
                  value={editor.discussion}
                  onChange={(e) => {
                    setEditor({ ...editor, discussion: e.target.value });
                    setIsDirty(true);
                  }}
                  placeholder="Penjelasan ringkas mengapa kunci jawaban tersebut benar..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>

              {/* Action Footer */}
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() =>
                    guardUnsaved(() => {
                      setIsDirty(false);
                      setEditingQuestionId(null);
                      setActiveTab('list');
                    })
                  }
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saving || isLockedForCurrentUser}
                    onClick={() => handleSaveQuestion(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{saving ? 'Menyimpan...' : 'Simpan & Tambah Soal Berikutnya'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving || isLockedForCurrentUser}
                    onClick={() => handleSaveQuestion(false)}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer shadow-xs"
                  >
                    <Check className="w-4 h-4" />
                    <span>{saving ? 'Menyimpan...' : editingQuestionId ? 'Simpan Perubahan' : 'Simpan'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Sidebar Settings Column */}
            <aside className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">Pengaturan Butir Soal</h3>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Tingkat Kesukaran</label>
                  <select
                    disabled={isLockedForCurrentUser}
                    value={editor.difficulty}
                    onChange={(e) => {
                      setEditor({ ...editor, difficulty: Number(e.target.value) });
                      setIsDirty(true);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium bg-white"
                  >
                    <option value={1}>1 - Mudah</option>
                    <option value={2}>2 - Sedang</option>
                    <option value={3}>3 - Sukar</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Bobot Poin Nilai</label>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    disabled={isLockedForCurrentUser}
                    value={editor.points}
                    onChange={(e) => {
                      setEditor({ ...editor, points: Number(e.target.value) });
                      setIsDirty(true);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold tabular-nums"
                  />
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 text-xs text-slate-600">
                <h3 className="text-sm font-bold text-slate-900">Panduan Singkat Guru</h3>
                <ul className="space-y-1.5 list-disc list-inside leading-relaxed">
                  <li>Gunakan tombol <strong>Simpan &amp; Tambah Soal Berikutnya</strong> untuk input beruntun tanpa keluar editor.</li>
                  <li>Pastikan kunci jawaban dan minimal 3 opsi terisi agar soal dihitung sebagai soal <strong>Valid</strong>.</li>
                  <li>Perubahan otomatis menyimpan stempel waktu terbaru ke basis data sekolah.</li>
                </ul>
              </div>
            </aside>
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 3 & 4: IMPORT EXCEL & IMPORT WORD                        */}
        {/* ============================================================ */}
        {(activeTab === 'import-excel' || activeTab === 'import-word') && (
          <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {activeTab === 'import-excel'
                    ? 'Impor Soal dari Template Microsoft Excel (.xlsx)'
                    : 'Impor Soal dari Template Microsoft Word (.docx)'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Unduh template resmi terlebih dahulu, isi butir soal, lalu unggah untuk diperiksa sebelum masuk ke bank soal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadTemplate(activeTab === 'import-excel' ? 'excel' : 'word')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4 text-blue-600" />
                <span>
                  {activeTab === 'import-excel' ? 'Unduh Template Excel (.xlsx)' : 'Unduh Template Word (.docx)'}
                </span>
              </button>
            </div>

            {!importPreview && !importResult && (
              <div className="border-2 border-dashed border-slate-300 rounded-2xl p-8 text-center space-y-4 bg-slate-50/50">
                <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center">
                  <Upload className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    Pilih Berkas {activeTab === 'import-excel' ? 'Excel (.xlsx)' : 'Word (.docx)'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeTab === 'import-excel'
                      ? 'Ukuran maksimal 5 MB (.xlsx tanpa makro). Mendukung penuh 5 tipe soal (PG, PGK, Menjodohkan, Isian Singkat, Esai).'
                      : 'Ukuran maksimal 10 MB (.docx). Mendukung penuh 5 tipe soal (PG, PGK, Menjodohkan, Isian Singkat, Esai).'}
                  </p>
                </div>
                <div>
                  <label
                    className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                      isLockedForCurrentUser
                        ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                  >
                    {isParsingImport ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    <span>{isParsingImport ? 'Membaca & Memvalidasi...' : 'Pilih Berkas dari Komputer'}</span>
                    <input
                      type="file"
                      disabled={isLockedForCurrentUser || isParsingImport}
                      accept={activeTab === 'import-excel' ? '.xlsx' : '.docx'}
                      onChange={(e) => handleImportFileSelected(e, activeTab === 'import-excel' ? 'excel' : 'word')}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            )}

            {importPreview && !importResult && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs">
                    <span className="font-bold text-slate-900 block">{importFilename}</span>
                    <span className="text-slate-600 tabular-nums">
                      Terbaca {importPreview.totalQuestions} soal &middot;{' '}
                      <strong className="text-emerald-700">{importPreview.validCount} Valid</strong> &middot;{' '}
                      <strong className="text-rose-700">{importPreview.invalidCount} Bermasalah</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={importFilter}
                      onChange={(e) => setImportFilter(e.target.value as 'all' | 'valid' | 'invalid')}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium"
                    >
                      <option value="all">Semua ({importPreview.totalQuestions})</option>
                      <option value="valid">Valid ({importPreview.validCount})</option>
                      <option value="invalid">Bermasalah ({importPreview.invalidCount})</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setImportPreview(null);
                        setImportFilename('');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                    >
                      Ganti Berkas
                    </button>
                    <button
                      type="button"
                      disabled={importPreview.validCount === 0 || isConfirmingImport || isLockedForCurrentUser}
                      onClick={handleConfirmImport}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {isConfirmingImport ? 'Menyimpan...' : `Impor ${importPreview.validCount} Soal Valid`}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3 w-12 text-center">No</th>
                        <th className="py-2.5 px-3 w-36">Tipe</th>
                        <th className="py-2.5 px-3">Pertanyaan</th>
                        <th className="py-2.5 px-3 w-36">Kunci</th>
                        <th className="py-2.5 px-3 w-36 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {importPreview.questions
                        .filter((q) => (importFilter === 'valid' ? q.isValid : importFilter === 'invalid' ? !q.isValid : true))
                        .map((q) => (
                          <tr key={q.rowNum} className={q.isValid ? 'bg-white' : 'bg-rose-50/40'}>
                            <td className="py-2.5 px-3 text-center font-mono">{q.questionNumber}</td>
                            <td className="py-2.5 px-3 font-medium">{q.typeName}</td>
                            <td className="py-2.5 px-3 line-clamp-2">{q.questionText || '[Kosong]'}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-700">{q.answerKey || '-'}</td>
                            <td className="py-2.5 px-3 text-center">
                              {q.isValid ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">
                                  <Check className="w-3 h-3" /> Valid
                                </span>
                              ) : (
                                <span className="text-rose-700 font-medium">{q.errors[0] || 'Tidak valid'}</span>
                              )}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {importResult && (
              <div className="p-8 rounded-2xl bg-emerald-50/60 border border-emerald-200 text-center space-y-4">
                <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">Impor Butir Soal Berhasil</h3>
                  <p className="text-xs text-slate-600 mt-1 tabular-nums">
                    {importResult.imported} butir soal berhasil ditambahkan ke bank soal ({importResult.skipped} baris dilewati).
                  </p>
                </div>
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setImportPreview(null);
                      setImportResult(null);
                      setImportFilename('');
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Impor Berkas Lain
                  </button>
                  <button
                    type="button"
                    onClick={() => switchTab('list')}
                    className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                  >
                    Lihat di Daftar Soal
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 5: PRATINJAU SOAL (SIMULASI TAMPILAN CBT)                */}
        {/* ============================================================ */}
        {activeTab === 'preview' && (
          <section className="space-y-4">
            {questions.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-xs text-slate-500">
                Belum ada butir soal untuk dipratinjau.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
                {/* Main Question Preview Card */}
                <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs">
                  {previewQuestion && (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold tabular-nums">
                            Soal #{previewQuestion.question_number}
                          </span>
                          <span className="font-semibold text-slate-700">
                            {TYPE_LABELS[previewQuestion.question_type]}
                          </span>
                          <span className="text-slate-300">&middot;</span>
                          <span className="text-slate-500 tabular-nums">Bobot {previewQuestion.points} poin</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowPreviewKeys(!showPreviewKeys)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          {showPreviewKeys ? 'Sembunyikan Kunci' : 'Tampilkan Kunci'}
                        </button>
                      </div>

                      {previewQuestion.stimulus && (
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                            Stimulus / Wacana
                          </span>
                          {previewQuestion.stimulus}
                        </div>
                      )}

                      {previewQuestion.media_url && (
                        <div>
                          <img
                            src={previewQuestion.media_url}
                            alt="Media soal"
                            className="max-h-64 rounded-xl border border-slate-200 object-contain"
                          />
                        </div>
                      )}

                      <div className="text-sm font-semibold text-slate-900 leading-relaxed">
                        {previewQuestion.question_text}
                      </div>

                      {(previewQuestion.question_type === 1 || previewQuestion.question_type === 2) && (
                        <div className="space-y-2">
                          {previewQuestion.options?.map((o) => {
                            const isKey = o.is_correct === 1 || previewQuestion.answer_key === o.option_label;
                            return (
                              <div
                                key={o.option_label}
                                className={`p-3 rounded-xl border text-xs flex items-center gap-3 ${
                                  showPreviewKeys && isKey
                                    ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold'
                                    : 'bg-white border-slate-200 text-slate-700'
                                }`}
                              >
                                <span className="w-7 h-7 rounded-lg bg-slate-100 font-mono font-bold flex items-center justify-center shrink-0">
                                  {o.option_label}
                                </span>
                                <span className="flex-1">{o.option_text}</span>
                                {showPreviewKeys && isKey && (
                                  <span className="text-[11px] font-bold text-emerald-700">Kunci Benar</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {showPreviewKeys && (
                        <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-xs space-y-1.5">
                          <div className="font-bold text-blue-900">Kunci Jawaban / Rubrik:</div>
                          <div className="text-blue-950 font-medium break-words">
                            {formatAnswerKeyPreview(previewQuestion)}
                          </div>
                          {previewQuestion.discussion && (
                            <div className="text-slate-700 pt-1 border-t border-blue-200/70">
                              <strong>Pembahasan:</strong> {previewQuestion.discussion}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={previewIdx <= 0}
                          onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                          className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          &larr; Soal Sebelumnya
                        </button>
                        <button
                          type="button"
                          disabled={previewIdx >= questions.length - 1}
                          onClick={() => setPreviewIdx((i) => Math.min(questions.length - 1, i + 1))}
                          className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          Soal Berikutnya &rarr;
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {/* Question Number Grid */}
                <aside className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 h-fit">
                  <h3 className="text-xs font-bold text-slate-900">Navigasi Nomor Soal</h3>
                  <div className="grid grid-cols-5 gap-1.5">
                    {questions.map((q, idx) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setPreviewIdx(idx)}
                        className={`py-2 rounded-lg text-xs font-bold tabular-nums border cursor-pointer ${
                          idx === previewIdx
                            ? 'bg-slate-900 text-white border-slate-900'
                            : q.is_valid === false
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {q.question_number}
                      </button>
                    ))}
                  </div>
                </aside>
              </div>
            )}
          </section>
        )}

        {/* ============================================================ */}
        {/* TAB 6: PROGRES PENYUSUNAN & KIRIM PEMERIKSAAN                */}
        {/* ============================================================ */}
        {activeTab === 'progress' && (
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 space-y-6 shadow-xs">
              <div className="border-b border-slate-100 pb-4">
                <h2 className="text-base font-bold text-slate-900">Ringkasan Progres Penyusunan Bank Soal</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pastikan jumlah soal valid memenuhi target minimal sebelum mengirim hasil penyusunan untuk diperiksa.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] font-medium text-slate-500 block">Target Soal</span>
                  <span className="text-xl font-bold text-slate-900 tabular-nums">{targetQuestions}</span>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[11px] font-medium text-slate-500 block">Soal Dibuat</span>
                  <span className="text-xl font-bold text-slate-900 tabular-nums">{questions.length}</span>
                </div>
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                  <span className="text-[11px] font-medium text-emerald-700 block">Soal Valid</span>
                  <span className="text-xl font-bold text-emerald-800 tabular-nums">{validCount}</span>
                </div>
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200">
                  <span className="text-[11px] font-medium text-rose-700 block">Belum Valid</span>
                  <span className="text-xl font-bold text-rose-800 tabular-nums">{invalidQuestions.length}</span>
                </div>
              </div>

              {/* Distribution by 5 Question Types */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-800">Komposisi Tipe Soal</h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  <div className="p-3 rounded-xl border border-slate-200 bg-white">
                    <span className="text-slate-500 block">1. PG</span>
                    <strong className="text-base text-slate-900 tabular-nums">{bank.total_pg || 0}</strong>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-white">
                    <span className="text-slate-500 block">2. PGK</span>
                    <strong className="text-base text-slate-900 tabular-nums">{bank.total_pgk || 0}</strong>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-white">
                    <span className="text-slate-500 block">3. Menjodohkan</span>
                    <strong className="text-base text-slate-900 tabular-nums">{bank.total_matching || 0}</strong>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-white">
                    <span className="text-slate-500 block">4. Isian Singkat</span>
                    <strong className="text-base text-slate-900 tabular-nums">{bank.total_short || 0}</strong>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200 bg-white">
                    <span className="text-slate-500 block">5. Esai</span>
                    <strong className="text-base text-slate-900 tabular-nums">{bank.total_essay || 0}</strong>
                  </div>
                </div>
              </div>

              {/* Invalid Questions List if any */}
              {invalidQuestions.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-rose-800">Butir Soal yang Perlu Dilengkapi ({invalidQuestions.length})</h3>
                  <div className="divide-y divide-rose-100 border border-rose-200 rounded-xl overflow-hidden">
                    {invalidQuestions.map((iq) => (
                      <div key={iq.id} className="p-3 bg-rose-50/40 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <span className="font-bold text-slate-900">Soal #{iq.question_number}:</span>{' '}
                          <span className="text-rose-700">{iq.validation_errors?.join('; ')}</span>
                        </div>
                        {!isLockedForCurrentUser && (
                          <button
                            type="button"
                            onClick={() => handleEditQuestion(iq)}
                            className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Perbaiki
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Submit Workflow Card */}
            <aside className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 h-fit shadow-xs">
              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Status Penyusunan</span>
                <div>
                  <span className={`inline-block px-3 py-1.5 rounded-lg border text-xs font-bold ${statusInfo.badgeClass}`}>
                    {statusInfo.label}
                  </span>
                </div>
              </div>

              <div className="space-y-2 text-xs text-slate-600 border-t border-slate-100 pt-4">
                <div className="flex justify-between">
                  <span>Kelengkapan Target:</span>
                  <strong className="text-slate-900 tabular-nums">{progressPercent}% ({validCount}/{targetQuestions})</strong>
                </div>
                {bank.submitted_at && (
                  <div className="flex justify-between">
                    <span>Terakhir Dikirim:</span>
                    <strong className="text-slate-900 tabular-nums">
                      {new Date(bank.submitted_at).toLocaleString('id-ID')}
                    </strong>
                  </div>
                )}
                {bank.reviewed_at && (
                  <div className="flex justify-between">
                    <span>Diperiksa Pada:</span>
                    <strong className="text-slate-900 tabular-nums">
                      {new Date(bank.reviewed_at).toLocaleString('id-ID')}
                    </strong>
                  </div>
                )}
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  disabled={!canSubmitForReview || submittingBank}
                  onClick={() => setIsSubmitModalOpen(true)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4" />
                  <span>KIRIM PENYUSUNAN UNTUK DIPERIKSA</span>
                </button>
                {!canSubmitForReview && (
                  <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
                    {bank.compilation_status === 'MENUNGGU_PEMERIKSAAN'
                      ? 'Bank soal sudah dikirim dan sedang dalam antrean pemeriksaan Admin.'
                      : bank.compilation_status === 'SELESAI'
                      ? 'Penyusunan telah disetujui dan dinyatakan SELESAI.'
                      : `Tambahkan ${Math.max(0, targetQuestions - validCount)} butir soal valid lagi untuk mengaktifkan tombol pengiriman.`}
                  </p>
                )}
              </div>
            </aside>
          </section>
        )}
      </main>

      {/* Modal: Preview Single Question */}
      <Modal
        isOpen={!!inspectQuestion}
        onClose={() => setInspectQuestion(null)}
        title={inspectQuestion ? `Pratinjau Butir Soal #${inspectQuestion.question_number}` : 'Pratinjau Soal'}
        maxWidth="2xl"
      >
        {inspectQuestion && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between text-slate-600 pb-2 border-b border-slate-100">
              <span className="font-semibold text-slate-900">{TYPE_LABELS[inspectQuestion.question_type]}</span>
              <span className="tabular-nums">Bobot: {inspectQuestion.points} poin</span>
            </div>
            {inspectQuestion.stimulus && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700">
                <strong className="block text-[11px] text-slate-500 mb-1">Stimulus:</strong>
                {inspectQuestion.stimulus}
              </div>
            )}
            {inspectQuestion.media_url && (
              <img src={inspectQuestion.media_url} alt="Gambar soal" className="max-h-56 rounded-xl border border-slate-200" />
            )}
            <p className="text-sm font-semibold text-slate-900">{inspectQuestion.question_text}</p>
            {inspectQuestion.options && inspectQuestion.options.length > 0 && (
              <div className="space-y-1.5">
                {inspectQuestion.options.map((o) => (
                  <div
                    key={o.option_label}
                    className={`p-2.5 rounded-lg border flex items-center gap-2 ${
                      o.is_correct === 1 ? 'bg-emerald-50 border-emerald-300 font-semibold text-emerald-900' : 'border-slate-200'
                    }`}
                  >
                    <span className="font-mono font-bold">{o.option_label}.</span>
                    <span>{o.option_text}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-950">
              <strong>Kunci / Rubrik:</strong>{' '}
              <span className="font-medium break-words">{formatAnswerKeyPreview(inspectQuestion)}</span>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Confirm Delete Question */}
      <Modal
        isOpen={!!deleteTargetQuestion}
        onClose={() => setDeleteTargetQuestion(null)}
        title="Konfirmasi Hapus Butir Soal"
        maxWidth="md"
      >
        {deleteTargetQuestion && (
          <div className="space-y-4 text-xs">
            <p className="text-slate-700">
              Apakah Anda yakin ingin menghapus <strong>Butir Soal #{deleteTargetQuestion.question_number}</strong> (
              {TYPE_LABELS[deleteTargetQuestion.question_type]})? Tindakan ini tidak dapat dibatalkan.
            </p>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 line-clamp-2">
              {deleteTargetQuestion.question_text}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTargetQuestion(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDeleteQuestion}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus Soal'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Confirm Unsaved Changes Discard */}
      <Modal
        isOpen={!!pendingActionAfterDiscard}
        onClose={() => setPendingActionAfterDiscard(null)}
        title="Perubahan Belum Disimpan"
        maxWidth="md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-700 leading-relaxed">
            Anda memiliki perubahan pada form penyusunan soal yang belum disimpan. Jika Anda berpindah halaman sekarang, perubahan tersebut akan hilang.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingActionAfterDiscard(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold cursor-pointer"
            >
              Tetap di Editor
            </button>
            <button
              type="button"
              onClick={() => {
                const action = pendingActionAfterDiscard;
                setPendingActionAfterDiscard(null);
                setIsDirty(false);
                action?.();
              }}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
            >
              Buang Perubahan &amp; Lanjutkan
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Confirm Submit Bank For Review */}
      <Modal
        isOpen={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
        title="Kirim Penyusunan untuk Diperiksa"
        maxWidth="md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-700 leading-relaxed">
            Anda akan mengirimkan bank soal <strong>{bank.title}</strong> ({validCount} soal valid) kepada Administrator untuk pemeriksaan akhir.
          </p>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
            Selama status masih <strong>Menunggu Pemeriksaan</strong>, penambahan, pengeditan, dan penghapusan soal akan dikunci sementara hingga disetujui atau dikembalikan untuk revisi.
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsSubmitModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={submittingBank}
              onClick={handleSubmitForReview}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submittingBank ? 'Mengirim...' : 'Ya, Kirim Sekarang'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal: Preview & Print / PDF Naskah Bank Soal */}
      <Modal
        isOpen={manuscriptOpen}
        onClose={() => setManuscriptOpen(false)}
        title="Pratinjau & Cetak / Export PDF Naskah Bank Soal"
        maxWidth="2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 print:hidden">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={manuscriptShowKeys}
                  onChange={(e) => setManuscriptShowKeys(e.target.checked)}
                />
                <span>Tampilkan Kunci Jawaban</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={manuscriptShowDiscussion}
                  onChange={(e) => setManuscriptShowDiscussion(e.target.checked)}
                />
                <span>Tampilkan Pembahasan</span>
              </label>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak / Simpan sebagai PDF</span>
            </button>
          </div>

          {manuscriptLoading || !manuscript ? (
            <LoadingSkeleton count={4} height="h-16" />
          ) : (
            <div className="max-h-[540px] overflow-y-auto p-5 bg-white border border-slate-200 rounded-xl space-y-5 print:max-h-none print:overflow-visible print:border-0 print:p-0">
              <div className="text-center border-b-2 border-slate-900 pb-3">
                <h2 className="text-base font-black uppercase text-slate-900">
                  {manuscript.school?.school_name || 'NASKAH BANK SOAL CBT'}
                </h2>
                <p className="text-sm font-bold text-slate-800 mt-0.5">
                  {manuscript.bank.title} ({manuscript.bank.code})
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Mapel: {manuscript.bank.subject_name} &bull; Tingkat: {manuscript.bank.level || '-'} &bull; Total:{' '}
                  {manuscript.questions.length} Butir Soal
                </p>
              </div>

              <div className="space-y-5">
                {manuscript.questions.map((q) => (
                  <div key={q.id} className="pb-4 border-b border-slate-200 space-y-2 break-inside-avoid">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">
                        Soal #{q.question_number} — {q.type_label}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">Bobot: {q.points}</span>
                    </div>
                    {q.stimulus && (
                      <div
                        className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed"
                        dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.stimulus) }}
                      />
                    )}
                    {q.media_url && (
                      <img src={q.media_url} alt="Media Soal" className="max-h-56 rounded-lg border border-slate-200" />
                    )}
                    <div
                      className="text-slate-900 font-medium leading-relaxed"
                      dangerouslySetInnerHTML={{ __html: sanitizeHtml(q.question_text) }}
                    />
                    {Array.isArray(q.options) && q.options.length > 0 && (
                      <ul className="space-y-1 pl-4">
                        {q.options.map((opt: any) => (
                          <li key={opt.id || opt.option_label} className="text-slate-800">
                            <span className="font-bold mr-1.5">{opt.option_label}.</span>
                            <span dangerouslySetInnerHTML={{ __html: sanitizeHtml(opt.option_text) }} />
                          </li>
                        ))}
                      </ul>
                    )}
                    {manuscriptShowKeys && q.answer_key && (
                      <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                        <strong>Kunci Jawaban:</strong> {formatAnswerKeyPreview({ question_type: Number(q.question_type || 1), answer_key: String(q.answer_key || '') })}
                      </p>
                    )}
                    {manuscriptShowDiscussion && q.discussion && (
                      <p className="text-[11px] text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5">
                        <strong>Pembahasan:</strong> {q.discussion}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
