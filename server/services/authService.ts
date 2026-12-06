import crypto from 'node:crypto';
import { getDatabase } from '../db/connection.js';

export interface UserSession {
  userId: number;
  username: string;
  fullName: string;
  roleName: string;
  roleDisplayName: string;
  permissions: string[];
  mustChangePassword: boolean;
  accountSource: string;
  studentId?: number;
  teacherId?: number;
  supervisorId?: number;
  classId?: number;
  departmentId?: number;
  themePreference?: 'light' | 'dim' | 'dark';
  token: string;
  expiresAt: number;
}

// In-memory active token cache (keyed by session token)
const activeSessions = new Map<string, UserSession>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_CACHED_SESSIONS_BEFORE_PRUNE = 5000;

function scryptAsync(password: string, salt: string, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export async function hashPasswordAsync(password: string): Promise<{ hash: string; salt: string }> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return { hash: derived.toString('hex'), salt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  try {
    const derivedHash = crypto.scryptSync(password, salt, 64);
    const storedHash = Buffer.from(hash, 'hex');
    if (derivedHash.length !== storedHash.length) return false;
    return crypto.timingSafeEqual(derivedHash, storedHash);
  } catch {
    return false;
  }
}

export async function verifyPasswordAsync(password: string, hash: string, salt: string): Promise<boolean> {
  try {
    const derivedHash = await scryptAsync(password, salt, 64);
    const storedHash = Buffer.from(hash, 'hex');
    if (derivedHash.length !== storedHash.length) return false;
    return crypto.timingSafeEqual(derivedHash, storedHash);
  } catch {
    return false;
  }
}

export function validateNewPasswordStrength(newPassword: string): string | null {
  const pw = String(newPassword || '');
  if (pw.length < 8) {
    return 'Kata sandi baru minimal harus 8 karakter.';
  }
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) {
    return 'Kata sandi baru wajib mengandung kombinasi huruf dan angka.';
  }
  return null;
}

export function createSession(user: {
  id: number;
  username: string;
  full_name: string;
  role_id: number;
  must_change_password?: number;
  account_source?: string;
}): UserSession {
  const db = getDatabase();

  // Get role info
  const role = db.prepare('SELECT name, display_name FROM roles WHERE id = ?').get(user.role_id) as
    | { name: string; display_name: string }
    | undefined;

  // Get permissions
  const perms = db
    .prepare(
      `SELECT p.code FROM permissions p 
       JOIN role_permissions rp ON rp.permission_id = p.id 
       WHERE rp.role_id = ?`
    )
    .all(user.role_id) as { code: string }[];

  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;

  let themePreference: 'light' | 'dim' | 'dark' = 'light';
  try {
    const prefRow = db.prepare('SELECT theme_preference FROM users WHERE id = ?').get(user.id) as
      | { theme_preference?: string | null }
      | undefined;
    const rawTheme = String(prefRow?.theme_preference || 'light').trim().toLowerCase();
    if (rawTheme === 'light' || rawTheme === 'dim' || rawTheme === 'dark') {
      themePreference = rawTheme;
    }
  } catch {
    themePreference = 'light';
  }

  const session: UserSession = {
    userId: user.id,
    username: user.username,
    fullName: user.full_name,
    roleName: role?.name || 'peserta',
    roleDisplayName: role?.display_name || 'Peserta Ujian',
    permissions: perms.map((p) => p.code),
    mustChangePassword: Number(user.must_change_password ?? 0) === 1,
    accountSource: user.account_source || 'LOCAL',
    themePreference,
    token,
    expiresAt
  };

  // Attach role-specific entity IDs if applicable
  if (session.roleName === 'peserta') {
    const student = db.prepare('SELECT id, class_id, department_id FROM students WHERE user_id = ?').get(user.id) as
      | { id: number; class_id: number; department_id: number }
      | undefined;
    if (student) {
      session.studentId = student.id;
      session.classId = student.class_id;
      session.departmentId = student.department_id;
    }
  } else if (session.roleName === 'guru') {
    const teacher = db.prepare('SELECT id FROM teachers WHERE user_id = ?').get(user.id) as
      | { id: number }
      | undefined;
    if (teacher) session.teacherId = teacher.id;
  } else if (session.roleName === 'pengawas') {
    const supervisor = db.prepare('SELECT id FROM supervisors WHERE user_id = ?').get(user.id) as
      | { id: number }
      | undefined;
    if (supervisor) session.supervisorId = supervisor.id;
  }

  if (activeSessions.size >= MAX_CACHED_SESSIONS_BEFORE_PRUNE) {
    const now = Date.now();
    for (const [k, s] of activeSessions.entries()) {
      if (now > s.expiresAt) {
        activeSessions.delete(k);
      }
    }
  }

  activeSessions.set(token, session);
  return session;
}

export function getSession(token: string | undefined): UserSession | null {
  if (!token) return null;
  const session = activeSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    return null;
  }
  return session;
}

export function destroySession(token: string): boolean {
  return activeSessions.delete(token);
}

export function invalidateUserSessions(userId: number): number {
  let count = 0;
  for (const [token, session] of activeSessions.entries()) {
    if (session.userId === userId) {
      activeSessions.delete(token);
      count++;
    }
  }
  return count;
}

export function updateUserSessionsThemePreference(userId: number, theme: 'light' | 'dim' | 'dark'): void {
  for (const session of activeSessions.values()) {
    if (session.userId === userId) {
      session.themePreference = theme;
    }
  }
}

export function changeOwnPassword(
  sessionToken: string,
  currentPassword: string,
  newPassword: string
): UserSession {
  const session = getSession(sessionToken);
  if (!session) {
    throw new Error('Sesi tidak valid atau telah berakhir.');
  }

  const strengthError = validateNewPasswordStrength(newPassword);
  if (strengthError) {
    throw new Error(strengthError);
  }
  if (currentPassword === newPassword) {
    throw new Error('Kata sandi baru tidak boleh sama dengan kata sandi lama.');
  }

  const db = getDatabase();
  const user = db
    .prepare('SELECT id, password_hash, salt, is_active FROM users WHERE id = ?')
    .get(session.userId) as
    | { id: number; password_hash: string; salt: string; is_active: number }
    | undefined;

  if (!user || user.is_active !== 1) {
    throw new Error('Akun tidak aktif atau tidak ditemukan.');
  }

  if (!verifyPassword(currentPassword, user.password_hash, user.salt)) {
    throw new Error('Kata sandi saat ini tidak sesuai.');
  }

  const { hash, salt } = hashPassword(newPassword);
  db.prepare(
    'UPDATE users SET password_hash = ?, salt = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(hash, salt, user.id);

  session.mustChangePassword = false;
  activeSessions.set(sessionToken, session);
  return session;
}

export function authenticate(username: string, password: string): UserSession {
  const db = getDatabase();
  let user:
    | {
        id: number;
        username: string;
        password_hash: string;
        salt: string;
        full_name: string;
        role_id: number;
        is_active: number;
        must_change_password?: number;
        account_source?: string;
      }
    | undefined;

  try {
    user = db
      .prepare(
        `SELECT id, username, password_hash, salt, full_name, role_id, is_active,
                COALESCE(must_change_password, 0) as must_change_password,
                COALESCE(account_source, 'LOCAL') as account_source
         FROM users WHERE username = ?`
      )
      .get(username.trim()) as any;
  } catch {
    user = db
      .prepare('SELECT id, username, password_hash, salt, full_name, role_id, is_active FROM users WHERE username = ?')
      .get(username.trim()) as any;
  }

  if (!user) {
    throw new Error('Username atau kata sandi tidak valid');
  }

  if (user.is_active !== 1) {
    throw new Error('Akun ini telah dinonaktifkan oleh Administrator');
  }

  const isValid = verifyPassword(password, user.password_hash, user.salt);
  if (!isValid) {
    throw new Error('Username atau kata sandi tidak valid');
  }

  return createSession(user);
}

/**
 * Non-blocking async authentication using Node's libuv threadpool for scrypt.
 * 100% compatible with existing password hashes stored in SQLite.
 */
export async function authenticateAsync(username: string, password: string): Promise<UserSession> {
  const db = getDatabase();
  let user:
    | {
        id: number;
        username: string;
        password_hash: string;
        salt: string;
        full_name: string;
        role_id: number;
        is_active: number;
        must_change_password?: number;
        account_source?: string;
      }
    | undefined;

  try {
    user = db
      .prepare(
        `SELECT id, username, password_hash, salt, full_name, role_id, is_active,
                COALESCE(must_change_password, 0) as must_change_password,
                COALESCE(account_source, 'LOCAL') as account_source
         FROM users WHERE username = ?`
      )
      .get(username.trim()) as any;
  } catch {
    user = db
      .prepare('SELECT id, username, password_hash, salt, full_name, role_id, is_active FROM users WHERE username = ?')
      .get(username.trim()) as any;
  }

  if (!user) {
    throw new Error('Username atau kata sandi tidak valid');
  }

  if (user.is_active !== 1) {
    throw new Error('Akun ini telah dinonaktifkan oleh Administrator');
  }

  const isValid = await verifyPasswordAsync(password, user.password_hash, user.salt);
  if (!isValid) {
    throw new Error('Username atau kata sandi tidak valid');
  }

  return createSession(user);
}

export async function changeOwnPasswordAsync(
  sessionToken: string,
  currentPassword: string,
  newPassword: string
): Promise<UserSession> {
  const session = getSession(sessionToken);
  if (!session) {
    throw new Error('Sesi tidak valid atau telah berakhir.');
  }

  const strengthError = validateNewPasswordStrength(newPassword);
  if (strengthError) {
    throw new Error(strengthError);
  }
  if (currentPassword === newPassword) {
    throw new Error('Kata sandi baru tidak boleh sama dengan kata sandi lama.');
  }

  const db = getDatabase();
  const user = db
    .prepare('SELECT id, password_hash, salt, is_active FROM users WHERE id = ?')
    .get(session.userId) as
    | { id: number; password_hash: string; salt: string; is_active: number }
    | undefined;

  if (!user || user.is_active !== 1) {
    throw new Error('Akun tidak aktif atau tidak ditemukan.');
  }

  if (!(await verifyPasswordAsync(currentPassword, user.password_hash, user.salt))) {
    throw new Error('Kata sandi saat ini tidak sesuai.');
  }

  const { hash, salt } = await hashPasswordAsync(newPassword);
  db.prepare(
    'UPDATE users SET password_hash = ?, salt = ?, must_change_password = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  ).run(hash, salt, user.id);

  session.mustChangePassword = false;
  activeSessions.set(sessionToken, session);
  return session;
}
