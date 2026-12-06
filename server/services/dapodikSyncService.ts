import { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/connection.js';
import { logAuditEvent } from './auditService.js';
import { hashPassword } from './authService.js';
import * as backupService from './backupService.js';
import { sanitizeSecretFromText } from './dapodikCrypto.js';
import {
  DapodikClientError,
  fetchAllDapodikRows,
  fetchDapodikEndpoint,
  getEndpointTimeoutSettings
} from './dapodikClient.js';
import {
  DapodikEntityType,
  DapodikMappingStatus,
  isValidNip,
  isValidNisn,
  isValidNuptk,
  normalizeDigitsOnly,
  normalizeExternalId,
  normalizeLabelForMatch,
  resolveClassMatch,
  resolveDepartmentMatch,
  resolveStudentMatch,
  resolveTeacherMatch,
  upsertEntityMapping
} from './dapodikIdentityService.js';
import {
  deriveStudentNis,
  deriveStudentUsername,
  deriveTeacherUsername,
  generateStrongInitialPassword,
  isQualifyingTeacherGtk,
  OneTimeCredentialBatchMeta,
  ProvisionedCredentialRecord,
  storeOneTimeCredentialBatch
} from './dapodikAccountProvisioner.js';
import { loadActiveDapodikCredentials, recordSyncLog } from './dapodikProbeService.js';

export type DapodikSyncEntity = 'SCHOOL' | 'ROMBELS' | 'TEACHERS' | 'STUDENTS' | 'SUBJECT_REFERENCES';

const VALID_SYNC_ENTITIES = new Set<DapodikSyncEntity>([
  'SCHOOL',
  'ROMBELS',
  'TEACHERS',
  'STUDENTS',
  'SUBJECT_REFERENCES'
]);

const PRIVILEGED_ROLES = new Set(['admin', 'operator']);

export class DapodikSyncError extends Error {
  public readonly httpStatus: number;
  public readonly code: string;

  constructor(httpStatus: number, code: string, message: string) {
    super(message);
    this.name = 'DapodikSyncError';
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

export interface DapodikPreviewItem {
  dapodikId: string;
  label: string;
  secondaryKey: string | null;
  action:
    | 'CREATE'
    | 'CREATE_ACCOUNT'
    | 'UPDATE'
    | 'STAGE_MANUAL_ACCOUNT'
    | 'SKIP_NON_TEACHING_GTK'
    | 'SKIP_UNCHANGED'
    | 'SKIP_IGNORED'
    | 'INVALID'
    | 'CONFLICT';
  matchMethod: string;
  localId: number | null;
  note: string | null;
}

export interface DapodikSyncPreviewCounts {
  totalSource: number;
  toCreate: number;
  toUpdate: number;
  toStageManualAccount: number;
  toCreateAccounts: number;
  existingAccounts: number;
  nonTeachingGtkSkipped: number;
  invalidRows: number;
  toSkipUnchanged: number;
  toSkipIgnored: number;
  conflicts: number;
  missingInDapodik: number;
  nestedRombelMembers?: number;
  nestedPembelajaran?: number;
  departmentsToCreate?: number;
  subjectsToCreate?: number;
  subjectsToUpdate?: number;
}

export interface DapodikSyncPreviewResult {
  entityType: DapodikSyncEntity;
  mode: 'PREVIEW';
  previewedAt: string;
  semesterCode: string | null;
  endpointUsed: string;
  pagesFetched: number;
  paginationStoppedReason: string;
  schoolIdentity: {
    npsn: string;
    schoolName: string | null;
    dapodikSchoolId: string | null;
  };
  activeCbtSessionsCount: number;
  canApplyNow: boolean;
  counts: DapodikSyncPreviewCounts;
  policyNotices: string[];
  sampleItems: DapodikPreviewItem[];
  conflictItems: DapodikPreviewItem[];
}

export interface DapodikSyncApplyCounts {
  totalSource: number;
  inserted: number;
  updated: number;
  stagedManualAccount: number;
  accountsCreated: number;
  accountsExisting: number;
  nonTeachingGtkSkipped: number;
  invalidRows: number;
  skipped: number;
  conflicts: number;
  missingFlagged: number;
  nestedRombelMembersSynced?: number;
  nestedPembelajaranSynced?: number;
  departmentsCreated?: number;
  subjectsCreated?: number;
  subjectsUpdated?: number;
}

export interface DapodikSyncApplyResult {
  entityType: DapodikSyncEntity;
  mode: 'APPLY';
  appliedAt: string;
  semesterCode: string | null;
  endpointUsed: string;
  pagesFetched: number;
  backupFilename: string | null;
  counts: DapodikSyncApplyCounts;
  credentialBatch: OneTimeCredentialBatchMeta | null;
  summaryMessage: string;
}

export interface DapodikFullPreviewResult {
  mode: 'PREVIEW_ALL';
  previewedAt: string;
  semesterCode: string | null;
  schoolIdentity: {
    npsn: string;
    schoolName: string | null;
    dapodikSchoolId: string | null;
  };
  activeCbtSessionsCount: number;
  canApplyNow: boolean;
  kpi: {
    totalStudents: number;
    totalTeachers: number;
    totalRombels: number;
    totalDepartmentsToCreate: number;
    totalActiveSubjectsFromPembelajaran: number;
    newAccountsToCreate: number;
    existingAccounts: number;
    nonTeachingGtkSkipped: number;
    conflicts: number;
    invalidRows: number;
    missingInDapodik: number;
  };
  entities: Record<'SCHOOL' | 'ROMBELS' | 'TEACHERS' | 'STUDENTS', DapodikSyncPreviewResult>;
  subjectReferences?: DapodikSyncPreviewResult;
  policyNotices: string[];
}

export interface DapodikFullApplyResult {
  mode: 'APPLY_ALL';
  appliedAt: string;
  semesterCode: string | null;
  backupFilename: string | null;
  schoolIdentity: {
    npsn: string;
    schoolName: string | null;
    dapodikSchoolId: string | null;
  };
  kpi: {
    totalStudentsSynced: number;
    totalTeachersSynced: number;
    totalRombelsSynced: number;
    departmentsCreated: number;
    activeSubjectsCreated: number;
    activeSubjectsUpdated: number;
    accountsCreated: number;
    accountsExisting: number;
    nonTeachingGtkSkipped: number;
    conflicts: number;
    invalidRows: number;
    missingFlagged: number;
  };
  entities: Record<'SCHOOL' | 'ROMBELS' | 'TEACHERS' | 'STUDENTS', DapodikSyncApplyCounts>;
  subjectReferences?: DapodikSyncApplyCounts;
  credentialBatch: OneTimeCredentialBatchMeta | null;
  summaryMessage: string;
}

let activeSyncLock = false;

// ============================================================
// Pure Normalizers (Unit-Testable)
// ============================================================

export function normalizeSyncEntity(raw: unknown): DapodikSyncEntity {
  const norm = String(raw || '').trim().toUpperCase() as DapodikSyncEntity;
  if (!VALID_SYNC_ENTITIES.has(norm)) {
    throw new DapodikSyncError(
      400,
      'INVALID_ENTITY',
      `Entitas sinkronisasi "${raw}" tidak valid. Gunakan: SCHOOL, ROMBELS, TEACHERS, STUDENTS, atau SUBJECT_REFERENCES.`
    );
  }
  return norm;
}

export function normalizeDapodikLevel(raw: unknown): string {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === '10' || s === 'X' || s.startsWith('KELAS 10')) return 'X';
  if (s === '11' || s === 'XI' || s.startsWith('KELAS 11')) return 'XI';
  if (s === '12' || s === 'XII' || s.startsWith('KELAS 12')) return 'XII';
  if (s === '13' || s === 'XIII' || s.startsWith('KELAS 13')) return 'XIII';
  return 'XII';
}

export function normalizeDapodikGender(raw: unknown): 'L' | 'P' | null {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'L' || s === 'LAKI-LAKI' || s === 'LAKI LAKI' || s === 'M') return 'L';
  if (s === 'P' || s === 'PEREMPUAN' || s === 'F') return 'P';
  return null;
}

export function parseSemesterMetadata(semesterCode: string | null | undefined): {
  academicYear: string;
  semesterLabel: 'Ganjil' | 'Genap';
} | null {
  const clean = normalizeExternalId(semesterCode);
  if (!clean || !/^\d{4}[12]$/.test(clean)) return null;
  const startYear = parseInt(clean.slice(0, 4), 10);
  const semDigit = clean.slice(4, 5);
  return {
    academicYear: `${startYear}/${startYear + 1}`,
    semesterLabel: semDigit === '2' ? 'Genap' : 'Ganjil'
  };
}

export function deriveDepartmentCode(name: string, fallbackId: string): string {
  const words = normalizeLabelForMatch(name)
    .split(' ')
    .filter((w) => w.length > 0 && !['DAN', 'DI', 'KE', 'YANG'].includes(w));
  if (words.length >= 2) {
    const acronym = words.map((w) => w[0]).join('').slice(0, 8);
    if (acronym.length >= 2) return acronym;
  }
  if (words.length === 1 && words[0].length >= 2) {
    return words[0].slice(0, 8);
  }
  const cleanId = fallbackId.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase();
  return `JUR-${cleanId || 'SMK'}`;
}

export function deriveClassCode(name: string, fallbackId: string): string {
  const normalized = String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  if (normalized.length >= 2) return normalized;
  const cleanId = fallbackId.replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase();
  return `KLS-${cleanId || 'ROMBEL'}`;
}

export function deriveSubjectCode(name: string, dapodikSubjectId: string, level?: string | null): string {
  const words = normalizeLabelForMatch(name)
    .split(' ')
    .filter((w) => w.length > 0 && !['DAN', 'DI', 'KE', 'YANG', 'UNTUK', 'PADA'].includes(w));
  let prefix = 'MP';
  if (words.length >= 2) {
    prefix = words.map((w) => w[0]).join('').slice(0, 6);
  } else if (words.length === 1) {
    prefix = words[0].slice(0, 6);
  }
  const idPart = String(dapodikSubjectId || '').replace(/[^A-Za-z0-9]/g, '').slice(-5).toUpperCase();
  const levelPart = level ? `-${level.toUpperCase()}` : '';
  return `${prefix}${levelPart}-${idPart || 'DPD'}`.slice(0, 28);
}

export function formatDapodikSchoolAddress(row: Record<string, any>): string | null {
  const parts = [
    normalizeExternalId(row.alamat_jalan),
    normalizeExternalId(row.desa_kelurahan),
    normalizeExternalId(row.kecamatan),
    normalizeExternalId(row.kabupaten_kota),
    normalizeExternalId(row.provinsi)
  ].filter(Boolean) as string[];
  if (parts.length === 0) return null;
  return parts.join(', ');
}

function getActiveCbtSessionsCount(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT COUNT(*) as c FROM exam_sessions WHERE status = 'IN_PROGRESS'")
    .get() as { c: number };
  return row?.c ?? 0;
}

function assertNoActiveCbtSessions(db: DatabaseSync): void {
  const activeCount = getActiveCbtSessionsCount(db);
  if (activeCount > 0) {
    throw new DapodikSyncError(
      409,
      'ACTIVE_CBT_SESSION_GUARD',
      `Sinkronisasi Apply ditolak sementara karena terdapat ${activeCount} sesi ujian CBT yang sedang berlangsung (IN_PROGRESS). Tunggu seluruh peserta selesai ujian agar data kelas dan peserta tidak terganggu.`
    );
  }
}

function resolveRoleId(roleName: 'guru' | 'peserta', db: DatabaseSync): number {
  const row = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName) as { id: number } | undefined;
  if (!row) {
    throw new DapodikSyncError(500, 'ROLE_NOT_FOUND', `Role "${roleName}" tidak ditemukan di tabel roles.`);
  }
  return row.id;
}

async function assertVerifiedSchoolIdentity(
  creds: ReturnType<typeof loadActiveDapodikCredentials>,
  db: DatabaseSync,
  semesterOverride?: string | null
): Promise<{
  npsn: string;
  schoolName: string | null;
  dapodikSchoolId: string | null;
  semesterCode: string | null;
  rawSchoolRow: Record<string, any>;
}> {
  const localSchool = db
    .prepare('SELECT school_name, npsn FROM school_settings WHERE id = 1')
    .get() as { school_name?: string; npsn?: string } | undefined;

  if (!localSchool?.npsn || !localSchool.npsn.trim()) {
    throw new DapodikSyncError(
      400,
      'LOCAL_NPSN_MISSING',
      'NPSN pada Pengaturan Sekolah TKA belum diisi. Lengkapi NPSN sekolah terlebih dahulu.'
    );
  }
  if (localSchool.npsn.trim() !== creds.npsn.trim()) {
    throw new DapodikSyncError(
      400,
      'CONFIG_NPSN_MISMATCH',
      `NPSN pada konfigurasi Dapodik (${creds.npsn}) berbeda dengan Pengaturan Sekolah TKA (${localSchool.npsn}).`
    );
  }

  const effectiveSem = normalizeExternalId(semesterOverride) || creds.semesterCode;
  const timeoutApplied = getEndpointTimeoutSettings('getSekolah');
  const sekolahRes = await fetchDapodikEndpoint({
    host: creds.host,
    port: creds.port,
    token: creds.token,
    endpoint: 'getSekolah',
    npsn: creds.npsn,
    semesterCode: effectiveSem,
    connectTimeoutMs: timeoutApplied.connectTimeoutMs,
    responseTimeoutMs: timeoutApplied.responseTimeoutMs
  });

  const row = sekolahRes.rawRows[0] || {};
  const remoteNpsn = normalizeExternalId(row.npsn);
  if (!remoteNpsn) {
    throw new DapodikSyncError(
      400,
      'DAPODIK_NPSN_MISSING',
      `Endpoint getSekolah tidak mengembalikan nilai NPSN (shape: ${sekolahRes.responseShape}). Sinkronisasi dibatalkan demi keamanan identitas sekolah.`
    );
  }
  if (remoteNpsn !== localSchool.npsn.trim()) {
    throw new DapodikSyncError(
      400,
      'DAPODIK_NPSN_MISMATCH',
      `NPSN Web Service Dapodik (${remoteNpsn}) tidak cocok dengan NPSN resmi sekolah di TKA (${localSchool.npsn}). Sinkronisasi dibatalkan.`
    );
  }

  return {
    npsn: remoteNpsn,
    schoolName: normalizeExternalId(row.nama || row.nama_sekolah),
    dapodikSchoolId: normalizeExternalId(row.sekolah_id),
    semesterCode: normalizeExternalId(semesterOverride) || normalizeExternalId(row.semester_id) || creds.semesterCode,
    rawSchoolRow: row
  };
}

function getManualMappingOverride(
  entityType: DapodikEntityType,
  dapodikId: string,
  db: DatabaseSync
): { mapping_status: DapodikMappingStatus; local_table: string | null; local_id: number | null } | undefined {
  return db
    .prepare(
      `SELECT mapping_status, local_table, local_id
       FROM dapodik_entity_mappings
       WHERE entity_type = ? AND dapodik_id = ?`
    )
    .get(entityType, dapodikId) as
    | { mapping_status: DapodikMappingStatus; local_table: string | null; local_id: number | null }
    | undefined;
}

function getOrEnsureActiveAcademicYearId(semesterCode: string | null, db: DatabaseSync): number {
  const semMeta = parseSemesterMetadata(semesterCode);
  if (semesterCode) {
    const bySem = db
      .prepare('SELECT id FROM academic_years WHERE dapodik_semester_id = ? OR code = ? LIMIT 1')
      .get(semesterCode, semesterCode) as { id: number } | undefined;
    if (bySem) return bySem.id;
  }
  const active = db
    .prepare('SELECT id FROM academic_years WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
    .get() as { id: number } | undefined;
  if (active) return active.id;

  const anyRow = db.prepare('SELECT id FROM academic_years ORDER BY id DESC LIMIT 1').get() as
    | { id: number }
    | undefined;
  if (anyRow) return anyRow.id;

  const code = semesterCode || '20261';
  const name = semMeta ? `${semMeta.academicYear} ${semMeta.semesterLabel}` : `Semester ${code}`;
  const semLabel = semMeta?.semesterLabel || 'Ganjil';
  const res = db
    .prepare(
      `INSERT INTO academic_years (code, name, semester, is_active, dapodik_semester_id)
       VALUES (?, ?, ?, 1, ?)`
    )
    .run(code, name, semLabel, semesterCode);
  return Number(res.lastInsertRowid);
}

function getDefaultDepartmentId(db: DatabaseSync): number {
  const first = db.prepare('SELECT id FROM departments ORDER BY id ASC LIMIT 1').get() as
    | { id: number }
    | undefined;
  if (first) return first.id;
  const res = db
    .prepare("INSERT INTO departments (code, name, description) VALUES ('UMUM', 'Umum SMK', 'Jurusan default sinkronisasi Dapodik')")
    .run();
  return Number(res.lastInsertRowid);
}

function getOrEnsureFallbackDapodikClass(
  semesterCode: string | null,
  db: DatabaseSync
): { id: number; department_id: number; name: string } {
  const existing = db
    .prepare("SELECT id, department_id, name FROM classes WHERE code = 'DPD-UNASSIGNED' LIMIT 1")
    .get() as { id: number; department_id: number; name: string } | undefined;
  if (existing) return existing;

  const firstClass = db
    .prepare('SELECT id, department_id, name FROM classes ORDER BY id ASC LIMIT 1')
    .get() as { id: number; department_id: number; name: string } | undefined;
  if (firstClass) return firstClass;

  const deptId = getDefaultDepartmentId(db);
  const ayId = getOrEnsureActiveAcademicYearId(semesterCode, db);
  const ins = db
    .prepare(`
      INSERT INTO classes (code, name, level, department_id, academic_year_id, dapodik_sync_status)
      VALUES ('DPD-UNASSIGNED', 'Belum Terpetakan (Dapodik)', 'X', ?, ?, 'SYNCED')
    `)
    .run(deptId, ayId);
  return { id: Number(ins.lastInsertRowid), department_id: deptId, name: 'Belum Terpetakan (Dapodik)' };
}

function generateUniqueCode(
  table: 'departments' | 'classes' | 'subjects',
  baseCode: string,
  db: DatabaseSync
): string {
  let candidate = baseCode;
  let suffix = 1;
  while (db.prepare(`SELECT id FROM ${table} WHERE code = ?`).get(candidate) !== undefined) {
    candidate = `${baseCode.slice(0, 24)}-${suffix}`;
    suffix++;
  }
  return candidate;
}

function isUsernameTaken(username: string, db: DatabaseSync): boolean {
  return db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1').get(username) !== undefined;
}

function isStudentNisTaken(nis: string, db: DatabaseSync): boolean {
  return db.prepare('SELECT id FROM students WHERE nis = ? LIMIT 1').get(nis) !== undefined;
}

function hasActivePembelajaranInDb(
  ptkId: string,
  ptkTerdaftarId: string | null,
  db: DatabaseSync
): boolean {
  const byPtk = db
    .prepare('SELECT 1 as ok FROM dapodik_pembelajaran WHERE dapodik_ptk_id = ? LIMIT 1')
    .get(ptkId);
  if (byPtk) return true;
  if (ptkTerdaftarId) {
    const byReg = db
      .prepare('SELECT 1 as ok FROM dapodik_pembelajaran WHERE dapodik_ptk_terdaftar_id = ? LIMIT 1')
      .get(ptkTerdaftarId);
    if (byReg) return true;
  }
  return false;
}

function safeUpdateLinkedUserProfile(
  userId: number | null | undefined,
  fullName: string,
  email: string | null | undefined,
  phone: string | null | undefined,
  db: DatabaseSync
): void {
  if (!userId) return;
  const userRow = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, r.name as role_name
       FROM users u JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?`
    )
    .get(userId) as
    | { id: number; full_name: string; email: string | null; phone: string | null; role_name: string }
    | undefined;
  if (!userRow) return;

  // NEVER alter Admin or Operator accounts during Dapodik sync!
  if (PRIVILEGED_ROLES.has(userRow.role_name)) return;

  // NEVER overwrite username, password_hash, salt, must_change_password, role_id, or manually toggled is_active!
  const nextEmail = email !== undefined ? (email || userRow.email) : userRow.email;
  const nextPhone = phone !== undefined ? (phone || userRow.phone) : userRow.phone;
  if (userRow.full_name !== fullName || userRow.email !== nextEmail || userRow.phone !== nextPhone) {
    db.prepare(
      'UPDATE users SET full_name = ?, email = ?, phone = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(fullName, nextEmail, nextPhone, userId);
  }
}

/**
 * Resolve or upsert an active school subject in TKA `subjects` derived strictly from
 * Dapodik nested `pembelajaran` (NEVER from the 5,544 national `getMataPelajaran` catalog).
 */
function resolveActiveSubjectMatchForPembelajaran(
  mapelId: string,
  mapelName: string,
  departmentId: number | null,
  level: string | null,
  db: DatabaseSync
): { matched: boolean; subjectId: number | null; matchMethod: string } {
  // 1. Check dapodik_subject_references manual/existing mapping
  const refRow = db
    .prepare('SELECT mapped_subject_id FROM dapodik_subject_references WHERE dapodik_subject_id = ?')
    .get(mapelId) as { mapped_subject_id: number | null } | undefined;
  if (refRow?.mapped_subject_id) {
    const exists = db.prepare('SELECT id FROM subjects WHERE id = ?').get(refRow.mapped_subject_id) as
      | { id: number }
      | undefined;
    if (exists) {
      return { matched: true, subjectId: exists.id, matchMethod: 'SUBJECT_REF_MAP' };
    }
  }

  // 2. Check direct subjects.dapodik_subject_id (prefer matching level & department, then same dapodik_subject_id)
  const byDapodikId = db
    .prepare('SELECT id, department_id, level FROM subjects WHERE dapodik_subject_id = ?')
    .all(mapelId) as Array<{ id: number; department_id: number | null; level: string | null }>;
  if (byDapodikId.length > 0) {
    const exactScope = byDapodikId.find(
      (s) =>
        (departmentId ? s.department_id === departmentId : true) &&
        (level ? s.level === level : true)
    );
    const chosen = exactScope || byDapodikId[0];
    return { matched: true, subjectId: chosen.id, matchMethod: 'DAPODIK_SUBJECT_ID' };
  }

  // 3. Deterministic exact normalized name match on unlinked local subject
  const normTarget = normalizeLabelForMatch(mapelName);
  if (normTarget) {
    const allSubjects = db
      .prepare('SELECT id, name, dapodik_subject_id, department_id, level FROM subjects')
      .all() as Array<{
      id: number;
      name: string;
      dapodik_subject_id: string | null;
      department_id: number | null;
      level: string | null;
    }>;

    const exactNameMatches = allSubjects.filter(
      (s) =>
        normalizeLabelForMatch(s.name) === normTarget &&
        (!s.dapodik_subject_id || s.dapodik_subject_id === mapelId)
    );
    if (exactNameMatches.length === 1) {
      return { matched: true, subjectId: exactNameMatches[0].id, matchMethod: 'NAME_NORMALIZED' };
    }
    if (exactNameMatches.length > 1) {
      const scoped = exactNameMatches.find(
        (s) =>
          (departmentId ? s.department_id === departmentId : false) ||
          (level ? s.level === level : false)
      );
      if (scoped) {
        return { matched: true, subjectId: scoped.id, matchMethod: 'NAME_NORMALIZED' };
      }
    }
  }

  return { matched: false, subjectId: null, matchMethod: 'UNMATCHED' };
}

async function fetchGtkOrPtkRows(
  creds: ReturnType<typeof loadActiveDapodikCredentials>,
  semesterCode?: string | null
) {
  const effectiveSem = normalizeExternalId(semesterCode) || creds.semesterCode;
  const gtkTimeout = getEndpointTimeoutSettings('getGtk');
  try {
    const res = await fetchAllDapodikRows({
      host: creds.host,
      port: creds.port,
      token: creds.token,
      endpoint: 'getGtk',
      npsn: creds.npsn,
      semesterCode: effectiveSem,
      connectTimeoutMs: gtkTimeout.connectTimeoutMs,
      responseTimeoutMs: gtkTimeout.responseTimeoutMs
    });
    return { ...res, endpointUsed: 'getGtk' as const };
  } catch (err) {
    // Only fall back to optional legacy getPTK if getGtk returns HTTP 4xx/404
    if (err instanceof DapodikClientError && err.category === 'HTTP_4XX') {
      const ptkTimeout = getEndpointTimeoutSettings('getPTK');
      const fallback = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getPTK',
        npsn: creds.npsn,
        semesterCode: effectiveSem,
        connectTimeoutMs: ptkTimeout.connectTimeoutMs,
        responseTimeoutMs: ptkTimeout.responseTimeoutMs
      });
      return { ...fallback, endpointUsed: 'getPTK' as const };
    }
    throw err;
  }
}

// ============================================================
// SHARED PREVIEW EVALUATORS (STRICTLY READ-ONLY)
// ============================================================

function createEmptyPreviewCounts(): DapodikSyncPreviewCounts {
  return {
    totalSource: 0,
    toCreate: 0,
    toUpdate: 0,
    toStageManualAccount: 0,
    toCreateAccounts: 0,
    existingAccounts: 0,
    nonTeachingGtkSkipped: 0,
    invalidRows: 0,
    toSkipUnchanged: 0,
    toSkipIgnored: 0,
    conflicts: 0,
    missingInDapodik: 0
  };
}

function createEmptyApplyCounts(totalSource: number = 0): DapodikSyncApplyCounts {
  return {
    totalSource,
    inserted: 0,
    updated: 0,
    stagedManualAccount: 0,
    accountsCreated: 0,
    accountsExisting: 0,
    nonTeachingGtkSkipped: 0,
    invalidRows: 0,
    skipped: 0,
    conflicts: 0,
    missingFlagged: 0
  };
}

function evaluateEntityPreview(params: {
  entityType: DapodikSyncEntity;
  school: {
    npsn: string;
    schoolName: string | null;
    dapodikSchoolId: string | null;
    semesterCode: string | null;
    rawSchoolRow: Record<string, any>;
  };
  sourceRows: any[];
  endpointUsed: string;
  pagesFetched: number;
  paginationStoppedReason: string;
  effectiveSemester: string | null;
  activeCbtSessionsCount: number;
  knownPembelajaranPtkIds?: Set<string>;
  db: DatabaseSync;
}): DapodikSyncPreviewResult {
  const {
    entityType,
    school,
    sourceRows,
    endpointUsed,
    pagesFetched,
    paginationStoppedReason,
    effectiveSemester,
    activeCbtSessionsCount,
    knownPembelajaranPtkIds,
    db
  } = params;

  const policyNotices: string[] = [
    'Mode Dry-Run Preview bersifat read-only dan tidak mengubah baris database mana pun.',
    'Dapodik adalah sumber utama data master: siswa baru dan guru pengampu baru akan langsung dimasukkan ke master TKA serta dibuatkan akun login otomatis (password acak kuat + wajib ganti saat login pertama).',
    'Akun eksisting yang sudah diedit manual (username, status nonaktif, atau password) dilindungi dan TIDAK akan ditimpa ulang.'
  ];

  const sampleItems: DapodikPreviewItem[] = [];
  const conflictItems: DapodikPreviewItem[] = [];
  const pushItem = (item: DapodikPreviewItem) => {
    if (item.action === 'CONFLICT' && conflictItems.length < 50) {
      conflictItems.push(item);
    }
    if (sampleItems.length < 25) {
      sampleItems.push(item);
    }
  };

  const counts = createEmptyPreviewCounts();

  if (entityType === 'SCHOOL') {
    counts.totalSource = 1;
    const localSchool = db
      .prepare('SELECT id, school_name, npsn, address, academic_year, semester, dapodik_school_id, dapodik_semester_id FROM school_settings WHERE id = 1')
      .get() as any;

    const nextAddress = formatDapodikSchoolAddress(school.rawSchoolRow) || localSchool?.address || null;
    const semMeta = parseSemesterMetadata(effectiveSemester);
    const nextAcademicYear = semMeta?.academicYear || localSchool?.academic_year;
    const nextSemester = semMeta?.semesterLabel || localSchool?.semester;

    const changed =
      localSchool?.dapodik_school_id !== school.dapodikSchoolId ||
      (effectiveSemester && localSchool?.dapodik_semester_id !== effectiveSemester) ||
      (school.schoolName && localSchool?.school_name !== school.schoolName) ||
      (nextAddress && localSchool?.address !== nextAddress) ||
      localSchool?.academic_year !== nextAcademicYear ||
      localSchool?.semester !== nextSemester;

    if (changed) counts.toUpdate = 1;
    else counts.toSkipUnchanged = 1;

    pushItem({
      dapodikId: school.dapodikSchoolId || school.npsn,
      label: school.schoolName || localSchool?.school_name || 'Sekolah',
      secondaryKey: school.npsn,
      action: changed ? 'UPDATE' : 'SKIP_UNCHANGED',
      matchMethod: 'NPSN_VERIFIED',
      localId: 1,
      note: changed
        ? 'Memperbarui identitas profil sekolah & semester Dapodik (logo lokal dipertahankan).'
        : 'Identitas sekolah sudah mutakhir.'
    });
  } else if (entityType === 'ROMBELS') {
    counts.totalSource = sourceRows.length;
    counts.nestedRombelMembers = 0;
    counts.nestedPembelajaran = 0;
    counts.departmentsToCreate = 0;
    counts.subjectsToCreate = 0;
    counts.subjectsToUpdate = 0;

    const seenRombelIds = new Set<string>();
    const seenNewDeptKeys = new Set<string>();
    const seenNewSubjectKeys = new Set<string>();

    for (const row of sourceRows) {
      const rombelId = normalizeExternalId(row.rombongan_belajar_id);
      const nama = normalizeExternalId(row.nama);
      if (!rombelId || !nama) {
        counts.invalidRows++;
        continue;
      }
      seenRombelIds.add(rombelId);

      const level = normalizeDapodikLevel(row.tingkat_pendidikan_id || row.tingkat_pendidikan_id_str);

      if (Array.isArray(row.anggota_rombel)) {
        counts.nestedRombelMembers += row.anggota_rombel.length;
      }

      const jurusanId = normalizeExternalId(row.jurusan_id);
      const jurusanName = normalizeExternalId(row.jurusan_id_str || row.nama_jurusan);
      let resolvedDeptId: number | null = null;
      if (jurusanId || jurusanName) {
        const deptMatch = resolveDepartmentMatch({ jurusanId, jurusanName }, db);
        if (deptMatch.matched && deptMatch.localId) {
          resolvedDeptId = deptMatch.localId;
        } else {
          const deptKey = jurusanId || normalizeLabelForMatch(jurusanName);
          if (deptKey && !seenNewDeptKeys.has(deptKey)) {
            seenNewDeptKeys.add(deptKey);
            counts.departmentsToCreate++;
          }
        }
      }

      if (Array.isArray(row.pembelajaran)) {
        counts.nestedPembelajaran += row.pembelajaran.length;
        for (const pmb of row.pembelajaran) {
          const mapelId = normalizeExternalId(pmb?.mata_pelajaran_id);
          const mapelName = normalizeExternalId(pmb?.mata_pelajaran_id_str || pmb?.nama_mata_pelajaran);
          if (!mapelId || !mapelName) continue;
          const subjMatch = resolveActiveSubjectMatchForPembelajaran(mapelId, mapelName, resolvedDeptId, level, db);
          if (subjMatch.matched) {
            counts.subjectsToUpdate++;
          } else {
            const subKey = `${mapelId}:${level}:${resolvedDeptId || jurusanId || 'any'}`;
            if (!seenNewSubjectKeys.has(subKey)) {
              seenNewSubjectKeys.add(subKey);
              counts.subjectsToCreate++;
            }
          }
        }
      }

      const override = getManualMappingOverride('CLASS', rombelId, db);
      if (override?.mapping_status === 'IGNORED') {
        counts.toSkipIgnored++;
        pushItem({
          dapodikId: rombelId,
          label: nama,
          secondaryKey: normalizeExternalId(row.semester_id),
          action: 'SKIP_IGNORED',
          matchMethod: 'MANUAL',
          localId: null,
          note: 'Ditandai IGNORED oleh Operator.'
        });
        continue;
      }

      if (override?.mapping_status === 'MAPPED' && override.local_id) {
        counts.toUpdate++;
        pushItem({
          dapodikId: rombelId,
          label: nama,
          secondaryKey: normalizeExternalId(row.semester_id),
          action: 'UPDATE',
          matchMethod: 'MAPPING_TABLE',
          localId: override.local_id,
          note: 'Cocok via tabel pemetaan manual.'
        });
        continue;
      }

      const match = resolveClassMatch({ rombonganBelajarId: rombelId, nama }, db);
      if (match.conflictReason) {
        counts.conflicts++;
        pushItem({
          dapodikId: rombelId,
          label: nama,
          secondaryKey: normalizeExternalId(row.semester_id),
          action: 'CONFLICT',
          matchMethod: match.matchMethod,
          localId: match.localId,
          note: match.conflictReason
        });
      } else if (match.matched && match.localId) {
        const existing = db
          .prepare('SELECT name, level, dapodik_rombel_id, dapodik_sync_status FROM classes WHERE id = ?')
          .get(match.localId) as any;
        const unchanged =
          existing?.dapodik_rombel_id === rombelId &&
          existing?.name === nama &&
          existing?.level === level &&
          existing?.dapodik_sync_status === 'SYNCED';
        if (unchanged) {
          counts.toSkipUnchanged++;
          pushItem({
            dapodikId: rombelId,
            label: nama,
            secondaryKey: normalizeExternalId(row.semester_id),
            action: 'SKIP_UNCHANGED',
            matchMethod: match.matchMethod,
            localId: match.localId,
            note: 'Data kelas sudah mutakhir.'
          });
        } else {
          counts.toUpdate++;
          pushItem({
            dapodikId: rombelId,
            label: nama,
            secondaryKey: normalizeExternalId(row.semester_id),
            action: 'UPDATE',
            matchMethod: match.matchMethod,
            localId: match.localId,
            note: 'Memperbarui nama/tingkat/jurusan rombel & mapel aktif pembelajaran.'
          });
        }
      } else {
        counts.toCreate++;
        pushItem({
          dapodikId: rombelId,
          label: nama,
          secondaryKey: normalizeExternalId(row.semester_id),
          action: 'CREATE',
          matchMethod: 'UNMATCHED',
          localId: null,
          note: 'Rombel baru akan ditambahkan langsung ke master classes.'
        });
      }
    }

    const linkedClasses = db
      .prepare("SELECT dapodik_rombel_id FROM classes WHERE dapodik_rombel_id IS NOT NULL AND dapodik_sync_status != 'MISSING_IN_DAPODIK'")
      .all() as Array<{ dapodik_rombel_id: string }>;
    counts.missingInDapodik = linkedClasses.filter((c) => !seenRombelIds.has(c.dapodik_rombel_id)).length;
  } else if (entityType === 'TEACHERS') {
    counts.totalSource = sourceRows.length;
    const seenPtkIds = new Set<string>();

    for (const row of sourceRows) {
      const ptkId = normalizeExternalId(row.ptk_id);
      const fullName = normalizeExternalId(row.nama || row.nama_ptk);
      if (!ptkId || !fullName) {
        counts.invalidRows++;
        continue;
      }
      seenPtkIds.add(ptkId);

      const ptkTerdaftarId = normalizeExternalId(row.ptk_terdaftar_id);
      const nip = isValidNip(row.nip) ? normalizeDigitsOnly(row.nip) : null;
      const nuptk = isValidNuptk(row.nuptk) ? normalizeDigitsOnly(row.nuptk) : null;
      const secondaryKey = nip || nuptk;

      const override = getManualMappingOverride('TEACHER', ptkId, db);
      if (override?.mapping_status === 'IGNORED') {
        counts.toSkipIgnored++;
        continue;
      }
      if (override?.mapping_status === 'MAPPED' && override.local_id) {
        counts.toUpdate++;
        counts.existingAccounts++;
        pushItem({
          dapodikId: ptkId,
          label: fullName,
          secondaryKey,
          action: 'UPDATE',
          matchMethod: 'MAPPING_TABLE',
          localId: override.local_id,
          note: 'Cocok via pemetaan manual (akun eksisting dipertahankan).'
        });
        continue;
      }

      const match = resolveTeacherMatch({ ptkId, nip, nuptk }, db);
      if (match.conflictReason) {
        counts.conflicts++;
        pushItem({
          dapodikId: ptkId,
          label: fullName,
          secondaryKey,
          action: 'CONFLICT',
          matchMethod: match.matchMethod,
          localId: match.localId,
          note: match.conflictReason
        });
      } else if (match.matched && match.localId) {
        counts.existingAccounts++;
        const existing = db
          .prepare('SELECT full_name, nip, nuptk, dapodik_ptk_id, dapodik_sync_status FROM teachers WHERE id = ?')
          .get(match.localId) as any;
        const unchanged =
          existing?.dapodik_ptk_id === ptkId &&
          existing?.full_name === fullName &&
          (nip ? existing?.nip === nip : true) &&
          (nuptk ? existing?.nuptk === nuptk : true) &&
          existing?.dapodik_sync_status === 'SYNCED';

        if (unchanged) {
          counts.toSkipUnchanged++;
          pushItem({
            dapodikId: ptkId,
            label: fullName,
            secondaryKey,
            action: 'SKIP_UNCHANGED',
            matchMethod: match.matchMethod,
            localId: match.localId,
            note: 'Data guru & akun sudah sinkron.'
          });
        } else {
          counts.toUpdate++;
          pushItem({
            dapodikId: ptkId,
            label: fullName,
            secondaryKey,
            action: 'UPDATE',
            matchMethod: match.matchMethod,
            localId: match.localId,
            note: 'Memperbarui profil guru eksisting (password & username manual tetap aman).'
          });
        }
      } else {
        const hasPembelajaran =
          Boolean(knownPembelajaranPtkIds?.has(ptkId)) ||
          (ptkTerdaftarId ? Boolean(knownPembelajaranPtkIds?.has(ptkTerdaftarId)) : false) ||
          hasActivePembelajaranInDb(ptkId, ptkTerdaftarId, db);
        const qualification = isQualifyingTeacherGtk(row, hasPembelajaran);

        if (qualification.qualifies) {
          counts.toCreate++;
          counts.toCreateAccounts++;
          pushItem({
            dapodikId: ptkId,
            label: fullName,
            secondaryKey,
            action: 'CREATE_ACCOUNT',
            matchMethod: 'UNMATCHED',
            localId: null,
            note: `Guru baru (${qualification.jenisPtkLabel || 'Pengampu'}) — akan ditambahkan ke master teachers & dibuatkan akun login guru otomatis.`
          });
        } else {
          counts.nonTeachingGtkSkipped++;
          counts.toSkipIgnored++;
          pushItem({
            dapodikId: ptkId,
            label: fullName,
            secondaryKey,
            action: 'SKIP_NON_TEACHING_GTK',
            matchMethod: 'UNMATCHED',
            localId: null,
            note: `Tenaga kependidikan non-pengajar (${qualification.jenisPtkLabel || 'Tendik'}) — tidak dibuatkan akun guru otomatis.`
          });
        }
      }
    }

    const linkedTeachers = db
      .prepare("SELECT dapodik_ptk_id FROM teachers WHERE dapodik_ptk_id IS NOT NULL AND dapodik_sync_status != 'MISSING_IN_DAPODIK'")
      .all() as Array<{ dapodik_ptk_id: string }>;
    counts.missingInDapodik = linkedTeachers.filter((t) => !seenPtkIds.has(t.dapodik_ptk_id)).length;
  } else if (entityType === 'STUDENTS') {
    counts.totalSource = sourceRows.length;
    const seenStudentIds = new Set<string>();

    for (const row of sourceRows) {
      const pdId = normalizeExternalId(row.peserta_didik_id);
      const fullName = normalizeExternalId(row.nama || row.nama_peserta_didik);
      if (!pdId || !fullName) {
        counts.invalidRows++;
        continue;
      }
      seenStudentIds.add(pdId);

      const nisn = isValidNisn(row.nisn) ? normalizeDigitsOnly(row.nisn) : null;
      const nipd = normalizeExternalId(row.nipd);
      const rombelId = normalizeExternalId(row.rombongan_belajar_id);
      const secondaryKey = nisn || nipd;

      const override = getManualMappingOverride('STUDENT', pdId, db);
      if (override?.mapping_status === 'IGNORED') {
        counts.toSkipIgnored++;
        continue;
      }
      if (override?.mapping_status === 'MAPPED' && override.local_id) {
        counts.toUpdate++;
        counts.existingAccounts++;
        pushItem({
          dapodikId: pdId,
          label: fullName,
          secondaryKey,
          action: 'UPDATE',
          matchMethod: 'MAPPING_TABLE',
          localId: override.local_id,
          note: 'Cocok via pemetaan manual (akun eksisting dipertahankan).'
        });
        continue;
      }

      const match = resolveStudentMatch({ pesertaDidikId: pdId, nisn, nipd }, db);
      if (match.conflictReason) {
        counts.conflicts++;
        pushItem({
          dapodikId: pdId,
          label: fullName,
          secondaryKey,
          action: 'CONFLICT',
          matchMethod: match.matchMethod,
          localId: match.localId,
          note: match.conflictReason
        });
      } else if (match.matched && match.localId) {
        counts.existingAccounts++;
        const existing = db
          .prepare(
            'SELECT full_name, nisn, dapodik_student_id, dapodik_rombel_id, class_id, dapodik_sync_status FROM students WHERE id = ?'
          )
          .get(match.localId) as any;

        const mappedClass = rombelId
          ? (db.prepare('SELECT id FROM classes WHERE dapodik_rombel_id = ?').get(rombelId) as { id: number } | undefined)
          : undefined;

        const unchanged =
          existing?.dapodik_student_id === pdId &&
          existing?.full_name === fullName &&
          (nisn ? existing?.nisn === nisn : true) &&
          (rombelId ? existing?.dapodik_rombel_id === rombelId : true) &&
          (mappedClass ? existing?.class_id === mappedClass.id : true) &&
          existing?.dapodik_sync_status === 'SYNCED';

        if (unchanged) {
          counts.toSkipUnchanged++;
          pushItem({
            dapodikId: pdId,
            label: fullName,
            secondaryKey,
            action: 'SKIP_UNCHANGED',
            matchMethod: match.matchMethod,
            localId: match.localId,
            note: 'Data peserta didik & akun sudah mutakhir.'
          });
        } else {
          counts.toUpdate++;
          const classMoved = mappedClass && existing?.class_id !== mappedClass.id;
          pushItem({
            dapodikId: pdId,
            label: fullName,
            secondaryKey,
            action: 'UPDATE',
            matchMethod: match.matchMethod,
            localId: match.localId,
            note: classMoved
              ? 'Memperbarui profil & memindahkan kelas siswa sesuai rombel Dapodik (riwayat nilai ujian lama tetap aman).'
              : 'Memperbarui identitas & profil siswa eksisting.'
          });
        }
      } else {
        counts.toCreate++;
        counts.toCreateAccounts++;
        pushItem({
          dapodikId: pdId,
          label: fullName,
          secondaryKey,
          action: 'CREATE_ACCOUNT',
          matchMethod: 'UNMATCHED',
          localId: null,
          note: 'Peserta didik baru — akan ditambahkan ke master students & dibuatkan akun login peserta otomatis.'
        });
      }
    }

    const linkedStudents = db
      .prepare("SELECT dapodik_student_id FROM students WHERE dapodik_student_id IS NOT NULL AND dapodik_sync_status != 'MISSING_IN_DAPODIK'")
      .all() as Array<{ dapodik_student_id: string }>;
    counts.missingInDapodik = linkedStudents.filter((s) => !seenStudentIds.has(s.dapodik_student_id)).length;
  } else if (entityType === 'SUBJECT_REFERENCES') {
    counts.totalSource = sourceRows.length;
    policyNotices.push(
      `Isolasi Katalog Referensi: ${sourceRows.length} entri getMataPelajaran HANYA disimpan di tabel dapodik_subject_references dan TIDAK pernah diimpor otomatis ke master subjects TKA. Master subjects TKA hanya berasal dari pembelajaran aktif rombel.`
    );

    const existingMap = new Map<string, string>();
    const existingRows = db
      .prepare('SELECT dapodik_subject_id, name FROM dapodik_subject_references')
      .all() as Array<{ dapodik_subject_id: string; name: string }>;
    for (const r of existingRows) {
      existingMap.set(r.dapodik_subject_id, r.name);
    }

    for (const row of sourceRows) {
      const subjectId = normalizeExternalId(row.mata_pelajaran_id);
      const name = normalizeExternalId(row.nama || row.mata_pelajaran_id_str) || 'Referensi Mapel';
      if (!subjectId) {
        counts.invalidRows++;
        continue;
      }

      if (!existingMap.has(subjectId)) {
        counts.toCreate++;
        pushItem({
          dapodikId: subjectId,
          label: name,
          secondaryKey: normalizeExternalId(row.kurikulum_id),
          action: 'CREATE',
          matchMethod: 'UNMATCHED',
          localId: null,
          note: 'Disimpan ke tabel referensi terisolasi dapodik_subject_references.'
        });
      } else if (existingMap.get(subjectId) !== name) {
        counts.toUpdate++;
        pushItem({
          dapodikId: subjectId,
          label: name,
          secondaryKey: normalizeExternalId(row.kurikulum_id),
          action: 'UPDATE',
          matchMethod: 'UUID',
          localId: null,
          note: 'Memperbarui nama referensi mapel.'
        });
      } else {
        counts.toSkipUnchanged++;
      }
    }
  }

  return {
    entityType,
    mode: 'PREVIEW',
    previewedAt: new Date().toISOString(),
    semesterCode: effectiveSemester,
    endpointUsed,
    pagesFetched,
    paginationStoppedReason,
    schoolIdentity: {
      npsn: school.npsn,
      schoolName: school.schoolName,
      dapodikSchoolId: school.dapodikSchoolId
    },
    activeCbtSessionsCount,
    canApplyNow: activeCbtSessionsCount === 0,
    counts,
    policyNotices,
    sampleItems,
    conflictItems
  };
}

// ============================================================
// TRANSACTIONAL APPLY STEP EXECUTORS
// ============================================================

function applySchoolInTx(params: {
  school: {
    npsn: string;
    schoolName: string | null;
    dapodikSchoolId: string | null;
    semesterCode: string | null;
    rawSchoolRow: Record<string, any>;
  };
  effectiveSemester: string;
  userId: number | null;
  db: DatabaseSync;
}): DapodikSyncApplyCounts {
  const { school, effectiveSemester, userId, db } = params;
  const counts = createEmptyApplyCounts(1);

  const localSchool = db
    .prepare(
      'SELECT school_name, address, phone, email, academic_year, semester, logo_url, dapodik_school_id, dapodik_semester_id FROM school_settings WHERE id = 1'
    )
    .get() as any;

  const nextSchoolId = school.dapodikSchoolId || localSchool?.dapodik_school_id || null;
  const nextSem = effectiveSemester || localSchool?.dapodik_semester_id || null;
  const nextSchoolName = school.schoolName || localSchool?.school_name || 'Satuan Pendidikan';
  const nextAddress = formatDapodikSchoolAddress(school.rawSchoolRow) || localSchool?.address || null;
  const nextPhone = normalizeExternalId(school.rawSchoolRow.nomor_telepon) || localSchool?.phone || null;
  const nextEmail = normalizeExternalId(school.rawSchoolRow.email) || localSchool?.email || null;
  const semMeta = parseSemesterMetadata(nextSem);
  const nextAcademicYear = semMeta?.academicYear || localSchool?.academic_year || '2026/2027';
  const nextSemesterLabel = semMeta?.semesterLabel || localSchool?.semester || 'Ganjil';

  const changed =
    localSchool?.dapodik_school_id !== nextSchoolId ||
    localSchool?.dapodik_semester_id !== nextSem ||
    localSchool?.school_name !== nextSchoolName ||
    localSchool?.address !== nextAddress ||
    localSchool?.phone !== nextPhone ||
    localSchool?.email !== nextEmail ||
    localSchool?.academic_year !== nextAcademicYear ||
    localSchool?.semester !== nextSemesterLabel;

  // Notice: `logo_url` is NEVER modified or cleared here, preserving locally uploaded school logo!
  db.prepare(`
    UPDATE school_settings
    SET school_name = ?,
        address = ?,
        phone = ?,
        email = ?,
        academic_year = ?,
        semester = ?,
        dapodik_school_id = ?,
        dapodik_semester_id = ?,
        dapodik_last_synced_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run(
    nextSchoolName,
    nextAddress,
    nextPhone,
    nextEmail,
    nextAcademicYear,
    nextSemesterLabel,
    nextSchoolId,
    nextSem
  );

  if (nextSem) {
    const ayId = getOrEnsureActiveAcademicYearId(nextSem, db);
    db.prepare(`
      UPDATE academic_years
      SET dapodik_semester_id = COALESCE(dapodik_semester_id, ?),
          dapodik_last_synced_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextSem, ayId);
  }

  if (nextSchoolId) {
    upsertEntityMapping(
      {
        entityType: 'SCHOOL',
        dapodikId: nextSchoolId,
        dapodikSecondaryKey: school.npsn,
        dapodikLabel: nextSchoolName,
        localTable: 'school_settings',
        localId: 1,
        matchMethod: 'UUID',
        mappingStatus: 'MAPPED',
        accountProvisionStatus: 'NOT_REQUIRED',
        updatedBy: userId
      },
      db
    );
  }

  if (changed) counts.updated = 1;
  else counts.skipped = 1;

  return counts;
}

function applyRombelsInTx(params: {
  sourceRows: any[];
  effectiveSemester: string;
  userId: number | null;
  db: DatabaseSync;
}): DapodikSyncApplyCounts {
  const { sourceRows, effectiveSemester, userId, db } = params;
  const counts = createEmptyApplyCounts(sourceRows.length);
  counts.nestedRombelMembersSynced = 0;
  counts.nestedPembelajaranSynced = 0;
  counts.departmentsCreated = 0;
  counts.subjectsCreated = 0;
  counts.subjectsUpdated = 0;

  const academicYearId = getOrEnsureActiveAcademicYearId(effectiveSemester || null, db);
  const seenRombelIds = new Set<string>();
  const touchedSubjectIds = new Set<number>();

  for (const row of sourceRows) {
    const rombelId = normalizeExternalId(row.rombongan_belajar_id);
    const nama = normalizeExternalId(row.nama);
    if (!rombelId || !nama) {
      counts.invalidRows++;
      continue;
    }
    seenRombelIds.add(rombelId);

    const semCode = normalizeExternalId(row.semester_id) || effectiveSemester;
    const level = normalizeDapodikLevel(row.tingkat_pendidikan_id || row.tingkat_pendidikan_id_str);
    const jenisRombel = normalizeExternalId(row.jenis_rombel);

    // 1. Resolve or create department using ACTUAL Dapodik payload (never guessed abbreviations)
    const jurusanId = normalizeExternalId(row.jurusan_id);
    const jurusanName = normalizeExternalId(row.jurusan_id_str || row.nama_jurusan);
    let departmentId = getDefaultDepartmentId(db);

    if (jurusanId || jurusanName) {
      const deptMatch = resolveDepartmentMatch({ jurusanId, jurusanName }, db);
      if (deptMatch.matched && deptMatch.localId) {
        departmentId = deptMatch.localId;
        if (jurusanId) {
          db.prepare(`
            UPDATE departments
            SET dapodik_jurusan_id = COALESCE(dapodik_jurusan_id, ?),
                name = COALESCE(?, name),
                is_active = 1,
                dapodik_sync_status = 'SYNCED',
                dapodik_last_synced_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(jurusanId, jurusanName, departmentId);
          upsertEntityMapping(
            {
              entityType: 'DEPARTMENT',
              dapodikId: jurusanId,
              dapodikLabel: jurusanName || `Jurusan ${jurusanId}`,
              localTable: 'departments',
              localId: departmentId,
              matchMethod: deptMatch.matchMethod,
              mappingStatus: 'MAPPED',
              accountProvisionStatus: 'NOT_REQUIRED',
              updatedBy: userId
            },
            db
          );
        }
      } else {
        const displayName = jurusanName || `Jurusan Dapodik ${jurusanId}`;
        const deptCode = generateUniqueCode('departments', deriveDepartmentCode(displayName, jurusanId || 'SMK'), db);
        const deptIns = db
          .prepare(`
            INSERT INTO departments (code, name, description, is_active, dapodik_jurusan_id, dapodik_sync_status, dapodik_last_synced_at)
            VALUES (?, ?, 'Disinkronkan otomatis dari rombel Dapodik', 1, ?, 'SYNCED', CURRENT_TIMESTAMP)
          `)
          .run(deptCode, displayName, jurusanId);
        departmentId = Number(deptIns.lastInsertRowid);
        counts.departmentsCreated++;

        if (jurusanId) {
          upsertEntityMapping(
            {
              entityType: 'DEPARTMENT',
              dapodikId: jurusanId,
              dapodikLabel: displayName,
              localTable: 'departments',
              localId: departmentId,
              matchMethod: 'UUID',
              mappingStatus: 'MAPPED',
              accountProvisionStatus: 'NOT_REQUIRED',
              updatedBy: userId
            },
            db
          );
        }
      }
    }

    // 2. Check manual override or deterministic class match
    const override = getManualMappingOverride('CLASS', rombelId, db);
    if (override?.mapping_status === 'IGNORED') {
      counts.skipped++;
      continue;
    }

    let localClassId: number | null = null;
    let matchMethod: 'UUID' | 'NAME_NORMALIZED' | 'MAPPING_TABLE' | 'MANUAL' = 'UUID';

    if (override?.mapping_status === 'MAPPED' && override.local_id) {
      localClassId = override.local_id;
      matchMethod = 'MAPPING_TABLE';
    } else {
      const cMatch = resolveClassMatch({ rombonganBelajarId: rombelId, nama }, db);
      if (cMatch.conflictReason) {
        counts.conflicts++;
        upsertEntityMapping(
          {
            entityType: 'CLASS',
            dapodikId: rombelId,
            dapodikSecondaryKey: semCode || null,
            dapodikLabel: nama,
            localTable: 'classes',
            localId: cMatch.localId,
            matchMethod: cMatch.matchMethod,
            mappingStatus: 'CONFLICT',
            accountProvisionStatus: 'NOT_REQUIRED',
            metadata: { reason: cMatch.conflictReason },
            updatedBy: userId
          },
          db
        );
        continue;
      }
      if (cMatch.matched && cMatch.localId) {
        localClassId = cMatch.localId;
        matchMethod = cMatch.matchMethod === 'UUID' ? 'UUID' : 'NAME_NORMALIZED';
      }
    }

    // Resolve optional homeroom teacher (wali kelas) if already synced
    const homeroomPtkId = normalizeExternalId(row.ptk_id);
    const homeroomTeacher = homeroomPtkId
      ? (db.prepare('SELECT id FROM teachers WHERE dapodik_ptk_id = ?').get(homeroomPtkId) as { id: number } | undefined)
      : undefined;

    if (localClassId) {
      const existing = db
        .prepare(
          'SELECT name, level, department_id, homeroom_teacher_id, dapodik_rombel_id, dapodik_semester_id, dapodik_jenis_rombel, dapodik_sync_status FROM classes WHERE id = ?'
        )
        .get(localClassId) as any;

      const nextHomeroomId = homeroomTeacher?.id ?? existing?.homeroom_teacher_id ?? null;
      const unchanged =
        existing?.dapodik_rombel_id === rombelId &&
        existing?.name === nama &&
        existing?.level === level &&
        existing?.department_id === departmentId &&
        existing?.homeroom_teacher_id === nextHomeroomId &&
        existing?.dapodik_semester_id === (semCode || null) &&
        existing?.dapodik_jenis_rombel === jenisRombel &&
        existing?.dapodik_sync_status === 'SYNCED';

      db.prepare(`
        UPDATE classes
        SET name = ?,
            level = ?,
            department_id = ?,
            homeroom_teacher_id = ?,
            is_active = 1,
            dapodik_rombel_id = ?,
            dapodik_semester_id = ?,
            dapodik_jenis_rombel = ?,
            dapodik_sync_status = 'SYNCED',
            dapodik_last_synced_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(nama, level, departmentId, nextHomeroomId, rombelId, semCode || null, jenisRombel, localClassId);

      if (unchanged) counts.skipped++;
      else counts.updated++;
    } else {
      const classCode = generateUniqueCode('classes', deriveClassCode(nama, rombelId), db);
      const cIns = db
        .prepare(`
          INSERT INTO classes (
            code, name, level, department_id, academic_year_id, homeroom_teacher_id, is_active,
            dapodik_rombel_id, dapodik_semester_id, dapodik_jenis_rombel,
            dapodik_sync_status, dapodik_last_synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'SYNCED', CURRENT_TIMESTAMP)
        `)
        .run(
          classCode,
          nama,
          level,
          departmentId,
          academicYearId,
          homeroomTeacher?.id ?? null,
          rombelId,
          semCode || null,
          jenisRombel
        );
      localClassId = Number(cIns.lastInsertRowid);
      counts.inserted++;
    }

    upsertEntityMapping(
      {
        entityType: 'CLASS',
        dapodikId: rombelId,
        dapodikSecondaryKey: semCode || null,
        dapodikLabel: nama,
        localTable: 'classes',
        localId: localClassId,
        matchMethod,
        mappingStatus: 'MAPPED',
        accountProvisionStatus: 'NOT_REQUIRED',
        updatedBy: userId
      },
      db
    );

    // 3. Sync nested anggota_rombel -> dapodik_rombel_members
    if (Array.isArray(row.anggota_rombel)) {
      for (const member of row.anggota_rombel) {
        const pdId = normalizeExternalId(member?.peserta_didik_id);
        if (!pdId) continue;
        const anggotaId = normalizeExternalId(member?.anggota_rombel_id);
        const linkedStudent = db
          .prepare('SELECT id FROM students WHERE dapodik_student_id = ?')
          .get(pdId) as { id: number } | undefined;

        db.prepare(`
          INSERT INTO dapodik_rombel_members (
            dapodik_anggota_rombel_id, dapodik_rombel_id, dapodik_student_id, semester_code,
            local_class_id, local_student_id, sync_status, last_synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'SYNCED', CURRENT_TIMESTAMP)
          ON CONFLICT(dapodik_rombel_id, dapodik_student_id, semester_code) DO UPDATE SET
            dapodik_anggota_rombel_id = COALESCE(excluded.dapodik_anggota_rombel_id, dapodik_rombel_members.dapodik_anggota_rombel_id),
            local_class_id = excluded.local_class_id,
            local_student_id = COALESCE(excluded.local_student_id, dapodik_rombel_members.local_student_id),
            sync_status = 'SYNCED',
            last_synced_at = CURRENT_TIMESTAMP
        `).run(anggotaId, rombelId, pdId, semCode || '', localClassId, linkedStudent?.id ?? null);
        counts.nestedRombelMembersSynced++;
      }
    }

    // 4. Sync nested pembelajaran -> dapodik_pembelajaran AND auto-upsert active school subjects
    if (Array.isArray(row.pembelajaran)) {
      for (const pmb of row.pembelajaran) {
        const pmbId = normalizeExternalId(pmb?.pembelajaran_id);
        const mapelId = normalizeExternalId(pmb?.mata_pelajaran_id);
        const mapelName = normalizeExternalId(pmb?.mata_pelajaran_id_str || pmb?.nama_mata_pelajaran) || 'Mata Pelajaran';
        if (!pmbId || !mapelId) continue;

        const ptkId = normalizeExternalId(pmb?.ptk_id);
        const ptkTerdaftarId = normalizeExternalId(pmb?.ptk_terdaftar_id);
        const weeklyHours =
          pmb?.jam_mengajar_per_minggu !== undefined && pmb?.jam_mengajar_per_minggu !== null
            ? Number(pmb.jam_mengajar_per_minggu)
            : null;

        let linkedTeacher: { id: number } | undefined;
        if (ptkId) {
          linkedTeacher = db.prepare('SELECT id FROM teachers WHERE dapodik_ptk_id = ?').get(ptkId) as
            | { id: number }
            | undefined;
        }
        if (!linkedTeacher && ptkTerdaftarId) {
          linkedTeacher = db
            .prepare('SELECT id FROM teachers WHERE dapodik_ptk_terdaftar_id = ?')
            .get(ptkTerdaftarId) as { id: number } | undefined;
        }

        // Auto-upsert active school subject from pembelajaran into master `subjects` table
        const subjMatch = resolveActiveSubjectMatchForPembelajaran(mapelId, mapelName, departmentId, level, db);
        let localSubjectId: number;

        if (subjMatch.matched && subjMatch.subjectId) {
          localSubjectId = subjMatch.subjectId;
          const prevSubj = db
            .prepare('SELECT name, teacher_id, department_id, level, dapodik_subject_id, dapodik_sync_status FROM subjects WHERE id = ?')
            .get(localSubjectId) as any;

          const nextTeacherId = linkedTeacher?.id ?? prevSubj?.teacher_id ?? null;
          const nextDeptId = prevSubj?.department_id ?? departmentId;
          const nextLevel = prevSubj?.level ?? level;
          const changedSubj =
            prevSubj?.name !== mapelName ||
            prevSubj?.teacher_id !== nextTeacherId ||
            prevSubj?.dapodik_subject_id !== mapelId ||
            prevSubj?.dapodik_sync_status !== 'SYNCED';

          db.prepare(`
            UPDATE subjects
            SET name = ?,
                department_id = ?,
                level = ?,
                teacher_id = ?,
                is_active = 1,
                dapodik_subject_id = ?,
                dapodik_sync_status = 'SYNCED',
                dapodik_last_synced_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(mapelName, nextDeptId, nextLevel, nextTeacherId, mapelId, localSubjectId);

          if (changedSubj && !touchedSubjectIds.has(localSubjectId)) {
            counts.subjectsUpdated++;
          }
          touchedSubjectIds.add(localSubjectId);
        } else {
          const subjectCode = generateUniqueCode('subjects', deriveSubjectCode(mapelName, mapelId, level), db);
          const sIns = db
            .prepare(`
              INSERT INTO subjects (
                code, name, department_id, level, group_type, is_active, teacher_id,
                dapodik_subject_id, dapodik_sync_status, dapodik_last_synced_at
              ) VALUES (?, ?, ?, ?, 'Pembelajaran Dapodik', 1, ?, ?, 'SYNCED', CURRENT_TIMESTAMP)
            `)
            .run(subjectCode, mapelName, departmentId, level, linkedTeacher?.id ?? null, mapelId);
          localSubjectId = Number(sIns.lastInsertRowid);
          counts.subjectsCreated++;
          touchedSubjectIds.add(localSubjectId);
        }

        upsertEntityMapping(
          {
            entityType: 'SUBJECT',
            dapodikId: mapelId,
            dapodikLabel: mapelName,
            localTable: 'subjects',
            localId: localSubjectId,
            matchMethod: subjMatch.matched ? (subjMatch.matchMethod === 'NAME_NORMALIZED' ? 'NAME_NORMALIZED' : 'UUID') : 'UUID',
            mappingStatus: 'MAPPED',
            accountProvisionStatus: 'NOT_REQUIRED',
            updatedBy: userId
          },
          db
        );

        db.prepare(`
          INSERT INTO dapodik_pembelajaran (
            dapodik_pembelajaran_id, dapodik_rombel_id, dapodik_ptk_id, dapodik_ptk_terdaftar_id, dapodik_subject_id,
            subject_name, semester_code, weekly_hours,
            local_class_id, local_teacher_id, local_subject_id, sync_status, last_synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', CURRENT_TIMESTAMP)
          ON CONFLICT(dapodik_pembelajaran_id, semester_code) DO UPDATE SET
            dapodik_rombel_id = excluded.dapodik_rombel_id,
            dapodik_ptk_id = excluded.dapodik_ptk_id,
            dapodik_ptk_terdaftar_id = COALESCE(excluded.dapodik_ptk_terdaftar_id, dapodik_pembelajaran.dapodik_ptk_terdaftar_id),
            dapodik_subject_id = excluded.dapodik_subject_id,
            subject_name = excluded.subject_name,
            weekly_hours = excluded.weekly_hours,
            local_class_id = excluded.local_class_id,
            local_teacher_id = COALESCE(excluded.local_teacher_id, dapodik_pembelajaran.local_teacher_id),
            local_subject_id = excluded.local_subject_id,
            sync_status = 'SYNCED',
            last_synced_at = CURRENT_TIMESTAMP
        `).run(
          pmbId,
          rombelId,
          ptkId,
          ptkTerdaftarId,
          mapelId,
          mapelName,
          semCode || '',
          Number.isFinite(weeklyHours) ? weeklyHours : null,
          localClassId,
          linkedTeacher?.id ?? null,
          localSubjectId
        );

        // Keep dapodik_subject_references linked & marked active in school
        db.prepare(`
          INSERT INTO dapodik_subject_references (dapodik_subject_id, name, is_active_in_school, mapped_subject_id, last_synced_at)
          VALUES (?, ?, 1, ?, CURRENT_TIMESTAMP)
          ON CONFLICT(dapodik_subject_id) DO UPDATE SET
            name = excluded.name,
            is_active_in_school = 1,
            mapped_subject_id = excluded.mapped_subject_id,
            last_synced_at = CURRENT_TIMESTAMP
        `).run(mapelId, mapelName, localSubjectId);

        counts.nestedPembelajaranSynced++;
      }
    }
  }

  // Soft-flag missing linked classes (NEVER delete)
  const linkedClasses = db
    .prepare("SELECT id, dapodik_rombel_id FROM classes WHERE dapodik_rombel_id IS NOT NULL AND dapodik_sync_status != 'MISSING_IN_DAPODIK'")
    .all() as Array<{ id: number; dapodik_rombel_id: string }>;
  for (const cls of linkedClasses) {
    if (!seenRombelIds.has(cls.dapodik_rombel_id)) {
      db.prepare("UPDATE classes SET dapodik_sync_status = 'MISSING_IN_DAPODIK', is_active = 0 WHERE id = ?").run(cls.id);
      db.prepare(
        "UPDATE dapodik_entity_mappings SET mapping_status = 'MISSING_IN_DAPODIK', updated_at = CURRENT_TIMESTAMP WHERE entity_type = 'CLASS' AND dapodik_id = ?"
      ).run(cls.dapodik_rombel_id);
      counts.missingFlagged++;
    }
  }

  return counts;
}

function applyTeachersInTx(params: {
  sourceRows: any[];
  userId: number | null;
  provisionedCredentials: ProvisionedCredentialRecord[];
  db: DatabaseSync;
}): DapodikSyncApplyCounts {
  const { sourceRows, userId, provisionedCredentials, db } = params;
  const counts = createEmptyApplyCounts(sourceRows.length);
  const guruRoleId = resolveRoleId('guru', db);
  const seenPtkIds = new Set<string>();

  for (const row of sourceRows) {
    const ptkId = normalizeExternalId(row.ptk_id);
    const fullName = normalizeExternalId(row.nama || row.nama_ptk);
    if (!ptkId || !fullName) {
      counts.invalidRows++;
      continue;
    }
    seenPtkIds.add(ptkId);

    const ptkTerdaftarId = normalizeExternalId(row.ptk_terdaftar_id);
    const nip = isValidNip(row.nip) ? normalizeDigitsOnly(row.nip) : null;
    const nuptk = isValidNuptk(row.nuptk) ? normalizeDigitsOnly(row.nuptk) : null;
    const gender = normalizeDapodikGender(row.jenis_kelamin);
    const email = normalizeExternalId(row.email);
    const phone = normalizeExternalId(row.no_hp || row.nomor_telepon_seluler);
    const jenisPtkStr = normalizeExternalId(row.jenis_ptk_id_str || row.jenis_ptk);
    const secondaryKey = nip || nuptk;

    const override = getManualMappingOverride('TEACHER', ptkId, db);
    if (override?.mapping_status === 'IGNORED') {
      counts.skipped++;
      continue;
    }

    let matchedTeacherId: number | null = null;
    let matchMethod: 'UUID' | 'NIP' | 'NUPTK' | 'MAPPING_TABLE' | 'MANUAL' = 'UUID';

    if (override?.mapping_status === 'MAPPED' && override.local_id) {
      matchedTeacherId = override.local_id;
      matchMethod = 'MAPPING_TABLE';
    } else {
      const match = resolveTeacherMatch({ ptkId, nip, nuptk }, db);
      if (match.conflictReason) {
        counts.conflicts++;
        upsertEntityMapping(
          {
            entityType: 'TEACHER',
            dapodikId: ptkId,
            dapodikSecondaryKey: secondaryKey,
            dapodikLabel: fullName,
            localTable: 'teachers',
            localId: match.localId,
            matchMethod: match.matchMethod,
            mappingStatus: 'CONFLICT',
            accountProvisionStatus: 'NOT_REQUIRED',
            metadata: { reason: match.conflictReason },
            updatedBy: userId
          },
          db
        );
        continue;
      }
      if (match.matched && match.localId) {
        matchedTeacherId = match.localId;
        matchMethod = match.matchMethod as any;
      }
    }

    if (matchedTeacherId) {
      counts.accountsExisting++;
      const existing = db
        .prepare(
          'SELECT user_id, full_name, nip, nuptk, email, phone, is_active, dapodik_ptk_id, dapodik_ptk_terdaftar_id, jenis_ptk, dapodik_sync_status FROM teachers WHERE id = ?'
        )
        .get(matchedTeacherId) as any;

      const nextNip = nip || existing?.nip || null;
      const nextNuptk = nuptk || existing?.nuptk || null;
      const nextEmail = email || existing?.email || null;
      const nextPhone = phone || existing?.phone || null;
      const nextPtkTerdaftarId = ptkTerdaftarId || existing?.dapodik_ptk_terdaftar_id || null;
      const nextJenisPtk = jenisPtkStr || existing?.jenis_ptk || null;

      const unchanged =
        existing?.dapodik_ptk_id === ptkId &&
        existing?.dapodik_ptk_terdaftar_id === nextPtkTerdaftarId &&
        existing?.full_name === fullName &&
        existing?.nip === nextNip &&
        existing?.nuptk === nextNuptk &&
        existing?.email === nextEmail &&
        existing?.phone === nextPhone &&
        existing?.jenis_ptk === nextJenisPtk &&
        existing?.is_active === 1 &&
        existing?.dapodik_sync_status === 'SYNCED';

      db.prepare(`
        UPDATE teachers
        SET full_name = ?,
            nip = ?,
            nuptk = ?,
            email = ?,
            phone = ?,
            is_active = 1,
            dapodik_ptk_id = ?,
            dapodik_ptk_terdaftar_id = ?,
            jenis_ptk = ?,
            dapodik_sync_status = 'SYNCED',
            dapodik_last_synced_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        fullName,
        nextNip,
        nextNuptk,
        nextEmail,
        nextPhone,
        ptkId,
        nextPtkTerdaftarId,
        nextJenisPtk,
        matchedTeacherId
      );

      // Update linked user full_name/contact safely WITHOUT altering username, password, role, or manual deactivation
      safeUpdateLinkedUserProfile(existing?.user_id, fullName, nextEmail, nextPhone, db);

      // Back-link dapodik_pembelajaran.local_teacher_id & active subjects.teacher_id
      db.prepare(
        'UPDATE dapodik_pembelajaran SET local_teacher_id = ? WHERE dapodik_ptk_id = ? OR (? IS NOT NULL AND dapodik_ptk_terdaftar_id = ?)'
      ).run(matchedTeacherId, ptkId, nextPtkTerdaftarId, nextPtkTerdaftarId);

      db.prepare(`
        UPDATE subjects
        SET teacher_id = ?
        WHERE teacher_id IS NULL
          AND id IN (SELECT local_subject_id FROM dapodik_pembelajaran WHERE local_teacher_id = ? AND local_subject_id IS NOT NULL)
      `).run(matchedTeacherId, matchedTeacherId);

      db.prepare(`
        UPDATE dapodik_pending_master_records
        SET status = 'LINKED_TO_LOCAL', linked_local_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE entity_type = 'TEACHER' AND dapodik_id = ?
      `).run(matchedTeacherId, ptkId);

      upsertEntityMapping(
        {
          entityType: 'TEACHER',
          dapodikId: ptkId,
          dapodikSecondaryKey: secondaryKey,
          dapodikLabel: fullName,
          localTable: 'teachers',
          localId: matchedTeacherId,
          matchMethod,
          mappingStatus: 'MAPPED',
          accountProvisionStatus: 'PROVISIONED',
          updatedBy: userId
        },
        db
      );

      if (unchanged) counts.skipped++;
      else counts.updated++;
    } else {
      // Unmatched GTK: evaluate teaching criteria before auto-creating `guru` account
      const hasPembelajaran = hasActivePembelajaranInDb(ptkId, ptkTerdaftarId, db);
      const qualification = isQualifyingTeacherGtk(row, hasPembelajaran);

      if (!qualification.qualifies) {
        // Non-teaching Tenaga Kependidikan: record safely WITHOUT creating a `guru` login account!
        const safeSummary = {
          jenisPtk: qualification.jenisPtkLabel,
          reason: qualification.reason,
          hasNip: Boolean(nip),
          hasNuptk: Boolean(nuptk)
        };

        db.prepare(`
          INSERT INTO dapodik_pending_master_records (
            entity_type, dapodik_id, secondary_identifier, full_name, gender,
            status, payload_summary_json, last_synced_at, updated_at
          ) VALUES ('TEACHER', ?, ?, ?, ?, 'NON_TEACHING_GTK_NO_LOGIN', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          ON CONFLICT(entity_type, dapodik_id) DO UPDATE SET
            secondary_identifier = excluded.secondary_identifier,
            full_name = excluded.full_name,
            gender = excluded.gender,
            status = 'NON_TEACHING_GTK_NO_LOGIN',
            payload_summary_json = excluded.payload_summary_json,
            last_synced_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        `).run(ptkId, secondaryKey, fullName, gender, JSON.stringify(safeSummary));

        upsertEntityMapping(
          {
            entityType: 'TEACHER',
            dapodikId: ptkId,
            dapodikSecondaryKey: secondaryKey,
            dapodikLabel: fullName,
            localTable: null,
            localId: null,
            matchMethod: 'UNMATCHED',
            mappingStatus: 'IGNORED',
            accountProvisionStatus: 'NOT_REQUIRED',
            metadata: safeSummary,
            updatedBy: userId
          },
          db
        );

        counts.nonTeachingGtkSkipped++;
        counts.skipped++;
        continue;
      }

      // Qualifying teacher GTK (including private-SMK teachers without NIP/NUPTK!)
      // Create login account in `users` (role=guru, DAPODIK_AUTO, must_change_password=1) + master `teachers` row
      const { username } = deriveTeacherUsername(nip, nuptk, ptkId, (u) => isUsernameTaken(u, db));
      const initialPassword = generateStrongInitialPassword(12);
      const { hash, salt } = hashPassword(initialPassword);

      const userIns = db
        .prepare(`
          INSERT INTO users (
            username, password_hash, salt, full_name, role_id, email, phone,
            is_active, must_change_password, account_source, username_edited_manually, status_edited_manually
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 'DAPODIK_AUTO', 0, 0)
        `)
        .run(username, hash, salt, fullName, guruRoleId, email, phone);
      const newUserId = Number(userIns.lastInsertRowid);

      // Guard against duplicate NIP/NUPTK unique constraints if already owned by another record
      const safeNip =
        nip && !db.prepare('SELECT id FROM teachers WHERE nip = ?').get(nip) ? nip : null;
      const safeNuptk =
        nuptk && !db.prepare('SELECT id FROM teachers WHERE nuptk = ?').get(nuptk) ? nuptk : null;

      const teacherIns = db
        .prepare(`
          INSERT INTO teachers (
            user_id, nip, nuptk, full_name, email, phone, is_active,
            dapodik_ptk_id, dapodik_ptk_terdaftar_id, jenis_ptk,
            dapodik_sync_status, dapodik_last_synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'SYNCED', CURRENT_TIMESTAMP)
        `)
        .run(
          newUserId,
          safeNip,
          safeNuptk,
          fullName,
          email,
          phone,
          ptkId,
          ptkTerdaftarId,
          qualification.jenisPtkLabel || jenisPtkStr
        );
      const newTeacherId = Number(teacherIns.lastInsertRowid);

      // Back-link dapodik_pembelajaran & active subjects
      db.prepare(
        'UPDATE dapodik_pembelajaran SET local_teacher_id = ? WHERE dapodik_ptk_id = ? OR (? IS NOT NULL AND dapodik_ptk_terdaftar_id = ?)'
      ).run(newTeacherId, ptkId, ptkTerdaftarId, ptkTerdaftarId);

      db.prepare(`
        UPDATE subjects
        SET teacher_id = ?
        WHERE teacher_id IS NULL
          AND id IN (SELECT local_subject_id FROM dapodik_pembelajaran WHERE local_teacher_id = ? AND local_subject_id IS NOT NULL)
      `).run(newTeacherId, newTeacherId);

      db.prepare(`
        UPDATE dapodik_pending_master_records
        SET status = 'LINKED_TO_LOCAL', linked_local_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE entity_type = 'TEACHER' AND dapodik_id = ?
      `).run(newTeacherId, ptkId);

      upsertEntityMapping(
        {
          entityType: 'TEACHER',
          dapodikId: ptkId,
          dapodikSecondaryKey: secondaryKey,
          dapodikLabel: fullName,
          localTable: 'teachers',
          localId: newTeacherId,
          matchMethod: 'UUID',
          mappingStatus: 'MAPPED',
          accountProvisionStatus: 'PROVISIONED',
          metadata: {
            provisionedAutomatically: true,
            qualificationReason: qualification.reason
          },
          updatedBy: userId
        },
        db
      );

      provisionedCredentials.push({
        userId: newUserId,
        role: 'guru',
        username,
        fullName,
        secondaryIdentifier: secondaryKey,
        initialPassword
      });

      counts.inserted++;
      counts.accountsCreated++;
    }
  }

  // Soft-flag missing linked teachers (NEVER delete teachers, users, question_banks, or subjects!)
  const linkedTeachers = db
    .prepare("SELECT id, dapodik_ptk_id FROM teachers WHERE dapodik_ptk_id IS NOT NULL AND dapodik_sync_status != 'MISSING_IN_DAPODIK'")
    .all() as Array<{ id: number; dapodik_ptk_id: string }>;
  for (const t of linkedTeachers) {
    if (!seenPtkIds.has(t.dapodik_ptk_id)) {
      db.prepare("UPDATE teachers SET dapodik_sync_status = 'MISSING_IN_DAPODIK', is_active = 0 WHERE id = ?").run(t.id);
      db.prepare(
        "UPDATE dapodik_entity_mappings SET mapping_status = 'MISSING_IN_DAPODIK', updated_at = CURRENT_TIMESTAMP WHERE entity_type = 'TEACHER' AND dapodik_id = ?"
      ).run(t.dapodik_ptk_id);
      counts.missingFlagged++;
    }
  }

  return counts;
}

function applyStudentsInTx(params: {
  sourceRows: any[];
  effectiveSemester: string;
  userId: number | null;
  provisionedCredentials: ProvisionedCredentialRecord[];
  db: DatabaseSync;
}): DapodikSyncApplyCounts {
  const { sourceRows, effectiveSemester, userId, provisionedCredentials, db } = params;
  const counts = createEmptyApplyCounts(sourceRows.length);
  const pesertaRoleId = resolveRoleId('peserta', db);
  const seenStudentIds = new Set<string>();

  for (const row of sourceRows) {
    const pdId = normalizeExternalId(row.peserta_didik_id);
    const fullName = normalizeExternalId(row.nama || row.nama_peserta_didik);
    if (!pdId || !fullName) {
      counts.invalidRows++;
      continue;
    }
    seenStudentIds.add(pdId);

    const registrasiId = normalizeExternalId(row.registrasi_id);
    const nisn = isValidNisn(row.nisn) ? normalizeDigitsOnly(row.nisn) : null;
    const nipd = normalizeExternalId(row.nipd);
    const gender = normalizeDapodikGender(row.jenis_kelamin);
    const birthPlace = normalizeExternalId(row.tempat_lahir);
    const birthDate = normalizeExternalId(row.tanggal_lahir);
    const email = normalizeExternalId(row.email);
    const phone = normalizeExternalId(row.nomor_telepon_seluler || row.no_hp);

    const rombelId =
      normalizeExternalId(row.rombongan_belajar_id) ||
      ((
        db
          .prepare(
            'SELECT dapodik_rombel_id FROM dapodik_rombel_members WHERE dapodik_student_id = ? ORDER BY last_synced_at DESC LIMIT 1'
          )
          .get(pdId) as { dapodik_rombel_id: string } | undefined
      )?.dapodik_rombel_id ??
        null);

    const mappedClass = rombelId
      ? (db
          .prepare('SELECT id, department_id, name FROM classes WHERE dapodik_rombel_id = ?')
          .get(rombelId) as { id: number; department_id: number; name: string } | undefined)
      : undefined;

    const secondaryKey = nisn || nipd;
    const override = getManualMappingOverride('STUDENT', pdId, db);
    if (override?.mapping_status === 'IGNORED') {
      counts.skipped++;
      continue;
    }

    let matchedStudentId: number | null = null;
    let matchMethod: 'UUID' | 'NISN' | 'NIPD' | 'MAPPING_TABLE' | 'MANUAL' = 'UUID';

    if (override?.mapping_status === 'MAPPED' && override.local_id) {
      matchedStudentId = override.local_id;
      matchMethod = 'MAPPING_TABLE';
    } else {
      const match = resolveStudentMatch({ pesertaDidikId: pdId, nisn, nipd }, db);
      if (match.conflictReason) {
        counts.conflicts++;
        upsertEntityMapping(
          {
            entityType: 'STUDENT',
            dapodikId: pdId,
            dapodikSecondaryKey: secondaryKey,
            dapodikLabel: fullName,
            localTable: 'students',
            localId: match.localId,
            matchMethod: match.matchMethod,
            mappingStatus: 'CONFLICT',
            accountProvisionStatus: 'NOT_REQUIRED',
            metadata: { reason: match.conflictReason },
            updatedBy: userId
          },
          db
        );
        continue;
      }
      if (match.matched && match.localId) {
        matchedStudentId = match.localId;
        matchMethod = match.matchMethod as any;
      }
    }

    if (matchedStudentId) {
      counts.accountsExisting++;
      const existing = db
        .prepare(
          `SELECT user_id, full_name, nis, nisn, gender, birth_place, birth_date, email, phone,
                  class_id, department_id, is_active,
                  dapodik_student_id, dapodik_registrasi_id, dapodik_rombel_id, dapodik_sync_status
           FROM students WHERE id = ?`
        )
        .get(matchedStudentId) as any;

      const nextNisn = nisn || existing?.nisn || null;
      const nextGender = gender || existing?.gender || 'L';
      const nextClassId = mappedClass?.id ?? existing?.class_id;
      const nextDeptId = mappedClass?.department_id ?? existing?.department_id;
      const nextRombelId = rombelId || existing?.dapodik_rombel_id || null;
      const nextRegId = registrasiId || existing?.dapodik_registrasi_id || null;
      const nextBirthPlace = birthPlace || existing?.birth_place || null;
      const nextBirthDate = birthDate || existing?.birth_date || null;
      const nextEmail = email || existing?.email || null;
      const nextPhone = phone || existing?.phone || null;

      const unchanged =
        existing?.dapodik_student_id === pdId &&
        existing?.dapodik_registrasi_id === nextRegId &&
        existing?.full_name === fullName &&
        existing?.nisn === nextNisn &&
        existing?.gender === nextGender &&
        existing?.class_id === nextClassId &&
        existing?.department_id === nextDeptId &&
        existing?.dapodik_rombel_id === nextRombelId &&
        existing?.is_active === 1 &&
        existing?.dapodik_sync_status === 'SYNCED';

      db.prepare(`
        UPDATE students
        SET full_name = ?,
            nisn = ?,
            gender = ?,
            birth_place = ?,
            birth_date = ?,
            email = ?,
            phone = ?,
            class_id = ?,
            department_id = ?,
            is_active = 1,
            dapodik_student_id = ?,
            dapodik_registrasi_id = ?,
            dapodik_rombel_id = ?,
            dapodik_sync_status = 'SYNCED',
            dapodik_last_synced_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(
        fullName,
        nextNisn,
        nextGender,
        nextBirthPlace,
        nextBirthDate,
        nextEmail,
        nextPhone,
        nextClassId,
        nextDeptId,
        pdId,
        nextRegId,
        nextRombelId,
        matchedStudentId
      );

      // Update linked user profile safely WITHOUT overwriting username, password, role, or manual deactivation
      safeUpdateLinkedUserProfile(existing?.user_id, fullName, nextEmail, nextPhone, db);

      db.prepare('UPDATE dapodik_rombel_members SET local_student_id = ? WHERE dapodik_student_id = ?').run(
        matchedStudentId,
        pdId
      );

      db.prepare(`
        UPDATE dapodik_pending_master_records
        SET status = 'LINKED_TO_LOCAL', linked_local_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE entity_type = 'STUDENT' AND dapodik_id = ?
      `).run(matchedStudentId, pdId);

      upsertEntityMapping(
        {
          entityType: 'STUDENT',
          dapodikId: pdId,
          dapodikSecondaryKey: secondaryKey,
          dapodikLabel: fullName,
          localTable: 'students',
          localId: matchedStudentId,
          matchMethod,
          mappingStatus: 'MAPPED',
          accountProvisionStatus: 'PROVISIONED',
          updatedBy: userId
        },
        db
      );

      if (unchanged) counts.skipped++;
      else counts.updated++;
    } else {
      // New valid student from Dapodik: directly insert into `users` (peserta, DAPODIK_AUTO, must_change_password=1) + `students`
      // NOTE: Never merges on name alone — same name with different peserta_didik_id gets a distinct record & unique username!
      const targetClass = mappedClass || getOrEnsureFallbackDapodikClass(effectiveSemester || null, db);

      const { username } = deriveStudentUsername(nipd, pdId, (u) => isUsernameTaken(u, db));
      const initialPassword = generateStrongInitialPassword(12);
      const { hash, salt } = hashPassword(initialPassword);

      const userIns = db
        .prepare(`
          INSERT INTO users (
            username, password_hash, salt, full_name, role_id, email, phone,
            is_active, must_change_password, account_source, username_edited_manually, status_edited_manually
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 'DAPODIK_AUTO', 0, 0)
        `)
        .run(username, hash, salt, fullName, pesertaRoleId, email, phone);
      const newUserId = Number(userIns.lastInsertRowid);

      const uniqueNis = deriveStudentNis(nipd, pdId, (candidate) => isStudentNisTaken(candidate, db));
      const safeNisn =
        nisn && !db.prepare('SELECT id FROM students WHERE nisn = ?').get(nisn) ? nisn : null;

      const stuIns = db
        .prepare(`
          INSERT INTO students (
            user_id, nis, nisn, full_name, gender, birth_place, birth_date, email, phone,
            class_id, department_id, is_active,
            dapodik_student_id, dapodik_registrasi_id, dapodik_rombel_id,
            dapodik_sync_status, dapodik_last_synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'SYNCED', CURRENT_TIMESTAMP)
        `)
        .run(
          newUserId,
          uniqueNis,
          safeNisn,
          fullName,
          gender || 'L',
          birthPlace,
          birthDate,
          email,
          phone,
          targetClass.id,
          targetClass.department_id,
          pdId,
          registrasiId,
          rombelId
        );
      const newStudentId = Number(stuIns.lastInsertRowid);

      db.prepare('UPDATE dapodik_rombel_members SET local_student_id = ? WHERE dapodik_student_id = ?').run(
        newStudentId,
        pdId
      );

      db.prepare(`
        UPDATE dapodik_pending_master_records
        SET status = 'LINKED_TO_LOCAL', linked_local_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE entity_type = 'STUDENT' AND dapodik_id = ?
      `).run(newStudentId, pdId);

      upsertEntityMapping(
        {
          entityType: 'STUDENT',
          dapodikId: pdId,
          dapodikSecondaryKey: secondaryKey,
          dapodikLabel: fullName,
          localTable: 'students',
          localId: newStudentId,
          matchMethod: 'UUID',
          mappingStatus: 'MAPPED',
          accountProvisionStatus: 'PROVISIONED',
          metadata: { provisionedAutomatically: true },
          updatedBy: userId
        },
        db
      );

      provisionedCredentials.push({
        userId: newUserId,
        role: 'peserta',
        username,
        fullName,
        secondaryIdentifier: secondaryKey,
        className: targetClass.name,
        initialPassword
      });

      counts.inserted++;
      counts.accountsCreated++;
    }
  }

  // Soft-flag missing linked students (NEVER delete students, users, exam_sessions, or exam_results!)
  const linkedStudents = db
    .prepare("SELECT id, dapodik_student_id FROM students WHERE dapodik_student_id IS NOT NULL AND dapodik_sync_status != 'MISSING_IN_DAPODIK'")
    .all() as Array<{ id: number; dapodik_student_id: string }>;
  for (const st of linkedStudents) {
    if (!seenStudentIds.has(st.dapodik_student_id)) {
      db.prepare("UPDATE students SET dapodik_sync_status = 'MISSING_IN_DAPODIK', is_active = 0 WHERE id = ?").run(st.id);
      db.prepare(
        "UPDATE dapodik_entity_mappings SET mapping_status = 'MISSING_IN_DAPODIK', updated_at = CURRENT_TIMESTAMP WHERE entity_type = 'STUDENT' AND dapodik_id = ?"
      ).run(st.dapodik_student_id);
      counts.missingFlagged++;
    }
  }

  return counts;
}

function applySubjectReferencesInTx(params: {
  sourceRows: any[];
  db: DatabaseSync;
}): DapodikSyncApplyCounts {
  const { sourceRows, db } = params;
  const counts = createEmptyApplyCounts(sourceRows.length);

  // STRICT ISOLATION: Writes ONLY to dapodik_subject_references, NEVER to active `subjects`!
  const existingMap = new Map<string, { name: string; kurikulum_id: string | null }>();
  const existingRows = db
    .prepare('SELECT dapodik_subject_id, name, kurikulum_id FROM dapodik_subject_references')
    .all() as Array<{ dapodik_subject_id: string; name: string; kurikulum_id: string | null }>;
  for (const r of existingRows) {
    existingMap.set(r.dapodik_subject_id, { name: r.name, kurikulum_id: r.kurikulum_id });
  }

  const upsertRefStmt = db.prepare(`
    INSERT INTO dapodik_subject_references (dapodik_subject_id, name, kurikulum_id, is_active_in_school, last_synced_at)
    VALUES (?, ?, ?, 0, CURRENT_TIMESTAMP)
    ON CONFLICT(dapodik_subject_id) DO UPDATE SET
      name = excluded.name,
      kurikulum_id = COALESCE(excluded.kurikulum_id, dapodik_subject_references.kurikulum_id),
      last_synced_at = CURRENT_TIMESTAMP
  `);

  for (const row of sourceRows) {
    const subjectId = normalizeExternalId(row.mata_pelajaran_id);
    const name = normalizeExternalId(row.nama || row.mata_pelajaran_id_str) || 'Referensi Mapel';
    const kurikulumId = normalizeExternalId(row.kurikulum_id);
    if (!subjectId) {
      counts.invalidRows++;
      continue;
    }

    const prev = existingMap.get(subjectId);
    if (!prev) {
      upsertRefStmt.run(subjectId, name, kurikulumId);
      existingMap.set(subjectId, { name, kurikulum_id: kurikulumId });
      counts.inserted++;
    } else if (prev.name !== name || (kurikulumId && prev.kurikulum_id !== kurikulumId)) {
      upsertRefStmt.run(subjectId, name, kurikulumId);
      existingMap.set(subjectId, { name, kurikulum_id: kurikulumId || prev.kurikulum_id });
      counts.updated++;
    } else {
      counts.skipped++;
    }
  }

  return counts;
}

// ============================================================
// DRY-RUN PREVIEW (SINGLE ENTITY & ALL ENTITIES)
// ============================================================

export async function previewDapodikSync(
  rawEntityType: string,
  userId: number | null,
  ipAddress?: string,
  semesterCodeOverride?: string | null
): Promise<DapodikSyncPreviewResult> {
  const entityType = normalizeSyncEntity(rawEntityType);
  const creds = loadActiveDapodikCredentials();
  const db = getDatabase();

  try {
    const school = await assertVerifiedSchoolIdentity(creds, db, semesterCodeOverride);
    const effectiveSemester = school.semesterCode || creds.semesterCode || null;
    const activeCbtSessionsCount = getActiveCbtSessionsCount(db);

    let endpointUsed = 'getSekolah';
    let pagesFetched = 1;
    let paginationStoppedReason = 'SINGLE_PAGE';
    let sourceRows: any[] = [];

    if (entityType === 'SCHOOL') {
      sourceRows = [school.rawSchoolRow];
    } else if (entityType === 'ROMBELS') {
      endpointUsed = 'getRombonganBelajar';
      const t = getEndpointTimeoutSettings('getRombonganBelajar');
      const pulled = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getRombonganBelajar',
        npsn: creds.npsn,
        semesterCode: effectiveSemester,
        connectTimeoutMs: t.connectTimeoutMs,
        responseTimeoutMs: t.responseTimeoutMs
      });
      pagesFetched = pulled.pagesFetched;
      paginationStoppedReason = pulled.paginationStoppedReason;
      sourceRows = pulled.rows;
    } else if (entityType === 'TEACHERS') {
      const pulled = await fetchGtkOrPtkRows(creds, effectiveSemester);
      endpointUsed = pulled.endpointUsed;
      pagesFetched = pulled.pagesFetched;
      paginationStoppedReason = pulled.paginationStoppedReason;
      sourceRows = pulled.rows;
    } else if (entityType === 'STUDENTS') {
      endpointUsed = 'getPesertaDidik';
      const t = getEndpointTimeoutSettings('getPesertaDidik');
      const pulled = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getPesertaDidik',
        npsn: creds.npsn,
        semesterCode: effectiveSemester,
        connectTimeoutMs: t.connectTimeoutMs,
        responseTimeoutMs: t.responseTimeoutMs
      });
      pagesFetched = pulled.pagesFetched;
      paginationStoppedReason = pulled.paginationStoppedReason;
      sourceRows = pulled.rows;
    } else if (entityType === 'SUBJECT_REFERENCES') {
      endpointUsed = 'getMataPelajaran';
      const t = getEndpointTimeoutSettings('getMataPelajaran');
      const pulled = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getMataPelajaran',
        npsn: creds.npsn,
        semesterCode: effectiveSemester,
        connectTimeoutMs: t.connectTimeoutMs,
        responseTimeoutMs: t.responseTimeoutMs
      });
      pagesFetched = pulled.pagesFetched;
      paginationStoppedReason = pulled.paginationStoppedReason;
      sourceRows = pulled.rows;
    }

    const previewResult = evaluateEntityPreview({
      entityType,
      school,
      sourceRows,
      endpointUsed,
      pagesFetched,
      paginationStoppedReason,
      effectiveSemester,
      activeCbtSessionsCount,
      db
    });

    recordSyncLog({
      entityType,
      mode: 'PREVIEW',
      status: 'SUCCESS',
      totalSource: previewResult.counts.totalSource,
      skippedCount: previewResult.counts.toSkipUnchanged + previewResult.counts.toSkipIgnored,
      errorCount: previewResult.counts.conflicts + previewResult.counts.invalidRows,
      summaryMessage: `Dry-Run Preview ${entityType} selesai (${previewResult.counts.totalSource} sumber: ${previewResult.counts.toCreate} baru, ${previewResult.counts.toUpdate} update, ${previewResult.counts.toCreateAccounts} akun baru, ${previewResult.counts.conflicts} konflik).`,
      details: {
        endpointUsed,
        pagesFetched,
        paginationStoppedReason,
        semesterCode: effectiveSemester,
        counts: previewResult.counts,
        activeCbtSessionsCount
      },
      userId,
      tokenToSanitize: creds.token
    });

    logAuditEvent(
      userId,
      'PREVIEW_DAPODIK_SYNC',
      'Dapodik',
      `Menjalankan Dry-Run Preview Dapodik untuk ${entityType} (${previewResult.counts.totalSource} sumber).`,
      ipAddress
    );

    return previewResult;
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = sanitizeSecretFromText(rawMsg, creds.token);
    recordSyncLog({
      entityType,
      mode: 'PREVIEW',
      status: 'FAILED',
      errorCount: 1,
      summaryMessage: `Dry-Run Preview ${entityType} gagal: ${safeMsg}`,
      userId,
      tokenToSanitize: creds.token
    });
    if (err instanceof DapodikSyncError) {
      throw new DapodikSyncError(err.httpStatus, err.code, safeMsg);
    }
    throw new DapodikSyncError(400, 'PREVIEW_FAILED', safeMsg);
  }
}

export async function previewAllDapodikEntities(
  userId: number | null,
  options: {
    ipAddress?: string;
    semesterCode?: string | null;
    includeSubjectReferences?: boolean;
  } = {}
): Promise<DapodikFullPreviewResult> {
  const creds = loadActiveDapodikCredentials();
  const db = getDatabase();

  try {
    const school = await assertVerifiedSchoolIdentity(creds, db, options.semesterCode);
    const effectiveSemester = school.semesterCode || creds.semesterCode || null;
    const activeCbtSessionsCount = getActiveCbtSessionsCount(db);

    const rombelT = getEndpointTimeoutSettings('getRombonganBelajar');
    const studentT = getEndpointTimeoutSettings('getPesertaDidik');

    const [rombelPulled, gtkPulled, studentPulled] = await Promise.all([
      fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getRombonganBelajar',
        npsn: creds.npsn,
        semesterCode: effectiveSemester,
        connectTimeoutMs: rombelT.connectTimeoutMs,
        responseTimeoutMs: rombelT.responseTimeoutMs
      }),
      fetchGtkOrPtkRows(creds, effectiveSemester),
      fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getPesertaDidik',
        npsn: creds.npsn,
        semesterCode: effectiveSemester,
        connectTimeoutMs: studentT.connectTimeoutMs,
        responseTimeoutMs: studentT.responseTimeoutMs
      })
    ]);

    // Collect PTK IDs participating in nested pembelajaran so Teacher preview accurately predicts qualification
    const knownPembelajaranPtkIds = new Set<string>();
    for (const r of rombelPulled.rows) {
      if (Array.isArray(r.pembelajaran)) {
        for (const pmb of r.pembelajaran) {
          const pid = normalizeExternalId(pmb?.ptk_id);
          const ptid = normalizeExternalId(pmb?.ptk_terdaftar_id);
          if (pid) knownPembelajaranPtkIds.add(pid);
          if (ptid) knownPembelajaranPtkIds.add(ptid);
        }
      }
    }

    const schoolPreview = evaluateEntityPreview({
      entityType: 'SCHOOL',
      school,
      sourceRows: [school.rawSchoolRow],
      endpointUsed: 'getSekolah',
      pagesFetched: 1,
      paginationStoppedReason: 'SINGLE_PAGE',
      effectiveSemester,
      activeCbtSessionsCount,
      db
    });

    const rombelPreview = evaluateEntityPreview({
      entityType: 'ROMBELS',
      school,
      sourceRows: rombelPulled.rows,
      endpointUsed: 'getRombonganBelajar',
      pagesFetched: rombelPulled.pagesFetched,
      paginationStoppedReason: rombelPulled.paginationStoppedReason,
      effectiveSemester,
      activeCbtSessionsCount,
      db
    });

    const teacherPreview = evaluateEntityPreview({
      entityType: 'TEACHERS',
      school,
      sourceRows: gtkPulled.rows,
      endpointUsed: gtkPulled.endpointUsed,
      pagesFetched: gtkPulled.pagesFetched,
      paginationStoppedReason: gtkPulled.paginationStoppedReason,
      effectiveSemester,
      activeCbtSessionsCount,
      knownPembelajaranPtkIds,
      db
    });

    const studentPreview = evaluateEntityPreview({
      entityType: 'STUDENTS',
      school,
      sourceRows: studentPulled.rows,
      endpointUsed: 'getPesertaDidik',
      pagesFetched: studentPulled.pagesFetched,
      paginationStoppedReason: studentPulled.paginationStoppedReason,
      effectiveSemester,
      activeCbtSessionsCount,
      db
    });

    let subjectRefPreview: DapodikSyncPreviewResult | undefined;
    if (options.includeSubjectReferences) {
      const refT = getEndpointTimeoutSettings('getMataPelajaran');
      const refPulled = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getMataPelajaran',
        npsn: creds.npsn,
        semesterCode: effectiveSemester,
        connectTimeoutMs: refT.connectTimeoutMs,
        responseTimeoutMs: refT.responseTimeoutMs
      });
      subjectRefPreview = evaluateEntityPreview({
        entityType: 'SUBJECT_REFERENCES',
        school,
        sourceRows: refPulled.rows,
        endpointUsed: 'getMataPelajaran',
        pagesFetched: refPulled.pagesFetched,
        paginationStoppedReason: refPulled.paginationStoppedReason,
        effectiveSemester,
        activeCbtSessionsCount,
        db
      });
    }

    const kpi = {
      totalStudents: studentPreview.counts.totalSource,
      totalTeachers: teacherPreview.counts.totalSource,
      totalRombels: rombelPreview.counts.totalSource,
      totalDepartmentsToCreate: rombelPreview.counts.departmentsToCreate ?? 0,
      totalActiveSubjectsFromPembelajaran:
        (rombelPreview.counts.subjectsToCreate ?? 0) + (rombelPreview.counts.subjectsToUpdate ?? 0),
      newAccountsToCreate:
        studentPreview.counts.toCreateAccounts + teacherPreview.counts.toCreateAccounts,
      existingAccounts:
        studentPreview.counts.existingAccounts + teacherPreview.counts.existingAccounts,
      nonTeachingGtkSkipped: teacherPreview.counts.nonTeachingGtkSkipped,
      conflicts:
        rombelPreview.counts.conflicts +
        teacherPreview.counts.conflicts +
        studentPreview.counts.conflicts,
      invalidRows:
        rombelPreview.counts.invalidRows +
        teacherPreview.counts.invalidRows +
        studentPreview.counts.invalidRows,
      missingInDapodik:
        rombelPreview.counts.missingInDapodik +
        teacherPreview.counts.missingInDapodik +
        studentPreview.counts.missingInDapodik
    };

    recordSyncLog({
      entityType: 'ALL_MASTER',
      mode: 'PREVIEW',
      status: 'SUCCESS',
      totalSource: kpi.totalStudents + kpi.totalTeachers + kpi.totalRombels + 1,
      errorCount: kpi.conflicts + kpi.invalidRows,
      summaryMessage: `Preview Penuh Dapodik selesai: ${kpi.totalStudents} siswa, ${kpi.totalTeachers} GTK, ${kpi.totalRombels} rombel, ${kpi.newAccountsToCreate} akun baru siap dibuat, ${kpi.conflicts} konflik.`,
      details: { semesterCode: effectiveSemester, kpi },
      userId,
      tokenToSanitize: creds.token
    });

    logAuditEvent(
      userId,
      'PREVIEW_DAPODIK_SYNC_ALL',
      'Dapodik',
      `Menjalankan Preview Penuh Dapodik (Siswa: ${kpi.totalStudents}, GTK: ${kpi.totalTeachers}, Rombel: ${kpi.totalRombels}, Akun baru: ${kpi.newAccountsToCreate}).`,
      options.ipAddress
    );

    return {
      mode: 'PREVIEW_ALL',
      previewedAt: new Date().toISOString(),
      semesterCode: effectiveSemester,
      schoolIdentity: {
        npsn: school.npsn,
        schoolName: school.schoolName,
        dapodikSchoolId: school.dapodikSchoolId
      },
      activeCbtSessionsCount,
      canApplyNow: activeCbtSessionsCount === 0,
      kpi,
      entities: {
        SCHOOL: schoolPreview,
        ROMBELS: rombelPreview,
        TEACHERS: teacherPreview,
        STUDENTS: studentPreview
      },
      subjectReferences: subjectRefPreview,
      policyNotices: [
        'Urutan eksekusi atomik: Profil Sekolah -> Jurusan, Rombel & Mapel Aktif -> Guru/GTK -> Peserta Didik.',
        'Semua akun baru mendapatkan password acak unik yang ter-hash (scrypt) dan wajib ganti kata sandi saat login pertama.',
        'Kredensial awal dapat diunduh SATU KALI segera setelah Apply selesai dan tidak disimpan plaintext di database maupun backup.',
        'Tenaga kependidikan non-pengajar tidak dibuatkan akun guru otomatis; katalog 5.544 getMataPelajaran tetap terisolasi.'
      ]
    };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = sanitizeSecretFromText(rawMsg, creds.token);
    if (err instanceof DapodikSyncError) {
      throw new DapodikSyncError(err.httpStatus, err.code, safeMsg);
    }
    throw new DapodikSyncError(400, 'PREVIEW_ALL_FAILED', safeMsg);
  }
}

// ============================================================
// APPLY SYNC (SINGLE ENTITY & FULL ATOMIC MULTI-ENTITY APPLY)
// ============================================================

export async function applyDapodikSync(
  rawEntityType: string,
  userId: number | null,
  options: {
    ipAddress?: string;
    createAutoBackup?: boolean;
    semesterCode?: string | null;
  } = {}
): Promise<DapodikSyncApplyResult> {
  const entityType = normalizeSyncEntity(rawEntityType);
  if (activeSyncLock) {
    throw new DapodikSyncError(
      409,
      'SYNC_IN_PROGRESS',
      'Proses sinkronisasi Dapodik lain sedang berjalan. Harap tunggu hingga selesai.'
    );
  }

  activeSyncLock = true;
  const creds = loadActiveDapodikCredentials();
  const db = getDatabase();

  try {
    assertNoActiveCbtSessions(db);
    const school = await assertVerifiedSchoolIdentity(creds, db, options.semesterCode);
    const effectiveSemester = school.semesterCode || creds.semesterCode || '';

    let endpointUsed = 'getSekolah';
    let pagesFetched = 1;
    let sourceRows: any[] = [];

    if (entityType === 'SCHOOL') {
      sourceRows = [school.rawSchoolRow];
    } else if (entityType === 'ROMBELS') {
      endpointUsed = 'getRombonganBelajar';
      const t = getEndpointTimeoutSettings('getRombonganBelajar');
      const pulled = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getRombonganBelajar',
        npsn: creds.npsn,
        semesterCode: effectiveSemester || null,
        connectTimeoutMs: t.connectTimeoutMs,
        responseTimeoutMs: t.responseTimeoutMs
      });
      pagesFetched = pulled.pagesFetched;
      sourceRows = pulled.rows;
    } else if (entityType === 'TEACHERS') {
      const pulled = await fetchGtkOrPtkRows(creds, effectiveSemester || null);
      endpointUsed = pulled.endpointUsed;
      pagesFetched = pulled.pagesFetched;
      sourceRows = pulled.rows;
    } else if (entityType === 'STUDENTS') {
      endpointUsed = 'getPesertaDidik';
      const t = getEndpointTimeoutSettings('getPesertaDidik');
      const pulled = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getPesertaDidik',
        npsn: creds.npsn,
        semesterCode: effectiveSemester || null,
        connectTimeoutMs: t.connectTimeoutMs,
        responseTimeoutMs: t.responseTimeoutMs
      });
      pagesFetched = pulled.pagesFetched;
      sourceRows = pulled.rows;
    } else if (entityType === 'SUBJECT_REFERENCES') {
      endpointUsed = 'getMataPelajaran';
      const t = getEndpointTimeoutSettings('getMataPelajaran');
      const pulled = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getMataPelajaran',
        npsn: creds.npsn,
        semesterCode: effectiveSemester || null,
        connectTimeoutMs: t.connectTimeoutMs,
        responseTimeoutMs: t.responseTimeoutMs
      });
      pagesFetched = pulled.pagesFetched;
      sourceRows = pulled.rows;
    }

    assertNoActiveCbtSessions(db);
    let backupFilename: string | null = null;
    if (options.createAutoBackup !== false) {
      const backupMeta = backupService.createDatabaseBackup(
        userId || 1,
        `Auto-backup pra-sinkronisasi Dapodik (${entityType})`
      );
      backupFilename = backupMeta.filename;
    }

    const provisionedCredentials: ProvisionedCredentialRecord[] = [];
    let counts = createEmptyApplyCounts(sourceRows.length);

    db.exec('BEGIN TRANSACTION;');
    try {
      if (entityType === 'SCHOOL') {
        counts = applySchoolInTx({ school, effectiveSemester, userId, db });
      } else if (entityType === 'ROMBELS') {
        counts = applyRombelsInTx({ sourceRows, effectiveSemester, userId, db });
      } else if (entityType === 'TEACHERS') {
        counts = applyTeachersInTx({ sourceRows, userId, provisionedCredentials, db });
      } else if (entityType === 'STUDENTS') {
        counts = applyStudentsInTx({ sourceRows, effectiveSemester, userId, provisionedCredentials, db });
      } else if (entityType === 'SUBJECT_REFERENCES') {
        counts = applySubjectReferencesInTx({ sourceRows, db });
      }
      db.exec('COMMIT;');
    } catch (txErr) {
      db.exec('ROLLBACK;');
      throw txErr;
    }

    // Store newly created account credentials in RAM-ONLY one-time batch (NEVER logged or stored in DB)
    const credentialBatch = storeOneTimeCredentialBatch(provisionedCredentials, userId);

    const summaryMessage = `Sinkronisasi ${entityType} selesai: ${counts.inserted} baru, ${counts.updated} diperbarui, ${counts.accountsCreated} akun otomatis dibuat, ${counts.skipped} dilewati, ${counts.conflicts} konflik, ${counts.missingFlagged} ditandai hilang.`;
    const status: 'SUCCESS' | 'PARTIAL' = counts.conflicts > 0 || counts.invalidRows > 0 ? 'PARTIAL' : 'SUCCESS';

    recordSyncLog({
      entityType,
      mode: 'APPLY',
      status,
      totalSource: counts.totalSource,
      insertedCount: counts.inserted,
      updatedCount: counts.updated,
      skippedCount: counts.skipped,
      errorCount: counts.conflicts + counts.invalidRows,
      summaryMessage,
      details: {
        endpointUsed,
        pagesFetched,
        semesterCode: effectiveSemester || null,
        backupFilename,
        counts,
        oneTimeCredentialBatchIssued: Boolean(credentialBatch),
        oneTimeCredentialCount: credentialBatch?.count ?? 0
      },
      userId,
      tokenToSanitize: creds.token
    });

    logAuditEvent(userId, 'APPLY_DAPODIK_SYNC', 'Dapodik', summaryMessage, options.ipAddress);

    return {
      entityType,
      mode: 'APPLY',
      appliedAt: new Date().toISOString(),
      semesterCode: effectiveSemester || null,
      endpointUsed,
      pagesFetched,
      backupFilename,
      counts,
      credentialBatch,
      summaryMessage
    };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = sanitizeSecretFromText(rawMsg, creds.token);
    recordSyncLog({
      entityType,
      mode: 'APPLY',
      status: 'FAILED',
      errorCount: 1,
      summaryMessage: `Sinkronisasi ${entityType} gagal: ${safeMsg}`,
      userId,
      tokenToSanitize: creds.token
    });
    logAuditEvent(userId, 'APPLY_DAPODIK_SYNC_FAILED', 'Dapodik', `${entityType}: ${safeMsg}`, options.ipAddress);

    if (err instanceof DapodikSyncError) {
      throw new DapodikSyncError(err.httpStatus, err.code, safeMsg);
    }
    throw new DapodikSyncError(400, 'SYNC_APPLY_FAILED', safeMsg);
  } finally {
    activeSyncLock = false;
  }
}

export async function applyAllDapodikEntities(
  userId: number | null,
  options: {
    ipAddress?: string;
    createAutoBackup?: boolean;
    semesterCode?: string | null;
    includeSubjectReferences?: boolean;
  } = {}
): Promise<DapodikFullApplyResult> {
  if (activeSyncLock) {
    throw new DapodikSyncError(
      409,
      'SYNC_IN_PROGRESS',
      'Proses sinkronisasi Dapodik lain sedang berjalan. Harap tunggu hingga selesai.'
    );
  }

  activeSyncLock = true;
  const creds = loadActiveDapodikCredentials();
  const db = getDatabase();

  try {
    assertNoActiveCbtSessions(db);
    const school = await assertVerifiedSchoolIdentity(creds, db, options.semesterCode);
    const effectiveSemester = school.semesterCode || creds.semesterCode || '';

    const rombelT = getEndpointTimeoutSettings('getRombonganBelajar');
    const studentT = getEndpointTimeoutSettings('getPesertaDidik');

    const [rombelPulled, gtkPulled, studentPulled] = await Promise.all([
      fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getRombonganBelajar',
        npsn: creds.npsn,
        semesterCode: effectiveSemester || null,
        connectTimeoutMs: rombelT.connectTimeoutMs,
        responseTimeoutMs: rombelT.responseTimeoutMs
      }),
      fetchGtkOrPtkRows(creds, effectiveSemester || null),
      fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getPesertaDidik',
        npsn: creds.npsn,
        semesterCode: effectiveSemester || null,
        connectTimeoutMs: studentT.connectTimeoutMs,
        responseTimeoutMs: studentT.responseTimeoutMs
      })
    ]);

    let subjectRefRows: any[] | null = null;
    if (options.includeSubjectReferences) {
      const refT = getEndpointTimeoutSettings('getMataPelajaran');
      const refPulled = await fetchAllDapodikRows({
        host: creds.host,
        port: creds.port,
        token: creds.token,
        endpoint: 'getMataPelajaran',
        npsn: creds.npsn,
        semesterCode: effectiveSemester || null,
        connectTimeoutMs: refT.connectTimeoutMs,
        responseTimeoutMs: refT.responseTimeoutMs
      });
      subjectRefRows = refPulled.rows;
    }

    assertNoActiveCbtSessions(db);
    let backupFilename: string | null = null;
    if (options.createAutoBackup !== false) {
      const backupMeta = backupService.createDatabaseBackup(
        userId || 1,
        'Auto-backup pra-sinkronisasi penuh Dapodik (Phase 7.8)'
      );
      backupFilename = backupMeta.filename;
    }

    const provisionedCredentials: ProvisionedCredentialRecord[] = [];
    let schoolCounts: DapodikSyncApplyCounts;
    let rombelCounts: DapodikSyncApplyCounts;
    let teacherCounts: DapodikSyncApplyCounts;
    let studentCounts: DapodikSyncApplyCounts;
    let subjectRefCounts: DapodikSyncApplyCounts | undefined;

    // Single atomic SQLite transaction across ALL entities -> mid-transaction failure rolls back completely!
    db.exec('BEGIN TRANSACTION;');
    try {
      schoolCounts = applySchoolInTx({ school, effectiveSemester, userId, db });
      rombelCounts = applyRombelsInTx({ sourceRows: rombelPulled.rows, effectiveSemester, userId, db });
      teacherCounts = applyTeachersInTx({ sourceRows: gtkPulled.rows, userId, provisionedCredentials, db });
      studentCounts = applyStudentsInTx({
        sourceRows: studentPulled.rows,
        effectiveSemester,
        userId,
        provisionedCredentials,
        db
      });
      if (subjectRefRows) {
        subjectRefCounts = applySubjectReferencesInTx({ sourceRows: subjectRefRows, db });
      }
      db.exec('COMMIT;');
    } catch (txErr) {
      db.exec('ROLLBACK;');
      throw txErr;
    }

    const credentialBatch = storeOneTimeCredentialBatch(provisionedCredentials, userId);

    const kpi = {
      totalStudentsSynced: studentCounts.inserted + studentCounts.updated + studentCounts.skipped,
      totalTeachersSynced:
        teacherCounts.inserted + teacherCounts.updated + teacherCounts.skipped - teacherCounts.nonTeachingGtkSkipped,
      totalRombelsSynced: rombelCounts.inserted + rombelCounts.updated + rombelCounts.skipped,
      departmentsCreated: rombelCounts.departmentsCreated ?? 0,
      activeSubjectsCreated: rombelCounts.subjectsCreated ?? 0,
      activeSubjectsUpdated: rombelCounts.subjectsUpdated ?? 0,
      accountsCreated: studentCounts.accountsCreated + teacherCounts.accountsCreated,
      accountsExisting: studentCounts.accountsExisting + teacherCounts.accountsExisting,
      nonTeachingGtkSkipped: teacherCounts.nonTeachingGtkSkipped,
      conflicts: rombelCounts.conflicts + teacherCounts.conflicts + studentCounts.conflicts,
      invalidRows: rombelCounts.invalidRows + teacherCounts.invalidRows + studentCounts.invalidRows,
      missingFlagged:
        rombelCounts.missingFlagged + teacherCounts.missingFlagged + studentCounts.missingFlagged
    };

    const summaryMessage = `Sinkronisasi Penuh Dapodik selesai: ${kpi.totalRombelsSynced} rombel, ${kpi.activeSubjectsCreated} mapel aktif baru, ${kpi.totalTeachersSynced} guru, ${kpi.totalStudentsSynced} siswa, ${kpi.accountsCreated} akun otomatis dibuat, ${kpi.conflicts} konflik.`;
    const status: 'SUCCESS' | 'PARTIAL' = kpi.conflicts > 0 || kpi.invalidRows > 0 ? 'PARTIAL' : 'SUCCESS';

    recordSyncLog({
      entityType: 'ALL_MASTER',
      mode: 'APPLY',
      status,
      totalSource:
        schoolCounts.totalSource +
        rombelCounts.totalSource +
        teacherCounts.totalSource +
        studentCounts.totalSource,
      insertedCount:
        schoolCounts.inserted +
        rombelCounts.inserted +
        teacherCounts.inserted +
        studentCounts.inserted,
      updatedCount:
        schoolCounts.updated +
        rombelCounts.updated +
        teacherCounts.updated +
        studentCounts.updated,
      skippedCount:
        schoolCounts.skipped +
        rombelCounts.skipped +
        teacherCounts.skipped +
        studentCounts.skipped,
      errorCount: kpi.conflicts + kpi.invalidRows,
      summaryMessage,
      details: {
        semesterCode: effectiveSemester || null,
        backupFilename,
        kpi,
        oneTimeCredentialBatchIssued: Boolean(credentialBatch),
        oneTimeCredentialCount: credentialBatch?.count ?? 0
      },
      userId,
      tokenToSanitize: creds.token
    });

    logAuditEvent(userId, 'APPLY_DAPODIK_SYNC_ALL', 'Dapodik', summaryMessage, options.ipAddress);

    return {
      mode: 'APPLY_ALL',
      appliedAt: new Date().toISOString(),
      semesterCode: effectiveSemester || null,
      backupFilename,
      schoolIdentity: {
        npsn: school.npsn,
        schoolName: school.schoolName,
        dapodikSchoolId: school.dapodikSchoolId
      },
      kpi,
      entities: {
        SCHOOL: schoolCounts,
        ROMBELS: rombelCounts,
        TEACHERS: teacherCounts,
        STUDENTS: studentCounts
      },
      subjectReferences: subjectRefCounts,
      credentialBatch,
      summaryMessage
    };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = sanitizeSecretFromText(rawMsg, creds.token);
    recordSyncLog({
      entityType: 'ALL_MASTER',
      mode: 'APPLY',
      status: 'FAILED',
      errorCount: 1,
      summaryMessage: `Sinkronisasi Penuh Dapodik gagal (di-rollback): ${safeMsg}`,
      userId,
      tokenToSanitize: creds.token
    });
    logAuditEvent(userId, 'APPLY_DAPODIK_SYNC_ALL_FAILED', 'Dapodik', safeMsg, options.ipAddress);
    if (err instanceof DapodikSyncError) {
      throw new DapodikSyncError(err.httpStatus, err.code, safeMsg);
    }
    throw new DapodikSyncError(400, 'SYNC_APPLY_ALL_FAILED', safeMsg);
  } finally {
    activeSyncLock = false;
  }
}

// ============================================================
// MAPPING INSPECTION & MANUAL RESOLUTION (ADMIN / OPERATOR)
// ============================================================

export function listDapodikMappings(filters: {
  entityType?: string;
  mappingStatus?: string;
  limit?: number;
} = {}) {
  const db = getDatabase();
  const where: string[] = [];
  const params: any[] = [];

  if (filters.entityType && filters.entityType.trim()) {
    where.push('entity_type = ?');
    params.push(filters.entityType.trim().toUpperCase());
  }
  if (filters.mappingStatus && filters.mappingStatus.trim()) {
    where.push('mapping_status = ?');
    params.push(filters.mappingStatus.trim().toUpperCase());
  }

  const limit = Math.min(500, Math.max(1, Number(filters.limit) || 100));
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT * FROM dapodik_entity_mappings ${clause} ORDER BY updated_at DESC, id DESC LIMIT ?`
    )
    .all(...params, limit);
}

export function resolveDapodikMappingManually(
  input: {
    entityType: 'STUDENT' | 'TEACHER' | 'CLASS' | 'DEPARTMENT' | 'SUBJECT';
    dapodikId: string;
    action: 'LINK' | 'IGNORE';
    localId?: number | null;
  },
  userId: number | null,
  ipAddress?: string
) {
  const db = getDatabase();
  const entityType = String(input.entityType || '').trim().toUpperCase() as
    | 'STUDENT'
    | 'TEACHER'
    | 'CLASS'
    | 'DEPARTMENT'
    | 'SUBJECT';
  const dapodikId = normalizeExternalId(input.dapodikId);
  const action = String(input.action || '').trim().toUpperCase() as 'LINK' | 'IGNORE';

  if (!['STUDENT', 'TEACHER', 'CLASS', 'DEPARTMENT', 'SUBJECT'].includes(entityType)) {
    throw new DapodikSyncError(400, 'INVALID_ENTITY', 'entityType pemetaan tidak valid.');
  }
  if (!dapodikId) {
    throw new DapodikSyncError(400, 'INVALID_DAPODIK_ID', 'dapodikId wajib diisi.');
  }
  if (action !== 'LINK' && action !== 'IGNORE') {
    throw new DapodikSyncError(400, 'INVALID_ACTION', 'action harus LINK atau IGNORE.');
  }

  const existingMapping = db
    .prepare('SELECT dapodik_label, dapodik_secondary_key FROM dapodik_entity_mappings WHERE entity_type = ? AND dapodik_id = ?')
    .get(entityType, dapodikId) as { dapodik_label: string | null; dapodik_secondary_key: string | null } | undefined;

  if (action === 'IGNORE') {
    const updated = upsertEntityMapping(
      {
        entityType,
        dapodikId,
        dapodikLabel: existingMapping?.dapodik_label ?? dapodikId,
        dapodikSecondaryKey: existingMapping?.dapodik_secondary_key ?? null,
        localTable: null,
        localId: null,
        matchMethod: 'MANUAL',
        mappingStatus: 'IGNORED',
        accountProvisionStatus: 'NOT_REQUIRED',
        updatedBy: userId
      },
      db
    );
    if (entityType === 'STUDENT' || entityType === 'TEACHER') {
      db.prepare(
        "UPDATE dapodik_pending_master_records SET status = 'IGNORED', updated_at = CURRENT_TIMESTAMP WHERE entity_type = ? AND dapodik_id = ?"
      ).run(entityType, dapodikId);
    }
    logAuditEvent(userId, 'RESOLVE_DAPODIK_MAPPING', 'Dapodik', `Menandai ${entityType}:${dapodikId} sebagai IGNORED.`, ipAddress);
    return updated;
  }

  const localId = Number(input.localId);
  if (!Number.isInteger(localId) || localId <= 0) {
    throw new DapodikSyncError(400, 'INVALID_LOCAL_ID', 'localId wajib berupa ID integer valid untuk tindakan LINK.');
  }

  const tableSpec: Record<
    'STUDENT' | 'TEACHER' | 'CLASS' | 'DEPARTMENT' | 'SUBJECT',
    { table: string; idCol: string }
  > = {
    STUDENT: { table: 'students', idCol: 'dapodik_student_id' },
    TEACHER: { table: 'teachers', idCol: 'dapodik_ptk_id' },
    CLASS: { table: 'classes', idCol: 'dapodik_rombel_id' },
    DEPARTMENT: { table: 'departments', idCol: 'dapodik_jurusan_id' },
    SUBJECT: { table: 'subjects', idCol: 'dapodik_subject_id' }
  };

  const spec = tableSpec[entityType];
  const targetRow = db.prepare(`SELECT id FROM ${spec.table} WHERE id = ?`).get(localId) as { id: number } | undefined;
  if (!targetRow) {
    throw new DapodikSyncError(404, 'LOCAL_RECORD_NOT_FOUND', `Data lokal ${spec.table} #${localId} tidak ditemukan.`);
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    if (entityType !== 'SUBJECT') {
      db.prepare(`UPDATE ${spec.table} SET ${spec.idCol} = NULL WHERE ${spec.idCol} = ? AND id != ?`).run(
        dapodikId,
        localId
      );
    }

    db.prepare(`
      UPDATE ${spec.table}
      SET ${spec.idCol} = ?,
          dapodik_sync_status = 'SYNCED',
          dapodik_last_synced_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(dapodikId, localId);

    if (entityType === 'STUDENT' || entityType === 'TEACHER') {
      db.prepare(`
        UPDATE dapodik_pending_master_records
        SET status = 'LINKED_TO_LOCAL', linked_local_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE entity_type = ? AND dapodik_id = ?
      `).run(localId, entityType, dapodikId);
    }
    if (entityType === 'STUDENT') {
      db.prepare('UPDATE dapodik_rombel_members SET local_student_id = ? WHERE dapodik_student_id = ?').run(
        localId,
        dapodikId
      );
    }
    if (entityType === 'TEACHER') {
      db.prepare('UPDATE dapodik_pembelajaran SET local_teacher_id = ? WHERE dapodik_ptk_id = ?').run(localId, dapodikId);
    }

    const updated = upsertEntityMapping(
      {
        entityType,
        dapodikId,
        dapodikLabel: existingMapping?.dapodik_label ?? dapodikId,
        dapodikSecondaryKey: existingMapping?.dapodik_secondary_key ?? null,
        localTable: spec.table,
        localId,
        matchMethod: 'MANUAL',
        mappingStatus: 'MAPPED',
        accountProvisionStatus:
          entityType === 'STUDENT' || entityType === 'TEACHER' ? 'PROVISIONED' : 'NOT_REQUIRED',
        updatedBy: userId
      },
      db
    );

    db.exec('COMMIT;');
    logAuditEvent(
      userId,
      'RESOLVE_DAPODIK_MAPPING',
      'Dapodik',
      `Menautkan manual ${entityType}:${dapodikId} ke ${spec.table}#${localId}.`,
      ipAddress
    );
    return updated;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function listPendingManualAccounts(filters: {
  entityType?: string;
  status?: string;
  limit?: number;
} = {}) {
  const db = getDatabase();
  const where: string[] = [];
  const params: any[] = [];

  if (filters.entityType && filters.entityType.trim()) {
    where.push('p.entity_type = ?');
    params.push(filters.entityType.trim().toUpperCase());
  }
  if (filters.status && filters.status.trim()) {
    where.push('p.status = ?');
    params.push(filters.status.trim().toUpperCase());
  }

  const limit = Math.min(500, Math.max(1, Number(filters.limit) || 100));
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT p.*, c.name as suggested_class_name, d.name as suggested_department_name
       FROM dapodik_pending_master_records p
       LEFT JOIN classes c ON c.id = p.suggested_class_id
       LEFT JOIN departments d ON d.id = p.suggested_department_id
       ${clause}
       ORDER BY p.updated_at DESC, p.id DESC
       LIMIT ?`
    )
    .all(...params, limit);
}

export function listSubjectReferences(filters: {
  onlyActiveInSchool?: boolean;
  search?: string;
  limit?: number;
} = {}) {
  const db = getDatabase();
  const where: string[] = [];
  const params: any[] = [];

  if (filters.onlyActiveInSchool) {
    where.push('r.is_active_in_school = 1');
  }
  if (filters.search && filters.search.trim()) {
    where.push('(LOWER(r.name) LIKE ? OR r.dapodik_subject_id LIKE ?)');
    const q = `%${filters.search.trim().toLowerCase()}%`;
    params.push(q, q);
  }

  const limit = Math.min(500, Math.max(1, Number(filters.limit) || 100));
  const clause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  return db
    .prepare(
      `SELECT r.*, s.code as mapped_subject_code, s.name as mapped_subject_name
       FROM dapodik_subject_references r
       LEFT JOIN subjects s ON s.id = r.mapped_subject_id
       ${clause}
       ORDER BY r.is_active_in_school DESC, r.name ASC
       LIMIT ?`
    )
    .all(...params, limit);
}

export function mapSubjectReferenceToLocal(
  dapodikSubjectIdRaw: string,
  localSubjectIdRaw: number | null,
  userId: number | null,
  ipAddress?: string
) {
  const db = getDatabase();
  const dapodikSubjectId = normalizeExternalId(dapodikSubjectIdRaw);
  if (!dapodikSubjectId) {
    throw new DapodikSyncError(400, 'INVALID_SUBJECT_ID', 'dapodikSubjectId wajib diisi.');
  }

  const refRow = db
    .prepare('SELECT id, name FROM dapodik_subject_references WHERE dapodik_subject_id = ?')
    .get(dapodikSubjectId) as { id: number; name: string } | undefined;
  if (!refRow) {
    throw new DapodikSyncError(404, 'REFERENCE_NOT_FOUND', `Referensi mapel Dapodik ${dapodikSubjectId} tidak ditemukan.`);
  }

  let localSubjectId: number | null = null;
  if (localSubjectIdRaw !== null && localSubjectIdRaw !== undefined) {
    const parsed = Number(localSubjectIdRaw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new DapodikSyncError(400, 'INVALID_LOCAL_ID', 'localSubjectId tidak valid.');
    }
    const localSubj = db.prepare('SELECT id FROM subjects WHERE id = ?').get(parsed) as { id: number } | undefined;
    if (!localSubj) {
      throw new DapodikSyncError(404, 'LOCAL_SUBJECT_NOT_FOUND', `Mata pelajaran lokal #${parsed} tidak ditemukan.`);
    }
    localSubjectId = parsed;
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare(
      'UPDATE dapodik_subject_references SET mapped_subject_id = ?, last_synced_at = CURRENT_TIMESTAMP WHERE dapodik_subject_id = ?'
    ).run(localSubjectId, dapodikSubjectId);

    if (localSubjectId) {
      db.prepare(`
        UPDATE subjects
        SET dapodik_subject_id = ?, dapodik_sync_status = 'SYNCED', dapodik_last_synced_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(dapodikSubjectId, localSubjectId);

      db.prepare('UPDATE dapodik_pembelajaran SET local_subject_id = ? WHERE dapodik_subject_id = ?').run(
        localSubjectId,
        dapodikSubjectId
      );

      upsertEntityMapping(
        {
          entityType: 'SUBJECT',
          dapodikId: dapodikSubjectId,
          dapodikLabel: refRow.name,
          localTable: 'subjects',
          localId: localSubjectId,
          matchMethod: 'MANUAL',
          mappingStatus: 'MAPPED',
          accountProvisionStatus: 'NOT_REQUIRED',
          updatedBy: userId
        },
        db
      );
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAuditEvent(
    userId,
    'MAP_DAPODIK_SUBJECT_REF',
    'Dapodik',
    `Memetakan referensi mapel Dapodik ${dapodikSubjectId} (${refRow.name}) ke subjects#${localSubjectId ?? 'UNLINKED'}.`,
    ipAddress
  );

  return db
    .prepare(
      `SELECT r.*, s.code as mapped_subject_code, s.name as mapped_subject_name
       FROM dapodik_subject_references r
       LEFT JOIN subjects s ON s.id = r.mapped_subject_id
       WHERE r.dapodik_subject_id = ?`
    )
    .get(dapodikSubjectId);
}
