/**
 * READ-ONLY LIVE CUTOVER PRE-FLIGHT & DRY-RUN PREVIEW CLI
 * CBT RAYZEN v1.0.0 — ZENPRO for Education
 *
 * SECURITY & SAFETY GUARANTEES:
 * - STRICTLY READ-ONLY: NEVER executes applyDapodikSync(), NEVER resets DB, NEVER modifies users/exam data.
 * - ZERO PII / ZERO SECRET OUTPUT: Never prints Web Service tokens, NIK, phone, email, or raw student/GTK PII.
 * - ZERO IP ASSUMPTIONS: Uses ONLY the Operator-confirmed host/port already stored in dapodik_configs.
 * - HARD STOP ON MISMATCH: Immediately exits non-zero (BLOCKED) if NPSN does not match configured school NPSN or server unreachable.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getDatabase, closeDatabase } from '../server/db/connection.js';
import {
  getDapodikConfig,
  testDapodikConnection,
  probeDapodikContract
} from '../server/services/dapodikProbeService.js';
import {
  previewDapodikSync,
  type DapodikSyncEntity
} from '../server/services/dapodikSyncService.js';

const EXPECTED_PORT = 5774;

async function main() {
  const blockers: string[] = [];
  const warnings: string[] = [];

  const dbPath = path.resolve(process.env.DATABASE_PATH || 'data/tka_smk_pro.db');
  const dbExists = fs.existsSync(dbPath);
  const db = getDatabase();

  // 1. Pre-Flight: Database & Migration Status
  const integrityRow = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
  const journalRow = db.prepare('PRAGMA journal_mode').get() as { journal_mode: string };
  const fkRow = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
  const latestMigration = db
    .prepare('SELECT version, name, applied_at FROM migrations ORDER BY version DESC LIMIT 1')
    .get() as { version: number; name: string; applied_at: string } | undefined;

  if (!dbExists || integrityRow.integrity_check !== 'ok') {
    blockers.push(`Database integrity check failed (${integrityRow.integrity_check}).`);
  }
  if ((latestMigration?.version || 0) < 7) {
    blockers.push(`SQLite schema version is v${latestMigration?.version ?? 0}; required v7.`);
  }

  // 2. Pre-Flight: Latest Backup Readability & SHA-256 Integrity
  const latestBackup = db
    .prepare('SELECT id, filename, file_size, checksum, created_at FROM backup_history ORDER BY id DESC LIMIT 1')
    .get() as
    | { id: number; filename: string; file_size: number; checksum: string; created_at: string }
    | undefined;

  let backupOk = false;
  let backupContainsSecrets = false;
  if (!latestBackup) {
    blockers.push('No database backup found in backup_history. Create a verified backup before cutover.');
  } else {
    const backupFilePath = path.resolve(process.env.BACKUP_DIR || 'data/backups', latestBackup.filename);
    if (!fs.existsSync(backupFilePath)) {
      blockers.push(`Latest backup file missing on disk: ${latestBackup.filename}`);
    } else {
      const raw = fs.readFileSync(backupFilePath, 'utf-8');
      const computedSha = crypto.createHash('sha256').update(raw).digest('hex');
      const parsed = JSON.parse(raw);
      backupContainsSecrets =
        Object.prototype.hasOwnProperty.call(parsed, 'dapodik_configs') ||
        raw.includes('token_encrypted');
      backupOk = computedSha === latestBackup.checksum && Array.isArray(parsed._meta) && !backupContainsSecrets;
      if (!backupOk) {
        blockers.push(`Latest backup verification failed (checksumMatch=${computedSha === latestBackup.checksum}, containsSecrets=${backupContainsSecrets}).`);
      }
    }
  }

  // 3. Pre-Flight: School NPSN & Active CBT Sessions Guard
  const school = db
    .prepare('SELECT school_name, npsn, academic_year, semester, dapodik_school_id, dapodik_semester_id FROM school_settings LIMIT 1')
    .get() as
    | {
        school_name: string;
        npsn: string;
        academic_year: string;
        semester: string;
        dapodik_school_id: string | null;
        dapodik_semester_id: string | null;
      }
    | undefined;

  const EXPECTED_NPSN = String(process.env.EXPECTED_NPSN || school?.npsn || '').trim();
  if (!EXPECTED_NPSN || !/^\d{8}$/.test(EXPECTED_NPSN)) {
    blockers.push(`Valid 8-digit school NPSN not configured (school_settings.npsn=${school?.npsn ?? 'null'}).`);
  } else if (!school || String(school.npsn).trim() !== EXPECTED_NPSN) {
    blockers.push(`school_settings.npsn (${school?.npsn ?? 'null'}) does not match expected NPSN ${EXPECTED_NPSN}.`);
  }

  const activeCbtCount = (
    db.prepare("SELECT COUNT(*) as c FROM exam_sessions WHERE status = 'IN_PROGRESS'").get() as { c: number }
  ).c;
  if (activeCbtCount > 0) {
    blockers.push(`Active CBT sessions detected (IN_PROGRESS = ${activeCbtCount}). APPLY must remain blocked until all active exams finish.`);
  }

  // 4. Pre-Flight: Dapodik Config (DO NOT ASSUME OLD IP)
  const cfg = getDapodikConfig();
  if (!cfg.isConfigured || !cfg.hasToken) {
    blockers.push(
      'dapodik_configs is not yet configured with an Operator-confirmed active LAN IP and encrypted Web Service token.'
    );
  } else {
    if (EXPECTED_NPSN && cfg.npsn !== EXPECTED_NPSN) {
      blockers.push(`dapodik_configs.npsn (${cfg.npsn}) does not match expected NPSN ${EXPECTED_NPSN}.`);
    }
    if (cfg.port !== EXPECTED_PORT) {
      warnings.push(`Configured port is ${cfg.port} (standard Dapodik Web Service port is ${EXPECTED_PORT}).`);
    }
  }

  const output: Record<string, unknown> = {
    executedAt: new Date().toISOString(),
    mode: 'READ_ONLY_PREFLIGHT_AND_PREVIEW (NO APPLY)',
    preFlight: {
      dbPath,
      integrityCheck: integrityRow.integrity_check,
      journalMode: journalRow.journal_mode,
      foreignKeys: fkRow.foreign_keys === 1,
      schemaVersion: latestMigration?.version ?? 0,
      latestBackup: latestBackup
        ? {
            id: latestBackup.id,
            filename: latestBackup.filename,
            verifiedReadableAndSha256: backupOk,
            containsSecrets: backupContainsSecrets
          }
        : null,
      schoolNpsn: school?.npsn ?? null,
      schoolNpsnMatchedExpected: school?.npsn === EXPECTED_NPSN,
      activeCbtInProgressCount: activeCbtCount,
      dapodikConfigured: cfg.isConfigured,
      dapodikHost: cfg.isConfigured ? cfg.host : null,
      dapodikPort: cfg.isConfigured ? cfg.port : null,
      dapodikVersion: cfg.dapodikVersion || null,
      hasEncryptedToken: cfg.hasToken
    },
    liveConnection: null,
    liveContractProbe: null,
    dryRunPreviews: null,
    blockers,
    warnings,
    status: 'BLOCKED'
  };

  // Stop before network calls if config/token is missing
  if (!cfg.isConfigured || !cfg.hasToken) {
    console.log(JSON.stringify(output, null, 2));
    closeDatabase();
    process.exitCode = 2;
    return;
  }

  // 5. Live Handshake & Contract Probe (against real Operator-configured server)
  try {
    const connRes = await testDapodikConnection(null, '127.0.0.1');
    output.liveConnection = {
      connected: connRes.connected,
      connectLatencyMs: connRes.connectLatencyMs,
      latencyMs: connRes.latencyMs,
      responseShape: connRes.responseShape,
      npsn: connRes.npsn,
      schoolName: connRes.schoolName,
      hasSchoolUuid: connRes.hasSchoolUuid,
      message: connRes.message
    };

    if (!connRes.connected || connRes.npsn !== EXPECTED_NPSN) {
      blockers.push(
        `Live Dapodik handshake failed or NPSN mismatch (connected=${connRes.connected}, npsn=${connRes.npsn}).`
      );
      console.log(JSON.stringify(output, null, 2));
      closeDatabase();
      process.exitCode = 2;
      return;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    output.liveConnection = { connected: false, message: msg };
    blockers.push(`Live Dapodik handshake failed: ${msg}`);
    console.log(JSON.stringify(output, null, 2));
    closeDatabase();
    process.exitCode = 2;
    return;
  }

  const probe = await probeDapodikContract(null, '127.0.0.1');
  output.liveContractProbe = {
    schoolMatch: probe.schoolMatch,
    compatibilitySummary: probe.compatibilitySummary,
    endpoints: probe.endpoints.map((e) => ({
      endpoint: e.endpoint,
      optional: Boolean(e.optional),
      available: e.available,
      httpStatus: e.httpStatus,
      latencyMs: e.latencyMs,
      totalReported: e.totalReported,
      rawRowCount: e.rawRowCount,
      limitHonored: e.limitHonored
    })),
    failedEndpoints: probe.failedEndpoints || []
  };

  if (!probe.schoolMatch.matched || probe.schoolMatch.dapodikNpsn !== EXPECTED_NPSN) {
    blockers.push(`Contract probe schoolMatch failed against expected NPSN ${EXPECTED_NPSN}.`);
    console.log(JSON.stringify(output, null, 2));
    closeDatabase();
    process.exitCode = 2;
    return;
  }

  // 6. Tahap 2: Read-Only Dry-Run Previews (ALL 5 Entities — NEVER APPLIES)
  const entities: DapodikSyncEntity[] = [
    'SCHOOL',
    'ROMBELS',
    'TEACHERS',
    'STUDENTS',
    'SUBJECT_REFERENCES'
  ];
  const previews: Record<string, unknown> = {};
  for (const entityType of entities) {
    const prev = await previewDapodikSync(entityType, null, '127.0.0.1');
    previews[entityType] = {
      endpointUsed: prev.endpointUsed,
      pagesFetched: prev.pagesFetched,
      paginationStoppedReason: prev.paginationStoppedReason,
      canApplyNow: prev.canApplyNow,
      activeCbtSessionsCount: prev.activeCbtSessionsCount,
      counts: prev.counts,
      policyNotices: prev.policyNotices
    };
  }
  output.dryRunPreviews = previews;

  output.status = blockers.length === 0 ? 'READY_FOR_OPERATOR_CONFIRMATION_BEFORE_APPLY' : 'BLOCKED';
  console.log(JSON.stringify(output, null, 2));
  closeDatabase();
  if (blockers.length > 0) process.exitCode = 2;
}

main().catch((err) => {
  console.error('[Phase 7.7 Pre-Flight Error]', err instanceof Error ? err.message : String(err));
  try {
    closeDatabase();
  } catch {
    // ignore
  }
  process.exit(1);
});
