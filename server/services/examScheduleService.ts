import crypto from 'node:crypto';
import { getDatabase } from '../db/connection.js';
import { logAuditEvent } from './auditService.js';

export function getAllExamPackages() {
  const db = getDatabase();
  return db
    .prepare(`
      SELECT ep.*,
             (SELECT COUNT(*) FROM exam_schedules es WHERE es.exam_package_id = ep.id) as schedule_count
      FROM exam_packages ep
      ORDER BY ep.created_at DESC, ep.id DESC
    `)
    .all();
}

export function createExamPackage(data: {
  code: string;
  title: string;
  description?: string;
  is_active?: boolean;
}) {
  const db = getDatabase();
  const code = (data.code || '').trim();
  const title = (data.title || '').trim();
  if (!code || !title) {
    throw new Error('Kode dan Nama Paket Ujian wajib diisi.');
  }
  const dup = db.prepare('SELECT id FROM exam_packages WHERE code = ?').get(code);
  if (dup) {
    throw new Error(`Kode paket ujian "${code}" sudah terdaftar.`);
  }
  const res = db
    .prepare('INSERT INTO exam_packages (code, title, description, is_active) VALUES (?, ?, ?, ?)')
    .run(code, title, data.description?.trim() || null, data.is_active !== false ? 1 : 0);

  return db.prepare('SELECT * FROM exam_packages WHERE id = ?').get(Number(res.lastInsertRowid));
}

export function updateExamPackage(
  id: number,
  data: { code?: string; title?: string; description?: string; is_active?: boolean }
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM exam_packages WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Paket ujian tidak ditemukan.');

  const nextCode = data.code !== undefined ? data.code.trim() : existing.code;
  const nextTitle = data.title !== undefined ? data.title.trim() : existing.title;
  if (!nextCode || !nextTitle) throw new Error('Kode dan Nama Paket Ujian wajib diisi.');

  const dup = db.prepare('SELECT id FROM exam_packages WHERE code = ? AND id != ?').get(nextCode, id);
  if (dup) throw new Error(`Kode paket ujian "${nextCode}" sudah digunakan.`);

  db.prepare(`
    UPDATE exam_packages
    SET code = ?, title = ?, description = ?, is_active = ?
    WHERE id = ?
  `).run(
    nextCode,
    nextTitle,
    data.description !== undefined ? data.description.trim() || null : existing.description,
    data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
    id
  );

  return db.prepare('SELECT * FROM exam_packages WHERE id = ?').get(id);
}

export function deleteExamPackage(id: number) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM exam_packages WHERE id = ?').get(id);
  if (!existing) throw new Error('Paket ujian tidak ditemukan.');

  const activeSchedRef = db
    .prepare('SELECT COUNT(*) as count FROM exam_schedules WHERE exam_package_id = ?')
    .get(id) as { count: number };
  if (activeSchedRef && activeSchedRef.count > 0) {
    throw new Error(`Paket ujian tidak dapat dihapus karena masih tertaut pada ${activeSchedRef.count} jadwal ujian.`);
  }

  db.prepare('DELETE FROM exam_packages WHERE id = ?').run(id);
  return { success: true };
}

export function canTeacherAccessSchedule(scheduleId: number, teacherId?: number | null): boolean {
  if (!teacherId) return false;
  const db = getDatabase();
  const row = db
    .prepare(`
      SELECT es.id, es.created_by_teacher_id, qb.teacher_id as bank_teacher_id, s.teacher_id as subject_teacher_id
      FROM exam_schedules es
      JOIN question_banks qb ON qb.id = es.question_bank_id
      JOIN subjects s ON s.id = qb.subject_id
      WHERE es.id = ?
    `)
    .get(scheduleId) as
    | {
        id: number;
        created_by_teacher_id: number | null;
        bank_teacher_id: number | null;
        subject_teacher_id: number | null;
      }
    | undefined;

  if (!row) return false;
  if (row.created_by_teacher_id && Number(row.created_by_teacher_id) === Number(teacherId)) return true;
  if (row.bank_teacher_id && Number(row.bank_teacher_id) === Number(teacherId)) return true;
  if (!row.bank_teacher_id && row.subject_teacher_id && Number(row.subject_teacher_id) === Number(teacherId)) return true;
  return false;
}

export function getAllExamSchedules(filter?: {
  approvalStatus?: string;
  teacherId?: number;
  forStudent?: boolean;
}) {
  const db = getDatabase();
  let query = `
    SELECT es.*, qb.title as question_bank_title, qb.code as question_bank_code,
           s.name as subject_name, s.id as subject_id, ay.name as academic_year_name,
           t.full_name as teacher_creator_name,
           ep.title as exam_package_title, ep.code as exam_package_code,
           (SELECT COUNT(*) FROM exam_sessions ses WHERE ses.exam_schedule_id = es.id) as total_participants,
           (SELECT COUNT(*) FROM exam_sessions ses WHERE ses.exam_schedule_id = es.id AND ses.status = 'IN_PROGRESS') as active_participants,
           (SELECT COUNT(*) FROM exam_sessions ses WHERE ses.exam_schedule_id = es.id AND ses.status = 'SUBMITTED') as completed_participants
    FROM exam_schedules es
    JOIN question_banks qb ON qb.id = es.question_bank_id
    JOIN subjects s ON s.id = qb.subject_id
    JOIN academic_years ay ON ay.id = es.academic_year_id
    LEFT JOIN teachers t ON t.id = es.created_by_teacher_id
    LEFT JOIN exam_packages ep ON ep.id = es.exam_package_id
    WHERE 1=1
  `;
  const params: unknown[] = [];

  if (filter?.forStudent) {
    query += ` AND es.approval_status = 'approved' AND es.is_active = 1`;
  } else if (filter?.approvalStatus) {
    query += ` AND es.approval_status = ?`;
    params.push(filter.approvalStatus);
  }

  if (filter?.teacherId) {
    query += ` AND (es.created_by_teacher_id = ? OR qb.teacher_id = ? OR (qb.teacher_id IS NULL AND s.teacher_id = ?))`;
    params.push(filter.teacherId, filter.teacherId, filter.teacherId);
  }

  query += ` ORDER BY es.created_at DESC`;

  return db.prepare(query).all(...(params as any[]));
}

export function getStudentAvailableExams(studentId: number) {
  const db = getDatabase();
  const student = db
    .prepare(`
      SELECT s.id, s.class_id, s.is_active, u.is_active as user_active
      FROM students s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ?
    `)
    .get(studentId) as { id: number; class_id: number; is_active: number; user_active: number } | undefined;

  if (!student || student.is_active !== 1 || student.user_active !== 1) return [];

  const sessionStmt = db.prepare('SELECT id, status FROM exam_sessions WHERE exam_schedule_id = ? AND student_id = ?');

  const allApproved = getAllExamSchedules({ forStudent: true }) as any[];
  return allApproved
    .filter((es) => {
      try {
        const targetClasses = typeof es.target_class_ids === 'string' ? JSON.parse(es.target_class_ids) : es.target_class_ids;
        if (Array.isArray(targetClasses)) {
          return targetClasses.length === 0 || targetClasses.map(Number).includes(Number(student.class_id));
        }
        return true;
      } catch {
        return true;
      }
    })
    .map((es) => {
      const ses = sessionStmt.get(es.id, studentId) as { id: number; status: string } | undefined;
      return {
        ...es,
        schedule_id: es.id,
        my_session_id: ses?.id ?? null,
        my_session_status: ses?.status ?? 'NOT_STARTED'
      };
    });
}

export function getExamScheduleById(id: number) {
  const db = getDatabase();
  return db
    .prepare(`
      SELECT es.*, qb.title as question_bank_title, qb.code as question_bank_code,
             qb.option_count, qb.kkm, s.name as subject_name, s.id as subject_id,
             ay.name as academic_year_name, t.full_name as teacher_creator_name,
             ep.title as exam_package_title, ep.code as exam_package_code
      FROM exam_schedules es
      JOIN question_banks qb ON qb.id = es.question_bank_id
      JOIN subjects s ON s.id = qb.subject_id
      JOIN academic_years ay ON ay.id = es.academic_year_id
      LEFT JOIN teachers t ON t.id = es.created_by_teacher_id
      LEFT JOIN exam_packages ep ON ep.id = es.exam_package_id
      WHERE es.id = ?
    `)
    .get(id);
}

export function generateExamToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Avoid ambiguous O/0, I/1
  let token = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) {
    token += chars[bytes[i] % chars.length];
  }
  return token;
}

export function refreshToken(scheduleId: number): string {
  const db = getDatabase();
  const newToken = generateExamToken();
  db.prepare('UPDATE exam_schedules SET current_token = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(newToken, scheduleId);
  return newToken;
}

function validateScheduleWindowAndDuration(startTime: string, endTime: string, durationMinutes: number) {
  const duration = Number(durationMinutes);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('Durasi ujian harus lebih besar dari 0 menit.');
  }
  const startMs = new Date(startTime).getTime();
  const endMs = new Date(endTime).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs >= endMs) {
    throw new Error('Waktu selesai ujian harus lebih akhir daripada waktu mulai ujian.');
  }
}

export function createExamSchedule(data: {
  code: string;
  title: string;
  exam_package_id?: number | null;
  question_bank_id: number;
  academic_year_id?: number;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  target_class_ids: number[];
  shuffle_questions?: boolean;
  shuffle_options?: boolean;
  show_results?: boolean;
  require_token?: boolean;
  allow_proctor_reset?: boolean;
  created_by_teacher_id?: number | null;
  approval_status?: 'draft' | 'pending_approval' | 'approved' | 'rejected';
}) {
  const db = getDatabase();
  if (!data.code?.trim() || !data.title?.trim()) {
    throw new Error('Kode dan Judul jadwal ujian wajib diisi.');
  }
  validateScheduleWindowAndDuration(data.start_time, data.end_time, data.duration_minutes);

  const bankExists = db.prepare('SELECT id FROM question_banks WHERE id = ?').get(data.question_bank_id);
  if (!bankExists) {
    throw new Error('Bank soal yang dipilih tidak ditemukan.');
  }

  const toFlag = (v: unknown, def: number): number => {
    if (v === undefined || v === null) return def;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number') return v === 0 ? 0 : 1;
    if (typeof v === 'string') return v === '0' || v.toLowerCase() === 'false' ? 0 : 1;
    return v ? 1 : 0;
  };

  const token = generateExamToken();
  const approvalStatus = data.approval_status || (data.created_by_teacher_id ? 'draft' : 'approved');

  const res = db
    .prepare(`
      INSERT INTO exam_schedules (
        code, title, exam_package_id, question_bank_id, academic_year_id,
        start_time, end_time, duration_minutes, target_class_ids,
        shuffle_questions, shuffle_options, show_results, require_token,
        current_token, allow_proctor_reset, is_active,
        created_by_teacher_id, approval_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `)
    .run(
      data.code.trim(),
      data.title.trim(),
      data.exam_package_id || null,
      data.question_bank_id,
      data.academic_year_id || 1,
      data.start_time,
      data.end_time,
      data.duration_minutes,
      JSON.stringify(data.target_class_ids),
      toFlag(data.shuffle_questions, 1),
      toFlag(data.shuffle_options, 1),
      toFlag(data.show_results, 0),
      toFlag(data.require_token, 1),
      token,
      toFlag(data.allow_proctor_reset, 1),
      data.created_by_teacher_id || null,
      approvalStatus
    );

  return { id: Number(res.lastInsertRowid), token, current_token: token, approval_status: approvalStatus, ...data };
}

// Teacher specific scheduling
export function getTeacherSubjects(teacherId: number) {
  const db = getDatabase();
  return db
    .prepare(`
      SELECT s.*, d.name as department_name,
             (SELECT COUNT(*) FROM question_banks qb WHERE qb.subject_id = s.id) as bank_count
      FROM subjects s
      LEFT JOIN departments d ON d.id = s.department_id
      WHERE s.teacher_id = ? OR s.teacher_id IS NULL
      ORDER BY s.name ASC
    `)
    .all(teacherId);
}

export function createTeacherSchedule(teacherId: number, data: {
  code: string;
  title: string;
  exam_package_id?: number | null;
  question_bank_id: number;
  academic_year_id?: number;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  target_class_ids: number[];
  shuffle_questions?: boolean;
  shuffle_options?: boolean;
  show_results?: boolean;
  require_token?: boolean;
  submitForApproval?: boolean;
}) {
  const db = getDatabase();

  // Validate that question bank matches subject taught by teacher
  const bank = db
    .prepare(`
      SELECT qb.id, qb.subject_id, qb.teacher_id as bank_teacher_id, s.teacher_id, s.name as subject_name
      FROM question_banks qb
      JOIN subjects s ON s.id = qb.subject_id
      WHERE qb.id = ?
    `)
    .get(data.question_bank_id) as any;

  if (!bank) throw new Error('Bank soal tidak ditemukan');

  // Verify authorization: teacher must be assigned to bank or subject (or general unassigned)
  const effectiveOwnerId = bank.bank_teacher_id ?? bank.teacher_id;
  if (effectiveOwnerId && Number(effectiveOwnerId) !== Number(teacherId)) {
    throw new Error(`Akses Ditolak: Anda tidak memiliki kewenangan mengampu mata pelajaran "${bank.subject_name}".`);
  }

  const initialStatus = data.submitForApproval ? 'pending_approval' : 'draft';

  return createExamSchedule({
    ...data,
    created_by_teacher_id: teacherId,
    approval_status: initialStatus
  });
}

export function updateExamSchedule(
  scheduleId: number,
  data: {
    code?: string;
    title?: string;
    exam_package_id?: number | null;
    question_bank_id?: number;
    academic_year_id?: number;
    start_time?: string;
    end_time?: string;
    duration_minutes?: number;
    target_class_ids?: number[];
    shuffle_questions?: boolean;
    shuffle_options?: boolean;
    show_results?: boolean;
    require_token?: boolean;
    allow_proctor_reset?: boolean;
    is_active?: boolean;
    approval_status?: 'draft' | 'pending_approval' | 'approved' | 'rejected';
    submitForApproval?: boolean;
  },
  userRole?: string,
  userId?: number
) {
  const db = getDatabase();
  const schedule = db.prepare('SELECT * FROM exam_schedules WHERE id = ?').get(scheduleId) as any;
  if (!schedule) throw new Error('Jadwal ujian tidak ditemukan');

  const nextStart = data.start_time ?? schedule.start_time;
  const nextEnd = data.end_time ?? schedule.end_time;
  const nextDuration = data.duration_minutes ?? schedule.duration_minutes;
  validateScheduleWindowAndDuration(nextStart, nextEnd, nextDuration);

  // Role: Guru specific validation
  if (userRole === 'guru') {
    let teacherId = null;
    if (userId) {
      const teacher = db.prepare('SELECT id FROM teachers WHERE user_id = ?').get(userId) as any;
      teacherId = teacher?.id;
    }
    if (!teacherId || schedule.created_by_teacher_id !== teacherId) {
      throw new Error('Akses Ditolak: Anda tidak diizinkan mengubah jadwal milik guru lain.');
    }
    if (schedule.approval_status !== 'draft' && schedule.approval_status !== 'rejected') {
      throw new Error(`Jadwal dengan status "${schedule.approval_status}" tidak dapat diedit secara langsung. Hanya jadwal Draft atau Ditolak yang dapat diedit.`);
    }
    if (data.question_bank_id && data.question_bank_id !== schedule.question_bank_id) {
      const bank = db.prepare(`
        SELECT qb.id, qb.subject_id, qb.teacher_id as bank_teacher_id, s.teacher_id, s.name as subject_name
        FROM question_banks qb
        JOIN subjects s ON s.id = qb.subject_id
        WHERE qb.id = ?
      `).get(data.question_bank_id) as any;
      if (!bank) throw new Error('Bank soal tidak ditemukan');
      const effectiveOwnerId = bank.bank_teacher_id ?? bank.teacher_id;
      if (effectiveOwnerId && Number(effectiveOwnerId) !== Number(teacherId)) {
        throw new Error(`Akses Ditolak: Anda tidak memiliki kewenangan mengampu mata pelajaran "${bank.subject_name}".`);
      }
    }
  }

  // Check if any sessions exist
  const sessionCount = (db.prepare('SELECT COUNT(*) as count FROM exam_sessions WHERE exam_schedule_id = ?').get(scheduleId) as any)?.count || 0;
  if (sessionCount > 0 && data.question_bank_id !== undefined && data.question_bank_id !== schedule.question_bank_id) {
    throw new Error(`Bank soal tidak dapat diganti karena jadwal ini telah memiliki riwayat sesi ujian peserta didik (${sessionCount} sesi).`);
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (data.code !== undefined) { updates.push('code = ?'); params.push(data.code.trim()); }
  if (data.title !== undefined) { updates.push('title = ?'); params.push(data.title.trim()); }
  if (data.exam_package_id !== undefined) { updates.push('exam_package_id = ?'); params.push(data.exam_package_id || null); }
  if (data.question_bank_id !== undefined && sessionCount === 0) {
    updates.push('question_bank_id = ?');
    params.push(data.question_bank_id);
  }
  if (data.academic_year_id !== undefined) { updates.push('academic_year_id = ?'); params.push(data.academic_year_id); }
  if (data.start_time !== undefined) { updates.push('start_time = ?'); params.push(data.start_time); }
  if (data.end_time !== undefined) { updates.push('end_time = ?'); params.push(data.end_time); }
  if (data.duration_minutes !== undefined) { updates.push('duration_minutes = ?'); params.push(data.duration_minutes); }
  if (data.target_class_ids !== undefined) { updates.push('target_class_ids = ?'); params.push(JSON.stringify(data.target_class_ids)); }
  if (data.shuffle_questions !== undefined) { updates.push('shuffle_questions = ?'); params.push(data.shuffle_questions ? 1 : 0); }
  if (data.shuffle_options !== undefined) { updates.push('shuffle_options = ?'); params.push(data.shuffle_options ? 1 : 0); }
  if (data.show_results !== undefined) { updates.push('show_results = ?'); params.push(data.show_results ? 1 : 0); }
  if (data.require_token !== undefined) { updates.push('require_token = ?'); params.push(data.require_token ? 1 : 0); }
  if (data.allow_proctor_reset !== undefined) { updates.push('allow_proctor_reset = ?'); params.push(data.allow_proctor_reset ? 1 : 0); }
  if (data.is_active !== undefined) { updates.push('is_active = ?'); params.push(data.is_active ? 1 : 0); }

  if (userRole === 'guru' && data.submitForApproval) {
    updates.push("approval_status = 'pending_approval', rejection_reason = NULL");
  } else if ((userRole === 'admin' || userRole === 'operator') && data.approval_status) {
    updates.push('approval_status = ?');
    params.push(data.approval_status);
  }

  if (updates.length > 0) {
    updates.push('updated_at = CURRENT_TIMESTAMP');
    params.push(scheduleId);
    db.prepare(`UPDATE exam_schedules SET ${updates.join(', ')} WHERE id = ?`).run(...(params as any[]));
  }

  logAuditEvent(userId || null, 'UPDATE_SCHEDULE', 'Jadwal', `Memperbarui jadwal ID ${scheduleId} (${data.title || schedule.title})`);

  return getExamScheduleById(scheduleId);
}

export function updateTeacherSchedule(
  teacherId: number,
  scheduleId: number,
  data: {
    code?: string;
    title?: string;
    exam_package_id?: number | null;
    question_bank_id?: number;
    start_time?: string;
    end_time?: string;
    duration_minutes?: number;
    target_class_ids?: number[];
    shuffle_questions?: boolean;
    shuffle_options?: boolean;
    show_results?: boolean;
    require_token?: boolean;
    submitForApproval?: boolean;
  }
) {
  const db = getDatabase();
  const teacher = db.prepare('SELECT user_id FROM teachers WHERE id = ?').get(teacherId) as any;
  const userId = teacher?.user_id;
  return updateExamSchedule(scheduleId, data, 'guru', userId);
}

export function deleteExamSchedule(scheduleId: number, userRole?: string, userId?: number) {
  const db = getDatabase();
  const schedule = db.prepare('SELECT * FROM exam_schedules WHERE id = ?').get(scheduleId) as any;
  if (!schedule) throw new Error('Jadwal ujian tidak ditemukan');

  // Role Guru authorization
  if (userRole === 'guru') {
    let teacherId = null;
    if (userId) {
      const teacher = db.prepare('SELECT id FROM teachers WHERE user_id = ?').get(userId) as any;
      teacherId = teacher?.id;
    }
    if (!teacherId || schedule.created_by_teacher_id !== teacherId) {
      throw new Error('Akses Ditolak: Anda tidak memiliki izin menghapus jadwal ujian milik guru lain.');
    }
    if (schedule.approval_status !== 'draft' && schedule.approval_status !== 'rejected') {
      throw new Error(`Akses Ditolak: Jadwal dengan status "${schedule.approval_status}" tidak dapat dihapus oleh Guru.`);
    }
  }

  // Session history and integrity check
  const stats = db.prepare(`
    SELECT
      COUNT(*) as total_sessions,
      SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END) as active_sessions,
      SUM(CASE WHEN status = 'SUBMITTED' THEN 1 ELSE 0 END) as submitted_sessions
    FROM exam_sessions
    WHERE exam_schedule_id = ?
  `).get(scheduleId) as any;

  const totalSessions = stats?.total_sessions || 0;
  const activeSessions = stats?.active_sessions || 0;

  if (activeSessions > 0) {
    throw new Error(`Tidak dapat menghapus jadwal: Terdapat ${activeSessions} peserta didik yang sedang aktif mengerjakan ujian (Sesi Sedang Berlangsung).`);
  }

  if (totalSessions > 0) {
    throw new Error(`Jadwal ini telah memiliki riwayat pelaksanaan ujian (${totalSessions} sesi peserta didik). Untuk menjaga integritas nilai, jawaban, dan rekapan audit, jadwal tidak dapat dihapus permanen. Silakan nonaktifkan status jadwal.`);
  }

  // Safe to permanently delete since no sessions have been created
  db.prepare('DELETE FROM exam_schedules WHERE id = ?').run(scheduleId);

  logAuditEvent(userId || null, 'DELETE_SCHEDULE', 'Jadwal', `Menghapus jadwal ujian ID ${scheduleId}: ${schedule.title}`);

  return { success: true, message: `Jadwal ujian "${schedule.title}" (${schedule.code}) berhasil dihapus permanen.` };
}

export function submitScheduleForApproval(teacherId: number, scheduleId: number) {
  const db = getDatabase();
  const schedule = db.prepare('SELECT * FROM exam_schedules WHERE id = ?').get(scheduleId) as any;
  if (!schedule) throw new Error('Jadwal ujian tidak ditemukan');

  if (schedule.created_by_teacher_id !== teacherId) {
    throw new Error('Akses Ditolak: Anda hanya dapat mengajukan jadwal yang Anda buat sendiri.');
  }

  db.prepare("UPDATE exam_schedules SET approval_status = 'pending_approval', rejection_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(scheduleId);
  return getExamScheduleById(scheduleId);
}

export function approveSchedule(adminOrOperatorUserId: number, scheduleId: number) {
  const db = getDatabase();
  const schedule = db.prepare('SELECT * FROM exam_schedules WHERE id = ?').get(scheduleId) as any;
  if (!schedule) throw new Error('Jadwal ujian tidak ditemukan');

  db.prepare("UPDATE exam_schedules SET approval_status = 'approved', rejection_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(scheduleId);
  return getExamScheduleById(scheduleId);
}

export function rejectSchedule(adminOrOperatorUserId: number, scheduleId: number, reason: string) {
  const db = getDatabase();
  const schedule = db.prepare('SELECT * FROM exam_schedules WHERE id = ?').get(scheduleId) as any;
  if (!schedule) throw new Error('Jadwal ujian tidak ditemukan');

  db.prepare("UPDATE exam_schedules SET approval_status = 'rejected', rejection_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(reason.trim(), scheduleId);
  return getExamScheduleById(scheduleId);
}

export function toggleScheduleActive(id: number, isActive: boolean) {
  const db = getDatabase();
  db.prepare('UPDATE exam_schedules SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(isActive ? 1 : 0, id);
  return getExamScheduleById(id);
}

export function getProctorLiveMonitor(scheduleId: number) {
  const db = getDatabase();
  const sessions = db
    .prepare(`
      SELECT ses.id as session_id, ses.status, ses.started_at, ses.deadline_at, ses.remaining_seconds, ses.last_active_at,
             ses.is_locked, ses.reset_count, ses.auto_submitted, ses.ip_address,
             s.id as student_id, s.nis, s.full_name as student_name, c.name as class_name,
             (SELECT COUNT(*) FROM student_answers sa WHERE sa.exam_session_id = ses.id AND sa.student_answer IS NOT NULL) as answered_count,
             (SELECT COUNT(*) FROM student_answers sa WHERE sa.exam_session_id = ses.id AND sa.is_doubtful = 1) as doubtful_count,
             (SELECT COUNT(*) FROM questions q JOIN exam_schedules es ON es.question_bank_id = q.question_bank_id WHERE es.id = ?) as total_questions,
             (SELECT COUNT(*) FROM exam_violations ev WHERE ev.exam_session_id = ses.id AND ev.severity IN ('WARNING', 'CRITICAL')) as warning_count,
             (SELECT COUNT(*) FROM exam_violations ev WHERE ev.exam_session_id = ses.id) as total_violations,
             (SELECT event_type FROM exam_violations ev WHERE ev.exam_session_id = ses.id ORDER BY ev.id DESC LIMIT 1) as last_violation_type,
             res.total_score, res.is_passed
      FROM exam_sessions ses
      JOIN students s ON s.id = ses.student_id
      JOIN classes c ON c.id = s.class_id
      LEFT JOIN exam_results res ON res.exam_session_id = ses.id
      WHERE ses.exam_schedule_id = ?
      ORDER BY c.name ASC, s.full_name ASC
    `)
    .all(scheduleId, scheduleId);

  return sessions;
}

export function detectScheduleClashes(params: {
  target_class_ids: number[];
  start_time: string;
  end_time: string;
  exclude_schedule_id?: number;
}): Array<{ schedule_id: number; title: string; conflicting_classes: number[]; start_time: string; end_time: string }> {
  const db = getDatabase();
  const schedules = db.prepare(`
    SELECT id, title, target_class_ids, start_time, end_time, approval_status
    FROM exam_schedules
    WHERE is_active = 1
      AND approval_status IN ('approved', 'pending_approval')
      ${params.exclude_schedule_id ? 'AND id != ' + Number(params.exclude_schedule_id) : ''}
  `).all() as Array<{ id: number; title: string; target_class_ids: string; start_time: string; end_time: string }>;

  const newStart = new Date(params.start_time).getTime();
  const newEnd = new Date(params.end_time).getTime();
  const targetClassSet = new Set(params.target_class_ids);
  const clashes: Array<{ schedule_id: number; title: string; conflicting_classes: number[]; start_time: string; end_time: string }> = [];

  for (const s of schedules) {
    const sStart = new Date(s.start_time).getTime();
    const sEnd = new Date(s.end_time).getTime();
    // Time overlap check: newStart < sEnd && newEnd > sStart
    if (newStart < sEnd && newEnd > sStart) {
      let sClasses: number[] = [];
      try {
        sClasses = typeof s.target_class_ids === 'string' ? JSON.parse(s.target_class_ids || '[]') : [];
      } catch {
        sClasses = [];
      }
      const sharedClasses = sClasses.filter(c => targetClassSet.has(c));
      if (sharedClasses.length > 0) {
        clashes.push({
          schedule_id: s.id,
          title: s.title,
          conflicting_classes: sharedClasses,
          start_time: s.start_time,
          end_time: s.end_time
        });
      }
    }
  }

  return clashes;
}
