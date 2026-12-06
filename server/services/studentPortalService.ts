import { writeWorkbookToXlsxBuffer } from './spreadsheetEngine.js';
import { getDatabase } from '../db/connection.js';
import { sanitizeSpreadsheetRow } from './securityUtils.js';

export interface StudentProfileData {
  student_id: number;
  user_id: number;
  username: string;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: string;
  class_id: number;
  class_name: string;
  class_code: string;
  department_id: number;
  department_name: string;
  department_code: string;
  account_source: string;
  must_change_password: boolean;
  participant_number: string | null;
  room_name: string | null;
  room_location: string | null;
  session_name: string | null;
  session_time: string | null;
  seat_number: number | null;
  academic_year_name: string | null;
}

export interface StudentExamHistoryItem {
  session_id: number;
  exam_schedule_id: number;
  schedule_code: string;
  schedule_title: string;
  subject_name: string;
  subject_code: string;
  academic_year_name: string;
  duration_minutes: number;
  kkm: number;
  session_status: string;
  started_at: string | null;
  finished_at: string | null;
  auto_submitted: boolean;
  show_results: boolean;
  result_status: 'DIRILIS' | 'MENUNGGU_RILIS' | 'BELUM_SELESAI';
  total_score: number | null;
  pg_score: number | null;
  pgk_score: number | null;
  matching_score: number | null;
  short_score: number | null;
  essay_score: number | null;
  is_passed: boolean | null;
  graded_at: string | null;
}

/**
 * Returns the authenticated student's own profile & active exam seat/room assignment.
 * Strictly scoped to studentId from verified server session.
 */
export function getStudentProfile(studentId: number): StudentProfileData | null {
  const db = getDatabase();
  const activeAy = db
    .prepare('SELECT id, name FROM academic_years WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
    .get() as { id: number; name: string } | undefined;
  const activeAyId = activeAy?.id ?? 0;

  const row = db
    .prepare(`
      SELECT s.id as student_id, s.user_id, u.username, s.nis, s.nisn, s.full_name, s.gender,
             c.id as class_id, c.name as class_name, c.code as class_code,
             d.id as department_id, d.name as department_name, d.code as department_code,
             COALESCE(u.account_source, 'LOCAL') as account_source,
             COALESCE(u.must_change_password, 0) as must_change_password,
             epa.participant_number, epa.seat_number,
             er.name as room_name, er.location as room_location,
             ets.name as session_name, ets.start_time as session_start, ets.end_time as session_end
      FROM students s
      JOIN users u ON u.id = s.user_id
      JOIN classes c ON c.id = s.class_id
      JOIN departments d ON d.id = s.department_id
      LEFT JOIN exam_participant_assignments epa ON epa.student_id = s.id AND epa.academic_year_id = ?
      LEFT JOIN exam_rooms er ON er.id = epa.exam_room_id
      LEFT JOIN exam_time_sessions ets ON ets.id = epa.exam_time_session_id
      WHERE s.id = ?
    `)
    .get(activeAyId, studentId) as any;

  if (!row) return null;

  return {
    student_id: Number(row.student_id),
    user_id: Number(row.user_id),
    username: row.username,
    nis: row.nis,
    nisn: row.nisn || null,
    full_name: row.full_name,
    gender: row.gender,
    class_id: Number(row.class_id),
    class_name: row.class_name,
    class_code: row.class_code,
    department_id: Number(row.department_id),
    department_name: row.department_name,
    department_code: row.department_code,
    account_source: row.account_source,
    must_change_password: Number(row.must_change_password) === 1,
    participant_number: row.participant_number || null,
    room_name: row.room_name || null,
    room_location: row.room_location || null,
    session_name: row.session_name || null,
    session_time: row.session_start && row.session_end ? `${row.session_start} - ${row.session_end}` : null,
    seat_number: row.seat_number !== null && row.seat_number !== undefined ? Number(row.seat_number) : null,
    academic_year_name: activeAy?.name || null
  };
}

/**
 * Returns the authenticated student's own exam session history and results.
 * SECURITY GUARANTEE: When schedule.show_results !== 1, all numeric score fields
 * are strictly redacted to null on the server so unreleased grades never leak to the client.
 */
export function getStudentExamHistory(studentId: number): StudentExamHistoryItem[] {
  const db = getDatabase();
  const rows = db
    .prepare(`
      SELECT ses.id as session_id, ses.exam_schedule_id, ses.status as session_status,
             ses.started_at, ses.finished_at, COALESCE(ses.auto_submitted, 0) as auto_submitted,
             es.code as schedule_code, es.title as schedule_title, es.duration_minutes,
             es.show_results,
             qb.kkm,
             subj.name as subject_name, subj.code as subject_code,
             ay.name as academic_year_name,
             res.total_score, res.pg_score, res.pgk_score, res.matching_score,
             res.short_score, res.essay_score, res.is_passed, res.graded_at
      FROM exam_sessions ses
      JOIN exam_schedules es ON es.id = ses.exam_schedule_id
      JOIN question_banks qb ON qb.id = es.question_bank_id
      JOIN subjects subj ON subj.id = qb.subject_id
      JOIN academic_years ay ON ay.id = es.academic_year_id
      LEFT JOIN exam_results res ON res.exam_session_id = ses.id
      WHERE ses.student_id = ?
      ORDER BY COALESCE(ses.finished_at, ses.started_at, ses.created_at) DESC, ses.id DESC
    `)
    .all(studentId) as any[];

  return rows.map((r) => {
    const showResults = Number(r.show_results) === 1;
    const isSubmitted = r.session_status === 'SUBMITTED';
    const hasResult = r.total_score !== null && r.total_score !== undefined;
    const canRevealScore = showResults && isSubmitted && hasResult;

    const resultStatus: StudentExamHistoryItem['result_status'] = !isSubmitted
      ? 'BELUM_SELESAI'
      : canRevealScore
      ? 'DIRILIS'
      : 'MENUNGGU_RILIS';

    return {
      session_id: Number(r.session_id),
      exam_schedule_id: Number(r.exam_schedule_id),
      schedule_code: r.schedule_code,
      schedule_title: r.schedule_title,
      subject_name: r.subject_name,
      subject_code: r.subject_code,
      academic_year_name: r.academic_year_name,
      duration_minutes: Number(r.duration_minutes),
      kkm: Number(r.kkm ?? 75),
      session_status: r.session_status,
      started_at: r.started_at || null,
      finished_at: r.finished_at || null,
      auto_submitted: Number(r.auto_submitted) === 1,
      show_results: showResults,
      result_status: resultStatus,
      total_score: canRevealScore ? Math.round(Number(r.total_score) * 100) / 100 : null,
      pg_score: canRevealScore ? Math.round(Number(r.pg_score ?? 0) * 100) / 100 : null,
      pgk_score: canRevealScore ? Math.round(Number(r.pgk_score ?? 0) * 100) / 100 : null,
      matching_score: canRevealScore ? Math.round(Number(r.matching_score ?? 0) * 100) / 100 : null,
      short_score: canRevealScore ? Math.round(Number(r.short_score ?? 0) * 100) / 100 : null,
      essay_score: canRevealScore ? Math.round(Number(r.essay_score ?? 0) * 100) / 100 : null,
      is_passed: canRevealScore ? Number(r.is_passed) === 1 : null,
      graded_at: canRevealScore ? r.graded_at || null : null
    };
  });
}

export interface TeacherProfileData {
  teacher_id: number;
  user_id: number;
  username: string;
  nip: string | null;
  nuptk: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  subject_count: number;
  bank_count: number;
  schedule_count: number;
}

export function getTeacherProfile(teacherId: number): TeacherProfileData | null {
  const db = getDatabase();
  const row = db
    .prepare(`
      SELECT t.id as teacher_id, t.user_id, u.username, t.nip, t.nuptk, t.full_name, t.email, t.phone
      FROM teachers t
      JOIN users u ON u.id = t.user_id
      WHERE t.id = ?
    `)
    .get(teacherId) as any;

  if (!row) return null;

  const subjectCount = Number(
    (
      db
        .prepare(`
          SELECT COUNT(DISTINCT s.id) as c
          FROM subjects s
          LEFT JOIN question_banks qb ON qb.subject_id = s.id
          WHERE s.teacher_id = ? OR qb.teacher_id = ?
        `)
        .get(teacherId, teacherId) as any
    )?.c ?? 0
  );
  const bankCount = Number(
    (
      db
        .prepare(`
          SELECT COUNT(*) as c FROM question_banks qb
          LEFT JOIN subjects s ON s.id = qb.subject_id
          WHERE qb.teacher_id = ? OR (qb.teacher_id IS NULL AND s.teacher_id = ?)
        `)
        .get(teacherId, teacherId) as any
    )?.c ?? 0
  );
  const scheduleCount = Number(
    (
      db
        .prepare(`
          SELECT COUNT(*) as c FROM exam_schedules es
          JOIN question_banks qb ON qb.id = es.question_bank_id
          LEFT JOIN subjects s ON s.id = qb.subject_id
          WHERE es.created_by_teacher_id = ? OR qb.teacher_id = ? OR (qb.teacher_id IS NULL AND s.teacher_id = ?)
        `)
        .get(teacherId, teacherId, teacherId) as any
    )?.c ?? 0
  );

  return {
    teacher_id: Number(row.teacher_id),
    user_id: Number(row.user_id),
    username: row.username,
    nip: row.nip || null,
    nuptk: row.nuptk || null,
    full_name: row.full_name,
    email: row.email || null,
    phone: row.phone || null,
    subject_count: subjectCount,
    bank_count: bankCount,
    schedule_count: scheduleCount
  };
}

/**
 * "Nilai Kelas Saya" — Teacher-scoped class & subject performance report.
 * Strictly filters ONLY to subjects, question banks, schedules, and target classes
 * belonging to the authenticated teacherId.
 */
export function getTeacherClassGrades(
  teacherId: number,
  filters: { classId?: number; subjectId?: number; scheduleId?: number; onlyRemedial?: boolean } = {}
) {
  const db = getDatabase();

  // 1. Resolve schedules owned by this teacher (via creator, bank owner, or subject owner)
  let schedSql = `
    SELECT es.id, es.code, es.title, es.target_class_ids, qb.kkm,
           s.id as subject_id, s.code as subject_code, s.name as subject_name
    FROM exam_schedules es
    JOIN question_banks qb ON qb.id = es.question_bank_id
    JOIN subjects s ON s.id = qb.subject_id
    WHERE (es.created_by_teacher_id = ? OR qb.teacher_id = ? OR (qb.teacher_id IS NULL AND s.teacher_id = ?))
  `;
  const schedParams: number[] = [teacherId, teacherId, teacherId];
  if (filters.subjectId) {
    schedSql += ' AND s.id = ?';
    schedParams.push(filters.subjectId);
  }
  if (filters.scheduleId) {
    schedSql += ' AND es.id = ?';
    schedParams.push(filters.scheduleId);
  }
  schedSql += ' ORDER BY s.name ASC, es.start_time DESC';

  const schedules = db.prepare(schedSql).all(...schedParams) as Array<{
    id: number;
    code: string;
    title: string;
    target_class_ids: string;
    kkm: number;
    subject_id: number;
    subject_code: string;
    subject_name: string;
  }>;

  // Collect all allowed target class IDs from teacher's schedules + banks
  const allowedClassIdSet = new Set<number>();
  for (const sch of schedules) {
    try {
      const parsed = JSON.parse(sch.target_class_ids || '[]');
      if (Array.isArray(parsed)) {
        for (const cid of parsed) {
          const n = Number(cid);
          if (Number.isInteger(n) && n > 0) allowedClassIdSet.add(n);
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }
  const bankClasses = db
    .prepare(`
      SELECT DISTINCT qb.class_id FROM question_banks qb
      LEFT JOIN subjects s ON s.id = qb.subject_id
      WHERE qb.class_id IS NOT NULL AND (qb.teacher_id = ? OR (qb.teacher_id IS NULL AND s.teacher_id = ?))
    `)
    .all(teacherId, teacherId) as Array<{ class_id: number }>;
  for (const bc of bankClasses) {
    allowedClassIdSet.add(Number(bc.class_id));
  }

  const allowedClassIds = Array.from(allowedClassIdSet);
  const teacherSubjects = db
    .prepare(`
      SELECT DISTINCT s.id, s.code, s.name
      FROM subjects s
      LEFT JOIN question_banks qb ON qb.subject_id = s.id
      WHERE s.teacher_id = ? OR qb.teacher_id = ?
      ORDER BY s.name ASC
    `)
    .all(teacherId, teacherId) as Array<{ id: number; code: string; name: string }>;

  const classes = allowedClassIds.length
    ? (db
        .prepare(`SELECT id, code, name, level FROM classes WHERE id IN (${allowedClassIds.map(() => '?').join(',')}) ORDER BY name ASC`)
        .all(...allowedClassIds) as Array<{ id: number; code: string; name: string; level: string }>)
    : [];

  if (allowedClassIds.length === 0) {
    return {
      teacher_subjects: teacherSubjects,
      classes,
      schedules,
      summary: {
        totalStudents: 0,
        gradedStudents: 0,
        passedStudents: 0,
        remedialStudents: 0,
        passRatePercent: 0,
        averageScore: null as number | null
      },
      rows: []
    };
  }

  const targetClassFilterIds =
    filters.classId && allowedClassIdSet.has(filters.classId) ? [filters.classId] : allowedClassIds;

  const students = db
    .prepare(`
      SELECT st.id as student_id, st.nis, st.full_name, c.id as class_id, c.name as class_name
      FROM students st
      JOIN classes c ON c.id = st.class_id
      WHERE st.is_active = 1 AND st.class_id IN (${targetClassFilterIds.map(() => '?').join(',')})
      ORDER BY c.name ASC, st.full_name ASC
    `)
    .all(...targetClassFilterIds) as Array<{
      student_id: number;
      nis: string;
      full_name: string;
      class_id: number;
      class_name: string;
    }>;

  const scoreByStudentSchedule = new Map<string, { score: number; isPassed: boolean; kkm: number }>();
  if (schedules.length > 0 && students.length > 0) {
    const ph = schedules.map(() => '?').join(',');
    const resRows = db
      .prepare(`
        SELECT er.student_id, er.exam_schedule_id, er.total_score, er.is_passed, qb.kkm
        FROM exam_results er
        JOIN exam_schedules es ON es.id = er.exam_schedule_id
        JOIN question_banks qb ON qb.id = es.question_bank_id
        WHERE er.exam_schedule_id IN (${ph})
      `)
      .all(...schedules.map((s) => s.id)) as Array<{
        student_id: number;
        exam_schedule_id: number;
        total_score: number;
        is_passed: number;
        kkm: number;
      }>;

    for (const r of resRows) {
      const score = Math.round(Number(r.total_score) * 100) / 100;
      const kkm = Number(r.kkm ?? 75);
      scoreByStudentSchedule.set(`${r.student_id}:${r.exam_schedule_id}`, {
        score,
        kkm,
        isPassed: score >= kkm
      });
    }
  }

  let gradedStudents = 0;
  let passedStudents = 0;
  let remedialStudents = 0;
  const allAverages: number[] = [];

  let rows = students.map((st) => {
    const scores: Record<number, number | null> = {};
    const vals: number[] = [];
    let failedAny = false;
    let kkmSum = 0;

    for (const sch of schedules) {
      const hit = scoreByStudentSchedule.get(`${st.student_id}:${sch.id}`);
      if (hit) {
        scores[sch.id] = hit.score;
        vals.push(hit.score);
        kkmSum += hit.kkm;
        if (!hit.isPassed) failedAny = true;
      } else {
        scores[sch.id] = null;
      }
    }

    const avg = vals.length > 0 ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null;
    const avgKkm = vals.length > 0 ? Math.round((kkmSum / vals.length) * 100) / 100 : 75;
    const status: 'TUNTAS' | 'REMEDIAL' | 'BELUM_UJIAN' =
      avg === null ? 'BELUM_UJIAN' : avg >= avgKkm && !failedAny ? 'TUNTAS' : 'REMEDIAL';

    if (avg !== null) {
      gradedStudents++;
      allAverages.push(avg);
      if (status === 'TUNTAS') passedStudents++;
      else remedialStudents++;
    }

    return {
      student_id: st.student_id,
      nis: st.nis,
      full_name: st.full_name,
      class_id: st.class_id,
      class_name: st.class_name,
      scores,
      completed_exams: vals.length,
      average_score: avg,
      kkm: avgKkm,
      status
    };
  });

  if (filters.onlyRemedial) {
    rows = rows.filter((r) => r.status === 'REMEDIAL');
  }

  const passRatePercent = gradedStudents > 0 ? Math.round((passedStudents / gradedStudents) * 1000) / 10 : 0;
  const averageScore =
    allAverages.length > 0
      ? Math.round((allAverages.reduce((a, b) => a + b, 0) / allAverages.length) * 100) / 100
      : null;

  return {
    teacher_subjects: teacherSubjects,
    classes,
    schedules,
    summary: {
      totalStudents: students.length,
      gradedStudents,
      passedStudents,
      remedialStudents,
      passRatePercent,
      averageScore
    },
    rows
  };
}

export function exportTeacherClassGradesToBuffer(
  teacherId: number,
  filters: { classId?: number; subjectId?: number; scheduleId?: number; onlyRemedial?: boolean } = {}
): Buffer {
  const data = getTeacherClassGrades(teacherId, filters);
  const exportRows = data.rows.map((r, idx) => {
    const obj: Record<string, unknown> = {
      No: idx + 1,
      NIS: r.nis,
      'Nama Peserta Didik': r.full_name,
      Kelas: r.class_name
    };
    for (const sch of data.schedules) {
      const col = `${sch.subject_code} - ${sch.title}`;
      obj[col] = r.scores[sch.id] !== null && r.scores[sch.id] !== undefined ? r.scores[sch.id] : '-';
    }
    obj['Rata-Rata'] = r.average_score !== null ? r.average_score : '-';
    obj['KKM'] = r.kkm;
    obj['Status'] = r.status === 'TUNTAS' ? 'TUNTAS' : r.status === 'REMEDIAL' ? 'PERLU REMEDIAL' : 'BELUM UJIAN';
    return sanitizeSpreadsheetRow(obj);
  });

  return writeWorkbookToXlsxBuffer([
    {
      name: 'Nilai_Kelas_Saya',
      rows:
        exportRows.length > 0
          ? exportRows
          : [{ Info: 'Belum ada data nilai siswa untuk filter kelas/mata pelajaran yang dipilih.' }]
    }
  ]);
}
