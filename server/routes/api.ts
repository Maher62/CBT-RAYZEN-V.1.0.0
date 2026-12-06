import { Router, Request, Response, NextFunction } from 'express';
import {
  authenticateAsync,
  changeOwnPasswordAsync,
  getSession,
  destroySession,
  updateUserSessionsThemePreference,
  UserSession
} from '../services/authService.js';
import { BoundedSlidingWindowLimiter } from '../services/rateLimitUtils.js';
import * as userService from '../services/userService.js';
import * as academicService from '../services/academicService.js';
import * as questionBankService from '../services/questionBankService.js';
import * as examScheduleService from '../services/examScheduleService.js';
import * as cbtEngineService from '../services/cbtEngineService.js';
import * as scoringService from '../services/scoringService.js';
import * as auditService from '../services/auditService.js';
import * as backupService from '../services/backupService.js';
import * as importExportService from '../services/importExportService.js';
import * as resetService from '../services/resetService.js';
import * as dapodikProbeService from '../services/dapodikProbeService.js';
import * as dapodikIdentityService from '../services/dapodikIdentityService.js';
import * as dapodikSyncService from '../services/dapodikSyncService.js';
import {
  consumeOneTimeCredentialBatch,
  formatCredentialsAsCsv
} from '../services/dapodikAccountProvisioner.js';
import * as schoolModulesService from '../services/schoolModulesService.js';
import * as examOperationsService from '../services/examOperationsService.js';
import * as studentPortalService from '../services/studentPortalService.js';
import * as setupService from '../services/setupService.js';
import * as elearningService from '../services/elearningService.js';
import * as assessmentService from '../services/assessmentService.js';
import * as cloudflareService from '../services/cloudflareService.js';
import * as productService from '../services/productService.js';
import {
  decodeBase64SpreadsheetUpload,
  sanitizeDownloadFilename,
  SPREADSHEET_LIMITS,
  SpreadsheetSecurityError
} from '../services/spreadsheetEngine.js';
import { getDatabase } from '../db/connection.js';

export const apiRouter = Router();

function handleSpreadsheetRouteError(res: Response, err: unknown): void {
  if (err instanceof SpreadsheetSecurityError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
}

function sendSpreadsheetAttachment(
  res: Response,
  buffer: Buffer,
  baseFilename: string,
  format: 'xlsx' | 'csv' = 'xlsx'
): void {
  const safeName = sanitizeDownloadFilename(baseFilename, format);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  res.setHeader(
    'Content-Type',
    format === 'csv'
      ? 'text/csv; charset=utf-8'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.send(buffer);
}

// Extend Request type to include user session
declare global {
  namespace Express {
    interface Request {
      userSession?: UserSession;
    }
  }
}

// Bounded in-memory sliding-window failed-attempt rate limiters (anti brute-force & OOM-safe)
// Single-process design matching SQLite deployment; enforces TTL expiry + max 10,000 tracked keys.
const LOGIN_ATTEMPT_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;
const MAX_LOGIN_FAILURES_PER_IP = 60;
const failedLoginTracker = new BoundedSlidingWindowLimiter({
  windowMs: LOGIN_ATTEMPT_WINDOW_MS,
  maxAttempts: MAX_LOGIN_FAILURES,
  maxKeys: 10_000
});
const failedLoginIpTracker = new BoundedSlidingWindowLimiter({
  windowMs: LOGIN_ATTEMPT_WINDOW_MS,
  maxAttempts: MAX_LOGIN_FAILURES_PER_IP,
  maxKeys: 5_000
});

const CBT_TOKEN_WINDOW_MS = 5 * 60 * 1000;
const MAX_CBT_TOKEN_FAILURES = 10;
const failedCbtTokenTracker = new BoundedSlidingWindowLimiter({
  windowMs: CBT_TOKEN_WINDOW_MS,
  maxAttempts: MAX_CBT_TOKEN_FAILURES,
  maxKeys: 10_000
});

// Session authentication middleware (Bearer header only; query tokens disallowed to prevent log leakage)
function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : undefined;
  const session = getSession(token);
  if (session) {
    req.userSession = session;
  }
  next();
}

apiRouter.use(authMiddleware);

const MUST_CHANGE_PASSWORD_ALLOWED_PATHS = new Set([
  '/auth/me',
  '/auth/logout',
  '/auth/change-password',
  '/school/settings',
  '/setup/status',
  '/product-identity',
  '/preferences/theme'
]);

function isBlockedByPasswordChangePolicy(req: Request, res: Response): boolean {
  if (req.userSession?.mustChangePassword && !MUST_CHANGE_PASSWORD_ALLOWED_PATHS.has(req.path)) {
    res.status(403).json({
      error: 'Anda wajib mengganti kata sandi awal sebelum mengakses fitur aplikasi.',
      code: 'MUST_CHANGE_PASSWORD'
    });
    return true;
  }
  return false;
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.userSession) {
    res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' });
    return;
  }
  if (isBlockedByPasswordChangePolicy(req, res)) return;
  next();
}

function requireRoles(allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.userSession) {
      res.status(401).json({ error: 'Autentikasi diperlukan' });
      return;
    }
    if (isBlockedByPasswordChangePolicy(req, res)) return;
    if (!allowedRoles.includes(req.userSession.roleName)) {
      res.status(403).json({ error: 'Akses ditolak: Peran Anda tidak memiliki kewenangan untuk aksi ini' });
      return;
    }
    next();
  };
}

// -------------------------------------------------------------
// 1. AUTHENTICATION & SESSION
// -------------------------------------------------------------

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  const { username, password } = req.body;
  if (!username || !password) {
    res.status(400).json({ error: 'Username dan password wajib diisi' });
    return;
  }

  const clientIp = req.ip || 'unknown';
  const rateKey = `${clientIp}:${String(username).trim().toLowerCase()}`;
  if (failedLoginTracker.isLimited(rateKey) || failedLoginIpTracker.isLimited(clientIp)) {
    res.status(429).json({
      error: 'Terlalu banyak percobaan login gagal. Silakan tunggu beberapa menit sebelum mencoba lagi.'
    });
    return;
  }

  try {
    const session = await authenticateAsync(username, password);
    failedLoginTracker.reset(rateKey);
    auditService.logAuditEvent(session.userId, 'LOGIN', 'Auth', `Login sukses sebagai ${session.roleName}`, req.ip);
    res.json({
      success: true,
      token: session.token,
      user: {
        userId: session.userId,
        username: session.username,
        fullName: session.fullName,
        roleName: session.roleName,
        roleDisplayName: session.roleDisplayName,
        permissions: session.permissions,
        studentId: session.studentId,
        teacherId: session.teacherId,
        supervisorId: session.supervisorId,
        classId: session.classId,
        departmentId: session.departmentId,
        mustChangePassword: session.mustChangePassword,
        accountSource: session.accountSource,
        themePreference: session.themePreference || 'light'
      }
    });
  } catch (err: unknown) {
    failedLoginTracker.recordFailure(rateKey);
    failedLoginIpTracker.recordFailure(clientIp);
    const message = err instanceof Error ? err.message : 'Gagal login';
    res.status(400).json({ error: message });
  }
});

apiRouter.get('/auth/me', requireAuth, (req: Request, res: Response) => {
  res.json({ user: req.userSession });
});

apiRouter.post('/auth/change-password', requireAuth, async (req: Request, res: Response) => {
  try {
    const currentPassword = String(req.body?.currentPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    if (!currentPassword || !newPassword) {
      res.status(400).json({ error: 'Kata sandi saat ini dan kata sandi baru wajib diisi.' });
      return;
    }
    const token = req.userSession?.token;
    if (!token) {
      res.status(401).json({ error: 'Sesi tidak valid.' });
      return;
    }
    const updatedSession = await changeOwnPasswordAsync(token, currentPassword, newPassword);
    auditService.logAuditEvent(
      updatedSession.userId,
      'CHANGE_PASSWORD',
      'Auth',
      `Pengguna ${updatedSession.username} mengganti kata sandi akun sendiri`,
      req.ip
    );
    res.json({
      success: true,
      message: 'Kata sandi berhasil diperbarui.',
      user: {
        userId: updatedSession.userId,
        username: updatedSession.username,
        fullName: updatedSession.fullName,
        roleName: updatedSession.roleName,
        roleDisplayName: updatedSession.roleDisplayName,
        permissions: updatedSession.permissions,
        studentId: updatedSession.studentId,
        teacherId: updatedSession.teacherId,
        supervisorId: updatedSession.supervisorId,
        classId: updatedSession.classId,
        departmentId: updatedSession.departmentId,
        mustChangePassword: updatedSession.mustChangePassword,
        accountSource: updatedSession.accountSource
      }
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/auth/logout', requireAuth, (req: Request, res: Response) => {
  if (req.userSession?.token) {
    destroySession(req.userSession.token);
  }
  res.json({ success: true, message: 'Berhasil logout' });
});

// -------------------------------------------------------------
// 2. SCHOOL SETTINGS & ACADEMIC DATA
// -------------------------------------------------------------

apiRouter.get('/school/settings', (req: Request, res: Response) => {
  res.json(academicService.getSchoolSettings());
});

apiRouter.put('/school/settings', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const updated = academicService.updateSchoolSettings(req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_SETTINGS', 'Settings', 'Memperbarui profil sekolah', req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/school/application-name', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const { previousName, previousShortName, settings } = academicService.updateApplicationName({
      application_name: req.body?.application_name ?? req.body?.applicationName,
      application_short_name: req.body?.application_short_name ?? req.body?.applicationShortName
    });
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'UPDATE_APPLICATION_NAME',
      'Settings',
      `Mengubah nama aplikasi dari "${previousName}" (${previousShortName}) menjadi "${settings?.application_name}" (${settings?.application_short_name})`,
      req.ip
    );
    res.json(settings);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/school/upload-logo', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const { logoUrl } = req.body;
    if (!logoUrl) {
      res.status(400).json({ error: 'Data URL logo wajib disertakan' });
      return;
    }
    const updated = academicService.updateSchoolLogo(logoUrl);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_LOGO', 'Settings', 'Mengunggah logo baru sekolah', req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/school/reset-logo', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const updated = academicService.resetSchoolLogo();
    auditService.logAuditEvent(req.userSession?.userId || null, 'RESET_LOGO', 'Settings', 'Mengembalikan logo sekolah ke default', req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/school/favicon', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const faviconDataUri = req.body?.faviconDataUri ?? req.body?.faviconUrl;
    if (!faviconDataUri) {
      res.status(400).json({ error: 'Data berkas favicon wajib disertakan.' });
      return;
    }
    const updated = academicService.updateSchoolFavicon(String(faviconDataUri));
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'UPDATE_FAVICON',
      'Settings',
      `Memperbarui favicon aplikasi (${updated?.favicon_url || '-'})`,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/school/favicon', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const updated = academicService.resetSchoolFavicon();
    auditService.logAuditEvent(req.userSession?.userId || null, 'RESET_FAVICON', 'Settings', 'Mengembalikan favicon ke default', req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- ACADEMIC YEARS (TAHUN AJARAN) ---
apiRouter.get('/academic-years', requireAuth, (_req: Request, res: Response) => {
  res.json(schoolModulesService.getAllAcademicYearsDetailed());
});

apiRouter.post('/academic-years', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = schoolModulesService.createAcademicYear(req.body, req.userSession?.userId);
    res.status(201).json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/academic-years/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = schoolModulesService.updateAcademicYear(id, req.body, req.userSession?.userId);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/academic-years/:id/activate', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = schoolModulesService.activateAcademicYear(id, req.userSession?.userId);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/academic-years/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const result = schoolModulesService.deleteAcademicYear(id, req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- DEPARTMENTS (JURUSAN) ---
apiRouter.get('/departments', requireAuth, (req: Request, res: Response) => {
  res.json(academicService.getAllDepartments());
});

apiRouter.post('/departments', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = academicService.createDepartment(req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_DEPT', 'Master', `Menambah jurusan: ${item.name}`, req.ip);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/departments/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = academicService.updateDepartment(id, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_DEPT', 'Master', `Memperbarui jurusan ID: ${id}`, req.ip);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/departments/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    academicService.deleteDepartment(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_DEPT', 'Master', `Menghapus jurusan ID: ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- CLASSES (ROMBEL) ---
apiRouter.get('/classes', requireAuth, (req: Request, res: Response) => {
  res.json(academicService.getAllClasses());
});

apiRouter.post('/classes', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = academicService.createClass(req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_CLASS', 'Master', `Menambah kelas: ${item.name}`, req.ip);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/classes/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = academicService.updateClass(id, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_CLASS', 'Master', `Memperbarui kelas ID: ${id}`, req.ip);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/classes/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    academicService.deleteClass(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_CLASS', 'Master', `Menghapus kelas ID: ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- SUBJECTS (MATA PELAJARAN) ---
apiRouter.get('/subjects', requireAuth, (req: Request, res: Response) => {
  res.json(academicService.getAllSubjects());
});

apiRouter.post('/subjects', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const item = academicService.createSubject(req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_SUBJECT', 'Master', `Menambah mapel: ${item.name}`, req.ip);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/subjects/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = academicService.updateSubject(id, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_SUBJECT', 'Master', `Memperbarui mapel ID: ${id}`, req.ip);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/subjects/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    academicService.deleteSubject(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_SUBJECT', 'Master', `Menghapus mapel ID: ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- STUDENTS (PESERTA DIDIK) ---
apiRouter.get('/students', requireRoles(['admin', 'operator', 'guru', 'pengawas']), (req: Request, res: Response) => {
  res.json(academicService.getAllStudents());
});

apiRouter.get('/students/:id', requireRoles(['admin', 'operator', 'guru', 'pengawas']), (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);
  const student = academicService.getStudentById(id);
  if (!student) {
    res.status(404).json({ error: 'Peserta didik tidak ditemukan' });
    return;
  }
  res.json(student);
});

apiRouter.post('/students', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = academicService.createStudent(req.body) as any;
    if (item) {
      auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_STUDENT', 'Master', `Menambah siswa ${item.full_name} (${item.nis})`, req.ip);
    }
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/students/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const updated = academicService.updateStudent(id, req.body) as any;
    if (updated) {
      auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_STUDENT', 'Master', `Memperbarui siswa ${updated.full_name} (${updated.nis})`, req.ip);
    }
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/students/:id/reset-password', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const result = academicService.resetStudentPassword(id, req.body.password);
    auditService.logAuditEvent(req.userSession?.userId || null, 'RESET_STUDENT_PASS', 'Security', `Reset kata sandi siswa ID: ${id}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/students/:id/toggle-status', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const updated = academicService.toggleStudentStatus(id, req.body.isActive ? 1 : 0);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/students/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    academicService.deleteStudent(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_STUDENT', 'Master', `Menghapus siswa ID: ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- TEACHERS & SUPERVISORS ---
apiRouter.get('/teachers', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  res.json(academicService.getAllTeachers());
});

apiRouter.get('/teachers/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);
  const teacher = academicService.getTeacherById(id);
  if (!teacher) {
    res.status(404).json({ error: 'Data guru tidak ditemukan' });
    return;
  }
  res.json(teacher);
});

apiRouter.post('/teachers', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const teacher = academicService.createTeacher(req.body) as any;
    if (teacher) {
      auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_TEACHER', 'Users', `Menambah guru: ${teacher.full_name}`, req.ip);
    }
    res.json(teacher);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/teachers/:id', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const updated = academicService.updateTeacher(id, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_TEACHER', 'Users', `Memperbarui guru ID: ${id}`, req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/teachers/:id/reset-password', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const result = academicService.resetTeacherPassword(id, req.body.password);
    auditService.logAuditEvent(req.userSession?.userId || null, 'RESET_TEACHER_PASS', 'Security', `Reset password guru ID: ${id}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/teachers/:id', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    academicService.deleteTeacher(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_TEACHER', 'Users', `Menghapus guru ID: ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/supervisors', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  res.json(academicService.getAllSupervisors());
});

apiRouter.get('/supervisors/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);
  const sup = academicService.getSupervisorById(id);
  if (!sup) {
    res.status(404).json({ error: 'Data pengawas tidak ditemukan' });
    return;
  }
  res.json(sup);
});

apiRouter.post('/supervisors', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const sup = academicService.createSupervisor(req.body) as any;
    if (sup) {
      auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_SUPERVISOR', 'Users', `Menambah pengawas: ${sup.full_name}`, req.ip);
    }
    res.json(sup);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/supervisors/:id', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const updated = academicService.updateSupervisor(id, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_SUPERVISOR', 'Users', `Memperbarui pengawas ID: ${id}`, req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/supervisors/:id/reset-password', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const result = academicService.resetSupervisorPassword(id, req.body.password);
    auditService.logAuditEvent(req.userSession?.userId || null, 'RESET_SUPERVISOR_PASS', 'Security', `Reset password pengawas ID: ${id}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/supervisors/:id', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    academicService.deleteSupervisor(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_SUPERVISOR', 'Users', `Menghapus pengawas ID: ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// -------------------------------------------------------------
// 3. USER MANAGEMENT (ADMIN FULL ACCESS; OPERATOR SCOPED NON-ADMIN/NON-OPERATOR)
// -------------------------------------------------------------

function getUserErrorStatus(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.startsWith('Operator tidak diizinkan') || msg.startsWith('Akses ditolak')) {
    return 403;
  }
  return 400;
}

apiRouter.get('/users', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  res.json(userService.getAllUsers({ roleName: req.userSession!.roleName }));
});

apiRouter.post('/users', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = userService.createUser(req.body, { roleName: req.userSession!.roleName });
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'CREATE_USER',
      'Users',
      `Membuat akun ${item.username}`,
      req.ip
    );
    res.json(item);
  } catch (err: unknown) {
    res.status(getUserErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/users/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const updated = userService.updateUser(id, req.body, { roleName: req.userSession!.roleName });
    const hasPasswordReset = Boolean(req.body?.password && String(req.body.password).trim() !== '');
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      hasPasswordReset ? 'RESET_USER_PASSWORD' : 'UPDATE_USER',
      'Users',
      hasPasswordReset ? `Reset kata sandi akun ID ${id}` : `Memperbarui akun ID ${id}`,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    res.status(getUserErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/users/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    userService.deleteUser(id, { roleName: req.userSession!.roleName });
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_USER', 'Users', `Menghapus akun ID ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(getUserErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/users/bulk-status', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const { userIds, isActive } = req.body;
    if (!Array.isArray(userIds) || userIds.length === 0) {
      res.status(400).json({ error: 'Daftar ID pengguna (userIds) wajib disertakan' });
      return;
    }
    const result = userService.bulkUpdateUserStatus(userIds, isActive ? 1 : 0, {
      roleName: req.userSession!.roleName
    });
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'BULK_USER_STATUS',
      'Users',
      `Mengubah status ${result.updatedCount} pengguna menjadi ${isActive ? 'Aktif' : 'Nonaktif'}`,
      req.ip
    );
    res.json(result);
  } catch (err: unknown) {
    res.status(getUserErrorStatus(err)).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// -------------------------------------------------------------
// 4. QUESTION BANKS, MONITORING, WORKFLOW & 5-TYPE QUESTIONS
// -------------------------------------------------------------

function parseBankFilters(req: Request): questionBankService.QuestionBankFilters {
  const filters: questionBankService.QuestionBankFilters = {};
  if (req.query.academicYearId) filters.academic_year_id = parseInt(String(req.query.academicYearId), 10);
  if (req.query.academic_year_id) filters.academic_year_id = parseInt(String(req.query.academic_year_id), 10);
  if (req.query.level && req.query.level !== 'all') filters.level = String(req.query.level);
  if (req.query.departmentId) filters.department_id = parseInt(String(req.query.departmentId), 10);
  if (req.query.department_id) filters.department_id = parseInt(String(req.query.department_id), 10);
  if (req.query.classId) filters.class_id = parseInt(String(req.query.classId), 10);
  if (req.query.class_id) filters.class_id = parseInt(String(req.query.class_id), 10);
  if (req.query.subjectId) filters.subject_id = parseInt(String(req.query.subjectId), 10);
  if (req.query.subject_id) filters.subject_id = parseInt(String(req.query.subject_id), 10);
  if (req.query.teacherId) filters.teacher_id = parseInt(String(req.query.teacherId), 10);
  if (req.query.teacher_id) filters.teacher_id = parseInt(String(req.query.teacher_id), 10);
  if (req.query.status && req.query.status !== 'all') filters.compilation_status = String(req.query.status);
  if (req.query.compilation_status && req.query.compilation_status !== 'all') {
    filters.compilation_status = String(req.query.compilation_status);
  }
  if (req.query.search) filters.search = String(req.query.search);
  if (req.query.onlyUnmapped === 'true') filters.onlyUnmapped = true;

  // Enforce teacher isolation: teachers can only view their own assigned question banks
  if (req.userSession?.roleName === 'guru') {
    filters.teacher_id = req.userSession.teacherId || -1;
  }
  return filters;
}

function assertBankAccess(bankId: number, req: Request, res: Response, mode: 'read' | 'write'): boolean {
  const role = req.userSession?.roleName;
  if (!role || !['admin', 'operator', 'guru'].includes(role)) {
    res.status(403).json({ error: 'Akses ditolak: Anda tidak memiliki hak akses Bank Soal.' });
    return false;
  }
  if (role === 'guru') {
    if (!questionBankService.canTeacherAccessBank(bankId, req.userSession?.teacherId)) {
      res.status(403).json({ error: 'Akses ditolak: Bank soal ini bukan bagian dari penugasan Anda.' });
      return false;
    }
    if (mode === 'write') {
      try {
        questionBankService.assertBankUnlockedForTeacher(bankId, 'guru');
      } catch (err: unknown) {
        res.status(403).json({ error: err instanceof Error ? err.message : String(err) });
        return false;
      }
    }
  }
  return true;
}

apiRouter.get('/question-banks', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  res.json(questionBankService.getAllQuestionBanks(parseBankFilters(req)));
});

apiRouter.get('/question-banks/monitoring', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const monitoring = questionBankService.getMonitoringDashboard(parseBankFilters(req));
    res.json(monitoring);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/question-banks/monitoring/export', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const buffer = importExportService.exportQuestionBankMonitoringToBuffer(parseBankFilters(req));
    sendSpreadsheetAttachment(res, buffer, `Monitoring_Penyusunan_Soal_TKA_${Date.now()}`, 'xlsx');
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/question-banks/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);
  const data = questionBankService.getQuestionBankById(id);
  if (!data) {
    res.status(404).json({ error: 'Bank soal tidak ditemukan' });
    return;
  }
  if (!assertBankAccess(id, req, res, 'read')) return;
  res.json(data);
});

apiRouter.post('/question-banks', requireRoles(['admin', 'guru', 'operator']), (req: Request, res: Response) => {
  try {
    const payload = { ...req.body };
    if (req.userSession?.roleName !== 'admin') {
      delete payload.target_questions;
    }
    const item = questionBankService.createQuestionBank(payload, {
      roleName: req.userSession?.roleName,
      teacherId: req.userSession?.teacherId
    });
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'CREATE_BANK',
      'BankSoal',
      `Membuat bank soal: ${item?.title || payload.title}`,
      req.ip
    );
    res.json(item);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.put('/question-banks/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!assertBankAccess(id, req, res, 'write')) return;
    const payload = { ...req.body };
    if (req.userSession?.roleName !== 'admin') {
      delete payload.target_questions;
    }
    const updated = questionBankService.updateQuestionBank(id, payload, {
      roleName: req.userSession?.roleName,
      teacherId: req.userSession?.teacherId
    });
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'UPDATE_BANK',
      'BankSoal',
      `Memperbarui pengelompokan/metadata bank soal ID: ${id}`,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.put('/question-banks/:id/target', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const targetQuestions = parseInt(String(req.body.targetQuestions ?? req.body.target_questions), 10);
    const updated = questionBankService.setQuestionBankTarget(id, targetQuestions);
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'SET_BANK_TARGET',
      'BankSoal',
      `Mengatur target soal bank #${id} menjadi ${targetQuestions} butir`,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/question-banks/:id/submit', requireRoles(['guru', 'admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!assertBankAccess(id, req, res, 'read')) return;
    const updated = questionBankService.submitBankForReview(
      id,
      req.userSession?.teacherId,
      req.userSession?.roleName
    );
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'SUBMIT_BANK_REVIEW',
      'BankSoal',
      `Mengirim penyusunan bank soal #${id} untuk diperiksa`,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.post('/question-banks/:id/approve', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!req.userSession?.userId) {
      res.status(401).json({ error: 'Autentikasi diperlukan' });
      return;
    }
    const updated = questionBankService.approveBankCompilation(id, req.userSession.userId, req.body?.notes);
    auditService.logAuditEvent(
      req.userSession.userId,
      'APPROVE_BANK_COMPILATION',
      'BankSoal',
      `Menyetujui penyusunan bank soal #${id} menjadi SELESAI`,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/question-banks/:id/revise', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!req.userSession?.userId) {
      res.status(401).json({ error: 'Autentikasi diperlukan' });
      return;
    }
    const notes = String(req.body?.notes || req.body?.revision_notes || '');
    const updated = questionBankService.requestBankRevision(id, req.userSession.userId, notes);
    auditService.logAuditEvent(
      req.userSession.userId,
      'REQUEST_BANK_REVISION',
      'BankSoal',
      `Mengembalikan bank soal #${id} untuk revisi: ${notes}`,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/question-banks/:id/reopen', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!req.userSession?.userId) {
      res.status(401).json({ error: 'Autentikasi diperlukan' });
      return;
    }
    const updated = questionBankService.reopenBankCompilation(id, req.userSession.userId, req.body?.notes);
    auditService.logAuditEvent(
      req.userSession.userId,
      'REOPEN_BANK_COMPILATION',
      'BankSoal',
      `Membuka kembali kunci penyusunan bank soal #${id}`,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/question-banks/:id/questions', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const bankId = parseInt(req.params.id, 10);
    if (!assertBankAccess(bankId, req, res, 'write')) return;
    const question = questionBankService.addQuestionToBank({ ...req.body, question_bank_id: bankId });
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'CREATE_QUESTION',
      'BankSoal',
      `Menambah butir soal #${question?.question_number} ke bank #${bankId}`,
      req.ip
    );
    res.json(question);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/question-banks/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!assertBankAccess(id, req, res, 'write')) return;
    questionBankService.deleteQuestionBank(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_BANK', 'BankSoal', `Menghapus bank soal ID: ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/questions/:id', requireRoles(['admin', 'guru', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const question = questionBankService.getQuestionById(id);
    if (!question) {
      res.status(404).json({ error: 'Butir soal tidak ditemukan' });
      return;
    }
    if (!assertBankAccess(question.question_bank_id, req, res, 'read')) return;
    res.json(question);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/questions/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = questionBankService.getQuestionById(id);
    if (!existing) {
      res.status(404).json({ error: 'Butir soal tidak ditemukan' });
      return;
    }
    if (!assertBankAccess(existing.question_bank_id, req, res, 'write')) return;
    const updated = questionBankService.updateQuestion(id, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_QUESTION', 'BankSoal', `Memperbarui butir soal ID: ${id}`, req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/questions/:id/duplicate', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = questionBankService.getQuestionById(id);
    if (!existing) {
      res.status(404).json({ error: 'Butir soal tidak ditemukan' });
      return;
    }
    if (!assertBankAccess(existing.question_bank_id, req, res, 'write')) return;
    const duplicated = questionBankService.duplicateQuestion(id);
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'DUPLICATE_QUESTION',
      'BankSoal',
      `Menduplikasi butir soal ID ${id} menjadi nomor #${duplicated?.question_number} di bank #${existing.question_bank_id}`,
      req.ip
    );
    res.status(201).json(duplicated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/question-banks/:id/print-manuscript', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!assertBankAccess(id, req, res, 'read')) return;
    const manuscript = importExportService.getQuestionBankPrintManuscript(id);
    res.json(manuscript);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/question-banks/:id/export/excel', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!assertBankAccess(id, req, res, 'read')) return;
    const buffer = importExportService.exportQuestionBankToExcelBuffer(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'EXPORT_BANK_EXCEL', 'BankSoal', `Ekspor Excel bank soal #${id}`, req.ip);
    sendSpreadsheetAttachment(res, buffer, `Bank_Soal_${id}_${Date.now()}`, 'xlsx');
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

apiRouter.get('/question-banks/:id/export/word', requireRoles(['admin', 'operator', 'guru']), async (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!assertBankAccess(id, req, res, 'read')) return;
    const includeAnswerKey = req.query.includeAnswerKey !== 'false';
    const includeDiscussion = req.query.includeDiscussion !== 'false';
    const buffer = await importExportService.exportQuestionBankToWordBuffer(id, { includeAnswerKey, includeDiscussion });
    auditService.logAuditEvent(req.userSession?.userId || null, 'EXPORT_BANK_WORD', 'BankSoal', `Ekspor Word (.docx) bank soal #${id}`, req.ip);
    res.setHeader('Content-Disposition', `attachment; filename="Naskah_Bank_Soal_${id}_${Date.now()}.docx"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.send(buffer);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/questions/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const existing = questionBankService.getQuestionById(id);
    if (!existing) {
      res.status(404).json({ error: 'Butir soal tidak ditemukan' });
      return;
    }
    if (!assertBankAccess(existing.question_bank_id, req, res, 'write')) return;
    questionBankService.deleteQuestion(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_QUESTION', 'BankSoal', `Menghapus butir soal ID: ${id}`, req.ip);
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// -------------------------------------------------------------
// 5. EXAM SCHEDULES & PROCTORING
// -------------------------------------------------------------

// --- EXAM PACKAGES (PAKET UJIAN) ---
apiRouter.get('/exam-packages', requireAuth, (_req: Request, res: Response) => {
  res.json(examScheduleService.getAllExamPackages());
});

apiRouter.post('/exam-packages', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const pkg = examScheduleService.createExamPackage(req.body) as any;
    auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_PACKAGE', 'Jadwal', `Membuat paket ujian: ${pkg.title}`, req.ip);
    res.json(pkg);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/exam-packages/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const updated = examScheduleService.updateExamPackage(id, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_PACKAGE', 'Jadwal', `Memperbarui paket ujian ID: ${id}`, req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/exam-packages/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const result = examScheduleService.deleteExamPackage(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'DELETE_PACKAGE', 'Jadwal', `Menghapus paket ujian ID: ${id}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

function sanitizeScheduleForStudent(s: Record<string, any>) {
  const { current_token: _omitted, ...safe } = s;
  return safe;
}

function assertScheduleTeacherAccess(scheduleId: number, req: Request, res: Response): boolean {
  if (req.userSession?.roleName === 'guru') {
    if (!examScheduleService.canTeacherAccessSchedule(scheduleId, req.userSession.teacherId)) {
      res.status(403).json({ error: 'Akses ditolak: Anda tidak berwenang mengakses data ujian guru lain.' });
      return false;
    }
  }
  return true;
}

apiRouter.get('/exam-schedules', requireAuth, (req: Request, res: Response) => {
  const role = req.userSession?.roleName;
  if (role === 'peserta') {
    if (!req.userSession?.studentId) {
      res.status(403).json({ error: 'Profil peserta didik tidak ditemukan' });
      return;
    }
    const exams = examScheduleService.getStudentAvailableExams(req.userSession.studentId) as Array<Record<string, any>>;
    res.json(exams.map(sanitizeScheduleForStudent));
    return;
  }

  const approvalStatus = req.query.approvalStatus as string | undefined;
  if (role === 'guru') {
    res.json(
      examScheduleService.getAllExamSchedules({
        approvalStatus,
        teacherId: req.userSession?.teacherId || -1
      })
    );
    return;
  }

  res.json(
    examScheduleService.getAllExamSchedules({
      approvalStatus
    })
  );
});

// --- TEACHER EXAM SCHEDULING & APPROVAL WORKFLOW ---
apiRouter.get('/teacher/subjects', requireRoles(['guru', 'admin']), (req: Request, res: Response) => {
  const teacherId = req.userSession?.teacherId || 1;
  res.json(examScheduleService.getTeacherSubjects(teacherId));
});

apiRouter.get('/teacher/schedules', requireRoles(['guru', 'admin']), (req: Request, res: Response) => {
  const teacherId = req.userSession?.teacherId || (req.query.teacherId ? parseInt(req.query.teacherId as string, 10) : undefined);
  res.json(examScheduleService.getAllExamSchedules({ teacherId }));
});

apiRouter.post('/teacher/schedules', requireRoles(['guru']), (req: Request, res: Response) => {
  try {
    const teacherId = req.userSession?.teacherId;
    if (!teacherId) {
      res.status(403).json({ error: 'Profil guru tidak ditemukan pada akun Anda' });
      return;
    }
    const schedule = examScheduleService.createTeacherSchedule(teacherId, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_TEACHER_SCHEDULE', 'Jadwal', `Guru membuat jadwal: ${schedule.title}`, req.ip);
    res.json(schedule);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses Ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.put('/teacher/schedules/:id', requireRoles(['guru']), (req: Request, res: Response) => {
  try {
    const teacherId = req.userSession?.teacherId;
    if (!teacherId) {
      res.status(403).json({ error: 'Profil guru tidak ditemukan' });
      return;
    }
    const scheduleId = parseInt(req.params.id, 10);
    const updated = examScheduleService.updateTeacherSchedule(teacherId, scheduleId, req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'UPDATE_TEACHER_SCHEDULE', 'Jadwal', `Guru memperbarui jadwal ID: ${scheduleId}`, req.ip);
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses Ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.post('/teacher/schedules/:id/submit', requireRoles(['guru']), (req: Request, res: Response) => {
  try {
    const teacherId = req.userSession?.teacherId;
    if (!teacherId) {
      res.status(403).json({ error: 'Profil guru tidak ditemukan' });
      return;
    }
    const scheduleId = parseInt(req.params.id, 10);
    const submitted = examScheduleService.submitScheduleForApproval(teacherId, scheduleId);
    auditService.logAuditEvent(req.userSession?.userId || null, 'SUBMIT_SCHEDULE_APPROVAL', 'Jadwal', `Mengajukan jadwal ID: ${scheduleId} untuk persetujuan`, req.ip);
    res.json(submitted);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses Ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.delete('/teacher/schedules/:id', requireRoles(['guru']), (req: Request, res: Response) => {
  try {
    const scheduleId = parseInt(req.params.id, 10);
    const result = examScheduleService.deleteExamSchedule(scheduleId, 'guru', req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses Ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.post('/admin/schedules/:id/approve', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const scheduleId = parseInt(req.params.id, 10);
    const approved = examScheduleService.approveSchedule(req.userSession?.userId || 1, scheduleId);
    auditService.logAuditEvent(req.userSession?.userId || null, 'APPROVE_SCHEDULE', 'Jadwal', `Menyetujui jadwal ujian ID: ${scheduleId}`, req.ip);
    res.json(approved);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/admin/schedules/:id/reject', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const scheduleId = parseInt(req.params.id, 10);
    const { reason } = req.body;
    if (!reason || !reason.trim()) {
      res.status(400).json({ error: 'Alasan penolakan / catatan revisi wajib diisi' });
      return;
    }
    const rejected = examScheduleService.rejectSchedule(req.userSession?.userId || 1, scheduleId, reason);
    auditService.logAuditEvent(req.userSession?.userId || null, 'REJECT_SCHEDULE', 'Jadwal', `Menolak jadwal ID: ${scheduleId}. Alasan: ${reason}`, req.ip);
    res.json(rejected);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/exam-schedules/check-conflict', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const clashes = examScheduleService.detectScheduleClashes(req.body);
    res.json({ clashes, hasClash: clashes.length > 0 });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/exam-schedules/:id', requireAuth, (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);
  const role = req.userSession?.roleName;

  if (role === 'peserta') {
    const studentId = req.userSession?.studentId;
    if (!studentId) {
      res.status(403).json({ error: 'Profil peserta tidak ditemukan' });
      return;
    }
    const allowedExams = examScheduleService.getStudentAvailableExams(studentId) as Array<Record<string, any>>;
    const matched = allowedExams.find((es) => Number(es.id) === id);
    if (!matched) {
      res.status(403).json({ error: 'Akses ditolak: Jadwal ujian ini tidak tersedia untuk kelas Anda.' });
      return;
    }
    res.json(sanitizeScheduleForStudent(matched));
    return;
  }

  const sched = examScheduleService.getExamScheduleById(id);
  if (!sched) {
    res.status(404).json({ error: 'Jadwal ujian tidak ditemukan' });
    return;
  }
  if (!assertScheduleTeacherAccess(id, req, res)) return;
  res.json(sched);
});

apiRouter.post('/exam-schedules', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const sched = examScheduleService.createExamSchedule(req.body);
    auditService.logAuditEvent(req.userSession?.userId || null, 'CREATE_SCHEDULE', 'Jadwal', `Membuat jadwal: ${sched.title}`, req.ip);
    res.json(sched);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/exam-schedules/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const updated = examScheduleService.updateExamSchedule(id, req.body, req.userSession?.roleName, req.userSession?.userId);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/exam-schedules/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const result = examScheduleService.deleteExamSchedule(id, req.userSession?.roleName, req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/exam-schedules/:id/refresh-token', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const token = examScheduleService.refreshToken(id);
    auditService.logAuditEvent(req.userSession?.userId || null, 'REFRESH_TOKEN', 'Jadwal', `Token baru dirilis: ${token}`, req.ip);
    res.json({ success: true, token });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/exam-schedules/:id/toggle', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const updated = examScheduleService.toggleScheduleActive(id, req.body.isActive);
    auditService.logAuditEvent(req.userSession?.userId || null, 'TOGGLE_SCHEDULE', 'Jadwal', `Mengubah status aktif jadwal ID: ${id}`, req.ip);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/exam-schedules/:id/proctor-monitor', requireRoles(['admin', 'operator', 'pengawas', 'guru']), (req: Request, res: Response) => {
  const id = parseInt(req.params.id, 10);
  if (!assertScheduleTeacherAccess(id, req, res)) return;
  res.json(examScheduleService.getProctorLiveMonitor(id));
});

// -------------------------------------------------------------
// 6. CBT ENGINE: EXAM EXECUTION & AUTOSAVE
// -------------------------------------------------------------

apiRouter.post('/cbt/start', requireAuth, (req: Request, res: Response) => {
  const { scheduleId, tokenInput, deviceFingerprint, sessionToken } = req.body;
  const studentId = req.userSession?.studentId;

  if (!studentId) {
    res.status(403).json({ error: 'Hanya peserta didik yang dapat memulai sesi pengerjaan ujian' });
    return;
  }

  const cbtRateKey = `${studentId}`;
  if (failedCbtTokenTracker.isLimited(cbtRateKey)) {
    res.status(429).json({
      error: 'Terlalu banyak percobaan token ujian gagal. Hubungi pengawas ruang Anda.'
    });
    return;
  }

  try {
    const sessionData = cbtEngineService.startOrResumeExamSession(
      scheduleId,
      studentId,
      tokenInput,
      {
        ip: req.ip,
        userAgent: req.headers['user-agent'],
        deviceFingerprint,
        sessionToken
      }
    );

    failedCbtTokenTracker.reset(cbtRateKey);
    res.json(sessionData);
  } catch (err: unknown) {
    failedCbtTokenTracker.recordFailure(cbtRateKey);
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/cbt/session/:id', requireAuth, (req: Request, res: Response) => {
  try {
    const sessionId = parseInt(req.params.id, 10);
    const role = req.userSession?.roleName;
    let actorStudentId: number | undefined;
    if (role === 'peserta') {
      if (!req.userSession?.studentId) {
        res.status(403).json({ error: 'Akses ditolak: Profil peserta tidak ditemukan' });
        return;
      }
      actorStudentId = req.userSession.studentId;
    } else if (!['admin', 'operator', 'pengawas'].includes(role || '')) {
      res.status(403).json({ error: 'Akses ditolak: Anda tidak berwenang membaca sesi ujian peserta' });
      return;
    }
    const sessionData = cbtEngineService.getSessionExamData(sessionId, undefined, actorStudentId);
    res.json(sessionData);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.post('/cbt/session/sync-timer', requireAuth, (req: Request, res: Response) => {
  try {
    const { sessionId, sessionToken, isTabActive } = req.body;
    const studentId = req.userSession?.studentId;
    if (!studentId) {
      res.status(403).json({ error: 'Autentikasi peserta diperlukan' });
      return;
    }
    const syncData = cbtEngineService.syncTimerAndHeartbeat(sessionId, studentId, {
      ip: req.ip,
      sessionToken,
      isTabActive
    });
    res.json(syncData);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.post('/cbt/session/log-violation', requireAuth, (req: Request, res: Response) => {
  try {
    const { sessionId, eventType, severity, details } = req.body;
    const studentId = req.userSession?.studentId;
    if (!studentId) {
      res.status(403).json({ error: 'Autentikasi peserta diperlukan' });
      return;
    }
    const result = cbtEngineService.logViolationEvent(
      sessionId,
      studentId,
      eventType || 'TAB_SWITCH',
      severity || 'WARNING',
      details || 'Aktivitas tidak diizinkan terdeteksi',
      req.ip
    );
    res.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.post('/cbt/answer', requireAuth, (req: Request, res: Response) => {
  try {
    const studentId = req.userSession?.studentId;
    if (!studentId) {
      res.status(403).json({ error: 'Akses ditolak: Hanya peserta didik yang dapat menyimpan jawaban ujian' });
      return;
    }
    const { sessionId, questionId, studentAnswer, isDoubtful, answerVersion, idempotencyKey } = req.body;
    const result = cbtEngineService.saveStudentAnswer(
      sessionId,
      questionId,
      studentAnswer,
      isDoubtful ?? false,
      {
        clientIp: req.ip,
        answerVersion,
        idempotencyKey,
        studentId
      }
    );
    res.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.post('/cbt/log-event', requireAuth, (req: Request, res: Response) => {
  try {
    const studentId = req.userSession?.studentId;
    if (!studentId) {
      res.status(403).json({ error: 'Akses ditolak: Autentikasi peserta diperlukan' });
      return;
    }
    const { sessionId, eventType, details } = req.body;
    if (sessionId) {
      const db = getDatabase();
      const ses = db.prepare('SELECT student_id FROM exam_sessions WHERE id = ?').get(sessionId) as { student_id: number } | undefined;
      if (!ses || Number(ses.student_id) !== Number(studentId)) {
        res.status(403).json({ error: 'Akses ditolak: Anda tidak berhak mencatat event pada sesi peserta lain' });
        return;
      }
    }
    auditService.logExamEvent(sessionId, studentId, eventType, details, req.ip);
    res.json({ success: true });
  } catch {
    res.status(400).json({ error: 'Gagal mencatat log' });
  }
});

apiRouter.post('/cbt/finish', requireAuth, (req: Request, res: Response) => {
  try {
    const studentId = req.userSession?.studentId;
    if (!studentId) {
      res.status(403).json({ error: 'Akses ditolak: Hanya peserta didik yang dapat menyelesaikan ujian ini' });
      return;
    }
    const { sessionId } = req.body;
    const result = cbtEngineService.finalizeExamSession(sessionId, false, false, studentId);
    res.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.post('/cbt/proctor/add-time', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const { sessionId, extraMinutes } = req.body;
    const result = cbtEngineService.proctorAddExtraTime(sessionId, extraMinutes || 5);
    auditService.logAuditEvent(req.userSession?.userId || null, 'PROCTOR_ADD_TIME', 'Pengawas', `Menambah ${extraMinutes || 5} menit pada sesi #${sessionId}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/cbt/proctor/unlock', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const { sessionId } = req.body;
    const result = cbtEngineService.proctorUnlockSession(sessionId);
    auditService.logAuditEvent(req.userSession?.userId || null, 'PROCTOR_UNLOCK', 'Pengawas', `Membuka kunci sesi #${sessionId}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/cbt/proctor/force-submit', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const { sessionId } = req.body;
    const result = cbtEngineService.proctorForceSubmit(sessionId);
    auditService.logAuditEvent(req.userSession?.userId || null, 'PROCTOR_FORCE_SUBMIT', 'Pengawas', `Mengakhiri paksa sesi #${sessionId}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/cbt/proctor/violations/:scheduleId', requireRoles(['admin', 'operator', 'pengawas', 'guru']), (req: Request, res: Response) => {
  try {
    const scheduleId = parseInt(req.params.scheduleId, 10);
    if (!assertScheduleTeacherAccess(scheduleId, req, res)) return;
    const violations = cbtEngineService.getExamViolations(scheduleId);
    res.json(violations);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/proctor/reset-session', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const { sessionId, action, extraMinutes } = req.body;
    const result = cbtEngineService.resetProctorSession(sessionId, action, extraMinutes);
    auditService.logAuditEvent(req.userSession?.userId || null, 'PROCTOR_RESET_SESSION', 'Pengawas', `Aksi pengawas (${action}) pada sesi #${sessionId}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// -------------------------------------------------------------
// 7. SCORING & REPORTS
// -------------------------------------------------------------

apiRouter.get('/grading/essay/:scheduleId', requireRoles(['admin', 'guru']), (req: Request, res: Response) => {
  try {
    const scheduleId = parseInt(req.params.scheduleId, 10);
    if (!assertScheduleTeacherAccess(scheduleId, req, res)) return;
    res.json(scoringService.getEssayAnswersForGrading(scheduleId));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/grading/essay', requireRoles(['admin', 'guru']), (req: Request, res: Response) => {
  try {
    const { answerId, awardedScore } = req.body;
    const result = scoringService.gradeEssayAnswer(answerId, awardedScore, {
      roleName: req.userSession?.roleName,
      teacherId: req.userSession?.teacherId
    });
    auditService.logAuditEvent(req.userSession?.userId || null, 'GRADE_ESSAY', 'Penilaian', `Menilai jawaban esai #${answerId} dengan skor ${awardedScore}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.startsWith('Akses Ditolak') ? 403 : 400).json({ error: msg });
  }
});

apiRouter.get('/reports/item-analysis/:scheduleId', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  const scheduleId = parseInt(req.params.scheduleId, 10);
  if (!assertScheduleTeacherAccess(scheduleId, req, res)) return;
  res.json(scoringService.getItemAnalysis(scheduleId));
});

// -------------------------------------------------------------
// 8. AUDIT & BACKUP
// -------------------------------------------------------------

apiRouter.get('/audit/logs', requireRoles(['admin']), (req: Request, res: Response) => {
  res.json(auditService.getAuditLogs());
});

apiRouter.post('/backup/export', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const notes = req.body?.notes || req.body?.description || '';
    const backup = backupService.createDatabaseBackup(req.userSession?.userId, notes ? String(notes) : undefined);
    res.json(backup);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/backup/restore', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const { jsonContent } = req.body;
    const result = backupService.restoreDatabaseBackup(jsonContent, req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/backup/history', requireRoles(['admin']), (req: Request, res: Response) => {
  res.json(backupService.getBackupHistory());
});

apiRouter.get('/backup/:id/download', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { filename, filePath } = backupService.getBackupFile(id);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/json');
    res.sendFile(filePath);
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/backup/:id', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const result = backupService.deleteBackup(id, req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/backup/bulk-delete', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ error: 'Daftar ID cadangan (ids) wajib disertakan' });
      return;
    }
    const result = backupService.deleteBackupsBatch(ids, req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// -------------------------------------------------------------
// 9. IMPORT/EXPORT & DOCUMENTATION ENGINE
// -------------------------------------------------------------

apiRouter.get('/templates/students/excel', requireRoles(['admin', 'operator']), (_req: Request, res: Response) => {
  try {
    const buffer = importExportService.generateStudentImportTemplate();
    sendSpreadsheetAttachment(res, buffer, 'Template_Import_Siswa_CBT', 'xlsx');
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/import/students/preview', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const { base64Data, filename, mode } = req.body || {};
    if (!base64Data) {
      res.status(400).json({ error: 'Data berkas (base64) wajib disertakan' });
      return;
    }
    const buffer = decodeBase64SpreadsheetUpload(String(base64Data), importExportService.MAX_STUDENT_IMPORT_BYTES);
    const importMode: importExportService.StudentImportMode =
      mode === 'UPSERT_EXISTING' ? 'UPSERT_EXISTING' : 'CREATE_ONLY';
    const preview = importExportService.previewStudentImportFromBuffer(
      buffer,
      String(filename || 'students.xlsx'),
      importMode
    );
    res.json(preview);
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

apiRouter.post('/import/students/commit', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const { base64Data, filename, mode, idempotencyKey } = req.body || {};
    if (!base64Data) {
      res.status(400).json({ error: 'Data berkas (base64) wajib disertakan' });
      return;
    }
    const buffer = decodeBase64SpreadsheetUpload(String(base64Data), importExportService.MAX_STUDENT_IMPORT_BYTES);
    const importMode: importExportService.StudentImportMode =
      mode === 'UPSERT_EXISTING' ? 'UPSERT_EXISTING' : 'CREATE_ONLY';
    const preview = importExportService.previewStudentImportFromBuffer(
      buffer,
      String(filename || 'students.xlsx'),
      importMode
    );
    const result = importExportService.commitStudentImport(preview, {
      mode: importMode,
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      actorUserId: req.userSession?.userId || null
    });
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'IMPORT_STUDENTS_COMMIT',
      'Siswa',
      `Impor siswa (${importMode}): +${result.imported} baru, ~${result.updated ?? 0} diperbarui, ${result.skipped} dilewati, ${result.failed ?? 0} gagal`,
      req.ip
    );
    res.json({
      ...result,
      errorReportCsv: result.errorRows && result.errorRows.length > 0
        ? importExportService.formatStudentImportErrorsCsv(result.errorRows)
        : null
    });
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

apiRouter.post('/import/students', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const { base64Data, filename, mode, idempotencyKey } = req.body || {};
    if (!base64Data) {
      res.status(400).json({ error: 'Data berkas (base64) wajib disertakan' });
      return;
    }
    const buffer = decodeBase64SpreadsheetUpload(String(base64Data), importExportService.MAX_STUDENT_IMPORT_BYTES);
    const importMode: importExportService.StudentImportMode =
      mode === 'UPSERT_EXISTING' ? 'UPSERT_EXISTING' : 'CREATE_ONLY';
    const result = importExportService.importStudentsFromBuffer(buffer, {
      filename: filename ? String(filename) : 'students.xlsx',
      mode: importMode,
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined,
      actorUserId: req.userSession?.userId || null
    });
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'IMPORT_STUDENTS',
      'Siswa',
      `Impor ${result.imported} peserta didik (${result.updated ?? 0} diperbarui, ${result.failed ?? 0} ditolak)`,
      req.ip
    );
    res.json({
      ...result,
      errorReportCsv: result.errorRows && result.errorRows.length > 0
        ? importExportService.formatStudentImportErrorsCsv(result.errorRows)
        : null
    });
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

apiRouter.get('/export/students', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const buffer = importExportService.exportStudentsToBuffer(format);
    sendSpreadsheetAttachment(res, buffer, `Data_Siswa_TKA_SMK_${Date.now()}`, format);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

function checkBankTeacherAuth(bankId: number, req: Request, requireUnlocked: boolean = false): { allowed: boolean; error?: string } {
  const role = req.userSession?.roleName;
  if (role === 'admin' || role === 'operator') return { allowed: true };
  if (role === 'guru') {
    if (!questionBankService.canTeacherAccessBank(bankId, req.userSession?.teacherId)) {
      return { allowed: false, error: 'Akses ditolak: Anda tidak memiliki wewenang untuk bank soal ini.' };
    }
    if (requireUnlocked) {
      try {
        questionBankService.assertBankUnlockedForTeacher(bankId, 'guru');
      } catch (err: unknown) {
        return { allowed: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
    return { allowed: true };
  }
  return { allowed: false, error: 'Akses ditolak.' };
}

apiRouter.get('/templates/question-bank/excel', requireRoles(['admin', 'guru', 'operator']), (_req: Request, res: Response) => {
  try {
    const buffer = importExportService.generateQuestionBankExcelTemplate();
    sendSpreadsheetAttachment(res, buffer, 'Template_Bank_Soal_TKA_SMK', 'xlsx');
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/templates/question-bank/word', requireRoles(['admin', 'guru', 'operator']), async (_req: Request, res: Response) => {
  try {
    const buffer = await importExportService.generateQuestionBankWordTemplate();
    const filename = 'Template_Bank_Soal_TKA_SMK.docx';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.send(buffer);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/import/question-bank/:bankId/preview', requireRoles(['admin', 'guru', 'operator']), async (req: Request, res: Response) => {
  try {
    const bankId = parseInt(req.params.bankId, 10);
    const auth = checkBankTeacherAuth(bankId, req, false);
    if (!auth.allowed) {
      res.status(403).json({ error: auth.error || 'Akses ditolak' });
      return;
    }
    const { base64Data, filename } = req.body || {};
    if (!base64Data) {
      res.status(400).json({ error: 'Data berkas (base64) wajib disertakan' });
      return;
    }
    const rawFilename = String(filename || 'soal.xlsx');
    const isWord = /\.docx$/i.test(rawFilename);
    const maxBytes = isWord ? SPREADSHEET_LIMITS.ABSOLUTE_MAX_UPLOAD_BYTES : SPREADSHEET_LIMITS.MAX_UPLOAD_BYTES;
    const buffer = decodeBase64SpreadsheetUpload(String(base64Data), maxBytes);
    const preview = await importExportService.previewQuestionImport(buffer, rawFilename);
    res.json(preview);
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

apiRouter.post('/import/question-bank/:bankId/confirm', requireRoles(['admin', 'guru', 'operator']), (req: Request, res: Response) => {
  try {
    const bankId = parseInt(req.params.bankId, 10);
    const auth = checkBankTeacherAuth(bankId, req, true);
    if (!auth.allowed) {
      res.status(403).json({ error: auth.error || 'Akses ditolak' });
      return;
    }
    const { questions } = req.body;
    if (!Array.isArray(questions) || questions.length === 0) {
      res.status(400).json({ error: 'Daftar butir soal yang telah diverifikasi wajib disertakan' });
      return;
    }
    const result = importExportService.importParsedQuestionsToBank(bankId, questions);
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'IMPORT_QUESTIONS_CONFIRM',
      'BankSoal',
      `Konfirmasi impor: ${result.imported} butir soal dimasukkan ke bank #${bankId}`,
      req.ip
    );
    res.json(result);
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

apiRouter.post('/import/question-bank/:bankId', requireRoles(['admin', 'guru', 'operator']), (req: Request, res: Response) => {
  try {
    const bankId = parseInt(req.params.bankId, 10);
    const auth = checkBankTeacherAuth(bankId, req, true);
    if (!auth.allowed) {
      res.status(403).json({ error: auth.error || 'Akses ditolak' });
      return;
    }
    const { base64Data, filename } = req.body || {};
    if (!base64Data) {
      res.status(400).json({ error: 'Data berkas (base64) wajib disertakan' });
      return;
    }
    const buffer = decodeBase64SpreadsheetUpload(String(base64Data), SPREADSHEET_LIMITS.MAX_UPLOAD_BYTES);
    const result = importExportService.importQuestionBankFromBuffer(bankId, buffer, filename ? String(filename) : 'import.xlsx');
    auditService.logAuditEvent(req.userSession?.userId || null, 'IMPORT_QUESTIONS', 'BankSoal', `Impor ${result.imported} butir soal ke bank #${bankId}`, req.ip);
    res.json(result);
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

apiRouter.get('/export/results/:scheduleId', requireRoles(['admin', 'operator', 'guru', 'pengawas']), (req: Request, res: Response) => {
  try {
    const scheduleId = parseInt(req.params.scheduleId, 10);
    if (!assertScheduleTeacherAccess(scheduleId, req, res)) return;
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const buffer = importExportService.exportExamResultsToBuffer(scheduleId, format);
    sendSpreadsheetAttachment(res, buffer, `Rekap_Nilai_TKA_Jadwal_${scheduleId}_${Date.now()}`, format);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/print/student-cards', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const scheduleId = req.query.scheduleId ? parseInt(req.query.scheduleId as string, 10) : undefined;
    const classId = req.query.classId ? parseInt(req.query.classId as string, 10) : undefined;
    const studentId = req.query.studentId ? parseInt(req.query.studentId as string, 10) : undefined;
    const departmentId = req.query.departmentId ? parseInt(req.query.departmentId as string, 10) : undefined;

    const cards = importExportService.generateStudentCardsData({
      scheduleId,
      classId,
      studentId,
      departmentId
    });
    res.json(cards);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/print/attendance-list/:scheduleId', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const scheduleId = parseInt(req.params.scheduleId, 10);
    const roomId = req.query.roomId ? parseInt(String(req.query.roomId), 10) : undefined;
    const attendance = importExportService.generateAttendanceListData(scheduleId, Number.isFinite(roomId) ? roomId : undefined);
    res.json(attendance);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/print/room-supervisors', requireRoles(['admin', 'operator', 'pengawas']), (_req: Request, res: Response) => {
  try {
    res.json(importExportService.generateRoomSupervisorRosterData());
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/print/exam-execution-summary', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const scheduleId = req.query.scheduleId ? parseInt(String(req.query.scheduleId), 10) : undefined;
    res.json(importExportService.generateExamExecutionSummaryData(Number.isFinite(scheduleId) ? scheduleId : undefined));
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// -------------------------------------------------------------
// 10. SYSTEM RESET & EXAM PREPARATION
// -------------------------------------------------------------

apiRouter.get('/system/stats', requireRoles(['admin', 'operator']), (_req: Request, res: Response) => {
  try {
    const stats = resetService.getSystemStats();
    res.json(stats);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/system/reset/preview', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const resetType = String(req.query.resetType || req.query.type || '');
    if (!resetType) {
      res.status(400).json({ error: 'Parameter resetType wajib disertakan untuk preview reset.' });
      return;
    }
    const preview = resetService.getResetPreview(resetType, req.userSession?.userId);
    res.json(preview);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/system/reset', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const confirmationText = req.body.confirmationText || req.body.confirmation || '';
    const resetType = req.body.resetType || req.body.type || '';
    const idempotencyKey =
      req.body.idempotencyKey ||
      (typeof req.headers['x-idempotency-key'] === 'string' ? req.headers['x-idempotency-key'] : undefined);
    if (!req.userSession) {
      res.status(401).json({ error: 'Autentikasi admin diperlukan' });
      return;
    }
    const result = resetService.executeSystemReset({
      userId: req.userSession.userId,
      roleName: req.userSession.roleName,
      confirmationText: String(confirmationText),
      resetType: String(resetType),
      ipAddress: req.ip,
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : undefined
    });
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// -------------------------------------------------------------
// 11. DAPODIK WEB SERVICE INTEGRATION (PHASE 7.2 — CONFIG & PROBE)
// -------------------------------------------------------------

apiRouter.get('/dapodik/config', requireRoles(['admin', 'operator']), (_req: Request, res: Response) => {
  try {
    res.json(dapodikProbeService.getDapodikConfig());
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/dapodik/config', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const updated = dapodikProbeService.saveDapodikConfig(
      {
        host: req.body?.host,
        port: req.body?.port,
        npsn: req.body?.npsn,
        semesterCode: req.body?.semesterCode,
        dapodikVersion: req.body?.dapodikVersion,
        appName: req.body?.appName,
        token: req.body?.token
      },
      req.userSession?.userId || null,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/dapodik/test-connection', requireRoles(['admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const result = await dapodikProbeService.testDapodikConnection(req.userSession?.userId || null, req.ip);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/dapodik/probe-contract', requireRoles(['admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const report = await dapodikProbeService.probeDapodikContract(req.userSession?.userId || null, req.ip);
    res.json(report);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg.includes('sedang berjalan') ? 409 : 400).json({ error: msg });
  }
});

apiRouter.get('/dapodik/logs', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 50;
    res.json(dapodikProbeService.getDapodikSyncLogs(limit));
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Phase 7.3 — Read-only Dapodik Schema & Identity Mapping Readiness Summary
apiRouter.get('/dapodik/schema-status', requireRoles(['admin', 'operator']), (_req: Request, res: Response) => {
  try {
    res.json(dapodikIdentityService.getDapodikSchemaReadinessSummary());
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Phase 7.4 — Dapodik Sync Engine (Dry-Run Preview, Atomic Apply, Mapping Resolution & Reference Isolation)
const handleDapodikSyncError = (res: Response, err: unknown) => {
  if (err instanceof dapodikSyncService.DapodikSyncError) {
    res.status(err.httpStatus).json({ error: err.message, code: err.code });
    return;
  }
  res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
};

apiRouter.post('/dapodik/sync/preview', requireRoles(['admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const result = await dapodikSyncService.previewDapodikSync(
      req.body?.entityType,
      req.userSession?.userId || null,
      req.ip,
      req.body?.semesterCode || null
    );
    res.json(result);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

apiRouter.post('/dapodik/sync/apply', requireRoles(['admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const result = await dapodikSyncService.applyDapodikSync(
      req.body?.entityType,
      req.userSession?.userId || null,
      {
        ipAddress: req.ip,
        createAutoBackup: req.body?.createAutoBackup !== false,
        semesterCode: req.body?.semesterCode || null
      }
    );
    res.json(result);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

// Phase 7.8 — Full Multi-Entity Atomic Preview, Apply & RAM-Only One-Time Initial Credentials
apiRouter.post('/dapodik/sync/preview-all', requireRoles(['admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const result = await dapodikSyncService.previewAllDapodikEntities(req.userSession?.userId || null, {
      ipAddress: req.ip,
      semesterCode: req.body?.semesterCode || null,
      includeSubjectReferences: Boolean(req.body?.includeSubjectReferences)
    });
    res.json(result);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

apiRouter.post('/dapodik/sync/apply-all', requireRoles(['admin', 'operator']), async (req: Request, res: Response) => {
  try {
    const result = await dapodikSyncService.applyAllDapodikEntities(req.userSession?.userId || null, {
      ipAddress: req.ip,
      createAutoBackup: req.body?.createAutoBackup !== false,
      semesterCode: req.body?.semesterCode || null,
      includeSubjectReferences: Boolean(req.body?.includeSubjectReferences)
    });
    res.json(result);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

apiRouter.post(
  '/dapodik/credentials/:batchToken/consume',
  requireRoles(['admin', 'operator']),
  (req: Request, res: Response) => {
    try {
      const consumed = consumeOneTimeCredentialBatch(String(req.params.batchToken || ''));
      if (!consumed) {
        res.status(410).json({
          error:
            'Kredensial awal sudah pernah diunduh atau telah kedaluwarsa (berkas hanya dapat diunduh satu kali demi keamanan). Gunakan Reset Kata Sandi di Manajemen Akun jika diperlukan.',
          code: 'CREDENTIAL_BATCH_EXPIRED_OR_CONSUMED'
        });
        return;
      }

      auditService.logAuditEvent(
        req.userSession?.userId || null,
        'EXPORT_DAPODIK_INITIAL_CREDENTIALS',
        'Dapodik',
        `Mengunduh berkas kredensial awal 1x pakai untuk ${consumed.meta.count} akun baru (${consumed.meta.studentCount} siswa, ${consumed.meta.teacherCount} guru).`,
        req.ip
      );

      res.json({
        meta: consumed.meta,
        records: consumed.records,
        csv: formatCredentialsAsCsv(consumed.records)
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  }
);

apiRouter.get('/dapodik/mappings', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const rows = dapodikSyncService.listDapodikMappings({
      entityType: req.query.entityType ? String(req.query.entityType) : undefined,
      mappingStatus: req.query.mappingStatus ? String(req.query.mappingStatus) : undefined,
      limit: req.query.limit ? parseInt(String(req.query.limit), 10) : 100
    });
    res.json(rows);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

apiRouter.post('/dapodik/mappings/resolve', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const updated = dapodikSyncService.resolveDapodikMappingManually(
      {
        entityType: req.body?.entityType,
        dapodikId: req.body?.dapodikId,
        action: req.body?.action,
        localId: req.body?.localId
      },
      req.userSession?.userId || null,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

apiRouter.get('/dapodik/pending-accounts', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const rows = dapodikSyncService.listPendingManualAccounts({
      entityType: req.query.entityType ? String(req.query.entityType) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      limit: req.query.limit ? parseInt(String(req.query.limit), 10) : 100
    });
    res.json(rows);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

apiRouter.get('/dapodik/subject-references', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const rows = dapodikSyncService.listSubjectReferences({
      onlyActiveInSchool: req.query.onlyActive === 'true' || req.query.onlyActive === '1',
      search: req.query.search ? String(req.query.search) : undefined,
      limit: req.query.limit ? parseInt(String(req.query.limit), 10) : 100
    });
    res.json(rows);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

apiRouter.post('/dapodik/subject-references/map', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const updated = dapodikSyncService.mapSubjectReferenceToLocal(
      req.body?.dapodikSubjectId,
      req.body?.localSubjectId ?? null,
      req.userSession?.userId || null,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    handleDapodikSyncError(res, err);
  }
});

// -------------------------------------------------------------
// 12. PHASE 9 — EKSTRAKURIKULER, SESI, RUANG, PENEMPATAN, NOMOR PESERTA,
//     PENGUMUMAN, REKAP NILAI & SETTING RAPOR
// -------------------------------------------------------------

// --- EKSTRAKURIKULER ---
apiRouter.get('/extracurriculars', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const ayId = req.query.academicYearId ? parseInt(String(req.query.academicYearId), 10) : undefined;
    res.json(schoolModulesService.getAllExtracurriculars(Number.isFinite(ayId) ? ayId : undefined));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/extracurriculars', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = schoolModulesService.createExtracurricular(req.body, req.userSession?.userId);
    res.status(201).json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/extracurriculars/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = schoolModulesService.updateExtracurricular(id, req.body, req.userSession?.userId);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/extracurriculars/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(schoolModulesService.deleteExtracurricular(id, req.userSession?.userId));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/extracurriculars/:id/members', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const ayId = req.query.academicYearId ? parseInt(String(req.query.academicYearId), 10) : undefined;
    res.json(schoolModulesService.getExtracurricularMembers(id, Number.isFinite(ayId) ? ayId : undefined));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/extracurriculars/:id/members', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const member = schoolModulesService.upsertExtracurricularMember(
      {
        extracurricular_id: id,
        student_id: parseInt(String(req.body?.student_id), 10),
        academic_year_id: req.body?.academic_year_id ? parseInt(String(req.body.academic_year_id), 10) : undefined,
        predicate: req.body?.predicate,
        notes: req.body?.notes
      },
      req.userSession?.userId
    );
    res.status(201).json(member);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/extracurriculars/members/:memberId', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const memberId = parseInt(req.params.memberId, 10);
    res.json(schoolModulesService.removeExtracurricularMember(memberId, req.userSession?.userId));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- MASTER SESI UJIAN ---
apiRouter.get('/exam-time-sessions', requireRoles(['admin', 'operator', 'pengawas']), (_req: Request, res: Response) => {
  res.json(examOperationsService.getAllExamTimeSessions());
});

apiRouter.post('/exam-time-sessions', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = examOperationsService.createExamTimeSession(req.body, req.userSession?.userId);
    res.status(201).json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/exam-time-sessions/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = examOperationsService.updateExamTimeSession(id, req.body, req.userSession?.userId);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/exam-time-sessions/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(examOperationsService.deleteExamTimeSession(id, req.userSession?.userId));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- MASTER RUANG UJIAN ---
apiRouter.get('/exam-rooms', requireRoles(['admin', 'operator', 'pengawas']), (_req: Request, res: Response) => {
  res.json(examOperationsService.getAllExamRooms());
});

apiRouter.post('/exam-rooms', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = examOperationsService.createExamRoom(req.body, req.userSession?.userId);
    res.status(201).json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/exam-rooms/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = examOperationsService.updateExamRoom(id, req.body, req.userSession?.userId);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/exam-rooms/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(examOperationsService.deleteExamRoom(id, req.userSession?.userId));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- ATUR RUANG / SESI & NOMOR PESERTA ---
apiRouter.get('/exam-assignments', requireRoles(['admin', 'operator', 'pengawas']), (req: Request, res: Response) => {
  try {
    const parseOptInt = (v: unknown) => {
      if (!v) return undefined;
      const n = parseInt(String(v), 10);
      return Number.isFinite(n) ? n : undefined;
    };
    const data = examOperationsService.getParticipantAssignments({
      academicYearId: parseOptInt(req.query.academicYearId),
      classId: parseOptInt(req.query.classId),
      departmentId: parseOptInt(req.query.departmentId),
      roomId: parseOptInt(req.query.roomId),
      sessionId: parseOptInt(req.query.sessionId),
      search: req.query.search ? String(req.query.search) : undefined,
      onlyUnassigned: req.query.onlyUnassigned === 'true' || req.query.onlyUnassigned === '1'
    });
    res.json(data);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/exam-assignments/student/:studentId', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const studentId = parseInt(req.params.studentId, 10);
    const item = examOperationsService.upsertSingleParticipantAssignment(
      {
        student_id: studentId,
        academic_year_id: req.body?.academic_year_id ? parseInt(String(req.body.academic_year_id), 10) : undefined,
        exam_room_id: req.body?.exam_room_id,
        exam_time_session_id: req.body?.exam_time_session_id,
        participant_number: req.body?.participant_number,
        seat_number: req.body?.seat_number
      },
      req.userSession?.userId
    );
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/exam-assignments/auto-allocate', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const result = examOperationsService.autoAllocateRoomAndSession(req.body || {}, req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/exam-assignments/clear', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const result = examOperationsService.clearRoomSessionAllocations(req.body || {}, req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/exam-assignments/generate-numbers', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const result = examOperationsService.generateBatchParticipantNumbers(req.body || {}, req.userSession?.userId);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- PENGUMUMAN UJIAN ---
apiRouter.get('/announcements/active', requireAuth, (req: Request, res: Response) => {
  const roleName = req.userSession?.roleName || 'ALL';
  res.json(examOperationsService.getActiveAnnouncementsForRole(roleName));
});

apiRouter.get('/announcements', requireRoles(['admin', 'operator']), (_req: Request, res: Response) => {
  res.json(examOperationsService.getAllAnnouncements());
});

apiRouter.post('/announcements', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const item = examOperationsService.createAnnouncement(req.body, req.userSession?.userId);
    res.status(201).json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/announcements/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const item = examOperationsService.updateAnnouncement(id, req.body, req.userSession?.userId);
    res.json(item);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.delete('/announcements/:id', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(examOperationsService.deleteAnnouncement(id, req.userSession?.userId));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- REKAP NILAI LINTAS JADWAL ---
apiRouter.get('/reports/grade-recap', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const parseOptInt = (v: unknown) => {
      if (!v) return undefined;
      const n = parseInt(String(v), 10);
      return Number.isFinite(n) ? n : undefined;
    };

    let teacherId: number | undefined;
    if (req.userSession?.roleName === 'guru') {
      const db = getDatabase();
      const t = db.prepare('SELECT id FROM teachers WHERE user_id = ?').get(req.userSession.userId) as { id: number } | undefined;
      if (!t) {
        res.status(403).json({ error: 'Profil guru tidak ditemukan untuk akun ini.' });
        return;
      }
      teacherId = t.id;
    }

    const recap = examOperationsService.getGradeRecap({
      academicYearId: parseOptInt(req.query.academicYearId),
      classId: parseOptInt(req.query.classId),
      departmentId: parseOptInt(req.query.departmentId),
      subjectId: parseOptInt(req.query.subjectId),
      examPackageId: parseOptInt(req.query.examPackageId),
      teacherId
    });
    res.json(recap);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/export/grade-recap', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const parseOptInt = (v: unknown) => {
      if (!v) return undefined;
      const n = parseInt(String(v), 10);
      return Number.isFinite(n) ? n : undefined;
    };

    let teacherId: number | undefined;
    if (req.userSession?.roleName === 'guru') {
      const db = getDatabase();
      const t = db.prepare('SELECT id FROM teachers WHERE user_id = ?').get(req.userSession.userId) as { id: number } | undefined;
      if (!t) {
        res.status(403).json({ error: 'Profil guru tidak ditemukan untuk akun ini.' });
        return;
      }
      teacherId = t.id;
    }

    const buffer = examOperationsService.exportGradeRecapToBuffer({
      academicYearId: parseOptInt(req.query.academicYearId),
      classId: parseOptInt(req.query.classId),
      departmentId: parseOptInt(req.query.departmentId),
      subjectId: parseOptInt(req.query.subjectId),
      examPackageId: parseOptInt(req.query.examPackageId),
      teacherId
    });
    sendSpreadsheetAttachment(res, buffer, 'Rekap_Nilai_TKA_SMK', 'xlsx');
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

// --- SETTING RAPOR ---
apiRouter.get('/report-settings', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const ayId = req.query.academicYearId ? parseInt(String(req.query.academicYearId), 10) : undefined;
    res.json(schoolModulesService.getReportCardSettings(Number.isFinite(ayId) ? ayId : undefined));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.put('/report-settings', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const updated = schoolModulesService.upsertReportCardSettings(req.body, req.userSession?.userId);
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// -------------------------------------------------------------
// 13. PHASE 9.1 — FIRST-RUN SETUP WIZARD, SYSTEM DIAGNOSTICS,
//     STUDENT PORTAL & TEACHER PORTAL ("NILAI KELAS SAYA")
// -------------------------------------------------------------

apiRouter.get('/setup/status', (_req: Request, res: Response) => {
  try {
    res.json(setupService.getSetupStatus());
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.post('/setup/initialize', (req: Request, res: Response) => {
  try {
    const status = setupService.getSetupStatus();
    if (!status.setupRequired) {
      res.status(403).json({
        error: 'Instalasi awal sudah selesai dan terkunci secara permanen. Silakan login menggunakan akun Administrator.'
      });
      return;
    }
    const result = setupService.initializeFirstRunSetup(req.body || {}, req.ip);
    res.status(201).json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const statusCode = msg.includes('sudah selesai') || msg.includes('sudah diselesaikan') ? 409 : 400;
    res.status(statusCode).json({ error: msg });
  }
});

apiRouter.get('/system/info', requireRoles(['admin', 'operator']), (_req: Request, res: Response) => {
  try {
    res.json(setupService.getSystemInfo());
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// Unified one-time initial credential batch consumer (used by Student Import & Dapodik)
apiRouter.post('/credentials/:batchToken/consume', requireRoles(['admin', 'operator']), (req: Request, res: Response) => {
  try {
    const consumed = consumeOneTimeCredentialBatch(String(req.params.batchToken || ''));
    if (!consumed) {
      res.status(410).json({
        error:
          'Kredensial awal sudah pernah diunduh atau kedaluwarsa (hanya 1x unduh demi keamanan). Gunakan Reset Kata Sandi di Manajemen Akun jika perlu.',
        code: 'CREDENTIAL_BATCH_EXPIRED_OR_CONSUMED'
      });
      return;
    }
    auditService.logAuditEvent(
      req.userSession?.userId || null,
      'EXPORT_INITIAL_CREDENTIALS',
      'Security',
      `Mengunduh berkas kredensial awal 1x pakai untuk ${consumed.meta.count} akun baru`,
      req.ip
    );
    res.json({
      meta: consumed.meta,
      records: consumed.records,
      csv: formatCredentialsAsCsv(consumed.records)
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- STUDENT PORTAL (STRICTLY SELF-SCOPED TO req.userSession.studentId) ---
apiRouter.get('/student/profile', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    const studentId = req.userSession?.studentId;
    if (!studentId) {
      res.status(403).json({ error: 'Profil peserta didik tidak terhubung dengan akun ini.' });
      return;
    }
    const profile = studentPortalService.getStudentProfile(studentId);
    if (!profile) {
      res.status(404).json({ error: 'Data profil siswa tidak ditemukan.' });
      return;
    }
    res.json(profile);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/student/history', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    const studentId = req.userSession?.studentId;
    if (!studentId) {
      res.status(403).json({ error: 'Profil peserta didik tidak terhubung dengan akun ini.' });
      return;
    }
    res.json(studentPortalService.getStudentExamHistory(studentId));
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// --- TEACHER PORTAL ("NILAI KELAS SAYA" — STRICTLY SELF-SCOPED TO teacherId) ---
function resolveAuthenticatedTeacherId(req: Request): number | null {
  if (req.userSession?.teacherId) return req.userSession.teacherId;
  if (!req.userSession?.userId) return null;
  const db = getDatabase();
  const row = db.prepare('SELECT id FROM teachers WHERE user_id = ? LIMIT 1').get(req.userSession.userId) as
    | { id: number }
    | undefined;
  return row ? Number(row.id) : null;
}

apiRouter.get('/teacher/profile', requireRoles(['guru']), (req: Request, res: Response) => {
  try {
    const teacherId = resolveAuthenticatedTeacherId(req);
    if (!teacherId) {
      res.status(403).json({ error: 'Profil guru tidak terhubung dengan akun ini.' });
      return;
    }
    const profile = studentPortalService.getTeacherProfile(teacherId);
    if (!profile) {
      res.status(404).json({ error: 'Data profil guru tidak ditemukan.' });
      return;
    }
    res.json(profile);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/teacher/class-grades', requireRoles(['guru']), (req: Request, res: Response) => {
  try {
    const teacherId = resolveAuthenticatedTeacherId(req);
    if (!teacherId) {
      res.status(403).json({ error: 'Profil guru tidak terhubung dengan akun ini.' });
      return;
    }
    const parseOptInt = (v: unknown) => {
      if (!v) return undefined;
      const n = parseInt(String(v), 10);
      return Number.isFinite(n) ? n : undefined;
    };
    const data = studentPortalService.getTeacherClassGrades(teacherId, {
      classId: parseOptInt(req.query.classId),
      subjectId: parseOptInt(req.query.subjectId),
      scheduleId: parseOptInt(req.query.scheduleId),
      onlyRemedial: req.query.onlyRemedial === 'true' || req.query.onlyRemedial === '1'
    });
    res.json(data);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

apiRouter.get('/teacher/class-grades/export', requireRoles(['guru']), (req: Request, res: Response) => {
  try {
    const teacherId = resolveAuthenticatedTeacherId(req);
    if (!teacherId) {
      res.status(403).json({ error: 'Profil guru tidak terhubung dengan akun ini.' });
      return;
    }
    const parseOptInt = (v: unknown) => {
      if (!v) return undefined;
      const n = parseInt(String(v), 10);
      return Number.isFinite(n) ? n : undefined;
    };
    const buffer = studentPortalService.exportTeacherClassGradesToBuffer(teacherId, {
      classId: parseOptInt(req.query.classId),
      subjectId: parseOptInt(req.query.subjectId),
      scheduleId: parseOptInt(req.query.scheduleId),
      onlyRemedial: req.query.onlyRemedial === 'true' || req.query.onlyRemedial === '1'
    });
    sendSpreadsheetAttachment(res, buffer, `Nilai_Kelas_Saya_${Date.now()}`, 'xlsx');
  } catch (err: unknown) {
    handleSpreadsheetRouteError(res, err);
  }
});

// -------------------------------------------------------------
// 14. PHASE 9.2 — CLOUDFLARE TUNNEL, E-LEARNING (ADMIN/GURU/SISWA),
//     LAMPIRAN PRIVAT TEROTORISASI, PENILAIAN & DATA RAPOR
// -------------------------------------------------------------

function handlePhase92Error(res: Response, err: unknown) {
  if (err instanceof SpreadsheetSecurityError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.startsWith('FORBIDDEN:')) {
    res.status(403).json({ error: msg.slice('FORBIDDEN:'.length) });
    return;
  }
  if (msg.startsWith('NOT_FOUND:')) {
    res.status(404).json({ error: msg.slice('NOT_FOUND:'.length) });
    return;
  }
  res.status(400).json({ error: msg });
}

function parseOptIntParam(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = parseInt(String(v), 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

// --- CLOUDFLARE TUNNEL SETTINGS (ADMIN ONLY) ---
apiRouter.get('/cloudflare/settings', requireRoles(['admin']), (_req: Request, res: Response) => {
  try {
    res.json(cloudflareService.getCloudflareSettings());
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.put('/cloudflare/settings', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const updated = cloudflareService.updateCloudflareSettings(
      req.body || {},
      req.userSession?.userId || null,
      req.ip
    );
    res.json(updated);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/cloudflare/test', requireRoles(['admin']), async (req: Request, res: Response) => {
  try {
    const result = await cloudflareService.testCloudflareConnection(
      req.body?.public_url,
      req.userSession?.userId || null,
      req.ip
    );
    res.json(result);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- E-LEARNING SETTINGS & MONITORING ---
apiRouter.get('/elearning/settings', requireAuth, (_req: Request, res: Response) => {
  try {
    res.json(elearningService.getElearningSettings());
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.put('/elearning/settings', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const updated = elearningService.updateElearningSettings(req.body || {}, req.userSession?.userId || null, req.ip);
    res.json(updated);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/monitoring', requireRoles(['admin', 'operator']), (_req: Request, res: Response) => {
  try {
    res.json(elearningService.getElearningMonitoring());
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// Scoped student list per class for E-Learning/Assessment (Admin, Operator, Guru)
apiRouter.get('/elearning/class-students/:classId', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const classId = parseInt(req.params.classId, 10);
    const db = getDatabase();
    const rows = db
      .prepare('SELECT id, nis, nisn, full_name, gender, class_id FROM students WHERE class_id = ? AND is_active = 1 ORDER BY full_name ASC')
      .all(classId);
    res.json(rows);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- PRIVATE AUTHORIZED ATTACHMENTS ---
apiRouter.get('/elearning/files/:id/download', requireAuth, (req: Request, res: Response) => {
  try {
    const attId = parseInt(req.params.id, 10);
    const file = elearningService.getAuthorizedAttachmentDownload(attId, req.userSession!);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.originalFilename)}"`);
    res.sendFile(file.filePath);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.delete('/elearning/files/:id', requireAuth, (req: Request, res: Response) => {
  try {
    const attId = parseInt(req.params.id, 10);
    res.json(elearningService.deletePrivateAttachment(attId, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- JADWAL PELAJARAN ---
apiRouter.get('/elearning/schedules', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const teacherId =
      req.userSession!.roleName === 'guru' && req.query.onlyMine === 'true'
        ? resolveAuthenticatedTeacherId(req) ?? undefined
        : parseOptIntParam(req.query.teacherId);
    res.json(
      elearningService.listLearningSchedules({
        classId: parseOptIntParam(req.query.classId),
        subjectId: parseOptIntParam(req.query.subjectId),
        teacherId,
        dayOfWeek: parseOptIntParam(req.query.dayOfWeek),
        semester: req.query.semester ? String(req.query.semester) : undefined
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/elearning/schedules', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const created = elearningService.createLearningSchedule(req.body || {}, req.userSession!);
    res.status(201).json(created);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.delete('/elearning/schedules/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.deleteLearningSchedule(id, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- MATERI PEMBELAJARAN ---
apiRouter.get('/elearning/materials', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const teacherId =
      req.userSession!.roleName === 'guru'
        ? resolveAuthenticatedTeacherId(req) ?? undefined
        : parseOptIntParam(req.query.teacherId);
    res.json(
      elearningService.listLearningMaterials({
        classId: parseOptIntParam(req.query.classId),
        subjectId: parseOptIntParam(req.query.subjectId),
        teacherId,
        status: req.query.status ? String(req.query.status) : undefined,
        search: req.query.search ? String(req.query.search) : undefined
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/elearning/materials', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const created = elearningService.createLearningMaterial(req.body || {}, req.userSession!);
    res.status(201).json(created);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.put('/elearning/materials/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.updateLearningMaterial(id, req.body || {}, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.delete('/elearning/materials/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.deleteLearningMaterial(id, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/elearning/materials/:id/read', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.markMaterialReadByStudent(id, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- TUGAS & PENGUMPULAN ---
apiRouter.get('/elearning/assignments', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const teacherId =
      req.userSession!.roleName === 'guru'
        ? resolveAuthenticatedTeacherId(req) ?? undefined
        : parseOptIntParam(req.query.teacherId);
    res.json(
      elearningService.listLearningAssignments({
        classId: parseOptIntParam(req.query.classId),
        subjectId: parseOptIntParam(req.query.subjectId),
        teacherId,
        status: req.query.status ? String(req.query.status) : undefined
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/elearning/assignments', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const created = elearningService.createLearningAssignment(req.body || {}, req.userSession!);
    res.status(201).json(created);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.put('/elearning/assignments/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.updateLearningAssignment(id, req.body || {}, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.delete('/elearning/assignments/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.deleteLearningAssignment(id, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/assignments/:id/submissions', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.listAssignmentSubmissions(id, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/elearning/assignments/:id/submit', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    const saved = elearningService.submitAssignmentByStudent(id, req.body || {}, req.userSession!);
    res.status(201).json(saved);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.put('/elearning/submissions/:id/grade', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.gradeAssignmentSubmission(id, req.body || {}, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- JADWAL MATERI & TUGAS (CALENDAR) ---
apiRouter.get('/elearning/calendar', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const teacherId =
      req.userSession!.roleName === 'guru'
        ? resolveAuthenticatedTeacherId(req) ?? undefined
        : parseOptIntParam(req.query.teacherId);
    res.json(
      elearningService.getLearningCalendar({
        classId: parseOptIntParam(req.query.classId),
        subjectId: parseOptIntParam(req.query.subjectId),
        teacherId
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- KEHADIRAN HARIAN & BULANAN ---
apiRouter.get('/elearning/attendance/daily', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const classId = parseOptIntParam(req.query.classId);
    const date = String(req.query.date || new Date().toISOString().slice(0, 10));
    if (!classId) {
      res.status(400).json({ error: 'classId wajib dipilih.' });
      return;
    }
    res.json(
      elearningService.getDailyAttendance({
        classId,
        date,
        subjectId: parseOptIntParam(req.query.subjectId) ?? null
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/elearning/attendance/daily', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(elearningService.saveDailyAttendanceBatch(req.body || {}, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/attendance/monthly', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const now = new Date();
    const year = parseOptIntParam(req.query.year) || now.getFullYear();
    const month = parseOptIntParam(req.query.month) || now.getMonth() + 1;
    res.json(
      elearningService.getMonthlyAttendanceRecap({
        classId: parseOptIntParam(req.query.classId),
        year,
        month,
        subjectId: parseOptIntParam(req.query.subjectId) ?? null
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/attendance/monthly/export', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const now = new Date();
    const year = parseOptIntParam(req.query.year) || now.getFullYear();
    const month = parseOptIntParam(req.query.month) || now.getMonth() + 1;
    const buffer = elearningService.exportMonthlyAttendanceExcel({
      classId: parseOptIntParam(req.query.classId),
      year,
      month,
      subjectId: parseOptIntParam(req.query.subjectId) ?? null
    });
    sendSpreadsheetAttachment(res, buffer, `Rekap_Kehadiran_${year}_${String(month).padStart(2, '0')}`, 'xlsx');
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- REKAP NILAI TUGAS ---
apiRouter.get('/elearning/assignments-recap', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const teacherId =
      req.userSession!.roleName === 'guru'
        ? resolveAuthenticatedTeacherId(req) ?? undefined
        : parseOptIntParam(req.query.teacherId);
    res.json(
      elearningService.getAssignmentGradeRecap({
        classId: parseOptIntParam(req.query.classId),
        subjectId: parseOptIntParam(req.query.subjectId),
        teacherId
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/assignments-recap/export', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const teacherId =
      req.userSession!.roleName === 'guru'
        ? resolveAuthenticatedTeacherId(req) ?? undefined
        : parseOptIntParam(req.query.teacherId);
    const buffer = elearningService.exportAssignmentRecapExcel({
      classId: parseOptIntParam(req.query.classId),
      subjectId: parseOptIntParam(req.query.subjectId),
      teacherId
    });
    sendSpreadsheetAttachment(res, buffer, 'Rekap_Nilai_Tugas', 'xlsx');
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- CATATAN GURU ---
apiRouter.get('/elearning/notes', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess(req.userSession!.roleName);
    const teacherId =
      req.userSession!.roleName === 'guru'
        ? resolveAuthenticatedTeacherId(req) ?? undefined
        : parseOptIntParam(req.query.teacherId);
    res.json(
      elearningService.listTeacherNotes({
        classId: parseOptIntParam(req.query.classId),
        studentId: parseOptIntParam(req.query.studentId),
        teacherId,
        category: req.query.category ? String(req.query.category) : undefined
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/elearning/notes', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const created = elearningService.createTeacherNote(req.body || {}, req.userSession!);
    res.status(201).json(created);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.delete('/elearning/notes/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(elearningService.deleteTeacherNote(id, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- PORTAL E-LEARNING SISWA (STRICTLY SELF-SCOPED TO req.userSession) ---
apiRouter.get('/elearning/student/dashboard', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    res.json(elearningService.getStudentLearningDashboard(req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/student/schedules', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess('peserta');
    const st = elearningService.resolveStudentForUser(req.userSession!.userId);
    if (!st) { res.status(403).json({ error: 'Profil siswa tidak ditemukan.' }); return; }
    res.json(
      elearningService.listLearningSchedules({
        classId: st.class_id,
        dayOfWeek: parseOptIntParam(req.query.dayOfWeek)
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/student/materials', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess('peserta');
    const st = elearningService.resolveStudentForUser(req.userSession!.userId);
    if (!st) { res.status(403).json({ error: 'Profil siswa tidak ditemukan.' }); return; }
    res.json(
      elearningService.listLearningMaterials(
        {
          classId: st.class_id,
          subjectId: parseOptIntParam(req.query.subjectId),
          search: req.query.search ? String(req.query.search) : undefined
        },
        { studentId: st.id, publishedOnly: true }
      )
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/student/assignments', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess('peserta');
    const st = elearningService.resolveStudentForUser(req.userSession!.userId);
    if (!st) { res.status(403).json({ error: 'Profil siswa tidak ditemukan.' }); return; }
    res.json(
      elearningService.listLearningAssignments(
        {
          classId: st.class_id,
          subjectId: parseOptIntParam(req.query.subjectId)
        },
        { studentId: st.id, publishedOnly: true }
      )
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/student/calendar', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess('peserta');
    const st = elearningService.resolveStudentForUser(req.userSession!.userId);
    if (!st) { res.status(403).json({ error: 'Profil siswa tidak ditemukan.' }); return; }
    res.json(elearningService.getLearningCalendar({ classId: st.class_id }, true));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/student/grades', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess('peserta');
    res.json(assessmentService.getStudentReleasedGrades(req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/student/attendance', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess('peserta');
    const st = elearningService.resolveStudentForUser(req.userSession!.userId);
    if (!st) { res.status(403).json({ error: 'Profil siswa tidak ditemukan.' }); return; }
    const now = new Date();
    const year = parseOptIntParam(req.query.year) || now.getFullYear();
    const month = parseOptIntParam(req.query.month) || now.getMonth() + 1;
    res.json(elearningService.getMonthlyAttendanceRecap({ studentId: st.id, year, month }));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/elearning/student/notes', requireRoles(['peserta']), (req: Request, res: Response) => {
  try {
    elearningService.assertElearningAccess('peserta');
    const st = elearningService.resolveStudentForUser(req.userSession!.userId);
    if (!st) { res.status(403).json({ error: 'Profil siswa tidak ditemukan.' }); return; }
    // STRICTLY ONLY visibility = 'STUDENT_VISIBLE'
    res.json(elearningService.listTeacherNotes({ studentId: st.id }, true));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- PENILAIAN (KKM & BOBOT, INDIKATOR, INPUT NILAI, INTEGRASI CBT, DATA RAPOR) ---
apiRouter.get('/assessment/policies', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(
      assessmentService.getAssessmentPolicies({
        academicYearId: parseOptIntParam(req.query.academicYearId),
        semester: req.query.semester ? String(req.query.semester) : undefined
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.put('/assessment/policies', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(assessmentService.upsertAssessmentPolicy(req.body || {}, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/assessment/indicators', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(
      assessmentService.listAssessmentIndicators({
        subjectId: parseOptIntParam(req.query.subjectId),
        level: req.query.level ? String(req.query.level) : undefined,
        academicYearId: parseOptIntParam(req.query.academicYearId)
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/assessment/indicators', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const created = assessmentService.createAssessmentIndicator(req.body || {}, req.userSession!);
    res.status(201).json(created);
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.delete('/assessment/indicators/:id', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(assessmentService.deleteAssessmentIndicator(id));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/assessment/grades', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(
      assessmentService.listGradeEntries({
        classId: parseOptIntParam(req.query.classId),
        subjectId: parseOptIntParam(req.query.subjectId),
        componentType: req.query.componentType ? String(req.query.componentType) : undefined,
        studentId: parseOptIntParam(req.query.studentId),
        semester: req.query.semester ? String(req.query.semester) : undefined
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/assessment/grades/batch', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(assessmentService.saveGradeEntriesBatch(req.body || {}, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/assessment/grades/:id/history', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const id = parseInt(req.params.id, 10);
    res.json(assessmentService.getGradeEntryHistory(id));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/assessment/grades/finalize', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(
      assessmentService.finalizeGrades(
        {
          classId: parseInt(String(req.body?.class_id), 10),
          subjectId: parseInt(String(req.body?.subject_id), 10),
          finalize: Boolean(req.body?.finalize),
          reason: req.body?.reason
        },
        req.userSession!
      )
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/assessment/grades/template', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const classId = parseOptIntParam(req.query.classId);
    if (!classId) { res.status(400).json({ error: 'classId wajib dipilih.' }); return; }
    const buffer = assessmentService.generateGradeImportTemplate(classId);
    sendSpreadsheetAttachment(res, buffer, `Template_Input_Nilai_Kelas_${classId}`, 'xlsx');
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/assessment/grades/import-preview', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const classId = parseInt(String(req.body?.class_id), 10);
    res.json(
      assessmentService.previewGradeExcelImport({
        classId,
        base64Data: String(req.body?.base64Data || ''),
        filename: req.body?.filename ? String(req.body.filename) : undefined,
        mimeType: req.body?.mimeType ? String(req.body.mimeType) : undefined
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/assessment/grades/export', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const buffer = assessmentService.exportGradeEntriesExcel({
      classId: parseOptIntParam(req.query.classId),
      subjectId: parseOptIntParam(req.query.subjectId),
      componentType: req.query.componentType ? String(req.query.componentType) : undefined
    });
    sendSpreadsheetAttachment(res, buffer, 'Daftar_Nilai_Siswa', 'xlsx');
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- INTEGRASI NILAI CBT -> PENILAIAN ---
apiRouter.get('/assessment/cbt-schedules', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(assessmentService.listEligibleCbtSchedulesForImport(req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.get('/assessment/cbt-import/preview', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const examScheduleId = parseOptIntParam(req.query.examScheduleId);
    const classId = parseOptIntParam(req.query.classId);
    if (!examScheduleId || !classId) {
      res.status(400).json({ error: 'examScheduleId dan classId wajib dipilih.' });
      return;
    }
    res.json(
      assessmentService.previewCbtGradeImport({
        examScheduleId,
        classId,
        componentType: req.query.componentType as any
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/assessment/cbt-import/commit', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.status(201).json(
      assessmentService.commitCbtGradeImport(
        {
          examScheduleId: parseInt(String(req.body?.exam_schedule_id), 10),
          classId: parseInt(String(req.body?.class_id), 10),
          subjectId: req.body?.subject_id ? parseInt(String(req.body.subject_id), 10) : undefined,
          componentType: req.body?.component_type,
          title: req.body?.title
        },
        req.userSession!
      )
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// --- DATA RAPOR ---
apiRouter.get('/assessment/report-data', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    const classId = parseOptIntParam(req.query.classId);
    if (!classId) {
      res.status(400).json({ error: 'classId wajib dipilih.' });
      return;
    }
    res.json(
      assessmentService.getReportCardDataset({
        classId,
        semester: req.query.semester ? String(req.query.semester) : undefined,
        academicYearId: parseOptIntParam(req.query.academicYearId)
      })
    );
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

apiRouter.post('/assessment/report-data/record', requireRoles(['admin', 'operator', 'guru']), (req: Request, res: Response) => {
  try {
    res.json(assessmentService.upsertReportCardRecord(req.body || {}, req.userSession!));
  } catch (err: unknown) {
    handlePhase92Error(res, err);
  }
});

// ============================================================================
// PHASE 9.3 — CBT RAYZEN PRODUCT IDENTITY, PER-USER THEMES, ADMIN PROMO & ZENPRO CONTACT
// ============================================================================

apiRouter.get('/product-identity', (_req: Request, res: Response) => {
  try {
    res.json(productService.getPublicProductIdentityPayload());
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat identitas produk.' });
  }
});

apiRouter.get('/preferences/theme', requireAuth, (req: Request, res: Response) => {
  try {
    const theme = productService.getUserThemePreference(req.userSession!.userId);
    res.json({ theme });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat preferensi tema.' });
  }
});

apiRouter.put('/preferences/theme', requireAuth, (req: Request, res: Response) => {
  try {
    const theme = productService.updateUserThemePreference(req.userSession!.userId, req.body?.theme);
    updateUserSessionsThemePreference(req.userSession!.userId, theme);
    res.json({ success: true, theme });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan preferensi tema.' });
  }
});

// STRICTLY ADMIN-ONLY PROMOTIONAL POPUP ROUTES (Guru, Siswa, Operator, Pengawas always get 403)
apiRouter.get('/admin/promotion/active', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const evaluation = productService.evaluateAdminPromotionForUser(req.userSession!.userId);
    res.json(evaluation);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memeriksa informasi Admin.' });
  }
});

apiRouter.post('/admin/promotion/ack', requireRoles(['admin']), (req: Request, res: Response) => {
  try {
    const action = req.body?.action === 'DISMISSED' ? 'DISMISSED' : 'SHOWN';
    const result = productService.recordAdminPromotionImpression(req.userSession!.userId, action);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mencatat status informasi Admin.' });
  }
});

// LEGACY PHASE 9.3/9.4 MUTABLE ENDPOINTS — PERMANENTLY DISABLED IN PHASE 9.5
// Non-admin roles receive HTTP 403 (requireRoles); Admin receives HTTP 410 Gone.
// ZENPRO identity, voluntary donation message, and official WhatsApp contact are
// permanent constants in shared/productIdentity.ts and cannot be edited via API.
const PERMANENT_CONFIG_DISABLED_PAYLOAD = {
  error:
    'Identitas ZENPRO, pesan dukungan sukarela, dan nomor WhatsApp resmi bersifat permanen di dalam source code CBT RAYZEN dan tidak dapat diubah melalui panel Admin.',
  permanent: true,
  code: 'ZENPRO_IDENTITY_IMMUTABLE'
};

apiRouter.all('/admin/promotion/config', requireRoles(['admin']), (_req: Request, res: Response) => {
  res.status(410).json(PERMANENT_CONFIG_DISABLED_PAYLOAD);
});

apiRouter.all('/admin/zenpro-contact', requireRoles(['admin']), (_req: Request, res: Response) => {
  res.status(410).json(PERMANENT_CONFIG_DISABLED_PAYLOAD);
});







