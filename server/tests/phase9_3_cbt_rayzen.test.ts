import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

// Isolated temp SQLite DB so production DB is never touched
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cbt-rayzen-p93-test-'));
const dbFile = path.join(tmpRoot, 'test_p93.db');
process.env.DATABASE_PATH = dbFile;
process.env.BACKUP_DIR = path.join(tmpRoot, 'backups');
process.env.SEED_DEMO_DATA = 'false';
process.env.NODE_ENV = 'test';

const { getDatabase, getDatabasePath, closeDatabase } = await import('../db/connection');
assert.equal(getDatabasePath(), dbFile, 'Safety guard failed: test DB must be isolated in os.tmpdir()');
const { runMigrations } = await import('../db/migrations');
const { hashPassword } = await import('../services/authService');
const { apiRouter } = await import('../routes/api');
const { PRODUCT_IDENTITY } = await import('../../shared/productIdentity');

let server: http.Server;
let baseUrl = '';
const tokens: Record<'admin' | 'operator' | 'guru' | 'pengawas' | 'peserta', string> = {
  admin: '',
  operator: '',
  guru: '',
  pengawas: '',
  peserta: ''
};
let adminUserId = 0;

async function apiFetch(
  endpoint: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

async function bootstrap() {
  runMigrations();
  const db = getDatabase();

  // Seed roles, school profile (preserving SMK AL IHSAN KRIAN & NPSN 69990338), and 5 role accounts
  db.exec(`
    INSERT OR IGNORE INTO roles (id, name, display_name) VALUES
      (1, 'admin', 'Administrator'),
      (2, 'operator', 'Operator'),
      (3, 'guru', 'Guru'),
      (4, 'pengawas', 'Pengawas'),
      (5, 'peserta', 'Peserta Didik');

    INSERT OR REPLACE INTO school_settings (
      id, school_name, npsn, address, headmaster, academic_year, semester, timezone, logo_url, phone, email,
      application_name, application_short_name, education_level
    ) VALUES (
      1, 'SMK AL IHSAN KRIAN', '69990338', 'Jl. Raya Krian No. 45', 'Kepala Sekolah',
      '2026/2027', 'Ganjil', 'Asia/Jakarta', '/logo-smk.png', '(031) 8971234', 'info@smkalihsan-krian.sch.id',
      'CBT RAYZEN', 'CBT RAYZEN', 'SMK'
    );
  `);

  const { hash: pwHash, salt: pwSalt } = hashPassword('Rayzen#2026!');
  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active, must_change_password)
    VALUES (?, ?, ?, ?, ?, 1, 0)
  `);

  adminUserId = Number(insertUser.run('admin_p93', pwHash, pwSalt, 'Admin Rayzen', 1).lastInsertRowid);
  insertUser.run('op_p93', pwHash, pwSalt, 'Operator Rayzen', 2);
  insertUser.run('guru_p93', pwHash, pwSalt, 'Guru Rayzen', 3);
  insertUser.run('pengawas_p93', pwHash, pwSalt, 'Pengawas Rayzen', 4);
  insertUser.run('siswa_p93', pwHash, pwSalt, 'Siswa Rayzen', 5);

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', apiRouter);
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind port');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const logins: Array<[keyof typeof tokens, string]> = [
    ['admin', 'admin_p93'],
    ['operator', 'op_p93'],
    ['guru', 'guru_p93'],
    ['pengawas', 'pengawas_p93'],
    ['peserta', 'siswa_p93']
  ];
  for (const [role, username] of logins) {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username, password: 'Rayzen#2026!' }
    });
    assert.equal(res.status, 200, `Login failed for ${username}`);
    tokens[role] = res.body.token;
  }
}

await bootstrap();

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  closeDatabase();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('Phase 9.3 — CBT RAYZEN Rebranding, Themes, Admin-Only Promo, Licensing & Integrity', () => {
  test('1. Centralized CBT RAYZEN & ZENPRO product identity endpoints and Maher Zen copyright', async () => {
    const idRes = await apiFetch('/api/product-identity');
    assert.equal(idRes.status, 200);
    assert.equal(idRes.body.productName, 'CBT RAYZEN');
    assert.equal(idRes.body.brandName, 'ZENPRO for Education');
    assert.equal(idRes.body.creator, 'Maher Zen');
    assert.equal(idRes.body.copyrightHolder, 'Maher Zen');
    assert.equal(idRes.body.copyrightNotice, '© 2026 Maher Zen. All Rights Reserved.');
    assert.equal(idRes.body.productVersion, '1.0.0');
    assert.equal(idRes.body.productReleaseLabel, 'CBT RAYZEN v1.0.0');
    assert.equal(idRes.body.internalVersion, '9.3.0');

    // Verify official Phase 9.4 ZENPRO WhatsApp default & no fabricated email / payment defaults
    assert.equal(idRes.body.contact.officialWhatsapp, '0895327630045');
    assert.equal(idRes.body.contact.officialEmail, '');
    assert.equal(idRes.body.contact.donationAccountNumber, '');
    assert.equal(idRes.body.contact.donationQrisUrl, '');
    assert.equal(idRes.body.contact.donationEnabled, false);

    // Setup status & System info expose CBT RAYZEN metadata & schema v13
    const setupRes = await apiFetch('/api/setup/status');
    assert.equal(setupRes.status, 200);
    assert.equal(setupRes.body.productReleaseLabel, 'CBT RAYZEN v1.0.0');
    assert.equal(setupRes.body.schoolName, 'SMK AL IHSAN KRIAN');

    const sysRes = await apiFetch('/api/system/info', { token: tokens.admin });
    assert.equal(sysRes.status, 200);
    assert.equal(sysRes.body.appVersion, '9.3.0');
    assert.equal(sysRes.body.productVersion, '1.0.0');
    assert.equal(sysRes.body.schemaVersion, 13);
    assert.equal(sysRes.body.schemaCompatible, true);
    assert.equal(sysRes.body.dbIntegrity, 'ok');
  });

  test('2. Three Theme Modes (LIGHT / DIM / DARK) with strict per-user account persistence & isolation', async () => {
    // Admin updates to DARK
    const adminSet = await apiFetch('/api/preferences/theme', {
      method: 'PUT',
      token: tokens.admin,
      body: { theme: 'dark' }
    });
    assert.equal(adminSet.status, 200);
    assert.equal(adminSet.body.theme, 'dark');

    // Guru updates to DIM
    const guruSet = await apiFetch('/api/preferences/theme', {
      method: 'PUT',
      token: tokens.guru,
      body: { theme: 'dim' }
    });
    assert.equal(guruSet.status, 200);
    assert.equal(guruSet.body.theme, 'dim');

    // Siswa remains on default LIGHT (unaffected by Admin DARK or Guru DIM)
    const siswaGet = await apiFetch('/api/preferences/theme', { token: tokens.peserta });
    assert.equal(siswaGet.status, 200);
    assert.equal(siswaGet.body.theme, 'light');

    // Invalid theme rejected with 400
    const badTheme = await apiFetch('/api/preferences/theme', {
      method: 'PUT',
      token: tokens.admin,
      body: { theme: 'neon-pink' }
    });
    assert.equal(badTheme.status, 400);

    // Re-login as Admin & Guru confirms persisted per-user preference in auth payload
    const adminRelogin = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin_p93', password: 'Rayzen#2026!' }
    });
    assert.equal(adminRelogin.status, 200);
    assert.equal(adminRelogin.body.user.themePreference, 'dark');
    tokens.admin = adminRelogin.body.token;

    const guruRelogin = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username: 'guru_p93', password: 'Rayzen#2026!' }
    });
    assert.equal(guruRelogin.status, 200);
    assert.equal(guruRelogin.body.user.themePreference, 'dim');
    tokens.guru = guruRelogin.body.token;
  });

  test('3. Admin-Only Promotional Popup RBAC enforcement (403 for Guru, Siswa, Operator, Pengawas)', async () => {
    const forbiddenRoles: Array<keyof typeof tokens> = ['operator', 'guru', 'pengawas', 'peserta'];
    for (const role of forbiddenRoles) {
      const activeRes = await apiFetch('/api/admin/promotion/active', { token: tokens[role] });
      assert.equal(activeRes.status, 403, `Expected 403 on /active for ${role}`);

      const ackRes = await apiFetch('/api/admin/promotion/ack', {
        method: 'POST',
        token: tokens[role],
        body: { action: 'SHOWN' }
      });
      assert.equal(ackRes.status, 403, `Expected 403 on /ack for ${role}`);

      const cfgRes = await apiFetch('/api/admin/promotion/config', { token: tokens[role] });
      assert.equal(cfgRes.status, 403, `Expected 403 on /config for ${role}`);

      const contactRes = await apiFetch('/api/admin/zenpro-contact', { token: tokens[role] });
      assert.equal(contactRes.status, 403, `Expected 403 on /zenpro-contact for ${role}`);
    }
  });

  test('4. Admin-Only Promotional Popup 60-minute server-side cooldown & configuration validation', async () => {
    // Initially eligible for Admin
    const firstCheck = await apiFetch('/api/admin/promotion/active', { token: tokens.admin });
    assert.equal(firstCheck.status, 200);
    assert.equal(firstCheck.body.shouldShow, true);
    assert.ok(firstCheck.body.promotion?.title);
    assert.ok(firstCheck.body.cooldownMinutes >= 60);

    // Acknowledge shown
    const ackRes = await apiFetch('/api/admin/promotion/ack', {
      method: 'POST',
      token: tokens.admin,
      body: { action: 'SHOWN' }
    });
    assert.equal(ackRes.status, 200);

    // Immediate re-check (simulating reload / menu switch / re-login within 60 min) must NOT show
    const secondCheck = await apiFetch('/api/admin/promotion/active', { token: tokens.admin });
    assert.equal(secondCheck.status, 200);
    assert.equal(secondCheck.body.shouldShow, false);
    assert.equal(secondCheck.body.reason, 'COOLDOWN_ACTIVE');
    assert.ok(secondCheck.body.nextEligibleAt);

    // Simulate 61 minutes elapsed in DB -> becomes eligible again
    const db = getDatabase();
    const pastIso = new Date(Date.now() - 61 * 60 * 1000).toISOString();
    db.prepare(`UPDATE admin_promotion_impressions SET last_shown_at = ? WHERE user_id = ?`).run(pastIso, adminUserId);

    const thirdCheck = await apiFetch('/api/admin/promotion/active', { token: tokens.admin });
    assert.equal(thirdCheck.status, 200);
    assert.equal(thirdCheck.body.shouldShow, true);
    assert.equal(thirdCheck.body.promotion?.isPermanent, true);

    // Phase 9.5: legacy /admin/promotion/config endpoint is permanently disabled (HTTP 410 Gone for Admin)
    const legacyPromoPut = await apiFetch('/api/admin/promotion/config', {
      method: 'PUT',
      token: tokens.admin,
      body: {
        enabled: false,
        title: 'Attempted Override',
        message: 'Should be rejected permanently'
      }
    });
    assert.equal(legacyPromoPut.status, 410);
    assert.equal(legacyPromoPut.body.permanent, true);
  });

  test('5. Official ZENPRO Contact is permanently immutable (HTTP 410 on legacy PUT, no fabricated data)', async () => {
    const legacyContactPut = await apiFetch('/api/admin/zenpro-contact', {
      method: 'PUT',
      token: tokens.admin,
      body: {
        officialWebsite: 'https://override.example.org',
        officialWhatsapp: '081111111111'
      }
    });
    assert.equal(legacyContactPut.status, 410);
    assert.equal(legacyContactPut.body.permanent, true);

    const publicId = await apiFetch('/api/product-identity');
    assert.equal(publicId.status, 200);
    assert.equal(publicId.body.contact.officialWhatsapp, '0895327630045');
    assert.equal(publicId.body.contact.officialWebsite, '');
    assert.equal(publicId.body.contact.officialEmail, '');
    assert.equal(publicId.body.contact.donationEnabled, false);
  });

  test('6. Official LICENSE, COPYRIGHT, docs presence & SQLite integrity', () => {
    const rootDir = path.resolve(import.meta.dirname, '..', '..');
    const licenseText = fs.readFileSync(path.join(rootDir, 'LICENSE'), 'utf-8');
    const copyrightText = fs.readFileSync(path.join(rootDir, 'COPYRIGHT'), 'utf-8');

    assert.match(licenseText, /ZENPRO EDUCATION LICENSE/);
    assert.match(licenseText, /© 2026 Maher Zen\. All Rights Reserved\./);
    assert.match(licenseText, /NOT an Open Source Initiative/i);
    assert.match(copyrightText, /CBT RAYZEN/);
    assert.match(copyrightText, /© 2026 Maher Zen\. All Rights Reserved\./);

    for (const docRel of [
      'docs/ZENPRO_EDUCATION_LICENSE.md',
      'docs/PRODUCT_REBRANDING_MIGRATION.md',
      'docs/RELEASE_INTEGRITY.md',
      'docs/LOAD_TESTING_GUIDE.md',
      'CHANGELOG.md',
      'public/manifest.json'
    ]) {
      assert.ok(fs.existsSync(path.join(rootDir, docRel)), `Missing required file: ${docRel}`);
    }

    // Verify SQLite integrity & foreign keys
    const db = getDatabase();
    const integrity = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    assert.equal(integrity.integrity_check, 'ok');
    const fk = db.prepare('PRAGMA foreign_key_check').all();
    assert.equal(fk.length, 0);
    assert.equal(PRODUCT_IDENTITY.copyrightNotice, '© 2026 Maher Zen. All Rights Reserved.');
  });
});
