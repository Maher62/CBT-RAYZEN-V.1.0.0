import { getDatabase } from '../db/connection.js';
import { logAuditEvent } from './auditService.js';

// ============================================================================
// 1. TAHUN PELAJARAN (ACADEMIC YEARS) — ENHANCED CRUD & ACTIVATION
// ============================================================================

export interface AcademicYearRow {
  id: number;
  code: string;
  name: string;
  semester: string;
  is_active: number;
  dapodik_semester_id?: string | null;
  created_at?: string;
  schedule_count?: number;
  bank_count?: number;
}

export function getAllAcademicYearsDetailed(): AcademicYearRow[] {
  const db = getDatabase();
  return db.prepare(`
    SELECT ay.*,
      (SELECT COUNT(*) FROM exam_schedules es WHERE es.academic_year_id = ay.id) as schedule_count,
      (SELECT COUNT(*) FROM question_banks qb WHERE qb.academic_year_id = ay.id) as bank_count
    FROM academic_years ay
    ORDER BY ay.is_active DESC, ay.id DESC
  `).all() as unknown as AcademicYearRow[];
}

export function getActiveAcademicYearId(): number {
  const db = getDatabase();
  const row = db
    .prepare('SELECT id FROM academic_years WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
    .get() as { id: number } | undefined;
  if (row) return Number(row.id);

  const fallback = db
    .prepare('SELECT id FROM academic_years ORDER BY id DESC LIMIT 1')
    .get() as { id: number } | undefined;
  if (fallback) return Number(fallback.id);

  throw new Error('Belum ada data Tahun Pelajaran di basis data.');
}

export function createAcademicYear(
  data: { code: string; name: string; semester: string; is_active?: boolean },
  actorUserId?: number
) {
  const db = getDatabase();
  const code = String(data.code || '').trim().toUpperCase();
  const name = String(data.name || '').trim();
  const semester = String(data.semester || '').trim();

  if (!code || code.length < 2 || code.length > 32) {
    throw new Error('Kode Tahun Pelajaran wajib diisi (2-32 karakter).');
  }
  if (!name || name.length < 4 || name.length > 64) {
    throw new Error('Nama Tahun Pelajaran wajib diisi (contoh: 2026/2027).');
  }
  if (!['Ganjil', 'Genap'].includes(semester)) {
    throw new Error('Semester harus bernilai "Ganjil" atau "Genap".');
  }

  const dup = db.prepare('SELECT id FROM academic_years WHERE LOWER(code) = LOWER(?)').get(code);
  if (dup) {
    throw new Error(`Kode Tahun Pelajaran "${code}" sudah terdaftar.`);
  }

  const shouldActivate = Boolean(data.is_active);
  db.exec('BEGIN TRANSACTION;');
  try {
    if (shouldActivate) {
      db.prepare('UPDATE academic_years SET is_active = 0').run();
    }
    const res = db
      .prepare('INSERT INTO academic_years (code, name, semester, is_active) VALUES (?, ?, ?, ?)')
      .run(code, name, semester, shouldActivate ? 1 : 0);
    const id = Number(res.lastInsertRowid);

    if (shouldActivate) {
      db.prepare('UPDATE school_settings SET academic_year = ?, semester = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1').run(
        name,
        semester
      );
    }
    db.exec('COMMIT;');

    logAuditEvent(
      actorUserId ?? null,
      'CREATE_ACADEMIC_YEAR',
      'AcademicYear',
      `Menambahkan Tahun Pelajaran ${name} (${semester}) [${code}]${shouldActivate ? ' sebagai tahun aktif' : ''}.`
    );
    return db.prepare('SELECT * FROM academic_years WHERE id = ?').get(id);
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function updateAcademicYear(
  id: number,
  data: { code?: string; name?: string; semester?: string },
  actorUserId?: number
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM academic_years WHERE id = ?').get(id) as AcademicYearRow | undefined;
  if (!existing) throw new Error('Tahun Pelajaran tidak ditemukan.');

  const code = data.code !== undefined ? String(data.code).trim().toUpperCase() : existing.code;
  const name = data.name !== undefined ? String(data.name).trim() : existing.name;
  const semester = data.semester !== undefined ? String(data.semester).trim() : existing.semester;

  if (!code || code.length < 2 || code.length > 32) {
    throw new Error('Kode Tahun Pelajaran wajib diisi (2-32 karakter).');
  }
  if (!name || name.length < 4 || name.length > 64) {
    throw new Error('Nama Tahun Pelajaran tidak valid.');
  }
  if (!['Ganjil', 'Genap'].includes(semester)) {
    throw new Error('Semester harus bernilai "Ganjil" atau "Genap".');
  }

  const dup = db.prepare('SELECT id FROM academic_years WHERE LOWER(code) = LOWER(?) AND id != ?').get(code, id);
  if (dup) throw new Error(`Kode Tahun Pelajaran "${code}" sudah digunakan.`);

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('UPDATE academic_years SET code = ?, name = ?, semester = ? WHERE id = ?').run(code, name, semester, id);
    if (existing.is_active === 1) {
      db.prepare('UPDATE school_settings SET academic_year = ?, semester = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1').run(
        name,
        semester
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAuditEvent(
    actorUserId ?? null,
    'UPDATE_ACADEMIC_YEAR',
    'AcademicYear',
    `Memperbarui Tahun Pelajaran #${id}: ${name} (${semester}) [${code}].`
  );
  return db.prepare('SELECT * FROM academic_years WHERE id = ?').get(id);
}

export function activateAcademicYear(id: number, actorUserId?: number) {
  const db = getDatabase();
  const target = db.prepare('SELECT * FROM academic_years WHERE id = ?').get(id) as AcademicYearRow | undefined;
  if (!target) throw new Error('Tahun Pelajaran tidak ditemukan.');

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('UPDATE academic_years SET is_active = 0').run();
    db.prepare('UPDATE academic_years SET is_active = 1 WHERE id = ?').run(id);
    db.prepare('UPDATE school_settings SET academic_year = ?, semester = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1').run(
      target.name,
      target.semester
    );
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAuditEvent(
    actorUserId ?? null,
    'ACTIVATE_ACADEMIC_YEAR',
    'AcademicYear',
    `Mengaktifkan Tahun Pelajaran ${target.name} Semester ${target.semester} [${target.code}].`
  );
  return db.prepare('SELECT * FROM academic_years WHERE id = ?').get(id);
}

export function deleteAcademicYear(id: number, actorUserId?: number) {
  const db = getDatabase();
  const target = db.prepare('SELECT * FROM academic_years WHERE id = ?').get(id) as AcademicYearRow | undefined;
  if (!target) throw new Error('Tahun Pelajaran tidak ditemukan.');
  if (target.is_active === 1) {
    throw new Error('Tahun Pelajaran yang sedang aktif tidak dapat dihapus. Aktifkan tahun pelajaran lain terlebih dahulu.');
  }

  const schedCount = (db.prepare('SELECT COUNT(*) as c FROM exam_schedules WHERE academic_year_id = ?').get(id) as { c: number }).c;
  const bankCount = (db.prepare('SELECT COUNT(*) as c FROM question_banks WHERE academic_year_id = ?').get(id) as { c: number }).c;
  const assignCount = (db.prepare('SELECT COUNT(*) as c FROM exam_participant_assignments WHERE academic_year_id = ?').get(id) as { c: number }).c;
  const ekskulCount = (db.prepare('SELECT COUNT(*) as c FROM student_extracurriculars WHERE academic_year_id = ?').get(id) as { c: number }).c;

  if (schedCount > 0 || bankCount > 0 || assignCount > 0 || ekskulCount > 0) {
    throw new Error(
      `Tahun Pelajaran tidak dapat dihapus karena masih memiliki data terkait (${schedCount} jadwal, ${bankCount} bank soal, ${assignCount} penempatan peserta, ${ekskulCount} keanggotaan ekstrakurikuler).`
    );
  }

  db.prepare('DELETE FROM academic_years WHERE id = ?').run(id);
  logAuditEvent(
    actorUserId ?? null,
    'DELETE_ACADEMIC_YEAR',
    'AcademicYear',
    `Menghapus Tahun Pelajaran ${target.name} (${target.semester}) [${target.code}].`
  );
  return { success: true };
}

// ============================================================================
// 2. EKSTRAKURIKULER & KEANGGOTAAN SISWA
// ============================================================================

export function getAllExtracurriculars(academicYearId?: number) {
  const db = getDatabase();
  const ayId = academicYearId || (() => {
    try {
      return getActiveAcademicYearId();
    } catch {
      return 0;
    }
  })();

  return db.prepare(`
    SELECT e.*,
           t.full_name as coach_name,
           t.nip as coach_nip,
           (SELECT COUNT(*) FROM student_extracurriculars se WHERE se.extracurricular_id = e.id AND se.academic_year_id = ?) as member_count
    FROM extracurriculars e
    LEFT JOIN teachers t ON t.id = e.coach_teacher_id
    ORDER BY e.is_active DESC, e.name ASC
  `).all(ayId);
}

export function createExtracurricular(
  data: {
    code: string;
    name: string;
    coach_teacher_id?: number | null;
    schedule_info?: string;
    description?: string;
    is_active?: boolean;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const code = String(data.code || '').trim().toUpperCase();
  const name = String(data.name || '').trim();
  if (!code || code.length < 2 || code.length > 24) {
    throw new Error('Kode Ekstrakurikuler wajib diisi (2-24 karakter).');
  }
  if (!name || name.length < 2 || name.length > 100) {
    throw new Error('Nama Ekstrakurikuler wajib diisi.');
  }

  const dup = db.prepare('SELECT id FROM extracurriculars WHERE LOWER(code) = LOWER(?)').get(code);
  if (dup) throw new Error(`Kode Ekstrakurikuler "${code}" sudah terdaftar.`);

  let coachId: number | null = null;
  if (data.coach_teacher_id) {
    const teacher = db.prepare('SELECT id FROM teachers WHERE id = ?').get(Number(data.coach_teacher_id));
    if (!teacher) throw new Error('Guru Pembina tidak ditemukan.');
    coachId = Number(data.coach_teacher_id);
  }

  const res = db
    .prepare(`
      INSERT INTO extracurriculars (code, name, coach_teacher_id, schedule_info, description, is_active)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      code,
      name,
      coachId,
      data.schedule_info ? String(data.schedule_info).trim().slice(0, 120) : null,
      data.description ? String(data.description).trim().slice(0, 500) : null,
      data.is_active === false ? 0 : 1
    );

  const id = Number(res.lastInsertRowid);
  logAuditEvent(
    actorUserId ?? null,
    'CREATE_EXTRACURRICULAR',
    'Extracurricular',
    `Menambahkan ekstrakurikuler "${name}" (${code}).`
  );
  return db.prepare('SELECT * FROM extracurriculars WHERE id = ?').get(id);
}

export function updateExtracurricular(
  id: number,
  data: {
    code?: string;
    name?: string;
    coach_teacher_id?: number | null;
    schedule_info?: string | null;
    description?: string | null;
    is_active?: boolean;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM extracurriculars WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Data ekstrakurikuler tidak ditemukan.');

  const code = data.code !== undefined ? String(data.code).trim().toUpperCase() : existing.code;
  const name = data.name !== undefined ? String(data.name).trim() : existing.name;
  if (!code || code.length < 2) throw new Error('Kode Ekstrakurikuler tidak valid.');
  if (!name || name.length < 2) throw new Error('Nama Ekstrakurikuler tidak valid.');

  const dup = db.prepare('SELECT id FROM extracurriculars WHERE LOWER(code) = LOWER(?) AND id != ?').get(code, id);
  if (dup) throw new Error(`Kode Ekstrakurikuler "${code}" sudah digunakan.`);

  let coachId: number | null = existing.coach_teacher_id ?? null;
  if (data.coach_teacher_id !== undefined) {
    if (data.coach_teacher_id === null || String(data.coach_teacher_id) === '') {
      coachId = null;
    } else {
      const teacher = db.prepare('SELECT id FROM teachers WHERE id = ?').get(Number(data.coach_teacher_id));
      if (!teacher) throw new Error('Guru Pembina tidak ditemukan.');
      coachId = Number(data.coach_teacher_id);
    }
  }

  db.prepare(`
    UPDATE extracurriculars
    SET code = ?, name = ?, coach_teacher_id = ?, schedule_info = ?, description = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    code,
    name,
    coachId,
    data.schedule_info !== undefined ? (data.schedule_info ? String(data.schedule_info).trim().slice(0, 120) : null) : existing.schedule_info,
    data.description !== undefined ? (data.description ? String(data.description).trim().slice(0, 500) : null) : existing.description,
    data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
    id
  );

  logAuditEvent(
    actorUserId ?? null,
    'UPDATE_EXTRACURRICULAR',
    'Extracurricular',
    `Memperbarui ekstrakurikuler #${id}: "${name}" (${code}).`
  );
  return db.prepare('SELECT * FROM extracurriculars WHERE id = ?').get(id);
}

export function deleteExtracurricular(id: number, actorUserId?: number) {
  const db = getDatabase();
  const existing = db.prepare('SELECT id, code, name FROM extracurriculars WHERE id = ?').get(id) as
    | { id: number; code: string; name: string }
    | undefined;
  if (!existing) throw new Error('Data ekstrakurikuler tidak ditemukan.');

  db.prepare('DELETE FROM extracurriculars WHERE id = ?').run(id);
  logAuditEvent(
    actorUserId ?? null,
    'DELETE_EXTRACURRICULAR',
    'Extracurricular',
    `Menghapus ekstrakurikuler "${existing.name}" (${existing.code}).`
  );
  return { success: true };
}

export function getExtracurricularMembers(extracurricularId: number, academicYearId?: number) {
  const db = getDatabase();
  const ayId = academicYearId || getActiveAcademicYearId();
  return db.prepare(`
    SELECT se.id, se.extracurricular_id, se.student_id, se.academic_year_id, se.predicate, se.notes, se.updated_at,
           s.nis, s.nisn, s.full_name, c.name as class_name, d.code as department_code
    FROM student_extracurriculars se
    JOIN students s ON s.id = se.student_id
    JOIN classes c ON c.id = s.class_id
    JOIN departments d ON d.id = s.department_id
    WHERE se.extracurricular_id = ? AND se.academic_year_id = ?
    ORDER BY c.name ASC, s.full_name ASC
  `).all(extracurricularId, ayId);
}

export function upsertExtracurricularMember(
  data: {
    extracurricular_id: number;
    student_id: number;
    academic_year_id?: number;
    predicate?: string;
    notes?: string;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const ekskul = db.prepare('SELECT id, name FROM extracurriculars WHERE id = ?').get(data.extracurricular_id) as
    | { id: number; name: string }
    | undefined;
  if (!ekskul) throw new Error('Ekstrakurikuler tidak ditemukan.');

  const student = db.prepare('SELECT id, full_name FROM students WHERE id = ?').get(data.student_id) as
    | { id: number; full_name: string }
    | undefined;
  if (!student) throw new Error('Peserta didik tidak ditemukan.');

  const ayId = data.academic_year_id || getActiveAcademicYearId();
  const predicate = String(data.predicate || 'B').trim().toUpperCase();
  if (!['A', 'B', 'C', 'D'].includes(predicate)) {
    throw new Error('Predikat ekstrakurikuler harus A, B, C, atau D.');
  }

  const notes = data.notes ? String(data.notes).trim().slice(0, 300) : null;

  db.prepare(`
    INSERT INTO student_extracurriculars (extracurricular_id, student_id, academic_year_id, predicate, notes)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(extracurricular_id, student_id, academic_year_id)
    DO UPDATE SET predicate = excluded.predicate, notes = excluded.notes, updated_at = CURRENT_TIMESTAMP
  `).run(data.extracurricular_id, data.student_id, ayId, predicate, notes);

  logAuditEvent(
    actorUserId ?? null,
    'UPSERT_EXTRACURRICULAR_MEMBER',
    'Extracurricular',
    `Menyimpan keanggotaan ekstrakurikuler "${ekskul.name}" untuk siswa ${student.full_name} (Predikat: ${predicate}).`
  );

  return db.prepare(`
    SELECT se.*, s.nis, s.full_name, c.name as class_name
    FROM student_extracurriculars se
    JOIN students s ON s.id = se.student_id
    JOIN classes c ON c.id = s.class_id
    WHERE se.extracurricular_id = ? AND se.student_id = ? AND se.academic_year_id = ?
  `).get(data.extracurricular_id, data.student_id, ayId);
}

export function removeExtracurricularMember(membershipId: number, actorUserId?: number) {
  const db = getDatabase();
  const row = db
    .prepare(`
      SELECT se.id, e.name as ekskul_name, s.full_name as student_name
      FROM student_extracurriculars se
      JOIN extracurriculars e ON e.id = se.extracurricular_id
      JOIN students s ON s.id = se.student_id
      WHERE se.id = ?
    `)
    .get(membershipId) as { id: number; ekskul_name: string; student_name: string } | undefined;
  if (!row) throw new Error('Data keanggotaan ekstrakurikuler tidak ditemukan.');

  db.prepare('DELETE FROM student_extracurriculars WHERE id = ?').run(membershipId);
  logAuditEvent(
    actorUserId ?? null,
    'REMOVE_EXTRACURRICULAR_MEMBER',
    'Extracurricular',
    `Menghapus ${row.student_name} dari ekstrakurikuler "${row.ekskul_name}".`
  );
  return { success: true };
}

// ============================================================================
// 3. SETTING RAPOR (REPORT CARD CONFIGURATION & DATA SOURCE READINESS)
// ============================================================================

export interface ReportCardSettingsInput {
  academic_year_id?: number;
  report_title: string;
  curriculum_label: string;
  kkm_default: number;
  weight_daily: number;
  weight_midterm: number;
  weight_final: number;
  grade_a_min: number;
  grade_b_min: number;
  grade_c_min: number;
  show_rank: boolean;
  show_extracurricular: boolean;
  show_attendance: boolean;
  principal_name?: string | null;
  principal_nip?: string | null;
  city_name: string;
  issue_date?: string | null;
  notes?: string | null;
}

export function getReportCardSettings(academicYearId?: number) {
  const db = getDatabase();
  const ayId = academicYearId || getActiveAcademicYearId();

  const ay = db.prepare('SELECT id, code, name, semester, is_active FROM academic_years WHERE id = ?').get(ayId) as
    | { id: number; code: string; name: string; semester: string; is_active: number }
    | undefined;
  if (!ay) throw new Error('Tahun Pelajaran tidak ditemukan.');

  const school = db.prepare('SELECT school_name, headmaster, address, academic_year, semester FROM school_settings WHERE id = 1').get() as any;

  let settings = db.prepare('SELECT * FROM report_card_settings WHERE academic_year_id = ?').get(ayId) as any;
  const isConfigured = Boolean(settings);

  if (!settings) {
    settings = {
      id: null,
      academic_year_id: ayId,
      report_title: 'Laporan Hasil Belajar Peserta Didik (Rapor)',
      curriculum_label: 'Kurikulum Merdeka SMK',
      kkm_default: 75,
      weight_daily: 40,
      weight_midterm: 25,
      weight_final: 35,
      grade_a_min: 90,
      grade_b_min: 80,
      grade_c_min: 70,
      show_rank: 0,
      show_extracurricular: 1,
      show_attendance: 1,
      principal_name: school?.headmaster || '',
      principal_nip: '',
      city_name: '',
      issue_date: '',
      notes: '',
      updated_at: null
    };
  }

  // Real data source readiness metrics (honest audit of available scores & extracurriculars)
  const totalExamResults = (
    db.prepare(`
      SELECT COUNT(*) as c
      FROM exam_results er
      JOIN exam_schedules es ON es.id = er.exam_schedule_id
      WHERE es.academic_year_id = ?
    `).get(ayId) as { c: number }
  ).c;

  const totalStudentsWithResults = (
    db.prepare(`
      SELECT COUNT(DISTINCT er.student_id) as c
      FROM exam_results er
      JOIN exam_schedules es ON es.id = er.exam_schedule_id
      WHERE es.academic_year_id = ?
    `).get(ayId) as { c: number }
  ).c;

  const totalScheduledSubjects = (
    db.prepare(`
      SELECT COUNT(DISTINCT qb.subject_id) as c
      FROM exam_schedules es
      JOIN question_banks qb ON qb.id = es.question_bank_id
      WHERE es.academic_year_id = ?
    `).get(ayId) as { c: number }
  ).c;

  const totalExtracurricularEnrollments = (
    db.prepare('SELECT COUNT(*) as c FROM student_extracurriculars WHERE academic_year_id = ?').get(ayId) as { c: number }
  ).c;

  const totalActiveStudents = (
    db.prepare('SELECT COUNT(*) as c FROM students WHERE is_active = 1').get() as { c: number }
  ).c;

  return {
    settings: {
      ...settings,
      show_rank: Boolean(settings.show_rank),
      show_extracurricular: Boolean(settings.show_extracurricular),
      show_attendance: Boolean(settings.show_attendance)
    },
    isConfigured,
    academicYear: ay,
    readiness: {
      totalActiveStudents,
      totalExamResults,
      totalStudentsWithResults,
      totalScheduledSubjects,
      totalExtracurricularEnrollments
    }
  };
}

export function upsertReportCardSettings(input: ReportCardSettingsInput, actorUserId?: number) {
  const db = getDatabase();
  const ayId = input.academic_year_id || getActiveAcademicYearId();

  const ay = db.prepare('SELECT id, name, semester FROM academic_years WHERE id = ?').get(ayId) as
    | { id: number; name: string; semester: string }
    | undefined;
  if (!ay) throw new Error('Tahun Pelajaran tidak ditemukan.');

  const reportTitle = String(input.report_title || '').trim();
  const curriculumLabel = String(input.curriculum_label || '').trim();
  const cityName = String(input.city_name || '').trim();
  if (!reportTitle) throw new Error('Judul Rapor wajib diisi.');
  if (!curriculumLabel) throw new Error('Label Kurikulum wajib diisi.');
  if (!cityName) throw new Error('Kota/Kabupaten penandatanganan wajib diisi.');

  const kkm = Number(input.kkm_default);
  const wDaily = Number(input.weight_daily);
  const wMid = Number(input.weight_midterm);
  const wFinal = Number(input.weight_final);
  const gA = Number(input.grade_a_min);
  const gB = Number(input.grade_b_min);
  const gC = Number(input.grade_c_min);

  if (!Number.isFinite(kkm) || kkm < 1 || kkm > 100) {
    throw new Error('KKM / KKTP default harus di antara 1 sampai 100.');
  }
  for (const [label, val] of [
    ['Bobot Harian/Tugas', wDaily],
    ['Bobot UTS/Tengah Semester', wMid],
    ['Bobot UAS/TKA Akhir', wFinal]
  ] as const) {
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      throw new Error(`${label} harus di antara 0 sampai 100.`);
    }
  }
  const weightSum = Math.round((wDaily + wMid + wFinal) * 100) / 100;
  if (Math.abs(weightSum - 100) > 0.01) {
    throw new Error(`Total bobot penilaian harus tepat 100% (saat ini: ${weightSum}%).`);
  }
  if (!Number.isFinite(gA) || !Number.isFinite(gB) || !Number.isFinite(gC) || gA > 100 || gC < 0 || !(gA > gB && gB > gC)) {
    throw new Error('Batas nilai predikat harus berurutan ketat: 100 >= A > B > C >= 0.');
  }

  db.prepare(`
    INSERT INTO report_card_settings (
      academic_year_id, report_title, curriculum_label, kkm_default,
      weight_daily, weight_midterm, weight_final,
      grade_a_min, grade_b_min, grade_c_min,
      show_rank, show_extracurricular, show_attendance,
      principal_name, principal_nip, city_name, issue_date, notes,
      updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(academic_year_id) DO UPDATE SET
      report_title = excluded.report_title,
      curriculum_label = excluded.curriculum_label,
      kkm_default = excluded.kkm_default,
      weight_daily = excluded.weight_daily,
      weight_midterm = excluded.weight_midterm,
      weight_final = excluded.weight_final,
      grade_a_min = excluded.grade_a_min,
      grade_b_min = excluded.grade_b_min,
      grade_c_min = excluded.grade_c_min,
      show_rank = excluded.show_rank,
      show_extracurricular = excluded.show_extracurricular,
      show_attendance = excluded.show_attendance,
      principal_name = excluded.principal_name,
      principal_nip = excluded.principal_nip,
      city_name = excluded.city_name,
      issue_date = excluded.issue_date,
      notes = excluded.notes,
      updated_by = excluded.updated_by,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    ayId,
    reportTitle.slice(0, 140),
    curriculumLabel.slice(0, 100),
    kkm,
    wDaily,
    wMid,
    wFinal,
    gA,
    gB,
    gC,
    input.show_rank ? 1 : 0,
    input.show_extracurricular ? 1 : 0,
    input.show_attendance ? 1 : 0,
    input.principal_name ? String(input.principal_name).trim().slice(0, 120) : null,
    input.principal_nip ? String(input.principal_nip).trim().slice(0, 40) : null,
    cityName.slice(0, 80),
    input.issue_date ? String(input.issue_date).trim().slice(0, 30) : null,
    input.notes ? String(input.notes).trim().slice(0, 500) : null,
    actorUserId ?? null
  );

  logAuditEvent(
    actorUserId ?? null,
    'UPDATE_REPORT_SETTINGS',
    'ReportSettings',
    `Memperbarui Setting Rapor TA ${ay.name} (${ay.semester}): KKM=${kkm}, Bobot=${wDaily}/${wMid}/${wFinal}%.`
  );

  return getReportCardSettings(ayId);
}
