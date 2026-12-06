import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { readSpreadsheetWorkbook } from '../services/spreadsheetEngine.js';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import { apiRouter } from '../routes/api.js';
import * as authService from '../services/authService.js';
import * as academicService from '../services/academicService.js';
import * as questionBankService from '../services/questionBankService.js';
import * as importExportService from '../services/importExportService.js';

const testEnv = createIsolatedTestEnv('phase5_8_workspace', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

describe('PHASE 5.8 — BANK SOAL TKA MANAGEMENT, MONITORING & WORKSPACE GURU', () => {
  let db: ReturnType<typeof getDatabase>;
  const ts = Date.now();
  let server: http.Server;
  let baseUrl = '';

  let adminToken = '';
  let operatorToken = '';
  let guruAToken = '';
  let guruBToken = '';
  let pengawasToken = '';
  let pesertaToken = '';

  let adminUserId = 0;
  let teacherAId = 0;
  let teacherBId = 0;

  let deptTkjId = 0;
  let deptDkvId = 0;
  let classXTkjId = 0;
  let classXITkjId = 0;
  let classXIITkjId = 0;
  let classXDkvId = 0;
  let activeYearId = 0;

  let subjectTkjAId = 0;
  let subjectTkjBId = 0;
  let bankGuruAId = 0;
  let legacyBankId = 0;

  async function apiRequest(
    method: string,
    path: string,
    token: string,
    body?: unknown
  ): Promise<{ status: number; data: any; buffer?: Buffer }> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      return { status: res.status, data };
    }
    const arr = await res.arrayBuffer();
    return { status: res.status, data: null, buffer: Buffer.from(arr) };
  }

  before(async () => {
    db = getDatabase();
    runMigrations(db);
    runSeeders(db);

    const app = express();
    app.use(express.json({ limit: '10mb' }));
    app.use('/api', apiRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}/api`;
        resolve();
      });
    });

    // Ensure two distinct departments
    const existingDepts = academicService.getAllDepartments() as Array<{ id: number; code: string }>;
    deptTkjId = existingDepts.find((d) => d.code === 'TKJ')?.id || existingDepts[0].id;
    const dkvDept =
      existingDepts.find((d) => d.code === `DKV58_${ts}`) ||
      (academicService.createDepartment({
        code: `DKV_${String(ts).slice(-4)}`,
        name: `Desain Komunikasi Visual ${ts}`,
        description: 'Jurusan DKV Uji Phase 5.8'
      }) as { id: number });
    deptDkvId = dkvDept.id;

    // Ensure academic year exists
    const years = academicService.getAllAcademicYears();
    activeYearId = Number(years.find((y) => Number(y.is_active) === 1)?.id ?? years[0].id);

    // Ensure X, XI, XII classes for TKJ and X for DKV
    const clsX = academicService.createClass({
      code: `X-TKJ-${String(ts).slice(-4)}`,
      name: `X TKJ ${String(ts).slice(-4)}`,
      department_id: deptTkjId,
      level: 'X',
      academic_year_id: activeYearId
    }) as { id: number };
    const clsXI = academicService.createClass({
      code: `XI-TKJ-${String(ts).slice(-4)}`,
      name: `XI TKJ ${String(ts).slice(-4)}`,
      department_id: deptTkjId,
      level: 'XI',
      academic_year_id: activeYearId
    }) as { id: number };
    const clsXII = academicService.createClass({
      code: `XII-TKJ-${String(ts).slice(-4)}`,
      name: `XII TKJ ${String(ts).slice(-4)}`,
      department_id: deptTkjId,
      level: 'XII',
      academic_year_id: activeYearId
    }) as { id: number };
    const clsXDkv = academicService.createClass({
      code: `X-DKV-${String(ts).slice(-4)}`,
      name: `X DKV ${String(ts).slice(-4)}`,
      department_id: deptDkvId,
      level: 'X',
      academic_year_id: activeYearId
    }) as { id: number };

    classXTkjId = clsX.id;
    classXITkjId = clsXI.id;
    classXIITkjId = clsXII.id;
    classXDkvId = clsXDkv.id;

    // Create Guru A & Guru B
    const tA = academicService.createTeacher({
      username: `guru_a_${ts}`,
      password: 'Password123!',
      full_name: `Guru A Phase58 ${ts}`,
      nip: `19880101${String(ts).slice(-6)}`
    }) as { id: number; user_id: number };
    const tB = academicService.createTeacher({
      username: `guru_b_${ts}`,
      password: 'Password123!',
      full_name: `Guru B Phase58 ${ts}`,
      nip: `19890101${String(ts).slice(-6)}`
    }) as { id: number; user_id: number };
    teacherAId = tA.id;
    teacherBId = tB.id;

    // Create subjects assigned to Guru A (TKJ) and Guru B (DKV)
    const subA = academicService.createSubject({
      code: `TJKT_A_${String(ts).slice(-5)}`,
      name: `Dasar Teknik Jaringan ${ts}`,
      department_id: deptTkjId,
      level: 'X',
      group_type: 'Kejuruan',
      teacher_id: teacherAId
    }) as { id: number };
    const subB = academicService.createSubject({
      code: `DKV_B_${String(ts).slice(-5)}`,
      name: `Desain Grafis DKV ${ts}`,
      department_id: deptDkvId,
      level: 'X',
      group_type: 'Kejuruan',
      teacher_id: teacherBId
    }) as { id: number };
    subjectTkjAId = subA.id;
    subjectTkjBId = subB.id;

    // Create sessions for every RBAC role
    const adminRow = db.prepare("SELECT u.id, u.username, u.full_name, u.role_id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'admin' LIMIT 1").get() as any;
    const operatorRow = db.prepare("SELECT u.id, u.username, u.full_name, u.role_id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'operator' LIMIT 1").get() as any;
    const pengawasRow = db.prepare("SELECT u.id, u.username, u.full_name, u.role_id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'pengawas' LIMIT 1").get() as any;
    const pesertaRow = db.prepare("SELECT u.id, u.username, u.full_name, u.role_id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'peserta' LIMIT 1").get() as any;
    const guruARow = db.prepare('SELECT id, username, full_name, role_id FROM users WHERE id = ?').get(tA.user_id) as any;
    const guruBRow = db.prepare('SELECT id, username, full_name, role_id FROM users WHERE id = ?').get(tB.user_id) as any;

    adminUserId = adminRow.id;
    adminToken = authService.createSession(adminRow).token;
    operatorToken = authService.createSession(operatorRow).token;
    guruAToken = authService.createSession(guruARow).token;
    guruBToken = authService.createSession(guruBRow).token;
    pengawasToken = authService.createSession(pengawasRow).token;
    pesertaToken = authService.createSession(pesertaRow).token;
  });

  after(() => {
    server?.close();
    testEnv.cleanup();
  });

  test('1. Migration v4 schema columns & academic years endpoint work cleanly', async () => {
    const cols = db.prepare("PRAGMA table_info('question_banks')").all() as Array<{ name: string }>;
    const colSet = new Set(cols.map((c) => c.name));
    for (const reqCol of [
      'academic_year_id',
      'department_id',
      'class_id',
      'target_questions',
      'compilation_status',
      'submitted_at',
      'reviewed_at',
      'reviewed_by',
      'revision_notes'
    ]) {
      assert.ok(colSet.has(reqCol), `Column ${reqCol} must exist on question_banks`);
    }

    const qCols = db.prepare("PRAGMA table_info('questions')").all() as Array<{ name: string }>;
    assert.ok(qCols.some((c) => c.name === 'media_url'), 'Column media_url must exist on questions');

    const res = await apiRequest('GET', '/academic-years', guruAToken);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.data) && res.data.length > 0);
  });

  test('2. Grouping by academic year, class (X/XI/XII), department, mapel, teacher & anti-mixing validation', () => {
    // Same subject grouped cleanly for Class X, XI, XII within TKJ
    const bX = questionBankService.createQuestionBank(
      {
        code: `BNK-X-${ts}`,
        title: `Bank TKJ Kelas X ${ts}`,
        subject_id: subjectTkjAId,
        academic_year_id: activeYearId,
        department_id: deptTkjId,
        class_id: classXTkjId,
        level: 'X',
        target_questions: 5
      },
      { roleName: 'guru', teacherId: teacherAId }
    );
    bankGuruAId = bX.id;
    assert.equal(bX.level, 'X');
    assert.equal(bX.department_id, deptTkjId);
    assert.equal(bX.class_id, classXTkjId);
    assert.equal(bX.teacher_id, teacherAId);
    assert.equal(bX.compilation_status, 'BELUM_MULAI');

    const bXI = questionBankService.createQuestionBank({
      code: `BNK-XI-${ts}`,
      title: `Bank TKJ Kelas XI ${ts}`,
      subject_id: subjectTkjAId,
      academic_year_id: activeYearId,
      department_id: deptTkjId,
      class_id: classXITkjId,
      level: 'XI',
      teacher_id: teacherAId
    });
    const bXII = questionBankService.createQuestionBank({
      code: `BNK-XII-${ts}`,
      title: `Bank TKJ Kelas XII ${ts}`,
      subject_id: subjectTkjAId,
      academic_year_id: activeYearId,
      department_id: deptTkjId,
      class_id: classXIITkjId,
      level: 'XII',
      teacher_id: teacherAId
    });
    assert.equal(bXI.level, 'XI');
    assert.equal(bXII.level, 'XII');

    // Cross-department mixing MUST fail (TKJ subject assigned to DKV class/department)
    assert.throws(() => {
      questionBankService.createQuestionBank({
        code: `BNK-MIX-DEPT-${ts}`,
        title: 'Mixed Dept Fail',
        subject_id: subjectTkjAId,
        department_id: deptDkvId,
        class_id: classXDkvId,
        level: 'X'
      });
    }, /Jurusan tidak cocok|terdaftar untuk jurusan lain/);

    // Cross-level class mismatch MUST fail (level XII selected with class X-TKJ)
    assert.throws(() => {
      questionBankService.createQuestionBank({
        code: `BNK-MIX-LVL-${ts}`,
        title: 'Mixed Level Fail',
        subject_id: subjectTkjAId,
        department_id: deptTkjId,
        class_id: classXTkjId,
        level: 'XII'
      });
    }, /Tingkat kelas tidak cocok/);

    // Guru A trying to create bank for Guru B's subject MUST fail
    assert.throws(() => {
      questionBankService.createQuestionBank(
        {
          code: `BNK-CROSS-GURU-${ts}`,
          title: 'Cross Teacher Fail',
          subject_id: subjectTkjBId,
          level: 'X'
        },
        { roleName: 'guru', teacherId: teacherAId }
      );
    }, /Akses ditolak/);
  });

  test('3. Legacy unmapped bank preservation & gradual mapping without losing questions', () => {
    const res = db
      .prepare(`
        INSERT INTO question_banks (code, title, subject_id, teacher_id, level, kkm, target_questions, compilation_status)
        VALUES (?, ?, ?, NULL, 'XII', 75, 40, 'SEDANG_DIKERJAKAN')
      `)
      .run(`BNK-LEGACY-${ts}`, `Bank Soal Legacy ${ts}`, subjectTkjAId);
    legacyBankId = Number(res.lastInsertRowid);

    const legacyQ = questionBankService.addQuestionToBank({
      question_bank_id: legacyBankId,
      question_type: 1,
      question_text: 'Pertanyaan legacy yang harus dipertahankan.',
      answer_key: 'A',
      points: 2,
      options: [
        { option_label: 'A', option_text: 'Opsi Benar', is_correct: 1, sort_order: 1 },
        { option_label: 'B', option_text: 'Opsi Salah 1', is_correct: 0, sort_order: 2 },
        { option_label: 'C', option_text: 'Opsi Salah 2', is_correct: 0, sort_order: 3 }
      ]
    });
    assert.ok(legacyQ.id > 0);

    const unmappedList = questionBankService.getAllQuestionBanks({ onlyUnmapped: true });
    const foundLegacy = unmappedList.find((b) => b.id === legacyBankId);
    assert.ok(foundLegacy, 'Legacy unmapped bank must appear in onlyUnmapped filter');
    assert.equal(foundLegacy?.needs_mapping, true);

    // Admin maps the legacy bank cleanly
    const mapped = questionBankService.updateQuestionBank(legacyBankId, {
      academic_year_id: activeYearId,
      department_id: deptTkjId,
      class_id: classXIITkjId,
      level: 'XII',
      teacher_id: teacherAId
    });
    assert.equal(mapped.needs_mapping, false);
    assert.equal(mapped.department_id, deptTkjId);
    assert.equal(mapped.question_count, 1, 'Existing legacy questions must remain intact after mapping');
  });

  test('4. CRUD 5 assessment types, media_url, updated_at, validation stats & scoring compatibility', async () => {
    // Admin updates target for bankGuruAId to 5
    const targetRes = await apiRequest('PUT', `/question-banks/${bankGuruAId}/target`, adminToken, {
      targetQuestions: 5
    });
    assert.equal(targetRes.status, 200);
    assert.equal(targetRes.data.target_questions, 5);

    // 1. PG (Type 1) via Guru A API with media_url
    const q1Res = await apiRequest('POST', `/question-banks/${bankGuruAId}/questions`, guruAToken, {
      question_type: 1,
      stimulus: 'Topologi bintang menggunakan switch terpusat.',
      question_text: 'Perangkat penghubung utama topologi star adalah?',
      answer_key: 'B',
      discussion: 'Switch menghubungkan seluruh node pada topologi star.',
      difficulty: 2,
      points: 2,
      media_url: 'https://example.com/topologi-star.png',
      options: [
        { option_label: 'A', option_text: 'Repeater', is_correct: 0, sort_order: 1 },
        { option_label: 'B', option_text: 'Switch', is_correct: 1, sort_order: 2 },
        { option_label: 'C', option_text: 'Bridge', is_correct: 0, sort_order: 3 },
        { option_label: 'D', option_text: 'Modem', is_correct: 0, sort_order: 4 }
      ]
    });
    assert.equal(q1Res.status, 200);
    const q1Id = q1Res.data.id;

    // 2. PGK (Type 2) - JSON array ["A", "C"]
    const q2Res = await apiRequest('POST', `/question-banks/${bankGuruAId}/questions`, guruAToken, {
      question_type: 2,
      question_text: 'Pilih dua protokol layer Transport TCP/IP!',
      answer_key: JSON.stringify(['A', 'C']),
      difficulty: 3,
      points: 4,
      options: [
        { option_label: 'A', option_text: 'TCP', is_correct: 1, sort_order: 1 },
        { option_label: 'B', option_text: 'HTTP', is_correct: 0, sort_order: 2 },
        { option_label: 'C', option_text: 'UDP', is_correct: 1, sort_order: 3 },
        { option_label: 'D', option_text: 'ARP', is_correct: 0, sort_order: 4 }
      ]
    });
    assert.equal(q2Res.status, 200);

    // 3. Menjodohkan (Type 3) - JSON { pairs }
    const q3Res = await apiRequest('POST', `/question-banks/${bankGuruAId}/questions`, guruAToken, {
      question_type: 3,
      question_text: 'Pasangkan port standar dengan layanannya!',
      answer_key: JSON.stringify({
        pairs: [
          { premise: 'Port 80', target: 'HTTP' },
          { premise: 'Port 443', target: 'HTTPS' },
          { premise: 'Port 22', target: 'SSH' }
        ]
      }),
      difficulty: 3,
      points: 6,
      options: []
    });
    assert.equal(q3Res.status, 200);

    // 4. Isian Singkat (Type 4)
    const q4Res = await apiRequest('POST', `/question-banks/${bankGuruAId}/questions`, guruAToken, {
      question_type: 4,
      question_text: 'Berapa bit panjang alamat IPv4?',
      answer_key: JSON.stringify({ accepted: ['32', '32 bit'] }),
      difficulty: 1,
      points: 2,
      options: []
    });
    assert.equal(q4Res.status, 200);

    // 5. Esai (Type 5)
    const q5Res = await apiRequest('POST', `/question-banks/${bankGuruAId}/questions`, guruAToken, {
      question_type: 5,
      question_text: 'Jelaskan perbedaan fungsi router dan switch manageable!',
      answer_key: 'Router bekerja pada Layer 3 (IP routing antar subnet), sedangkan Switch Manageable pada Layer 2/VLAN.',
      difficulty: 4,
      points: 10,
      options: []
    });
    assert.equal(q5Res.status, 200);

    // Edit Q1 & verify media_url and updated_at update
    const beforeRow = db.prepare('SELECT updated_at FROM questions WHERE id = ?').get(q1Id) as { updated_at: string };
    const updRes = await apiRequest('PUT', `/questions/${q1Id}`, guruAToken, {
      question_type: 1,
      stimulus: 'Topologi star terkini menggunakan gigabit switch.',
      question_text: 'Perangkat pusat pada topologi star modern adalah?',
      answer_key: 'B',
      discussion: 'Diperbarui oleh guru.',
      difficulty: 2,
      points: 3,
      media_url: 'https://example.com/updated-star.png',
      options: [
        { option_label: 'A', option_text: 'Repeater', is_correct: 0, sort_order: 1 },
        { option_label: 'B', option_text: 'Gigabit Switch', is_correct: 1, sort_order: 2 },
        { option_label: 'C', option_text: 'Hub', is_correct: 0, sort_order: 3 }
      ]
    });
    assert.equal(updRes.status, 200);
    const afterRow = db.prepare('SELECT media_url, updated_at, points FROM questions WHERE id = ?').get(q1Id) as any;
    assert.equal(afterRow.media_url, 'https://example.com/updated-star.png');
    assert.equal(afterRow.points, 3);
    assert.ok(afterRow.updated_at >= beforeRow.updated_at);

    // Add a temporary 6th invalid question & delete it to test deletion + validation stats
    const tempQ = questionBankService.addQuestionToBank({
      question_bank_id: bankGuruAId,
      question_type: 1,
      question_text: '   ',
      answer_key: '',
      points: 1,
      options: []
    });
    let fetched = questionBankService.getQuestionBankById(bankGuruAId)!;
    assert.equal(fetched.bank.invalid_question_count, 1);
    assert.equal(fetched.bank.valid_question_count, 5);

    const delRes = await apiRequest('DELETE', `/questions/${tempQ.id}`, guruAToken);
    assert.equal(delRes.status, 200);

    fetched = questionBankService.getQuestionBankById(bankGuruAId)!;
    assert.equal(fetched.bank.question_count, 5);
    assert.equal(fetched.bank.valid_question_count, 5);
    assert.equal(fetched.bank.progress_percent, 100);
    // CRITICAL RULE: reaching 100% does NOT auto-mark SELESAI
    assert.equal(fetched.bank.compilation_status, 'SEDANG_DIKERJAKAN');
  });

  test('5. Excel & Word import sync question_options.is_correct, totals, and BELUM_MULAI -> SEDANG_DIKERJAKAN', async () => {
    const bankImport = questionBankService.createQuestionBank({
      code: `BNK-IMP-${ts}`,
      title: `Bank Import Sync ${ts}`,
      subject_id: subjectTkjAId,
      academic_year_id: activeYearId,
      department_id: deptTkjId,
      class_id: classXITkjId,
      level: 'XI',
      teacher_id: teacherAId,
      target_questions: 10
    });
    assert.equal(bankImport.compilation_status, 'BELUM_MULAI');

    const excelBuf = importExportService.generateQuestionBankExcelTemplate();
    const excelParsed = importExportService.parseQuestionsFromExcelBuffer(excelBuf);
    assert.ok(excelParsed.validCount >= 5);

    const excelRes = importExportService.importParsedQuestionsToBank(bankImport.id, excelParsed.questions);
    assert.ok(excelRes.imported >= 5);

    const wordBuf = await importExportService.generateQuestionBankWordTemplate();
    const wp = await importExportService.parseQuestionsFromWordBuffer(wordBuf);
    assert.ok(wp.validCount > 0, 'Word template should parse valid questions');
    importExportService.importParsedQuestionsToBank(bankImport.id, wp.questions);

    const afterImport = questionBankService.getQuestionBankById(bankImport.id)!;
    assert.equal(afterImport.bank.compilation_status, 'SEDANG_DIKERJAKAN');
    assert.ok(afterImport.bank.valid_question_count >= 5);
    // Verify PG question_options.is_correct was set
    const pgQ = afterImport.questions.find((q) => q.question_type === 1);
    assert.ok(pgQ);
    assert.ok(pgQ.options.some((o: any) => o.is_correct === 1), 'Imported PG options must have is_correct=1 on answer key');
  });

  test('6. Submission & Admin Review Workflow (Submit -> Lock -> Revise -> Unlock -> Resubmit -> Approve -> Reopen)', async () => {
    // A. Create under-target bank & verify submission is blocked
    const smallBank = questionBankService.createQuestionBank({
      code: `BNK-UNDER-${ts}`,
      title: `Bank Belum Capai Target ${ts}`,
      subject_id: subjectTkjAId,
      department_id: deptTkjId,
      class_id: classXTkjId,
      level: 'X',
      teacher_id: teacherAId,
      target_questions: 10
    });
    const underSubmitRes = await apiRequest('POST', `/question-banks/${smallBank.id}/submit`, guruAToken);
    assert.equal(underSubmitRes.status, 400);

    // B. Submit bankGuruAId (which has 5/5 valid = 100%)
    const submitRes = await apiRequest('POST', `/question-banks/${bankGuruAId}/submit`, guruAToken);
    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.data.compilation_status, 'MENUNGGU_PEMERIKSAAN');

    // Verify Guru A is LOCKED from editing/adding while MENUNGGU_PEMERIKSAAN
    const lockedAddRes = await apiRequest('POST', `/question-banks/${bankGuruAId}/questions`, guruAToken, {
      question_type: 1,
      question_text: 'Tidak boleh masuk saat terkunci',
      answer_key: 'A',
      points: 1,
      options: [
        { option_label: 'A', option_text: '1', is_correct: 1, sort_order: 1 },
        { option_label: 'B', option_text: '2', is_correct: 0, sort_order: 2 },
        { option_label: 'C', option_text: '3', is_correct: 0, sort_order: 3 }
      ]
    });
    assert.equal(lockedAddRes.status, 403);

    // C. Admin requests revision with notes
    const reviseRes = await apiRequest('POST', `/question-banks/${bankGuruAId}/revise`, adminToken, {
      notes: 'Mohon lengkapi stimulus pada soal nomor 3 dengan diagram port.'
    });
    assert.equal(reviseRes.status, 200);
    assert.equal(reviseRes.data.compilation_status, 'PERLU_REVISI');
    assert.match(reviseRes.data.revision_notes, /diagram port/);

    // Verify Guru A is UNLOCKED on PERLU_REVISI
    const unlockedAddRes = await apiRequest('POST', `/question-banks/${bankGuruAId}/questions`, guruAToken, {
      question_type: 1,
      question_text: 'Soal tambahan setelah revisi Admin?',
      answer_key: 'A',
      points: 2,
      options: [
        { option_label: 'A', option_text: 'Ya', is_correct: 1, sort_order: 1 },
        { option_label: 'B', option_text: 'Tidak', is_correct: 0, sort_order: 2 },
        { option_label: 'C', option_text: 'Mungkin', is_correct: 0, sort_order: 3 }
      ]
    });
    assert.equal(unlockedAddRes.status, 200);

    // D. Resubmit -> Admin Approves (SELESAI)
    const resubmitRes = await apiRequest('POST', `/question-banks/${bankGuruAId}/submit`, guruAToken);
    assert.equal(resubmitRes.status, 200);

    const approveRes = await apiRequest('POST', `/question-banks/${bankGuruAId}/approve`, adminToken, {
      notes: 'Butir soal terverifikasi lengkap dan layak diujikan.'
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.compilation_status, 'SELESAI');
    assert.equal(approveRes.data.reviewed_by, adminUserId);

    // Verify Guru A is LOCKED when SELESAI
    const lockedDoneRes = await apiRequest('POST', `/question-banks/${bankGuruAId}/questions`, guruAToken, {
      question_type: 4,
      question_text: 'Coba edit saat selesai',
      answer_key: 'X',
      points: 1
    });
    assert.equal(lockedDoneRes.status, 403);

    // E. Admin Reopens -> UNLOCKED back to SEDANG_DIKERJAKAN
    const reopenRes = await apiRequest('POST', `/question-banks/${bankGuruAId}/reopen`, adminToken, {
      notes: 'Buka kembali untuk penambahan soal cadangan.'
    });
    assert.equal(reopenRes.status, 200);
    assert.equal(reopenRes.data.compilation_status, 'SEDANG_DIKERJAKAN');

    // Verify Audit Logs recorded all workflow actions
    const logs = db
      .prepare(
        `SELECT action FROM audit_logs WHERE module = 'BankSoal' AND details LIKE ? ORDER BY id DESC`
      )
      .all(`%#${bankGuruAId}%`) as Array<{ action: string }>;
    const actions = new Set(logs.map((l) => l.action));
    assert.ok(actions.has('SET_BANK_TARGET'));
    assert.ok(actions.has('SUBMIT_BANK_REVIEW'));
    assert.ok(actions.has('REQUEST_BANK_REVISION'));
    assert.ok(actions.has('APPROVE_BANK_COMPILATION'));
    assert.ok(actions.has('REOPEN_BANK_COMPILATION'));
  });

  test('7. Admin & Operator Monitoring Dashboard stats, cascading filters & Excel export', async () => {
    // Admin gets full monitoring
    const monAdmin = await apiRequest(
      'GET',
      `/question-banks/monitoring?departmentId=${deptTkjId}&subjectId=${subjectTkjAId}`,
      adminToken
    );
    assert.equal(monAdmin.status, 200);
    assert.ok(monAdmin.data.summary.totalBanks >= 4);
    assert.ok(monAdmin.data.summary.totalAssignedTeachers >= 1);
    assert.ok(monAdmin.data.summary.totalQuestions >= 5);
    assert.ok(monAdmin.data.rows.every((r: any) => r.department_id === deptTkjId));

    // Operator can also access monitoring & export
    const monOp = await apiRequest('GET', `/question-banks/monitoring`, operatorToken);
    assert.equal(monOp.status, 200);

    const exportRes = await apiRequest('GET', `/question-banks/monitoring/export?departmentId=${deptTkjId}`, operatorToken);
    assert.equal(exportRes.status, 200);
    assert.ok(exportRes.buffer && exportRes.buffer.length > 0);
    const wb = readSpreadsheetWorkbook(exportRes.buffer);
    assert.ok(wb.sheetNames.includes('Monitoring Penyusunan Soal'));
    const sheetRows = wb.sheets['Monitoring Penyusunan Soal'].rows;
    assert.ok(sheetRows.length >= 1);
  });

  test('8. Strict RBAC Enforcement (Guru isolation, Operator admin-only restrictions, Pengawas/Peserta blocked)', async () => {
    // Create a bank belonging exclusively to Guru B
    const bankB = questionBankService.createQuestionBank({
      code: `BNK-GURUB-${ts}`,
      title: `Bank Eksklusif Guru B ${ts}`,
      subject_id: subjectTkjBId,
      department_id: deptDkvId,
      class_id: classXDkvId,
      level: 'X',
      teacher_id: teacherBId,
      target_questions: 5
    });

    // 1. Guru A list MUST only contain Guru A's banks, never Guru B's bank
    const listGuruA = await apiRequest('GET', '/question-banks', guruAToken);
    assert.equal(listGuruA.status, 200);
    assert.ok(!listGuruA.data.some((b: any) => b.id === bankB.id), 'Guru A must NOT see Guru B bank');

    // 2. Guru A cannot view, add question, or submit Guru B's bank
    assert.equal((await apiRequest('GET', `/question-banks/${bankB.id}`, guruAToken)).status, 403);
    assert.equal(
      (
        await apiRequest('POST', `/question-banks/${bankB.id}/questions`, guruAToken, {
          question_type: 1,
          question_text: 'Akses ilegal',
          answer_key: 'A',
          points: 1,
          options: [
            { option_label: 'A', option_text: '1', is_correct: 1, sort_order: 1 },
            { option_label: 'B', option_text: '2', is_correct: 0, sort_order: 2 },
            { option_label: 'C', option_text: '3', is_correct: 0, sort_order: 3 }
          ]
        })
      ).status,
      403
    );
    assert.equal((await apiRequest('POST', `/question-banks/${bankB.id}/submit`, guruAToken)).status, 403);

    // 3. Guru & Operator cannot call Admin-only target/approve/revise/reopen endpoints
    assert.equal(
      (await apiRequest('PUT', `/question-banks/${bankGuruAId}/target`, guruAToken, { targetQuestions: 2 })).status,
      403
    );
    assert.equal(
      (await apiRequest('PUT', `/question-banks/${bankGuruAId}/target`, operatorToken, { targetQuestions: 2 })).status,
      403
    );
    assert.equal((await apiRequest('POST', `/question-banks/${bankGuruAId}/approve`, operatorToken)).status, 403);
    assert.equal(
      (await apiRequest('POST', `/question-banks/${bankGuruAId}/revise`, operatorToken, { notes: 'X' })).status,
      403
    );
    assert.equal((await apiRequest('POST', `/question-banks/${bankGuruAId}/reopen`, guruAToken)).status, 403);

    // 4. Guru cannot access monitoring dashboard or export
    assert.equal((await apiRequest('GET', '/question-banks/monitoring', guruAToken)).status, 403);
    assert.equal((await apiRequest('GET', '/question-banks/monitoring/export', guruAToken)).status, 403);

    // 5. Pengawas & Peserta blocked across all Question Bank endpoints
    for (const token of [pengawasToken, pesertaToken]) {
      assert.equal((await apiRequest('GET', '/question-banks', token)).status, 403);
      assert.equal((await apiRequest('GET', `/question-banks/${bankGuruAId}`, token)).status, 403);
      assert.equal((await apiRequest('GET', '/question-banks/monitoring', token)).status, 403);
      assert.equal((await apiRequest('POST', '/question-banks', token, {})).status, 403);
    }
  });
});
