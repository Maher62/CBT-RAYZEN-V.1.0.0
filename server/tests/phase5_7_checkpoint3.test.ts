import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import * as resetService from '../services/resetService.js';
import * as backupService from '../services/backupService.js';
import * as questionBankService from '../services/questionBankService.js';
import * as examScheduleService from '../services/examScheduleService.js';
import * as cbtEngineService from '../services/cbtEngineService.js';

const testEnv = createIsolatedTestEnv('phase5_7_cp3', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

describe('PHASE 5.7 CHECKPOINT 3 — SYSTEM RESET & MULTI-CYCLE RESILIENCE', () => {
  let db: ReturnType<typeof getDatabase>;

  before(() => {
    db = getDatabase();
    runMigrations(db);
    runSeeders(db);
  });

  after(() => {
    testEnv.cleanup();
  });

  it('1. should return accurate live system statistics via getSystemStats()', () => {
    const stats = resetService.getSystemStats();
    assert.ok(typeof stats.totalStudents === 'number');
    assert.ok(typeof stats.totalSchedules === 'number');
    assert.ok(typeof stats.totalSessions === 'number');
    assert.ok(typeof stats.totalQuestions === 'number');
    assert.ok(typeof stats.totalBackups === 'number');
    assert.ok(stats.totalStudents >= 0);
  });

  it('2. should execute first reset cycle successfully with automatic backup', () => {
    // 1. Create a dummy schedule and session
    const bank = db.prepare('SELECT id FROM question_banks LIMIT 1').get() as { id: number };
    const academicYear = db.prepare('SELECT id FROM academic_years LIMIT 1').get() as { id: number };
    const student = db.prepare('SELECT id FROM students LIMIT 1').get() as { id: number };

    const schedRes = db.prepare(`
      INSERT INTO exam_schedules (
        code, title, question_bank_id, academic_year_id, start_time, end_time,
        duration_minutes, target_class_ids, current_token
      ) VALUES (?, ?, ?, ?, datetime('now'), datetime('now', '+2 hours'), 90, '[1]', 'TKARST1')
    `).run(`SCHED-RST1-${Date.now()}`, 'Ujian Simulasi Reset 1', bank.id, academicYear.id);
    const scheduleId = Number(schedRes.lastInsertRowid);

    // Create session
    const sessRes = db.prepare(`
      INSERT INTO exam_sessions (
        exam_schedule_id, student_id, status, session_token, ip_address, started_at
      ) VALUES (?, ?, 'IN_PROGRESS', 'SES-RST1', '127.0.0.1', datetime('now'))
    `).run(scheduleId, student.id);
    const sessionId = Number(sessRes.lastInsertRowid);

    // Insert answer
    db.prepare(`
      INSERT INTO student_answers (exam_session_id, question_id, student_id, student_answer, is_doubtful, question_alias_number)
      VALUES (?, 1, ?, 'A', 0, 1)
    `).run(sessionId, student.id);

    // Verify data exists
    assert.ok((db.prepare('SELECT COUNT(*) as c FROM student_answers').get() as any).c > 0);

    // Execute first reset (EXAM_DATA)
    const result1 = resetService.executeSystemReset({
      userId: 1,
      roleName: 'admin',
      confirmationText: 'RESET DATA',
      resetType: 'EXAM_DATA'
    });

    assert.strictEqual(result1.success, true);
    assert.strictEqual(result1.type, 'EXAM_DATA');
    assert.ok(result1.backupFilename.startsWith('backup_tka_smk_'));

    // Verify answers and sessions were cleaned
    const remainingAnswers = (db.prepare('SELECT COUNT(*) as c FROM student_answers').get() as any).c;
    const remainingSessions = (db.prepare('SELECT COUNT(*) as c FROM exam_sessions').get() as any).c;
    assert.strictEqual(remainingAnswers, 0);
    assert.strictEqual(remainingSessions, 0);
  });

  it('3. should execute second reset cycle without button inactivation, locks, or backup collision', () => {
    // 1. Re-enter new operational data (Simulating user entering new data after first reset)
    const bank = db.prepare('SELECT id FROM question_banks LIMIT 1').get() as { id: number };
    const academicYear = db.prepare('SELECT id FROM academic_years LIMIT 1').get() as { id: number };
    const student = db.prepare('SELECT id FROM students LIMIT 1').get() as { id: number };

    const schedRes = db.prepare(`
      INSERT INTO exam_schedules (
        code, title, question_bank_id, academic_year_id, start_time, end_time,
        duration_minutes, target_class_ids, current_token
      ) VALUES (?, ?, ?, ?, datetime('now'), datetime('now', '+2 hours'), 90, '[1]', 'TKARST2')
    `).run(`SCHED-RST2-${Date.now()}`, 'Ujian Simulasi Reset 2 (Data Baru)', bank.id, academicYear.id);
    const scheduleId = Number(schedRes.lastInsertRowid);

    // Create session
    const sessRes = db.prepare(`
      INSERT INTO exam_sessions (
        exam_schedule_id, student_id, status, session_token, ip_address, started_at
      ) VALUES (?, ?, 'IN_PROGRESS', 'SES-RST2', '127.0.0.1', datetime('now'))
    `).run(scheduleId, student.id);
    const sessionId = Number(sessRes.lastInsertRowid);

    // Insert answer
    db.prepare(`
      INSERT INTO student_answers (exam_session_id, question_id, student_id, student_answer, is_doubtful, question_alias_number)
      VALUES (?, 1, ?, 'B', 0, 1)
    `).run(sessionId, student.id);

    // Insert violation
    db.prepare(`
      INSERT INTO exam_violations (exam_session_id, student_id, event_type, severity, details)
      VALUES (?, ?, 'TAB_SWITCH', 'WARNING', 'Pindah tab terdeteksi')
    `).run(sessionId, student.id);

    // Verify new data is in place
    const newAnswers = (db.prepare('SELECT COUNT(*) as c FROM student_answers').get() as any).c;
    assert.strictEqual(newAnswers, 1);

    // 2. Execute SECOND reset cycle immediately
    const result2 = resetService.executeSystemReset({
      userId: 1,
      roleName: 'admin',
      confirmationText: 'reset data', // case-insensitivity test
      resetType: 'exam_data'
    });

    assert.strictEqual(result2.success, true);
    assert.strictEqual(result2.type, 'EXAM_DATA');
    assert.ok(result2.backupFilename.startsWith('backup_tka_smk_'));

    // Verify answers, violations, and sessions are cleaned up cleanly
    const postResetAnswers = (db.prepare('SELECT COUNT(*) as c FROM student_answers').get() as any).c;
    const postResetViolations = (db.prepare('SELECT COUNT(*) as c FROM exam_violations').get() as any).c;
    const postResetSessions = (db.prepare('SELECT COUNT(*) as c FROM exam_sessions').get() as any).c;
    assert.strictEqual(postResetAnswers, 0);
    assert.strictEqual(postResetViolations, 0);
    assert.strictEqual(postResetSessions, 0);
  });

  it('4. should execute third reset cycle (SCHEDULES_SESSIONS) seamlessly', () => {
    // Execute Option B to clear schedules and sessions
    const result3 = resetService.executeSystemReset({
      userId: 1,
      roleName: 'admin',
      confirmationText: 'RESET DATA',
      resetType: 'SCHEDULES_SESSIONS'
    });

    assert.strictEqual(result3.success, true);
    assert.strictEqual(result3.type, 'SCHEDULES_SESSIONS');

    const schedulesCount = (db.prepare('SELECT COUNT(*) as c FROM exam_schedules').get() as any).c;
    assert.strictEqual(schedulesCount, 0);
  });

  it('5. should reject reset if role is not admin', () => {
    assert.throws(
      () => {
        resetService.executeSystemReset({
          userId: 2,
          roleName: 'guru',
          confirmationText: 'RESET DATA',
          resetType: 'EXAM_DATA'
        });
      },
      /Akses Ditolak/
    );
  });

  it('6. should reject reset if confirmation text is mismatched', () => {
    assert.throws(
      () => {
        resetService.executeSystemReset({
          userId: 1,
          roleName: 'admin',
          confirmationText: 'HAPUS',
          resetType: 'EXAM_DATA'
        });
      },
      /Konfirmasi Gagal/
    );
  });

  it('7. backupService should generate unique filenames with safe user validation', () => {
    const b1 = backupService.createDatabaseBackup(1, 'Backup Uji 1');
    const b2 = backupService.createDatabaseBackup(999999, 'Backup Uji 2'); // Non-existent user ID
    assert.notStrictEqual(b1.filename, b2.filename, 'Consecutive backup filenames must be unique');
    assert.ok(b1.fileSize > 0);
    assert.ok(b2.fileSize > 0);
  });
});
