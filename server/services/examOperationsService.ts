import { writeWorkbookToXlsxBuffer } from './spreadsheetEngine.js';
import { getDatabase } from '../db/connection.js';
import { logAuditEvent } from './auditService.js';
import { getActiveAcademicYearId } from './schoolModulesService.js';
import { sanitizeSpreadsheetRow } from './securityUtils.js';

const TIME_HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

// ============================================================================
// 1. MASTER SESI UJIAN (EXAM TIME SESSIONS)
// ============================================================================

export function getAllExamTimeSessions() {
  const db = getDatabase();
  const ayId = (() => {
    try {
      return getActiveAcademicYearId();
    } catch {
      return 0;
    }
  })();

  return db.prepare(`
    SELECT ets.*,
      (SELECT COUNT(*) FROM exam_participant_assignments epa
       WHERE epa.exam_time_session_id = ets.id AND epa.academic_year_id = ?) as assigned_count
    FROM exam_time_sessions ets
    ORDER BY ets.is_active DESC, ets.start_time ASC, ets.code ASC
  `).all(ayId);
}

export function createExamTimeSession(
  data: { code: string; name: string; start_time: string; end_time: string; is_active?: boolean },
  actorUserId?: number
) {
  const db = getDatabase();
  const code = String(data.code || '').trim().toUpperCase();
  const name = String(data.name || '').trim();
  const startTime = String(data.start_time || '').trim();
  const endTime = String(data.end_time || '').trim();

  if (!code || code.length < 2 || code.length > 24) {
    throw new Error('Kode Sesi wajib diisi (2-24 karakter).');
  }
  if (!name || name.length < 2 || name.length > 80) {
    throw new Error('Nama Sesi wajib diisi.');
  }
  if (!TIME_HHMM_REGEX.test(startTime) || !TIME_HHMM_REGEX.test(endTime)) {
    throw new Error('Format jam sesi harus HH:MM (contoh: 07:30).');
  }
  if (startTime >= endTime) {
    throw new Error('Jam mulai sesi harus lebih awal daripada jam selesai.');
  }

  const dup = db.prepare('SELECT id FROM exam_time_sessions WHERE LOWER(code) = LOWER(?)').get(code);
  if (dup) throw new Error(`Kode Sesi "${code}" sudah terdaftar.`);

  const res = db
    .prepare(`
      INSERT INTO exam_time_sessions (code, name, start_time, end_time, is_active)
      VALUES (?, ?, ?, ?, ?)
    `)
    .run(code, name, startTime, endTime, data.is_active === false ? 0 : 1);

  const id = Number(res.lastInsertRowid);
  logAuditEvent(
    actorUserId ?? null,
    'CREATE_EXAM_TIME_SESSION',
    'ExamTimeSession',
    `Menambahkan Sesi Ujian "${name}" (${code}, ${startTime}-${endTime}).`
  );
  return db.prepare('SELECT * FROM exam_time_sessions WHERE id = ?').get(id);
}

export function updateExamTimeSession(
  id: number,
  data: { code?: string; name?: string; start_time?: string; end_time?: string; is_active?: boolean },
  actorUserId?: number
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM exam_time_sessions WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Sesi Ujian tidak ditemukan.');

  const code = data.code !== undefined ? String(data.code).trim().toUpperCase() : existing.code;
  const name = data.name !== undefined ? String(data.name).trim() : existing.name;
  const startTime = data.start_time !== undefined ? String(data.start_time).trim() : existing.start_time;
  const endTime = data.end_time !== undefined ? String(data.end_time).trim() : existing.end_time;

  if (!code || code.length < 2) throw new Error('Kode Sesi tidak valid.');
  if (!name || name.length < 2) throw new Error('Nama Sesi tidak valid.');
  if (!TIME_HHMM_REGEX.test(startTime) || !TIME_HHMM_REGEX.test(endTime)) {
    throw new Error('Format jam sesi harus HH:MM.');
  }
  if (startTime >= endTime) {
    throw new Error('Jam mulai sesi harus lebih awal daripada jam selesai.');
  }

  const dup = db.prepare('SELECT id FROM exam_time_sessions WHERE LOWER(code) = LOWER(?) AND id != ?').get(code, id);
  if (dup) throw new Error(`Kode Sesi "${code}" sudah digunakan.`);

  db.prepare(`
    UPDATE exam_time_sessions
    SET code = ?, name = ?, start_time = ?, end_time = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(code, name, startTime, endTime, data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active, id);

  logAuditEvent(
    actorUserId ?? null,
    'UPDATE_EXAM_TIME_SESSION',
    'ExamTimeSession',
    `Memperbarui Sesi Ujian #${id}: "${name}" (${startTime}-${endTime}).`
  );
  return db.prepare('SELECT * FROM exam_time_sessions WHERE id = ?').get(id);
}

export function deleteExamTimeSession(id: number, actorUserId?: number) {
  const db = getDatabase();
  const existing = db.prepare('SELECT id, code, name FROM exam_time_sessions WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Sesi Ujian tidak ditemukan.');

  const assigned = (db.prepare('SELECT COUNT(*) as c FROM exam_participant_assignments WHERE exam_time_session_id = ?').get(id) as { c: number }).c;
  if (assigned > 0) {
    throw new Error(`Sesi "${existing.name}" masih digunakan oleh ${assigned} peserta. Kosongkan penempatan peserta terlebih dahulu.`);
  }

  db.prepare('DELETE FROM exam_time_sessions WHERE id = ?').run(id);
  logAuditEvent(
    actorUserId ?? null,
    'DELETE_EXAM_TIME_SESSION',
    'ExamTimeSession',
    `Menghapus Sesi Ujian "${existing.name}" (${existing.code}).`
  );
  return { success: true };
}

// ============================================================================
// 2. MASTER RUANG UJIAN (EXAM ROOMS)
// ============================================================================

export function getAllExamRooms() {
  const db = getDatabase();
  const ayId = (() => {
    try {
      return getActiveAcademicYearId();
    } catch {
      return 0;
    }
  })();

  return db.prepare(`
    SELECT er.*,
           sup.full_name as supervisor_name,
           sup.nip as supervisor_nip,
           (SELECT COUNT(*) FROM exam_participant_assignments epa
            WHERE epa.exam_room_id = er.id AND epa.academic_year_id = ?) as assigned_count
    FROM exam_rooms er
    LEFT JOIN supervisors sup ON sup.id = er.supervisor_id
    ORDER BY er.is_active DESC, er.code ASC
  `).all(ayId);
}

export function createExamRoom(
  data: {
    code: string;
    name: string;
    location?: string;
    capacity: number;
    supervisor_id?: number | null;
    is_active?: boolean;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const code = String(data.code || '').trim().toUpperCase();
  const name = String(data.name || '').trim();
  const capacity = Math.floor(Number(data.capacity));

  if (!code || code.length < 2 || code.length > 24) {
    throw new Error('Kode Ruang wajib diisi (2-24 karakter).');
  }
  if (!name || name.length < 2 || name.length > 100) {
    throw new Error('Nama Ruang wajib diisi.');
  }
  if (!Number.isFinite(capacity) || capacity < 1 || capacity > 500) {
    throw new Error('Kapasitas ruang harus antara 1 sampai 500 kursi.');
  }

  const dup = db.prepare('SELECT id FROM exam_rooms WHERE LOWER(code) = LOWER(?)').get(code);
  if (dup) throw new Error(`Kode Ruang "${code}" sudah terdaftar.`);

  let supervisorId: number | null = null;
  if (data.supervisor_id) {
    const sup = db.prepare('SELECT id FROM supervisors WHERE id = ?').get(Number(data.supervisor_id));
    if (!sup) throw new Error('Pengawas ruang tidak ditemukan.');
    supervisorId = Number(data.supervisor_id);
  }

  const res = db
    .prepare(`
      INSERT INTO exam_rooms (code, name, location, capacity, supervisor_id, is_active)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      code,
      name,
      data.location ? String(data.location).trim().slice(0, 120) : null,
      capacity,
      supervisorId,
      data.is_active === false ? 0 : 1
    );

  const id = Number(res.lastInsertRowid);
  logAuditEvent(
    actorUserId ?? null,
    'CREATE_EXAM_ROOM',
    'ExamRoom',
    `Menambahkan Ruang Ujian "${name}" (${code}, kapasitas ${capacity} kursi).`
  );
  return db.prepare('SELECT * FROM exam_rooms WHERE id = ?').get(id);
}

export function updateExamRoom(
  id: number,
  data: {
    code?: string;
    name?: string;
    location?: string | null;
    capacity?: number;
    supervisor_id?: number | null;
    is_active?: boolean;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM exam_rooms WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Ruang Ujian tidak ditemukan.');

  const code = data.code !== undefined ? String(data.code).trim().toUpperCase() : existing.code;
  const name = data.name !== undefined ? String(data.name).trim() : existing.name;
  const capacity = data.capacity !== undefined ? Math.floor(Number(data.capacity)) : existing.capacity;

  if (!code || code.length < 2) throw new Error('Kode Ruang tidak valid.');
  if (!name || name.length < 2) throw new Error('Nama Ruang tidak valid.');
  if (!Number.isFinite(capacity) || capacity < 1 || capacity > 500) {
    throw new Error('Kapasitas ruang harus antara 1 sampai 500 kursi.');
  }

  const dup = db.prepare('SELECT id FROM exam_rooms WHERE LOWER(code) = LOWER(?) AND id != ?').get(code, id);
  if (dup) throw new Error(`Kode Ruang "${code}" sudah digunakan.`);

  let supervisorId: number | null = existing.supervisor_id ?? null;
  if (data.supervisor_id !== undefined) {
    if (data.supervisor_id === null || String(data.supervisor_id) === '') {
      supervisorId = null;
    } else {
      const sup = db.prepare('SELECT id FROM supervisors WHERE id = ?').get(Number(data.supervisor_id));
      if (!sup) throw new Error('Pengawas ruang tidak ditemukan.');
      supervisorId = Number(data.supervisor_id);
    }
  }

  db.prepare(`
    UPDATE exam_rooms
    SET code = ?, name = ?, location = ?, capacity = ?, supervisor_id = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(
    code,
    name,
    data.location !== undefined ? (data.location ? String(data.location).trim().slice(0, 120) : null) : existing.location,
    capacity,
    supervisorId,
    data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active,
    id
  );

  logAuditEvent(
    actorUserId ?? null,
    'UPDATE_EXAM_ROOM',
    'ExamRoom',
    `Memperbarui Ruang Ujian #${id}: "${name}" (${code}, kapasitas ${capacity}).`
  );
  return db.prepare('SELECT * FROM exam_rooms WHERE id = ?').get(id);
}

export function deleteExamRoom(id: number, actorUserId?: number) {
  const db = getDatabase();
  const existing = db.prepare('SELECT id, code, name FROM exam_rooms WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Ruang Ujian tidak ditemukan.');

  const assigned = (db.prepare('SELECT COUNT(*) as c FROM exam_participant_assignments WHERE exam_room_id = ?').get(id) as { c: number }).c;
  if (assigned > 0) {
    throw new Error(`Ruang "${existing.name}" masih memiliki ${assigned} peserta terdaftar. Pindahkan atau kosongkan peserta terlebih dahulu.`);
  }

  db.prepare('DELETE FROM exam_rooms WHERE id = ?').run(id);
  logAuditEvent(
    actorUserId ?? null,
    'DELETE_EXAM_ROOM',
    'ExamRoom',
    `Menghapus Ruang Ujian "${existing.name}" (${existing.code}).`
  );
  return { success: true };
}

// ============================================================================
// 3. ATUR RUANG / SESI & NOMOR PESERTA (ANTI-DUPLIKASI + VALIDASI KAPASITAS)
// ============================================================================

export function getParticipantAssignments(filters?: {
  academicYearId?: number;
  classId?: number;
  departmentId?: number;
  roomId?: number;
  sessionId?: number;
  search?: string;
  onlyUnassigned?: boolean;
}) {
  const db = getDatabase();
  const ayId = filters?.academicYearId || getActiveAcademicYearId();

  let sql = `
    SELECT s.id as student_id, s.nis, s.nisn, s.full_name, s.gender,
           c.id as class_id, c.name as class_name,
           d.id as department_id, d.code as department_code, d.name as department_name,
           u.username,
           epa.id as assignment_id,
           epa.exam_room_id,
           epa.exam_time_session_id,
           epa.participant_number,
           epa.seat_number,
           er.code as room_code, er.name as room_name, er.capacity as room_capacity,
           ets.code as session_code, ets.name as session_name, ets.start_time as session_start_time, ets.end_time as session_end_time
    FROM students s
    JOIN classes c ON c.id = s.class_id
    JOIN departments d ON d.id = s.department_id
    JOIN users u ON u.id = s.user_id
    LEFT JOIN exam_participant_assignments epa ON epa.student_id = s.id AND epa.academic_year_id = ?
    LEFT JOIN exam_rooms er ON er.id = epa.exam_room_id
    LEFT JOIN exam_time_sessions ets ON ets.id = epa.exam_time_session_id
    WHERE s.is_active = 1
  `;
  const params: (string | number)[] = [ayId];

  if (filters?.classId) {
    sql += ' AND s.class_id = ?';
    params.push(filters.classId);
  }
  if (filters?.departmentId) {
    sql += ' AND s.department_id = ?';
    params.push(filters.departmentId);
  }
  if (filters?.roomId) {
    sql += ' AND epa.exam_room_id = ?';
    params.push(filters.roomId);
  }
  if (filters?.sessionId) {
    sql += ' AND epa.exam_time_session_id = ?';
    params.push(filters.sessionId);
  }
  if (filters?.onlyUnassigned) {
    sql += ' AND (epa.exam_room_id IS NULL OR epa.exam_time_session_id IS NULL)';
  }
  if (filters?.search && filters.search.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    sql += ' AND (LOWER(s.full_name) LIKE ? OR LOWER(s.nis) LIKE ? OR LOWER(COALESCE(epa.participant_number, \'\')) LIKE ?)';
    params.push(q, q, q);
  }

  sql += ' ORDER BY COALESCE(er.code, \'ZZZ\') ASC, COALESCE(ets.start_time, \'99:99\') ASC, COALESCE(epa.seat_number, 999999) ASC, c.name ASC, s.full_name ASC';
  const rows = db.prepare(sql).all(...params) as any[];

  // Summary counts
  const summary = {
    academicYearId: ayId,
    totalStudents: rows.length,
    assignedRoomSession: rows.filter((r) => r.exam_room_id && r.exam_time_session_id).length,
    withParticipantNumber: rows.filter((r) => r.participant_number && String(r.participant_number).trim() !== '').length
  };

  return { rows, summary };
}

export function upsertSingleParticipantAssignment(
  data: {
    student_id: number;
    academic_year_id?: number;
    exam_room_id?: number | null;
    exam_time_session_id?: number | null;
    participant_number?: string | null;
    seat_number?: number | null;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const ayId = data.academic_year_id || getActiveAcademicYearId();

  const student = db.prepare('SELECT id, nis, full_name FROM students WHERE id = ?').get(data.student_id) as
    | { id: number; nis: string; full_name: string }
    | undefined;
  if (!student) throw new Error('Peserta didik tidak ditemukan.');

  const existing = db
    .prepare('SELECT * FROM exam_participant_assignments WHERE student_id = ? AND academic_year_id = ?')
    .get(data.student_id, ayId) as any;

  const roomId = data.exam_room_id !== undefined ? (data.exam_room_id ? Number(data.exam_room_id) : null) : existing?.exam_room_id ?? null;
  const sessionId =
    data.exam_time_session_id !== undefined
      ? (data.exam_time_session_id ? Number(data.exam_time_session_id) : null)
      : existing?.exam_time_session_id ?? null;
  const participantNumber =
    data.participant_number !== undefined
      ? (data.participant_number && String(data.participant_number).trim() ? String(data.participant_number).trim().toUpperCase() : null)
      : existing?.participant_number ?? null;
  const seatNumber =
    data.seat_number !== undefined
      ? (data.seat_number ? Math.max(1, Math.floor(Number(data.seat_number))) : null)
      : existing?.seat_number ?? null;

  // Validate FK + Room capacity per (room, session, academic_year)
  if (roomId) {
    const room = db.prepare('SELECT id, name, capacity FROM exam_rooms WHERE id = ?').get(roomId) as
      | { id: number; name: string; capacity: number }
      | undefined;
    if (!room) throw new Error('Ruang Ujian tidak ditemukan.');

    if (sessionId) {
      const currentOccupancy = (
        db
          .prepare(`
            SELECT COUNT(*) as c FROM exam_participant_assignments
            WHERE academic_year_id = ? AND exam_room_id = ? AND exam_time_session_id = ? AND student_id != ?
          `)
          .get(ayId, roomId, sessionId, data.student_id) as { c: number }
      ).c;

      if (currentOccupancy >= room.capacity) {
        throw new Error(
          `Kapasitas Ruang "${room.name}" pada sesi ini sudah penuh (${currentOccupancy}/${room.capacity} peserta).`
        );
      }
    }
  }

  if (sessionId) {
    const sess = db.prepare('SELECT id FROM exam_time_sessions WHERE id = ?').get(sessionId);
    if (!sess) throw new Error('Sesi Ujian tidak ditemukan.');
  }

  // Validate unique participant number
  if (participantNumber) {
    const dupNum = db
      .prepare(`
        SELECT student_id FROM exam_participant_assignments
        WHERE academic_year_id = ? AND LOWER(participant_number) = LOWER(?) AND student_id != ?
      `)
      .get(ayId, participantNumber, data.student_id);
    if (dupNum) {
      throw new Error(`Nomor Peserta "${participantNumber}" sudah digunakan oleh peserta lain.`);
    }
  }

  db.prepare(`
    INSERT INTO exam_participant_assignments (
      student_id, academic_year_id, exam_room_id, exam_time_session_id, participant_number, seat_number
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, academic_year_id) DO UPDATE SET
      exam_room_id = excluded.exam_room_id,
      exam_time_session_id = excluded.exam_time_session_id,
      participant_number = excluded.participant_number,
      seat_number = excluded.seat_number,
      updated_at = CURRENT_TIMESTAMP
  `).run(data.student_id, ayId, roomId, sessionId, participantNumber, seatNumber);

  logAuditEvent(
    actorUserId ?? null,
    'ASSIGN_PARTICIPANT_ROOM_SESSION',
    'ExamAssignment',
    `Memperbarui penempatan peserta ${student.full_name} (NIS ${student.nis}): Ruang=${roomId ?? '-'}, Sesi=${sessionId ?? '-'}, No.Peserta=${participantNumber ?? '-'}.`
  );

  return db
    .prepare('SELECT * FROM exam_participant_assignments WHERE student_id = ? AND academic_year_id = ?')
    .get(data.student_id, ayId);
}

/**
 * Distributes students into active exam rooms and sessions respecting capacity with ZERO duplicates.
 */
export function autoAllocateRoomAndSession(
  options: {
    academicYearId?: number;
    classId?: number;
    departmentId?: number;
    roomIds?: number[];
    sessionIds?: number[];
    overwriteExisting?: boolean;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const ayId = options.academicYearId || getActiveAcademicYearId();

  // Fetch target rooms
  let rooms = db
    .prepare('SELECT id, code, name, capacity FROM exam_rooms WHERE is_active = 1 ORDER BY code ASC')
    .all() as Array<{ id: number; code: string; name: string; capacity: number }>;
  if (options.roomIds && options.roomIds.length > 0) {
    const idSet = new Set(options.roomIds.map(Number));
    rooms = rooms.filter((r) => idSet.has(r.id));
  }
  if (rooms.length === 0) {
    throw new Error('Tidak ada Ruang Ujian aktif yang tersedia. Tambahkan Ruang Ujian terlebih dahulu.');
  }

  // Fetch target sessions
  let sessions = db
    .prepare('SELECT id, code, name, start_time FROM exam_time_sessions WHERE is_active = 1 ORDER BY start_time ASC, code ASC')
    .all() as Array<{ id: number; code: string; name: string; start_time: string }>;
  if (options.sessionIds && options.sessionIds.length > 0) {
    const idSet = new Set(options.sessionIds.map(Number));
    sessions = sessions.filter((s) => idSet.has(s.id));
  }
  if (sessions.length === 0) {
    throw new Error('Tidak ada Sesi Ujian aktif yang tersedia. Tambahkan Sesi Ujian terlebih dahulu.');
  }

  // Fetch target active students
  let studentSql = `
    SELECT s.id, s.nis, s.full_name, c.name as class_name
    FROM students s
    JOIN classes c ON c.id = s.class_id
    LEFT JOIN exam_participant_assignments epa ON epa.student_id = s.id AND epa.academic_year_id = ?
    WHERE s.is_active = 1
  `;
  const params: (string | number)[] = [ayId];
  if (options.classId) {
    studentSql += ' AND s.class_id = ?';
    params.push(options.classId);
  }
  if (options.departmentId) {
    studentSql += ' AND s.department_id = ?';
    params.push(options.departmentId);
  }
  if (!options.overwriteExisting) {
    studentSql += ' AND (epa.exam_room_id IS NULL OR epa.exam_time_session_id IS NULL)';
  }
  studentSql += ' ORDER BY c.name ASC, s.full_name ASC';

  const students = db.prepare(studentSql).all(...params) as Array<{ id: number; nis: string; full_name: string }>;
  if (students.length === 0) {
    return { allocatedCount: 0, unallocatedCount: 0, message: 'Semua peserta pada filter ini sudah memiliki ruang dan sesi.' };
  }

  const targetStudentIds = new Set(students.map((s) => s.id));

  // Build slot buckets: iterate sessions then rooms (fill Sesi 1 across all rooms, then Sesi 2, etc.)
  const slots: Array<{ roomId: number; sessionId: number; capacity: number; occupied: number }> = [];
  for (const sess of sessions) {
    for (const room of rooms) {
      // Count existing assignments NOT in our overwrite target list
      const existingRows = db
        .prepare(`
          SELECT student_id FROM exam_participant_assignments
          WHERE academic_year_id = ? AND exam_room_id = ? AND exam_time_session_id = ?
        `)
        .all(ayId, room.id, sess.id) as Array<{ student_id: number }>;
      const fixedCount = existingRows.filter((r) => !targetStudentIds.has(r.student_id)).length;
      slots.push({
        roomId: room.id,
        sessionId: sess.id,
        capacity: room.capacity,
        occupied: fixedCount
      });
    }
  }

  const totalAvailableCapacity = slots.reduce((sum, sl) => sum + Math.max(0, sl.capacity - sl.occupied), 0);
  if (totalAvailableCapacity < students.length) {
    throw new Error(
      `Kapasitas gabungan ruang & sesi tidak mencukupi: tersedia ${totalAvailableCapacity} kursi untuk ${students.length} peserta. Tambah ruang atau sesi ujian.`
    );
  }

  let slotIndex = 0;
  let allocatedCount = 0;

  db.exec('BEGIN TRANSACTION;');
  try {
    const upsertStmt = db.prepare(`
      INSERT INTO exam_participant_assignments (
        student_id, academic_year_id, exam_room_id, exam_time_session_id, seat_number
      ) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(student_id, academic_year_id) DO UPDATE SET
        exam_room_id = excluded.exam_room_id,
        exam_time_session_id = excluded.exam_time_session_id,
        seat_number = excluded.seat_number,
        updated_at = CURRENT_TIMESTAMP
    `);

    for (const student of students) {
      while (slotIndex < slots.length && slots[slotIndex].occupied >= slots[slotIndex].capacity) {
        slotIndex++;
      }
      if (slotIndex >= slots.length) break;
      const slot = slots[slotIndex];
      slot.occupied += 1;
      upsertStmt.run(student.id, ayId, slot.roomId, slot.sessionId, slot.occupied);
      allocatedCount++;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAuditEvent(
    actorUserId ?? null,
    'AUTO_ALLOCATE_ROOM_SESSION',
    'ExamAssignment',
    `Distribusi otomatis ${allocatedCount} peserta ke ${rooms.length} ruang & ${sessions.length} sesi (TA #${ayId}).`
  );

  return {
    allocatedCount,
    unallocatedCount: students.length - allocatedCount,
    message: `Berhasil mendistribusikan ${allocatedCount} peserta ke ruang dan sesi tanpa duplikasi.`
  };
}

export function clearRoomSessionAllocations(
  options: { academicYearId?: number; classId?: number; roomId?: number },
  actorUserId?: number
) {
  const db = getDatabase();
  const ayId = options.academicYearId || getActiveAcademicYearId();

  let sql = `
    UPDATE exam_participant_assignments
    SET exam_room_id = NULL, exam_time_session_id = NULL, seat_number = NULL, updated_at = CURRENT_TIMESTAMP
    WHERE academic_year_id = ?
  `;
  const params: number[] = [ayId];
  if (options.roomId) {
    sql += ' AND exam_room_id = ?';
    params.push(options.roomId);
  }
  if (options.classId) {
    sql += ' AND student_id IN (SELECT id FROM students WHERE class_id = ?)';
    params.push(options.classId);
  }

  const info = db.prepare(sql).run(...params);
  const clearedCount = Number(info.changes ?? 0);

  logAuditEvent(
    actorUserId ?? null,
    'CLEAR_ROOM_SESSION_ALLOCATION',
    'ExamAssignment',
    `Mengosongkan penempatan ruang/sesi untuk ${clearedCount} peserta (Nomor Peserta tetap dipertahankan).`
  );

  return { clearedCount };
}

export function generateBatchParticipantNumbers(
  options: {
    academicYearId?: number;
    prefix?: string;
    startSequence?: number;
    paddingLength?: number;
    classId?: number;
    departmentId?: number;
    overwriteExisting?: boolean;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const ayId = options.academicYearId || getActiveAcademicYearId();
  const prefix = String(options.prefix || 'TKA-2026').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!prefix || prefix.length < 2 || prefix.length > 20) {
    throw new Error('Prefix Nomor Peserta wajib diisi (2-20 karakter huruf/angka/tanda hubung).');
  }
  const padLen = Math.min(6, Math.max(3, Math.floor(Number(options.paddingLength || 4))));
  let seq = Math.max(1, Math.floor(Number(options.startSequence || 1)));

  let sql = `
    SELECT s.id, s.nis, s.full_name, d.code as department_code, c.name as class_name,
           epa.participant_number
    FROM students s
    JOIN classes c ON c.id = s.class_id
    JOIN departments d ON d.id = s.department_id
    LEFT JOIN exam_participant_assignments epa ON epa.student_id = s.id AND epa.academic_year_id = ?
    WHERE s.is_active = 1
  `;
  const params: (string | number)[] = [ayId];
  if (options.classId) {
    sql += ' AND s.class_id = ?';
    params.push(options.classId);
  }
  if (options.departmentId) {
    sql += ' AND s.department_id = ?';
    params.push(options.departmentId);
  }
  if (!options.overwriteExisting) {
    sql += " AND (epa.participant_number IS NULL OR TRIM(epa.participant_number) = '')";
  }
  sql += ' ORDER BY d.code ASC, c.name ASC, s.full_name ASC';

  const targets = db.prepare(sql).all(...params) as Array<{
    id: number;
    nis: string;
    full_name: string;
    department_code: string;
  }>;

  if (targets.length === 0) {
    return { generatedCount: 0, message: 'Semua peserta pada filter ini sudah memiliki Nomor Peserta.' };
  }

  const targetIds = new Set(targets.map((t) => t.id));
  // Collect all already-used participant numbers in this academic year outside target set
  const existingUsedRows = db
    .prepare(`
      SELECT student_id, participant_number FROM exam_participant_assignments
      WHERE academic_year_id = ? AND participant_number IS NOT NULL AND TRIM(participant_number) != ''
    `)
    .all(ayId) as Array<{ student_id: number; participant_number: string }>;

  const usedNumbers = new Set(
    existingUsedRows
      .filter((r) => !options.overwriteExisting || !targetIds.has(r.student_id))
      .map((r) => r.participant_number.toUpperCase())
  );

  db.exec('BEGIN TRANSACTION;');
  try {
    if (options.overwriteExisting) {
      // Temporarily null out target participant numbers so re-numbering never trips UNIQUE index mid-loop
      const clearStmt = db.prepare(
        'UPDATE exam_participant_assignments SET participant_number = NULL WHERE student_id = ? AND academic_year_id = ?'
      );
      for (const t of targets) {
        clearStmt.run(t.id, ayId);
      }
    }

    const upsertStmt = db.prepare(`
      INSERT INTO exam_participant_assignments (student_id, academic_year_id, participant_number)
      VALUES (?, ?, ?)
      ON CONFLICT(student_id, academic_year_id) DO UPDATE SET
        participant_number = excluded.participant_number,
        updated_at = CURRENT_TIMESTAMP
    `);

    for (const student of targets) {
      let candidate = '';
      while (true) {
        candidate = `${prefix}-${String(seq).padStart(padLen, '0')}`;
        seq++;
        if (!usedNumbers.has(candidate.toUpperCase())) {
          usedNumbers.add(candidate.toUpperCase());
          break;
        }
      }
      upsertStmt.run(student.id, ayId, candidate);
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logAuditEvent(
    actorUserId ?? null,
    'GENERATE_PARTICIPANT_NUMBERS',
    'ExamAssignment',
    `Generate otomatis ${targets.length} Nomor Peserta unik (prefix: ${prefix}, overwrite=${Boolean(options.overwriteExisting)}).`
  );

  return {
    generatedCount: targets.length,
    message: `Berhasil membuat ${targets.length} Nomor Peserta unik dengan prefix ${prefix}.`
  };
}

// ============================================================================
// 4. PENGUMUMAN UJIAN (EXAM ANNOUNCEMENTS)
// ============================================================================

const VALID_TARGET_ROLES = new Set(['ALL', 'peserta', 'guru', 'pengawas', 'operator']);
const VALID_PRIORITIES = new Set(['NORMAL', 'IMPORTANT', 'URGENT']);

export function getAllAnnouncements() {
  const db = getDatabase();
  return db.prepare(`
    SELECT ea.*, u.full_name as creator_name, u.username as creator_username
    FROM exam_announcements ea
    LEFT JOIN users u ON u.id = ea.created_by
    ORDER BY ea.is_active DESC,
             CASE ea.priority WHEN 'URGENT' THEN 1 WHEN 'IMPORTANT' THEN 2 ELSE 3 END ASC,
             ea.published_at DESC, ea.id DESC
  `).all();
}

export function getActiveAnnouncementsForRole(roleName: string) {
  const db = getDatabase();
  const safeRole = VALID_TARGET_ROLES.has(roleName) ? roleName : 'ALL';
  return db.prepare(`
    SELECT ea.id, ea.title, ea.content, ea.target_role, ea.priority, ea.published_at, ea.expires_at,
           u.full_name as creator_name
    FROM exam_announcements ea
    LEFT JOIN users u ON u.id = ea.created_by
    WHERE ea.is_active = 1
      AND (ea.target_role = 'ALL' OR ea.target_role = ?)
      AND (ea.expires_at IS NULL OR TRIM(ea.expires_at) = '' OR datetime(ea.expires_at) >= datetime('now', 'localtime'))
    ORDER BY CASE ea.priority WHEN 'URGENT' THEN 1 WHEN 'IMPORTANT' THEN 2 ELSE 3 END ASC,
             ea.published_at DESC, ea.id DESC
    LIMIT 10
  `).all(safeRole);
}

export function createAnnouncement(
  data: {
    title: string;
    content: string;
    target_role?: string;
    priority?: string;
    is_active?: boolean;
    expires_at?: string | null;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const title = String(data.title || '').trim();
  const content = String(data.content || '').trim();
  const targetRole = String(data.target_role || 'ALL').trim();
  const priority = String(data.priority || 'NORMAL').trim().toUpperCase();

  if (!title || title.length < 3 || title.length > 160) {
    throw new Error('Judul pengumuman wajib diisi (3-160 karakter).');
  }
  if (!content || content.length < 5 || content.length > 2000) {
    throw new Error('Isi pengumuman wajib diisi (minimal 5 karakter).');
  }
  if (!VALID_TARGET_ROLES.has(targetRole)) {
    throw new Error('Target peran pengumuman tidak valid.');
  }
  if (!VALID_PRIORITIES.has(priority)) {
    throw new Error('Prioritas pengumuman harus NORMAL, IMPORTANT, atau URGENT.');
  }

  const expiresAt = data.expires_at && String(data.expires_at).trim() ? String(data.expires_at).trim() : null;

  const res = db
    .prepare(`
      INSERT INTO exam_announcements (title, content, target_role, priority, is_active, expires_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(title, content, targetRole, priority, data.is_active === false ? 0 : 1, expiresAt, actorUserId ?? null);

  const id = Number(res.lastInsertRowid);
  logAuditEvent(
    actorUserId ?? null,
    'CREATE_ANNOUNCEMENT',
    'Announcement',
    `Menerbitkan pengumuman "${title}" (Target: ${targetRole}, Prioritas: ${priority}).`
  );
  return db.prepare('SELECT * FROM exam_announcements WHERE id = ?').get(id);
}

export function updateAnnouncement(
  id: number,
  data: {
    title?: string;
    content?: string;
    target_role?: string;
    priority?: string;
    is_active?: boolean;
    expires_at?: string | null;
  },
  actorUserId?: number
) {
  const db = getDatabase();
  const existing = db.prepare('SELECT * FROM exam_announcements WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Pengumuman tidak ditemukan.');

  const title = data.title !== undefined ? String(data.title).trim() : existing.title;
  const content = data.content !== undefined ? String(data.content).trim() : existing.content;
  const targetRole = data.target_role !== undefined ? String(data.target_role).trim() : existing.target_role;
  const priority = data.priority !== undefined ? String(data.priority).trim().toUpperCase() : existing.priority;

  if (!title || title.length < 3) throw new Error('Judul pengumuman tidak valid.');
  if (!content || content.length < 5) throw new Error('Isi pengumuman tidak valid.');
  if (!VALID_TARGET_ROLES.has(targetRole)) throw new Error('Target peran pengumuman tidak valid.');
  if (!VALID_PRIORITIES.has(priority)) throw new Error('Prioritas pengumuman tidak valid.');

  const expiresAt =
    data.expires_at !== undefined
      ? (data.expires_at && String(data.expires_at).trim() ? String(data.expires_at).trim() : null)
      : existing.expires_at;

  db.prepare(`
    UPDATE exam_announcements
    SET title = ?, content = ?, target_role = ?, priority = ?, is_active = ?, expires_at = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(title, content, targetRole, priority, data.is_active !== undefined ? (data.is_active ? 1 : 0) : existing.is_active, expiresAt, id);

  logAuditEvent(
    actorUserId ?? null,
    'UPDATE_ANNOUNCEMENT',
    'Announcement',
    `Memperbarui pengumuman #${id}: "${title}".`
  );
  return db.prepare('SELECT * FROM exam_announcements WHERE id = ?').get(id);
}

export function deleteAnnouncement(id: number, actorUserId?: number) {
  const db = getDatabase();
  const existing = db.prepare('SELECT id, title FROM exam_announcements WHERE id = ?').get(id) as any;
  if (!existing) throw new Error('Pengumuman tidak ditemukan.');

  db.prepare('DELETE FROM exam_announcements WHERE id = ?').run(id);
  logAuditEvent(
    actorUserId ?? null,
    'DELETE_ANNOUNCEMENT',
    'Announcement',
    `Menghapus pengumuman "${existing.title}".`
  );
  return { success: true };
}

// ============================================================================
// 5. REKAP NILAI LINTAS JADWAL / MATA PELAJARAN (REAL EXAM_RESULTS AGGREGATION)
// ============================================================================

export interface GradeRecapFilters {
  academicYearId?: number;
  classId?: number;
  departmentId?: number;
  subjectId?: number;
  examPackageId?: number;
  teacherId?: number; // restricts guru to their own question banks / schedules
}

export function getGradeRecap(filters: GradeRecapFilters = {}) {
  const db = getDatabase();
  const ayId = filters.academicYearId || (() => {
    try {
      return getActiveAcademicYearId();
    } catch {
      return 0;
    }
  })();

  // Read KKM & grade thresholds from report_card_settings (fallback to defaults)
  const reportCfg = db
    .prepare('SELECT kkm_default, grade_a_min, grade_b_min, grade_c_min FROM report_card_settings WHERE academic_year_id = ?')
    .get(ayId) as { kkm_default: number; grade_a_min: number; grade_b_min: number; grade_c_min: number } | undefined;

  const kkm = reportCfg?.kkm_default ?? 75;
  const gA = reportCfg?.grade_a_min ?? 90;
  const gB = reportCfg?.grade_b_min ?? 80;
  const gC = reportCfg?.grade_c_min ?? 70;

  // 1. Fetch matching exam schedules (columns of the recap matrix)
  let schedSql = `
    SELECT es.id, es.code, es.title, es.exam_package_id,
           ep.title as package_name,
           s.id as subject_id, s.code as subject_code, s.name as subject_name
    FROM exam_schedules es
    JOIN question_banks qb ON qb.id = es.question_bank_id
    JOIN subjects s ON s.id = qb.subject_id
    LEFT JOIN exam_packages ep ON ep.id = es.exam_package_id
    WHERE es.academic_year_id = ?
  `;
  const schedParams: number[] = [ayId];
  if (filters.subjectId) {
    schedSql += ' AND qb.subject_id = ?';
    schedParams.push(filters.subjectId);
  }
  if (filters.examPackageId) {
    schedSql += ' AND es.exam_package_id = ?';
    schedParams.push(filters.examPackageId);
  }
  if (filters.teacherId) {
    schedSql += ' AND qb.teacher_id = ?';
    schedParams.push(filters.teacherId);
  }
  schedSql += ' ORDER BY s.name ASC, es.start_time ASC';
  const schedules = db.prepare(schedSql).all(...schedParams) as Array<{
    id: number;
    code: string;
    title: string;
    exam_package_id: number | null;
    package_name: string | null;
    subject_id: number;
    subject_code: string;
    subject_name: string;
  }>;

  // 2. Fetch matching students
  let studentSql = `
    SELECT st.id as student_id, st.nis, st.nisn, st.full_name,
           c.id as class_id, c.name as class_name,
           d.id as department_id, d.code as department_code, d.name as department_name,
           epa.participant_number
    FROM students st
    JOIN classes c ON c.id = st.class_id
    JOIN departments d ON d.id = st.department_id
    LEFT JOIN exam_participant_assignments epa ON epa.student_id = st.id AND epa.academic_year_id = ?
    WHERE st.is_active = 1
  `;
  const studentParams: number[] = [ayId];
  if (filters.classId) {
    studentSql += ' AND st.class_id = ?';
    studentParams.push(filters.classId);
  }
  if (filters.departmentId) {
    studentSql += ' AND st.department_id = ?';
    studentParams.push(filters.departmentId);
  }
  studentSql += ' ORDER BY c.name ASC, st.full_name ASC';
  const students = db.prepare(studentSql).all(...studentParams) as Array<{
    student_id: number;
    nis: string;
    nisn: string | null;
    full_name: string;
    class_id: number;
    class_name: string;
    department_id: number;
    department_code: string;
    department_name: string;
    participant_number: string | null;
  }>;

  // 3. Fetch real exam_results for those schedules
  const scoreMap = new Map<string, { total_score: number; status: string; graded_at: string }>();
  if (schedules.length > 0 && students.length > 0) {
    const schedPlaceholders = schedules.map(() => '?').join(',');
    const results = db
      .prepare(`
        SELECT er.student_id, er.exam_schedule_id, er.total_score, er.graded_at, ses.status as session_status
        FROM exam_results er
        JOIN exam_sessions ses ON ses.id = er.exam_session_id
        WHERE er.exam_schedule_id IN (${schedPlaceholders})
      `)
      .all(...schedules.map((s) => s.id)) as Array<{
        student_id: number;
        exam_schedule_id: number;
        total_score: number;
        graded_at: string;
        session_status: string;
      }>;

    for (const r of results) {
      scoreMap.set(`${r.student_id}:${r.exam_schedule_id}`, {
        total_score: Math.round(Number(r.total_score) * 100) / 100,
        status: r.session_status,
        graded_at: r.graded_at
      });
    }
  }

  const getPredicate = (avg: number | null): string => {
    if (avg === null) return '-';
    if (avg >= gA) return 'A';
    if (avg >= gB) return 'B';
    if (avg >= gC) return 'C';
    return 'D';
  };

  let passedCount = 0;
  let failedCount = 0;
  let allAverages: number[] = [];

  const rows = students.map((st) => {
    const scores: Record<number, number | null> = {};
    const validScores: number[] = [];

    for (const sched of schedules) {
      const hit = scoreMap.get(`${st.student_id}:${sched.id}`);
      if (hit !== undefined) {
        scores[sched.id] = hit.total_score;
        validScores.push(hit.total_score);
      } else {
        scores[sched.id] = null;
      }
    }

    const completedExams = validScores.length;
    const averageScore =
      completedExams > 0
        ? Math.round((validScores.reduce((a, b) => a + b, 0) / completedExams) * 100) / 100
        : null;
    const highestScore = completedExams > 0 ? Math.max(...validScores) : null;
    const lowestScore = completedExams > 0 ? Math.min(...validScores) : null;
    const kkmStatus =
      averageScore === null ? 'BELUM_ADA_NILAI' : averageScore >= kkm ? 'TUNTAS' : 'BELUM_TUNTAS';

    if (kkmStatus === 'TUNTAS') passedCount++;
    if (kkmStatus === 'BELUM_TUNTAS') failedCount++;
    if (averageScore !== null) allAverages.push(averageScore);

    return {
      student_id: st.student_id,
      nis: st.nis,
      nisn: st.nisn,
      participant_number: st.participant_number || `TKA-2026-${st.nis}`,
      full_name: st.full_name,
      class_id: st.class_id,
      class_name: st.class_name,
      department_code: st.department_code,
      scores,
      completed_exams: completedExams,
      average_score: averageScore,
      highest_score: highestScore,
      lowest_score: lowestScore,
      predicate: getPredicate(averageScore),
      kkm_status: kkmStatus
    };
  });

  const classAverage =
    allAverages.length > 0
      ? Math.round((allAverages.reduce((a, b) => a + b, 0) / allAverages.length) * 100) / 100
      : null;

  return {
    academicYearId: ayId,
    kkm,
    thresholds: { grade_a_min: gA, grade_b_min: gB, grade_c_min: gC },
    schedules,
    rows,
    summary: {
      totalStudents: rows.length,
      totalSchedules: schedules.length,
      studentsWithScores: allAverages.length,
      passedCount,
      failedCount,
      classAverage
    }
  };
}

export function exportGradeRecapToBuffer(filters: GradeRecapFilters = {}): Buffer {
  const recap = getGradeRecap(filters);
  const sheetRows = recap.rows.map((r, idx) => {
    const base: Record<string, string | number> = {
      No: idx + 1,
      'No. Peserta': r.participant_number,
      NIS: r.nis,
      'Nama Peserta Didik': r.full_name,
      Kelas: r.class_name,
      Jurusan: r.department_code
    };
    for (const sched of recap.schedules) {
      const colName = `${sched.subject_code || sched.code} - ${sched.title}`.slice(0, 40);
      base[colName] = r.scores[sched.id] !== null && r.scores[sched.id] !== undefined ? r.scores[sched.id]! : '-';
    }
    base['Jml Ujian'] = r.completed_exams;
    base['Rata-Rata'] = r.average_score !== null ? r.average_score : '-';
    base['Predikat'] = r.predicate;
    base[`Status (KKM ${recap.kkm})`] =
      r.kkm_status === 'TUNTAS' ? 'TUNTAS' : r.kkm_status === 'BELUM_TUNTAS' ? 'BELUM TUNTAS' : 'BELUM ADA NILAI';
    return sanitizeSpreadsheetRow(base);
  });

  return writeWorkbookToXlsxBuffer([
    {
      name: 'Rekap Nilai',
      rows: sheetRows.length > 0 ? sheetRows : [{ Informasi: 'Belum ada data rekap nilai pada filter ini.' }]
    }
  ]);
}
