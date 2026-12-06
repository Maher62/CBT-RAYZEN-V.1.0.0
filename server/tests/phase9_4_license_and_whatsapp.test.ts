import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

// Strictly isolated temp SQLite DB so production data/tka_smk_pro.db is NEVER touched
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cbt-rayzen-p94-test-'));
const dbFile = path.join(tmpRoot, 'test_p94.db');
process.env.DATABASE_PATH = dbFile;
process.env.BACKUP_DIR = path.join(tmpRoot, 'backups');
process.env.SEED_DEMO_DATA = 'false';
process.env.NODE_ENV = 'test';

const { getDatabase, getDatabasePath, closeDatabase } = await import('../db/connection');
assert.equal(getDatabasePath(), dbFile, 'Safety guard failed: test DB must be isolated in os.tmpdir()');
const { runMigrations } = await import('../db/migrations');
const { hashPassword } = await import('../services/authService');
const { apiRouter } = await import('../routes/api');
const {
  PRODUCT_IDENTITY,
  DEFAULT_ZENPRO_WHATSAPP_NUMBER,
  DEFAULT_ZENPRO_WHATSAPP_MESSAGE,
  normalizeWhatsappNumber,
  buildZenproWhatsappUrl
} = await import('../../shared/productIdentity');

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

  const { hash: pwHash, salt: pwSalt } = hashPassword('RayzenP94#2026!');
  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active, must_change_password)
    VALUES (?, ?, ?, ?, ?, 1, 0)
  `);

  adminUserId = Number(insertUser.run('admin_p94', pwHash, pwSalt, 'Admin Rayzen P94', 1).lastInsertRowid);
  insertUser.run('op_p94', pwHash, pwSalt, 'Operator P94', 2);
  insertUser.run('guru_p94', pwHash, pwSalt, 'Guru P94', 3);
  insertUser.run('pengawas_p94', pwHash, pwSalt, 'Pengawas P94', 4);
  insertUser.run('siswa_p94', pwHash, pwSalt, 'Siswa P94', 5);

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', apiRouter);
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const logins: Array<[keyof typeof tokens, string]> = [
    ['admin', 'admin_p94'],
    ['operator', 'op_p94'],
    ['guru', 'guru_p94'],
    ['pengawas', 'pengawas_p94'],
    ['peserta', 'siswa_p94']
  ];
  for (const [role, username] of logins) {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username, password: 'RayzenP94#2026!' }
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

describe('Phase 9.4 — ZENPRO Education License v1.1 & Official WhatsApp Contact Integration', () => {
  test('1. Pure WhatsApp normalization & official wa.me URL builder unit tests', () => {
    assert.equal(DEFAULT_ZENPRO_WHATSAPP_NUMBER, '0895327630045');

    // Default Indonesian local number -> 62895327630045
    const localNorm = normalizeWhatsappNumber('0895327630045');
    assert.deepEqual(localNorm, {
      display: '0895327630045',
      international: '62895327630045'
    });

    // Exact official wa.me URL with encoded inquiry message
    const expectedUrl =
      'https://wa.me/62895327630045?text=Halo%20ZENPRO%2C%20saya%20ingin%20bertanya%20mengenai%20aplikasi%20CBT%20RAYZEN.';
    assert.equal(buildZenproWhatsappUrl('0895327630045'), expectedUrl);
    assert.equal(
      buildZenproWhatsappUrl('0895327630045', DEFAULT_ZENPRO_WHATSAPP_MESSAGE),
      expectedUrl
    );

    // Formatted international numbers
    assert.deepEqual(normalizeWhatsappNumber('+62 895-3276-30045'), {
      display: '+62 895-3276-30045',
      international: '62895327630045'
    });
    assert.deepEqual(normalizeWhatsappNumber('62895327630045'), {
      display: '62895327630045',
      international: '62895327630045'
    });
    assert.equal(buildZenproWhatsappUrl('+62 895-3276-30045'), expectedUrl);

    // Invalid inputs MUST return null (never produce broken or injectable URLs)
    for (const bad of [
      '',
      '   ',
      null,
      undefined,
      '12345',
      '001234567890',
      '0895-abc-1234',
      'javascript:alert(1)',
      '62+895327630045',
      '089532763004599999999'
    ]) {
      assert.equal(normalizeWhatsappNumber(bad), null, `Expected invalid for ${String(bad)}`);
      assert.equal(buildZenproWhatsappUrl(bad), null, `Expected null URL for ${String(bad)}`);
    }
  });

  test('2. Product identity stays CBT RAYZEN v1.0.0 while License updates to Version 1.1 (2026)', async () => {
    assert.equal(PRODUCT_IDENTITY.productName, 'CBT RAYZEN');
    assert.equal(PRODUCT_IDENTITY.brandName, 'ZENPRO for Education');
    assert.equal(PRODUCT_IDENTITY.creator, 'Maher Zen');
    assert.equal(PRODUCT_IDENTITY.copyrightHolder, 'Maher Zen');
    assert.equal(PRODUCT_IDENTITY.copyrightNotice, '© 2026 Maher Zen. All Rights Reserved.');
    assert.equal(PRODUCT_IDENTITY.productVersion, '1.0.0');
    assert.equal(PRODUCT_IDENTITY.productReleaseLabel, 'CBT RAYZEN v1.0.0');
    assert.equal(PRODUCT_IDENTITY.licenseVersion, '1.1');

    const res = await apiFetch('/api/product-identity');
    assert.equal(res.status, 200);
    assert.equal(res.body.productVersion, '1.0.0');
    assert.equal(res.body.productReleaseLabel, 'CBT RAYZEN v1.0.0');
    assert.equal(res.body.licenseVersion, '1.1');
    assert.equal(res.body.contact.officialWhatsapp, '0895327630045');
    assert.equal(res.body.contact.officialWhatsappInternational, '62895327630045');
    assert.equal(
      res.body.contact.officialWhatsappUrl,
      'https://wa.me/62895327630045?text=Halo%20ZENPRO%2C%20saya%20ingin%20bertanya%20mengenai%20aplikasi%20CBT%20RAYZEN.'
    );

    // No fabricated website, email, bank account, or QRIS
    assert.equal(res.body.contact.officialWebsite, '');
    assert.equal(res.body.contact.officialEmail, '');
    assert.equal(res.body.contact.donationAccountNumber, '');
    assert.equal(res.body.contact.donationQrisUrl, '');
    assert.equal(res.body.contact.donationEnabled, false);
  });

  test('3. License v1.1, COPYRIGHT, README & THIRD_PARTY_LICENSES document compliance audit', () => {
    const rootDir = path.resolve(import.meta.dirname, '..', '..');
    const licenseText = fs.readFileSync(path.join(rootDir, 'LICENSE'), 'utf-8');
    const copyrightText = fs.readFileSync(path.join(rootDir, 'COPYRIGHT'), 'utf-8');
    const licenseDocText = fs.readFileSync(
      path.join(rootDir, 'docs', 'ZENPRO_EDUCATION_LICENSE.md'),
      'utf-8'
    );
    const thirdPartyText = fs.readFileSync(
      path.join(rootDir, 'docs', 'THIRD_PARTY_LICENSES.md'),
      'utf-8'
    );
    const readmeText = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf-8');

    // Canonical License v1.1 requirements
    assert.match(licenseText, /ZENPRO EDUCATION LICENSE/);
    assert.match(licenseText, /Version 1\.1 \(2026\)/);
    assert.match(licenseText, /CUSTOM PROPRIETARY EDUCATIONAL LICENSE/i);
    assert.match(licenseText, /NOT an Open Source Initiative|NOT.*OSI/i);
    assert.match(licenseText, /MIT/);
    assert.match(licenseText, /Apache(?: License)?[\s-]2\.0/i);
    assert.match(licenseText, /GPL/);
    assert.match(licenseText, /BSD/);
    assert.match(licenseText, /© 2026 Maher Zen\. All Rights Reserved\./);
    assert.match(licenseText, /Foundation|Yayasan/i);
    assert.match(licenseText, /IT Technicians|Service Providers/i);
    assert.match(licenseText, /Law No\. 27 of 2022|UU Nomor 27 Tahun 2022/i);
    assert.match(licenseText, /To the maximum extent permitted by applicable law/i);
    assert.match(licenseText, /thirty \(30\) calendar days|30 calendar days|30 hari/i);
    assert.match(licenseText, /Republic of Indonesia|Republik Indonesia/i);
    assert.match(licenseText, /has\s+NOT\s+been\s+formally\s+reviewed,\s+endorsed,\s+or\s+certified\s+by\s+independent\s+legal\s+counsel/i);
    assert.match(licenseText, /0895327630045/);

    // Bilingual doc & COPYRIGHT & README sync
    assert.match(licenseDocText, /Version 1\.1 \(2026\)/);
    assert.match(licenseDocText, /UU Nomor 27 Tahun 2022/);
    assert.match(licenseDocText, /0895327630045/);
    assert.match(copyrightText, /Version 1\.1 \(2026\)/);
    assert.match(copyrightText, /© 2026 Maher Zen\. All Rights Reserved\./);
    assert.match(copyrightText, /UU Nomor 27 Tahun 2022/);
    assert.match(readmeText, /CBT RAYZEN v1\.0\.0/);
    assert.match(readmeText, /Version 1\.1 \(2026\)/);
    assert.match(readmeText, /0895327630045/);
    assert.match(readmeText, /THIRD_PARTY_LICENSES\.md/);

    // Third-party SPDX inventory accurately lists direct non-MIT licenses from package.json
    assert.match(thirdPartyText, /BSD-2-Clause/);
    assert.match(thirdPartyText, /Apache-2\.0/);
    assert.match(thirdPartyText, /ISC/);
    assert.match(thirdPartyText, /dotenv/);
    assert.match(thirdPartyText, /mammoth/);
    assert.match(thirdPartyText, /lucide-react/);
    assert.match(thirdPartyText, /xlsx/);
    assert.match(thirdPartyText, /typescript/);
  });

  test('4. Admin promo endpoint includes live ZENPRO WhatsApp contact and enforces 60-min cooldown & RBAC', async () => {
    // Non-admin roles MUST receive HTTP 403 on all promo and contact admin endpoints
    for (const role of ['operator', 'guru', 'pengawas', 'peserta'] as const) {
      const promoActive = await apiFetch('/api/admin/promotion/active', { token: tokens[role] });
      assert.equal(promoActive.status, 403, `Expected 403 on /promotion/active for ${role}`);

      const contactGet = await apiFetch('/api/admin/zenpro-contact', { token: tokens[role] });
      assert.equal(contactGet.status, 403, `Expected 403 on GET /zenpro-contact for ${role}`);

      const contactPut = await apiFetch('/api/admin/zenpro-contact', {
        method: 'PUT',
        token: tokens[role],
        body: { officialWhatsapp: '081234567890' }
      });
      assert.equal(contactPut.status, 403, `Expected 403 on PUT /zenpro-contact for ${role}`);
    }

    // Admin active promotion payload carries live official WhatsApp contact
    const active = await apiFetch('/api/admin/promotion/active', { token: tokens.admin });
    assert.equal(active.status, 200);
    assert.equal(active.body.shouldShow, true);
    assert.equal(active.body.contact.brandName, 'ZENPRO for Education');
    assert.equal(active.body.contact.officialWhatsapp, '0895327630045');
    assert.equal(active.body.contact.officialWhatsappInternational, '62895327630045');
    assert.equal(
      active.body.contact.officialWhatsappUrl,
      'https://wa.me/62895327630045?text=Halo%20ZENPRO%2C%20saya%20ingin%20bertanya%20mengenai%20aplikasi%20CBT%20RAYZEN.'
    );

    // Acknowledge shown -> immediate reload/re-check MUST stay suppressed under 60-min cooldown
    const ack = await apiFetch('/api/admin/promotion/ack', {
      method: 'POST',
      token: tokens.admin,
      body: { action: 'SHOWN' }
    });
    assert.equal(ack.status, 200);

    const second = await apiFetch('/api/admin/promotion/active', { token: tokens.admin });
    assert.equal(second.status, 200);
    assert.equal(second.body.shouldShow, false);
    assert.equal(second.body.reason, 'COOLDOWN_ACTIVE');
  });

  test('5. Phase 9.5 immutability: legacy WhatsApp PUT returns 410 Gone and official contact stays 0895327630045', async () => {
    const attemptUpdate = await apiFetch('/api/admin/zenpro-contact', {
      method: 'PUT',
      token: tokens.admin,
      body: { officialWhatsapp: '+62 812-3456-7890' }
    });
    assert.equal(attemptUpdate.status, 410);
    assert.equal(attemptUpdate.body.permanent, true);

    const afterAttempt = await apiFetch('/api/product-identity');
    assert.equal(afterAttempt.body.contact.officialWhatsapp, '0895327630045');
    assert.equal(afterAttempt.body.contact.officialWhatsappInternational, '62895327630045');

    // Expire cooldown in test DB and verify promo endpoint still returns permanent official number
    const db = getDatabase();
    db.prepare(`UPDATE admin_promotion_impressions SET last_shown_at = ? WHERE user_id = ?`).run(
      new Date(Date.now() - 65 * 60 * 1000).toISOString(),
      adminUserId
    );
    const promoAgain = await apiFetch('/api/admin/promotion/active', { token: tokens.admin });
    assert.equal(promoAgain.status, 200);
    assert.equal(promoAgain.body.shouldShow, true);
    assert.equal(promoAgain.body.contact.officialWhatsapp, '0895327630045');
  });

  test('6. School profile isolation & SQLite schema v13 integrity check', () => {
    const db = getDatabase();
    const school = db
      .prepare('SELECT school_name, npsn FROM school_settings WHERE id = 1')
      .get() as { school_name: string; npsn: string };
    assert.equal(school.school_name, 'SMK AL IHSAN KRIAN');
    assert.equal(school.npsn, '69990338');

    const schemaRow = db
      .prepare('SELECT MAX(version) AS max_version FROM migrations')
      .get() as { max_version: number };
    assert.equal(schemaRow.max_version, 13);

    const integrity = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    assert.equal(integrity.integrity_check, 'ok');
    const fk = db.prepare('PRAGMA foreign_key_check').all();
    assert.equal(fk.length, 0);
  });
});
