import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeWorkbookToXlsxBuffer } from './spreadsheetEngine.js';
import { getDatabase } from '../db/connection.js';
import { logAuditEvent } from './auditService.js';
import { sanitizeRichHtmlServer, sanitizeSpreadsheetCell, sanitizeSpreadsheetRow } from './securityUtils.js';
import type { UserSession } from './authService.js';

const __elFilename = fileURLToPath(import.meta.url);
const __elDirname = path.dirname(__elFilename);
const PRIVATE_ELEARNING_DIR = path.resolve(__elDirname, '..', '..', 'data', 'elearning_files');

const BLOCKED_EXTENSIONS = new Set([
  'exe', 'dll', 'bat', 'cmd', 'sh', 'bash', 'ps1', 'vbs', 'msi', 'jar', 'com',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'html', 'htm', 'svg', 'php', 'py', 'rb', 'pl', 'cgi', 'jsp', 'asp', 'aspx'
]);

const MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip'
};

export interface ElearningSettingsData {
  enabled: boolean;
  module_name: string;
  description: string;
  learning_period: string;
  allow_teacher_schedule_manage: boolean;
  default_allow_late_submission: boolean;
  allowed_file_types: string[];
  max_file_size_mb: number;
  default_material_status: 'DRAFT' | 'PUBLISHED';
  notifications_enabled: boolean;
  grading_policy: {
    defaultMaxScore: number;
    showGradesImmediately: boolean;
    allowResubmitDefault: boolean;
  };
  material_categories: string[];
  assignment_types: string[];
  teacher_access_enabled: boolean;
  student_access_enabled: boolean;
  updated_at?: string | null;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getActiveAcademicYearAndSemester(): { academicYearId: number; academicYearName: string; semester: 'Ganjil' | 'Genap' } {
  const db = getDatabase();
  const ay = db
    .prepare('SELECT id, name, semester FROM academic_years ORDER BY is_active DESC, id DESC LIMIT 1')
    .get() as { id: number; name: string; semester?: string } | undefined;
  const school = db.prepare('SELECT semester FROM school_settings WHERE id = 1').get() as { semester?: string } | undefined;
  if (!ay) {
    throw new Error('Tahun pelajaran aktif belum dikonfigurasi.');
  }
  const sem = (ay.semester === 'Genap' || school?.semester === 'Genap') ? 'Genap' : 'Ganjil';
  return { academicYearId: Number(ay.id), academicYearName: ay.name, semester: sem };
}

export function validateSafeExternalUrl(raw?: string | null): string | null {
  if (!raw || !String(raw).trim()) return null;
  const s = String(raw).trim();
  if (s.length > 500) throw new Error('Tautan URL terlalu panjang (maksimal 500 karakter).');
  let parsed: URL;
  try {
    parsed = new URL(s);
  } catch {
    throw new Error('Format tautan URL tidak valid. Gunakan awalan https:// atau http://');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Hanya tautan HTTP atau HTTPS yang diizinkan.');
  }
  return parsed.toString();
}

export function resolveTeacherIdForUser(userId: number): number | null {
  const db = getDatabase();
  const row = db.prepare('SELECT id FROM teachers WHERE user_id = ? LIMIT 1').get(userId) as { id: number } | undefined;
  return row ? Number(row.id) : null;
}

export function resolveStudentForUser(userId: number): { id: number; class_id: number; department_id: number; full_name: string } | null {
  const db = getDatabase();
  const row = db
    .prepare('SELECT id, class_id, department_id, full_name FROM students WHERE user_id = ? LIMIT 1')
    .get(userId) as { id: number; class_id: number; department_id: number; full_name: string } | undefined;
  return row ? { ...row, id: Number(row.id), class_id: Number(row.class_id), department_id: Number(row.department_id) } : null;
}

// ============================================================================
// 1. E-LEARNING SETTINGS (ADMIN) & ENFORCEMENT
// ============================================================================

export function getElearningSettings(): ElearningSettingsData {
  const db = getDatabase();
  db.prepare('INSERT OR IGNORE INTO elearning_settings (id) VALUES (1)').run();
  const row = db.prepare('SELECT * FROM elearning_settings WHERE id = 1').get() as Record<string, any>;

  const allowedTypes = String(row.allowed_file_types || 'pdf,doc,docx,png,jpg,jpeg')
    .split(',')
    .map((x) => x.trim().toLowerCase().replace(/^\./, ''))
    .filter((x) => x && !BLOCKED_EXTENSIONS.has(x));

  return {
    enabled: Number(row.enabled) === 1,
    module_name: String(row.module_name || 'E-Learning Sekolah'),
    description: String(row.description || ''),
    learning_period: String(row.learning_period || 'Semester Berjalan'),
    allow_teacher_schedule_manage: Number(row.allow_teacher_schedule_manage) === 1,
    default_allow_late_submission: Number(row.default_allow_late_submission) === 1,
    allowed_file_types: allowedTypes,
    max_file_size_mb: Math.max(1, Math.min(50, Number(row.max_file_size_mb || 10))),
    default_material_status: row.default_material_status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED',
    notifications_enabled: Number(row.notifications_enabled) === 1,
    grading_policy: safeJsonParse(row.grading_policy_json, {
      defaultMaxScore: 100,
      showGradesImmediately: true,
      allowResubmitDefault: false
    }),
    material_categories: safeJsonParse(row.material_categories_json, [
      'Modul Ajar',
      'Ringkasan Materi',
      'LKPD',
      'Video Pembelajaran',
      'Referensi Tambahan'
    ]),
    assignment_types: safeJsonParse(row.assignment_types_json, [
      'Tugas Harian',
      'Tugas Terstruktur',
      'Praktik',
      'Proyek',
      'Portofolio'
    ]),
    teacher_access_enabled: Number(row.teacher_access_enabled) === 1,
    student_access_enabled: Number(row.student_access_enabled) === 1,
    updated_at: row.updated_at || null
  };
}

export function updateElearningSettings(
  payload: Partial<ElearningSettingsData>,
  userId?: number | null,
  ipAddress?: string
): ElearningSettingsData {
  const db = getDatabase();
  const current = getElearningSettings();

  const moduleName = payload.module_name !== undefined ? String(payload.module_name).trim() : current.module_name;
  if (moduleName.length < 3 || moduleName.length > 80 || /[<>]/.test(moduleName)) {
    throw new Error('Nama modul E-Learning harus 3–80 karakter tanpa karakter HTML.');
  }

  const maxSize = payload.max_file_size_mb !== undefined ? Number(payload.max_file_size_mb) : current.max_file_size_mb;
  if (!Number.isFinite(maxSize) || maxSize < 1 || maxSize > 50) {
    throw new Error('Batas ukuran file harus antara 1 MB hingga 50 MB.');
  }

  let allowedTypes = current.allowed_file_types;
  if (Array.isArray(payload.allowed_file_types)) {
    allowedTypes = payload.allowed_file_types
      .map((t) => String(t || '').trim().toLowerCase().replace(/^\./, ''))
      .filter((t) => /^[a-z0-9]{1,8}$/.test(t) && !BLOCKED_EXTENSIONS.has(t));
    if (allowedTypes.length === 0) {
      throw new Error('Minimal satu tipe file aman harus diizinkan (misalnya pdf, docx, png, jpg).');
    }
  }

  const materialCategories = Array.isArray(payload.material_categories)
    ? payload.material_categories.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 20)
    : current.material_categories;

  const assignmentTypes = Array.isArray(payload.assignment_types)
    ? payload.assignment_types.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 20)
    : current.assignment_types;

  const gradingPolicy = payload.grading_policy
    ? {
        defaultMaxScore: Math.max(10, Math.min(1000, Number(payload.grading_policy.defaultMaxScore || 100))),
        showGradesImmediately: Boolean(payload.grading_policy.showGradesImmediately),
        allowResubmitDefault: Boolean(payload.grading_policy.allowResubmitDefault)
      }
    : current.grading_policy;

  const defaultMatStatus =
    payload.default_material_status === 'DRAFT' || payload.default_material_status === 'PUBLISHED'
      ? payload.default_material_status
      : current.default_material_status;

  db.prepare(`
    UPDATE elearning_settings
    SET enabled = ?,
        module_name = ?,
        description = ?,
        learning_period = ?,
        allow_teacher_schedule_manage = ?,
        default_allow_late_submission = ?,
        allowed_file_types = ?,
        max_file_size_mb = ?,
        default_material_status = ?,
        notifications_enabled = ?,
        grading_policy_json = ?,
        material_categories_json = ?,
        assignment_types_json = ?,
        teacher_access_enabled = ?,
        student_access_enabled = ?,
        updated_by = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run(
    (payload.enabled ?? current.enabled) ? 1 : 0,
    moduleName,
    payload.description !== undefined ? String(payload.description).trim().slice(0, 500) : current.description,
    payload.learning_period !== undefined ? String(payload.learning_period).trim().slice(0, 100) : current.learning_period,
    (payload.allow_teacher_schedule_manage ?? current.allow_teacher_schedule_manage) ? 1 : 0,
    (payload.default_allow_late_submission ?? current.default_allow_late_submission) ? 1 : 0,
    allowedTypes.join(','),
    Math.round(maxSize),
    defaultMatStatus,
    (payload.notifications_enabled ?? current.notifications_enabled) ? 1 : 0,
    JSON.stringify(gradingPolicy),
    JSON.stringify(materialCategories.length ? materialCategories : current.material_categories),
    JSON.stringify(assignmentTypes.length ? assignmentTypes : current.assignment_types),
    (payload.teacher_access_enabled ?? current.teacher_access_enabled) ? 1 : 0,
    (payload.student_access_enabled ?? current.student_access_enabled) ? 1 : 0,
    userId || null
  );

  logAuditEvent(
    userId || null,
    'UPDATE_ELEARNING_SETTINGS',
    'E-Learning',
    `Memperbarui pengaturan E-Learning (aktif=${payload.enabled ?? current.enabled}, maksFile=${Math.round(maxSize)}MB)`,
    ipAddress
  );

  return getElearningSettings();
}

export function assertElearningAccess(roleName: string): ElearningSettingsData {
  const settings = getElearningSettings();
  if (roleName === 'admin' || roleName === 'operator') return settings;
  if (!settings.enabled) {
    throw new Error('Modul E-Learning saat ini dinonaktifkan oleh Administrator sekolah.');
  }
  if (roleName === 'guru' && !settings.teacher_access_enabled) {
    throw new Error('Akses E-Learning untuk Guru sedang dinonaktifkan oleh Administrator.');
  }
  if (roleName === 'peserta' && !settings.student_access_enabled) {
    throw new Error('Akses E-Learning untuk Siswa sedang dinonaktifkan oleh Administrator.');
  }
  return settings;
}

// ============================================================================
// 2. MONITORING E-LEARNING (ADMIN / OPERATOR)
// ============================================================================

export function getElearningMonitoring() {
  const db = getDatabase();
  const settings = getElearningSettings();
  const { academicYearId, academicYearName, semester } = getActiveAcademicYearAndSemester();

  const totalSchedules = Number((db.prepare('SELECT COUNT(*) as c FROM learning_schedules WHERE is_active = 1').get() as any)?.c ?? 0);
  const totalMaterials = Number((db.prepare("SELECT COUNT(*) as c FROM learning_materials WHERE status != 'ARCHIVED'").get() as any)?.c ?? 0);
  const publishedMaterials = Number((db.prepare("SELECT COUNT(*) as c FROM learning_materials WHERE status = 'PUBLISHED'").get() as any)?.c ?? 0);
  const totalAssignments = Number((db.prepare("SELECT COUNT(*) as c FROM learning_assignments WHERE status != 'ARCHIVED'").get() as any)?.c ?? 0);
  const totalSubmissions = Number((db.prepare('SELECT COUNT(*) as c FROM assignment_submissions').get() as any)?.c ?? 0);
  const gradedSubmissions = Number((db.prepare("SELECT COUNT(*) as c FROM assignment_submissions WHERE status = 'GRADED'").get() as any)?.c ?? 0);
  const totalAttendanceRecords = Number((db.prepare('SELECT COUNT(*) as c FROM student_attendance').get() as any)?.c ?? 0);
  const totalTeacherNotes = Number((db.prepare('SELECT COUNT(*) as c FROM teacher_notes').get() as any)?.c ?? 0);
  const totalGradeEntries = Number((db.prepare('SELECT COUNT(*) as c FROM grade_entries').get() as any)?.c ?? 0);

  const classOverview = db
    .prepare(`
      SELECT c.id as class_id, c.code as class_code, c.name as class_name, c.level,
             (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.is_active = 1) as student_count,
             (SELECT COUNT(*) FROM learning_materials m WHERE m.class_id = c.id AND m.status = 'PUBLISHED') as materials_count,
             (SELECT COUNT(*) FROM learning_assignments a WHERE a.class_id = c.id AND a.status = 'PUBLISHED') as assignments_count,
             (SELECT COUNT(*) FROM assignment_submissions sub
                JOIN learning_assignments a2 ON a2.id = sub.assignment_id
                WHERE a2.class_id = c.id) as submissions_count,
             (SELECT COUNT(*) FROM student_attendance att WHERE att.class_id = c.id) as attendance_count
      FROM classes c
      WHERE c.is_active = 1
      ORDER BY c.level ASC, c.name ASC
    `)
    .all();

  const recentMaterials = db
    .prepare(`
      SELECT m.id, m.title, m.status, m.created_at, c.name as class_name, s.name as subject_name, t.full_name as teacher_name
      FROM learning_materials m
      JOIN classes c ON c.id = m.class_id
      JOIN subjects s ON s.id = m.subject_id
      JOIN teachers t ON t.id = m.teacher_id
      ORDER BY m.created_at DESC LIMIT 8
    `)
    .all();

  const recentAssignments = db
    .prepare(`
      SELECT a.id, a.title, a.due_at, a.status, c.name as class_name, s.name as subject_name, t.full_name as teacher_name,
             (SELECT COUNT(*) FROM assignment_submissions sub WHERE sub.assignment_id = a.id) as submitted_count
      FROM learning_assignments a
      JOIN classes c ON c.id = a.class_id
      JOIN subjects s ON s.id = a.subject_id
      JOIN teachers t ON t.id = a.teacher_id
      ORDER BY a.created_at DESC LIMIT 8
    `)
    .all();

  return {
    settings,
    academicYear: { id: academicYearId, name: academicYearName, semester },
    summary: {
      totalSchedules,
      totalMaterials,
      publishedMaterials,
      totalAssignments,
      totalSubmissions,
      gradedSubmissions,
      pendingGrading: Math.max(0, totalSubmissions - gradedSubmissions),
      totalAttendanceRecords,
      totalTeacherNotes,
      totalGradeEntries
    },
    classOverview,
    recentMaterials,
    recentAssignments
  };
}

// ============================================================================
// 3. PRIVATE AUTHORIZED ATTACHMENT STORAGE (OUTSIDE /uploads)
// ============================================================================

export function savePrivateAttachment(params: {
  ownerType: 'MATERIAL' | 'ASSIGNMENT' | 'SUBMISSION';
  ownerId: number;
  filename: string;
  base64Data: string;
  uploadedBy: number;
}) {
  const settings = getElearningSettings();
  const safeOrigName = path.basename(String(params.filename || 'lampiran')).replace(/[^\w.\-\s()]/g, '_').trim() || 'lampiran';
  const ext = path.extname(safeOrigName).toLowerCase().replace(/^\./, '');

  if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
    throw new Error(`Ekstensi file ".${ext || '?'}" ditolak demi keamanan sistem.`);
  }
  if (!settings.allowed_file_types.includes(ext)) {
    throw new Error(
      `Tipe file ".${ext}" tidak diizinkan oleh kebijakan E-Learning. Format diizinkan: ${settings.allowed_file_types.join(', ')}.`
    );
  }

  let rawBase64 = String(params.base64Data || '').trim();
  const dataUriIdx = rawBase64.indexOf(';base64,');
  if (dataUriIdx !== -1) {
    rawBase64 = rawBase64.slice(dataUriIdx + 8);
  }
  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Berkas lampiran kosong atau rusak.');
  }
  const maxBytes = settings.max_file_size_mb * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw new Error(`Ukuran berkas (${(buffer.length / (1024 * 1024)).toFixed(2)} MB) melebihi batas maksimal ${settings.max_file_size_mb} MB.`);
  }

  if (!fs.existsSync(PRIVATE_ELEARNING_DIR)) {
    fs.mkdirSync(PRIVATE_ELEARNING_DIR, { recursive: true });
  }

  const storedFilename = `${params.ownerType.toLowerCase()}_${params.ownerId}_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const fullPath = path.resolve(PRIVATE_ELEARNING_DIR, storedFilename);
  if (!fullPath.startsWith(PRIVATE_ELEARNING_DIR)) {
    throw new Error('Path penyimpanan tidak valid.');
  }

  fs.writeFileSync(fullPath, buffer);
  const mimeType = MIME_MAP[ext] || 'application/octet-stream';

  const db = getDatabase();
  const res = db
    .prepare(`
      INSERT INTO learning_attachments (owner_type, owner_id, original_filename, stored_filename, mime_type, file_size, uploaded_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(params.ownerType, params.ownerId, safeOrigName, storedFilename, mimeType, buffer.length, params.uploadedBy);

  return db.prepare('SELECT id, owner_type, owner_id, original_filename, mime_type, file_size, created_at FROM learning_attachments WHERE id = ?').get(Number(res.lastInsertRowid));
}

export function getAttachmentsForOwners(ownerType: 'MATERIAL' | 'ASSIGNMENT' | 'SUBMISSION', ownerIds: number[]) {
  if (ownerIds.length === 0) return new Map<number, any[]>();
  const db = getDatabase();
  const placeholders = ownerIds.map(() => '?').join(',');
  const rows = db
    .prepare(`
      SELECT id, owner_type, owner_id, original_filename, mime_type, file_size, created_at
      FROM learning_attachments
      WHERE owner_type = ? AND owner_id IN (${placeholders})
      ORDER BY id ASC
    `)
    .all(ownerType, ...ownerIds) as any[];

  const map = new Map<number, any[]>();
  for (const r of rows) {
    const oid = Number(r.owner_id);
    if (!map.has(oid)) map.set(oid, []);
    map.get(oid)!.push(r);
  }
  return map;
}

export function getAuthorizedAttachmentDownload(attachmentId: number, session: UserSession) {
  const db = getDatabase();
  const att = db
    .prepare('SELECT * FROM learning_attachments WHERE id = ?')
    .get(attachmentId) as Record<string, any> | undefined;
  if (!att) {
    throw new Error('NOT_FOUND:Berkas lampiran tidak ditemukan.');
  }

  const role = session.roleName;
  if (role !== 'admin' && role !== 'operator') {
    if (att.owner_type === 'MATERIAL') {
      const mat = db.prepare('SELECT id, class_id, teacher_id, status, publish_at FROM learning_materials WHERE id = ?').get(att.owner_id) as any;
      if (!mat) throw new Error('NOT_FOUND:Materi terkait tidak ditemukan.');
      if (role === 'guru') {
        const tid = resolveTeacherIdForUser(session.userId);
        if (!tid || Number(mat.teacher_id) !== tid) {
          throw new Error('FORBIDDEN:Anda tidak berwenang mengunduh lampiran materi guru lain.');
        }
      } else if (role === 'peserta') {
        const student = resolveStudentForUser(session.userId);
        const isVisible =
          mat.status === 'PUBLISHED' ||
          (mat.status === 'SCHEDULED' && mat.publish_at && new Date(mat.publish_at).getTime() <= Date.now());
        if (!student || Number(mat.class_id) !== student.class_id || !isVisible) {
          throw new Error('FORBIDDEN:Lampiran materi ini tidak tersedia untuk kelas Anda.');
        }
      } else {
        throw new Error('FORBIDDEN:Akses lampiran ditolak.');
      }
    } else if (att.owner_type === 'ASSIGNMENT') {
      const asg = db.prepare('SELECT id, class_id, teacher_id, status, start_at FROM learning_assignments WHERE id = ?').get(att.owner_id) as any;
      if (!asg) throw new Error('NOT_FOUND:Tugas terkait tidak ditemukan.');
      if (role === 'guru') {
        const tid = resolveTeacherIdForUser(session.userId);
        if (!tid || Number(asg.teacher_id) !== tid) {
          throw new Error('FORBIDDEN:Anda tidak berwenang mengunduh lampiran tugas guru lain.');
        }
      } else if (role === 'peserta') {
        const student = resolveStudentForUser(session.userId);
        const isVisible =
          asg.status === 'PUBLISHED' ||
          (asg.status === 'SCHEDULED' && (!asg.start_at || new Date(asg.start_at).getTime() <= Date.now()));
        if (!student || Number(asg.class_id) !== student.class_id || !isVisible) {
          throw new Error('FORBIDDEN:Lampiran tugas ini tidak tersedia untuk kelas Anda.');
        }
      } else {
        throw new Error('FORBIDDEN:Akses lampiran ditolak.');
      }
    } else if (att.owner_type === 'SUBMISSION') {
      const sub = db
        .prepare(`
          SELECT sub.id, sub.student_id, a.teacher_id
          FROM assignment_submissions sub
          JOIN learning_assignments a ON a.id = sub.assignment_id
          WHERE sub.id = ?
        `)
        .get(att.owner_id) as any;
      if (!sub) throw new Error('NOT_FOUND:Pengumpulan tugas tidak ditemukan.');
      if (role === 'guru') {
        const tid = resolveTeacherIdForUser(session.userId);
        if (!tid || Number(sub.teacher_id) !== tid) {
          throw new Error('FORBIDDEN:Anda hanya dapat mengunduh berkas pengumpulan pada tugas yang Anda ampu.');
        }
      } else if (role === 'peserta') {
        const student = resolveStudentForUser(session.userId);
        if (!student || Number(sub.student_id) !== student.id) {
          throw new Error('FORBIDDEN:Anda tidak diizinkan mengakses berkas tugas milik siswa lain.');
        }
      } else {
        throw new Error('FORBIDDEN:Akses lampiran ditolak.');
      }
    }
  }

  const safeStored = path.basename(String(att.stored_filename));
  const fullPath = path.resolve(PRIVATE_ELEARNING_DIR, safeStored);
  if (!fullPath.startsWith(PRIVATE_ELEARNING_DIR) || !fs.existsSync(fullPath)) {
    throw new Error('NOT_FOUND:Berkas fisik lampiran tidak ditemukan di penyimpanan server.');
  }

  return {
    filePath: fullPath,
    originalFilename: String(att.original_filename),
    mimeType: String(att.mime_type || 'application/octet-stream')
  };
}

export function deletePrivateAttachment(attachmentId: number, session: UserSession) {
  const db = getDatabase();
  const att = db.prepare('SELECT * FROM learning_attachments WHERE id = ?').get(attachmentId) as any;
  if (!att) throw new Error('Lampiran tidak ditemukan.');

  if (session.roleName !== 'admin' && session.roleName !== 'operator') {
    if (Number(att.uploaded_by) !== session.userId) {
      throw new Error('Anda hanya dapat menghapus lampiran yang Anda unggah.');
    }
  }

  const safeStored = path.basename(String(att.stored_filename));
  const fullPath = path.resolve(PRIVATE_ELEARNING_DIR, safeStored);
  if (fullPath.startsWith(PRIVATE_ELEARNING_DIR) && fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // ignore fs cleanup error
    }
  }
  db.prepare('DELETE FROM learning_attachments WHERE id = ?').run(attachmentId);
  return { success: true };
}

// ============================================================================
// 4. JADWAL PELAJARAN (LEARNING SCHEDULES)
// ============================================================================

export function listLearningSchedules(filters: {
  classId?: number;
  subjectId?: number;
  teacherId?: number;
  dayOfWeek?: number;
  semester?: string;
}) {
  const db = getDatabase();
  const conds: string[] = ['ls.is_active = 1'];
  const params: any[] = [];

  if (filters.classId) { conds.push('ls.class_id = ?'); params.push(filters.classId); }
  if (filters.subjectId) { conds.push('ls.subject_id = ?'); params.push(filters.subjectId); }
  if (filters.teacherId) { conds.push('ls.teacher_id = ?'); params.push(filters.teacherId); }
  if (filters.dayOfWeek) { conds.push('ls.day_of_week = ?'); params.push(filters.dayOfWeek); }
  if (filters.semester === 'Ganjil' || filters.semester === 'Genap') {
    conds.push('ls.semester = ?');
    params.push(filters.semester);
  }

  return db
    .prepare(`
      SELECT ls.*,
             c.name as class_name, c.code as class_code, c.level as class_level,
             s.name as subject_name, s.code as subject_code,
             t.full_name as teacher_name, t.nip as teacher_nip,
             ay.name as academic_year_name
      FROM learning_schedules ls
      JOIN classes c ON c.id = ls.class_id
      JOIN subjects s ON s.id = ls.subject_id
      LEFT JOIN teachers t ON t.id = ls.teacher_id
      JOIN academic_years ay ON ay.id = ls.academic_year_id
      WHERE ${conds.join(' AND ')}
      ORDER BY ls.day_of_week ASC, ls.start_time ASC, c.name ASC
    `)
    .all(...params);
}

export function createLearningSchedule(
  data: {
    class_id: number;
    subject_id: number;
    teacher_id?: number | null;
    day_of_week: number;
    start_time: string;
    end_time: string;
    room_location?: string;
    notes?: string;
    semester?: 'Ganjil' | 'Genap';
  },
  session: UserSession
) {
  const settings = assertElearningAccess(session.roleName);
  if (session.roleName === 'guru' && !settings.allow_teacher_schedule_manage) {
    throw new Error('Administrator tidak mengizinkan guru menambah/mengubah jadwal pelajaran.');
  }

  const day = Number(data.day_of_week);
  if (!Number.isInteger(day) || day < 1 || day > 7) {
    throw new Error('Hari tidak valid (1=Senin .. 7=Minggu).');
  }
  const startTime = String(data.start_time || '').trim();
  const endTime = String(data.end_time || '').trim();
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || startTime >= endTime) {
    throw new Error('Format jam pelajaran harus HH:MM dan jam mulai harus sebelum jam selesai.');
  }

  const db = getDatabase();
  const { academicYearId, semester: activeSem } = getActiveAcademicYearAndSemester();
  const resolvedTeacherId =
    session.roleName === 'guru'
      ? resolveTeacherIdForUser(session.userId)
      : data.teacher_id
        ? Number(data.teacher_id)
        : null;

  const res = db
    .prepare(`
      INSERT INTO learning_schedules (
        academic_year_id, semester, class_id, subject_id, teacher_id,
        day_of_week, start_time, end_time, room_location, notes, is_active, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `)
    .run(
      academicYearId,
      data.semester === 'Genap' ? 'Genap' : data.semester === 'Ganjil' ? 'Ganjil' : activeSem,
      Number(data.class_id),
      Number(data.subject_id),
      resolvedTeacherId,
      day,
      startTime,
      endTime,
      data.room_location?.trim() || null,
      data.notes?.trim() || null,
      session.userId
    );

  logAuditEvent(session.userId, 'CREATE_LEARNING_SCHEDULE', 'E-Learning', `Menambah jadwal pelajaran ID #${res.lastInsertRowid}`);
  return listLearningSchedules({}).find((r: any) => Number(r.id) === Number(res.lastInsertRowid));
}

export function deleteLearningSchedule(id: number, session: UserSession) {
  const settings = assertElearningAccess(session.roleName);
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM learning_schedules WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Jadwal pelajaran tidak ditemukan.');

  if (session.roleName === 'guru') {
    if (!settings.allow_teacher_schedule_manage) {
      throw new Error('Administrator tidak mengizinkan guru menghapus jadwal pelajaran.');
    }
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid || Number(existing.teacher_id) !== tid) {
      throw new Error('Anda hanya dapat menghapus jadwal pelajaran milik Anda sendiri.');
    }
  }
  db.prepare('DELETE FROM learning_schedules WHERE id = ?').run(id);
  return { success: true };
}

// ============================================================================
// 5. MATERI PEMBELAJARAN (MATERIALS) + READ TRACKING
// ============================================================================

export function listLearningMaterials(
  filters: { classId?: number; subjectId?: number; teacherId?: number; status?: string; search?: string },
  viewer?: { studentId?: number; publishedOnly?: boolean }
) {
  const db = getDatabase();
  const conds: string[] = ['1=1'];
  const params: any[] = [];

  if (filters.classId) { conds.push('m.class_id = ?'); params.push(filters.classId); }
  if (filters.subjectId) { conds.push('m.subject_id = ?'); params.push(filters.subjectId); }
  if (filters.teacherId) { conds.push('m.teacher_id = ?'); params.push(filters.teacherId); }
  if (filters.status && filters.status !== 'ALL') { conds.push('m.status = ?'); params.push(filters.status); }
  if (filters.search?.trim()) {
    conds.push('(m.title LIKE ? OR m.topic LIKE ? OR s.name LIKE ?)');
    const q = `%${filters.search.trim()}%`;
    params.push(q, q, q);
  }
  if (viewer?.publishedOnly) {
    conds.push("(m.status = 'PUBLISHED' OR (m.status = 'SCHEDULED' AND m.publish_at IS NOT NULL AND datetime(m.publish_at) <= datetime('now','+7 hours')))");
  }

  const rows = db
    .prepare(`
      SELECT m.*,
             c.name as class_name, c.code as class_code,
             s.name as subject_name, s.code as subject_code,
             t.full_name as teacher_name,
             (SELECT COUNT(*) FROM learning_material_reads r WHERE r.material_id = m.id) as read_count
      FROM learning_materials m
      JOIN classes c ON c.id = m.class_id
      JOIN subjects s ON s.id = m.subject_id
      JOIN teachers t ON t.id = m.teacher_id
      WHERE ${conds.join(' AND ')}
      ORDER BY m.created_at DESC, m.id DESC
    `)
    .all(...params) as any[];

  const attMap = getAttachmentsForOwners('MATERIAL', rows.map((r) => Number(r.id)));
  let readSet = new Set<number>();
  if (viewer?.studentId && rows.length > 0) {
    const reads = db
      .prepare('SELECT material_id FROM learning_material_reads WHERE student_id = ?')
      .all(viewer.studentId) as Array<{ material_id: number }>;
    readSet = new Set(reads.map((r) => Number(r.material_id)));
  }

  return rows.map((r) => ({
    ...r,
    attachments: attMap.get(Number(r.id)) || [],
    is_read: viewer?.studentId ? readSet.has(Number(r.id)) : undefined
  }));
}

export function createLearningMaterial(
  data: {
    class_id: number;
    subject_id: number;
    teacher_id?: number;
    topic?: string;
    category?: string;
    title: string;
    content_html?: string;
    video_url?: string;
    external_url?: string;
    status?: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED';
    publish_at?: string | null;
    attachment?: { filename: string; base64Data: string } | null;
  },
  session: UserSession
) {
  const settings = assertElearningAccess(session.roleName);
  const title = String(data.title || '').trim();
  if (title.length < 3 || title.length > 200) {
    throw new Error('Judul materi wajib diisi (3–200 karakter).');
  }

  const db = getDatabase();
  const { academicYearId, semester } = getActiveAcademicYearAndSemester();
  let teacherId = session.roleName === 'guru' ? resolveTeacherIdForUser(session.userId) : Number(data.teacher_id || 0);
  if (!teacherId) {
    const firstTeacher = db.prepare('SELECT id FROM teachers ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    if (!firstTeacher) throw new Error('Data guru belum tersedia untuk membuat materi.');
    teacherId = Number(firstTeacher.id);
  }

  const status = data.status || settings.default_material_status;
  if (status === 'SCHEDULED' && !data.publish_at) {
    throw new Error('Tanggal & waktu publikasi wajib diisi jika status materi adalah Terjadwal.');
  }

  const safeHtml = data.content_html ? sanitizeRichHtmlServer(data.content_html) : '';
  const safeVideo = validateSafeExternalUrl(data.video_url);
  const safeExt = validateSafeExternalUrl(data.external_url);

  const res = db
    .prepare(`
      INSERT INTO learning_materials (
        academic_year_id, semester, class_id, subject_id, teacher_id,
        topic, category, title, content_html, video_url, external_url, status, publish_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      academicYearId,
      semester,
      Number(data.class_id),
      Number(data.subject_id),
      teacherId,
      String(data.topic || 'Umum').trim() || 'Umum',
      String(data.category || 'Modul Ajar').trim() || 'Modul Ajar',
      title,
      safeHtml,
      safeVideo,
      safeExt,
      status,
      data.publish_at || null
    );

  const materialId = Number(res.lastInsertRowid);
  if (data.attachment?.base64Data && data.attachment?.filename) {
    savePrivateAttachment({
      ownerType: 'MATERIAL',
      ownerId: materialId,
      filename: data.attachment.filename,
      base64Data: data.attachment.base64Data,
      uploadedBy: session.userId
    });
  }

  logAuditEvent(session.userId, 'CREATE_LEARNING_MATERIAL', 'E-Learning', `Membuat materi "${title}" (${status})`);
  return listLearningMaterials({}).find((m) => Number(m.id) === materialId);
}

export function updateLearningMaterial(
  id: number,
  data: {
    class_id?: number;
    subject_id?: number;
    topic?: string;
    category?: string;
    title?: string;
    content_html?: string;
    video_url?: string | null;
    external_url?: string | null;
    status?: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED';
    publish_at?: string | null;
    attachment?: { filename: string; base64Data: string } | null;
  },
  session: UserSession
) {
  assertElearningAccess(session.roleName);
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM learning_materials WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Materi tidak ditemukan.');

  if (session.roleName === 'guru') {
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid || Number(existing.teacher_id) !== tid) {
      throw new Error('FORBIDDEN:Anda hanya dapat mengubah materi yang Anda buat.');
    }
  }

  const nextStatus = data.status ?? existing.status;
  const nextPublishAt = data.publish_at !== undefined ? data.publish_at : existing.publish_at;
  if (nextStatus === 'SCHEDULED' && !nextPublishAt) {
    throw new Error('Tanggal publikasi wajib diisi untuk materi berstatus Terjadwal.');
  }

  db.prepare(`
    UPDATE learning_materials
    SET class_id = ?, subject_id = ?, topic = ?, category = ?, title = ?,
        content_html = ?, video_url = ?, external_url = ?, status = ?, publish_at = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    data.class_id ?? existing.class_id,
    data.subject_id ?? existing.subject_id,
    data.topic !== undefined ? String(data.topic).trim() || 'Umum' : existing.topic,
    data.category !== undefined ? String(data.category).trim() || 'Modul Ajar' : existing.category,
    data.title !== undefined ? String(data.title).trim() : existing.title,
    data.content_html !== undefined ? sanitizeRichHtmlServer(data.content_html) : existing.content_html,
    data.video_url !== undefined ? validateSafeExternalUrl(data.video_url) : existing.video_url,
    data.external_url !== undefined ? validateSafeExternalUrl(data.external_url) : existing.external_url,
    nextStatus,
    nextPublishAt || null,
    id
  );

  if (data.attachment?.base64Data && data.attachment?.filename) {
    savePrivateAttachment({
      ownerType: 'MATERIAL',
      ownerId: id,
      filename: data.attachment.filename,
      base64Data: data.attachment.base64Data,
      uploadedBy: session.userId
    });
  }

  return listLearningMaterials({}).find((m) => Number(m.id) === id);
}

export function deleteLearningMaterial(id: number, session: UserSession) {
  assertElearningAccess(session.roleName);
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM learning_materials WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Materi tidak ditemukan.');
  if (session.roleName === 'guru') {
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid || Number(existing.teacher_id) !== tid) {
      throw new Error('FORBIDDEN:Anda tidak berwenang menghapus materi milik guru lain.');
    }
  }
  db.prepare('DELETE FROM learning_materials WHERE id = ?').run(id);
  return { success: true };
}

export function markMaterialReadByStudent(materialId: number, session: UserSession) {
  assertElearningAccess(session.roleName);
  const student = resolveStudentForUser(session.userId);
  if (!student) throw new Error('Profil siswa tidak ditemukan.');
  const db = getDatabase();
  const mat = db.prepare('SELECT id, class_id, status FROM learning_materials WHERE id = ?').get(materialId) as any;
  if (!mat || Number(mat.class_id) !== student.class_id) {
    throw new Error('FORBIDDEN:Materi tidak tersedia untuk kelas Anda.');
  }
  db.prepare(`
    INSERT INTO learning_material_reads (material_id, student_id, is_completed, read_at)
    VALUES (?, ?, 1, CURRENT_TIMESTAMP)
    ON CONFLICT(material_id, student_id) DO UPDATE SET is_completed = 1, read_at = CURRENT_TIMESTAMP
  `).run(materialId, student.id);
  return { success: true, materialId, studentId: student.id };
}

// ============================================================================
// 6. TUGAS (ASSIGNMENTS) & PENGUMPULAN (SUBMISSIONS)
// ============================================================================

export function listLearningAssignments(
  filters: { classId?: number; subjectId?: number; teacherId?: number; status?: string },
  viewer?: { studentId?: number; publishedOnly?: boolean }
) {
  const db = getDatabase();
  const conds: string[] = ['1=1'];
  const params: any[] = [];

  if (filters.classId) { conds.push('a.class_id = ?'); params.push(filters.classId); }
  if (filters.subjectId) { conds.push('a.subject_id = ?'); params.push(filters.subjectId); }
  if (filters.teacherId) { conds.push('a.teacher_id = ?'); params.push(filters.teacherId); }
  if (filters.status && filters.status !== 'ALL') { conds.push('a.status = ?'); params.push(filters.status); }
  if (viewer?.publishedOnly) {
    conds.push("(a.status = 'PUBLISHED' OR (a.status = 'SCHEDULED' AND (a.start_at IS NULL OR datetime(a.start_at) <= datetime('now','+7 hours'))))");
  }

  const rows = db
    .prepare(`
      SELECT a.*,
             c.name as class_name, c.code as class_code,
             s.name as subject_name, s.code as subject_code,
             t.full_name as teacher_name,
             (SELECT COUNT(*) FROM students st WHERE st.class_id = a.class_id AND st.is_active = 1) as total_students,
             (SELECT COUNT(*) FROM assignment_submissions sub WHERE sub.assignment_id = a.id) as submitted_count,
             (SELECT COUNT(*) FROM assignment_submissions sub WHERE sub.assignment_id = a.id AND sub.status = 'GRADED') as graded_count
      FROM learning_assignments a
      JOIN classes c ON c.id = a.class_id
      JOIN subjects s ON s.id = a.subject_id
      JOIN teachers t ON t.id = a.teacher_id
      WHERE ${conds.join(' AND ')}
      ORDER BY a.due_at DESC, a.id DESC
    `)
    .all(...params) as any[];

  const attMap = getAttachmentsForOwners('ASSIGNMENT', rows.map((r) => Number(r.id)));
  const subMap = new Map<number, any>();
  if (viewer?.studentId && rows.length > 0) {
    const subs = db
      .prepare('SELECT * FROM assignment_submissions WHERE student_id = ?')
      .all(viewer.studentId) as any[];
    const subAttMap = getAttachmentsForOwners('SUBMISSION', subs.map((s) => Number(s.id)));
    for (const s of subs) {
      subMap.set(Number(s.assignment_id), { ...s, attachments: subAttMap.get(Number(s.id)) || [] });
    }
  }

  return rows.map((r) => {
    const rawSub = viewer?.studentId ? subMap.get(Number(r.id)) || null : undefined;
    // Respect show_grade_to_student flag for student viewers
    const mySubmission = rawSub
      ? {
          ...rawSub,
          score: Number(r.show_grade_to_student) === 1 ? rawSub.score : null,
          feedback: Number(r.show_grade_to_student) === 1 ? rawSub.feedback : null,
          grade_hidden: Number(r.show_grade_to_student) !== 1 && rawSub.status === 'GRADED'
        }
      : rawSub;
    return {
      ...r,
      attachments: attMap.get(Number(r.id)) || [],
      my_submission: mySubmission
    };
  });
}

export function createLearningAssignment(
  data: {
    class_id: number;
    subject_id: number;
    teacher_id?: number;
    title: string;
    description?: string;
    instructions_html?: string;
    assignment_type?: string;
    answer_format?: 'TEXT' | 'FILE' | 'LINK' | 'MIXED';
    start_at?: string | null;
    due_at: string;
    weight?: number;
    max_score?: number;
    allow_resubmit?: boolean;
    allow_late?: boolean;
    show_grade_to_student?: boolean;
    status?: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED';
    attachment?: { filename: string; base64Data: string } | null;
  },
  session: UserSession
) {
  const settings = assertElearningAccess(session.roleName);
  const title = String(data.title || '').trim();
  if (title.length < 3 || title.length > 200) throw new Error('Judul tugas wajib diisi (3–200 karakter).');
  if (!data.due_at || Number.isNaN(new Date(data.due_at).getTime())) {
    throw new Error('Batas waktu pengumpulan (deadline) wajib berupa tanggal/waktu valid.');
  }
  if (data.start_at && new Date(data.start_at).getTime() > new Date(data.due_at).getTime()) {
    throw new Error('Waktu mulai tugas tidak boleh melebihi batas waktu pengumpulan.');
  }

  const db = getDatabase();
  const { academicYearId, semester } = getActiveAcademicYearAndSemester();
  let teacherId = session.roleName === 'guru' ? resolveTeacherIdForUser(session.userId) : Number(data.teacher_id || 0);
  if (!teacherId) {
    const firstTeacher = db.prepare('SELECT id FROM teachers ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    if (!firstTeacher) throw new Error('Data guru belum tersedia.');
    teacherId = Number(firstTeacher.id);
  }

  const res = db
    .prepare(`
      INSERT INTO learning_assignments (
        academic_year_id, semester, class_id, subject_id, teacher_id,
        title, description, instructions_html, assignment_type, answer_format,
        start_at, due_at, weight, max_score, allow_resubmit, allow_late, show_grade_to_student, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      academicYearId,
      semester,
      Number(data.class_id),
      Number(data.subject_id),
      teacherId,
      title,
      data.description?.trim() || null,
      data.instructions_html ? sanitizeRichHtmlServer(data.instructions_html) : '',
      data.assignment_type?.trim() || 'Tugas Harian',
      data.answer_format || 'MIXED',
      data.start_at || null,
      data.due_at,
      Math.max(0.1, Number(data.weight ?? 1)),
      Math.max(10, Math.min(1000, Number(data.max_score ?? settings.grading_policy.defaultMaxScore))),
      (data.allow_resubmit ?? settings.grading_policy.allowResubmitDefault) ? 1 : 0,
      (data.allow_late ?? settings.default_allow_late_submission) ? 1 : 0,
      (data.show_grade_to_student ?? settings.grading_policy.showGradesImmediately) ? 1 : 0,
      data.status || 'PUBLISHED'
    );

  const assignmentId = Number(res.lastInsertRowid);
  if (data.attachment?.base64Data && data.attachment?.filename) {
    savePrivateAttachment({
      ownerType: 'ASSIGNMENT',
      ownerId: assignmentId,
      filename: data.attachment.filename,
      base64Data: data.attachment.base64Data,
      uploadedBy: session.userId
    });
  }

  logAuditEvent(session.userId, 'CREATE_LEARNING_ASSIGNMENT', 'E-Learning', `Membuat tugas "${title}" (deadline ${data.due_at})`);
  return listLearningAssignments({}).find((a) => Number(a.id) === assignmentId);
}

export function updateLearningAssignment(
  id: number,
  data: Partial<{
    class_id: number;
    subject_id: number;
    title: string;
    description: string;
    instructions_html: string;
    assignment_type: string;
    answer_format: 'TEXT' | 'FILE' | 'LINK' | 'MIXED';
    start_at: string | null;
    due_at: string;
    weight: number;
    max_score: number;
    allow_resubmit: boolean;
    allow_late: boolean;
    show_grade_to_student: boolean;
    status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED';
  }>,
  session: UserSession
) {
  assertElearningAccess(session.roleName);
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM learning_assignments WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Tugas tidak ditemukan.');
  if (session.roleName === 'guru') {
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid || Number(existing.teacher_id) !== tid) {
      throw new Error('FORBIDDEN:Anda hanya dapat mengubah tugas milik Anda sendiri.');
    }
  }

  const nextStart = data.start_at !== undefined ? data.start_at : existing.start_at;
  const nextDue = data.due_at ?? existing.due_at;
  if (nextStart && nextDue && new Date(nextStart).getTime() > new Date(nextDue).getTime()) {
    throw new Error('Waktu mulai tidak boleh melebihi batas waktu pengumpulan.');
  }

  db.prepare(`
    UPDATE learning_assignments
    SET class_id = ?, subject_id = ?, title = ?, description = ?, instructions_html = ?,
        assignment_type = ?, answer_format = ?, start_at = ?, due_at = ?,
        weight = ?, max_score = ?, allow_resubmit = ?, allow_late = ?,
        show_grade_to_student = ?, status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    data.class_id ?? existing.class_id,
    data.subject_id ?? existing.subject_id,
    data.title !== undefined ? String(data.title).trim() : existing.title,
    data.description !== undefined ? String(data.description).trim() || null : existing.description,
    data.instructions_html !== undefined ? sanitizeRichHtmlServer(data.instructions_html) : existing.instructions_html,
    data.assignment_type ?? existing.assignment_type,
    data.answer_format ?? existing.answer_format,
    nextStart || null,
    nextDue,
    data.weight ?? existing.weight,
    data.max_score ?? existing.max_score,
    data.allow_resubmit !== undefined ? (data.allow_resubmit ? 1 : 0) : existing.allow_resubmit,
    data.allow_late !== undefined ? (data.allow_late ? 1 : 0) : existing.allow_late,
    data.show_grade_to_student !== undefined ? (data.show_grade_to_student ? 1 : 0) : existing.show_grade_to_student,
    data.status ?? existing.status,
    id
  );
  return listLearningAssignments({}).find((a) => Number(a.id) === id);
}

export function deleteLearningAssignment(id: number, session: UserSession) {
  assertElearningAccess(session.roleName);
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM learning_assignments WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Tugas tidak ditemukan.');
  if (session.roleName === 'guru') {
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid || Number(existing.teacher_id) !== tid) {
      throw new Error('FORBIDDEN:Anda hanya dapat menghapus tugas milik Anda sendiri.');
    }
  }
  db.prepare('DELETE FROM learning_assignments WHERE id = ?').run(id);
  return { success: true };
}

export function listAssignmentSubmissions(assignmentId: number, session: UserSession) {
  assertElearningAccess(session.roleName);
  const db = getDatabase();
  const asg = db.prepare('SELECT * FROM learning_assignments WHERE id = ?').get(assignmentId) as any;
  if (!asg) throw new Error('Tugas tidak ditemukan.');

  if (session.roleName === 'guru') {
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid || Number(asg.teacher_id) !== tid) {
      throw new Error('FORBIDDEN:Anda tidak berwenang melihat pengumpulan tugas guru lain.');
    }
  }

  const students = db
    .prepare(`
      SELECT st.id as student_id, st.nis, st.full_name, c.name as class_name,
             sub.id as submission_id, sub.answer_text, sub.submission_url,
             sub.submitted_at, sub.is_late, sub.attempt_number,
             sub.status as submission_status, sub.score, sub.feedback, sub.graded_at
      FROM students st
      JOIN classes c ON c.id = st.class_id
      LEFT JOIN assignment_submissions sub
        ON sub.student_id = st.id AND sub.assignment_id = ?
      WHERE st.class_id = ? AND st.is_active = 1
      ORDER BY st.full_name ASC
    `)
    .all(assignmentId, asg.class_id) as any[];

  const subIds = students.filter((s) => s.submission_id).map((s) => Number(s.submission_id));
  const attMap = getAttachmentsForOwners('SUBMISSION', subIds);

  return {
    assignment: asg,
    rows: students.map((row) => ({
      ...row,
      attachments: row.submission_id ? attMap.get(Number(row.submission_id)) || [] : []
    }))
  };
}

export function submitAssignmentByStudent(
  assignmentId: number,
  data: {
    answer_text?: string;
    submission_url?: string;
    attachment?: { filename: string; base64Data: string } | null;
  },
  session: UserSession
) {
  assertElearningAccess(session.roleName);
  const student = resolveStudentForUser(session.userId);
  if (!student) throw new Error('Profil siswa tidak ditemukan.');

  const db = getDatabase();
  const asg = db.prepare('SELECT * FROM learning_assignments WHERE id = ?').get(assignmentId) as any;
  if (!asg) throw new Error('Tugas tidak ditemukan.');
  if (Number(asg.class_id) !== student.class_id) {
    throw new Error('FORBIDDEN:Tugas ini tidak ditujukan untuk kelas Anda.');
  }
  const nowMs = Date.now();
  const isAvailable =
    asg.status === 'PUBLISHED' ||
    (asg.status === 'SCHEDULED' && (!asg.start_at || new Date(asg.start_at).getTime() <= nowMs));
  if (!isAvailable) {
    throw new Error('Tugas ini belum dibuka atau telah diarsipkan.');
  }

  const dueMs = new Date(asg.due_at).getTime();
  const isLate = !Number.isNaN(dueMs) && nowMs > dueMs;
  if (isLate && Number(asg.allow_late) !== 1) {
    throw new Error('Batas waktu pengumpulan tugas telah berakhir dan pengumpulan terlambat tidak diizinkan.');
  }

  const safeText = data.answer_text ? String(data.answer_text).trim().slice(0, 15000) : null;
  const safeUrl = validateSafeExternalUrl(data.submission_url);
  if (!safeText && !safeUrl && !data.attachment?.base64Data) {
    throw new Error('Harap isi jawaban teks, tautan, atau unggah berkas lampiran sebelum mengirim.');
  }

  const existing = db
    .prepare('SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?')
    .get(assignmentId, student.id) as any;

  if (existing && Number(asg.allow_resubmit) !== 1 && existing.status !== 'REVISION_REQUESTED') {
    throw new Error('Tugas ini sudah Anda kumpulkan dan tidak mengizinkan pengiriman ulang.');
  }

  let submissionId: number;
  if (existing) {
    db.prepare(`
      UPDATE assignment_submissions
      SET answer_text = ?, submission_url = ?, submitted_at = CURRENT_TIMESTAMP,
          is_late = ?, attempt_number = attempt_number + 1, status = 'SUBMITTED', updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(safeText, safeUrl, isLate ? 1 : 0, existing.id);
    submissionId = Number(existing.id);
  } else {
    const res = db
      .prepare(`
        INSERT INTO assignment_submissions (assignment_id, student_id, answer_text, submission_url, is_late, attempt_number, status)
        VALUES (?, ?, ?, ?, ?, 1, 'SUBMITTED')
      `)
      .run(assignmentId, student.id, safeText, safeUrl, isLate ? 1 : 0);
    submissionId = Number(res.lastInsertRowid);
  }

  if (data.attachment?.base64Data && data.attachment?.filename) {
    savePrivateAttachment({
      ownerType: 'SUBMISSION',
      ownerId: submissionId,
      filename: data.attachment.filename,
      base64Data: data.attachment.base64Data,
      uploadedBy: session.userId
    });
  }

  logAuditEvent(
    session.userId,
    'SUBMIT_ASSIGNMENT',
    'E-Learning',
    `Siswa ${student.full_name} mengumpulkan tugas #${assignmentId} (${isLate ? 'Terlambat' : 'Tepat waktu'})`
  );

  const saved = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(submissionId) as any;
  const atts = getAttachmentsForOwners('SUBMISSION', [submissionId]).get(submissionId) || [];
  return { ...saved, attachments: atts };
}

export function gradeAssignmentSubmission(
  submissionId: number,
  data: { score: number; feedback?: string; status?: 'GRADED' | 'REVISION_REQUESTED' },
  session: UserSession
) {
  assertElearningAccess(session.roleName);
  const db = getDatabase();
  const sub = db
    .prepare(`
      SELECT sub.*, a.teacher_id, a.max_score, a.title as assignment_title
      FROM assignment_submissions sub
      JOIN learning_assignments a ON a.id = sub.assignment_id
      WHERE sub.id = ?
    `)
    .get(submissionId) as any;
  if (!sub) throw new Error('Data pengumpulan tugas tidak ditemukan.');

  if (session.roleName === 'guru') {
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid || Number(sub.teacher_id) !== tid) {
      throw new Error('FORBIDDEN:Anda tidak berwenang menilai tugas milik guru lain.');
    }
  }

  const score = Number(data.score);
  const maxScore = Number(sub.max_score || 100);
  if (!Number.isFinite(score) || score < 0 || score > maxScore) {
    throw new Error(`Nilai harus berada pada rentang 0 sampai ${maxScore}.`);
  }

  const nextStatus = data.status === 'REVISION_REQUESTED' ? 'REVISION_REQUESTED' : 'GRADED';
  db.prepare(`
    UPDATE assignment_submissions
    SET score = ?, feedback = ?, status = ?, graded_by = ?, graded_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(score, data.feedback?.trim() || null, nextStatus, session.userId, submissionId);

  logAuditEvent(
    session.userId,
    'GRADE_ASSIGNMENT',
    'E-Learning',
    `Menilai pengumpulan #${submissionId} ("${sub.assignment_title}"): nilai ${score}`
  );

  return db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(submissionId);
}

// ============================================================================
// 7. JADWAL MATERI & TUGAS (CALENDAR / TIMELINE)
// ============================================================================

export function getLearningCalendar(filters: { classId?: number; subjectId?: number; teacherId?: number }, studentMode = false) {
  const materials = listLearningMaterials(
    { classId: filters.classId, subjectId: filters.subjectId, teacherId: filters.teacherId },
    studentMode ? { publishedOnly: true } : undefined
  );
  const assignments = listLearningAssignments(
    { classId: filters.classId, subjectId: filters.subjectId, teacherId: filters.teacherId },
    studentMode ? { publishedOnly: true } : undefined
  );

  const events = [
    ...materials.map((m: any) => ({
      id: `mat-${m.id}`,
      entity_id: m.id,
      type: 'MATERIAL' as const,
      title: m.title,
      class_id: m.class_id,
      class_name: m.class_name,
      subject_id: m.subject_id,
      subject_name: m.subject_name,
      teacher_name: m.teacher_name,
      status: m.status,
      scheduled_at: m.publish_at || m.created_at,
      due_at: null
    })),
    ...assignments.map((a: any) => ({
      id: `asg-${a.id}`,
      entity_id: a.id,
      type: 'ASSIGNMENT' as const,
      title: a.title,
      class_id: a.class_id,
      class_name: a.class_name,
      subject_id: a.subject_id,
      subject_name: a.subject_name,
      teacher_name: a.teacher_name,
      status: a.status,
      scheduled_at: a.start_at || a.created_at,
      due_at: a.due_at
    }))
  ].sort((a, b) => new Date(b.due_at || b.scheduled_at).getTime() - new Date(a.due_at || a.scheduled_at).getTime());

  return { events };
}

// ============================================================================
// 8. KEHADIRAN HARIAN & BULANAN (ATTENDANCE) + EXCEL EXPORT
// ============================================================================

const VALID_ATTENDANCE_STATUSES = new Set(['HADIR', 'IZIN', 'SAKIT', 'ALPA', 'TERLAMBAT']);

export function getDailyAttendance(params: { classId: number; date: string; subjectId?: number | null }) {
  const db = getDatabase();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    throw new Error('Format tanggal kehadiran harus YYYY-MM-DD.');
  }

  const subjectFilter = params.subjectId ? Number(params.subjectId) : 0;
  const rows = db
    .prepare(`
      SELECT st.id as student_id, st.nis, st.full_name, c.name as class_name,
             att.id as attendance_id, att.status, att.notes, att.updated_at
      FROM students st
      JOIN classes c ON c.id = st.class_id
      LEFT JOIN student_attendance att
        ON att.student_id = st.id
        AND att.class_id = st.class_id
        AND att.attendance_date = ?
        AND COALESCE(att.subject_id, 0) = ?
      WHERE st.class_id = ? AND st.is_active = 1
      ORDER BY st.full_name ASC
    `)
    .all(params.date, subjectFilter, params.classId) as any[];

  const summary = { HADIR: 0, IZIN: 0, SAKIT: 0, ALPA: 0, TERLAMBAT: 0, UNMARKED: 0 };
  for (const r of rows) {
    if (r.status && summary[r.status as keyof typeof summary] !== undefined) {
      summary[r.status as keyof typeof summary]++;
    } else {
      summary.UNMARKED++;
    }
  }

  return { classId: params.classId, date: params.date, subjectId: params.subjectId || null, summary, rows };
}

export function saveDailyAttendanceBatch(
  payload: {
    class_id: number;
    attendance_date: string;
    subject_id?: number | null;
    entries: Array<{ student_id: number; status: string; notes?: string }>;
  },
  session: UserSession
) {
  assertElearningAccess(session.roleName);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.attendance_date)) {
    throw new Error('Format tanggal kehadiran harus YYYY-MM-DD.');
  }
  if (!Array.isArray(payload.entries) || payload.entries.length === 0) {
    throw new Error('Daftar kehadiran siswa tidak boleh kosong.');
  }

  const db = getDatabase();
  const { academicYearId, semester } = getActiveAcademicYearAndSemester();
  const teacherId = session.roleName === 'guru' ? resolveTeacherIdForUser(session.userId) : null;
  const subjectVal = payload.subject_id ? Number(payload.subject_id) : null;
  const subjectCoalesce = subjectVal ?? 0;

  let inserted = 0;
  let updated = 0;

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const entry of payload.entries) {
      const status = String(entry.status || '').toUpperCase();
      if (!VALID_ATTENDANCE_STATUSES.has(status)) {
        throw new Error(`Status kehadiran "${entry.status}" tidak valid.`);
      }
      const studentCheck = db
        .prepare('SELECT id FROM students WHERE id = ? AND class_id = ?')
        .get(Number(entry.student_id), Number(payload.class_id));
      if (!studentCheck) {
        throw new Error(`Siswa ID #${entry.student_id} bukan anggota kelas yang dipilih.`);
      }

      const existing = db
        .prepare(`
          SELECT id, status FROM student_attendance
          WHERE class_id = ? AND student_id = ? AND attendance_date = ? AND COALESCE(subject_id, 0) = ?
        `)
        .get(Number(payload.class_id), Number(entry.student_id), payload.attendance_date, subjectCoalesce) as
        | { id: number; status: string }
        | undefined;

      if (existing) {
        db.prepare(`
          UPDATE student_attendance
          SET status = ?, notes = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(status, entry.notes?.trim() || null, session.userId, existing.id);
        updated++;
      } else {
        db.prepare(`
          INSERT INTO student_attendance (
            academic_year_id, semester, class_id, subject_id, teacher_id,
            student_id, attendance_date, status, notes, recorded_by, updated_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          academicYearId,
          semester,
          Number(payload.class_id),
          subjectVal,
          teacherId,
          Number(entry.student_id),
          payload.attendance_date,
          status,
          entry.notes?.trim() || null,
          session.userId,
          session.userId
        );
        inserted++;
      }
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAuditEvent(
    session.userId,
    'SAVE_DAILY_ATTENDANCE',
    'E-Learning',
    `Menyimpan kehadiran kelas #${payload.class_id} tgl ${payload.attendance_date} (baru=${inserted}, koreksi=${updated})`
  );

  return getDailyAttendance({
    classId: Number(payload.class_id),
    date: payload.attendance_date,
    subjectId: subjectVal
  });
}

export function getMonthlyAttendanceRecap(params: {
  classId?: number;
  year: number;
  month: number; // 1..12
  subjectId?: number | null;
  studentId?: number;
}) {
  const db = getDatabase();
  const ym = `${params.year}-${String(params.month).padStart(2, '0')}`;
  const studentConds = ['st.is_active = 1'];
  const studentParams: any[] = [];
  if (params.classId) { studentConds.push('st.class_id = ?'); studentParams.push(params.classId); }
  if (params.studentId) { studentConds.push('st.id = ?'); studentParams.push(params.studentId); }

  const students = db
    .prepare(`
      SELECT st.id as student_id, st.nis, st.full_name, st.class_id, c.name as class_name
      FROM students st
      JOIN classes c ON c.id = st.class_id
      WHERE ${studentConds.join(' AND ')}
      ORDER BY c.name ASC, st.full_name ASC
    `)
    .all(...studentParams) as any[];

  const attConds = ["substr(attendance_date, 1, 7) = ?"];
  const attParams: any[] = [ym];
  if (params.classId) { attConds.push('class_id = ?'); attParams.push(params.classId); }
  if (params.studentId) { attConds.push('student_id = ?'); attParams.push(params.studentId); }
  if (params.subjectId) { attConds.push('subject_id = ?'); attParams.push(params.subjectId); }

  const records = db
    .prepare(`
      SELECT student_id, attendance_date, status, notes
      FROM student_attendance
      WHERE ${attConds.join(' AND ')}
      ORDER BY attendance_date ASC
    `)
    .all(...attParams) as Array<{ student_id: number; attendance_date: string; status: string; notes: string | null }>;

  const byStudent = new Map<number, typeof records>();
  for (const r of records) {
    const sid = Number(r.student_id);
    if (!byStudent.has(sid)) byStudent.set(sid, []);
    byStudent.get(sid)!.push(r);
  }

  const rows = students.map((st) => {
    const list = byStudent.get(Number(st.student_id)) || [];
    const counts = { HADIR: 0, IZIN: 0, SAKIT: 0, ALPA: 0, TERLAMBAT: 0 };
    for (const item of list) {
      if (counts[item.status as keyof typeof counts] !== undefined) {
        counts[item.status as keyof typeof counts]++;
      }
    }
    const totalDays = list.length;
    const presentEquivalent = counts.HADIR + counts.TERLAMBAT;
    const attendancePercent = totalDays > 0 ? Math.round((presentEquivalent / totalDays) * 1000) / 10 : 0;
    return {
      ...st,
      ...counts,
      total_records: totalDays,
      attendance_percent: attendancePercent,
      details: params.studentId ? list : undefined
    };
  });

  return { year: params.year, month: params.month, ym, rows };
}

export function exportMonthlyAttendanceExcel(params: { classId?: number; year: number; month: number; subjectId?: number | null }): Buffer {
  const recap = getMonthlyAttendanceRecap(params);
  const sheetRows = recap.rows.map((r, idx) =>
    sanitizeSpreadsheetRow({
      No: idx + 1,
      NIS: r.nis,
      'Nama Siswa': r.full_name,
      Kelas: r.class_name,
      Hadir: r.HADIR,
      Terlambat: r.TERLAMBAT,
      Izin: r.IZIN,
      Sakit: r.SAKIT,
      Alpa: r.ALPA,
      'Total Catatan': r.total_records,
      'Persentase Kehadiran (%)': r.attendance_percent
    })
  );
  return writeWorkbookToXlsxBuffer([
    {
      name: `Kehadiran_${recap.ym}`,
      rows: sheetRows.length ? sheetRows : [{ Info: 'Belum ada data kehadiran pada periode ini' }]
    }
  ]);
}

// ============================================================================
// 9. REKAP NILAI TUGAS (ASSIGNMENT RECAP) + EXCEL EXPORT
// ============================================================================

export function getAssignmentGradeRecap(params: { classId?: number; subjectId?: number; teacherId?: number }) {
  const db = getDatabase();
  const asgConds = ["a.status != 'ARCHIVED'"];
  const asgParams: any[] = [];
  if (params.classId) { asgConds.push('a.class_id = ?'); asgParams.push(params.classId); }
  if (params.subjectId) { asgConds.push('a.subject_id = ?'); asgParams.push(params.subjectId); }
  if (params.teacherId) { asgConds.push('a.teacher_id = ?'); asgParams.push(params.teacherId); }

  const assignments = db
    .prepare(`
      SELECT a.id, a.title, a.class_id, a.subject_id, a.due_at, a.max_score, a.weight,
             c.name as class_name, s.name as subject_name
      FROM learning_assignments a
      JOIN classes c ON c.id = a.class_id
      JOIN subjects s ON s.id = a.subject_id
      WHERE ${asgConds.join(' AND ')}
      ORDER BY a.due_at ASC, a.id ASC
    `)
    .all(...asgParams) as any[];

  const stConds = ['st.is_active = 1'];
  const stParams: any[] = [];
  if (params.classId) {
    stConds.push('st.class_id = ?');
    stParams.push(params.classId);
  } else if (assignments.length > 0) {
    const classIds = Array.from(new Set(assignments.map((a) => Number(a.class_id))));
    stConds.push(`st.class_id IN (${classIds.map(() => '?').join(',')})`);
    stParams.push(...classIds);
  }

  const students = db
    .prepare(`
      SELECT st.id as student_id, st.nis, st.full_name, st.class_id, c.name as class_name
      FROM students st
      JOIN classes c ON c.id = st.class_id
      WHERE ${stConds.join(' AND ')}
      ORDER BY c.name ASC, st.full_name ASC
    `)
    .all(...stParams) as any[];

  const subMap = new Map<string, any>();
  if (assignments.length > 0) {
    const aIds = assignments.map((a) => Number(a.id));
    const subs = db
      .prepare(`SELECT * FROM assignment_submissions WHERE assignment_id IN (${aIds.map(() => '?').join(',')})`)
      .all(...aIds) as any[];
    for (const s of subs) {
      subMap.set(`${s.student_id}_${s.assignment_id}`, s);
    }
  }

  const rows = students.map((st) => {
    const applicable = assignments.filter((a) => Number(a.class_id) === Number(st.class_id));
    const cellScores: Record<number, { status: string; score: number | null; is_late: boolean; feedback: string | null }> = {};
    let gradedSum = 0;
    let gradedCount = 0;
    let submittedCount = 0;

    for (const a of applicable) {
      const sub = subMap.get(`${st.student_id}_${a.id}`);
      if (!sub) {
        cellScores[a.id] = { status: 'BELUM_KUMPUL', score: null, is_late: false, feedback: null };
      } else {
        submittedCount++;
        const normScore = sub.score !== null && sub.score !== undefined ? Number(sub.score) : null;
        if (normScore !== null) {
          gradedSum += normScore;
          gradedCount++;
        }
        cellScores[a.id] = {
          status: sub.status,
          score: normScore,
          is_late: Number(sub.is_late) === 1,
          feedback: sub.feedback || null
        };
      }
    }

    return {
      ...st,
      total_assignments: applicable.length,
      submitted_count: submittedCount,
      graded_count: gradedCount,
      average_score: gradedCount > 0 ? Math.round((gradedSum / gradedCount) * 100) / 100 : null,
      cells: cellScores
    };
  });

  return { assignments, rows };
}

export function exportAssignmentRecapExcel(params: { classId?: number; subjectId?: number; teacherId?: number }): Buffer {
  const recap = getAssignmentGradeRecap(params);
  const sheetRows = recap.rows.map((r, idx) => {
    const obj: Record<string, unknown> = {
      No: idx + 1,
      NIS: r.nis,
      'Nama Siswa': r.full_name,
      Kelas: r.class_name
    };
    for (const a of recap.assignments) {
      const cell = r.cells[a.id];
      const colName = sanitizeSpreadsheetCell(`${a.title} (${a.subject_name})`);
      obj[colName] = cell
        ? cell.score !== null
          ? cell.score
          : cell.status === 'BELUM_KUMPUL'
            ? 'Belum Kumpul'
            : cell.is_late
              ? 'Terlambat (Menunggu Nilai)'
              : 'Menunggu Nilai'
        : '-';
    }
    obj['Rata-rata Tugas'] = r.average_score ?? '-';
    return sanitizeSpreadsheetRow(obj);
  });

  return writeWorkbookToXlsxBuffer([
    {
      name: 'Rekap_Nilai_Tugas',
      rows: sheetRows.length ? sheetRows : [{ Info: 'Belum ada data rekap tugas' }]
    }
  ]);
}

// ============================================================================
// 10. CATATAN GURU (TEACHER NOTES) — STRICT PRIVACY ENFORCEMENT
// ============================================================================

export function listTeacherNotes(
  filters: { classId?: number; studentId?: number; teacherId?: number; category?: string },
  studentOnlyVisible = false
) {
  const db = getDatabase();
  const conds = ['1=1'];
  const params: any[] = [];
  if (filters.classId) { conds.push('n.class_id = ?'); params.push(filters.classId); }
  if (filters.studentId) { conds.push('n.student_id = ?'); params.push(filters.studentId); }
  if (filters.teacherId) { conds.push('n.teacher_id = ?'); params.push(filters.teacherId); }
  if (filters.category && filters.category !== 'ALL') { conds.push('n.category = ?'); params.push(filters.category); }
  if (studentOnlyVisible) {
    conds.push("n.visibility = 'STUDENT_VISIBLE'");
  }

  return db
    .prepare(`
      SELECT n.*,
             st.full_name as student_name, st.nis as student_nis,
             c.name as class_name,
             s.name as subject_name,
             t.full_name as teacher_name
      FROM teacher_notes n
      JOIN students st ON st.id = n.student_id
      JOIN classes c ON c.id = n.class_id
      LEFT JOIN subjects s ON s.id = n.subject_id
      JOIN teachers t ON t.id = n.teacher_id
      WHERE ${conds.join(' AND ')}
      ORDER BY n.note_date DESC, n.id DESC
    `)
    .all(...params);
}

export function createTeacherNote(
  data: {
    student_id: number;
    subject_id?: number | null;
    category?: 'PERKEMBANGAN' | 'PERILAKU' | 'AKADEMIK' | 'TINDAK_LANJUT';
    title: string;
    content: string;
    visibility?: 'INTERNAL' | 'STUDENT_VISIBLE';
    note_date?: string;
    teacher_id?: number;
  },
  session: UserSession
) {
  assertElearningAccess(session.roleName);
  const title = String(data.title || '').trim();
  const content = String(data.content || '').trim();
  if (title.length < 3 || content.length < 3) {
    throw new Error('Judul dan isi catatan guru wajib diisi minimal 3 karakter.');
  }

  const db = getDatabase();
  const student = db.prepare('SELECT id, class_id FROM students WHERE id = ?').get(Number(data.student_id)) as
    | { id: number; class_id: number }
    | undefined;
  if (!student) throw new Error('Siswa tidak ditemukan.');

  const { academicYearId, semester } = getActiveAcademicYearAndSemester();
  let teacherId = session.roleName === 'guru' ? resolveTeacherIdForUser(session.userId) : Number(data.teacher_id || 0);
  if (!teacherId) {
    const firstTeacher = db.prepare('SELECT id FROM teachers ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    if (!firstTeacher) throw new Error('Data guru belum tersedia.');
    teacherId = Number(firstTeacher.id);
  }

  const visibility = data.visibility === 'STUDENT_VISIBLE' ? 'STUDENT_VISIBLE' : 'INTERNAL';
  const noteDate = data.note_date && /^\d{4}-\d{2}-\d{2}$/.test(data.note_date)
    ? data.note_date
    : new Date().toISOString().slice(0, 10);

  const res = db
    .prepare(`
      INSERT INTO teacher_notes (
        academic_year_id, semester, class_id, subject_id, teacher_id, student_id,
        category, title, content, visibility, note_date
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      academicYearId,
      semester,
      student.class_id,
      data.subject_id ? Number(data.subject_id) : null,
      teacherId,
      student.id,
      data.category || 'PERKEMBANGAN',
      title,
      content,
      visibility,
      noteDate
    );

  logAuditEvent(session.userId, 'CREATE_TEACHER_NOTE', 'E-Learning', `Menambahkan catatan guru (${visibility}) untuk siswa #${student.id}`);
  return listTeacherNotes({}).find((n: any) => Number(n.id) === Number(res.lastInsertRowid));
}

export function deleteTeacherNote(id: number, session: UserSession) {
  assertElearningAccess(session.roleName);
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM teacher_notes WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Catatan guru tidak ditemukan.');
  if (session.roleName === 'guru') {
    const tid = resolveTeacherIdForUser(session.userId);
    if (!tid || Number(existing.teacher_id) !== tid) {
      throw new Error('FORBIDDEN:Anda hanya dapat menghapus catatan milik Anda sendiri.');
    }
  }
  db.prepare('DELETE FROM teacher_notes WHERE id = ?').run(id);
  return { success: true };
}

// ============================================================================
// 11. STUDENT LEARNING DASHBOARD (PORTAL E-LEARNING SISWA)
// ============================================================================

export function getStudentLearningDashboard(session: UserSession) {
  const settings = assertElearningAccess(session.roleName);
  const student = resolveStudentForUser(session.userId);
  if (!student) throw new Error('Profil siswa tidak ditemukan.');

  const db = getDatabase();
  // Day of week: 1=Senin .. 7=Minggu (WIB)
  const wibDate = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const jsDay = wibDate.getUTCDay(); // 0=Sun..6=Sat
  const todayDow = jsDay === 0 ? 7 : jsDay;
  const currentYear = wibDate.getUTCFullYear();
  const currentMonth = wibDate.getUTCMonth() + 1;

  const todaySchedules = listLearningSchedules({ classId: student.class_id, dayOfWeek: todayDow });
  const materials = listLearningMaterials({ classId: student.class_id }, { studentId: student.id, publishedOnly: true });
  const assignments = listLearningAssignments({ classId: student.class_id }, { studentId: student.id, publishedOnly: true });

  const unsubmitted = assignments.filter((a: any) => !a.my_submission);
  const submittedPending = assignments.filter((a: any) => a.my_submission && a.my_submission.status !== 'GRADED');
  const graded = assignments.filter((a: any) => a.my_submission && a.my_submission.status === 'GRADED');

  const upcomingDeadlines = [...unsubmitted]
    .sort((a: any, b: any) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
    .slice(0, 5);

  const attendanceMonth = getMonthlyAttendanceRecap({
    studentId: student.id,
    year: currentYear,
    month: currentMonth
  });
  const attendanceSummary = attendanceMonth.rows[0] || {
    HADIR: 0,
    TERLAMBAT: 0,
    IZIN: 0,
    SAKIT: 0,
    ALPA: 0,
    total_records: 0,
    attendance_percent: 0
  };

  const announcements = db
    .prepare(`
      SELECT id, title, content, priority, published_at
      FROM exam_announcements
      WHERE is_active = 1 AND target_role IN ('ALL', 'peserta')
      ORDER BY published_at DESC LIMIT 5
    `)
    .all();

  const releasedGradesCount = Number(
    (
      db
        .prepare('SELECT COUNT(*) as c FROM grade_entries WHERE student_id = ? AND is_released = 1')
        .get(student.id) as any
    )?.c ?? 0
  );

  const visibleNotesCount = Number(
    (
      db
        .prepare("SELECT COUNT(*) as c FROM teacher_notes WHERE student_id = ? AND visibility = 'STUDENT_VISIBLE'")
        .get(student.id) as any
    )?.c ?? 0
  );

  return {
    module_name: settings.module_name,
    today_day_of_week: todayDow,
    today_schedules: todaySchedules,
    latest_materials: materials.slice(0, 5),
    upcoming_deadlines: upcomingDeadlines,
    announcements,
    summary: {
      total_materials: materials.length,
      read_materials: materials.filter((m: any) => m.is_read).length,
      total_assignments: assignments.length,
      unsubmitted_assignments: unsubmitted.length,
      submitted_pending_assignments: submittedPending.length,
      graded_assignments: graded.length,
      released_grades_count: releasedGradesCount,
      visible_notes_count: visibleNotesCount,
      attendance: attendanceSummary
    }
  };
}
