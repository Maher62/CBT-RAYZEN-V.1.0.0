import { getDatabase } from '../db/connection.js';
import { hashPassword, invalidateUserSessions } from './authService.js';

export interface UserActorContext {
  roleName: string;
}

const PRIVILEGED_ROLES = new Set(['admin', 'operator']);

function assertActorCanManageTarget(
  actor: UserActorContext | undefined,
  targetRoleName: string,
  nextRoleId?: number,
  db = getDatabase()
): void {
  if (!actor || actor.roleName === 'admin') return;
  if (actor.roleName !== 'operator') {
    throw new Error('Akses ditolak: Anda tidak memiliki kewenangan mengelola akun pengguna.');
  }
  if (PRIVILEGED_ROLES.has(targetRoleName)) {
    throw new Error('Operator tidak diizinkan mengubah, menonaktifkan, atau menghapus akun Administrator maupun Operator.');
  }
  if (nextRoleId !== undefined) {
    const nextRole = db.prepare('SELECT name FROM roles WHERE id = ?').get(nextRoleId) as { name: string } | undefined;
    if (!nextRole || PRIVILEGED_ROLES.has(nextRole.name)) {
      throw new Error('Operator tidak diizinkan menetapkan peran Administrator atau Operator (proteksi eskalasi hak akses).');
    }
  }
}

export function getAllUsers(actor?: UserActorContext) {
  const db = getDatabase();
  const rows = db
    .prepare(`
      SELECT u.id, u.username, u.full_name, u.role_id, r.name as role_name, r.display_name as role_display,
             u.email, u.phone, u.is_active,
             COALESCE(u.must_change_password, 0) as must_change_password,
             COALESCE(u.account_source, 'LOCAL') as account_source,
             COALESCE(u.username_edited_manually, 0) as username_edited_manually,
             COALESCE(u.status_edited_manually, 0) as status_edited_manually,
             s.nis as student_nis, s.nisn as student_nisn, s.dapodik_student_id,
             c.name as student_class_name,
             t.nip as teacher_nip, t.nuptk as teacher_nuptk, t.dapodik_ptk_id,
             u.created_at, u.updated_at
      FROM users u
      JOIN roles r ON r.id = u.role_id
      LEFT JOIN students s ON s.user_id = u.id
      LEFT JOIN classes c ON c.id = s.class_id
      LEFT JOIN teachers t ON t.user_id = u.id
      ORDER BY u.id ASC
    `)
    .all() as any[];

  if (actor && actor.roleName === 'operator') {
    return rows.filter((r) => !PRIVILEGED_ROLES.has(r.role_name));
  }
  return rows;
}

export function getUserById(id: number) {
  const db = getDatabase();
  return db
    .prepare(`
      SELECT u.id, u.username, u.full_name, u.role_id, r.name as role_name, r.display_name as role_display,
             u.email, u.phone, u.is_active,
             COALESCE(u.must_change_password, 0) as must_change_password,
             COALESCE(u.account_source, 'LOCAL') as account_source,
             COALESCE(u.username_edited_manually, 0) as username_edited_manually,
             COALESCE(u.status_edited_manually, 0) as status_edited_manually,
             s.nis as student_nis, s.nisn as student_nisn, s.dapodik_student_id,
             c.name as student_class_name,
             t.nip as teacher_nip, t.nuptk as teacher_nuptk, t.dapodik_ptk_id,
             u.created_at, u.updated_at
      FROM users u
      JOIN roles r ON r.id = u.role_id
      LEFT JOIN students s ON s.user_id = u.id
      LEFT JOIN classes c ON c.id = s.class_id
      LEFT JOIN teachers t ON t.user_id = u.id
      WHERE u.id = ?
    `)
    .get(id);
}

export function createUser(
  data: {
    username: string;
    password?: string;
    full_name: string;
    role_id: number;
    email?: string;
    phone?: string;
    must_change_password?: boolean;
  },
  actor?: UserActorContext
) {
  const db = getDatabase();
  assertActorCanManageTarget(actor, 'peserta', data.role_id, db);

  const password = data.password || 'TkaSmk2026!';
  const { hash, salt } = hashPassword(password);
  const mustChange = data.must_change_password ? 1 : 0;

  const stmt = db.prepare(`
    INSERT INTO users (username, password_hash, salt, full_name, role_id, email, phone, is_active, must_change_password, account_source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 'LOCAL')
  `);

  const res = stmt.run(
    data.username.trim(),
    hash,
    salt,
    data.full_name.trim(),
    data.role_id,
    data.email || null,
    data.phone || null,
    mustChange
  );
  return { id: Number(res.lastInsertRowid), username: data.username.trim() };
}

export function updateUser(
  id: number,
  data: {
    username?: string;
    full_name?: string;
    email?: string;
    phone?: string;
    role_id?: number;
    is_active?: number;
    password?: string;
    must_change_password?: boolean;
  },
  actor?: UserActorContext
) {
  const db = getDatabase();
  const existing = getUserById(id) as
    | { id: number; username: string; role_id: number; role_name: string; is_active: number }
    | undefined;
  if (!existing) throw new Error('Pengguna tidak ditemukan');

  assertActorCanManageTarget(actor, existing.role_name, data.role_id, db);

  // Administrator Utama (ID 1) safety protection
  if (id === 1) {
    if (data.role_id !== undefined && data.role_id !== 1) {
      throw new Error('Peran akun Administrator Utama (ID 1) tidak boleh diubah dari Super Admin!');
    }
    if (data.is_active !== undefined && Number(data.is_active) === 0) {
      throw new Error('Akun Administrator Utama (ID 1) tidak boleh dinonaktifkan demi kelangsungan sistem!');
    }
  }

  const trimmedUsername = data.username !== undefined ? data.username.trim() : undefined;

  // Check username uniqueness if modified
  if (trimmedUsername && trimmedUsername !== existing.username) {
    const duplicate = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(trimmedUsername, id);
    if (duplicate) {
      throw new Error(`Username "${trimmedUsername}" sudah digunakan oleh akun lain.`);
    }
  }

  if (data.password && data.password.trim() !== '') {
    const { hash, salt } = hashPassword(data.password);
    const forceChange = data.must_change_password !== undefined ? (data.must_change_password ? 1 : 0) : 1;
    db.prepare(
      'UPDATE users SET password_hash = ?, salt = ?, must_change_password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(hash, salt, forceChange, id);
  } else if (data.must_change_password !== undefined) {
    db.prepare('UPDATE users SET must_change_password = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
      data.must_change_password ? 1 : 0,
      id
    );
  }

  const updates: string[] = [];
  const params: unknown[] = [];

  if (trimmedUsername !== undefined && trimmedUsername !== '') {
    updates.push('username = ?');
    params.push(trimmedUsername);
    if (trimmedUsername !== existing.username) {
      updates.push('username_edited_manually = 1');
    }
  }
  if (data.full_name !== undefined) {
    updates.push('full_name = ?');
    params.push(data.full_name.trim());
  }
  if (data.email !== undefined) {
    updates.push('email = ?');
    params.push(data.email ? data.email.trim() : null);
  }
  if (data.phone !== undefined) {
    updates.push('phone = ?');
    params.push(data.phone ? data.phone.trim() : null);
  }
  if (data.role_id !== undefined) {
    updates.push('role_id = ?');
    params.push(data.role_id);
  }
  if (data.is_active !== undefined) {
    const nextActive = data.is_active ? 1 : 0;
    updates.push('is_active = ?');
    params.push(nextActive);
    if (nextActive !== existing.is_active) {
      updates.push('status_edited_manually = 1');
    }
    if (nextActive === 0) {
      invalidateUserSessions(id);
    }
  }

  if (updates.length > 0) {
    updates.push('updated_at = CURRENT_TIMESTAMP');
    params.push(id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...(params as any[]));
  }

  return getUserById(id);
}

export function bulkUpdateUserStatus(userIds: number[], isActive: number, actor?: UserActorContext) {
  const db = getDatabase();
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return { success: true, updatedCount: 0 };
  }

  let targetIds = isActive === 0 ? userIds.filter((id) => id !== 1) : [...userIds];

  // Operator RBAC guard: never allow bulk modification of Admin or Operator accounts
  if (actor && actor.roleName === 'operator') {
    const placeholdersCheck = targetIds.map(() => '?').join(', ');
    if (targetIds.length > 0) {
      const targetRows = db
        .prepare(
          `SELECT u.id, r.name as role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id IN (${placeholdersCheck})`
        )
        .all(...targetIds) as Array<{ id: number; role_name: string }>;

      const hasPrivileged = targetRows.some((r) => PRIVILEGED_ROLES.has(r.role_name));
      if (hasPrivileged) {
        throw new Error('Operator tidak diizinkan mengubah status massal akun Administrator atau Operator.');
      }
      targetIds = targetRows.map((r) => r.id);
    }
  }

  if (targetIds.length === 0) {
    return { success: true, updatedCount: 0 };
  }

  db.exec('BEGIN TRANSACTION;');
  try {
    const placeholders = targetIds.map(() => '?').join(', ');
    const res = db
      .prepare(`
        UPDATE users
        SET is_active = ?, status_edited_manually = 1, updated_at = CURRENT_TIMESTAMP
        WHERE id IN (${placeholders})
      `)
      .run(isActive ? 1 : 0, ...targetIds);

    db.exec('COMMIT;');
    if (isActive === 0) {
      for (const uid of targetIds) {
        invalidateUserSessions(uid);
      }
    }
    return { success: true, updatedCount: res.changes };
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function deleteUser(id: number, actor?: UserActorContext) {
  const db = getDatabase();
  const existing = getUserById(id) as { id: number; role_name: string } | undefined;
  if (!existing) throw new Error('Pengguna tidak ditemukan');
  assertActorCanManageTarget(actor, existing.role_name, undefined, db);
  if (id === 1) throw new Error('Akun Administrator Utama tidak boleh dihapus!');
  invalidateUserSessions(id);
  return db.prepare('DELETE FROM users WHERE id = ?').run(id);
}
