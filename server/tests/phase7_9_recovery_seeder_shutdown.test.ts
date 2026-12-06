import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

// Strictly isolate ALL Phase 7.9 tests in /tmp — NEVER touch production data/tka_smk_pro.db
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase7_9_'));
const defaultTestDbPath = path.join(tmpRoot, 'default_isolated.db');
const defaultTestBackupDir = path.join(tmpRoot, 'backups');

process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = defaultTestDbPath;
process.env.BACKUP_DIR = defaultTestBackupDir;
process.env.AUTO_BACKUP_INTERVAL_MINUTES = '0';
process.env.SEED_DEMO_DATA = 'true';
process.env.DEMO_SEED_ADMIN_PASSWORD = 'AdminTKA2026!';
process.env.DEMO_SEED_OPERATOR_PASSWORD = 'Operator2026!';
process.env.DEMO_SEED_GURU_PASSWORD = 'Guru2026!';
process.env.DEMO_SEED_PENGAWAS_PASSWORD = 'Pengawas2026!';
process.env.DEMO_SEED_SISWA_PASSWORD = 'Siswa2026!';

// Dynamic imports AFTER setting isolated DATABASE_PATH & BACKUP_DIR
const connectionMod = await import('../db/connection.js');
const migrationsMod = await import('../db/migrations.js');
const seederMod = await import('../db/seeder.js');
const backupMod = await import('../services/backupService.js');
const serverMod = await import('../../server.js');

const {
  getDatabase,
  closeDatabase,
  checkpointDatabase,
  verifyDatabaseIntegrity,
  verifyPostMigrationIntegrity,
  DatabaseIntegrityError
} = connectionMod;
const { runMigrations, getExpectedLatestMigrationVersion } = migrationsMod;
const { runSeeders, selectValidQuestionBankForDefaultSchedule } = seederMod;
const {
  createDatabaseBackup,
  restoreDatabaseBackup,
  createSqliteSnapshotBackup,
  verifySqliteSnapshot,
  pruneValidatedSnapshots,
  startScheduledBackups
} = backupMod;
const { startServer } = serverMod;

function makeIsolatedDbPath(name: string): string {
  return path.join(tmpRoot, `${name}_${Date.now()}_${Math.random().toString(16).slice(2, 6)}.db`);
}

function switchIsolatedDb(dbPath: string, backupDir?: string): DatabaseSync {
  closeDatabase({ checkpoint: true });
  process.env.DATABASE_PATH = dbPath;
  process.env.BACKUP_DIR = backupDir || path.join(tmpRoot, `backups_${path.basename(dbPath, '.db')}`);
  return getDatabase();
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function httpGetJson(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
  });
}

async function waitForHealth(port: number, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await httpGetJson(`http://127.0.0.1:${port}/api/health`);
      if (res.status === 200) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server on port ${port} did not become healthy within ${timeoutMs} ms`);
}

test.after(() => {
  closeDatabase({ checkpoint: true });
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // Best-effort temp cleanup
  }
});

// ============================================================================
// TEST 1: Seeder pada database kosong
// ============================================================================
test('Phase 7.9 [1/15]: Seeder pada database kosong berjalan bersih tanpa pelanggaran FK', () => {
  const dbPath = makeIsolatedDbPath('t1_empty');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);
  runSeeders(db);

  const report = verifyPostMigrationIntegrity(db, getExpectedLatestMigrationVersion(), dbPath);
  assert.equal(report.ok, true);
  assert.equal(report.journalMode, 'wal');
  assert.equal(report.foreignKeysEnabled, true);
  assert.equal(report.synchronousLevel, 2, 'Default synchronous level must be FULL (2)');
  assert.equal(report.foreignKeyViolations.length, 0);

  const rolesCount = (db.prepare('SELECT COUNT(*) as c FROM roles').get() as { c: number }).c;
  const banksCount = (db.prepare('SELECT COUNT(*) as c FROM question_banks').get() as { c: number }).c;
  const schedCount = (db.prepare('SELECT COUNT(*) as c FROM exam_schedules').get() as { c: number }).c;
  const auditCount = (db.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action = 'SEED_DATABASE'").get() as { c: number }).c;

  assert.equal(rolesCount, 5);
  assert.equal(banksCount, 1);
  assert.equal(schedCount, 1);
  assert.equal(auditCount, 1);
});

// ============================================================================
// TEST 2: Seeder pada database dengan bank soal ID != 1 (misal ID 856) & user ID != 1
// ============================================================================
test('Phase 7.9 [2/15]: Seeder pada database produksi dengan question_banks ID=856 (tanpa ID=1) tidak memicu SQLITE_CONSTRAINT_FOREIGNKEY (787)', () => {
  const dbPath = makeIsolatedDbPath('t2_non_one_ids');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);

  // Simulate production DB where IDs started at higher values (e.g. after imports/deletions)
  db.prepare("INSERT INTO roles (id, name, display_name) VALUES (10, 'admin', 'Administrator')").run();
  db.prepare("INSERT INTO roles (id, name, display_name) VALUES (20, 'operator', 'Operator')").run();
  db.prepare("INSERT INTO roles (id, name, display_name) VALUES (30, 'guru', 'Guru')").run();
  db.prepare("INSERT INTO roles (id, name, display_name) VALUES (40, 'pengawas', 'Pengawas')").run();
  db.prepare("INSERT INTO roles (id, name, display_name) VALUES (50, 'peserta', 'Peserta')").run();

  db.prepare("INSERT INTO academic_years (id, code, name, semester, is_active) VALUES (5, '20261', '2026/2027 Ganjil', 'Ganjil', 1)").run();
  db.prepare("INSERT INTO departments (id, code, name) VALUES (12, 'TKJ', 'Teknik Komputer dan Jaringan')").run();
  db.prepare("INSERT INTO classes (id, code, name, level, department_id, academic_year_id) VALUES (34, 'XII-TKJ-1', 'XII TKJ 1', 'XII', 12, 5)").run();
  db.prepare("INSERT INTO users (id, username, password_hash, salt, full_name, role_id) VALUES (77, 'admin_real', 'h', 's', 'Admin Sekolah', 10)").run();
  db.prepare("INSERT INTO subjects (id, code, name, department_id, level) VALUES (91, 'PROD-TKJ', 'Produktif TKJ', 12, 'XII')").run();
  db.prepare(`
    INSERT INTO question_banks (id, code, title, subject_id, academic_year_id, department_id, class_id, level, status)
    VALUES (856, 'BNK-REAL-856', 'Bank Soal Produksi ID 856', 91, 5, 12, 34, 'XII', 'ACTIVE')
  `).run();

  // exam_schedules is intentionally EMPTY — previously this crashed with SQLITE_CONSTRAINT_FOREIGNKEY (787)
  assert.doesNotThrow(() => {
    runSeeders(db);
  });

  const report = verifyDatabaseIntegrity(db, dbPath);
  assert.equal(report.ok, true);
  assert.equal(report.foreignKeyViolations.length, 0);

  // Production DB already had master data, so default demo schedule must NOT be injected automatically
  const schedCount = (db.prepare('SELECT COUNT(*) as c FROM exam_schedules').get() as { c: number }).c;
  assert.equal(schedCount, 0, 'Must NOT inject unwanted demo schedule into existing production DB');
});

// ============================================================================
// TEST 3: Seeder saat exam_schedules kosong & bank valid ID 856 tersedia (kebijakan eksplisit vs default)
// ============================================================================
test('Phase 7.9 [3/15]: Seeder dengan allowDefaultScheduleOnExistingDb memilih question_bank_id=856 & target_class_ids aktual', () => {
  const dbPath = makeIsolatedDbPath('t3_explicit_schedule');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);

  db.prepare("INSERT INTO roles (id, name, display_name) VALUES (10, 'admin', 'Administrator')").run();
  db.prepare("INSERT INTO academic_years (id, code, name, semester, is_active) VALUES (9, '20261', '2026/2027 Ganjil', 'Ganjil', 1)").run();
  db.prepare("INSERT INTO departments (id, code, name) VALUES (15, 'RPL', 'Rekayasa Perangkat Lunak')").run();
  db.prepare("INSERT INTO classes (id, code, name, level, department_id, academic_year_id) VALUES (44, 'XII-RPL-1', 'XII RPL 1', 'XII', 15, 9)").run();
  db.prepare("INSERT INTO users (id, username, password_hash, salt, full_name, role_id) VALUES (88, 'admin88', 'h', 's', 'Admin 88', 10)").run();
  db.prepare("INSERT INTO subjects (id, code, name, department_id, level) VALUES (66, 'RPL-1', 'Pemrograman Web', 15, 'XII')").run();
  db.prepare(`
    INSERT INTO question_banks (id, code, title, subject_id, academic_year_id, department_id, class_id, level, status)
    VALUES (856, 'BNK-RPL-856', 'Bank RPL Valid', 66, 9, 15, 44, 'XII', 'ACTIVE')
  `).run();

  const candidate = selectValidQuestionBankForDefaultSchedule(db);
  assert.ok(candidate);
  assert.equal(candidate.id, 856);
  assert.equal(candidate.subject_id, 66);
  assert.equal(candidate.academic_year_id, 9);

  runSeeders(db, { allowDefaultScheduleOnExistingDb: true });

  const sched = db.prepare('SELECT question_bank_id, academic_year_id, target_class_ids FROM exam_schedules LIMIT 1').get() as {
    question_bank_id: number;
    academic_year_id: number;
    target_class_ids: string;
  };
  assert.equal(sched.question_bank_id, 856);
  assert.equal(sched.academic_year_id, 9);
  assert.deepEqual(JSON.parse(sched.target_class_ids), ['44']);

  const auditRow = db.prepare("SELECT user_id FROM audit_logs WHERE action = 'SEED_DATABASE' ORDER BY id DESC LIMIT 1").get() as {
    user_id: number;
  };
  assert.equal(auditRow.user_id, 88, 'Audit log user_id must reference actual admin user ID 88, not hardcoded 1');
  assert.equal(verifyDatabaseIntegrity(db, dbPath).ok, true);
});

// ============================================================================
// TEST 4: Seeder saat tidak ada bank soal ACTIVE yang valid
// ============================================================================
test('Phase 7.9 [4/15]: Seeder melewati pembuatan jadwal bawaan dengan aman jika tidak ada bank soal ACTIVE valid', () => {
  const dbPath = makeIsolatedDbPath('t4_no_active_bank');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);

  db.prepare("INSERT INTO roles (id, name, display_name) VALUES (1, 'admin', 'Admin')").run();
  db.prepare("INSERT INTO academic_years (id, code, name, semester, is_active) VALUES (2, '20261', '2026/2027', 'Ganjil', 1)").run();
  db.prepare("INSERT INTO departments (id, code, name) VALUES (3, 'AKL', 'Akuntansi')").run();
  db.prepare("INSERT INTO subjects (id, code, name, department_id, level) VALUES (4, 'AKL-1', 'Akuntansi Dasar', 3, 'XII')").run();
  // Only a DRAFT bank exists — not eligible for default exam schedule
  db.prepare(`
    INSERT INTO question_banks (id, code, title, subject_id, academic_year_id, department_id, level, status)
    VALUES (900, 'BNK-DRAFT', 'Bank Masih Draft', 4, 2, 3, 'XII', 'DRAFT')
  `).run();

  assert.equal(selectValidQuestionBankForDefaultSchedule(db), null);
  assert.doesNotThrow(() => {
    runSeeders(db, { allowDefaultScheduleOnExistingDb: true });
  });

  const schedCount = (db.prepare('SELECT COUNT(*) as c FROM exam_schedules').get() as { c: number }).c;
  assert.equal(schedCount, 0);
  assert.equal(verifyDatabaseIntegrity(db, dbPath).ok, true);
});

// ============================================================================
// TEST 5: Seeder dijalankan dua kali berturut-turut (Idempotency)
// ============================================================================
test('Phase 7.9 [5/15]: Seeder idempotent saat dijalankan berulang kali tanpa duplikasi data maupun audit log', () => {
  const dbPath = makeIsolatedDbPath('t5_idempotent');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);
  runSeeders(db);

  const tables = [
    'roles', 'permissions', 'role_permissions', 'school_settings', 'academic_years',
    'departments', 'classes', 'users', 'teachers', 'supervisors', 'students',
    'subjects', 'question_banks', 'questions', 'question_options', 'exam_schedules', 'audit_logs'
  ];

  const snapshotBefore = Object.fromEntries(
    tables.map((t) => [t, (db.prepare(`SELECT COUNT(*) as c FROM ${t}`).get() as { c: number }).c])
  );

  // Execute Seeder a second and third time
  runSeeders(db);
  runSeeders(db);

  const snapshotAfter = Object.fromEntries(
    tables.map((t) => [t, (db.prepare(`SELECT COUNT(*) as c FROM ${t}`).get() as { c: number }).c])
  );

  assert.deepEqual(snapshotAfter, snapshotBefore);
});

// ============================================================================
// TEST 6: Startup setelah simulasi shutdown normal
// ============================================================================
test('Phase 7.9 [6/15]: Startup ulang setelah graceful shutdown normal berhasil penuh dan data utuh', async () => {
  const dbPath = makeIsolatedDbPath('t6_normal_restart');
  switchIsolatedDb(dbPath);
  closeDatabase({ checkpoint: false });

  const srv1 = await startServer({ port: 0, host: '127.0.0.1', skipVite: true, attachProcessSignals: false });
  const health1 = await httpGetJson(`http://127.0.0.1:${srv1.port}/api/health`);
  assert.equal(health1.status, 200);

  // Write a real record before clean shutdown
  getDatabase()
    .prepare("INSERT INTO audit_logs (user_id, action, module, details) VALUES (NULL, 'TEST_PERSIST', 'Phase79', 'normal shutdown test')")
    .run();

  const exitCode1 = await srv1.shutdown('SIGINT', false);
  assert.equal(exitCode1, 0);

  // Second full startup on same DB file
  const srv2 = await startServer({ port: 0, host: '127.0.0.1', skipVite: true, attachProcessSignals: false });
  const health2 = await httpGetJson(`http://127.0.0.1:${srv2.port}/api/health`);
  assert.equal(health2.status, 200);

  const persisted = getDatabase()
    .prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action = 'TEST_PERSIST'")
    .get() as { c: number };
  assert.equal(persisted.c, 1);

  const exitCode2 = await srv2.shutdown('SIGTERM', false);
  assert.equal(exitCode2, 0);
});

// ============================================================================
// TEST 7: Startup setelah transaksi SQLite yang dibatalkan & pemulihan WAL
// ============================================================================
test('Phase 7.9 [7/15]: Pemulihan WAL setelah transaksi dibatalkan (rollback) & uncheckpointed WAL frames', () => {
  const dbPath = makeIsolatedDbPath('t7_aborted_tx_wal');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);
  runSeeders(db);

  // Commit one record, then start & abort a second transaction
  db.exec('BEGIN IMMEDIATE;');
  db.prepare("INSERT INTO departments (code, name) VALUES ('COMMITTED', 'Jurusan Valid')").run();
  db.exec('COMMIT;');

  db.exec('BEGIN IMMEDIATE;');
  db.prepare("INSERT INTO departments (code, name) VALUES ('ABORTED', 'Jurusan Harus Hilang')").run();
  db.exec('ROLLBACK;');

  // Close WITHOUT checkpointing to simulate WAL file still holding frames upon reopening
  closeDatabase({ checkpoint: false });

  const reopened = getDatabase();
  const report = verifyDatabaseIntegrity(reopened, dbPath);
  assert.equal(report.ok, true);
  assert.equal(report.foreignKeyViolations.length, 0);

  const committed = reopened.prepare("SELECT COUNT(*) as c FROM departments WHERE code = 'COMMITTED'").get() as { c: number };
  const aborted = reopened.prepare("SELECT COUNT(*) as c FROM departments WHERE code = 'ABORTED'").get() as { c: number };
  assert.equal(committed.c, 1);
  assert.equal(aborted.c, 0);
});

// ============================================================================
// TEST 8: Database dengan Foreign Key rusak -> startup dihentikan & file tetap aman
// ============================================================================
test('Phase 7.9 [8/15]: Database dengan Foreign Key rusak menghentikan startup tanpa mereset file DB', async () => {
  const dbPath = makeIsolatedDbPath('t8_corrupt_fk');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);
  runSeeders(db);

  // Deliberately inject an orphaned foreign key (simulating external corruption)
  db.exec('PRAGMA foreign_keys = OFF;');
  db.prepare(`
    INSERT INTO exam_schedules (
      code, title, question_bank_id, academic_year_id, start_time, end_time, duration_minutes, target_class_ids, current_token, is_active
    ) VALUES (
      'CORRUPT-SCHED', 'Jadwal FK Rusak', 999999, 1, '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', 60, '["1"]', 'BROKEN', 1
    )
  `).run();
  db.exec('PRAGMA foreign_keys = ON;');
  closeDatabase({ checkpoint: true });

  // Attempt full server startup — MUST fail loudly at Step 2 with DatabaseIntegrityError
  await assert.rejects(
    async () => {
      await startServer({ port: 0, host: '127.0.0.1', skipVite: true, attachProcessSignals: false });
    },
    (err: unknown) => {
      assert.ok(err instanceof DatabaseIntegrityError);
      assert.ok(err.report.foreignKeyViolations.length >= 1);
      assert.equal(err.report.foreignKeyViolations[0].table, 'exam_schedules');
      assert.match(err.message, /Startup dihentikan/i);
      return true;
    }
  );

  // Verify database file was preserved untouched (not deleted or reset)
  assert.equal(fs.existsSync(dbPath), true);
  assert.ok(fs.statSync(dbPath).size > 0);
  closeDatabase({ checkpoint: false });
});

// ============================================================================
// TEST 9 & 10: Real Child-Process SIGINT (Ctrl+C) & SIGTERM Graceful Shutdown
// ============================================================================
for (const signalName of ['SIGINT', 'SIGTERM'] as const) {
  const testNum = signalName === 'SIGINT' ? '9/15' : '10/15';
  test(`Phase 7.9 [${testNum}]: Proses server nyata merespons ${signalName} dengan graceful shutdown (exit 0) & WAL bersih`, async () => {
    const dbPath = makeIsolatedDbPath(`t_${signalName.toLowerCase()}`);
    const port = await getFreePort();
    const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');

    const child = spawn(tsxBin, ['server.ts', '--prod'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        DATABASE_PATH: dbPath,
        BACKUP_DIR: path.join(tmpRoot, `bkp_${signalName}`),
        AUTO_BACKUP_INTERVAL_MINUTES: '0',
        SHUTDOWN_TIMEOUT_MS: '5000'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });

    try {
      await waitForHealth(port, 15_000);

      const exitPromise = new Promise<{ code: number | null; sig: NodeJS.Signals | null }>((resolve) => {
        child.once('exit', (code, sig) => resolve({ code, sig }));
      });

      child.kill(signalName);
      const { code, sig } = await exitPromise;

      assert.equal(code, 0, `Expected clean exit code 0 on ${signalName}, got code=${code}, sig=${sig}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
      assert.match(stdout, /\[Shutdown\] Menerima sinyal/);
      assert.match(stdout, /\[Shutdown\] SQLite WAL checkpoint/);

      // Reopen DB after child shutdown and verify 100% clean integrity
      const ro = new DatabaseSync(dbPath, { readOnly: true });
      try {
        const qc = ro.prepare('PRAGMA quick_check').all() as Array<{ quick_check: string }>;
        const fk = ro.prepare('PRAGMA foreign_key_check').all();
        assert.equal(qc[0]?.quick_check, 'ok');
        assert.equal(fk.length, 0);
      } finally {
        ro.close();
      }
    } finally {
      if (child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }
  });
}

// ============================================================================
// TEST 11: Shutdown saat ada request HTTP aktif (draining + tolak request baru)
// ============================================================================
test('Phase 7.9 [11/15]: Graceful shutdown menyelesaikan request aktif & menolak request baru dengan HTTP 503', async () => {
  const dbPath = makeIsolatedDbPath('t11_inflight_drain');
  switchIsolatedDb(dbPath);
  closeDatabase({ checkpoint: false });

  const srv = await startServer({ port: 0, host: '127.0.0.1', skipVite: true, attachProcessSignals: false });

  // Mount a slow test endpoint (valid because skipVite=true & dev mode has no catch-all)
  let slowStartedResolve!: () => void;
  const slowStarted = new Promise<void>((r) => {
    slowStartedResolve = r;
  });

  srv.app.get('/__test_slow_cbt_save', async (_req, res) => {
    slowStartedResolve();
    await new Promise((r) => setTimeout(r, 350));
    res.status(200).json({ saved: true });
  });

  // Start slow in-flight request
  const inflightPromise = httpGetJson(`http://127.0.0.1:${srv.port}/__test_slow_cbt_save`);
  await slowStarted;

  // Trigger shutdown WHILE the request is mid-flight, plus verify duplicate shutdown call is ignored
  const shutdownPromise = srv.shutdown('SIGTERM', false);
  const duplicateShutdownPromise = srv.shutdown('SIGINT', false);
  assert.equal(shutdownPromise, duplicateShutdownPromise, 'Duplicate shutdown signal must reuse active shutdown promise');

  // Attempt a brand-new request after shutdown started (should get 503 or connection refused)
  let newReqOutcome: '503' | 'REFUSED' | 'OTHER' = 'OTHER';
  try {
    const secondRes = await httpGetJson(`http://127.0.0.1:${srv.port}/api/health`);
    if (secondRes.status === 503) newReqOutcome = '503';
  } catch {
    newReqOutcome = 'REFUSED';
  }

  const inflightRes = await inflightPromise;
  const exitCode = await shutdownPromise;

  assert.equal(inflightRes.status, 200, 'In-flight request must finish cleanly before server stops');
  assert.equal(JSON.parse(inflightRes.body).saved, true);
  assert.ok(newReqOutcome === '503' || newReqOutcome === 'REFUSED', `Expected 503 or REFUSED, got ${newReqOutcome}`);
  assert.equal(exitCode, 0);
});

// ============================================================================
// TEST 12: Reopen database pasca-shutdown tanpa korupsi
// ============================================================================
test('Phase 7.9 [12/15]: Reopen database setelah shutdown normal berjalan bersih tanpa korupsi', () => {
  const dbPath = makeIsolatedDbPath('t12_reopen');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);
  runSeeders(db);

  for (let i = 1; i <= 15; i++) {
    db.prepare("INSERT INTO audit_logs (user_id, action, module, details) VALUES (NULL, ?, 'Phase79', 'reopen write')").run(
      `REOPEN_ROW_${i}`
    );
  }
  closeDatabase({ checkpoint: true });

  const reopened = getDatabase();
  const report = verifyDatabaseIntegrity(reopened, dbPath);
  assert.equal(report.ok, true);
  assert.equal(report.quickCheckMessages[0], 'ok');
  assert.equal(report.foreignKeyViolations.length, 0);

  const count = (reopened.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action LIKE 'REOPEN_ROW_%'").get() as { c: number }).c;
  assert.equal(count, 15);
});

// ============================================================================
// TEST 13: WAL checkpoint tanpa korupsi data
// ============================================================================
test('Phase 7.9 [13/15]: WAL checkpoint TRUNCATE menyinkronkan frame WAL tanpa korupsi data', () => {
  const dbPath = makeIsolatedDbPath('t13_wal_checkpoint');
  const db = switchIsolatedDb(dbPath);
  runMigrations(db);
  runSeeders(db);

  for (let i = 1; i <= 25; i++) {
    db.prepare("INSERT INTO audit_logs (user_id, action, module, details) VALUES (NULL, ?, 'Phase79', 'wal write')").run(
      `WAL_BATCH_${i}`
    );
  }

  const cp = checkpointDatabase('TRUNCATE', db);
  assert.equal(cp.skipped, false);
  assert.equal(cp.busy, 0);

  const report = verifyDatabaseIntegrity(db, dbPath);
  assert.equal(report.ok, true);
  assert.equal(report.foreignKeyViolations.length, 0);

  const count = (db.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action LIKE 'WAL_BATCH_%'").get() as { c: number }).c;
  assert.equal(count, 25);
});

// ============================================================================
// TEST 14: Backup & Restore terisolasi (JSON WAL-consistent + SQLite Snapshot + retensi aman)
// ============================================================================
test('Phase 7.9 [14/15]: Backup & Restore WAL-safe (JSON + SQLite Snapshot), eksklusi dapodik_configs & retensi aman', async () => {
  const dbPath = makeIsolatedDbPath('t14_backup_restore');
  const backupDir = path.join(tmpRoot, 't14_backups');
  const db = switchIsolatedDb(dbPath, backupDir);
  runMigrations(db);
  runSeeders(db);

  // Store sensitive token in dapodik_configs (must NEVER leak into JSON backup)
  db.prepare(
    `INSERT OR REPLACE INTO dapodik_configs (id, host, port, npsn, token_encrypted)
     VALUES (1, '192.168.1.10', 5774, '69990338', 'SUPER_SECRET_ENC_BLOB')`
  ).run();

  // 1) WAL-consistent JSON backup
  const jsonBackup = createDatabaseBackup(undefined, 'Phase 7.9 Test JSON');
  const jsonPath = path.join(backupDir, jsonBackup.filename);
  assert.equal(fs.existsSync(jsonPath), true);
  const jsonText = fs.readFileSync(jsonPath, 'utf8');
  assert.equal(jsonText.includes('SUPER_SECRET_ENC_BLOB'), false, 'dapodik_configs token MUST NOT appear in JSON backup');
  assert.equal(jsonText.includes('"dapodik_configs"'), false);

  // 2) Native WAL-safe SQLite binary snapshot backup (3 snapshots -> test safe retention pruning)
  const snap1 = await createSqliteSnapshotBackup(undefined, 'Snap 1');
  const snap2 = await createSqliteSnapshotBackup(undefined, 'Snap 2');
  const snap3 = await createSqliteSnapshotBackup(undefined, 'Snap 3');

  assert.equal(snap1.quickCheckOk, true);
  assert.equal(snap1.foreignKeyViolationsCount, 0);
  assert.ok(snap3.checksum.length === 64);

  const verifiedSnap = verifySqliteSnapshot(snap3.filePath);
  assert.equal(verifiedSnap.ok, true);
  assert.equal(verifiedSnap.checksum, snap3.checksum);

  // Prune to keep 2 validated snapshots
  const pruned = pruneValidatedSnapshots(2);
  assert.equal(pruned, 1);
  assert.equal(fs.existsSync(snap1.filePath), false);
  assert.equal(fs.existsSync(snap2.filePath), true);
  assert.equal(fs.existsSync(snap3.filePath), true);

  // Verify scheduled backup handle can start & stop cleanly
  const schedHandle = startScheduledBackups({ intervalMinutes: 60, retentionCount: 5 });
  assert.equal(schedHandle.enabled, true);
  schedHandle.stop();

  // Verify encrypted dapodik_configs preserved across JSON restore
  const restoreOutcome = restoreDatabaseBackup(jsonText, undefined);
  assert.equal(restoreOutcome.success, true);
  const dapCfg = db.prepare('SELECT token_encrypted FROM dapodik_configs WHERE id = 1').get() as {
    token_encrypted: string;
  };
  assert.equal(dapCfg.token_encrypted, 'SUPER_SECRET_ENC_BLOB');
  assert.equal(verifyDatabaseIntegrity(db, dbPath).ok, true);
});

// ============================================================================
// TEST 15: Integritas data ujian (exam_sessions, student_answers, exam_results) pasca-recovery & restore
// ============================================================================
test('Phase 7.9 [15/15]: Data hasil ujian, jawaban siswa & sesi ujian tetap utuh setelah recovery & restore', async () => {
  const dbPath = makeIsolatedDbPath('t15_exam_integrity');
  const backupDir = path.join(tmpRoot, 't15_backups');
  const db = switchIsolatedDb(dbPath, backupDir);
  runMigrations(db);
  runSeeders(db);

  const student = db.prepare('SELECT id FROM students ORDER BY id ASC LIMIT 1').get() as { id: number };
  const schedule = db.prepare('SELECT id, question_bank_id FROM exam_schedules ORDER BY id ASC LIMIT 1').get() as {
    id: number;
    question_bank_id: number;
  };
  const question = db
    .prepare('SELECT id FROM questions WHERE question_bank_id = ? ORDER BY id ASC LIMIT 1')
    .get(schedule.question_bank_id) as { id: number };

  const sessId = Number(
    db
      .prepare(
        `INSERT INTO exam_sessions (exam_schedule_id, student_id, status, started_at, finished_at)
         VALUES (?, ?, 'SUBMITTED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      .run(schedule.id, student.id).lastInsertRowid
  );
  db.prepare(
    `INSERT INTO student_answers (exam_session_id, question_id, student_id, question_alias_number, student_answer, is_correct, score_awarded)
     VALUES (?, ?, ?, 1, 'B', 1, 10.0)`
  ).run(sessId, question.id, student.id);
  db.prepare(
    `INSERT INTO exam_results (exam_session_id, student_id, exam_schedule_id, pg_score, total_score, is_passed)
     VALUES (?, ?, ?, 88.5, 88.5, 1)`
  ).run(sessId, student.id, schedule.id);

  const jsonBackup = createDatabaseBackup(undefined, 'Pre-incident exam backup');
  const snap = await createSqliteSnapshotBackup(undefined, 'Pre-incident exam snapshot');
  const jsonText = fs.readFileSync(path.join(backupDir, jsonBackup.filename), 'utf8');

  // Verify SQLite binary snapshot preserves exact exam result & student answer
  const snapDb = new DatabaseSync(snap.filePath, { readOnly: true });
  try {
    const snapResult = snapDb.prepare('SELECT total_score, is_passed FROM exam_results WHERE exam_session_id = ?').get(sessId) as {
      total_score: number;
      is_passed: number;
    };
    const snapAns = snapDb.prepare('SELECT student_answer, score_awarded FROM student_answers WHERE exam_session_id = ?').get(sessId) as {
      student_answer: string;
      score_awarded: number;
    };
    assert.equal(snapResult.total_score, 88.5);
    assert.equal(snapResult.is_passed, 1);
    assert.equal(snapAns.student_answer, 'B');
    assert.equal(snapAns.score_awarded, 10.0);
  } finally {
    snapDb.close();
  }

  // Simulate post-recovery restore and confirm all exam data is 100% intact
  db.prepare('DELETE FROM exam_results').run();
  assert.equal((db.prepare('SELECT COUNT(*) as c FROM exam_results').get() as { c: number }).c, 0);

  const restoreOutcome = restoreDatabaseBackup(jsonText, undefined);
  assert.equal(restoreOutcome.success, true);

  const restoredScore = db
    .prepare('SELECT total_score, is_passed FROM exam_results WHERE exam_session_id = ?')
    .get(sessId) as { total_score: number; is_passed: number };
  const restoredAns = db
    .prepare('SELECT student_answer, score_awarded FROM student_answers WHERE exam_session_id = ?')
    .get(sessId) as { student_answer: string; score_awarded: number };

  assert.equal(restoredScore.total_score, 88.5);
  assert.equal(restoredScore.is_passed, 1);
  assert.equal(restoredAns.student_answer, 'B');
  assert.equal(restoredAns.score_awarded, 10.0);
  assert.equal(verifyDatabaseIntegrity(db, dbPath).ok, true);
});

// ============================================================================
// BENCHMARK: PRAGMA synchronous = FULL vs NORMAL untuk autosave CBT
// ============================================================================
test('Phase 7.9 [Benchmark]: Evaluasi latensi autosave CBT (100 transaksi) synchronous=FULL vs NORMAL', () => {
  const measureMode = (mode: 'FULL' | 'NORMAL'): { totalMs: number; avgMs: number } => {
    const dbPath = makeIsolatedDbPath(`bench_${mode.toLowerCase()}`);
    const db = new DatabaseSync(dbPath);
    try {
      db.exec('PRAGMA foreign_keys = ON;');
      db.exec('PRAGMA journal_mode = WAL;');
      db.exec(`PRAGMA synchronous = ${mode};`);
      db.exec('PRAGMA temp_store = MEMORY;');
      db.exec('PRAGMA busy_timeout = 15000;');
      db.exec(`
        CREATE TABLE cbt_autosave_bench (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id INTEGER NOT NULL,
          question_id INTEGER NOT NULL,
          answer_text TEXT NOT NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);
      const stmt = db.prepare(
        'INSERT INTO cbt_autosave_bench (session_id, question_id, answer_text) VALUES (?, ?, ?)'
      );
      const t0 = performance.now();
      for (let i = 1; i <= 100; i++) {
        stmt.run(1, i, `OPTION_${(i % 5) + 1}`);
      }
      const totalMs = performance.now() - t0;
      return { totalMs, avgMs: totalMs / 100 };
    } finally {
      db.close();
    }
  };

  const fullStats = measureMode('FULL');
  const normalStats = measureMode('NORMAL');

  console.log(
    `[Benchmark SQLite WAL 100 CBT Autosaves] FULL: total=${fullStats.totalMs.toFixed(1)}ms (avg=${fullStats.avgMs.toFixed(2)}ms/write) | NORMAL: total=${normalStats.totalMs.toFixed(1)}ms (avg=${normalStats.avgMs.toFixed(2)}ms/write)`
  );

  // Sanity guard: FULL must still finish well under reasonable latency for interactive CBT autosave
  assert.ok(fullStats.avgMs < 200, `Unexpectedly slow FULL sync latency: ${fullStats.avgMs}ms/write`);
  assert.ok(normalStats.avgMs >= 0);
});
