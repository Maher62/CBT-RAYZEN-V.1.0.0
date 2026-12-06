import { getDatabase } from '../db/connection.js';
import { sanitizeRichHtmlServer } from './securityUtils.js';

export type CompilationStatus =
  | 'BELUM_MULAI'
  | 'SEDANG_DIKERJAKAN'
  | 'MENUNGGU_PEMERIKSAAN'
  | 'PERLU_REVISI'
  | 'SELESAI';

export interface QuestionBankFilters {
  academic_year_id?: number;
  level?: string;
  department_id?: number;
  class_id?: number;
  subject_id?: number;
  teacher_id?: number;
  compilation_status?: string;
  search?: string;
  onlyUnmapped?: boolean;
}

export interface QuestionValidationResult {
  isValid: boolean;
  errors: string[];
}

export function validateQuestionRecord(
  q: {
    question_type: number;
    question_text?: string | null;
    answer_key?: string | null;
    points?: number | null;
  },
  options: Array<{ option_label: string; option_text: string; is_correct?: number }> = []
): QuestionValidationResult {
  const errors: string[] = [];
  const qText = (q.question_text || '').trim();
  const ansKey = (q.answer_key || '').trim();
  const points = Number(q.points ?? 0);

  if (!qText) {
    errors.push('Teks pertanyaan tidak boleh kosong.');
  }
  if (!Number.isFinite(points) || points <= 0) {
    errors.push('Bobot nilai soal harus lebih besar dari 0.');
  }

  const qType = Number(q.question_type);
  if (qType === 1) {
    const validOpts = options.filter((o) => (o.option_text || '').trim().length > 0);
    if (validOpts.length < 3) {
      errors.push('Pilihan Ganda minimal memiliki 3 opsi jawaban yang terisi.');
    }
    if (!ansKey) {
      errors.push('Kunci jawaban PG belum ditentukan.');
    } else {
      const labels = new Set(validOpts.map((o) => o.option_label.trim().toUpperCase()));
      if (!labels.has(ansKey.toUpperCase())) {
        errors.push(`Kunci jawaban "${ansKey}" tidak cocok dengan opsi yang tersedia.`);
      }
    }
  } else if (qType === 2) {
    const validOpts = options.filter((o) => (o.option_text || '').trim().length > 0);
    if (validOpts.length < 3) {
      errors.push('Pilihan Ganda Kompleks minimal memiliki 3 opsi jawaban.');
    }
    let keys: string[] = [];
    if (ansKey.startsWith('[')) {
      try {
        const parsed = JSON.parse(ansKey);
        if (Array.isArray(parsed)) keys = parsed.map((k) => String(k).trim().toUpperCase()).filter(Boolean);
      } catch {
        keys = [];
      }
    } else if (ansKey) {
      keys = ansKey.split(/[,;]+/).map((k) => k.trim().toUpperCase()).filter(Boolean);
    }
    if (keys.length === 0) {
      errors.push('Minimal satu kunci jawaban benar harus dipilih untuk PG Kompleks.');
    } else {
      const labels = new Set(validOpts.map((o) => o.option_label.trim().toUpperCase()));
      const invalidKey = keys.find((k) => !labels.has(k));
      if (invalidKey) {
        errors.push(`Kunci jawaban "${invalidKey}" tidak ditemukan pada opsi.`);
      }
    }
  } else if (qType === 3) {
    let validPairs = 0;
    if (ansKey) {
      try {
        const parsed = JSON.parse(ansKey);
        if (parsed && Array.isArray(parsed.pairs)) {
          validPairs = parsed.pairs.filter(
            (p: any) => p && String(p.premise || '').trim() && String(p.target || '').trim()
          ).length;
        }
      } catch {
        // Check legacy comma pairing e.g. "1-A, 2-B"
        if (ansKey.includes('-')) {
          validPairs = ansKey.split(',').filter((part) => part.includes('-')).length;
        }
      }
    }
    if (validPairs < 2) {
      errors.push('Soal Menjodohkan minimal memiliki 2 pasangan premis dan target yang lengkap.');
    }
  } else if (qType === 4) {
    let hasAccepted = false;
    if (ansKey.startsWith('{')) {
      try {
        const parsed = JSON.parse(ansKey);
        if (parsed && Array.isArray(parsed.accepted)) {
          hasAccepted = parsed.accepted.some((a: any) => String(a || '').trim().length > 0);
        }
      } catch {
        hasAccepted = false;
      }
    } else {
      hasAccepted = ansKey.length > 0;
    }
    if (!hasAccepted) {
      errors.push('Kunci jawaban Isian Singkat wajib diisi.');
    }
  } else if (qType === 5) {
    if (!ansKey) {
      errors.push('Pedoman rubrik penilaian Esai wajib diisi.');
    }
  } else {
    errors.push('Tipe soal tidak dikenali.');
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

function getBankValidationStats(bankId: number) {
  const db = getDatabase();
  const questions = db
    .prepare('SELECT id, question_type, question_text, answer_key, points, updated_at, created_at FROM questions WHERE question_bank_id = ?')
    .all(bankId) as Array<{
      id: number;
      question_type: number;
      question_text: string;
      answer_key: string;
      points: number;
      updated_at: string;
      created_at: string;
    }>;

  const optionRows = db
    .prepare(`
      SELECT qo.question_id, qo.option_label, qo.option_text, qo.is_correct
      FROM question_options qo
      JOIN questions q ON q.id = qo.question_id
      WHERE q.question_bank_id = ?
      ORDER BY qo.sort_order ASC
    `)
    .all(bankId) as Array<{ question_id: number; option_label: string; option_text: string; is_correct: number }>;

  const optionsByQ = new Map<number, Array<{ option_label: string; option_text: string; is_correct: number }>>();
  for (const row of optionRows) {
    const list = optionsByQ.get(row.question_id) || [];
    list.push(row);
    optionsByQ.set(row.question_id, list);
  }

  let validCount = 0;
  let lastQuestionUpdatedAt: string | null = null;

  for (const q of questions) {
    const res = validateQuestionRecord(q, optionsByQ.get(q.id) || []);
    if (res.isValid) validCount++;
    const ts = q.updated_at || q.created_at;
    if (ts && (!lastQuestionUpdatedAt || ts > lastQuestionUpdatedAt)) {
      lastQuestionUpdatedAt = ts;
    }
  }

  return {
    totalQuestions: questions.length,
    validCount,
    invalidCount: questions.length - validCount,
    lastQuestionUpdatedAt
  };
}

export interface QuestionBankRecord {
  id: number;
  code: string;
  title: string;
  subject_id: number;
  teacher_id: number | null;
  academic_year_id: number | null;
  department_id: number | null;
  class_id: number | null;
  level: string;
  kkm: number;
  option_count: number;
  target_questions: number;
  compilation_status: CompilationStatus;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  reviewed_by?: number | null;
  revision_notes?: string | null;
  total_pg: number;
  total_pgk: number;
  total_matching: number;
  total_short: number;
  total_essay: number;
  weight_pg: number;
  weight_pgk: number;
  weight_matching: number;
  weight_short: number;
  weight_essay: number;
  status: string;
  subject_name?: string;
  subject_code?: string;
  teacher_name?: string | null;
  teacher_nip?: string | null;
  department_name?: string | null;
  department_code?: string | null;
  class_name?: string | null;
  class_code?: string | null;
  academic_year_name?: string | null;
  academic_year_code?: string | null;
  reviewer_name?: string | null;
  question_count: number;
  valid_question_count: number;
  invalid_question_count: number;
  progress_percent: number;
  needs_mapping: boolean;
  last_updated?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: any;
}

export function getAllQuestionBanks(filters: QuestionBankFilters = {}): QuestionBankRecord[] {
  const db = getDatabase();
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filters.academic_year_id) {
    conditions.push('qb.academic_year_id = ?');
    params.push(filters.academic_year_id);
  }
  if (filters.level && filters.level !== 'all') {
    conditions.push('qb.level = ?');
    params.push(filters.level);
  }
  if (filters.department_id) {
    conditions.push('qb.department_id = ?');
    params.push(filters.department_id);
  }
  if (filters.class_id) {
    conditions.push('qb.class_id = ?');
    params.push(filters.class_id);
  }
  if (filters.subject_id) {
    conditions.push('qb.subject_id = ?');
    params.push(filters.subject_id);
  }
  if (filters.teacher_id) {
    conditions.push('COALESCE(qb.teacher_id, s.teacher_id) = ?');
    params.push(filters.teacher_id);
  }
  if (filters.compilation_status && filters.compilation_status !== 'all') {
    conditions.push('qb.compilation_status = ?');
    params.push(filters.compilation_status);
  }
  if (filters.onlyUnmapped) {
    conditions.push('(qb.department_id IS NULL OR qb.academic_year_id IS NULL OR COALESCE(qb.teacher_id, s.teacher_id) IS NULL)');
  }
  if (filters.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    conditions.push('(qb.title LIKE ? OR qb.code LIKE ? OR s.name LIKE ? OR COALESCE(t.full_name, \'\') LIKE ? OR COALESCE(d.name, \'\') LIKE ?)');
    params.push(q, q, q, q, q);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(`
      SELECT qb.*,
             s.name as subject_name,
             s.code as subject_code,
             s.teacher_id as subject_teacher_id,
             COALESCE(qb.teacher_id, s.teacher_id) as effective_teacher_id,
             t.full_name as teacher_name,
             t.nip as teacher_nip,
             d.name as department_name,
             d.code as department_code,
             c.name as class_name,
             c.code as class_code,
             ay.name as academic_year_name,
             ay.code as academic_year_code,
             ru.full_name as reviewer_name,
             (SELECT COUNT(*) FROM questions q WHERE q.question_bank_id = qb.id) as question_count
      FROM question_banks qb
      JOIN subjects s ON s.id = qb.subject_id
      LEFT JOIN teachers t ON t.id = COALESCE(qb.teacher_id, s.teacher_id)
      LEFT JOIN departments d ON d.id = qb.department_id
      LEFT JOIN classes c ON c.id = qb.class_id
      LEFT JOIN academic_years ay ON ay.id = qb.academic_year_id
      LEFT JOIN users ru ON ru.id = qb.reviewed_by
      ${whereClause}
      ORDER BY qb.updated_at DESC, qb.created_at DESC
    `)
    .all(...params) as Array<Record<string, any>>;

  return rows.map((row): QuestionBankRecord => {
    const valStats = getBankValidationStats(row.id);
    const target = Number(row.target_questions || 40);
    const progressPercent = target > 0 ? Math.min(100, Math.round((valStats.validCount / target) * 100)) : 0;
    const needsMapping = !row.department_id || !row.academic_year_id || !row.effective_teacher_id;
    return {
      ...(row as any),
      teacher_id: row.effective_teacher_id || row.teacher_id || null,
      target_questions: target,
      question_count: valStats.totalQuestions,
      valid_question_count: valStats.validCount,
      invalid_question_count: valStats.invalidCount,
      progress_percent: progressPercent,
      needs_mapping: needsMapping,
      last_updated: valStats.lastQuestionUpdatedAt && valStats.lastQuestionUpdatedAt > (row.updated_at || '')
        ? valStats.lastQuestionUpdatedAt
        : row.updated_at || row.created_at
    };
  });
}

export function getQuestionBankById(
  id: number
): { bank: QuestionBankRecord; questions: Array<Record<string, any>> } | null {
  const db = getDatabase();
  const bankRow = db
    .prepare(`
      SELECT qb.*,
             s.name as subject_name,
             s.code as subject_code,
             s.teacher_id as subject_teacher_id,
             COALESCE(qb.teacher_id, s.teacher_id) as effective_teacher_id,
             t.full_name as teacher_name,
             t.nip as teacher_nip,
             d.name as department_name,
             d.code as department_code,
             c.name as class_name,
             c.code as class_code,
             ay.name as academic_year_name,
             ay.code as academic_year_code,
             ru.full_name as reviewer_name
      FROM question_banks qb
      JOIN subjects s ON s.id = qb.subject_id
      LEFT JOIN teachers t ON t.id = COALESCE(qb.teacher_id, s.teacher_id)
      LEFT JOIN departments d ON d.id = qb.department_id
      LEFT JOIN classes c ON c.id = qb.class_id
      LEFT JOIN academic_years ay ON ay.id = qb.academic_year_id
      LEFT JOIN users ru ON ru.id = qb.reviewed_by
      WHERE qb.id = ?
    `)
    .get(id) as Record<string, any> | undefined;

  if (!bankRow) return null;

  const questions = db
    .prepare(`SELECT * FROM questions WHERE question_bank_id = ? ORDER BY question_number ASC`)
    .all(id) as Array<{ id: number; question_type: number; question_text: string; answer_key: string; points: number; [key: string]: unknown }>;

  let validCount = 0;
  for (const q of questions) {
    let opts: Array<{ option_label: string; option_text: string; is_correct: number; sort_order: number }> = [];
    if (q.question_type === 1 || q.question_type === 2) {
      opts = db
        .prepare(`SELECT * FROM question_options WHERE question_id = ? ORDER BY sort_order ASC`)
        .all(q.id) as any[];
      q.options = opts;
    } else {
      q.options = [];
    }
    const validation = validateQuestionRecord(q, opts);
    q.is_valid = validation.isValid;
    q.validation_errors = validation.errors;
    if (validation.isValid) validCount++;
  }

  const target = Number(bankRow.target_questions || 40);
  const progressPercent = target > 0 ? Math.min(100, Math.round((validCount / target) * 100)) : 0;

  const bank: QuestionBankRecord = {
    ...(bankRow as any),
    teacher_id: bankRow.effective_teacher_id || bankRow.teacher_id || null,
    target_questions: target,
    question_count: questions.length,
    valid_question_count: validCount,
    invalid_question_count: questions.length - validCount,
    progress_percent: progressPercent,
    needs_mapping: !bankRow.department_id || !bankRow.academic_year_id || !(bankRow.effective_teacher_id || bankRow.teacher_id)
  };

  return { bank, questions };
}

function validateAndResolveBankRelations(data: {
  subject_id: number;
  teacher_id?: number | null;
  academic_year_id?: number | null;
  department_id?: number | null;
  class_id?: number | null;
  level?: string | null;
}, actor?: { roleName?: string; teacherId?: number | null }) {
  const db = getDatabase();

  const subject = db.prepare('SELECT * FROM subjects WHERE id = ?').get(data.subject_id) as
    | { id: number; name: string; department_id: number | null; level: string | null; teacher_id: number | null }
    | undefined;
  if (!subject) {
    throw new Error('Mata pelajaran tidak ditemukan.');
  }

  let resolvedLevel = (data.level || '').trim() || subject.level || 'XII';
  let resolvedDepartmentId = data.department_id ?? subject.department_id ?? null;

  if (data.class_id) {
    const cls = db.prepare('SELECT id, name, level, department_id, academic_year_id FROM classes WHERE id = ?').get(data.class_id) as
      | { id: number; name: string; level: string; department_id: number; academic_year_id: number }
      | undefined;
    if (!cls) {
      throw new Error('Kelas yang dipilih tidak ditemukan.');
    }
    if (data.level && data.level.trim() !== cls.level) {
      throw new Error(`Tingkat kelas tidak cocok: kelas ${cls.name} berada pada tingkat ${cls.level}, bukan ${data.level}.`);
    }
    resolvedLevel = cls.level;
    if (resolvedDepartmentId && Number(resolvedDepartmentId) !== Number(cls.department_id)) {
      throw new Error(`Jurusan tidak cocok dengan kelas ${cls.name}. Soal tidak boleh tercampur antar jurusan.`);
    }
    resolvedDepartmentId = cls.department_id;
  }

  if (!['X', 'XI', 'XII'].includes(resolvedLevel)) {
    throw new Error('Tingkat kelas wajib berupa X, XI, atau XII.');
  }

  if (resolvedDepartmentId) {
    const dept = db.prepare('SELECT id, name FROM departments WHERE id = ?').get(resolvedDepartmentId) as { id: number; name: string } | undefined;
    if (!dept) {
      throw new Error('Jurusan / Program Keahlian tidak ditemukan.');
    }
    if (subject.department_id && Number(subject.department_id) !== Number(resolvedDepartmentId)) {
      throw new Error(`Mata pelajaran "${subject.name}" terdaftar untuk jurusan lain dan tidak dapat dicampur dengan jurusan ${dept.name}.`);
    }
  }

  let resolvedAcademicYearId = data.academic_year_id || null;
  if (resolvedAcademicYearId) {
    const ay = db.prepare('SELECT id FROM academic_years WHERE id = ?').get(resolvedAcademicYearId);
    if (!ay) throw new Error('Tahun ajaran tidak ditemukan.');
  } else {
    const activeAy = (db.prepare('SELECT id FROM academic_years WHERE is_active = 1 ORDER BY id DESC LIMIT 1').get() as { id: number } | undefined)
      || (db.prepare('SELECT id FROM academic_years ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined);
    resolvedAcademicYearId = activeAy?.id || null;
  }

  let resolvedTeacherId = data.teacher_id !== undefined ? data.teacher_id : subject.teacher_id ?? null;
  if (actor?.roleName === 'guru') {
    if (!actor.teacherId) {
      throw new Error('Profil guru pengampu tidak ditemukan pada akun Anda.');
    }
    if (subject.teacher_id && Number(subject.teacher_id) !== Number(actor.teacherId)) {
      throw new Error(`Akses ditolak: Mata pelajaran "${subject.name}" diampu oleh guru lain.`);
    }
    resolvedTeacherId = actor.teacherId;
  } else if (resolvedTeacherId) {
    const teacher = db.prepare('SELECT id FROM teachers WHERE id = ?').get(resolvedTeacherId);
    if (!teacher) {
      if (data.teacher_id !== undefined && data.teacher_id !== null) {
        throw new Error('Guru pengampu tidak ditemukan.');
      }
      // Graceful fallback when inheriting unlinked legacy/test subject.teacher_id
      resolvedTeacherId = null;
    }
  }

  return {
    subject,
    level: resolvedLevel,
    department_id: resolvedDepartmentId,
    class_id: data.class_id || null,
    academic_year_id: resolvedAcademicYearId,
    teacher_id: resolvedTeacherId
  };
}

export function createQuestionBank(
  data: {
    code: string;
    title: string;
    subject_id: number;
    teacher_id?: number | null;
    academic_year_id?: number | null;
    department_id?: number | null;
    class_id?: number | null;
    level: string;
    kkm?: number;
    option_count?: number;
    target_questions?: number;
    weight_pg?: number;
    weight_pgk?: number;
    weight_matching?: number;
    weight_short?: number;
    weight_essay?: number;
  },
  actor?: { roleName?: string; teacherId?: number | null }
): QuestionBankRecord {
  const db = getDatabase();
  const code = (data.code || '').trim();
  const title = (data.title || '').trim();
  if (!code || !title) {
    throw new Error('Kode dan Judul Bank Soal wajib diisi.');
  }

  const dup = db.prepare('SELECT id FROM question_banks WHERE code = ?').get(code);
  if (dup) {
    throw new Error(`Kode bank soal "${code}" sudah digunakan.`);
  }

  const resolved = validateAndResolveBankRelations(data, actor);
  const targetQuestions = Math.max(1, Number(data.target_questions ?? 40));

  const res = db
    .prepare(`
      INSERT INTO question_banks (
        code, title, subject_id, teacher_id, academic_year_id, department_id, class_id,
        level, kkm, option_count, target_questions, compilation_status,
        weight_pg, weight_pgk, weight_matching, weight_short, weight_essay
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'BELUM_MULAI', ?, ?, ?, ?, ?)
    `)
    .run(
      code,
      title,
      data.subject_id,
      resolved.teacher_id,
      resolved.academic_year_id,
      resolved.department_id,
      resolved.class_id,
      resolved.level,
      data.kkm ?? 75.0,
      data.option_count ?? 5,
      targetQuestions,
      data.weight_pg ?? 40.0,
      data.weight_pgk ?? 20.0,
      data.weight_matching ?? 15.0,
      data.weight_short ?? 15.0,
      data.weight_essay ?? 10.0
    );

  const created = getQuestionBankById(Number(res.lastInsertRowid))?.bank;
  if (!created) throw new Error('Gagal membaca bank soal yang baru dibuat.');
  return created;
}

export function updateQuestionBank(
  bankId: number,
  data: {
    title?: string;
    subject_id?: number;
    teacher_id?: number | null;
    academic_year_id?: number | null;
    department_id?: number | null;
    class_id?: number | null;
    level?: string;
    kkm?: number;
    target_questions?: number;
  },
  actor?: { roleName?: string; teacherId?: number | null }
): QuestionBankRecord {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM question_banks WHERE id = ?').get(bankId) as Record<string, any> | undefined;
  if (!existing) throw new Error('Bank soal tidak ditemukan.');

  const resolved = validateAndResolveBankRelations(
    {
      subject_id: data.subject_id ?? existing.subject_id,
      teacher_id: data.teacher_id !== undefined ? data.teacher_id : existing.teacher_id,
      academic_year_id: data.academic_year_id !== undefined ? data.academic_year_id : existing.academic_year_id,
      department_id: data.department_id !== undefined ? data.department_id : existing.department_id,
      class_id: data.class_id !== undefined ? data.class_id : existing.class_id,
      level: data.level ?? existing.level
    },
    actor
  );

  const nextTitle = data.title !== undefined ? data.title.trim() : existing.title;
  if (!nextTitle) throw new Error('Judul bank soal tidak boleh kosong.');

  const nextTarget =
    data.target_questions !== undefined
      ? Math.max(1, Number(data.target_questions))
      : Number(existing.target_questions || 40);

  db.prepare(`
    UPDATE question_banks
    SET title = ?,
        subject_id = ?,
        teacher_id = ?,
        academic_year_id = ?,
        department_id = ?,
        class_id = ?,
        level = ?,
        kkm = ?,
        target_questions = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    nextTitle,
    data.subject_id ?? existing.subject_id,
    resolved.teacher_id,
    resolved.academic_year_id,
    resolved.department_id,
    resolved.class_id,
    resolved.level,
    data.kkm ?? existing.kkm,
    nextTarget,
    bankId
  );

  const updated = getQuestionBankById(bankId)?.bank;
  if (!updated) throw new Error('Bank soal tidak ditemukan setelah diperbarui.');
  return updated;
}

export function canTeacherAccessBank(bankId: number, teacherId?: number | null): boolean {
  if (!teacherId) return false;
  const db = getDatabase();
  const row = db
    .prepare(`
      SELECT qb.id, qb.teacher_id, s.teacher_id as subject_teacher_id
      FROM question_banks qb
      JOIN subjects s ON s.id = qb.subject_id
      WHERE qb.id = ?
    `)
    .get(bankId) as { id: number; teacher_id: number | null; subject_teacher_id: number | null } | undefined;

  if (!row) return false;
  if (row.teacher_id && Number(row.teacher_id) === Number(teacherId)) return true;
  if (!row.teacher_id && row.subject_teacher_id && Number(row.subject_teacher_id) === Number(teacherId)) return true;
  return false;
}

export function assertBankUnlockedForTeacher(bankId: number, roleName?: string) {
  if (roleName === 'admin' || roleName === 'operator') return;
  const db = getDatabase();
  const bank = db.prepare('SELECT compilation_status FROM question_banks WHERE id = ?').get(bankId) as
    | { compilation_status: CompilationStatus }
    | undefined;
  if (!bank) throw new Error('Bank soal tidak ditemukan.');
  if (bank.compilation_status === 'MENUNGGU_PEMERIKSAAN') {
    throw new Error('Bank soal sedang dalam proses pemeriksaan Admin dan dikunci sementara.');
  }
  if (bank.compilation_status === 'SELESAI') {
    throw new Error('Penyusunan bank soal sudah disetujui (SELESAI). Hubungi Admin apabila diperlukan pembukaan kembali untuk revisi.');
  }
}

export function addQuestionToBank(data: {
  question_bank_id: number;
  question_type: 1 | 2 | 3 | 4 | 5;
  stimulus?: string;
  question_text: string;
  answer_key: string;
  discussion?: string;
  difficulty?: number;
  points?: number;
  media_url?: string | null;
  options?: Array<{ option_label: string; option_text: string; is_correct: number; sort_order: number }>;
}) {
  const db = getDatabase();
  const bank = db.prepare('SELECT id FROM question_banks WHERE id = ?').get(data.question_bank_id);
  if (!bank) throw new Error('Bank soal tidak ditemukan.');

  const lastNum = db
    .prepare('SELECT MAX(question_number) as max_num FROM questions WHERE question_bank_id = ?')
    .get(data.question_bank_id) as { max_num: number | null };
  const questionNumber = (lastNum.max_num ?? 0) + 1;

  db.exec('BEGIN TRANSACTION;');
  try {
    const qRes = db
      .prepare(`
        INSERT INTO questions (
          question_bank_id, question_number, question_type, stimulus, question_text,
          answer_key, discussion, difficulty, points, media_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        data.question_bank_id,
        questionNumber,
        data.question_type,
        sanitizeRichHtmlServer(data.stimulus) || null,
        sanitizeRichHtmlServer(data.question_text.trim()) || data.question_text.trim(),
        data.answer_key.trim(),
        sanitizeRichHtmlServer(data.discussion) || null,
        data.difficulty ?? 2,
        data.points ?? 1.0,
        data.media_url || null
      );

    const questionId = Number(qRes.lastInsertRowid);

    if (data.options && data.options.length > 0) {
      const optStmt = db.prepare(`
        INSERT INTO question_options (question_id, option_label, option_text, is_correct, sort_order)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const opt of data.options) {
        optStmt.run(questionId, opt.option_label, opt.option_text, opt.is_correct ? 1 : 0, opt.sort_order);
      }
    }

    syncBankQuestionCountsAndStatus(data.question_bank_id);

    db.exec('COMMIT;');
    return getQuestionById(questionId);
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function getActiveInProgressSessionsCountForBank(bankId: number): number {
  const db = getDatabase();
  const row = db
    .prepare(`
      SELECT COUNT(*) as count
      FROM exam_sessions ses
      JOIN exam_schedules es ON es.id = ses.exam_schedule_id
      WHERE es.question_bank_id = ? AND ses.status = 'IN_PROGRESS'
    `)
    .get(bankId) as { count: number } | undefined;
  return row?.count || 0;
}

export function deleteQuestion(questionId: number) {
  const db = getDatabase();
  const q = db.prepare('SELECT question_bank_id FROM questions WHERE id = ?').get(questionId) as
    | { question_bank_id: number }
    | undefined;
  if (!q) throw new Error('Soal tidak ditemukan');

  const activeCount = getActiveInProgressSessionsCountForBank(q.question_bank_id);
  if (activeCount > 0) {
    throw new Error(`Bank soal sedang digunakan pada ${activeCount} sesi ujian yang sedang berlangsung (IN_PROGRESS). Penghapusan soal diblokir demi menjaga integritas ujian.`);
  }

  const answerRef = db.prepare('SELECT COUNT(*) as count FROM student_answers WHERE question_id = ?').get(questionId) as
    | { count: number }
    | undefined;
  if (answerRef && answerRef.count > 0) {
    throw new Error('Butir soal tidak dapat dihapus karena sudah memiliki riwayat jawaban peserta ujian.');
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM question_options WHERE question_id = ?').run(questionId);
    db.prepare('DELETE FROM questions WHERE id = ?').run(questionId);
    syncBankQuestionCountsAndStatus(q.question_bank_id);
    db.exec('COMMIT;');
    return { success: true };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function syncBankQuestionCountsAndStatus(bankId: number) {
  const db = getDatabase();
  const bank = db.prepare('SELECT compilation_status FROM question_banks WHERE id = ?').get(bankId) as
    | { compilation_status: CompilationStatus }
    | undefined;
  if (!bank) return;

  const counts = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        COALESCE(SUM(CASE WHEN question_type = 1 THEN 1 ELSE 0 END), 0) as pg,
        COALESCE(SUM(CASE WHEN question_type = 2 THEN 1 ELSE 0 END), 0) as pgk,
        COALESCE(SUM(CASE WHEN question_type = 3 THEN 1 ELSE 0 END), 0) as matching,
        COALESCE(SUM(CASE WHEN question_type = 4 THEN 1 ELSE 0 END), 0) as short,
        COALESCE(SUM(CASE WHEN question_type = 5 THEN 1 ELSE 0 END), 0) as essay
      FROM questions WHERE question_bank_id = ?
    `)
    .get(bankId) as { total: number; pg: number; pgk: number; matching: number; short: number; essay: number };

  let nextStatus = bank.compilation_status || 'BELUM_MULAI';
  if (counts.total > 0 && nextStatus === 'BELUM_MULAI') {
    nextStatus = 'SEDANG_DIKERJAKAN';
  } else if (counts.total === 0 && nextStatus === 'SEDANG_DIKERJAKAN') {
    nextStatus = 'BELUM_MULAI';
  }

  db.prepare(`
    UPDATE question_banks
    SET total_pg = ?, total_pgk = ?, total_matching = ?, total_short = ?, total_essay = ?,
        compilation_status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(counts.pg, counts.pgk, counts.matching, counts.short, counts.essay, nextStatus, bankId);
}

export function getQuestionById(questionId: number) {
  const db = getDatabase();
  const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(questionId) as any;
  if (!q) return null;
  if (q.question_type === 1 || q.question_type === 2) {
    q.options = db.prepare('SELECT * FROM question_options WHERE question_id = ? ORDER BY sort_order ASC').all(questionId);
  } else {
    q.options = [];
  }
  const validation = validateQuestionRecord(q, q.options);
  q.is_valid = validation.isValid;
  q.validation_errors = validation.errors;
  return q;
}

export function updateQuestion(
  questionId: number,
  data: {
    question_type?: 1 | 2 | 3 | 4 | 5;
    stimulus?: string;
    question_text?: string;
    answer_key?: string;
    discussion?: string;
    difficulty?: number;
    points?: number;
    media_url?: string | null;
    options?: Array<{ option_label: string; option_text: string; is_correct: number; sort_order: number }>;
  }
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM questions WHERE id = ?').get(questionId) as any;
  if (!existing) throw new Error('Soal tidak ditemukan');

  const activeCount = getActiveInProgressSessionsCountForBank(existing.question_bank_id);
  if (activeCount > 0) {
    throw new Error(`Bank soal sedang digunakan pada ${activeCount} sesi ujian yang sedang berlangsung (IN_PROGRESS). Pengubahan butir soal diblokir demi menjaga integritas ujian.`);
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    const qType = data.question_type ?? existing.question_type;
    const stimulus = data.stimulus !== undefined ? sanitizeRichHtmlServer(data.stimulus) : existing.stimulus;
    const qText =
      data.question_text !== undefined
        ? sanitizeRichHtmlServer(data.question_text.trim()) || data.question_text.trim()
        : existing.question_text;
    const answerKey = data.answer_key !== undefined ? data.answer_key.trim() : existing.answer_key;
    const discussion = data.discussion !== undefined ? sanitizeRichHtmlServer(data.discussion) : existing.discussion;
    const difficulty = data.difficulty !== undefined ? data.difficulty : existing.difficulty;
    const points = data.points !== undefined ? data.points : existing.points;
    const mediaUrl = data.media_url !== undefined ? data.media_url : existing.media_url;

    db.prepare(`
      UPDATE questions
      SET question_type = ?, stimulus = ?, question_text = ?, answer_key = ?, discussion = ?,
          difficulty = ?, points = ?, media_url = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(qType, stimulus, qText, answerKey, discussion, difficulty, points, mediaUrl, questionId);

    if (data.options && Array.isArray(data.options)) {
      db.prepare('DELETE FROM question_options WHERE question_id = ?').run(questionId);
      const optStmt = db.prepare(`
        INSERT INTO question_options (question_id, option_label, option_text, is_correct, sort_order)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const opt of data.options) {
        optStmt.run(questionId, opt.option_label, opt.option_text, opt.is_correct ? 1 : 0, opt.sort_order);
      }
    }

    syncBankQuestionCountsAndStatus(existing.question_bank_id);
    db.exec('COMMIT;');
    return getQuestionById(questionId);
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function duplicateQuestion(questionId: number) {
  const db = getDatabase();
  const existing = getQuestionById(questionId) as any;
  if (!existing) throw new Error('Butir soal sumber tidak ditemukan.');

  const activeCount = getActiveInProgressSessionsCountForBank(existing.question_bank_id);
  if (activeCount > 0) {
    throw new Error(
      `Bank soal sedang digunakan pada ${activeCount} sesi ujian berlangsung (IN_PROGRESS). Duplikasi soal diblokir sementara.`
    );
  }

  return addQuestionToBank({
    question_bank_id: Number(existing.question_bank_id),
    question_type: Number(existing.question_type) as 1 | 2 | 3 | 4 | 5,
    stimulus: existing.stimulus || undefined,
    question_text: `${existing.question_text} (Salinan)`,
    answer_key: existing.answer_key || '',
    discussion: existing.discussion || undefined,
    difficulty: Number(existing.difficulty ?? 2),
    points: Number(existing.points ?? 1),
    media_url: existing.media_url || null,
    options: Array.isArray(existing.options)
      ? existing.options.map((o: any, idx: number) => ({
          option_label: o.option_label,
          option_text: o.option_text,
          is_correct: Number(o.is_correct ? 1 : 0),
          sort_order: Number(o.sort_order ?? idx + 1)
        }))
      : []
  });
}

export function deleteQuestionBank(bankId: number) {
  const db = getDatabase();
  const activeCount = getActiveInProgressSessionsCountForBank(bankId);
  if (activeCount > 0) {
    throw new Error(`Bank soal tidak dapat dihapus karena sedang digunakan pada ${activeCount} sesi ujian yang sedang berlangsung.`);
  }
  const schedRef = db.prepare('SELECT COUNT(*) as count FROM exam_schedules WHERE question_bank_id = ?').get(bankId) as { count: number };
  if (schedRef && schedRef.count > 0) {
    throw new Error(`Bank soal tidak dapat dihapus karena masih digunakan oleh ${schedRef.count} jadwal ujian.`);
  }
  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM question_options WHERE question_id IN (SELECT id FROM questions WHERE question_bank_id = ?)').run(bankId);
    db.prepare('DELETE FROM questions WHERE question_bank_id = ?').run(bankId);
    db.prepare('DELETE FROM question_banks WHERE id = ?').run(bankId);
    db.exec('COMMIT;');
    return { success: true };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

// ============================================================================
// MONITORING DASHBOARD & WORKFLOW PENYUSUNAN SOAL
// ============================================================================

export function getMonitoringDashboard(filters: QuestionBankFilters = {}) {
  const banks = getAllQuestionBanks(filters);

  const uniqueTeachers = new Set<number>();
  const uniqueSubjects = new Set<number>();
  let notStartedCount = 0;
  let inProgressCount = 0;
  let waitingReviewCount = 0;
  let revisionCount = 0;
  let completedCount = 0;
  let totalQuestions = 0;
  let totalValidQuestions = 0;

  // Group teacher status conservatively: a teacher is counted as completed if all their monitored banks are SELESAI,
  // not started if all are BELUM_MULAI, otherwise in progress. Also track bank counts directly.
  const teacherBankStatuses = new Map<number, CompilationStatus[]>();

  for (const b of banks) {
    if (b.teacher_id) {
      uniqueTeachers.add(Number(b.teacher_id));
      const arr = teacherBankStatuses.get(Number(b.teacher_id)) || [];
      arr.push(b.compilation_status as CompilationStatus);
      teacherBankStatuses.set(Number(b.teacher_id), arr);
    }
    uniqueSubjects.add(Number(b.subject_id));
    totalQuestions += Number(b.question_count || 0);
    totalValidQuestions += Number(b.valid_question_count || 0);

    switch (b.compilation_status) {
      case 'BELUM_MULAI':
        notStartedCount++;
        break;
      case 'SEDANG_DIKERJAKAN':
        inProgressCount++;
        break;
      case 'MENUNGGU_PEMERIKSAAN':
        waitingReviewCount++;
        break;
      case 'PERLU_REVISI':
        revisionCount++;
        break;
      case 'SELESAI':
        completedCount++;
        break;
      default:
        inProgressCount++;
    }
  }

  let teachersNotStarted = 0;
  let teachersInProgress = 0;
  let teachersCompleted = 0;

  for (const statuses of teacherBankStatuses.values()) {
    if (statuses.every((st) => st === 'BELUM_MULAI')) {
      teachersNotStarted++;
    } else if (statuses.every((st) => st === 'SELESAI')) {
      teachersCompleted++;
    } else {
      teachersInProgress++;
    }
  }

  return {
    summary: {
      totalAssignedTeachers: uniqueTeachers.size,
      teachersNotStarted,
      teachersInProgress,
      teachersCompleted,
      totalBanks: banks.length,
      notStartedCount,
      inProgressCount,
      waitingReviewCount,
      revisionCount,
      completedCount,
      totalSubjects: uniqueSubjects.size,
      totalQuestions,
      totalValidQuestions
    },
    rows: banks
  };
}

export function setQuestionBankTarget(bankId: number, targetQuestions: number) {
  const db = getDatabase();
  const bank = db.prepare('SELECT id FROM question_banks WHERE id = ?').get(bankId);
  if (!bank) throw new Error('Bank soal tidak ditemukan.');

  const target = Math.floor(Number(targetQuestions));
  if (!Number.isFinite(target) || target < 1 || target > 500) {
    throw new Error('Target jumlah soal harus berupa bilangan bulat antara 1 sampai 500.');
  }

  db.prepare(`
    UPDATE question_banks
    SET target_questions = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(target, bankId);

  return getQuestionBankById(bankId)?.bank;
}

export function submitBankForReview(bankId: number, teacherId?: number | null, roleName?: string) {
  const db = getDatabase();
  const detail = getQuestionBankById(bankId);
  if (!detail) throw new Error('Bank soal tidak ditemukan.');

  const bank = detail.bank;
  if (roleName === 'guru' && !canTeacherAccessBank(bankId, teacherId)) {
    throw new Error('Akses ditolak: Anda tidak berwenang mengajukan bank soal ini.');
  }

  if (bank.compilation_status === 'MENUNGGU_PEMERIKSAAN') {
    throw new Error('Bank soal ini sudah diajukan dan sedang menunggu pemeriksaan Admin.');
  }
  if (bank.compilation_status === 'SELESAI') {
    throw new Error('Penyusunan bank soal ini telah disetujui dan berstatus SELESAI.');
  }

  const target = Number(bank.target_questions || 1);
  const validCount = Number(bank.valid_question_count || 0);
  if (validCount < target) {
    throw new Error(
      `Belum dapat diajukan: Baru tersedia ${validCount} butir soal valid dari target minimal ${target} butir soal.`
    );
  }

  db.prepare(`
    UPDATE question_banks
    SET compilation_status = 'MENUNGGU_PEMERIKSAAN',
        submitted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(bankId);

  return getQuestionBankById(bankId)?.bank;
}

export function approveBankCompilation(bankId: number, reviewerUserId: number, notes?: string) {
  const db = getDatabase();
  const bank = db.prepare('SELECT id, compilation_status FROM question_banks WHERE id = ?').get(bankId) as
    | { id: number; compilation_status: CompilationStatus }
    | undefined;
  if (!bank) throw new Error('Bank soal tidak ditemukan.');

  db.prepare(`
    UPDATE question_banks
    SET compilation_status = 'SELESAI',
        reviewed_at = CURRENT_TIMESTAMP,
        reviewed_by = ?,
        revision_notes = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(reviewerUserId, notes?.trim() || null, bankId);

  return getQuestionBankById(bankId)?.bank;
}

export function requestBankRevision(bankId: number, reviewerUserId: number, notes: string) {
  const db = getDatabase();
  const bank = db.prepare('SELECT id FROM question_banks WHERE id = ?').get(bankId);
  if (!bank) throw new Error('Bank soal tidak ditemukan.');

  const cleanNotes = (notes || '').trim();
  if (!cleanNotes) {
    throw new Error('Catatan revisi wajib diisi saat mengembalikan bank soal kepada guru.');
  }

  db.prepare(`
    UPDATE question_banks
    SET compilation_status = 'PERLU_REVISI',
        reviewed_at = CURRENT_TIMESTAMP,
        reviewed_by = ?,
        revision_notes = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(reviewerUserId, cleanNotes, bankId);

  return getQuestionBankById(bankId)?.bank;
}

export function reopenBankCompilation(bankId: number, reviewerUserId: number, notes?: string) {
  const db = getDatabase();
  const bank = db.prepare('SELECT id FROM question_banks WHERE id = ?').get(bankId);
  if (!bank) throw new Error('Bank soal tidak ditemukan.');

  const stats = getBankValidationStats(bankId);
  const nextStatus: CompilationStatus = stats.totalQuestions > 0 ? 'SEDANG_DIKERJAKAN' : 'BELUM_MULAI';

  db.prepare(`
    UPDATE question_banks
    SET compilation_status = ?,
        reviewed_by = ?,
        revision_notes = COALESCE(?, revision_notes),
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(nextStatus, reviewerUserId, notes?.trim() || null, bankId);

  return getQuestionBankById(bankId)?.bank;
}
