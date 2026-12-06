import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as nodeSqlite from 'node:sqlite';
import { DatabaseSync } from 'node:sqlite';
import { getDatabase, getDatabasePath, verifyDatabaseIntegrity } from '../db/connection.js';
import {
  assertSafeDestructiveOperation,
  getDefaultProductionBackupDirectory,
  isTestRuntime,
  validateTestBackupDirectory
} from '../db/safetyGuard.js';
import { logAuditEvent } from './auditService.js';
import { PRODUCT_IDENTITY } from '../../shared/productIdentity.js';

export function getBackupDirectory(): string {
  const dir = isTestRuntime()
    ? validateTestBackupDirectory(process.env.BACKUP_DIR)
    : process.env.BACKUP_DIR?.trim()
      ? path.resolve(process.env.BACKUP_DIR.trim())
      : getDefaultProductionBackupDirectory();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getSqliteSnapshotDirectory(): string {
  const dir = path.join(getBackupDirectory(), 'sqlite-snapshots');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function writeFileAtomically(targetPath: string, content: string): void {
  const tempPath = `${targetPath}.tmp_${process.pid}_${Date.now()}`;
  const fd = fs.openSync(tempPath, 'w');
  try {
    fs.writeFileSync(fd, content, 'utf-8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tempPath, targetPath);
}

function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

function resolveSafeUserId(db: DatabaseSync, userId?: number): number | null {
  if (!userId) return null;
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(userId) as { id: number } | undefined;
  return u ? Number(u.id) : null;
}

function recordBackupHistory(
  db: DatabaseSync,
  params: {
    filename: string;
    fileSize: number;
    backupType: 'JSON' | 'SQLITE_SNAPSHOT';
    createdBy: number | null;
    checksum: string;
    notes?: string;
  }
): void {
  const cols = db.prepare("PRAGMA table_info('backup_history')").all() as Array<{ name: string }>;
  const hasNotes = cols.some((c) => c.name === 'notes');
  if (!hasNotes) {
    db.exec('ALTER TABLE backup_history ADD COLUMN notes TEXT;');
  }

  db.prepare(`
    INSERT INTO backup_history (filename, file_size, backup_type, created_by, status, checksum, notes)
    VALUES (?, ?, ?, ?, 'SUCCESS', ?, ?)
  `).run(
    params.filename,
    params.fileSize,
    params.backupType,
    params.createdBy,
    params.checksum,
    params.notes || null
  );
}

/**
 * Creates a WAL-consistent JSON backup of all application tables.
 * - Uses a single SQLite read snapshot transaction so all 29 tables come from one consistent point in time.
 * - Strictly EXCLUDES `dapodik_configs` so encrypted Dapodik tokens never leave the server in JSON backups.
 * - Writes atomically via temp file + fsync + rename and verifies SHA-256 checksum on disk.
 */
export function createDatabaseBackup(userId?: number, notes?: string) {
  const db = getDatabase();
  const backupDir = getBackupDirectory();

  // NOTE: `dapodik_configs` is intentionally EXCLUDED so encrypted Dapodik tokens never leave the server in JSON backups.
  const tables = [
    'school_settings', 'academic_years', 'departments', 'classes', 'roles', 'permissions',
    'role_permissions', 'users', 'teachers', 'supervisors', 'students', 'subjects',
    'question_banks', 'questions', 'question_options', 'exam_packages', 'exam_schedules',
    'exam_sessions', 'student_answers', 'exam_results', 'exam_violations', 'exam_logs', 'audit_logs',
    'dapodik_entity_mappings', 'dapodik_rombel_members', 'dapodik_pembelajaran',
    'dapodik_subject_references', 'dapodik_pending_master_records', 'dapodik_sync_logs',
    'extracurriculars', 'student_extracurriculars', 'exam_time_sessions', 'exam_rooms',
    'exam_participant_assignments', 'exam_announcements', 'report_card_settings',
    'elearning_settings', 'learning_schedules', 'learning_materials', 'learning_material_reads',
    'learning_assignments', 'assignment_submissions', 'learning_attachments',
    'student_attendance', 'teacher_notes', 'assessment_policies', 'assessment_indicators',
    'grade_entries', 'grade_entry_history', 'cbt_grade_imports', 'report_card_records',
    'cloudflare_settings', 'admin_promotion_settings', 'admin_promotion_impressions',
    'zenpro_contact_settings'
  ];

  const existingTables = new Set(
    (
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
    ).map((r) => r.name)
  );

  const schoolRow = existingTables.has('school_settings')
    ? (db.prepare('SELECT school_name FROM school_settings WHERE id = 1').get() as { school_name?: string } | undefined)
    : undefined;

  const exportedAt = new Date().toISOString();
  const backupData: Record<string, unknown[]> = {
    _meta: [
      {
        version: '1.2',
        exportedAt,
        system: PRODUCT_IDENTITY.productReleaseLabel,
        brand: PRODUCT_IDENTITY.brandName,
        copyright: PRODUCT_IDENTITY.copyrightNotice,
        school: schoolRow?.school_name || 'Sekolah',
        snapshotMode: 'WAL_CONSISTENT_READ_TRANSACTION',
        notes: notes || 'Cadangan Sistem Terverifikasi'
      }
    ]
  };

  // Acquire a consistent SQLite WAL read snapshot across all tables
  let startedReadTx = false;
  try {
    db.exec('BEGIN DEFERRED TRANSACTION;');
    startedReadTx = true;
  } catch {
    // Caller may already hold an outer transaction; read within that snapshot
    startedReadTx = false;
  }

  try {
    for (const table of tables) {
      if (!existingTables.has(table)) {
        backupData[table] = [];
        continue;
      }
      backupData[table] = db.prepare(`SELECT * FROM ${table}`).all();
    }
    if (startedReadTx) {
      db.exec('COMMIT;');
      startedReadTx = false;
    }
  } catch (err) {
    if (startedReadTx) {
      db.exec('ROLLBACK;');
    }
    throw err;
  }

  const jsonString = JSON.stringify(backupData, null, 2);
  const expectedChecksum = crypto.createHash('sha256').update(jsonString).digest('hex');
  const timestamp = `${exportedAt.replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
  const filename = `backup_tka_smk_${timestamp}.json`;
  const filePath = path.join(backupDir, filename);

  writeFileAtomically(filePath, jsonString);

  // Verify checksum on disk immediately after atomic write
  const verifiedChecksum = computeFileSha256(filePath);
  if (verifiedChecksum !== expectedChecksum) {
    fs.unlinkSync(filePath);
    throw new Error('Verifikasi checksum SHA-256 cadangan JSON gagal setelah penulisan ke disk.');
  }

  const fileSize = fs.statSync(filePath).size;
  const safeUserId = resolveSafeUserId(db, userId);

  recordBackupHistory(db, {
    filename,
    fileSize,
    backupType: 'JSON',
    createdBy: safeUserId,
    checksum: verifiedChecksum,
    notes
  });

  logAuditEvent(
    safeUserId,
    'BACKUP_DATABASE',
    'Backup',
    `Berhasil membuat backup basis data: ${filename} (${fileSize} bytes, SHA-256 terverifikasi)${notes ? ` - Catatan: ${notes}` : ''}`
  );

  return { filename, fileSize, checksum: verifiedChecksum, notes, exportedAt };
}

export interface SqliteSnapshotVerificationResult {
  ok: boolean;
  filePath: string;
  fileSize: number;
  checksum: string;
  quickCheckOk: boolean;
  foreignKeyViolationsCount: number;
}

/**
 * Verifies a standalone SQLite snapshot file in read-only mode using PRAGMA quick_check,
 * PRAGMA foreign_key_check, and SHA-256 checksum computation.
 */
export function verifySqliteSnapshot(snapshotPath: string): SqliteSnapshotVerificationResult {
  if (!fs.existsSync(snapshotPath)) {
    throw new Error(`Berkas snapshot SQLite tidak ditemukan: ${snapshotPath}`);
  }

  const roDb = new DatabaseSync(snapshotPath, { readOnly: true });
  try {
    roDb.exec('PRAGMA foreign_keys = ON;');
    const quickRows = roDb.prepare('PRAGMA quick_check').all() as Array<{ quick_check?: string }>;
    const quickMessages = quickRows.map((r) => String(r.quick_check ?? ''));
    const quickCheckOk = quickMessages.length === 1 && quickMessages[0].toLowerCase() === 'ok';

    const fkRows = roDb.prepare('PRAGMA foreign_key_check').all();
    const foreignKeyViolationsCount = fkRows.length;

    const ok = quickCheckOk && foreignKeyViolationsCount === 0;
    const checksum = computeFileSha256(snapshotPath);
    const fileSize = fs.statSync(snapshotPath).size;

    return {
      ok,
      filePath: snapshotPath,
      fileSize,
      checksum,
      quickCheckOk,
      foreignKeyViolationsCount
    };
  } finally {
    roDb.close();
  }
}

/**
 * Creates a WAL-safe native SQLite binary snapshot backup without raw file copying:
 * - Uses Node's native `node:sqlite.backup(db, tempPath)` online backup API (falls back to `VACUUM INTO` if absent).
 * - Saves into `BACKUP_DIR/sqlite-snapshots/` (separate from the live database file).
 * - Opens the snapshot read-only to validate `PRAGMA quick_check`, `PRAGMA foreign_key_check`, and SHA-256 checksum.
 * - Never deletes any older backup before the new snapshot passes full integrity validation.
 */
export async function createSqliteSnapshotBackup(userId?: number, notes?: string) {
  const db = getDatabase();
  const snapshotDir = getSqliteSnapshotDirectory();
  const exportedAt = new Date().toISOString();
  const timestamp = `${exportedAt.replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
  const filename = `snapshot_tka_smk_${timestamp}.db`;
  const tempPath = path.join(snapshotDir, `${filename}.tmp`);
  const finalPath = path.join(snapshotDir, filename);

  // Clean up stale temp file if any
  if (fs.existsSync(tempPath)) {
    fs.unlinkSync(tempPath);
  }

  try {
    const sqliteAny = nodeSqlite as unknown as {
      backup?: (sourceDb: DatabaseSync, destinationPath: string) => Promise<number>;
    };

    let method: 'SQLITE_ONLINE_BACKUP_API' | 'VACUUM_INTO' = 'SQLITE_ONLINE_BACKUP_API';
    if (typeof sqliteAny.backup === 'function') {
      await sqliteAny.backup(db, tempPath);
    } else {
      method = 'VACUUM_INTO';
      const escapedPath = tempPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escapedPath}';`);
    }

    // Validate the resulting snapshot BEFORE publishing it
    const verification = verifySqliteSnapshot(tempPath);
    if (!verification.ok) {
      throw new Error(
        `Validasi snapshot SQLite gagal (quickCheckOk=${verification.quickCheckOk}, fkViolations=${verification.foreignKeyViolationsCount}).`
      );
    }

    fs.renameSync(tempPath, finalPath);
    const safeUserId = resolveSafeUserId(db, userId);

    recordBackupHistory(db, {
      filename,
      fileSize: verification.fileSize,
      backupType: 'SQLITE_SNAPSHOT',
      createdBy: safeUserId,
      checksum: verification.checksum,
      notes: notes || `Snapshot SQLite WAL konsisten (${method})`
    });

    logAuditEvent(
      safeUserId,
      'BACKUP_SQLITE_SNAPSHOT',
      'Backup',
      `Berhasil membuat snapshot SQLite tervalidasi: ${filename} (${verification.fileSize} bytes, SHA-256: ${verification.checksum.slice(0, 12)}...)`
    );

    return {
      filename,
      filePath: finalPath,
      fileSize: verification.fileSize,
      checksum: verification.checksum,
      method,
      quickCheckOk: verification.quickCheckOk,
      foreignKeyViolationsCount: verification.foreignKeyViolationsCount,
      exportedAt
    };
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try {
        fs.unlinkSync(tempPath);
      } catch (cleanupErr) {
        console.warn('[BackupService] Gagal membersihkan file temp snapshot:', cleanupErr);
      }
    }
    throw err;
  }
}

/**
 * Prunes older auto-generated SQLite snapshots strictly beyond retentionCount.
 * MUST ONLY be called AFTER a newly created snapshot has passed integrity & checksum validation.
 */
export function pruneValidatedSnapshots(retentionCount: number): number {
  const safeRetention = Math.max(2, Math.floor(retentionCount));
  const snapshotDir = getSqliteSnapshotDirectory();
  const db = getDatabase();

  const rows = db
    .prepare(
      `SELECT id, filename FROM backup_history
       WHERE backup_type = 'SQLITE_SNAPSHOT' AND status = 'SUCCESS'
       ORDER BY created_at DESC, id DESC`
    )
    .all() as Array<{ id: number; filename: string }>;

  if (rows.length <= safeRetention) return 0;

  const toPrune = rows.slice(safeRetention);
  let deleted = 0;

  for (const row of toPrune) {
    const safeName = path.basename(row.filename);
    const targetPath = path.join(snapshotDir, safeName);
    if (fs.existsSync(targetPath)) {
      try {
        fs.unlinkSync(targetPath);
      } catch (err) {
        console.warn(`[BackupService] Gagal menghapus snapshot lama ${safeName}:`, err);
        continue;
      }
    }
    db.prepare('DELETE FROM backup_history WHERE id = ?').run(row.id);
    deleted++;
  }

  return deleted;
}

export interface ScheduledBackupHandle {
  enabled: boolean;
  intervalMinutes: number;
  retentionCount: number;
  stop: () => void;
}

/**
 * Starts an optional periodic WAL-safe SQLite snapshot backup scheduler.
 * Disabled by default unless AUTO_BACKUP_INTERVAL_MINUTES > 0 is configured.
 * Cleanly stopped during server graceful shutdown.
 */
export function startScheduledBackups(options?: {
  intervalMinutes?: number;
  retentionCount?: number;
}): ScheduledBackupHandle {
  const intervalMinutes =
    options?.intervalMinutes ??
    Math.max(0, parseInt(process.env.AUTO_BACKUP_INTERVAL_MINUTES || '0', 10) || 0);
  const retentionCount =
    options?.retentionCount ??
    Math.max(2, parseInt(process.env.AUTO_BACKUP_RETENTION_COUNT || '14', 10) || 14);

  if (intervalMinutes <= 0) {
    return {
      enabled: false,
      intervalMinutes: 0,
      retentionCount,
      stop: () => {}
    };
  }

  let running = false;
  const intervalMs = intervalMinutes * 60 * 1000;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const result = await createSqliteSnapshotBackup(undefined, `Auto-snapshot berkala (${intervalMinutes} menit)`);
      // Only prune old snapshots AFTER the new snapshot succeeded and passed integrity + checksum checks
      const pruned = pruneValidatedSnapshots(retentionCount);
      console.log(
        `[AutoBackup] Snapshot tervalidasi: ${result.filename} (${result.fileSize} bytes, pruned=${pruned}).`
      );
    } catch (err) {
      console.error('[AutoBackup] Gagal membuat snapshot berkala:', err instanceof Error ? err.message : String(err));
    } finally {
      running = false;
    }
  }, intervalMs);

  // Do not hold the Node event loop open solely for the backup interval
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  console.log(
    `[AutoBackup] Backup snapshot berkala aktif setiap ${intervalMinutes} menit (retensi: ${retentionCount} snapshot tervalidasi).`
  );

  return {
    enabled: true,
    intervalMinutes,
    retentionCount,
    stop: () => {
      clearInterval(timer);
    }
  };
}

export function restoreDatabaseBackup(jsonContent: string, userId?: number) {
  assertSafeDestructiveOperation('RESTORE_DATABASE', getDatabasePath());
  const db = getDatabase();

  let parsed: Record<string, unknown[]>;
  try {
    parsed = JSON.parse(jsonContent);
  } catch {
    throw new Error('Format file backup tidak valid. Harus berupa JSON yang valid.');
  }

  if (!parsed._meta || !Array.isArray(parsed._meta)) {
    throw new Error('Struktur file cadangan tidak dikenali atau rusak.');
  }

  // Parent-to-child insert order (dapodik_configs is never touched by JSON backup/restore)
  const parentToChildTables = [
    'school_settings',
    'academic_years',
    'departments',
    'classes',
    'users',
    'teachers',
    'supervisors',
    'students',
    'subjects',
    'question_banks',
    'questions',
    'question_options',
    'exam_packages',
    'exam_schedules',
    'exam_sessions',
    'student_answers',
    'exam_results',
    'exam_violations',
    'exam_logs',
    'dapodik_entity_mappings',
    'dapodik_rombel_members',
    'dapodik_pembelajaran',
    'dapodik_subject_references',
    'dapodik_pending_master_records',
    'dapodik_sync_logs',
    'extracurriculars',
    'student_extracurriculars',
    'exam_time_sessions',
    'exam_rooms',
    'exam_participant_assignments',
    'exam_announcements',
    'report_card_settings',
    'elearning_settings',
    'learning_schedules',
    'learning_materials',
    'learning_material_reads',
    'learning_assignments',
    'assignment_submissions',
    'learning_attachments',
    'student_attendance',
    'teacher_notes',
    'assessment_policies',
    'assessment_indicators',
    'grade_entries',
    'grade_entry_history',
    'cbt_grade_imports',
    'report_card_records',
    'cloudflare_settings',
    'admin_promotion_settings',
    'admin_promotion_impressions',
    'zenpro_contact_settings'
  ];

  const activeTablesToRestore = parentToChildTables.filter((t) => Array.isArray(parsed[t]));
  const childToParentTables = [...activeTablesToRestore].reverse();

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const table of childToParentTables) {
      db.prepare(`DELETE FROM ${table}`).run();
    }

    for (const table of activeTablesToRestore) {
      const rows = parsed[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;

      const tableInfo = db.prepare(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>;
      const validSchemaCols = new Set(tableInfo.map((c) => c.name));

      const sampleRow = rows[0] as Record<string, unknown>;
      const columns = Object.keys(sampleRow).filter((col) => validSchemaCols.has(col));
      if (columns.length === 0) continue;

      const placeholders = columns.map(() => '?').join(', ');
      const insertStmt = db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`);

      for (const row of rows) {
        const r = row as Record<string, unknown>;
        const values = columns.map((col) => (r[col] === undefined ? null : r[col]));
        insertStmt.run(...(values as any[]));
      }
    }

    // Validate relational integrity BEFORE committing restored state
    const fkViolations = db.prepare('PRAGMA foreign_key_check').all() as Array<{
      table: string;
      rowid: number | null;
      parent: string;
    }>;
    if (fkViolations.length > 0) {
      throw new Error(
        `Validasi Foreign Key pasca-restore gagal (${fkViolations.length} pelanggaran, contoh: ${fkViolations[0].table} -> ${fkViolations[0].parent}).`
      );
    }

    db.exec('COMMIT;');
    verifyDatabaseIntegrity(db);

    const safeUserId = resolveSafeUserId(db, userId);
    logAuditEvent(safeUserId, 'RESTORE_DATABASE', 'Backup', 'Berhasil memulihkan basis data dari berkas cadangan.');
    return { success: true, message: 'Basis data berhasil dipulihkan secara aman.' };
  } catch (err) {
    db.exec('ROLLBACK;');
    console.error('[BackupService] Restore failed, rollback executed:', err);
    throw new Error(`Gagal memulihkan database: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function getBackupHistory() {
  const db = getDatabase();
  return db
    .prepare(`
      SELECT bh.*, u.username as creator_username, u.full_name as creator_name
      FROM backup_history bh
      LEFT JOIN users u ON u.id = bh.created_by
      ORDER BY bh.created_at DESC, bh.id DESC
    `)
    .all();
}

function resolveBackupFilePath(filename: string, backupType?: string): string {
  const safeFilename = path.basename(filename);
  if (backupType === 'SQLITE_SNAPSHOT' || safeFilename.endsWith('.db')) {
    const snapPath = path.join(getSqliteSnapshotDirectory(), safeFilename);
    if (fs.existsSync(snapPath)) return snapPath;
  }
  return path.join(getBackupDirectory(), safeFilename);
}

export function getBackupFile(id: number) {
  const db = getDatabase();
  const row = db.prepare('SELECT filename, backup_type FROM backup_history WHERE id = ?').get(id) as
    | { filename: string; backup_type?: string }
    | undefined;
  if (!row) throw new Error('Data riwayat cadangan tidak ditemukan.');

  const safeFilename = path.basename(row.filename);
  const filePath = resolveBackupFilePath(safeFilename, row.backup_type);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Berkas cadangan fisik "${safeFilename}" tidak ditemukan di disk.`);
  }

  return { filename: safeFilename, filePath };
}

export function deleteBackup(id: number, userId?: number) {
  const db = getDatabase();
  const row = db.prepare('SELECT id, filename, backup_type FROM backup_history WHERE id = ?').get(id) as
    | { id: number; filename: string; backup_type?: string }
    | undefined;
  if (!row) throw new Error('Riwayat cadangan tidak ditemukan.');

  const total = (db.prepare('SELECT COUNT(*) as count FROM backup_history').get() as { count: number }).count;
  if (total <= 1) {
    throw new Error('Penolakan Kebijakan: Sistem mewajibkan minimal 1 arsip cadangan tersisa demi keselamatan data!');
  }

  const safeFilename = path.basename(row.filename);
  const filePath = resolveBackupFilePath(safeFilename, row.backup_type);

  if (fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch (err) {
      console.warn(`[BackupService] Gagal menghapus file ${filePath}:`, err);
    }
  }

  db.prepare('DELETE FROM backup_history WHERE id = ?').run(id);
  const safeUserId = resolveSafeUserId(db, userId);
  logAuditEvent(safeUserId, 'DELETE_BACKUP', 'Backup', `Menghapus arsip cadangan: ${safeFilename}`);

  return { success: true, message: `Arsip cadangan "${safeFilename}" berhasil dihapus.` };
}

export function deleteBackupsBatch(ids: number[], userId?: number) {
  const db = getDatabase();
  if (!Array.isArray(ids) || ids.length === 0) {
    return { success: true, deletedCount: 0 };
  }

  const allBackups = db
    .prepare('SELECT id, filename, backup_type FROM backup_history ORDER BY created_at DESC, id DESC')
    .all() as Array<{
    id: number;
    filename: string;
    backup_type?: string;
  }>;

  if (allBackups.length <= 1) {
    throw new Error('Penolakan Kebijakan: Sistem mewajibkan minimal 1 arsip cadangan tersisa.');
  }

  let idsToDelete = ids;
  if (ids.length >= allBackups.length) {
    const latestId = allBackups[0].id;
    idsToDelete = ids.filter((id) => id !== latestId);
    if (idsToDelete.length === 0) {
      throw new Error('Penolakan Kebijakan: Seluruh berkas cadangan tidak boleh dihapus. Cadangan terakhir dilindungi.');
    }
  }

  let deletedCount = 0;
  db.exec('BEGIN TRANSACTION;');
  try {
    for (const id of idsToDelete) {
      const row = allBackups.find((b) => b.id === id);
      if (row) {
        const safeFilename = path.basename(row.filename);
        const filePath = resolveBackupFilePath(safeFilename, row.backup_type);
        if (fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch (err) {
            console.warn(`[BackupService] Gagal menghapus file ${filePath}:`, err);
          }
        }
        db.prepare('DELETE FROM backup_history WHERE id = ?').run(id);
        deletedCount++;
      }
    }
    db.exec('COMMIT;');
    const safeUserId = resolveSafeUserId(db, userId);
    logAuditEvent(safeUserId, 'BULK_DELETE_BACKUP', 'Backup', `Menghapus massal ${deletedCount} arsip cadangan database.`);
    return { success: true, deletedCount };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
