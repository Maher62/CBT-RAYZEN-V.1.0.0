import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';

// Set isolated database & backup directory BEFORE dynamically importing connection/migrations/routes
const testEnv = createIsolatedTestEnv('phase6_e2e_load', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

interface HttpResponse<T = any> {
  status: number;
  data: T;
  text: string;
  durationMs: number;
}

async function httpReq<T = any>(
  baseUrl: string,
  endpoint: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<HttpResponse<T>> {
  const start = performance.now();
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  const durationMs = performance.now() - start;
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, text, durationMs };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

describe('Phase 6 — Integrated Exam Management HTTP E2E & Load Test', () => {
  let server: http.Server;
  let baseUrl = '';
  let dbModule: typeof import('../db/connection.js');
  let authModule: typeof import('../services/authService.js');

  // Shared test tokens and IDs across checkpoints
  let adminToken = '';
  let pengawasToken = '';
  let guruTkjToken = '';
  let siswa1Token = '';
  let siswa2Token = '';
  let siswaRplToken = '';

  let testBankId = 0;
  let q1PgId = 0;
  let q2PgkId = 0;
  let q3MatchId = 0;
  let q4ShortId = 0;
  let q5EssayId = 0;

  let testPackageId = 0;
  let testScheduleId = 0;
  let testScheduleToken = '';
  let siswa1SessionId = 0;
  let siswa1SessionToken = '';
  let exportedBackupJson = '';

  before(async () => {
    dbModule = await import('../db/connection.js');
    const { runMigrations } = await import('../db/migrations.js');
    const { runSeeders } = await import('../db/seeder.js');
    authModule = await import('../services/authService.js');
    const { apiRouter } = await import('../routes/api.js');

    const db = dbModule.getDatabase();
    runMigrations(db);
    runSeeders(db);

    const app = express();
    app.use(express.json({ limit: '15mb' }));
    app.use('/api', apiRouter);

    await new Promise<void>((resolve) => {
      server = http.createServer(app);
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Login default seeded roles
    const login = async (username: string, password: string) => {
      const r = await httpReq(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username, password }
      });
      assert.equal(r.status, 200, `Login failed for ${username}: ${r.text}`);
      return r.data.token as string;
    };

    adminToken = await login('admin', 'AdminTKA2026!');
    pengawasToken = await login('pengawas1', 'Pengawas2026!');
    guruTkjToken = await login('guru.tkj', 'Guru2026!');
    siswa1Token = await login('siswa.tkj1', 'Siswa2026!');
    siswa2Token = await login('siswa.tkj2', 'Siswa2026!');
    siswaRplToken = await login('siswa.rpl1', 'Siswa2026!');
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    testEnv.cleanup();
  });

  test('CP1 & CP2: Bank Soal, 5-Type Questions, Package CRUD, Schedule Validation & Active Session Lock', async () => {
    // 1. Create dedicated Question Bank with custom weights
    const bankRes = await httpReq(baseUrl, '/api/question-banks', {
      method: 'POST',
      token: adminToken,
      body: {
        code: `BNK-P6-${Date.now()}`,
        title: 'Bank Soal Integrasi Phase 6',
        subject_id: 1,
        teacher_id: 1,
        academic_year_id: 1,
        department_id: 1,
        class_id: 1,
        level: 'XII',
        kkm: 75,
        option_count: 5,
        weight_pg: 30,
        weight_pgk: 20,
        weight_matching: 15,
        weight_short: 15,
        weight_essay: 20,
        target_questions: 5
      }
    });
    assert.equal(bankRes.status, 200, bankRes.text);
    testBankId = bankRes.data.id;

    // 2. Add all 5 question types
    const q1 = await httpReq(baseUrl, `/api/question-banks/${testBankId}/questions`, {
      method: 'POST',
      token: adminToken,
      body: {
        question_type: 1,
        question_text: 'Protokol web terenkripsi berjalan pada lapisan aplikasi dan menggunakan TLS. Apa port HTTPS?',
        answer_key: 'B',
        points: 10,
        options: [
          { option_label: 'A', option_text: '80', is_correct: 0, sort_order: 1 },
          { option_label: 'B', option_text: '443', is_correct: 1, sort_order: 2 },
          { option_label: 'C', option_text: '22', is_correct: 0, sort_order: 3 },
          { option_label: 'D', option_text: '25', is_correct: 0, sort_order: 4 },
          { option_label: 'E', option_text: '53', is_correct: 0, sort_order: 5 }
        ]
      }
    });
    assert.equal(q1.status, 200, q1.text);
    q1PgId = q1.data.id;

    const q2 = await httpReq(baseUrl, `/api/question-banks/${testBankId}/questions`, {
      method: 'POST',
      token: adminToken,
      body: {
        question_type: 2,
        question_text: 'Pilih dua protokol transport layer!',
        answer_key: JSON.stringify(['A', 'C']),
        points: 10,
        options: [
          { option_label: 'A', option_text: 'TCP', is_correct: 1, sort_order: 1 },
          { option_label: 'B', option_text: 'ICMP', is_correct: 0, sort_order: 2 },
          { option_label: 'C', option_text: 'UDP', is_correct: 1, sort_order: 3 },
          { option_label: 'D', option_text: 'ARP', is_correct: 0, sort_order: 4 },
          { option_label: 'E', option_text: 'HTTP', is_correct: 0, sort_order: 5 }
        ]
      }
    });
    assert.equal(q2.status, 200, q2.text);
    q2PgkId = q2.data.id;

    const q3 = await httpReq(baseUrl, `/api/question-banks/${testBankId}/questions`, {
      method: 'POST',
      token: adminToken,
      body: {
        question_type: 3,
        question_text: 'Pasangkan perintah jaringan dengan fungsinya',
        answer_key: JSON.stringify({
          pairs: [
            { premise: 'ping', target: 'Cek konektivitas ICMP' },
            { premise: 'traceroute', target: 'Lacak jalur hop paket' }
          ]
        }),
        points: 10
      }
    });
    assert.equal(q3.status, 200, q3.text);
    q3MatchId = q3.data.id;

    const q4 = await httpReq(baseUrl, `/api/question-banks/${testBankId}/questions`, {
      method: 'POST',
      token: adminToken,
      body: {
        question_type: 4,
        question_text: 'Sebutkan panjang bit IPv4!',
        answer_key: JSON.stringify({ accepted: ['32', '32 bit'] }),
        points: 10
      }
    });
    assert.equal(q4.status, 200, q4.text);
    q4ShortId = q4.data.id;

    const q5 = await httpReq(baseUrl, `/api/question-banks/${testBankId}/questions`, {
      method: 'POST',
      token: adminToken,
      body: {
        question_type: 5,
        question_text: 'Jelaskan fungsi VLAN trunking!',
        answer_key: 'Mengalirkan banyak VLAN dalam satu link fisik 802.1Q',
        points: 20
      }
    });
    assert.equal(q5.status, 200, q5.text);
    q5EssayId = q5.data.id;

    // 3. Create Exam Package
    const pkgRes = await httpReq(baseUrl, '/api/exam-packages', {
      method: 'POST',
      token: adminToken,
      body: {
        code: `PKG-P6-${Date.now()}`,
        title: 'Paket Ujian Utama TKA Phase 6',
        description: 'Paket terintegrasi E2E'
      }
    });
    assert.equal(pkgRes.status, 200, pkgRes.text);
    testPackageId = pkgRes.data.id;

    const now = Date.now();
    // 4. Negative schedule validations
    const badTimeRes = await httpReq(baseUrl, '/api/exam-schedules', {
      method: 'POST',
      token: adminToken,
      body: {
        code: `BAD-${now}`,
        title: 'Bad Window',
        question_bank_id: testBankId,
        academic_year_id: 1,
        start_time: new Date(now + 3600000).toISOString(),
        end_time: new Date(now - 3600000).toISOString(),
        duration_minutes: 30,
        target_class_ids: ['1']
      }
    });
    assert.equal(badTimeRes.status, 400);

    const badDurRes = await httpReq(baseUrl, '/api/exam-schedules', {
      method: 'POST',
      token: adminToken,
      body: {
        code: `BADDUR-${now}`,
        title: 'Bad Duration',
        question_bank_id: testBankId,
        academic_year_id: 1,
        start_time: new Date(now - 3600000).toISOString(),
        end_time: new Date(now + 3600000).toISOString(),
        duration_minutes: 0,
        target_class_ids: ['1']
      }
    });
    assert.equal(badDurRes.status, 400);

    // 5. Create valid schedule attached to testPackageId with show_results=0 initially
    const schedRes = await httpReq(baseUrl, '/api/exam-schedules', {
      method: 'POST',
      token: adminToken,
      body: {
        code: `SCH-P6-${now}`,
        title: 'Ujian Terintegrasi Phase 6',
        question_bank_id: testBankId,
        exam_package_id: testPackageId,
        academic_year_id: 1,
        start_time: new Date(now - 600000).toISOString(),
        end_time: new Date(now + 7200000).toISOString(),
        duration_minutes: 45,
        target_class_ids: ['1'], // Class 1 (XII TKJ 1) only
        shuffle_questions: true,
        shuffle_options: true,
        show_results: false,
        require_token: true
      }
    });
    assert.equal(schedRes.status, 200, schedRes.text);
    testScheduleId = schedRes.data.id;
    testScheduleToken = schedRes.data.token || schedRes.data.current_token;
    assert.ok(testScheduleToken, 'Created schedule must return generated exam token');
    assert.equal(schedRes.data.exam_package_id, testPackageId);

    // Package delete must be rejected while referenced by schedule
    const delPkgErr = await httpReq(baseUrl, `/api/exam-packages/${testPackageId}`, {
      method: 'DELETE',
      token: adminToken
    });
    assert.equal(delPkgErr.status, 400);

    // 6. Start student session so bank enters active IN_PROGRESS lock
    const startRes = await httpReq(baseUrl, '/api/cbt/start', {
      method: 'POST',
      token: siswa1Token,
      body: {
        scheduleId: testScheduleId,
        tokenInput: testScheduleToken,
        deviceFingerprint: 'FP-SISWA1-TEST'
      }
    });
    assert.equal(startRes.status, 200, startRes.text);
    siswa1SessionId = startRes.data.sessionId;
    siswa1SessionToken = startRes.data.sessionToken;
    assert.ok(siswa1SessionId > 0);
    assert.equal(startRes.data.questions.length, 5);
    assert.equal(startRes.data.schedule.current_token, undefined, 'current_token must never be exposed to student');

    // 7. Bank mutation MUST be locked (HTTP 400) while IN_PROGRESS session exists
    const lockPutQ = await httpReq(baseUrl, `/api/questions/${q1PgId}`, {
      method: 'PUT',
      token: adminToken,
      body: { question_text: 'Edited during active exam' }
    });
    assert.equal(lockPutQ.status, 400);

    const lockDelQ = await httpReq(baseUrl, `/api/questions/${q1PgId}`, {
      method: 'DELETE',
      token: adminToken
    });
    assert.equal(lockDelQ.status, 400);

    const lockImport = await httpReq(baseUrl, `/api/import/question-bank/${testBankId}/confirm`, {
      method: 'POST',
      token: adminToken,
      body: {
        questions: [{ question_type: 1, question_text: 'Injected', answer_key: 'A', options: [] }]
      }
    });
    assert.equal(lockImport.status, 400);

    const lockDelBank = await httpReq(baseUrl, `/api/question-banks/${testBankId}`, {
      method: 'DELETE',
      token: adminToken
    });
    assert.equal(lockDelBank.status, 400);
  });

  test('CP3: RBAC, Token Stripping, Class Filtering, Student & Teacher IDOR Isolation', async () => {
    // 1. Student schedule list omits current_token & excludes non-target classes
    const tkjList = await httpReq(baseUrl, '/api/exam-schedules', { token: siswa1Token });
    assert.equal(tkjList.status, 200);
    const matchedTkj = (tkjList.data as any[]).find((s) => s.id === testScheduleId);
    assert.ok(matchedTkj, 'XII TKJ 1 student should see schedule targeting class 1');
    assert.equal(matchedTkj.current_token, undefined);
    assert.equal(matchedTkj.my_session_id, siswa1SessionId);
    assert.equal(matchedTkj.my_session_status, 'IN_PROGRESS');

    const rplList = await httpReq(baseUrl, '/api/exam-schedules', { token: siswaRplToken });
    assert.equal(rplList.status, 200);
    assert.equal(
      (rplList.data as any[]).some((s) => s.id === testScheduleId),
      false,
      'XII RPL 1 student must NOT see schedule targeting class 1 only'
    );

    // 2. Student IDOR protections (Student 2 tries to tamper with Student 1 session -> 403)
    const idorGet = await httpReq(baseUrl, `/api/cbt/session/${siswa1SessionId}`, { token: siswa2Token });
    assert.equal(idorGet.status, 403);

    const idorAns = await httpReq(baseUrl, '/api/cbt/answer', {
      method: 'POST',
      token: siswa2Token,
      body: { sessionId: siswa1SessionId, questionId: q1PgId, studentAnswer: 'A', isDoubtful: false }
    });
    assert.equal(idorAns.status, 403);

    const idorTimer = await httpReq(baseUrl, '/api/cbt/session/sync-timer', {
      method: 'POST',
      token: siswa2Token,
      body: { sessionId: siswa1SessionId }
    });
    assert.equal(idorTimer.status, 403);

    const idorFinish = await httpReq(baseUrl, '/api/cbt/finish', {
      method: 'POST',
      token: siswa2Token,
      body: { sessionId: siswa1SessionId }
    });
    assert.equal(idorFinish.status, 403);

    // 3. Teacher cross-ownership IDOR protection: create Teacher 2 & assert 403 on Teacher 1 schedule
    const t2Res = await httpReq(baseUrl, '/api/teachers', {
      method: 'POST',
      token: adminToken,
      body: {
        username: `guru.other.${Date.now()}`,
        password: 'GuruOther2026!',
        full_name: 'Guru Lain S.Kom',
        email: `other.${Date.now()}@smkalihsan-krian.sch.id`
      }
    });
    assert.equal(t2Res.status, 200, t2Res.text);
    const t2Login = await httpReq(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: t2Res.data.username, password: 'GuruOther2026!' }
    });
    assert.equal(t2Login.status, 200);
    const guruOtherToken = t2Login.data.token as string;

    const tProctor = await httpReq(baseUrl, `/api/exam-schedules/${testScheduleId}/proctor-monitor`, {
      token: guruOtherToken
    });
    assert.equal(tProctor.status, 403);

    const tViol = await httpReq(baseUrl, `/api/cbt/proctor/violations/${testScheduleId}`, {
      token: guruOtherToken
    });
    assert.equal(tViol.status, 403);

    const tItem = await httpReq(baseUrl, `/api/reports/item-analysis/${testScheduleId}`, {
      token: guruOtherToken
    });
    assert.equal(tItem.status, 403);

    const tEssay = await httpReq(baseUrl, `/api/grading/essay/${testScheduleId}`, {
      token: guruOtherToken
    });
    assert.equal(tEssay.status, 403);

    const tExport = await httpReq(baseUrl, `/api/export/results/${testScheduleId}`, {
      token: guruOtherToken
    });
    assert.equal(tExport.status, 403);
  });

  test('CP4, CP5 & CP6: Answer Sync, Stale/Idempotency, Violations Lock/Unlock, show_results, Essay Grading & Scoped Item Analysis', async () => {
    // 1. Answer all 5 questions (Q1=B correct, Q2=['a','c'] case-insensitive PGK, Q3 pairs exact, Q4='32', Q5 essay)
    const a1 = await httpReq(baseUrl, '/api/cbt/answer', {
      method: 'POST',
      token: siswa1Token,
      body: {
        sessionId: siswa1SessionId,
        questionId: q1PgId,
        studentAnswer: 'B',
        isDoubtful: false,
        answerVersion: 2,
        idempotencyKey: 'idem-q1-1'
      }
    });
    assert.equal(a1.status, 200, a1.text);

    // Duplicate idempotency replay
    const a1Dup = await httpReq(baseUrl, '/api/cbt/answer', {
      method: 'POST',
      token: siswa1Token,
      body: {
        sessionId: siswa1SessionId,
        questionId: q1PgId,
        studentAnswer: 'B',
        isDoubtful: false,
        answerVersion: 2,
        idempotencyKey: 'idem-q1-1'
      }
    });
    assert.equal(a1Dup.status, 200);
    assert.equal(a1Dup.data.deduplicated, true);

    // Stale version rejection
    const a1Stale = await httpReq(baseUrl, '/api/cbt/answer', {
      method: 'POST',
      token: siswa1Token,
      body: {
        sessionId: siswa1SessionId,
        questionId: q1PgId,
        studentAnswer: 'A',
        isDoubtful: false,
        answerVersion: 1,
        idempotencyKey: 'idem-q1-stale'
      }
    });
    assert.equal(a1Stale.status, 200);
    assert.equal(a1Stale.data.stale, true);

    // Q2..Q5 answers
    for (const payload of [
      { questionId: q2PgkId, studentAnswer: JSON.stringify(['a', 'c']) }, // lowercase test!
      {
        questionId: q3MatchId,
        studentAnswer: JSON.stringify({
          ping: 'Cek konektivitas ICMP',
          traceroute: 'Lacak jalur hop paket'
        })
      },
      { questionId: q4ShortId, studentAnswer: '32' },
      { questionId: q5EssayId, studentAnswer: '802.1Q tagging untuk multi-VLAN trunking' }
    ]) {
      const r = await httpReq(baseUrl, '/api/cbt/answer', {
        method: 'POST',
        token: siswa1Token,
        body: { sessionId: siswa1SessionId, ...payload, isDoubtful: false }
      });
      assert.equal(r.status, 200, r.text);
    }

    // 2. Trigger 3 violations -> auto lock
    for (let i = 1; i <= 3; i++) {
      const v = await httpReq(baseUrl, '/api/cbt/session/log-violation', {
        method: 'POST',
        token: siswa1Token,
        body: {
          sessionId: siswa1SessionId,
          eventType: 'TAB_SWITCH',
          severity: 'WARNING',
          details: `Pelanggaran ke-${i}`
        }
      });
      assert.equal(v.status, 200, v.text);
      if (i === 3) {
        assert.equal(v.data.isLocked, true);
      }
    }

    // Locked session rejects answer
    const lockedAns = await httpReq(baseUrl, '/api/cbt/answer', {
      method: 'POST',
      token: siswa1Token,
      body: { sessionId: siswa1SessionId, questionId: q1PgId, studentAnswer: 'A', isDoubtful: false }
    });
    assert.equal(lockedAns.status, 400);

    // Proctor sees violations & unlocks + adds 5 minutes
    const violList = await httpReq(baseUrl, `/api/cbt/proctor/violations/${testScheduleId}`, {
      token: pengawasToken
    });
    assert.equal(violList.status, 200);
    assert.ok((violList.data as any[]).length >= 3);

    const unlockRes = await httpReq(baseUrl, '/api/cbt/proctor/unlock', {
      method: 'POST',
      token: pengawasToken,
      body: { sessionId: siswa1SessionId }
    });
    assert.equal(unlockRes.status, 200);

    const addTimeRes = await httpReq(baseUrl, '/api/cbt/proctor/add-time', {
      method: 'POST',
      token: pengawasToken,
      body: { sessionId: siswa1SessionId, extraMinutes: 5 }
    });
    assert.equal(addTimeRes.status, 200);

    // 3. Student resumes via F5 sessionToken without re-entering exam token
    const resumeRes = await httpReq(baseUrl, '/api/cbt/start', {
      method: 'POST',
      token: siswa1Token,
      body: {
        scheduleId: testScheduleId,
        tokenInput: '',
        sessionToken: siswa1SessionToken,
        deviceFingerprint: 'FP-SISWA1-TEST'
      }
    });
    assert.equal(resumeRes.status, 200, resumeRes.text);
    assert.equal(resumeRes.data.sessionId, siswa1SessionId);

    // 4. Finish exam while show_results = 0 -> result MUST be null
    const finishRes = await httpReq(baseUrl, '/api/cbt/finish', {
      method: 'POST',
      token: siswa1Token,
      body: { sessionId: siswa1SessionId }
    });
    assert.equal(finishRes.status, 200, finishRes.text);
    assert.equal(finishRes.data.showResults, false);
    assert.equal(finishRes.data.result, null);

    // Enable show_results = 1 -> student re-checking schedule returns score (30 + 20 + 15 + 15 = 80 before essay!)
    const showUpdate = await httpReq(baseUrl, `/api/exam-schedules/${testScheduleId}`, {
      method: 'PUT',
      token: adminToken,
      body: { show_results: 1 }
    });
    assert.equal(showUpdate.status, 200, showUpdate.text);

    const checkResult = await httpReq(baseUrl, '/api/cbt/start', {
      method: 'POST',
      token: siswa1Token,
      body: { scheduleId: testScheduleId, tokenInput: testScheduleToken }
    });
    assert.equal(checkResult.status, 200);
    assert.equal(checkResult.data.showResults, true);
    assert.ok(checkResult.data.result);
    assert.equal(Number(checkResult.data.result.total_score ?? checkResult.data.result.finalScore), 80);

    // 5. Grade Essay (award full 20 points out of 20 -> 100 total) via Guru TKJ
    const essayQueue = await httpReq(baseUrl, `/api/grading/essay/${testScheduleId}`, {
      token: guruTkjToken
    });
    assert.equal(essayQueue.status, 200, essayQueue.text);
    assert.equal(essayQueue.data.length, 1);
    const essayAnswerId = essayQueue.data[0].answer_id;

    const gradeRes = await httpReq(baseUrl, '/api/grading/essay', {
      method: 'POST',
      token: guruTkjToken,
      body: { answerId: essayAnswerId, awardedScore: 20 }
    });
    assert.equal(gradeRes.status, 200, gradeRes.text);
    assert.equal(Number(gradeRes.data.finalScore), 100);

    // 6. Schedule-scoped Item Analysis: create second schedule sharing testBankId with Siswa 2 getting 0
    const now = Date.now();
    const sched2Res = await httpReq(baseUrl, '/api/exam-schedules', {
      method: 'POST',
      token: adminToken,
      body: {
        code: `SCH2-P6-${now}`,
        title: 'Jadwal Pembanding Bank Sama',
        question_bank_id: testBankId,
        academic_year_id: 1,
        start_time: new Date(now - 600000).toISOString(),
        end_time: new Date(now + 7200000).toISOString(),
        duration_minutes: 30,
        target_class_ids: ['1'],
        require_token: 0
      }
    });
    assert.equal(sched2Res.status, 200, sched2Res.text);
    const sched2Id = sched2Res.data.id;

    const s2Start = await httpReq(baseUrl, '/api/cbt/start', {
      method: 'POST',
      token: siswa2Token,
      body: { scheduleId: sched2Id, tokenInput: '' }
    });
    assert.equal(s2Start.status, 200, s2Start.text);
    const s2Finish = await httpReq(baseUrl, '/api/cbt/finish', {
      method: 'POST',
      token: siswa2Token,
      body: { sessionId: s2Start.data.sessionId }
    });
    assert.equal(s2Finish.status, 200, s2Finish.text);

    // Assert Item Analysis for Schedule 1 has strictly 1 participant & 100% correct on Q1 (not mixed with Schedule 2!)
    const ia1 = await httpReq(baseUrl, `/api/reports/item-analysis/${testScheduleId}`, {
      token: adminToken
    });
    assert.equal(ia1.status, 200, ia1.text);
    assert.equal(ia1.data.totalParticipants, 1);
    const ia1Q1 = (ia1.data.questions as any[]).find((i) => i.questionId === q1PgId);
    assert.ok(ia1Q1, 'Question Q1 must appear in item analysis');
    assert.equal(ia1Q1.totalAnswered, 1);
    assert.equal(ia1Q1.totalCorrect, 1);
  });

  test('CP7: Backup Export/Restore (Violations & Snapshots Preserved) & 2x Consecutive System Reset', async () => {
    // 1. Export backup containing snapshots and violations
    const expRes = await httpReq(baseUrl, '/api/backup/export', {
      method: 'POST',
      token: adminToken,
      body: { notes: 'Phase 6 Snapshot & Violations Backup' }
    });
    assert.equal(expRes.status, 200, expRes.text);

    const histRes = await httpReq(baseUrl, '/api/backup/history', { token: adminToken });
    assert.equal(histRes.status, 200);
    const latestBackup = (histRes.data as any[]).find((b) => b.filename === expRes.data.filename);
    assert.ok(latestBackup);

    const dlRes = await fetch(`${baseUrl}/api/backup/${latestBackup.id}/download`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(dlRes.status, 200);
    exportedBackupJson = await dlRes.text();
    const parsedBackup = JSON.parse(exportedBackupJson);
    assert.ok(Array.isArray(parsedBackup.exam_violations) && parsedBackup.exam_violations.length >= 3);
    assert.ok(
      (parsedBackup.student_answers as any[]).some((a) => typeof a.question_snapshot_json === 'string' && a.question_snapshot_json.length > 10),
      'Backup must retain student_answers.question_snapshot_json'
    );

    // 2. First Reset (EXAM_DATA)
    const reset1 = await httpReq(baseUrl, '/api/system/reset', {
      method: 'POST',
      token: adminToken,
      body: { resetType: 'EXAM_DATA', confirmationText: 'RESET DATA' }
    });
    assert.equal(reset1.status, 200, reset1.text);

    const statsAfter1 = await httpReq(baseUrl, '/api/system/stats', { token: adminToken });
    assert.equal(statsAfter1.data.totalSessions, 0);
    assert.equal(statsAfter1.data.totalResults, 0);
    assert.ok(statsAfter1.data.totalQuestionBanks >= 1);

    // 3. Restore backup & verify exam_violations + sessions restored
    const restoreRes = await httpReq(baseUrl, '/api/backup/restore', {
      method: 'POST',
      token: adminToken,
      body: { jsonContent: exportedBackupJson }
    });
    assert.equal(restoreRes.status, 200, restoreRes.text);

    const statsRestored = await httpReq(baseUrl, '/api/system/stats', { token: adminToken });
    assert.ok(statsRestored.data.totalSessions >= 2);
    assert.ok(statsRestored.data.totalResults >= 2);

    // 4. Second consecutive Reset (EXAM_DATA) -> must NOT lock or fail on 2nd invocation
    const reset2 = await httpReq(baseUrl, '/api/system/reset', {
      method: 'POST',
      token: adminToken,
      body: { resetType: 'EXAM_DATA', confirmationText: 'RESET DATA' }
    });
    assert.equal(reset2.status, 200, reset2.text);

    const statsAfter2 = await httpReq(baseUrl, '/api/system/stats', { token: adminToken });
    assert.equal(statsAfter2.data.totalSessions, 0);
    assert.equal(statsAfter2.data.totalAnswers, 0);
  });

  test('CP10: Concurrent HTTP Load Test (38 Simultaneous Students + Proctor/Monitor)', async () => {
    const db = dbModule.getDatabase();
    const { hashPassword } = authModule;

    // 1. Create dedicated open-window schedule (no token needed for clean burst measurement)
    const now = Date.now();
    const loadSchedRes = await httpReq(baseUrl, '/api/exam-schedules', {
      method: 'POST',
      token: adminToken,
      body: {
        code: `LOAD38-${now}`,
        title: 'Simulasi Load Test 38 Siswa',
        question_bank_id: testBankId,
        academic_year_id: 1,
        start_time: new Date(now - 600000).toISOString(),
        end_time: new Date(now + 7200000).toISOString(),
        duration_minutes: 45,
        target_class_ids: ['1'],
        shuffle_questions: 1,
        shuffle_options: 1,
        show_results: 1,
        require_token: 0
      }
    });
    assert.equal(loadSchedRes.status, 200, loadSchedRes.text);
    const loadScheduleId = loadSchedRes.data.id as number;

    // 2. Provision 38 concurrent test students in Class 1
    const loadStudents: Array<{ username: string; password: string; studentId: number }> = [];
    const pw = hashPassword('LoadTest2026!');
    db.exec('BEGIN TRANSACTION;');
    try {
      const insUser = db.prepare(`
        INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active)
        VALUES (?, ?, ?, ?, 5, 1)
      `);
      const insStudent = db.prepare(`
        INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id, is_active)
        VALUES (?, ?, ?, ?, 'L', 1, 1, 1)
      `);
      for (let i = 1; i <= 38; i++) {
        const username = `load.siswa.${now}.${i}`;
        const uRes = insUser.run(username, pw.hash, pw.salt, `Peserta Load ${i}`);
        const sRes = insStudent.run(Number(uRes.lastInsertRowid), `LD${now % 10000}${i}`, `0099${i}`, `Peserta Load ${i}`);
        loadStudents.push({ username, password: 'LoadTest2026!', studentId: Number(sRes.lastInsertRowid) });
      }
      db.exec('COMMIT;');
    } catch (e) {
      db.exec('ROLLBACK;');
      throw e;
    }

    const latencies: number[] = [];
    const failures: string[] = [];
    let busyCount = 0;

    const track = async <T>(p: Promise<HttpResponse<T>>, label: string) => {
      const r = await p;
      latencies.push(r.durationMs);
      if (r.status >= 500 || r.status !== 200) {
        failures.push(`${label} -> HTTP ${r.status}: ${r.text}`);
      }
      if (r.text.includes('SQLITE_BUSY') || r.text.includes('database is locked')) {
        busyCount++;
      }
      return r;
    };

    const loadStart = performance.now();

    // Step A: Concurrent Login (38 requests)
    const loginResults = await Promise.all(
      loadStudents.map((s) =>
        track(
          httpReq(baseUrl, '/api/auth/login', {
            method: 'POST',
            body: { username: s.username, password: s.password }
          }),
          `login:${s.username}`
        )
      )
    );
    const studentTokens = loginResults.map((r) => r.data.token as string);

    // Step B: Concurrent CBT Start (38 students simultaneously)
    const startResults = await Promise.all(
      studentTokens.map((tok, idx) =>
        track(
          httpReq(baseUrl, '/api/cbt/start', {
            method: 'POST',
            token: tok,
            body: { scheduleId: loadScheduleId, tokenInput: '', deviceFingerprint: `FP-LD-${idx}` }
          }),
          `start:${idx}`
        )
      )
    );
    const sessions = startResults.map((r) => ({
      sessionId: r.data.sessionId as number,
      questions: r.data.questions as Array<{ question_id: number; question_type: number }>
    }));

    // Step C: 3 Concurrent Answer + Heartbeat waves alongside Proctor Monitor polling
    for (let wave = 0; wave < 3; wave++) {
      await Promise.all([
        ...studentTokens.map((tok, idx) =>
          track(
            httpReq(baseUrl, '/api/cbt/answer', {
              method: 'POST',
              token: tok,
              body: {
                sessionId: sessions[idx].sessionId,
                questionId: sessions[idx].questions[wave]?.question_id || q1PgId,
                studentAnswer: wave === 0 ? 'B' : 'test-ans',
                isDoubtful: false,
                idempotencyKey: `ld-${idx}-w${wave}`
              }
            }),
            `ans:w${wave}:${idx}`
          )
        ),
        ...studentTokens.map((tok, idx) =>
          track(
            httpReq(baseUrl, '/api/cbt/session/sync-timer', {
              method: 'POST',
              token: tok,
              body: { sessionId: sessions[idx].sessionId, isTabActive: true }
            }),
            `sync:w${wave}:${idx}`
          )
        ),
        track(httpReq(baseUrl, `/api/exam-schedules/${loadScheduleId}/proctor-monitor`, { token: pengawasToken }), `proctor:w${wave}`),
        track(httpReq(baseUrl, '/api/exam-schedules', { token: adminToken }), `schedules:w${wave}`)
      ]);
    }

    // Step D: Concurrent Final Submit (38 students simultaneously)
    await Promise.all(
      studentTokens.map((tok, idx) =>
        track(
          httpReq(baseUrl, '/api/cbt/finish', {
            method: 'POST',
            token: tok,
            body: { sessionId: sessions[idx].sessionId }
          }),
          `finish:${idx}`
        )
      )
    );

    const totalMs = performance.now() - loadStart;
    const sorted = [...latencies].sort((a, b) => a - b);
    const p50 = percentile(sorted, 50);
    const p95 = percentile(sorted, 95);
    const maxLat = sorted[sorted.length - 1] || 0;
    const rps = (latencies.length / (totalMs / 1000)).toFixed(1);
    const mem = process.memoryUsage();
    const rssMb = (mem.rss / 1024 / 1024).toFixed(1);
    const heapMb = (mem.heapUsed / 1024 / 1024).toFixed(1);

    console.log(
      `[LOAD_TEST_38_STUDENTS] totalReqs=${latencies.length}, failures=${failures.length}, sqliteBusy=${busyCount}, totalMs=${totalMs.toFixed(1)}, p50=${p50.toFixed(1)}ms, p95=${p95.toFixed(1)}ms, max=${maxLat.toFixed(1)}ms, rps=${rps}, rss=${rssMb}MB, heap=${heapMb}MB`
    );

    assert.equal(failures.length, 0, `Load test failures:\n${failures.slice(0, 5).join('\n')}`);
    assert.equal(busyCount, 0, 'Zero SQLITE_BUSY errors allowed');

    // Verify all 38 results persisted in SQLite
    const submittedCountRow = db
      .prepare("SELECT COUNT(*) as count FROM exam_results er JOIN exam_sessions es ON es.id = er.exam_session_id WHERE es.exam_schedule_id = ?")
      .get(loadScheduleId) as { count: number };
    assert.equal(submittedCountRow.count, 38, 'All 38 student exam results must be persisted');
  });
});
