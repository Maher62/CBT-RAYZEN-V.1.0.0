import test, { describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

// ============================================================================
// PHASE 9.2 — FAVICON, MULTI-LEVEL EDUCATION, E-LEARNING, PENILAIAN & CLOUDFLARE
// Isolated /tmp SQLite DB — NEVER touches production data/tka_smk_pro.db
// ============================================================================

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase9_2_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(tmpRoot, 'phase9_2_test.db');
process.env.BACKUP_DIR = path.join(tmpRoot, 'backups_phase9_2');
fs.mkdirSync(process.env.BACKUP_DIR, { recursive: true });

const connectionMod = await import('../db/connection.js');
const migrationsMod = await import('../db/migrations.js');
const authMod = await import('../services/authService.js');
const cloudflareMod = await import('../services/cloudflareService.js');
const setupMod = await import('../services/setupService.js');
const apiRouterMod = await import('../routes/api.js');

const { getDatabase, closeDatabase } = connectionMod;
const { runMigrations } = migrationsMod;
const { hashPassword } = authMod;
const { validateCloudflarePublicUrl, isPrivateOrReservedIp } = cloudflareMod;
const { APP_VERSION } = setupMod;
const apiRouter = apiRouterMod.apiRouter;

// 1x1 valid PNG data URI
const TINY_VALID_PNG_B64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Safe SVG data URI
const SAFE_SVG_B64 =
  'data:image/svg+xml;base64,' +
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#2563eb"/></svg>').toString('base64');

// Malicious SVG with script
const XSS_SVG_B64 =
  'data:image/svg+xml;base64,' +
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10"/></svg>').toString('base64');

let server: http.Server;
let baseUrl = '';
const tokens: Record<string, string> = {};
const ids = {
  academicYearId: 0,
  departmentId: 0,
  classAId: 0,
  classBId: 0,
  subjectId: 0,
  teacherId: 0,
  studentAId: 0,
  studentBId: 0,
  examScheduleReleasedId: 0,
  examScheduleHiddenId: 0
};

async function apiFetch(route: string, opts: { method?: string; token?: string; body?: any } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

async function bootstrap() {
  runMigrations();
  const db = getDatabase();

  // Seed roles
  const roles = [
    ['admin', 'Administrator'],
    ['operator', 'Operator'],
    ['guru', 'Guru'],
    ['pengawas', 'Pengawas'],
    ['peserta', 'Peserta Didik']
  ];
  for (const [name, display] of roles) {
    db.prepare('INSERT OR IGNORE INTO roles (name, display_name) VALUES (?, ?)').run(name, display);
  }

  db.prepare(`
    INSERT OR IGNORE INTO school_settings (id, school_name, npsn, academic_year, semester, timezone)
    VALUES (1, 'SMK Uji Phase 9.2', '69990338', '2025/2026', 'Ganjil', 'Asia/Jakarta')
  `).run();

  const ayRes = db
    .prepare("INSERT INTO academic_years (code, name, semester, is_active) VALUES ('2025-1', '2025/2026', 'Ganjil', 1)")
    .run();
  ids.academicYearId = Number(ayRes.lastInsertRowid);

  const deptRes = db
    .prepare("INSERT INTO departments (code, name, is_active) VALUES ('TKJ', 'Teknik Komputer Jaringan', 1)")
    .run();
  ids.departmentId = Number(deptRes.lastInsertRowid);

  const clsA = db
    .prepare("INSERT INTO classes (code, name, level, department_id, academic_year_id, is_active) VALUES ('XII-TKJ-1', 'XII TKJ 1', 'XII', ?, ?, 1)")
    .run(ids.departmentId, ids.academicYearId);
  ids.classAId = Number(clsA.lastInsertRowid);

  const clsB = db
    .prepare("INSERT INTO classes (code, name, level, department_id, academic_year_id, is_active) VALUES ('XII-TKJ-2', 'XII TKJ 2', 'XII', ?, ?, 1)")
    .run(ids.departmentId, ids.academicYearId);
  ids.classBId = Number(clsB.lastInsertRowid);

  const subRes = db
    .prepare("INSERT INTO subjects (code, name, group_type, is_active) VALUES ('MTK', 'Matematika', 'UMUM', 1)")
    .run();
  ids.subjectId = Number(subRes.lastInsertRowid);

  const pw = hashPassword('TestPass#920');
  const getRoleId = (name: string) => Number((db.prepare('SELECT id FROM roles WHERE name = ?').get(name) as any).id);

  const uAdmin = Number(
    db
      .prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run('admin92', pw.hash, pw.salt, 'Admin Phase 9.2', getRoleId('admin')).lastInsertRowid
  );
  const uGuru = Number(
    db
      .prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run('guru92', pw.hash, pw.salt, 'Guru Phase 9.2', getRoleId('guru')).lastInsertRowid
  );
  const uStudentA = Number(
    db
      .prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run('siswaA92', pw.hash, pw.salt, 'Siswa Kelas A', getRoleId('peserta')).lastInsertRowid
  );
  const uStudentB = Number(
    db
      .prepare('INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run('siswaB92', pw.hash, pw.salt, 'Siswa Kelas B', getRoleId('peserta')).lastInsertRowid
  );

  ids.teacherId = Number(
    db
      .prepare('INSERT INTO teachers (user_id, nip, full_name, is_active) VALUES (?, ?, ?, 1)')
      .run(uGuru, '198801012020011001', 'Guru Phase 9.2').lastInsertRowid
  );
  ids.studentAId = Number(
    db
      .prepare("INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id, is_active) VALUES (?, '25001', '0011223344', 'Siswa Kelas A', 'L', ?, ?, 1)")
      .run(uStudentA, ids.classAId, ids.departmentId).lastInsertRowid
  );
  ids.studentBId = Number(
    db
      .prepare("INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id, is_active) VALUES (?, '25002', '0011223355', 'Siswa Kelas B', 'P', ?, ?, 1)")
      .run(uStudentB, ids.classBId, ids.departmentId).lastInsertRowid
  );

  // Seed CBT Question Bank + 2 CBT schedules (1 released, 1 hidden) + exam_results for CBT Grade Import testing
  const qbId = Number(
    db
      .prepare("INSERT INTO question_banks (code, title, subject_id, level, teacher_id, academic_year_id, status) VALUES ('QB-92', 'Bank Soal 9.2', ?, 'XII', ?, ?, 'READY')")
      .run(ids.subjectId, ids.teacherId, ids.academicYearId).lastInsertRowid
  );

  ids.examScheduleReleasedId = Number(
    db
      .prepare(`
        INSERT INTO exam_schedules (code, title, question_bank_id, academic_year_id, start_time, end_time, duration_minutes, target_class_ids, current_token, show_results, is_active)
        VALUES ('CBT-REL', 'UTS Matematika CBT', ?, ?, '2025-10-01 08:00:00', '2025-10-01 10:00:00', 90, ?, 'ABC123', 1, 1)
      `)
      .run(qbId, ids.academicYearId, JSON.stringify([ids.classAId])).lastInsertRowid
  );

  ids.examScheduleHiddenId = Number(
    db
      .prepare(`
        INSERT INTO exam_schedules (code, title, question_bank_id, academic_year_id, start_time, end_time, duration_minutes, target_class_ids, current_token, show_results, is_active)
        VALUES ('CBT-HID', 'UAS Rahasia CBT', ?, ?, '2025-12-01 08:00:00', '2025-12-01 10:00:00', 90, ?, 'XYZ789', 0, 1)
      `)
      .run(qbId, ids.academicYearId, JSON.stringify([ids.classAId])).lastInsertRowid
  );

  const sess1 = Number(
    db
      .prepare("INSERT INTO exam_sessions (exam_schedule_id, student_id, status) VALUES (?, ?, 'SUBMITTED')")
      .run(ids.examScheduleReleasedId, ids.studentAId).lastInsertRowid
  );
  db.prepare(
    'INSERT INTO exam_results (exam_session_id, student_id, exam_schedule_id, total_score, is_passed) VALUES (?, ?, ?, 88.5, 1)'
  ).run(sess1, ids.studentAId, ids.examScheduleReleasedId);

  const sess2 = Number(
    db
      .prepare("INSERT INTO exam_sessions (exam_schedule_id, student_id, status) VALUES (?, ?, 'SUBMITTED')")
      .run(ids.examScheduleHiddenId, ids.studentAId).lastInsertRowid
  );
  db.prepare(
    'INSERT INTO exam_results (exam_session_id, student_id, exam_schedule_id, total_score, is_passed) VALUES (?, ?, ?, 92, 1)'
  ).run(sess2, ids.studentAId, ids.examScheduleHiddenId);

  // Mount Express server
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use('/api', apiRouter);

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  // Login all 4 test users
  for (const [key, username] of [
    ['admin', 'admin92'],
    ['guru', 'guru92'],
    ['studentA', 'siswaA92'],
    ['studentB', 'siswaB92']
  ]) {
    const login = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { username, password: 'TestPass#920' }
    });
    assert.equal(login.status, 200, `Login failed for ${username}`);
    tokens[key] = login.body.token;
  }
}

await bootstrap();

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  closeDatabase();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('Phase 9.2 — Integrated CBT, E-Learning, Multi-Level, Favicon & Cloudflare', () => {
  test('1. Version & Migration v11+ integrity', async () => {
    assert.equal(APP_VERSION, '9.3.0');
    const info = await apiFetch('/api/system/info', { token: tokens.admin });
    assert.equal(info.status, 200);
    assert.equal(info.body.appVersion, '9.3.0');
    assert.ok(info.body.schemaVersion >= 11);
    assert.equal(info.body.schemaCompatible, true);
  });

  test('2. Favicon upload (PNG + Safe SVG), XSS SVG rejection, and reset', async () => {
    // Reject malicious SVG with <script>
    const badSvg = await apiFetch('/api/school/favicon', {
      method: 'POST',
      token: tokens.admin,
      body: { faviconDataUri: XSS_SVG_B64 }
    });
    assert.equal(badSvg.status, 400);

    // Accept valid PNG
    const goodPng = await apiFetch('/api/school/favicon', {
      method: 'POST',
      token: tokens.admin,
      body: { faviconDataUri: TINY_VALID_PNG_B64 }
    });
    assert.equal(goodPng.status, 200);
    assert.match(goodPng.body.favicon_url, /^\/uploads\/favicon\/favicon_.*\.png$/);
    assert.ok(goodPng.body.favicon_updated_at);

    // Accept safe SVG
    const goodSvg = await apiFetch('/api/school/favicon', {
      method: 'POST',
      token: tokens.admin,
      body: { faviconDataUri: SAFE_SVG_B64 }
    });
    assert.equal(goodSvg.status, 200);
    assert.match(goodSvg.body.favicon_url, /^\/uploads\/favicon\/favicon_.*\.svg$/);

    // Reset to default
    const resetRes = await apiFetch('/api/school/favicon', {
      method: 'DELETE',
      token: tokens.admin
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.body.favicon_url, '/favicon.svg');
  });

  test('3. Multi-Level Education (SD/SMP/SMA/SMK) + class creation without explicit SMK Jurusan', async () => {
    // Switch to SMP and create a class without department_id
    const updSmp = await apiFetch('/api/school/settings', {
      method: 'PUT',
      token: tokens.admin,
      body: {
        education_level: 'SMP',
        institution_type: 'NEGERI',
        curriculum: 'Kurikulum Merdeka SMP'
      }
    });
    assert.equal(updSmp.status, 200);
    assert.equal(updSmp.body.education_level, 'SMP');

    const clsRes = await apiFetch('/api/classes', {
      method: 'POST',
      token: tokens.admin,
      body: {
        code: 'VII-A',
        name: 'Kelas VII-A',
        level: 'VII',
        academic_year_id: ids.academicYearId
      }
    });
    assert.equal(clsRes.status, 200);
    assert.equal(clsRes.body.level, 'VII');
    assert.ok(clsRes.body.department_id > 0);

    // Existing SMK department must still be intact (no destructive change!)
    const depts = await apiFetch('/api/departments', { token: tokens.admin });
    assert.ok(depts.body.some((d: any) => d.code === 'TKJ'));

    // Restore to SMK
    await apiFetch('/api/school/settings', {
      method: 'PUT',
      token: tokens.admin,
      body: { education_level: 'SMK' }
    });
  });

  test('4. E-Learning Admin Settings enforcement (disable blocks teacher/student, disallowed file extension blocked)', async () => {
    // Disable E-Learning
    const dis = await apiFetch('/api/elearning/settings', {
      method: 'PUT',
      token: tokens.admin,
      body: { enabled: false }
    });
    assert.equal(dis.status, 200);
    assert.equal(dis.body.enabled, false);

    // Student dashboard must be blocked
    const blockedStudent = await apiFetch('/api/elearning/student/dashboard', { token: tokens.studentA });
    assert.equal(blockedStudent.status, 400);
    assert.match(blockedStudent.body.error, /dinonaktifkan/i);

    // Re-enable E-Learning with strict allowed_file_types = ['pdf', 'txt']
    const en = await apiFetch('/api/elearning/settings', {
      method: 'PUT',
      token: tokens.admin,
      body: { enabled: true, allowed_file_types: ['pdf', 'txt'], max_file_size_mb: 2 }
    });
    assert.equal(en.status, 200);
    assert.equal(en.body.enabled, true);

    // Dangerous .exe or .html attachment must be rejected
    const badFile = await apiFetch('/api/elearning/materials', {
      method: 'POST',
      token: tokens.guru,
      body: {
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        title: 'Materi Berbahaya',
        attachment: {
          filename: 'payload.html',
          base64Data: Buffer.from('<script>alert(1)</script>').toString('base64')
        }
      }
    });
    assert.equal(badFile.status, 400);
  });

  test('5. E-Learning E2E: Schedule, Material + Private Attachment AuthZ, Assignment Submission + Grading Visibility', async () => {
    // Schedule
    const sch = await apiFetch('/api/elearning/schedules', {
      method: 'POST',
      token: tokens.guru,
      body: {
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        day_of_week: 1,
        start_time: '08:00',
        end_time: '09:30'
      }
    });
    assert.equal(sch.status, 201);

    // Material with safe private .txt attachment
    const mat = await apiFetch('/api/elearning/materials', {
      method: 'POST',
      token: tokens.guru,
      body: {
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        title: 'Modul Aljabar Linear',
        content_html: '<p>Materi <b>penting</b><script>evil()</script></p>',
        status: 'PUBLISHED',
        attachment: {
          filename: 'ringkasan.txt',
          base64Data: Buffer.from('Halo Materi Kelas A').toString('base64')
        }
      }
    });
    assert.equal(mat.status, 201);
    assert.ok(!String(mat.body.content_html).includes('<script>'));
    assert.equal(mat.body.attachments.length, 1);
    const attId = mat.body.attachments[0].id;

    // Student A (same class) CAN download attachment
    const dlA = await apiFetch(`/api/elearning/files/${attId}/download`, { token: tokens.studentA });
    assert.equal(dlA.status, 200);
    assert.equal(dlA.body, 'Halo Materi Kelas A');

    // Student B (DIFFERENT class) MUST get 403 Forbidden!
    const dlB = await apiFetch(`/api/elearning/files/${attId}/download`, { token: tokens.studentB });
    assert.equal(dlB.status, 403);

    // Unauthenticated request MUST get 401!
    const dlAnon = await apiFetch(`/api/elearning/files/${attId}/download`);
    assert.equal(dlAnon.status, 401);

    // Student A marks material read
    const rd = await apiFetch(`/api/elearning/materials/${mat.body.id}/read`, {
      method: 'POST',
      token: tokens.studentA
    });
    assert.equal(rd.status, 200);

    // Teacher creates Assignment with show_grade_to_student = false initially
    const futureDue = new Date(Date.now() + 86400000).toISOString();
    const asg = await apiFetch('/api/elearning/assignments', {
      method: 'POST',
      token: tokens.guru,
      body: {
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        title: 'Tugas Matriks 1',
        due_at: futureDue,
        max_score: 100,
        allow_resubmit: false,
        show_grade_to_student: false,
        status: 'PUBLISHED'
      }
    });
    assert.equal(asg.status, 201);

    // Student B (wrong class) cannot submit to Class A assignment
    const wrongSub = await apiFetch(`/api/elearning/assignments/${asg.body.id}/submit`, {
      method: 'POST',
      token: tokens.studentB,
      body: { answer_text: 'Coba akses silang' }
    });
    assert.equal(wrongSub.status, 403);

    // Student A submits
    const subA = await apiFetch(`/api/elearning/assignments/${asg.body.id}/submit`, {
      method: 'POST',
      token: tokens.studentA,
      body: { answer_text: 'Jawaban matriks nomor 1-5' }
    });
    assert.equal(subA.status, 201);

    // Resubmit blocked because allow_resubmit = false
    const subAgain = await apiFetch(`/api/elearning/assignments/${asg.body.id}/submit`, {
      method: 'POST',
      token: tokens.studentA,
      body: { answer_text: 'Coba kirim ulang' }
    });
    assert.equal(subAgain.status, 400);

    // Teacher grades submission
    const graded = await apiFetch(`/api/elearning/submissions/${subA.body.id}/grade`, {
      method: 'PUT',
      token: tokens.guru,
      body: { score: 91, feedback: 'Sangat rapi' }
    });
    assert.equal(graded.status, 200);

    // Because show_grade_to_student = 0, student A must NOT see raw score yet
    const studentAsgsHidden = await apiFetch('/api/elearning/student/assignments', { token: tokens.studentA });
    const myAsg = studentAsgsHidden.body.find((x: any) => x.id === asg.body.id);
    assert.equal(myAsg.my_submission.score, null);
    assert.equal(myAsg.my_submission.grade_hidden, true);
  });

  test('6. Attendance Daily/Monthly + Teacher Notes Strict Privacy (INTERNAL vs STUDENT_VISIBLE)', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const attSave = await apiFetch('/api/elearning/attendance/daily', {
      method: 'POST',
      token: tokens.guru,
      body: {
        class_id: ids.classAId,
        attendance_date: today,
        entries: [{ student_id: ids.studentAId, status: 'HADIR', notes: 'Tepat waktu' }]
      }
    });
    assert.equal(attSave.status, 200);
    assert.equal(attSave.body.summary.HADIR, 1);

    // Teacher adds 1 INTERNAL note and 1 STUDENT_VISIBLE note
    const internalNote = await apiFetch('/api/elearning/notes', {
      method: 'POST',
      token: tokens.guru,
      body: {
        student_id: ids.studentAId,
        category: 'PERILAKU',
        title: 'Catatan Rahasia Internal',
        content: 'Hanya untuk rapat dewan guru.',
        visibility: 'INTERNAL'
      }
    });
    assert.equal(internalNote.status, 201);

    const visibleNote = await apiFetch('/api/elearning/notes', {
      method: 'POST',
      token: tokens.guru,
      body: {
        student_id: ids.studentAId,
        category: 'PERKEMBANGAN',
        title: 'Apresiasi Belajar',
        content: 'Pertahankan semangat belajarnya!',
        visibility: 'STUDENT_VISIBLE'
      }
    });
    assert.equal(visibleNote.status, 201);

    // Student endpoint MUST return ONLY STUDENT_VISIBLE note and NEVER INTERNAL!
    const stNotes = await apiFetch('/api/elearning/student/notes', { token: tokens.studentA });
    assert.equal(stNotes.status, 200);
    assert.equal(stNotes.body.length, 1);
    assert.equal(stNotes.body[0].title, 'Apresiasi Belajar');
    assert.ok(!stNotes.body.some((n: any) => n.visibility === 'INTERNAL'));
  });

  test('7. Assessment KKM, Indicators, Input Nilai + Finalization Lock, CBT Grade Import (Duplicate & Visibility Guard) & Data Rapor', async () => {
    // KKM & Bobot
    const pol = await apiFetch('/api/assessment/policies', {
      method: 'PUT',
      token: tokens.guru,
      body: {
        subject_id: null,
        grading_term: 'KKM',
        kkm: 75,
        weight_tugas: 20,
        weight_harian: 30,
        weight_ujian: 50,
        weight_praktik: 0,
        weight_proyek: 0
      }
    });
    assert.equal(pol.status, 200);
    assert.equal(pol.body.kkm, 75);

    // Indicator
    const ind = await apiFetch('/api/assessment/indicators', {
      method: 'POST',
      token: tokens.guru,
      body: {
        subject_id: ids.subjectId,
        level: 'XII',
        code: 'IND-A',
        title: 'Sangat Baik',
        min_score: 85,
        max_score: 100,
        predicate: 'A',
        achievement_desc: 'Sangat menguasai kompetensi Matematika.'
      }
    });
    assert.equal(ind.status, 201);

    // Batch Input Nilai Harian
    const batch = await apiFetch('/api/assessment/grades/batch', {
      method: 'POST',
      token: tokens.guru,
      body: {
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        component_type: 'HARIAN',
        title: 'UH 1',
        is_released: true,
        entries: [{ student_id: ids.studentAId, score: 84, notes: 'Bagus' }]
      }
    });
    assert.equal(batch.status, 200);
    assert.equal(batch.body.inserted, 1);

    // CBT Grade Import — Released Schedule (show_results = 1)
    const cbtCommit1 = await apiFetch('/api/assessment/cbt-import/commit', {
      method: 'POST',
      token: tokens.guru,
      body: {
        exam_schedule_id: ids.examScheduleReleasedId,
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        component_type: 'UJIAN_CBT'
      }
    });
    assert.equal(cbtCommit1.status, 201);
    assert.equal(cbtCommit1.body.importedCount, 1);
    assert.equal(cbtCommit1.body.isReleasedToStudents, true);

    // Duplicate CBT Grade Import MUST be blocked!
    const cbtDup = await apiFetch('/api/assessment/cbt-import/commit', {
      method: 'POST',
      token: tokens.guru,
      body: {
        exam_schedule_id: ids.examScheduleReleasedId,
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        component_type: 'UJIAN_CBT'
      }
    });
    assert.equal(cbtDup.status, 400);
    assert.match(cbtDup.body.error, /duplikasi dicegah/i);

    // CBT Grade Import — Hidden Schedule (show_results = 0) -> MUST stay hidden from Student!
    const cbtCommitHidden = await apiFetch('/api/assessment/cbt-import/commit', {
      method: 'POST',
      token: tokens.guru,
      body: {
        exam_schedule_id: ids.examScheduleHiddenId,
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        component_type: 'PRAKTIK'
      }
    });
    assert.equal(cbtCommitHidden.status, 201);
    assert.equal(cbtCommitHidden.body.isReleasedToStudents, false);

    // Verify Student released grades shows UH 1 + Released CBT, NOT Hidden CBT
    const studentGrades = await apiFetch('/api/elearning/student/grades', { token: tokens.studentA });
    assert.equal(studentGrades.status, 200);
    assert.ok(studentGrades.body.gradeEntries.some((g: any) => g.title === 'UH 1'));
    assert.ok(studentGrades.body.gradeEntries.some((g: any) => g.title.includes('UTS Matematika CBT')));
    assert.ok(!studentGrades.body.gradeEntries.some((g: any) => g.title.includes('UAS Rahasia CBT')));

    // Finalize grades -> subsequent edit MUST fail; teacher unlock MUST get 403; admin unlock succeeds!
    const fin = await apiFetch('/api/assessment/grades/finalize', {
      method: 'POST',
      token: tokens.guru,
      body: { class_id: ids.classAId, subject_id: ids.subjectId, finalize: true }
    });
    assert.equal(fin.status, 200);

    const editLocked = await apiFetch('/api/assessment/grades/batch', {
      method: 'POST',
      token: tokens.guru,
      body: {
        class_id: ids.classAId,
        subject_id: ids.subjectId,
        component_type: 'HARIAN',
        title: 'UH 1',
        entries: [{ student_id: ids.studentAId, score: 99 }]
      }
    });
    assert.equal(editLocked.status, 400);
    assert.match(editLocked.body.error, /DIFINALISASI/i);

    const guruUnlock = await apiFetch('/api/assessment/grades/finalize', {
      method: 'POST',
      token: tokens.guru,
      body: { class_id: ids.classAId, subject_id: ids.subjectId, finalize: false }
    });
    assert.equal(guruUnlock.status, 403);

    const adminUnlock = await apiFetch('/api/assessment/grades/finalize', {
      method: 'POST',
      token: tokens.admin,
      body: { class_id: ids.classAId, subject_id: ids.subjectId, finalize: false }
    });
    assert.equal(adminUnlock.status, 200);

    // Data Rapor compilation
    const rapor = await apiFetch(`/api/assessment/report-data?classId=${ids.classAId}`, { token: tokens.guru });
    assert.equal(rapor.status, 200);
    assert.equal(rapor.body.students.length, 1);
    const stRapor = rapor.body.students[0];
    assert.equal(stRapor.subjects.length, 1);
    assert.equal(stRapor.subjects[0].predicate, 'A'); // weighted average of 84 (30%) & 88.5 (50%) = 86.8 -> 87 -> A!
    assert.equal(stRapor.attendance.HADIR, 1);
  });

  test('8. Cloudflare Tunnel Settings — strict HTTPS validation, SSRF private-IP block, RBAC & persistence', async () => {
    // Pure validation tests
    assert.throws(() => validateCloudflarePublicUrl('http://cbt.sekolah.sch.id'), /HTTPS/i);
    assert.throws(() => validateCloudflarePublicUrl('javascript:alert(1)'), /HTTPS/i);
    assert.throws(() => validateCloudflarePublicUrl('https://localhost:3000'), /lokal/i);
    assert.throws(() => validateCloudflarePublicUrl('https://127.0.0.1'), /domain publik/i);
    assert.equal(validateCloudflarePublicUrl('https://cbt.smkalihsan.sch.id/'), 'https://cbt.smkalihsan.sch.id');

    // SSRF IP checker tests
    assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
    assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
    assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
    assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);

    // Non-admin RBAC blocked
    const guruCf = await apiFetch('/api/cloudflare/settings', { token: tokens.guru });
    assert.equal(guruCf.status, 403);

    // Admin save & retrieve
    const saveCf = await apiFetch('/api/cloudflare/settings', {
      method: 'PUT',
      token: tokens.admin,
      body: { public_url: 'https://cbt.smkalihsan.sch.id', notes: 'Tunnel Lab 1' }
    });
    assert.equal(saveCf.status, 200);
    assert.equal(saveCf.body.public_url, 'https://cbt.smkalihsan.sch.id');
    assert.equal(saveCf.body.status, 'SAVED');

    // Clear URL returns UNCONFIGURED
    const clearCf = await apiFetch('/api/cloudflare/settings', {
      method: 'PUT',
      token: tokens.admin,
      body: { public_url: null }
    });
    assert.equal(clearCf.status, 200);
    assert.equal(clearCf.body.status, 'UNCONFIGURED');
  });
});
