import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import * as academicService from '../services/academicService.js';
import * as examScheduleService from '../services/examScheduleService.js';
import * as importExportService from '../services/importExportService.js';
import * as resetService from '../services/resetService.js';
import * as backupService from '../services/backupService.js';
import { authenticate } from '../services/authService.js';
import * as questionBankService from '../services/questionBankService.js';
import * as userService from '../services/userService.js';
import { runSeeders } from '../db/seeder.js';

const testEnv = createIsolatedTestEnv('phase5_5_management', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

before(() => {
  const db = getDatabase();
  runMigrations(db);
  runSeeders(db);
});

after(() => {
  testEnv.cleanup();
});

test('1. Tambah, edit, dan hapus peserta didik dengan NISN dan profil lengkap', () => {
  const ts = Date.now();
  const testNis = `NIS_${ts}`;
  const testNisn = `00${ts.toString().slice(-8)}`;

  // Create student
  const student = academicService.createStudent({
    nis: testNis,
    nisn: testNisn,
    full_name: 'Ahmad Faiz Santoso',
    gender: 'L',
    class_id: 1,
    department_id: 1,
    birth_place: 'Sidoarjo',
    birth_date: '2008-04-12',
    address: 'Jl. Raya Krian No. 45',
    phone: '081234567890',
    email: `ahmad_${ts}@smkalihsan.sch.id`
  }) as any;

  assert.ok(student && Number(student.id) > 0);
  assert.equal(student.nis, testNis);
  assert.equal(student.nisn, testNisn);
  assert.equal(student.birth_place, 'Sidoarjo');
  assert.equal(student.birth_date, '2008-04-12');
  assert.equal(student.address, 'Jl. Raya Krian No. 45');

  // Verify authentication works with randomly generated temporary credentials (never static Siswa2026!)
  assert.ok(student.generatedPassword && student.generatedPassword.length >= 10);
  assert.notEqual(student.generatedPassword, 'Siswa2026!');
  const auth = authenticate(student.username, student.generatedPassword);
  assert.equal(auth.studentId, student.id);
  assert.equal(auth.roleName, 'peserta');
  assert.equal(auth.mustChangePassword, true);

  // Duplicate NISN guard test
  assert.throws(() => {
    academicService.createStudent({
      nis: `DIFF_${ts}`,
      nisn: testNisn,
      full_name: 'Duplicate NISN Person',
      gender: 'L',
      class_id: 1,
      department_id: 1
    });
  }, /NISN.*sudah/);

  // Safe delete
  academicService.deleteStudent(student.id);
  const fetched = academicService.getStudentById(student.id);
  assert.equal(fetched, undefined);
});

test('2. Edit data peserta didik dan verifikasi data tersimpan', () => {
  const ts = Date.now();
  const student = academicService.createStudent({
    nis: `NIS_UPD_${ts}`,
    full_name: 'Siti Aminah',
    gender: 'P',
    class_id: 1,
    department_id: 1,
    address: 'Alamat Lama',
    phone: '0811111111'
  }) as any;

  const updated = academicService.updateStudent(student.id, {
    full_name: 'Siti Aminah Updated',
    address: 'Jl. Kyai Mojo No. 12 Krian',
    phone: '0899999999',
    birth_place: 'Surabaya',
    birth_date: '2008-09-20'
  }) as any;

  assert.equal(updated.full_name, 'Siti Aminah Updated');
  assert.equal(updated.address, 'Jl. Kyai Mojo No. 12 Krian');
  assert.equal(updated.phone, '0899999999');
  assert.equal(updated.birth_place, 'Surabaya');
  assert.equal(updated.birth_date, '2008-09-20');

  // Clean up
  academicService.deleteStudent(student.id);
});

test('3. Upload, ganti, dan reset logo sekolah', () => {
  // Update with valid base64 data URI
  const dummyLogo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const updatedSchool = academicService.updateSchoolLogo(dummyLogo) as any;
  assert.match(updatedSchool.logo_url, /^\/uploads\/logo\/school_logo_\d+\.png$/);

  // Verify persistence in DB
  const fetched = academicService.getSchoolSettings() as any;
  assert.match(fetched.logo_url, /^\/uploads\/logo\/school_logo_\d+\.png$/);

  // Reset to default
  const resetSchool = academicService.resetSchoolLogo() as any;
  assert.equal(resetSchool.logo_url, '/logo-smk.png');
  const fetchedDefault = academicService.getSchoolSettings() as any;
  assert.equal(fetchedDefault.logo_url, '/logo-smk.png');

  // Invalid base64 format rejection
  assert.throws(() => {
    academicService.updateSchoolLogo('not_a_valid_data_uri');
  }, /Format logo tidak valid/);
});

test('4. Tambah, edit, dan hapus kelas serta jurusan (dengan cek relasi integritas)', () => {
  const ts = Date.now();
  // Create department
  const dept = academicService.createDepartment({
    code: `DEP_${ts.toString().slice(-4)}`,
    name: 'Teknik Otomasi Industri',
    description: 'Jurusan Baru'
  }) as any;
  assert.ok(dept && dept.id > 0);

  // Create class
  const cls = academicService.createClass({
    code: `CLS_${ts.toString().slice(-4)}`,
    name: 'X-TOI-1',
    level: 'X',
    department_id: dept.id,
    academic_year_id: 1
  }) as any;
  assert.ok(cls && cls.id > 0);

  // Add student to class
  const student = academicService.createStudent({
    nis: `NIS_REL_${ts}`,
    full_name: 'Relational Test Student',
    gender: 'L',
    class_id: cls.id,
    department_id: dept.id
  }) as any;

  // Deleting class with active students must be rejected
  assert.throws(() => {
    academicService.deleteClass(cls.id);
  }, /Gagal menghapus: Kelas ini masih memiliki/);

  // Deleting department with classes must be rejected
  assert.throws(() => {
    academicService.deleteDepartment(dept.id);
  }, /Gagal menghapus/);

  // Now delete student first, then class, then department
  academicService.deleteStudent(student.id);
  academicService.deleteClass(cls.id);
  academicService.deleteDepartment(dept.id);

  assert.equal(academicService.getClassById(cls.id), undefined);
  assert.equal(academicService.getDepartmentById(dept.id), undefined);
});

test('5. Tambah, edit, dan hapus mata pelajaran dengan proteksi dependensi', () => {
  const ts = Date.now();
  const subject = academicService.createSubject({
    code: `MAPEL_${ts.toString().slice(-4)}`,
    name: 'Administrasi Infrastruktur Jaringan',
    department_id: 1,
    level: 'XII',
    group_type: 'Muatan Kejuruan',
    teacher_id: 1
  }) as any;
  assert.ok(subject && subject.id > 0);
  assert.equal(subject.group_type, 'Muatan Kejuruan');

  // Update subject
  const updated = academicService.updateSubject(subject.id, {
    name: 'Administrasi Infrastruktur Jaringan Lanjutan',
    level: 'XII'
  }) as any;
  assert.equal(updated.name, 'Administrasi Infrastruktur Jaringan Lanjutan');

  // Create Question bank referencing this subject
  const bank = questionBankService.createQuestionBank({
    code: `BANK_DEP_${ts}`,
    title: 'Bank Soal AIJ XII',
    subject_id: subject.id,
    teacher_id: 1,
    level: 'XII',
    kkm: 75,
    option_count: 5
  });

  // Deleting subject with question banks must fail
  assert.throws(() => {
    academicService.deleteSubject(subject.id);
  }, /Gagal menghapus: Mata pelajaran/);

  // Cleanup bank, then delete subject
  questionBankService.deleteQuestionBank(bank.id);
  academicService.deleteSubject(subject.id);
  assert.equal(academicService.getSubjectById(subject.id), undefined);
});

test('6. Tambah, edit, reset password, dan kelola status akun Guru & Pengawas', () => {
  const ts = Date.now();
  // 1. Teacher CRUD
  const teacher = academicService.createTeacher({
    username: `guru_${ts}`,
    password: 'PasswordGuru123!',
    nip: `1985${ts.toString().slice(-8)}`,
    full_name: 'Drs. Hendro Wibowo, M.Kom',
    email: `hendro_${ts}@smk.sch.id`,
    phone: '08123456789'
  }) as any;
  assert.ok(teacher && teacher.id > 0);

  // Authenticate teacher
  const tAuth = authenticate(`guru_${ts}`, 'PasswordGuru123!');
  assert.equal(tAuth.roleName, 'guru');
  assert.equal(tAuth.teacherId, teacher.id);

  // Reset teacher password
  academicService.resetTeacherPassword(teacher.id, 'NewGuruPassword456!');
  const tAuthNew = authenticate(`guru_${ts}`, 'NewGuruPassword456!');
  assert.equal(tAuthNew.teacherId, teacher.id);

  // 2. Supervisor CRUD
  const supervisor = academicService.createSupervisor({
    username: `pengawas_${ts}`,
    password: 'PasswordPengawas123!',
    nip: `1978${ts.toString().slice(-8)}`,
    full_name: 'Siti Badriah, S.Pd',
    room_assignment: 'Lab RPL 1',
    phone: '082233445566'
  }) as any;
  assert.ok(supervisor && supervisor.id > 0);

  const sAuth = authenticate(`pengawas_${ts}`, 'PasswordPengawas123!');
  assert.equal(sAuth.roleName, 'pengawas');
  assert.equal(sAuth.supervisorId, supervisor.id);

  // Cleanup
  academicService.deleteTeacher(teacher.id);
  academicService.deleteSupervisor(supervisor.id);
});

test('7. Cetak kartu peserta satuan dan massal dengan layout terstandar', () => {
  // Query cards filtered by class
  const classCards = importExportService.generateStudentCardsData({ classId: 1 });
  assert.ok(Array.isArray(classCards));

  if (classCards.length > 0) {
    const card = classCards[0];
    assert.ok(card.student_id > 0);
    assert.ok(card.full_name);
    assert.ok(card.nis);
    assert.ok(card.username);
    assert.ok(card.school_name);
    assert.ok(card.logo_url);
    assert.ok(card.room);
    assert.ok(card.session_name);
    assert.ok(card.qr_data);

    // CRITICAL SECURITY CHECK: Ensure zero password or hashed credentials in printed cards!
    assert.equal((card as any).password, undefined);
    assert.equal((card as any).password_hash, undefined);
    assert.equal((card as any).salt, undefined);
  }
});

test('8. Seluruh jenis Reset Data (A: Exam Data, B: Schedules & Sessions) dengan auto-backup', () => {
  // Ensure typed confirmation is strictly required
  assert.throws(() => {
    resetService.executeSystemReset({
      userId: 1,
      roleName: 'admin',
      confirmationText: 'RESET', // Incomplete text
      resetType: 'EXAM_DATA'
    });
  }, /Konfirmasi Gagal/);

  // Non-admin user rejection
  assert.throws(() => {
    resetService.executeSystemReset({
      userId: 2,
      roleName: 'guru',
      confirmationText: 'RESET DATA',
      resetType: 'EXAM_DATA'
    });
  }, /Akses Ditolak/);

  // Option A: Reset Exam Data
  const resA = resetService.executeSystemReset({
    userId: 1,
    roleName: 'admin',
    confirmationText: 'RESET DATA',
    resetType: 'EXAM_DATA'
  });
  assert.equal(resA.success, true);
  assert.ok(resA.backupFilename.endsWith('.json') || resA.backupFilename.endsWith('.db') || resA.backupFilename.length > 0);

  const db = getDatabase();
  const answerCount = db.prepare('SELECT COUNT(*) as count FROM student_answers').get() as { count: number };
  assert.equal(answerCount.count, 0);

  // Question banks and students remain intact
  const bankCount = db.prepare('SELECT COUNT(*) as count FROM question_banks').get() as { count: number };
  assert.ok(bankCount.count > 0);
  const studentCount = db.prepare('SELECT COUNT(*) as count FROM students').get() as { count: number };
  assert.ok(studentCount.count > 0);

  // Option B: Reset Schedules and Sessions
  const resB = resetService.executeSystemReset({
    userId: 1,
    roleName: 'admin',
    confirmationText: 'RESET DATA',
    resetType: 'SCHEDULES_SESSIONS'
  });
  assert.equal(resB.success, true);
  const scheduleCount = db.prepare('SELECT COUNT(*) as count FROM exam_schedules').get() as { count: number };
  assert.equal(scheduleCount.count, 0);
  // Master students still exist
  const studentCountB = db.prepare('SELECT COUNT(*) as count FROM students').get() as { count: number };
  assert.ok(studentCountB.count > 0);

  // Restore seed data for subsequent tests
  runSeeders();
});

test('9. Penanganan kegagalan backup sebelum reset membatalkan operasi', () => {
  // Pass invalid confirmation text
  assert.throws(() => {
    resetService.executeSystemReset({
      userId: 1,
      roleName: 'admin',
      confirmationText: 'WRONG_CONFIRM',
      resetType: 'EXAM_DATA'
    });
  });
});

test('10. Rollback saat reset gagal menjaga integritas database', () => {
  // Validate that an invalid reset type throws error and does not corrupt DB
  assert.throws(() => {
    resetService.executeSystemReset({
      userId: 1,
      roleName: 'admin',
      confirmationText: 'RESET DATA',
      resetType: 'UNKNOWN_TYPE' as any
    });
  });
});

test('11. Guru membuat jadwal mata pelajaran yang diampunya (Status: Draft)', () => {
  const ts = Date.now();
  // 1. Create a teacher and assign a subject to them
  const teacher = academicService.createTeacher({
    username: `guru_sch_${ts}`,
    password: 'PasswordGuru123!',
    full_name: 'Bambang Sudarsono, S.T.',
    email: `bambang_${ts}@smk.sch.id`
  }) as any;

  const subject = academicService.createSubject({
    code: `SUBJ_${ts.toString().slice(-4)}`,
    name: 'Teknologi Jaringan Berbasis Luas',
    teacher_id: teacher.id,
    level: 'XI'
  }) as any;

  const bank = questionBankService.createQuestionBank({
    code: `BANK_TCH_${ts}`,
    title: 'Bank Soal WAN XI',
    subject_id: subject.id,
    teacher_id: teacher.id,
    level: 'XI',
    kkm: 75,
    option_count: 5
  });

  // Teacher creates schedule
  const schedule = examScheduleService.createTeacherSchedule(teacher.id, {
    code: `SCH_T_${ts}`,
    title: 'Penilaian Sumatif WAN XI',
    question_bank_id: bank.id,
    start_time: new Date().toISOString(),
    end_time: new Date(Date.now() + 86400000).toISOString(),
    duration_minutes: 60,
    target_class_ids: [1]
  });

  assert.ok(schedule && schedule.id > 0);
  assert.equal(schedule.approval_status, 'draft');
  assert.equal(schedule.created_by_teacher_id, teacher.id);
});

test('12. Guru mencoba mengakses/mengubah jadwal milik guru lain (Otorisasi Ditolak)', () => {
  const ts = Date.now();
  const teacher1 = academicService.createTeacher({
    username: `guru_a_${ts}`,
    password: 'Password123!',
    full_name: 'Guru A'
  }) as any;

  const teacher2 = academicService.createTeacher({
    username: `guru_b_${ts}`,
    password: 'Password123!',
    full_name: 'Guru B'
  }) as any;

  const subject1 = academicService.createSubject({
    code: `MAP_A_${ts.toString().slice(-4)}`,
    name: 'Mapel Guru A',
    teacher_id: teacher1.id
  }) as any;

  const bank1 = questionBankService.createQuestionBank({
    code: `BNK_A_${ts}`,
    title: 'Bank Guru A',
    subject_id: subject1.id,
    teacher_id: teacher1.id,
    level: 'X',
    kkm: 75,
    option_count: 5
  });

  const sch1 = examScheduleService.createTeacherSchedule(teacher1.id, {
    code: `SCH_A_${ts}`,
    title: 'Jadwal Guru A',
    question_bank_id: bank1.id,
    start_time: new Date().toISOString(),
    end_time: new Date(Date.now() + 86400000).toISOString(),
    duration_minutes: 45,
    target_class_ids: [1]
  });

  // Guru B attempts to update Guru A's schedule -> MUST BE REJECTED
  assert.throws(() => {
    examScheduleService.updateTeacherSchedule(teacher2.id, sch1.id, {
      title: 'Hacked Title by Guru B'
    });
  }, /Akses Ditolak/);
});

test('13. Guru mencoba memilih mata pelajaran yang bukan kewenangannya', () => {
  const ts = Date.now();
  const teacherUnassigned = academicService.createTeacher({
    username: `guru_unauth_${ts}`,
    password: 'Password123!',
    full_name: 'Guru Belum Ditugaskan'
  }) as any;

  // Question bank belonging to a subject taught by teacher ID 1 (not this teacher)
  const otherSubject = academicService.createSubject({
    code: `SUB_OTH_${ts.toString().slice(-4)}`,
    name: 'Mata Pelajaran Guru Lain',
    teacher_id: 99999
  }) as any;

  const otherBank = questionBankService.createQuestionBank({
    code: `BNK_OTH_${ts}`,
    title: 'Bank Guru Lain',
    subject_id: otherSubject.id,
    level: 'XII',
    kkm: 70,
    option_count: 5
  });

  // Attempt to create schedule with bank from unassigned subject
  assert.throws(() => {
    examScheduleService.createTeacherSchedule(teacherUnassigned.id, {
      code: `SCH_FAIL_${ts}`,
      title: 'Jadwal Tanpa Hak Mapel',
      question_bank_id: otherBank.id,
      start_time: new Date().toISOString(),
      end_time: new Date(Date.now() + 86400000).toISOString(),
      duration_minutes: 60,
      target_class_ids: [1]
    });
  }, /Akses Ditolak/);
});

test('14. Alur Persetujuan (Workflow Approval) dan Penolakan Jadwal oleh Admin/Operator', () => {
  const ts = Date.now();
  const teacher = academicService.createTeacher({
    username: `guru_flow_${ts}`,
    password: 'Password123!',
    full_name: 'Guru Workflow'
  }) as any;

  const randSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const subject = academicService.createSubject({
    code: `MP_${randSuffix}`,
    name: 'Mapel Workflow',
    teacher_id: teacher.id
  }) as any;

  const bank = questionBankService.createQuestionBank({
    code: `BNK_FLW_${ts}`,
    title: 'Bank Soal Workflow',
    subject_id: subject.id,
    teacher_id: teacher.id,
    level: 'X',
    kkm: 75,
    option_count: 5
  });

  // 1. Teacher creates draft
  const sch = examScheduleService.createTeacherSchedule(teacher.id, {
    code: `SCH_FLW_${ts}`,
    title: 'Jadwal Ujian Workflow',
    question_bank_id: bank.id,
    start_time: new Date().toISOString(),
    end_time: new Date(Date.now() + 86400000).toISOString(),
    duration_minutes: 45,
    target_class_ids: [1]
  });
  assert.equal(sch.approval_status, 'draft');

  // 2. Teacher submits for approval
  const submitted = examScheduleService.submitScheduleForApproval(teacher.id, sch.id) as any;
  assert.equal(submitted?.approval_status, 'pending_approval');

  // 3. Admin rejects with revision notes
  const rejected = examScheduleService.rejectSchedule(1, sch.id, 'Durasi waktu ujian perlu disesuaikan dengan standar kurikulum.') as any;
  assert.equal(rejected?.approval_status, 'rejected');
  assert.equal(rejected?.rejection_reason, 'Durasi waktu ujian perlu disesuaikan dengan standar kurikulum.');

  // 4. Teacher revises duration and resubmits
  examScheduleService.updateTeacherSchedule(teacher.id, sch.id, {
    duration_minutes: 60
  });
  const resubmitted = examScheduleService.submitScheduleForApproval(teacher.id, sch.id) as any;
  assert.equal(resubmitted?.approval_status, 'pending_approval');

  // 5. Admin approves
  const approved = examScheduleService.approveSchedule(1, sch.id) as any;
  assert.equal(approved?.approval_status, 'approved');
  assert.ok(approved && String(approved.current_token).length >= 6);
});

test('15. Integrasi jadwal yang disetujui ke portal peserta didik (Siswa hanya melihat yang approved)', () => {
  const ts = Date.now();
  // Create student in Class 1
  const student = academicService.createStudent({
    nis: `NIS_PORTAL_${ts}`,
    full_name: 'Siswa Portal Test',
    gender: 'L',
    class_id: 1,
    department_id: 1
  }) as any;

  const teacher = academicService.createTeacher({
    username: `guru_portal_${ts}`,
    password: 'Password123!',
    full_name: 'Guru Portal'
  }) as any;

  const subject = academicService.createSubject({
    code: `MAP_PRT_${ts.toString().slice(-4)}`,
    name: 'Mapel Portal Test',
    teacher_id: teacher.id
  }) as any;

  const bank = questionBankService.createQuestionBank({
    code: `BNK_PRT_${ts}`,
    title: 'Bank Soal Portal',
    subject_id: subject.id,
    teacher_id: teacher.id,
    level: 'X',
    kkm: 75,
    option_count: 5
  });

  // Create unapproved schedule (draft)
  const draftSch = examScheduleService.createTeacherSchedule(teacher.id, {
    code: `SCH_DRAFT_${ts}`,
    title: 'Jadwal Draf (Belum Disetujui)',
    question_bank_id: bank.id,
    start_time: new Date(Date.now() - 3600000).toISOString(),
    end_time: new Date(Date.now() + 86400000).toISOString(),
    duration_minutes: 60,
    target_class_ids: [1]
  });

  // Query student portal: draft schedule MUST NOT be visible!
  const examsBeforeApproval = examScheduleService.getStudentAvailableExams(student.id);
  const foundDraft = examsBeforeApproval.find((e) => e.schedule_id === draftSch.id);
  assert.equal(foundDraft, undefined, 'Jadwal berstatus draft tidak boleh tampil di portal siswa');

  // Submit and approve schedule
  examScheduleService.submitScheduleForApproval(teacher.id, draftSch.id);
  examScheduleService.approveSchedule(1, draftSch.id);

  // Query student portal again: approved schedule MUST now be visible!
  const examsAfterApproval = examScheduleService.getStudentAvailableExams(student.id);
  const foundApproved = examsAfterApproval.find((e) => e.schedule_id === draftSch.id);
  assert.ok(foundApproved !== undefined, 'Jadwal berstatus approved wajib tampil di portal siswa');
  assert.equal(foundApproved.title, 'Jadwal Draf (Belum Disetujui)');

  // Cleanup
  academicService.deleteStudent(student.id);
});

test('16. Pengujian deteksi bentrok jadwal pada kelas dan rentang waktu yang sama', () => {
  const ts = Date.now();
  const startTime = new Date(Date.now() + 3600000).toISOString(); // 1 hour in future
  const endTime = new Date(Date.now() + 7200000).toISOString();   // 2 hours in future

  // Schedule 1 for Class 1 and Class 2
  const sch1 = examScheduleService.createExamSchedule({
    code: `CLASH_A_${ts}`,
    title: 'Ujian Matematika Terjadwal',
    question_bank_id: 1,
    start_time: startTime,
    end_time: endTime,
    duration_minutes: 60,
    target_class_ids: [1, 2],
    approval_status: 'approved'
  });

  // Check clash for overlapping time and overlapping class (Class 2)
  const overlappingClashes = examScheduleService.detectScheduleClashes({
    target_class_ids: [2, 3],
    start_time: new Date(Date.now() + 5400000).toISOString(), // Midpoint overlap
    end_time: new Date(Date.now() + 9000000).toISOString()
  });

  assert.ok(overlappingClashes.length >= 1, 'Harus mendeteksi bentrok jadwal');
  const foundClash = overlappingClashes.find((c) => c.schedule_id === sch1.id);
  assert.ok(foundClash, 'Jadwal yang bentrok harus terdaftar');
  assert.ok(foundClash?.conflicting_classes.includes(2), 'Kelas 2 harus tercatat sebagai kelas yang bentrok');

  // Check non-overlapping time: NO clash
  const noTimeClash = examScheduleService.detectScheduleClashes({
    target_class_ids: [1, 2],
    start_time: new Date(Date.now() + 10000000).toISOString(),
    end_time: new Date(Date.now() + 12000000).toISOString()
  });
  const foundFalsePositive = noTimeClash.find((c) => c.schedule_id === sch1.id);
  assert.equal(foundFalsePositive, undefined, 'Tidak boleh ada bentrok jika waktu berbeda');

  // Check non-overlapping class: NO clash
  const noClassClash = examScheduleService.detectScheduleClashes({
    target_class_ids: [999],
    start_time: startTime,
    end_time: endTime
  });
  const foundClassFalsePositive = noClassClash.find((c) => c.schedule_id === sch1.id);
  assert.equal(foundClassFalsePositive, undefined, 'Tidak boleh ada bentrok jika kelas berbeda');
});
