import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import * as questionBankService from '../services/questionBankService.js';
import * as academicService from '../services/academicService.js';
import * as userService from '../services/userService.js';
import * as backupService from '../services/backupService.js';
import * as resetService from '../services/resetService.js';

const testEnv = createIsolatedTestEnv('phase5_6_bugfixes', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

before(() => {
  const db = getDatabase();
  runMigrations(db);
  runSeeders(db);
});

after(() => {
  testEnv.cleanup();
});

// ============================================================================
// CHECKPOINT 1: BANK SOAL TKA (5-TYPE ASSESSMENTS, EDIT QUESTION, STATS)
// ============================================================================

test('1. Bank Soal: Buat, edit soal 5 tipe, kalkulasi bobot, dan hapus bank soal', () => {
  const ts = Date.now();
  const bank = questionBankService.createQuestionBank({
    code: `BNK_TEST_${ts}`,
    title: 'Bank Soal Uji Otomatis Phase 5.6',
    subject_id: 1,
    level: 'XII',
    kkm: 75.0,
    option_count: 5,
    weight_pg: 40.0,
    weight_pgk: 20.0,
    weight_matching: 15.0,
    weight_short: 15.0,
    weight_essay: 10.0
  });

  assert.ok(bank && bank.id > 0);
  assert.equal(bank.code, `BNK_TEST_${ts}`);

  // 1.1 Add Question
  const q = questionBankService.addQuestionToBank({
    question_bank_id: bank.id,
    question_type: 1,
    stimulus: 'Berikut adalah skema topologi jaringan LAN kantor SMK.',
    question_text: 'Berapakah subnet mask default untuk kelas C?',
    answer_key: 'B',
    discussion: 'Kelas C menggunakan 24 bit network sehingga mask adalah 255.255.255.0.',
    difficulty: 2,
    points: 10.0,
    options: [
      { option_label: 'A', option_text: '255.0.0.0', is_correct: 0, sort_order: 1 },
      { option_label: 'B', option_text: '255.255.255.0', is_correct: 1, sort_order: 2 },
      { option_label: 'C', option_text: '255.255.0.0', is_correct: 0, sort_order: 3 },
      { option_label: 'D', option_text: '255.255.255.255', is_correct: 0, sort_order: 4 },
      { option_label: 'E', option_text: '255.255.255.128', is_correct: 0, sort_order: 5 }
    ]
  });

  assert.ok(q && q.id > 0);

  // 1.2 Query single question
  const fetched = questionBankService.getQuestionById(q.id);
  assert.ok(fetched);
  assert.equal(fetched.question_text, 'Berapakah subnet mask default untuk kelas C?');
  assert.equal(fetched.options.length, 5);
  assert.equal(fetched.options[1].option_text, '255.255.255.0');
  assert.equal(fetched.options[1].is_correct, 1);

  // 1.3 Update question
  const updated = questionBankService.updateQuestion(q.id, {
    question_text: 'Berapakah subnet mask default untuk jaringan IPv4 kelas C terstandarisasi?',
    difficulty: 1,
    points: 15.0,
    answer_key: 'C',
    options: [
      { option_label: 'A', option_text: '255.0.0.0', is_correct: 0, sort_order: 1 },
      { option_label: 'B', option_text: '255.255.0.0', is_correct: 0, sort_order: 2 },
      { option_label: 'C', option_text: '255.255.255.0', is_correct: 1, sort_order: 3 },
      { option_label: 'D', option_text: '255.255.255.255', is_correct: 0, sort_order: 4 },
      { option_label: 'E', option_text: '255.255.255.192', is_correct: 0, sort_order: 5 }
    ]
  });

  assert.ok(updated);
  assert.equal(updated.question_text, 'Berapakah subnet mask default untuk jaringan IPv4 kelas C terstandarisasi?');
  assert.equal(updated.difficulty, 1);
  assert.equal(updated.points, 15.0);
  assert.equal(updated.answer_key, 'C');
  assert.equal(updated.options[2].is_correct, 1);

  // 1.4 Delete question and clean bank
  questionBankService.deleteQuestion(q.id);
  const deletedQ = questionBankService.getQuestionById(q.id);
  assert.equal(deletedQ, null);

  questionBankService.deleteQuestionBank(bank.id);
  const deletedBank = questionBankService.getQuestionBankById(bank.id);
  assert.equal(deletedBank, null);
});

// ============================================================================
// CHECKPOINT 2: PENGATURAN SEKOLAH & LOGO PERSISTENCE TO DISK
// ============================================================================

test('2. Logo Sekolah: Simpan base64 ke disk fisik uploads/logo, update URL, dan reset logo', () => {
  // Transparent 1x1 PNG data URI
  const sampleBase64Png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const updated = academicService.updateSchoolLogo(sampleBase64Png) as any;
  assert.ok(updated && updated.logo_url);
  assert.match(updated.logo_url, /^\/uploads\/logo\/school_logo_\d+\.png$/);

  // Check physical file existence on disk
  const relativeFilePath = updated.logo_url.replace(/^\//, '');
  const absoluteFilePath = path.resolve(process.cwd(), relativeFilePath);
  assert.ok(fs.existsSync(absoluteFilePath), `File ${absoluteFilePath} harus ada secara fisik di disk`);

  // Reset logo
  const resetSettings = academicService.resetSchoolLogo() as any;
  assert.equal(resetSettings.logo_url, '/logo-smk.png');
});

// ============================================================================
// CHECKPOINT 3: MANAJEMEN AKUN & RBAC (EDIT, BULK STATUS, ADMIN PROTECTION)
// ============================================================================

test('3. Manajemen Akun: Edit pengguna, proteksi akun Root Admin ID 1, dan bulk toggle status', () => {
  const ts = Date.now();
  const testUser = userService.createUser({
    username: `op_phase56_${ts}`,
    full_name: 'Operator Uji Phase 5.6',
    role_id: 2,
    email: `op_${ts}@smk.id`,
    phone: '081299887766'
  });

  assert.ok(testUser && testUser.id > 0);

  // 3.1 Edit user
  const updatedUser = userService.updateUser(testUser.id, {
    full_name: 'Operator Uji Phase 5.6 Terverifikasi',
    phone: '081299887799'
  }) as any;

  assert.equal(updatedUser.full_name, 'Operator Uji Phase 5.6 Terverifikasi');
  assert.equal(updatedUser.phone, '081299887799');

  // 3.2 Duplicate username guard
  assert.throws(() => {
    userService.updateUser(testUser.id, {
      username: 'admin' // already taken by ID 1
    });
  }, /sudah digunakan/);

  // 3.3 Root Admin ID 1 safety protection
  assert.throws(() => {
    userService.updateUser(1, {
      role_id: 2 // cannot demote Super Admin
    });
  }, /tidak boleh diubah/);

  assert.throws(() => {
    userService.updateUser(1, {
      is_active: 0 // cannot deactivate Super Admin
    });
  }, /tidak boleh dinonaktifkan/);

  // 3.4 Bulk Update Status
  const bulkRes = userService.bulkUpdateUserStatus([testUser.id, 1], 0);
  assert.ok(bulkRes.success);
  // ID 1 must be excluded from deactivation!
  const adminAccount = userService.getUserById(1) as any;
  assert.equal(adminAccount.is_active, 1, 'Akun Root Admin ID 1 harus tetap aktif');

  const targetAccount = userService.getUserById(testUser.id) as any;
  assert.equal(targetAccount.is_active, 0, 'Akun test user berhasil dinonaktifkan');

  // Reactivate
  userService.bulkUpdateUserStatus([testUser.id], 1);
  const reactivated = userService.getUserById(testUser.id) as any;
  assert.equal(reactivated.is_active, 1);

  // Clean up
  userService.deleteUser(testUser.id);
});

// ============================================================================
// CHECKPOINT 4: BACKUP & RESTORE (RETENTION POLICY & SINGLE/BULK DELETE)
// ============================================================================

test('4. Backup & Restore: Download file, proteksi retensi minimal 1 arsip, single & bulk delete', () => {
  // Create 2 test backups to test safe deletion and retention
  const backup1 = backupService.createDatabaseBackup(1);
  const backup2 = backupService.createDatabaseBackup(1);

  assert.ok(backup1 && backup1.filename);
  assert.ok(backup2 && backup2.filename);

  const history = backupService.getBackupHistory() as any[];
  assert.ok(history.length >= 2);

  // Test getBackupFile
  const fileInfo = backupService.getBackupFile(history[0].id);
  assert.ok(fileInfo.filename);
  assert.ok(fs.existsSync(fileInfo.filePath));

  // Test delete single
  const deleteRes = backupService.deleteBackup(history[0].id, 1);
  assert.ok(deleteRes.success);

  // Ensure file is deleted from disk
  assert.equal(fs.existsSync(fileInfo.filePath), false);

  // Retention policy check: if only 1 backup remains, delete must be blocked!
  const remaining = backupService.getBackupHistory() as any[];
  if (remaining.length === 1) {
    assert.throws(() => {
      backupService.deleteBackup(remaining[0].id, 1);
    }, /minimal 1 arsip cadangan tersisa/);
  }
});

// ============================================================================
// CHECKPOINT 5: RESET DATA & PERSIAPAN UJIAN (NORMALIZATION & AUTO-BACKUP)
// ============================================================================

test('5. Reset Data: Normalisasi parameter (lowercase/uppercase), auto-backup, dan eksekusi ACID', () => {
  // Test normalization
  assert.equal(resetService.normalizeResetType('exam_data'), 'EXAM_DATA');
  assert.equal(resetService.normalizeResetType('EXAM_DATA'), 'EXAM_DATA');
  assert.equal(resetService.normalizeResetType('schedules_and_sessions'), 'SCHEDULES_SESSIONS');
  assert.equal(resetService.normalizeResetType('SCHEDULES_SESSIONS'), 'SCHEDULES_SESSIONS');
  assert.equal(resetService.normalizeResetType('operational_data'), 'OPERATIONAL_DATA');
  assert.equal(resetService.normalizeResetType('total_reset'), 'TOTAL_SYSTEM');
  assert.equal(resetService.normalizeResetType('TOTAL_SYSTEM'), 'TOTAL_SYSTEM');

  // Execute Option A: EXAM_DATA reset
  const resetRes = resetService.executeSystemReset({
    userId: 1,
    roleName: 'admin',
    confirmationText: 'RESET DATA',
    resetType: 'exam_data' as any
  });

  assert.ok(resetRes.success);
  assert.equal(resetRes.type, 'EXAM_DATA');
  assert.ok(resetRes.backupFilename);
  assert.match(resetRes.backupFilename, /^backup_tka_smk_.*\.json$/);

  // Verify auto-backup physically exists
  const backupDir = process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : path.resolve(process.cwd(), 'data', 'backups');
  const backupFilePath = path.join(backupDir, resetRes.backupFilename);
  assert.ok(fs.existsSync(backupFilePath), 'Berkas auto-backup sebelum reset harus ada di disk');

  // Verify school settings and admin account are preserved
  const school = academicService.getSchoolSettings() as any;
  assert.ok(school && school.school_name);

  const admin = userService.getUserById(1) as any;
  assert.ok(admin && admin.username === 'admin');
});
