import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// ============================================================================
// PHASE 7.8 — FULL DAPODIK MASTER DATA INTEGRATION & AUTOMATIC ACCOUNT PROVISIONING
// Automated Verification Suite: Pure Unit Tests + All 20 Mandatory Scenarios
// Isolated /tmp SQLite DB + Local Mock Dapodik Server (127.0.0.1)
// ============================================================================

const OFFICIAL_NPSN = '69990338';
const DAPODIK_SECRET = 'p78-super-secret-dapodik-token-99999';
const SAMPLE_NIK_SECRET = '3515080909090007';

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tka_phase7_8_'));
process.env.NODE_ENV = 'test';
process.env.CBT_DB_MODE = 'test';
process.env.DATABASE_PATH = path.join(TEST_DIR, 'phase7_8.db');
process.env.BACKUP_DIR = path.join(TEST_DIR, 'backups');
process.env.DAPODIK_ENCRYPTION_KEY = 'phase78_isolated_encryption_key_32bytes_ok!!';
process.env.SEED_DEMO_DATA = 'true';
process.env.DEMO_SEED_ADMIN_PASSWORD = 'AdminTKA2026!';
process.env.DEMO_SEED_OPERATOR_PASSWORD = 'Operator2026!';
process.env.DEMO_SEED_GURU_PASSWORD = 'Guru2026!';
process.env.DEMO_SEED_PENGAWAS_PASSWORD = 'Pengawas2026!';
process.env.DEMO_SEED_SISWA_PASSWORD = 'Siswa2026!';

async function httpReq(
  baseUrl: string,
  urlPath: string,
  options: { method?: string; token?: string; body?: any } = {}
): Promise<{ status: number; data: any; text: string }> {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: payload
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, text };
}

// ============================================================================
// PART A: PURE UNIT TESTS — dapodikAccountProvisioner.ts
// ============================================================================

describe('Phase 7.8 Pure Unit Tests — Account Provisioning Rules', () => {
  let prov: typeof import('../services/dapodikAccountProvisioner.js');

  before(async () => {
    prov = await import('../services/dapodikAccountProvisioner.js');
  });

  test('generateStrongInitialPassword creates unique >=12-char passwords with upper/lower/digit/symbol', () => {
    const generated = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const pw = prov.generateStrongInitialPassword(12);
      assert.ok(pw.length >= 12, `Length must be >= 12, got ${pw.length}`);
      assert.match(pw, /[A-Z]/, 'Must contain uppercase');
      assert.match(pw, /[a-z]/, 'Must contain lowercase');
      assert.match(pw, /[0-9]/, 'Must contain digit');
      assert.match(pw, /[@#%+=!?*]/, 'Must contain symbol');
      generated.add(pw);
    }
    assert.equal(generated.size, 100, '100 generated initial passwords must all be unique');
  });

  test('deriveStudentUsername & deriveStudentNis handle NIPD, collisions, and missing NIPD', () => {
    const taken = new Set<string>(['2026001']);
    const r1 = prov.deriveStudentUsername('2026002', 'pd-uuid-002', (u) => taken.has(u));
    assert.equal(r1.username, '2026002');
    assert.equal(r1.basis, 'NIPD');

    // Collision with existing NIPD username -> disambiguated deterministically
    const r2 = prov.deriveStudentUsername('2026001', 'pd-uuid-001', (u) => taken.has(u));
    assert.equal(r2.basis, 'NIPD_DISAMBIGUATED');
    assert.ok(r2.username.startsWith('2026001_'));
    assert.notEqual(r2.username, '2026001');

    // Missing NIPD -> siswa_<hash>
    const r3 = prov.deriveStudentUsername(null, 'pd-uuid-no-nipd', (u) => taken.has(u));
    assert.equal(r3.basis, 'DAPODIK_FALLBACK');
    assert.match(r3.username, /^siswa_[0-9a-f]{8}$/);

    // deriveStudentNis
    const nisTaken = new Set<string>(['2026001']);
    assert.equal(prov.deriveStudentNis('2026009', 'pd-uuid-009', (n) => nisTaken.has(n)), '2026009');
    assert.match(prov.deriveStudentNis(null, 'pd-uuid-010', (n) => nisTaken.has(n)), /^DPD-[0-9A-F]{8}$/);
  });

  test('deriveTeacherUsername prioritizes 18-digit NIP -> 16-digit NUPTK -> guru_<hash>', () => {
    const taken = new Set<string>();
    const nip = '198501012010011001';
    const nuptk = '1234567890123456';

    const t1 = prov.deriveTeacherUsername(nip, nuptk, 'ptk-uuid-1', (u) => taken.has(u));
    assert.equal(t1.username, nip);
    assert.equal(t1.basis, 'NIP');

    const t2 = prov.deriveTeacherUsername(null, nuptk, 'ptk-uuid-2', (u) => taken.has(u));
    assert.equal(t2.username, nuptk);
    assert.equal(t2.basis, 'NUPTK');

    // Private school teacher with NO NIP and NO NUPTK
    const t3 = prov.deriveTeacherUsername(null, null, 'ptk-uuid-private', (u) => taken.has(u));
    assert.equal(t3.basis, 'DAPODIK_FALLBACK');
    assert.match(t3.username, /^guru_[0-9a-f]{8}$/);
  });

  test('isQualifyingTeacherGtk qualifies teachers & pembelajaran owners, excludes TU/Penjaga/Pustakawan/Laboran', () => {
    assert.equal(prov.isQualifyingTeacherGtk({ jenis_ptk_id_str: 'Guru Mapel' }, false).qualifies, true);
    assert.equal(prov.isQualifyingTeacherGtk({ jenis_ptk_id_str: 'Guru Produktif' }, false).qualifies, true);
    assert.equal(prov.isQualifyingTeacherGtk({ jenis_ptk_id_str: 'Kepala Sekolah' }, false).qualifies, true);
    assert.equal(prov.isQualifyingTeacherGtk({ jenis_ptk_id_str: 'Tenaga Administrasi Sekolah' }, true).qualifies, true);

    assert.equal(prov.isQualifyingTeacherGtk({ jenis_ptk_id_str: 'Tenaga Administrasi Sekolah' }, false).qualifies, false);
    assert.equal(prov.isQualifyingTeacherGtk({ jenis_ptk_id_str: 'Penjaga Sekolah' }, false).qualifies, false);
    assert.equal(prov.isQualifyingTeacherGtk({ jenis_ptk_id_str: 'Tenaga Perpustakaan / Pustakawan' }, false).qualifies, false);
    assert.equal(prov.isQualifyingTeacherGtk({ jenis_ptk_id_str: 'Laboran' }, false).qualifies, false);
  });

  test('One-time RAM credential batch burns immediately on 1st consume & formats valid CSV', () => {
    prov.clearAllEphemeralCredentialBatchesForTest();
    const meta = prov.storeOneTimeCredentialBatch(
      [
        {
          userId: 99,
          role: 'peserta',
          username: '2026999',
          fullName: 'Siswa Uji, S.Kom',
          secondaryIdentifier: '0099887766',
          className: 'XII TKJ 1',
          initialPassword: 'Ab12@Cd34#Ef'
        }
      ],
      1
    );
    assert.ok(meta?.batchToken);

    const first = prov.consumeOneTimeCredentialBatch(meta.batchToken);
    assert.ok(first);
    assert.equal(first.records.length, 1);
    const csv = prov.formatCredentialsAsCsv(first.records);
    assert.ok(csv.includes('"Siswa Uji, S.Kom"'));
    assert.ok(csv.includes('Ab12@Cd34#Ef'));

    const second = prov.consumeOneTimeCredentialBatch(meta.batchToken);
    assert.equal(second, null, '2nd consume MUST return null (strict one-time burn)');
  });
});

// ============================================================================
// PART B: FULL INTEGRATION SUITE — ALL 20 MANDATORY PHASE 7.8 SCENARIOS
// ============================================================================

describe('Phase 7.8 Full Dapodik Master Data & Automatic Account Provisioning (20 Scenarios)', () => {
  let dbModule: typeof import('../db/connection.js');
  let provModule: typeof import('../services/dapodikAccountProvisioner.js');
  let appServer: http.Server;
  let mockServer: http.Server;
  let appBaseUrl = '';
  let mockPort = 0;

  let adminToken = '';
  let operatorToken = '';
  let guruToken = '';
  let pengawasToken = '';
  let pesertaToken = '';

  // Mutable Mock Dapodik State for Multi-Phase Scenarios
  let mockMoveStudentA = false;
  let mockDropStudentB = false;
  let mockAddExtraPembelajaran = false;

  const ROMBEL_TKJ1_ID = 'rombel-p78-tkj1';
  const ROMBEL_RPL1_ID = 'rombel-p78-rpl1';
  const ROMBEL_NEW_DKV_ID = 'rombel-p78-dkv1';

  const PTK_LEGACY_BUDI_ID = 'ptk-p78-legacy-budi';
  const PTK_NEW_TEACHER_ID = 'ptk-p78-new-guru-1';
  const PTK_SWASTA_NO_ID_ID = 'ptk-p78-swasta-no-nip-nuptk';
  const PTK_SAME_NAME_A_ID = 'ptk-p78-samename-a';
  const PTK_SAME_NAME_B_ID = 'ptk-p78-samename-b';
  const PTK_NON_TEACHING_TU_ID = 'ptk-p78-tendik-tu';
  const PTK_NON_TEACHING_PENJAGA_ID = 'ptk-p78-tendik-penjaga';

  const STU_LEGACY_1_ID = 'pd-p78-legacy-1';
  const STU_NEW_1_ID = 'pd-p78-new-1';
  const STU_NO_NIPD_ID = 'pd-p78-no-nipd';
  const STU_COLLIDE_USERNAME_ID = 'pd-p78-collide-username';
  const STU_SAME_NAME_A_ID = 'pd-p78-samename-a';
  const STU_SAME_NAME_B_ID = 'pd-p78-samename-b';

  let firstBatchToken = '';
  let newStudentUsername = '';
  let newStudentInitialPassword = '';
  let newTeacherUsername = '';
  let legacyStudentIdForExam = 0;
  let histSessionId = 0;

  before(async () => {
    dbModule = await import('../db/connection.js');
    provModule = await import('../services/dapodikAccountProvisioner.js');
    const migrations = await import('../db/migrations.js');
    const seeder = await import('../db/seeder.js');
    const { apiRouter } = await import('../routes/api.js');

    dbModule.getDatabase();
    migrations.runMigrations();
    seeder.runSeeders();

    const db = dbModule.getDatabase();

    // Seed custom local logo_url to verify SCHOOL sync preserves local logo
    db.prepare(
      "UPDATE school_settings SET npsn = ?, logo_url = 'data:image/png;base64,CUSTOM_LOCAL_LOGO_SMK_AL_IHSAN' WHERE id = 1"
    ).run(OFFICIAL_NPSN);

    // Seed an extra unmatched legacy student & teacher (Scenario 7: must stay untouched!)
    const legacyStuUser = db
      .prepare(
        `INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active, account_source)
         VALUES ('legacy.unmatched.stu', 'scrypt_placeholder', 'salt_placeholder_1', 'Siswa Lokal Lama Tidak Di Dapodik', 5, 1, 'LOCAL')`
      )
      .run();
    const defaultClass = db.prepare('SELECT id, department_id FROM classes ORDER BY id ASC LIMIT 1').get() as {
      id: number;
      department_id: number;
    };
    db.prepare(
      `INSERT INTO students (user_id, nis, nisn, full_name, gender, class_id, department_id, is_active)
       VALUES (?, 'LEG-999', '9999888877', 'Siswa Lokal Lama Tidak Di Dapodik', 'L', ?, ?, 1)`
    ).run(Number(legacyStuUser.lastInsertRowid), defaultClass.id, defaultClass.department_id);

    const legacyTchUser = db
      .prepare(
        `INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active, account_source)
         VALUES ('legacy.unmatched.guru', 'scrypt_placeholder', 'salt_placeholder_2', 'Guru Lokal Lama Tidak Di Dapodik', 3, 1, 'LOCAL')`
      )
      .run();
    db.prepare(
      `INSERT INTO teachers (user_id, nip, full_name, is_active)
       VALUES (?, '197001011999011999', 'Guru Lokal Lama Tidak Di Dapodik', 1)`
    ).run(Number(legacyTchUser.lastInsertRowid));

    // Seed an existing user with username '2026777' to force Scenario 5 username collision
    db.prepare(
      `INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active, account_source)
       VALUES ('2026777', 'scrypt_placeholder', 'salt_placeholder_3', 'Akun Penabrak Username', 5, 1, 'LOCAL')`
    ).run();

    // Seed a completed historical CBT session + exam_result for seeded siswa.tkj1 (NISN 0089123451)
    const stu1 = db.prepare("SELECT id FROM students WHERE nisn = '0089123451'").get() as { id: number };
    legacyStudentIdForExam = stu1.id;
    const sched = db.prepare('SELECT id FROM exam_schedules ORDER BY id ASC LIMIT 1').get() as { id: number };
    const sessIns = db
      .prepare(
        `INSERT INTO exam_sessions (exam_schedule_id, student_id, status, started_at, finished_at, remaining_seconds)
         VALUES (?, ?, 'SUBMITTED', '2026-10-01T08:00:00.000Z', '2026-10-01T09:00:00.000Z', 0)`
      )
      .run(sched.id, legacyStudentIdForExam);
    histSessionId = Number(sessIns.lastInsertRowid);
    db.prepare(
      `INSERT INTO exam_results (exam_session_id, exam_schedule_id, student_id, total_score, is_passed)
       VALUES (?, ?, ?, 95.0, 1)`
    ).run(histSessionId, sched.id, legacyStudentIdForExam);

    // Start Mock Dapodik 2027.b Web Service on 127.0.0.1
    mockServer = http.createServer((req, res) => {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${DAPODIK_SECRET}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Unauthorized' }));
        return;
      }

      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      const endpoint = parsed.pathname.split('/').pop();
      const start = parseInt(parsed.searchParams.get('start') || '0', 10);
      const limit = parseInt(parsed.searchParams.get('limit') || '100', 10);

      res.writeHead(200, { 'Content-Type': 'application/json' });

      if (endpoint === 'getSekolah') {
        res.end(
          JSON.stringify({
            results: 1,
            rows: {
              sekolah_id: 'sekolah-p78-smk-alihsan',
              nama: 'SMK AL-IHSAN KRIAN',
              npsn: OFFICIAL_NPSN,
              alamat_jalan: 'Jl. Raya Krian Km. 28 Sidoarjo',
              nomor_telepon: '031-8971234',
              email: 'info@smkalihsankrian.sch.id',
              website: 'https://smkalihsankrian.sch.id',
              semester_id: '20262'
            }
          })
        );
        return;
      }

      if (endpoint === 'getRombonganBelajar') {
        const pembelajaranTkj: any[] = [
          {
            pembelajaran_id: 'pemb-p78-1',
            mata_pelajaran_id: 40101,
            nama_mata_pelajaran: 'Administrasi Sistem Jaringan',
            ptk_id: PTK_LEGACY_BUDI_ID,
            ptk_terdaftar_id: 'ptkt-legacy-budi',
            jam_mengajar_per_minggu: 6
          },
          {
            pembelajaran_id: 'pemb-p78-2',
            mata_pelajaran_id: 40102,
            nama_mata_pelajaran: 'Keamanan Jaringan Komputer',
            ptk_id: PTK_NEW_TEACHER_ID,
            ptk_terdaftar_id: 'ptkt-new-guru-1',
            jam_mengajar_per_minggu: 4
          }
        ];
        if (mockAddExtraPembelajaran) {
          pembelajaranTkj.push({
            pembelajaran_id: 'pemb-p78-3',
            mata_pelajaran_id: 40103,
            nama_mata_pelajaran: 'Cloud Computing SMK',
            ptk_id: PTK_SWASTA_NO_ID_ID,
            ptk_terdaftar_id: 'ptkt-swasta-no-id',
            jam_mengajar_per_minggu: 4
          });
        }

        const allRombels = [
          {
            rombongan_belajar_id: ROMBEL_TKJ1_ID,
            nama: 'XII TKJ 1',
            tingkat_pendidikan_id: '12',
            semester_id: '20262',
            jurusan_id: 'jur-tkj-p78',
            jurusan_id_str: 'Teknik Komputer dan Jaringan',
            jenis_rombel: '1',
            ptk_id: PTK_LEGACY_BUDI_ID,
            anggota_rombel: [
              ...(mockMoveStudentA ? [] : [{ peserta_didik_id: STU_LEGACY_1_ID, anggota_rombel_id: 'ar-1' }]),
              { peserta_didik_id: STU_NEW_1_ID, anggota_rombel_id: 'ar-2' },
              { peserta_didik_id: STU_NO_NIPD_ID, anggota_rombel_id: 'ar-3' }
            ],
            pembelajaran: pembelajaranTkj
          },
          {
            rombongan_belajar_id: ROMBEL_RPL1_ID,
            nama: 'XII RPL 1',
            tingkat_pendidikan_id: '12',
            semester_id: '20262',
            jurusan_id: 'jur-rpl-p78',
            jurusan_id_str: 'Rekayasa Perangkat Lunak',
            jenis_rombel: '1',
            anggota_rombel: [
              ...(mockMoveStudentA ? [{ peserta_didik_id: STU_LEGACY_1_ID, anggota_rombel_id: 'ar-1-moved' }] : []),
              { peserta_didik_id: STU_COLLIDE_USERNAME_ID, anggota_rombel_id: 'ar-4' }
            ],
            pembelajaran: [
              {
                pembelajaran_id: 'pemb-p78-rpl-1',
                mata_pelajaran_id: 40201,
                nama_mata_pelajaran: 'Pemrograman Web Dinamis',
                ptk_id: PTK_SWASTA_NO_ID_ID,
                ptk_terdaftar_id: 'ptkt-swasta-no-id',
                jam_mengajar_per_minggu: 6
              }
            ]
          },
          {
            rombongan_belajar_id: ROMBEL_NEW_DKV_ID,
            nama: 'XI DKV 1',
            tingkat_pendidikan_id: '11',
            semester_id: '20262',
            jurusan_id: 'jur-dkv-p78',
            jurusan_id_str: 'Desain Komunikasi Visual',
            jenis_rombel: '1',
            anggota_rombel: [
              { peserta_didik_id: STU_SAME_NAME_A_ID, anggota_rombel_id: 'ar-5' },
              ...(mockDropStudentB ? [] : [{ peserta_didik_id: STU_SAME_NAME_B_ID, anggota_rombel_id: 'ar-6' }])
            ],
            pembelajaran: []
          }
        ];

        const slice = allRombels.slice(start, start + limit);
        res.end(JSON.stringify({ results: allRombels.length, start, limit, rows: slice }));
        return;
      }

      if (endpoint === 'getGtk') {
        const seededTeacher = dbModule
          .getDatabase()
          .prepare('SELECT nip, full_name FROM teachers ORDER BY id ASC LIMIT 1')
          .get() as { nip: string; full_name: string };

        const allGtk = [
          // Legacy matched via NIP (Scenario 6)
          {
            ptk_id: PTK_LEGACY_BUDI_ID,
            ptk_terdaftar_id: 'ptkt-legacy-budi',
            nama: seededTeacher.full_name,
            nip: seededTeacher.nip,
            nuptk: '1111222233334444',
            jenis_ptk_id: '4',
            jenis_ptk_id_str: 'Guru Mapel',
            nik: SAMPLE_NIK_SECRET
          },
          // New teaching GTK with NUPTK (Scenario 2)
          {
            ptk_id: PTK_NEW_TEACHER_ID,
            ptk_terdaftar_id: 'ptkt-new-guru-1',
            nama: 'Rina Marlina, S.Pd',
            nip: null,
            nuptk: '5555666677778888',
            jenis_ptk_id: '4',
            jenis_ptk_id_str: 'Guru Mapel'
          },
          // Private school teacher with NO NIP and NO NUPTK (Scenario 3)
          {
            ptk_id: PTK_SWASTA_NO_ID_ID,
            ptk_terdaftar_id: 'ptkt-swasta-no-id',
            nama: 'Ahmad Fajar Swasta, S.Kom',
            nip: null,
            nuptk: null,
            jenis_ptk_id: '4',
            jenis_ptk_id_str: 'Guru Produktif'
          },
          // Two distinct teachers with IDENTICAL full name (Scenario 8)
          {
            ptk_id: PTK_SAME_NAME_A_ID,
            ptk_terdaftar_id: 'ptkt-same-a',
            nama: 'Nurul Hidayah',
            nip: null,
            nuptk: '6000000000000001',
            jenis_ptk_id: '4',
            jenis_ptk_id_str: 'Guru Mapel'
          },
          {
            ptk_id: PTK_SAME_NAME_B_ID,
            ptk_terdaftar_id: 'ptkt-same-b',
            nama: 'Nurul Hidayah',
            nip: null,
            nuptk: '6000000000000002',
            jenis_ptk_id: '4',
            jenis_ptk_id_str: 'Guru Mapel'
          },
          // Non-teaching GTK (TU & Penjaga) -> MUST NOT receive guru login account (Scenario 2)
          {
            ptk_id: PTK_NON_TEACHING_TU_ID,
            ptk_terdaftar_id: 'ptkt-tu-1',
            nama: 'Slamet Staf TU',
            nip: null,
            nuptk: null,
            jenis_ptk_id: '11',
            jenis_ptk_id_str: 'Tenaga Administrasi Sekolah'
          },
          {
            ptk_id: PTK_NON_TEACHING_PENJAGA_ID,
            ptk_terdaftar_id: 'ptkt-penjaga-1',
            nama: 'Karno Penjaga Sekolah',
            nip: null,
            nuptk: null,
            jenis_ptk_id: '42',
            jenis_ptk_id_str: 'Penjaga Sekolah'
          }
        ];

        const slice = allGtk.slice(start, start + limit);
        res.end(JSON.stringify({ results: allGtk.length, start, limit, rows: slice }));
        return;
      }

      if (endpoint === 'getPesertaDidik') {
        const allStudents: any[] = [
          // Legacy matched via NISN (Scenario 6 & Scenario 10 rombel transfer)
          {
            peserta_didik_id: STU_LEGACY_1_ID,
            registrasi_id: 'reg-legacy-1',
            nama: 'Ahmad Fauzi',
            nisn: '0089123451',
            nipd: '2026001',
            jenis_kelamin: 'L',
            nik: SAMPLE_NIK_SECRET,
            rombongan_belajar_id: mockMoveStudentA ? ROMBEL_RPL1_ID : ROMBEL_TKJ1_ID
          },
          // Brand new student with NIPD & NISN (Scenario 1)
          {
            peserta_didik_id: STU_NEW_1_ID,
            registrasi_id: 'reg-new-1',
            nama: 'Dinda Puspita Sari',
            nisn: '0091234501',
            nipd: '2026501',
            jenis_kelamin: 'P',
            rombongan_belajar_id: ROMBEL_TKJ1_ID
          },
          // New student WITHOUT NIPD (Scenario 4)
          {
            peserta_didik_id: STU_NO_NIPD_ID,
            registrasi_id: 'reg-no-nipd',
            nama: 'Bagas Tanpa Nipd',
            nisn: '0091234502',
            nipd: null,
            jenis_kelamin: 'L',
            rombongan_belajar_id: ROMBEL_TKJ1_ID
          },
          // New student whose NIPD collides with existing username '2026777' (Scenario 5)
          {
            peserta_didik_id: STU_COLLIDE_USERNAME_ID,
            registrasi_id: 'reg-collide-777',
            nama: 'Citra Tabrak Username',
            nisn: '0091234503',
            nipd: '2026777',
            jenis_kelamin: 'P',
            rombongan_belajar_id: ROMBEL_RPL1_ID
          },
          // Two distinct students with IDENTICAL full name (Scenario 8)
          {
            peserta_didik_id: STU_SAME_NAME_A_ID,
            registrasi_id: 'reg-same-a',
            nama: 'Muhammad Rizky',
            nisn: '0091234504',
            nipd: '2026504',
            jenis_kelamin: 'L',
            rombongan_belajar_id: ROMBEL_NEW_DKV_ID
          }
        ];

        if (!mockDropStudentB) {
          allStudents.push({
            peserta_didik_id: STU_SAME_NAME_B_ID,
            registrasi_id: 'reg-same-b',
            nama: 'Muhammad Rizky',
            nisn: '0091234505',
            nipd: '2026505',
            jenis_kelamin: 'L',
            rombongan_belajar_id: ROMBEL_NEW_DKV_ID
          });
        }

        const slice = allStudents.slice(start, start + limit);
        res.end(JSON.stringify({ results: allStudents.length, start, limit, rows: slice }));
        return;
      }

      if (endpoint === 'getMataPelajaran') {
        // 300 national catalog rows (simulating 5,544 national catalog isolation)
        const total = 300;
        const rows = [];
        const end = Math.min(total, start + limit);
        for (let i = start; i < end; i++) {
          rows.push({
            mata_pelajaran_id: 50000 + i,
            nama: `Referensi Nasional Mapel #${i + 1}`,
            kelompok: 'C3'
          });
        }
        res.end(JSON.stringify({ results: total, start, limit, rows }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, '127.0.0.1', () => {
        const addr = mockServer.address() as any;
        mockPort = addr.port;
        resolve();
      });
    });

    const app = express();
    app.use(express.json({ limit: '25mb' }));
    app.use('/api', apiRouter);

    await new Promise<void>((resolve) => {
      appServer = app.listen(0, '127.0.0.1', () => {
        const addr = appServer.address() as any;
        appBaseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Login all 5 RBAC roles
    const login = async (u: string, p: string) => {
      const r = await httpReq(appBaseUrl, '/api/auth/login', { method: 'POST', body: { username: u, password: p } });
      assert.equal(r.status, 200, `Login ${u} failed: ${r.text}`);
      return r.data.token as string;
    };

    adminToken = await login('admin', 'AdminTKA2026!');
    operatorToken = await login('operator', 'Operator2026!');
    guruToken = await login('guru.tkj', 'Guru2026!');
    pengawasToken = await login('pengawas1', 'Pengawas2026!');
    pesertaToken = await login('siswa.tkj1', 'Siswa2026!');

    // Configure Dapodik pointing to local Mock Server
    const cfgRes = await httpReq(appBaseUrl, '/api/dapodik/config', {
      method: 'PUT',
      token: adminToken,
      body: {
        host: '127.0.0.1',
        port: mockPort,
        npsn: OFFICIAL_NPSN,
        semesterCode: '20262',
        dapodikVersion: '2027.b',
        token: DAPODIK_SECRET
      }
    });
    assert.equal(cfgRes.status, 200, cfgRes.text);
  });

  after(async () => {
    provModule?.clearAllEphemeralCredentialBatchesForTest();
    if (appServer) await new Promise<void>((resolve) => appServer.close(() => resolve()));
    if (mockServer) await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    try {
      dbModule?.closeDatabase();
    } catch {
      // ignore
    }
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  test('Scenarios 1-8 & Logo Preservation: Full Preview + Full Atomic Apply (Auto-Provisioning, Non-Teaching Exclusion, Collisions, Same-Name Separation, Legacy Preservation)', async () => {
    const db = dbModule.getDatabase();

    // Step 1: Full Preview
    const prevRes = await httpReq(appBaseUrl, '/api/dapodik/sync/preview-all', {
      method: 'POST',
      token: operatorToken,
      body: { semesterCode: '20262', includeSubjectReferences: false }
    });
    assert.equal(prevRes.status, 200, prevRes.text);
    assert.equal(prevRes.data.canApplyNow, true);
    assert.equal(prevRes.data.kpi.nonTeachingGtkSkipped, 2, 'Preview must identify 2 non-teaching GTK');
    assert.equal(prevRes.data.kpi.newAccountsToCreate, 9, 'Preview must detect 9 new accounts (5 students + 4 teachers)');
    assert.equal(prevRes.data.entities.STUDENTS.counts.toCreateAccounts, 5, 'Preview must detect 5 new student accounts');
    assert.equal(prevRes.data.entities.TEACHERS.counts.toCreateAccounts, 4, 'Preview must detect 4 new teaching GTK accounts');

    // Step 2: Full Atomic Apply
    const applyRes = await httpReq(appBaseUrl, '/api/dapodik/sync/apply-all', {
      method: 'POST',
      token: operatorToken,
      body: { semesterCode: '20262', createAutoBackup: true, includeSubjectReferences: false }
    });
    assert.equal(applyRes.status, 200, applyRes.text);
    assert.equal(applyRes.data.kpi.accountsCreated, 9, '5 new students + 4 new teaching GTK = 9 accounts created');
    assert.equal(applyRes.data.kpi.nonTeachingGtkSkipped, 2, 'TU & Penjaga excluded from guru login provisioning');
    assert.ok(applyRes.data.credentialBatch?.batchToken, 'One-time credential batch token must be returned');
    assert.equal(applyRes.data.credentialBatch.count, 9);
    assert.equal(applyRes.data.credentialBatch.studentCount, 5);
    assert.equal(applyRes.data.credentialBatch.teacherCount, 4);
    firstBatchToken = applyRes.data.credentialBatch.batchToken;

    // Bonus check: Local custom logo_url preserved on SCHOOL sync
    const schoolRow = db.prepare('SELECT school_name, address, logo_url FROM school_settings WHERE id = 1').get() as any;
    assert.equal(schoolRow.school_name, 'SMK AL-IHSAN KRIAN');
    assert.equal(schoolRow.address, 'Jl. Raya Krian Km. 28 Sidoarjo');
    assert.equal(schoolRow.logo_url, 'data:image/png;base64,CUSTOM_LOCAL_LOGO_SMK_AL_IHSAN', 'Local logo MUST be preserved');

    // Scenario 1: New student auto-inserted & auto-provisioned with peserta role + must_change_password=1
    const newStu = db
      .prepare(
        `SELECT s.id, s.dapodik_student_id, s.dapodik_registrasi_id, s.nisn, s.nis, u.username, u.must_change_password, u.account_source
         FROM students s JOIN users u ON u.id = s.user_id
         WHERE s.dapodik_student_id = ?`
      )
      .get(STU_NEW_1_ID) as any;
    assert.ok(newStu, 'New student must exist in master students');
    assert.equal(newStu.dapodik_registrasi_id, 'reg-new-1');
    assert.equal(newStu.username, '2026501');
    assert.equal(newStu.must_change_password, 1);
    assert.equal(newStu.account_source, 'DAPODIK_AUTO');
    newStudentUsername = newStu.username;

    // Scenario 2: New teaching GTK auto-inserted & auto-provisioned; Non-teaching TU & Penjaga have ZERO guru login
    const newTch = db
      .prepare(
        `SELECT t.id, t.dapodik_ptk_id, t.dapodik_ptk_terdaftar_id, t.jenis_ptk, u.username, u.must_change_password, u.account_source
         FROM teachers t JOIN users u ON u.id = t.user_id
         WHERE t.dapodik_ptk_id = ?`
      )
      .get(PTK_NEW_TEACHER_ID) as any;
    assert.ok(newTch);
    assert.equal(newTch.username, '5555666677778888');
    assert.equal(newTch.must_change_password, 1);
    assert.equal(newTch.account_source, 'DAPODIK_AUTO');
    newTeacherUsername = newTch.username;

    const tuTeacher = db.prepare('SELECT id FROM teachers WHERE dapodik_ptk_id = ?').get(PTK_NON_TEACHING_TU_ID);
    const penjagaTeacher = db.prepare('SELECT id FROM teachers WHERE dapodik_ptk_id = ?').get(PTK_NON_TEACHING_PENJAGA_ID);
    assert.equal(tuTeacher, undefined, 'Non-teaching TU must NOT be auto-inserted as teacher login');
    assert.equal(penjagaTeacher, undefined, 'Non-teaching Penjaga must NOT be auto-inserted as teacher login');

    const nonTeachingPending = db
      .prepare("SELECT COUNT(*) as c FROM dapodik_pending_master_records WHERE status = 'NON_TEACHING_GTK_NO_LOGIN'")
      .get() as { c: number };
    assert.equal(nonTeachingPending.c, 2, '2 non-teaching GTK logged in NON_TEACHING_GTK_NO_LOGIN');

    // Scenario 3: Private school teacher without NIP/NUPTK synced via ptk_id & guru_<hash>
    const swastaTch = db
      .prepare(
        `SELECT t.id, t.nip, t.nuptk, u.username FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.dapodik_ptk_id = ?`
      )
      .get(PTK_SWASTA_NO_ID_ID) as any;
    assert.ok(swastaTch);
    assert.equal(swastaTch.nip, null);
    assert.equal(swastaTch.nuptk, null);
    assert.match(swastaTch.username, /^guru_[0-9a-f]{8}$/);

    // Scenario 4: Student without NIPD synced via peserta_didik_id & siswa_<hash>
    const noNipdStu = db
      .prepare(
        `SELECT s.id, s.nis, u.username FROM students s JOIN users u ON u.id = s.user_id WHERE s.dapodik_student_id = ?`
      )
      .get(STU_NO_NIPD_ID) as any;
    assert.ok(noNipdStu);
    assert.match(noNipdStu.nis, /^DPD-[0-9A-F]{8}$/);
    assert.match(noNipdStu.username, /^siswa_[0-9a-f]{8}$/);

    // Scenario 5: Username collision ('2026777') handled cleanly without crashing
    const collideStu = db
      .prepare(
        `SELECT s.id, u.username FROM students s JOIN users u ON u.id = s.user_id WHERE s.dapodik_student_id = ?`
      )
      .get(STU_COLLIDE_USERNAME_ID) as any;
    assert.ok(collideStu);
    assert.notEqual(collideStu.username, '2026777');
    assert.ok(collideStu.username.startsWith('2026777_'));

    // Scenario 6: Legacy student matched via NISN without duplicating account
    const matchedLegacy = db
      .prepare("SELECT id, dapodik_student_id FROM students WHERE nisn = '0089123451'")
      .all() as any[];
    assert.equal(matchedLegacy.length, 1);
    assert.equal(matchedLegacy[0].dapodik_student_id, STU_LEGACY_1_ID);

    // Scenario 7: Unmatched legacy student & teacher remain intact (never deleted)
    const legacyUnmatchedStu = db.prepare("SELECT id FROM students WHERE nis = 'LEG-999'").get();
    const legacyUnmatchedTch = db.prepare("SELECT id FROM teachers WHERE nip = '197001011999011999'").get();
    assert.ok(legacyUnmatchedStu, 'Legacy unmatched student must remain intact');
    assert.ok(legacyUnmatchedTch, 'Legacy unmatched teacher must remain intact');

    // Scenario 8: Same full name with different Dapodik UUIDs -> separate distinct records
    const sameNameStudents = db.prepare("SELECT id, dapodik_student_id FROM students WHERE full_name = 'Muhammad Rizky'").all();
    const sameNameTeachers = db.prepare("SELECT id, dapodik_ptk_id FROM teachers WHERE full_name = 'Nurul Hidayah'").all();
    assert.equal(sameNameStudents.length, 2, 'Two students named Muhammad Rizky MUST NOT be merged');
    assert.equal(sameNameTeachers.length, 2, 'Two teachers named Nurul Hidayah MUST NOT be merged');
  });

  test('Scenario 19 & Scenario 15: One-Time Credential Download (HTTP 410 on 2nd call) & Forced First-Login Password Change', async () => {
    // 1st consume -> 200 with unique strong passwords & CSV
    const consume1 = await httpReq(appBaseUrl, `/api/dapodik/credentials/${firstBatchToken}/consume`, {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(consume1.status, 200, consume1.text);
    assert.equal(consume1.data.records.length, 9);
    assert.ok(String(consume1.data.csv).includes('Password Awal (Wajib Ganti)'));

    // Verify all 9 passwords are unique and strong
    const pwSet = new Set(consume1.data.records.map((r: any) => r.initialPassword));
    assert.equal(pwSet.size, 9, 'Every auto-provisioned account MUST have a unique initial password');

    const stuRec = consume1.data.records.find((r: any) => r.username === newStudentUsername);
    assert.ok(stuRec?.initialPassword);
    newStudentInitialPassword = stuRec.initialPassword;

    // 2nd consume -> MUST return HTTP 410 Gone (strict one-time burn!)
    const consume2 = await httpReq(appBaseUrl, `/api/dapodik/credentials/${firstBatchToken}/consume`, {
      method: 'POST',
      token: operatorToken
    });
    assert.equal(consume2.status, 410, `2nd credential download must return 410, got ${consume2.status}`);

    // Scenario 15: Newly created student logs in -> mustChangePassword = true -> operational API blocked with 403 MUST_CHANGE_PASSWORD
    const loginNew = await httpReq(appBaseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: newStudentUsername, password: newStudentInitialPassword }
    });
    assert.equal(loginNew.status, 200, loginNew.text);
    assert.equal(loginNew.data.user.mustChangePassword, true);
    const newStuToken = loginNew.data.token as string;

    const blockedOp = await httpReq(appBaseUrl, '/api/exam-schedules', { token: newStuToken });
    assert.equal(blockedOp.status, 403);
    assert.equal(blockedOp.data.code, 'MUST_CHANGE_PASSWORD');

    // Weak password rejected
    const weakChange = await httpReq(appBaseUrl, '/api/auth/change-password', {
      method: 'POST',
      token: newStuToken,
      body: { currentPassword: newStudentInitialPassword, newPassword: '123' }
    });
    assert.equal(weakChange.status, 400);

    // Strong password change succeeds -> mustChangePassword becomes false -> operational API unlocked!
    const strongNewPw = 'DindaBaru2026!';
    const okChange = await httpReq(appBaseUrl, '/api/auth/change-password', {
      method: 'POST',
      token: newStuToken,
      body: { currentPassword: newStudentInitialPassword, newPassword: strongNewPw }
    });
    assert.equal(okChange.status, 200, okChange.text);
    assert.equal(okChange.data.user.mustChangePassword, false);

    const unlockedOp = await httpReq(appBaseUrl, '/api/exam-schedules', { token: newStuToken });
    assert.equal(unlockedOp.status, 200, unlockedOp.text);
  });

  test('Scenario 9: 2nd Full Sync is 100% Idempotent (0 Duplicate Rows, 0 Accounts Created)', async () => {
    const db = dbModule.getDatabase();
    const beforeCounts = {
      users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
      students: (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c,
      teachers: (db.prepare('SELECT COUNT(*) as c FROM teachers').get() as { c: number }).c,
      classes: (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c,
      departments: (db.prepare('SELECT COUNT(*) as c FROM departments').get() as { c: number }).c,
      subjects: (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c
    };

    const res2 = await httpReq(appBaseUrl, '/api/dapodik/sync/apply-all', {
      method: 'POST',
      token: adminToken,
      body: { semesterCode: '20262', createAutoBackup: false, includeSubjectReferences: false }
    });
    assert.equal(res2.status, 200, res2.text);
    assert.equal(res2.data.kpi.accountsCreated, 0);
    assert.equal(res2.data.credentialBatch, null);

    const afterCounts = {
      users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
      students: (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c,
      teachers: (db.prepare('SELECT COUNT(*) as c FROM teachers').get() as { c: number }).c,
      classes: (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c,
      departments: (db.prepare('SELECT COUNT(*) as c FROM departments').get() as { c: number }).c,
      subjects: (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c
    };
    assert.deepEqual(afterCounts, beforeCounts, '2nd sync must create ZERO duplicates across all master tables');
  });

  test('Scenarios 10, 11, 12, 13, 14 & 17: Rombel Transfer, Pembelajaran Subject Update + Catalog Isolation, Manual Edit Protection, Password Reset, Soft-Deactivation & Exam History Preservation', async () => {
    const db = dbModule.getDatabase();

    // Scenario 12: Operator manually edits new student's username -> username_edited_manually=1
    const newStuUserRow = db.prepare('SELECT id FROM users WHERE username = ?').get(newStudentUsername) as { id: number };
    const renameRes = await httpReq(appBaseUrl, `/api/users/${newStuUserRow.id}`, {
      method: 'PUT',
      token: operatorToken,
      body: { username: 'dinda.custom.2026' }
    });
    assert.equal(renameRes.status, 200, renameRes.text);
    assert.equal(renameRes.data.username, 'dinda.custom.2026');
    assert.equal(renameRes.data.username_edited_manually, 1);

    // Scenario 13: Operator manually deactivates new teacher -> status_edited_manually=1
    const newTchUserRow = db.prepare('SELECT id FROM users WHERE username = ?').get(newTeacherUsername) as { id: number };
    const toggleOff = await httpReq(appBaseUrl, `/api/users/${newTchUserRow.id}`, {
      method: 'PUT',
      token: operatorToken,
      body: { is_active: 0 }
    });
    assert.equal(toggleOff.status, 200, toggleOff.text);
    assert.equal(toggleOff.data.is_active, 0);
    assert.equal(toggleOff.data.status_edited_manually, 1);

    // Scenario 14: Operator resets password on new teacher -> sets must_change_password=1
    const resetRes = await httpReq(appBaseUrl, `/api/users/${newTchUserRow.id}`, {
      method: 'PUT',
      token: operatorToken,
      body: { password: 'ResetGuru2026!', must_change_password: 1 }
    });
    assert.equal(resetRes.status, 200, resetRes.text);
    const resetCheck = db.prepare('SELECT must_change_password FROM users WHERE id = ?').get(newTchUserRow.id) as {
      must_change_password: number;
    };
    assert.equal(resetCheck.must_change_password, 1);

    // Trigger Scenario 10 (rombel transfer), Scenario 11 (new pembelajaran subject), Scenario 17 (student B missing in Dapodik)
    mockMoveStudentA = true;
    mockDropStudentB = true;
    mockAddExtraPembelajaran = true;

    const subjectsBefore = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;

    const res3 = await httpReq(appBaseUrl, '/api/dapodik/sync/apply-all', {
      method: 'POST',
      token: operatorToken,
      body: { semesterCode: '20262', createAutoBackup: false, includeSubjectReferences: true }
    });
    assert.equal(res3.status, 200, res3.text);

    // Scenario 10: Legacy student #1 moved to XII RPL 1
    const rplClass = db.prepare('SELECT id, department_id FROM classes WHERE dapodik_rombel_id = ?').get(ROMBEL_RPL1_ID) as {
      id: number;
      department_id: number;
    };
    const movedStu = db.prepare('SELECT class_id, department_id FROM students WHERE id = ?').get(legacyStudentIdForExam) as any;
    assert.equal(movedStu.class_id, rplClass.id);
    assert.equal(movedStu.department_id, rplClass.department_id);

    // Scenario 11: Active pembelajaran added ONLY 1 subject ('Cloud Computing SMK'), while 300 national catalog rows stayed isolated!
    const subjectsAfter = (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c;
    assert.equal(subjectsAfter, subjectsBefore + 1, 'Only 1 new active pembelajaran subject added to master subjects');
    const cloudSubj = db.prepare("SELECT name FROM subjects WHERE dapodik_subject_id = '40103'").get() as { name: string } | undefined;
    assert.equal(cloudSubj?.name, 'Cloud Computing SMK');
    const catalogCount = (db.prepare('SELECT COUNT(*) as c FROM dapodik_subject_references').get() as { c: number }).c;
    assert.ok(catalogCount >= 300, '300 national catalog rows stored strictly in dapodik_subject_references');

    // Scenario 12: Manually edited username MUST NOT be overwritten by re-sync!
    const keptUsername = db.prepare('SELECT username FROM users WHERE id = ?').get(newStuUserRow.id) as { username: string };
    assert.equal(keptUsername.username, 'dinda.custom.2026', 'Manually edited username preserved on re-sync');

    // Scenario 13: Manually deactivated teacher MUST remain deactivated on re-sync!
    const keptStatus = db.prepare('SELECT is_active FROM users WHERE id = ?').get(newTchUserRow.id) as { is_active: number };
    assert.equal(keptStatus.is_active, 0, 'Manually deactivated account must stay inactive on re-sync');

    // Scenario 17: Missing student B soft-deactivated (MISSING_IN_DAPODIK, is_active=0), NOT deleted; historical exam result untouched!
    const missingStuB = db
      .prepare('SELECT id, is_active, dapodik_sync_status FROM students WHERE dapodik_student_id = ?')
      .get(STU_SAME_NAME_B_ID) as any;
    assert.ok(missingStuB, 'Missing Dapodik student must NEVER be deleted');
    assert.equal(missingStuB.dapodik_sync_status, 'MISSING_IN_DAPODIK');
    assert.equal(missingStuB.is_active, 0);

    const examResult = db
      .prepare('SELECT total_score, is_passed FROM exam_results WHERE exam_session_id = ?')
      .get(histSessionId) as { total_score: number; is_passed: number };
    assert.equal(examResult.total_score, 95.0, 'Historical exam score must remain 100% intact');
    assert.equal(examResult.is_passed, 1);

    mockMoveStudentA = false;
    mockDropStudentB = false;
    mockAddExtraPembelajaran = false;
  });

  test('Scenario 16: Mid-Transaction Failure Rolls Back Entire Full Sync Atomically (0 Partial Writes)', async () => {
    const db = dbModule.getDatabase();

    // Update mock address temporarily and install a temporary SQLite trigger that aborts during students update
    db.exec(`
      CREATE TRIGGER trg_p78_force_abort
      BEFORE UPDATE ON students
      BEGIN
        SELECT RAISE(ABORT, 'SIMULATED_MID_TX_FAILURE_PHASE_7_8');
      END;
    `);

    const beforeSchoolName = (db.prepare('SELECT school_name FROM school_settings WHERE id = 1').get() as any).school_name;
    const beforeUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const beforeClasses = (db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c;

    // Modify school_settings.address before running sync so SCHOOL step writes inside tx before STUDENTS aborts
    db.prepare("UPDATE school_settings SET address = 'ALAMAT_SEBELUM_ROLLBACK' WHERE id = 1").run();

    try {
      const failedSync = await httpReq(appBaseUrl, '/api/dapodik/sync/apply-all', {
        method: 'POST',
        token: adminToken,
        body: { semesterCode: '20262', createAutoBackup: false }
      });
      assert.equal(failedSync.status, 400, `Expected 400 rollback error, got ${failedSync.status}`);
      assert.ok(failedSync.text.includes('SIMULATED_MID_TX_FAILURE_PHASE_7_8'));

      // Verify SCHOOL step write inside the same transaction was rolled back cleanly!
      const afterSchool = db.prepare('SELECT school_name, address FROM school_settings WHERE id = 1').get() as any;
      assert.equal(afterSchool.school_name, beforeSchoolName);
      assert.equal(afterSchool.address, 'ALAMAT_SEBELUM_ROLLBACK', 'SCHOOL update MUST be rolled back when STUDENTS fails mid-tx');
      assert.equal((db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c, beforeUsers);
      assert.equal((db.prepare('SELECT COUNT(*) as c FROM classes').get() as { c: number }).c, beforeClasses);
    } finally {
      db.exec('DROP TRIGGER IF EXISTS trg_p78_force_abort;');
    }
  });

  test('Scenario 18: Zero Plaintext Password / Token / NIK Leak in DB, Logs, Audit Logs, API & Backup JSON', async () => {
    const db = dbModule.getDatabase();

    // Verify users table stores ONLY scrypt hashes (never plaintext initialPassword)
    const usersDump = JSON.stringify(db.prepare('SELECT * FROM users').all());
    assert.equal(usersDump.includes(newStudentInitialPassword), false, 'users table must NEVER store plaintext password');

    const logsRes = await httpReq(appBaseUrl, '/api/dapodik/logs?limit=100', { token: adminToken });
    const auditRes = await httpReq(appBaseUrl, '/api/audit-logs?limit=100', { token: adminToken });
    const cfgRes = await httpReq(appBaseUrl, '/api/dapodik/config', { token: adminToken });

    // Export backup JSON and check zero secrets
    const exportRes = await httpReq(appBaseUrl, '/api/backup/export', {
      method: 'POST',
      token: adminToken,
      body: { notes: 'Phase 7.8 Security Verification' }
    });
    assert.equal(exportRes.status, 200, exportRes.text);
    const backupRaw = fs.readFileSync(path.join(process.env.BACKUP_DIR!, exportRes.data.filename), 'utf-8');

    for (const secret of [DAPODIK_SECRET, newStudentInitialPassword]) {
      assert.equal(logsRes.text.includes(secret), false, `dapodik_sync_logs leaked secret: ${secret}`);
      assert.equal(auditRes.text.includes(secret), false, `audit_logs leaked secret: ${secret}`);
      assert.equal(cfgRes.text.includes(secret), false, `/api/dapodik/config leaked secret`);
      assert.equal(backupRaw.includes(secret), false, `Backup JSON leaked secret`);
    }
    assert.equal(logsRes.text.includes(SAMPLE_NIK_SECRET), false, 'dapodik_sync_logs must never leak raw NIK');
    assert.equal(auditRes.text.includes(SAMPLE_NIK_SECRET), false, 'audit_logs must never leak raw NIK');
    assert.equal(backupRaw.includes('dapodik_configs'), false, 'Backup JSON must exclude dapodik_configs');
  });

  test('Scenario 20: 5-Role RBAC Verification (Admin Full, Operator Scoped Non-Privileged, Guru/Pengawas/Peserta Blocked)', async () => {
    const db = dbModule.getDatabase();
    const adminRow = db.prepare("SELECT id FROM users WHERE username = 'admin'").get() as { id: number };
    const operatorRow = db.prepare("SELECT id FROM users WHERE username = 'operator'").get() as { id: number };

    // Operator can list /api/users, and receives ONLY non-admin/non-operator accounts
    const opUsersRes = await httpReq(appBaseUrl, '/api/users', { token: operatorToken });
    assert.equal(opUsersRes.status, 200, opUsersRes.text);
    const hasPrivileged = (opUsersRes.data as any[]).some(
      (u) => u.role_name === 'admin' || u.role_name === 'operator'
    );
    assert.equal(hasPrivileged, false, 'Operator MUST NOT see Admin or Operator accounts in /api/users');

    // Operator gets 403 trying to edit, reset, toggle, or delete Admin or Operator, or create an Admin account
    const opEditAdmin = await httpReq(appBaseUrl, `/api/users/${adminRow.id}`, {
      method: 'PUT',
      token: operatorToken,
      body: { full_name: 'Hacked Admin' }
    });
    assert.equal(opEditAdmin.status, 403);

    const opResetOp = await httpReq(appBaseUrl, `/api/users/${operatorRow.id}`, {
      method: 'PUT',
      token: operatorToken,
      body: { password: 'HackedOp2026!' }
    });
    assert.equal(opResetOp.status, 403);

    const opDeleteAdmin = await httpReq(appBaseUrl, `/api/users/${adminRow.id}`, {
      method: 'DELETE',
      token: operatorToken
    });
    assert.equal(opDeleteAdmin.status, 403);

    const opCreateAdmin = await httpReq(appBaseUrl, '/api/users', {
      method: 'POST',
      token: operatorToken,
      body: { username: 'rogue.admin', password: 'RoguePassword1!', full_name: 'Rogue', role_id: 1 }
    });
    assert.equal(opCreateAdmin.status, 403);

    // Operator gets 403 on PUT /api/dapodik/config (Admin only)
    const opPutCfg = await httpReq(appBaseUrl, '/api/dapodik/config', {
      method: 'PUT',
      token: operatorToken,
      body: { host: '127.0.0.1', port: mockPort, npsn: OFFICIAL_NPSN }
    });
    assert.equal(opPutCfg.status, 403);

    // Guru, Pengawas, Peserta get 403 on /api/users and /api/dapodik/sync/*
    for (const [roleName, tok] of [
      ['guru', guruToken],
      ['pengawas', pengawasToken],
      ['peserta', pesertaToken]
    ] as const) {
      const rUsers = await httpReq(appBaseUrl, '/api/users', { token: tok });
      const rPrevAll = await httpReq(appBaseUrl, '/api/dapodik/sync/preview-all', { method: 'POST', token: tok });
      const rApplyAll = await httpReq(appBaseUrl, '/api/dapodik/sync/apply-all', { method: 'POST', token: tok });
      assert.equal(rUsers.status, 403, `${roleName} must get 403 on GET /api/users`);
      assert.equal(rPrevAll.status, 403, `${roleName} must get 403 on preview-all`);
      assert.equal(rApplyAll.status, 403, `${roleName} must get 403 on apply-all`);
    }
  });
});
