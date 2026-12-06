import { getDatabase } from '../db/connection.js';

export function logExamEvent(
  examSessionId: number | null,
  studentId: number | null,
  eventType: string,
  details?: string,
  ipAddress?: string
) {
  try {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO exam_logs (exam_session_id, student_id, event_type, details, ip_address)
      VALUES (?, ?, ?, ?, ?)
    `).run(examSessionId, studentId, eventType, details || null, ipAddress || null);
  } catch (err) {
    console.error('[AuditService] Failed to record exam log:', err);
  }
}

export function logAuditEvent(
  userId: number | null,
  action: string,
  module: string,
  details?: string,
  ipAddress?: string
) {
  try {
    const db = getDatabase();
    db.prepare(`
      INSERT INTO audit_logs (user_id, action, module, details, ip_address)
      VALUES (?, ?, ?, ?, ?)
    `).run(userId, action, module, details || null, ipAddress || null);
  } catch (err) {
    console.error('[AuditService] Failed to record audit log:', err);
  }
}

export function getExamLogs(sessionId: number) {
  const db = getDatabase();
  return db
    .prepare('SELECT * FROM exam_logs WHERE exam_session_id = ? ORDER BY created_at DESC')
    .all(sessionId);
}

export function getAuditLogs(limit: number = 100) {
  const db = getDatabase();
  return db
    .prepare(`
      SELECT al.*, u.username, u.full_name, r.display_name as role_name
      FROM audit_logs al
      LEFT JOIN users u ON u.id = al.user_id
      LEFT JOIN roles r ON r.id = u.role_id
      ORDER BY al.id DESC
      LIMIT ?
    `)
    .all(limit);
}
