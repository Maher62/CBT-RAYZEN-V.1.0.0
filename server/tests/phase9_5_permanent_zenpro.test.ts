import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

// Strictly isolated temp SQLite DB so production data/tka_smk_pro.db is NEVER touched
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cbt-rayzen-p95-test-'));
const dbFile = path.join(tmpRoot, 'test_p95.db');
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
  OFFICIAL_ZENPRO_WHATSAPP_LOCAL,
  OFFICIAL_ZENPRO_WHATSAPP_INTERNATIONAL,
  OFFICIAL_ZENPRO_WHATSAPP_URL,
  ZENPRO_OFFICIAL_CONTACT,
  ZENPRO_PERMANENT_POPUP_CONTENT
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

  const { hash: pwHash, salt: pwSalt } = hashPassword('RayzenP95#2026!');
  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active, must_change_password)
    VALUES (?, ?, ?, ?, ?, 1, 0)
  `);

  adminUserId = Number(insertUser.run('admin_p95', pwHash, pwSalt, 'Admin Rayzen P95', 1).lastInsertRowid);
  insertUser.run('op_p95', pwHash, pwSalt, 'Operator P95', 2);
  insertUser.run('guru_p95', pwHash, pwSalt, 'Guru P95', 3);
  insertUser.run('pengawas_p95', pwHash, pwSalt, 'Pengawas P95', 4);
  insertUser.run('siswa_p95', pwHash, pwSalt, 'Siswa P95', 5);

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', apiRouter);
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const logins: Array<[keyof typeof tokens, string]> = [
    ['admin', 'admin_p95'],
    ['operator', 'op_p95'],
    ['guru', 'guru_p95'],
    ['pengawas', 'pengawas_p95'],
    ['peserta', 'siswa_p95']
  ];
  for (const [role, username] of logins) {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username, password: 'RayzenP95#2026!' }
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

describe('Phase 9.5 — Permanent ZENPRO Identity, Heartfelt Voluntary Donation & Admin Cleanup', () => {
  test('1. Immutable source-code constants lock CBT RAYZEN v1.0.0, WhatsApp 0895327630045, and heartfelt donation copy', () => {
    assert.equal(Object.isFrozen(PRODUCT_IDENTITY), true);
    assert.equal(Object.isFrozen(ZENPRO_OFFICIAL_CONTACT), true);
    assert.equal(Object.isFrozen(ZENPRO_PERMANENT_POPUP_CONTENT), true);
    assert.equal(Object.isFrozen(ZENPRO_PERMANENT_POPUP_CONTENT.paragraphs), true);

    assert.equal(PRODUCT_IDENTITY.productName, 'CBT RAYZEN');
    assert.equal(PRODUCT_IDENTITY.productVersion, '1.0.0');
    assert.equal(PRODUCT_IDENTITY.productReleaseLabel, 'CBT RAYZEN v1.0.0');
    assert.equal(PRODUCT_IDENTITY.brandName, 'ZENPRO for Education');
    assert.equal(PRODUCT_IDENTITY.creator, 'Maher Zen');
    assert.equal(PRODUCT_IDENTITY.copyrightNotice, '© 2026 Maher Zen. All Rights Reserved.');
    assert.equal(PRODUCT_IDENTITY.licenseVersion, '1.1');

    assert.equal(OFFICIAL_ZENPRO_WHATSAPP_LOCAL, '0895327630045');
    assert.equal(OFFICIAL_ZENPRO_WHATSAPP_INTERNATIONAL, '62895327630045');
    assert.equal(
      OFFICIAL_ZENPRO_WHATSAPP_URL,
      'https://wa.me/62895327630045?text=Halo%20ZENPRO%2C%20saya%20ingin%20bertanya%20mengenai%20aplikasi%20CBT%20RAYZEN.'
    );
    assert.equal(ZENPRO_OFFICIAL_CONTACT.officialWhatsapp, '0895327630045');
    assert.equal(ZENPRO_OFFICIAL_CONTACT.officialWhatsappUrl, OFFICIAL_ZENPRO_WHATSAPP_URL);
    assert.equal(ZENPRO_OFFICIAL_CONTACT.isPermanent, true);

    assert.equal(ZENPRO_PERMANENT_POPUP_CONTENT.title, 'Berbagi Kebaikan, Menguatkan Pendidikan');
    assert.equal(
      ZENPRO_PERMANENT_POPUP_CONTENT.leadStatement,
      'Pendidikan yang baik seharusnya dapat dijangkau oleh siapa saja.'
    );
    assert.equal(
      ZENPRO_PERMANENT_POPUP_CONTENT.highlightQuote,
      'Kami tidak ingin teknologi pendidikan hanya menjadi milik mereka yang mampu membayar mahal. Kami ingin teknologi ini juga membawa manfaat bagi mereka yang membutuhkan.'
    );
    assert.equal(ZENPRO_PERMANENT_POPUP_CONTENT.cooldownMinutes, 60);
  });

  test('2. Permanent popup is strictly Admin-only (403 for all other roles) and enforces 60-min server cooldown', async () => {
    for (const role of ['operator', 'guru', 'pengawas', 'peserta'] as const) {
      const activeRes = await apiFetch('/api/admin/promotion/active', { token: tokens[role] });
      assert.equal(activeRes.status, 403, `Expected 403 on /promotion/active for ${role}`);

      const ackRes = await apiFetch('/api/admin/promotion/ack', {
        method: 'POST',
        token: tokens[role],
        body: { action: 'SHOWN' }
      });
      assert.equal(ackRes.status, 403, `Expected 403 on /promotion/ack for ${role}`);
    }

    // Eligible on first Admin login
    const first = await apiFetch('/api/admin/promotion/active', { token: tokens.admin });
    assert.equal(first.status, 200);
    assert.equal(first.body.shouldShow, true);
    assert.equal(first.body.cooldownMinutes, 60);
    assert.equal(first.body.promotion.title, 'Berbagi Kebaikan, Menguatkan Pendidikan');
    assert.equal(first.body.promotion.isPermanent, true);
    assert.equal(first.body.contact.officialWhatsapp, '0895327630045');
    assert.equal(first.body.contact.officialWhatsappUrl, OFFICIAL_ZENPRO_WHATSAPP_URL);

    // Acknowledge SHOWN -> immediate reload stays suppressed under 60-minute cooldown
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
    assert.ok(second.body.remainingCooldownSeconds > 3500);
  });

  test('3. Legacy mutable Admin config endpoints are permanently disabled (410 Gone for Admin, 403 for non-admin)', async () => {
    const legacyPaths = ['/api/admin/promotion/config', '/api/admin/zenpro-contact'];

    for (const endpoint of legacyPaths) {
      // Non-admin roles receive HTTP 403
      for (const role of ['operator', 'guru', 'pengawas', 'peserta'] as const) {
        const getRes = await apiFetch(endpoint, { method: 'GET', token: tokens[role] });
        assert.equal(getRes.status, 403, `Expected 403 on GET ${endpoint} for ${role}`);
        const putRes = await apiFetch(endpoint, {
          method: 'PUT',
          token: tokens[role],
          body: { officialWhatsapp: '081111111111' }
        });
        assert.equal(putRes.status, 403, `Expected 403 on PUT ${endpoint} for ${role}`);
      }

      // Admin receives HTTP 410 Gone across GET/PUT/POST/DELETE
      for (const method of ['GET', 'PUT', 'POST', 'DELETE']) {
        const res = await apiFetch(endpoint, {
          method,
          token: tokens.admin,
          body: method === 'GET' || method === 'DELETE' ? undefined : { title: 'Tamper', officialWhatsapp: '080000000000' }
        });
        assert.equal(res.status, 410, `Expected 410 Gone on ${method} ${endpoint} for admin`);
        assert.equal(res.body.permanent, true);
        assert.equal(res.body.code, 'ZENPRO_IDENTITY_IMMUTABLE');
      }
    }
  });

  test('4. Runtime API ignores legacy DB promo/contact tables even if directly modified in SQLite', async () => {
    const db = getDatabase();
    // Simulate direct tampering of legacy tables in SQLite
    db.prepare(`
      UPDATE admin_promotion_settings
      SET enabled = 0, title = 'HACKED TITLE', message = 'HACKED MESSAGE', cooldown_minutes = 999
      WHERE id = 1
    `).run();
    db.prepare(`
      UPDATE zenpro_contact_settings
      SET official_whatsapp = '089999999999',
          official_email = 'fake@example.com',
          website_url = 'https://fake.example.com',
          donation_enabled = 1,
          donation_account_number = '999999999'
      WHERE id = 1
    `).run();

    // Expire impression cooldown to inspect live active popup payload
    db.prepare(`UPDATE admin_promotion_impressions SET last_shown_at = ? WHERE user_id = ?`).run(
      new Date(Date.now() - 65 * 60 * 1000).toISOString(),
      adminUserId
    );

    const idRes = await apiFetch('/api/product-identity');
    assert.equal(idRes.status, 200);
    assert.equal(idRes.body.contact.officialWhatsapp, '0895327630045');
    assert.equal(idRes.body.contact.officialWhatsappUrl, OFFICIAL_ZENPRO_WHATSAPP_URL);
    assert.equal(idRes.body.contact.officialEmail, '');
    assert.equal(idRes.body.contact.officialWebsite, '');
    assert.equal(idRes.body.contact.donationEnabled, false);
    assert.equal(idRes.body.contact.donationAccountNumber, '');
    assert.equal(idRes.body.contact.donationQrisUrl, '');
    assert.equal(idRes.body.permanentMessage.title, 'Berbagi Kebaikan, Menguatkan Pendidikan');

    const promoRes = await apiFetch('/api/admin/promotion/active', { token: tokens.admin });
    assert.equal(promoRes.status, 200);
    assert.equal(promoRes.body.shouldShow, true);
    assert.equal(promoRes.body.cooldownMinutes, 60);
    assert.equal(promoRes.body.promotion.title, 'Berbagi Kebaikan, Menguatkan Pendidikan');
    assert.equal(promoRes.body.contact.officialWhatsapp, '0895327630045');
  });

  test('5. Admin promo editor view, sidebar menu, and routing are completely removed; school data intact', () => {
    const rootDir = path.resolve(import.meta.dirname, '..', '..');
    assert.equal(
      fs.existsSync(path.join(rootDir, 'src', 'views', 'modules', 'ZenproAdminConfigView.tsx')),
      false,
      'ZenproAdminConfigView.tsx must be deleted'
    );

    const sidebarSource = fs.readFileSync(path.join(rootDir, 'src', 'components', 'common', 'Sidebar.tsx'), 'utf-8');
    const appSource = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf-8');
    const modalSource = fs.readFileSync(path.join(rootDir, 'src', 'components', 'common', 'AdminPromoModal.tsx'), 'utf-8');
    const aboutSource = fs.readFileSync(path.join(rootDir, 'src', 'views', 'modules', 'AboutProductView.tsx'), 'utf-8');

    assert.doesNotMatch(sidebarSource, /zenpro-admin-config|Promosi & Kontak ZENPRO/);
    assert.doesNotMatch(appSource, /zenpro-admin-config|ZenproAdminConfigView/);
    assert.doesNotMatch(modalSource, /Promosi & Kontak ZENPRO|Promosi &amp; Kontak ZENPRO/);
    assert.doesNotMatch(aboutSource, /Promosi & Kontak ZENPRO|Promosi &amp; Kontak ZENPRO/);

    const db = getDatabase();
    const school = db.prepare('SELECT school_name, npsn FROM school_settings WHERE id = 1').get() as {
      school_name: string;
      npsn: string;
    };
    assert.equal(school.school_name, 'SMK AL IHSAN KRIAN');
    assert.equal(school.npsn, '69990338');

    const integrity = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    assert.equal(integrity.integrity_check, 'ok');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  });
});
