import { DatabaseSync } from 'node:sqlite';
import { getDatabase } from './connection.js';

export interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial_schema',
    up: (db: DatabaseSync) => {
      // 1. Core Users and RBAC
      db.exec(`
        CREATE TABLE IF NOT EXISTS roles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          description TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS permissions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          description TEXT,
          module TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS role_permissions (
          role_id INTEGER NOT NULL,
          permission_id INTEGER NOT NULL,
          PRIMARY KEY (role_id, permission_id),
          FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
          FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          salt TEXT NOT NULL,
          full_name TEXT NOT NULL,
          role_id INTEGER NOT NULL,
          email TEXT,
          phone TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (role_id) REFERENCES roles(id)
        );

        CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
        CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);
      `);

      // 2. School Settings & Academic Hierarchy
      db.exec(`
        CREATE TABLE IF NOT EXISTS school_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          school_name TEXT NOT NULL,
          npsn TEXT,
          address TEXT,
          headmaster TEXT,
          academic_year TEXT NOT NULL,
          semester TEXT NOT NULL,
          timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
          logo_url TEXT,
          phone TEXT,
          email TEXT,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS academic_years (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          semester TEXT NOT NULL DEFAULT 'Ganjil',
          is_active INTEGER NOT NULL DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS departments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS classes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          level TEXT NOT NULL,
          department_id INTEGER NOT NULL,
          academic_year_id INTEGER NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE RESTRICT,
          FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON DELETE RESTRICT
        );

        CREATE INDEX IF NOT EXISTS idx_classes_dept ON classes(department_id);
      `);

      // 3. Teachers, Supervisors, Students
      db.exec(`
        CREATE TABLE IF NOT EXISTS teachers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL UNIQUE,
          nip TEXT UNIQUE,
          full_name TEXT NOT NULL,
          email TEXT,
          phone TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS supervisors (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL UNIQUE,
          nip TEXT,
          full_name TEXT NOT NULL,
          room_assignment TEXT,
          phone TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS students (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL UNIQUE,
          nis TEXT NOT NULL UNIQUE,
          nisn TEXT UNIQUE,
          full_name TEXT NOT NULL,
          gender TEXT NOT NULL CHECK (gender IN ('L', 'P')),
          class_id INTEGER NOT NULL,
          department_id INTEGER NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE RESTRICT,
          FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE RESTRICT
        );

        CREATE INDEX IF NOT EXISTS idx_students_nis ON students(nis);
        CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
      `);

      // 4. Subjects and Question Banks (5 Types)
      db.exec(`
        CREATE TABLE IF NOT EXISTS subjects (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          department_id INTEGER,
          level TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS question_banks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          subject_id INTEGER NOT NULL,
          teacher_id INTEGER,
          level TEXT NOT NULL,
          kkm REAL NOT NULL DEFAULT 75.0,
          option_count INTEGER NOT NULL DEFAULT 5,
          total_pg INTEGER NOT NULL DEFAULT 0,
          total_pgk INTEGER NOT NULL DEFAULT 0,
          total_matching INTEGER NOT NULL DEFAULT 0,
          total_short INTEGER NOT NULL DEFAULT 0,
          total_essay INTEGER NOT NULL DEFAULT 0,
          weight_pg REAL NOT NULL DEFAULT 40.0,
          weight_pgk REAL NOT NULL DEFAULT 20.0,
          weight_matching REAL NOT NULL DEFAULT 15.0,
          weight_short REAL NOT NULL DEFAULT 15.0,
          weight_essay REAL NOT NULL DEFAULT 10.0,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE RESTRICT,
          FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS questions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          question_bank_id INTEGER NOT NULL,
          question_number INTEGER NOT NULL,
          question_type INTEGER NOT NULL CHECK (question_type IN (1, 2, 3, 4, 5)),
          stimulus TEXT,
          question_text TEXT NOT NULL,
          answer_key TEXT NOT NULL,
          discussion TEXT,
          difficulty INTEGER NOT NULL DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 5),
          points REAL NOT NULL DEFAULT 1.0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (question_bank_id) REFERENCES question_banks(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_questions_bank ON questions(question_bank_id);

        CREATE TABLE IF NOT EXISTS question_options (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          question_id INTEGER NOT NULL,
          option_label TEXT NOT NULL,
          option_text TEXT NOT NULL,
          is_correct INTEGER NOT NULL DEFAULT 0,
          media_url TEXT,
          sort_order INTEGER NOT NULL DEFAULT 1,
          FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_options_question ON question_options(question_id);
      `);

      // 5. Exam Packages, Schedules, Sessions & Answer Storage
      db.exec(`
        CREATE TABLE IF NOT EXISTS exam_packages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          description TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS exam_schedules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL,
          exam_package_id INTEGER,
          question_bank_id INTEGER NOT NULL,
          academic_year_id INTEGER NOT NULL,
          start_time DATETIME NOT NULL,
          end_time DATETIME NOT NULL,
          duration_minutes INTEGER NOT NULL,
          target_class_ids TEXT NOT NULL,
          shuffle_questions INTEGER NOT NULL DEFAULT 1,
          shuffle_options INTEGER NOT NULL DEFAULT 1,
          show_results INTEGER NOT NULL DEFAULT 0,
          require_token INTEGER NOT NULL DEFAULT 1,
          current_token TEXT NOT NULL,
          allow_proctor_reset INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (exam_package_id) REFERENCES exam_packages(id) ON DELETE SET NULL,
          FOREIGN KEY (question_bank_id) REFERENCES question_banks(id) ON DELETE RESTRICT,
          FOREIGN KEY (academic_year_id) REFERENCES academic_years(id) ON DELETE RESTRICT
        );

        CREATE TABLE IF NOT EXISTS exam_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          exam_schedule_id INTEGER NOT NULL,
          student_id INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (status IN ('NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'BLOCKED')),
          started_at DATETIME,
          finished_at DATETIME,
          remaining_seconds INTEGER,
          last_active_at DATETIME,
          ip_address TEXT,
          user_agent TEXT,
          is_locked INTEGER NOT NULL DEFAULT 0,
          reset_count INTEGER NOT NULL DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (exam_schedule_id, student_id),
          FOREIGN KEY (exam_schedule_id) REFERENCES exam_schedules(id) ON DELETE CASCADE,
          FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_schedule ON exam_sessions(exam_schedule_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_student ON exam_sessions(student_id);

        CREATE TABLE IF NOT EXISTS student_answers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          exam_session_id INTEGER NOT NULL,
          question_id INTEGER NOT NULL,
          student_id INTEGER NOT NULL,
          question_alias_number INTEGER NOT NULL,
          option_order_alias TEXT,
          student_answer TEXT,
          is_doubtful INTEGER NOT NULL DEFAULT 0,
          is_correct INTEGER,
          score_awarded REAL DEFAULT 0,
          is_manually_graded INTEGER NOT NULL DEFAULT 0,
          answered_at DATETIME,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE (exam_session_id, question_id),
          FOREIGN KEY (exam_session_id) REFERENCES exam_sessions(id) ON DELETE CASCADE,
          FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE RESTRICT,
          FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_answers_session ON student_answers(exam_session_id);

        CREATE TABLE IF NOT EXISTS exam_results (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          exam_session_id INTEGER NOT NULL UNIQUE,
          student_id INTEGER NOT NULL,
          exam_schedule_id INTEGER NOT NULL,
          pg_score REAL DEFAULT 0,
          pgk_score REAL DEFAULT 0,
          matching_score REAL DEFAULT 0,
          short_score REAL DEFAULT 0,
          essay_score REAL DEFAULT 0,
          total_score REAL NOT NULL,
          is_passed INTEGER NOT NULL DEFAULT 0,
          graded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (exam_session_id) REFERENCES exam_sessions(id) ON DELETE CASCADE,
          FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
          FOREIGN KEY (exam_schedule_id) REFERENCES exam_schedules(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_results_schedule ON exam_results(exam_schedule_id);
      `);

      // 6. Proctoring, Audit, Logs and Backup History
      db.exec(`
        CREATE TABLE IF NOT EXISTS exam_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          exam_session_id INTEGER,
          student_id INTEGER,
          event_type TEXT NOT NULL,
          details TEXT,
          ip_address TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (exam_session_id) REFERENCES exam_sessions(id) ON DELETE CASCADE,
          FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_exam_logs_session ON exam_logs(exam_session_id);

        CREATE TABLE IF NOT EXISTS audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER,
          action TEXT NOT NULL,
          module TEXT NOT NULL,
          details TEXT,
          ip_address TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);

        CREATE TABLE IF NOT EXISTS backup_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          filename TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          backup_type TEXT NOT NULL DEFAULT 'SQL',
          created_by INTEGER,
          status TEXT NOT NULL DEFAULT 'SUCCESS',
          checksum TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
        );
      `);
    }
  },
  {
    version: 2,
    name: 'phase4_engine_resilience',
    up: (db: DatabaseSync) => {
      // 1. Extend exam_sessions for server-authoritative timer deadline, session token, auto-submit flag, and fingerprint
      const sessionCols = db.prepare("PRAGMA table_info('exam_sessions')").all() as Array<{ name: string }>;
      const sessionColNames = new Set(sessionCols.map(c => c.name));

      if (!sessionColNames.has('deadline_at')) {
        db.exec("ALTER TABLE exam_sessions ADD COLUMN deadline_at DATETIME;");
      }
      if (!sessionColNames.has('auto_submitted')) {
        db.exec("ALTER TABLE exam_sessions ADD COLUMN auto_submitted INTEGER NOT NULL DEFAULT 0;");
      }
      if (!sessionColNames.has('session_token')) {
        db.exec("ALTER TABLE exam_sessions ADD COLUMN session_token TEXT;");
      }
      if (!sessionColNames.has('device_fingerprint')) {
        db.exec("ALTER TABLE exam_sessions ADD COLUMN device_fingerprint TEXT;");
      }

      // 2. Extend student_answers for versioning and idempotency
      const answerCols = db.prepare("PRAGMA table_info('student_answers')").all() as Array<{ name: string }>;
      const answerColNames = new Set(answerCols.map(c => c.name));

      if (!answerColNames.has('answer_version')) {
        db.exec("ALTER TABLE student_answers ADD COLUMN answer_version INTEGER NOT NULL DEFAULT 1;");
      }
      if (!answerColNames.has('idempotency_key')) {
        db.exec("ALTER TABLE student_answers ADD COLUMN idempotency_key TEXT;");
      }

      // 3. Create exam_violations table for anti-cheat audit and activity tracking
      db.exec(`
        CREATE TABLE IF NOT EXISTS exam_violations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          exam_session_id INTEGER NOT NULL,
          student_id INTEGER NOT NULL,
          event_type TEXT NOT NULL,
          severity TEXT NOT NULL CHECK (severity IN ('INFORMATIONAL', 'WARNING', 'CRITICAL')),
          details TEXT,
          ip_address TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (exam_session_id) REFERENCES exam_sessions(id) ON DELETE CASCADE,
          FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_exam_violations_session ON exam_violations(exam_session_id);
        CREATE INDEX IF NOT EXISTS idx_exam_violations_student ON exam_violations(student_id);
      `);
    }
  },
  {
    version: 3,
    name: 'phase5_5_management_extensions',
    up: (db: DatabaseSync) => {
      // 1. Extend students table
      const studentCols = db.prepare("PRAGMA table_info('students')").all() as Array<{ name: string }>;
      const studentColNames = new Set(studentCols.map(c => c.name));
      if (!studentColNames.has('birth_place')) db.exec("ALTER TABLE students ADD COLUMN birth_place TEXT;");
      if (!studentColNames.has('birth_date')) db.exec("ALTER TABLE students ADD COLUMN birth_date TEXT;");
      if (!studentColNames.has('address')) db.exec("ALTER TABLE students ADD COLUMN address TEXT;");
      if (!studentColNames.has('phone')) db.exec("ALTER TABLE students ADD COLUMN phone TEXT;");
      if (!studentColNames.has('email')) db.exec("ALTER TABLE students ADD COLUMN email TEXT;");
      if (!studentColNames.has('photo_url')) db.exec("ALTER TABLE students ADD COLUMN photo_url TEXT;");

      // 2. Extend classes table
      const classCols = db.prepare("PRAGMA table_info('classes')").all() as Array<{ name: string }>;
      const classColNames = new Set(classCols.map(c => c.name));
      if (!classColNames.has('is_active')) db.exec("ALTER TABLE classes ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;");
      if (!classColNames.has('homeroom_teacher_id')) db.exec("ALTER TABLE classes ADD COLUMN homeroom_teacher_id INTEGER;");

      // 3. Extend departments table
      const deptCols = db.prepare("PRAGMA table_info('departments')").all() as Array<{ name: string }>;
      const deptColNames = new Set(deptCols.map(c => c.name));
      if (!deptColNames.has('is_active')) db.exec("ALTER TABLE departments ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;");

      // 4. Extend subjects table
      const subjectCols = db.prepare("PRAGMA table_info('subjects')").all() as Array<{ name: string }>;
      const subjectColNames = new Set(subjectCols.map(c => c.name));
      if (!subjectColNames.has('group_type')) db.exec("ALTER TABLE subjects ADD COLUMN group_type TEXT DEFAULT 'Muatan Kejuruan';");
      if (!subjectColNames.has('is_active')) db.exec("ALTER TABLE subjects ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;");
      if (!subjectColNames.has('teacher_id')) db.exec("ALTER TABLE subjects ADD COLUMN teacher_id INTEGER;");

      // 5. Extend exam_schedules table
      const scheduleCols = db.prepare("PRAGMA table_info('exam_schedules')").all() as Array<{ name: string }>;
      const scheduleColNames = new Set(scheduleCols.map(c => c.name));
      if (!scheduleColNames.has('created_by_teacher_id')) db.exec("ALTER TABLE exam_schedules ADD COLUMN created_by_teacher_id INTEGER;");
      if (!scheduleColNames.has('approval_status')) db.exec("ALTER TABLE exam_schedules ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved';");
      if (!scheduleColNames.has('rejection_reason')) db.exec("ALTER TABLE exam_schedules ADD COLUMN rejection_reason TEXT;");

      // 6. Extend teachers table
      const teacherCols = db.prepare("PRAGMA table_info('teachers')").all() as Array<{ name: string }>;
      const teacherColNames = new Set(teacherCols.map(c => c.name));
      if (!teacherColNames.has('is_active')) db.exec("ALTER TABLE teachers ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;");

      // 7. Extend supervisors table
      const supervisorCols = db.prepare("PRAGMA table_info('supervisors')").all() as Array<{ name: string }>;
      const supervisorColNames = new Set(supervisorCols.map(c => c.name));
      if (!supervisorColNames.has('is_active')) db.exec("ALTER TABLE supervisors ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;");
      if (!supervisorColNames.has('email')) db.exec("ALTER TABLE supervisors ADD COLUMN email TEXT;");
    }
  },
  {
    version: 4,
    name: 'phase5_8_question_bank_management',
    up: (db: DatabaseSync) => {
      const bankCols = db.prepare("PRAGMA table_info('question_banks')").all() as Array<{ name: string }>;
      const bankColNames = new Set(bankCols.map(c => c.name));

      if (!bankColNames.has('academic_year_id')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE SET NULL;");
      }
      if (!bankColNames.has('department_id')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL;");
      }
      if (!bankColNames.has('class_id')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL;");
      }
      if (!bankColNames.has('target_questions')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN target_questions INTEGER NOT NULL DEFAULT 40;");
      }
      if (!bankColNames.has('compilation_status')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN compilation_status TEXT NOT NULL DEFAULT 'BELUM_MULAI';");
      }
      if (!bankColNames.has('submitted_at')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN submitted_at DATETIME;");
      }
      if (!bankColNames.has('reviewed_at')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN reviewed_at DATETIME;");
      }
      if (!bankColNames.has('reviewed_by')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL;");
      }
      if (!bankColNames.has('revision_notes')) {
        db.exec("ALTER TABLE question_banks ADD COLUMN revision_notes TEXT;");
      }

      const questionCols = db.prepare("PRAGMA table_info('questions')").all() as Array<{ name: string }>;
      const questionColNames = new Set(questionCols.map(c => c.name));
      if (!questionColNames.has('media_url')) {
        db.exec("ALTER TABLE questions ADD COLUMN media_url TEXT;");
      }

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_qb_academic_year ON question_banks(academic_year_id);
        CREATE INDEX IF NOT EXISTS idx_qb_department ON question_banks(department_id);
        CREATE INDEX IF NOT EXISTS idx_qb_class ON question_banks(class_id);
        CREATE INDEX IF NOT EXISTS idx_qb_teacher ON question_banks(teacher_id);
        CREATE INDEX IF NOT EXISTS idx_qb_status ON question_banks(compilation_status);
      `);

      const activeYear = (db.prepare('SELECT id FROM academic_years WHERE is_active = 1 ORDER BY id DESC LIMIT 1').get() as { id: number } | undefined)
        || (db.prepare('SELECT id FROM academic_years ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined);

      if (activeYear) {
        db.prepare('UPDATE question_banks SET academic_year_id = ? WHERE academic_year_id IS NULL').run(activeYear.id);
      }

      db.exec(`
        UPDATE question_banks
        SET department_id = (
          SELECT s.department_id
          FROM subjects s
          JOIN departments d ON d.id = s.department_id
          WHERE s.id = question_banks.subject_id
        )
        WHERE department_id IS NULL
          AND EXISTS (
            SELECT 1
            FROM subjects s
            JOIN departments d ON d.id = s.department_id
            WHERE s.id = question_banks.subject_id
          );

        UPDATE question_banks
        SET teacher_id = (
          SELECT s.teacher_id
          FROM subjects s
          JOIN teachers t ON t.id = s.teacher_id
          WHERE s.id = question_banks.subject_id
        )
        WHERE teacher_id IS NULL
          AND EXISTS (
            SELECT 1
            FROM subjects s
            JOIN teachers t ON t.id = s.teacher_id
            WHERE s.id = question_banks.subject_id
          );
      `);

      const banks = db.prepare('SELECT id, compilation_status FROM question_banks').all() as Array<{ id: number; compilation_status: string }>;
      for (const b of banks) {
        const counts = db.prepare(`
          SELECT
            COUNT(*) as total,
            COALESCE(SUM(CASE WHEN question_type = 1 THEN 1 ELSE 0 END), 0) as pg,
            COALESCE(SUM(CASE WHEN question_type = 2 THEN 1 ELSE 0 END), 0) as pgk,
            COALESCE(SUM(CASE WHEN question_type = 3 THEN 1 ELSE 0 END), 0) as matching,
            COALESCE(SUM(CASE WHEN question_type = 4 THEN 1 ELSE 0 END), 0) as short,
            COALESCE(SUM(CASE WHEN question_type = 5 THEN 1 ELSE 0 END), 0) as essay
          FROM questions WHERE question_bank_id = ?
        `).get(b.id) as { total: number; pg: number; pgk: number; matching: number; short: number; essay: number };

        const nextStatus = counts.total > 0 && (!b.compilation_status || b.compilation_status === 'BELUM_MULAI')
          ? 'SEDANG_DIKERJAKAN'
          : (b.compilation_status || 'BELUM_MULAI');

        db.prepare(`
          UPDATE question_banks
          SET total_pg = ?, total_pgk = ?, total_matching = ?, total_short = ?, total_essay = ?, compilation_status = ?
          WHERE id = ?
        `).run(counts.pg, counts.pgk, counts.matching, counts.short, counts.essay, nextStatus, b.id);
      }
    }
  },
  {
    version: 5,
    name: 'phase6_snapshot_and_integrity',
    up: (db: DatabaseSync) => {
      const answerCols = db.prepare("PRAGMA table_info('student_answers')").all() as Array<{ name: string }>;
      const answerColNames = new Set(answerCols.map(c => c.name));
      if (!answerColNames.has('question_snapshot_json')) {
        db.exec('ALTER TABLE student_answers ADD COLUMN question_snapshot_json TEXT;');
      }

      const sessionCols = db.prepare("PRAGMA table_info('exam_sessions')").all() as Array<{ name: string }>;
      const sessionColNames = new Set(sessionCols.map(c => c.name));
      if (!sessionColNames.has('bank_config_snapshot_json')) {
        db.exec('ALTER TABLE exam_sessions ADD COLUMN bank_config_snapshot_json TEXT;');
      }

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_sessions_schedule_status ON exam_sessions(exam_schedule_id, status);
        CREATE INDEX IF NOT EXISTS idx_answers_session_question ON student_answers(exam_session_id, question_id);
      `);
    }
  },
  {
    version: 6,
    name: 'phase7_2_dapodik_foundation',
    up: (db: DatabaseSync) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS dapodik_configs (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          host TEXT NOT NULL DEFAULT '127.0.0.1',
          port INTEGER NOT NULL DEFAULT 5774,
          npsn TEXT,
          semester_code TEXT,
          dapodik_version TEXT,
          app_name TEXT NOT NULL DEFAULT 'TKA_SMK_PRO',
          token_encrypted TEXT,
          token_iv TEXT,
          token_auth_tag TEXT,
          token_last4 TEXT,
          last_test_status TEXT NOT NULL DEFAULT 'UNCONFIGURED',
          last_test_message TEXT,
          last_tested_at DATETIME,
          last_probe_summary_json TEXT,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS dapodik_sync_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          mode TEXT NOT NULL,
          status TEXT NOT NULL,
          total_source INTEGER NOT NULL DEFAULT 0,
          inserted_count INTEGER NOT NULL DEFAULT 0,
          updated_count INTEGER NOT NULL DEFAULT 0,
          skipped_count INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          summary_message TEXT,
          details_json TEXT,
          triggered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          finished_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_dapodik_sync_logs_started ON dapodik_sync_logs(started_at DESC);
        CREATE INDEX IF NOT EXISTS idx_dapodik_sync_logs_mode ON dapodik_sync_logs(mode, status);
      `);
    }
  },
  {
    version: 7,
    name: 'phase7_3_dapodik_identity_and_mapping',
    up: (db: DatabaseSync) => {
      const addColumnIfMissing = (table: string, column: string, definition: string) => {
        const cols = db.prepare(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>;
        const colNames = new Set(cols.map((c) => c.name));
        if (!colNames.has(column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
        }
      };

      // 1. Additive Dapodik external identity & sync tracking columns on existing master tables
      // Zero destructive ALTERs / table rebuilds: preserves all CBT & historical exam FKs intact.
      addColumnIfMissing('school_settings', 'dapodik_school_id', 'TEXT');
      addColumnIfMissing('school_settings', 'dapodik_semester_id', 'TEXT');
      addColumnIfMissing('school_settings', 'dapodik_last_synced_at', 'DATETIME');

      addColumnIfMissing('academic_years', 'dapodik_semester_id', 'TEXT');
      addColumnIfMissing('academic_years', 'dapodik_tahun_ajaran_id', 'TEXT');
      addColumnIfMissing('academic_years', 'dapodik_last_synced_at', 'DATETIME');

      addColumnIfMissing('departments', 'dapodik_jurusan_id', 'TEXT');
      addColumnIfMissing('departments', 'dapodik_sync_status', "TEXT NOT NULL DEFAULT 'LOCAL_ONLY'");
      addColumnIfMissing('departments', 'dapodik_last_synced_at', 'DATETIME');

      addColumnIfMissing('classes', 'dapodik_rombel_id', 'TEXT');
      addColumnIfMissing('classes', 'dapodik_semester_id', 'TEXT');
      addColumnIfMissing('classes', 'dapodik_jenis_rombel', 'TEXT');
      addColumnIfMissing('classes', 'dapodik_sync_status', "TEXT NOT NULL DEFAULT 'LOCAL_ONLY'");
      addColumnIfMissing('classes', 'dapodik_last_synced_at', 'DATETIME');

      addColumnIfMissing('subjects', 'dapodik_subject_id', 'TEXT');
      addColumnIfMissing('subjects', 'dapodik_sync_status', "TEXT NOT NULL DEFAULT 'LOCAL_ONLY'");
      addColumnIfMissing('subjects', 'dapodik_last_synced_at', 'DATETIME');

      addColumnIfMissing('students', 'dapodik_student_id', 'TEXT');
      addColumnIfMissing('students', 'dapodik_rombel_id', 'TEXT');
      addColumnIfMissing('students', 'dapodik_sync_status', "TEXT NOT NULL DEFAULT 'LOCAL_ONLY'");
      addColumnIfMissing('students', 'dapodik_last_synced_at', 'DATETIME');

      addColumnIfMissing('teachers', 'dapodik_ptk_id', 'TEXT');
      addColumnIfMissing('teachers', 'nuptk', 'TEXT');
      addColumnIfMissing('teachers', 'dapodik_sync_status', "TEXT NOT NULL DEFAULT 'LOCAL_ONLY'");
      addColumnIfMissing('teachers', 'dapodik_last_synced_at', 'DATETIME');

      // 2. Partial UNIQUE indexes (NULL-safe for LOCAL_ONLY records) & lookup indexes
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_students_dapodik_student_id
          ON students(dapodik_student_id) WHERE dapodik_student_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_students_dapodik_rombel_id
          ON students(dapodik_rombel_id);

        CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_dapodik_ptk_id
          ON teachers(dapodik_ptk_id) WHERE dapodik_ptk_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_teachers_nuptk
          ON teachers(nuptk) WHERE nuptk IS NOT NULL;

        CREATE UNIQUE INDEX IF NOT EXISTS idx_classes_dapodik_rombel_id
          ON classes(dapodik_rombel_id) WHERE dapodik_rombel_id IS NOT NULL;

        CREATE UNIQUE INDEX IF NOT EXISTS idx_departments_dapodik_jurusan_id
          ON departments(dapodik_jurusan_id) WHERE dapodik_jurusan_id IS NOT NULL;

        CREATE UNIQUE INDEX IF NOT EXISTS idx_academic_years_dapodik_semester_id
          ON academic_years(dapodik_semester_id) WHERE dapodik_semester_id IS NOT NULL;

        -- Non-unique on subjects: 1 Dapodik subject ID can map to multiple TKA subjects per level/department
        CREATE INDEX IF NOT EXISTS idx_subjects_dapodik_subject_id
          ON subjects(dapodik_subject_id);
      `);

      // 3. Dedicated Dapodik Identity Mapping, Relational & Manual-Account Staging Tables
      db.exec(`
        CREATE TABLE IF NOT EXISTS dapodik_entity_mappings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          dapodik_id TEXT NOT NULL,
          dapodik_secondary_key TEXT,
          dapodik_label TEXT,
          local_table TEXT,
          local_id INTEGER,
          match_method TEXT NOT NULL DEFAULT 'UNMATCHED',
          mapping_status TEXT NOT NULL DEFAULT 'PENDING',
          account_provision_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
          metadata_json TEXT,
          last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(entity_type, dapodik_id)
        );

        CREATE INDEX IF NOT EXISTS idx_dapodik_mappings_entity_status
          ON dapodik_entity_mappings(entity_type, mapping_status);
        CREATE INDEX IF NOT EXISTS idx_dapodik_mappings_local_ref
          ON dapodik_entity_mappings(local_table, local_id);

        CREATE TABLE IF NOT EXISTS dapodik_rombel_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dapodik_anggota_rombel_id TEXT,
          dapodik_rombel_id TEXT NOT NULL,
          dapodik_student_id TEXT NOT NULL,
          semester_code TEXT NOT NULL DEFAULT '',
          local_class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
          local_student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
          sync_status TEXT NOT NULL DEFAULT 'SYNCED',
          last_synced_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(dapodik_rombel_id, dapodik_student_id, semester_code)
        );

        CREATE INDEX IF NOT EXISTS idx_dapodik_rombel_members_rombel
          ON dapodik_rombel_members(dapodik_rombel_id, semester_code);
        CREATE INDEX IF NOT EXISTS idx_dapodik_rombel_members_student
          ON dapodik_rombel_members(dapodik_student_id);

        CREATE TABLE IF NOT EXISTS dapodik_pembelajaran (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dapodik_pembelajaran_id TEXT NOT NULL,
          dapodik_rombel_id TEXT NOT NULL,
          dapodik_ptk_id TEXT,
          dapodik_subject_id TEXT NOT NULL,
          subject_name TEXT NOT NULL,
          semester_code TEXT NOT NULL DEFAULT '',
          weekly_hours REAL,
          local_class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
          local_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
          local_subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
          sync_status TEXT NOT NULL DEFAULT 'SYNCED',
          last_synced_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(dapodik_pembelajaran_id, semester_code)
        );

        CREATE INDEX IF NOT EXISTS idx_dapodik_pembelajaran_rombel
          ON dapodik_pembelajaran(dapodik_rombel_id, semester_code);
        CREATE INDEX IF NOT EXISTS idx_dapodik_pembelajaran_ptk
          ON dapodik_pembelajaran(dapodik_ptk_id);
        CREATE INDEX IF NOT EXISTS idx_dapodik_pembelajaran_subject
          ON dapodik_pembelajaran(dapodik_subject_id);

        -- Isolates national/curriculum reference catalog (e.g. 5,544 getMataPelajaran rows) from TKA subjects
        CREATE TABLE IF NOT EXISTS dapodik_subject_references (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dapodik_subject_id TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          kurikulum_id TEXT,
          is_active_in_school INTEGER NOT NULL DEFAULT 0,
          mapped_subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
          last_synced_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_dapodik_subject_refs_active
          ON dapodik_subject_references(is_active_in_school);

        -- Holds synced Dapodik Student / GTK master records awaiting manual Operator account provisioning
        -- Enforces school policy: Dapodik sync NEVER creates rows in users automatically.
        CREATE TABLE IF NOT EXISTS dapodik_pending_master_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL CHECK (entity_type IN ('STUDENT', 'TEACHER')),
          dapodik_id TEXT NOT NULL,
          secondary_identifier TEXT,
          full_name TEXT NOT NULL,
          gender TEXT,
          dapodik_rombel_id TEXT,
          suggested_class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
          suggested_department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'AWAITING_MANUAL_ACCOUNT',
          linked_local_id INTEGER,
          payload_summary_json TEXT,
          last_synced_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(entity_type, dapodik_id)
        );

        CREATE INDEX IF NOT EXISTS idx_dapodik_pending_master_status
          ON dapodik_pending_master_records(entity_type, status);
      `);
    }
  },
  {
    version: 8,
    name: 'phase7_8_full_dapodik_master_and_auto_accounts',
    up: (db: DatabaseSync) => {
      const addColumnIfMissing = (table: string, column: string, definition: string) => {
        const cols = db.prepare(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>;
        const colNames = new Set(cols.map((c) => c.name));
        if (!colNames.has(column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
        }
      };

      // Additive columns only — zero table rebuilds, zero exam data impact
      addColumnIfMissing('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');
      addColumnIfMissing('users', 'account_source', "TEXT NOT NULL DEFAULT 'LOCAL'");
      addColumnIfMissing('users', 'username_edited_manually', 'INTEGER NOT NULL DEFAULT 0');
      addColumnIfMissing('users', 'status_edited_manually', 'INTEGER NOT NULL DEFAULT 0');

      addColumnIfMissing('students', 'dapodik_registrasi_id', 'TEXT');

      addColumnIfMissing('teachers', 'dapodik_ptk_terdaftar_id', 'TEXT');
      addColumnIfMissing('teachers', 'jenis_ptk', 'TEXT');

      addColumnIfMissing('dapodik_pembelajaran', 'dapodik_ptk_terdaftar_id', 'TEXT');

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_users_account_source ON users(account_source);
        CREATE INDEX IF NOT EXISTS idx_students_dapodik_reg_id ON students(dapodik_registrasi_id);
        CREATE INDEX IF NOT EXISTS idx_teachers_dapodik_ptk_terdaftar ON teachers(dapodik_ptk_terdaftar_id);
      `);
    }
  },
  {
    version: 9,
    name: 'phase8_0_customizable_application_name',
    up: (db: DatabaseSync) => {
      const addColumnIfMissing = (table: string, column: string, definition: string) => {
        const cols = db.prepare(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>;
        const colNames = new Set(cols.map((c) => c.name));
        if (!colNames.has(column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
        }
      };

      // Additive columns only — preserves school_name, npsn, address, logo_url, and Dapodik identity
      addColumnIfMissing('school_settings', 'application_name', "TEXT NOT NULL DEFAULT 'TKA SMK PROFESSIONAL'");
      addColumnIfMissing('school_settings', 'application_short_name', "TEXT NOT NULL DEFAULT 'TKA SMK PRO'");

      db.prepare(`
        UPDATE school_settings
        SET application_name = 'TKA SMK PROFESSIONAL'
        WHERE application_name IS NULL OR TRIM(application_name) = ''
      `).run();

      db.prepare(`
        UPDATE school_settings
        SET application_short_name = 'TKA SMK PRO'
        WHERE application_short_name IS NULL OR TRIM(application_short_name) = ''
      `).run();
    }
  },
  {
    version: 10,
    name: 'phase9_menu_reorg_and_exam_ops',
    up: (db: DatabaseSync) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS extracurriculars (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          coach_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
          schedule_info TEXT,
          description TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS student_extracurriculars (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          extracurricular_id INTEGER NOT NULL REFERENCES extracurriculars(id) ON DELETE CASCADE,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          predicate TEXT NOT NULL DEFAULT 'B' CHECK (predicate IN ('A', 'B', 'C', 'D')),
          notes TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(extracurricular_id, student_id, academic_year_id)
        );

        CREATE INDEX IF NOT EXISTS idx_student_extracurriculars_ekskul
          ON student_extracurriculars(extracurricular_id, academic_year_id);
        CREATE INDEX IF NOT EXISTS idx_student_extracurriculars_student
          ON student_extracurriculars(student_id);

        CREATE TABLE IF NOT EXISTS exam_time_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS exam_rooms (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          location TEXT,
          capacity INTEGER NOT NULL DEFAULT 36 CHECK (capacity > 0),
          supervisor_id INTEGER REFERENCES supervisors(id) ON DELETE SET NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS exam_participant_assignments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          exam_room_id INTEGER REFERENCES exam_rooms(id) ON DELETE SET NULL,
          exam_time_session_id INTEGER REFERENCES exam_time_sessions(id) ON DELETE SET NULL,
          participant_number TEXT,
          seat_number INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(student_id, academic_year_id)
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_epa_participant_number_unique
          ON exam_participant_assignments(academic_year_id, participant_number)
          WHERE participant_number IS NOT NULL AND TRIM(participant_number) != '';
        CREATE INDEX IF NOT EXISTS idx_epa_room_session
          ON exam_participant_assignments(exam_room_id, exam_time_session_id, academic_year_id);
        CREATE INDEX IF NOT EXISTS idx_epa_student
          ON exam_participant_assignments(student_id);

        CREATE TABLE IF NOT EXISTS exam_announcements (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          target_role TEXT NOT NULL DEFAULT 'ALL' CHECK (target_role IN ('ALL', 'peserta', 'guru', 'pengawas', 'operator')),
          priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'IMPORTANT', 'URGENT')),
          is_active INTEGER NOT NULL DEFAULT 1,
          published_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          expires_at DATETIME,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_exam_announcements_active
          ON exam_announcements(is_active, target_role, published_at DESC);

        CREATE TABLE IF NOT EXISTS report_card_settings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL UNIQUE REFERENCES academic_years(id) ON DELETE CASCADE,
          report_title TEXT NOT NULL DEFAULT 'Laporan Hasil Belajar (Rapor)',
          curriculum_label TEXT NOT NULL DEFAULT 'Kurikulum Merdeka SMK',
          kkm_default REAL NOT NULL DEFAULT 75,
          weight_daily REAL NOT NULL DEFAULT 40,
          weight_midterm REAL NOT NULL DEFAULT 25,
          weight_final REAL NOT NULL DEFAULT 35,
          grade_a_min REAL NOT NULL DEFAULT 90,
          grade_b_min REAL NOT NULL DEFAULT 80,
          grade_c_min REAL NOT NULL DEFAULT 70,
          show_rank INTEGER NOT NULL DEFAULT 0,
          show_extracurricular INTEGER NOT NULL DEFAULT 1,
          show_attendance INTEGER NOT NULL DEFAULT 1,
          principal_name TEXT,
          principal_nip TEXT,
          city_name TEXT NOT NULL DEFAULT 'Sidoarjo',
          issue_date TEXT,
          notes TEXT,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);
    }
  },
  {
    version: 11,
    name: 'phase9_2_elearning_multilevel_favicon_cloudflare',
    up: (db: DatabaseSync) => {
      const addColumnIfMissing = (table: string, column: string, definition: string) => {
        const cols = db.prepare(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>;
        const colNames = new Set(cols.map((c) => c.name));
        if (!colNames.has(column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
        }
      };

      // 1. Favicon & Multi-Level Education columns on school_settings (100% additive)
      addColumnIfMissing('school_settings', 'favicon_url', "TEXT NOT NULL DEFAULT '/favicon.svg'");
      addColumnIfMissing('school_settings', 'favicon_mime', "TEXT NOT NULL DEFAULT 'image/svg+xml'");
      addColumnIfMissing('school_settings', 'favicon_updated_at', 'DATETIME');
      addColumnIfMissing('school_settings', 'education_level', "TEXT NOT NULL DEFAULT 'SMK'");
      addColumnIfMissing('school_settings', 'institution_type', "TEXT NOT NULL DEFAULT 'Swasta'");
      addColumnIfMissing('school_settings', 'curriculum', "TEXT NOT NULL DEFAULT 'Kurikulum Merdeka'");
      addColumnIfMissing('school_settings', 'custom_levels_json', 'TEXT');

      db.prepare(`
        UPDATE school_settings
        SET favicon_url = '/favicon.svg', favicon_mime = 'image/svg+xml'
        WHERE favicon_url IS NULL OR TRIM(favicon_url) = ''
      `).run();

      db.prepare(`
        UPDATE school_settings
        SET education_level = 'SMK'
        WHERE education_level IS NULL OR TRIM(education_level) = ''
      `).run();

      // 2. E-Learning, Assessment, Report Data & Cloudflare Tunnel tables
      db.exec(`
        -- Single-row E-Learning global configuration enforced by backend
        CREATE TABLE IF NOT EXISTS elearning_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          enabled INTEGER NOT NULL DEFAULT 1,
          module_name TEXT NOT NULL DEFAULT 'E-Learning Sekolah',
          description TEXT DEFAULT 'Portal pembelajaran digital, materi, tugas, kehadiran, dan penilaian terpadu.',
          learning_period TEXT DEFAULT 'Semester Berjalan',
          allow_teacher_schedule_manage INTEGER NOT NULL DEFAULT 1,
          default_allow_late_submission INTEGER NOT NULL DEFAULT 1,
          allowed_file_types TEXT NOT NULL DEFAULT 'pdf,doc,docx,ppt,pptx,xls,xlsx,png,jpg,jpeg,webp,txt,zip',
          max_file_size_mb INTEGER NOT NULL DEFAULT 10 CHECK (max_file_size_mb >= 1 AND max_file_size_mb <= 50),
          default_material_status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (default_material_status IN ('DRAFT', 'PUBLISHED')),
          notifications_enabled INTEGER NOT NULL DEFAULT 1,
          grading_policy_json TEXT DEFAULT '{"defaultMaxScore":100,"showGradesImmediately":true,"allowResubmitDefault":false}',
          material_categories_json TEXT DEFAULT '["Modul Ajar","Ringkasan Materi","LKPD","Video Pembelajaran","Referensi Tambahan"]',
          assignment_types_json TEXT DEFAULT '["Tugas Harian","Tugas Terstruktur","Praktik","Proyek","Portofolio"]',
          teacher_access_enabled INTEGER NOT NULL DEFAULT 1,
          student_access_enabled INTEGER NOT NULL DEFAULT 1,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        INSERT OR IGNORE INTO elearning_settings (id) VALUES (1);

        -- Jadwal Pelajaran (E-Learning Schedule)
        CREATE TABLE IF NOT EXISTS learning_schedules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
          teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
          day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
          start_time TEXT NOT NULL,
          end_time TEXT NOT NULL,
          room_location TEXT,
          notes TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_learning_schedules_lookup
          ON learning_schedules(academic_year_id, class_id, day_of_week, is_active);
        CREATE INDEX IF NOT EXISTS idx_learning_schedules_teacher
          ON learning_schedules(teacher_id, day_of_week);

        -- Materi Pembelajaran
        CREATE TABLE IF NOT EXISTS learning_materials (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
          teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE RESTRICT,
          topic TEXT NOT NULL DEFAULT 'Umum',
          category TEXT NOT NULL DEFAULT 'Modul Ajar',
          title TEXT NOT NULL,
          content_html TEXT,
          video_url TEXT,
          external_url TEXT,
          status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED')),
          publish_at DATETIME,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_learning_materials_class
          ON learning_materials(class_id, subject_id, status);
        CREATE INDEX IF NOT EXISTS idx_learning_materials_teacher
          ON learning_materials(teacher_id, status);

        -- Pelacakan baca/selesai materi oleh siswa
        CREATE TABLE IF NOT EXISTS learning_material_reads (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          material_id INTEGER NOT NULL REFERENCES learning_materials(id) ON DELETE CASCADE,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          is_completed INTEGER NOT NULL DEFAULT 1,
          read_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(material_id, student_id)
        );

        CREATE INDEX IF NOT EXISTS idx_learning_material_reads_student
          ON learning_material_reads(student_id);

        -- Tugas Pembelajaran
        CREATE TABLE IF NOT EXISTS learning_assignments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
          teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE RESTRICT,
          title TEXT NOT NULL,
          description TEXT,
          instructions_html TEXT,
          assignment_type TEXT NOT NULL DEFAULT 'Tugas Harian',
          answer_format TEXT NOT NULL DEFAULT 'MIXED' CHECK (answer_format IN ('TEXT', 'FILE', 'LINK', 'MIXED')),
          start_at DATETIME,
          due_at DATETIME NOT NULL,
          weight REAL NOT NULL DEFAULT 1.0,
          max_score REAL NOT NULL DEFAULT 100,
          allow_resubmit INTEGER NOT NULL DEFAULT 0,
          allow_late INTEGER NOT NULL DEFAULT 1,
          show_grade_to_student INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT', 'PUBLISHED', 'SCHEDULED', 'ARCHIVED')),
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_learning_assignments_class
          ON learning_assignments(class_id, subject_id, status, due_at);
        CREATE INDEX IF NOT EXISTS idx_learning_assignments_teacher
          ON learning_assignments(teacher_id, status);

        -- Pengumpulan Tugas Siswa
        CREATE TABLE IF NOT EXISTS assignment_submissions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          assignment_id INTEGER NOT NULL REFERENCES learning_assignments(id) ON DELETE CASCADE,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          answer_text TEXT,
          submission_url TEXT,
          submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          is_late INTEGER NOT NULL DEFAULT 0,
          attempt_number INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'GRADED', 'REVISION_REQUESTED')),
          score REAL,
          feedback TEXT,
          graded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          graded_at DATETIME,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(assignment_id, student_id)
        );

        CREATE INDEX IF NOT EXISTS idx_assignment_submissions_assignment
          ON assignment_submissions(assignment_id, status);
        CREATE INDEX IF NOT EXISTS idx_assignment_submissions_student
          ON assignment_submissions(student_id);

        -- Lampiran privat E-Learning (disimpan di luar /uploads publik, diunduh via API terotorisasi)
        CREATE TABLE IF NOT EXISTS learning_attachments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          owner_type TEXT NOT NULL CHECK (owner_type IN ('MATERIAL', 'ASSIGNMENT', 'SUBMISSION')),
          owner_id INTEGER NOT NULL,
          original_filename TEXT NOT NULL,
          stored_filename TEXT NOT NULL UNIQUE,
          mime_type TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_learning_attachments_owner
          ON learning_attachments(owner_type, owner_id);

        -- Kehadiran Harian Siswa
        CREATE TABLE IF NOT EXISTS student_attendance (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
          teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          attendance_date TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('HADIR', 'IZIN', 'SAKIT', 'ALPA', 'TERLAMBAT')),
          notes TEXT,
          recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_student_attendance_unique
          ON student_attendance(class_id, student_id, attendance_date, COALESCE(subject_id, 0));
        CREATE INDEX IF NOT EXISTS idx_student_attendance_date
          ON student_attendance(class_id, attendance_date);
        CREATE INDEX IF NOT EXISTS idx_student_attendance_student
          ON student_attendance(student_id, attendance_date);

        -- Catatan Guru untuk Siswa (dengan kontrol privasi ketat INTERNAL vs STUDENT_VISIBLE)
        CREATE TABLE IF NOT EXISTS teacher_notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          subject_id INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
          teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE RESTRICT,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          category TEXT NOT NULL DEFAULT 'PERKEMBANGAN' CHECK (category IN ('PERKEMBANGAN', 'PERILAKU', 'AKADEMIK', 'TINDAK_LANJUT')),
          title TEXT NOT NULL,
          content TEXT NOT NULL,
          visibility TEXT NOT NULL DEFAULT 'INTERNAL' CHECK (visibility IN ('INTERNAL', 'STUDENT_VISIBLE')),
          note_date TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_teacher_notes_student
          ON teacher_notes(student_id, visibility, note_date DESC);
        CREATE INDEX IF NOT EXISTS idx_teacher_notes_teacher
          ON teacher_notes(teacher_id, class_id, note_date DESC);

        -- Kebijakan KKM/KKTP & Bobot Penilaian (per sekolah atau per mapel)
        CREATE TABLE IF NOT EXISTS assessment_policies (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          subject_id INTEGER REFERENCES subjects(id) ON DELETE CASCADE,
          grading_term TEXT NOT NULL DEFAULT 'KKM' CHECK (grading_term IN ('KKM', 'KKTP')),
          kkm REAL NOT NULL DEFAULT 75,
          min_score REAL NOT NULL DEFAULT 0,
          weight_tugas REAL NOT NULL DEFAULT 25,
          weight_harian REAL NOT NULL DEFAULT 25,
          weight_ujian REAL NOT NULL DEFAULT 35,
          weight_praktik REAL NOT NULL DEFAULT 10,
          weight_proyek REAL NOT NULL DEFAULT 5,
          custom_components_json TEXT DEFAULT '[]',
          empty_score_policy TEXT NOT NULL DEFAULT 'IGNORE' CHECK (empty_score_policy IN ('IGNORE', 'ZERO')),
          rounding_mode TEXT NOT NULL DEFAULT 'ROUND' CHECK (rounding_mode IN ('ROUND', 'FLOOR', 'CEIL')),
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_assessment_policies_unique
          ON assessment_policies(academic_year_id, semester, COALESCE(subject_id, 0));

        -- Indikator Nilai / Capaian Kompetensi
        CREATE TABLE IF NOT EXISTS assessment_indicators (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE CASCADE,
          subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
          level TEXT NOT NULL,
          class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
          code TEXT NOT NULL,
          title TEXT NOT NULL,
          competency_desc TEXT,
          min_score REAL NOT NULL DEFAULT 0,
          max_score REAL NOT NULL DEFAULT 100,
          predicate TEXT NOT NULL DEFAULT 'B',
          achievement_desc TEXT NOT NULL,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_assessment_indicators_lookup
          ON assessment_indicators(subject_id, level, academic_year_id);

        -- Entri Nilai (Nilai Harian, Tugas, Praktik, Proyek, Impor CBT, Impor Excel)
        CREATE TABLE IF NOT EXISTS grade_entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
          teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          component_type TEXT NOT NULL CHECK (component_type IN ('HARIAN', 'TUGAS', 'UJIAN_CBT', 'PRAKTIK', 'PROYEK', 'CUSTOM')),
          title TEXT NOT NULL,
          score REAL NOT NULL CHECK (score >= 0 AND score <= 100),
          notes TEXT,
          source_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (source_type IN ('MANUAL', 'ASSIGNMENT', 'CBT_IMPORT', 'EXCEL_IMPORT')),
          source_ref_id INTEGER,
          is_released INTEGER NOT NULL DEFAULT 1,
          is_finalized INTEGER NOT NULL DEFAULT 0,
          finalized_at DATETIME,
          finalized_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_grade_entries_class_subject
          ON grade_entries(academic_year_id, semester, class_id, subject_id, component_type);
        CREATE INDEX IF NOT EXISTS idx_grade_entries_student
          ON grade_entries(student_id, academic_year_id, semester, is_released);

        -- Riwayat Perubahan Nilai (Audit Trail Penilaian)
        CREATE TABLE IF NOT EXISTS grade_entry_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          grade_entry_id INTEGER NOT NULL REFERENCES grade_entries(id) ON DELETE CASCADE,
          old_score REAL,
          new_score REAL NOT NULL,
          old_notes TEXT,
          new_notes TEXT,
          reason TEXT,
          changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          changed_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_grade_entry_history_entry
          ON grade_entry_history(grade_entry_id, changed_at DESC);

        -- Log Integrasi Impor Nilai CBT -> Modul Penilaian (mencegah duplikasi impor)
        CREATE TABLE IF NOT EXISTS cbt_grade_imports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          exam_schedule_id INTEGER NOT NULL REFERENCES exam_schedules(id) ON DELETE CASCADE,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
          component_type TEXT NOT NULL DEFAULT 'UJIAN_CBT',
          imported_count INTEGER NOT NULL DEFAULT 0,
          imported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          imported_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(exam_schedule_id, class_id, component_type)
        );

        -- Data Rapor per Siswa per Semester
        CREATE TABLE IF NOT EXISTS report_card_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
          semester TEXT NOT NULL DEFAULT 'Ganjil' CHECK (semester IN ('Ganjil', 'Genap')),
          class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
          student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
          homeroom_teacher_name TEXT,
          homeroom_notes TEXT,
          attendance_summary_json TEXT,
          status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'FINALIZED')),
          published_to_student INTEGER NOT NULL DEFAULT 0,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(academic_year_id, semester, student_id)
        );

        CREATE INDEX IF NOT EXISTS idx_report_card_records_class
          ON report_card_records(academic_year_id, semester, class_id);

        -- Konfigurasi Alamat Akses Cloudflare Tunnel (tanpa secret/token tunnel di frontend)
        CREATE TABLE IF NOT EXISTS cloudflare_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          public_url TEXT,
          status TEXT NOT NULL DEFAULT 'UNCONFIGURED' CHECK (status IN ('UNCONFIGURED', 'SAVED', 'REACHABLE', 'UNREACHABLE')),
          last_checked_at DATETIME,
          last_check_reachable INTEGER,
          last_check_http_status INTEGER,
          last_check_message TEXT,
          notes TEXT,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        INSERT OR IGNORE INTO cloudflare_settings (id) VALUES (1);
      `);
    }
  },
  {
    version: 12,
    name: 'phase9_3_cbt_rayzen_themes_promo_identity',
    up: (db: DatabaseSync) => {
      const addColumnIfMissing = (table: string, column: string, definition: string) => {
        const cols = db.prepare(`PRAGMA table_info('${table}')`).all() as Array<{ name: string }>;
        const colNames = new Set(cols.map((c) => c.name));
        if (!colNames.has(column)) {
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
        }
      };

      // 1. Per-user theme preference (isolated per account: light | dim | dark)
      addColumnIfMissing('users', 'theme_preference', "TEXT NOT NULL DEFAULT 'light'");

      // 2. Rebrand legacy default application_name ONLY if school hasn't customized it
      //    NEVER touches school_name, npsn, address, logo_url, or Dapodik identity!
      db.prepare(`
        UPDATE school_settings
        SET application_name = 'CBT RAYZEN',
            application_short_name = 'CBT RAYZEN'
        WHERE id = 1
          AND UPPER(TRIM(COALESCE(application_name, ''))) IN ('', 'TKA SMK PROFESSIONAL', 'CBT TKA SMK PROFESSIONAL')
      `).run();

      // 3. Admin-only Promotional Popup Configuration & Per-Admin Impression Cooldown Tracking
      db.exec(`
        CREATE TABLE IF NOT EXISTS admin_promotion_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          enabled INTEGER NOT NULL DEFAULT 1,
          title TEXT NOT NULL DEFAULT 'Informasi Resmi CBT RAYZEN — ZENPRO for Education',
          message TEXT NOT NULL DEFAULT 'Terima kasih telah menggunakan CBT RAYZEN v1.0.0 dari ZENPRO for Education (Created by Maher Zen). Anda dapat mengelola informasi dukungan sukarela, lisensi pendidikan, dan pengumuman resmi khusus Administrator melalui panel pengaturan ini. Pesan ini hanya tampil khusus untuk Administrator maksimal 1 kali setiap 60 menit dan tidak pernah muncul pada akun Guru maupun Siswa.',
          image_url TEXT,
          link_url TEXT,
          link_label TEXT,
          start_at DATETIME,
          end_at DATETIME,
          cooldown_minutes INTEGER NOT NULL DEFAULT 60 CHECK (cooldown_minutes >= 60),
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        INSERT OR IGNORE INTO admin_promotion_settings (id) VALUES (1);

        CREATE TABLE IF NOT EXISTS admin_promotion_impressions (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          last_shown_at DATETIME NOT NULL,
          last_dismissed_at DATETIME,
          dismiss_count INTEGER NOT NULL DEFAULT 0,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- 4. Official ZENPRO Contact & Voluntary Donation Configuration (strictly empty placeholders by default)
        CREATE TABLE IF NOT EXISTS zenpro_contact_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          website_url TEXT,
          official_email TEXT,
          official_whatsapp TEXT,
          donation_enabled INTEGER NOT NULL DEFAULT 0,
          donation_headline TEXT NOT NULL DEFAULT 'Dukungan Sukarela Pengembangan CBT RAYZEN',
          donation_description TEXT NOT NULL DEFAULT 'Donasi bersifat sukarela untuk mendukung pemeliharaan dan pengembangan fitur CBT RAYZEN oleh ZENPRO for Education. Penggunaan aplikasi untuk sekolah/pendidikan tetap berjalan tanpa kewajiban donasi sesuai ZENPRO Education License.',
          donation_qris_url TEXT,
          donation_bank_name TEXT,
          donation_account_number TEXT,
          donation_account_holder TEXT,
          updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        INSERT OR IGNORE INTO zenpro_contact_settings (id) VALUES (1);
      `);
    }
  },
  {
    version: 13,
    name: 'phase9_4_zenpro_whatsapp_default_seed',
    up: (db: DatabaseSync) => {
      // Additive & idempotent seed of official ZENPRO WhatsApp number (0895327630045).
      // Only populates when official_whatsapp is still empty AND has never been explicitly edited by an Admin (updated_by IS NULL).
      db.exec(`
        INSERT OR IGNORE INTO zenpro_contact_settings (id, official_whatsapp)
        VALUES (1, '0895327630045');
      `);

      db.prepare(`
        UPDATE zenpro_contact_settings
        SET official_whatsapp = '0895327630045'
        WHERE id = 1
          AND (official_whatsapp IS NULL OR TRIM(official_whatsapp) = '')
          AND updated_by IS NULL
      `).run();
    }
  }
];

export function runMigrations(db: DatabaseSync = getDatabase()): void {
  // Ensure migration table exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM migrations ORDER BY version ASC').all() as { version: number }[];
  const appliedVersions = new Set(appliedRows.map(r => r.version));

  for (const migration of migrations) {
    if (!appliedVersions.has(migration.version)) {
      console.log(`[Migration] Applying v${migration.version}: ${migration.name}`);
      // Run inside a safe transaction
      db.exec('BEGIN TRANSACTION;');
      try {
        migration.up(db);
        const stmt = db.prepare('INSERT INTO migrations (version, name) VALUES (?, ?)');
        stmt.run(migration.version, migration.name);
        db.exec('COMMIT;');
        console.log(`[Migration] v${migration.version} applied successfully.`);
      } catch (err) {
        db.exec('ROLLBACK;');
        console.error(`[Migration] Failed to apply v${migration.version}:`, err);
        throw err;
      }
    }
  }
}

export function getExpectedLatestMigrationVersion(): number {
  return migrations.reduce((max, m) => (m.version > max ? m.version : max), 0);
}
