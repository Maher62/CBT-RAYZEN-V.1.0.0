import fs from 'node:fs';
import { getDatabase, getDatabasePath, verifyDatabaseIntegrity } from '../db/connection.js';
import { getExpectedLatestMigrationVersion } from '../db/migrations.js';
import { hashPassword, validateNewPasswordStrength } from './authService.js';
import { logAuditEvent } from './auditService.js';

import { normalizeEducationLevel, getEducationLevelConfig } from './educationLevelUtils.js';
import { PRODUCT_IDENTITY } from '../../shared/productIdentity.js';

export const APP_VERSION = PRODUCT_IDENTITY.internalVersion;
export const PRODUCT_VERSION = PRODUCT_IDENTITY.productVersion;
export const APP_RELEASE_CHANNEL = PRODUCT_IDENTITY.releaseChannel;

export interface SetupStatusResponse {
  setupRequired: boolean;
  hasAdminAccount: boolean;
  appVersion: string;
  productVersion: string;
  productName: string;
  productReleaseLabel: string;
  brandName: string;
  creator: string;
  copyrightNotice: string;
  releaseChannel: string;
  schemaVersion: number;
  schoolName: string;
  applicationName: string;
  educationLevel: string;
}

export function getSetupStatus(): SetupStatusResponse {
  const db = getDatabase();
  const adminRow = db
    .prepare(`
      SELECT COUNT(*) as cnt
      FROM users u
      JOIN roles r ON r.id = u.role_id
      WHERE r.name = 'admin' AND u.is_active = 1
    `)
    .get() as { cnt: number } | undefined;

  const hasAdminAccount = Number(adminRow?.cnt ?? 0) > 0;
  const school = db
    .prepare('SELECT school_name, application_name, education_level FROM school_settings WHERE id = 1')
    .get() as { school_name?: string; application_name?: string; education_level?: string } | undefined;

  const mig = db
    .prepare('SELECT MAX(version) as v FROM migrations')
    .get() as { v: number | null } | undefined;

  return {
    setupRequired: !hasAdminAccount,
    hasAdminAccount,
    appVersion: APP_VERSION,
    productVersion: PRODUCT_VERSION,
    productName: PRODUCT_IDENTITY.productName,
    productReleaseLabel: PRODUCT_IDENTITY.productReleaseLabel,
    brandName: PRODUCT_IDENTITY.brandName,
    creator: PRODUCT_IDENTITY.creator,
    copyrightNotice: PRODUCT_IDENTITY.copyrightNotice,
    releaseChannel: APP_RELEASE_CHANNEL,
    schemaVersion: Number(mig?.v ?? 0),
    schoolName: school?.school_name || 'Satuan Pendidikan Belum Dikonfigurasi',
    applicationName: school?.application_name || PRODUCT_IDENTITY.productName,
    educationLevel: normalizeEducationLevel(school?.education_level)
  };
}

export interface InitialSetupPayload {
  school_name: string;
  npsn?: string;
  address?: string;
  headmaster?: string;
  phone?: string;
  email?: string;
  application_name?: string;
  application_short_name?: string;
  education_level?: string;
  institution_type?: string;
  curriculum?: string;
  academic_year?: string;
  semester?: 'Ganjil' | 'Genap';
  admin_username: string;
  admin_full_name: string;
  admin_password: string;
}

/**
 * One-time atomic first-run commercial installation bootstrap.
 * Permanently locks itself as soon as any active Administrator account exists.
 */
export function initializeFirstRunSetup(payload: InitialSetupPayload, ipAddress?: string) {
  const db = getDatabase();
  const status = getSetupStatus();
  if (!status.setupRequired) {
    throw new Error('Instalasi awal sudah selesai dan terkunci. Gunakan halaman Login Administrator.');
  }

  const schoolName = String(payload.school_name || '').trim();
  const adminUsername = String(payload.admin_username || '').trim().toLowerCase();
  const adminFullName = String(payload.admin_full_name || '').trim();
  const adminPassword = String(payload.admin_password || '');
  const educationLevel = normalizeEducationLevel(payload.education_level);
  const levelConfig = getEducationLevelConfig(educationLevel);
  const institutionType = String(payload.institution_type || 'Swasta').trim() || 'Swasta';
  const curriculum = String(payload.curriculum || levelConfig.defaultCurriculum).trim() || levelConfig.defaultCurriculum;
  const applicationName = String(payload.application_name || PRODUCT_IDENTITY.productName).trim();
  const applicationShortName = String(payload.application_short_name || PRODUCT_IDENTITY.productShortName).trim();
  const academicYear = String(payload.academic_year || '2026/2027').trim();
  const semester = payload.semester === 'Genap' ? 'Genap' : 'Ganjil';

  if (schoolName.length < 3 || schoolName.length > 150) {
    throw new Error('Nama sekolah wajib diisi (3–150 karakter).');
  }
  if (!/^[a-z0-9._-]{4,32}$/.test(adminUsername)) {
    throw new Error('Username Administrator harus 4–32 karakter (huruf kecil, angka, titik, garis bawah, atau strip).');
  }
  if (adminFullName.length < 3 || adminFullName.length > 120) {
    throw new Error('Nama lengkap Administrator wajib diisi (minimal 3 karakter).');
  }
  const pwErr = validateNewPasswordStrength(adminPassword);
  if (pwErr) {
    throw new Error(pwErr);
  }
  if (/[<>]/.test(schoolName) || /[<>]/.test(applicationName)) {
    throw new Error('Nama sekolah atau nama aplikasi tidak boleh mengandung karakter HTML (< atau >).');
  }

  const adminRole = db.prepare("SELECT id FROM roles WHERE name = 'admin' LIMIT 1").get() as { id: number } | undefined;
  if (!adminRole) {
    throw new Error('Role administrator belum tersedia di database.');
  }

  const { hash, salt } = hashPassword(adminPassword);

  db.exec('BEGIN IMMEDIATE TRANSACTION;');
  try {
    // Double-check inside IMMEDIATE lock to prevent race-condition double setup
    const recheck = db
      .prepare(`
        SELECT COUNT(*) as cnt FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE r.name = 'admin' AND u.is_active = 1
      `)
      .get() as { cnt: number };
    if (Number(recheck?.cnt ?? 0) > 0) {
      throw new Error('Instalasi awal sudah diselesaikan oleh sesi lain.');
    }

    const dupUser = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(adminUsername);
    if (dupUser) {
      throw new Error(`Username "${adminUsername}" sudah digunakan.`);
    }

    // Update or insert school_settings
    const existingSchool = db.prepare('SELECT id FROM school_settings WHERE id = 1').get();
    if (existingSchool) {
      db.prepare(`
        UPDATE school_settings
        SET school_name = ?, npsn = ?, address = ?, headmaster = ?, phone = ?, email = ?,
            academic_year = ?, semester = ?, application_name = ?, application_short_name = ?,
            education_level = ?, institution_type = ?, curriculum = ?,
            timezone = 'Asia/Jakarta', updated_at = CURRENT_TIMESTAMP
        WHERE id = 1
      `).run(
        schoolName,
        String(payload.npsn || '').trim() || '-',
        String(payload.address || '').trim() || '-',
        String(payload.headmaster || '').trim() || '-',
        String(payload.phone || '').trim() || '-',
        String(payload.email || '').trim() || '-',
        academicYear,
        semester,
        applicationName,
        applicationShortName,
        educationLevel,
        institutionType,
        curriculum
      );
    } else {
      db.prepare(`
        INSERT INTO school_settings (
          id, school_name, npsn, address, headmaster, academic_year, semester, timezone,
          logo_url, favicon_url, favicon_mime, phone, email, application_name, application_short_name,
          education_level, institution_type, curriculum
        ) VALUES (1, ?, ?, ?, ?, ?, ?, 'Asia/Jakarta', '/logo-smk.png', '/favicon.svg', 'image/svg+xml', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        schoolName,
        String(payload.npsn || '').trim() || '-',
        String(payload.address || '').trim() || '-',
        String(payload.headmaster || '').trim() || '-',
        academicYear,
        semester,
        String(payload.phone || '').trim() || '-',
        String(payload.email || '').trim() || '-',
        applicationName,
        applicationShortName,
        educationLevel,
        institutionType,
        curriculum
      );
    }

    // Ensure at least 1 active academic year matching setup
    const ayCount = Number((db.prepare('SELECT COUNT(*) as c FROM academic_years').get() as any)?.c ?? 0);
    if (ayCount === 0) {
      const ayCode = `${academicYear.replace(/[^0-9]/g, '').slice(0, 4) || '2026'}${semester === 'Genap' ? '2' : '1'}`;
      db.prepare('INSERT INTO academic_years (code, name, semester, is_active) VALUES (?, ?, ?, 1)').run(
        ayCode,
        `${academicYear} - ${semester}`,
        semester
      );
    }

    // Ensure a default department exists for non-SMK levels so class creation works without forcing SMK Jurusan
    const deptCount = Number((db.prepare('SELECT COUNT(*) as c FROM departments').get() as any)?.c ?? 0);
    if (deptCount === 0 && !levelConfig.departmentRequired) {
      db.prepare('INSERT INTO departments (code, name, description, is_active) VALUES (?, ?, ?, 1)').run(
        levelConfig.defaultDepartmentCode,
        levelConfig.defaultDepartmentName,
        `Program default untuk jenjang ${levelConfig.label}`
      );
    }

    const userRes = db
      .prepare(`
        INSERT INTO users (username, password_hash, salt, full_name, role_id, email, is_active, must_change_password, account_source)
        VALUES (?, ?, ?, ?, ?, ?, 1, 0, 'SETUP_WIZARD')
      `)
      .run(adminUsername, hash, salt, adminFullName, adminRole.id, String(payload.email || '').trim() || null);

    const adminUserId = Number(userRes.lastInsertRowid);
    db.exec('COMMIT;');

    logAuditEvent(
      adminUserId,
      'FIRST_RUN_SETUP',
      'System',
      `Instalasi awal selesai untuk ${schoolName} (${educationLevel}, Admin: ${adminUsername})`,
      ipAddress
    );

    return {
      success: true,
      adminUsername,
      schoolName,
      applicationName,
      educationLevel
    };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function getSystemInfo() {
  const db = getDatabase();
  const dbPath = getDatabasePath();
  let dbSizeBytes = 0;
  try {
    if (dbPath && dbPath !== ':memory:' && fs.existsSync(dbPath)) {
      dbSizeBytes = fs.statSync(dbPath).size;
    }
  } catch {
    dbSizeBytes = 0;
  }

  const integrity = verifyDatabaseIntegrity(db);
  const mig = db.prepare('SELECT MAX(version) as v FROM migrations').get() as { v: number | null } | undefined;
  const currentSchema = Number(mig?.v ?? 0);
  const expectedSchema = getExpectedLatestMigrationVersion();

  const lastBackup = db
    .prepare("SELECT filename, created_at, file_size FROM backup_history WHERE status = 'SUCCESS' ORDER BY created_at DESC LIMIT 1")
    .get() as { filename: string; created_at: string; file_size: number } | undefined;
  const backupCount = Number(
    (db.prepare("SELECT COUNT(*) as c FROM backup_history WHERE status = 'SUCCESS'").get() as any)?.c ?? 0
  );
  const adminCount = Number(
    (
      db
        .prepare("SELECT COUNT(*) as c FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'admin' AND u.is_active = 1")
        .get() as any
    )?.c ?? 0
  );
  const dapodikConfigured =
    Number(
      (
        db
          .prepare("SELECT COUNT(*) as c FROM dapodik_configs WHERE token_encrypted IS NOT NULL AND TRIM(token_encrypted) != ''")
          .get() as any
      )?.c ?? 0
    ) > 0;

  return {
    appVersion: APP_VERSION,
    productVersion: PRODUCT_VERSION,
    productName: PRODUCT_IDENTITY.productName,
    productReleaseLabel: PRODUCT_IDENTITY.productReleaseLabel,
    brandName: PRODUCT_IDENTITY.brandName,
    creator: PRODUCT_IDENTITY.creator,
    copyrightNotice: PRODUCT_IDENTITY.copyrightNotice,
    licenseName: PRODUCT_IDENTITY.licenseName,
    releaseChannel: APP_RELEASE_CHANNEL,
    schemaVersion: currentSchema,
    expectedSchemaVersion: expectedSchema,
    schemaCompatible: currentSchema >= expectedSchema,
    dbIntegrity: integrity.ok ? 'ok' : (integrity.quickCheckMessages.join('; ') || 'error'),
    journalMode: integrity.journalMode,
    synchronousMode: integrity.synchronousMode,
    dbSizeBytes,
    backupCount,
    lastBackup: lastBackup || null,
    adminCount,
    dapodikConfigured,
    nodeVersion: process.version,
    uptimeSeconds: Math.floor(process.uptime()),
    timezone: 'Asia/Jakarta (WIB)'
  };
}
