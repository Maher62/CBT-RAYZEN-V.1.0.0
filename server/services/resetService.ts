import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getDatabase, getDatabasePath } from '../db/connection.js';
import { assertSafeDestructiveOperation } from '../db/safetyGuard.js';
import * as backupService from './backupService.js';
import * as auditService from './auditService.js';

export type ResetType = 'EXAM_DATA' | 'SCHEDULES_SESSIONS' | 'OPERATIONAL_DATA' | 'TOTAL_SYSTEM';
export type ResetOptionCode = 'A' | 'B' | 'C' | 'D';

export interface ResetTableEstimate {
  table: string;
  label: string;
  count: number;
}

export interface ResetPreservedCategory {
  key: string;
  label: string;
  count?: number;
}

export interface ResetPreview {
  resetType: ResetType;
  code: ResetOptionCode;
  title: string;
  description: string;
  requiredConfirmation: string;
  warningMessage: string;
  dapodikPolicy: string;
  tablesToDelete: ResetTableEstimate[];
  totalRecordsToDelete: number;
  preservedCategories: ResetPreservedCategory[];
  backupStatus: {
    autoBackupMandatory: boolean;
    totalExistingBackups: number;
    lastBackupDate: string | null;
    backupDirectoryLabel: string;
  };
  generatedAt: string;
}

export interface ResetResult {
  success: boolean;
  type: ResetType;
  code: ResetOptionCode;
  backupFilename: string;
  backupChecksum: string;
  deletedCounts: Record<string, number>;
  totalDeleted: number;
  deduplicated?: boolean;
  message: string;
  timestamp: string;
}

export interface SystemStats {
  totalStudents: number;
  totalTeachers: number;
  totalSupervisors: number;
  totalClasses: number;
  totalDepartments: number;
  totalSubjects: number;
  totalQuestionBanks: number;
  totalQuestions: number;
  totalPackages: number;
  totalSchedules: number;
  totalSessions: number;
  totalAnswers: number;
  totalResults: number;
  totalBackups: number;
  lastBackupDate: string | null;
  lastResetDate: string | null;
}

interface ResetOptionPolicy {
  type: ResetType;
  code: ResetOptionCode;
  title: string;
  description: string;
  requiredConfirmation: string;
  acceptedConfirmations: string[];
  warningMessage: string;
  dapodikPolicy: string;
}

const RESET_POLICIES: Record<ResetType, ResetOptionPolicy> = {
  EXAM_DATA: {
    type: 'EXAM_DATA',
    code: 'A',
    title: 'Reset Data Hasil Ujian Saja',
    description:
      'Menghapus jawaban peserta, hasil & rekap nilai, sesi ujian, log aktivitas ujian, dan catatan pelanggaran ujian.',
    requiredConfirmation: 'RESET HASIL',
    acceptedConfirmations: ['RESET HASIL', 'RESET DATA'],
    warningMessage:
      'Seluruh jawaban peserta, nilai ujian, sesi aktif, dan log pelanggaran akan dihapus permanen. Jadwal ujian, bank soal, siswa, kelas, guru, dan identitas sekolah tetap dipertahankan.',
    dapodikPolicy: 'Seluruh konfigurasi dan data sinkronisasi Dapodik dipertahankan penuh.'
  },
  SCHEDULES_SESSIONS: {
    type: 'SCHEDULES_SESSIONS',
    code: 'B',
    title: 'Reset Jadwal, Sesi & Hasil Ujian',
    description:
      'Menghapus seluruh jadwal ujian, token rilis, paket ujian, sesi peserta, jawaban, hasil nilai, log ujian, dan pelanggaran.',
    requiredConfirmation: 'RESET JADWAL',
    acceptedConfirmations: ['RESET JADWAL', 'RESET DATA'],
    warningMessage:
      'Seluruh jadwal ujian, paket ujian, token ujian, sesi, jawaban, dan hasil nilai akan dihapus permanen. Bank soal & butir soal, siswa, kelas, jurusan, mapel, guru, pengawas, dan pengaturan sekolah tetap dipertahankan.',
    dapodikPolicy: 'Seluruh konfigurasi Dapodik, pemetaan identitas, dan master hasil sinkronisasi tetap dipertahankan.'
  },
  OPERATIONAL_DATA: {
    type: 'OPERATIONAL_DATA',
    code: 'C',
    title: 'Reset Data Operasional & Siswa',
    description:
      'Menghapus seluruh data siswa, akun login siswa, anggota rombel, kelas/rombel, serta seluruh jadwal, paket, sesi, jawaban, dan hasil ujian.',
    requiredConfirmation: 'RESET SISWA',
    acceptedConfirmations: ['RESET SISWA', 'RESET DATA'],
    warningMessage:
      'Seluruh siswa, akun login peserta didik, rombel/kelas, dan riwayat ujian akan dihapus permanen. Bank soal & butir soal, jurusan, mata pelajaran, guru, pengawas, operator, administrator, dan pengaturan sekolah tetap dipertahankan.',
    dapodikPolicy:
      'Konfigurasi koneksi Dapodik, token terenkripsi, data GTK/guru, referensi mapel, dan pemetaan guru/mapel/jurusan dipertahankan; hanya membership rombel & pemetaan siswa/kelas yang dibersihkan.'
  },
  TOTAL_SYSTEM: {
    type: 'TOTAL_SYSTEM',
    code: 'D',
    title: 'Reset Total (Factory Reset Default)',
    description:
      'Menghapus seluruh data operasional sekolah (siswa, kelas, jurusan, mapel, guru, pengawas, bank soal, soal, jadwal, paket, hasil ujian, dan log operasional), menyisakan tepat 1 Super Administrator dan pengaturan default sekolah.',
    requiredConfirmation: 'RESET TOTAL',
    // Strictly requires RESET TOTAL — never accepts generic "RESET DATA"
    acceptedConfirmations: ['RESET TOTAL'],
    warningMessage:
      'TINDAKAN KRITIS: Seluruh master akademik, bank soal, guru, pengawas, siswa, jadwal, hasil ujian, dan riwayat audit operasional akan dihapus permanen. Hanya 1 akun Super Administrator utama dan pengaturan sekolah yang dipertahankan.',
    dapodikPolicy:
      'Kebijakan eksplisit: Konfigurasi koneksi Dapodik (host, port, NPSN, token terenkripsi) DIPERTAHANKAN agar tidak hilang/terekspos tanpa sengaja; seluruh tabel hasil sinkronisasi & staging Dapodik (rombel, pembelajaran, referensi mapel, mapping, log sinkronisasi) DIBERSIHKAN.'
  }
};

// Idempotency protection & concurrency guard (prevents accidental double-click duplicate resets)
const IDEMPOTENCY_TTL_MS = 5 * 60 * 1000;
const recentResetCache = new Map<string, { result: ResetResult; expiresAt: number }>();
let resetInFlight = false;

export function clearResetIdempotencyCache(): void {
  recentResetCache.clear();
  resetInFlight = false;
}

export function normalizeResetType(rawType: string): ResetType {
  const norm = (rawType || '').trim().toUpperCase();
  if (norm === 'EXAM_DATA' || norm === 'A' || norm === 'OPTION_A') return 'EXAM_DATA';
  if (norm === 'SCHEDULES_SESSIONS' || norm === 'SCHEDULES_AND_SESSIONS' || norm === 'B' || norm === 'OPTION_B') {
    return 'SCHEDULES_SESSIONS';
  }
  if (norm === 'OPERATIONAL_DATA' || norm === 'OPERATIONAL_STUDENTS' || norm === 'C' || norm === 'OPTION_C') {
    return 'OPERATIONAL_DATA';
  }
  if (norm === 'TOTAL_SYSTEM' || norm === 'TOTAL_RESET' || norm === 'FACTORY_RESET' || norm === 'D' || norm === 'OPTION_D') {
    return 'TOTAL_SYSTEM';
  }
  throw new Error(`Jenis reset "${rawType}" tidak dikenali oleh sistem.`);
}

function tableExists(db: DatabaseSync, table: string): boolean {
  const row = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table);
  return Boolean(row);
}

function safeTableCount(db: DatabaseSync, table: string, whereClause?: string, params: unknown[] = []): number {
  if (!tableExists(db, table)) return 0;
  const sql = whereClause
    ? `SELECT COUNT(*) as count FROM ${table} WHERE ${whereClause}`
    : `SELECT COUNT(*) as count FROM ${table}`;
  const row = db.prepare(sql).get(...(params as any[])) as { count?: number } | undefined;
  return Number(row?.count ?? 0);
}

function safeDeleteTable(
  db: DatabaseSync,
  deletedCounts: Record<string, number>,
  table: string,
  countKey: string = table,
  whereClause?: string,
  params: unknown[] = []
): number {
  if (!tableExists(db, table)) {
    deletedCounts[countKey] = 0;
    return 0;
  }
  const sql = whereClause ? `DELETE FROM ${table} WHERE ${whereClause}` : `DELETE FROM ${table}`;
  const info = db.prepare(sql).run(...(params as any[]));
  const removed = Number(info.changes ?? 0);
  deletedCounts[countKey] = removed;
  return removed;
}

function resolveRoleIdByName(db: DatabaseSync, roleName: string): number | null {
  const row = db.prepare('SELECT id FROM roles WHERE name = ? LIMIT 1').get(roleName) as { id: number } | undefined;
  return row ? Number(row.id) : null;
}

/**
 * Safely identifies ONLY student login accounts without ever matching admin, operator, teacher, or supervisor accounts.
 * - Matches users linked via `students.user_id` OR users whose role is strictly `peserta`
 * - Explicitly EXCLUDES any user whose role is NOT `peserta`, any user present in `teachers` or `supervisors`,
 *   and the executing admin `actorUserId`.
 */
function findSafeStudentUserIds(db: DatabaseSync, actorUserId?: number): number[] {
  const pesertaRoleId = resolveRoleIdByName(db, 'peserta');

  const protectedIds = new Set<number>();
  if (actorUserId) protectedIds.add(Number(actorUserId));

  if (tableExists(db, 'teachers')) {
    const teacherUsers = db.prepare('SELECT user_id FROM teachers WHERE user_id IS NOT NULL').all() as Array<{ user_id: number }>;
    for (const r of teacherUsers) protectedIds.add(Number(r.user_id));
  }
  if (tableExists(db, 'supervisors')) {
    const supUsers = db.prepare('SELECT user_id FROM supervisors WHERE user_id IS NOT NULL').all() as Array<{ user_id: number }>;
    for (const r of supUsers) protectedIds.add(Number(r.user_id));
  }
  if (pesertaRoleId !== null) {
    const nonPesertaUsers = db.prepare('SELECT id FROM users WHERE role_id != ?').all(pesertaRoleId) as Array<{ id: number }>;
    for (const r of nonPesertaUsers) protectedIds.add(Number(r.id));
  } else {
    // Fallback if roles table somehow lacks 'peserta': protect all admin/operator/guru/pengawas roles
    const staffUsers = db
      .prepare(`
        SELECT u.id FROM users u
        JOIN roles r ON r.id = u.role_id
        WHERE r.name IN ('admin', 'operator', 'guru', 'pengawas')
      `)
      .all() as Array<{ id: number }>;
    for (const r of staffUsers) protectedIds.add(Number(r.id));
  }

  const candidateIds = new Set<number>();
  if (tableExists(db, 'students')) {
    const studentRows = db.prepare('SELECT user_id FROM students WHERE user_id IS NOT NULL').all() as Array<{ user_id: number }>;
    for (const r of studentRows) candidateIds.add(Number(r.user_id));
  }
  if (pesertaRoleId !== null) {
    const pesertaUsers = db.prepare('SELECT id FROM users WHERE role_id = ?').all(pesertaRoleId) as Array<{ id: number }>;
    for (const r of pesertaUsers) candidateIds.add(Number(r.id));
  }

  return Array.from(candidateIds).filter((id) => !protectedIds.has(id));
}

/**
 * Resolves the single primary Super Administrator account ID to preserve during Option D Factory Reset.
 */
function resolvePrimarySuperAdminId(db: DatabaseSync, actorUserId?: number): number {
  const adminRoleId = resolveRoleIdByName(db, 'admin');
  if (adminRoleId === null) {
    throw new Error('Role Super Administrator (admin) tidak ditemukan di database.');
  }

  if (actorUserId) {
    const actorRow = db
      .prepare('SELECT id FROM users WHERE id = ? AND role_id = ? LIMIT 1')
      .get(actorUserId, adminRoleId) as { id: number } | undefined;
    if (actorRow) return Number(actorRow.id);
  }

  const firstAdmin = db
    .prepare('SELECT id FROM users WHERE role_id = ? ORDER BY id ASC LIMIT 1')
    .get(adminRoleId) as { id: number } | undefined;
  if (!firstAdmin) {
    throw new Error('Tidak ditemukan akun Super Administrator yang valid untuk dipertahankan.');
  }
  return Number(firstAdmin.id);
}

// ============================================================================
// EXPLICIT, SEPARATE RESET SCOPE FUNCTIONS (PHASE 8.0)
// ============================================================================

/**
 * OPSI A — RESET DATA HASIL UJIAN SAJA
 * Menghapus: student_answers, exam_violations, exam_logs, exam_results, exam_sessions.
 * Mempertahankan: exam_schedules, exam_packages, question_banks, questions, students, classes,
 * departments, subjects, teachers, supervisors, users, school_settings, Dapodik.
 */
export function resetExamResultsOnly(db: DatabaseSync): Record<string, number> {
  const deletedCounts: Record<string, number> = {};
  safeDeleteTable(db, deletedCounts, 'student_answers');
  safeDeleteTable(db, deletedCounts, 'exam_violations');
  safeDeleteTable(db, deletedCounts, 'exam_logs');
  safeDeleteTable(db, deletedCounts, 'exam_results');
  safeDeleteTable(db, deletedCounts, 'exam_sessions');
  return deletedCounts;
}

/**
 * OPSI B — RESET JADWAL, SESI & HASIL UJIAN
 * Menghapus: student_answers, exam_violations, exam_logs, exam_results, exam_sessions,
 * exam_schedules (termasuk token ujian/current_token), exam_packages.
 * Mempertahankan: question_banks, questions, question_options, students, semua akun users,
 * classes, departments, subjects, teachers, supervisors, school_settings, Dapodik.
 */
export function resetSchedulesSessionsAndResults(db: DatabaseSync): Record<string, number> {
  const deletedCounts: Record<string, number> = {};
  safeDeleteTable(db, deletedCounts, 'student_answers');
  safeDeleteTable(db, deletedCounts, 'exam_violations');
  safeDeleteTable(db, deletedCounts, 'exam_logs');
  safeDeleteTable(db, deletedCounts, 'exam_results');
  safeDeleteTable(db, deletedCounts, 'exam_sessions');
  safeDeleteTable(db, deletedCounts, 'exam_schedules');
  safeDeleteTable(db, deletedCounts, 'exam_packages');
  return deletedCounts;
}

/**
 * OPSI C — RESET DATA OPERASIONAL & SISWA
 * Menghapus: riwayat ujian lengkap, jadwal & paket ujian, membership rombel siswa,
 * data siswa, akun login peserta didik (strictly student users only), dan kelas/rombel.
 * Mempertahankan: question_banks, questions, question_options, departments, subjects,
 * teachers, supervisors, akun guru/pengawas/operator/admin, identitas GTK/mapel Dapodik,
 * dapodik_configs, school_settings, dan audit_logs administratif.
 */
export function resetOperationalStudentsAndClasses(
  db: DatabaseSync,
  actorUserId?: number
): Record<string, number> {
  const deletedCounts: Record<string, number> = {};
  const studentUserIds = findSafeStudentUserIds(db, actorUserId);

  // 1. Exam cycle tables (children -> parents)
  safeDeleteTable(db, deletedCounts, 'student_answers');
  safeDeleteTable(db, deletedCounts, 'exam_violations');
  safeDeleteTable(db, deletedCounts, 'exam_logs');
  safeDeleteTable(db, deletedCounts, 'exam_results');
  safeDeleteTable(db, deletedCounts, 'exam_sessions');
  safeDeleteTable(db, deletedCounts, 'exam_schedules');
  safeDeleteTable(db, deletedCounts, 'exam_packages');

  // 2. Dapodik tables strictly tied to students & rombel membership (preserve GTK, subjects, departments, config)
  safeDeleteTable(db, deletedCounts, 'dapodik_rombel_members');
  safeDeleteTable(
    db,
    deletedCounts,
    'dapodik_pending_master_records',
    'dapodik_pending_students',
    "entity_type = 'STUDENT'"
  );
  if (tableExists(db, 'dapodik_pending_master_records')) {
    db.prepare('UPDATE dapodik_pending_master_records SET suggested_class_id = NULL WHERE suggested_class_id IS NOT NULL').run();
  }
  safeDeleteTable(
    db,
    deletedCounts,
    'dapodik_entity_mappings',
    'dapodik_student_rombel_mappings',
    "entity_type IN ('STUDENT', 'ROMBEL')"
  );
  if (tableExists(db, 'dapodik_pembelajaran')) {
    // Preserve teacher-subject teaching metadata while detaching deleted classes cleanly
    db.prepare('UPDATE dapodik_pembelajaran SET local_class_id = NULL WHERE local_class_id IS NOT NULL').run();
  }

  // 3. Explicitly detach optional class_id from preserved question_banks BEFORE deleting classes
  if (tableExists(db, 'question_banks')) {
    db.prepare('UPDATE question_banks SET class_id = NULL WHERE class_id IS NOT NULL').run();
  }

  // 4. Delete Phase 9 student-linked assignments & extracurricular enrollments before deleting students
  safeDeleteTable(db, deletedCounts, 'exam_participant_assignments');
  safeDeleteTable(db, deletedCounts, 'student_extracurriculars');

  // 5. Delete students first (students.class_id has ON DELETE RESTRICT)
  safeDeleteTable(db, deletedCounts, 'students');

  // 5. Delete ONLY verified student login accounts in users (NEVER admin/operator/guru/pengawas)
  let deletedStudentUsers = 0;
  if (studentUserIds.length > 0) {
    const chunkSize = 200;
    for (let i = 0; i < studentUserIds.length; i += chunkSize) {
      const chunk = studentUserIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const info = db.prepare(`DELETE FROM users WHERE id IN (${placeholders})`).run(...chunk);
      deletedStudentUsers += Number(info.changes ?? 0);
    }
  }
  deletedCounts['student_users'] = deletedStudentUsers;

  // 6. Delete classes / rombel (departments, subjects, question_banks, teachers, supervisors remain intact!)
  safeDeleteTable(db, deletedCounts, 'classes');

  return deletedCounts;
}

/**
 * OPSI D — RESET TOTAL / FACTORY RESET DEFAULT
 * Menghapus seluruh data operasional sekolah (ujian, bank soal & butir soal, siswa, kelas,
 * jurusan, mapel, guru, pengawas, akun non-superadmin, staging/mapping Dapodik, log audit operasional).
 * Mempertahankan:
 * - Tepat 1 akun Super Administrator utama (password hash & identitas asli utuh)
 * - Pengaturan sekolah (school_settings) & struktur migrasi/roles/permissions
 * - Konfigurasi koneksi Dapodik terenkripsi (dapodik_configs) secara eksplisit agar tidak hilang/terekspos
 */
export function resetFactoryDefault(db: DatabaseSync, actorUserId?: number): Record<string, number> {
  const deletedCounts: Record<string, number> = {};
  const preservedSuperAdminId = resolvePrimarySuperAdminId(db, actorUserId);

  // 1. Exam cycle tables
  safeDeleteTable(db, deletedCounts, 'student_answers');
  safeDeleteTable(db, deletedCounts, 'exam_violations');
  safeDeleteTable(db, deletedCounts, 'exam_logs');
  safeDeleteTable(db, deletedCounts, 'exam_results');
  safeDeleteTable(db, deletedCounts, 'exam_sessions');
  safeDeleteTable(db, deletedCounts, 'exam_schedules');
  safeDeleteTable(db, deletedCounts, 'exam_packages');

  // 2. Question banks & items
  safeDeleteTable(db, deletedCounts, 'question_options');
  safeDeleteTable(db, deletedCounts, 'questions');
  safeDeleteTable(db, deletedCounts, 'question_banks');

  // 3. Dapodik synced operational & staging tables (dapodik_configs explicitly preserved)
  safeDeleteTable(db, deletedCounts, 'dapodik_rombel_members');
  safeDeleteTable(db, deletedCounts, 'dapodik_pembelajaran');
  safeDeleteTable(db, deletedCounts, 'dapodik_subject_references');
  safeDeleteTable(db, deletedCounts, 'dapodik_pending_master_records');
  safeDeleteTable(db, deletedCounts, 'dapodik_entity_mappings');
  safeDeleteTable(db, deletedCounts, 'dapodik_sync_logs');

  // 3b. Phase 9 operational exam & extracurricular records
  safeDeleteTable(db, deletedCounts, 'exam_participant_assignments');
  safeDeleteTable(db, deletedCounts, 'student_extracurriculars');
  safeDeleteTable(db, deletedCounts, 'exam_announcements');
  safeDeleteTable(db, deletedCounts, 'exam_rooms');
  safeDeleteTable(db, deletedCounts, 'exam_time_sessions');
  safeDeleteTable(db, deletedCounts, 'extracurriculars');
  safeDeleteTable(db, deletedCounts, 'report_card_settings');

  // 4. Master people & academic hierarchy
  safeDeleteTable(db, deletedCounts, 'students');
  safeDeleteTable(db, deletedCounts, 'teachers');
  safeDeleteTable(db, deletedCounts, 'supervisors');
  safeDeleteTable(db, deletedCounts, 'subjects');
  safeDeleteTable(db, deletedCounts, 'classes');
  safeDeleteTable(db, deletedCounts, 'departments');

  // 5. Clear operational audit logs included in factory reset (fresh reset audit record logged after COMMIT)
  safeDeleteTable(db, deletedCounts, 'audit_logs');

  // 6. Remove ALL users EXCEPT the single primary Super Administrator
  safeDeleteTable(db, deletedCounts, 'users', 'non_superadmin_users', 'id != ?', [preservedSuperAdminId]);

  return deletedCounts;
}

// ============================================================================
// LIVE SYSTEM STATS & PRE-RESET PREVIEW
// ============================================================================

export function getSystemStats(): SystemStats {
  const db = getDatabase();

  const lastBackupRow = db
    .prepare('SELECT created_at FROM backup_history ORDER BY id DESC LIMIT 1')
    .get() as { created_at: string } | undefined;
  const lastResetRow = db
    .prepare("SELECT created_at FROM audit_logs WHERE action = 'SYSTEM_RESET' ORDER BY id DESC LIMIT 1")
    .get() as { created_at: string } | undefined;

  return {
    totalStudents: safeTableCount(db, 'students'),
    totalTeachers: safeTableCount(db, 'teachers'),
    totalSupervisors: safeTableCount(db, 'supervisors'),
    totalClasses: safeTableCount(db, 'classes'),
    totalDepartments: safeTableCount(db, 'departments'),
    totalSubjects: safeTableCount(db, 'subjects'),
    totalQuestionBanks: safeTableCount(db, 'question_banks'),
    totalQuestions: safeTableCount(db, 'questions'),
    totalPackages: safeTableCount(db, 'exam_packages'),
    totalSchedules: safeTableCount(db, 'exam_schedules'),
    totalSessions: safeTableCount(db, 'exam_sessions'),
    totalAnswers: safeTableCount(db, 'student_answers'),
    totalResults: safeTableCount(db, 'exam_results'),
    totalBackups: safeTableCount(db, 'backup_history'),
    lastBackupDate: lastBackupRow?.created_at || null,
    lastResetDate: lastResetRow?.created_at || null
  };
}

export function getResetPreview(rawResetType: string, actorUserId?: number): ResetPreview {
  const db = getDatabase();
  const targetType = normalizeResetType(rawResetType);
  const policy = RESET_POLICIES[targetType];

  const lastBackupRow = db
    .prepare('SELECT created_at FROM backup_history ORDER BY id DESC LIMIT 1')
    .get() as { created_at: string } | undefined;

  let tablesToDelete: ResetTableEstimate[] = [];
  let preservedCategories: ResetPreservedCategory[] = [];

  const totalQuestionBanks = safeTableCount(db, 'question_banks');
  const totalQuestions = safeTableCount(db, 'questions');
  const totalStudents = safeTableCount(db, 'students');
  const totalClasses = safeTableCount(db, 'classes');
  const totalDepartments = safeTableCount(db, 'departments');
  const totalSubjects = safeTableCount(db, 'subjects');
  const totalTeachers = safeTableCount(db, 'teachers');
  const totalSupervisors = safeTableCount(db, 'supervisors');
  const totalUsers = safeTableCount(db, 'users');

  if (targetType === 'EXAM_DATA') {
    tablesToDelete = [
      { table: 'student_answers', label: 'Jawaban Peserta Didik', count: safeTableCount(db, 'student_answers') },
      { table: 'exam_results', label: 'Hasil & Rekap Nilai Ujian', count: safeTableCount(db, 'exam_results') },
      { table: 'exam_sessions', label: 'Sesi Ujian Peserta', count: safeTableCount(db, 'exam_sessions') },
      { table: 'exam_logs', label: 'Log Aktivitas Ujian', count: safeTableCount(db, 'exam_logs') },
      { table: 'exam_violations', label: 'Catatan Pelanggaran Ujian', count: safeTableCount(db, 'exam_violations') }
    ];
    preservedCategories = [
      { key: 'exam_schedules', label: 'Jadwal & Paket Ujian', count: safeTableCount(db, 'exam_schedules') },
      { key: 'question_banks', label: `Bank Soal (${totalQuestions} Butir Soal)`, count: totalQuestionBanks },
      { key: 'students', label: 'Peserta Didik & Kelas', count: totalStudents },
      { key: 'staff', label: 'Guru, Pengawas & Akun Pengguna', count: totalUsers },
      { key: 'school_settings', label: 'Identitas Sekolah & Integrasi Dapodik' }
    ];
  } else if (targetType === 'SCHEDULES_SESSIONS') {
    tablesToDelete = [
      { table: 'exam_schedules', label: 'Jadwal & Token Ujian', count: safeTableCount(db, 'exam_schedules') },
      { table: 'exam_packages', label: 'Paket Ujian', count: safeTableCount(db, 'exam_packages') },
      { table: 'exam_sessions', label: 'Sesi Ujian Peserta', count: safeTableCount(db, 'exam_sessions') },
      { table: 'student_answers', label: 'Jawaban Peserta Didik', count: safeTableCount(db, 'student_answers') },
      { table: 'exam_results', label: 'Hasil & Rekap Nilai Ujian', count: safeTableCount(db, 'exam_results') },
      { table: 'exam_logs', label: 'Log Aktivitas Ujian', count: safeTableCount(db, 'exam_logs') },
      { table: 'exam_violations', label: 'Catatan Pelanggaran Ujian', count: safeTableCount(db, 'exam_violations') }
    ];
    preservedCategories = [
      { key: 'question_banks', label: `Bank Soal & Butir Soal (${totalQuestions} Soal)`, count: totalQuestionBanks },
      { key: 'students', label: 'Data Peserta Didik & Akun Siswa', count: totalStudents },
      { key: 'classes', label: 'Rombongan Belajar / Kelas', count: totalClasses },
      { key: 'departments_subjects', label: 'Jurusan SMK & Mata Pelajaran', count: totalDepartments + totalSubjects },
      { key: 'staff', label: 'Guru, Pengawas & Administrator', count: totalTeachers + totalSupervisors },
      { key: 'school_settings', label: 'Identitas Sekolah & Integrasi Dapodik' }
    ];
  } else if (targetType === 'OPERATIONAL_DATA') {
    const studentUsersCount = findSafeStudentUserIds(db, actorUserId).length;
    tablesToDelete = [
      { table: 'students', label: 'Data Peserta Didik', count: totalStudents },
      { table: 'student_users', label: 'Akun Login Peserta Didik', count: studentUsersCount },
      { table: 'classes', label: 'Rombongan Belajar / Kelas', count: totalClasses },
      { table: 'dapodik_rombel_members', label: 'Keanggotaan Rombel Dapodik', count: safeTableCount(db, 'dapodik_rombel_members') },
      {
        table: 'dapodik_student_rombel_mappings',
        label: 'Pemetaan Dapodik Siswa & Rombel',
        count: safeTableCount(db, 'dapodik_entity_mappings', "entity_type IN ('STUDENT', 'ROMBEL')")
      },
      { table: 'exam_schedules', label: 'Jadwal & Token Ujian', count: safeTableCount(db, 'exam_schedules') },
      { table: 'exam_packages', label: 'Paket Ujian', count: safeTableCount(db, 'exam_packages') },
      { table: 'exam_sessions', label: 'Sesi Ujian Peserta', count: safeTableCount(db, 'exam_sessions') },
      { table: 'student_answers', label: 'Jawaban Peserta Didik', count: safeTableCount(db, 'student_answers') },
      { table: 'exam_results', label: 'Hasil & Rekap Nilai Ujian', count: safeTableCount(db, 'exam_results') },
      { table: 'exam_logs', label: 'Log Aktivitas Ujian', count: safeTableCount(db, 'exam_logs') },
      { table: 'exam_violations', label: 'Catatan Pelanggaran Ujian', count: safeTableCount(db, 'exam_violations') }
    ];
    preservedCategories = [
      { key: 'question_banks', label: `Bank Soal & Butir Soal (${totalQuestions} Soal)`, count: totalQuestionBanks },
      { key: 'departments', label: 'Master Jurusan SMK', count: totalDepartments },
      { key: 'subjects', label: 'Master Mata Pelajaran', count: totalSubjects },
      { key: 'teachers', label: 'Data & Akun Guru (GTK)', count: totalTeachers },
      { key: 'supervisors', label: 'Data & Akun Pengawas', count: totalSupervisors },
      { key: 'admins', label: 'Akun Administrator & Operator', count: Math.max(0, totalUsers - studentUsersCount) },
      { key: 'school_settings', label: 'Identitas Sekolah, Konfigurasi Dapodik & Audit Administratif' }
    ];
  } else {
    const preservedSuperAdminId = resolvePrimarySuperAdminId(db, actorUserId);
    const nonSuperAdminUsersCount = safeTableCount(db, 'users', 'id != ?', [preservedSuperAdminId]);
    tablesToDelete = [
      { table: 'students', label: 'Seluruh Data Peserta Didik', count: totalStudents },
      { table: 'classes', label: 'Seluruh Kelas / Rombel', count: totalClasses },
      { table: 'departments', label: 'Seluruh Jurusan SMK', count: totalDepartments },
      { table: 'subjects', label: 'Seluruh Mata Pelajaran', count: totalSubjects },
      { table: 'teachers', label: 'Seluruh Data Guru (GTK)', count: totalTeachers },
      { table: 'supervisors', label: 'Seluruh Data Pengawas', count: totalSupervisors },
      { table: 'non_superadmin_users', label: 'Seluruh Akun Non-Superadmin', count: nonSuperAdminUsersCount },
      { table: 'question_banks', label: 'Seluruh Bank Soal', count: totalQuestionBanks },
      { table: 'questions', label: 'Seluruh Butir Soal', count: totalQuestions },
      { table: 'exam_schedules', label: 'Seluruh Jadwal & Token Ujian', count: safeTableCount(db, 'exam_schedules') },
      { table: 'exam_packages', label: 'Seluruh Paket Ujian', count: safeTableCount(db, 'exam_packages') },
      { table: 'exam_sessions', label: 'Seluruh Sesi Ujian', count: safeTableCount(db, 'exam_sessions') },
      { table: 'student_answers', label: 'Seluruh Jawaban Peserta', count: safeTableCount(db, 'student_answers') },
      { table: 'exam_results', label: 'Seluruh Hasil Nilai Ujian', count: safeTableCount(db, 'exam_results') },
      { table: 'exam_logs', label: 'Seluruh Log & Pelanggaran Ujian', count: safeTableCount(db, 'exam_logs') + safeTableCount(db, 'exam_violations') },
      { table: 'audit_logs', label: 'Riwayat Audit Operasional Lama', count: safeTableCount(db, 'audit_logs') }
    ];
    preservedCategories = [
      { key: 'super_admin', label: 'Tepat 1 Akun Super Administrator Utama', count: 1 },
      { key: 'school_settings', label: 'Pengaturan Identitas & Aplikasi Sekolah', count: safeTableCount(db, 'school_settings') },
      { key: 'schema', label: 'Struktur Database, Migrasi & Role/Permission' },
      { key: 'dapodik_configs', label: 'Konfigurasi Koneksi Dapodik Terenkripsi (Kebijakan Eksplisit)' }
    ];
  }

  const totalRecordsToDelete = tablesToDelete.reduce((sum, item) => sum + item.count, 0);

  return {
    resetType: targetType,
    code: policy.code,
    title: policy.title,
    description: policy.description,
    requiredConfirmation: policy.requiredConfirmation,
    warningMessage: policy.warningMessage,
    dapodikPolicy: policy.dapodikPolicy,
    tablesToDelete,
    totalRecordsToDelete,
    preservedCategories,
    backupStatus: {
      autoBackupMandatory: true,
      totalExistingBackups: safeTableCount(db, 'backup_history'),
      lastBackupDate: lastBackupRow?.created_at || null,
      backupDirectoryLabel: 'data/backups/'
    },
    generatedAt: new Date().toISOString()
  };
}

// ============================================================================
// MAIN ORCHESTRATOR WITH RBAC, BACKUP-FIRST, IDEMPOTENCY, ACID & AUDIT
// ============================================================================

export function executeSystemReset(params: {
  userId: number;
  roleName: string;
  confirmationText: string;
  resetType: string;
  ipAddress?: string;
  idempotencyKey?: string;
  /** Internal test hooks only — never exposed via HTTP routes */
  _testHooks?: {
    createBackup?: (userId?: number, notes?: string) => { filename: string; checksum: string };
    beforeCommit?: (db: DatabaseSync) => void;
  };
}): ResetResult {
  const { userId, roleName, confirmationText, resetType, ipAddress, idempotencyKey, _testHooks } = params;

  // 1. Strict RBAC validation (Super Administrator only)
  if (roleName !== 'admin') {
    throw new Error('Akses Ditolak: Hanya Administrator Utama yang berwenang melakukan Reset Data.');
  }

  // 2. Normalize reset type BEFORE confirmation validation so per-option confirmation rules apply
  const targetType = normalizeResetType(resetType);
  const policy = RESET_POLICIES[targetType];

  // 3. Option-specific confirmation validation (Option D strictly requires "RESET TOTAL")
  const normalizedConfirm = String(confirmationText || '').trim().toUpperCase();
  if (!policy.acceptedConfirmations.includes(normalizedConfirm)) {
    throw new Error(
      `Konfirmasi Gagal: Untuk Opsi ${policy.code} (${policy.title}), Anda wajib mengetik "${policy.requiredConfirmation}" secara tepat.`
    );
  }

  // 4. Idempotency check & concurrent execution guard
  const now = Date.now();
  for (const [k, v] of recentResetCache.entries()) {
    if (v.expiresAt <= now) recentResetCache.delete(k);
  }

  const trimmedIdemKey = typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '';
  const scopedIdemKey = trimmedIdemKey ? `${userId}:${targetType}:${trimmedIdemKey}` : '';
  if (scopedIdemKey) {
    const cached = recentResetCache.get(scopedIdemKey);
    if (cached && cached.expiresAt > now) {
      return {
        ...cached.result,
        deduplicated: true
      };
    }
  }

  if (resetInFlight) {
    throw new Error('Operasi reset lain sedang berlangsung. Tunggu hingga proses sebelumnya selesai.');
  }

  assertSafeDestructiveOperation('SYSTEM_RESET', getDatabasePath());

  resetInFlight = true;
  const db = getDatabase();

  try {
    // 5. Mandatory automatic backup creation & verification BEFORE any destructive DELETE
    const backupCreator = _testHooks?.createBackup ?? backupService.createDatabaseBackup;
    let backup: { filename: string; checksum: string } | null = null;
    try {
      backup = backupCreator(userId, `Auto-backup wajib sebelum Reset Opsi ${policy.code} (${targetType})`);
    } catch (backupErr: unknown) {
      const bMsg = backupErr instanceof Error ? backupErr.message : String(backupErr);
      throw new Error(`Gagal membuat cadangan otomatis sebelum reset: ${bMsg}. Operasi reset dibatalkan demi keamanan data.`);
    }

    if (!backup || !backup.filename || !backup.checksum) {
      throw new Error('Gagal memverifikasi berkas cadangan otomatis sebelum reset. Operasi dibatalkan demi keamanan data.');
    }

    // Verify physical backup file exists & non-empty when using real backupService
    if (!_testHooks?.createBackup) {
      const backupFilePath = path.join(backupService.getBackupDirectory(), path.basename(backup.filename));
      if (!fs.existsSync(backupFilePath) || fs.statSync(backupFilePath).size === 0) {
        throw new Error('Berkas cadangan otomatis tidak ditemukan atau kosong di disk. Operasi reset dibatalkan.');
      }
    }

    // 6. Execute scope-specific reset inside strict SQLite ACID transaction (PRAGMA foreign_keys remains ON)
    let inTransaction = false;
    try {
      const fkState = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys?: number } | undefined;
      if (Number(fkState?.foreign_keys ?? 0) !== 1) {
        db.exec('PRAGMA foreign_keys = ON;');
      }

      db.exec('BEGIN IMMEDIATE TRANSACTION;');
      inTransaction = true;

      let deletedCounts: Record<string, number>;
      switch (targetType) {
        case 'EXAM_DATA':
          deletedCounts = resetExamResultsOnly(db);
          break;
        case 'SCHEDULES_SESSIONS':
          deletedCounts = resetSchedulesSessionsAndResults(db);
          break;
        case 'OPERATIONAL_DATA':
          deletedCounts = resetOperationalStudentsAndClasses(db, userId);
          break;
        case 'TOTAL_SYSTEM':
          deletedCounts = resetFactoryDefault(db, userId);
          break;
      }

      // Optional test hook to verify mid-transaction failure rollback
      if (_testHooks?.beforeCommit) {
        _testHooks.beforeCommit(db);
      }

      // Verify ZERO Foreign Key violations BEFORE committing!
      const fkViolations = db.prepare('PRAGMA foreign_key_check').all() as Array<{
        table: string;
        rowid: number | null;
        parent: string;
      }>;
      if (fkViolations.length > 0) {
        throw new Error(
          `Pelanggaran Foreign Key terdeteksi pasca-reset (${fkViolations.length} baris, contoh: ${fkViolations[0].table} -> ${fkViolations[0].parent}). Transaksi dibatalkan.`
        );
      }

      db.exec('COMMIT;');
      inTransaction = false;

      const totalDeleted = Object.values(deletedCounts).reduce((sum, n) => sum + n, 0);
      const summaryParts = Object.entries(deletedCounts)
        .filter(([, count]) => count > 0)
        .map(([tbl, count]) => `${tbl}=${count}`);
      const summaryStr = summaryParts.length > 0 ? summaryParts.join(', ') : 'tidak ada baris dihapus';

      const message = `Reset Opsi ${policy.code} (${policy.title}) berhasil dilaksanakan. Total dihapus: ${totalDeleted} record (${summaryStr}). Cadangan otomatis: ${backup.filename}`;

      // 7. Audit Logging (never includes passwords, tokens, or secrets)
      auditService.logAuditEvent(userId, 'SYSTEM_RESET', 'System', message, ipAddress);

      const result: ResetResult = {
        success: true,
        type: targetType,
        code: policy.code,
        backupFilename: backup.filename,
        backupChecksum: backup.checksum,
        deletedCounts,
        totalDeleted,
        message,
        timestamp: new Date().toISOString()
      };

      if (scopedIdemKey) {
        recentResetCache.set(scopedIdemKey, {
          result,
          expiresAt: Date.now() + IDEMPOTENCY_TTL_MS
        });
      }

      return result;
    } catch (err: unknown) {
      if (inTransaction) {
        try {
          db.exec('ROLLBACK;');
        } catch (rbErr) {
          console.error('[ResetService] Gagal mengeksekusi ROLLBACK:', rbErr);
        }
      }
      const errorMsg = err instanceof Error ? err.message : String(err);
      auditService.logAuditEvent(userId, 'RESET_FAILED', 'System', `Gagal reset Opsi ${policy.code} (${targetType}): ${errorMsg}`, ipAddress);
      throw new Error(`Proses reset gagal dan dibatalkan (Rollback): ${errorMsg}`);
    }
  } finally {
    resetInFlight = false;
  }
}
