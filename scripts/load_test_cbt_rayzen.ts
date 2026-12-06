/**
 * CBT RAYZEN v1.0.0 — Isolated Staged Concurrent Load Testing Harness
 * Brand: ZENPRO for Education | Copyright © 2026 Maher Zen. All Rights Reserved.
 *
 * SAFETY GUARANTEE:
 * - Always creates a dedicated isolated SQLite database inside OS tmpdir.
 * - NEVER touches production database (data/tka_smk_pro.db).
 * - Cleans up temporary database files automatically upon completion.
 *
 * Usage:
 *   npx --yes tsx scripts/load_test_cbt_rayzen.ts --tiers=25,50
 *   npx --yes tsx scripts/load_test_cbt_rayzen.ts --tiers=25,50,100,200,300,500
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import express from 'express';

// Configure isolated temp DB BEFORE importing server DB modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cbt-rayzen-loadtest-'));
const isolatedDbPath = path.join(tmpDir, 'loadtest_isolated.db');
process.env.DATABASE_PATH = isolatedDbPath;
process.env.BACKUP_DIR = path.join(tmpDir, 'backups');
process.env.SEED_DEMO_DATA = 'false';
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';

interface PhaseLatencyStats {
  count: number;
  errors: number;
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
}

interface TierResult {
  concurrentUsers: number;
  durationMs: number;
  totalRequests: number;
  totalErrors: number;
  errorRatePercent: number;
  sqliteLockErrors: number;
  answerLossCount: number;
  scoreMismatchCount: number;
  peakRssMb: number;
  peakHeapUsedMb: number;
  cpuUserMs: number;
  cpuSystemMs: number;
  integrityCheck: string;
  foreignKeyViolations: number;
  phases: Record<string, PhaseLatencyStats>;
}

function parseTiersArg(): number[] {
  const arg = process.argv.find((a) => a.startsWith('--tiers='));
  if (!arg) return [25, 50];
  const parsed = arg
    .slice('--tiers='.length)
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 1000);
  return parsed.length > 0 ? parsed : [25, 50];
}

function summarizeLatencies(samples: number[], errors: number): PhaseLatencyStats {
  if (samples.length === 0) {
    return { count: 0, errors, minMs: 0, avgMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  return {
    count: sorted.length,
    errors,
    minMs: Number(sorted[0].toFixed(1)),
    avgMs: Number((sum / sorted.length).toFixed(1)),
    p50Ms: Number(pct(50).toFixed(1)),
    p95Ms: Number(pct(95).toFixed(1)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(1))
  };
}

async function timedFetch(
  baseUrl: string,
  endpoint: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: any; elapsedMs: number; errorText?: string }> {
  const start = performance.now();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  try {
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    return {
      status: res.status,
      data,
      elapsedMs: performance.now() - start,
      errorText: res.ok ? undefined : data?.error || `HTTP ${res.status}`
    };
  } catch (err: unknown) {
    return {
      status: 0,
      data: null,
      elapsedMs: performance.now() - start,
      errorText: err instanceof Error ? err.message : String(err)
    };
  }
}

async function main() {
  const tiers = parseTiersArg();
  const maxUsersNeeded = Math.max(...tiers);

  console.log('======================================================================');
  console.log('CBT RAYZEN v1.0.0 — Isolated Staged Load Test Harness');
  console.log(`Isolated DB Path : ${isolatedDbPath}`);
  console.log(`Requested Tiers  : ${tiers.join(', ')} concurrent users`);
  console.log('Production DB    : UNTOUCHED (isolated /tmp database only)');
  console.log('======================================================================');

  const { getDatabase, getDatabasePath, closeDatabase } = await import('../server/db/connection');
  if (getDatabasePath() !== isolatedDbPath || !getDatabasePath().startsWith(os.tmpdir())) {
    throw new Error(`SAFETY ABORT: Load test attempted to open non-isolated database (${getDatabasePath()})`);
  }
  const { runMigrations } = await import('../server/db/migrations');
  const { hashPassword } = await import('../server/services/authService');
  const { apiRouter } = await import('../server/routes/api');

  runMigrations();
  const db = getDatabase();

  // Seed baseline roles, school settings, academic year, department, class, subject, bank, 5 PG questions, and maxUsersNeeded students
  db.exec(`
    INSERT OR IGNORE INTO roles (id, name, display_name) VALUES
      (1, 'admin', 'Administrator'),
      (2, 'operator', 'Operator'),
      (3, 'guru', 'Guru'),
      (4, 'pengawas', 'Pengawas'),
      (5, 'peserta', 'Peserta Didik');

    INSERT OR REPLACE INTO school_settings (
      id, school_name, npsn, address, headmaster, academic_year, semester, timezone, logo_url, phone, email,
      application_name, application_short_name, education_level
    ) VALUES (
      1, 'SEKOLAH SIMULASI LOADTEST', '99990001', 'Jl. Pengujian Terisolasi', 'Kepala Sekolah Simulasi',
      '2026/2027', 'Ganjil', 'Asia/Jakarta', '/logo-smk.png', '-', 'loadtest@local.invalid',
      'CBT RAYZEN', 'CBT RAYZEN', 'SMK'
    );
  `);

  const ayId = Number(
    db
      .prepare(`INSERT INTO academic_years (code, name, semester, is_active) VALUES ('20261', '2026/2027 Ganjil', 'Ganjil', 1)`)
      .run().lastInsertRowid
  );
  const deptId = Number(
    db.prepare(`INSERT INTO departments (code, name, description) VALUES ('TKJ', 'Teknik Komputer Jaringan', 'Simulasi')`).run()
      .lastInsertRowid
  );
  const classId = Number(
    db
      .prepare(`INSERT INTO classes (code, name, level, department_id, academic_year_id) VALUES ('XII-LT', 'XII TKJ LoadTest', 'XII', ?, ?)`)
      .run(deptId, ayId).lastInsertRowid
  );
  const subjectId = Number(
    db.prepare(`INSERT INTO subjects (code, name, department_id, level) VALUES ('SIM-CBT', 'Simulasi CBT', ?, 'XII')`).run(deptId)
      .lastInsertRowid
  );
  const bankId = Number(
    db
      .prepare(`
        INSERT INTO question_banks (
          code, title, subject_id, academic_year_id, department_id, class_id, level, kkm, option_count,
          total_pg, status, compilation_status
        ) VALUES ('BANK-LT', 'Bank Soal Load Test', ?, ?, ?, ?, 'XII', 75, 4, 5, 'PUBLISHED', 'SELESAI')
      `)
      .run(subjectId, ayId, deptId, classId).lastInsertRowid
  );

  // Create 5 Single-Choice (PG) questions with deterministic answer keys A, B, C, D, A (20 points each = 100 total)
  const answerKeys = ['A', 'B', 'C', 'D', 'A'];
  const questionIds: number[] = [];
  const insertQ = db.prepare(`
    INSERT INTO questions (question_bank_id, question_number, question_type, question_text, answer_key, difficulty, points)
    VALUES (?, ?, 1, ?, ?, 2, 20)
  `);
  const insertOpt = db.prepare(`
    INSERT INTO question_options (question_id, option_label, option_text, is_correct, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);

  for (let i = 0; i < answerKeys.length; i++) {
    const qId = Number(insertQ.run(bankId, i + 1, `<p>Soal Load Test Nomor ${i + 1}: Pilih jawaban yang tepat.</p>`, answerKeys[i]).lastInsertRowid);
    questionIds.push(qId);
    const labels = ['A', 'B', 'C', 'D'];
    labels.forEach((lbl, idx) => {
      insertOpt.run(qId, lbl, `Pilihan ${lbl} untuk soal ${i + 1}`, lbl === answerKeys[i] ? 1 : 0, idx + 1);
    });
  }

  // Create student accounts in a transaction (reuse a single pre-computed scrypt hash for fast setup)
  const testPassword = 'LoadTest#2026!';
  const { hash: sharedHash, salt: sharedSalt } = hashPassword(testPassword);
  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active, must_change_password)
    VALUES (?, ?, ?, ?, 5, 1, 0)
  `);
  const insertStudent = db.prepare(`
    INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id)
    VALUES (?, ?, ?, ?, 'L', ?, ?)
  `);

  const studentAccounts: Array<{ username: string; userId: number; studentId: number }> = [];
  db.exec('BEGIN TRANSACTION');
  for (let i = 1; i <= maxUsersNeeded; i++) {
    const uname = `lt_student_${String(i).padStart(4, '0')}`;
    const uId = Number(insertUser.run(uname, sharedHash, sharedSalt, `Peserta Simulasi ${i}`).lastInsertRowid);
    const nis = `9900${String(i).padStart(4, '0')}`;
    const sId = Number(insertStudent.run(uId, nis, `009900${String(i).padStart(4, '0')}`, `Peserta Simulasi ${i}`, classId, deptId).lastInsertRowid);
    studentAccounts.push({ username: uname, userId: uId, studentId: sId });
  }
  db.exec('COMMIT');

  // Spin up ephemeral Express app mounting real apiRouter
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', apiRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind ephemeral load-test server port');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const allResults: TierResult[] = [];

  try {
    for (const tierUsers of tiers) {
      // Create a fresh exam schedule for each tier so every tier runs cleanly from scratch
      const tokenCode = `LT${tierUsers}A`;
      const nowIso = new Date(Date.now() - 60_000).toISOString();
      const endIso = new Date(Date.now() + 3_600_000).toISOString();
      const scheduleId = Number(
        db
          .prepare(`
            INSERT INTO exam_schedules (
              code, title, question_bank_id, academic_year_id, start_time, end_time,
              duration_minutes, target_class_ids, shuffle_questions, shuffle_options,
              show_results, require_token, current_token, allow_proctor_reset, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, 60, ?, 0, 0, 1, 1, ?, 1, 1)
          `)
          .run(
            `SCH-LT-${tierUsers}-${Date.now()}`,
            `Simulasi Ujian ${tierUsers} Peserta`,
            bankId,
            ayId,
            nowIso,
            endIso,
            JSON.stringify([classId]),
            tokenCode
          ).lastInsertRowid
      );

      const phaseLatencies: Record<string, number[]> = {
        login: [],
        start: [],
        fetchSession: [],
        saveAnswerInitial: [],
        saveAnswerUpdate: [],
        syncTimer: [],
        submit: []
      };
      const phaseErrors: Record<string, number> = {
        login: 0,
        start: 0,
        fetchSession: 0,
        saveAnswerInitial: 0,
        saveAnswerUpdate: 0,
        syncTimer: 0,
        submit: 0
      };

      let sqliteLockErrors = 0;
      let answerLossCount = 0;
      let scoreMismatchCount = 0;
      let totalRequests = 0;
      let totalErrors = 0;
      let peakRss = process.memoryUsage().rss;
      let peakHeap = process.memoryUsage().heapUsed;

      const sampleMem = () => {
        const mem = process.memoryUsage();
        if (mem.rss > peakRss) peakRss = mem.rss;
        if (mem.heapUsed > peakHeap) peakHeap = mem.heapUsed;
      };

      const checkErr = (phase: string, res: { status: number; errorText?: string }) => {
        totalRequests++;
        if (res.status < 200 || res.status >= 300) {
          totalErrors++;
          phaseErrors[phase]++;
          if (res.errorText && /SQLITE_BUSY|database is locked/i.test(res.errorText)) {
            sqliteLockErrors++;
          }
          return false;
        }
        return true;
      };

      const cpuStart = process.cpuUsage();
      const tierStart = performance.now();

      const participants = studentAccounts.slice(0, tierUsers);

      await Promise.all(
        participants.map(async (student, idx) => {
          // 1. Concurrent Login
          const loginRes = await timedFetch(baseUrl, '/api/auth/login', {
            method: 'POST',
            body: { username: student.username, password: testPassword }
          });
          phaseLatencies.login.push(loginRes.elapsedMs);
          if (!checkErr('login', loginRes)) return;
          const token = loginRes.data.token as string;
          sampleMem();

          // 2. Concurrent Start Exam
          const startRes = await timedFetch(baseUrl, '/api/cbt/start', {
            method: 'POST',
            token,
            body: {
              scheduleId,
              tokenInput: tokenCode,
              deviceFingerprint: `lt-fp-${tierUsers}-${idx}`
            }
          });
          phaseLatencies.start.push(startRes.elapsedMs);
          if (!checkErr('start', startRes)) return;
          const sessionId = startRes.data.sessionId as number;
          const sessionToken = startRes.data.sessionToken as string;

          // 3. Fetch Session / Questions
          const sessRes = await timedFetch(baseUrl, `/api/cbt/session/${sessionId}`, { token });
          phaseLatencies.fetchSession.push(sessRes.elapsedMs);
          if (!checkErr('fetchSession', sessRes)) return;
          const questions: Array<{ question_id: number; question_alias_number: number }> = sessRes.data.questions || [];

          // 4. Initial Save Answers (all 5 questions — pick wrong answer on Q1 first, then change it!)
          for (let qIdx = 0; qIdx < questions.length; qIdx++) {
            const q = questions[qIdx];
            const initialAnswer = qIdx === 0 ? 'D' : answerKeys[qIdx]; // Q1 deliberately wrong first
            const saveRes = await timedFetch(baseUrl, '/api/cbt/answer', {
              method: 'POST',
              token,
              body: {
                sessionId,
                questionId: q.question_id,
                studentAnswer: initialAnswer,
                isDoubtful: qIdx === 0,
                answerVersion: 2,
                idempotencyKey: `lt-init-${tierUsers}-${idx}-${q.question_id}-${crypto.randomUUID()}`
              }
            });
            phaseLatencies.saveAnswerInitial.push(saveRes.elapsedMs);
            checkErr('saveAnswerInitial', saveRes);
          }

          // 5. Autosave / Change Answer on Q1 -> correct key ('A') so expected final score is 100
          if (questions[0]) {
            const updateRes = await timedFetch(baseUrl, '/api/cbt/answer', {
              method: 'POST',
              token,
              body: {
                sessionId,
                questionId: questions[0].question_id,
                studentAnswer: answerKeys[0],
                isDoubtful: false,
                answerVersion: 3,
                idempotencyKey: `lt-upd-${tierUsers}-${idx}-${questions[0].question_id}-${crypto.randomUUID()}`
              }
            });
            phaseLatencies.saveAnswerUpdate.push(updateRes.elapsedMs);
            checkErr('saveAnswerUpdate', updateRes);
          }

          // 6. Heartbeat / Timer Sync
          const syncRes = await timedFetch(baseUrl, '/api/cbt/session/sync-timer', {
            method: 'POST',
            token,
            body: { sessionId, sessionToken, isTabActive: true }
          });
          phaseLatencies.syncTimer.push(syncRes.elapsedMs);
          checkErr('syncTimer', syncRes);
          sampleMem();

          // 7. Submit Exam
          const submitRes = await timedFetch(baseUrl, '/api/cbt/finish', {
            method: 'POST',
            token,
            body: { sessionId }
          });
          phaseLatencies.submit.push(submitRes.elapsedMs);
          if (!checkErr('submit', submitRes)) return;

          // 8. Verify Answer Persistence & Exact Score Consistency (Expected = 100)
          const savedAnsCount = Number(
            (
              db
                .prepare(`SELECT COUNT(*) AS cnt FROM student_answers WHERE exam_session_id = ? AND student_answer IS NOT NULL AND student_answer != ''`)
                .get(sessionId) as { cnt: number }
            ).cnt
          );
          if (savedAnsCount !== questionIds.length) {
            answerLossCount += Math.max(1, questionIds.length - savedAnsCount);
          }

          const examResult = db
            .prepare(`SELECT total_score, pg_score, is_passed FROM exam_results WHERE exam_session_id = ?`)
            .get(sessionId) as { total_score: number; pg_score: number; is_passed: number } | undefined;
          if (!examResult || Math.abs(Number(examResult.total_score) - 100) > 0.01 || Number(examResult.is_passed) !== 1) {
            scoreMismatchCount++;
          }
          sampleMem();
        })
      );

      const tierDurationMs = performance.now() - tierStart;
      const cpuDelta = process.cpuUsage(cpuStart);

      const integrityRow = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      const fkViolations = db.prepare('PRAGMA foreign_key_check').all();

      const phasesSummary: Record<string, PhaseLatencyStats> = {};
      for (const [k, samples] of Object.entries(phaseLatencies)) {
        phasesSummary[k] = summarizeLatencies(samples, phaseErrors[k]);
      }

      const tierSummary: TierResult = {
        concurrentUsers: tierUsers,
        durationMs: Number(tierDurationMs.toFixed(1)),
        totalRequests,
        totalErrors,
        errorRatePercent: totalRequests > 0 ? Number(((totalErrors / totalRequests) * 100).toFixed(2)) : 0,
        sqliteLockErrors,
        answerLossCount,
        scoreMismatchCount,
        peakRssMb: Number((peakRss / (1024 * 1024)).toFixed(1)),
        peakHeapUsedMb: Number((peakHeap / (1024 * 1024)).toFixed(1)),
        cpuUserMs: Number((cpuDelta.user / 1000).toFixed(1)),
        cpuSystemMs: Number((cpuDelta.system / 1000).toFixed(1)),
        integrityCheck: integrityRow.integrity_check,
        foreignKeyViolations: fkViolations.length,
        phases: phasesSummary
      };

      allResults.push(tierSummary);
      console.log(`\n--- TIER ${tierUsers} CONCURRENT USERS ---`);
      console.log(
        `Duration: ${tierSummary.durationMs}ms | Requests: ${tierSummary.totalRequests} | Errors: ${tierSummary.totalErrors} (${tierSummary.errorRatePercent}%) | LockErr: ${tierSummary.sqliteLockErrors}`
      );
      console.log(
        `AnswerLoss: ${tierSummary.answerLossCount} | ScoreMismatch: ${tierSummary.scoreMismatchCount} | PeakRSS: ${tierSummary.peakRssMb}MB | Integrity: ${tierSummary.integrityCheck} | FK: ${tierSummary.foreignKeyViolations}`
      );
      console.log(
        `Latencies (p50 / p95 / max ms): login=${phasesSummary.login.p50Ms}/${phasesSummary.login.p95Ms}/${phasesSummary.login.maxMs}, start=${phasesSummary.start.p50Ms}/${phasesSummary.start.p95Ms}/${phasesSummary.start.maxMs}, save=${phasesSummary.saveAnswerInitial.p50Ms}/${phasesSummary.saveAnswerInitial.p95Ms}/${phasesSummary.saveAnswerInitial.maxMs}, submit=${phasesSummary.submit.p50Ms}/${phasesSummary.submit.p95Ms}/${phasesSummary.submit.maxMs}`
      );
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('\n[JSON_SUMMARY]');
  console.log(JSON.stringify(allResults, null, 2));
}

main().catch((err) => {
  console.error('[LoadTest Error]', err);
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
  process.exit(1);
});
