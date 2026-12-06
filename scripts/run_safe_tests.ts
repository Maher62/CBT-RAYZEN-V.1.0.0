/**
 * CBT RAYZEN v1.0.0 — Safe Isolated Test Runner
 * Brand: ZENPRO for Education | Copyright © 2026 Maher Zen. All Rights Reserved.
 *
 * SAFETY GUARANTEES:
 * 1. Forces NODE_ENV=test and CBT_DB_MODE=test for every test subprocess.
 * 2. Refuses execution (SAFETY BLOCK) if caller explicitly points DATABASE_PATH or BACKUP_DIR
 *    to production data/tka_smk_pro.db or any path inside repository data/.
 * 3. Spawns EVERY test suite in its own isolated subprocess with its own unique temporary
 *    SQLite database and backup directory inside os.tmpdir().
 * 4. Cleans up each temporary directory safely after subprocess exit (even on test failure).
 * 5. Works cross-platform on Linux, macOS, and Windows without Docker or shell scripts.
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DatabaseSafetyError,
  safeCleanupTestDirectory,
  validateTestBackupDirectory,
  validateTestDatabasePath
} from '../server/db/safetyGuard.js';

const __runnerFilename = fileURLToPath(import.meta.url);
const __runnerDirname = path.dirname(__runnerFilename);
const PROJECT_ROOT = path.resolve(__runnerDirname, '..');
const TESTS_DIR = path.join(PROJECT_ROOT, 'server', 'tests');

interface RunnerOptions {
  parallel: boolean;
  concurrency: number;
  targets: string[];
}

interface SuiteRunResult {
  file: string;
  relFile: string;
  exitCode: number;
  durationMs: number;
  output: string;
  tests: number;
  pass: number;
  fail: number;
  skipped: number;
}

function parseTapCounts(output: string): { tests: number; pass: number; fail: number; skipped: number } {
  const lastMatch = (label: string): number => {
    const regex = new RegExp(`^#\\s+${label}\\s+(\\d+)`, 'gm');
    let value = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(output)) !== null) {
      value = Number(m[1]);
    }
    return value;
  };
  return {
    tests: lastMatch('tests'),
    pass: lastMatch('pass'),
    fail: lastMatch('fail'),
    skipped: lastMatch('skipped')
  };
}

function parseArgs(argv: string[]): RunnerOptions {
  let parallel = false;
  let concurrency = 1;
  const targets: string[] = [];

  for (const arg of argv) {
    if (arg === '--parallel') {
      parallel = true;
      concurrency = Math.max(2, Math.min(4, os.cpus().length || 2));
    } else if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.slice('--concurrency='.length));
      if (Number.isInteger(n) && n >= 1 && n <= 8) {
        concurrency = n;
        if (n > 1) parallel = true;
      }
    } else if (!arg.startsWith('-')) {
      targets.push(arg);
    }
  }

  return { parallel, concurrency, targets };
}

function discoverTestFiles(targets: string[]): string[] {
  if (targets.length > 0) {
    const resolved: string[] = [];
    for (const t of targets) {
      const abs = path.resolve(PROJECT_ROOT, t);
      if (!fs.existsSync(abs)) {
        throw new Error(`Test target not found: ${t}`);
      }
      const stat = fs.statSync(abs);
      if (stat.isDirectory()) {
        const entries = fs.readdirSync(abs);
        for (const e of entries) {
          if (e.endsWith('.test.ts')) {
            resolved.push(path.join(abs, e));
          }
        }
      } else {
        resolved.push(abs);
      }
    }
    return resolved.sort((a, b) => a.localeCompare(b));
  }

  if (!fs.existsSync(TESTS_DIR)) {
    return [];
  }

  return fs
    .readdirSync(TESTS_DIR)
    .filter((name) => name.endsWith('.test.ts'))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => path.join(TESTS_DIR, name));
}

function resolveTsxCliPath(): string {
  const candidate = path.join(PROJECT_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (fs.existsSync(candidate)) {
    return candidate;
  }
  throw new Error(
    `Unable to locate tsx CLI at ${candidate}. Run npm install before executing tests.`
  );
}

function runSuiteIsolated(testFile: string, tsxCliPath: string, bufferOutput: boolean): Promise<SuiteRunResult> {
  return new Promise((resolve) => {
    const relFile = path.relative(PROJECT_ROOT, testFile).replace(/\\/g, '/');
    const suiteSlug = path
      .basename(testFile, '.test.ts')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .slice(0, 36);

    const uniqueId = `${process.pid}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const suiteTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `cbt_test_${suiteSlug}_`));
    const suiteDbPath = path.join(suiteTmpDir, `cbt_test_${suiteSlug}_${uniqueId}.db`);
    const suiteBackupDir = path.join(suiteTmpDir, 'backups');
    fs.mkdirSync(suiteBackupDir, { recursive: true });

    // Verify isolated paths pass fail-closed safety guard before spawning
    const safeDbPath = validateTestDatabasePath(suiteDbPath);
    const safeBackupDir = validateTestBackupDirectory(suiteBackupDir);

    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: 'test',
      CBT_DB_MODE: 'test',
      DATABASE_PATH: safeDbPath,
      BACKUP_DIR: safeBackupDir
    };
    delete childEnv.NODE_TEST_CONTEXT;

    const start = performance.now();
    let captured = '';

    const child = spawn(process.execPath, [tsxCliPath, '--test', testFile], {
      cwd: PROJECT_ROOT,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    child.stdout?.on('data', (chunk) => {
      const text = chunk.toString();
      captured += text;
      if (!bufferOutput) {
        process.stdout.write(text);
      }
    });
    child.stderr?.on('data', (chunk) => {
      const text = chunk.toString();
      captured += text;
      if (!bufferOutput) {
        process.stderr.write(text);
      }
    });

    child.on('close', (code) => {
      const durationMs = performance.now() - start;
      try {
        safeCleanupTestDirectory(suiteTmpDir);
      } catch (cleanupErr) {
        console.warn(
          `[SafeTestRunner] Warning cleaning up ${suiteTmpDir}:`,
          cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)
        );
      }

      const counts = parseTapCounts(captured);
      resolve({
        file: testFile,
        relFile,
        exitCode: code ?? 1,
        durationMs,
        output: captured,
        ...counts
      });
    });

    child.on('error', (err) => {
      const durationMs = performance.now() - start;
      try {
        safeCleanupTestDirectory(suiteTmpDir);
      } catch {
        // ignore cleanup error
      }
      resolve({
        file: testFile,
        relFile,
        exitCode: 1,
        durationMs,
        output: `${captured}\n[SafeTestRunner] Spawn error: ${err.message}\n`,
        tests: 0,
        pass: 0,
        fail: 1,
        skipped: 0
      });
    });
  });
}

async function main() {
  // Fail-closed pre-check if caller explicitly passed DATABASE_PATH or BACKUP_DIR
  if (process.env.DATABASE_PATH !== undefined && process.env.DATABASE_PATH.trim() !== '') {
    validateTestDatabasePath(process.env.DATABASE_PATH);
  }
  if (process.env.BACKUP_DIR !== undefined && process.env.BACKUP_DIR.trim() !== '') {
    validateTestBackupDirectory(process.env.BACKUP_DIR);
  }

  const options = parseArgs(process.argv.slice(2));
  const testFiles = discoverTestFiles(options.targets);
  if (testFiles.length === 0) {
    console.error('[SafeTestRunner] No test files found.');
    process.exit(1);
  }

  const tsxCliPath = resolveTsxCliPath();
  const suiteStart = performance.now();

  console.log('======================================================================');
  console.log('CBT RAYZEN v1.0.0 — Safe Isolated Test Runner (Phase 10.0A)');
  console.log(`Mode             : NODE_ENV=test | CBT_DB_MODE=test (ISOLATED TMPDIR)`);
  console.log(`Suites to run    : ${testFiles.length}`);
  console.log(`Concurrency      : ${options.concurrency}${options.parallel ? ' (parallel isolated DBs)' : ' (sequential isolated DBs)'}`);
  console.log(`Production Guard : ACTIVE (data/tka_smk_pro.db & data/backups PROTECTED)`);
  console.log('======================================================================');

  const results: SuiteRunResult[] = [];

  if (options.concurrency <= 1) {
    for (let i = 0; i < testFiles.length; i++) {
      const file = testFiles[i];
      const rel = path.relative(PROJECT_ROOT, file).replace(/\\/g, '/');
      console.log(`\n[${i + 1}/${testFiles.length}] Running ${rel} ...`);
      const res = await runSuiteIsolated(file, tsxCliPath, false);
      results.push(res);
      const statusLabel = res.exitCode === 0 ? 'PASS' : `FAIL (exit ${res.exitCode})`;
      console.log(
        `[${i + 1}/${testFiles.length}] ${statusLabel} — ${rel} (${res.pass}/${res.tests} pass, ${res.fail} fail, ${res.skipped} skip, ${(res.durationMs / 1000).toFixed(2)}s)`
      );
    }
  } else {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(options.concurrency, testFiles.length) }, async () => {
      while (cursor < testFiles.length) {
        const idx = cursor++;
        const file = testFiles[idx];
        const res = await runSuiteIsolated(file, tsxCliPath, true);
        results.push(res);
        const statusLabel = res.exitCode === 0 ? 'PASS' : `FAIL (exit ${res.exitCode})`;
        console.log(
          `[${statusLabel}] ${res.relFile} (${res.pass}/${res.tests} pass, ${res.fail} fail, ${res.skipped} skip, ${(res.durationMs / 1000).toFixed(2)}s)`
        );
        if (res.exitCode !== 0 && res.output.trim()) {
          console.error(res.output);
        }
      }
    });
    await Promise.all(workers);
  }

  const totalDurationSec = ((performance.now() - suiteStart) / 1000).toFixed(2);
  const passed = results.filter((r) => r.exitCode === 0);
  const failed = results.filter((r) => r.exitCode !== 0);
  const totalTests = results.reduce((sum, r) => sum + r.tests, 0);
  const totalPass = results.reduce((sum, r) => sum + r.pass, 0);
  const totalFail = results.reduce((sum, r) => sum + r.fail, 0);
  const totalSkipped = results.reduce((sum, r) => sum + r.skipped, 0);

  console.log('\n======================================================================');
  console.log(`SAFE TEST RUNNER SUMMARY (${totalDurationSec}s)`);
  console.log(`Total Suites : ${results.length} (Passed: ${passed.length}, Failed: ${failed.length})`);
  console.log(`Total Tests  : ${totalTests} (Pass: ${totalPass}, Fail: ${totalFail}, Skipped: ${totalSkipped})`);
  if (failed.length > 0) {
    console.log('Failed Suites:');
    for (const f of failed) {
      console.log(`  - ${f.relFile} (exit ${f.exitCode}, fail=${f.fail})`);
    }
  }
  console.log('======================================================================');

  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((err) => {
  if (err instanceof DatabaseSafetyError) {
    console.error(`\n${err.message}\n`);
    process.exit(2);
  }
  console.error('[SafeTestRunner Error]', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
