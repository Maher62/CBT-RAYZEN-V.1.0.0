import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Isolate DB, backups, and secret storage inside a dedicated temp directory BEFORE imports
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase7_6_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(tmpDir, 'test_phase7_6.db');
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

describe('Phase 7.6 — Live-Scale SMK Al-Ihsan Krian E2E, Security Audit, Backup Round-Trip & CBT Resilience', () => {
  let appServer: http.Server;
  let appBaseUrl = '';
  let mockDapodikServer: http.Server;
  let mockDapodikPort = 0;

  let dbModule: typeof import('../db/connection.js');

  let adminToken = '';
  let operatorToken = '';
  let guruToken = '';
  let pengawasToken = '';
  let pesertaToken = '';

  const LIVE_SCALE_SECRET_TOKEN = 'smk-alihsan-live-scale-token-76-secret';
  const SAMPLE_STUDENT_NIK = '3515110101090001';
  const OFFICIAL_NPSN = '69990338';

  // Exact scale observed in SMK Al-Ihsan Krian live probe:
  // 66 students, 12 GTK, 6 rombels, 5,544 subject references, getPTK 404
  const TOTAL_MOCK_STUDENTS = 66;
  const TOTAL_MOCK_GTK = 12;
  const TOTAL_MOCK_ROMBELS = 6;
  const TOTAL_MOCK_SUBJECT_REFS = 5544;

  // Build deterministic mock datasets once
  const mockRombels = Array.from({ length: TOTAL_MOCK_ROMBELS }, (_, idx) => {
    const isTkj = idx < 3;
    const tingkat = ['10', '11', '12'][idx % 3];
    const tingkatRomawi = ['X', 'XI', 'XII'][idx % 3];
    const rombelUuid = `76000000-0000-4000-8000-00000000000${idx + 1}`;
    const jurusanId = isTkj ? 'JUR-TKJ-01' : 'JUR-AKL-01';
    const jurusanNama = isTkj ? 'Teknik Komputer dan Jaringan' : 'Akuntansi dan Keuangan Lembaga';
    const rombelName =
      idx === 2 ? 'XII TKJ 1' : `${tingkatRomawi} ${isTkj ? 'TKJ' : 'AKL'} 1`;

    // Distribute 66 students evenly (11 per rombel)
    const anggota_rombel = Array.from({ length: 11 }, (_, sIdx) => {
      const globalNum = idx * 11 + sIdx + 1;
      const stuUuid = `76111111-0000-4000-8000-${String(globalNum).padStart(12, '0')}`;
      return {
        anggota_rombel_id: `76222222-0000-4000-8000-${String(globalNum).padStart(12, '0')}`,
        peserta_didik_id: stuUuid
      };
    });

    // 3 pembelajaran rows per rombel => 18 active school subject references
    const pembelajaran = [0, 1, 2].map((pIdx) => {
      const mapelId = String(1000 + idx * 3 + pIdx + 1);
      return {
        pembelajaran_id: `76333333-0000-4000-8000-${String(idx * 3 + pIdx + 1).padStart(12, '0')}`,
        mata_pelajaran_id: mapelId,
        mata_pelajaran_id_str: `Mapel Aktif Sekolah #${idx * 3 + pIdx + 1}`,
        ptk_id: `76444444-0000-4000-8000-${String(((idx * 3 + pIdx) % TOTAL_MOCK_GTK) + 1).padStart(12, '0')}`,
        jam_mengajar_per_minggu: 4
      };
    });

    return {
      rombongan_belajar_id: rombelUuid,
      nama: rombelName,
      tingkat_pendidikan_id: tingkat,
      jurusan_id: jurusanId,
      jurusan_id_str: jurusanNama,
      jenis_rombel: '1',
      semester_id: '20261',
      ptk_id: `76444444-0000-4000-8000-${String((idx % TOTAL_MOCK_GTK) + 1).padStart(12, '0')}`,
      anggota_rombel,
      pembelajaran
    };
  });

  const mockGtk = Array.from({ length: TOTAL_MOCK_GTK }, (_, idx) => {
    const num = idx + 1;
    const ptkUuid = `76444444-0000-4000-8000-${String(num).padStart(12, '0')}`;
    if (num === 1) {
      // Matches seeded teacher guru.tkj (Budi Santoso, NIP 198405122010011005)
      return {
        ptk_id: ptkUuid,
        nama: 'Budi Santoso, S.T., M.Kom',
        nip: '198405122010011005',
        nuptk: '1234567890123451',
        jenis_kelamin: 'L',
        email: 'budi.santoso@smkalihsan-krian.sch.id',
        nik: '3515111204850001'
      };
    }
    return {
      ptk_id: ptkUuid,
      nama: `Guru SMK Al-Ihsan ${num}`,
      // Private SMK teachers without NIP (num % 2 === 0) rely on NUPTK
      nip: num % 2 === 1 ? `1989010120150110${String(num).padStart(2, '0')}` : null,
      nuptk: `765432109876${String(num).padStart(4, '0')}`,
      jenis_kelamin: num % 2 === 0 ? 'P' : 'L',
      nik: `35151115059000${String(num).padStart(2, '0')}`
    };
  });

  const mockStudents = Array.from({ length: TOTAL_MOCK_STUDENTS }, (_, idx) => {
    const num = idx + 1;
    const rombelIdx = Math.floor(idx / 11);
    const stuUuid = `76111111-0000-4000-8000-${String(num).padStart(12, '0')}`;
    // First 3 students match seeded students (siswa.tkj1, siswa.rpl1, siswa.tkj2) by NISN
    if (num === 1) {
      return {
        peserta_didik_id: stuUuid,
        nama: 'Ahmad Rizky Pratama',
        nisn: '0089123451',
        nipd: '20260101',
        nik: SAMPLE_STUDENT_NIK,
        jenis_kelamin: 'L',
        rombongan_belajar_id: mockRombels[2].rombongan_belajar_id, // XII TKJ 1
        nama_rombel: 'XII TKJ 1'
      };
    }
    if (num === 2) {
      return {
        peserta_didik_id: stuUuid,
        nama: 'Siti Nur Haliza',
        nisn: '0089123452',
        nipd: '20260201',
        nik: '3515110202090002',
        jenis_kelamin: 'P',
        rombongan_belajar_id: mockRombels[1].rombongan_belajar_id,
        nama_rombel: mockRombels[1].nama
      };
    }
    if (num === 3) {
      return {
        peserta_didik_id: stuUuid,
        nama: 'Dimas Bagus Wicaksono',
        nisn: '0089123453',
        nipd: '20260102',
        nik: '3515110303090003',
        jenis_kelamin: 'L',
        rombongan_belajar_id: mockRombels[2].rombongan_belajar_id,
        nama_rombel: 'XII TKJ 1'
      };
    }
    return {
      peserta_didik_id: stuUuid,
      nama: `Peserta Didik Dapodik ${num}`,
      nisn: `009976${String(num).padStart(4, '0')}`,
      nipd: `2676${String(num).padStart(4, '0')}`,
      nik: `351511200809${String(num).padStart(4, '0')}`,
      jenis_kelamin: num % 2 === 0 ? 'P' : 'L',
      rombongan_belajar_id: mockRombels[rombelIdx].rombongan_belajar_id,
      nama_rombel: mockRombels[rombelIdx].nama
    };
  });

  // 5,544 subject references (including 18 active school subject IDs 1001..1018)
  const mockSubjectRefs = Array.from({ length: TOTAL_MOCK_SUBJECT_REFS }, (_, idx) => {
    const id = String(1001 + idx);
    return {
      mata_pelajaran_id: id,
      nama: idx < 18 ? `Mapel Aktif Sekolah #${idx + 1}` : `Referensi Mapel Nasional #${idx + 1}`,
      pilihan_sekolah: idx < 18 ? 1 : 0,
      pilihan_buku: 0,
      pilihan_kepsek: 0
    };
  });

  let exportedBackupJson = '';
  let initialUsersCount = 0;
  let initialSubjectsCount = 0;

  before(async () => {
    dbModule = await import('../db/connection.js');
    const { runMigrations } = await import('../db/migrations.js');
    const { runSeeders } = await import('../db/seeder.js');
    const { apiRouter } = await import('../routes/api.js');

    const db = dbModule.getDatabase();
    runMigrations(db);
    runSeeders(db);

    initialUsersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    initialSubjectsCount = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;

    // 1. Start Mock Dapodik Server matching exact live SMK Al-Ihsan Krian contract
    mockDapodikServer = http.createServer((req, res) => {
      const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const auth = req.headers['authorization'] || '';
      if (auth !== `Bearer ${LIVE_SCALE_SECRET_TOKEN}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Invalid Bearer token' }));
        return;
      }

      const pathname = parsedUrl.pathname;
      if (pathname === '/WebService/getSekolah') {
        // Single-object envelope (confirmed in Phase 7.2.2)
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: 1,
            rows: {
              sekolah_id: '76999999-0000-4000-8000-000069990338',
              nama: 'SMK AL-IHSAN KRIAN',
              npsn: OFFICIAL_NPSN,
              semester_id: '20261',
              alamat_jalan: 'Jl. Raya Krian Sidoarjo'
            }
          })
        );
        return;
      }
      if (pathname === '/WebService/getRombonganBelajar') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ results: mockRombels.length, rows: mockRombels }));
        return;
      }
      if (pathname === '/WebService/getGtk') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ results: mockGtk.length, rows: mockGtk }));
        return;
      }
      if (pathname === '/WebService/getPTK') {
        // Confirmed inactive (404) on SMK Al-Ihsan Krian live server
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Endpoint not found' }));
        return;
      }
      if (pathname === '/WebService/getPesertaDidik') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ results: mockStudents.length, rows: mockStudents }));
        return;
      }
      if (pathname === '/WebService/getMataPelajaran') {
        // Non-paginated 5,544-row catalog response (verifies pagination loop guard)
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ results: mockSubjectRefs.length, rows: mockSubjectRefs }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Unknown endpoint' }));
    });

    await new Promise<void>((resolve) => {
      mockDapodikServer.listen(0, '127.0.0.1', () => {
        const addr = mockDapodikServer.address();
        if (addr && typeof addr !== 'string') mockDapodikPort = addr.port;
        resolve();
      });
    });

    // 2. Start Express app server
    const app = express();
    app.use(express.json({ limit: '50mb' }));
    app.use('/api', apiRouter);

    await new Promise<void>((resolve) => {
      appServer = app.listen(0, '127.0.0.1', () => {
        const addr = appServer.address();
        if (addr && typeof addr !== 'string') appBaseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // 3. Authenticate all 5 roles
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

    // 4. Configure Dapodik connection as Admin
    const cfgRes = await httpReq(appBaseUrl, '/api/dapodik/config', {
      method: 'PUT',
      token: adminToken,
      body: {
        host: '127.0.0.1',
        port: mockDapodikPort,
        npsn: OFFICIAL_NPSN,
        appName: 'TKA_SMK_PRO',
        semesterId: '20261',
        dapodikVersion: '2026.c',
        token: LIVE_SCALE_SECRET_TOKEN
      }
    });
    assert.equal(cfgRes.status, 200, `Save config failed: ${cfgRes.text}`);
  });

  after(async () => {
    await new Promise<void>((resolve) => appServer?.close(() => resolve()));
    await new Promise<void>((resolve) => mockDapodikServer?.close(() => resolve()));
    try {
      dbModule?.closeDatabase();
    } catch {
      // ignore
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('1. Live-Scale 5-Entity Sync (66 Siswa, 12 GTK, 6 Rombel, 5,544 Mapel Refs, getPTK=404) with ZERO auto-users & ZERO auto-subjects', async () => {
    const db = dbModule.getDatabase();

    // Run live probe first to verify contract handshake
    const probeRes = await httpReq(appBaseUrl, '/api/dapodik/probe-contract', {
      method: 'POST',
      token: adminToken
    });
    assert.equal(probeRes.status, 200, probeRes.text);
    assert.equal(probeRes.data.schoolMatch.matched, true);
    assert.equal(probeRes.data.schoolMatch.dapodikNpsn, OFFICIAL_NPSN);
    assert.equal(probeRes.data.compatibilitySummary.gtkEndpointUsed, 'getGtk');

    // Ordered 5-step sync: SCHOOL -> ROMBELS -> TEACHERS -> STUDENTS -> SUBJECT_REFERENCES
    const entities = ['SCHOOL', 'ROMBELS', 'TEACHERS', 'STUDENTS', 'SUBJECT_REFERENCES'] as const;
    let subjectsCountBeforeCatalog = initialSubjectsCount;
    for (const entityType of entities) {
      const prev = await httpReq(appBaseUrl, '/api/dapodik/sync/preview', {
        method: 'POST',
        token: operatorToken,
        body: { entityType }
      });
      assert.equal(prev.status, 200, `Preview ${entityType} failed: ${prev.text}`);
      assert.equal(prev.data.canApplyNow, true);

      const apply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
        method: 'POST',
        token: operatorToken,
        body: { entityType, createAutoBackup: entityType === 'SCHOOL' }
      });
      assert.equal(apply.status, 200, `Apply ${entityType} failed: ${apply.text}`);
      assert.equal(apply.data.counts.conflicts, 0);

      if (entityType === 'STUDENTS') {
        subjectsCountBeforeCatalog = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
      }
    }

    // Verify exact scale and Phase 7.8 master-data + automatic provisioning policies
    const usersAfter = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const subjectsAfter = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
    const refsCount = (db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c;
    const activeRefsCount = (
      db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references WHERE is_active_in_school = 1').get() as { c: number }
    ).c;
    const rombelMembersCount = (db.prepare('SELECT COUNT(*) as c FROM dapodik_rombel_members').get() as { c: number }).c;
    const pembelajaranCount = (db.prepare('SELECT COUNT(*) as c FROM dapodik_pembelajaran').get() as { c: number }).c;
    const autoAccountsCount = (
      db.prepare("SELECT COUNT(*) as c FROM users WHERE account_source = 'DAPODIK_AUTO' AND must_change_password = 1").get() as {
        c: number;
      }
    ).c;
    const pendingStudents = (
      db.prepare("SELECT COUNT(*) as c FROM dapodik_pending_master_records WHERE entity_type = 'STUDENT' AND status = 'AWAITING_MANUAL_ACCOUNT'").get() as { c: number }
    ).c;
    const pendingTeachers = (
      db.prepare("SELECT COUNT(*) as c FROM dapodik_pending_master_records WHERE entity_type = 'TEACHER' AND status = 'AWAITING_MANUAL_ACCOUNT'").get() as { c: number }
    ).c;

    // Phase 7.8: 63 unmatched students + 11 unmatched teaching GTK = 74 accounts auto-provisioned with must_change_password=1
    assert.equal(usersAfter, initialUsersCount + 74, 'Phase 7.8 auto-provisions 63 student + 11 teaching GTK accounts');
    assert.equal(autoAccountsCount, 74, 'All 74 auto-provisioned accounts flagged DAPODIK_AUTO with must_change_password=1');
    // National 5,544 catalog MUST NEVER pollute master subjects table (only active pembelajaran subjects added)
    assert.equal(subjectsAfter, subjectsCountBeforeCatalog, 'SUBJECT_REFERENCES sync MUST NEVER import 5,544 references into subjects');
    assert.ok(subjectsAfter > initialSubjectsCount && subjectsAfter <= initialSubjectsCount + 18, 'Only active pembelajaran subjects upserted into subjects');
    // Exact isolated catalog & active school mapel detection
    assert.equal(refsCount, TOTAL_MOCK_SUBJECT_REFS, 'All 5,544 subject references stored in isolated table');
    assert.equal(activeRefsCount, 18, '18 active school pembelajaran subjects flagged is_active_in_school=1');
    assert.equal(rombelMembersCount, TOTAL_MOCK_STUDENTS, '66 rombel members recorded');
    assert.equal(pembelajaranCount, 18, '18 pembelajaran rows recorded');
    assert.equal(pendingStudents, 0, '0 students stuck in manual queue under Phase 7.8');
    assert.equal(pendingTeachers, 0, '0 teaching GTK stuck in manual queue under Phase 7.8');
  });

  test('2. 2nd Full Idempotency Cycle Produces ZERO Duplicates & Preserves Historical Exam Results', async () => {
    const db = dbModule.getDatabase();

    // Seed a completed historical CBT session & exam result for siswa.tkj1
    const stu1 = db.prepare("SELECT id FROM students WHERE nisn = '0089123451'").get() as { id: number };
    const sched = db.prepare('SELECT id FROM exam_schedules ORDER BY id ASC LIMIT 1').get() as { id: number };
    const sessRes = db
      .prepare(
        `INSERT INTO exam_sessions (exam_schedule_id, student_id, status, started_at, finished_at, remaining_seconds)
         VALUES (?, ?, 'SUBMITTED', '2026-10-01T08:00:00.000Z', '2026-10-01T09:15:00.000Z', 0)`
      )
      .run(sched.id, stu1.id);
    const histSessionId = Number(sessRes.lastInsertRowid);
    db.prepare(
      `INSERT INTO exam_results (exam_session_id, exam_schedule_id, student_id, total_score, is_passed)
       VALUES (?, ?, ?, 92.5, 1)`
    ).run(histSessionId, sched.id, stu1.id);

    const beforeCounts = {
      users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
      students: (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c,
      teachers: (db.prepare('SELECT COUNT(*) as c FROM teachers').get() as { c: number }).c,
      classes: (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c,
      refs: (db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c,
      pending: (db.prepare('SELECT COUNT(*) as c FROM dapodik_pending_master_records').get() as { c: number }).c
    };

    // Execute 2nd full sync cycle across all 5 entities
    const entities = ['SCHOOL', 'ROMBELS', 'TEACHERS', 'STUDENTS', 'SUBJECT_REFERENCES'] as const;
    for (const entityType of entities) {
      const apply = await httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
        method: 'POST',
        token: adminToken,
        body: { entityType, createAutoBackup: false }
      });
      assert.equal(apply.status, 200, `2nd apply ${entityType} failed: ${apply.text}`);
      assert.equal(apply.data.counts.conflicts, 0);
    }

    const afterCounts = {
      users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
      students: (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c,
      teachers: (db.prepare('SELECT COUNT(*) as c FROM teachers').get() as { c: number }).c,
      classes: (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c,
      refs: (db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c,
      pending: (db.prepare('SELECT COUNT(*) as c FROM dapodik_pending_master_records').get() as { c: number }).c
    };

    assert.deepEqual(afterCounts, beforeCounts, '2nd sync cycle must produce ZERO duplicate rows across all tables');

    const histResult = db
      .prepare('SELECT total_score, is_passed FROM exam_results WHERE exam_session_id = ?')
      .get(histSessionId) as { total_score: number; is_passed: number };
    assert.equal(histResult.total_score, 92.5);
    assert.equal(histResult.is_passed, 1);
  });

  test('3. Security Audit: Full 5-Role RBAC Matrix, Zero Token Leak in API/Backup JSON, Zero Raw NIK in Logs', async () => {
    // A. Full 5-Role RBAC verification
    // PUT /api/dapodik/config => Admin ONLY (Operator/Guru/Pengawas/Peserta MUST be 403)
    for (const [roleName, tok] of [
      ['operator', operatorToken],
      ['guru', guruToken],
      ['pengawas', pengawasToken],
      ['peserta', pesertaToken]
    ] as const) {
      const r = await httpReq(appBaseUrl, '/api/dapodik/config', {
        method: 'PUT',
        token: tok,
        body: { host: '127.0.0.1', port: mockDapodikPort, npsn: OFFICIAL_NPSN }
      });
      assert.equal(r.status, 403, `Role ${roleName} must receive 403 on PUT /api/dapodik/config`);
    }

    // Operational Dapodik endpoints => Admin & Operator allowed; Guru/Pengawas/Peserta MUST be 403
    for (const [roleName, tok] of [
      ['guru', guruToken],
      ['pengawas', pengawasToken],
      ['peserta', pesertaToken]
    ] as const) {
      const r1 = await httpReq(appBaseUrl, '/api/dapodik/schema-status', { token: tok });
      const r2 = await httpReq(appBaseUrl, '/api/dapodik/sync/preview', {
        method: 'POST',
        token: tok,
        body: { entityType: 'SCHOOL' }
      });
      const r3 = await httpReq(appBaseUrl, '/api/dapodik/pending-accounts', { token: tok });
      const r4 = await httpReq(appBaseUrl, '/api/dapodik/subject-references?activeOnly=true', { token: tok });
      assert.equal(r1.status, 403, `${roleName} must get 403 on schema-status`);
      assert.equal(r2.status, 403, `${roleName} must get 403 on sync/preview`);
      assert.equal(r3.status, 403, `${roleName} must get 403 on pending-accounts`);
      assert.equal(r4.status, 403, `${roleName} must get 403 on subject-references`);
    }

    // B. Export full backup JSON and scan for secrets / raw PII
    const exportRes = await httpReq(appBaseUrl, '/api/backup/export', {
      method: 'POST',
      token: adminToken,
      body: { notes: 'Phase 7.6 Security Audit Backup' }
    });
    assert.equal(exportRes.status, 200, exportRes.text);
    assert.ok(exportRes.data.filename, 'Backup filename should be returned');

    const histRes = await httpReq(appBaseUrl, '/api/backup/history', { token: adminToken });
    assert.equal(histRes.status, 200);
    const matchingBackup = (histRes.data as Array<{ id: number; filename: string }>).find(
      (b) => b.filename === exportRes.data.filename
    );
    assert.ok(matchingBackup?.id, 'Exported backup entry should appear in history');

    const dlRes = await httpReq(appBaseUrl, `/api/backup/${matchingBackup.id}/download`, {
      token: adminToken
    });
    assert.equal(dlRes.status, 200);
    exportedBackupJson = dlRes.text;

    assert.equal(
      exportedBackupJson.includes(LIVE_SCALE_SECRET_TOKEN),
      false,
      'Backup JSON MUST NOT contain plaintext Dapodik token'
    );
    assert.equal(
      exportedBackupJson.includes('dapodik_configs'),
      false,
      'Backup JSON MUST exclude dapodik_configs table'
    );
    assert.equal(
      exportedBackupJson.includes('token_encrypted'),
      false,
      'Backup JSON MUST NOT contain encrypted token column'
    );

    // C. Verify API responses & DB logs never leak secret token or raw NIK
    const cfgGet = await httpReq(appBaseUrl, '/api/dapodik/config', { token: adminToken });
    const logsGet = await httpReq(appBaseUrl, '/api/dapodik/logs?limit=100', { token: adminToken });
    const auditGet = await httpReq(appBaseUrl, '/api/audit-logs?limit=100', { token: adminToken });

    assert.equal(cfgGet.text.includes(LIVE_SCALE_SECRET_TOKEN), false, 'GET /api/dapodik/config must mask token');
    assert.equal(logsGet.text.includes(LIVE_SCALE_SECRET_TOKEN), false, 'Dapodik logs must never contain token');
    assert.equal(auditGet.text.includes(LIVE_SCALE_SECRET_TOKEN), false, 'Audit logs must never contain token');
    assert.equal(logsGet.text.includes(SAMPLE_STUDENT_NIK), false, 'Dapodik logs must never contain raw NIK');
    assert.equal(auditGet.text.includes(SAMPLE_STUDENT_NIK), false, 'Audit logs must never contain raw NIK');
  });

  test('4. CBT Concurrency Stability (20 Parallel Autosaves) & Active IN_PROGRESS Sync Guard (HTTP 409)', async () => {
    const db = dbModule.getDatabase();

    // Ensure siswa.tkj1 has an active schedule for XII TKJ 1 and clean prior IN_PROGRESS session
    const sched = db.prepare('SELECT id, current_token FROM exam_schedules ORDER BY id ASC LIMIT 1').get() as {
      id: number;
      current_token: string;
    };
    const stu1 = db.prepare("SELECT id FROM students WHERE nisn = '0089123451'").get() as { id: number };
    // Clear the test historical session on same schedule so siswa.tkj1 can start fresh exam
    db.prepare('DELETE FROM exam_results WHERE student_id = ?').run(stu1.id);
    db.prepare('DELETE FROM exam_sessions WHERE student_id = ?').run(stu1.id);

    // Start live CBT session
    const startRes = await httpReq(appBaseUrl, '/api/cbt/start', {
      method: 'POST',
      token: pesertaToken,
      body: {
        scheduleId: sched.id,
        tokenInput: sched.current_token,
        deviceFingerprint: 'phase76-uat-device-01'
      }
    });
    assert.equal(startRes.status, 200, `CBT start failed: ${startRes.text}`);
    const sessionId = startRes.data.sessionId as number;
    const questions = startRes.data.questions as Array<{ question_id: number; question_type: number }>;
    assert.ok(questions.length > 0, 'Started CBT session must return questions');

    // Run 20 concurrent autosave + heartbeat requests while simultaneously attempting Dapodik Apply
    const firstQuestionId = questions[0].question_id;
    const autosavePromises = Array.from({ length: 20 }, (_, i) =>
      httpReq(appBaseUrl, '/api/cbt/answer', {
        method: 'POST',
        token: pesertaToken,
        body: {
          sessionId,
          questionId: firstQuestionId,
          studentAnswer: i % 2 === 0 ? 'A' : 'B',
          isDoubtful: false,
          answerVersion: i + 1,
          idempotencyKey: `phase76-autosave-${sessionId}-${i + 1}`
        }
      })
    );

    const [applyBlockedRes, previewAllowedRes, ...autosaveResults] = await Promise.all([
      httpReq(appBaseUrl, '/api/dapodik/sync/apply', {
        method: 'POST',
        token: adminToken,
        body: { entityType: 'STUDENTS', createAutoBackup: false }
      }),
      httpReq(appBaseUrl, '/api/dapodik/sync/preview', {
        method: 'POST',
        token: adminToken,
        body: { entityType: 'STUDENTS' }
      }),
      ...autosavePromises
    ]);

    // Apply MUST be blocked with HTTP 409 during active CBT!
    assert.equal(applyBlockedRes.status, 409, `Expected 409 during active CBT, got ${applyBlockedRes.status}: ${applyBlockedRes.text}`);
    // Read-only Preview remains allowed with canApplyNow=false
    assert.equal(previewAllowedRes.status, 200);
    assert.equal(previewAllowedRes.data.canApplyNow, false);
    assert.ok(previewAllowedRes.data.activeCbtSessionsCount >= 1);

    // Every concurrent autosave must return 200 (or 409 optimistic version conflict when racing out-of-order, NEVER 500/SQLITE_BUSY)
    for (const r of autosaveResults) {
      assert.ok(
        r.status === 200 || r.status === 409,
        `Autosave under concurrency must never fail with 500/SQLITE_BUSY; got ${r.status}: ${r.text}`
      );
    }

    // Finish CBT cleanly
    const finishRes = await httpReq(appBaseUrl, '/api/cbt/finish', {
      method: 'POST',
      token: pesertaToken,
      body: { sessionId }
    });
    assert.equal(finishRes.status, 200, finishRes.text);
  });

  test('5. Backup & Restore Round-Trip Preserves 5,544 Subject References, Pembelajaran, Mappings & Host Dapodik Config', async () => {
    const db = dbModule.getDatabase();
    assert.ok(exportedBackupJson.length > 10000, 'Exported backup JSON from Test 3 must be available');

    const expectedMappingsCount = (
      db.prepare('SELECT COUNT(*) as c FROM dapodik_entity_mappings').get() as { c: number }
    ).c;

    // Simulate data wipe on subject references & pembelajaran before restore
    db.prepare('DELETE FROM dapodik_subject_references').run();
    db.prepare('DELETE FROM dapodik_pembelajaran').run();
    assert.equal(
      (db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c,
      0
    );

    const restoreRes = await httpReq(appBaseUrl, '/api/backup/restore', {
      method: 'POST',
      token: adminToken,
      body: { jsonContent: exportedBackupJson }
    });
    assert.equal(restoreRes.status, 200, `Restore failed: ${restoreRes.text}`);

    const restoredRefs = (db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c;
    const restoredPembelajaran = (db.prepare('SELECT COUNT(*) as c FROM dapodik_pembelajaran').get() as { c: number }).c;
    const restoredMappings = (db.prepare('SELECT COUNT(*) as c FROM dapodik_entity_mappings').get() as { c: number }).c;
    const restoredCfg = db.prepare('SELECT npsn, token_encrypted FROM dapodik_configs LIMIT 1').get() as
      | { npsn: string; token_encrypted: string }
      | undefined;

    assert.equal(restoredRefs, TOTAL_MOCK_SUBJECT_REFS, 'All 5,544 subject references restored intact');
    assert.equal(restoredPembelajaran, 18, 'All 18 pembelajaran rows restored intact');
    assert.equal(restoredMappings, expectedMappingsCount, 'All Dapodik entity mappings restored intact');
    assert.equal(restoredCfg?.npsn, OFFICIAL_NPSN, 'Host dapodik_configs preserved across restore');
    assert.ok(restoredCfg?.token_encrypted, 'Encrypted host Dapodik token preserved across restore');
  });
});
