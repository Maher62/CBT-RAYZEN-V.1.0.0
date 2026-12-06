import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Isolate DB, encryption master key, and backups inside a temporary directory BEFORE importing modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase7_2_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(tmpDir, 'test_phase7_2.db');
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
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
): Promise<HttpResponse<T>> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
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

describe('Phase 7.2 — Dapodik Web Service Foundation, Security & Contract Probe', () => {
  let appServer: http.Server;
  let appBaseUrl = '';

  let mockDapodikServer: http.Server;
  let mockDapodikPort = 0;

  let dbModule: typeof import('../db/connection.js');
  let cryptoModule: typeof import('../services/dapodikCrypto.js');
  let clientModule: typeof import('../services/dapodikClient.js');
  let backupModule: typeof import('../services/backupService.js');

  let adminToken = '';
  let operatorToken = '';
  let guruToken = '';
  let pengawasToken = '';
  let pesertaToken = '';

  const VALID_DAPODIK_TOKEN = 'secret-dapodik-ws-token-2026-xyz99';
  const SECOND_DAPODIK_TOKEN = 'rotated-dapodik-ws-token-2026-abcd';
  let mockActiveToken = VALID_DAPODIK_TOKEN;
  let mockReturnedNpsn: string | null = '69990338';
  let mockSekolahMode: 'rows_array' | 'rows_object' | 'rows_indexed' | 'top_level' = 'rows_array';
  let mockUsePtkAliasOnly = false;
  let mockDisablePtk = false;
  let mockIncludeMataPelajaran = false;
  let mockMataPelajaranTotal = 1;
  let mockDelayMs = 0;
  let mockReturnRedirect = false;

  before(async () => {
    dbModule = await import('../db/connection.js');
    const { runMigrations } = await import('../db/migrations.js');
    const { runSeeders } = await import('../db/seeder.js');
    const { apiRouter } = await import('../routes/api.js');
    cryptoModule = await import('../services/dapodikCrypto.js');
    clientModule = await import('../services/dapodikClient.js');
    backupModule = await import('../services/backupService.js');

    const db = dbModule.getDatabase();
    runMigrations(db);
    // Run migrations a second time immediately to verify v6 idempotency
    runMigrations(db);
    runSeeders(db);

    // 1. Start Mock Dapodik Web Service HTTP Server on 127.0.0.1
    await new Promise<void>((resolve) => {
      mockDapodikServer = http.createServer(async (req, res) => {
        if (mockDelayMs > 0) {
          await new Promise((r) => setTimeout(r, mockDelayMs));
        }

        if (mockReturnRedirect) {
          res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
          res.end();
          return;
        }

        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        const authHeader = req.headers['authorization'] || '';

        if (authHeader !== `Bearer ${mockActiveToken}`) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: false,
              message: `Token autentikasi ditolak (${authHeader || 'kosong'})`
            })
          );
          return;
        }

        if (reqUrl.pathname === '/WebService/getSekolah') {
          const schoolObj: Record<string, any> = {
            sekolah_id: 'a1b2c3d4-1111-4222-8333-1234567890ab',
            nama: 'SMK AL IHSAN KRIAN',
            bentuk_pendidikan_id_str: 'SMK',
            status_sekolah_str: 'Swasta',
            alamat_jalan: 'Jl. Raya Krian No. 45',
            email: 'info@smkalihsan-krian.sch.id'
          };
          if (mockReturnedNpsn !== null) {
            schoolObj.npsn = mockReturnedNpsn;
          }

          let body: any;
          if (mockSekolahMode === 'rows_object') {
            body = { results: 1, id: 'sekolah_id', rows: schoolObj };
          } else if (mockSekolahMode === 'rows_indexed') {
            body = { results: 1, rows: { '0': schoolObj } };
          } else if (mockSekolahMode === 'top_level') {
            body = schoolObj;
          } else {
            body = { results: 1, rows: [schoolObj] };
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(body));
          return;
        }

        if (reqUrl.pathname === '/WebService/getPesertaDidik') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              results: 185,
              start: 0,
              limit: 5,
              rows: [
                {
                  peserta_didik_id: '11111111-2222-4333-8444-555555555501',
                  rombongan_belajar_id: 'aaaa1111-2222-4333-8444-555555555501',
                  nama: 'Ahmad Rizky Pratama',
                  nisn: '0089123451',
                  nipd: '20260101',
                  nik: '3515080101080001',
                  jenis_kelamin: 'L',
                  tempat_lahir: 'Sidoarjo',
                  tanggal_lahir: '2008-05-12',
                  tingkat_pendidikan_id: '12',
                  nama_rombel: 'XII TKJ 1',
                  email: 'rizky.tkj@smkalihsan-krian.sch.id',
                  no_hp: '082100000001'
                }
              ]
            })
          );
          return;
        }

        if (reqUrl.pathname === '/WebService/getGtk') {
          if (mockUsePtkAliasOnly) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Endpoint getGtk tidak ditemukan' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              results: 24,
              rows: [
                {
                  ptk_id: '22222222-3333-4444-8555-666666666601',
                  nama: 'Budi Santoso, S.T., M.Kom',
                  nip: '198405122010011005',
                  nuptk: '1234567890123456',
                  nik: '3515081205840002',
                  jenis_ptk_id_str: 'Guru Mapel',
                  email: 'budi.santoso@smkalihsan-krian.sch.id'
                }
              ]
            })
          );
          return;
        }

        if (reqUrl.pathname === '/WebService/getPTK') {
          if (mockDisablePtk) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Endpoint getPTK tidak aktif' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              results: 24,
              rows: [
                {
                  ptk_id: '22222222-3333-4444-8555-666666666601',
                  nama: 'Budi Santoso, S.T., M.Kom',
                  nip: '198405122010011005',
                  jenis_ptk_id_str: 'Guru Mapel'
                }
              ]
            })
          );
          return;
        }

        if (reqUrl.pathname === '/WebService/getRombonganBelajar') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              results: 12,
              rows: [
                {
                  rombongan_belajar_id: 'aaaa1111-2222-4333-8444-555555555501',
                  nama: 'XII TKJ 1',
                  tingkat_pendidikan_id: '12',
                  semester_id: '20261',
                  jenis_rombel: '1',
                  jurusan_id: '20410000',
                  jurusan_id_str: 'Teknik Komputer dan Jaringan',
                  ptk_id: '22222222-3333-4444-8555-666666666601',
                  anggota_rombel: [
                    {
                      anggota_rombel_id: 'bbbb1111-2222-4333-8444-555555555501',
                      peserta_didik_id: '11111111-2222-4333-8444-555555555501',
                      jenis_pendaftaran_id_str: 'Siswa baru'
                    }
                  ],
                  pembelajaran: [
                    {
                      pembelajaran_id: 'cccc1111-2222-4333-8444-555555555501',
                      mata_pelajaran_id: 40001,
                      mata_pelajaran_id_str: 'Administrasi Infrastruktur Jaringan',
                      ptk_id: '22222222-3333-4444-8555-666666666601',
                      jam_mengajar_per_minggu: 6
                    }
                  ]
                }
              ]
            })
          );
          return;
        }

        if (reqUrl.pathname === '/WebService/getMataPelajaran') {
          if (!mockIncludeMataPelajaran) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: 'Not supported' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              results: mockMataPelajaranTotal,
              rows: [{ mata_pelajaran_id: 40001, nama: 'AIJ', kurikulum_id: 16 }]
            })
          );
          return;
        }

        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, message: 'Unknown endpoint' }));
      });

      mockDapodikServer.listen(0, '127.0.0.1', () => {
        const addr = mockDapodikServer.address() as { port: number };
        mockDapodikPort = addr.port;
        resolve();
      });
    });

    // 2. Start Express TKA API Server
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

    // 3. Login all 5 roles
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
    mockDapodikServer?.closeAllConnections?.();
    await new Promise<void>((resolve) => appServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockDapodikServer.close(() => resolve()));
    dbModule.closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  test('1. Migration v6 tables exist cleanly without disturbing CBT or seeded master data', () => {
    const db = dbModule.getDatabase();
    const migrations = db
      .prepare('SELECT version, name FROM migrations ORDER BY version ASC')
      .all() as Array<{ version: number; name: string }>;
    assert.ok(migrations.some((m) => m.version === 6 && m.name === 'phase7_2_dapodik_foundation'));

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));
    assert.ok(tableNames.has('dapodik_configs'));
    assert.ok(tableNames.has('dapodik_sync_logs'));
    assert.ok(tableNames.has('exam_sessions'));
    assert.ok(tableNames.has('question_banks'));

    const studentCount = (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c;
    assert.ok(studentCount >= 3);
  });

  test('2. AES-256-GCM token encryption roundtrip, tamper detection & secret redaction', () => {
    const enc = cryptoModule.encryptDapodikToken(VALID_DAPODIK_TOKEN);
    assert.notEqual(enc.encrypted, VALID_DAPODIK_TOKEN);
    assert.equal(enc.last4, VALID_DAPODIK_TOKEN.slice(-4));

    const dec = cryptoModule.decryptDapodikToken({
      token_encrypted: enc.encrypted,
      token_iv: enc.iv,
      token_auth_tag: enc.authTag
    });
    assert.equal(dec, VALID_DAPODIK_TOKEN);

    // Tampered ciphertext must throw
    assert.throws(() => {
      cryptoModule.decryptDapodikToken({
        token_encrypted: Buffer.from('tampered-ciphertext').toString('base64'),
        token_iv: enc.iv,
        token_auth_tag: enc.authTag
      });
    });

    const sanitized = cryptoModule.sanitizeSecretFromText(
      `Header Bearer ${VALID_DAPODIK_TOKEN} failed with key ${VALID_DAPODIK_TOKEN}`,
      VALID_DAPODIK_TOKEN
    );
    assert.ok(!sanitized.includes(VALID_DAPODIK_TOKEN));
    assert.ok(sanitized.includes('[REDACTED]'));
  });

  test('3. Anti-SSRF host validator blocks metadata, public IPs & malformed URLs while permitting local/LAN', () => {
    assert.equal(clientModule.validateDapodikHost('127.0.0.1'), '127.0.0.1');
    assert.equal(clientModule.validateDapodikHost('localhost'), 'localhost');
    assert.equal(clientModule.validateDapodikHost('192.168.10.25'), '192.168.10.25');
    assert.equal(clientModule.validateDapodikHost('10.20.1.5'), '10.20.1.5');
    assert.equal(clientModule.validateDapodikHost('172.16.0.12'), '172.16.0.12');
    assert.equal(clientModule.validateDapodikHost('server-dapodik.local'), 'server-dapodik.local');

    const blockedHosts = [
      '169.254.169.254',
      '8.8.8.8',
      '1.1.1.1',
      '172.32.0.1',
      'http://127.0.0.1',
      '127.0.0.1:5774',
      '127.0.0.1/WebService',
      'evil.example.com',
      'metadata.google.internal',
      'user@127.0.0.1'
    ];
    for (const bad of blockedHosts) {
      assert.throws(() => clientModule.validateDapodikHost(bad), `Expected host "${bad}" to be blocked`);
    }
  });

  test('4. RBAC & Authentication enforce 401 unauth and restrict Dapodik routes strictly to Admin/Operator', async () => {
    const routes: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'GET', path: '/api/dapodik/config' },
      { method: 'PUT', path: '/api/dapodik/config', body: { host: '127.0.0.1', port: 5774, npsn: '69990338' } },
      { method: 'POST', path: '/api/dapodik/test-connection' },
      { method: 'POST', path: '/api/dapodik/probe-contract' },
      { method: 'GET', path: '/api/dapodik/logs' }
    ];

    for (const rt of routes) {
      const unauth = await httpReq(appBaseUrl, rt.path, { method: rt.method, body: rt.body });
      assert.equal(unauth.status, 401, `Unauthenticated ${rt.method} ${rt.path} must return 401`);

      for (const [roleName, tok] of [
        ['guru', guruToken],
        ['pengawas', pengawasToken],
        ['peserta', pesertaToken]
      ] as const) {
        const res = await httpReq(appBaseUrl, rt.path, { method: rt.method, token: tok, body: rt.body });
        assert.equal(res.status, 403, `Role ${roleName} must receive 403 on ${rt.method} ${rt.path}`);
      }
    }

    // Operator cannot mutate config (403), but can read config & logs (200)
    const opPut = await httpReq(appBaseUrl, '/api/dapodik/config', {
      method: 'PUT',
      token: operatorToken,
      body: { host: '127.0.0.1', port: mockDapodikPort, npsn: '69990338', token: VALID_DAPODIK_TOKEN }
    });
    assert.equal(opPut.status, 403);

    const opGet = await httpReq(appBaseUrl, '/api/dapodik/config', { token: operatorToken });
    assert.equal(opGet.status, 200);
    assert.equal(opGet.data.isConfigured, false);
  });

  test('5. Admin can save encrypted Dapodik config, API never exposes plaintext token, and empty update preserves token', async () => {
    const saveRes = await httpReq(appBaseUrl, '/api/dapodik/config', {
      method: 'PUT',
      token: adminToken,
      body: {
        host: '127.0.0.1',
        port: mockDapodikPort,
        npsn: '69990338',
        semesterCode: '20261',
        dapodikVersion: '2026.c (Mock Lab)',
        appName: 'TKA_SMK_PRO',
        token: VALID_DAPODIK_TOKEN
      }
    });
    assert.equal(saveRes.status, 200, saveRes.text);
    assert.equal(saveRes.data.isConfigured, true);
    assert.equal(saveRes.data.hasToken, true);
    assert.equal(saveRes.data.tokenMasked, `••••${VALID_DAPODIK_TOKEN.slice(-4)}`);
    assert.ok(!saveRes.text.includes(VALID_DAPODIK_TOKEN), 'Response must never leak plaintext token');

    // Update metadata without passing token -> existing encrypted token stays intact
    const updateMetaRes = await httpReq(appBaseUrl, '/api/dapodik/config', {
      method: 'PUT',
      token: adminToken,
      body: {
        host: '127.0.0.1',
        port: mockDapodikPort,
        npsn: '69990338',
        semesterCode: '20261',
        dapodikVersion: '2026.c-patch1',
        appName: 'TKA_SMK_PRO',
        token: ''
      }
    });
    assert.equal(updateMetaRes.status, 200);
    assert.equal(updateMetaRes.data.hasToken, true);
    assert.equal(updateMetaRes.data.tokenMasked, `••••${VALID_DAPODIK_TOKEN.slice(-4)}`);
    assert.equal(updateMetaRes.data.dapodikVersion, '2026.c-patch1');

    // Verify stored row in SQLite is encrypted, not plaintext
    const row = dbModule
      .getDatabase()
      .prepare('SELECT token_encrypted, token_iv, token_auth_tag FROM dapodik_configs WHERE id = 1')
      .get() as { token_encrypted: string; token_iv: string; token_auth_tag: string };
    assert.ok(row.token_encrypted && row.token_iv && row.token_auth_tag);
    assert.notEqual(row.token_encrypted, VALID_DAPODIK_TOKEN);
  });

  test('6. Connection test handles wrong token & NPSN mismatch safely without leaking secret', async () => {
    // A. Wrong token at mock server -> 400 error & secret redacted everywhere
    mockActiveToken = 'some-other-token-on-server';
    const badTokRes = await httpReq(appBaseUrl, '/api/dapodik/test-connection', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(badTokRes.status, 400);
    assert.ok(!badTokRes.text.includes(VALID_DAPODIK_TOKEN));
    assert.ok(!badTokRes.text.includes('some-other-token-on-server'));

    // Restore valid token, test NPSN mismatch
    mockActiveToken = VALID_DAPODIK_TOKEN;
    mockReturnedNpsn = '99999999';
    const mismatchRes = await httpReq(appBaseUrl, '/api/dapodik/test-connection', {
      method: 'POST',
      token: adminToken
    });
    assert.equal(mismatchRes.status, 400);
    assert.ok(mismatchRes.data.error.includes('NPSN'));

    // Restore matching NPSN
    mockReturnedNpsn = '69990338';
  });

  test('7. Connection test & Contract Probe succeed against Mock Dapodik and redact PII fields', async () => {
    const connRes = await httpReq(appBaseUrl, '/api/dapodik/test-connection', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(connRes.status, 200, connRes.text);
    assert.equal(connRes.data.connected, true);
    assert.equal(connRes.data.npsn, '69990338');
    assert.equal(connRes.data.schoolName, 'SMK AL IHSAN KRIAN');

    const probeRes = await httpReq(appBaseUrl, '/api/dapodik/probe-contract', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(probeRes.status, 200, probeRes.text);

    const report = probeRes.data;
    assert.equal(report.schoolMatch.matched, true);
    assert.equal(report.compatibilitySummary.gtkEndpointUsed, 'getGtk');
    assert.equal(report.compatibilitySummary.hasAnggotaRombelNested, true);
    assert.equal(report.compatibilitySummary.hasPembelajaranNested, true);
    assert.equal(report.compatibilitySummary.hasJurusanIdInRombel, true);
    assert.equal(report.compatibilitySummary.hasGetMataPelajaran, false);
    assert.equal(report.compatibilitySummary.paginationDetected, true);

    // Ensure PII strings from mock payload are strictly redacted in probe response
    const probeJsonText = JSON.stringify(report);
    for (const pii of [
      '3515080101080001',
      '0089123451',
      '082100000001',
      'rizky.tkj@smkalihsan-krian.sch.id',
      '198405122010011005',
      '3515081205840002',
      'Ahmad Rizky Pratama',
      'Budi Santoso, S.T., M.Kom',
      VALID_DAPODIK_TOKEN
    ]) {
      assert.ok(!probeJsonText.includes(pii), `Probe output must redact PII/secret: ${pii}`);
    }

    // Verify getPTK fallback detection when getGtk returns 404
    mockUsePtkAliasOnly = true;
    const probePtkRes = await httpReq(appBaseUrl, '/api/dapodik/probe-contract', {
      method: 'POST',
      token: adminToken
    });
    assert.equal(probePtkRes.status, 200);
    assert.equal(probePtkRes.data.compatibilitySummary.gtkEndpointUsed, 'getPTK');
    mockUsePtkAliasOnly = false;

    // Verify logs are recorded and clean of token
    const logsRes = await httpReq(appBaseUrl, '/api/dapodik/logs?limit=10', { token: operatorToken });
    assert.equal(logsRes.status, 200);
    assert.ok(Array.isArray(logsRes.data) && logsRes.data.length >= 3);
    assert.ok(!logsRes.text.includes(VALID_DAPODIK_TOKEN));
  });

  test('8. Token rotation works and database backup excludes dapodik_configs secrets', async () => {
    mockActiveToken = SECOND_DAPODIK_TOKEN;
    const rotateRes = await httpReq(appBaseUrl, '/api/dapodik/config', {
      method: 'PUT',
      token: adminToken,
      body: {
        host: '127.0.0.1',
        port: mockDapodikPort,
        npsn: '69990338',
        token: SECOND_DAPODIK_TOKEN
      }
    });
    assert.equal(rotateRes.status, 200);
    assert.equal(rotateRes.data.tokenMasked, `••••${SECOND_DAPODIK_TOKEN.slice(-4)}`);

    const connAfterRotate = await httpReq(appBaseUrl, '/api/dapodik/test-connection', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(connAfterRotate.status, 200);
    assert.equal(connAfterRotate.data.connected, true);

    const backupMeta = backupModule.createDatabaseBackup(1, 'Phase 7.2 secret exclusion check');
    const backupFilePath = path.join(process.env.BACKUP_DIR!, backupMeta.filename);
    const backupRaw = fs.readFileSync(backupFilePath, 'utf-8');
    const backupJson = JSON.parse(backupRaw);

    assert.equal(backupJson.dapodik_configs, undefined, 'dapodik_configs must NOT be included in JSON backup');
    assert.ok(!backupRaw.includes(VALID_DAPODIK_TOKEN));
    assert.ok(!backupRaw.includes(SECOND_DAPODIK_TOKEN));
  });

  test('9. Phase 7.2.1 Timeout Hardening: >=15s defaults, per-endpoint config, zero retry, RESPONSE_TIMEOUT & redirect block', async () => {
    assert.ok(clientModule.DEFAULT_DAPODIK_RESPONSE_TIMEOUT_MS >= 15000);
    assert.equal(clientModule.MAX_DAPODIK_RETRIES, 0);
    assert.ok(clientModule.ENDPOINT_TIMEOUT_CONFIG.getRombonganBelajar.responseTimeoutMs >= 20000);
    assert.ok(clientModule.ENDPOINT_TIMEOUT_CONFIG.getMataPelajaran.responseTimeoutMs >= 20000);

    // A. RESPONSE_TIMEOUT separated cleanly from connect timeout
    mockDelayMs = 250;
    await assert.rejects(
      () =>
        clientModule.fetchDapodikEndpoint({
          host: '127.0.0.1',
          port: mockDapodikPort,
          token: SECOND_DAPODIK_TOKEN,
          endpoint: 'getSekolah',
          npsn: '69990338',
          connectTimeoutMs: 1000,
          responseTimeoutMs: 60
        }),
      (err: any) => err instanceof clientModule.DapodikClientError && err.category === 'RESPONSE_TIMEOUT'
    );
    mockDelayMs = 0;

    // B. HTTP Redirect (302) must be rejected as REDIRECT_BLOCKED
    mockReturnRedirect = true;
    await assert.rejects(
      () =>
        clientModule.fetchDapodikEndpoint({
          host: '127.0.0.1',
          port: mockDapodikPort,
          token: SECOND_DAPODIK_TOKEN,
          endpoint: 'getSekolah',
          npsn: '69990338'
        }),
      (err: any) => err instanceof clientModule.DapodikClientError && err.category === 'REDIRECT_BLOCKED'
    );
    mockReturnRedirect = false;

    // C. Closed ephemeral port triggers CONNECTION_REFUSED immediately
    const closedPortServer = http.createServer();
    await new Promise<void>((r) => closedPortServer.listen(0, '127.0.0.1', () => r()));
    const closedPort = (closedPortServer.address() as { port: number }).port;
    await new Promise<void>((r) => closedPortServer.close(() => r()));

    await assert.rejects(
      () =>
        clientModule.fetchDapodikEndpoint({
          host: '127.0.0.1',
          port: closedPort,
          token: SECOND_DAPODIK_TOKEN,
          endpoint: 'getSekolah',
          npsn: '69990338'
        }),
      (err: any) => err instanceof clientModule.DapodikClientError && err.category === 'CONNECTION_REFUSED'
    );
  });

  test('10. Phase 7.2.1 Live-Condition Simulation: getGtk active + getPTK inactive + 5544 mapel reference warning + separate endpoint log', async () => {
    mockDisablePtk = true;
    mockIncludeMataPelajaran = true;
    mockMataPelajaranTotal = 5544;

    const probeRes = await httpReq(appBaseUrl, '/api/dapodik/probe-contract', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(probeRes.status, 200, probeRes.text);

    const report = probeRes.data;
    assert.equal(report.timeoutPolicy.defaultResponseTimeoutMs, 15000);
    assert.equal(report.timeoutPolicy.maxRetries, 0);
    assert.equal(report.compatibilitySummary.gtkEndpointUsed, 'getGtk');
    assert.equal(report.compatibilitySummary.getPtkOptionalStatus, 'NOT_NEEDED_OR_INACTIVE');
    assert.equal(report.compatibilitySummary.hasGetMataPelajaran, true);
    assert.equal(report.compatibilitySummary.mataPelajaranLooksLikeReferenceCatalog, true);
    assert.ok(
      report.recommendations.some((r: string) => r.includes('5544')),
      'Recommendations must warn about large getMataPelajaran reference catalog'
    );
    assert.ok(
      report.failedEndpoints.some((f: any) => f.endpoint === 'getPTK' && f.optional === true),
      'getPTK inactive must be recorded cleanly in failedEndpoints as optional'
    );

    // Check separate endpoint failure entry in dapodik_sync_logs without secret or PII
    const logsRes = await httpReq(appBaseUrl, '/api/dapodik/logs?limit=15', { token: adminToken });
    assert.equal(logsRes.status, 200);
    const ptkLog = logsRes.data.find((l: any) => l.entity_type === 'PROBE_ENDPOINT:getPTK');
    assert.ok(ptkLog, 'Failed/inactive endpoint must be logged separately in dapodik_sync_logs');
    assert.equal(ptkLog.status, 'PARTIAL');
    assert.ok(!logsRes.text.includes(SECOND_DAPODIK_TOKEN));

    mockDisablePtk = false;
    mockIncludeMataPelajaran = false;
    mockMataPelajaranTotal = 1;
  });

  test('11. Phase 7.2.2 getSekolah Single-Object Parser, Strict NPSN Match, Targeted Reconciliation & Zero Auto-Accounts', async () => {
    const db = dbModule.getDatabase();
    const userCountBefore = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;

    // A. Simulate exact live-probe envelope bug cause: rows is a single object instead of array
    mockSekolahMode = 'rows_object';
    const objConnRes = await httpReq(appBaseUrl, '/api/dapodik/test-connection', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(objConnRes.status, 200, objConnRes.text);
    assert.equal(objConnRes.data.connected, true);
    assert.equal(objConnRes.data.npsn, '69990338');
    assert.equal(objConnRes.data.responseShape, 'rows_object');

    const objProbeRes = await httpReq(appBaseUrl, '/api/dapodik/probe-contract', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(objProbeRes.status, 200);
    const getSekolahProbe = objProbeRes.data.endpoints.find((e: any) => e.endpoint === 'getSekolah');
    assert.equal(getSekolahProbe.sampleCount, 1);
    assert.ok(getSekolahProbe.fields.length >= 5);
    assert.equal(getSekolahProbe.responseShape, 'rows_object');
    assert.equal(objProbeRes.data.schoolMatch.dapodikNpsn, '69990338');
    assert.equal(objProbeRes.data.schoolMatch.matched, true);

    // B. Simulate PHP numeric-keyed rows map {"0": {...}} and top-level object
    for (const mode of ['rows_indexed', 'top_level'] as const) {
      mockSekolahMode = mode;
      const r = await httpReq(appBaseUrl, '/api/dapodik/test-connection', {
        method: 'POST',
        token: adminToken
      });
      assert.equal(r.status, 200, `${mode} failed: ${r.text}`);
      assert.equal(r.data.npsn, '69990338');
    }
    mockSekolahMode = 'rows_array';

    // C. If getSekolah omits NPSN, connection MUST reject and probe schoolMatch.matched MUST be false
    mockReturnedNpsn = null;
    const missingNpsnRes = await httpReq(appBaseUrl, '/api/dapodik/test-connection', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(missingNpsnRes.status, 400);
    assert.ok(missingNpsnRes.data.error.includes('NPSN'));

    const missingProbeRes = await httpReq(appBaseUrl, '/api/dapodik/probe-contract', {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(missingProbeRes.status, 200);
    assert.equal(missingProbeRes.data.schoolMatch.matched, false);
    mockReturnedNpsn = '69990338';

    // D. Verify surgical reconciliation upgrades legacy 20501832 -> 69990338 while preserving host & encrypted token
    const { runSeeders } = await import('../db/seeder.js');
    db.prepare("UPDATE school_settings SET npsn = '20501832' WHERE id = 1").run();
    db.prepare("UPDATE dapodik_configs SET host = '192.168.1.98', npsn = '20501832' WHERE id = 1").run();
    const beforeEnc = db
      .prepare('SELECT token_encrypted, token_iv, token_auth_tag FROM dapodik_configs WHERE id = 1')
      .get() as any;

    runSeeders(db);

    const afterSchool = db.prepare('SELECT npsn FROM school_settings WHERE id = 1').get() as { npsn: string };
    const afterConfig = db
      .prepare('SELECT host, npsn, token_encrypted, token_iv, token_auth_tag FROM dapodik_configs WHERE id = 1')
      .get() as any;
    assert.equal(afterSchool.npsn, '69990338');
    assert.equal(afterConfig.npsn, '69990338');
    assert.equal(afterConfig.host, '192.168.1.98', 'Confirmed host must be preserved');
    assert.equal(afterConfig.token_encrypted, beforeEnc.token_encrypted, 'Encrypted token must be preserved');

    // Non-legacy custom NPSN must NOT be overwritten blindly
    db.prepare("UPDATE dapodik_configs SET npsn = '99887766' WHERE id = 1").run();
    runSeeders(db);
    const untouchedConfig = db.prepare('SELECT npsn FROM dapodik_configs WHERE id = 1').get() as { npsn: string };
    assert.equal(untouchedConfig.npsn, '99887766');

    // E. Verify ZERO automatic login accounts were created during config/test/probe/reconcile
    const userCountAfter = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    assert.equal(userCountAfter, userCountBefore);
  });
});

