import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __guardFilename = fileURLToPath(import.meta.url);
const __guardDirname = path.dirname(__guardFilename);

export const PROJECT_ROOT = path.resolve(__guardDirname, '..', '..');
export const PRODUCTION_DB_FILENAME = 'tka_smk_pro.db';

export type DatabaseRuntimeMode = 'test' | 'production';

export type DatabaseSafetyErrorCode =
  | 'TEST_DB_PATH_MISSING'
  | 'TEST_DB_PATH_INVALID'
  | 'TEST_DB_TARGETS_PRODUCTION'
  | 'TEST_DB_INSIDE_DATA_DIR'
  | 'TEST_DB_RESERVED_FILENAME'
  | 'TEST_DB_OUTSIDE_ISOLATED_TEMP'
  | 'TEST_BACKUP_DIR_MISSING'
  | 'TEST_BACKUP_DIR_INVALID'
  | 'TEST_BACKUP_DIR_INSIDE_DATA_DIR'
  | 'TEST_BACKUP_DIR_OUTSIDE_ISOLATED_TEMP'
  | 'UNSAFE_DESTRUCTIVE_TARGET'
  | 'UNSAFE_CLEANUP_PATH';

export class DatabaseSafetyError extends Error {
  public readonly code: DatabaseSafetyErrorCode;

  constructor(code: DatabaseSafetyErrorCode, message: string) {
    super(message);
    this.name = 'DatabaseSafetyError';
    this.code = code;
  }
}

/**
 * Resolves a path to its canonical form by calling fs.realpathSync on the deepest
 * existing ancestor directory, defeating symlink escapes even when the target file
 * does not exist yet.
 */
export function canonicalizePath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  const trailingSegments: string[] = [];
  let current = resolved;

  while (true) {
    if (fs.existsSync(current)) {
      const realBase = fs.realpathSync(current);
      return trailingSegments.length > 0
        ? path.resolve(realBase, ...trailingSegments.reverse())
        : realBase;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return resolved;
    }
    trailingSegments.push(path.basename(current));
    current = parent;
  }
}

function normalizeForCompare(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

/**
 * Returns true if `targetPath` is equal to `containerDir` or strictly inside it.
 * Uses canonical paths and a trailing path.sep boundary to prevent sibling-prefix bypasses.
 */
export function isPathInsideOrEqual(targetPath: string, containerDir: string): boolean {
  const canonTarget = normalizeForCompare(canonicalizePath(targetPath));
  const canonContainer = normalizeForCompare(canonicalizePath(containerDir));
  if (canonTarget === canonContainer) return true;
  const prefix = canonContainer.endsWith(path.sep) ? canonContainer : `${canonContainer}${path.sep}`;
  return canonTarget.startsWith(prefix);
}

/**
 * Returns true ONLY if `targetPath` is strictly nested inside `containerDir` (not equal to it).
 */
export function isPathStrictlyInside(targetPath: string, containerDir: string): boolean {
  const canonTarget = normalizeForCompare(canonicalizePath(targetPath));
  const canonContainer = normalizeForCompare(canonicalizePath(containerDir));
  if (canonTarget === canonContainer) return false;
  const prefix = canonContainer.endsWith(path.sep) ? canonContainer : `${canonContainer}${path.sep}`;
  return canonTarget.startsWith(prefix);
}

export function getProjectDataDirectories(): string[] {
  const dirs = new Set<string>();
  dirs.add(canonicalizePath(path.join(PROJECT_ROOT, 'data')));
  dirs.add(canonicalizePath(path.resolve(process.cwd(), 'data')));
  return Array.from(dirs);
}

export function getDefaultProductionDatabasePath(): string {
  return path.join(PROJECT_ROOT, 'data', PRODUCTION_DB_FILENAME);
}

export function getDefaultProductionBackupDirectory(): string {
  return path.join(PROJECT_ROOT, 'data', 'backups');
}

export function getProtectedProductionDatabasePaths(): string[] {
  const paths = new Set<string>();
  paths.add(canonicalizePath(getDefaultProductionDatabasePath()));
  paths.add(canonicalizePath(path.resolve(process.cwd(), 'data', PRODUCTION_DB_FILENAME)));
  const explicitProd = process.env.CBT_PRODUCTION_DB_PATH?.trim();
  if (explicitProd) {
    paths.add(canonicalizePath(explicitProd));
  }
  return Array.from(paths);
}

export function getCanonicalTempRoot(): string {
  return canonicalizePath(os.tmpdir());
}

/**
 * Multi-signal test runtime detection so tests are protected even when a developer
 * executes `tsx --test ...` directly without manually setting `NODE_ENV=test`.
 */
export function isTestRuntime(): boolean {
  const nodeEnv = String(process.env.NODE_ENV || '').trim().toLowerCase();
  if (nodeEnv === 'test') return true;

  const dbMode = String(process.env.CBT_DB_MODE || '').trim().toLowerCase();
  if (dbMode === 'test') return true;

  if (process.execArgv.some((arg) => arg === '--test' || arg.startsWith('--test-'))) {
    return true;
  }

  if (
    process.argv.some(
      (arg) =>
        arg === '--test' ||
        arg.startsWith('--test-') ||
        /\.test\.[cm]?[jt]sx?$/i.test(arg)
    )
  ) {
    return true;
  }

  return false;
}

export function getDatabaseMode(): DatabaseRuntimeMode {
  return isTestRuntime() ? 'test' : 'production';
}

function getAllowedTestRoots(): string[] {
  const roots = [getCanonicalTempRoot()];
  const customRoot = process.env.CBT_TEST_ISOLATED_ROOT?.trim();
  if (customRoot && !customRoot.includes('\0')) {
    const canonCustom = canonicalizePath(customRoot);
    const dataDirs = getProjectDataDirectories();
    const overlapsData = dataDirs.some(
      (d) => isPathInsideOrEqual(canonCustom, d) || isPathInsideOrEqual(d, canonCustom)
    );
    if (!overlapsData) {
      roots.push(canonCustom);
    }
  }
  return roots;
}

/**
 * Fail-closed validator for SQLite database paths during test execution.
 * Refuses empty paths, production DB paths, any path inside `<repo>/data`,
 * reserved production filenames, and paths outside isolated temporary roots.
 */
export function validateTestDatabasePath(rawPath: string | undefined): string {
  if (rawPath === undefined || rawPath === null || String(rawPath).trim() === '') {
    throw new DatabaseSafetyError(
      'TEST_DB_PATH_MISSING',
      'SAFETY BLOCK: Test execution refused because the database path is not an isolated test database. ' +
        'DATABASE_PATH is empty or unset in test mode; fallback to data/tka_smk_pro.db is strictly forbidden.'
    );
  }

  const trimmed = String(rawPath).trim();
  if (trimmed.includes('\0')) {
    throw new DatabaseSafetyError(
      'TEST_DB_PATH_INVALID',
      'SAFETY BLOCK: Test execution refused because the database path is not an isolated test database. ' +
        'Path contains invalid null byte characters.'
    );
  }

  if (trimmed === ':memory:') {
    return ':memory:';
  }

  const resolvedTarget = canonicalizePath(trimmed);
  const normTarget = normalizeForCompare(resolvedTarget);

  // 1. Refuse explicit or default production DB path (even if symlinked)
  for (const prodPath of getProtectedProductionDatabasePaths()) {
    if (normTarget === normalizeForCompare(prodPath)) {
      throw new DatabaseSafetyError(
        'TEST_DB_TARGETS_PRODUCTION',
        'SAFETY BLOCK: Test execution refused because the database path is not an isolated test database. ' +
          `Target matches protected production database (${resolvedTarget}).`
      );
    }
  }

  // 2. Refuse ANY path inside repository data/ directory (not relying on filename alone)
  for (const dataDir of getProjectDataDirectories()) {
    if (isPathInsideOrEqual(resolvedTarget, dataDir)) {
      throw new DatabaseSafetyError(
        'TEST_DB_INSIDE_DATA_DIR',
        'SAFETY BLOCK: Test execution refused because the database path is not an isolated test database. ' +
          `Test databases are strictly forbidden inside the application data/ directory (${resolvedTarget}).`
      );
    }
  }

  // 3. Refuse reserved production DB filename anywhere in test mode
  if (path.basename(resolvedTarget).toLowerCase() === PRODUCTION_DB_FILENAME.toLowerCase()) {
    throw new DatabaseSafetyError(
      'TEST_DB_RESERVED_FILENAME',
      'SAFETY BLOCK: Test execution refused because the database path is not an isolated test database. ' +
        `Reserved production database filename "${PRODUCTION_DB_FILENAME}" cannot be used in test mode.`
    );
  }

  // 4. Reject if target already exists and is a directory
  if (fs.existsSync(resolvedTarget) && fs.statSync(resolvedTarget).isDirectory()) {
    throw new DatabaseSafetyError(
      'TEST_DB_PATH_INVALID',
      'SAFETY BLOCK: Test execution refused because the database path is not an isolated test database. ' +
        `Target path is a directory, not a database file (${resolvedTarget}).`
    );
  }

  // 5. Require strict containment inside OS tmpdir (or validated isolated root)
  const allowedRoots = getAllowedTestRoots();
  const inAllowedRoot = allowedRoots.some((root) => isPathStrictlyInside(resolvedTarget, root));
  if (!inAllowedRoot) {
    throw new DatabaseSafetyError(
      'TEST_DB_OUTSIDE_ISOLATED_TEMP',
      'SAFETY BLOCK: Test execution refused because the database path is not an isolated test database. ' +
        `Path must reside inside OS temporary directory (${getCanonicalTempRoot()}), received: ${resolvedTarget}`
    );
  }

  return resolvedTarget;
}

/**
 * Fail-closed validator for BACKUP_DIR during test execution.
 * Prevents tests from writing backups into `data/backups` or reading/deleting production backups.
 */
export function validateTestBackupDirectory(rawDir: string | undefined): string {
  if (rawDir === undefined || rawDir === null || String(rawDir).trim() === '') {
    throw new DatabaseSafetyError(
      'TEST_BACKUP_DIR_MISSING',
      'SAFETY BLOCK: Test execution refused because BACKUP_DIR is not configured to an isolated temporary directory. ' +
        'Fallback to data/backups is strictly forbidden in test mode.'
    );
  }

  const trimmed = String(rawDir).trim();
  if (trimmed.includes('\0')) {
    throw new DatabaseSafetyError(
      'TEST_BACKUP_DIR_INVALID',
      'SAFETY BLOCK: Test execution refused because BACKUP_DIR contains invalid characters.'
    );
  }

  const resolvedDir = canonicalizePath(trimmed);

  for (const dataDir of getProjectDataDirectories()) {
    if (isPathInsideOrEqual(resolvedDir, dataDir)) {
      throw new DatabaseSafetyError(
        'TEST_BACKUP_DIR_INSIDE_DATA_DIR',
        'SAFETY BLOCK: Test execution refused because BACKUP_DIR points inside the application data/ directory ' +
          `(${resolvedDir}).`
      );
    }
  }

  const allowedRoots = getAllowedTestRoots();
  const inAllowedRoot = allowedRoots.some((root) => isPathStrictlyInside(resolvedDir, root));
  if (!inAllowedRoot) {
    throw new DatabaseSafetyError(
      'TEST_BACKUP_DIR_OUTSIDE_ISOLATED_TEMP',
      'SAFETY BLOCK: Test execution refused because BACKUP_DIR must reside inside OS temporary directory ' +
        `(${getCanonicalTempRoot()}), received: ${resolvedDir}`
    );
  }

  return resolvedDir;
}

/**
 * Layered safety guard for destructive operations (database restore, system reset).
 * In test mode, re-verifies that the target database is strictly isolated and never production.
 */
export function assertSafeDestructiveOperation(operationName: string, targetDbPath: string): void {
  if (!isTestRuntime()) {
    return;
  }

  try {
    validateTestDatabasePath(targetDbPath);
  } catch (err) {
    if (err instanceof DatabaseSafetyError) {
      throw new DatabaseSafetyError(
        'UNSAFE_DESTRUCTIVE_TARGET',
        `SAFETY BLOCK [${operationName}]: ${err.message}`
      );
    }
    throw err;
  }
}

const APPROVED_TEST_DIR_PREFIXES = [
  'cbt_test_',
  'cbt-test-',
  'cbt-rayzen-',
  'cbt-',
  'tka-'
];

/**
 * Safely deletes an isolated temporary test directory after verifying strict confinement
 * inside OS tmpdir and outside the repository data/ directory.
 */
export function safeCleanupTestDirectory(dirPath: string): void {
  if (!dirPath || typeof dirPath !== 'string' || dirPath.trim() === '') {
    throw new DatabaseSafetyError(
      'UNSAFE_CLEANUP_PATH',
      'SAFETY BLOCK: Refused cleanup of empty directory path.'
    );
  }

  const resolved = canonicalizePath(dirPath);
  const tmpRoot = getCanonicalTempRoot();

  for (const dataDir of getProjectDataDirectories()) {
    if (isPathInsideOrEqual(resolved, dataDir) || isPathInsideOrEqual(dataDir, resolved)) {
      throw new DatabaseSafetyError(
        'UNSAFE_CLEANUP_PATH',
        `SAFETY BLOCK: Refused cleanup of application data directory or ancestor (${resolved}).`
      );
    }
  }

  if (!isPathStrictlyInside(resolved, tmpRoot)) {
    throw new DatabaseSafetyError(
      'UNSAFE_CLEANUP_PATH',
      `SAFETY BLOCK: Refused cleanup of directory outside OS temporary root (${resolved}).`
    );
  }

  const baseName = path.basename(resolved).toLowerCase();
  const hasApprovedPrefix = APPROVED_TEST_DIR_PREFIXES.some((prefix) => baseName.startsWith(prefix));
  if (!hasApprovedPrefix) {
    throw new DatabaseSafetyError(
      'UNSAFE_CLEANUP_PATH',
      `SAFETY BLOCK: Refused cleanup of temporary directory without approved CBT test prefix (${resolved}).`
    );
  }

  if (fs.existsSync(resolved)) {
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}
