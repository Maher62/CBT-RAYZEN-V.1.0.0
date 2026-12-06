import {
  decodeBase64SpreadsheetUpload,
  getPreferredWorksheet,
  readSpreadsheetWorkbook,
  writeWorkbookToXlsxBuffer
} from './spreadsheetEngine.js';
import { getDatabase } from '../db/connection.js';
import { logAuditEvent } from './auditService.js';
import { sanitizeSpreadsheetRow } from './securityUtils.js';
import {
  getActiveAcademicYearAndSemester,
  resolveTeacherIdForUser,
  resolveStudentForUser
} from './elearningService.js';
import type { UserSession } from './authService.js';

export type GradeComponentType = 'HARIAN' | 'TUGAS' | 'UJIAN_CBT' | 'PRAKTIK' | 'PROYEK' | 'CUSTOM';

const VALID_COMPONENTS = new Set<string>(['HARIAN', 'TUGAS', 'UJIAN_CBT', 'PRAKTIK', 'PROYEK', 'CUSTOM']);

export interface AssessmentPolicyData {
  id?: number;
  academic_year_id: number;
  semester: 'Ganjil' | 'Genap';
  subject_id: number | null;
  subject_name?: string | null;
  grading_term: 'KKM' | 'KKTP';
  kkm: number;
  min_score: number;
  weight_tugas: number;
  weight_harian: number;
  weight_ujian: number;
  weight_praktik: number;
  weight_proyek: number;
  custom_components: Array<{ name: string; weight: number }>;
  empty_score_policy: 'IGNORE' | 'ZERO';
  rounding_mode: 'ROUND' | 'FLOOR' | 'CEIL';
  updated_at?: string | null;
}

function applyRounding(val: number, mode: 'ROUND' | 'FLOOR' | 'CEIL'): number {
  if (mode === 'FLOOR') return Math.floor(val);
  if (mode === 'CEIL') return Math.ceil(val);
  return Math.round(val * 100) / 100;
}

// ============================================================================
// 1. KKM / KKTP & BOBOT PENILAIAN (ASSESSMENT POLICIES)
// ============================================================================

export function getAssessmentPolicies(params?: { academicYearId?: number; semester?: string }) {
  const db = getDatabase();
  const active = getActiveAcademicYearAndSemester();
  const ayId = params?.academicYearId || active.academicYearId;
  const sem = params?.semester === 'Genap' ? 'Genap' : params?.semester === 'Ganjil' ? 'Ganjil' : active.semester;

  const rows = db
    .prepare(`
      SELECT p.*, s.name as subject_name, s.code as subject_code
      FROM assessment_policies p
      LEFT JOIN subjects s ON s.id = p.subject_id
      WHERE p.academic_year_id = ? AND p.semester = ?
      ORDER BY CASE WHEN p.subject_id IS NULL THEN 0 ELSE 1 END, s.name ASC
    `)
    .all(ayId, sem) as any[];

  const mapped: AssessmentPolicyData[] = rows.map((r) => ({
    id: Number(r.id),
    academic_year_id: Number(r.academic_year_id),
    semester: r.semester,
    subject_id: r.subject_id ? Number(r.subject_id) : null,
    subject_name: r.subject_name || null,
    grading_term: r.grading_term === 'KKTP' ? 'KKTP' : 'KKM',
    kkm: Number(r.kkm),
    min_score: Number(r.min_score),
    weight_tugas: Number(r.weight_tugas),
    weight_harian: Number(r.weight_harian),
    weight_ujian: Number(r.weight_ujian),
    weight_praktik: Number(r.weight_praktik),
    weight_proyek: Number(r.weight_proyek),
    custom_components: (() => {
      try {
        return JSON.parse(r.custom_components_json || '[]');
      } catch {
        return [];
      }
    })(),
    empty_score_policy: r.empty_score_policy === 'ZERO' ? 'ZERO' : 'IGNORE',
    rounding_mode: r.rounding_mode === 'FLOOR' ? 'FLOOR' : r.rounding_mode === 'CEIL' ? 'CEIL' : 'ROUND',
    updated_at: r.updated_at || null
  }));

  const defaultPolicy: AssessmentPolicyData = mapped.find((p) => p.subject_id === null) || {
    academic_year_id: ayId,
    semester: sem,
    subject_id: null,
    grading_term: 'KKM',
    kkm: 75,
    min_score: 0,
    weight_tugas: 25,
    weight_harian: 25,
    weight_ujian: 35,
    weight_praktik: 10,
    weight_proyek: 5,
    custom_components: [],
    empty_score_policy: 'IGNORE',
    rounding_mode: 'ROUND'
  };

  return { academicYearId: ayId, semester: sem, defaultPolicy, policies: mapped };
}

export function upsertAssessmentPolicy(
  payload: Partial<AssessmentPolicyData>,
  session: UserSession
): AssessmentPolicyData {
  const db = getDatabase();
  const active = getActiveAcademicYearAndSemester();
  const ayId = payload.academic_year_id || active.academicYearId;
  const sem = payload.semester === 'Genap' ? 'Genap' : payload.semester === 'Ganjil' ? 'Ganjil' : active.semester;
  const subjectId = payload.subject_id ? Number(payload.subject_id) : null;

  const kkm = Number(payload.kkm ?? 75);
  const minScore = Number(payload.min_score ?? 0);
  const wTugas = Number(payload.weight_tugas ?? 25);
  const wHarian = Number(payload.weight_harian ?? 25);
  const wUjian = Number(payload.weight_ujian ?? 35);
  const wPraktik = Number(payload.weight_praktik ?? 10);
  const wProyek = Number(payload.weight_proyek ?? 5);

  if (kkm < 0 || kkm > 100) throw new Error('Nilai KKM/KKTP harus antara 0 hingga 100.');
  if (minScore < 0 || minScore > 100) throw new Error('Nilai minimal harus antara 0 hingga 100.');
  for (const w of [wTugas, wHarian, wUjian, wPraktik, wProyek]) {
    if (!Number.isFinite(w) || w < 0 || w > 100) {
      throw new Error('Setiap bobot penilaian harus bernilai 0 hingga 100.');
    }
  }
  const customComponents = Array.isArray(payload.custom_components)
    ? payload.custom_components
        .map((c) => ({ name: String(c.name || '').trim(), weight: Math.max(0, Number(c.weight || 0)) }))
        .filter((c) => c.name)
    : [];

  const totalWeight = wTugas + wHarian + wUjian + wPraktik + wProyek + customComponents.reduce((acc, c) => acc + c.weight, 0);
  if (totalWeight <= 0) {
    throw new Error('Total bobot penilaian harus lebih dari 0%.');
  }

  const existing = db
    .prepare('SELECT id FROM assessment_policies WHERE academic_year_id = ? AND semester = ? AND COALESCE(subject_id, 0) = ?')
    .get(ayId, sem, subjectId ?? 0) as { id: number } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE assessment_policies
      SET grading_term = ?, kkm = ?, min_score = ?,
          weight_tugas = ?, weight_harian = ?, weight_ujian = ?, weight_praktik = ?, weight_proyek = ?,
          custom_components_json = ?, empty_score_policy = ?, rounding_mode = ?,
          updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      payload.grading_term === 'KKTP' ? 'KKTP' : 'KKM',
      kkm,
      minScore,
      wTugas,
      wHarian,
      wUjian,
      wPraktik,
      wProyek,
      JSON.stringify(customComponents),
      payload.empty_score_policy === 'ZERO' ? 'ZERO' : 'IGNORE',
      payload.rounding_mode === 'FLOOR' ? 'FLOOR' : payload.rounding_mode === 'CEIL' ? 'CEIL' : 'ROUND',
      session.userId,
      existing.id
    );
  } else {
    db.prepare(`
      INSERT INTO assessment_policies (
        academic_year_id, semester, subject_id, grading_term, kkm, min_score,
        weight_tugas, weight_harian, weight_ujian, weight_praktik, weight_proyek,
        custom_components_json, empty_score_policy, rounding_mode, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ayId,
      sem,
      subjectId,
      payload.grading_term === 'KKTP' ? 'KKTP' : 'KKM',
      kkm,
      minScore,
      wTugas,
      wHarian,
      wUjian,
      wPraktik,
      wProyek,
      JSON.stringify(customComponents),
      payload.empty_score_policy === 'ZERO' ? 'ZERO' : 'IGNORE',
      payload.rounding_mode === 'FLOOR' ? 'FLOOR' : payload.rounding_mode === 'CEIL' ? 'CEIL' : 'ROUND',
      session.userId
    );
  }

  logAuditEvent(
    session.userId,
    'UPDATE_ASSESSMENT_POLICY',
    'Penilaian',
    `Memperbarui kebijakan ${payload.grading_term || 'KKM'}=${kkm} (mapel=${subjectId ?? 'Default Sekolah'}, bobot T=${wTugas}/H=${wHarian}/U=${wUjian}/P=${wPraktik}/Pr=${wProyek})`
  );

  const all = getAssessmentPolicies({ academicYearId: ayId, semester: sem });
  return all.policies.find((p) => (p.subject_id ?? null) === subjectId) || all.defaultPolicy;
}

// ============================================================================
// 2. INDIKATOR NILAI (ASSESSMENT INDICATORS)
// ============================================================================

export function listAssessmentIndicators(filters?: { subjectId?: number; level?: string; academicYearId?: number }) {
  const db = getDatabase();
  const conds = ['1=1'];
  const params: any[] = [];
  if (filters?.subjectId) { conds.push('i.subject_id = ?'); params.push(filters.subjectId); }
  if (filters?.level) { conds.push('i.level = ?'); params.push(filters.level); }
  if (filters?.academicYearId) { conds.push('i.academic_year_id = ?'); params.push(filters.academicYearId); }

  return db
    .prepare(`
      SELECT i.*, s.name as subject_name, s.code as subject_code, c.name as class_name
      FROM assessment_indicators i
      JOIN subjects s ON s.id = i.subject_id
      LEFT JOIN classes c ON c.id = i.class_id
      WHERE ${conds.join(' AND ')}
      ORDER BY s.name ASC, i.level ASC, i.min_score DESC
    `)
    .all(...params);
}

export function createAssessmentIndicator(
  data: {
    subject_id: number;
    level: string;
    class_id?: number | null;
    code: string;
    title: string;
    competency_desc?: string;
    min_score: number;
    max_score: number;
    predicate: string;
    achievement_desc: string;
  },
  session: UserSession
) {
  const minScore = Number(data.min_score);
  const maxScore = Number(data.max_score);
  if (!Number.isFinite(minScore) || !Number.isFinite(maxScore) || minScore < 0 || maxScore > 100 || minScore > maxScore) {
    throw new Error('Rentang nilai indikator tidak valid (0 <= min <= max <= 100).');
  }
  if (!String(data.title || '').trim() || !String(data.achievement_desc || '').trim()) {
    throw new Error('Judul indikator dan deskripsi capaian wajib diisi.');
  }

  const db = getDatabase();
  const { academicYearId } = getActiveAcademicYearAndSemester();
  const res = db
    .prepare(`
      INSERT INTO assessment_indicators (
        academic_year_id, subject_id, level, class_id, code, title, competency_desc,
        min_score, max_score, predicate, achievement_desc, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      academicYearId,
      Number(data.subject_id),
      String(data.level || 'X').trim(),
      data.class_id ? Number(data.class_id) : null,
      String(data.code || `IND-${Date.now()}`).trim().toUpperCase(),
      String(data.title).trim(),
      data.competency_desc?.trim() || null,
      minScore,
      maxScore,
      String(data.predicate || 'B').trim().toUpperCase().slice(0, 5),
      String(data.achievement_desc).trim(),
      session.userId
    );

  return listAssessmentIndicators().find((i: any) => Number(i.id) === Number(res.lastInsertRowid));
}

export function deleteAssessmentIndicator(id: number) {
  const db = getDatabase();
  db.prepare('DELETE FROM assessment_indicators WHERE id = ?').run(id);
  return { success: true };
}

// ============================================================================
// 3. NILAI HARIAN & INPUT NILAI + HISTORY + FINALIZATION LOCK + EXCEL
// ============================================================================

export function listGradeEntries(filters: {
  classId?: number;
  subjectId?: number;
  componentType?: string;
  studentId?: number;
  semester?: string;
}) {
  const db = getDatabase();
  const active = getActiveAcademicYearAndSemester();
  const sem = filters.semester === 'Genap' ? 'Genap' : filters.semester === 'Ganjil' ? 'Ganjil' : active.semester;

  const conds = ['g.academic_year_id = ?', 'g.semester = ?'];
  const params: any[] = [active.academicYearId, sem];

  if (filters.classId) { conds.push('g.class_id = ?'); params.push(filters.classId); }
  if (filters.subjectId) { conds.push('g.subject_id = ?'); params.push(filters.subjectId); }
  if (filters.componentType && filters.componentType !== 'ALL') { conds.push('g.component_type = ?'); params.push(filters.componentType); }
  if (filters.studentId) { conds.push('g.student_id = ?'); params.push(filters.studentId); }

  return db
    .prepare(`
      SELECT g.*,
             st.nis, st.full_name as student_name,
             c.name as class_name,
             s.name as subject_name, s.code as subject_code,
             t.full_name as teacher_name
      FROM grade_entries g
      JOIN students st ON st.id = g.student_id
      JOIN classes c ON c.id = g.class_id
      JOIN subjects s ON s.id = g.subject_id
      LEFT JOIN teachers t ON t.id = g.teacher_id
      WHERE ${conds.join(' AND ')}
      ORDER BY st.full_name ASC, g.created_at DESC
    `)
    .all(...params);
}

export function saveGradeEntriesBatch(
  payload: {
    class_id: number;
    subject_id: number;
    component_type: GradeComponentType;
    title: string;
    is_released?: boolean;
    reason?: string;
    entries: Array<{ id?: number; student_id: number; score: number; notes?: string }>;
  },
  session: UserSession
) {
  if (!VALID_COMPONENTS.has(payload.component_type)) {
    throw new Error('Komponen penilaian tidak valid.');
  }
  const title = String(payload.title || '').trim();
  if (title.length < 2) throw new Error('Nama/judul penilaian wajib diisi (mis. UH 1, Praktik Lab 1).');
  if (!Array.isArray(payload.entries) || payload.entries.length === 0) {
    throw new Error('Minimal satu nilai siswa harus diisi.');
  }

  const db = getDatabase();
  const { academicYearId, semester } = getActiveAcademicYearAndSemester();
  const teacherId = session.roleName === 'guru' ? resolveTeacherIdForUser(session.userId) : null;
  const isReleased = payload.is_released === false ? 0 : 1;

  let inserted = 0;
  let updated = 0;

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const item of payload.entries) {
      const score = Number(item.score);
      if (!Number.isFinite(score) || score < 0 || score > 100) {
        throw new Error(`Nilai siswa #${item.student_id} harus pada rentang 0 sampai 100.`);
      }
      const st = db
        .prepare('SELECT id FROM students WHERE id = ? AND class_id = ?')
        .get(Number(item.student_id), Number(payload.class_id));
      if (!st) throw new Error(`Siswa ID #${item.student_id} bukan anggota kelas yang dipilih.`);

      const existing = item.id
        ? (db.prepare('SELECT * FROM grade_entries WHERE id = ?').get(Number(item.id)) as any)
        : (db
            .prepare(`
              SELECT * FROM grade_entries
              WHERE academic_year_id = ? AND semester = ? AND class_id = ? AND subject_id = ?
                AND student_id = ? AND component_type = ? AND title = ?
            `)
            .get(academicYearId, semester, Number(payload.class_id), Number(payload.subject_id), Number(item.student_id), payload.component_type, title) as any);

      if (existing) {
        if (Number(existing.is_finalized) === 1) {
          throw new Error(
            `Nilai "${existing.title}" untuk siswa #${item.student_id} sudah DIFINALISASI dan terkunci. Lakukan buka kunci (unlock) resmi oleh Administrator terlebih dahulu.`
          );
        }
        db.prepare(`
          UPDATE grade_entries
          SET score = ?, notes = ?, is_released = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(score, item.notes?.trim() || null, isReleased, session.userId, existing.id);

        if (Number(existing.score) !== score || (existing.notes || '') !== (item.notes?.trim() || '')) {
          db.prepare(`
            INSERT INTO grade_entry_history (grade_entry_id, old_score, new_score, old_notes, new_notes, reason, changed_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `).run(existing.id, existing.score, score, existing.notes || null, item.notes?.trim() || null, payload.reason || 'Pembaruan nilai', session.userId);
        }
        updated++;
      } else {
        const res = db
          .prepare(`
            INSERT INTO grade_entries (
              academic_year_id, semester, class_id, subject_id, teacher_id, student_id,
              component_type, title, score, notes, source_type, is_released, created_by, updated_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MANUAL', ?, ?, ?)
          `)
          .run(
            academicYearId,
            semester,
            Number(payload.class_id),
            Number(payload.subject_id),
            teacherId,
            Number(item.student_id),
            payload.component_type,
            title,
            score,
            item.notes?.trim() || null,
            isReleased,
            session.userId,
            session.userId
          );
        db.prepare(`
          INSERT INTO grade_entry_history (grade_entry_id, old_score, new_score, old_notes, new_notes, reason, changed_by)
          VALUES (?, NULL, ?, NULL, ?, 'Input nilai awal', ?)
        `).run(Number(res.lastInsertRowid), score, item.notes?.trim() || null, session.userId);
        inserted++;
      }
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAuditEvent(
    session.userId,
    'SAVE_GRADES_BATCH',
    'Penilaian',
    `Menyimpan nilai ${payload.component_type} "${title}" kelas #${payload.class_id} mapel #${payload.subject_id} (baru=${inserted}, ubah=${updated})`
  );

  return {
    inserted,
    updated,
    rows: listGradeEntries({
      classId: Number(payload.class_id),
      subjectId: Number(payload.subject_id),
      componentType: payload.component_type
    })
  };
}

export function getGradeEntryHistory(gradeEntryId: number) {
  const db = getDatabase();
  return db
    .prepare(`
      SELECT h.*, u.full_name as changed_by_name, u.username as changed_by_username
      FROM grade_entry_history h
      LEFT JOIN users u ON u.id = h.changed_by
      WHERE h.grade_entry_id = ?
      ORDER BY h.changed_at DESC, h.id DESC
    `)
    .all(gradeEntryId);
}

export function finalizeGrades(params: { classId: number; subjectId: number; finalize: boolean; reason?: string }, session: UserSession) {
  if (!params.finalize && session.roleName !== 'admin') {
    throw new Error('FORBIDDEN:Hanya Administrator yang berwenang membuka kunci finalisasi nilai.');
  }
  const db = getDatabase();
  const { academicYearId, semester } = getActiveAcademicYearAndSemester();

  const res = db
    .prepare(`
      UPDATE grade_entries
      SET is_finalized = ?, finalized_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE NULL END,
          finalized_by = CASE WHEN ? = 1 THEN ? ELSE NULL END,
          updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE academic_year_id = ? AND semester = ? AND class_id = ? AND subject_id = ?
    `)
    .run(
      params.finalize ? 1 : 0,
      params.finalize ? 1 : 0,
      params.finalize ? 1 : 0,
      session.userId,
      session.userId,
      academicYearId,
      semester,
      params.classId,
      params.subjectId
    );

  logAuditEvent(
    session.userId,
    params.finalize ? 'FINALIZE_GRADES' : 'UNLOCK_FINALIZED_GRADES',
    'Penilaian',
    `${params.finalize ? 'Memfinalisasi' : 'Membuka kunci'} ${res.changes} entri nilai kelas #${params.classId} mapel #${params.subjectId}${params.reason ? ` (${params.reason})` : ''}`
  );

  return { success: true, affectedCount: Number(res.changes), is_finalized: params.finalize };
}

export function generateGradeImportTemplate(classId: number): Buffer {
  const db = getDatabase();
  const students = db
    .prepare('SELECT nis, full_name FROM students WHERE class_id = ? AND is_active = 1 ORDER BY full_name ASC')
    .all(classId) as Array<{ nis: string; full_name: string }>;

  const rows = students.map((s) =>
    sanitizeSpreadsheetRow({
      NIS: s.nis,
      'Nama Siswa': s.full_name,
      Nilai: '',
      Catatan: ''
    })
  );
  return writeWorkbookToXlsxBuffer([
    {
      name: 'Template_Input_Nilai',
      rows: rows.length ? rows : [{ NIS: '2026001', 'Nama Siswa': 'Contoh Siswa', Nilai: 85, Catatan: 'Baik' }]
    }
  ]);
}

export function previewGradeExcelImport(params: {
  classId: number;
  base64Data: string;
  filename?: string;
  mimeType?: string;
}) {
  const db = getDatabase();
  const students = db
    .prepare('SELECT id, nis, full_name FROM students WHERE class_id = ? AND is_active = 1')
    .all(params.classId) as Array<{ id: number; nis: string; full_name: string }>;
  const byNis = new Map(students.map((s) => [s.nis.trim().toLowerCase(), s]));

  const buf = decodeBase64SpreadsheetUpload(params.base64Data);
  const wb = readSpreadsheetWorkbook(buf, {
    filename: params.filename,
    mimeType: params.mimeType,
    allowCsv: false
  });
  const sheet = getPreferredWorksheet(wb, 'Template_Input_Nilai');
  const parsed = sheet.rows;

  const previewRows = parsed.map((row, i) => {
    const nis = String(row.NIS ?? row.nis ?? '').trim();
    const scoreRaw = row.Nilai ?? row.nilai ?? row.Score ?? '';
    const notes = String(row.Catatan ?? row.catatan ?? '').trim();
    const student = byNis.get(nis.toLowerCase());
    const scoreNum = scoreRaw === '' ? NaN : Number(scoreRaw);
    const errors: string[] = [];
    if (!nis) errors.push('NIS kosong');
    else if (!student) errors.push(`NIS "${nis}" tidak ditemukan di kelas terpilih`);
    if (Number.isNaN(scoreNum) || scoreNum < 0 || scoreNum > 100) errors.push('Nilai harus angka 0–100');

    return {
      rowNum: i + 2,
      nis,
      student_id: student?.id ?? null,
      student_name: student?.full_name || String(row['Nama Siswa'] || '-'),
      score: Number.isNaN(scoreNum) ? null : scoreNum,
      notes,
      isValid: errors.length === 0,
      errors
    };
  });

  return {
    totalRows: previewRows.length,
    validCount: previewRows.filter((r) => r.isValid).length,
    invalidCount: previewRows.filter((r) => !r.isValid).length,
    rows: previewRows
  };
}

export function exportGradeEntriesExcel(filters: { classId?: number; subjectId?: number; componentType?: string }): Buffer {
  const rows = listGradeEntries(filters) as any[];
  const sheetRows = rows.map((r, idx) =>
    sanitizeSpreadsheetRow({
      No: idx + 1,
      NIS: r.nis,
      'Nama Siswa': r.student_name,
      Kelas: r.class_name,
      'Mata Pelajaran': r.subject_name,
      Komponen: r.component_type,
      'Judul Penilaian': r.title,
      Nilai: r.score,
      Sumber: r.source_type,
      Status: Number(r.is_finalized) === 1 ? 'FINAL' : 'DRAFT',
      Catatan: r.notes || ''
    })
  );
  return writeWorkbookToXlsxBuffer([
    {
      name: 'Daftar_Nilai',
      rows: sheetRows.length ? sheetRows : [{ Info: 'Belum ada data nilai' }]
    }
  ]);
}

// ============================================================================
// 4. INTEGRASI NILAI CBT -> MODUL PENILAIAN (PREVIEW, DUPLICATE GUARD, AUDIT)
// ============================================================================

export function listEligibleCbtSchedulesForImport(session: UserSession) {
  const db = getDatabase();
  let teacherCond = '';
  const params: any[] = [];
  if (session.roleName === 'guru') {
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid) return [];
    teacherCond = 'AND (qb.teacher_id = ? OR s.teacher_id = ?)';
    params.push(tid, tid);
  }

  return db
    .prepare(`
      SELECT es.id, es.code, es.title, es.show_results, es.target_class_ids,
             qb.subject_id, s.name as subject_name, s.code as subject_code,
             ay.name as academic_year_name,
             (SELECT COUNT(*) FROM exam_results er JOIN exam_sessions sess ON sess.id = er.exam_session_id WHERE sess.exam_schedule_id = es.id) as result_count
      FROM exam_schedules es
      JOIN question_banks qb ON qb.id = es.question_bank_id
      JOIN subjects s ON s.id = qb.subject_id
      JOIN academic_years ay ON ay.id = es.academic_year_id
      WHERE 1=1 ${teacherCond}
      ORDER BY es.start_time DESC, es.id DESC
    `)
    .all(...params);
}

export function previewCbtGradeImport(params: {
  examScheduleId: number;
  classId: number;
  componentType?: GradeComponentType;
}) {
  const db = getDatabase();
  const component = params.componentType && VALID_COMPONENTS.has(params.componentType) ? params.componentType : 'UJIAN_CBT';

  const schedule = db
    .prepare(`
      SELECT es.id, es.code, es.title, es.show_results, qb.subject_id, s.name as subject_name
      FROM exam_schedules es
      JOIN question_banks qb ON qb.id = es.question_bank_id
      JOIN subjects s ON s.id = qb.subject_id
      WHERE es.id = ?
    `)
    .get(params.examScheduleId) as any;
  if (!schedule) throw new Error('Jadwal ujian CBT tidak ditemukan.');

  const existingImport = db
    .prepare('SELECT * FROM cbt_grade_imports WHERE exam_schedule_id = ? AND class_id = ? AND component_type = ?')
    .get(params.examScheduleId, params.classId, component) as any;

  const rows = db
    .prepare(`
      SELECT st.id as student_id, st.nis, st.full_name, c.name as class_name,
             er.total_score, er.is_passed, er.graded_at
      FROM exam_results er
      JOIN exam_sessions sess ON sess.id = er.exam_session_id
      JOIN students st ON st.id = sess.student_id
      JOIN classes c ON c.id = st.class_id
      WHERE sess.exam_schedule_id = ? AND st.class_id = ?
      ORDER BY st.full_name ASC
    `)
    .all(params.examScheduleId, params.classId) as any[];

  return {
    schedule,
    classId: params.classId,
    componentType: component,
    alreadyImported: Boolean(existingImport),
    existingImport: existingImport || null,
    resultsReleasedToStudents: Number(schedule.show_results) === 1,
    totalStudentsWithCbtScore: rows.length,
    rows
  };
}

export function commitCbtGradeImport(
  params: {
    examScheduleId: number;
    classId: number;
    subjectId?: number;
    componentType?: GradeComponentType;
    title?: string;
  },
  session: UserSession
) {
  const preview = previewCbtGradeImport({
    examScheduleId: params.examScheduleId,
    classId: params.classId,
    componentType: params.componentType
  });

  if (preview.alreadyImported) {
    throw new Error(
      `Nilai CBT dari jadwal "${preview.schedule.title}" untuk kelas ini pada komponen ${preview.componentType} sudah pernah diimpor (duplikasi dicegah).`
    );
  }
  if (preview.rows.length === 0) {
    throw new Error('Belum ada hasil ujian CBT siswa pada kelas dan jadwal terpilih untuk diimpor.');
  }

  const db = getDatabase();
  const { academicYearId, semester } = getActiveAcademicYearAndSemester();
  const subjectId = params.subjectId || Number(preview.schedule.subject_id);
  const teacherId = session.roleName === 'guru' ? resolveTeacherIdForUser(session.userId) : null;
  const entryTitle = (params.title || `CBT: ${preview.schedule.title}`).trim();
  // Respect show_results: if CBT schedule has NOT released results to students, keep imported grade hidden from student view!
  const isReleased = preview.resultsReleasedToStudents ? 1 : 0;

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const row of preview.rows) {
      const clampedScore = Math.max(0, Math.min(100, Number(row.total_score ?? 0)));
      const res = db
        .prepare(`
          INSERT INTO grade_entries (
            academic_year_id, semester, class_id, subject_id, teacher_id, student_id,
            component_type, title, score, notes, source_type, source_ref_id, is_released, created_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CBT_IMPORT', ?, ?, ?, ?)
        `)
        .run(
          academicYearId,
          semester,
          params.classId,
          subjectId,
          teacherId,
          Number(row.student_id),
          preview.componentType,
          entryTitle,
          clampedScore,
          `Impor resmi dari CBT (${preview.schedule.code})`,
          params.examScheduleId,
          isReleased,
          session.userId,
          session.userId
        );

      db.prepare(`
        INSERT INTO grade_entry_history (grade_entry_id, old_score, new_score, reason, changed_by)
        VALUES (?, NULL, ?, ?, ?)
      `).run(Number(res.lastInsertRowid), clampedScore, `Impor CBT jadwal #${params.examScheduleId}`, session.userId);
    }

    db.prepare(`
      INSERT INTO cbt_grade_imports (
        exam_schedule_id, academic_year_id, semester, class_id, subject_id, component_type, imported_count, imported_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.examScheduleId,
      academicYearId,
      semester,
      params.classId,
      subjectId,
      preview.componentType,
      preview.rows.length,
      session.userId
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAuditEvent(
    session.userId,
    'IMPORT_CBT_GRADES',
    'Penilaian',
    `Mengimpor ${preview.rows.length} nilai CBT dari "${preview.schedule.title}" ke komponen ${preview.componentType} kelas #${params.classId} (released=${isReleased})`
  );

  return {
    success: true,
    importedCount: preview.rows.length,
    isReleasedToStudents: Boolean(isReleased),
    title: entryTitle
  };
}

// ============================================================================
// 5. DATA RAPOR (COMPILED CONSISTENT REPORT CARD DATA)
// ============================================================================

export function computeWeightedFinalScore(
  componentAverages: Partial<Record<GradeComponentType, number>>,
  policy: AssessmentPolicyData
): number | null {
  const map: Array<[GradeComponentType, number]> = [
    ['TUGAS', policy.weight_tugas],
    ['HARIAN', policy.weight_harian],
    ['UJIAN_CBT', policy.weight_ujian],
    ['PRAKTIK', policy.weight_praktik],
    ['PROYEK', policy.weight_proyek]
  ];

  let weightedSum = 0;
  let totalWeightUsed = 0;
  let hasAnyScore = false;

  for (const [comp, weight] of map) {
    if (weight <= 0) continue;
    const score = componentAverages[comp];
    if (score !== undefined && score !== null && Number.isFinite(score)) {
      hasAnyScore = true;
      weightedSum += score * weight;
      totalWeightUsed += weight;
    } else if (policy.empty_score_policy === 'ZERO') {
      totalWeightUsed += weight;
    }
  }

  if (!hasAnyScore || totalWeightUsed <= 0) return null;
  const raw = weightedSum / totalWeightUsed;
  return applyRounding(raw, policy.rounding_mode);
}

export function getReportCardDataset(params: { classId: number; semester?: string; academicYearId?: number }) {
  const db = getDatabase();
  const active = getActiveAcademicYearAndSemester();
  const ayId = params.academicYearId || active.academicYearId;
  const sem = params.semester === 'Genap' ? 'Genap' : params.semester === 'Ganjil' ? 'Ganjil' : active.semester;

  const school = db.prepare('SELECT * FROM school_settings WHERE id = 1').get() as any;
  const cls = db
    .prepare(`
      SELECT c.*, d.name as department_name, t.full_name as homeroom_teacher_name
      FROM classes c
      LEFT JOIN departments d ON d.id = c.department_id
      LEFT JOIN teachers t ON t.id = c.homeroom_teacher_id
      WHERE c.id = ?
    `)
    .get(params.classId) as any;
  if (!cls) throw new Error('Kelas tidak ditemukan.');

  const students = db
    .prepare('SELECT id, nis, nisn, full_name, gender FROM students WHERE class_id = ? AND is_active = 1 ORDER BY full_name ASC')
    .all(params.classId) as any[];

  const subjects = db
    .prepare('SELECT id, code, name, group_type FROM subjects WHERE is_active = 1 ORDER BY name ASC')
    .all() as any[];

  const policyBundle = getAssessmentPolicies({ academicYearId: ayId, semester: sem });
  const policyBySubject = new Map<number, AssessmentPolicyData>();
  for (const p of policyBundle.policies) {
    if (p.subject_id) policyBySubject.set(p.subject_id, p);
  }

  const indicators = db
    .prepare('SELECT * FROM assessment_indicators WHERE academic_year_id = ? ORDER BY min_score DESC')
    .all(ayId) as any[];

  const grades = db
    .prepare(`
      SELECT student_id, subject_id, component_type, score, is_finalized
      FROM grade_entries
      WHERE academic_year_id = ? AND semester = ? AND class_id = ?
    `)
    .all(ayId, sem, params.classId) as any[];

  const attRows = db
    .prepare(`
      SELECT student_id, status, COUNT(*) as cnt
      FROM student_attendance
      WHERE academic_year_id = ? AND semester = ? AND class_id = ?
      GROUP BY student_id, status
    `)
    .all(ayId, sem, params.classId) as Array<{ student_id: number; status: string; cnt: number }>;

  const ekskulRows = db
    .prepare(`
      SELECT se.student_id, e.name as ekskul_name, se.predicate, se.notes
      FROM student_extracurriculars se
      JOIN extracurriculars e ON e.id = se.extracurricular_id
      WHERE se.academic_year_id = ?
    `)
    .all(ayId) as any[];

  const savedRecords = db
    .prepare('SELECT * FROM report_card_records WHERE academic_year_id = ? AND semester = ? AND class_id = ?')
    .all(ayId, sem, params.classId) as any[];
  const recordByStudent = new Map(savedRecords.map((r) => [Number(r.student_id), r]));

  const studentReports = students.map((st) => {
    const stGrades = grades.filter((g) => Number(g.student_id) === Number(st.id));
    const subjectIdsWithGrades = new Set(stGrades.map((g) => Number(g.subject_id)));
    const relevantSubjects = subjects.filter((s) => subjectIdsWithGrades.has(Number(s.id)));

    const subjectRows = relevantSubjects.map((sub) => {
      const policy = policyBySubject.get(Number(sub.id)) || policyBundle.defaultPolicy;
      const subGrades = stGrades.filter((g) => Number(g.subject_id) === Number(sub.id));

      const grouped: Record<string, number[]> = {};
      for (const g of subGrades) {
        if (!grouped[g.component_type]) grouped[g.component_type] = [];
        grouped[g.component_type].push(Number(g.score));
      }
      const compAvgs: Partial<Record<GradeComponentType, number>> = {};
      for (const [k, arr] of Object.entries(grouped)) {
        compAvgs[k as GradeComponentType] = arr.reduce((a, b) => a + b, 0) / arr.length;
      }

      const finalScore = computeWeightedFinalScore(compAvgs, policy);
      const matchedIndicator =
        finalScore !== null
          ? indicators.find(
              (ind) =>
                Number(ind.subject_id) === Number(sub.id) &&
                finalScore >= Number(ind.min_score) &&
                finalScore <= Number(ind.max_score)
            )
          : null;

      const predicate =
        matchedIndicator?.predicate ||
        (finalScore === null ? '-' : finalScore >= 90 ? 'A' : finalScore >= 80 ? 'B' : finalScore >= policy.kkm ? 'C' : 'D');
      const description =
        matchedIndicator?.achievement_desc ||
        (finalScore === null
          ? 'Belum ada nilai'
          : finalScore >= policy.kkm
            ? `Telah mencapai ketuntasan ${policy.grading_term} (${policy.kkm}) pada mata pelajaran ${sub.name}.`
            : `Perlu pendampingan untuk mencapai ${policy.grading_term} (${policy.kkm}) pada mata pelajaran ${sub.name}.`);

      return {
        subject_id: sub.id,
        subject_code: sub.code,
        subject_name: sub.name,
        grading_term: policy.grading_term,
        kkm: policy.kkm,
        component_averages: compAvgs,
        final_score: finalScore,
        predicate,
        is_passed: finalScore !== null ? finalScore >= policy.kkm : null,
        achievement_desc: description,
        all_finalized: subGrades.length > 0 && subGrades.every((g) => Number(g.is_finalized) === 1)
      };
    });

    const attSummary = { HADIR: 0, TERLAMBAT: 0, IZIN: 0, SAKIT: 0, ALPA: 0 };
    for (const a of attRows.filter((x) => Number(x.student_id) === Number(st.id))) {
      if (attSummary[a.status as keyof typeof attSummary] !== undefined) {
        attSummary[a.status as keyof typeof attSummary] = Number(a.cnt);
      }
    }

    const rec = recordByStudent.get(Number(st.id));
    const scoredSubjects = subjectRows.filter((s) => s.final_score !== null);
    const overallAvg =
      scoredSubjects.length > 0
        ? Math.round((scoredSubjects.reduce((acc, s) => acc + Number(s.final_score), 0) / scoredSubjects.length) * 100) / 100
        : null;

    return {
      student: st,
      subjects: subjectRows,
      overall_average: overallAvg,
      attendance: attSummary,
      extracurriculars: ekskulRows.filter((e) => Number(e.student_id) === Number(st.id)),
      homeroom_teacher_name: rec?.homeroom_teacher_name || cls.homeroom_teacher_name || '-',
      homeroom_notes: rec?.homeroom_notes || '',
      status: rec?.status || 'DRAFT',
      published_to_student: Number(rec?.published_to_student) === 1
    };
  });

  return {
    school,
    academicYear: { id: ayId, name: active.academicYearName, semester: sem },
    classInfo: cls,
    defaultPolicy: policyBundle.defaultPolicy,
    students: studentReports
  };
}

export function upsertReportCardRecord(
  payload: {
    class_id: number;
    student_id: number;
    homeroom_teacher_name?: string;
    homeroom_notes?: string;
    status?: 'DRAFT' | 'FINALIZED';
    published_to_student?: boolean;
  },
  session: UserSession
) {
  const db = getDatabase();
  const { academicYearId, semester } = getActiveAcademicYearAndSemester();
  db.prepare(`
    INSERT INTO report_card_records (
      academic_year_id, semester, class_id, student_id,
      homeroom_teacher_name, homeroom_notes, status, published_to_student, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(academic_year_id, semester, student_id) DO UPDATE SET
      homeroom_teacher_name = excluded.homeroom_teacher_name,
      homeroom_notes = excluded.homeroom_notes,
      status = excluded.status,
      published_to_student = excluded.published_to_student,
      updated_by = excluded.updated_by,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    academicYearId,
    semester,
    Number(payload.class_id),
    Number(payload.student_id),
    payload.homeroom_teacher_name?.trim() || null,
    payload.homeroom_notes?.trim() || null,
    payload.status === 'FINALIZED' ? 'FINALIZED' : 'DRAFT',
    payload.published_to_student ? 1 : 0,
    session.userId
  );

  logAuditEvent(
    session.userId,
    'UPSERT_REPORT_CARD_RECORD',
    'Rapor',
    `Memperbarui data rapor siswa #${payload.student_id} (${payload.status || 'DRAFT'})`
  );
  return { success: true };
}

// ============================================================================
// 6. STUDENT RELEASED GRADES (STRICTLY RESPECTS RELEASE / VISIBILITY RULES)
// ============================================================================

export function getStudentReleasedGrades(session: UserSession) {
  const student = resolveStudentForUser(session.userId);
  if (!student) throw new Error('Profil siswa tidak ditemukan.');

  const db = getDatabase();
  const { academicYearId, semester } = getActiveAcademicYearAndSemester();
  const policyBundle = getAssessmentPolicies({ academicYearId, semester });

  // Only released grade_entries!
  const gradeEntries = db
    .prepare(`
      SELECT g.id, g.subject_id, s.name as subject_name, s.code as subject_code,
             g.component_type, g.title, g.score, g.notes, g.source_type, g.created_at
      FROM grade_entries g
      JOIN subjects s ON s.id = g.subject_id
      WHERE g.student_id = ? AND g.academic_year_id = ? AND g.semester = ? AND g.is_released = 1
      ORDER BY s.name ASC, g.created_at DESC
    `)
    .all(student.id, academicYearId, semester) as any[];

  // Only graded assignment submissions where show_grade_to_student = 1!
  const assignmentGrades = db
    .prepare(`
      SELECT sub.id, a.id as assignment_id, a.title, a.subject_id, s.name as subject_name,
             a.max_score, sub.score, sub.feedback, sub.graded_at, sub.is_late
      FROM assignment_submissions sub
      JOIN learning_assignments a ON a.id = sub.assignment_id
      JOIN subjects s ON s.id = a.subject_id
      WHERE sub.student_id = ? AND sub.status = 'GRADED' AND a.show_grade_to_student = 1
      ORDER BY sub.graded_at DESC
    `)
    .all(student.id) as any[];

  // Per-subject summary
  const bySubj = new Map<number, { subject_id: number; subject_name: string; scores: number[]; kkm: number }>();
  for (const g of gradeEntries) {
    const sid = Number(g.subject_id);
    const pol = policyBundle.policies.find((p) => p.subject_id === sid) || policyBundle.defaultPolicy;
    if (!bySubj.has(sid)) {
      bySubj.set(sid, { subject_id: sid, subject_name: g.subject_name, scores: [], kkm: pol.kkm });
    }
    bySubj.get(sid)!.scores.push(Number(g.score));
  }
  const subjectSummary = Array.from(bySubj.values()).map((item) => {
    const avg = Math.round((item.scores.reduce((a, b) => a + b, 0) / item.scores.length) * 100) / 100;
    return {
      subject_id: item.subject_id,
      subject_name: item.subject_name,
      count: item.scores.length,
      average: avg,
      kkm: item.kkm,
      is_passed: avg >= item.kkm
    };
  });

  return {
    semester,
    gradeEntries,
    assignmentGrades,
    subjectSummary
  };
}
