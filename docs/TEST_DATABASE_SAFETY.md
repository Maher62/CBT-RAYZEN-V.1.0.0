# CBT RAYZEN — Test Database Isolation & Production Safety Architecture

**Product:** CBT RAYZEN v1.0.0  
**Brand:** ZENPRO for Education  
**Creator & Copyright Holder:** Maher Zen  
**Copyright:** © 2026 Maher Zen. All Rights Reserved.  
**License:** ZENPRO Education License v1.1 (2026)  
**Hardening Phase:** Phase 10.0A — Database & Test Safety Hardening

---

## 1. Purpose & Core Guarantee

CBT RAYZEN stores live school data, student accounts, question banks, exam schedules, answers, scores, and audit logs in a local SQLite WAL database (`data/tka_smk_pro.db`) and maintains verified backups under `data/backups/`.

**Core Safety Guarantee:**
> No automated test suite, test helper, parallel test run, or failed test process can ever read, modify, delete, reset, restore, or corrupt the production database (`data/tka_smk_pro.db`) or write/delete files inside `data/backups/`.

---

## 2. Runtime Mode Separation (`production` vs `test`)

Database mode detection is centralized in `server/db/safetyGuard.ts` (`isTestRuntime()` and `getDatabaseMode()`):

- **`test` mode** is automatically active whenever ANY of the following signals is present:
  1. `NODE_ENV=test`
  2. `CBT_DB_MODE=test`
  3. Node test runner flags in `process.execArgv` or `process.argv` (`--test`, `--test-*`)
  4. A test file path (`*.test.ts`, `*.test.js`, etc.) in `process.argv`
- **`production` mode** is active for normal application execution (`npm run dev`, `npm start`, `npm run db:preflight`) when none of the test runtime signals is present.

Because detection uses multiple runtime signals, even running a test file directly via `npx --yes tsx --test server/tests/example.test.ts` without setting `NODE_ENV=test` still triggers full fail-closed production protection.

---

## 3. Fail-Closed Production Database Guard

Implemented in `server/db/safetyGuard.ts` and enforced in `server/db/connection.ts`:

1. **Zero Fallback in Test Mode:** When `isTestRuntime()` is `true`, `getDatabasePath()` NEVER falls back to `data/tka_smk_pro.db`. If `DATABASE_PATH` is unset, empty, or whitespace, it throws `DatabaseSafetyError` (`TEST_DB_PATH_MISSING`) prefixed with:
   ```text
   SAFETY BLOCK: Test execution refused because the database path is not an isolated test database.
   ```
2. **Canonical Path & Symlink Defense:** `canonicalizePath()` walks up to the deepest existing ancestor directory and calls `fs.realpathSync()`, defeating symlink escapes from `os.tmpdir()` back into `<repo>/data`.
3. **Directory Confinement (Not Filename-Only):** Any path resolving inside `<projectRoot>/data` or `<cwd>/data` (checked with canonical paths and trailing `path.sep` boundaries) is refused (`TEST_DB_INSIDE_DATA_DIR`), regardless of filename.
4. **Reserved Filename Protection:** The production filename `tka_smk_pro.db` is refused everywhere in test mode (`TEST_DB_RESERVED_FILENAME`).
5. **Isolated Temp Root Enforcement:** Every file-backed test database must reside strictly inside `os.tmpdir()` (or an explicitly configured `CBT_TEST_ISOLATED_ROOT` outside `data/`). Only `:memory:` is permitted as a non-filesystem exception.
6. **Connection Synchronization:** `getDatabase()` validates `getDatabasePath()` on every call and safely closes any stale connection (`closeDatabase({ checkpoint: true })`) before switching to a newly configured isolated test database.

---

## 4. Backup, Restore & System Reset Safety Guards

Layered protection protects both backup archives and destructive operations:

- **Backup Directory Guard (`server/services/backupService.ts`):**
  - In `test` mode, `getBackupDirectory()` calls `validateTestBackupDirectory(process.env.BACKUP_DIR)`.
  - Missing `BACKUP_DIR` or any path inside `<repo>/data` (including `data/backups`) throws `DatabaseSafetyError` — zero fallback to `data/backups`.
- **Destructive Operation Guard (`assertSafeDestructiveOperation`):**
  - Called at the entry of `restoreDatabaseBackup()` (`server/services/backupService.ts`) and `executeSystemReset()` (`server/services/resetService.ts`).
  - Re-validates the active database path before executing any `DELETE` or restore transaction in test mode, blocking execution if the path targets production or `CBT_PRODUCTION_DB_PATH`.

---

## 5. Isolated Test Environment Harness & Safe Cleanup

Reusable helper: `server/tests/helpers/testDbHarness.ts`

```ts
import { before, after } from 'node:test';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';

const testEnv = createIsolatedTestEnv('my_feature_suite', {
  seedDemoData: true,
  seedDefaultSchedule: false
});

before(() => {
  const db = getDatabase();
  runMigrations(db);
  runSeeders(db);
});

after(() => {
  testEnv.cleanup();
});
```

What `createIsolatedTestEnv()` guarantees:
- Creates a unique temporary directory under `os.tmpdir()` (`cbt_test_<tag>_<random>/`).
- Sets `NODE_ENV=test`, `CBT_DB_MODE=test`, `DATABASE_PATH=<tmpDir>/cbt_test_<tag>_<unique>.db`, and `BACKUP_DIR=<tmpDir>/backups`.
- Immediately validates both paths against the fail-closed safety guard.
- Registers `cleanup()` (and a `process.once('exit', cleanup)` fallback) which:
  1. Executes `closeDatabase({ checkpoint: true })` to flush WAL frames and release file handles cleanly on both Linux and Windows.
  2. Deletes ONLY the temporary directory via `safeCleanupTestDirectory()`, which strictly refuses any path outside `os.tmpdir()`, inside `data/`, or without an approved CBT test directory prefix.

---

## 6. Safe Commands & `package.json` Scripts

| Command | Mode | Database Target | Purpose |
| :--- | :--- | :--- | :--- |
| `npm run dev` | Production/Dev | `data/tka_smk_pro.db` | Local development server on port 3000 |
| `npm start` | Production | `data/tka_smk_pro.db` | Production server startup |
| `npm run db:preflight` | Production (Read-Only) | `data/tka_smk_pro.db` | Read-only Dapodik & DB pre-flight inspection |
| `npm test` | Test (Isolated) | Unique `os.tmpdir()/cbt_test_*` per suite | Safe full regression across all `server/tests/*.test.ts` |
| `npm run test:safety` | Test (Isolated) | Unique `os.tmpdir()/cbt_test_*` | Runs Phase 10.0A safety hardening suite |
| `npm run test:parallel` | Test (Isolated) | Unique `os.tmpdir()/cbt_test_*` per worker | Runs test suites concurrently with isolated DBs |

`scripts/run_safe_tests.ts` runs every test file in its own isolated subprocess with fresh temporary `DATABASE_PATH` and `BACKUP_DIR`, strips inherited `NODE_TEST_CONTEXT`, cleans up temporary folders even if a suite fails, and immediately exits with code `2` (`SAFETY BLOCK`) if the caller explicitly passes a production `DATABASE_PATH` or `BACKUP_DIR`.

---

## 7. Guidelines for Writing New Test Suites

**DO:**
- Always initialize `createIsolatedTestEnv('<suite_name>')` before calling `getDatabase()`, `runMigrations()`, or any service.
- Always call `testEnv.cleanup()` in an `after()` hook.
- Use `os.tmpdir()` (never hardcoded `/tmp`) for Windows & Linux portability.
- Use `npm test` or `npm run test:safety` to execute tests.

**DO NOT:**
- Never pass `DATABASE_PATH=data/tka_smk_pro.db` or `BACKUP_DIR=data/backups` to any test command.
- Never hardcode `data/` paths in test helpers or fixtures.
- Never bypass `safetyGuard.ts` or delete temporary directories with unguarded `fs.rmSync()` calls on dynamic paths.
- Never run `DELETE`, `DROP`, `restoreDatabaseBackup()`, or `executeSystemReset()` outside an isolated test database.

---

## 8. Troubleshooting `SAFETY BLOCK` Errors

| Error Code | Cause | Fix |
| :--- | :--- | :--- |
| `TEST_DB_PATH_MISSING` | Test ran without `DATABASE_PATH` set | Use `npm test` or call `createIsolatedTestEnv(...)` at top of test file |
| `TEST_DB_TARGETS_PRODUCTION` | `DATABASE_PATH` points to `data/tka_smk_pro.db` or `CBT_PRODUCTION_DB_PATH` | Unset `DATABASE_PATH` and run `npm test` |
| `TEST_DB_INSIDE_DATA_DIR` | `DATABASE_PATH` points anywhere inside `<repo>/data` | Point `DATABASE_PATH` to a unique file inside `os.tmpdir()` |
| `TEST_DB_RESERVED_FILENAME` | Test DB filename is `tka_smk_pro.db` | Rename temporary test file to `cbt_test_<name>.db` |
| `TEST_BACKUP_DIR_MISSING` / `TEST_BACKUP_DIR_INSIDE_DATA_DIR` | `BACKUP_DIR` unset or inside `data/` during test | Set `BACKUP_DIR` inside the suite's temporary directory via `createIsolatedTestEnv()` |
| `UNSAFE_CLEANUP_PATH` | `safeCleanupTestDirectory()` called on a protected path | Pass only the `tmpDir` created by `createIsolatedTestEnv()` |

---

## 9. Read-Only Production Database Health Check

To verify production database integrity without mutating `data/tka_smk_pro.db`, open it with `{ readOnly: true }`:

```bash
npx --yes tsx -e "
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('data/tka_smk_pro.db', { readOnly: true });
console.log('integrity:', db.prepare('PRAGMA integrity_check').get());
console.log('fk_violations:', db.prepare('PRAGMA foreign_key_check').all().length);
console.log('schema_version:', db.prepare('SELECT MAX(version) AS v FROM migrations').get());
db.close();
"
```
