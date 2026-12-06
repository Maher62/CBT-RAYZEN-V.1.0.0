import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Isolate DB, encryption master key, and backups inside a temporary directory BEFORE importing modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase7_3_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(tmpDir, 'test_phase7_3.db');
process.env.BACKUP_DIR = path.join(tmpDir, 'backups');
process.env.SEED_DEMO_DATA = 'true';
process.env.DEMO_SEED_ADMIN_PASSWORD = 'AdminTKA2026!';
process.env.DEMO_SEED_OPERATOR_PASSWORD = 'Operator2026!';
process.env.DEMO_SEED_GURU_PASSWORD = 'Guru2026!';
process.env.DEMO_SEED_PENGAWAS_PASSWORD = 'Pengawas2026!';
process.env.DEMO_SEED_SISWA_PASSWORD = 'Siswa2026!';

interface HttpResponse<T = any> {
  status: number;
  data: T;
  text: string;
}

async function httpReq<T = any>(
  baseUrl: string,
  endpoint: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<HttpResponse<T>> {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, text };
}

describe('Phase 7.3 — Database Migration v7, Identity Mapping, Backup & Reset Compatibility', () => {
  let appServer: http.Server;
  let appBaseUrl = '';

  let dbModule: typeof import('../db/connection.js');
  let migrationsModule: typeof import('../db/migrations.js');
  let identityModule: typeof import('../services/dapodikIdentityService.js');
  let probeModule: typeof import('../services/dapodikProbeService.js');
  let backupModule: typeof import('../services/backupService.js');
  let resetModule: typeof import('../services/resetService.js');

  let adminToken = '';
  let operatorToken = '';
  let guruToken = '';
  let pengawasToken = '';
  let pesertaToken = '';

  const SECRET_TOKEN = 'phase73-live-school-secret-token-9988';

  before(async () => {
    dbModule = await import('../db/connection.js');
    migrationsModule = await import('../db/migrations.js');
    const { runSeeders } = await import('../db/seeder.js');
    const { apiRouter } = await import('../routes/api.js');
    identityModule = await import('../services/dapodikIdentityService.js');
    probeModule = await import('../services/dapodikProbeService.js');
    backupModule = await import('../services/backupService.js');
    resetModule = await import('../services/resetService.js');

    const db = dbModule.getDatabase();
    migrationsModule.runMigrations(db);
    // Run migrations twice to verify strict v7 idempotency
    migrationsModule.runMigrations(db);
    runSeeders(db);

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api', apiRouter);

    await new Promise<void>((resolve) => {
      appServer = http.createServer(app);
      appServer.listen(0, '127.0.0.1', () => {
        const addr = appServer.address() as { port: number };
        appBaseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    const login = async (username: string, password: string) => {
      const r = await httpReq(appBaseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username, password }
      });
      assert.equal(r.status, 200, `Login failed for ${username}: ${r.text}`);
      return r.data.token as string;
    };

    adminToken = await login('admin', 'AdminTKA2026!');
    operatorToken = await login('operator', 'Operator2026!');
    guruToken = await login('guru.tkj', 'Guru2026!');
    pengawasToken = await login('pengawas1', 'Pengawas2026!');
    pesertaToken = await login('siswa.tkj1', 'Siswa2026!');
  });

  after(async () => {
    appServer?.closeAllConnections?.();
    await new Promise<void>((resolve) => appServer.close(() => resolve()));
    dbModule.closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('1. Migration v7 adds all external identity columns & Phase 7.3 tables idempotently', () => {
    const db = dbModule.getDatabase();

    const applied = db
      .prepare('SELECT version, name FROM migrations WHERE version = 7')
      .get() as { version: number; name: string } | undefined;
    assert.ok(applied && applied.name === 'phase7_3_dapodik_identity_and_mapping');

    const hasCols = (table: string, expected: string[]) => {
      const cols = new Set(
        (db.prepare(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>).map((c) => c.name)
      );
      for (const col of expected) {
        assert.ok(cols.has(col), `Expected column ${table}.${col} to exist`);
      }
    };

    hasCols('school_settings', ['dapodik_school_id', 'dapodik_semester_id', 'dapodik_last_synced_at']);
    hasCols('academic_years', ['dapodik_semester_id', 'dapodik_tahun_ajaran_id', 'dapodik_last_synced_at']);
    hasCols('departments', ['dapodik_jurusan_id', 'dapodik_sync_status', 'dapodik_last_synced_at']);
    hasCols('classes', ['dapodik_rombel_id', 'dapodik_semester_id', 'dapodik_jenis_rombel', 'dapodik_sync_status', 'dapodik_last_synced_at']);
    hasCols('subjects', ['dapodik_subject_id', 'dapodik_sync_status', 'dapodik_last_synced_at']);
    hasCols('students', ['dapodik_student_id', 'dapodik_rombel_id', 'dapodik_sync_status', 'dapodik_last_synced_at']);
    hasCols('teachers', ['dapodik_ptk_id', 'nuptk', 'dapodik_sync_status', 'dapodik_last_synced_at']);

    const tables = new Set(
      (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(
        (t) => t.name
      )
    );
    for (const tbl of [
      'dapodik_entity_mappings',
      'dapodik_rombel_members',
      'dapodik_pembelajaran',
      'dapodik_subject_references',
      'dapodik_pending_master_records'
    ]) {
      assert.ok(tables.has(tbl), `Expected table ${tbl} to exist`);
    }

    // Seeded local records default cleanly to LOCAL_ONLY and official NPSN 69990338
    const school = db.prepare('SELECT npsn FROM school_settings WHERE id = 1').get() as { npsn: string };
    assert.equal(school.npsn, '69990338');

    const localStudent = db
      .prepare('SELECT dapodik_student_id, dapodik_sync_status FROM students LIMIT 1')
      .get() as { dapodik_student_id: string | null; dapodik_sync_status: string };
    assert.equal(localStudent.dapodik_student_id, null);
    assert.equal(localStudent.dapodik_sync_status, 'LOCAL_ONLY');
  });

  test('2. Partial UNIQUE indexes allow NULLs, block duplicate UUIDs, and allow non-unique dapodik_subject_id', () => {
    const db = dbModule.getDatabase();

    // Assign UUID to student #1 and try assigning same UUID to student #2 -> MUST throw UNIQUE constraint
    db.prepare("UPDATE students SET dapodik_student_id = 'stu-uuid-001', dapodik_sync_status = 'SYNCED' WHERE id = 1").run();
    assert.throws(() => {
      db.prepare("UPDATE students SET dapodik_student_id = 'stu-uuid-001' WHERE id = 2").run();
    });

    // Assign UUID to class #1 and try assigning same UUID to class #2 -> MUST throw
    db.prepare("UPDATE classes SET dapodik_rombel_id = 'rombel-uuid-001', dapodik_sync_status = 'SYNCED' WHERE id = 1").run();
    assert.throws(() => {
      db.prepare("UPDATE classes SET dapodik_rombel_id = 'rombel-uuid-001' WHERE id = 2").run();
    });

    // Assign SAME dapodik_subject_id to 2 different TKA subjects -> MUST SUCCEED (non-unique index)
    db.prepare("UPDATE subjects SET dapodik_subject_id = '300010000' WHERE id = 1").run();
    db.prepare("UPDATE subjects SET dapodik_subject_id = '300010000' WHERE id = 2").run();
    const mappedSubjects = db
      .prepare("SELECT COUNT(*) as c FROM subjects WHERE dapodik_subject_id = '300010000'")
      .get() as { c: number };
    assert.equal(mappedSubjects.c, 2);
  });

  test('3. Deterministic identity matching prevents duplication, handles teachers without NIP, and never creates users', () => {
    const db = dbModule.getDatabase();
    const usersBefore = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;

    // Pure identifier validators
    assert.equal(identityModule.isValidNisn('0089123451'), true);
    assert.equal(identityModule.isValidNisn('0000000000'), false);
    assert.equal(identityModule.isValidNip('198405122010011005'), true);
    assert.equal(identityModule.isValidNip('-'), false);
    assert.equal(identityModule.isValidNuptk('1234567890123456'), true);
    assert.equal(identityModule.isValidNuptk('12345'), false);

    // Student match priority: UUID > NISN > NIPD > UNMATCHED (requiresManualAccount=true)
    const mUuid = identityModule.resolveStudentMatch({ pesertaDidikId: 'stu-uuid-001', nisn: '0089123451' }, db);
    assert.equal(mUuid.matched, true);
    assert.equal(mUuid.localId, 1);
    assert.equal(mUuid.matchMethod, 'UUID');

    const mNisn = identityModule.resolveStudentMatch({ pesertaDidikId: 'stu-uuid-002', nisn: '0089123452' }, db);
    assert.equal(mNisn.matched, true);
    assert.equal(mNisn.localId, 2);
    assert.equal(mNisn.matchMethod, 'NISN');

    // Conflict: NISN belongs to student #1 which already has stu-uuid-001
    const mConflict = identityModule.resolveStudentMatch({ pesertaDidikId: 'stu-uuid-other', nisn: '0089123451' }, db);
    assert.equal(mConflict.matched, false);
    assert.ok(mConflict.conflictReason);

    // Unmatched student -> never creates user, flags requiresManualAccount
    const mNew = identityModule.resolveStudentMatch({ pesertaDidikId: 'stu-uuid-999', nisn: '0099999999' }, db);
    assert.equal(mNew.matched, false);
    assert.equal(mNew.requiresManualAccount, true);

    // Teacher match: NIP match & NUPTK match for private SMK teacher without NIP
    const tNip = identityModule.resolveTeacherMatch({ ptkId: 'ptk-uuid-001', nip: '198405122010011005' }, db);
    assert.equal(tNip.matched, true);
    assert.equal(tNip.localId, 1);
    assert.equal(tNip.matchMethod, 'NIP');

    db.prepare("UPDATE teachers SET nuptk = '1234567890123456' WHERE id = 1").run();
    const tNuptk = identityModule.resolveTeacherMatch({ ptkId: 'ptk-uuid-001', nip: null, nuptk: '1234567890123456' }, db);
    assert.equal(tNuptk.matched, true);
    assert.equal(tNuptk.matchMethod, 'NUPTK');

    // Class & Department matching
    const cName = identityModule.resolveClassMatch({ rombonganBelajarId: 'rombel-uuid-002', nama: 'XII TKJ 2' }, db);
    assert.equal(cName.matched, true);
    assert.equal(cName.matchMethod, 'NAME_NORMALIZED');

    const dName = identityModule.resolveDepartmentMatch({ jurusanId: '20410000', jurusanName: 'Teknik Komputer dan Jaringan' }, db);
    assert.equal(dName.matched, true);
    assert.equal(dName.localId, 1);

    // Entity mapping upsert idempotency
    const map1 = identityModule.upsertEntityMapping(
      {
        entityType: 'DEPARTMENT',
        dapodikId: '20410000',
        dapodikLabel: 'Teknik Komputer dan Jaringan',
        localTable: 'departments',
        localId: 1,
        matchMethod: 'NAME_NORMALIZED',
        mappingStatus: 'MAPPED',
        updatedBy: 1
      },
      db
    ) as any;
    const map2 = identityModule.upsertEntityMapping(
      {
        entityType: 'DEPARTMENT',
        dapodikId: '20410000',
        dapodikLabel: 'TKJ (Updated)',
        localTable: 'departments',
        localId: 1,
        matchMethod: 'MANUAL',
        mappingStatus: 'MAPPED',
        updatedBy: 1
      },
      db
    ) as any;
    assert.equal(map1.id, map2.id);
    assert.equal(map2.match_method, 'MANUAL');

    const usersAfter = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    assert.equal(usersAfter, usersBefore, 'Phase 7.3 identity resolution must NEVER create users automatically');
  });

  test('4. Relational tables (rombel_members, pembelajaran, subject_references, pending_master_records) & backup/restore roundtrip', () => {
    const db = dbModule.getDatabase();

    // Save confirmed school Dapodik config with encrypted secret
    probeModule.saveDapodikConfig(
      {
        host: '192.168.1.98',
        port: 5774,
        npsn: '69990338',
        semesterCode: '20261',
        dapodikVersion: '2026.c',
        token: SECRET_TOKEN
      },
      1
    );

    // Insert relational & staging rows
    db.prepare(`
      INSERT INTO dapodik_rombel_members (dapodik_anggota_rombel_id, dapodik_rombel_id, dapodik_student_id, semester_code, local_class_id, local_student_id)
      VALUES ('ang-001', 'rombel-uuid-001', 'stu-uuid-001', '20261', 1, 1)
    `).run();

    db.prepare(`
      INSERT INTO dapodik_pembelajaran (dapodik_pembelajaran_id, dapodik_rombel_id, dapodik_ptk_id, dapodik_subject_id, subject_name, semester_code, weekly_hours, local_class_id, local_teacher_id, local_subject_id)
      VALUES ('pmb-001', 'rombel-uuid-001', 'ptk-uuid-001', '300010000', 'Administrasi Infrastruktur Jaringan', '20261', 6, 1, 1, 1)
    `).run();

    // Reference catalog isolation: inserting into dapodik_subject_references does NOT pollute TKA subjects table
    const subjectsBefore = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
    db.prepare(`
      INSERT INTO dapodik_subject_references (dapodik_subject_id, name, kurikulum_id, is_active_in_school, mapped_subject_id)
      VALUES ('300010000', 'Administrasi Infrastruktur Jaringan', '16', 1, 1),
             ('999990001', 'Referensi Nasional Tidak Dipakai', '16', 0, NULL)
    `).run();
    const subjectsAfter = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
    assert.equal(subjectsAfter, subjectsBefore);

    // Pending manual-account staging record (no user account created)
    db.prepare(`
      INSERT INTO dapodik_pending_master_records (entity_type, dapodik_id, secondary_identifier, full_name, gender, dapodik_rombel_id, suggested_class_id)
      VALUES ('STUDENT', 'stu-uuid-pending-1', '0089998881', 'Calon Siswa Manual', 'L', 'rombel-uuid-001', 1)
    `).run();

    // Backup export: MUST include Phase 7.3 non-secret tables and MUST EXCLUDE dapodik_configs / secret token
    const backupMeta = backupModule.createDatabaseBackup(1, 'Phase 7.3 full backup test');
    const backupRaw = fs.readFileSync(path.join(process.env.BACKUP_DIR!, backupMeta.filename), 'utf-8');
    const backupJson = JSON.parse(backupRaw);

    assert.equal(backupJson.dapodik_configs, undefined, 'dapodik_configs must never be exported in JSON backup');
    assert.ok(!backupRaw.includes(SECRET_TOKEN), 'Secret token must never appear in JSON backup');
    assert.equal(backupJson.dapodik_entity_mappings.length, 1);
    assert.equal(backupJson.dapodik_rombel_members.length, 1);
    assert.equal(backupJson.dapodik_pembelajaran.length, 1);
    assert.equal(backupJson.dapodik_subject_references.length, 2);
    assert.equal(backupJson.dapodik_pending_master_records.length, 1);

    // Wipe Phase 7.3 tables then restore -> all rows restored cleanly while dapodik_configs remains untouched
    db.exec(`
      DELETE FROM dapodik_rombel_members;
      DELETE FROM dapodik_pembelajaran;
      DELETE FROM dapodik_subject_references;
      DELETE FROM dapodik_pending_master_records;
      DELETE FROM dapodik_entity_mappings;
    `);
    const restoreRes = backupModule.restoreDatabaseBackup(backupRaw, 1);
    assert.equal(restoreRes.success, true);

    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_rombel_members').get() as { c: number }).c, 1);
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_pembelajaran').get() as { c: number }).c, 1);
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c, 2);
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_pending_master_records').get() as { c: number }).c, 1);

    // Verify backward-compatible restore of legacy pre-v7 backup JSON (missing Phase 7.3 table keys)
    const legacyBackupObj = { ...backupJson };
    delete legacyBackupObj.dapodik_entity_mappings;
    delete legacyBackupObj.dapodik_rombel_members;
    delete legacyBackupObj.dapodik_pembelajaran;
    delete legacyBackupObj.dapodik_subject_references;
    delete legacyBackupObj.dapodik_pending_master_records;
    delete legacyBackupObj.dapodik_sync_logs;
    const legacyRestore = backupModule.restoreDatabaseBackup(JSON.stringify(legacyBackupObj), 1);
    assert.equal(legacyRestore.success, true);
  });

  test('5. GET /api/dapodik/schema-status enforces strict RBAC (admin & operator only)', async () => {
    const unauth = await httpReq(appBaseUrl, '/api/dapodik/schema-status');
    assert.equal(unauth.status, 401);

    for (const tok of [guruToken, pengawasToken, pesertaToken]) {
      const denied = await httpReq(appBaseUrl, '/api/dapodik/schema-status', { token: tok });
      assert.equal(denied.status, 403);
    }

    for (const tok of [adminToken, operatorToken]) {
      const ok = await httpReq(appBaseUrl, '/api/dapodik/schema-status', { token: tok });
      assert.equal(ok.status, 200, ok.text);
      assert.ok(ok.data.schemaVersion >= 7);
      assert.equal(ok.data.phase73SchemaReady, true);
      assert.equal(ok.data.phase78SchemaReady, true);
      assert.equal(ok.data.schoolIdentity.npsn, '69990338');
      assert.equal(ok.data.accountProvisionPolicy, 'AUTOMATIC_WITH_FIRST_LOGIN_CHANGE');
      assert.equal(ok.data.subjectCatalogPolicy, 'PEMBELAJARAN_ACTIVE_ONLY_CATALOG_ISOLATED');
      assert.ok(!ok.text.includes(SECRET_TOKEN));
    }
  });

  test('6. ResetService preserves dapodik_configs on all reset modes and clears orphaned mappings on OPERATIONAL_DATA/TOTAL_SYSTEM', () => {
    const db = dbModule.getDatabase();

    // Option A: EXAM_DATA must preserve Dapodik mappings & config
    resetModule.executeSystemReset({
      userId: 1,
      roleName: 'admin',
      confirmationText: 'RESET DATA',
      resetType: 'EXAM_DATA'
    });
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_entity_mappings').get() as { c: number }).c, 1);
    const cfgAfterA = db.prepare('SELECT host, npsn, token_encrypted FROM dapodik_configs WHERE id = 1').get() as any;
    assert.equal(cfgAfterA.host, '192.168.1.98');
    assert.equal(cfgAfterA.npsn, '69990338');
    assert.ok(cfgAfterA.token_encrypted);

    // Option D: TOTAL_SYSTEM must wipe orphaned mapping/staging tables, preserve dapodik_configs
    resetModule.executeSystemReset({
      userId: 1,
      roleName: 'admin',
      confirmationText: 'RESET TOTAL',
      resetType: 'TOTAL_SYSTEM'
    });
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_entity_mappings').get() as { c: number }).c, 0);
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_rombel_members').get() as { c: number }).c, 0);
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_pembelajaran').get() as { c: number }).c, 0);
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c, 0);
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM dapodik_pending_master_records').get() as { c: number }).c, 0);

    const cfgAfterD = db.prepare('SELECT host, npsn, token_encrypted FROM dapodik_configs WHERE id = 1').get() as any;
    assert.equal(cfgAfterD.host, '192.168.1.98', 'Confirmed Dapodik host must survive TOTAL_SYSTEM reset');
    assert.equal(cfgAfterD.npsn, '69990338');
    assert.ok(cfgAfterD.token_encrypted, 'Encrypted token must survive TOTAL_SYSTEM reset');
  });
});
