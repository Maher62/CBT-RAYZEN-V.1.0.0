import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { DatabaseSync } from 'node:sqlite';

// ============================================================================
// PHASE 8.0 — RESET DATA SCOPE CORRECTION & CUSTOMIZABLE APPLICATION NAME
// Isolated /tmp SQLite DB test suite — NEVER touches production data/tka_smk_pro.db
// ============================================================================

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase8_0_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(tmpRoot, 'bootstrap.db');
process.env.BACKUP_DIR = path.join(tmpRoot, 'backups_bootstrap');
process.env.DAPODIK_ENCRYPTION_KEY = 'phase80_isolated_encryption_key_32bytes_ok!';

const connectionMod = await import('../db/connection.js');
const migrationsMod = await import('../db/migrations.js');
const authMod = await import('../services/authService.js');
const resetMod = await import('../services/resetService.js');
const academicMod = await import('../services/academicService.js');
const backupMod = await import('../services/backupService.js');
const dapodikCryptoMod = await import('../services/dapodikCrypto.js');
const apiRouterMod = await import('../routes/api.js');

const { getDatabase, closeDatabase } = connectionMod;
const { runMigrations, getExpectedLatestMigrationVersion } = migrationsMod;
const { hashPassword, authenticate } = authMod;
const {
  executeSystemReset,
  getResetPreview,
  clearResetIdempotencyCache
} = resetMod;
const { validateApplicationIdentity } = academicMod;
const { encryptDapodikToken } = dapodikCryptoMod;
const apiRouter = apiRouterMod.apiRouter;

function switchIsolatedDb(label: string): { db: DatabaseSync; dbPath: string; backupDir: string } {
  closeDatabase({ checkpoint: true });
  clearResetIdempotencyCache();
  const slug = `${label}_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
  const dbPath = path.join(tmpRoot, `${slug}.db`);
  const backupDir = path.join(tmpRoot, `backups_${slug}`);
  fs.mkdirSync(backupDir, { recursive: true });
  process.env.DATABASE_PATH = dbPath;
  process.env.BACKUP_DIR = backupDir;
  const db = getDatabase();
  runMigrations();
  return { db, dbPath, backupDir };
}

function countTable(db: DatabaseSync, table: string, where?: string, params: unknown[] = []): number {
  const sql = where ? `SELECT COUNT(*) as c FROM ${table} WHERE ${where}` : `SELECT COUNT(*) as c FROM ${table}`;
  const row = db.prepare(sql).get(...(params as any[])) as { c: number };
  return Number(row.c);
}

interface SeedFixtureIds {
  adminUserId: number;
  operatorUserId: number;
  teacherUserIds: number[];
  supervisorUserId: number;
  studentUserIds: number[];
  departmentIds: number[];
  classIds: number[];
  subjectIds: number[];
  questionBankIds: number[];
  scheduleIds: number[];
  academicYearId: number;
}

/**
 * Populates an identical, rich school dataset with ALL entities required by Phase 8.0 C1:
 * 1 Super Admin, 1 Operator, 2 Teachers, 1 Supervisor, 10 Students,
 * 3 Departments, 3 Classes, 4 Subjects, 3 Question Banks (+9 questions +18 options),
 * 2 Exam Packages, 3 Exam Schedules, 4 Exam Sessions, 8 Student Answers,
 * 4 Exam Results, 4 Exam Logs, 3 Exam Violations, School Settings, Dapodik records, Audit Logs.
 */
function seedFullSchoolDataset(db: DatabaseSync): SeedFixtureIds {
  // Roles
  const roleNames: Array<[string, string]> = [
    ['admin', 'Administrator'],
    ['operator', 'Operator'],
    ['guru', 'Guru Pengampu'],
    ['pengawas', 'Pengawas Ruang'],
    ['peserta', 'Peserta Didik']
  ];
  const roleIdByName: Record<string, number> = {};
  for (const [name, display] of roleNames) {
    const res = db
      .prepare('INSERT INTO roles (name, display_name) VALUES (?, ?)')
      .run(name, display);
    roleIdByName[name] = Number(res.lastInsertRowid);
  }

  // School settings
  db.prepare(`
    INSERT INTO school_settings (
      id, school_name, application_name, application_short_name, npsn, address,
      headmaster, academic_year, semester, timezone, logo_url, phone, email
    ) VALUES (
      1, 'SMK AL-IHSAN KRIAN', 'TKA SMK PROFESSIONAL', 'TKA SMK PRO', '69990338',
      'Jl. Raya Krian, Sidoarjo', 'Kepala Sekolah, S.Pd.', '2026/2027', 'Ganjil',
      'Asia/Jakarta', '/uploads/logo-custom.png', '(031) 8971234', 'info@smkalihsan.sch.id'
    )
  `).run();

  // Academic year
  const ayRes = db
    .prepare("INSERT INTO academic_years (code, name, semester, is_active) VALUES ('2026-1', '2026/2027', 'Ganjil', 1)")
    .run();
  const academicYearId = Number(ayRes.lastInsertRowid);

  // Helper to insert user
  const createUser = (username: string, password: string, fullName: string, roleName: string): number => {
    const { hash, salt } = hashPassword(password);
    const res = db
      .prepare(
        'INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active) VALUES (?, ?, ?, ?, ?, 1)'
      )
      .run(username, hash, salt, fullName, roleIdByName[roleName]);
    return Number(res.lastInsertRowid);
  };

  const adminUserId = createUser('admin', 'AdminTKA2026!', 'Super Administrator', 'admin');
  const operatorUserId = createUser('operator', 'OperatorTKA2026!', 'Operator Sekolah', 'operator');
  const guru1UserId = createUser('guru1', 'GuruTKA2026!', 'Budi Santoso, S.Pd', 'guru');
  const guru2UserId = createUser('guru2', 'GuruTKA2026!', 'Siti Aminah, M.Pd', 'guru');
  const supervisorUserId = createUser('pengawas1', 'PengawasTKA2026!', 'Ahmad Pengawas', 'pengawas');

  const teacher1Id = Number(
    db
      .prepare('INSERT INTO teachers (user_id, nip, full_name, email) VALUES (?, ?, ?, ?)')
      .run(guru1UserId, '198001012005011001', 'Budi Santoso, S.Pd', 'budi@smkalihsan.sch.id')
      .lastInsertRowid
  );
  const teacher2Id = Number(
    db
      .prepare('INSERT INTO teachers (user_id, nip, full_name, email) VALUES (?, ?, ?, ?)')
      .run(guru2UserId, '198502022010012002', 'Siti Aminah, M.Pd', 'siti@smkalihsan.sch.id')
      .lastInsertRowid
  );
  db.prepare('INSERT INTO supervisors (user_id, nip, full_name, room_assignment) VALUES (?, ?, ?, ?)').run(
    supervisorUserId,
    '199003032015011003',
    'Ahmad Pengawas',
    'Lab Komputer 1'
  );

  // Departments (3)
  const deptSpecs: Array<[string, string]> = [
    ['TKJ', 'Teknik Komputer dan Jaringan'],
    ['AKL', 'Akuntansi dan Keuangan Lembaga'],
    ['MP', 'Manajemen Perkantoran']
  ];
  const departmentIds: number[] = [];
  for (const [code, name] of deptSpecs) {
    const r = db.prepare('INSERT INTO departments (code, name) VALUES (?, ?)').run(code, name);
    departmentIds.push(Number(r.lastInsertRowid));
  }

  // Classes (3)
  const classSpecs: Array<[string, string, string, number]> = [
    ['XII-TKJ-1', 'XII TKJ 1', 'XII', departmentIds[0]],
    ['XII-AKL-1', 'XII AKL 1', 'XII', departmentIds[1]],
    ['XI-MP-1', 'XI MP 1', 'XI', departmentIds[2]]
  ];
  const classIds: number[] = [];
  for (const [code, name, level, deptId] of classSpecs) {
    const r = db
      .prepare('INSERT INTO classes (code, name, level, department_id, academic_year_id) VALUES (?, ?, ?, ?, ?)')
      .run(code, name, level, deptId, academicYearId);
    classIds.push(Number(r.lastInsertRowid));
  }

  // Subjects (4)
  const subjSpecs: Array<[string, string, number | null, string]> = [
    ['MAT', 'Matematika', null, 'XII'],
    ['BIN', 'Bahasa Indonesia', null, 'XII'],
    ['TKJ-P', 'Administrasi Infrastruktur Jaringan', departmentIds[0], 'XII'],
    ['AKL-P', 'Akuntansi Keuangan', departmentIds[1], 'XII']
  ];
  const subjectIds: number[] = [];
  for (const [code, name, deptId, level] of subjSpecs) {
    const r = db
      .prepare('INSERT INTO subjects (code, name, department_id, level) VALUES (?, ?, ?, ?)')
      .run(code, name, deptId, level);
    subjectIds.push(Number(r.lastInsertRowid));
  }

  // Students (10) + student login accounts
  const studentUserIds: number[] = [];
  const studentIds: number[] = [];
  for (let i = 1; i <= 10; i++) {
    const uid = createUser(`siswa${i}`, 'SiswaTKA2026!', `Peserta Didik ${i}`, 'peserta');
    studentUserIds.push(uid);
    const classIdx = (i - 1) % classIds.length;
    const r = db
      .prepare(
        'INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
      )
      .run(
        uid,
        `202600${String(i).padStart(2, '0')}`,
        `00812345${String(i).padStart(2, '0')}`,
        `Peserta Didik ${i}`,
        i % 2 === 0 ? 'P' : 'L',
        classIds[classIdx],
        departmentIds[classIdx]
      );
    studentIds.push(Number(r.lastInsertRowid));
  }

  // Question Banks (3), 3 questions each = 9 questions, 2 options each = 18 options
  const questionBankIds: number[] = [];
  const firstQuestionIdPerBank: number[] = [];
  const bankSpecs = [
    { code: 'BANK-MAT-01', title: 'Bank Soal Matematika XII', subjectId: subjectIds[0], teacherId: teacher1Id, classId: classIds[0] },
    { code: 'BANK-BIN-01', title: 'Bank Soal Bahasa Indonesia XII', subjectId: subjectIds[1], teacherId: teacher2Id, classId: classIds[1] },
    { code: 'BANK-TKJ-01', title: 'Bank Soal Produktif TKJ XII', subjectId: subjectIds[2], teacherId: teacher1Id, classId: null }
  ];
  for (const b of bankSpecs) {
    const bRes = db
      .prepare(
        `INSERT INTO question_banks (
          code, title, subject_id, teacher_id, level, class_id, academic_year_id, status
        ) VALUES (?, ?, ?, ?, 'XII', ?, ?, 'ACTIVE')`
      )
      .run(b.code, b.title, b.subjectId, b.teacherId, b.classId, academicYearId);
    const bankId = Number(bRes.lastInsertRowid);
    questionBankIds.push(bankId);

    for (let qn = 1; qn <= 3; qn++) {
      const qRes = db
        .prepare(
          `INSERT INTO questions (
            question_bank_id, question_number, question_type, question_text, answer_key, difficulty, points
          ) VALUES (?, ?, 1, ?, 'A', 2, 10)`
        )
        .run(bankId, qn, `Pertanyaan ${b.code} nomor ${qn}?`);
      const qId = Number(qRes.lastInsertRowid);
      if (qn === 1) firstQuestionIdPerBank.push(qId);

      db.prepare(
        'INSERT INTO question_options (question_id, option_label, option_text, is_correct, sort_order) VALUES (?, ?, ?, ?, ?)'
      ).run(qId, 'A', 'Jawaban Benar', 1, 1);
      db.prepare(
        'INSERT INTO question_options (question_id, option_label, option_text, is_correct, sort_order) VALUES (?, ?, ?, ?, ?)'
      ).run(qId, 'B', 'Jawaban Pengecoh', 0, 2);
    }
  }

  // Exam Packages (2)
  const pkg1Id = Number(
    db
      .prepare("INSERT INTO exam_packages (code, title, description, is_active) VALUES ('PKG-PTS-1', 'PTS Ganjil 2026', 'Paket PTS', 1)")
      .run().lastInsertRowid
  );
  const pkg2Id = Number(
    db
      .prepare("INSERT INTO exam_packages (code, title, description, is_active) VALUES ('PKG-PAS-1', 'PAS Ganjil 2026', 'Paket PAS', 1)")
      .run().lastInsertRowid
  );

  // Exam Schedules (3)
  const scheduleIds: number[] = [];
  const schedSpecs = [
    { code: 'SCH-01', title: 'Ujian Matematika XII', pkgId: pkg1Id, bankId: questionBankIds[0], token: 'MAT001' },
    { code: 'SCH-02', title: 'Ujian Bahasa Indonesia XII', pkgId: pkg1Id, bankId: questionBankIds[1], token: 'BIN002' },
    { code: 'SCH-03', title: 'Ujian Produktif TKJ XII', pkgId: pkg2Id, bankId: questionBankIds[2], token: 'TKJ003' }
  ];
  for (const sc of schedSpecs) {
    const sRes = db
      .prepare(
        `INSERT INTO exam_schedules (
          code, title, exam_package_id, question_bank_id, academic_year_id,
          start_time, end_time, duration_minutes, target_class_ids,
          current_token, is_active, approval_status
        ) VALUES (?, ?, ?, ?, ?, '2026-10-01 08:00:00', '2026-10-01 10:00:00', 90, ?, ?, 1, 'approved')`
      )
      .run(sc.code, sc.title, sc.pkgId, sc.bankId, academicYearId, JSON.stringify(classIds), sc.token);
    scheduleIds.push(Number(sRes.lastInsertRowid));
  }

  // Exam Sessions (4), Student Answers (8), Exam Results (4), Exam Logs (4), Exam Violations (3)
  for (let i = 0; i < 4; i++) {
    const schedIdx = i % scheduleIds.length;
    const sessRes = db
      .prepare(
        `INSERT INTO exam_sessions (
          exam_schedule_id, student_id, status, started_at, finished_at, remaining_seconds, ip_address
        ) VALUES (?, ?, 'SUBMITTED', '2026-10-01 08:01:00', '2026-10-01 08:45:00', 2700, '192.168.1.10')`
      )
      .run(scheduleIds[schedIdx], studentIds[i]);
    const sessionId = Number(sessRes.lastInsertRowid);

    const baseQId = firstQuestionIdPerBank[schedIdx];
    for (let offset = 0; offset < 2; offset++) {
      db.prepare(
        `INSERT INTO student_answers (
          exam_session_id, question_id, student_id, question_alias_number, student_answer, is_correct, score_awarded
        ) VALUES (?, ?, ?, ?, 'A', 1, 10)`
      ).run(sessionId, baseQId + offset, studentIds[i], offset + 1);
    }

    db.prepare(
      `INSERT INTO exam_results (
        exam_session_id, student_id, exam_schedule_id, total_score, is_passed
      ) VALUES (?, ?, ?, 85.0, 1)`
    ).run(sessionId, studentIds[i], scheduleIds[schedIdx]);

    db.prepare(
      `INSERT INTO exam_logs (exam_session_id, student_id, event_type, details) VALUES (?, ?, 'START_EXAM', 'Sesi dimulai')`
    ).run(sessionId, studentIds[i]);

    if (i < 3) {
      db.prepare(
        `INSERT INTO exam_violations (exam_session_id, student_id, event_type, severity, details) VALUES (?, ?, 'TAB_SWITCH', 'WARNING', 'Pindah tab')`
      ).run(sessionId, studentIds[i]);
    }
  }

  // Dapodik config + synced records
  const encrypted = encryptDapodikToken('secret-dapodik-token-69990338');
  db.prepare(
    `INSERT INTO dapodik_configs (
      id, host, port, npsn, semester_code, dapodik_version, app_name, token_encrypted, token_iv, token_auth_tag, token_last4, last_test_status
    ) VALUES (1, '192.168.10.20', 5774, '69990338', '20261', '2027.b', 'TKA_SMK_PRO', ?, ?, ?, ?, 'CONNECTED')`
  ).run(encrypted.encrypted, encrypted.iv, encrypted.authTag, encrypted.last4);

  db.prepare(
    `INSERT INTO dapodik_entity_mappings (entity_type, dapodik_id, local_table, local_id, match_method, mapping_status)
     VALUES ('STUDENT', 'pd-001', 'students', ?, 'EXACT_NISN', 'LINKED'),
            ('ROMBEL', 'rmb-001', 'classes', ?, 'EXACT_NAME', 'LINKED'),
            ('GTK', 'ptk-001', 'teachers', ?, 'EXACT_NIP', 'LINKED'),
            ('SUBJECT', 'mapel-001', 'subjects', ?, 'EXACT_NAME', 'LINKED')`
  ).run(studentIds[0], classIds[0], teacher1Id, subjectIds[0]);

  db.prepare(
    `INSERT INTO dapodik_rombel_members (dapodik_rombel_id, dapodik_student_id, semester_code, local_class_id, local_student_id)
     VALUES ('rmb-001', 'pd-001', '20261', ?, ?),
            ('rmb-002', 'pd-002', '20261', ?, ?)`
  ).run(classIds[0], studentIds[0], classIds[1], studentIds[1]);

  db.prepare(
    `INSERT INTO dapodik_pembelajaran (dapodik_pembelajaran_id, dapodik_rombel_id, dapodik_ptk_id, dapodik_subject_id, subject_name, semester_code, local_class_id, local_teacher_id, local_subject_id)
     VALUES ('pmb-001', 'rmb-001', 'ptk-001', 'mapel-001', 'Matematika', '20261', ?, ?, ?),
            ('pmb-002', 'rmb-002', 'ptk-002', 'mapel-002', 'Bahasa Indonesia', '20261', ?, ?, ?)`
  ).run(classIds[0], teacher1Id, subjectIds[0], classIds[1], teacher2Id, subjectIds[1]);

  db.prepare(
    `INSERT INTO dapodik_subject_references (dapodik_subject_id, name, is_active_in_school, mapped_subject_id)
     VALUES ('mapel-001', 'Matematika', 1, ?),
            ('mapel-002', 'Bahasa Indonesia', 1, ?)`
  ).run(subjectIds[0], subjectIds[1]);

  db.prepare(
    `INSERT INTO dapodik_pending_master_records (entity_type, dapodik_id, full_name, suggested_class_id, suggested_department_id, status)
     VALUES ('STUDENT', 'pd-pending-1', 'Siswa Baru Dapodik', ?, ?, 'PENDING_ACCOUNT'),
            ('TEACHER', 'ptk-pending-1', 'Guru Baru Dapodik', ?, ?, 'PENDING_ACCOUNT')`
  ).run(classIds[0], departmentIds[0], classIds[0], departmentIds[0]);

  db.prepare(
    `INSERT INTO dapodik_sync_logs (entity_type, mode, status, total_source, inserted_count, summary_message, triggered_by)
     VALUES ('STUDENTS', 'APPLY', 'SUCCESS', 10, 10, 'Initial sync', ?)`
  ).run(adminUserId);

  // Operational audit logs
  db.prepare(
    `INSERT INTO audit_logs (user_id, action, module, details, ip_address)
     VALUES (?, 'LOGIN', 'Auth', 'Admin login', '127.0.0.1'),
            (?, 'CREATE_SCHEDULE', 'Schedules', 'Jadwal dibuat', '127.0.0.1')`
  ).run(adminUserId, operatorUserId);

  return {
    adminUserId,
    operatorUserId,
    teacherUserIds: [guru1UserId, guru2UserId],
    supervisorUserId,
    studentUserIds,
    departmentIds,
    classIds,
    subjectIds,
    questionBankIds,
    scheduleIds,
    academicYearId
  };
}

function assertForeignKeysClean(db: DatabaseSync, contextLabel: string): void {
  const fkState = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
  assert.equal(Number(fkState.foreign_keys), 1, `${contextLabel}: PRAGMA foreign_keys must remain ON`);
  const violations = db.prepare('PRAGMA foreign_key_check').all();
  assert.equal(violations.length, 0, `${contextLabel}: Expected 0 FK violations, got ${JSON.stringify(violations)}`);
}

after(() => {
  closeDatabase({ checkpoint: true });
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup
  }
});

// ============================================================================
// PART C1 — RESET DATA SCOPE VERIFICATION TESTS (OPTIONS A, B, C, D + SAFETY)
// ============================================================================

describe('Phase 8.0 Part A — Reset Data Scope Isolation & Safety', () => {
  test('Option A (EXAM_DATA) deletes ONLY exam results/answers/sessions/logs/violations and preserves schedules, banks, students, classes, staff, and Dapodik', () => {
    const { db, backupDir } = switchIsolatedDb('opt_a');
    const fx = seedFullSchoolDataset(db);

    const preview = getResetPreview('EXAM_DATA', fx.adminUserId);
    assert.equal(preview.code, 'A');
    assert.equal(preview.requiredConfirmation, 'RESET HASIL');
    assert.equal(preview.totalRecordsToDelete, 8 + 4 + 4 + 4 + 3);

    const res = executeSystemReset({
      userId: fx.adminUserId,
      roleName: 'admin',
      resetType: 'EXAM_DATA',
      confirmationText: 'RESET HASIL',
      ipAddress: '127.0.0.1',
      idempotencyKey: 'idem-opt-a-1'
    });

    assert.equal(res.success, true);
    assert.equal(res.code, 'A');
    assert.ok(fs.existsSync(path.join(backupDir, res.backupFilename)), 'Auto-backup file must exist on disk');

    // DELETED
    assert.equal(countTable(db, 'student_answers'), 0);
    assert.equal(countTable(db, 'exam_results'), 0);
    assert.equal(countTable(db, 'exam_sessions'), 0);
    assert.equal(countTable(db, 'exam_logs'), 0);
    assert.equal(countTable(db, 'exam_violations'), 0);

    // PRESERVED
    assert.equal(countTable(db, 'exam_schedules'), 3);
    assert.equal(countTable(db, 'exam_packages'), 2);
    assert.equal(countTable(db, 'question_banks'), 3);
    assert.equal(countTable(db, 'questions'), 9);
    assert.equal(countTable(db, 'question_options'), 18);
    assert.equal(countTable(db, 'students'), 10);
    assert.equal(countTable(db, 'classes'), 3);
    assert.equal(countTable(db, 'departments'), 3);
    assert.equal(countTable(db, 'subjects'), 4);
    assert.equal(countTable(db, 'teachers'), 2);
    assert.equal(countTable(db, 'supervisors'), 1);
    assert.equal(countTable(db, 'users'), 15);
    assert.equal(countTable(db, 'school_settings'), 1);
    assert.equal(countTable(db, 'dapodik_configs'), 1);
    assert.equal(countTable(db, 'dapodik_rombel_members'), 2);
    assert.equal(countTable(db, 'dapodik_entity_mappings'), 4);

    assertForeignKeysClean(db, 'Option A');
  });

  test('Option B (SCHEDULES_SESSIONS) deletes schedules, packages, tokens, sessions & results while preserving ALL question banks, questions, students, classes, staff, and Dapodik', () => {
    const { db, backupDir } = switchIsolatedDb('opt_b');
    const fx = seedFullSchoolDataset(db);

    const preview = getResetPreview('SCHEDULES_SESSIONS', fx.adminUserId);
    assert.equal(preview.code, 'B');
    assert.equal(preview.requiredConfirmation, 'RESET JADWAL');
    assert.equal(preview.totalRecordsToDelete, 3 + 2 + 4 + 8 + 4 + 4 + 3);

    const res = executeSystemReset({
      userId: fx.adminUserId,
      roleName: 'admin',
      resetType: 'SCHEDULES_SESSIONS',
      confirmationText: 'RESET JADWAL',
      ipAddress: '127.0.0.1',
      idempotencyKey: 'idem-opt-b-1'
    });

    assert.equal(res.success, true);
    assert.equal(res.code, 'B');
    assert.ok(fs.existsSync(path.join(backupDir, res.backupFilename)), 'Auto-backup file must exist on disk');

    // DELETED
    assert.equal(countTable(db, 'exam_schedules'), 0);
    assert.equal(countTable(db, 'exam_packages'), 0);
    assert.equal(countTable(db, 'exam_sessions'), 0);
    assert.equal(countTable(db, 'student_answers'), 0);
    assert.equal(countTable(db, 'exam_results'), 0);
    assert.equal(countTable(db, 'exam_logs'), 0);
    assert.equal(countTable(db, 'exam_violations'), 0);

    // PRESERVED (Critical regression protection: Option B must NEVER wipe banks or master data!)
    assert.equal(countTable(db, 'question_banks'), 3, 'Question banks MUST be preserved in Option B');
    assert.equal(countTable(db, 'questions'), 9, 'Questions MUST be preserved in Option B');
    assert.equal(countTable(db, 'question_options'), 18, 'Question options MUST be preserved in Option B');
    assert.equal(countTable(db, 'students'), 10, 'Students MUST be preserved in Option B');
    assert.equal(countTable(db, 'classes'), 3, 'Classes MUST be preserved in Option B');
    assert.equal(countTable(db, 'departments'), 3, 'Departments MUST be preserved in Option B');
    assert.equal(countTable(db, 'subjects'), 4, 'Subjects MUST be preserved in Option B');
    assert.equal(countTable(db, 'teachers'), 2, 'Teachers MUST be preserved in Option B');
    assert.equal(countTable(db, 'supervisors'), 1, 'Supervisors MUST be preserved in Option B');
    assert.equal(countTable(db, 'users'), 15, 'All user accounts MUST be preserved in Option B');
    assert.equal(countTable(db, 'school_settings'), 1);
    assert.equal(countTable(db, 'dapodik_configs'), 1);
    assert.equal(countTable(db, 'dapodik_entity_mappings'), 4);
    assert.equal(countTable(db, 'dapodik_rombel_members'), 2);
    assert.equal(countTable(db, 'dapodik_pembelajaran'), 2);

    assertForeignKeysClean(db, 'Option B');

    // Post-reset usability: create a new schedule using preserved question bank
    const newSched = db
      .prepare(
        `INSERT INTO exam_schedules (
          code, title, question_bank_id, academic_year_id,
          start_time, end_time, duration_minutes, target_class_ids, current_token, is_active, approval_status
        ) VALUES ('SCH-NEW-B', 'Ujian Baru Pasca Reset B', ?, ?, '2026-11-01 08:00:00', '2026-11-01 09:30:00', 90, ?, 'NEW999', 1, 'approved')`
      )
      .run(fx.questionBankIds[0], fx.academicYearId, JSON.stringify(fx.classIds));
    assert.ok(Number(newSched.lastInsertRowid) > 0, 'System must allow creating new schedules after Option B');
  });

  test('Option C (OPERATIONAL_DATA) deletes students, student accounts, classes & exam data while preserving question banks, departments, subjects, teachers, supervisors, admin/operator/guru/pengawas accounts & Dapodik config', () => {
    const { db, backupDir } = switchIsolatedDb('opt_c');
    const fx = seedFullSchoolDataset(db);

    const preview = getResetPreview('OPERATIONAL_DATA', fx.adminUserId);
    assert.equal(preview.code, 'C');
    assert.equal(preview.requiredConfirmation, 'RESET SISWA');
    const studentUsersEstimate = preview.tablesToDelete.find((t) => t.table === 'student_users');
    assert.equal(studentUsersEstimate?.count, 10, 'Preview must identify strictly 10 student login accounts');

    const res = executeSystemReset({
      userId: fx.adminUserId,
      roleName: 'admin',
      resetType: 'OPERATIONAL_DATA',
      confirmationText: 'RESET SISWA',
      ipAddress: '127.0.0.1',
      idempotencyKey: 'idem-opt-c-1'
    });

    assert.equal(res.success, true);
    assert.equal(res.code, 'C');
    assert.ok(fs.existsSync(path.join(backupDir, res.backupFilename)), 'Auto-backup file must exist on disk');

    // DELETED
    assert.equal(countTable(db, 'students'), 0);
    assert.equal(countTable(db, 'classes'), 0);
    assert.equal(countTable(db, 'exam_schedules'), 0);
    assert.equal(countTable(db, 'exam_packages'), 0);
    assert.equal(countTable(db, 'exam_sessions'), 0);
    assert.equal(countTable(db, 'student_answers'), 0);
    assert.equal(countTable(db, 'exam_results'), 0);
    assert.equal(countTable(db, 'exam_logs'), 0);
    assert.equal(countTable(db, 'exam_violations'), 0);
    assert.equal(countTable(db, 'dapodik_rombel_members'), 0);
    assert.equal(
      countTable(db, 'dapodik_entity_mappings', "entity_type IN ('STUDENT', 'ROMBEL')"),
      0,
      'Student & rombel Dapodik mappings must be cleared'
    );
    assert.equal(
      countTable(db, 'users', "role_id = (SELECT id FROM roles WHERE name = 'peserta')"),
      0,
      'All student login accounts must be deleted'
    );

    // PRESERVED (Critical regression protection: Option C must NEVER behave like Option D!)
    assert.equal(countTable(db, 'question_banks'), 3, 'Question banks MUST be preserved in Option C');
    assert.equal(countTable(db, 'question_banks', 'class_id IS NOT NULL'), 0, 'Optional bank.class_id must be cleanly nulled');
    assert.equal(countTable(db, 'questions'), 9, 'Questions MUST be preserved in Option C');
    assert.equal(countTable(db, 'question_options'), 18, 'Question options MUST be preserved in Option C');
    assert.equal(countTable(db, 'departments'), 3, 'Departments MUST be preserved in Option C');
    assert.equal(countTable(db, 'subjects'), 4, 'Subjects MUST be preserved in Option C');
    assert.equal(countTable(db, 'teachers'), 2, 'Teachers MUST be preserved in Option C');
    assert.equal(countTable(db, 'supervisors'), 1, 'Supervisors MUST be preserved in Option C');
    assert.equal(countTable(db, 'users'), 5, 'Exactly 5 staff accounts (1 admin, 1 operator, 2 teachers, 1 supervisor) MUST survive');
    assert.equal(countTable(db, 'school_settings'), 1);
    assert.equal(countTable(db, 'dapodik_configs'), 1, 'Dapodik config MUST be preserved');
    assert.equal(
      countTable(db, 'dapodik_entity_mappings', "entity_type IN ('GTK', 'SUBJECT')"),
      2,
      'GTK & Subject Dapodik mappings MUST be preserved'
    );
    assert.equal(countTable(db, 'dapodik_pembelajaran'), 2, 'Dapodik pembelajaran teacher-subject metadata preserved');
    assert.equal(countTable(db, 'dapodik_pembelajaran', 'local_class_id IS NOT NULL'), 0, 'Detached deleted class_id cleanly');
    assert.equal(countTable(db, 'dapodik_subject_references'), 2);
    assert.ok(countTable(db, 'audit_logs') >= 3, 'Administrative audit logs preserved + reset event recorded');

    assertForeignKeysClean(db, 'Option C');

    // Post-reset usability: preserved staff can still authenticate, and new class can be created in preserved department
    const opAuth = authenticate('operator', 'OperatorTKA2026!');
    assert.equal(opAuth.roleName, 'operator');
    const teacherAuth = authenticate('guru1', 'GuruTKA2026!');
    assert.equal(teacherAuth.roleName, 'guru');
    const supAuth = authenticate('pengawas1', 'PengawasTKA2026!');
    assert.equal(supAuth.roleName, 'pengawas');

    const newClassRes = db
      .prepare("INSERT INTO classes (code, name, level, department_id, academic_year_id) VALUES ('X-TKJ-NEW', 'X TKJ Baru', 'X', ?, ?)")
      .run(fx.departmentIds[0], fx.academicYearId);
    assert.ok(Number(newClassRes.lastInsertRowid) > 0, 'System must allow creating new classes after Option C');
  });

  test('Option D (TOTAL_SYSTEM) strictly rejects generic RESET DATA, requires RESET TOTAL, clears all operational & master data, and preserves ONLY 1 Super Admin, school_settings, and dapodik_configs', () => {
    const { db, backupDir } = switchIsolatedDb('opt_d');
    const fx = seedFullSchoolDataset(db);

    // Must REJECT generic "RESET DATA"
    assert.throws(
      () =>
        executeSystemReset({
          userId: fx.adminUserId,
          roleName: 'admin',
          resetType: 'TOTAL_SYSTEM',
          confirmationText: 'RESET DATA'
        }),
      /RESET TOTAL/i,
      'Option D MUST reject generic RESET DATA confirmation'
    );
    assert.equal(countTable(db, 'students'), 10, 'Rejected Option D must NOT delete anything');

    const preview = getResetPreview('TOTAL_SYSTEM', fx.adminUserId);
    assert.equal(preview.code, 'D');
    assert.equal(preview.requiredConfirmation, 'RESET TOTAL');

    const res = executeSystemReset({
      userId: fx.adminUserId,
      roleName: 'admin',
      resetType: 'TOTAL_SYSTEM',
      confirmationText: 'RESET TOTAL',
      ipAddress: '127.0.0.1',
      idempotencyKey: 'idem-opt-d-1'
    });

    assert.equal(res.success, true);
    assert.equal(res.code, 'D');
    assert.ok(fs.existsSync(path.join(backupDir, res.backupFilename)), 'Auto-backup file must exist on disk');

    // ALL operational & master data deleted
    assert.equal(countTable(db, 'students'), 0);
    assert.equal(countTable(db, 'classes'), 0);
    assert.equal(countTable(db, 'departments'), 0);
    assert.equal(countTable(db, 'subjects'), 0);
    assert.equal(countTable(db, 'teachers'), 0);
    assert.equal(countTable(db, 'supervisors'), 0);
    assert.equal(countTable(db, 'question_banks'), 0);
    assert.equal(countTable(db, 'questions'), 0);
    assert.equal(countTable(db, 'question_options'), 0);
    assert.equal(countTable(db, 'exam_packages'), 0);
    assert.equal(countTable(db, 'exam_schedules'), 0);
    assert.equal(countTable(db, 'exam_sessions'), 0);
    assert.equal(countTable(db, 'student_answers'), 0);
    assert.equal(countTable(db, 'exam_results'), 0);
    assert.equal(countTable(db, 'exam_logs'), 0);
    assert.equal(countTable(db, 'exam_violations'), 0);
    assert.equal(countTable(db, 'dapodik_rombel_members'), 0);
    assert.equal(countTable(db, 'dapodik_pembelajaran'), 0);
    assert.equal(countTable(db, 'dapodik_subject_references'), 0);
    assert.equal(countTable(db, 'dapodik_entity_mappings'), 0);
    assert.equal(countTable(db, 'dapodik_pending_master_records'), 0);
    assert.equal(countTable(db, 'dapodik_sync_logs'), 0);

    // PRESERVED
    assert.equal(countTable(db, 'users'), 1, 'Exactly 1 Super Administrator account MUST remain');
    assert.equal(countTable(db, 'school_settings'), 1, 'School settings MUST remain');
    assert.equal(countTable(db, 'dapodik_configs'), 1, 'Encrypted Dapodik config MUST remain per explicit policy');
    assert.equal(countTable(db, 'roles'), 5, 'RBAC roles schema MUST remain');

    // Fresh audit log recorded for the reset itself
    assert.equal(countTable(db, 'audit_logs', "action = 'SYSTEM_RESET'"), 1);

    assertForeignKeysClean(db, 'Option D');

    // Post-reset usability: Super Administrator can still log in with original password
    const adminAuth = authenticate('admin', 'AdminTKA2026!');
    assert.equal(adminAuth.username, 'admin');
    assert.equal(adminAuth.roleName, 'admin');
  });

  test('Mid-transaction failure triggers full SQLite ROLLBACK leaving all records 100% intact', () => {
    const { db } = switchIsolatedDb('rollback');
    const fx = seedFullSchoolDataset(db);

    assert.throws(
      () =>
        executeSystemReset({
          userId: fx.adminUserId,
          roleName: 'admin',
          resetType: 'OPERATIONAL_DATA',
          confirmationText: 'RESET SISWA',
          _testHooks: {
            beforeCommit: () => {
              throw new Error('SIMULATED_CRASH_BEFORE_COMMIT');
            }
          }
        }),
      /SIMULATED_CRASH_BEFORE_COMMIT/
    );

    // Every single row must be rolled back intact
    assert.equal(countTable(db, 'students'), 10);
    assert.equal(countTable(db, 'classes'), 3);
    assert.equal(countTable(db, 'exam_schedules'), 3);
    assert.equal(countTable(db, 'student_answers'), 8);
    assert.equal(countTable(db, 'users'), 15);
    assert.equal(countTable(db, 'question_banks'), 3);
    assert.equal(countTable(db, 'audit_logs', "action = 'RESET_FAILED'"), 1);
    assertForeignKeysClean(db, 'Rollback');
  });

  test('Auto-backup failure aborts reset BEFORE any DELETE is executed', () => {
    const { db } = switchIsolatedDb('backup_fail');
    const fx = seedFullSchoolDataset(db);

    assert.throws(
      () =>
        executeSystemReset({
          userId: fx.adminUserId,
          roleName: 'admin',
          resetType: 'SCHEDULES_SESSIONS',
          confirmationText: 'RESET JADWAL',
          _testHooks: {
            createBackup: () => {
              throw new Error('ENOSPC: simulated disk full');
            }
          }
        }),
      /Gagal membuat cadangan otomatis/i
    );

    assert.equal(countTable(db, 'exam_schedules'), 3, 'Schedules must remain untouched when backup fails');
    assert.equal(countTable(db, 'exam_sessions'), 4, 'Sessions must remain untouched when backup fails');
    assert.equal(countTable(db, 'student_answers'), 8, 'Answers must remain untouched when backup fails');
    assertForeignKeysClean(db, 'Backup Failure Abort');
  });

  test('Idempotency key prevents accidental double-click from running duplicate resets or backups', () => {
    const { db } = switchIsolatedDb('idempotency');
    const fx = seedFullSchoolDataset(db);

    const first = executeSystemReset({
      userId: fx.adminUserId,
      roleName: 'admin',
      resetType: 'EXAM_DATA',
      confirmationText: 'RESET HASIL',
      idempotencyKey: 'double-click-key-001'
    });
    assert.equal(first.deduplicated, undefined);
    const backupCountAfterFirst = countTable(db, 'backup_history');

    const second = executeSystemReset({
      userId: fx.adminUserId,
      roleName: 'admin',
      resetType: 'EXAM_DATA',
      confirmationText: 'RESET HASIL',
      idempotencyKey: 'double-click-key-001'
    });
    assert.equal(second.deduplicated, true);
    assert.equal(second.backupFilename, first.backupFilename);
    assert.equal(countTable(db, 'backup_history'), backupCountAfterFirst, 'Second identical request must NOT create a duplicate backup');
  });
});

// ============================================================================
// PART C1 + C2 — HTTP RBAC, PREVIEW API & CUSTOMIZABLE APPLICATION NAME
// ============================================================================

describe('Phase 8.0 Part B — HTTP RBAC, Reset Preview API & Customizable Application Name', () => {
  test('Pure validation unit tests for validateApplicationIdentity (XSS, length, trimming, auto short name)', () => {
    const valid = validateApplicationIdentity({
      application_name: '  CBT SMK AL-IHSAN  ',
      application_short_name: '  CBT AL-IHSAN  '
    });
    assert.equal(valid.application_name, 'CBT SMK AL-IHSAN');
    assert.equal(valid.application_short_name, 'CBT AL-IHSAN');

    const autoShort = validateApplicationIdentity({ application_name: 'Sistem Evaluasi Digital SMK' });
    assert.equal(autoShort.application_name, 'Sistem Evaluasi Digital SMK');
    assert.ok(autoShort.application_short_name.length >= 2 && autoShort.application_short_name.length <= 30);

    assert.throws(() => validateApplicationIdentity({ application_name: '   ' }), /tidak boleh kosong/i);
    assert.throws(() => validateApplicationIdentity({ application_name: 'AB' }), /minimal.*3/i);
    assert.throws(() => validateApplicationIdentity({ application_name: 'X'.repeat(81) }), /maksimal.*80/i);
    assert.throws(() => validateApplicationIdentity({ application_name: '<script>alert(1)</script>' }), /HTML|script/i);
    assert.throws(() => validateApplicationIdentity({ application_name: 'CBT <img src=x onerror=alert(1)>' }), /HTML|script/i);
    assert.throws(() => validateApplicationIdentity({ application_name: 'javascript:alert(1)' }), /HTML|script/i);
    assert.throws(() => validateApplicationIdentity({ application_name: 'CBT &lt;script&gt;' }), /HTML|script/i);
  });

  test('Full Express HTTP API tests: RBAC 403 for non-admin, Reset Preview 200, Application Name save/persist/XSS/audit/print headers, and Dapodik/School identity preservation', async () => {
    const { db } = switchIsolatedDb('http_e2e');
    const fx = seedFullSchoolDataset(db);

    const latestMigRow = db.prepare('SELECT MAX(version) as v FROM migrations').get() as { v: number };
    assert.equal(Number(latestMigRow.v), getExpectedLatestMigrationVersion());
    assert.ok(Number(latestMigRow.v) >= 9, 'Migration v9 must be applied');

    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    const httpJson = async (urlPath: string, opts: { method?: string; token?: string; body?: unknown } = {}) => {
      const headers: Record<string, string> = {};
      if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
      let bodyStr: string | undefined;
      if (opts.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        bodyStr = JSON.stringify(opts.body);
      }
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: opts.method || 'GET',
        headers,
        body: bodyStr
      });
      const text = await res.text();
      let data: any = text;
      try {
        data = JSON.parse(text);
      } catch {
        // leave text
      }
      return { status: res.status, data };
    };

    try {
      const adminToken = authenticate('admin', 'AdminTKA2026!').token;
      const operatorToken = authenticate('operator', 'OperatorTKA2026!').token;
      const teacherToken = authenticate('guru1', 'GuruTKA2026!').token;
      const supervisorToken = authenticate('pengawas1', 'PengawasTKA2026!').token;
      const studentToken = authenticate('siswa1', 'SiswaTKA2026!').token;

      // 1. Non-admin users MUST receive 403 on Reset Preview, Reset Execute, and Application Name Update
      for (const [roleLabel, token] of [
        ['operator', operatorToken],
        ['guru', teacherToken],
        ['pengawas', supervisorToken],
        ['peserta', studentToken]
      ] as const) {
        const prevRes = await httpJson('/api/system/reset/preview?resetType=SCHEDULES_SESSIONS', { token });
        assert.equal(prevRes.status, 403, `${roleLabel} must get 403 on reset preview`);

        const resetRes = await httpJson('/api/system/reset', {
          method: 'POST',
          token,
          body: { resetType: 'EXAM_DATA', confirmationText: 'RESET HASIL' }
        });
        assert.equal(resetRes.status, 403, `${roleLabel} must get 403 on reset execute`);

        const appNameRes = await httpJson('/api/school/application-name', {
          method: 'PUT',
          token,
          body: { application_name: 'Hacked App' }
        });
        assert.equal(appNameRes.status, 403, `${roleLabel} must get 403 on PUT /api/school/application-name`);
      }

      // 2. Admin can fetch live reset preview
      const adminPreview = await httpJson('/api/system/reset/preview?resetType=OPERATIONAL_DATA', {
        token: adminToken
      });
      assert.equal(adminPreview.status, 200);
      assert.equal(adminPreview.data.code, 'C');
      assert.equal(adminPreview.data.requiredConfirmation, 'RESET SISWA');
      assert.ok(adminPreview.data.totalRecordsToDelete > 0);

      // 3. Default application_name returned by GET /api/school/settings (public for Login screen)
      const initialSettings = await httpJson('/api/school/settings');
      assert.equal(initialSettings.status, 200);
      assert.equal(initialSettings.data.application_name, 'TKA SMK PROFESSIONAL');
      assert.equal(initialSettings.data.application_short_name, 'TKA SMK PRO');
      assert.equal(initialSettings.data.school_name, 'SMK AL-IHSAN KRIAN');
      assert.equal(initialSettings.data.npsn, '69990338');

      // 4. Invalid / XSS application_name payloads MUST return HTTP 400
      for (const badName of ['', '   ', 'AB', 'Z'.repeat(85), '<script>alert(1)</script>', '<img onerror=alert(1)>', 'javascript:void(0)']) {
        const badRes = await httpJson('/api/school/application-name', {
          method: 'PUT',
          token: adminToken,
          body: { application_name: badName }
        });
        assert.equal(badRes.status, 400, `Payload "${badName}" must be rejected with HTTP 400`);
      }

      // 5. Valid application_name update persists & leaves school identity + Dapodik untouched
      const updateRes = await httpJson('/api/school/application-name', {
        method: 'PUT',
        token: adminToken,
        body: {
          application_name: 'CBT SMK AL-IHSAN',
          application_short_name: 'CBT AL-IHSAN'
        }
      });
      assert.equal(updateRes.status, 200);
      assert.equal(updateRes.data.application_name, 'CBT SMK AL-IHSAN');
      assert.equal(updateRes.data.application_short_name, 'CBT AL-IHSAN');

      // Verify persistence on fresh GET
      const afterSettings = await httpJson('/api/school/settings');
      assert.equal(afterSettings.status, 200);
      assert.equal(afterSettings.data.application_name, 'CBT SMK AL-IHSAN');
      assert.equal(afterSettings.data.application_short_name, 'CBT AL-IHSAN');
      assert.equal(afterSettings.data.school_name, 'SMK AL-IHSAN KRIAN', 'school_name MUST NOT change');
      assert.equal(afterSettings.data.npsn, '69990338', 'NPSN MUST NOT change');
      assert.equal(afterSettings.data.address, 'Jl. Raya Krian, Sidoarjo', 'Address MUST NOT change');
      assert.equal(afterSettings.data.logo_url, '/uploads/logo-custom.png', 'Logo URL MUST NOT change');

      // Verify Dapodik config untouched
      const dapRow = db.prepare('SELECT host, port, npsn FROM dapodik_configs WHERE id = 1').get() as any;
      assert.equal(dapRow.npsn, '69990338');
      assert.equal(dapRow.host, '192.168.10.20');

      // Verify audit log recorded
      const auditCount = countTable(db, 'audit_logs', "action = 'UPDATE_APPLICATION_NAME'");
      assert.equal(auditCount, 1, 'UPDATE_APPLICATION_NAME audit log must be recorded');

      // 6. Verify Print / Report endpoints reflect updated application_name
      const cardsRes = await httpJson('/api/print/student-cards', { token: adminToken });
      assert.equal(cardsRes.status, 200);
      assert.ok(Array.isArray(cardsRes.data) && cardsRes.data.length === 10);
      assert.equal(cardsRes.data[0].application_name, 'CBT SMK AL-IHSAN');
      assert.equal(cardsRes.data[0].school_name, 'SMK AL-IHSAN KRIAN');

      const attendanceRes = await httpJson(`/api/print/attendance-list/${fx.scheduleIds[0]}`, { token: adminToken });
      assert.equal(attendanceRes.status, 200);
      assert.equal(attendanceRes.data.schedule.application_name, 'CBT SMK AL-IHSAN');
      assert.equal(attendanceRes.data.schedule.school_name, 'SMK AL-IHSAN KRIAN');

      // 7. Restore back to TKA SMK PROFESSIONAL cleanly
      const restoreRes = await httpJson('/api/school/application-name', {
        method: 'PUT',
        token: adminToken,
        body: {
          application_name: 'TKA SMK PROFESSIONAL',
          application_short_name: 'TKA SMK PRO'
        }
      });
      assert.equal(restoreRes.status, 200);
      assert.equal(restoreRes.data.application_name, 'TKA SMK PROFESSIONAL');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
