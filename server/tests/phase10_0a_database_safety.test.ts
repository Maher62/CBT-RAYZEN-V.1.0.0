import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import {
  DatabaseSafetyError,
  PROJECT_ROOT,
  assertSafeDestructiveOperation,
  getDefaultProductionBackupDirectory,
  getDefaultProductionDatabasePath,
  isPathInsideOrEqual,
  safeCleanupTestDirectory,
  validateTestBackupDirectory,
  validateTestDatabasePath
} from '../db/safetyGuard.js';
import {
  closeDatabase,
  getDatabase,
  getDatabaseMode,
  getDatabasePath
} from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import * as backupService from '../services/backupService.js';
import * as resetService from '../services/resetService.js';

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function createDummyProductionDb(parentDir: string): { dbPath: string; initialSha256: string } {
  const uniqueName = `dummy_prod_school_${crypto.randomBytes(4).toString('hex')}.db`;
  const dummyProdPath = path.join(parentDir, uniqueName);
  const db = new DatabaseSync(dummyProdPath);
  try {
    db.exec(`
      CREATE TABLE school_records (id INTEGER PRIMARY KEY, name TEXT NOT NULL, score INTEGER NOT NULL);
      INSERT INTO school_records (name, score) VALUES ('SMK AL-IHSAN KRIAN', 98), ('PESERTA_001', 92);
    `);
  } finally {
    db.close();
  }
  return { dbPath: dummyProdPath, initialSha256: sha256File(dummyProdPath) };
}

// Primary isolated environment for this safety test suite
const primaryEnv = createIsolatedTestEnv('phase10_0a_safety', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

// Separate temporary directory to host dummy production DB simulations (never touches real data/)
const dummyProdRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cbt_test_dummy_prod_'));

after(() => {
  delete process.env.CBT_PRODUCTION_DB_PATH;
  primaryEnv.cleanup();
  safeCleanupTestDirectory(dummyProdRoot);
});

describe('PHASE 10.0A — DATABASE & TEST SAFETY HARDENING', () => {
  test('1. Test runs on isolated temporary database strictly inside OS tmpdir and outside data/', () => {
    assert.equal(getDatabaseMode(), 'test');
    const resolvedDbPath = getDatabasePath();
    assert.equal(resolvedDbPath, primaryEnv.dbPath);
    assert.equal(isPathInsideOrEqual(resolvedDbPath, os.tmpdir()), true);
    assert.equal(isPathInsideOrEqual(resolvedDbPath, path.join(PROJECT_ROOT, 'data')), false);
    assert.notEqual(resolvedDbPath, getDefaultProductionDatabasePath());

    const db = getDatabase();
    runMigrations(db);
    runSeeders(db);
    assert.equal(fs.existsSync(resolvedDbPath), true);
  });

  test('2. Two isolated test environments use completely separate temporary DBs with zero shared state', () => {
    const envA = createIsolatedTestEnv('isolation_suite_a');
    const dbA = getDatabase();
    runMigrations(dbA);
    dbA.exec(`INSERT INTO audit_logs (action, module, details) VALUES ('ONLY_IN_A', 'Safety', 'marker_a')`);
    const countA = (dbA.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'ONLY_IN_A'").get() as { c: number }).c;
    assert.equal(countA, 1);

    const envB = createIsolatedTestEnv('isolation_suite_b');
    assert.notEqual(envA.dbPath, envB.dbPath);
    assert.notEqual(envA.backupDir, envB.backupDir);

    const dbB = getDatabase();
    runMigrations(dbB);
    const leakedCount = (dbB.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'ONLY_IN_A'").get() as { c: number }).c;
    assert.equal(leakedCount, 0, 'State from Suite A must never appear in Suite B');

    envB.cleanup();
    envA.cleanup();

    // Restore primaryEnv env vars for subsequent tests
    process.env.DATABASE_PATH = primaryEnv.dbPath;
    process.env.BACKUP_DIR = primaryEnv.backupDir;
  });

  test('3. Fail-closed SAFETY BLOCK when targeting production DB, repo data/, reserved filename, or symlink escape', () => {
    const prodDb = getDefaultProductionDatabasePath();
    assert.throws(
      () => validateTestDatabasePath(prodDb),
      (err: unknown) =>
        err instanceof DatabaseSafetyError &&
        err.code === 'TEST_DB_TARGETS_PRODUCTION' &&
        err.message.includes('SAFETY BLOCK')
    );

    // Any path inside repository data/ (not relying solely on filename!)
    const otherInsideData = path.join(PROJECT_ROOT, 'data', 'some_random_test.db');
    assert.throws(
      () => validateTestDatabasePath(otherInsideData),
      (err: unknown) =>
        err instanceof DatabaseSafetyError &&
        err.code === 'TEST_DB_INSIDE_DATA_DIR' &&
        err.message.includes('SAFETY BLOCK')
    );

    // Reserved production filename even inside tmpdir
    const reservedInTmp = path.join(dummyProdRoot, 'tka_smk_pro.db');
    assert.throws(
      () => validateTestDatabasePath(reservedInTmp),
      (err: unknown) =>
        err instanceof DatabaseSafetyError &&
        err.code === 'TEST_DB_RESERVED_FILENAME' &&
        err.message.includes('SAFETY BLOCK')
    );

    // Symlink inside tmpdir pointing to repo data/ must be defeated by realpathSync
    const symlinkPath = path.join(dummyProdRoot, 'sneaky_link');
    try {
      fs.symlinkSync(path.join(PROJECT_ROOT, 'data'), symlinkPath, 'dir');
      assert.throws(
        () => validateTestDatabasePath(path.join(symlinkPath, 'sneaky.db')),
        (err: unknown) =>
          err instanceof DatabaseSafetyError &&
          err.code === 'TEST_DB_INSIDE_DATA_DIR' &&
          err.message.includes('SAFETY BLOCK')
      );
    } finally {
      if (fs.existsSync(symlinkPath)) {
        fs.unlinkSync(symlinkPath);
      }
    }
  });

  test('4. Fail-closed SAFETY BLOCK when test DB config is empty, undefined, invalid, or outside OS tmpdir', () => {
    for (const badVal of [undefined, '', '   ']) {
      assert.throws(
        () => validateTestDatabasePath(badVal),
        (err: unknown) =>
          err instanceof DatabaseSafetyError &&
          err.code === 'TEST_DB_PATH_MISSING' &&
          err.message.includes('SAFETY BLOCK')
      );
    }

    assert.throws(
      () => validateTestDatabasePath('/tmp/bad\0path.db'),
      (err: unknown) => err instanceof DatabaseSafetyError && err.code === 'TEST_DB_PATH_INVALID'
    );

    assert.throws(
      () => validateTestDatabasePath(dummyProdRoot),
      (err: unknown) => err instanceof DatabaseSafetyError && err.code === 'TEST_DB_PATH_INVALID'
    );

    assert.throws(
      () => validateTestDatabasePath(path.join(PROJECT_ROOT, 'unauthorized_test.db')),
      (err: unknown) =>
        err instanceof DatabaseSafetyError &&
        err.code === 'TEST_DB_OUTSIDE_ISOLATED_TEMP' &&
        err.message.includes('SAFETY BLOCK')
    );
  });

  test('5. Zero fallback to production DB when DATABASE_PATH is cleared in test mode', () => {
    const savedDbPath = process.env.DATABASE_PATH;
    closeDatabase({ checkpoint: true });
    try {
      delete process.env.DATABASE_PATH;
      assert.throws(
        () => getDatabasePath(),
        (err: unknown) =>
          err instanceof DatabaseSafetyError &&
          err.code === 'TEST_DB_PATH_MISSING' &&
          err.message.includes('SAFETY BLOCK')
      );
      assert.throws(
        () => getDatabase(),
        (err: unknown) =>
          err instanceof DatabaseSafetyError &&
          err.code === 'TEST_DB_PATH_MISSING' &&
          err.message.includes('SAFETY BLOCK')
      );
    } finally {
      process.env.DATABASE_PATH = savedDbPath;
    }
  });

  test('6. Destructive DELETE operations only affect temp DB; dummy production DB remains byte-for-byte unchanged', () => {
    const dummy = createDummyProductionDb(dummyProdRoot);
    process.env.CBT_PRODUCTION_DB_PATH = dummy.dbPath;
    try {
      const db = getDatabase();
      db.exec('DELETE FROM exam_violations; DELETE FROM exam_results; DELETE FROM student_answers; DELETE FROM exam_sessions;');
      assert.equal(sha256File(dummy.dbPath), dummy.initialSha256, 'Dummy production DB SHA-256 must be unchanged after DELETE');
    } finally {
      delete process.env.CBT_PRODUCTION_DB_PATH;
    }
  });

  test('7. Destructive DROP TABLE operations only affect temp DB; dummy production DB remains byte-for-byte unchanged', () => {
    const dummy = createDummyProductionDb(dummyProdRoot);
    process.env.CBT_PRODUCTION_DB_PATH = dummy.dbPath;
    const dropEnv = createIsolatedTestEnv('drop_isolation');
    try {
      const db = getDatabase();
      db.exec('CREATE TABLE temp_drop_target (id INTEGER PRIMARY KEY, label TEXT);');
      db.exec("INSERT INTO temp_drop_target (label) VALUES ('ephemeral');");
      db.exec('DROP TABLE temp_drop_target;');

      const exists = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'temp_drop_target'")
        .get();
      assert.equal(exists, undefined);
      assert.equal(sha256File(dummy.dbPath), dummy.initialSha256, 'Dummy production DB SHA-256 must be unchanged after DROP TABLE');
    } finally {
      dropEnv.cleanup();
      delete process.env.CBT_PRODUCTION_DB_PATH;
      process.env.DATABASE_PATH = primaryEnv.dbPath;
      process.env.BACKUP_DIR = primaryEnv.backupDir;
    }
  });

  test('8. Backup tests write ONLY to isolated temporary BACKUP_DIR and block data/backups in test mode', () => {
    const prodBackupDir = getDefaultProductionBackupDirectory();
    const beforeProdBackups = fs.existsSync(prodBackupDir) ? fs.readdirSync(prodBackupDir).sort() : [];

    // Fail-closed checks on unsafe BACKUP_DIR
    assert.throws(
      () => validateTestBackupDirectory(undefined),
      (err: unknown) => err instanceof DatabaseSafetyError && err.code === 'TEST_BACKUP_DIR_MISSING'
    );
    assert.throws(
      () => validateTestBackupDirectory(prodBackupDir),
      (err: unknown) => err instanceof DatabaseSafetyError && err.code === 'TEST_BACKUP_DIR_INSIDE_DATA_DIR'
    );

    // Ensure primary DB is migrated & seeded before backup
    const db = getDatabase();
    runMigrations(db);
    runSeeders(db);

    const backup = backupService.createDatabaseBackup(1, 'Phase 10.0A Isolated Backup Test');
    assert.ok(backup.filename.startsWith('backup_tka_smk_'));
    const expectedPath = path.join(primaryEnv.backupDir, backup.filename);
    assert.equal(fs.existsSync(expectedPath), true, 'Backup file must exist in isolated temp BACKUP_DIR');
    assert.equal(fs.existsSync(path.join(prodBackupDir, backup.filename)), false, 'Backup file must NEVER exist in data/backups');

    const afterProdBackups = fs.existsSync(prodBackupDir) ? fs.readdirSync(prodBackupDir).sort() : [];
    assert.deepEqual(afterProdBackups, beforeProdBackups, 'Production data/backups directory must remain completely untouched');
  });

  test('9. Restore & System Reset operate ONLY on isolated temp DB and fail-closed on protected production targets', () => {
    const dummy = createDummyProductionDb(dummyProdRoot);
    process.env.CBT_PRODUCTION_DB_PATH = dummy.dbPath;

    try {
      // Direct destructive guard check against dummy production DB
      assert.throws(
        () => assertSafeDestructiveOperation('RESTORE_DATABASE', dummy.dbPath),
        (err: unknown) =>
          err instanceof DatabaseSafetyError &&
          err.code === 'UNSAFE_DESTRUCTIVE_TARGET' &&
          err.message.includes('SAFETY BLOCK')
      );

      // Verify restoreDatabaseBackup refuses if DATABASE_PATH is tampered to dummy production DB
      const savedDbPath = process.env.DATABASE_PATH;
      process.env.DATABASE_PATH = dummy.dbPath;
      try {
        assert.throws(
          () => backupService.restoreDatabaseBackup(JSON.stringify({ _meta: [{}] }), 1),
          (err: unknown) => err instanceof DatabaseSafetyError && err.message.includes('SAFETY BLOCK')
        );
        assert.throws(
          () =>
            resetService.executeSystemReset({
              userId: 1,
              roleName: 'admin',
              confirmationText: 'RESET HASIL',
              resetType: 'EXAM_DATA'
            }),
          (err: unknown) => err instanceof DatabaseSafetyError && err.message.includes('SAFETY BLOCK')
        );
      } finally {
        process.env.DATABASE_PATH = savedDbPath;
      }

      // Verify restore works cleanly on isolated temp DB without touching dummy prod DB
      const backup = backupService.createDatabaseBackup(1, 'Restore Isolation Check');
      const jsonContent = fs.readFileSync(path.join(primaryEnv.backupDir, backup.filename), 'utf-8');
      const restoreRes = backupService.restoreDatabaseBackup(jsonContent, 1);
      assert.equal(restoreRes.success, true);
      assert.equal(sha256File(dummy.dbPath), dummy.initialSha256, 'Dummy production DB must remain untouched after isolated restore');
    } finally {
      delete process.env.CBT_PRODUCTION_DB_PATH;
    }
  });

  test('10. Temporary DB + WAL/SHM cleanup succeeds safely and refuses unsafe cleanup paths', () => {
    // Refuse cleanup of data/, project root, os.tmpdir(), and non-prefixed temp paths
    assert.throws(
      () => safeCleanupTestDirectory(path.join(PROJECT_ROOT, 'data')),
      (err: unknown) => err instanceof DatabaseSafetyError && err.code === 'UNSAFE_CLEANUP_PATH'
    );
    assert.throws(
      () => safeCleanupTestDirectory(PROJECT_ROOT),
      (err: unknown) => err instanceof DatabaseSafetyError && err.code === 'UNSAFE_CLEANUP_PATH'
    );
    assert.throws(
      () => safeCleanupTestDirectory(os.tmpdir()),
      (err: unknown) => err instanceof DatabaseSafetyError && err.code === 'UNSAFE_CLEANUP_PATH'
    );
    assert.throws(
      () => safeCleanupTestDirectory(path.join(os.tmpdir(), 'arbitrary_unrelated_folder')),
      (err: unknown) => err instanceof DatabaseSafetyError && err.code === 'UNSAFE_CLEANUP_PATH'
    );

    // Create isolated env, trigger WAL writes, clean up, and confirm entire directory is gone
    const tempEnv = createIsolatedTestEnv('cleanup_lifecycle');
    const db = getDatabase();
    runMigrations(db);
    db.exec(`INSERT INTO audit_logs (action, module, details) VALUES ('CLEANUP_CHECK', 'Safety', 'wal_test')`);
    assert.equal(fs.existsSync(tempEnv.dbPath), true);

    tempEnv.cleanup();
    assert.equal(fs.existsSync(tempEnv.tmpDir), false, 'Temp dir including .db, -wal, -shm must be removed cleanly');
    assert.equal(fs.existsSync(tempEnv.dbPath), false);
    assert.equal(fs.existsSync(`${tempEnv.dbPath}-wal`), false);
    assert.equal(fs.existsSync(`${tempEnv.dbPath}-shm`), false);

    // Restore primaryEnv
    process.env.DATABASE_PATH = primaryEnv.dbPath;
    process.env.BACKUP_DIR = primaryEnv.backupDir;
  });

  test('11. Failing test subprocess still leaves dummy production DB untouched and cleans up temp directory', () => {
    const dummy = createDummyProductionDb(dummyProdRoot);
    const tsxCli = path.join(PROJECT_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const runnerPath = path.join(PROJECT_ROOT, 'scripts', 'run_safe_tests.ts');
    const failingTestPath = path.join(dummyProdRoot, 'cbt_simulated_failing.test.ts');

    fs.writeFileSync(
      failingTestPath,
      `
import test from 'node:test';
import assert from 'node:assert/strict';
import { getDatabase } from ${JSON.stringify(path.join(PROJECT_ROOT, 'server', 'db', 'connection.ts'))};

test('deliberate failure after DB write', () => {
  const db = getDatabase();
  db.exec('CREATE TABLE fail_probe (id INTEGER PRIMARY KEY);');
  assert.fail('Simulated test failure');
});
      `.trim(),
      'utf-8'
    );

    const beforeTempDirs = new Set(
      fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('cbt_test_cbt_simulated_failing_'))
    );

    const proc = spawnSync(process.execPath, [tsxCli, runnerPath, failingTestPath], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        DATABASE_PATH: '',
        BACKUP_DIR: '',
        CBT_PRODUCTION_DB_PATH: dummy.dbPath
      },
      encoding: 'utf-8'
    });

    assert.notEqual(proc.status, 0, 'Failing test suite must exit non-zero');
    assert.equal(sha256File(dummy.dbPath), dummy.initialSha256, 'Dummy production DB must be untouched after failing test');

    const afterTempDirs = fs
      .readdirSync(os.tmpdir())
      .filter((n) => n.startsWith('cbt_test_cbt_simulated_failing_') && !beforeTempDirs.has(n));
    assert.equal(afterTempDirs.length, 0, 'Safe runner must clean up temp directory even when test fails');
  });

  test('12. Parallel test execution isolates concurrent suites with zero lock errors, and runner blocks prod DB env', () => {
    const tsxCli = path.join(PROJECT_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const runnerPath = path.join(PROJECT_ROOT, 'scripts', 'run_safe_tests.ts');

    // A. Runner itself must abort with SAFETY BLOCK if caller passes production DATABASE_PATH
    const blockedProc = spawnSync(process.execPath, [tsxCli, runnerPath, 'server/tests/phase5_import_export.test.ts'], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        DATABASE_PATH: getDefaultProductionDatabasePath()
      },
      encoding: 'utf-8'
    });
    assert.equal(blockedProc.status, 2, 'Safe runner must exit code 2 when DATABASE_PATH points to production DB');
    assert.match(blockedProc.stderr + blockedProc.stdout, /SAFETY BLOCK/);

    // B. Two concurrent synthetic suites running in parallel via --parallel get distinct DBs with zero locks
    const parA = path.join(dummyProdRoot, 'par_suite_a.test.ts');
    const parB = path.join(dummyProdRoot, 'par_suite_b.test.ts');
    const connPath = JSON.stringify(path.join(PROJECT_ROOT, 'server', 'db', 'connection.ts'));

    const buildParallelTest = (label: string) => `
import test from 'node:test';
import assert from 'node:assert/strict';
import { getDatabase, getDatabasePath, closeDatabase } from ${connPath};

test('parallel isolated writer ${label}', () => {
  const dbPath = getDatabasePath();
  assert.ok(dbPath.includes('cbt_test_'), 'Must use isolated temp DB');
  const db = getDatabase();
  db.exec('CREATE TABLE par_log (id INTEGER PRIMARY KEY, owner TEXT);');
  for (let i = 0; i < 40; i++) {
    db.prepare('INSERT INTO par_log (owner) VALUES (?)').run('${label}');
  }
  const rows = db.prepare('SELECT DISTINCT owner FROM par_log').all() as Array<{ owner: string }>;
  assert.deepEqual(rows.map((r) => r.owner), ['${label}']);
  closeDatabase({ checkpoint: true });
});
`.trim();

    fs.writeFileSync(parA, buildParallelTest('SUITE_A'), 'utf-8');
    fs.writeFileSync(parB, buildParallelTest('SUITE_B'), 'utf-8');

    const parProc = spawnSync(process.execPath, [tsxCli, runnerPath, '--parallel', parA, parB], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        DATABASE_PATH: '',
        BACKUP_DIR: ''
      },
      encoding: 'utf-8'
    });

    assert.equal(
      parProc.status,
      0,
      `Parallel isolated suites must pass cleanly:\nSTDOUT:\n${parProc.stdout}\nSTDERR:\n${parProc.stderr}`
    );
  });

  test('13. Production mode resolution (non-test runtime) still points cleanly to data/tka_smk_pro.db', () => {
    const tsxCli = path.join(PROJECT_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
    const probeCode = `
      import { getDatabaseMode, getDatabasePath } from './server/db/connection.js';
      console.log(JSON.stringify({ mode: getDatabaseMode(), path: getDatabasePath() }));
    `;
    const prodEnv = { ...process.env };
    delete prodEnv.NODE_ENV;
    delete prodEnv.CBT_DB_MODE;
    delete prodEnv.DATABASE_PATH;
    delete prodEnv.BACKUP_DIR;

    const proc = spawnSync(process.execPath, [tsxCli, '-e', probeCode], {
      cwd: PROJECT_ROOT,
      env: prodEnv,
      encoding: 'utf-8'
    });

    assert.equal(proc.status, 0, `Production mode probe failed: ${proc.stderr}`);
    const parsed = JSON.parse(proc.stdout.trim()) as { mode: string; path: string };
    assert.equal(parsed.mode, 'production');
    assert.equal(parsed.path, getDefaultProductionDatabasePath());
  });
});
