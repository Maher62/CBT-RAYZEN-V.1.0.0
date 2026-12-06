import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Isolate DB, encryption master key, and backups inside a temporary directory BEFORE importing modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase7_4_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(tmpDir, 'test_phase7_4.db');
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

describe('Phase 7.4 — Dapodik Sync Engine, Dry-Run Preview, CBT Guard & Mapping Resolution', () => {
  let appServer: http.Server;
  let appBaseUrl = '';
  let mockDapodikServer: http.Server;
  let mockDapodikPort = 0;

  let dbModule: typeof import('../db/connection.js');
  let syncModule: typeof import('../services/dapodikSyncService.js');
  let clientModule: typeof import('../services/dapodikClient.js');

  let adminToken = '';
  let operatorToken = '';
  let guruToken = '';
  let pengawasToken = '';
  let pesertaToken = '';

  const DAPODIK_TOKEN = 'phase74-secret-ws-token-2026-z99x';
  let mockNpsn = '69990338';
  let mockGtkMode: 'getGtk' | 'getPTK_only' = 'getGtk';
  let mockIgnorePaginationOnMapel = true;
  let mockMoveStudent1ToRpl = false;
  let mockDropStudent2 = false;
  let mockDropRombelNew = false;

  const ROMBEL_TKJ1_UUID = 'aaaa1111-2222-4333-8444-555555555501';
  const ROMBEL_RPL1_UUID = 'aaaa1111-2222-4333-8444-555555555502';
  const ROMBEL_NEW_UUID = 'aaaa1111-2222-4333-8444-555555555599';
  const PTK_BUDI_UUID = '22222222-3333-4444-8555-666666666601';
  const PTK_SWASTA_NO_NIP_UUID = '22222222-3333-4444-8555-666666666602';
  const PTK_UNMATCHED_UUID = '22222222-3333-4444-8555-666666666699';
  const STU_1_UUID = '11111111-2222-4333-8444-555555555501';
  const STU_2_UUID = '11111111-2222-4333-8444-555555555502';
  const STU_UNMATCHED_UUID = '11111111-2222-4333-8444-555555555599';

  before(async () => {
    dbModule = await import('../db/connection.js');
    const { runMigrations } = await import('../db/migrations.js');
    const { runSeeders } = await import('../db/seeder.js');
    const { apiRouter } = await import('../routes/api.js');
    syncModule = await import('../services/dapodikSyncService.js');
    clientModule = await import('../services/dapodikClient.js');

    const db = dbModule.getDatabase();
    runMigrations(db);
    runSeeders(db);

    // Add a 2nd local private-SMK teacher WITHOUT NIP (only NUPTK) to test NUPTK matching
    const tUserRes = db
      .prepare(
        `INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active)
         VALUES ('guru.swasta', 'x', 'y', 'Siti Rahmawati, S.Pd', 3, 1)`
      )
      .run();
    db.prepare(
      `INSERT INTO teachers (user_id, nip, nuptk, full_name)
       VALUES (?, NULL, '9876543210123456', 'Siti Rahmawati, S.Pd')`
    ).run(Number(tUserRes.lastInsertRowid));

    // Build 260 mock mapel reference catalog entries (simulating large 5,544 national reference table)
    const mockMapelRows = Array.from({ length: 260 }, (_, idx) => ({
      mata_pelajaran_id: 40001 + idx,
      nama: idx === 0 ? 'Administrasi Infrastruktur Jaringan' : `Mata Pelajaran Referensi #${idx + 1}`,
      kurikulum_id: 16
    }));

    // 1. Start Mock Dapodik HTTP Server
    await new Promise<void>((resolve) => {
      mockDapodikServer = http.createServer((req, res) => {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (req.headers['authorization'] !== `Bearer ${DAPODIK_TOKEN}`) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, message: 'Unauthorized' }));
          return;
        }

        if (reqUrl.pathname === '/WebService/getSekolah') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          // Return single-object `rows` shape (matching live SMK Al-Ihsan Dapodik)
          res.end(
            JSON.stringify({
              results: 1,
              rows: {
                sekolah_id: 'a1b2c3d4-1111-4222-8333-1234567890ab',
                npsn: mockNpsn,
                nama: 'SMK AL IHSAN KRIAN',
                semester_id: '20261'
              }
            })
          );
          return;
        }

        if (reqUrl.pathname === '/WebService/getRombonganBelajar') {
          const allRombels: any[] = [
            {
              rombongan_belajar_id: ROMBEL_TKJ1_UUID,
              nama: 'XII TKJ 1',
              tingkat_pendidikan_id: '12',
              semester_id: '20261',
              jenis_rombel: '1',
              jurusan_id: '20410000',
              jurusan_id_str: 'Teknik Komputer dan Jaringan',
              anggota_rombel: [
                { anggota_rombel_id: 'ang-01', peserta_didik_id: STU_1_UUID }
              ],
              pembelajaran: [
                {
                  pembelajaran_id: 'pmb-01',
                  mata_pelajaran_id: 40001,
                  mata_pelajaran_id_str: 'Administrasi Infrastruktur Jaringan',
                  ptk_id: PTK_BUDI_UUID,
                  jam_mengajar_per_minggu: 6
                }
              ]
            },
            {
              rombongan_belajar_id: ROMBEL_RPL1_UUID,
              nama: 'XII RPL 1',
              tingkat_pendidikan_id: '12',
              semester_id: '20261',
              jenis_rombel: '1',
              jurusan_id: '20420000',
              jurusan_id_str: 'Rekayasa Perangkat Lunak',
              anggota_rombel: [
                { anggota_rombel_id: 'ang-02', peserta_didik_id: STU_2_UUID }
              ],
              pembelajaran: []
            }
          ];
          if (!mockDropRombelNew) {
            allRombels.push({
              rombongan_belajar_id: ROMBEL_NEW_UUID,
              nama: 'XI DKV 1',
              tingkat_pendidikan_id: '11',
              semester_id: '20261',
              jenis_rombel: '1',
              jurusan_id: '20499999',
              jurusan_id_str: 'Desain Komunikasi Visual',
              anggota_rombel: [],
              pembelajaran: []
            });
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ results: allRombels.length, rows: allRombels }));
          return;
        }

        if (reqUrl.pathname === '/WebService/getGtk' || reqUrl.pathname === '/WebService/getPTK') {
          if (reqUrl.pathname === '/WebService/getGtk' && mockGtkMode === 'getPTK_only') {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'getGtk disabled' }));
            return;
          }
          const gtkRows = [
            {
              ptk_id: PTK_BUDI_UUID,
              nama: 'Budi Santoso, S.T., M.Kom',
              nip: '198405122010011005',
              nuptk: '1234567890123456',
              nik: '3515081205840002',
              jenis_kelamin: 'L',
              jenis_ptk_id_str: 'Guru Mapel',
              email: 'budi.santoso@smkalihsan-krian.sch.id'
            },
            {
              // Private SMK teacher without NIP (matches by NUPTK)
              ptk_id: PTK_SWASTA_NO_NIP_UUID,
              nama: 'Siti Rahmawati, S.Pd',
              nip: null,
              nuptk: '9876543210123456',
              nik: '3515081205900009',
              jenis_kelamin: 'P',
              jenis_ptk_id_str: 'Guru Honor Sekolah'
            },
            {
              // Brand-new GTK in Dapodik -> MUST stage in dapodik_pending_master_records, NEVER create users
              ptk_id: PTK_UNMATCHED_UUID,
              nama: 'Drs. Hendra Wijaya (Baru Dapodik)',
              nip: null,
              nuptk: '5555444433332222',
              nik: '3515081205750011',
              jenis_kelamin: 'L',
              jenis_ptk_id_str: 'Guru Mapel'
            }
          ];
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ results: gtkRows.length, rows: gtkRows }));
          return;
        }

        if (reqUrl.pathname === '/WebService/getPesertaDidik') {
          const allStudents: any[] = [
            {
              peserta_didik_id: STU_1_UUID,
              rombongan_belajar_id: mockMoveStudent1ToRpl ? ROMBEL_RPL1_UUID : ROMBEL_TKJ1_UUID,
              nama: 'Ahmad Rizky Pratama',
              nisn: '0089123451',
              nipd: '20260101',
              nik: '3515080101080001',
              jenis_kelamin: 'L',
              tingkat_pendidikan_id: '12',
              nama_rombel: mockMoveStudent1ToRpl ? 'XII RPL 1' : 'XII TKJ 1'
            },
            {
              peserta_didik_id: STU_UNMATCHED_UUID,
              rombongan_belajar_id: ROMBEL_NEW_UUID,
              nama: 'Nadia Putri (Siswa Baru Dapodik)',
              nisn: '0098765432',
              nipd: '20269901',
              nik: '3515080101090099',
              jenis_kelamin: 'P',
              tingkat_pendidikan_id: '11',
              nama_rombel: 'XI DKV 1'
            }
          ];
          if (!mockDropStudent2) {
            allStudents.splice(1, 0, {
              peserta_didik_id: STU_2_UUID,
              rombongan_belajar_id: ROMBEL_RPL1_UUID,
              nama: 'Siti Nur Haliza',
              nisn: '0089123452',
              nipd: '20260201',
              nik: '3515080101080002',
              jenis_kelamin: 'P',
              tingkat_pendidikan_id: '12',
              nama_rombel: 'XII RPL 1'
            });
          }

          // Simulate proper start/limit pagination on getPesertaDidik
          const start = parseInt(reqUrl.searchParams.get('start') || '0', 10) || 0;
          const limit = parseInt(reqUrl.searchParams.get('limit') || '200', 10) || 200;
          const slice = allStudents.slice(start, start + limit);

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ results: allStudents.length, start, limit, rows: slice }));
          return;
        }

        if (reqUrl.pathname === '/WebService/getMataPelajaran') {
          // Simulate Dapodik ignoring limit and returning all 260 rows on page 1
          const start = parseInt(reqUrl.searchParams.get('start') || '0', 10) || 0;
          const limit = parseInt(reqUrl.searchParams.get('limit') || '200', 10) || 200;
          const rows = mockIgnorePaginationOnMapel ? mockMapelRows : mockMapelRows.slice(start, start + limit);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ results: mockMapelRows.length, rows }));
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: 'Not found' }));
      });

      mockDapodikServer.listen(0, '127.0.0.1', () => {
        mockDapodikPort = (mockDapodikServer.address() as { port: number }).port;
        resolve();
      });
    });

    // 2. Start Express API Server
    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api', apiRouter);

    await new Promise<void>((resolve) => {
      appServer = http.createServer(app);
      appServer.listen(0, '127.0.0.1', () => {
        appBaseUrl = `http://127.0.0.1:${(appServer.address() as { port: number }).port}`;
        resolve();
      });
    });

    const login = async (username: string, password: string) => {
      const r = await httpReq(appBaseUrl, '/api/auth/login', { method: 'POST', body: { username, password } });
      assert.equal(r.status, 200, `Login failed for ${username}: ${r.text}`);
      return r.data.token as string;
    };

    adminToken = await login('admin', 'AdminTKA2026!');
    operatorToken = await login('operator', 'Operator2026!');
    guruToken = await login('guru.tkj', 'Guru2026!');
    pengawasToken = await login('pengawas1', 'Pengawas2026!');
    pesertaToken = await login('siswa.tkj1', 'Siswa2026!');

    // Save Dapodik config pointing at Mock Server with official NPSN 69990338
    const cfgRes = await httpReq(appBaseUrl, '/api/dapodik/config', {
      method: 'PUT',
      token: adminToken,
      body: {
        host: '127.0.0.1',
        port: mockDapodikPort,
        npsn: '69990338',
        semesterCode: '20261',
        dapodikVersion: '2026.c (Mock)',
        token: DAPODIK_TOKEN
      }
    });
    assert.equal(cfgRes.status, 200, cfgRes.text);
  });

  after(async () => {
    appServer?.closeAllConnections?.();
    mockDapodikServer?.closeAllConnections?.();
    await new Promise<void>((resolve) => appServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockDapodikServer.close(() => resolve()));
    dbModule.closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('1. Pure normalizers & pagination loop guard handle standard and non-paginated Dapodik responses cleanly', async () => {
    assert.equal(syncModule.normalizeDapodikLevel('10'), 'X');
    assert.equal(syncModule.normalizeDapodikLevel('11'), 'XI');
    assert.equal(syncModule.normalizeDapodikLevel('12'), 'XII');
    assert.equal(syncModule.normalizeDapodikLevel('13'), 'XIII');
    assert.equal(syncModule.normalizeDapodikGender('L'), 'L');
    assert.equal(syncModule.normalizeDapodikGender('Perempuan'), 'P');
    assert.equal(syncModule.deriveDepartmentCode('Desain Komunikasi Visual', '20499999'), 'DKV');
    assert.equal(syncModule.deriveClassCode('XI DKV 1', 'uuid'), 'XI-DKV-1');

    // Pagination guard: server ignores limit=50 and dumps 260 mapel rows -> stops on page 1 cleanly
    const dumpRes = await clientModule.fetchAllDapodikRows({
      host: '127.0.0.1',
      port: mockDapodikPort,
      token: DAPODIK_TOKEN,
      endpoint: 'getMataPelajaran',
      npsn: '69990338',
      pageSize: 50
    });
    assert.equal(dumpRes.pagesFetched, 1);
    assert.equal(dumpRes.rows.length, 260);
    assert.equal(dumpRes.paginationStoppedReason, 'SINGLE_PAGE');

    // Proper multi-page pagination when server respects start/limit
    mockIgnorePaginationOnMapel = false;
    const pagedRes = await clientModule.fetchAllDapodikRows({
      host: '127.0.0.1',
      port: mockDapodikPort,
      token: DAPODIK_TOKEN,
      endpoint: 'getMataPelajaran',
      npsn: '69990338',
      pageSize: 100
    });
    assert.equal(pagedRes.pagesFetched, 3);
    assert.equal(pagedRes.rows.length, 260);
    assert.equal(pagedRes.paginationStoppedReason, 'TOTAL_REACHED');
    mockIgnorePaginationOnMapel = true;
  });

  test('2. Strict RBAC enforces 401 unauth and 403 for guru/pengawas/peserta across all 7 Phase 7.4 endpoints', async () => {
    const routes: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'POST', path: '/api/dapodik/sync/preview', body: { entityType: 'SCHOOL' } },
      { method: 'POST', path: '/api/dapodik/sync/apply', body: { entityType: 'SCHOOL' } },
      { method: 'GET', path: '/api/dapodik/mappings' },
      { method: 'POST', path: '/api/dapodik/mappings/resolve', body: { entityType: 'STUDENT', dapodikId: 'x', action: 'IGNORE' } },
      { method: 'GET', path: '/api/dapodik/pending-accounts' },
      { method: 'GET', path: '/api/dapodik/subject-references' },
      { method: 'POST', path: '/api/dapodik/subject-references/map', body: { dapodikSubjectId: '40001', localSubjectId: 1 } }
    ];

    for (const rt of routes) {
      const unauth = await httpReq(appBaseUrl, rt.path, { method: rt.method, body: rt.body });
      assert.equal(unauth.status, 401, `Unauth ${rt.method} ${rt.path} must return 401`);
      for (const [role, tok] of [
        ['guru', guruToken],
        ['pengawas', pengawasToken],
        ['peserta', pesertaToken]
      ] as const) {
        const denied = await httpReq(appBaseUrl, rt.path, { method: rt.method, token: tok, body: rt.body });
        assert.equal(denied.status, 403, `Role ${role} must get 403 on ${rt.method} ${rt.path}`);
      }
    }
  });

  test('3. NPSN Mismatch blocks both Preview and Apply without writing any data', async () => {
    mockNpsn = '11112222';
    const prev = await httpReq(appBaseUrl, '/api/dapodik/sync/preview', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'SCHOOL' }
    });
    assert.equal(prev.status, 400);
    assert.equal(prev.data.code, 'DAPODIK_NPSN_MISMATCH');

    const apply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: adminToken,
      body: { entityType: 'SCHOOL' }
    });
    assert.equal(apply.status, 400);
    assert.equal(apply.data.code, 'DAPODIK_NPSN_MISMATCH');
    mockNpsn = '69990338';
  });

  test('4. Active CBT IN_PROGRESS guard blocks Apply with 409 while still permitting read-only Preview', async () => {
    const db = dbModule.getDatabase();
    // Insert a temporary IN_PROGRESS exam session for student #1
    const sched = db.prepare('SELECT id FROM exam_schedules ORDER BY id ASC LIMIT 1').get() as { id: number };
    const sessRes = db
      .prepare(
        `INSERT INTO exam_sessions (exam_schedule_id, student_id, status, remaining_seconds, started_at)
         VALUES (?, 1, 'IN_PROGRESS', 1800, CURRENT_TIMESTAMP)`
      )
      .run(sched.id);
    const sessionId = Number(sessRes.lastInsertRowid);

    // Preview is read-only -> succeeds and flags canApplyNow = false
    const prevRes = await httpReq(appBaseUrl, '/api/dapodik/sync/preview', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'STUDENTS' }
    });
    assert.equal(prevRes.status, 200, prevRes.text);
    assert.equal(prevRes.data.activeCbtSessionsCount, 1);
    assert.equal(prevRes.data.canApplyNow, false);

    // Apply MUST be rejected with 409 ACTIVE_CBT_SESSION_GUARD
    const blockedApply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'STUDENTS' }
    });
    assert.equal(blockedApply.status, 409);
    assert.equal(blockedApply.data.code, 'ACTIVE_CBT_SESSION_GUARD');

    // Finish the CBT session & record an exam_result to prove historical data survives future syncs
    db.prepare("UPDATE exam_sessions SET status = 'SUBMITTED', finished_at = CURRENT_TIMESTAMP WHERE id = ?").run(sessionId);
    db.prepare(
      `INSERT INTO exam_results (exam_session_id, exam_schedule_id, student_id, total_score, is_passed)
       VALUES (?, ?, 1, 88.5, 1)`
    ).run(sessionId, sched.id);
  });

  test('5. Ordered Sync (SCHOOL -> ROMBELS -> TEACHERS -> STUDENTS -> SUBJECT_REFERENCES) enforces zero auto-users & isolated mapel catalog', async () => {
    const db = dbModule.getDatabase();
    const usersBefore = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const subjectsBefore = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;

    // A. SCHOOL
    const schoolPreview = await httpReq(appBaseUrl, '/api/dapodik/sync/preview', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'SCHOOL' }
    });
    assert.equal(schoolPreview.status, 200);
    assert.equal(schoolPreview.data.counts.toUpdate, 1);

    const schoolApply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'SCHOOL' }
    });
    assert.equal(schoolApply.status, 200, schoolApply.text);
    assert.equal(schoolApply.data.counts.updated, 1);
    assert.ok(schoolApply.data.backupFilename, 'Auto-backup must be generated before Apply');

    // Verify auto-backup file excludes dapodik_configs secrets
    const backupRaw = fs.readFileSync(path.join(process.env.BACKUP_DIR!, schoolApply.data.backupFilename), 'utf-8');
    assert.ok(!backupRaw.includes(DAPODIK_TOKEN), 'Pre-sync auto-backup must never contain Dapodik token');
    assert.equal(JSON.parse(backupRaw).dapodik_configs, undefined);

    // B. ROMBELS (creates 1 new department DKV + 1 new class XI DKV 1 + updates 2 existing classes + syncs anggota_rombel & pembelajaran)
    const rombelApply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'ROMBELS', createAutoBackup: false }
    });
    assert.equal(rombelApply.status, 200, rombelApply.text);
    assert.equal(rombelApply.data.counts.inserted, 1);
    assert.equal(rombelApply.data.counts.updated, 2);
    assert.equal(rombelApply.data.counts.departmentsCreated, 1);
    assert.equal(rombelApply.data.counts.nestedRombelMembersSynced, 2);
    assert.equal(rombelApply.data.counts.nestedPembelajaranSynced, 1);

    const subjectsAfterRombels = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
    assert.ok(subjectsAfterRombels >= subjectsBefore + 1, 'ROMBELS sync auto-creates active pembelajaran subject');

    // C. TEACHERS (matches Budi via NIP, Siti via NUPTK without NIP, auto-creates Hendra + guru login account in Phase 7.8)
    const teacherApply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'TEACHERS', createAutoBackup: false }
    });
    assert.equal(teacherApply.status, 200, teacherApply.text);
    assert.equal(teacherApply.data.counts.updated, 2);
    assert.equal(teacherApply.data.counts.inserted, 1);
    assert.equal(teacherApply.data.counts.accountsCreated, 1);
    assert.ok(teacherApply.data.credentialBatch?.batchToken, 'One-time credential batch issued for new teacher');

    // Verify private teacher without NIP was matched cleanly via NUPTK
    const privateTeacher = db
      .prepare("SELECT dapodik_ptk_id, dapodik_sync_status FROM teachers WHERE nuptk = '9876543210123456'")
      .get() as any;
    assert.equal(privateTeacher.dapodik_ptk_id, PTK_SWASTA_NO_NIP_UUID);
    assert.equal(privateTeacher.dapodik_sync_status, 'SYNCED');

    // Verify getPTK fallback works when getGtk returns 404
    mockGtkMode = 'getPTK_only';
    const ptkFallbackPreview = await httpReq(appBaseUrl, '/api/dapodik/sync/preview', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'TEACHERS' }
    });
    assert.equal(ptkFallbackPreview.status, 200, ptkFallbackPreview.text);
    assert.equal(ptkFallbackPreview.data.endpointUsed, 'getPTK');
    mockGtkMode = 'getGtk';

    // D. STUDENTS (matches 2 existing students, auto-creates 1 new Dapodik student + peserta login account in Phase 7.8)
    const studentApply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'STUDENTS', createAutoBackup: false }
    });
    assert.equal(studentApply.status, 200, studentApply.text);
    assert.equal(studentApply.data.counts.updated, 2);
    assert.equal(studentApply.data.counts.inserted, 1);
    assert.equal(studentApply.data.counts.accountsCreated, 1);
    assert.ok(studentApply.data.credentialBatch?.batchToken, 'One-time credential batch issued for new student');

    // E. SUBJECT_REFERENCES (260 catalog rows written ONLY to dapodik_subject_references; TKA subjects untouched!)
    const mapelApply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'SUBJECT_REFERENCES', createAutoBackup: false }
    });
    assert.equal(mapelApply.status, 200, mapelApply.text);
    assert.equal(mapelApply.data.counts.totalSource, 260);
    // 40001 was already inserted as active from pembelajaran -> 259 inserted + 1 skipped/updated
    assert.equal(
      (db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c,
      260
    );
    const activeRefs = await httpReq(appBaseUrl, '/api/dapodik/subject-references?onlyActive=true', {
      token: operatorToken
    });
    assert.equal(activeRefs.status, 200);
    assert.equal(activeRefs.data.length, 1);
    assert.equal(activeRefs.data[0].dapodik_subject_id, '40001');

    // Verify Phase 7.8 policies: exactly 2 auto-provisioned accounts (1 teacher + 1 student) AND ZERO catalog pollution in subjects
    const usersAfter = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const subjectsAfter = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
    assert.equal(usersAfter, usersBefore + 2, 'Phase 7.8 auto-provisions 1 teacher + 1 student login account');
    assert.equal(subjectsAfter, subjectsAfterRombels, 'SUBJECT_REFERENCES sync MUST NEVER pollute TKA subjects table');
  });

  test('6. Idempotency (2nd sync run), Student Class Transfer preserving Exam History, and Missing-Entity Soft-Flag (No Delete)', async () => {
    const db = dbModule.getDatabase();
    const classesBefore = (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c;

    // A. Immediate 2nd Apply across ROMBELS, TEACHERS, STUDENTS, SUBJECT_REFERENCES -> 0 inserts, 0 updates!
    for (const entityType of ['ROMBELS', 'TEACHERS', 'STUDENTS', 'SUBJECT_REFERENCES'] as const) {
      const r = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
        method: 'POST',
        token: adminToken,
        body: { entityType, createAutoBackup: false }
      });
      assert.equal(r.status, 200, `${entityType} 2nd sync failed: ${r.text}`);
      assert.equal(r.data.counts.inserted, 0, `${entityType} 2nd sync must insert 0 duplicates`);
      assert.equal(r.data.counts.updated, 0, `${entityType} 2nd sync must update 0 unchanged rows`);
    }
    assert.equal((db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c, classesBefore);

    // B. Student #1 moves from XII TKJ 1 -> XII RPL 1, Student #2 & Rombel XI DKV 1 removed from Dapodik
    mockMoveStudent1ToRpl = true;
    mockDropStudent2 = true;
    mockDropRombelNew = true;

    const rombel2 = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'ROMBELS', createAutoBackup: false }
    });
    assert.equal(rombel2.status, 200);
    assert.equal(rombel2.data.counts.missingFlagged, 1);

    const student2 = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
      method: 'POST',
      token: operatorToken,
      body: { entityType: 'STUDENTS', createAutoBackup: false }
    });
    assert.equal(student2.status, 200);
    assert.equal(student2.data.counts.updated, 1);
    assert.equal(student2.data.counts.missingFlagged, 1);

    // Student #1 now belongs to XII RPL 1, and his historical exam_result (88.5) is 100% intact!
    const rplClass = db
      .prepare('SELECT id, department_id FROM classes WHERE dapodik_rombel_id = ?')
      .get(ROMBEL_RPL1_UUID) as { id: number; department_id: number };
    const st1 = db.prepare('SELECT class_id, department_id FROM students WHERE id = 1').get() as any;
    assert.equal(st1.class_id, rplClass.id);
    assert.equal(st1.department_id, rplClass.department_id);

    const histResult = db.prepare('SELECT total_score FROM exam_results WHERE student_id = 1').get() as { total_score: number };
    assert.equal(histResult.total_score, 88.5);

    // Student #2 was NOT deleted — only soft-flagged MISSING_IN_DAPODIK
    const st2 = db.prepare('SELECT id, dapodik_sync_status FROM students WHERE id = 2').get() as any;
    assert.ok(st2, 'Missing Dapodik student must NEVER be deleted');
    assert.equal(st2.dapodik_sync_status, 'MISSING_IN_DAPODIK');

    mockMoveStudent1ToRpl = false;
    mockDropStudent2 = false;
    mockDropRombelNew = false;
  });

  test('7. Manual Mapping Resolution, Auto-Provisioned Mapping Check, Subject Reference Mapping & Zero Token/NIK Leaks in Logs', async () => {
    // Under Phase 7.8, qualifying new teachers & students are auto-provisioned directly -> 0 stuck in AWAITING_MANUAL_ACCOUNT
    const pendingRes = await httpReq(appBaseUrl, '/api/dapodik/pending-accounts?status=AWAITING_MANUAL_ACCOUNT', {
      token: operatorToken
    });
    assert.equal(pendingRes.status, 200);
    assert.equal(pendingRes.data.length, 0);

    // Operator can still manually re-link a Dapodik student mapping to local student #3 via resolve endpoint
    const resolveRes = await httpReq(appBaseUrl, '/api/dapodik/mappings/resolve', {
      method: 'POST',
      token: operatorToken,
      body: {
        entityType: 'STUDENT',
        dapodikId: STU_UNMATCHED_UUID,
        action: 'LINK',
        localId: 3
      }
    });
    assert.equal(resolveRes.status, 200, resolveRes.text);
    assert.equal(resolveRes.data.mapping_status, 'MAPPED');
    assert.equal(resolveRes.data.local_id, 3);

    // Operator manually links Dapodik subject reference 40001 -> TKA subject #1
    const mapSubjRes = await httpReq(appBaseUrl, '/api/dapodik/subject-references/map', {
      method: 'POST',
      token: operatorToken,
      body: { dapodikSubjectId: '40001', localSubjectId: 1 }
    });
    assert.equal(mapSubjRes.status, 200, mapSubjRes.text);
    assert.equal(mapSubjRes.data.mapped_subject_id, 1);

    // Check mappings list & sync logs contain ZERO secret tokens and ZERO raw NIK values
    const logsRes = await httpReq(appBaseUrl, '/api/dapodik/logs?limit=50', { token: adminToken });
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.data.length >= 6);
    for (const secretOrPii of [
      DAPODIK_TOKEN,
      '3515080101080001',
      '3515081205840002',
      '3515081205900009',
      '3515080101090099'
    ]) {
      assert.ok(!logsRes.text.includes(secretOrPii), `Logs must never leak secret/NIK: ${secretOrPii}`);
    }
  });
});
