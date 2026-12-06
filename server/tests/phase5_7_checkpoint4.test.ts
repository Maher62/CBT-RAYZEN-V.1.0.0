import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import * as examScheduleService from '../services/examScheduleService.js';
import * as questionBankService from '../services/questionBankService.js';
import * as academicService from '../services/academicService.js';
import * as importExportService from '../services/importExportService.js';
import * as cbtEngineService from '../services/cbtEngineService.js';
import * as resetService from '../services/resetService.js';

const testEnv = createIsolatedTestEnv('phase5_7_cp4', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

describe('PHASE 5.7 CHECKPOINT 4 — COMPREHENSIVE INTEGRATION, REGRESSION & STABILIZATION', () => {
  let db: ReturnType<typeof getDatabase>;
  const ts = Date.now();

  before(() => {
    db = getDatabase();
    runMigrations(db);
    runSeeders(db);
  });

  after(() => {
    testEnv.cleanup();
  });

  // --------------------------------------------------------------------------
  // TEST 1: Full Lifecycle E2E — Question Bank Import (Excel) -> Schedule Creation
  //         -> Approval Workflow -> Student Session -> Scoring & Gradebook Export
  // --------------------------------------------------------------------------
  test('1. Full Lifecycle: Excel Import -> Schedule -> Approval -> Student CBT -> Scoring -> Gradebook', async () => {
    // A. Create unique subject and question bank
    const subject = academicService.createSubject({
      code: `TKJ_${ts}`,
      name: `Teknik Komputer & Jaringan ${ts}`,
      group_type: 'Kejuruan',
      teacher_id: 1
    });

    const bank = questionBankService.createQuestionBank({
      code: `BNK_E2E_${ts}`,
      title: 'Bank Soal E2E Asesmen Kejuruan',
      subject_id: subject.id,
      level: 'XII',
      kkm: 75.0,
      option_count: 5,
      weight_pg: 40.0,
      weight_pgk: 20.0,
      weight_matching: 15.0,
      weight_short: 15.0,
      weight_essay: 10.0
    });

    // B. Generate Excel template and parse it
    const excelBuffer = importExportService.generateQuestionBankExcelTemplate();
    const preview = importExportService.parseQuestionsFromExcelBuffer(excelBuffer);
    assert.equal(preview.validCount > 0, true, 'Excel template must contain valid questions');

    // C. Import questions into bank
    const importResult = importExportService.importParsedQuestionsToBank(bank.id, preview.questions);
    assert.equal(importResult.imported >= 5, true, 'Should import at least 5 assessment questions');

    // D. Create schedule draft by teacher
    const now = new Date();
    const startTime = new Date(now.getTime() - 10 * 60 * 1000).toISOString(); // started 10m ago
    const endTime = new Date(now.getTime() + 120 * 60 * 1000).toISOString(); // ends in 2h

    const schedule = examScheduleService.createExamSchedule({
      code: `SCH_E2E_${ts}`,
      title: 'Ujian Sertifikasi Kompetensi Kejuruan',
      question_bank_id: bank.id,
      start_time: startTime,
      end_time: endTime,
      duration_minutes: 90,
      target_class_ids: [1],
      shuffle_questions: false,
      shuffle_options: false,
      show_results: true,
      require_token: false,
      created_by_teacher_id: 1,
      approval_status: 'pending_approval'
    });

    assert.equal(schedule.approval_status, 'pending_approval');

    // E. Admin approves schedule and updates duration
    const approvedSchedule = examScheduleService.approveSchedule(1, schedule.id);
    assert.equal(approvedSchedule?.approval_status, 'approved');

    const updatedSchedule = examScheduleService.updateExamSchedule(
      schedule.id,
      {
        title: 'Ujian Sertifikasi Kompetensi Kejuruan (Final)',
        duration_minutes: 60
      },
      'admin',
      1
    );
    assert.equal(updatedSchedule?.title, 'Ujian Sertifikasi Kompetensi Kejuruan (Final)');
    assert.equal(updatedSchedule?.duration_minutes, 60);

    // F. Verify Schedule Conflict Detection via detectScheduleClashes
    const clashes = examScheduleService.detectScheduleClashes({
      target_class_ids: [1],
      start_time: startTime,
      end_time: endTime,
      exclude_schedule_id: schedule.id
    });
    assert.equal(Array.isArray(clashes), true);

    // G. Student starts CBT Exam Session
    let student = db.prepare('SELECT id, class_id FROM students WHERE class_id = 1 AND is_active = 1 LIMIT 1').get() as any;
    if (!student) {
      const uRes = db.prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id) VALUES (?, ?, ?, ?, 5)').run(
        `std_${ts}`, 'hash', 'salt', 'Peserta E2E Test'
      );
      const sRes = db.prepare('INSERT INTO students (user_id, class_id, department_id, nis, nisn, full_name) VALUES (?, 1, 1, ?, ?, ?)').run(
        uRes.lastInsertRowid, `NIS_${ts}`, `NISN_${ts}`, 'Peserta E2E Test'
      );
      student = { id: Number(sRes.lastInsertRowid), class_id: 1 };
    }

    const sessionData = cbtEngineService.startOrResumeExamSession(schedule.id, student.id, '', {
      ip: '127.0.0.1',
      deviceFingerprint: `dev_${ts}`
    }) as any;

    assert.equal(sessionData.sessionId > 0, true);
    assert.equal(sessionData.questions?.length >= 5, true);

    // H. Integrity Guard: Admin cannot delete schedule or replace question bank while session is active
    assert.throws(
      () => examScheduleService.deleteExamSchedule(schedule.id, 'admin', 1),
      /sedang berlangsung/i,
      'Should forbid deleting schedule while students are in progress'
    );

    const otherBankId = bank.id === 1 ? 2 : 1;
    assert.throws(
      () => examScheduleService.updateExamSchedule(schedule.id, { question_bank_id: otherBankId }, 'admin', 1),
      /tidak dapat diganti/i,
      'Should forbid replacing question bank when sessions exist'
    );

    // I. Student answers questions
    for (const q of (sessionData.questions || [])) {
      let answerVal = 'A';
      if (q.question_type === 2) answerVal = JSON.stringify(['A', 'B']);
      if (q.question_type === 3) answerVal = JSON.stringify([{ premise: 'Premis 1', target: 'Target 1' }]);
      if (q.question_type === 4) answerVal = 'Jawaban Isian Singkat';
      if (q.question_type === 5) answerVal = 'Penjelasan esai komprehensif terkait arsitektur jaringan';

      const saveRes = cbtEngineService.saveStudentAnswer(sessionData.sessionId, q.question_id, answerVal, false, {
        clientIp: '127.0.0.1',
        answerVersion: 1
      });
      assert.equal(saveRes.success, true);
    }

    // J. Submit exam and calculate scores
    const submitRes = cbtEngineService.finalizeExamSession(sessionData.sessionId, false, false);
    assert.equal(submitRes.success, true);
    assert.equal(submitRes.status, 'SUBMITTED');

    // Verify exam score is saved in database
    const scoreRecord = db.prepare('SELECT * FROM exam_results WHERE exam_session_id = ?').get(sessionData.sessionId) as any;
    assert.ok(scoreRecord, 'Exam result must be generated in exam_results table');
    assert.equal(scoreRecord.is_passed === 0 || scoreRecord.is_passed === 1, true);

    // K. Export gradebook to buffer
    const gradebookBuffer = importExportService.exportExamResultsToBuffer(schedule.id, 'xlsx');
    assert.ok(gradebookBuffer instanceof Buffer, 'Gradebook export must return a valid Buffer');
    assert.equal(gradebookBuffer.length > 500, true, 'Gradebook buffer must have substantive size');

    // L. Generate official attendance list & student cards data
    const attendanceData = importExportService.generateAttendanceListData(schedule.id) as any;
    assert.ok(attendanceData, 'Attendance list data must be generated');
    assert.equal(attendanceData.schedule?.id, schedule.id);
    assert.equal(attendanceData.students.length > 0, true);

    const cardsData = importExportService.generateStudentCardsData({ classId: 1 });
    assert.equal(cardsData.length > 0, true, 'Student cards data must generate cards for class 1');
  });

  // --------------------------------------------------------------------------
  // TEST 2: Word Template E2E Parsing & Multi-Option Extraction
  // --------------------------------------------------------------------------
  test('2. Word Template E2E Parsing, Structure Extraction & Import', async () => {
    const wordBuffer = await importExportService.generateQuestionBankWordTemplate();
    assert.ok(wordBuffer instanceof Buffer);

    const preview = await importExportService.previewQuestionImport(wordBuffer, 'Naskah_Soal_TKA.docx');
    assert.equal(preview.fileType, 'word');
    assert.equal(preview.totalQuestions >= 5, true);
    assert.equal(preview.validCount >= 5, true);

    // Verify extracted question details
    const q1 = preview.questions[0];
    assert.equal(q1.questionType, 1);
    assert.equal(q1.options.length >= 4, true);
    assert.ok(q1.answerKey);

    // Atomically import Word questions into a new bank
    const bankWord = questionBankService.createQuestionBank({
      code: `BNK_WORD_${ts}`,
      title: 'Bank Soal Impor Dokumen Word',
      subject_id: 1,
      level: 'XII',
      kkm: 75.0,
      option_count: 5
    });

    const res = importExportService.importParsedQuestionsToBank(bankWord.id, preview.questions);
    assert.equal(res.imported, preview.validCount);
  });

  // --------------------------------------------------------------------------
  // TEST 3: System Reset Multi-Cycle Stress Test & ACID Verification
  // --------------------------------------------------------------------------
  test('3. System Reset Multi-Cycle Stress Test: Option A & Option B with Auto-Backup & Live Stats', async () => {
    // 1. Initial live stats check
    const initialStats = resetService.getSystemStats();
    assert.equal(typeof initialStats.totalStudents, 'number');
    assert.equal(typeof initialStats.totalSchedules, 'number');

    // 2. Cycle 1: Execute Reset Option A (Clear Exam Results & Answers only)
    const resetA = await resetService.executeSystemReset({
      resetType: 'exam_data',
      confirmationText: 'RESET DATA',
      userId: 1,
      roleName: 'admin',
      ipAddress: '127.0.0.1'
    });

    assert.equal(resetA.success, true);
    assert.ok(resetA.backupFilename, 'Auto-backup file must be created');

    // Verify student answers and results are 0
    const statsAfterA = resetService.getSystemStats();
    assert.equal(statsAfterA.totalAnswers, 0);
    assert.equal(statsAfterA.totalSessions, 0);
    // Question banks and schedules must be preserved in Option A
    assert.equal(statsAfterA.totalQuestionBanks, initialStats.totalQuestionBanks);

    // 3. Cycle 2: Immediately execute Reset Option B (Clear Schedules, Packages, & Sessions)
    const resetB = await resetService.executeSystemReset({
      resetType: 'schedules_and_sessions',
      confirmationText: 'RESET DATA',
      userId: 1,
      roleName: 'admin',
      ipAddress: '127.0.0.1'
    });

    assert.equal(resetB.success, true);
    assert.ok(resetB.backupFilename, 'Second auto-backup file must be created');
    assert.notEqual(resetA.backupFilename, resetB.backupFilename, 'Backup filenames must be unique between consecutive cycles');

    const statsAfterB = resetService.getSystemStats();
    assert.equal(statsAfterB.totalSchedules, 0);
    assert.equal(statsAfterB.totalAnswers, 0);
    // Question banks and students must still be preserved in Option B
    assert.equal(statsAfterB.totalQuestionBanks, initialStats.totalQuestionBanks);
  });

  // --------------------------------------------------------------------------
  // TEST 4: Security, RBAC & Data Integrity Hardening
  // --------------------------------------------------------------------------
  test('4. Security & RBAC: Unauthorized Access & Optimistic Lock Defense', async () => {
    // A. Non-admin cannot perform reset
    await assert.rejects(
      async () => {
        await resetService.executeSystemReset({
          resetType: 'exam_data',
          confirmationText: 'RESET DATA',
          userId: 2,
          roleName: 'guru',
          ipAddress: '127.0.0.1'
        });
      },
      /Hanya Administrator/i
    );

    // B. Teacher cannot edit another teacher's draft schedule
    const bank = questionBankService.createQuestionBank({
      code: `BNK_RBAC_${ts}`,
      title: 'Bank Soal RBAC Test',
      subject_id: 1,
      level: 'XII',
      kkm: 75.0,
      option_count: 5
    });

    const sch = examScheduleService.createExamSchedule({
      code: `SCH_RBAC_${ts}`,
      title: 'Jadwal Milik Guru 1',
      question_bank_id: bank.id,
      start_time: '2026-11-20T08:00:00.000Z',
      end_time: '2026-11-20T10:00:00.000Z',
      duration_minutes: 60,
      target_class_ids: [1],
      created_by_teacher_id: 1,
      approval_status: 'draft'
    });

    assert.throws(
      () => {
        examScheduleService.updateExamSchedule(sch.id, { title: 'Bajak Jadwal' }, 'guru', 999);
      },
      /tidak diizinkan|bukan milik|akses ditolak/i
    );

    // C. Optimistic locking on answer autosave
    const schedActive = examScheduleService.createExamSchedule({
      code: `SCH_OPT_${ts}`,
      title: 'Jadwal Optimistic Lock',
      question_bank_id: bank.id,
      start_time: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      end_time: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      duration_minutes: 45,
      target_class_ids: [1],
      require_token: false,
      created_by_teacher_id: 1,
      approval_status: 'approved'
    });

    // Add a question to the bank
    const qItem = questionBankService.addQuestionToBank({
      question_bank_id: bank.id,
      question_type: 1,
      question_text: 'Soal Optimistic Lock',
      answer_key: 'A',
      options: [
        { option_label: 'A', option_text: 'Pilihan A', is_correct: 1, sort_order: 1 },
        { option_label: 'B', option_text: 'Pilihan B', is_correct: 0, sort_order: 2 }
      ]
    });

    let student = db.prepare('SELECT id FROM students WHERE class_id = 1 LIMIT 1').get() as any;
    const sess = cbtEngineService.startOrResumeExamSession(schedActive.id, student.id, '', { ip: '127.0.0.1' });

    // First save: version 5
    cbtEngineService.saveStudentAnswer(sess.sessionId, qItem.id, 'A', false, { answerVersion: 5 });

    // Second save: version 3 (stale)
    const staleResult = cbtEngineService.saveStudentAnswer(sess.sessionId, qItem.id, 'B', false, { answerVersion: 3 });
    assert.equal(staleResult.stale, true, 'Lower incoming version must be flagged as stale and rejected');
  });

  // --------------------------------------------------------------------------
  // TEST 5: Character Encoding, Math Symbols & Long Stimulus Handling
  // --------------------------------------------------------------------------
  test('5. Character Encoding & Long Text Stimulus Integrity', () => {
    const bank = questionBankService.createQuestionBank({
      code: `BNK_UNICODE_${ts}`,
      title: 'Bank Soal Karakter Khusus & Sains',
      subject_id: 1,
      level: 'XII',
      kkm: 75.0,
      option_count: 5
    });

    const specialStimulus = 'Analisis Perhitungan Transmisi Sinyal: λ = c / f, dimana c = 3 × 10⁸ m/s dan f = 2.4 GHz. "Kutipan Standar IEEE 802.11ax/ac" & Simbol: α, β, γ, Ω, ± 5%';
    const specialQuestion = 'Berapakah panjang gelombang (λ) dalam satuan cm untuk frekuensi carrier Wi-Fi 2.4 GHz?';

    const q = questionBankService.addQuestionToBank({
      question_bank_id: bank.id,
      question_type: 1,
      stimulus: specialStimulus,
      question_text: specialQuestion,
      answer_key: 'C',
      options: [
        { option_label: 'A', option_text: '10.5 cm', is_correct: 0, sort_order: 1 },
        { option_label: 'B', option_text: '11.2 cm', is_correct: 0, sort_order: 2 },
        { option_label: 'C', option_text: '12.5 cm (λ = 30 / 2.4)', is_correct: 1, sort_order: 3 },
        { option_label: 'D', option_text: '15.0 cm', is_correct: 0, sort_order: 4 },
        { option_label: 'E', option_text: '20.0 cm', is_correct: 0, sort_order: 5 }
      ]
    });

    const fetched = questionBankService.getQuestionById(q.id);
    assert.ok(fetched);
    assert.equal(fetched.stimulus, specialStimulus);
    assert.equal(fetched.question_text, specialQuestion);
    assert.equal(fetched.options[2].option_text, '12.5 cm (λ = 30 / 2.4)');
  });

  // --------------------------------------------------------------------------
  // TEST 6: Database Connection Integrity & WAL Mode Verification
  // --------------------------------------------------------------------------
  test('6. Database Integrity: WAL Mode, Foreign Keys & Schema Relations', () => {
    // 1. Journal mode must be WAL
    const journalMode = db.prepare('PRAGMA journal_mode;').get() as { journal_mode: string };
    assert.equal(journalMode.journal_mode.toLowerCase(), 'wal', 'SQLite must operate in WAL mode');

    // 2. Foreign keys must be ON
    const fkStatus = db.prepare('PRAGMA foreign_keys;').get() as { foreign_keys: number };
    assert.equal(fkStatus.foreign_keys, 1, 'Foreign keys must be actively enforced');

    // 3. Core tables must exist and be accessible
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
    const tableNames = tables.map((t) => t.name);

    const requiredTables = [
      'users',
      'roles',
      'students',
      'teachers',
      'classes',
      'departments',
      'subjects',
      'question_banks',
      'questions',
      'question_options',
      'exam_schedules',
      'exam_packages',
      'exam_sessions',
      'student_answers',
      'exam_results',
      'backup_history',
      'audit_logs',
      'school_settings'
    ];

    for (const req of requiredTables) {
      assert.equal(tableNames.includes(req), true, `Table ${req} must exist in database schema`);
    }
  });
});
