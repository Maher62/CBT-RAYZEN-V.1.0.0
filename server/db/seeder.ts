import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { getDatabase } from './connection.js';
import { hashPassword } from '../services/authService.js';

export interface SeederOptions {
  /**
   * Explicitly allow creating the demo schedule on an existing database that already
   * contains master data (defaults to false in production to prevent unwanted demo schedules).
   */
  allowDefaultScheduleOnExistingDb?: boolean;
  /**
   * Demo seeding is OFF by default for public & production security.
   * Only when options.seedDemoData === true OR process.env.SEED_DEMO_DATA === 'true'
   * will synthetic demo users, classes, question banks, and sample schedules be inserted.
   * When OFF (default), ONLY core production schema rows (roles, permissions, role_permissions,
   * neutral base school_settings, active academic_year) are created so the First-Run Setup Wizard
   * creates a unique per-school Administrator account safely.
   */
  seedDemoData?: boolean;
}

/**
 * Fail-safe demo seeding gate (Phase 10.1A).
 * Returns true ONLY when explicitly requested via options.seedDemoData === true
 * OR when options.seedDemoData is omitted AND process.env.SEED_DEMO_DATA === 'true' (case-insensitive).
 * Unset, empty, 'false', '0', '1', 'yes', or invalid values strictly evaluate to false.
 */
export function isDemoSeedingEnabled(options: SeederOptions = {}): boolean {
  if (options.seedDemoData !== undefined) {
    return options.seedDemoData === true;
  }
  return String(process.env.SEED_DEMO_DATA ?? '').trim().toLowerCase() === 'true';
}

function generateStrongDemoPassword(): string {
  // Cryptographically random 14-char password guaranteed to satisfy uppercase + lowercase + digit + symbol
  const randomCore = crypto.randomBytes(9).toString('base64url');
  return `Rz!9${randomCore}`;
}

function resolveDemoAccountPassword(roleEnvKey: string): { password: string; generated: boolean; mustChange: number } {
  const specific = String(process.env[roleEnvKey] ?? '').trim();
  const shared = String(process.env.DEMO_SEED_PASSWORD ?? '').trim();
  const configured = specific || shared;
  const isTestEnv =
    String(process.env.NODE_ENV ?? '').trim().toLowerCase() === 'test' &&
    String(process.env.CBT_DB_MODE ?? '').trim().toLowerCase() === 'test';

  if (configured.length >= 8) {
    return {
      password: configured,
      generated: false,
      mustChange: isTestEnv ? 0 : 1
    };
  }

  return {
    password: generateStrongDemoPassword(),
    generated: true,
    mustChange: 1
  };
}

export interface ValidQuestionBankCandidate {
  id: number;
  code: string;
  title: string;
  subject_id: number;
  academic_year_id: number;
  class_id: number | null;
  question_count: number;
}

/**
 * Selects a verified, FK-valid ACTIVE question bank suitable for a default exam schedule:
 * - Must have a valid subject_id present in `subjects`
 * - Must have a valid academic_year_id present in `academic_years`
 * - Must have status = 'ACTIVE'
 * - Prefers standard starter bank (`BNK-TKA-TKJ-2026`), then banks with actual questions, then deterministic lowest ID.
 * Never assumes bank ID 1 exists and never picks an invalid/orphaned bank.
 */
export function selectValidQuestionBankForDefaultSchedule(
  db: DatabaseSync
): ValidQuestionBankCandidate | null {
  const row = db
    .prepare(
      `
      SELECT
        qb.id,
        qb.code,
        qb.title,
        qb.subject_id,
        qb.academic_year_id,
        qb.class_id,
        (SELECT COUNT(*) FROM questions q WHERE q.question_bank_id = qb.id) AS question_count
      FROM question_banks qb
      INNER JOIN subjects s ON s.id = qb.subject_id
      INNER JOIN academic_years ay ON ay.id = qb.academic_year_id
      WHERE qb.status = 'ACTIVE'
      ORDER BY
        CASE WHEN qb.code = 'BNK-TKA-TKJ-2026' THEN 0 ELSE 1 END ASC,
        question_count DESC,
        qb.id ASC
      LIMIT 1
      `
    )
    .get() as ValidQuestionBankCandidate | undefined;

  return row ?? null;
}

function getTableCount(db: DatabaseSync, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get() as { count: number } | undefined;
  return Number(row?.count ?? 0);
}

function resolveRoleId(db: DatabaseSync, roleName: string): number | null {
  const row = db.prepare('SELECT id FROM roles WHERE name = ? LIMIT 1').get(roleName) as { id: number } | undefined;
  return row ? Number(row.id) : null;
}

function resolveAuditActorUserId(db: DatabaseSync): number | null {
  const adminRoleId = resolveRoleId(db, 'admin');
  if (adminRoleId !== null) {
    const adminRow = db
      .prepare('SELECT id FROM users WHERE role_id = ? ORDER BY id ASC LIMIT 1')
      .get(adminRoleId) as { id: number } | undefined;
    if (adminRow) return Number(adminRow.id);
  }
  const anyUser = db.prepare('SELECT id FROM users ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
  return anyUser ? Number(anyUser.id) : null;
}

export function runSeeders(db: DatabaseSync = getDatabase(), options: SeederOptions = {}): void {
  const shouldSeedDemo = isDemoSeedingEnabled(options);

  // Detect BEFORE seeding whether this database already contains school/production master or exam data.
  // Note: TOTAL_SYSTEM reset clears departments/classes/students/teachers/question_banks/exam_schedules
  // while keeping the root admin user, so checking these domain tables distinguishes fresh/reset vs production.
  const hadExistingSchoolData =
    getTableCount(db, 'departments') > 0 ||
    getTableCount(db, 'classes') > 0 ||
    getTableCount(db, 'students') > 0 ||
    getTableCount(db, 'teachers') > 0 ||
    getTableCount(db, 'question_banks') > 0 ||
    getTableCount(db, 'exam_sessions') > 0 ||
    getTableCount(db, 'exam_results') > 0;

  let seededAnyCoreData = false;

  // 1. Roles and Permissions (resolved dynamically by code/name — no hardcoded permission/role IDs)
  if (getTableCount(db, 'roles') === 0) {
    console.log('[Seeder] Seeding roles and permissions...');
    seededAnyCoreData = true;
    const insertRole = db.prepare('INSERT INTO roles (id, name, display_name, description) VALUES (?, ?, ?, ?)');
    insertRole.run(1, 'admin', 'Administrator', 'Akses penuh seluruh sistem, pengaturan, backup, dan audit.');
    insertRole.run(2, 'operator', 'Operator CBT', 'Pengelolaan data master, peserta, jadwal, dan pencetakan.');
    insertRole.run(3, 'guru', 'Guru Pengampu', 'Pengelolaan bank soal, stimulus, perakitan soal, dan koreksi esai.');
    insertRole.run(4, 'pengawas', 'Pengawas Ujian', 'Pemantauan lab real-time, rilis token, dan reset login.');
    insertRole.run(5, 'peserta', 'Peserta Didik (Siswa)', 'Pelaksanaan simulasi dan ujian CBT berbasis komputer.');
  }

  if (getTableCount(db, 'permissions') === 0) {
    const permissions = [
      { code: 'sys.all', desc: 'Hak akses absolut sistem', module: 'System' },
      { code: 'master.manage', desc: 'Kelola data master sekolah, kelas, mapel', module: 'Master' },
      { code: 'bank.manage', desc: 'Kelola bank soal dan butir asesmen', module: 'BankSoal' },
      { code: 'schedule.manage', desc: 'Kelola jadwal dan paket ujian', module: 'Jadwal' },
      { code: 'proctor.monitor', desc: 'Monitoring lab dan reset sesi ujian', module: 'Pengawas' },
      { code: 'exam.participate', desc: 'Mengikuti ujian berbasis komputer', module: 'Peserta' },
      { code: 'report.view', desc: 'Melihat rekap nilai dan analisis butir', module: 'Laporan' },
      { code: 'backup.manage', desc: 'Melakukan backup dan restore database', module: 'Backup' }
    ];

    const insertPerm = db.prepare('INSERT OR IGNORE INTO permissions (code, description, module) VALUES (?, ?, ?)');
    for (const p of permissions) {
      insertPerm.run(p.code, p.desc, p.module);
    }
  }

  if (getTableCount(db, 'role_permissions') === 0) {
    const permRows = db.prepare('SELECT id, code FROM permissions').all() as Array<{ id: number; code: string }>;
    const permIdByCode = new Map(permRows.map((p) => [p.code, Number(p.id)]));

    const rolePermPlan: Record<string, string[]> = {
      admin: Array.from(permIdByCode.keys()),
      operator: ['master.manage', 'bank.manage', 'schedule.manage', 'proctor.monitor', 'report.view'],
      guru: ['bank.manage', 'report.view'],
      pengawas: ['proctor.monitor'],
      peserta: ['exam.participate']
    };

    const insertRolePerm = db.prepare(
      'INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)'
    );
    for (const [roleName, permCodes] of Object.entries(rolePermPlan)) {
      const rId = resolveRoleId(db, roleName);
      if (rId === null) continue;
      for (const code of permCodes) {
        const pId = permIdByCode.get(code);
        if (pId !== undefined) {
          insertRolePerm.run(rId, pId);
        }
      }
    }
  }

  // 2. School Settings
  // - Production fresh install (SEED_DEMO_DATA OFF): neutral school profile ready for First-Run Setup Wizard.
  // - Explicit demo mode (SEED_DEMO_DATA=true): permitted reference school profile with synthetic contact placeholders.
  // - Existing databases: never overwrite school profile (only keep surgical legacy NPSN reconciliation).
  if (getTableCount(db, 'school_settings') === 0) {
    console.log('[Seeder] Seeding school settings...');
    seededAnyCoreData = true;
    if (shouldSeedDemo) {
      db.prepare(`
        INSERT INTO school_settings (
          id, school_name, npsn, address, headmaster, academic_year, semester, timezone, logo_url, phone, email,
          application_name, application_short_name
        ) VALUES (
          1,
          'SMK AL IHSAN KRIAN',
          '69990338',
          'Jl. Raya Krian No. 45, Kec. Krian, Kab. Sidoarjo, Jawa Timur 61262',
          'Budi Santoso, S.Pd.',
          '2026/2027',
          'Ganjil',
          'Asia/Jakarta',
          '/logo-smk.png',
          '080000000000',
          'admin@example.test',
          'CBT RAYZEN',
          'CBT RAYZEN'
        )
      `).run();
    } else {
      db.prepare(`
        INSERT INTO school_settings (
          id, school_name, npsn, address, headmaster, academic_year, semester, timezone, logo_url, phone, email,
          application_name, application_short_name
        ) VALUES (
          1,
          'Satuan Pendidikan',
          '-',
          '-',
          '-',
          '2026/2027',
          'Ganjil',
          'Asia/Jakarta',
          '/logo-smk.png',
          '-',
          '-',
          'CBT RAYZEN',
          'CBT RAYZEN'
        )
      `).run();
    }
  } else {
    // Reconcile only the incorrect legacy placeholder NPSN '20501832' for SMK AL IHSAN KRIAN
    const reconciledSchool = db
      .prepare(`
        UPDATE school_settings
        SET npsn = '69990338', updated_at = CURRENT_TIMESTAMP
        WHERE id = 1 AND npsn = '20501832' AND UPPER(school_name) LIKE '%AL IHSAN%'
      `)
      .run();
    if (reconciledSchool.changes > 0) {
      console.log('[Reconcile] Corrected school_settings.npsn from 20501832 to 69990338.');
    }

    const hasDapodikConfigs = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dapodik_configs'")
      .get();
    if (hasDapodikConfigs) {
      const reconciledDapodik = db
        .prepare(`
          UPDATE dapodik_configs
          SET npsn = '69990338', updated_at = CURRENT_TIMESTAMP
          WHERE id = 1 AND npsn = '20501832'
        `)
        .run();
      if (reconciledDapodik.changes > 0) {
        console.log('[Reconcile] Corrected dapodik_configs.npsn from 20501832 to 69990338 (host & token preserved).');
      }
    }
  }

  // 3. Academic Years (always resolve actual ID — never hardcode 1)
  let academicYearId: number | null = null;
  if (getTableCount(db, 'academic_years') === 0) {
    seededAnyCoreData = true;
    const res = db
      .prepare(`
        INSERT INTO academic_years (code, name, semester, is_active)
        VALUES ('20261', '2026/2027 - Ganjil', 'Ganjil', 1)
      `)
      .run();
    academicYearId = Number(res.lastInsertRowid);
  } else {
    const activeAy = db
      .prepare('SELECT id FROM academic_years WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
      .get() as { id: number } | undefined;
    const anyAy =
      activeAy ??
      (db.prepare('SELECT id FROM academic_years ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined);
    academicYearId = anyAy ? Number(anyAy.id) : null;
  }

  // Production-Safe Default Gate (Phase 10.1A):
  // Demo seeding is strictly OFF unless SEED_DEMO_DATA === 'true' (or options.seedDemoData === true).
  if (!shouldSeedDemo) {
    console.log('[Seeder] Mode Produksi Aman aktif (SEED_DEMO_DATA=false/default): hanya data inti sistem yang diinisialisasi.');
    return;
  }

  // 4. Departments (Jurusan SMK) — resolve actual IDs dynamically
  let deptTkjId: number | null = null;
  let deptRplId: number | null = null;
  let deptAklId: number | null = null;
  if (getTableCount(db, 'departments') === 0) {
    console.log('[Seeder] Seeding vocational departments (jurusan)...');
    seededAnyCoreData = true;
    const insertDept = db.prepare('INSERT INTO departments (code, name, description) VALUES (?, ?, ?)');
    deptTkjId = Number(
      insertDept.run(
        'TKJ',
        'Teknik Komputer dan Jaringan',
        'Konsentrasi keahlian infrastruktur jaringan, server, dan keamanan siber.'
      ).lastInsertRowid
    );
    deptRplId = Number(
      insertDept.run(
        'RPL',
        'Rekayasa Perangkat Lunak',
        'Konsentrasi keahlian rekayasa aplikasi web, mobile, dan database.'
      ).lastInsertRowid
    );
    deptAklId = Number(
      insertDept.run(
        'AKL',
        'Akuntansi dan Keuangan Lembaga',
        'Konsentrasi keahlian pembukuan, perbankan, dan audit digital.'
      ).lastInsertRowid
    );
    insertDept.run('TBSM', 'Teknik dan Bisnis Sepeda Motor', 'Konsentrasi keahlian mekanika otomotif dan manajemen servis.');
  } else {
    const tkjRow = db.prepare("SELECT id FROM departments WHERE code = 'TKJ' LIMIT 1").get() as { id: number } | undefined;
    const rplRow = db.prepare("SELECT id FROM departments WHERE code = 'RPL' LIMIT 1").get() as { id: number } | undefined;
    const aklRow = db.prepare("SELECT id FROM departments WHERE code = 'AKL' LIMIT 1").get() as { id: number } | undefined;
    const firstDept = db.prepare('SELECT id FROM departments ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    deptTkjId = tkjRow ? Number(tkjRow.id) : firstDept ? Number(firstDept.id) : null;
    deptRplId = rplRow ? Number(rplRow.id) : deptTkjId;
    deptAklId = aklRow ? Number(aklRow.id) : deptTkjId;
  }

  // 5. Classes — resolve actual IDs dynamically
  let classTkj1Id: number | null = null;
  let classRpl1Id: number | null = null;
  if (getTableCount(db, 'classes') === 0) {
    if (deptTkjId !== null && academicYearId !== null) {
      console.log('[Seeder] Seeding sample classes...');
      seededAnyCoreData = true;
      const insertClass = db.prepare(
        'INSERT INTO classes (code, name, level, department_id, academic_year_id) VALUES (?, ?, ?, ?, ?)'
      );
      classTkj1Id = Number(insertClass.run('XII-TKJ-1', 'XII TKJ 1', 'XII', deptTkjId, academicYearId).lastInsertRowid);
      insertClass.run('XII-TKJ-2', 'XII TKJ 2', 'XII', deptTkjId, academicYearId);
      classRpl1Id = Number(
        insertClass.run('XII-RPL-1', 'XII RPL 1', 'XII', deptRplId ?? deptTkjId, academicYearId).lastInsertRowid
      );
      insertClass.run('XII-AKL-1', 'XII AKL 1', 'XII', deptAklId ?? deptTkjId, academicYearId);
    } else {
      console.log('[Seeder] Melewati seeding kelas bawaan karena jurusan/tahun ajaran valid belum tersedia.');
    }
  } else {
    const cTkj = db.prepare("SELECT id FROM classes WHERE code = 'XII-TKJ-1' LIMIT 1").get() as { id: number } | undefined;
    const cRpl = db.prepare("SELECT id FROM classes WHERE code = 'XII-RPL-1' LIMIT 1").get() as { id: number } | undefined;
    const firstClass = db.prepare('SELECT id FROM classes ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
    classTkj1Id = cTkj ? Number(cTkj.id) : firstClass ? Number(firstClass.id) : null;
    classRpl1Id = cRpl ? Number(cRpl.id) : classTkj1Id;
  }

  // 6. Users (Admin, Operator, Guru, Pengawas, Peserta) — resolve actual role IDs dynamically
  if (getTableCount(db, 'users') === 0) {
    const adminRoleId = resolveRoleId(db, 'admin');
    const operatorRoleId = resolveRoleId(db, 'operator');
    const guruRoleId = resolveRoleId(db, 'guru');
    const pengawasRoleId = resolveRoleId(db, 'pengawas');
    const pesertaRoleId = resolveRoleId(db, 'peserta');

    if (
      adminRoleId !== null &&
      operatorRoleId !== null &&
      guruRoleId !== null &&
      pengawasRoleId !== null &&
      pesertaRoleId !== null
    ) {
      console.log('[Seeder] Seeding synthetic demo users (hashed passwords)...');
      seededAnyCoreData = true;
      const insertUser = db.prepare(`
        INSERT INTO users (username, password_hash, salt, full_name, role_id, email, phone, is_active, must_change_password)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
      `);

      const generatedNotices: string[] = [];
      const trackNotice = (username: string, resolved: { password: string; generated: boolean }) => {
        if (resolved.generated) {
          generatedNotices.push(`${username} => ${resolved.password}`);
        }
      };

      // Demo Admin
      const adminPass = resolveDemoAccountPassword('DEMO_SEED_ADMIN_PASSWORD');
      const adminAuth = hashPassword(adminPass.password);
      trackNotice('admin', adminPass);
      insertUser.run(
        'admin',
        adminAuth.hash,
        adminAuth.salt,
        'Administrator Demo',
        adminRoleId,
        'admin@example.test',
        '080000000000',
        adminPass.mustChange
      );

      // Demo Operator
      const opPass = resolveDemoAccountPassword('DEMO_SEED_OPERATOR_PASSWORD');
      const opAuth = hashPassword(opPass.password);
      trackNotice('operator', opPass);
      insertUser.run(
        'operator',
        opAuth.hash,
        opAuth.salt,
        'Andi Pratama, S.Kom. (Operator Demo)',
        operatorRoleId,
        'operator@example.test',
        '080000000000',
        opPass.mustChange
      );

      // Demo Guru
      const guruPass = resolveDemoAccountPassword('DEMO_SEED_GURU_PASSWORD');
      const guruAuth = hashPassword(guruPass.password);
      trackNotice('guru.tkj', guruPass);
      const guruUserRes = insertUser.run(
        'guru.tkj',
        guruAuth.hash,
        guruAuth.salt,
        'Budi Santoso, S.T., M.Kom.',
        guruRoleId,
        'guru@example.test',
        '080000000000',
        guruPass.mustChange
      );
      const guruUserId = Number(guruUserRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO teachers (user_id, nip, full_name, email, phone)
        VALUES (?, '198405122010011005', 'Budi Santoso, S.T., M.Kom.', 'guru@example.test', '080000000000')
      `).run(guruUserId);

      // Demo Pengawas
      const pengawasPass = resolveDemoAccountPassword('DEMO_SEED_PENGAWAS_PASSWORD');
      const pengawasAuth = hashPassword(pengawasPass.password);
      trackNotice('pengawas1', pengawasPass);
      const pengawasUserRes = insertUser.run(
        'pengawas1',
        pengawasAuth.hash,
        pengawasAuth.salt,
        'Dewi Lestari, S.Pd. (Proktor Lab 1)',
        pengawasRoleId,
        'pengawas@example.test',
        '080000000000',
        pengawasPass.mustChange
      );
      const pengawasUserId = Number(pengawasUserRes.lastInsertRowid);

      db.prepare(`
        INSERT INTO supervisors (user_id, nip, full_name, room_assignment, phone)
        VALUES (?, '197908152006042008', 'Dewi Lestari, S.Pd.', 'Laboratorium Komputer 1 (Lab TKJ)', '080000000000')
      `).run(pengawasUserId);

      // Synthetic Sample Students (only when valid classes/departments exist)
      if (classTkj1Id !== null && deptTkjId !== null) {
        const siswa1Pass = resolveDemoAccountPassword('DEMO_SEED_SISWA_PASSWORD');
        const siswa1Auth = hashPassword(siswa1Pass.password);
        trackNotice('siswa.tkj1', siswa1Pass);

        const s1Res = insertUser.run(
          'siswa.tkj1',
          siswa1Auth.hash,
          siswa1Auth.salt,
          'Rina Amelia',
          pesertaRoleId,
          'siswa1@example.test',
          '080000000000',
          siswa1Pass.mustChange
        );
        db.prepare(`
          INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id, is_active)
          VALUES (?, '20260101', '0089123451', 'Rina Amelia', 'P', ?, ?, 1)
        `).run(Number(s1Res.lastInsertRowid), classTkj1Id, deptTkjId);

        const siswa2Pass = resolveDemoAccountPassword('DEMO_SEED_SISWA_PASSWORD');
        const siswa2Auth = hashPassword(siswa2Pass.password);
        trackNotice('siswa.rpl1', siswa2Pass);

        const s2Res = insertUser.run(
          'siswa.rpl1',
          siswa2Auth.hash,
          siswa2Auth.salt,
          'Bagas Saputra',
          pesertaRoleId,
          'siswa2@example.test',
          '080000000000',
          siswa2Pass.mustChange
        );
        db.prepare(`
          INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id, is_active)
          VALUES (?, '20260201', '0089123452', 'Bagas Saputra', 'L', ?, ?, 1)
        `).run(Number(s2Res.lastInsertRowid), classRpl1Id ?? classTkj1Id, deptRplId ?? deptTkjId);

        const siswa3Pass = resolveDemoAccountPassword('DEMO_SEED_SISWA_PASSWORD');
        const siswa3Auth = hashPassword(siswa3Pass.password);
        trackNotice('siswa.tkj2', siswa3Pass);

        const s3Res = insertUser.run(
          'siswa.tkj2',
          siswa3Auth.hash,
          siswa3Auth.salt,
          'Citra Wulandari',
          pesertaRoleId,
          'siswa3@example.test',
          '080000000000',
          siswa3Pass.mustChange
        );
        db.prepare(`
          INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id, is_active)
          VALUES (?, '20260102', '0089123453', 'Citra Wulandari', 'P', ?, ?, 1)
        `).run(Number(s3Res.lastInsertRowid), classTkj1Id, deptTkjId);
      }

      if (generatedNotices.length > 0 && process.env.NODE_ENV !== 'test') {
        console.log(
          '[Seeder] Akun demo acak dibuat (wajib ganti sandi saat login pertama). Catat sementara dari konsol lokal ini dan jangan bagikan ke publik:'
        );
        for (const line of generatedNotices) {
          console.log(`  [Demo Credential] ${line}`);
        }
      }
    }
  }

  const firstTeacher = db.prepare('SELECT id FROM teachers ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
  const defaultTeacherId = firstTeacher ? Number(firstTeacher.id) : null;

  // 7. Subjects — resolve actual ID dynamically (never hardcode 1)
  let subjectId: number | null = null;
  if (getTableCount(db, 'subjects') === 0) {
    console.log('[Seeder] Seeding subjects...');
    seededAnyCoreData = true;
    const insertSubject = db.prepare(
      'INSERT INTO subjects (code, name, department_id, level, teacher_id) VALUES (?, ?, ?, ?, ?)'
    );
    subjectId = Number(
      insertSubject.run('TKA-TKJ', 'Tes Kemampuan Akademik Kejuruan TKJ', deptTkjId, 'XII', defaultTeacherId)
        .lastInsertRowid
    );
    insertSubject.run('MAT-SMK', 'Matematika Terapan Teknologi SMK', null, 'XII', defaultTeacherId);
    insertSubject.run('BIND-SMK', 'Bahasa Indonesia Kejuruan', null, 'XII', null);
  } else {
    const tkjSubj = db.prepare("SELECT id FROM subjects WHERE code = 'TKA-TKJ' LIMIT 1").get() as
      | { id: number }
      | undefined;
    const anySubj =
      tkjSubj ??
      (db.prepare('SELECT id FROM subjects ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined);
    subjectId = anySubj ? Number(anySubj.id) : null;
  }

  // 8. Question Bank with All 5 Question Types (only on empty question_banks AND when valid FK parents exist)
  if (getTableCount(db, 'question_banks') === 0) {
    if (subjectId !== null && academicYearId !== null) {
      console.log('[Seeder] Seeding standard question bank with 5 assessment question types...');
      seededAnyCoreData = true;
      const resBank = db
        .prepare(`
          INSERT INTO question_banks (
            code, title, subject_id, teacher_id, academic_year_id, department_id, class_id, level, kkm, option_count,
            total_pg, total_pgk, total_matching, total_short, total_essay,
            weight_pg, weight_pgk, weight_matching, weight_short, weight_essay,
            target_questions, compilation_status, status
          ) VALUES (
            'BNK-TKA-TKJ-2026',
            'Bank Soal Standar Simulasi TKA Kejuruan TKJ',
            ?,
            ?,
            ?,
            ?,
            ?,
            'XII',
            75.0,
            5,
            2, 1, 1, 1, 1,
            40.0, 20.0, 15.0, 15.0, 10.0,
            40,
            'SEDANG_DIKERJAKAN',
            'ACTIVE'
          )
        `)
        .run(subjectId, defaultTeacherId, academicYearId, deptTkjId, classTkj1Id);
      const bankId = Number(resBank.lastInsertRowid);

      const insertQ = db.prepare(`
        INSERT INTO questions (
          question_bank_id, question_number, question_type, stimulus, question_text, answer_key, discussion, difficulty, points
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const insertOpt = db.prepare(`
        INSERT INTO question_options (question_id, option_label, option_text, is_correct, sort_order)
        VALUES (?, ?, ?, ?, ?)
      `);

      // 1. Soal Pilihan Ganda (Type 1)
      const q1Res = insertQ.run(
        bankId,
        1,
        1,
        'Topologi jaringan pada laboratorium komputer sekolah dirancang menggunakan router enterprise dengan beberapa segmen VLAN untuk memisahkan lalu lintas data antara ruang ujian, ruang guru, dan server ujian.',
        'Protokol jaringan pada model referensi OSI Layer yang bertanggung jawab untuk memastikan transfer data andal (*reliable*) tanpa kehilangan paket melalui mekanisme *three-way handshake* adalah...',
        'B',
        'Transmission Control Protocol (TCP) beroperasi pada Layer 4 (Transport) dan menggunakan mekanisme 3-way handshake (SYN, SYN-ACK, ACK) untuk memastikan transmisi data andal.',
        2,
        10.0
      );
      const q1Id = Number(q1Res.lastInsertRowid);
      insertOpt.run(q1Id, 'A', 'User Datagram Protocol (UDP)', 0, 1);
      insertOpt.run(q1Id, 'B', 'Transmission Control Protocol (TCP)', 1, 2);
      insertOpt.run(q1Id, 'C', 'Internet Protocol version 6 (IPv6)', 0, 3);
      insertOpt.run(q1Id, 'D', 'Address Resolution Protocol (ARP)', 0, 4);
      insertOpt.run(q1Id, 'E', 'Border Gateway Protocol (BGP)', 0, 5);

      // 2. Soal Pilihan Ganda (Type 1) - Subnetting
      const q2Res = insertQ.run(
        bankId,
        2,
        1,
        'Laboratorium CBT SMK membutuhkan alokasi subnet IP privat untuk 60 unit komputer client peserta didik dengan efisiensi pemanfaatan IP address maksimal.',
        'Notasi prefix CIDR subnet mask yang paling tepat dan efisien untuk kebutuhan tersebut adalah...',
        'C',
        '/26 menyediakan 2^(32-26) = 64 alamat IP total, dengan 62 host valid yang dapat digunakan (64 - 2 untuk network dan broadcast). Karena client berjumlah 60 unit, prefix /26 adalah yang paling efisien.',
        3,
        10.0
      );
      const q2Id = Number(q2Res.lastInsertRowid);
      insertOpt.run(q2Id, 'A', '/24 (254 host valid)', 0, 1);
      insertOpt.run(q2Id, 'B', '/25 (126 host valid)', 0, 2);
      insertOpt.run(q2Id, 'C', '/26 (62 host valid)', 1, 3);
      insertOpt.run(q2Id, 'D', '/27 (30 host valid)', 0, 4);
      insertOpt.run(q2Id, 'E', '/28 (14 host valid)', 0, 5);

      // 3. Soal Pilihan Ganda Kompleks (Type 2 - Multiple Correct Checkboxes)
      const q3Res = insertQ.run(
        bankId,
        3,
        2,
        'Dalam perancangan sistem pertahanan keamanan jaringan sekolah (Cybersecurity Defense), administrator jaringan menerapkan prinsip *Defense in Depth* guna melindungi server ujian CBT dari ancaman luar dan serangan denial-of-service.',
        'Manakah pernyataan berikut yang BENAR terkait konfigurasi keamanan firewall dan server Linux? (Pilih semua yang sesuai)',
        JSON.stringify(['A', 'C', 'D']),
        'Pilihan A, C, dan D merupakan best practice keamanan: mematikan login root SSH via password, mengaktifkan rate-limiting mitigasi brute force, dan menutup port yang tidak digunakan.',
        3,
        15.0
      );
      const q3Id = Number(q3Res.lastInsertRowid);
      insertOpt.run(q3Id, 'A', 'Menonaktifkan akses login langsung user root via SSH menggunakan password autentikasi', 1, 1);
      insertOpt.run(q3Id, 'B', 'Membuka seluruh port 1-65535 ke publik untuk mempermudah pemantauan jaringan', 0, 2);
      insertOpt.run(q3Id, 'C', 'Menerapkan firewall filter rule untuk membatasi laju koneksi (rate limiting / SYN Flood protection)', 1, 3);
      insertOpt.run(q3Id, 'D', 'Mengisolasi segmen jaringan server CBT menggunakan Virtual Local Area Network (VLAN) tersendiri', 1, 4);
      insertOpt.run(q3Id, 'E', 'Menonaktifkan seluruh sistem log audit server agar performa CPU tidak terbebani', 0, 5);

      // 4. Soal Menjodohkan (Type 3 - Matching Pairs)
      insertQ.run(
        bankId,
        4,
        3,
        'Perhatikan komponen arsitektur jaringan komputer dan fungsi operasionalnya dalam lingkungan enterprise.',
        'Jodohkan istilah protokol/perangkat di sebelah kiri dengan fungsi utamanya di sebelah kanan secara tepat.',
        JSON.stringify({
          pairs: [
            { premise: 'DNS (Domain Name System)', target: 'Menerjemahkan nama domain menjadi alamat IP numerik' },
            { premise: 'DHCP (Dynamic Host Configuration)', target: 'Mendistribusikan konfigurasi IP address secara otomatis kepada client' },
            { premise: 'VLAN (Virtual LAN)', target: 'Mensegmentasi satu switch fisik menjadi beberapa broadcast domain logis' },
            { premise: 'NAT (Network Address Translation)', target: 'Menerjemahkan IP privat jaringan lokal menjadi IP publik internet' }
          ]
        }),
        'Pencocokan protokol standar: DNS -> Alamat IP, DHCP -> Konfigurasi IP otomatis, VLAN -> Segmentasi domain, NAT -> Translasi IP lokal ke publik.',
        3,
        15.0
      );

      // 5. Soal Isian Singkat (Type 4 - Short Answer)
      insertQ.run(
        bankId,
        5,
        4,
        'Sebuah server web Nginx di sekolah mengalami kegagalan transmisi data terenkripsi karena sertifikat Transport Layer Security belum diperbarui.',
        'Nomor port standar (*default port*) protokol HTTPS terenkripsi yang digunakan oleh web server adalah...',
        JSON.stringify({ accepted: ['443', 'port 443', 'tcp 443'] }),
        'Nomor port standar protokol HTTPS (HTTP Secure) adalah port 443. Port 80 adalah HTTP standar.',
        2,
        10.0
      );

      // 6. Soal Uraian / Esai (Type 5 - Essay)
      insertQ.run(
        bankId,
        6,
        5,
        'Sebuah satuan pendidikan berencana menghubungkan server CBT lokal di laboratorium dengan Cloudflare Tunnel Zero Trust agar dapat diakses dari internet secara aman melalui subdomain cbt.example.test tanpa harus membuka port router publik (port forwarding).',
        'Jelaskan konsep arsitektur Cloudflare Tunnel, bagaimana koneksi terowongan *outbound* bekerja, dan mengapa arsitektur ini lebih aman dibandingkan teknik port forwarding konvensional!',
        'Koneksi outbound cloudflared ke edge Anycast Cloudflare, tanpa port ingress terbuka di router, perlindungan DDoS otomatis dan verifikasi Zero Trust.',
        'Pedoman Penilaian: Jawaban mencakup konsep koneksi outbound cloudflared daemon ke edge terdekat, tidak membuka port ingress di firewall router sekolah, integrasi proteksi DDoS Cloudflare, dan autentikasi Zero Trust.',
        4,
        15.0
      );
    } else {
      console.log(
        '[Seeder] Melewati seeding bank soal bawaan karena mata pelajaran atau tahun ajaran valid belum tersedia.'
      );
    }
  }

  // 9. Exam Schedule & Token (Phase 7.9 Production-Safe Policy)
  // - Never hardcode question_bank_id = 1 or target_class_ids = ["1","2"].
  // - On an existing production DB with master data, do NOT inject a demo schedule automatically
  //   unless explicitly enabled via options.allowDefaultScheduleOnExistingDb or SEED_DEFAULT_SCHEDULE=true.
  if (getTableCount(db, 'exam_schedules') === 0) {
    const allowOnExisting =
      options.allowDefaultScheduleOnExistingDb === true ||
      String(process.env.SEED_DEFAULT_SCHEDULE || '').toLowerCase() === 'true';

    if (hadExistingSchoolData && !allowOnExisting) {
      console.log(
        '[Seeder] Database produksi sudah memiliki data master; melewati pembuatan jadwal simulasi bawaan secara otomatis.'
      );
    } else {
      const validBank = selectValidQuestionBankForDefaultSchedule(db);
      if (!validBank) {
        console.log(
          '[Seeder] Tidak ditemukan bank soal ACTIVE dengan subject_id dan academic_year_id valid; melewati pembuatan jadwal simulasi bawaan.'
        );
      } else {
        console.log(
          `[Seeder] Seeding default exam schedule and token using verified question_bank_id=${validBank.id} (academic_year_id=${validBank.academic_year_id})...`
        );
        seededAnyCoreData = true;
        const now = new Date();
        const startTime = new Date(now.getTime() - 1 * 60 * 60 * 1000).toISOString();
        const endTime = new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString();

        // Build target_class_ids dynamically from actual existing class IDs (never hardcoded ["1","2"])
        const actualTargetClasses: string[] = [];
        if (classTkj1Id !== null) actualTargetClasses.push(String(classTkj1Id));
        if (classRpl1Id !== null && classRpl1Id !== classTkj1Id) actualTargetClasses.push(String(classRpl1Id));
        if (actualTargetClasses.length === 0 && validBank.class_id !== null) {
          actualTargetClasses.push(String(validBank.class_id));
        }

        db.prepare(`
          INSERT INTO exam_schedules (
            code, title, question_bank_id, academic_year_id,
            start_time, end_time, duration_minutes, target_class_ids,
            shuffle_questions, shuffle_options, show_results, require_token,
            current_token, allow_proctor_reset, is_active
          ) VALUES (
            'JADWAL-SIM-TKA-01',
            'Simulasi TKA Kejuruan TKJ 2026/2027',
            ?,
            ?,
            ?,
            ?,
            45,
            ?,
            1,
            1,
            1,
            1,
            'TKASM1',
            1,
            1
          )
        `).run(
          validBank.id,
          validBank.academic_year_id,
          startTime,
          endTime,
          JSON.stringify(actualTargetClasses)
        );
      }
    }
  }

  // Record seeder audit log ONLY when initial seeding actually wrote data, using a dynamically verified user_id (never hardcoded 1)
  if (seededAnyCoreData) {
    const actorUserId = resolveAuditActorUserId(db);
    db.prepare(`
      INSERT INTO audit_logs (user_id, action, module, details)
      VALUES (?, 'SEED_DATABASE', 'System', 'Inisialisasi data awal CBT RAYZEN berhasil diselesaikan.')
    `).run(actorUserId);
  }

  console.log('[Seeder] Seeder execution finished cleanly.');
}
