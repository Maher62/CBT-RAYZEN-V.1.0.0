import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { closeDatabase, getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { isDemoSeedingEnabled, runSeeders } from '../db/seeder.js';
import { getSetupStatus, initializeFirstRunSetup } from '../services/setupService.js';
import {
  authenticateAsync,
  changeOwnPasswordAsync,
  hashPassword,
  hashPasswordAsync,
  verifyPassword,
  verifyPasswordAsync
} from '../services/authService.js';
import {
  APPROVED_PREVIEW_FRAME_ANCESTORS,
  BoundedSlidingWindowLimiter,
  buildContentSecurityPolicy,
  isHttpsRequest,
  isVerifiedAiStudioPreviewEnvironment,
  resolveFramingSecurityPolicy,
  sanitizeFrameAncestors
} from '../services/rateLimitUtils.js';
import { startServer } from '../../server.js';
import { PRODUCT_IDENTITY } from '../../shared/productIdentity.js';

const PROJECT_ROOT = process.cwd();
const cleanups: Array<() => void> = [];

after(() => {
  for (const fn of cleanups) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
});

describe('Phase 10.1 — Public Repository Readiness, Security & Privacy Hardening', () => {
  test('1. isDemoSeedingEnabled strictly defaults OFF unless explicitly "true"', () => {
    const prev = process.env.SEED_DEMO_DATA;
    try {
      delete process.env.SEED_DEMO_DATA;
      assert.equal(isDemoSeedingEnabled(), false, 'unset env must be false');

      for (const falsyVal of ['', 'false', 'FALSE', '0', '1', 'yes', 'on', 'invalid']) {
        process.env.SEED_DEMO_DATA = falsyVal;
        assert.equal(isDemoSeedingEnabled(), false, `SEED_DEMO_DATA="${falsyVal}" must evaluate to false`);
      }

      process.env.SEED_DEMO_DATA = 'true';
      assert.equal(isDemoSeedingEnabled(), true, 'SEED_DEMO_DATA="true" must evaluate to true');

      process.env.SEED_DEMO_DATA = 'TRUE';
      assert.equal(isDemoSeedingEnabled(), true, 'SEED_DEMO_DATA="TRUE" must evaluate to true');

      // Explicit option always overrides env
      assert.equal(isDemoSeedingEnabled({ seedDemoData: false }), false);
      process.env.SEED_DEMO_DATA = 'false';
      assert.equal(isDemoSeedingEnabled({ seedDemoData: true }), true);
    } finally {
      if (prev === undefined) delete process.env.SEED_DEMO_DATA;
      else process.env.SEED_DEMO_DATA = prev;
    }
  });

  test('2. Fresh install with default seeder (demo OFF) has 0 users, neutral profile, and full First-Run Setup Wizard lifecycle', async () => {
    const env = createIsolatedTestEnv('p10_1_fresh_install', { seedDemoData: false });
    cleanups.push(env.cleanup);

    // Explicitly verify unset SEED_DEMO_DATA also keeps demo OFF
    delete process.env.SEED_DEMO_DATA;
    runMigrations();
    runSeeders();

    const db = getDatabase();
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    assert.equal(userCount, 0, 'Fresh install must create 0 users by default');

    const school = db.prepare('SELECT * FROM school_settings WHERE id = 1').get() as Record<string, string>;
    assert.ok(school, 'Neutral base school_settings row must exist');
    assert.equal(school.school_name, 'Satuan Pendidikan');
    assert.equal(school.application_name, PRODUCT_IDENTITY.productName);
    assert.equal(school.npsn, '-');
    assert.ok(!/smk al[\s-]*ihsan/i.test(school.school_name), 'Fresh install must not prefill live school name');

    const statusBefore = getSetupStatus();
    assert.equal(statusBefore.setupRequired, true);
    assert.equal(statusBefore.hasAdminAccount, false);

    // Weak password must be rejected
    assert.throws(
      () =>
        initializeFirstRunSetup({
          school_name: 'SMA Negeri Uji Publik',
          npsn: '20260001',
          education_level: 'SMA',
          admin_username: 'superadmin',
          admin_full_name: 'Administrator Utama',
          admin_password: 'weak'
        }),
      /sandi|karakter|lemah|minimal/i
    );

    // Valid initialization succeeds
    const strongPass = 'RayzenSetup#2026A';
    const created = initializeFirstRunSetup({
      school_name: 'SMA Negeri Uji Publik',
      npsn: '20260001',
      address: 'Jl. Pendidikan No. 10',
      headmaster: 'Drs. Ahmad Contoh, M.Pd',
      phone: '080000000001',
      email: 'admin@sma-uji.example.test',
      education_level: 'SMA',
      academic_year: '2026/2027',
      semester: 'Ganjil',
      admin_username: 'superadmin',
      admin_full_name: 'Administrator Utama',
      admin_password: strongPass
    });
    assert.equal(created.success, true);
    assert.equal(created.adminUsername, 'superadmin');
    assert.equal(created.schoolName, 'SMA Negeri Uji Publik');

    // Second setup attempt must be permanently rejected
    const statusAfter = getSetupStatus();
    assert.equal(statusAfter.setupRequired, false);
    assert.equal(statusAfter.hasAdminAccount, true);
    assert.throws(
      () =>
        initializeFirstRunSetup({
          school_name: 'Attempt Hijack',
          admin_username: 'hacker',
          admin_full_name: 'Hacker',
          admin_password: 'HackerPassword#99'
        }),
      /sudah selesai|terkunci/i
    );

    // Simulate server restart: close and reopen SQLite DB and verify persistence + async login
    closeDatabase({ checkpoint: true });
    const statusAfterRestart = getSetupStatus();
    assert.equal(statusAfterRestart.setupRequired, false);
    assert.equal(statusAfterRestart.schoolName, 'SMA Negeri Uji Publik');

    const session = await authenticateAsync('superadmin', strongPass);
    assert.ok(session.token, 'Created Super Admin must authenticate after restart');
    assert.equal(session.roleName, 'admin');
    assert.equal(session.username, 'superadmin');

    env.cleanup();
  });

  test('3. Explicit SEED_DEMO_DATA=true without DEMO_SEED_PASSWORD generates strong random passwords and synthetic data only', async () => {
    const env = createIsolatedTestEnv('p10_1_demo_random', { seedDemoData: false });
    cleanups.push(env.cleanup);

    // Turn demo ON without setting any DEMO_SEED_*_PASSWORD override
    process.env.SEED_DEMO_DATA = 'true';
    delete process.env.DEMO_SEED_PASSWORD;
    delete process.env.DEMO_SEED_ADMIN_PASSWORD;
    delete process.env.DEMO_SEED_OPERATOR_PASSWORD;
    delete process.env.DEMO_SEED_GURU_PASSWORD;
    delete process.env.DEMO_SEED_PENGAWAS_PASSWORD;
    delete process.env.DEMO_SEED_SISWA_PASSWORD;

    runMigrations();
    runSeeders(getDatabase(), { seedDemoData: true });

    const db = getDatabase();
    const users = db
      .prepare('SELECT username, email, phone, password_hash, salt, must_change_password FROM users')
      .all() as Array<{
      username: string;
      email: string | null;
      phone: string | null;
      password_hash: string;
      salt: string;
      must_change_password: number;
    }>;

    assert.ok(users.length >= 5, 'Explicit demo seed must create demo accounts');

    const legacyPasswords = ['AdminTKA2026!', 'Operator2026!', 'Guru2026!', 'Pengawas2026!', 'Siswa2026!'];
    for (const u of users) {
      assert.equal(
        Number(u.must_change_password),
        1,
        `Generated demo user ${u.username} must require password change on first login`
      );
      for (const oldPwd of legacyPasswords) {
        assert.equal(
          await verifyPasswordAsync(oldPwd, u.password_hash, u.salt),
          false,
          `Demo user ${u.username} must NOT use legacy hardcoded password ${oldPwd}`
        );
      }
      const contactBlob = `${u.email ?? ''} ${u.phone ?? ''}`.toLowerCase();
      assert.ok(!contactBlob.includes('smkalihsan'), `Demo contact must not contain live school domain: ${contactBlob}`);
      assert.ok(!contactBlob.includes('skalian'), `Demo contact must not contain live tunnel domain: ${contactBlob}`);
      assert.ok(!contactBlob.includes('8971234'), `Demo contact must not contain live school phone: ${contactBlob}`);
    }

    const demoSchool = db.prepare('SELECT school_name, email, phone FROM school_settings WHERE id = 1').get() as {
      school_name: string;
      email: string;
      phone: string;
    };
    assert.ok(!/smkalihsan|skalian|8971234/i.test(`${demoSchool.email} ${demoSchool.phone}`));

    env.cleanup();
  });

  test('4. Async scrypt hashing/verification is 100% compatible with legacy sync hashes and changeOwnPasswordAsync', async () => {
    const env = createIsolatedTestEnv('p10_1_async_scrypt', { seedDemoData: false });
    cleanups.push(env.cleanup);

    runMigrations();
    runSeeders();

    const syncPair = hashPassword('LegacySyncPass#1');
    assert.equal(await verifyPasswordAsync('LegacySyncPass#1', syncPair.hash, syncPair.salt), true);
    assert.equal(await verifyPasswordAsync('WrongPass#1', syncPair.hash, syncPair.salt), false);

    const asyncPair = await hashPasswordAsync('ModernAsyncPass#2');
    assert.equal(verifyPassword('ModernAsyncPass#2', asyncPair.hash, asyncPair.salt), true);
    assert.equal(await verifyPasswordAsync('ModernAsyncPass#2', asyncPair.hash, asyncPair.salt), true);
    assert.equal(await verifyPasswordAsync('WrongPass#2', asyncPair.hash, asyncPair.salt), false);

    // Verify end-to-end password change via changeOwnPasswordAsync
    initializeFirstRunSetup({
      school_name: 'SMK Uji Async',
      admin_username: 'admin.async',
      admin_full_name: 'Admin Async',
      admin_password: 'InitialPass#2026'
    });
    const login1 = await authenticateAsync('admin.async', 'InitialPass#2026');
    assert.ok(login1.token);

    const updatedSession = await changeOwnPasswordAsync(login1.token, 'InitialPass#2026', 'UpdatedPass#2027');
    assert.equal(updatedSession.mustChangePassword, false);

    await assert.rejects(
      () => authenticateAsync('admin.async', 'InitialPass#2026'),
      /tidak valid/i
    );
    const login2 = await authenticateAsync('admin.async', 'UpdatedPass#2027');
    assert.equal(login2.username, 'admin.async');
    assert.equal(login2.mustChangePassword, false);

    env.cleanup();
  });

  test('5. BoundedSlidingWindowLimiter enforces TTL expiry, rate limit threshold, and maxKeys cap', () => {
    const limiter = new BoundedSlidingWindowLimiter({
      windowMs: 60_000,
      maxAttempts: 3,
      maxKeys: 100
    });

    const t0 = 1_000_000;
    assert.equal(limiter.isLimited('127.0.0.1:admin', t0), false);
    limiter.recordFailure('127.0.0.1:admin', t0 + 100);
    limiter.recordFailure('127.0.0.1:admin', t0 + 200);
    assert.equal(limiter.isLimited('127.0.0.1:admin', t0 + 250), false);
    limiter.recordFailure('127.0.0.1:admin', t0 + 300);
    assert.equal(limiter.isLimited('127.0.0.1:admin', t0 + 350), true);

    // After TTL window elapses, key automatically unlocks and prunes
    assert.equal(limiter.isLimited('127.0.0.1:admin', t0 + 61_000), false);

    // Flood with 250 unique randomized keys — store size must never exceed maxKeys (100)
    for (let i = 0; i < 250; i++) {
      limiter.recordFailure(`192.0.2.10:random_user_${i}`, t0 + 70_000 + i);
    }
    assert.ok(limiter.size() <= 100, `Limiter size (${limiter.size()}) must remain <= maxKeys (100)`);
  });

  test('6. Security header helpers: conditional HTTPS detection and CSP policy', () => {
    assert.equal(isHttpsRequest({ secure: false, headers: {} }), false);
    assert.equal(isHttpsRequest({ secure: false, headers: { 'x-forwarded-proto': 'http' } }), false);
    assert.equal(isHttpsRequest({ secure: true, headers: {} }), true);
    assert.equal(isHttpsRequest({ secure: false, headers: { 'x-forwarded-proto': 'https' } }), true);
    assert.equal(isHttpsRequest({ secure: false, headers: { 'x-forwarded-proto': 'https, http' } }), true);

    const prodCsp = buildContentSecurityPolicy(true);
    assert.ok(prodCsp.includes("default-src 'self'"));
    assert.ok(prodCsp.includes("script-src 'self'"));
    assert.ok(!prodCsp.includes("'unsafe-eval'"), 'Production CSP must not allow unsafe-eval');
    assert.ok(prodCsp.includes("frame-ancestors 'self'"));

    const devCsp = buildContentSecurityPolicy(false);
    assert.ok(devCsp.includes("default-src 'self'"));
    assert.ok(devCsp.includes('ws: wss:'));
  });

  test('7. Public repository hygiene, lockfile alignment, privacy cleanup, and ZENPRO identity preservation', () => {
    // Package metadata & lockfile standardization (npm only)
    const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf-8'));
    assert.equal(pkg.name, 'cbt-rayzen');
    assert.ok(pkg.engines?.node, 'package.json must declare engines.node');
    assert.equal(pkg.devDependencies?.autoprefixer, undefined, 'Unused autoprefixer should be removed');
    assert.equal(pkg.devDependencies?.esbuild, undefined, 'Conflicting esbuild@^0.25.0 should be removed');
    assert.equal(fs.existsSync(path.join(PROJECT_ROOT, 'package-lock.json')), true, 'package-lock.json must exist');
    assert.equal(fs.existsSync(path.join(PROJECT_ROOT, 'bun.lock')), false, 'bun.lock must not exist');

    // Privacy leak removal check
    const leakedProbeDir = path.join(PROJECT_ROOT, 'public', 'assets', 'aistudio');
    if (fs.existsSync(leakedProbeDir)) {
      const leakedFiles = fs.readdirSync(leakedProbeDir).filter((f) => f.includes('dapodik_contract_probe'));
      assert.equal(leakedFiles.length, 0, 'Live Dapodik probe JSON must not exist under public/assets/aistudio');
    }

    // .gitignore coverage
    const gitignore = fs.readFileSync(path.join(PROJECT_ROOT, '.gitignore'), 'utf-8');
    for (const pattern of ['.env', 'data/*.db', 'data/backups/', 'data/elearning_files/', 'uploads/*', '.aistudio/', '.playwright-cli/']) {
      assert.ok(gitignore.includes(pattern), `.gitignore must include "${pattern}"`);
    }

    // Governance & licensing files exist and preserve official ZENPRO identity
    for (const reqFile of ['LICENSE', 'COPYRIGHT', 'SECURITY.md', 'CONTRIBUTING.md', 'docs/THIRD_PARTY_LICENSES.md', 'docs/ZENPRO_EDUCATION_LICENSE.md']) {
      assert.equal(fs.existsSync(path.join(PROJECT_ROOT, reqFile)), true, `${reqFile} must exist`);
    }

    const licenseText = fs.readFileSync(path.join(PROJECT_ROOT, 'LICENSE'), 'utf-8');
    assert.ok(licenseText.includes('ZENPRO Education License'));
    assert.ok(licenseText.includes('Version 1.1'));
    assert.ok(licenseText.includes('Maher Zen'));

    const securityMd = fs.readFileSync(path.join(PROJECT_ROOT, 'SECURITY.md'), 'utf-8');
    assert.ok(securityMd.includes('0895327630045'), 'SECURITY.md must include official ZENPRO WhatsApp');

    const readme = fs.readFileSync(path.join(PROJECT_ROOT, 'README.md'), 'utf-8');
    assert.ok(!readme.includes('Promosi & Kontak ZENPRO'), 'README.md must not reference deleted Admin promo config menu');
    assert.ok(readme.includes('0895327630045'), 'README.md must preserve official ZENPRO WhatsApp');
    assert.ok(readme.includes('SEED_DEMO_DATA'), 'README.md must document SEED_DEMO_DATA default');
  });

  test('8. Phase 10.3: sanitizeFrameAncestors strictly validates HTTPS origins and rejects injection/wildcards/paths', () => {
    // Valid HTTPS origins are accepted and deduplicated
    assert.deepEqual(
      sanitizeFrameAncestors([
        'https://aistudio.google.com',
        'https://makersuite.google.com',
        'https://aistudio.google.com'
      ]),
      ['https://aistudio.google.com', 'https://makersuite.google.com']
    );
    assert.deepEqual(
      sanitizeFrameAncestors('https://aistudio.google.com  https://makersuite.google.com'),
      ['https://aistudio.google.com', 'https://makersuite.google.com']
    );

    // Invalid origins rejected
    assert.deepEqual(sanitizeFrameAncestors(['', 'not-a-url', 'null', 'about:blank', 'javascript:alert(1)']), []);

    // HTTP origins rejected
    assert.deepEqual(sanitizeFrameAncestors(['http://aistudio.google.com', 'http://localhost:3000']), []);

    // Wildcards rejected
    assert.deepEqual(
      sanitizeFrameAncestors(['*', 'https://*.google.com', 'https://aistudio.*', 'https://*']),
      []
    );

    // CSP directive injection & header/whitespace smuggling rejected (fail closed on raw string)
    assert.deepEqual(
      sanitizeFrameAncestors('https://aistudio.google.com; script-src *'),
      []
    );
    assert.deepEqual(
      sanitizeFrameAncestors(['https://aistudio.google.com; script-src *']),
      []
    );
    assert.deepEqual(
      sanitizeFrameAncestors("https://aistudio.google.com 'unsafe-inline'"),
      []
    );
    assert.deepEqual(
      sanitizeFrameAncestors('https://aistudio.google.com\r\nX-Injected: 1'),
      []
    );
    assert.deepEqual(
      sanitizeFrameAncestors([' https://aistudio.google.com ', 'https://aistudio.google.com\t']),
      []
    );

    // Paths, trailing slash, credentials, queries, and fragments rejected
    assert.deepEqual(
      sanitizeFrameAncestors([
        'https://aistudio.google.com/',
        'https://aistudio.google.com/app/prompts',
        'https://user:pass@aistudio.google.com',
        'https://user@aistudio.google.com',
        'https://aistudio.google.com?foo=bar',
        'https://aistudio.google.com#section'
      ]),
      []
    );

    // Approved origin filter excludes arbitrary third-party HTTPS domains
    const approvedSet = new Set<string>(APPROVED_PREVIEW_FRAME_ANCESTORS);
    assert.deepEqual(
      sanitizeFrameAncestors(['https://aistudio.google.com', 'https://evil.example.com'], {
        approvedOrigins: approvedSet
      }),
      ['https://aistudio.google.com']
    );
  });

  test('9. Phase 10.3: Environment-aware framing policy protects production and local dev while allowing verified AI Studio Preview', () => {
    const validPreviewDevUrl = 'https://ais-dev-samplepreview000000001-123456789012.asia-southeast1.run.app';
    const validPreviewPreUrl = 'https://ais-pre-samplepreview000000001-123456789012.asia-southeast1.run.app';

    // 1. Production default permits only 'self' and retains X-Frame-Options: SAMEORIGIN
    const prodDefault = resolveFramingSecurityPolicy({ nodeEnv: 'production' });
    assert.equal(prodDefault.mode, 'production');
    assert.equal(prodDefault.xFrameOptionsHeader, 'SAMEORIGIN');
    assert.ok(prodDefault.cspHeader.includes("frame-ancestors 'self';"));
    assert.ok(!prodDefault.cspHeader.includes('aistudio.google.com'));

    // 2 & 13. Production ignores CSP_FRAME_ANCESTORS and Preview-like APP_URL
    const prodWithPreviewAndEnv = resolveFramingSecurityPolicy({
      nodeEnv: 'production',
      appUrl: validPreviewDevUrl,
      cspFrameAncestors: 'https://aistudio.google.com https://makersuite.google.com'
    });
    assert.equal(prodWithPreviewAndEnv.mode, 'production');
    assert.equal(prodWithPreviewAndEnv.xFrameOptionsHeader, 'SAMEORIGIN');
    assert.deepEqual(prodWithPreviewAndEnv.additionalFrameAncestors, []);
    assert.ok(prodWithPreviewAndEnv.cspHeader.includes("frame-ancestors 'self';"));
    assert.ok(!prodWithPreviewAndEnv.cspHeader.includes('aistudio.google.com'));
    assert.equal(
      buildContentSecurityPolicy(true, ['https://aistudio.google.com']),
      buildContentSecurityPolicy(true),
      'buildContentSecurityPolicy(true) must ignore extraFrameAncestors'
    );

    // 4. Ordinary local development remains restricted to 'self' + SAMEORIGIN even if CSP_FRAME_ANCESTORS is set
    const localDev = resolveFramingSecurityPolicy({
      nodeEnv: 'development',
      appUrl: 'http://localhost:3000',
      cspFrameAncestors: 'https://aistudio.google.com'
    });
    assert.equal(localDev.mode, 'local_dev');
    assert.equal(localDev.xFrameOptionsHeader, 'SAMEORIGIN');
    assert.ok(localDev.cspHeader.includes("frame-ancestors 'self';"));
    assert.ok(!localDev.cspHeader.includes('aistudio.google.com'));

    // 12. Fake or unrelated Cloud Run hostnames must NOT activate Preview mode
    for (const fakeUrl of [
      'https://my-custom-app-123456789012.asia-southeast1.run.app',
      'https://ais-dev-samplepreview000000001-123456789012.us-central1.run.app',
      'https://ais-dev-samplepreview000000001-123456789012.asia-southeast1.run.app.evil.com',
      'https://evil-ais-dev-samplepreview000000001-123456789012.asia-southeast1.run.app',
      'http://ais-dev-samplepreview000000001-123456789012.asia-southeast1.run.app',
      'https://ais-dev-samplepreview000000001-123456789012.asia-southeast1.run.app/path',
      'https://ais-dev-samplepreview000000001-123456789012.asia-southeast1.run.app:8443',
      'https://cbt.sekolah.example.test'
    ]) {
      assert.equal(
        isVerifiedAiStudioPreviewEnvironment({ nodeEnv: 'development', appUrl: fakeUrl }),
        false,
        `Fake/unrelated URL must not verify as Preview: ${fakeUrl}`
      );
      const policy = resolveFramingSecurityPolicy({ nodeEnv: 'development', appUrl: fakeUrl });
      assert.equal(policy.mode, 'local_dev');
      assert.equal(policy.xFrameOptionsHeader, 'SAMEORIGIN');
      assert.ok(policy.cspHeader.includes("frame-ancestors 'self';"));
    }

    // 5 & 6. Verified AI Studio Preview allows the two approved origins and omits X-Frame-Options
    for (const previewUrl of [validPreviewDevUrl, validPreviewPreUrl]) {
      assert.equal(isVerifiedAiStudioPreviewEnvironment({ nodeEnv: 'development', appUrl: previewUrl }), true);
      const previewPolicy = resolveFramingSecurityPolicy({
        nodeEnv: 'development',
        appUrl: previewUrl
      });
      assert.equal(previewPolicy.mode, 'ai_studio_preview');
      assert.equal(previewPolicy.xFrameOptionsHeader, null);
      assert.deepEqual(previewPolicy.additionalFrameAncestors, [
        'https://aistudio.google.com',
        'https://makersuite.google.com'
      ]);
      assert.ok(
        previewPolicy.cspHeader.includes(
          "frame-ancestors 'self' https://aistudio.google.com https://makersuite.google.com;"
        )
      );
      // 14. Existing CSP directives remain intact
      assert.ok(previewPolicy.cspHeader.includes("default-src 'self'"));
      assert.ok(previewPolicy.cspHeader.includes("script-src 'self' 'unsafe-inline' 'unsafe-eval'"));
      assert.ok(previewPolicy.cspHeader.includes("style-src 'self' 'unsafe-inline' https://fonts.googleapis.com"));
      assert.ok(previewPolicy.cspHeader.includes("font-src 'self' data: https://fonts.gstatic.com"));
      assert.ok(previewPolicy.cspHeader.includes("img-src 'self' data: blob:"));
      assert.ok(previewPolicy.cspHeader.includes("connect-src 'self' ws: wss:"));
      assert.ok(previewPolicy.cspHeader.includes("base-uri 'self'"));
      assert.ok(previewPolicy.cspHeader.includes("form-action 'self'"));
    }

    // Verified Preview with valid CSP_FRAME_ANCESTORS subset narrows allowed ancestors cleanly
    const previewSubset = resolveFramingSecurityPolicy({
      nodeEnv: 'development',
      appUrl: validPreviewDevUrl,
      cspFrameAncestors: 'https://aistudio.google.com'
    });
    assert.equal(previewSubset.xFrameOptionsHeader, null);
    assert.ok(previewSubset.cspHeader.includes("frame-ancestors 'self' https://aistudio.google.com;"));
    assert.ok(!previewSubset.cspHeader.includes('makersuite.google.com'));

    // Verified Preview with invalid/unapproved/injected CSP_FRAME_ANCESTORS fails closed
    for (const badConfig of [
      '*',
      'http://aistudio.google.com',
      'https://evil.example.com',
      'https://aistudio.google.com https://evil.example.com',
      'https://aistudio.google.com; script-src *'
    ]) {
      const failedClosed = resolveFramingSecurityPolicy({
        nodeEnv: 'development',
        appUrl: validPreviewDevUrl,
        cspFrameAncestors: badConfig
      });
      assert.equal(failedClosed.xFrameOptionsHeader, 'SAMEORIGIN', `Invalid CSP_FRAME_ANCESTORS must fail closed: ${badConfig}`);
      assert.ok(failedClosed.cspHeader.includes("frame-ancestors 'self';"));
    }
  });

  test('10. Phase 10.3 HTTP integration: actual Express response headers across production, local dev, and verified Preview', async () => {
    const fetchRawResponse = (
      port: number,
      reqPath: string,
      extraHeaders?: Record<string, string>
    ): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; rawHeaderNames: string[] }> =>
      new Promise((resolve, reject) => {
        const req = http.get(
          { host: '127.0.0.1', port, path: reqPath, headers: extraHeaders },
          (res) => {
            res.resume();
            res.on('end', () => {
              const rawHeaderNames: string[] = [];
              for (let i = 0; i < res.rawHeaders.length; i += 2) {
                rawHeaderNames.push(res.rawHeaders[i].toLowerCase());
              }
              resolve({
                statusCode: res.statusCode ?? 0,
                headers: res.headers,
                rawHeaderNames
              });
            });
          }
        );
        req.on('error', reject);
      });

    const validPreviewDevUrl = 'https://ais-dev-samplepreview000000001-123456789012.asia-southeast1.run.app';
    const env = createIsolatedTestEnv('p10_3_http_headers');
    cleanups.push(env.cleanup);

    // A) Production mode (even with Preview-like APP_URL + CSP_FRAME_ANCESTORS)
    const prodServer = await startServer({
      port: 0,
      host: '127.0.0.1',
      skipVite: true,
      attachProcessSignals: false,
      nodeEnv: 'production',
      appUrl: validPreviewDevUrl,
      cspFrameAncestors: 'https://aistudio.google.com'
    });
    try {
      const resp = await fetchRawResponse(prodServer.port, '/api/health', { 'X-Forwarded-Proto': 'https' });
      assert.equal(resp.statusCode, 200);
      assert.equal(resp.headers['x-frame-options'], 'SAMEORIGIN');
      assert.equal(resp.headers['x-content-type-options'], 'nosniff');
      assert.equal(resp.headers['referrer-policy'], 'strict-origin-when-cross-origin');
      assert.ok(String(resp.headers['permissions-policy']).includes('camera=()'));
      assert.equal(resp.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains');
      assert.equal(
        resp.rawHeaderNames.filter((n) => n === 'content-security-policy').length,
        1,
        'Express must emit exactly one Content-Security-Policy header'
      );
      const csp = String(resp.headers['content-security-policy'] || '');
      assert.ok(csp.includes("frame-ancestors 'self';"));
      assert.ok(!csp.includes('aistudio.google.com'));
      assert.ok(!csp.includes("'unsafe-eval'"));
    } finally {
      await prodServer.shutdown('TEST_PROD', false);
    }

    // B) Ordinary local development mode (even with CSP_FRAME_ANCESTORS set)
    const localServer = await startServer({
      port: 0,
      host: '127.0.0.1',
      skipVite: true,
      attachProcessSignals: false,
      nodeEnv: 'development',
      appUrl: 'http://localhost:3000',
      cspFrameAncestors: 'https://aistudio.google.com'
    });
    try {
      const resp = await fetchRawResponse(localServer.port, '/api/health');
      assert.equal(resp.statusCode, 200);
      assert.equal(resp.headers['x-frame-options'], 'SAMEORIGIN');
      assert.equal(resp.headers['strict-transport-security'], undefined);
      assert.equal(resp.rawHeaderNames.filter((n) => n === 'content-security-policy').length, 1);
      const csp = String(resp.headers['content-security-policy'] || '');
      assert.ok(csp.includes("frame-ancestors 'self';"));
      assert.ok(!csp.includes('aistudio.google.com'));
    } finally {
      await localServer.shutdown('TEST_LOCAL', false);
    }

    // C) Verified AI Studio Preview mode
    const previewServer = await startServer({
      port: 0,
      host: '127.0.0.1',
      skipVite: true,
      attachProcessSignals: false,
      nodeEnv: 'development',
      appUrl: validPreviewDevUrl,
      cspFrameAncestors: ''
    });
    try {
      const resp = await fetchRawResponse(previewServer.port, '/api/health', { 'X-Forwarded-Proto': 'https' });
      assert.equal(resp.statusCode, 200);
      assert.equal(resp.headers['x-frame-options'], undefined, 'Verified Preview must omit X-Frame-Options');
      assert.equal(resp.headers['x-content-type-options'], 'nosniff');
      assert.equal(resp.headers['referrer-policy'], 'strict-origin-when-cross-origin');
      assert.ok(String(resp.headers['permissions-policy']).includes('camera=()'));
      assert.equal(resp.headers['strict-transport-security'], 'max-age=31536000; includeSubDomains');
      assert.equal(
        resp.rawHeaderNames.filter((n) => n === 'content-security-policy').length,
        1,
        'Express must emit exactly one Content-Security-Policy header in Preview mode'
      );
      const csp = String(resp.headers['content-security-policy'] || '');
      assert.ok(
        csp.includes("frame-ancestors 'self' https://aistudio.google.com https://makersuite.google.com;")
      );
      assert.ok(csp.includes("default-src 'self'"));
      assert.ok(csp.includes("base-uri 'self'"));
      assert.ok(csp.includes("form-action 'self'"));
    } finally {
      await previewServer.shutdown('TEST_PREVIEW', false);
    }

    env.cleanup();
  });

  test('11. Phase 10.4: package-lock.json preserves complete cross-platform optional native bindings for Windows x64 and Linux x64', () => {
    const lock = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'package-lock.json'), 'utf-8')) as {
      lockfileVersion: number;
      packages: Record<
        string,
        {
          version?: string;
          resolved?: string;
          integrity?: string;
          optional?: boolean;
          inBundle?: boolean;
          os?: string[];
          cpu?: string[];
          optionalDependencies?: Record<string, string>;
        }
      >;
    };

    assert.equal(lock.lockfileVersion, 3, 'package-lock.json must use lockfileVersion 3');
    const pkgs = lock.packages || {};

    // Every non-bundled package entry must have resolved + integrity metadata
    const missingMetadata: string[] = [];
    const missingOptionalDeps: string[] = [];
    for (const [pkgPath, entry] of Object.entries(pkgs)) {
      if (!pkgPath) continue;
      if (!entry.inBundle && (!entry.resolved || !entry.integrity)) {
        missingMetadata.push(pkgPath);
      }
      if (entry.optionalDependencies) {
        for (const [optName, optVer] of Object.entries(entry.optionalDependencies)) {
          if (!pkgs[`node_modules/${optName}`]) {
            missingOptionalDeps.push(`${optName}@${optVer} (declared by ${pkgPath})`);
          }
        }
      }
    }

    assert.deepEqual(
      missingMetadata,
      [],
      `All non-bundled lockfile entries must have resolved & integrity URLs: ${missingMetadata.join(', ')}`
    );
    assert.deepEqual(
      missingOptionalDeps,
      [],
      `All optionalDependencies must be resolved in package-lock.json: ${missingOptionalDeps.join(', ')}`
    );

    // Explicitly verify critical Windows x64 (Laragon) and Linux x64 (Ubuntu/Mint) native bindings
    const requiredPlatformBindings: Array<{ key: string; os: string; cpu: string }> = [
      { key: 'node_modules/@rolldown/binding-win32-x64-msvc', os: 'win32', cpu: 'x64' },
      { key: 'node_modules/@rolldown/binding-linux-x64-gnu', os: 'linux', cpu: 'x64' },
      { key: 'node_modules/@tailwindcss/oxide-win32-x64-msvc', os: 'win32', cpu: 'x64' },
      { key: 'node_modules/@tailwindcss/oxide-linux-x64-gnu', os: 'linux', cpu: 'x64' },
      { key: 'node_modules/lightningcss-win32-x64-msvc', os: 'win32', cpu: 'x64' },
      { key: 'node_modules/lightningcss-linux-x64-gnu', os: 'linux', cpu: 'x64' },
      { key: 'node_modules/@typescript/typescript-win32-x64', os: 'win32', cpu: 'x64' },
      { key: 'node_modules/@typescript/typescript-linux-x64', os: 'linux', cpu: 'x64' },
      { key: 'node_modules/@esbuild/win32-x64', os: 'win32', cpu: 'x64' },
      { key: 'node_modules/@esbuild/linux-x64', os: 'linux', cpu: 'x64' }
    ];

    for (const binding of requiredPlatformBindings) {
      const entry = pkgs[binding.key];
      assert.ok(entry, `Missing required platform binding in package-lock.json: ${binding.key}`);
      assert.equal(entry.optional, true, `${binding.key} must remain optional: true`);
      assert.ok(entry.resolved && entry.resolved.startsWith('https://'), `${binding.key} must have HTTPS resolved URL`);
      assert.ok(entry.integrity && entry.integrity.startsWith('sha512-'), `${binding.key} must have SHA-512 integrity`);
      assert.ok(entry.os?.includes(binding.os), `${binding.key} must restrict os to ${binding.os}`);
      assert.ok(entry.cpu?.includes(binding.cpu), `${binding.key} must restrict cpu to ${binding.cpu}`);
    }
  });
});


