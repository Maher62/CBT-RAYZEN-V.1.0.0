import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import * as examScheduleService from '../services/examScheduleService.js';
import * as questionBankService from '../services/questionBankService.js';
import * as academicService from '../services/academicService.js';

const testEnv = createIsolatedTestEnv('phase5_7_cp1', {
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

test('PHASE 5.7 CHECKPOINT 1: Edit dan Hapus Jadwal Ujian dengan Integritas Riwayat & RBAC', async () => {
  const db = getDatabase();
  const ts = Date.now();

  // 1. Setup Question Banks
  const bankA = questionBankService.createQuestionBank({
    code: `BNK_A_${ts}`,
    title: 'Bank Soal A Uji Jadwal',
    subject_id: 1,
    level: 'XII',
    kkm: 75.0,
    option_count: 5
  });

  const bankB = questionBankService.createQuestionBank({
    code: `BNK_B_${ts}`,
    title: 'Bank Soal B Uji Jadwal',
    subject_id: 1,
    level: 'XII',
    kkm: 75.0,
    option_count: 5
  });

  // Ensure two teachers exist via academicService
  let teacher1 = db.prepare('SELECT id, user_id FROM teachers WHERE id = 1').get() as any;
  if (!teacher1) {
    const tCreated: any = academicService.createTeacher({
      username: `guru1_${ts}`,
      full_name: 'Guru 1 Pengampu',
      nip: `NIP1_${ts}`
    });
    teacher1 = { id: tCreated.id, user_id: tCreated.user_id };
  }

  const t2Created: any = academicService.createTeacher({
    username: `guru2_${ts}`,
    full_name: 'Guru 2 Pengampu',
    nip: `NIP2_${ts}`
  });
  const teacher2 = { id: t2Created.id, user_id: t2Created.user_id };

  // --------------------------------------------------------------------------
  // TEST 1, 2, 3, 4, 5: Buat Jadwal, Edit Nama, Tanggal, Bank Soal, Kelas & Verifikasi
  // --------------------------------------------------------------------------
  const schedule = examScheduleService.createExamSchedule({
    code: `SCH_TEST_${ts}`,
    title: 'Jadwal Simulasi Awal TKA',
    question_bank_id: bankA.id,
    start_time: '2026-11-20T08:00:00.000Z',
    end_time: '2026-11-20T10:00:00.000Z',
    duration_minutes: 60,
    target_class_ids: [1],
    shuffle_questions: true,
    shuffle_options: true,
    show_results: false,
    require_token: true
  });

  assert.ok(schedule.id > 0);

  // Edit jadwal (Admin)
  const updated = examScheduleService.updateExamSchedule(
    schedule.id,
    {
      title: 'Jadwal Simulasi TKA Diperbarui (Versi 2)',
      start_time: '2026-11-21T09:00:00.000Z',
      end_time: '2026-11-21T11:30:00.000Z',
      duration_minutes: 90,
      question_bank_id: bankB.id,
      target_class_ids: [1, 2],
      show_results: true
    },
    'admin',
    1
  ) as any;

  assert.ok(updated);
  assert.equal(updated.title, 'Jadwal Simulasi TKA Diperbarui (Versi 2)');
  assert.equal(updated.start_time, '2026-11-21T09:00:00.000Z');
  assert.equal(updated.duration_minutes, 90);
  assert.equal(updated.question_bank_id, bankB.id);
  assert.equal(updated.show_results, 1);
  assert.deepEqual(JSON.parse(String(updated.target_class_ids)), [1, 2]);

  // Verifikasi permanen langsung dari query database
  const directDbRow = db.prepare('SELECT * FROM exam_schedules WHERE id = ?').get(schedule.id) as any;
  assert.equal(directDbRow.title, 'Jadwal Simulasi TKA Diperbarui (Versi 2)');
  assert.equal(directDbRow.question_bank_id, bankB.id);

  // --------------------------------------------------------------------------
  // TEST 6: Hapus Jadwal yang Belum Digunakan (Admin)
  // --------------------------------------------------------------------------
  const delRes = examScheduleService.deleteExamSchedule(schedule.id, 'admin', 1);
  assert.ok(delRes.success);
  const deletedCheck = db.prepare('SELECT id FROM exam_schedules WHERE id = ?').get(schedule.id);
  assert.equal(deletedCheck, undefined);

  // --------------------------------------------------------------------------
  // TEST 7: Hapus Jadwal Draf oleh Guru Pembuatnya
  // --------------------------------------------------------------------------
  const draftSchedule = examScheduleService.createTeacherSchedule(teacher1.id, {
    code: `SCH_DRAFT_${ts}`,
    title: 'Usulan Jadwal Guru 1 Draf',
    question_bank_id: bankA.id,
    start_time: '2026-11-22T08:00:00.000Z',
    end_time: '2026-11-22T10:00:00.000Z',
    duration_minutes: 60,
    target_class_ids: [1],
    submitForApproval: false
  });

  assert.equal(draftSchedule.approval_status, 'draft');

  // Guru 1 menghapus draf miliknya
  const teacherDelRes = examScheduleService.deleteExamSchedule(draftSchedule.id, 'guru', teacher1.user_id);
  assert.ok(teacherDelRes.success);
  assert.equal(db.prepare('SELECT id FROM exam_schedules WHERE id = ?').get(draftSchedule.id), undefined);

  // --------------------------------------------------------------------------
  // TEST 8: Proteksi Integritas: Tolak Penghapusan Jadwal yang Memiliki Riwayat Ujian
  // --------------------------------------------------------------------------
  const scheduleWithHistory = examScheduleService.createExamSchedule({
    code: `SCH_HIST_${ts}`,
    title: 'Jadwal Dengan Riwayat Ujian',
    question_bank_id: bankA.id,
    start_time: '2026-11-23T08:00:00.000Z',
    end_time: '2026-11-23T10:00:00.000Z',
    duration_minutes: 60,
    target_class_ids: [1]
  });

  // Buat sesi ujian fiktif pada jadwal ini
  db.prepare(`
    INSERT INTO exam_sessions (exam_schedule_id, student_id, status, started_at)
    VALUES (?, 1, 'SUBMITTED', datetime('now'))
  `).run(scheduleWithHistory.id);

  assert.throws(
    () => {
      examScheduleService.deleteExamSchedule(scheduleWithHistory.id, 'admin', 1);
    },
    (err: any) => {
      return err.message.includes('riwayat pelaksanaan ujian');
    }
  );

  // --------------------------------------------------------------------------
  // TEST 9: Proteksi Integritas: Tolak Ganti Bank Soal jika Ada Riwayat Sesi
  // --------------------------------------------------------------------------
  assert.throws(
    () => {
      examScheduleService.updateExamSchedule(
        scheduleWithHistory.id,
        { question_bank_id: bankB.id },
        'admin',
        1
      );
    },
    (err: any) => {
      return err.message.includes('Bank soal tidak dapat diganti');
    }
  );

  // --------------------------------------------------------------------------
  // TEST 10: Guru Mencoba Mengedit Jadwal Milik Guru Lain (Akses Ditolak)
  // --------------------------------------------------------------------------
  const scheduleGuru1 = examScheduleService.createTeacherSchedule(teacher1.id, {
    code: `SCH_G1_${ts}`,
    title: 'Jadwal Milik Guru 1',
    question_bank_id: bankA.id,
    start_time: '2026-11-24T08:00:00.000Z',
    end_time: '2026-11-24T10:00:00.000Z',
    duration_minutes: 60,
    target_class_ids: [1],
    submitForApproval: false
  });

  assert.throws(
    () => {
      // Guru 2 mencoba mengedit jadwal Guru 1
      examScheduleService.updateExamSchedule(
        scheduleGuru1.id,
        { title: 'Pembajakan Jadwal' },
        'guru',
        Number(teacher2.user_id)
      );
    },
    (err: any) => {
      return err.message.includes('Akses Ditolak');
    }
  );

  // --------------------------------------------------------------------------
  // TEST 11: Guru Mencoba Menghapus Jadwal Milik Guru Lain (Akses Ditolak)
  // --------------------------------------------------------------------------
  assert.throws(
    () => {
      // Guru 2 mencoba menghapus jadwal Guru 1
      examScheduleService.deleteExamSchedule(scheduleGuru1.id, 'guru', Number(teacher2.user_id));
    },
    (err: any) => {
      return err.message.includes('Akses Ditolak');
    }
  );

  // Cleanup testing schedule
  examScheduleService.deleteExamSchedule(scheduleGuru1.id, 'guru', Number(teacher1.user_id));
});
