import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDatabase } from '../db/connection.js';
import { hashPassword } from './authService.js';

function generateTemporaryAccountPassword(): string {
  const token = crypto.randomBytes(8).toString('base64url');
  return `Cbt!9${token}`;
}

import { normalizeEducationLevel, getEducationLevelConfig } from './educationLevelUtils.js';
import { PRODUCT_IDENTITY } from '../../shared/productIdentity.js';

const __academicFilename = fileURLToPath(import.meta.url);
const __academicDirname = path.dirname(__academicFilename);
const UPLOADS_LOGO_DIR = path.resolve(__academicDirname, '..', '..', 'uploads', 'logo');
const UPLOADS_FAVICON_DIR = path.resolve(__academicDirname, '..', '..', 'uploads', 'favicon');
const ALLOWED_LOGO_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
const MAX_FAVICON_BYTES = 1 * 1024 * 1024; // 1 MB

// ============================================================================
// 1. SCHOOL SETTINGS, LOGO & FAVICON MANAGEMENT
// ============================================================================

export const DEFAULT_APPLICATION_NAME = PRODUCT_IDENTITY.productName;
export const DEFAULT_APPLICATION_SHORT_NAME = PRODUCT_IDENTITY.productShortName;
export const DEFAULT_FAVICON_URL = '/favicon.svg';

const ALLOWED_SCHOOL_SETTING_COLUMNS = new Set([
  'school_name',
  'npsn',
  'address',
  'headmaster',
  'academic_year',
  'semester',
  'timezone',
  'logo_url',
  'favicon_url',
  'favicon_mime',
  'phone',
  'email',
  'application_name',
  'application_short_name',
  'education_level',
  'institution_type',
  'curriculum',
  'custom_levels_json'
]);

const UNSAFE_APP_NAME_PATTERNS: RegExp[] = [
  /[<>]/,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /on[a-z]+\s*=/i,
  /&(?:#x?[0-9a-f]+|lt|gt);/i,
  /[\x00-\x1F\x7F]/
];

export function deriveApplicationShortName(fullName: string): string {
  const cleaned = fullName.trim().replace(/\s+/g, ' ');
  if (cleaned.length <= 24) return cleaned;
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length >= 2) {
    const joinedTwo = `${words[0]} ${words[1]}`;
    if (joinedTwo.length <= 24) return joinedTwo;
    const acronym = words
      .map((w) => w[0]?.toUpperCase() || '')
      .join('')
      .slice(0, 12);
    if (acronym.length >= 2) return acronym;
  }
  return cleaned.slice(0, 24).trim();
}

export function validateApplicationIdentity(input: {
  application_name?: unknown;
  application_short_name?: unknown;
}): { application_name: string; application_short_name: string } {
  if (typeof input.application_name !== 'string') {
    throw new Error('Nama aplikasi wajib berupa teks yang valid.');
  }

  const normalizedName = input.application_name.trim().replace(/\s+/g, ' ');
  if (!normalizedName) {
    throw new Error('Nama aplikasi tidak boleh kosong.');
  }
  if (normalizedName.length < 3) {
    throw new Error('Nama aplikasi minimal terdiri dari 3 karakter.');
  }
  if (normalizedName.length > 80) {
    throw new Error('Nama aplikasi maksimal terdiri dari 80 karakter.');
  }

  for (const pattern of UNSAFE_APP_NAME_PATTERNS) {
    if (pattern.test(normalizedName)) {
      throw new Error('Nama aplikasi tidak boleh mengandung tag HTML, script, atau karakter kontrol berbahaya.');
    }
  }

  let normalizedShort = '';
  if (input.application_short_name !== undefined && input.application_short_name !== null) {
    if (typeof input.application_short_name !== 'string') {
      throw new Error('Nama singkat aplikasi harus berupa teks yang valid.');
    }
    normalizedShort = input.application_short_name.trim().replace(/\s+/g, ' ');
    if (normalizedShort.length > 0) {
      if (normalizedShort.length < 2) {
        throw new Error('Nama singkat aplikasi minimal terdiri dari 2 karakter.');
      }
      if (normalizedShort.length > 30) {
        throw new Error('Nama singkat aplikasi maksimal terdiri dari 30 karakter.');
      }
      for (const pattern of UNSAFE_APP_NAME_PATTERNS) {
        if (pattern.test(normalizedShort)) {
          throw new Error('Nama singkat aplikasi tidak boleh mengandung tag HTML, script, atau karakter kontrol berbahaya.');
        }
      }
    }
  }

  if (!normalizedShort) {
    normalizedShort = deriveApplicationShortName(normalizedName);
  }

  return {
    application_name: normalizedName,
    application_short_name: normalizedShort
  };
}

export function getSchoolSettings() {
  const db = getDatabase();
  const row = db.prepare('SELECT * FROM school_settings WHERE id = 1').get() as Record<string, any> | undefined;
  if (!row) return row;
  const appName =
    typeof row.application_name === 'string' && row.application_name.trim()
      ? row.application_name.trim()
      : DEFAULT_APPLICATION_NAME;
  const appShortName =
    typeof row.application_short_name === 'string' && row.application_short_name.trim()
      ? row.application_short_name.trim()
      : deriveApplicationShortName(appName);
  const educationLevel = normalizeEducationLevel(row.education_level);
  const levelConfig = getEducationLevelConfig(educationLevel, row.custom_levels_json);
  return {
    ...row,
    application_name: appName,
    application_short_name: appShortName,
    favicon_url: typeof row.favicon_url === 'string' && row.favicon_url.trim() ? row.favicon_url.trim() : DEFAULT_FAVICON_URL,
    favicon_mime: typeof row.favicon_mime === 'string' && row.favicon_mime.trim() ? row.favicon_mime.trim() : 'image/svg+xml',
    education_level: educationLevel,
    institution_type: typeof row.institution_type === 'string' && row.institution_type.trim() ? row.institution_type.trim() : 'Swasta',
    curriculum: typeof row.curriculum === 'string' && row.curriculum.trim() ? row.curriculum.trim() : levelConfig.defaultCurriculum
  };
}

export function updateApplicationName(input: {
  application_name?: unknown;
  application_short_name?: unknown;
}) {
  const db = getDatabase();
  const current = getSchoolSettings();
  if (!current) throw new Error('Pengaturan sekolah belum diinisialisasi');

  const validated = validateApplicationIdentity(input);

  // Strictly updates ONLY application_name and application_short_name (never school_name, npsn, logo, address, Dapodik)
  db.prepare(`
    UPDATE school_settings
    SET application_name = ?, application_short_name = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run(validated.application_name, validated.application_short_name);

  return {
    previousName: current.application_name as string,
    previousShortName: current.application_short_name as string,
    settings: getSchoolSettings()
  };
}

export function updateSchoolSettings(data: {
  school_name?: string;
  npsn?: string;
  address?: string;
  headmaster?: string;
  academic_year?: string;
  semester?: string;
  timezone?: string;
  logo_url?: string;
  phone?: string;
  email?: string;
  application_name?: string;
  application_short_name?: string;
  education_level?: string;
  institution_type?: string;
  curriculum?: string;
  custom_levels_json?: string | null;
}) {
  const db = getDatabase();
  const current = getSchoolSettings();
  if (!current) throw new Error('Pengaturan sekolah belum diinisialisasi');

  const sanitizedData: Record<string, unknown> = { ...data };

  if (data.education_level !== undefined) {
    const normLevel = normalizeEducationLevel(data.education_level);
    sanitizedData.education_level = normLevel;
    // Ensure a fallback department exists when switching to non-SMK level
    const lvlCfg = getEducationLevelConfig(normLevel);
    if (!lvlCfg.departmentRequired) {
      const deptCount = Number((db.prepare('SELECT COUNT(*) as c FROM departments').get() as any)?.c ?? 0);
      if (deptCount === 0) {
        db.prepare('INSERT INTO departments (code, name, description, is_active) VALUES (?, ?, ?, 1)').run(
          lvlCfg.defaultDepartmentCode,
          lvlCfg.defaultDepartmentName,
          `Program default untuk jenjang ${lvlCfg.label}`
        );
      }
    }
  }

  if (data.application_name !== undefined || data.application_short_name !== undefined) {
    const validated = validateApplicationIdentity({
      application_name:
        data.application_name !== undefined ? data.application_name : current.application_name,
      application_short_name:
        data.application_short_name !== undefined ? data.application_short_name : current.application_short_name
    });
    sanitizedData.application_name = validated.application_name;
    sanitizedData.application_short_name = validated.application_short_name;
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  for (const [key, val] of Object.entries(sanitizedData)) {
    if (val !== undefined && ALLOWED_SCHOOL_SETTING_COLUMNS.has(key)) {
      updates.push(`${key} = ?`);
      params.push(val);
    }
  }

  if (updates.length > 0) {
    updates.push('updated_at = CURRENT_TIMESTAMP');
    db.prepare(`UPDATE school_settings SET ${updates.join(', ')} WHERE id = 1`).run(...(params as any[]));
  }
  return getSchoolSettings();
}

export function updateSchoolLogo(logoInput: string) {
  if (!logoInput || (!logoInput.startsWith('data:image/') && !logoInput.startsWith('/') && !logoInput.startsWith('http'))) {
    throw new Error('Format logo tidak valid. Harap gunakan berkas gambar valid (PNG, JPG, JPEG, WEBP) atau Data URI.');
  }

  let finalLogoUrl = logoInput;

  // If base64 Data URI is provided, save it physically to uploads/logo/
  if (logoInput.startsWith('data:image/')) {
    const matches = logoInput.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (!matches || matches.length < 3) {
      throw new Error('Format berkas gambar base64 tidak valid.');
    }
    const rawExt = matches[1].toLowerCase();
    const normalizedExt = rawExt === 'jpeg' ? 'jpg' : rawExt;
    if (!ALLOWED_LOGO_EXTS.has(normalizedExt)) {
      throw new Error('Format gambar logo tidak diizinkan. Gunakan PNG, JPG, JPEG, WEBP, atau GIF (SVG ditolak demi keamanan).');
    }
    const ext = normalizedExt;
    const base64Data = matches[2];
    const buffer = Buffer.from(base64Data, 'base64');

    const uploadsLogoDir = UPLOADS_LOGO_DIR;
    if (!fs.existsSync(uploadsLogoDir)) {
      fs.mkdirSync(uploadsLogoDir, { recursive: true });
    }

    // Clean up older custom uploaded logo files
    try {
      const existingFiles = fs.readdirSync(uploadsLogoDir);
      for (const f of existingFiles) {
        if (f.startsWith('school_logo_')) {
          try {
            fs.unlinkSync(path.join(uploadsLogoDir, f));
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }

    const filename = `school_logo_${Date.now()}.${ext}`;
    const filePath = path.join(uploadsLogoDir, filename);
    fs.writeFileSync(filePath, buffer);

    finalLogoUrl = `/uploads/logo/${filename}`;
  }

  const db = getDatabase();
  db.prepare('UPDATE school_settings SET logo_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1').run(finalLogoUrl);
  return getSchoolSettings();
}

export function resetSchoolLogo() {
  const uploadsLogoDir = UPLOADS_LOGO_DIR;
  if (fs.existsSync(uploadsLogoDir)) {
    try {
      const existingFiles = fs.readdirSync(uploadsLogoDir);
      for (const f of existingFiles) {
        if (f.startsWith('school_logo_')) {
          try {
            fs.unlinkSync(path.join(uploadsLogoDir, f));
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }
  }

  const db = getDatabase();
  db.prepare("UPDATE school_settings SET logo_url = '/logo-smk.png', updated_at = CURRENT_TIMESTAMP WHERE id = 1").run();
  return getSchoolSettings();
}

function validateAndSanitizeSvgFavicon(svgText: string): string {
  const trimmed = svgText.trim();
  if (!/<svg[\s>]/i.test(trimmed) || !/<\/svg>\s*$/i.test(trimmed)) {
    throw new Error('Berkas SVG favicon tidak valid: elemen root <svg> wajib ada.');
  }
  const forbiddenPatterns: Array<[RegExp, string]> = [
    [/<script[\s>]/i, 'Tag <script> tidak diizinkan pada SVG favicon.'],
    [/<foreignObject[\s>]/i, 'Tag <foreignObject> tidak diizinkan pada SVG favicon.'],
    [/<(?:iframe|object|embed|applet|meta|link|base)[\s>]/i, 'Tag berbahaya tidak diizinkan pada SVG favicon.'],
    [/\bon[a-z]+\s*=/i, 'Atribut event handler (onclick/onload/dll.) ditolak demi keamanan.'],
    [/javascript\s*:/i, 'Protokol javascript: tidak diizinkan pada SVG favicon.'],
    [/data\s*:\s*text\/html/i, 'Data URI HTML tidak diizinkan pada SVG favicon.'],
    [/(?:href|xlink:href)\s*=\s*["']\s*https?:/i, 'Tautan eksternal pada SVG favicon ditolak.']
  ];
  for (const [pattern, msg] of forbiddenPatterns) {
    if (pattern.test(trimmed)) {
      throw new Error(msg);
    }
  }
  return trimmed;
}

export function updateSchoolFavicon(faviconDataUri: string) {
  if (!faviconDataUri || typeof faviconDataUri !== 'string' || !faviconDataUri.startsWith('data:image/')) {
    throw new Error('Format favicon tidak valid. Unggah berkas PNG, ICO, atau SVG.');
  }

  const matches = faviconDataUri.match(/^data:(image\/(?:png|x-icon|vnd\.microsoft\.icon|svg\+xml));base64,(.+)$/i);
  if (!matches || matches.length < 3) {
    throw new Error('Format favicon tidak didukung. Hanya PNG, ICO, dan SVG yang diizinkan.');
  }

  const rawMime = matches[1].toLowerCase();
  const buffer = Buffer.from(matches[2], 'base64');

  if (buffer.length === 0) {
    throw new Error('Berkas favicon kosong.');
  }
  if (buffer.length > MAX_FAVICON_BYTES) {
    throw new Error('Ukuran berkas favicon melebihi batas maksimal 1 MB.');
  }

  let ext: 'png' | 'ico' | 'svg';
  let normalizedMime: string;
  let finalBuffer: Buffer = buffer;

  if (rawMime === 'image/png') {
    // Verify PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    if (buffer.length < 8 || buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) {
      throw new Error('Isi berkas PNG tidak valid (signature PNG tidak cocok).');
    }
    ext = 'png';
    normalizedMime = 'image/png';
  } else if (rawMime === 'image/x-icon' || rawMime === 'image/vnd.microsoft.icon') {
    // Verify ICO magic bytes: 00 00 01 00 (or PNG-in-ICO header)
    const isIcoHeader = buffer.length >= 4 && buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00;
    const isPngHeader = buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    if (!isIcoHeader && !isPngHeader) {
      throw new Error('Isi berkas ICO tidak valid (signature ICO tidak cocok).');
    }
    ext = 'ico';
    normalizedMime = 'image/x-icon';
  } else {
    const svgText = buffer.toString('utf-8');
    const safeSvg = validateAndSanitizeSvgFavicon(svgText);
    finalBuffer = Buffer.from(safeSvg, 'utf-8');
    ext = 'svg';
    normalizedMime = 'image/svg+xml';
  }

  if (!fs.existsSync(UPLOADS_FAVICON_DIR)) {
    fs.mkdirSync(UPLOADS_FAVICON_DIR, { recursive: true });
  }

  // Clean up previous custom favicon files
  try {
    const existing = fs.readdirSync(UPLOADS_FAVICON_DIR);
    for (const f of existing) {
      if (f.startsWith('favicon_')) {
        try {
          fs.unlinkSync(path.join(UPLOADS_FAVICON_DIR, f));
        } catch {
          // ignore cleanup failure
        }
      }
    }
  } catch {
    // ignore
  }

  const ts = Date.now();
  const filename = `favicon_${ts}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_FAVICON_DIR, filename), finalBuffer);

  const finalFaviconUrl = `/uploads/favicon/${filename}`;
  const db = getDatabase();
  db.prepare(`
    UPDATE school_settings
    SET favicon_url = ?, favicon_mime = ?, favicon_updated_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run(finalFaviconUrl, normalizedMime);

  return getSchoolSettings();
}

export function resetSchoolFavicon() {
  if (fs.existsSync(UPLOADS_FAVICON_DIR)) {
    try {
      const existing = fs.readdirSync(UPLOADS_FAVICON_DIR);
      for (const f of existing) {
        if (f.startsWith('favicon_')) {
          try {
            fs.unlinkSync(path.join(UPLOADS_FAVICON_DIR, f));
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }
  }
  const db = getDatabase();
  db.prepare(`
    UPDATE school_settings
    SET favicon_url = ?, favicon_mime = 'image/svg+xml', favicon_updated_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run(DEFAULT_FAVICON_URL);
  return getSchoolSettings();
}

export function ensureFallbackDepartmentId(): number {
  const db = getDatabase();
  const first = db.prepare('SELECT id FROM departments ORDER BY is_active DESC, id ASC LIMIT 1').get() as { id: number } | undefined;
  if (first) return Number(first.id);
  const school = getSchoolSettings() as any;
  const cfg = getEducationLevelConfig(school?.education_level);
  const res = db
    .prepare('INSERT INTO departments (code, name, description, is_active) VALUES (?, ?, ?, 1)')
    .run(cfg.defaultDepartmentCode, cfg.defaultDepartmentName, `Program default untuk jenjang ${cfg.label}`);
  return Number(res.lastInsertRowid);
}

export function getAllAcademicYears() {
  return getDatabase()
    .prepare('SELECT * FROM academic_years ORDER BY is_active DESC, id DESC')
    .all();
}

// ============================================================================
// 2. DEPARTMENTS (JURUSAN SMK)
// ============================================================================

export function getAllDepartments() {
  return getDatabase()
    .prepare(`
      SELECT d.*,
             (SELECT COUNT(*) FROM classes c WHERE c.department_id = d.id) as class_count,
             (SELECT COUNT(*) FROM students s WHERE s.department_id = d.id) as student_count
      FROM departments d
      ORDER BY d.code ASC
    `)
    .all();
}

export function createDepartment(data: { code: string; name: string; description?: string }) {
  const db = getDatabase();
  const existing = db.prepare('SELECT id FROM departments WHERE code = ?').get(data.code.trim());
  if (existing) {
    throw new Error(`Jurusan dengan kode "${data.code}" sudah terdaftar.`);
  }

  const res = db
    .prepare('INSERT INTO departments (code, name, description, is_active) VALUES (?, ?, ?, 1)')
    .run(data.code.trim().toUpperCase(), data.name.trim(), data.description?.trim() || null);
  return { id: Number(res.lastInsertRowid), ...data, is_active: 1 };
}

export function updateDepartment(id: number, data: { code?: string; name?: string; description?: string; is_active?: number }) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
  if (!existing) throw new Error('Jurusan tidak ditemukan');

  if (data.code) {
    const duplicate = db.prepare('SELECT id FROM departments WHERE code = ? AND id != ?').get(data.code.trim(), id);
    if (duplicate) throw new Error(`Kode jurusan "${data.code}" telah digunakan.`);
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (data.code !== undefined) {
    updates.push('code = ?');
    params.push(data.code.trim().toUpperCase());
  }
  if (data.name !== undefined) {
    updates.push('name = ?');
    params.push(data.name.trim());
  }
  if (data.description !== undefined) {
    updates.push('description = ?');
    params.push(data.description.trim() || null);
  }
  if (data.is_active !== undefined) {
    updates.push('is_active = ?');
    params.push(data.is_active);
  }

  if (updates.length > 0) {
    params.push(id);
    db.prepare(`UPDATE departments SET ${updates.join(', ')} WHERE id = ?`).run(...(params as any[]));
  }
  return db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
}

export function deleteDepartment(id: number) {
  const db = getDatabase();
  const classUsage = db.prepare('SELECT COUNT(*) as count FROM classes WHERE department_id = ?').get(id) as { count: number };
  if (classUsage && classUsage.count > 0) {
    throw new Error(`Gagal menghapus: Jurusan ini masih digunakan oleh ${classUsage.count} rombongan belajar (kelas). Pindahkan atau hapus kelas terlebih dahulu.`);
  }
  const studentUsage = db.prepare('SELECT COUNT(*) as count FROM students WHERE department_id = ?').get(id) as { count: number };
  if (studentUsage && studentUsage.count > 0) {
    throw new Error(`Gagal menghapus: Masih terdapat ${studentUsage.count} peserta didik terdaftar pada jurusan ini.`);
  }

  return db.prepare('DELETE FROM departments WHERE id = ?').run(id);
}

export function toggleDepartmentStatus(id: number, isActive: number) {
  const db = getDatabase();
  db.prepare('UPDATE departments SET is_active = ? WHERE id = ?').run(isActive, id);
  return db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
}

export function getDepartmentById(id: number) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
}

// ============================================================================
// 3. CLASSES (ROMBONGAN BELAJAR)
// ============================================================================

export function getClassById(id: number) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
}

export function getAllClasses() {
  return getDatabase()
    .prepare(`
      SELECT c.*, d.name as department_name, d.code as department_code,
             t.full_name as homeroom_teacher_name,
             (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) as student_count
      FROM classes c
      JOIN departments d ON d.id = c.department_id
      LEFT JOIN teachers t ON t.id = c.homeroom_teacher_id
      ORDER BY c.level ASC, c.name ASC
    `)
    .all();
}

export function createClass(data: {
  code: string;
  name: string;
  level: string;
  department_id?: number | null;
  academic_year_id?: number | null;
  homeroom_teacher_id?: number | null;
}) {
  const db = getDatabase();
  const existing = db.prepare('SELECT id FROM classes WHERE code = ?').get(data.code.trim());
  if (existing) {
    throw new Error(`Kelas dengan kode "${data.code}" sudah ada.`);
  }

  let resolvedDeptId = Number(data.department_id || 0);
  if (!resolvedDeptId || !db.prepare('SELECT id FROM departments WHERE id = ?').get(resolvedDeptId)) {
    resolvedDeptId = ensureFallbackDepartmentId();
  }

  let resolvedAyId = Number(data.academic_year_id || 0);
  if (!resolvedAyId || !db.prepare('SELECT id FROM academic_years WHERE id = ?').get(resolvedAyId)) {
    const activeAy = db.prepare('SELECT id FROM academic_years ORDER BY is_active DESC, id DESC LIMIT 1').get() as { id: number } | undefined;
    if (!activeAy) throw new Error('Tahun pelajaran aktif belum tersedia.');
    resolvedAyId = Number(activeAy.id);
  }

  const res = db
    .prepare(`
      INSERT INTO classes (code, name, level, department_id, academic_year_id, homeroom_teacher_id, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `)
    .run(
      data.code.trim().toUpperCase(),
      data.name.trim(),
      data.level.trim(),
      resolvedDeptId,
      resolvedAyId,
      data.homeroom_teacher_id || null
    );
  return { id: Number(res.lastInsertRowid), ...data, department_id: resolvedDeptId, academic_year_id: resolvedAyId, is_active: 1 };
}

export function updateClass(
  id: number,
  data: {
    code?: string;
    name?: string;
    level?: string;
    department_id?: number;
    homeroom_teacher_id?: number | null;
    is_active?: number;
  }
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
  if (!existing) throw new Error('Kelas tidak ditemukan');

  if (data.code) {
    const duplicate = db.prepare('SELECT id FROM classes WHERE code = ? AND id != ?').get(data.code.trim(), id);
    if (duplicate) throw new Error(`Kode kelas "${data.code}" telah digunakan.`);
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (data.code !== undefined) {
    updates.push('code = ?');
    params.push(data.code.trim().toUpperCase());
  }
  if (data.name !== undefined) {
    updates.push('name = ?');
    params.push(data.name.trim());
  }
  if (data.level !== undefined) {
    updates.push('level = ?');
    params.push(data.level.trim());
  }
  if (data.department_id !== undefined) {
    updates.push('department_id = ?');
    params.push(data.department_id);
  }
  if (data.homeroom_teacher_id !== undefined) {
    updates.push('homeroom_teacher_id = ?');
    params.push(data.homeroom_teacher_id || null);
  }
  if (data.is_active !== undefined) {
    updates.push('is_active = ?');
    params.push(data.is_active);
  }

  if (updates.length > 0) {
    params.push(id);
    db.prepare(`UPDATE classes SET ${updates.join(', ')} WHERE id = ?`).run(...(params as any[]));
  }
  return db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
}

export function deleteClass(id: number) {
  const db = getDatabase();
  const studentCount = db.prepare('SELECT COUNT(*) as count FROM students WHERE class_id = ?').get(id) as { count: number };
  if (studentCount && studentCount.count > 0) {
    throw new Error(`Gagal menghapus: Kelas ini masih memiliki ${studentCount.count} peserta didik aktif. Pindahkan peserta didik ke kelas lain terlebih dahulu.`);
  }

  return db.prepare('DELETE FROM classes WHERE id = ?').run(id);
}

export function toggleClassStatus(id: number, isActive: number) {
  const db = getDatabase();
  db.prepare('UPDATE classes SET is_active = ? WHERE id = ?').run(isActive, id);
  return db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
}

// ============================================================================
// 4. SUBJECTS (MATA PELAJARAN)
// ============================================================================

export function getSubjectById(id: number) {
  const db = getDatabase();
  return db.prepare('SELECT * FROM subjects WHERE id = ?').get(id);
}

export function getAllSubjects() {
  return getDatabase()
    .prepare(`
      SELECT s.*, d.name as department_name, t.full_name as teacher_name
      FROM subjects s
      LEFT JOIN departments d ON d.id = s.department_id
      LEFT JOIN teachers t ON t.id = s.teacher_id
      ORDER BY s.name ASC
    `)
    .all();
}

export function createSubject(data: {
  code: string;
  name: string;
  department_id?: number | null;
  level?: string | null;
  group_type?: string;
  teacher_id?: number | null;
}) {
  const db = getDatabase();
  const existing = db.prepare('SELECT id FROM subjects WHERE code = ?').get(data.code.trim());
  if (existing) throw new Error(`Mata pelajaran dengan kode "${data.code}" sudah ada.`);

  const res = db
    .prepare(`
      INSERT INTO subjects (code, name, department_id, level, group_type, teacher_id, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `)
    .run(
      data.code.trim().toUpperCase(),
      data.name.trim(),
      data.department_id || null,
      data.level || null,
      data.group_type || 'Muatan Kejuruan',
      data.teacher_id || null
    );
  return { id: Number(res.lastInsertRowid), ...data, is_active: 1 };
}

export function updateSubject(
  id: number,
  data: {
    code?: string;
    name?: string;
    department_id?: number | null;
    level?: string | null;
    group_type?: string;
    teacher_id?: number | null;
    is_active?: number;
  }
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM subjects WHERE id = ?').get(id);
  if (!existing) throw new Error('Mata pelajaran tidak ditemukan');

  if (data.code) {
    const duplicate = db.prepare('SELECT id FROM subjects WHERE code = ? AND id != ?').get(data.code.trim(), id);
    if (duplicate) throw new Error(`Kode mata pelajaran "${data.code}" sudah digunakan.`);
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (data.code !== undefined) {
    updates.push('code = ?');
    params.push(data.code.trim().toUpperCase());
  }
  if (data.name !== undefined) {
    updates.push('name = ?');
    params.push(data.name.trim());
  }
  if (data.department_id !== undefined) {
    updates.push('department_id = ?');
    params.push(data.department_id || null);
  }
  if (data.level !== undefined) {
    updates.push('level = ?');
    params.push(data.level || null);
  }
  if (data.group_type !== undefined) {
    updates.push('group_type = ?');
    params.push(data.group_type);
  }
  if (data.teacher_id !== undefined) {
    updates.push('teacher_id = ?');
    params.push(data.teacher_id || null);
  }
  if (data.is_active !== undefined) {
    updates.push('is_active = ?');
    params.push(data.is_active);
  }

  if (updates.length > 0) {
    params.push(id);
    db.prepare(`UPDATE subjects SET ${updates.join(', ')} WHERE id = ?`).run(...(params as any[]));
  }
  return db.prepare('SELECT * FROM subjects WHERE id = ?').get(id);
}

export function deleteSubject(id: number) {
  const db = getDatabase();
  const bankUsage = db.prepare('SELECT COUNT(*) as count FROM question_banks WHERE subject_id = ?').get(id) as { count: number };
  if (bankUsage && bankUsage.count > 0) {
    throw new Error(`Gagal menghapus: Mata pelajaran ini masih digunakan oleh ${bankUsage.count} Bank Soal aktif.`);
  }

  return db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
}

export function toggleSubjectStatus(id: number, isActive: number) {
  const db = getDatabase();
  db.prepare('UPDATE subjects SET is_active = ? WHERE id = ?').run(isActive, id);
  return db.prepare('SELECT * FROM subjects WHERE id = ?').get(id);
}

// ============================================================================
// 5. STUDENTS (PESERTA DIDIK)
// ============================================================================

export function getAllStudents() {
  return getDatabase()
    .prepare(`
      SELECT s.*, u.username, u.email as user_email, u.phone as user_phone,
             c.name as class_name, c.level, d.name as department_name, d.code as department_code
      FROM students s
      JOIN users u ON u.id = s.user_id
      JOIN classes c ON c.id = s.class_id
      JOIN departments d ON d.id = s.department_id
      ORDER BY c.name ASC, s.full_name ASC
    `)
    .all();
}

export function getStudentById(id: number) {
  return getDatabase()
    .prepare(`
      SELECT s.*, u.username, u.email as user_email, u.phone as user_phone,
             c.name as class_name, c.level, d.name as department_name, d.code as department_code
      FROM students s
      JOIN users u ON u.id = s.user_id
      JOIN classes c ON c.id = s.class_id
      JOIN departments d ON d.id = s.department_id
      WHERE s.id = ?
    `)
    .get(id);
}

export function createStudent(data: {
  username?: string;
  password?: string;
  nis: string;
  nisn?: string;
  full_name: string;
  gender: 'L' | 'P';
  class_id: number;
  department_id: number;
  birth_place?: string;
  birth_date?: string;
  address?: string;
  phone?: string;
  email?: string;
  photo_url?: string;
}) {
  const db = getDatabase();
  const username = data.username?.trim() || `siswa.${data.nis}`;
  const isAutoPassword = !data.password || !data.password.trim();
  const password = isAutoPassword ? generateTemporaryAccountPassword() : data.password!.trim();
  const { hash, salt } = hashPassword(password);

  // Check unique NIS
  const existingNis = db.prepare('SELECT id FROM students WHERE nis = ?').get(data.nis.trim());
  if (existingNis) throw new Error(`NIS "${data.nis}" sudah terdaftar.`);

  // Check unique NISN if provided
  if (data.nisn?.trim()) {
    const existingNisn = db.prepare('SELECT id FROM students WHERE nisn = ?').get(data.nisn.trim());
    if (existingNisn) throw new Error(`NISN "${data.nisn}" sudah terdaftar untuk siswa lain.`);
  }

  // Check unique username
  const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existingUser) throw new Error(`Username "${username}" sudah digunakan.`);

  db.exec('BEGIN TRANSACTION;');
  try {
    const userRes = db
      .prepare(`INSERT INTO users (username, password_hash, salt, full_name, role_id, email, phone, must_change_password) VALUES (?, ?, ?, ?, 5, ?, ?, ?)`)
      .run(username, hash, salt, data.full_name.trim(), data.email?.trim() || null, data.phone?.trim() || null, isAutoPassword ? 1 : 0);
    const userId = Number(userRes.lastInsertRowid);

    const studentRes = db
      .prepare(`
        INSERT INTO students (
          user_id, nis, nisn, full_name, gender, class_id, department_id,
          birth_place, birth_date, address, phone, email, photo_url, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `)
      .run(
        userId,
        data.nis.trim(),
        data.nisn?.trim() || null,
        data.full_name.trim(),
        data.gender,
        data.class_id,
        data.department_id,
        data.birth_place?.trim() || null,
        data.birth_date?.trim() || null,
        data.address?.trim() || null,
        data.phone?.trim() || null,
        data.email?.trim() || null,
        data.photo_url || null
      );

    db.exec('COMMIT;');
    const created = getStudentById(Number(studentRes.lastInsertRowid)) as Record<string, unknown>;
    return isAutoPassword ? { ...created, generatedPassword: password } : created;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function updateStudent(
  id: number,
  data: {
    nis?: string;
    nisn?: string;
    full_name?: string;
    gender?: 'L' | 'P';
    class_id?: number;
    department_id?: number;
    birth_place?: string;
    birth_date?: string;
    address?: string;
    phone?: string;
    email?: string;
    photo_url?: string;
    is_active?: number;
  }
) {
  const db = getDatabase();
  const existing = getStudentById(id) as any;
  if (!existing) throw new Error('Peserta didik tidak ditemukan');

  // Check unique NIS
  if (data.nis && data.nis.trim() !== existing.nis) {
    const duplicateNis = db.prepare('SELECT id FROM students WHERE nis = ? AND id != ?').get(data.nis.trim(), id);
    if (duplicateNis) throw new Error(`NIS "${data.nis}" sudah digunakan oleh peserta didik lain.`);
  }

  // Check unique NISN
  if (data.nisn && data.nisn.trim()) {
    const duplicateNisn = db.prepare('SELECT id FROM students WHERE nisn = ? AND id != ?').get(data.nisn.trim(), id);
    if (duplicateNisn) throw new Error(`NISN "${data.nisn}" sudah digunakan oleh peserta didik lain.`);
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (data.nis !== undefined) { updates.push('nis = ?'); params.push(data.nis.trim()); }
  if (data.nisn !== undefined) { updates.push('nisn = ?'); params.push(data.nisn.trim() || null); }
  if (data.full_name !== undefined) { updates.push('full_name = ?'); params.push(data.full_name.trim()); }
  if (data.gender !== undefined) { updates.push('gender = ?'); params.push(data.gender); }
  if (data.class_id !== undefined) { updates.push('class_id = ?'); params.push(data.class_id); }
  if (data.department_id !== undefined) { updates.push('department_id = ?'); params.push(data.department_id); }
  if (data.birth_place !== undefined) { updates.push('birth_place = ?'); params.push(data.birth_place.trim() || null); }
  if (data.birth_date !== undefined) { updates.push('birth_date = ?'); params.push(data.birth_date.trim() || null); }
  if (data.address !== undefined) { updates.push('address = ?'); params.push(data.address.trim() || null); }
  if (data.phone !== undefined) { updates.push('phone = ?'); params.push(data.phone.trim() || null); }
  if (data.email !== undefined) { updates.push('email = ?'); params.push(data.email.trim() || null); }
  if (data.photo_url !== undefined) { updates.push('photo_url = ?'); params.push(data.photo_url || null); }
  if (data.is_active !== undefined) { updates.push('is_active = ?'); params.push(data.is_active); }

  db.exec('BEGIN TRANSACTION;');
  try {
    if (updates.length > 0) {
      updates.push('updated_at = CURRENT_TIMESTAMP');
      params.push(id);
      db.prepare(`UPDATE students SET ${updates.join(', ')} WHERE id = ?`).run(...(params as any[]));
    }

    // Also sync full_name, email, phone, and is_active to users table
    const userUpdates: string[] = [];
    const userParams: unknown[] = [];
    if (data.full_name !== undefined) { userUpdates.push('full_name = ?'); userParams.push(data.full_name.trim()); }
    if (data.email !== undefined) { userUpdates.push('email = ?'); userParams.push(data.email.trim() || null); }
    if (data.phone !== undefined) { userUpdates.push('phone = ?'); userParams.push(data.phone.trim() || null); }
    if (data.is_active !== undefined) { userUpdates.push('is_active = ?'); userParams.push(data.is_active); }

    if (userUpdates.length > 0) {
      userUpdates.push('updated_at = CURRENT_TIMESTAMP');
      userParams.push(existing.user_id);
      db.prepare(`UPDATE users SET ${userUpdates.join(', ')} WHERE id = ?`).run(...(userParams as any[]));
    }

    db.exec('COMMIT;');
    return getStudentById(id);
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function resetStudentPassword(studentId: number, newPassword?: string) {
  const db = getDatabase();
  const student = db.prepare('SELECT user_id, full_name FROM students WHERE id = ?').get(studentId) as any;
  if (!student) throw new Error('Peserta didik tidak ditemukan');

  const isAutoPassword = !newPassword || !newPassword.trim();
  const password = isAutoPassword ? generateTemporaryAccountPassword() : newPassword!.trim();
  const { hash, salt } = hashPassword(password);

  db.prepare('UPDATE users SET password_hash = ?, salt = ?, must_change_password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    hash,
    salt,
    isAutoPassword ? 1 : 0,
    student.user_id
  );

  return { success: true, message: `Kata sandi peserta ${student.full_name} berhasil direset.`, defaultPassword: password };
}

export function toggleStudentStatus(studentId: number, isActive: number) {
  const db = getDatabase();
  const student = db.prepare('SELECT user_id FROM students WHERE id = ?').get(studentId) as any;
  if (!student) throw new Error('Peserta didik tidak ditemukan');

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('UPDATE students SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(isActive, studentId);
    db.prepare('UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(isActive, student.user_id);
    db.exec('COMMIT;');
    return getStudentById(studentId);
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function deleteStudent(id: number) {
  const db = getDatabase();
  const student = db.prepare('SELECT user_id FROM students WHERE id = ?').get(id) as { user_id: number } | undefined;
  if (!student) throw new Error('Data peserta tidak ditemukan');

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM students WHERE id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(student.user_id);
    db.exec('COMMIT;');
    return { success: true };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

// ============================================================================
// 6. TEACHERS (GURU PENGAMPU)
// ============================================================================

export function getAllTeachers() {
  return getDatabase()
    .prepare(`
      SELECT t.*, u.username, u.is_active as user_active,
             (SELECT COUNT(*) FROM subjects sub WHERE sub.teacher_id = t.id) as subject_count,
             (SELECT COUNT(*) FROM classes c WHERE c.homeroom_teacher_id = t.id) as class_count
      FROM teachers t
      JOIN users u ON u.id = t.user_id
      ORDER BY t.full_name ASC
    `)
    .all();
}

export function getTeacherById(id: number) {
  return getDatabase()
    .prepare(`
      SELECT t.*, u.username, u.is_active as user_active
      FROM teachers t
      JOIN users u ON u.id = t.user_id
      WHERE t.id = ?
    `)
    .get(id);
}

export function createTeacher(data: {
  username: string;
  password?: string;
  full_name: string;
  nip?: string;
  email?: string;
  phone?: string;
}) {
  const db = getDatabase();
  const isAutoPassword = !data.password || !data.password.trim();
  const password = isAutoPassword ? generateTemporaryAccountPassword() : data.password!.trim();
  const { hash, salt } = hashPassword(password);

  const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(data.username.trim());
  if (existingUser) throw new Error(`Username "${data.username}" sudah digunakan.`);

  if (data.nip?.trim()) {
    const existingNip = db.prepare('SELECT id FROM teachers WHERE nip = ?').get(data.nip.trim());
    if (existingNip) throw new Error(`NIP "${data.nip}" sudah digunakan.`);
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    const userRes = db
      .prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id, email, phone, is_active, must_change_password) VALUES (?, ?, ?, ?, 3, ?, ?, 1, ?)')
      .run(data.username.trim(), hash, salt, data.full_name.trim(), data.email?.trim() || null, data.phone?.trim() || null, isAutoPassword ? 1 : 0);
    const userId = Number(userRes.lastInsertRowid);

    const teacherRes = db
      .prepare('INSERT INTO teachers (user_id, nip, full_name, email, phone, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run(userId, data.nip?.trim() || null, data.full_name.trim(), data.email?.trim() || null, data.phone?.trim() || null);

    db.exec('COMMIT;');
    const created = getTeacherById(Number(teacherRes.lastInsertRowid)) as Record<string, unknown>;
    return isAutoPassword ? { ...created, generatedPassword: password } : created;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function updateTeacher(
  id: number,
  data: {
    full_name?: string;
    nip?: string;
    email?: string;
    phone?: string;
    is_active?: number;
  }
) {
  const db = getDatabase();
  const existing = getTeacherById(id) as any;
  if (!existing) throw new Error('Data guru tidak ditemukan');

  if (data.nip && data.nip.trim()) {
    const duplicateNip = db.prepare('SELECT id FROM teachers WHERE nip = ? AND id != ?').get(data.nip.trim(), id);
    if (duplicateNip) throw new Error(`NIP "${data.nip}" sudah digunakan guru lain.`);
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (data.full_name !== undefined) { updates.push('full_name = ?'); params.push(data.full_name.trim()); }
  if (data.nip !== undefined) { updates.push('nip = ?'); params.push(data.nip.trim() || null); }
  if (data.email !== undefined) { updates.push('email = ?'); params.push(data.email.trim() || null); }
  if (data.phone !== undefined) { updates.push('phone = ?'); params.push(data.phone.trim() || null); }
  if (data.is_active !== undefined) { updates.push('is_active = ?'); params.push(data.is_active); }

  db.exec('BEGIN TRANSACTION;');
  try {
    if (updates.length > 0) {
      params.push(id);
      db.prepare(`UPDATE teachers SET ${updates.join(', ')} WHERE id = ?`).run(...(params as any[]));
    }

    const userUpdates: string[] = [];
    const userParams: unknown[] = [];
    if (data.full_name !== undefined) { userUpdates.push('full_name = ?'); userParams.push(data.full_name.trim()); }
    if (data.email !== undefined) { userUpdates.push('email = ?'); userParams.push(data.email.trim() || null); }
    if (data.phone !== undefined) { userUpdates.push('phone = ?'); userParams.push(data.phone.trim() || null); }
    if (data.is_active !== undefined) { userUpdates.push('is_active = ?'); userParams.push(data.is_active); }

    if (userUpdates.length > 0) {
      userParams.push(existing.user_id);
      db.prepare(`UPDATE users SET ${userUpdates.join(', ')} WHERE id = ?`).run(...(userParams as any[]));
    }

    db.exec('COMMIT;');
    return getTeacherById(id);
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function resetTeacherPassword(id: number, newPassword?: string) {
  const db = getDatabase();
  const teacher = getTeacherById(id) as any;
  if (!teacher) throw new Error('Data guru tidak ditemukan');

  const isAutoPassword = !newPassword || !newPassword.trim();
  const password = isAutoPassword ? generateTemporaryAccountPassword() : newPassword!.trim();
  const { hash, salt } = hashPassword(password);
  db.prepare('UPDATE users SET password_hash = ?, salt = ?, must_change_password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    hash,
    salt,
    isAutoPassword ? 1 : 0,
    teacher.user_id
  );
  return {
    success: true,
    message: `Kata sandi guru ${teacher.full_name} berhasil direset.`,
    ...(isAutoPassword ? { generatedPassword: password } : {})
  };
}

export function deleteTeacher(id: number) {
  const db = getDatabase();
  const teacher = getTeacherById(id) as any;
  if (!teacher) throw new Error('Data guru tidak ditemukan');

  // Check if assigned to any class as homeroom
  const homeroomCheck = db.prepare('SELECT COUNT(*) as count FROM classes WHERE homeroom_teacher_id = ?').get(id) as { count: number };
  if (homeroomCheck && homeroomCheck.count > 0) {
    throw new Error(`Guru ini masih ditugaskan sebagai wali kelas di ${homeroomCheck.count} rombel. Lepaskan penugasan wali kelas terlebih dahulu.`);
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    // Unassign from subjects
    db.prepare('UPDATE subjects SET teacher_id = NULL WHERE teacher_id = ?').run(id);
    db.prepare('DELETE FROM teachers WHERE id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(teacher.user_id);
    db.exec('COMMIT;');
    return { success: true };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

// ============================================================================
// 7. SUPERVISORS (PENGAWAS UJIAN)
// ============================================================================

export function getAllSupervisors() {
  return getDatabase()
    .prepare(`
      SELECT s.*, u.username, u.is_active as user_active
      FROM supervisors s
      JOIN users u ON u.id = s.user_id
      ORDER BY s.full_name ASC
    `)
    .all();
}

export function getSupervisorById(id: number) {
  return getDatabase()
    .prepare(`
      SELECT s.*, u.username, u.is_active as user_active
      FROM supervisors s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ?
    `)
    .get(id);
}

export function createSupervisor(data: {
  username: string;
  password?: string;
  full_name: string;
  nip?: string;
  room_assignment?: string;
  phone?: string;
  email?: string;
}) {
  const db = getDatabase();
  const isAutoPassword = !data.password || !data.password.trim();
  const password = isAutoPassword ? generateTemporaryAccountPassword() : data.password!.trim();
  const { hash, salt } = hashPassword(password);

  const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(data.username.trim());
  if (existingUser) throw new Error(`Username "${data.username}" sudah digunakan.`);

  db.exec('BEGIN TRANSACTION;');
  try {
    const userRes = db
      .prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id, email, phone, is_active, must_change_password) VALUES (?, ?, ?, ?, 4, ?, ?, 1, ?)')
      .run(data.username.trim(), hash, salt, data.full_name.trim(), data.email?.trim() || null, data.phone?.trim() || null, isAutoPassword ? 1 : 0);
    const userId = Number(userRes.lastInsertRowid);

    const supRes = db
      .prepare('INSERT INTO supervisors (user_id, nip, full_name, room_assignment, phone, email, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)')
      .run(
        userId,
        data.nip?.trim() || null,
        data.full_name.trim(),
        data.room_assignment?.trim() || null,
        data.phone?.trim() || null,
        data.email?.trim() || null
      );

    db.exec('COMMIT;');
    const created = getSupervisorById(Number(supRes.lastInsertRowid)) as Record<string, unknown>;
    return isAutoPassword ? { ...created, generatedPassword: password } : created;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function updateSupervisor(
  id: number,
  data: {
    full_name?: string;
    nip?: string;
    room_assignment?: string;
    phone?: string;
    email?: string;
    is_active?: number;
  }
) {
  const db = getDatabase();
  const existing = getSupervisorById(id) as any;
  if (!existing) throw new Error('Data pengawas tidak ditemukan');

  const updates: string[] = [];
  const params: unknown[] = [];

  if (data.full_name !== undefined) { updates.push('full_name = ?'); params.push(data.full_name.trim()); }
  if (data.nip !== undefined) { updates.push('nip = ?'); params.push(data.nip.trim() || null); }
  if (data.room_assignment !== undefined) { updates.push('room_assignment = ?'); params.push(data.room_assignment.trim() || null); }
  if (data.phone !== undefined) { updates.push('phone = ?'); params.push(data.phone.trim() || null); }
  if (data.email !== undefined) { updates.push('email = ?'); params.push(data.email.trim() || null); }
  if (data.is_active !== undefined) { updates.push('is_active = ?'); params.push(data.is_active); }

  db.exec('BEGIN TRANSACTION;');
  try {
    if (updates.length > 0) {
      params.push(id);
      db.prepare(`UPDATE supervisors SET ${updates.join(', ')} WHERE id = ?`).run(...(params as any[]));
    }

    const userUpdates: string[] = [];
    const userParams: unknown[] = [];
    if (data.full_name !== undefined) { userUpdates.push('full_name = ?'); userParams.push(data.full_name.trim()); }
    if (data.email !== undefined) { userUpdates.push('email = ?'); userParams.push(data.email.trim() || null); }
    if (data.phone !== undefined) { userUpdates.push('phone = ?'); userParams.push(data.phone.trim() || null); }
    if (data.is_active !== undefined) { userUpdates.push('is_active = ?'); userParams.push(data.is_active); }

    if (userUpdates.length > 0) {
      userParams.push(existing.user_id);
      db.prepare(`UPDATE users SET ${userUpdates.join(', ')} WHERE id = ?`).run(...(userParams as any[]));
    }

    db.exec('COMMIT;');
    return getSupervisorById(id);
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function resetSupervisorPassword(id: number, newPassword?: string) {
  const db = getDatabase();
  const sup = getSupervisorById(id) as any;
  if (!sup) throw new Error('Data pengawas tidak ditemukan');

  const isAutoPassword = !newPassword || !newPassword.trim();
  const password = isAutoPassword ? generateTemporaryAccountPassword() : newPassword!.trim();
  const { hash, salt } = hashPassword(password);
  db.prepare('UPDATE users SET password_hash = ?, salt = ?, must_change_password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    hash,
    salt,
    isAutoPassword ? 1 : 0,
    sup.user_id
  );
  return {
    success: true,
    message: `Kata sandi pengawas ${sup.full_name} berhasil direset.`,
    ...(isAutoPassword ? { generatedPassword: password } : {})
  };
}

export function deleteSupervisor(id: number) {
  const db = getDatabase();
  const sup = getSupervisorById(id) as any;
  if (!sup) throw new Error('Data pengawas tidak ditemukan');

  db.exec('BEGIN TRANSACTION;');
  try {
    db.prepare('DELETE FROM supervisors WHERE id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(sup.user_id);
    db.exec('COMMIT;');
    return { success: true };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
