import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import {
  getDatabaseMode,
  getDefaultProductionDatabasePath,
  isTestRuntime,
  validateTestDatabasePath
} from './safetyGuard.js';

export type { DatabaseRuntimeMode } from './safetyGuard.js';
export { DatabaseSafetyError, getDatabaseMode, isTestRuntime } from './safetyGuard.js';

export type SqliteSynchronousMode = 'FULL' | 'NORMAL';

export interface WalCheckpointResult {
  mode: 'PASSIVE' | 'TRUNCATE' | 'RESTART';
  busy: number;
  log: number;
  checkpointed: number;
  skipped: boolean;
}

export interface ForeignKeyViolation {
  table: string;
  rowid: number | null;
  parent: string;
  fkid: number;
}

export interface DatabaseIntegrityReport {
  ok: boolean;
  dbPath: string;
  isMemory: boolean;
  walFilePresent: boolean;
  shmFilePresent: boolean;
  journalMode: string;
  foreignKeysEnabled: boolean;
  synchronousLevel: number;
  synchronousMode: SqliteSynchronousMode;
  quickCheckMessages: string[];
  foreignKeyViolations: ForeignKeyViolation[];
  checkedAt: string;
}

export class DatabaseIntegrityError extends Error {
  public readonly report: DatabaseIntegrityReport;

  constructor(message: string, report: DatabaseIntegrityReport) {
    super(message);
    this.name = 'DatabaseIntegrityError';
    this.report = report;
  }
}

let dbInstance: DatabaseSync | null = null;
let activeDbPath: string | null = null;

export function getDatabasePath(): string {
  if (isTestRuntime()) {
    return validateTestDatabasePath(process.env.DATABASE_PATH);
  }
  const configured = process.env.DATABASE_PATH?.trim();
  if (!configured) {
    return getDefaultProductionDatabasePath();
  }
  if (configured === ':memory:') {
    return ':memory:';
  }
  return path.resolve(configured);
}

export function getConfiguredSynchronousMode(): SqliteSynchronousMode {
  const raw = String(process.env.SQLITE_SYNCHRONOUS || 'FULL').trim().toUpperCase();
  if (raw === 'NORMAL') return 'NORMAL';
  return 'FULL';
}

export function configureDatabasePragmas(db: DatabaseSync, isMemory: boolean = false): void {
  const syncMode = getConfiguredSynchronousMode();
  db.exec('PRAGMA foreign_keys = ON;');
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA wal_autocheckpoint = 1000;');
  }
  db.exec(`PRAGMA synchronous = ${syncMode};`);
  db.exec('PRAGMA temp_store = MEMORY;');
  db.exec('PRAGMA busy_timeout = 15000;');
}

export function getDatabase(): DatabaseSync {
  const targetPath = getDatabasePath();
  if (dbInstance && activeDbPath !== targetPath) {
    closeDatabase({ checkpoint: true });
  }
  if (!dbInstance) {
    const isMemory = targetPath === ':memory:';
    if (!isMemory) {
      const parentDir = path.dirname(targetPath);
      if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }
    }
    dbInstance = new DatabaseSync(targetPath);
    activeDbPath = targetPath;
    configureDatabasePragmas(dbInstance, isMemory);
  }
  return dbInstance;
}

export function isDatabaseOpen(): boolean {
  return dbInstance !== null;
}

/**
 * Inspects database health before startup or migrations:
 * - Detects existing WAL/SHM files left after unclean shutdown (NEVER deletes them manually)
 * - Verifies PRAGMA journal_mode, foreign_keys, synchronous
 * - Runs PRAGMA quick_check and PRAGMA foreign_key_check
 * - Throws DatabaseIntegrityError with clear diagnostics without mutating/resetting DB
 */
export function verifyDatabaseIntegrity(
  db: DatabaseSync = getDatabase(),
  dbPathOverride?: string
): DatabaseIntegrityReport {
  const resolvedPath = dbPathOverride || activeDbPath || getDatabasePath();
  const isMemory = resolvedPath === ':memory:';
  const walFilePresent = !isMemory && fs.existsSync(`${resolvedPath}-wal`);
  const shmFilePresent = !isMemory && fs.existsSync(`${resolvedPath}-shm`);

  if (walFilePresent || shmFilePresent) {
    console.log(
      `[DB Recovery] Companion WAL/SHM detected (wal=${walFilePresent}, shm=${shmFilePresent}); letting SQLite WAL recovery process active frames safely.`
    );
  }

  const journalRow = db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined;
  const fkRow = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys?: number } | undefined;
  const syncRow = db.prepare('PRAGMA synchronous').get() as { synchronous?: number } | undefined;

  const journalMode = String(journalRow?.journal_mode || '').toLowerCase();
  const foreignKeysEnabled = Number(fkRow?.foreign_keys ?? 0) === 1;
  const synchronousLevel = Number(syncRow?.synchronous ?? -1);
  const expectedSyncMode = getConfiguredSynchronousMode();

  const quickRows = db.prepare('PRAGMA quick_check').all() as Array<{ quick_check?: string }>;
  const quickCheckMessages = quickRows.map((r) => String(r.quick_check ?? '')).filter(Boolean);
  const quickCheckOk = quickCheckMessages.length === 1 && quickCheckMessages[0].toLowerCase() === 'ok';

  const fkViolationRows = db.prepare('PRAGMA foreign_key_check').all() as Array<{
    table: string;
    rowid: number | null;
    parent: string;
    fkid: number;
  }>;
  const foreignKeyViolations: ForeignKeyViolation[] = fkViolationRows.map((r) => ({
    table: String(r.table),
    rowid: r.rowid === null || r.rowid === undefined ? null : Number(r.rowid),
    parent: String(r.parent),
    fkid: Number(r.fkid)
  }));

  const journalOk = isMemory || journalMode === 'wal';
  const ok = quickCheckOk && foreignKeyViolations.length === 0 && foreignKeysEnabled && journalOk;

  const report: DatabaseIntegrityReport = {
    ok,
    dbPath: resolvedPath,
    isMemory,
    walFilePresent,
    shmFilePresent,
    journalMode,
    foreignKeysEnabled,
    synchronousLevel,
    synchronousMode: expectedSyncMode,
    quickCheckMessages,
    foreignKeyViolations,
    checkedAt: new Date().toISOString()
  };

  if (!ok) {
    const reasons: string[] = [];
    if (!quickCheckOk) {
      reasons.push(`PRAGMA quick_check gagal: ${quickCheckMessages.slice(0, 10).join('; ') || 'tidak ada hasil'}`);
    }
    if (foreignKeyViolations.length > 0) {
      const sample = foreignKeyViolations
        .slice(0, 10)
        .map((v) => `${v.table}(rowid=${v.rowid}) -> ${v.parent}[fk=${v.fkid}]`)
        .join(', ');
      reasons.push(
        `PRAGMA foreign_key_check menemukan ${foreignKeyViolations.length} pelanggaran: ${sample}`
      );
    }
    if (!foreignKeysEnabled) {
      reasons.push('PRAGMA foreign_keys tidak aktif (harus ON).');
    }
    if (!journalOk) {
      reasons.push(`PRAGMA journal_mode tidak sesuai kebijakan WAL (aktual: "${journalMode}").`);
    }

    throw new DatabaseIntegrityError(
      `[DB Integrity FAILED] Startup dihentikan untuk melindungi data sekolah (${resolvedPath}). ` +
        `Seluruh file database (.db, -wal, -shm) dipertahankan utuh untuk investigasi manual. Detail: ${reasons.join(' | ')}`,
      report
    );
  }

  return report;
}

/**
 * Validates database health and expected migration version right after runMigrations().
 */
export function verifyPostMigrationIntegrity(
  db: DatabaseSync = getDatabase(),
  expectedMinVersion?: number,
  dbPathOverride?: string
): DatabaseIntegrityReport & { currentMigrationVersion: number } {
  const report = verifyDatabaseIntegrity(db, dbPathOverride);

  const migRow = db.prepare('SELECT MAX(version) as maxVersion FROM migrations').get() as
    | { maxVersion?: number | null }
    | undefined;
  const currentMigrationVersion = Number(migRow?.maxVersion ?? 0);

  if (expectedMinVersion !== undefined && currentMigrationVersion < expectedMinVersion) {
    throw new DatabaseIntegrityError(
      `[DB Migration Validation FAILED] Versi skema aktual v${currentMigrationVersion} lebih rendah dari target v${expectedMinVersion}.`,
      report
    );
  }

  return {
    ...report,
    currentMigrationVersion
  };
}

/**
 * Safely executes a SQLite WAL checkpoint without manually deleting WAL/SHM files.
 */
export function checkpointDatabase(
  mode: 'PASSIVE' | 'TRUNCATE' | 'RESTART' = 'TRUNCATE',
  db: DatabaseSync | null = dbInstance
): WalCheckpointResult {
  if (!db) {
    return { mode, busy: 0, log: 0, checkpointed: 0, skipped: true };
  }

  const journalRow = db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined;
  if (String(journalRow?.journal_mode || '').toLowerCase() !== 'wal') {
    return { mode, busy: 0, log: 0, checkpointed: 0, skipped: true };
  }

  const row = db.prepare(`PRAGMA wal_checkpoint(${mode})`).get() as
    | { busy?: number; log?: number; checkpointed?: number }
    | undefined;

  return {
    mode,
    busy: Number(row?.busy ?? 0),
    log: Number(row?.log ?? 0),
    checkpointed: Number(row?.checkpointed ?? 0),
    skipped: false
  };
}

/**
 * Safely checkpoints WAL (if file-backed) and closes the active SQLite connection.
 * Idempotent: safe to call multiple times during shutdown or tests.
 */
export function closeDatabase(options: { checkpoint?: boolean } = {}): WalCheckpointResult | null {
  if (!dbInstance) {
    return null;
  }

  const shouldCheckpoint = options.checkpoint !== false;
  let checkpointResult: WalCheckpointResult | null = null;

  try {
    if (shouldCheckpoint && activeDbPath !== ':memory:') {
      checkpointResult = checkpointDatabase('TRUNCATE', dbInstance);
      if (checkpointResult.busy > 0) {
        console.warn(
          `[DB Shutdown] WAL checkpoint melaporkan busy=${checkpointResult.busy} (log=${checkpointResult.log}, checkpointed=${checkpointResult.checkpointed}); melanjutkan penutupan koneksi secara aman.`
        );
      }
    }
  } catch (err) {
    console.warn('[DB Shutdown] Peringatan saat WAL checkpoint:', err instanceof Error ? err.message : String(err));
  } finally {
    try {
      dbInstance.close();
    } finally {
      dbInstance = null;
      activeDbPath = null;
    }
  }

  return checkpointResult;
}
