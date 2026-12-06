import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { readSpreadsheetWorkbook, writeWorkbookToXlsxBuffer } from '../services/spreadsheetEngine.js';
import { DatabaseSync } from 'node:sqlite';

// ============================================================================
// PHASE 9.1 — SECURITY HARDENING, PORTAL COMPLETION & COMMERCIAL READINESS TESTS
// Isolated /tmp SQLite DB — NEVER touches production data/tka_smk_pro.db
// ============================================================================

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase9_1_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(tmpRoot, 'phase9_1_bootstrap.db');
process.env.BACKUP_DIR = path.join(tmpRoot, 'backups_phase9_1');
fs.mkdirSync(process.env.BACKUP_DIR, { recursive: true });

const connectionMod = await import('../db/connection.js');
const migrationsMod = await import('../db/migrations.js');
const authMod = await import('../services/authService.js');
const secMod = await import('../services/securityUtils.js');
const importExportMod = await import('../services/importExportService.js');
const questionBankMod = await import('../services/questionBankService.js');
const dapodikProvMod = await import('../services/dapodikAccountProvisioner.js');
const setupMod = await import('../services/setupService.js');
const apiRouterMod = await import('../routes/api.js');

const { getDatabase, closeDatabase } = connectionMod;
const { runMigrations } = migrationsMod;
const { hashPassword, verifyPassword } = authMod;
const { sanitizeSpreadsheetCell, sanitizeSpreadsheetRow, sanitizeRichHtmlServer } = secMod;
const {
  clearStudentImportIdempotencyCacheForTest,
  generateStudentImportTemplate,
  previewStudentImportFromBuffer,
  commitStudentImport,
  exportQuestionBankToExcelBuffer,
  exportQuestionBankToWordBuffer
} = importExportMod;
const { consumeOneTimeCredentialBatch, formatCredentialsAsCsv } = dapodikProvMod;
const { getSetupStatus, initializeFirstRunSetup, getSystemInfo, APP_VERSION } = setupMod;
const apiRouter = apiRouterMod.apiRouter;

function makeExcelBuffer(rows: Array<Record<string, unknown>>): Buffer {
  return writeWorkbookToXlsxBuffer([{ name: 'Siswa', rows }]);
}

interface TestEnv {
  db: DatabaseSync;
  tokens: Record<string, string>;
  ids: {
    academicYearId: number;
    departmentId: number;
    classId: number;
    subjectId: number;
    teacherAId: number;
    teacherBId: number;
    student1Id: number;
    student2Id: number;
    bankAId: number;
    bankBId: number;
    questionAId: number;
    scheduleHiddenId: number;
    scheduleReleasedId: number;
  };
  server: http.Server;
  baseUrl: string;
}

function setupFreshEmptyDb(): { db: DatabaseSync; server: http.Server; baseUrl: string } {
  closeDatabase({ checkpoint: true });
  const dbPath = path.join(tmpRoot, `p91_empty_${Date.now()}_${Math.random().toString(16).slice(2, 6)}.db`);
  process.env.DATABASE_PATH = dbPath;

  const db = getDatabase();
  runMigrations();

  // Seed ONLY roles (clean commercial production install — zero users)
  const roles = [
    ['admin', 'Administrator'],
    ['operator', 'Operator'],
    ['guru', 'Guru Pengampu'],
    ['pengawas', 'Pengawas Ruang'],
    ['peserta', 'Peserta Didik']
  ];
  for (const [n, d] of roles) {
    db.prepare('INSERT OR IGNORE INTO roles (name, display_name) VALUES (?, ?)').run(n, d);
  }

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api', apiRouter);
  const server = app.listen(0);
  const addr = server.address() as { port: number };
  return { db, server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

function setupPopulatedEnv(): TestEnv {
  closeDatabase({ checkpoint: true });
  clearStudentImportIdempotencyCacheForTest();
  const dbPath = path.join(tmpRoot, `p91_${Date.now()}_${Math.random().toString(16).slice(2, 6)}.db`);
  process.env.DATABASE_PATH = dbPath;

  const db = getDatabase();
  runMigrations();

  const roles = [
    ['admin', 'Administrator'],
    ['operator', 'Operator'],
    ['guru', 'Guru Pengampu'],
    ['pengawas', 'Pengawas Ruang'],
    ['peserta', 'Peserta Didik']
  ];
  const roleId: Record<string, number> = {};
  for (const [n, d] of roles) {
    const r = db.prepare('INSERT INTO roles (name, display_name) VALUES (?, ?)').run(n, d);
    roleId[n] = Number(r.lastInsertRowid);
  }

  db.prepare(`
    INSERT INTO school_settings (id, school_name, application_name, application_short_name, npsn, academic_year, semester)
    VALUES (1, 'SMK TEST COMMERCIAL', 'CBT TKA SMK PROFESSIONAL', 'CBT SMK PRO', '69990001', '2026/2027', 'Ganjil')
  `).run();

  const ayId = Number(
    db.prepare("INSERT INTO academic_years (code, name, semester, is_active) VALUES ('20261', '2026/2027 - Ganjil', 'Ganjil', 1)").run()
      .lastInsertRowid
  );
  const deptId = Number(
    db.prepare("INSERT INTO departments (code, name) VALUES ('TKJ', 'Teknik Komputer & Jaringan')").run().lastInsertRowid
  );
  const classId = Number(
    db
      .prepare("INSERT INTO classes (code, name, level, department_id, academic_year_id) VALUES ('XII-TKJ-1', 'XII TKJ 1', 'XII', ?, ?)")
      .run(deptId, ayId).lastInsertRowid
  );
  const subjectId = Number(
    db.prepare("INSERT INTO subjects (code, name, department_id) VALUES ('ASJ', 'Administrasi Sistem Jaringan', ?)").run(deptId)
      .lastInsertRowid
  );

  const createUser = (username: string, roleName: string, fullName: string) => {
    const { hash, salt } = hashPassword('StrongPass99!');
    const uid = Number(
      db
        .prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active) VALUES (?, ?, ?, ?, ?, 1)')
        .run(username, hash, salt, fullName, roleId[roleName]).lastInsertRowid
    );
    return { id: uid, username, full_name: fullName, role_id: roleId[roleName] };
  };

  const adminU = createUser('admin', 'admin', 'Admin Utama');
  const operatorU = createUser('operator', 'operator', 'Operator Sekolah');
  const guruAU = createUser('guru.a', 'guru', 'Guru A TKJ');
  const guruBU = createUser('guru.b', 'guru', 'Guru B RPL');
  const siswa1U = createUser('siswa1', 'peserta', 'Siswa Pertama');
  const siswa2U = createUser('siswa2', 'peserta', 'Siswa Kedua');

  const teacherAId = Number(
    db.prepare("INSERT INTO teachers (user_id, nip, full_name) VALUES (?, '19900101', 'Guru A TKJ')").run(guruAU.id).lastInsertRowid
  );
  const teacherBId = Number(
    db.prepare("INSERT INTO teachers (user_id, nip, full_name) VALUES (?, '19900102', 'Guru B RPL')").run(guruBU.id).lastInsertRowid
  );

  const student1Id = Number(
    db
      .prepare("INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id) VALUES (?, '20260001', '00900001', 'Siswa Pertama', 'L', ?, ?)")
      .run(siswa1U.id, classId, deptId).lastInsertRowid
  );
  const student2Id = Number(
    db
      .prepare("INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id) VALUES (?, '20260002', '00900002', '=CMD()Evil', 'P', ?, ?)")
      .run(siswa2U.id, classId, deptId).lastInsertRowid
  );

  const admin = { uid: adminU.id, token: authMod.createSession(adminU).token };
  const operator = { uid: operatorU.id, token: authMod.createSession(operatorU).token };
  const guruA = { uid: guruAU.id, token: authMod.createSession(guruAU).token };
  const guruB = { uid: guruBU.id, token: authMod.createSession(guruBU).token };
  const siswa1 = { uid: siswa1U.id, token: authMod.createSession(siswa1U).token };
  const siswa2 = { uid: siswa2U.id, token: authMod.createSession(siswa2U).token };

  // Room & Time Session & Participant Assignment
  const roomId = Number(
    db.prepare("INSERT INTO exam_rooms (code, name, capacity, location, is_active) VALUES ('LAB-01', 'Lab Komputer 1', 30, 'Gedung A', 1)").run()
      .lastInsertRowid
  );
  const tsId = Number(
    db.prepare("INSERT INTO exam_time_sessions (code, name, start_time, end_time, is_active) VALUES ('SESI-1', 'Sesi 1 Pagi', '07:30', '09:30', 1)").run()
      .lastInsertRowid
  );
  db.prepare(`
    INSERT INTO exam_participant_assignments (academic_year_id, student_id, exam_room_id, exam_time_session_id, participant_number, seat_number)
    VALUES (?, ?, ?, ?, 'TKA-2026-0001', 1)
  `).run(ayId, student1Id, roomId, tsId);

  // Question Banks for Teacher A and Teacher B
  const bankAId = Number(
    db
      .prepare(
        "INSERT INTO question_banks (code, title, subject_id, teacher_id, level, academic_year_id, status) VALUES ('BNK-A', 'Bank Guru A', ?, ?, 'XII', ?, 'PUBLISHED')"
      )
      .run(subjectId, teacherAId, ayId).lastInsertRowid
  );
  const bankBId = Number(
    db
      .prepare(
        "INSERT INTO question_banks (code, title, subject_id, teacher_id, level, academic_year_id, status) VALUES ('BNK-B', 'Bank Guru B', ?, ?, 'XII', ?, 'PUBLISHED')"
      )
      .run(subjectId, teacherBId, ayId).lastInsertRowid
  );

  const qA = questionBankMod.addQuestionToBank({
    question_bank_id: bankAId,
    question_type: 1,
    stimulus: '<p>Perhatikan topologi</p><script>alert("xss")</script>',
    question_text: '<p>Port default SSH adalah? <img src="x" onerror="alert(1)"></p>',
    answer_key: 'A',
    discussion: 'SSH berjalan pada port 22 <a href="javascript:alert(2)">klik</a>',
    difficulty: 2,
    points: 10,
    options: [
      { option_label: 'A', option_text: '22', is_correct: 1, sort_order: 1 },
      { option_label: 'B', option_text: '80', is_correct: 0, sort_order: 2 }
    ]
  });

  questionBankMod.addQuestionToBank({
    question_bank_id: bankBId,
    question_type: 1,
    question_text: 'Soal rahasia Guru B',
    answer_key: 'A',
    difficulty: 2,
    points: 10,
    options: [
      { option_label: 'A', option_text: 'Benar', is_correct: 1, sort_order: 1 },
      { option_label: 'B', option_text: 'Salah', is_correct: 0, sort_order: 2 }
    ]
  });

  // Exam Package & Two Schedules (1 hidden results, 1 released results)
  const pkgId = Number(
    db.prepare("INSERT INTO exam_packages (code, title, description) VALUES ('PKG-A', 'Paket ASJ', 'Paket Uji ASJ')").run().lastInsertRowid
  );

  const scheduleHiddenId = Number(
    db
      .prepare(`
        INSERT INTO exam_schedules (
          code, title, exam_package_id, question_bank_id, academic_year_id,
          start_time, end_time, duration_minutes, target_class_ids, current_token, show_results, is_active
        ) VALUES ('SCH-HID', 'Ujian Belum Dirilis', ?, ?, ?, datetime('now', '-2 hours'), datetime('now', '+2 hours'), 60, ?, 'TOK111', 0, 1)
      `)
      .run(pkgId, bankAId, ayId, JSON.stringify([classId])).lastInsertRowid
  );
  const scheduleReleasedId = Number(
    db
      .prepare(`
        INSERT INTO exam_schedules (
          code, title, exam_package_id, question_bank_id, academic_year_id,
          start_time, end_time, duration_minutes, target_class_ids, current_token, show_results, is_active
        ) VALUES ('SCH-REL', 'Ujian Sudah Dirilis', ?, ?, ?, datetime('now', '-2 hours'), datetime('now', '+2 hours'), 60, ?, 'TOK222', 1, 1)
      `)
      .run(pkgId, bankAId, ayId, JSON.stringify([classId])).lastInsertRowid
  );

  // Submitted exam sessions & results for Siswa 1 and Siswa 2
  const sessHidId = Number(
    db
      .prepare(`
        INSERT INTO exam_sessions (exam_schedule_id, student_id, status, started_at, finished_at, remaining_seconds)
        VALUES (?, ?, 'SUBMITTED', datetime('now', '-1 hour'), datetime('now', '-10 minutes'), 0)
      `)
      .run(scheduleHiddenId, student1Id).lastInsertRowid
  );
  db.prepare(`
    INSERT INTO exam_results (exam_session_id, exam_schedule_id, student_id, pg_score, total_score, is_passed, graded_at)
    VALUES (?, ?, ?, 88, 88, 1, CURRENT_TIMESTAMP)
  `).run(sessHidId, scheduleHiddenId, student1Id);

  const sessRelId = Number(
    db
      .prepare(`
        INSERT INTO exam_sessions (exam_schedule_id, student_id, status, started_at, finished_at, remaining_seconds)
        VALUES (?, ?, 'SUBMITTED', datetime('now', '-1 hour'), datetime('now', '-5 minutes'), 0)
      `)
      .run(scheduleReleasedId, student1Id).lastInsertRowid
  );
  db.prepare(`
    INSERT INTO exam_results (exam_session_id, exam_schedule_id, student_id, pg_score, total_score, is_passed, graded_at)
    VALUES (?, ?, ?, 92, 92, 1, CURRENT_TIMESTAMP)
  `).run(sessRelId, scheduleReleasedId, student1Id);

  const sessS2Id = Number(
    db
      .prepare(`
        INSERT INTO exam_sessions (exam_schedule_id, student_id, status, started_at, finished_at, remaining_seconds)
        VALUES (?, ?, 'SUBMITTED', datetime('now', '-1 hour'), datetime('now', '-3 minutes'), 0)
      `)
      .run(scheduleReleasedId, student2Id).lastInsertRowid
  );
  db.prepare(`
    INSERT INTO exam_results (exam_session_id, exam_schedule_id, student_id, pg_score, total_score, is_passed, graded_at)
    VALUES (?, ?, ?, 60, 60, 0, CURRENT_TIMESTAMP)
  `).run(sessS2Id, scheduleReleasedId, student2Id);

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api', apiRouter);
  const server = app.listen(0);
  const addr = server.address() as { port: number };

  return {
    db,
    tokens: {
      admin: admin.token,
      operator: operator.token,
      guruA: guruA.token,
      guruB: guruB.token,
      siswa1: siswa1.token,
      siswa2: siswa2.token
    },
    ids: {
      academicYearId: ayId,
      departmentId: deptId,
      classId,
      subjectId,
      teacherAId,
      teacherBId,
      student1Id,
      student2Id,
      bankAId,
      bankBId,
      questionAId: Number(qA.id),
      scheduleHiddenId,
      scheduleReleasedId
    },
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`
  };
}

async function apiReq(baseUrl: string, method: string, urlPath: string, token?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return { status: res.status, data: await res.json(), headers: res.headers };
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, buffer: buf, text: buf.toString('utf8'), headers: res.headers };
}

after(() => {
  closeDatabase({ checkpoint: true });
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('Phase 9.1 — Security Hardening, Portal Completion & Commercial Readiness', () => {
  test('1. Security Utils: Spreadsheet Formula Injection & Server HTML Sanitization', () => {
    assert.equal(sanitizeSpreadsheetCell('=CMD|\' /C calc\'!A0'), `'=CMD|' /C calc'!A0`);
    assert.equal(sanitizeSpreadsheetCell('+1+1'), `'+1+1`);
    assert.equal(sanitizeSpreadsheetCell('-2+3'), `'-2+3`);
    assert.equal(sanitizeSpreadsheetCell('@SUM(1,1)'), `'@SUM(1,1)`);
    assert.equal(sanitizeSpreadsheetCell(95.5), 95.5);
    assert.equal(sanitizeSpreadsheetCell('Budi Santoso'), 'Budi Santoso');

    const safeRow = sanitizeSpreadsheetRow({ nama: '=HYPERLINK("http://evil")', nilai: 85 });
    assert.equal(safeRow.nama, `'=HYPERLINK("http://evil")`);
    assert.equal(safeRow.nilai, 85);

    const dirtyHtml = `<p>Soal <b>Penting</b></p><script>alert(1)</script><img src="x" onerror="alert(2)"><a href="javascript:steal()">Link</a>`;
    const cleanHtml = sanitizeRichHtmlServer(dirtyHtml) || '';
    assert.ok(!cleanHtml.toLowerCase().includes('<script'), 'Must strip <script>');
    assert.ok(!cleanHtml.toLowerCase().includes('onerror'), 'Must strip onerror handler');
    assert.ok(!cleanHtml.toLowerCase().includes('javascript:'), 'Must strip javascript: URI');
    assert.ok(cleanHtml.includes('<b>Penting</b>'), 'Must preserve safe formatting tags');

    // Credentials CSV export also neutralizes formula triggers
    const csv = formatCredentialsAsCsv([
      {
        userId: 999,
        role: 'peserta',
        fullName: '=EVIL()',
        username: 'siswa.evil',
        initialPassword: 'Abc12345!@#',
        secondaryIdentifier: '2026999',
        className: 'XII TKJ 1'
      }
    ]);
    assert.ok(csv.includes(`'=EVIL()`), 'Credentials CSV must neutralize formula-prefixed fullName');
  });

  test('2. Student Import Hardening: Strict Class Validation, Role Collision Guard, Random Password, One-Time Batch, Idempotency', async () => {
    const env = setupPopulatedEnv();
    try {
      // Template buffer generates valid Excel
      const tpl = generateStudentImportTemplate();
      assert.ok(Buffer.isBuffer(tpl) && tpl.length > 500);

      // Build test workbook with valid rows + invalid class + admin username collision + formula name
      const wbBuf = makeExcelBuffer([
        { NIS: '20261111', NISN: '00911111', NAMA: 'Andi Pratama', JK: 'L', KELAS: 'XII-TKJ-1', USERNAME: 'andi.tkj' },
        { NIS: '20261112', NISN: '00911112', NAMA: 'Bela Sari', JK: 'P', KELAS: 'KELAS-TIDAK-ADA', USERNAME: 'bela.bad' },
        { NIS: '20261113', NISN: '00911113', NAMA: 'Hacker Admin', JK: 'L', KELAS: 'XII-TKJ-1', USERNAME: 'admin' },
        { NIS: '20261114', NISN: '00911114', NAMA: 'Hacker Guru', JK: 'L', KELAS: 'XII-TKJ-1', USERNAME: 'guru.a' },
        { NIS: '20261115', NISN: '00911115', NAMA: 'Citra Dewi', JK: 'P', KELAS: 'XII-TKJ-1', USERNAME: 'citra.tkj' }
      ]);

      // Step 1: Preview
      const preview = previewStudentImportFromBuffer(wbBuf, 'uji.xlsx', 'CREATE_ONLY');
      assert.equal(preview.totalRows, 5);
      assert.equal(preview.createCount, 2, 'Only Andi and Citra should be valid CREATE rows');
      assert.equal(preview.errorCount, 3, 'Invalid class, admin collision, and guru collision must be rejected');

      const badClassRow = preview.rows.find((r) => r.nis === '20261112');
      assert.equal(badClassRow?.action, 'ERROR');
      assert.equal(badClassRow?.resolvedClassId, null, 'Must NEVER fallback to classId=1');

      const adminCollisionRow = preview.rows.find((r) => r.nis === '20261113');
      assert.equal(adminCollisionRow?.action, 'ERROR');

      // Step 2: Commit with idempotency key
      const idemKey = 'idem-test-001';
      const commitRes = commitStudentImport(preview, {
        mode: 'CREATE_ONLY',
        actorUserId: 1,
        idempotencyKey: idemKey
      });
      assert.equal(commitRes.imported, 2);
      assert.equal(commitRes.failed, 3);
      assert.ok(commitRes.credentialBatch?.batchToken, 'Must issue one-time credential batch');
      assert.equal(commitRes.credentialBatch?.count, 2);

      // Verify neither created student has hardcoded 'Siswa2026!' and both require password change
      const andiUser = env.db.prepare("SELECT password_hash, salt, must_change_password FROM users WHERE username = 'andi.tkj'").get() as any;
      const citraUser = env.db.prepare("SELECT password_hash, salt, must_change_password FROM users WHERE username = 'citra.tkj'").get() as any;
      assert.ok(andiUser && citraUser);
      assert.equal(Number(andiUser.must_change_password), 1);
      assert.equal(Number(citraUser.must_change_password), 1);
      assert.equal(verifyPassword('Siswa2026!', andiUser.password_hash, andiUser.salt), false, 'Must NEVER use static Siswa2026!');
      assert.equal(verifyPassword('Siswa2026!', citraUser.password_hash, citraUser.salt), false, 'Must NEVER use static Siswa2026!');

      // Verify one-time credential batch is consumable ONCE, then purged from memory
      const firstConsume = consumeOneTimeCredentialBatch(commitRes.credentialBatch!.batchToken);
      assert.ok(firstConsume && firstConsume.records.length === 2);
      assert.notEqual(
        firstConsume.records[0].initialPassword,
        firstConsume.records[1].initialPassword,
        'Random passwords must be unique per student'
      );
      const secondConsume = consumeOneTimeCredentialBatch(commitRes.credentialBatch!.batchToken);
      assert.equal(secondConsume, null, 'One-time credential batch must return null on second consume');

      // Verify idempotency replay returns cached result without duplicating rows
      const replayRes = commitStudentImport(preview, {
        mode: 'CREATE_ONLY',
        actorUserId: 1,
        idempotencyKey: idemKey
      });
      assert.equal(replayRes.idempotentReplay, true);
      assert.equal(replayRes.imported, 2);

      // Verify UPSERT_EXISTING updates Andi's full_name cleanly without wiping password
      const upsertBuf = makeExcelBuffer([
        { NIS: '20261111', NISN: '00911111', NAMA: 'Andi Pratama Updated', JK: 'L', KELAS: 'XII-TKJ-1', USERNAME: 'andi.tkj' }
      ]);
      const upsertPreview = previewStudentImportFromBuffer(upsertBuf, 'upsert.xlsx', 'UPSERT_EXISTING');
      const upsertRes = commitStudentImport(upsertPreview, {
        mode: 'UPSERT_EXISTING',
        actorUserId: 1
      });
      assert.equal(upsertRes.updated, 1);
      const updatedStudent = env.db.prepare("SELECT full_name FROM students WHERE nis = '20261111'").get() as any;
      assert.equal(updatedStudent.full_name, 'Andi Pratama Updated');
    } finally {
      env.server.close();
    }
  });

  test('3. Question Bank Security & Professional Features: Stored XSS Sanitization, Duplicate, Ownership 403, Excel/Word/Manuscript Exports', async () => {
    const env = setupPopulatedEnv();
    try {
      // Stored XSS was sanitized at addQuestion time
      const storedQ = env.db.prepare('SELECT stimulus, question_text, discussion FROM questions WHERE id = ?').get(env.ids.questionAId) as any;
      assert.ok(!storedQ.stimulus.includes('<script'), 'Stimulus must be sanitized before persistence');
      assert.ok(!storedQ.question_text.includes('onerror'), 'Question text must strip onerror handler');
      assert.ok(!storedQ.discussion.includes('javascript:'), 'Discussion must strip javascript: URI');

      // Teacher A can duplicate own question
      const dupOwn = await apiReq(env.baseUrl, 'POST', `/api/questions/${env.ids.questionAId}/duplicate`, env.tokens.guruA);
      assert.equal(dupOwn.status, 201);
      assert.ok(dupOwn.data?.id || dupOwn.data?.question?.id);

      // Teacher B gets 403 attempting to duplicate Teacher A's question or export Teacher A's bank
      const dupForbidden = await apiReq(env.baseUrl, 'POST', `/api/questions/${env.ids.questionAId}/duplicate`, env.tokens.guruB);
      assert.equal(dupForbidden.status, 403);

      const expForbidden = await apiReq(env.baseUrl, 'GET', `/api/question-banks/${env.ids.bankAId}/export/excel`, env.tokens.guruB);
      assert.equal(expForbidden.status, 403);

      const msForbidden = await apiReq(env.baseUrl, 'GET', `/api/question-banks/${env.ids.bankAId}/print-manuscript`, env.tokens.guruB);
      assert.equal(msForbidden.status, 403);

      // Teacher A can fetch manuscript, Excel export, and Word export of own bank
      const msOwn = await apiReq(env.baseUrl, 'GET', `/api/question-banks/${env.ids.bankAId}/print-manuscript`, env.tokens.guruA);
      assert.equal(msOwn.status, 200);
      assert.equal(msOwn.data.questions.length, 2);

      const excelBuf = exportQuestionBankToExcelBuffer(env.ids.bankAId);
      assert.ok(Buffer.isBuffer(excelBuf) && excelBuf.length > 500);

      const wordBuf = await exportQuestionBankToWordBuffer(env.ids.bankAId);
      assert.ok(Buffer.isBuffer(wordBuf) && wordBuf.length > 500);
    } finally {
      env.server.close();
    }
  });

  test('4. Student Portal & Strict Server-Side Score Redaction + RBAC Isolation', async () => {
    const env = setupPopulatedEnv();
    try {
      // Student 1 profile includes room/seat assignment
      const profRes = await apiReq(env.baseUrl, 'GET', '/api/student/profile', env.tokens.siswa1);
      assert.equal(profRes.status, 200);
      assert.equal(profRes.data.nis, '20260001');
      assert.equal(profRes.data.participant_number, 'TKA-2026-0001');
      assert.equal(profRes.data.room_name, 'Lab Komputer 1');

      // Student 1 history MUST redact score for scheduleHiddenId (show_results = 0) and show score for scheduleReleasedId (show_results = 1)
      const histRes = await apiReq(env.baseUrl, 'GET', '/api/student/history', env.tokens.siswa1);
      assert.equal(histRes.status, 200);
      const history = (Array.isArray(histRes.data) ? histRes.data : histRes.data.history) as any[];
      assert.equal(history.length, 2);

      const hiddenItem = history.find((h) => h.exam_schedule_id === env.ids.scheduleHiddenId);
      assert.ok(hiddenItem);
      assert.equal(hiddenItem.result_status, 'MENUNGGU_RILIS');
      assert.equal(hiddenItem.total_score, null, 'Unreleased score MUST be null on the server');
      assert.equal(hiddenItem.pg_score, null, 'Unreleased pg_score MUST be null on the server');
      assert.equal(hiddenItem.is_passed, null, 'Unreleased is_passed MUST be null on the server');

      const releasedItem = history.find((h) => h.exam_schedule_id === env.ids.scheduleReleasedId);
      assert.ok(releasedItem);
      assert.equal(releasedItem.result_status, 'DIRILIS');
      assert.equal(releasedItem.total_score, 92);
      assert.equal(releasedItem.is_passed, true);

      // Student MUST get 403 on teacher/admin endpoints
      const forbiddenTeacher = await apiReq(env.baseUrl, 'GET', '/api/teacher/class-grades', env.tokens.siswa1);
      assert.equal(forbiddenTeacher.status, 403);
      const forbiddenSysInfo = await apiReq(env.baseUrl, 'GET', '/api/system/info', env.tokens.siswa1);
      assert.equal(forbiddenSysInfo.status, 403);
    } finally {
      env.server.close();
    }
  });

  test('5. Teacher Portal: Scoped Class Grades, Remedial Filter, Formula-Safe Excel Export & Operational Print Endpoints', async () => {
    const env = setupPopulatedEnv();
    try {
      // Teacher A sees their own schedule grades (2 students: 92 Lulus & 60 Remedial)
      const gradesA = await apiReq(env.baseUrl, 'GET', `/api/teacher/class-grades?scheduleId=${env.ids.scheduleReleasedId}`, env.tokens.guruA);
      assert.equal(gradesA.status, 200);
      assert.equal(gradesA.data.summary.totalStudents, 2);
      assert.equal(gradesA.data.summary.passedStudents, 1);
      assert.equal(gradesA.data.summary.remedialStudents, 1);

      // Remedial filter returns only Siswa 2 (score 60 < KKM 75)
      const remedialOnly = await apiReq(env.baseUrl, 'GET', `/api/teacher/class-grades?scheduleId=${env.ids.scheduleReleasedId}&onlyRemedial=true`, env.tokens.guruA);
      assert.equal(remedialOnly.status, 200);
      assert.equal(remedialOnly.data.rows.length, 1);
      assert.equal(remedialOnly.data.rows[0].nis, '20260002');

      // Teacher B has no schedules on Bank A -> gets 0 rows (strict teacher scoping)
      const gradesB = await apiReq(env.baseUrl, 'GET', '/api/teacher/class-grades', env.tokens.guruB);
      assert.equal(gradesB.status, 200);
      assert.equal(gradesB.data.rows.length, 0);

      // Teacher A Excel export neutralizes '=CMD()Evil' student name!
      const exportRes = await apiReq(env.baseUrl, 'GET', `/api/teacher/class-grades/export?scheduleId=${env.ids.scheduleReleasedId}`, env.tokens.guruA);
      assert.equal(exportRes.status, 200);
      assert.ok(exportRes.buffer && exportRes.buffer.length > 500);
      const parsedWb = readSpreadsheetWorkbook(exportRes.buffer);
      const rows = parsedWb.sheets[parsedWb.sheetNames[0]].rows as Array<Record<string, unknown>>;
      const evilRow = rows.find((r) => String(r['NIS']) === '20260002');
      assert.ok(evilRow);
      assert.equal(evilRow['Nama Peserta Didik'], `'=CMD()Evil`, 'Exported Excel cell must neutralize formula trigger');

      // Operational Print endpoints (Admin & Operator allowed, Peserta forbidden)
      const rosterAdmin = await apiReq(env.baseUrl, 'GET', '/api/print/room-supervisors', env.tokens.admin);
      assert.equal(rosterAdmin.status, 200);
      assert.ok(Array.isArray(rosterAdmin.data.rooms));

      const execSummary = await apiReq(env.baseUrl, 'GET', '/api/print/exam-execution-summary', env.tokens.operator);
      assert.equal(execSummary.status, 200);
      assert.ok(Array.isArray(execSummary.data.schedules));

      const execForbidden = await apiReq(env.baseUrl, 'GET', '/api/print/exam-execution-summary', env.tokens.siswa1);
      assert.equal(execForbidden.status, 403);
    } finally {
      env.server.close();
    }
  });

  test('6. Commercial First-Run Setup Wizard & Production System Info Endpoint', async () => {
    const fresh = setupFreshEmptyDb();
    try {
      // Fresh DB without admin reports setupRequired: true
      const statusBefore = await apiReq(fresh.baseUrl, 'GET', '/api/setup/status');
      assert.equal(statusBefore.status, 200);
      assert.equal(statusBefore.data.setupRequired, true);
      assert.equal(statusBefore.data.appVersion, APP_VERSION);

      // Weak password rejected
      const weakRes = await apiReq(fresh.baseUrl, 'POST', '/api/setup/initialize', undefined, {
        school_name: 'SMK Nusantara Mandiri',
        npsn: '20500099',
        admin_username: 'admin.smk',
        admin_full_name: 'Kepala Lab CBT',
        admin_password: '123'
      });
      assert.equal(weakRes.status, 400);

      // Valid commercial setup succeeds
      const okRes = await apiReq(fresh.baseUrl, 'POST', '/api/setup/initialize', undefined, {
        school_name: 'SMK Nusantara Mandiri',
        npsn: '20500099',
        application_name: 'CBT SMK NUSANTARA',
        application_short_name: 'CBT NUSANTARA',
        academic_year: '2026/2027',
        semester: 'Ganjil',
        admin_username: 'admin.smk',
        admin_full_name: 'Kepala Lab CBT',
        admin_password: 'Nusantara2026!'
      });
      assert.equal(okRes.status, 201);
      assert.equal(okRes.data.success, true);

      // Setup status is now permanently locked
      const statusAfter = getSetupStatus();
      assert.equal(statusAfter.setupRequired, false);
      assert.equal(statusAfter.schoolName, 'SMK Nusantara Mandiri');

      // Second setup attempt MUST fail with 403 (permanent lock)
      const secondAttempt = await apiReq(fresh.baseUrl, 'POST', '/api/setup/initialize', undefined, {
        school_name: 'SMK Takeover',
        admin_username: 'eviladmin',
        admin_full_name: 'Attacker',
        admin_password: 'Attacker2026!'
      });
      assert.equal(secondAttempt.status, 403);

      // Newly created admin can log in and query /api/system/info
      const loginRes = await apiReq(fresh.baseUrl, 'POST', '/api/auth/login', undefined, {
        username: 'admin.smk',
        password: 'Nusantara2026!'
      });
      assert.equal(loginRes.status, 200);
      assert.ok(loginRes.data.token);

      const sysInfoRes = await apiReq(fresh.baseUrl, 'GET', '/api/system/info', loginRes.data.token);
      assert.equal(sysInfoRes.status, 200);
      assert.equal(sysInfoRes.data.appVersion, '9.3.0');
      assert.equal(sysInfoRes.data.productVersion, '1.0.0');
      assert.equal(sysInfoRes.data.dbIntegrity, 'ok');
      assert.equal(sysInfoRes.data.schemaCompatible, true);

      const directInfo = getSystemInfo();
      assert.equal(directInfo.adminCount, 1);
    } finally {
      fresh.server.close();
    }
  });
});
