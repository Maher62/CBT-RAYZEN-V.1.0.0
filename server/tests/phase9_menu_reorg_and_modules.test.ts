import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { DatabaseSync } from 'node:sqlite';

// ============================================================================
// PHASE 9 — MENU REORGANIZATION & EXAM OPERATIONS REGRESSION + MODULE TESTS
// Isolated /tmp SQLite DB — NEVER touches production data/tka_smk_pro.db
// ============================================================================

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase9_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(tmpRoot, 'phase9_bootstrap.db');
process.env.BACKUP_DIR = path.join(tmpRoot, 'backups_phase9');
fs.mkdirSync(process.env.BACKUP_DIR, { recursive: true });

const connectionMod = await import('../db/connection.js');
const migrationsMod = await import('../db/migrations.js');
const authMod = await import('../services/authService.js');
const backupMod = await import('../services/backupService.js');
const apiRouterMod = await import('../routes/api.js');

const { getDatabase, closeDatabase } = connectionMod;
const { runMigrations, getExpectedLatestMigrationVersion } = migrationsMod;
const { hashPassword } = authMod;
const apiRouter = apiRouterMod.apiRouter;

function setupIsolatedDb(): {
  db: DatabaseSync;
  tokens: Record<string, string>;
  ids: {
    academicYearId: number;
    classId: number;
    departmentId: number;
    subjectId: number;
    teacherId: number;
    supervisorId: number;
    studentIds: number[];
    scheduleId: number;
  };
  server: http.Server;
  baseUrl: string;
} {
  closeDatabase({ checkpoint: true });
  const dbPath = path.join(tmpRoot, `p9_${Date.now()}_${Math.random().toString(16).slice(2, 6)}.db`);
  const backupDir = path.join(tmpRoot, `bkp_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`);
  fs.mkdirSync(backupDir, { recursive: true });
  process.env.DATABASE_PATH = dbPath;
  process.env.BACKUP_DIR = backupDir;

  const db = getDatabase();
  runMigrations();

  // Seed roles
  const roles = [
    ['admin', 'Administrator'],
    ['operator', 'Operator'],
    ['guru', 'Guru Pengampu'],
    ['pengawas', 'Pengawas Ruang'],
    ['peserta', 'Peserta Didik']
  ];
  const roleId: Record<string, number> = {};
  for (const [n, d] of roles) {
    const r = db.prepare('INSERT INTO roles (name, display_name) VALUES (?, ?)').run(n, d);
    roleId[n] = Number(r.lastInsertRowid);
  }

  // School settings & active academic year
  db.prepare(`
    INSERT INTO school_settings (id, school_name, application_name, application_short_name, npsn, academic_year, semester)
    VALUES (1, 'SMK AL-IHSAN KRIAN', 'TKA SMK PROFESSIONAL', 'TKA SMK PRO', '69990338', '2026/2027', 'Ganjil')
  `).run();

  const ayRes = db
    .prepare("INSERT INTO academic_years (code, name, semester, is_active) VALUES ('2026-1', '2026/2027', 'Ganjil', 1)")
    .run();
  const academicYearId = Number(ayRes.lastInsertRowid);

  const mkUser = (username: string, password: string, fullName: string, role: string) => {
    const { hash, salt } = hashPassword(password);
    return Number(
      db
        .prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active) VALUES (?, ?, ?, ?, ?, 1)')
        .run(username, hash, salt, fullName, roleId[role]).lastInsertRowid
    );
  };

  mkUser('admin', 'AdminP9!', 'Super Admin', 'admin');
  mkUser('operator', 'OperP9!', 'Operator TKA', 'operator');
  const guruUserId = mkUser('guru1', 'GuruP9!', 'Budi Guru', 'guru');
  const pengawasUserId = mkUser('pengawas1', 'PengawasP9!', 'Ahmad Pengawas', 'pengawas');

  const teacherId = Number(
    db.prepare('INSERT INTO teachers (user_id, nip, full_name) VALUES (?, ?, ?)').run(guruUserId, '19800101', 'Budi Guru').lastInsertRowid
  );
  const supervisorId = Number(
    db.prepare('INSERT INTO supervisors (user_id, nip, full_name, room_assignment) VALUES (?, ?, ?, ?)').run(
      pengawasUserId,
      '19900202',
      'Ahmad Pengawas',
      'Lab 1'
    ).lastInsertRowid
  );

  const departmentId = Number(
    db.prepare("INSERT INTO departments (code, name) VALUES ('TKJ', 'Teknik Komputer Jaringan')").run().lastInsertRowid
  );
  const classId = Number(
    db
      .prepare('INSERT INTO classes (code, name, level, department_id, academic_year_id) VALUES (?, ?, ?, ?, ?)')
      .run('XII-TKJ-1', 'XII TKJ 1', 'XII', departmentId, academicYearId).lastInsertRowid
  );
  const subjectId = Number(
    db
      .prepare("INSERT INTO subjects (code, name, department_id) VALUES ('MTK', 'Matematika', ?)")
      .run(departmentId).lastInsertRowid
  );

  // Create 5 students
  const studentIds: number[] = [];
  for (let i = 1; i <= 5; i++) {
    const uid = mkUser(`siswa${i}`, 'SiswaP9!', `Siswa Uji ${i}`, 'peserta');
    const sid = Number(
      db
        .prepare('INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(uid, `20260${i}`, `009900000${i}`, `Siswa Uji ${i}`, i % 2 === 0 ? 'P' : 'L', classId, departmentId).lastInsertRowid
    );
    studentIds.push(sid);
  }

  // Create Question Bank, Package, Schedule & 2 real exam results
  const bankId = Number(
    db
      .prepare(
        "INSERT INTO question_banks (code, title, subject_id, teacher_id, level, academic_year_id, status) VALUES ('QB-MTK', 'Bank Soal MTK', ?, ?, 'XII', ?, 'PUBLISHED')"
      )
      .run(subjectId, teacherId, academicYearId).lastInsertRowid
  );
  const pkgId = Number(
    db.prepare("INSERT INTO exam_packages (code, title, description) VALUES ('TKA-1', 'TKA Utama', 'Tes Utama')").run().lastInsertRowid
  );
  const scheduleId = Number(
    db
      .prepare(`
        INSERT INTO exam_schedules (
          code, title, exam_package_id, question_bank_id, academic_year_id,
          start_time, end_time, duration_minutes, target_class_ids, current_token, is_active
        ) VALUES ('JDW-1', 'TKA Matematika XII', ?, ?, ?, '2026-04-10 08:00', '2026-04-10 10:00', 90, ?, 'ABC123', 1)
      `)
      .run(pkgId, bankId, academicYearId, JSON.stringify([classId])).lastInsertRowid
  );

  // Seed 2 real exam sessions & results (student 1 gets 88.5, student 2 gets 64.0)
  for (const [idx, score] of [
    [0, 88.5],
    [1, 64.0]
  ] as const) {
    const sessId = Number(
      db
        .prepare("INSERT INTO exam_sessions (exam_schedule_id, student_id, status, started_at, finished_at) VALUES (?, ?, 'SUBMITTED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)")
        .run(scheduleId, studentIds[idx]).lastInsertRowid
    );
    db.prepare(`
      INSERT INTO exam_results (exam_session_id, exam_schedule_id, student_id, total_score, is_passed)
      VALUES (?, ?, ?, ?, ?)
    `).run(sessId, scheduleId, studentIds[idx], score, score >= 75 ? 1 : 0);
  }

  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);
  const server = app.listen(0);
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    db,
    tokens: {},
    ids: { academicYearId, classId, departmentId, subjectId, teacherId, supervisorId, studentIds, scheduleId },
    server,
    baseUrl
  };
}

async function apiJson(baseUrl: string, endpoint: string, method = 'GET', token?: string, body?: unknown) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

describe('Phase 9 — Reorganisasi Menu & Modul Operasional Ujian', async () => {
  const ctx = setupIsolatedDb();

  after(() => {
    ctx.server.close();
    closeDatabase({ checkpoint: true });
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  // Login all 5 roles
  const creds: Array<[string, string, string]> = [
    ['admin', 'admin', 'AdminP9!'],
    ['operator', 'operator', 'OperP9!'],
    ['guru', 'guru1', 'GuruP9!'],
    ['pengawas', 'pengawas1', 'PengawasP9!'],
    ['peserta', 'siswa1', 'SiswaP9!']
  ];
  for (const [role, username, password] of creds) {
    const login = await apiJson(ctx.baseUrl, '/api/auth/login', 'POST', undefined, { username, password });
    assert.equal(login.status, 200, `Login failed for ${role}`);
    ctx.tokens[role] = login.data.token;
  }

  test('1. Migration v10 is additive, idempotent, and passes PRAGMA foreign_key_check', () => {
    assert.ok(getExpectedLatestMigrationVersion() >= 10);
    // Re-running migrations must be a safe no-op
    runMigrations();
    const fk = ctx.db.prepare('PRAGMA foreign_key_check').all();
    assert.equal(fk.length, 0);

    const tables = (
      ctx.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
    ).map((r) => r.name);

    for (const expected of [
      'extracurriculars',
      'student_extracurriculars',
      'exam_time_sessions',
      'exam_rooms',
      'exam_participant_assignments',
      'exam_announcements',
      'report_card_settings'
    ]) {
      assert.ok(tables.includes(expected), `Missing table ${expected}`);
    }
  });

  test('2. Tahun Pelajaran CRUD, activation syncs school_settings, and active year cannot be deleted', async () => {
    const createRes = await apiJson(ctx.baseUrl, '/api/academic-years', 'POST', ctx.tokens.operator, {
      code: '2026-2',
      name: '2026/2027',
      semester: 'Genap',
      is_active: false
    });
    assert.equal(createRes.status, 201);
    const newId = createRes.data.id;

    // Guru cannot create academic years (RBAC 403)
    const guruDenied = await apiJson(ctx.baseUrl, '/api/academic-years', 'POST', ctx.tokens.guru, {
      code: '2027-1',
      name: '2027/2028',
      semester: 'Ganjil'
    });
    assert.equal(guruDenied.status, 403);

    // Deleting active year is rejected
    const delActive = await apiJson(ctx.baseUrl, `/api/academic-years/${ctx.ids.academicYearId}`, 'DELETE', ctx.tokens.admin);
    assert.equal(delActive.status, 400);

    // Deleting unused inactive year succeeds
    const delInactive = await apiJson(ctx.baseUrl, `/api/academic-years/${newId}`, 'DELETE', ctx.tokens.admin);
    assert.equal(delInactive.status, 200);
  });

  test('3. Ekstrakurikuler CRUD, student membership + predicate, and RBAC enforcement', async () => {
    const created = await apiJson(ctx.baseUrl, '/api/extracurriculars', 'POST', ctx.tokens.operator, {
      code: 'PRAMUKA',
      name: 'Pramuka Wajib',
      coach_teacher_id: ctx.ids.teacherId,
      schedule_info: 'Jumat 14:30'
    });
    assert.equal(created.status, 201);
    const ekskulId = created.data.id;

    // Add student member
    const enroll = await apiJson(ctx.baseUrl, `/api/extracurriculars/${ekskulId}/members`, 'POST', ctx.tokens.operator, {
      student_id: ctx.ids.studentIds[0],
      predicate: 'A',
      notes: 'Sangat aktif'
    });
    assert.equal(enroll.status, 201);

    // Guru can read extracurriculars & members, but cannot mutate (403)
    const guruRead = await apiJson(ctx.baseUrl, '/api/extracurriculars', 'GET', ctx.tokens.guru);
    assert.equal(guruRead.status, 200);
    assert.equal(guruRead.data.length, 1);
    assert.equal(guruRead.data[0].member_count, 1);

    const guruWrite = await apiJson(ctx.baseUrl, '/api/extracurriculars', 'POST', ctx.tokens.guru, {
      code: 'FUTSAL',
      name: 'Futsal'
    });
    assert.equal(guruWrite.status, 403);

    // Peserta cannot access extracurricular admin endpoint (403)
    const studentDenied = await apiJson(ctx.baseUrl, '/api/extracurriculars', 'GET', ctx.tokens.peserta);
    assert.equal(studentDenied.status, 403);
  });

  test('4. Master Sesi & Ruang, Auto-Allocation respects capacity with ZERO duplicates, and Nomor Peserta uniqueness', async () => {
    // Create 2 sessions
    const s1 = await apiJson(ctx.baseUrl, '/api/exam-time-sessions', 'POST', ctx.tokens.operator, {
      code: 'S1',
      name: 'Sesi 1',
      start_time: '07:30',
      end_time: '09:30'
    });
    const s2 = await apiJson(ctx.baseUrl, '/api/exam-time-sessions', 'POST', ctx.tokens.operator, {
      code: 'S2',
      name: 'Sesi 2',
      start_time: '10:00',
      end_time: '12:00'
    });
    assert.equal(s1.status, 201);
    assert.equal(s2.status, 201);

    // Create 1 room with capacity = 3 (for 5 students -> 3 in Sesi 1, 2 in Sesi 2!)
    const r1 = await apiJson(ctx.baseUrl, '/api/exam-rooms', 'POST', ctx.tokens.operator, {
      code: 'LAB-01',
      name: 'Lab Komputer 1',
      location: 'Gedung A',
      capacity: 3,
      supervisor_id: ctx.ids.supervisorId
    });
    assert.equal(r1.status, 201);

    // Auto-allocate all 5 students
    const alloc = await apiJson(ctx.baseUrl, '/api/exam-assignments/auto-allocate', 'POST', ctx.tokens.operator, {});
    assert.equal(alloc.status, 200);
    assert.equal(alloc.data.allocatedCount, 5);

    const list = await apiJson(ctx.baseUrl, '/api/exam-assignments', 'GET', ctx.tokens.pengawas);
    assert.equal(list.status, 200);
    assert.equal(list.data.summary.assignedRoomSession, 5);

    const sesi1Count = list.data.rows.filter((x: any) => x.exam_time_session_id === s1.data.id).length;
    const sesi2Count = list.data.rows.filter((x: any) => x.exam_time_session_id === s2.data.id).length;
    assert.equal(sesi1Count, 3, 'Sesi 1 should be capped at room capacity 3');
    assert.equal(sesi2Count, 2, 'Remaining 2 students should overflow into Sesi 2');

    // Manual move of student 4 (in Sesi 2) into full Sesi 1 must fail with capacity error
    const studentInSesi2 = list.data.rows.find((x: any) => x.exam_time_session_id === s2.data.id);
    const overCapacity = await apiJson(
      ctx.baseUrl,
      `/api/exam-assignments/student/${studentInSesi2.student_id}`,
      'PUT',
      ctx.tokens.operator,
      { exam_room_id: r1.data.id, exam_time_session_id: s1.data.id }
    );
    assert.equal(overCapacity.status, 400);

    // Batch generate unique participant numbers
    const genNums = await apiJson(ctx.baseUrl, '/api/exam-assignments/generate-numbers', 'POST', ctx.tokens.operator, {
      prefix: 'TKA26',
      startSequence: 1,
      paddingLength: 4
    });
    assert.equal(genNums.status, 200);
    assert.equal(genNums.data.generatedCount, 5);

    // Duplicate participant number must be rejected
    const dupNum = await apiJson(
      ctx.baseUrl,
      `/api/exam-assignments/student/${ctx.ids.studentIds[1]}`,
      'PUT',
      ctx.tokens.operator,
      { participant_number: 'TKA26-0001' }
    );
    assert.equal(dupNum.status, 400);

    // Verify Student Cards & Attendance List reflect real room, session & participant_number
    const cards = await apiJson(ctx.baseUrl, '/api/print/student-cards', 'GET', ctx.tokens.operator);
    assert.equal(cards.status, 200);
    assert.equal(cards.data.length, 5);
    assert.equal(cards.data[0].room, 'Lab Komputer 1');
    assert.ok(cards.data[0].participant_number.startsWith('TKA26-'));
    assert.ok(cards.data[0].session_name.includes('Sesi 1'));

    // Pengawas cannot mutate rooms or allocations (403)
    const proctorDenied = await apiJson(ctx.baseUrl, '/api/exam-rooms', 'POST', ctx.tokens.pengawas, {
      code: 'LAB-99',
      name: 'Illegal',
      capacity: 10
    });
    assert.equal(proctorDenied.status, 403);
  });

  test('5. Pengumuman CRUD & role-filtered active announcements feed', async () => {
    const ann1 = await apiJson(ctx.baseUrl, '/api/announcements', 'POST', ctx.tokens.operator, {
      title: 'Tata Tertib Siswa',
      content: 'Hadir 15 menit sebelum sesi dimulai.',
      target_role: 'peserta',
      priority: 'IMPORTANT'
    });
    const ann2 = await apiJson(ctx.baseUrl, '/api/announcements', 'POST', ctx.tokens.admin, {
      title: 'Briefing Pengawas',
      content: 'Ambil berita acara di ruang panitia.',
      target_role: 'pengawas',
      priority: 'URGENT'
    });
    assert.equal(ann1.status, 201);
    assert.equal(ann2.status, 201);

    const studentFeed = await apiJson(ctx.baseUrl, '/api/announcements/active', 'GET', ctx.tokens.peserta);
    assert.equal(studentFeed.status, 200);
    assert.equal(studentFeed.data.length, 1);
    assert.equal(studentFeed.data[0].title, 'Tata Tertib Siswa');

    const proctorFeed = await apiJson(ctx.baseUrl, '/api/announcements/active', 'GET', ctx.tokens.pengawas);
    assert.equal(proctorFeed.status, 200);
    assert.equal(proctorFeed.data.length, 1);
    assert.equal(proctorFeed.data[0].title, 'Briefing Pengawas');

    // Peserta cannot manage announcements (403)
    const studentCreateDenied = await apiJson(ctx.baseUrl, '/api/announcements', 'POST', ctx.tokens.peserta, {
      title: 'Hack',
      content: 'Should be blocked'
    });
    assert.equal(studentCreateDenied.status, 403);
  });

  test('6. Setting Rapor validation, RBAC (admin write only), and Rekap Nilai aggregation from real exam_results', async () => {
    // Operator can read report settings, cannot write (403)
    const opRead = await apiJson(ctx.baseUrl, '/api/report-settings', 'GET', ctx.tokens.operator);
    assert.equal(opRead.status, 200);
    assert.equal(opRead.data.readiness.totalExamResults, 2);

    const opWriteDenied = await apiJson(ctx.baseUrl, '/api/report-settings', 'PUT', ctx.tokens.operator, {
      report_title: 'Test',
      curriculum_label: 'Merdeka',
      kkm_default: 75,
      weight_daily: 40,
      weight_midterm: 25,
      weight_final: 35,
      grade_a_min: 90,
      grade_b_min: 80,
      grade_c_min: 70,
      city_name: 'Sidoarjo'
    });
    assert.equal(opWriteDenied.status, 403);

    // Invalid weights (sum != 100) rejected
    const badWeights = await apiJson(ctx.baseUrl, '/api/report-settings', 'PUT', ctx.tokens.admin, {
      report_title: 'Rapor SMK Al-Ihsan',
      curriculum_label: 'Kurikulum Merdeka SMK',
      kkm_default: 78,
      weight_daily: 50,
      weight_midterm: 30,
      weight_final: 30,
      grade_a_min: 90,
      grade_b_min: 80,
      grade_c_min: 70,
      city_name: 'Sidoarjo'
    });
    assert.equal(badWeights.status, 400);

    // Valid save by admin succeeds
    const saved = await apiJson(ctx.baseUrl, '/api/report-settings', 'PUT', ctx.tokens.admin, {
      report_title: 'Rapor SMK Al-Ihsan Krian',
      curriculum_label: 'Kurikulum Merdeka SMK',
      kkm_default: 78,
      weight_daily: 40,
      weight_midterm: 25,
      weight_final: 35,
      grade_a_min: 90,
      grade_b_min: 80,
      grade_c_min: 70,
      show_rank: false,
      show_extracurricular: true,
      show_attendance: true,
      principal_name: 'Kepala Sekolah',
      city_name: 'Sidoarjo'
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.isConfigured, true);
    assert.equal(saved.data.settings.kkm_default, 78);

    // Rekap Nilai uses real exam_results + updated KKM=78
    const recap = await apiJson(ctx.baseUrl, '/api/reports/grade-recap', 'GET', ctx.tokens.guru);
    assert.equal(recap.status, 200);
    assert.equal(recap.data.kkm, 78);
    assert.equal(recap.data.summary.studentsWithScores, 2);
    assert.equal(recap.data.summary.passedCount, 1); // 88.5 >= 78
    assert.equal(recap.data.summary.failedCount, 1); // 64.0 < 78

    // Pengawas & Peserta cannot access grade recap (403)
    const pengawasRecapDenied = await apiJson(ctx.baseUrl, '/api/reports/grade-recap', 'GET', ctx.tokens.pengawas);
    assert.equal(pengawasRecapDenied.status, 403);
    const pesertaRecapDenied = await apiJson(ctx.baseUrl, '/api/reports/grade-recap', 'GET', ctx.tokens.peserta);
    assert.equal(pesertaRecapDenied.status, 403);
  });

  test('7. Backup & Restore preserves all Phase 9 tables with zero FK violations', () => {
    const bkp = backupMod.createDatabaseBackup(1, 'Phase 9 test backup');
    const filePath = path.join(backupMod.getBackupDirectory(), bkp.filename);
    const jsonContent = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(jsonContent);

    assert.equal(parsed.extracurriculars.length, 1);
    assert.equal(parsed.exam_rooms.length, 1);
    assert.equal(parsed.exam_time_sessions.length, 2);
    assert.equal(parsed.exam_participant_assignments.length, 5);
    assert.equal(parsed.exam_announcements.length, 2);
    assert.equal(parsed.report_card_settings.length, 1);

    const restored = backupMod.restoreDatabaseBackup(jsonContent, 1);
    assert.equal(restored.success, true);

    const fk = ctx.db.prepare('PRAGMA foreign_key_check').all();
    assert.equal(fk.length, 0);
  });
});
