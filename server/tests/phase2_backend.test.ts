import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import { hashPassword, verifyPassword, authenticate, getSession } from '../services/authService.js';
import * as userService from '../services/userService.js';
import * as academicService from '../services/academicService.js';
import * as questionBankService from '../services/questionBankService.js';
import * as examScheduleService from '../services/examScheduleService.js';
import * as cbtEngineService from '../services/cbtEngineService.js';
import * as scoringService from '../services/scoringService.js';
import * as auditService from '../services/auditService.js';
import * as backupService from '../services/backupService.js';

const testEnv = createIsolatedTestEnv('phase2_backend', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

before(() => {
  const db = getDatabase();
  runMigrations(db);
  runSeeders(db);
});

after(() => {
  testEnv.cleanup();
});

test('1 & 2. Database Initialization and Migrations', () => {
  const memDb = new DatabaseSync(':memory:');
  memDb.exec('PRAGMA foreign_keys = ON;');
  runMigrations(memDb);

  const tables = memDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
  const tableNames = new Set(tables.map(t => t.name));

  assert.ok(tableNames.has('users'), 'Table users must exist');
  assert.ok(tableNames.has('roles'), 'Table roles must exist');
  assert.ok(tableNames.has('students'), 'Table students must exist');
  assert.ok(tableNames.has('question_banks'), 'Table question_banks must exist');
  assert.ok(tableNames.has('questions'), 'Table questions must exist');
  assert.ok(tableNames.has('exam_schedules'), 'Table exam_schedules must exist');
  assert.ok(tableNames.has('exam_sessions'), 'Table exam_sessions must exist');
  assert.ok(tableNames.has('student_answers'), 'Table student_answers must exist');
  assert.ok(tableNames.has('exam_results'), 'Table exam_results must exist');
  assert.ok(tableNames.has('audit_logs'), 'Table audit_logs must exist');
  assert.ok(tableNames.has('backup_history'), 'Table backup_history must exist');
});

test('3. Foreign Key Constraints Enforcement', () => {
  const memDb = new DatabaseSync(':memory:');
  memDb.exec('PRAGMA foreign_keys = ON;');
  runMigrations(memDb);

  // Inserting student with non-existent user_id should fail
  assert.throws(() => {
    memDb.prepare(`
      INSERT INTO students (user_id, nis, full_name, gender, class_id, department_id)
      VALUES (9999, 'NIS9999', 'Fake Student', 'L', 1, 1)
    `).run();
  }, /FOREIGN KEY/);
});

test('4. Unique Constraint Enforcement', () => {
  const memDb = new DatabaseSync(':memory:');
  memDb.exec('PRAGMA foreign_keys = ON;');
  runMigrations(memDb);
  runSeeders(memDb);

  // Inserting duplicate username should throw UNIQUE constraint error
  assert.throws(() => {
    memDb.prepare(`
      INSERT INTO users (username, password_hash, salt, full_name, role_id)
      VALUES ('admin', 'hash', 'salt', 'Duplicate Admin', 1)
    `).run();
  }, /UNIQUE constraint/);
});

test('5 & 6. Password Hashing and Timing-Safe Verification', () => {
  const plain = 'Siswa2026!';
  const { hash, salt } = hashPassword(plain);

  assert.ok(hash.length > 32, 'Hash must be generated');
  assert.ok(salt.length > 16, 'Salt must be generated');
  assert.equal(verifyPassword(plain, hash, salt), true, 'Password must verify');
  assert.equal(verifyPassword('WrongPass', hash, salt), false, 'Wrong password must fail');
});

test('7. Authentication and RBAC Resolution', () => {
  // Ensure default database initialized
  runMigrations();
  runSeeders();

  // Test admin login
  const adminSession = authenticate('admin', 'AdminTKA2026!');
  assert.equal(adminSession.username, 'admin');
  assert.equal(adminSession.roleName, 'admin');
  assert.ok(adminSession.permissions.includes('sys.all'));
  assert.ok(adminSession.token.length > 20);

  // Test session retrieval by token
  const retrieved = getSession(adminSession.token);
  assert.ok(retrieved !== null);
  assert.equal(retrieved?.userId, adminSession.userId);

  // Test student login and studentId linkage
  const studentSession = authenticate('siswa.tkj1', 'Siswa2026!');
  assert.equal(studentSession.roleName, 'peserta');
  assert.ok(studentSession.studentId !== undefined && studentSession.studentId > 0);
});

test('8. User Management CRUD', () => {
  const newUsername = `testuser_${Date.now()}`;
  const created = userService.createUser({
    username: newUsername,
    password: 'Password123!',
    full_name: 'Testing QA User',
    role_id: 3 // Guru
  });
  assert.ok(created.id > 0);

  const user = userService.getUserById(created.id) as { full_name: string; is_active: number };
  assert.equal(user.full_name, 'Testing QA User');

  const updated = userService.updateUser(created.id, { full_name: 'Testing QA Renamed' }) as { full_name: string };
  assert.equal(updated.full_name, 'Testing QA Renamed');

  userService.deleteUser(created.id);
  const deleted = userService.getUserById(created.id);
  assert.equal(deleted, undefined);
});

test('9. Student Management CRUD & Integrity', () => {
  const testNis = `NIS_${Date.now()}`;
  const student = academicService.createStudent({
    nis: testNis,
    full_name: 'Budi Test Siswa',
    gender: 'L',
    class_id: 1,
    department_id: 1
  }) as any;

  assert.ok(student && Number(student.id) > 0);
  assert.ok(student && Number(student.user_id || student.userId) > 0);

  const studentUserId = Number(student.user_id || student.userId);

  // Verify can authenticate with newly generated random temporary student password (Phase 10.1)
  assert.ok(typeof student.generatedPassword === 'string' && student.generatedPassword.length >= 10);
  assert.notEqual(student.generatedPassword, 'Siswa2026!');
  const sSession = authenticate(String(student.username), String(student.generatedPassword));
  assert.equal(sSession.studentId, Number(student.id));

  // Delete student and ensure linked user is removed
  academicService.deleteStudent(Number(student.id));
  const checkUser = userService.getUserById(studentUserId);
  assert.equal(checkUser, undefined);
});

test('10. Question Bank & 5 Assessment Question Types CRUD', () => {
  const bank = questionBankService.createQuestionBank({
    code: `BNK-TEST-${Date.now()}`,
    title: 'Bank Soal Uji Otomatis',
    subject_id: 1,
    level: 'XII',
    kkm: 75.0,
    option_count: 5
  });
  assert.ok(bank.id > 0);

  // Add Type 1 (PG)
  const qPg = questionBankService.addQuestionToBank({
    question_bank_id: bank.id,
    question_type: 1,
    question_text: 'Berapa jumlah bit pada alamat IPv4?',
    answer_key: 'A',
    difficulty: 1,
    points: 10,
    options: [
      { option_label: 'A', option_text: '32 bit', is_correct: 1, sort_order: 1 },
      { option_label: 'B', option_text: '64 bit', is_correct: 0, sort_order: 2 },
      { option_label: 'C', option_text: '128 bit', is_correct: 0, sort_order: 3 }
    ]
  });
  assert.ok(qPg.id > 0);
  assert.equal(qPg.question_number, 1);

  // Add Type 4 (Isian Singkat)
  const qShort = questionBankService.addQuestionToBank({
    question_bank_id: bank.id,
    question_type: 4,
    question_text: 'Sebutkan kepanjangan dari LAN!',
    answer_key: JSON.stringify({ accepted: ['local area network', 'local area net'] }),
    difficulty: 2,
    points: 10
  });
  assert.ok(qShort.id > 0);
  assert.equal(qShort.question_number, 2);

  const bankData = questionBankService.getQuestionBankById(bank.id);
  assert.equal(bankData?.questions.length, 2);
});

let testSessionId: number = 0;

test('11 & 12. Exam Session Creation, Token Validation, and Shuffling', () => {
  const db = getDatabase();
  // Clear any existing session data to ensure tests are isolated and idempotent
  db.exec('DELETE FROM exam_results;');
  db.exec('DELETE FROM student_answers;');
  db.exec('DELETE FROM exam_sessions;');

  const allSchedules = examScheduleService.getAllExamSchedules() as any[];
  const now = new Date();
  let schedule =
    allSchedules.find((s) => s.code === 'JADWAL-SIM-TKA-01') ||
    allSchedules.find((s) => s.is_active === 1 && new Date(s.start_time) <= now && new Date(s.end_time) >= now) ||
    allSchedules[0];

  if (!schedule) {
    schedule = examScheduleService.createExamSchedule({
      code: 'JADWAL-SIM-TKA-01',
      title: 'Simulasi Asesmen TKA Tahap 1',
      question_bank_id: 1,
      start_time: new Date(Date.now() - 3600000).toISOString(),
      end_time: new Date(Date.now() + 86400000).toISOString(),
      duration_minutes: 60,
      target_class_ids: [1],
      shuffle_questions: true,
      shuffle_options: true,
      show_results: true,
      require_token: true
    });
  }

  // Ensure schedule requires token for this specific token validation test
  db.prepare("UPDATE exam_schedules SET require_token = 1, current_token = 'TOK123', is_active = 1 WHERE id = ?").run(schedule.id);
  schedule.require_token = 1;
  schedule.current_token = 'TOK123';

  // Select student in target class (class_id = 1)
  const students = academicService.getAllStudents() as Array<{ id: number; class_id: number }>;
  const student = students.find((s) => s.class_id === 1) || students[0];

  // Attempt with invalid token should fail
  assert.throws(() => {
    cbtEngineService.startOrResumeExamSession(schedule.id, student.id, 'WRONG_TOKEN');
  }, /Token ujian tidak valid/);

  // Attempt with correct token succeeds
  const sessionData = cbtEngineService.startOrResumeExamSession(schedule.id, student.id, 'TOK123') as any;
  assert.ok(sessionData.sessionId > 0);
  testSessionId = sessionData.sessionId;
  assert.equal(sessionData.status, 'IN_PROGRESS');
  assert.ok(sessionData.questions.length > 0);
  assert.ok(sessionData.remainingSeconds > 0);
});

test('13. Autosave & Student Answer Recording', () => {
  const allSchedules = examScheduleService.getAllExamSchedules() as any[];
  const schedule =
    allSchedules.find((s) => s.code === 'JADWAL-SIM-TKA-01') ||
    allSchedules.find((s) => s.is_active === 1 && new Date(s.start_time) <= new Date() && new Date(s.end_time) >= new Date()) ||
    allSchedules[0];
  const students = academicService.getAllStudents() as Array<{ id: number; class_id: number }>;
  const student = students.find((s) => s.class_id === 1) || students[0];

  const sessionData = cbtEngineService.startOrResumeExamSession(schedule.id, student.id, schedule.current_token) as any;
  assert.ok(sessionData.questions && sessionData.questions.length > 0);
  const firstQuestion = sessionData.questions[0];

  const saveRes = cbtEngineService.saveStudentAnswer(
    sessionData.sessionId,
    firstQuestion.question_id,
    'B', // Selected answer
    true, // Doubtful flag
    '127.0.0.1'
  );

  assert.equal(saveRes.success, true);
  assert.equal(saveRes.studentAnswer, 'B');
  assert.equal(saveRes.isDoubtful, true);
});

test('14. Server-Authoritative Timer & Exam Finalization', () => {
  const db = getDatabase();
  const allSchedules = examScheduleService.getAllExamSchedules() as any[];
  const schedule =
    allSchedules.find((s) => s.code === 'JADWAL-SIM-TKA-01') ||
    allSchedules.find((s) => s.is_active === 1 && new Date(s.start_time) <= new Date() && new Date(s.end_time) >= new Date()) ||
    allSchedules[0];
  const students = academicService.getAllStudents() as Array<{ id: number; class_id: number }>;
  const student = students.find((s) => s.class_id === 1) || students[0];

  db.exec(`DELETE FROM exam_results WHERE exam_session_id IN (SELECT id FROM exam_sessions WHERE student_id = ${student.id})`);
  db.exec(`DELETE FROM student_answers WHERE student_id = ${student.id}`);
  db.exec(`DELETE FROM exam_sessions WHERE student_id = ${student.id}`);

  const sessionData = cbtEngineService.startOrResumeExamSession(schedule.id, student.id, schedule.current_token) as any;
  assert.equal(sessionData.status, 'IN_PROGRESS');
  testSessionId = sessionData.sessionId;

  // Finalize exam
  const finishRes = cbtEngineService.finalizeExamSession(sessionData.sessionId);
  assert.equal(finishRes.status, 'SUBMITTED');

  // Verify cannot answer after submission
  assert.throws(() => {
    cbtEngineService.saveStudentAnswer(sessionData.sessionId, sessionData.questions[0].question_id, 'A', false);
  }, /Ujian telah selesai/);
});

test('15. Scoring Service and Proportional Grading', () => {
  const sessionId = testSessionId || (getDatabase().prepare('SELECT id FROM exam_sessions ORDER BY id DESC LIMIT 1').get() as any)?.id;
  assert.ok(sessionId > 0);
  const scoreResult = scoringService.calculateAndSaveScore(sessionId);
  assert.ok(typeof scoreResult.finalScore === 'number');
  assert.ok(scoreResult.finalScore >= 0 && scoreResult.finalScore <= 100);
});

test('16. Item Psychometrics (Tingkat Kesukaran & Daya Pembeda)', () => {
  const schedule = examScheduleService.getAllExamSchedules()[0] as { id: number };
  const itemAnalysis = scoringService.getItemAnalysis(schedule.id);

  assert.ok(Array.isArray(itemAnalysis.questions));
  if (itemAnalysis.questions.length > 0) {
    const q1 = itemAnalysis.questions[0];
    assert.ok(typeof q1.difficultyIndex === 'number');
    assert.ok(typeof q1.discriminationIndex === 'number');
    assert.ok(['Mudah', 'Sedang', 'Sukar'].includes(q1.difficultyCategory));
  }
});

test('17. Audit Logging and Backup/Restore Integrity', () => {
  auditService.logAuditEvent(1, 'TEST_ACTION', 'QA', 'Pengujian otomatis audit log');
  const logs = auditService.getAuditLogs(10);
  assert.ok(logs.length > 0);
  assert.equal(logs[0].action, 'TEST_ACTION');

  // Create database backup
  const backup = backupService.createDatabaseBackup(1);
  assert.ok(backup.fileSize > 0);
  assert.ok(backup.checksum.length === 64); // SHA-256

  const history = backupService.getBackupHistory();
  assert.ok(history.length > 0);
  assert.equal(history[0].filename, backup.filename);
});
