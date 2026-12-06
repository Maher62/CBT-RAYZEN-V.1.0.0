import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDatabase } from '../../db/connection.js';
import {
  safeCleanupTestDirectory,
  validateTestBackupDirectory,
  validateTestDatabasePath
} from '../../db/safetyGuard.js';

export interface IsolatedTestEnvOptions {
  seedDemoData?: boolean;
  seedDefaultSchedule?: boolean;
}

export interface IsolatedTestEnvironment {
  suiteTag: string;
  tmpDir: string;
  dbPath: string;
  backupDir: string;
  cleanup: () => void;
}

function sanitizeSuiteTag(tag: string): string {
  const cleaned = String(tag || 'suite')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return cleaned || 'suite';
}

/**
 * Provisions a completely isolated temporary SQLite database and backup directory
 * inside OS tmpdir, configures fail-closed test environment variables, and registers
 * safe automatic cleanup (WAL checkpoint + close + verified temp folder deletion).
 */
export function createIsolatedTestEnv(
  suiteTag: string,
  options: IsolatedTestEnvOptions = {}
): IsolatedTestEnvironment {
  const safeTag = sanitizeSuiteTag(suiteTag);
  const uniqueSuffix = `${process.pid}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `cbt_test_${safeTag}_`));
  const dbPath = path.join(tmpDir, `cbt_test_${safeTag}_${uniqueSuffix}.db`);
  const backupDir = path.join(tmpDir, 'backups');

  fs.mkdirSync(backupDir, { recursive: true });

  // Always force explicit test mode and isolated paths before any DB access
  process.env.NODE_ENV = 'test';
  process.env.CBT_DB_MODE = 'test';
  process.env.DATABASE_PATH = dbPath;
  process.env.BACKUP_DIR = backupDir;

  if (options.seedDemoData !== undefined) {
    process.env.SEED_DEMO_DATA = options.seedDemoData ? 'true' : 'false';
    if (options.seedDemoData) {
      // Test-only isolated credentials strictly scoped to NODE_ENV=test + CBT_DB_MODE=test
      // so server/db/seeder.ts itself contains zero hardcoded passwords.
      process.env.DEMO_SEED_ADMIN_PASSWORD = process.env.DEMO_SEED_ADMIN_PASSWORD || 'AdminTKA2026!';
      process.env.DEMO_SEED_OPERATOR_PASSWORD = process.env.DEMO_SEED_OPERATOR_PASSWORD || 'Operator2026!';
      process.env.DEMO_SEED_GURU_PASSWORD = process.env.DEMO_SEED_GURU_PASSWORD || 'Guru2026!';
      process.env.DEMO_SEED_PENGAWAS_PASSWORD = process.env.DEMO_SEED_PENGAWAS_PASSWORD || 'Pengawas2026!';
      process.env.DEMO_SEED_SISWA_PASSWORD = process.env.DEMO_SEED_SISWA_PASSWORD || 'Siswa2026!';
    } else {
      delete process.env.DEMO_SEED_PASSWORD;
      delete process.env.DEMO_SEED_ADMIN_PASSWORD;
      delete process.env.DEMO_SEED_OPERATOR_PASSWORD;
      delete process.env.DEMO_SEED_GURU_PASSWORD;
      delete process.env.DEMO_SEED_PENGAWAS_PASSWORD;
      delete process.env.DEMO_SEED_SISWA_PASSWORD;
    }
  }
  if (options.seedDefaultSchedule !== undefined) {
    process.env.SEED_DEFAULT_SCHEDULE = options.seedDefaultSchedule ? 'true' : 'false';
  }

  // Validate immediately with fail-closed guard
  const validatedDbPath = validateTestDatabasePath(dbPath);
  const validatedBackupDir = validateTestBackupDirectory(backupDir);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    try {
      closeDatabase({ checkpoint: true });
    } catch {
      // Ignore close errors during cleanup
    }
    try {
      safeCleanupTestDirectory(tmpDir);
    } catch {
      // Ignore secondary cleanup errors on exit
    }
  };

  process.once('exit', cleanup);

  return {
    suiteTag: safeTag,
    tmpDir,
    dbPath: validatedDbPath,
    backupDir: validatedBackupDir,
    cleanup
  };
}
