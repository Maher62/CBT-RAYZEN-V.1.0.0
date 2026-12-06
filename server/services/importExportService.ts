import crypto from 'node:crypto';
import {
  getPreferredWorksheet,
  readSpreadsheetWorkbook,
  writeRowsToCsvBuffer,
  writeWorkbookToXlsxBuffer
} from './spreadsheetEngine.js';
import { Document, Paragraph, TextRun, HeadingLevel, AlignmentType, Packer } from 'docx';
import mammoth from 'mammoth';
import { getDatabase } from '../db/connection.js';
import { hashPassword } from './authService.js';
import {
  generateStrongInitialPassword,
  storeOneTimeCredentialBatch,
  OneTimeCredentialBatchMeta,
  ProvisionedCredentialRecord
} from './dapodikAccountProvisioner.js';
import { sanitizeSpreadsheetCell, sanitizeSpreadsheetRow } from './securityUtils.js';
import {
  getActiveInProgressSessionsCountForBank,
  getMonitoringDashboard,
  QuestionBankFilters,
  syncBankQuestionCountsAndStatus
} from './questionBankService.js';

export const MAX_STUDENT_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_STUDENT_IMPORT_ROWS = 2000;

export type StudentImportMode = 'CREATE_ONLY' | 'UPSERT_EXISTING';

export interface StudentImportPreviewRow {
  rowNum: number;
  nis: string;
  nisn: string;
  fullName: string;
  gender: 'L' | 'P';
  classInput: string;
  resolvedClassId: number | null;
  resolvedClassName: string | null;
  resolvedDepartmentId: number | null;
  username: string;
  existingStudentId: number | null;
  action: 'CREATE' | 'UPDATE' | 'SKIP' | 'ERROR';
  isValid: boolean;
  errors: string[];
}

export interface StudentImportPreviewResult {
  filename: string;
  mode: StudentImportMode;
  totalRows: number;
  validCount: number;
  createCount: number;
  updateCount: number;
  skipCount: number;
  errorCount: number;
  rows: StudentImportPreviewRow[];
}

export interface ImportResult {
  totalRows: number;
  imported: number;
  updated?: number;
  skipped: number;
  failed?: number;
  errors: string[];
  errorRows?: Array<{ rowNum: number; nis: string; fullName: string; classInput: string; username: string; error: string }>;
  credentialBatch?: OneTimeCredentialBatchMeta | null;
  idempotentReplay?: boolean;
}

const studentImportIdempotencyCache = new Map<string, { expiresAt: number; result: ImportResult }>();
const IMPORT_IDEMPOTENCY_TTL_MS = 15 * 60 * 1000;

export function clearStudentImportIdempotencyCacheForTest() {
  studentImportIdempotencyCache.clear();
}

export interface ParsedQuestionRow {
  rowNum: number;
  questionNumber: number;
  questionType: 1 | 2 | 3 | 4 | 5;
  typeName: string;
  stimulus?: string | null;
  questionText: string;
  options: Array<{ label: string; text: string }>;
  answerKey: string;
  discussion?: string | null;
  difficulty: number;
  points: number;
  isValid: boolean;
  errors: string[];
}

export interface QuestionImportPreview {
  filename: string;
  fileType: 'excel' | 'word';
  totalQuestions: number;
  validCount: number;
  invalidCount: number;
  questions: ParsedQuestionRow[];
}

export function generateStudentImportTemplate(): Buffer {
  const sampleRows = [
    {
      NIS: '20261001',
      NISN: '0091234561',
      NAMA: 'Raka Pratama Putra',
      JK: 'L',
      KELAS: 'XII-TKJ-1',
      USERNAME: 'raka.20261001'
    },
    {
      NIS: '20261002',
      NISN: '0091234562',
      NAMA: 'Nadia Kusuma Dewi',
      JK: 'P',
      KELAS: 'XII-RPL-1',
      USERNAME: 'nadia.20261002'
    }
  ];

  const guideRows = [
    { 'PANDUAN IMPORT DATA SISWA (AMAN & TERKONTROL)': '1. Dapodik tetap menjadi sumber utama jika integrasi Dapodik diaktifkan.' },
    { 'PANDUAN IMPORT DATA SISWA (AMAN & TERKONTROL)': '2. Kolom wajib: NIS, NAMA, dan KELAS (harus sesuai Kode atau Nama di master Kelas/Rombel).' },
    { 'PANDUAN IMPORT DATA SISWA (AMAN & TERKONTROL)': '3. Kolom JK diisi L (Laki-laki) atau P (Perempuan). Kolom NISN dan USERNAME bersifat opsional (jika USERNAME kosong, otomatis menggunakan NIS).' },
    { 'PANDUAN IMPORT DATA SISWA (AMAN & TERKONTROL)': '4. KEAMANAN AKUN: Jangan mengisi password statis. Sistem otomatis membuat kata sandi acak unik yang kuat dan mewajibkan siswa mengganti sandi saat login pertama (must_change_password).' },
    { 'PANDUAN IMPORT DATA SISWA (AMAN & TERKONTROL)': '5. Batas maksimal 2.000 baris per berkas (maks 5 MB). Baris dengan kelas tidak valid atau username milik guru/admin otomatis ditolak.' }
  ];

  return writeWorkbookToXlsxBuffer([
    { name: 'Template_Siswa', rows: sampleRows },
    { name: 'Petunjuk', rows: guideRows }
  ]);
}

export function previewStudentImportFromBuffer(
  fileBuffer: Buffer,
  filename: string = 'students.xlsx',
  mode: StudentImportMode = 'CREATE_ONLY'
): StudentImportPreviewResult {
  if (!fileBuffer || fileBuffer.length === 0) {
    throw new Error('Berkas import siswa kosong.');
  }
  if (fileBuffer.length > MAX_STUDENT_IMPORT_BYTES) {
    throw new Error(`Ukuran berkas melebihi batas maksimal ${Math.round(MAX_STUDENT_IMPORT_BYTES / (1024 * 1024))} MB.`);
  }

  const workbook = readSpreadsheetWorkbook(fileBuffer, {
    filename,
    allowCsv: true,
    maxBytes: MAX_STUDENT_IMPORT_BYTES
  });
  const worksheet = getPreferredWorksheet(workbook, 'Template_Siswa');
  const rawRows = worksheet.rows;

  if (rawRows.length === 0) {
    throw new Error('Tidak ditemukan baris data siswa pada berkas yang diunggah.');
  }
  if (rawRows.length > MAX_STUDENT_IMPORT_ROWS) {
    throw new Error(`Jumlah baris (${rawRows.length}) melebihi batas maksimal ${MAX_STUDENT_IMPORT_ROWS} siswa per impor.`);
  }

  const db = getDatabase();
  const findClassStmt = db.prepare(
    'SELECT id, code, name, department_id FROM classes WHERE LOWER(TRIM(code)) = LOWER(?) OR LOWER(TRIM(name)) = LOWER(?) LIMIT 1'
  );
  const findStudentByNisStmt = db.prepare('SELECT id, user_id, nis, nisn FROM students WHERE nis = ? LIMIT 1');
  const findStudentByNisnStmt = db.prepare('SELECT id, nis FROM students WHERE nisn = ? LIMIT 1');
  const findUserWithRoleStmt = db.prepare(`
    SELECT u.id, u.username, r.name as role_name, s.id as linked_student_id, s.nis as linked_student_nis
    FROM users u
    JOIN roles r ON r.id = u.role_id
    LEFT JOIN students s ON s.user_id = u.id
    WHERE LOWER(u.username) = LOWER(?)
    LIMIT 1
  `);

  const seenNis = new Map<string, number>();
  const seenNisn = new Map<string, number>();
  const seenUsername = new Map<string, number>();

  const rows: StudentImportPreviewRow[] = [];
  let createCount = 0;
  let updateCount = 0;
  let skipCount = 0;
  let errorCount = 0;

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    const rowNum = i + 2;
    const errors: string[] = [];

    const nis = String(row.NIS ?? row.nis ?? '').trim();
    const nisn = String(row.NISN ?? row.nisn ?? '').trim();
    const fullName = String(row.NAMA ?? row.nama ?? row['Nama Lengkap'] ?? row.full_name ?? '').trim();
    const classInput = String(row.KELAS ?? row.kelas ?? row['Kode Kelas'] ?? row.class_code ?? '').trim();
    const rawGender = String(row.GENDER ?? row.gender ?? row.JK ?? row.jk ?? row['Jenis Kelamin'] ?? 'L')
      .trim()
      .toUpperCase();
    const gender: 'L' | 'P' = rawGender === 'P' || rawGender === 'PEREMPUAN' ? 'P' : 'L';
    const rawUsername = String(row.USERNAME ?? row.username ?? '').trim();
    const username = (rawUsername || nis).toLowerCase();

    if (!nis) {
      errors.push('NIS wajib diisi.');
    } else if (!/^[A-Za-z0-9._-]{3,40}$/.test(nis)) {
      errors.push('Format NIS tidak valid (3–40 karakter alfanumerik).');
    } else if (seenNis.has(nis.toLowerCase())) {
      errors.push(`NIS "${nis}" duplikat di dalam berkas (sama dengan baris ${seenNis.get(nis.toLowerCase())}).`);
    } else {
      seenNis.set(nis.toLowerCase(), rowNum);
    }

    if (!fullName || fullName.length < 2) {
      errors.push('Nama Lengkap wajib diisi minimal 2 karakter.');
    } else if (/[<>]/.test(fullName)) {
      errors.push('Nama Lengkap tidak boleh mengandung karakter HTML (< atau >).');
    }

    if (nisn) {
      if (!/^[0-9]{8,20}$/.test(nisn)) {
        errors.push('Format NISN harus berupa 8–20 digit angka.');
      } else if (seenNisn.has(nisn)) {
        errors.push(`NISN "${nisn}" duplikat di dalam berkas (sama dengan baris ${seenNisn.get(nisn)}).`);
      } else {
        seenNisn.set(nisn, rowNum);
      }
    }

    if (rawGender && !['L', 'P', 'LAKI-LAKI', 'PEREMPUAN'].includes(rawGender)) {
      errors.push(`Jenis kelamin "${rawGender}" tidak dikenali (gunakan L atau P).`);
    }

    if (!username || !/^[a-z0-9._-]{3,40}$/.test(username)) {
      errors.push('Username harus 3–40 karakter (huruf, angka, titik, garis bawah, atau strip).');
    } else if (seenUsername.has(username)) {
      errors.push(`Username "${username}" duplikat di dalam berkas (sama dengan baris ${seenUsername.get(username)}).`);
    } else {
      seenUsername.set(username, rowNum);
    }

    // STRICT CLASS RESOLUTION — NEVER fallback to classId = 1 / departmentId = 1!
    let resolvedClassId: number | null = null;
    let resolvedClassName: string | null = null;
    let resolvedDepartmentId: number | null = null;
    if (!classInput) {
      errors.push('Kolom KELAS wajib diisi sesuai Kode/Nama di master Kelas/Rombel.');
    } else {
      const foundClass = findClassStmt.get(classInput, classInput) as
        | { id: number; code: string; name: string; department_id: number }
        | undefined;
      if (!foundClass) {
        errors.push(`Kelas "${classInput}" tidak ditemukan di master Kelas/Rombel (impor tidak boleh mengarahkan ke kelas default).`);
      } else {
        resolvedClassId = Number(foundClass.id);
        resolvedClassName = foundClass.name;
        resolvedDepartmentId = Number(foundClass.department_id);
      }
    }

    // Existing student check by NIS
    const existingStudent = nis
      ? (findStudentByNisStmt.get(nis) as { id: number; user_id: number; nis: string; nisn: string | null } | undefined)
      : undefined;

    // Duplicate NISN against ANOTHER student
    if (nisn) {
      const existingNisnOwner = findStudentByNisnStmt.get(nisn) as { id: number; nis: string } | undefined;
      if (existingNisnOwner && (!existingStudent || Number(existingNisnOwner.id) !== Number(existingStudent.id))) {
        errors.push(`NISN "${nisn}" sudah terdaftar pada siswa lain (NIS: ${existingNisnOwner.nis}).`);
      }
    }

    // ANTI ROLE-COLLISION & CROSS-STUDENT ACCOUNT HIJACKING CHECK
    if (username) {
      const existingUser = findUserWithRoleStmt.get(username) as
        | {
            id: number;
            username: string;
            role_name: string;
            linked_student_id: number | null;
            linked_student_nis: string | null;
          }
        | undefined;

      if (existingUser) {
        if (existingUser.role_name !== 'peserta') {
          errors.push(
            `KEAMANAN: Username "${username}" milik akun non-siswa (role: ${existingUser.role_name}). Dilarang menautkan siswa ke akun staf/administrator.`
          );
        } else if (
          existingUser.linked_student_id &&
          (!existingStudent || Number(existingUser.linked_student_id) !== Number(existingStudent.id))
        ) {
          errors.push(
            `Username "${username}" sudah terhubung dengan peserta didik lain (NIS: ${existingUser.linked_student_nis || existingUser.linked_student_id}).`
          );
        } else if (!existingStudent && existingUser.role_name === 'peserta' && !existingUser.linked_student_id) {
          errors.push(`Username "${username}" sudah ada di tabel akun tanpa profil siswa. Gunakan username unik baru.`);
        }
      }
    }

    let action: StudentImportPreviewRow['action'];
    if (errors.length > 0) {
      action = 'ERROR';
      errorCount++;
    } else if (existingStudent) {
      if (mode === 'UPSERT_EXISTING') {
        action = 'UPDATE';
        updateCount++;
      } else {
        action = 'SKIP';
        skipCount++;
      }
    } else {
      action = 'CREATE';
      createCount++;
    }

    rows.push({
      rowNum,
      nis,
      nisn,
      fullName,
      gender,
      classInput,
      resolvedClassId,
      resolvedClassName,
      resolvedDepartmentId,
      username,
      existingStudentId: existingStudent ? Number(existingStudent.id) : null,
      action,
      isValid: errors.length === 0,
      errors
    });
  }

  return {
    filename,
    mode,
    totalRows: rows.length,
    validCount: createCount + updateCount + skipCount,
    createCount,
    updateCount,
    skipCount,
    errorCount,
    rows
  };
}

export function commitStudentImport(
  preview: StudentImportPreviewResult,
  options: {
    mode?: StudentImportMode;
    idempotencyKey?: string;
    actorUserId?: number | null;
  } = {}
): ImportResult {
  const cleanIdemKey = options.idempotencyKey ? String(options.idempotencyKey).trim() : '';
  const now = Date.now();
  for (const [k, entry] of studentImportIdempotencyCache.entries()) {
    if (now > entry.expiresAt) studentImportIdempotencyCache.delete(k);
  }
  if (cleanIdemKey) {
    const cached = studentImportIdempotencyCache.get(cleanIdemKey);
    if (cached && now <= cached.expiresAt) {
      return { ...cached.result, idempotentReplay: true };
    }
  }

  const db = getDatabase();
  const mode = options.mode || preview.mode || 'CREATE_ONLY';
  const pesertaRole = db.prepare("SELECT id FROM roles WHERE name = 'peserta' LIMIT 1").get() as
    | { id: number }
    | undefined;
  if (!pesertaRole) {
    throw new Error('Role peserta tidak ditemukan di database.');
  }

  const findClassStmt = db.prepare(
    'SELECT id, name, department_id FROM classes WHERE id = ? LIMIT 1'
  );
  const findStudentByNisStmt = db.prepare('SELECT id, user_id FROM students WHERE nis = ? LIMIT 1');
  const findUserWithRoleStmt = db.prepare(`
    SELECT u.id, r.name as role_name, s.id as linked_student_id
    FROM users u JOIN roles r ON r.id = u.role_id
    LEFT JOIN students s ON s.user_id = u.id
    WHERE LOWER(u.username) = LOWER(?) LIMIT 1
  `);
  const insertUserStmt = db.prepare(`
    INSERT INTO users (username, password_hash, salt, full_name, role_id, is_active, must_change_password, account_source)
    VALUES (?, ?, ?, ?, ?, 1, 1, 'IMPORT_EXCEL')
  `);
  const insertStudentStmt = db.prepare(`
    INSERT INTO students (user_id, class_id, department_id, nis, nisn, full_name, gender, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const updateStudentStmt = db.prepare(`
    UPDATE students
    SET class_id = ?, department_id = ?, nisn = ?, full_name = ?, gender = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);
  const updateUserFullNameStmt = db.prepare(
    'UPDATE users SET full_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
  );

  let imported = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  const errors: string[] = [];
  const errorRows: Array<{ rowNum: number; nis: string; fullName: string; classInput: string; username: string; error: string }> = [];
  const provisionedCredentials: ProvisionedCredentialRecord[] = [];

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const row of preview.rows) {
      if (!row.isValid || row.action === 'ERROR') {
        const msg = `Baris ${row.rowNum}: ${row.errors.join(' ')}`;
        errors.push(msg);
        errorRows.push({
          rowNum: row.rowNum,
          nis: row.nis,
          fullName: row.fullName,
          classInput: row.classInput,
          username: row.username,
          error: row.errors.join(' ')
        });
        failed++;
        continue;
      }

      // Re-verify class inside transaction
      const cls = row.resolvedClassId
        ? (findClassStmt.get(row.resolvedClassId) as { id: number; name: string; department_id: number } | undefined)
        : undefined;
      if (!cls) {
        const errText = `Kelas "${row.classInput}" tidak lagi tersedia saat penyimpanan.`;
        errors.push(`Baris ${row.rowNum}: ${errText}`);
        errorRows.push({
          rowNum: row.rowNum,
          nis: row.nis,
          fullName: row.fullName,
          classInput: row.classInput,
          username: row.username,
          error: errText
        });
        failed++;
        continue;
      }

      const existingStudent = findStudentByNisStmt.get(row.nis) as { id: number; user_id: number } | undefined;
      if (existingStudent) {
        if (mode === 'UPSERT_EXISTING') {
          updateStudentStmt.run(cls.id, cls.department_id, row.nisn || null, row.fullName, row.gender, existingStudent.id);
          updateUserFullNameStmt.run(row.fullName, existingStudent.user_id);
          updated++;
        } else {
          skipped++;
        }
        continue;
      }

      // Re-verify username role safety inside transaction
      const existingUser = findUserWithRoleStmt.get(row.username) as
        | { id: number; role_name: string; linked_student_id: number | null }
        | undefined;
      if (existingUser) {
        const errText =
          existingUser.role_name !== 'peserta'
            ? `Username "${row.username}" milik akun ${existingUser.role_name}. Diblokir.`
            : `Username "${row.username}" sudah digunakan.`;
        errors.push(`Baris ${row.rowNum}: ${errText}`);
        errorRows.push({
          rowNum: row.rowNum,
          nis: row.nis,
          fullName: row.fullName,
          classInput: row.classInput,
          username: row.username,
          error: errText
        });
        failed++;
        continue;
      }

      // Generate unique cryptographic random password (never static default!) + must_change_password = 1
      const initialPassword = generateStrongInitialPassword(12);
      const { hash, salt } = hashPassword(initialPassword);
      const userRes = insertUserStmt.run(row.username, hash, salt, row.fullName, pesertaRole.id);
      const userId = Number(userRes.lastInsertRowid);

      insertStudentStmt.run(userId, cls.id, cls.department_id, row.nis, row.nisn || null, row.fullName, row.gender);
      imported++;

      provisionedCredentials.push({
        userId,
        role: 'peserta',
        username: row.username,
        fullName: row.fullName,
        secondaryIdentifier: row.nisn || row.nis,
        className: cls.name,
        initialPassword
      });
    }

    db.exec('COMMIT;');
  } catch (err: unknown) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const credentialBatch = storeOneTimeCredentialBatch(provisionedCredentials, options.actorUserId ?? null);

  const result: ImportResult = {
    totalRows: preview.totalRows,
    imported,
    updated,
    skipped,
    failed,
    errors,
    errorRows,
    credentialBatch
  };

  if (cleanIdemKey) {
    studentImportIdempotencyCache.set(cleanIdemKey, {
      expiresAt: Date.now() + IMPORT_IDEMPOTENCY_TTL_MS,
      result
    });
  }

  return result;
}

export function importStudentsFromBuffer(
  fileBuffer: Buffer,
  options: {
    filename?: string;
    mode?: StudentImportMode;
    idempotencyKey?: string;
    actorUserId?: number | null;
  } = {}
): ImportResult {
  const mode = options.mode || 'CREATE_ONLY';
  const preview = previewStudentImportFromBuffer(fileBuffer, options.filename || 'students.xlsx', mode);
  return commitStudentImport(preview, {
    mode,
    idempotencyKey: options.idempotencyKey,
    actorUserId: options.actorUserId
  });
}

export function formatStudentImportErrorsCsv(
  errorRows: Array<{ rowNum: number; nis: string; fullName: string; classInput: string; username: string; error: string }>
): string {
  const esc = (v: unknown) => {
    const safe = String(sanitizeSpreadsheetCell(v));
    if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
    return safe;
  };
  const header = ['Baris', 'NIS', 'Nama Lengkap', 'Kelas', 'Username', 'Alasan Penolakan'];
  const lines = [header.join(',')];
  for (const r of errorRows) {
    lines.push([r.rowNum, esc(r.nis), esc(r.fullName), esc(r.classInput), esc(r.username), esc(r.error)].join(','));
  }
  return lines.join('\n');
}

export function exportStudentsToBuffer(format: 'xlsx' | 'csv' = 'xlsx'): Buffer {
  const db = getDatabase();
  const students = db
    .prepare(`
      SELECT s.nis, s.nisn, s.full_name, s.gender, c.name as class_name, c.code as class_code,
             d.name as department_name, u.username
      FROM students s
      JOIN classes c ON c.id = s.class_id
      JOIN departments d ON d.id = c.department_id
      JOIN users u ON u.id = s.user_id
      ORDER BY c.name ASC, s.full_name ASC
    `)
    .all() as Array<{
      nis: string;
      nisn: string | null;
      full_name: string;
      gender: string;
      class_name: string;
      class_code: string;
      department_name: string;
      username: string;
    }>;

  const exportData = students.map((s, idx) =>
    sanitizeSpreadsheetRow({
      No: idx + 1,
      NIS: s.nis,
      NISN: s.nisn || '-',
      'Nama Lengkap': s.full_name,
      'Jenis Kelamin': s.gender,
      Kelas: s.class_name,
      'Kode Kelas': s.class_code,
      Jurusan: s.department_name,
      Username: s.username
    })
  );

  if (format === 'csv') {
    return writeRowsToCsvBuffer(exportData);
  }

  return writeWorkbookToXlsxBuffer([
    { name: 'Data Peserta TKA', rows: exportData }
  ]);
}

export function generateQuestionBankExcelTemplate(): Buffer {
  const exampleData = [
    {
      NO: 1,
      TIPE_SOAL: 1,
      STIMULUS: 'Topologi jaringan lokal LAN pada ruang laboratorium komputer sekolah.',
      PERTANYAAN: 'Perangkat jaringan manakah yang beroperasi pada OSI Layer 2 dan bertugas meneruskan frame berdasarkan MAC Address?',
      OPSI_A: 'Switch Unmanaged / Managed',
      OPSI_B: 'Router Gateway',
      OPSI_C: 'Hub Tradisional',
      OPSI_D: 'Repeater Pasif',
      OPSI_E: 'Modem Dial-up',
      KUNCI_JAWABAN: 'A',
      PEMBAHASAN: 'Switch bekerja pada Data Link Layer (Layer 2) menggunakan tabel CAM/MAC Address untuk meneruskan frame ke port tujuan.',
      TINGKAT_KESUKARAN: 2,
      BOBOT_NILAI: 1.0
    },
    {
      NO: 2,
      TIPE_SOAL: 2,
      STIMULUS: 'Konfigurasi keamanan jaringan nirkabel (Wireless Security) standar WPA.',
      PERTANYAAN: 'Protokol enkripsi Wi-Fi manakah yang direkomendasikan dan memenuhi standar keamanan modern? (Pilih semua yang benar)',
      OPSI_A: 'WPA2-Enterprise',
      OPSI_B: 'WEP 64-bit',
      OPSI_C: 'WPA3-Personal',
      OPSI_D: 'Open System tanpa kata sandi',
      OPSI_E: 'WPA-TKIP',
      KUNCI_JAWABAN: 'A, C',
      PEMBAHASAN: 'WPA2-Enterprise dan WPA3-Personal adalah standar enkripsi kuat (AES-CCMP / GCMP). WEP dan TKIP sudah usang dan rentan.',
      TINGKAT_KESUKARAN: 2,
      BOBOT_NILAI: 2.0
    },
    {
      NO: 3,
      TIPE_SOAL: 3,
      STIMULUS: 'Pemetaan nomor port standar protokol jaringan internet.',
      PERTANYAAN: 'Pasangkan protokol jaringan berikut dengan nomor port default yang bersesuaian!',
      OPSI_A: 'HTTP -> Port 80',
      OPSI_B: 'HTTPS -> Port 443',
      OPSI_C: 'SSH -> Port 22',
      OPSI_D: 'DNS -> Port 53',
      OPSI_E: 'FTP -> Port 21',
      KUNCI_JAWABAN: '1-A, 2-B, 3-C, 4-D, 5-E',
      PEMBAHASAN: 'HTTP (80), HTTPS (443), SSH (22), DNS (53), FTP (21).',
      TINGKAT_KESUKARAN: 3,
      BOBOT_NILAI: 2.0
    },
    {
      NO: 4,
      TIPE_SOAL: 4,
      STIMULUS: 'Layanan server web berbasis sistem operasi Linux Ubuntu Server.',
      PERTANYAAN: 'Perintah CLI Linux apa yang digunakan untuk mengecek port yang sedang listening beserta nomor PID proses layanannya?',
      OPSI_A: '',
      OPSI_B: '',
      OPSI_C: '',
      OPSI_D: '',
      OPSI_E: '',
      KUNCI_JAWABAN: 'netstat -tulpn',
      PEMBAHASAN: 'Perintah netstat -tulpn atau ss -tulpn menampilkan socket TCP/UDP listening beserta PID program.',
      TINGKAT_KESUKARAN: 2,
      BOBOT_NILAI: 1.5
    },
    {
      NO: 5,
      TIPE_SOAL: 5,
      STIMULUS: 'Ketahanan sistem CBT LAN terhadap insiden pemadaman listrik secara mendadak.',
      PERTANYAAN: 'Jelaskan 3 tahapan utama dalam prosedur backup dan restore database sistem CBT agar data ujian peserta didik tidak hilang saat pemadaman listrik!',
      OPSI_A: '',
      OPSI_B: '',
      OPSI_C: '',
      OPSI_D: '',
      OPSI_E: '',
      KUNCI_JAWABAN: 'Rubrik: 1. Mekanisme WAL mode dan auto-backup (30%), 2. Validasi checksum berkas (30%), 3. Prosedur pemulihan ACID rollback (40%)',
      PEMBAHASAN: 'Uraian mencakup penjadwalan berkala, pengecekan keaslian data, dan tata cara recovery.',
      TINGKAT_KESUKARAN: 3,
      BOBOT_NILAI: 3.0
    }
  ];

  const guideData = [
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '1. FORMAT KOLOM' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': 'NO: Nomor urut butir soal (1, 2, 3, dst).' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': 'TIPE_SOAL: Angka 1 sampai 5 sesuai tipe asesmen:' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - 1 = Pilihan Ganda (PG Tunggal)' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - 2 = Pilihan Ganda Kompleks (PGK - multi jawaban benar)' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - 3 = Menjodohkan (Matching Premis & Respon)' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - 4 = Isian Singkat' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - 5 = Esai / Uraian Bebas' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': 'STIMULUS: Teks bacaan, tabel, atau pengantar soal (opsional).' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': 'PERTANYAAN: Teks pertanyaan utama butir soal (wajib diisi).' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': 'OPSI_A s/d OPSI_E: Pilihan jawaban untuk tipe 1 dan 2. Kosongkan untuk tipe 4 dan 5.' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': 'KUNCI_JAWABAN:' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - Untuk PG (Tipe 1): Satu huruf kapital (contoh: A atau B atau C).' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - Untuk PGK (Tipe 2): Beberapa huruf dipisahkan koma (contoh: A, C atau B, D, E).' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - Untuk Menjodohkan (Tipe 3): Pasangan nomor-huruf (contoh: 1-A, 2-B, 3-C).' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - Untuk Isian Singkat (Tipe 4): Kata kunci atau angka tepat.' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': '   - Untuk Esai (Tipe 5): Kriteria rubrik penilaian guru.' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': 'TINGKAT_KESUKARAN: 1 = Mudah, 2 = Sedang, 3 = Sukar.' },
    { 'PANDUAN PENGISIAN TEMPLATE BANK SOAL CBT RAYZEN': 'BOBOT_NILAI: Poin bobot per butir soal (misal: 1.0, 2.0, 3.0).' }
  ];

  return writeWorkbookToXlsxBuffer([
    { name: 'Format_Soal_TKA', rows: exampleData },
    { name: 'Petunjuk_Pengisian', rows: guideData }
  ]);
}

export async function generateQuestionBankWordTemplate(): Promise<Buffer> {
  let headerSchoolName = 'CBT RAYZEN — SATUAN PENDIDIKAN';
  try {
    const db = getDatabase();
    const row = db.prepare('SELECT school_name FROM school_settings WHERE id = 1').get() as
      | { school_name?: string }
      | undefined;
    if (row?.school_name && row.school_name.trim()) {
      headerSchoolName = row.school_name.trim().toUpperCase();
    }
  } catch {
    // Use neutral fallback if database is not initialized
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            text: headerSchoolName,
            heading: HeadingLevel.TITLE,
            alignment: AlignmentType.CENTER
          }),
          new Paragraph({
            text: 'TEMPLATE FORMAT BUTIR SOAL ASESMEN CBT RAYZEN (5 TIPE SOAL)',
            heading: HeadingLevel.HEADING_2,
            alignment: AlignmentType.CENTER
          }),
          new Paragraph({
            text: 'Petunjuk Penulisan Soal Word:',
            heading: HeadingLevel.HEADING_3
          }),
          new Paragraph({
            children: [
              new TextRun('1. Gunakan penanda '),
              new TextRun({ text: '=== SOAL [Nomor] ===', bold: true }),
              new TextRun(' untuk setiap nomor butir soal.\n'),
              new TextRun('2. Tentukan '),
              new TextRun({ text: 'TIPE: [1/2/3/4/5]', bold: true }),
              new TextRun(' (1=Pilihan Ganda, 2=Pilihan Ganda Kompleks, 3=Menjodohkan, 4=Isian Singkat, 5=Esai/Uraian).\n'),
              new TextRun('3. Tentukan '),
              new TextRun({ text: 'KESUKARAN: [1/2/3]', bold: true }),
              new TextRun(' (1=Mudah, 2=Sedang, 3=Sukar) dan '),
              new TextRun({ text: 'BOBOT: [angka]', bold: true }),
              new TextRun('.\n'),
              new TextRun('4. Masukkan stimulus (opsional) pada '),
              new TextRun({ text: 'STIMULUS: [teks]', bold: true }),
              new TextRun(' dan teks pertanyaan pada '),
              new TextRun({ text: 'SOAL: [teks pertanyaan]', bold: true }),
              new TextRun('.\n'),
              new TextRun('5. Untuk PG & PGK, tuliskan opsi '),
              new TextRun({ text: 'A: ... E: ...', bold: true }),
              new TextRun(' dan kunci pada '),
              new TextRun({ text: 'KUNCI: ...', bold: true }),
              new TextRun(' (Untuk PGK pisahkan dengan koma, contoh: A, C).\n')
            ]
          }),
          new Paragraph({ text: '---------------------------------------------------------------------------------' }),
          // Example 1: PG
          new Paragraph({ text: '=== SOAL 1 ===', heading: HeadingLevel.HEADING_3 }),
          new Paragraph({ text: 'TIPE: 1' }),
          new Paragraph({ text: 'KESUKARAN: 2' }),
          new Paragraph({ text: 'BOBOT: 1.0' }),
          new Paragraph({ text: 'STIMULUS: Topologi jaringan lokal LAN pada ruang laboratorium komputer sekolah.' }),
          new Paragraph({ text: 'SOAL: Perangkat jaringan manakah yang beroperasi pada OSI Layer 2 dan bertugas meneruskan frame berdasarkan MAC Address?' }),
          new Paragraph({ text: 'A: Switch Unmanaged / Managed' }),
          new Paragraph({ text: 'B: Router Gateway' }),
          new Paragraph({ text: 'C: Hub Tradisional' }),
          new Paragraph({ text: 'D: Repeater Pasif' }),
          new Paragraph({ text: 'E: Modem Dial-up' }),
          new Paragraph({ text: 'KUNCI: A' }),
          new Paragraph({ text: 'PEMBAHASAN: Switch bekerja pada Data Link Layer (Layer 2) menggunakan tabel CAM/MAC Address untuk meneruskan frame ke port tujuan.' }),
          new Paragraph({ text: '---------------------------------------------------------------------------------' }),
          // Example 2: PGK
          new Paragraph({ text: '=== SOAL 2 ===', heading: HeadingLevel.HEADING_3 }),
          new Paragraph({ text: 'TIPE: 2' }),
          new Paragraph({ text: 'KESUKARAN: 2' }),
          new Paragraph({ text: 'BOBOT: 2.0' }),
          new Paragraph({ text: 'STIMULUS: Konfigurasi keamanan jaringan nirkabel (Wireless Security) standar WPA.' }),
          new Paragraph({ text: 'SOAL: Protokol enkripsi Wi-Fi manakah yang direkomendasikan dan memenuhi standar keamanan modern? (Pilih semua yang benar)' }),
          new Paragraph({ text: 'A: WPA2-Enterprise' }),
          new Paragraph({ text: 'B: WEP 64-bit' }),
          new Paragraph({ text: 'C: WPA3-Personal' }),
          new Paragraph({ text: 'D: Open System tanpa kata sandi' }),
          new Paragraph({ text: 'E: WPA-TKIP' }),
          new Paragraph({ text: 'KUNCI: A, C' }),
          new Paragraph({ text: 'PEMBAHASAN: WPA2-Enterprise dan WPA3-Personal adalah standar enkripsi kuat (AES-CCMP / GCMP). WEP dan TKIP sudah usang dan rentan.' }),
          new Paragraph({ text: '---------------------------------------------------------------------------------' }),
          // Example 3: Matching
          new Paragraph({ text: '=== SOAL 3 ===', heading: HeadingLevel.HEADING_3 }),
          new Paragraph({ text: 'TIPE: 3' }),
          new Paragraph({ text: 'KESUKARAN: 3' }),
          new Paragraph({ text: 'BOBOT: 2.0' }),
          new Paragraph({ text: 'STIMULUS: Pemetaan nomor port standar protokol jaringan internet.' }),
          new Paragraph({ text: 'SOAL: Pasangkan protokol jaringan berikut dengan nomor port default yang bersesuaian!' }),
          new Paragraph({ text: 'A: HTTP -> Port 80' }),
          new Paragraph({ text: 'B: HTTPS -> Port 443' }),
          new Paragraph({ text: 'C: SSH -> Port 22' }),
          new Paragraph({ text: 'D: DNS -> Port 53' }),
          new Paragraph({ text: 'E: FTP -> Port 21' }),
          new Paragraph({ text: 'KUNCI: 1-A, 2-B, 3-C, 4-D, 5-E' }),
          new Paragraph({ text: 'PEMBAHASAN: HTTP (80), HTTPS (443), SSH (22), DNS (53), FTP (21).' }),
          new Paragraph({ text: '---------------------------------------------------------------------------------' }),
          // Example 4: Isian Singkat
          new Paragraph({ text: '=== SOAL 4 ===', heading: HeadingLevel.HEADING_3 }),
          new Paragraph({ text: 'TIPE: 4' }),
          new Paragraph({ text: 'KESUKARAN: 2' }),
          new Paragraph({ text: 'BOBOT: 1.5' }),
          new Paragraph({ text: 'STIMULUS: Layanan server web berbasis sistem operasi Linux Ubuntu Server.' }),
          new Paragraph({ text: 'SOAL: Perintah CLI Linux apa yang digunakan untuk mengecek port yang sedang listening beserta nomor PID proses layanannya?' }),
          new Paragraph({ text: 'KUNCI: netstat -tulpn' }),
          new Paragraph({ text: 'PEMBAHASAN: Perintah netstat -tulpn atau ss -tulpn menampilkan socket TCP/UDP listening beserta PID program.' }),
          new Paragraph({ text: '---------------------------------------------------------------------------------' }),
          // Example 5: Esai
          new Paragraph({ text: '=== SOAL 5 ===', heading: HeadingLevel.HEADING_3 }),
          new Paragraph({ text: 'TIPE: 5' }),
          new Paragraph({ text: 'KESUKARAN: 3' }),
          new Paragraph({ text: 'BOBOT: 3.0' }),
          new Paragraph({ text: 'STIMULUS: Ketahanan sistem CBT LAN terhadap insiden pemadaman listrik secara mendadak.' }),
          new Paragraph({ text: 'SOAL: Jelaskan 3 tahapan utama dalam prosedur backup dan restore database sistem CBT agar data ujian peserta didik tidak hilang saat pemadaman listrik!' }),
          new Paragraph({ text: 'KUNCI: Rubrik Penilaian: 1. Mekanisme WAL mode dan auto-backup (30%), 2. Validasi checksum berkas (30%), 3. Prosedur pemulihan ACID rollback (40%)' }),
          new Paragraph({ text: 'PEMBAHASAN: Uraian mencakup penjadwalan berkala, pengecekan keaslian data, dan tata cara recovery.' })
        ]
      }
    ]
  });

  const buffer = await Packer.toBuffer(doc);
  return buffer;
}

export function parseQuestionsFromExcelBuffer(
  fileBuffer: Buffer,
  filename?: string
): QuestionImportPreview {
  const workbook = readSpreadsheetWorkbook(fileBuffer, {
    filename,
    allowCsv: false
  });
  const worksheet = getPreferredWorksheet(workbook, 'Format_Soal_TKA');
  const rows = worksheet.rows;

  const parsedQuestions: ParsedQuestionRow[] = [];

  const typeNames: Record<number, string> = {
    1: 'Pilihan Ganda',
    2: 'Pilihan Ganda Kompleks',
    3: 'Menjodohkan',
    4: 'Isian Singkat',
    5: 'Esai / Uraian'
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2;

    const rawType = row.TIPE_SOAL || row.TIPE || row.question_type || row.JENIS_SOAL || 1;
    let questionType: 1 | 2 | 3 | 4 | 5 = 1;
    const numType = Number(rawType);
    if ([1, 2, 3, 4, 5].includes(numType)) {
      questionType = numType as any;
    } else if (typeof rawType === 'string') {
      if (/kompleks/i.test(rawType)) questionType = 2;
      else if (/jodoh|matching/i.test(rawType)) questionType = 3;
      else if (/isian/i.test(rawType)) questionType = 4;
      else if (/esai|uraian/i.test(rawType)) questionType = 5;
    }

    const stimulus = row.STIMULUS || row.stimulus ? String(row.STIMULUS || row.stimulus).trim() : null;
    const questionText = String(row.PERTANYAAN || row.SOAL || row.question_text || '').trim();

    const optionsMap: Record<string, string> = {
      A: String(row.OPSI_A || row.opsi_a || row.A || '').trim(),
      B: String(row.OPSI_B || row.opsi_b || row.B || '').trim(),
      C: String(row.OPSI_C || row.opsi_c || row.C || '').trim(),
      D: String(row.OPSI_D || row.opsi_d || row.D || '').trim(),
      E: String(row.OPSI_E || row.opsi_e || row.E || '').trim()
    };

    let answerKey = String(row.KUNCI_JAWABAN || row.KUNCI || row.answer_key || '').trim();
    if (!answerKey && questionType === 5) {
      answerKey = 'Rubrik Penilaian Pengajar';
    }
    const discussion = row.PEMBAHASAN || row.pembahasan || row.discussion ? String(row.PEMBAHASAN || row.pembahasan || row.discussion).trim() : null;

    const rawDifficulty = Number(row.TINGKAT_KESUKARAN || row.KESUKARAN || row.difficulty || 2);
    const difficulty = [1, 2, 3].includes(rawDifficulty) ? rawDifficulty : 2;

    const rawPoints = Number(row.BOBOT_NILAI || row.BOBOT || row.points || 1.0);
    const points = !isNaN(rawPoints) && rawPoints > 0 ? rawPoints : 1.0;

    const errors: string[] = [];
    if (!questionText) {
      errors.push('Teks pertanyaan/soal tidak boleh kosong.');
    }
    if (!answerKey) {
      errors.push('Kunci jawaban wajib diisi.');
    }
    if ((questionType === 1 || questionType === 2) && (!optionsMap.A || !optionsMap.B || !optionsMap.C)) {
      errors.push('Pilihan jawaban A, B, dan C wajib diisi untuk Pilihan Ganda.');
    }

    parsedQuestions.push({
      rowNum,
      questionNumber: i + 1,
      questionType,
      typeName: typeNames[questionType] || 'Pilihan Ganda',
      stimulus,
      questionText,
      options: [
        { label: 'A', text: optionsMap.A },
        { label: 'B', text: optionsMap.B },
        { label: 'C', text: optionsMap.C },
        { label: 'D', text: optionsMap.D },
        { label: 'E', text: optionsMap.E }
      ].filter((o) => Boolean(o.text)),
      answerKey,
      discussion,
      difficulty,
      points,
      isValid: errors.length === 0,
      errors
    });
  }

  const validCount = parsedQuestions.filter((q) => q.isValid).length;
  return {
    filename: 'Data_Soal.xlsx',
    fileType: 'excel',
    totalQuestions: parsedQuestions.length,
    validCount,
    invalidCount: parsedQuestions.length - validCount,
    questions: parsedQuestions
  };
}

export async function parseQuestionsFromWordBuffer(fileBuffer: Buffer): Promise<QuestionImportPreview> {
  const result = await mammoth.extractRawText({ buffer: fileBuffer });
  const rawText = result.value || '';

  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const blocks: string[][] = [];
  let currentBlock: string[] = [];

  for (const line of lines) {
    if (/^(===|\*\*\*|\[)?\s*SOAL\s*\d+/i.test(line)) {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
        currentBlock = [];
      }
    }
    if (currentBlock.length > 0 || /^(===|\*\*\*|\[)?\s*SOAL\s*\d+/i.test(line)) {
      currentBlock.push(line);
    }
  }
  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  const parsedQuestions: ParsedQuestionRow[] = [];

  const typeNames: Record<number, string> = {
    1: 'Pilihan Ganda',
    2: 'Pilihan Ganda Kompleks',
    3: 'Menjodohkan',
    4: 'Isian Singkat',
    5: 'Esai / Uraian'
  };

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const rowNum = i + 1;

    let questionType: 1 | 2 | 3 | 4 | 5 = 1;
    let stimulus: string | null = null;
    let questionText = '';
    const optionsMap: Record<string, string> = { A: '', B: '', C: '', D: '', E: '' };
    let answerKey = '';
    let discussion: string | null = null;
    let difficulty = 2;
    let points = 1.0;

    for (const line of block) {
      if (/^TIPE\s*:\s*/i.test(line)) {
        const val = line.replace(/^TIPE\s*:\s*/i, '').trim();
        const num = parseInt(val, 10);
        if ([1, 2, 3, 4, 5].includes(num)) {
          questionType = num as any;
        } else if (/kompleks/i.test(val)) questionType = 2;
        else if (/jodoh|matching/i.test(val)) questionType = 3;
        else if (/isian/i.test(val)) questionType = 4;
        else if (/esai|uraian/i.test(val)) questionType = 5;
      } else if (/^KESUKARAN\s*:\s*/i.test(line) || /^TINGKAT\s*:\s*/i.test(line)) {
        const val = line.replace(/^(KESUKARAN|TINGKAT)\s*:\s*/i, '').trim();
        const num = parseInt(val, 10);
        if ([1, 2, 3].includes(num)) difficulty = num;
        else if (/mudah/i.test(val)) difficulty = 1;
        else if (/sedang/i.test(val)) difficulty = 2;
        else if (/sukar|sulit/i.test(val)) difficulty = 3;
      } else if (/^BOBOT\s*:\s*/i.test(line)) {
        const val = parseFloat(line.replace(/^BOBOT\s*:\s*/i, '').trim());
        if (!isNaN(val) && val > 0) points = val;
      } else if (/^STIMULUS\s*:\s*/i.test(line)) {
        stimulus = line.replace(/^STIMULUS\s*:\s*/i, '').trim();
      } else if (/^(SOAL|PERTANYAAN)\s*:\s*/i.test(line)) {
        questionText = line.replace(/^(SOAL|PERTANYAAN)\s*:\s*/i, '').trim();
      } else if (/^A\s*[:.)]\s*/i.test(line) || /^OPSI_?A\s*[:.]\s*/i.test(line)) {
        optionsMap.A = line.replace(/^([A]|OPSI_?A)\s*[:.)]\s*/i, '').trim();
      } else if (/^B\s*[:.)]\s*/i.test(line) || /^OPSI_?B\s*[:.]\s*/i.test(line)) {
        optionsMap.B = line.replace(/^([B]|OPSI_?B)\s*[:.)]\s*/i, '').trim();
      } else if (/^C\s*[:.)]\s*/i.test(line) || /^OPSI_?C\s*[:.]\s*/i.test(line)) {
        optionsMap.C = line.replace(/^([C]|OPSI_?C)\s*[:.)]\s*/i, '').trim();
      } else if (/^D\s*[:.)]\s*/i.test(line) || /^OPSI_?D\s*[:.]\s*/i.test(line)) {
        optionsMap.D = line.replace(/^([D]|OPSI_?D)\s*[:.)]\s*/i, '').trim();
      } else if (/^E\s*[:.)]\s*/i.test(line) || /^OPSI_?E\s*[:.]\s*/i.test(line)) {
        optionsMap.E = line.replace(/^([E]|OPSI_?E)\s*[:.)]\s*/i, '').trim();
      } else if (/^KUNCI\s*:\s*/i.test(line) || /^KUNCI_?JAWABAN\s*:\s*/i.test(line)) {
        answerKey = line.replace(/^(KUNCI|KUNCI_?JAWABAN)\s*:\s*/i, '').trim();
      } else if (/^PEMBAHASAN\s*:\s*/i.test(line)) {
        discussion = line.replace(/^PEMBAHASAN\s*:\s*/i, '').trim();
      }
    }

    if (!answerKey && questionType === 5) {
      answerKey = 'Rubrik Penilaian Pengajar';
    }

    const errors: string[] = [];
    if (!questionText) {
      errors.push('Teks pertanyaan/soal tidak boleh kosong.');
    }
    if (!answerKey) {
      errors.push('Kunci jawaban wajib diisi.');
    }
    if ((questionType === 1 || questionType === 2) && (!optionsMap.A || !optionsMap.B || !optionsMap.C)) {
      errors.push('Pilihan jawaban A, B, dan C wajib diisi untuk Pilihan Ganda.');
    }

    parsedQuestions.push({
      rowNum,
      questionNumber: rowNum,
      questionType,
      typeName: typeNames[questionType] || 'Pilihan Ganda',
      stimulus,
      questionText,
      options: [
        { label: 'A', text: optionsMap.A },
        { label: 'B', text: optionsMap.B },
        { label: 'C', text: optionsMap.C },
        { label: 'D', text: optionsMap.D },
        { label: 'E', text: optionsMap.E }
      ].filter((o) => Boolean(o.text)),
      answerKey,
      discussion,
      difficulty,
      points,
      isValid: errors.length === 0,
      errors
    });
  }

  const validCount = parsedQuestions.filter((q) => q.isValid).length;
  return {
    filename: 'Dokumen_Soal.docx',
    fileType: 'word',
    totalQuestions: parsedQuestions.length,
    validCount,
    invalidCount: parsedQuestions.length - validCount,
    questions: parsedQuestions
  };
}

export async function previewQuestionImport(fileBuffer: Buffer, filename: string): Promise<QuestionImportPreview> {
  const isWord = /\.docx$/i.test(filename);
  let preview: QuestionImportPreview;
  if (isWord) {
    preview = await parseQuestionsFromWordBuffer(fileBuffer);
  } else {
    preview = parseQuestionsFromExcelBuffer(fileBuffer, filename);
  }
  preview.filename = filename;
  return preview;
}

export function importParsedQuestionsToBank(bankId: number, questions: ParsedQuestionRow[]): ImportResult {
  const db = getDatabase();

  const bank = db.prepare('SELECT id FROM question_banks WHERE id = ?').get(bankId);
  if (!bank) throw new Error(`Bank soal ID #${bankId} tidak ditemukan.`);

  const activeCount = getActiveInProgressSessionsCountForBank(bankId);
  if (activeCount > 0) {
    throw new Error(`Bank soal sedang digunakan pada ${activeCount} sesi ujian yang sedang berlangsung (IN_PROGRESS). Impor soal diblokir sementara.`);
  }

  const maxNumRow = db
    .prepare('SELECT COALESCE(MAX(question_number), 0) as max_num FROM questions WHERE question_bank_id = ?')
    .get(bankId) as { max_num: number };
  let currentNum = maxNumRow.max_num;

  const insertQuestionStmt = db.prepare(`
    INSERT INTO questions (
      question_bank_id, question_number, question_type, stimulus, question_text,
      answer_key, discussion, difficulty, points
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertOptionStmt = db.prepare(`
    INSERT INTO question_options (question_id, option_label, option_text, is_correct, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const q of questions) {
      if (!q.isValid || !q.questionText || !q.answerKey) {
        skipped++;
        errors.push(`Soal #${q.questionNumber}: ${q.errors.join(', ') || 'Data soal tidak valid'}`);
        continue;
      }

      let normalizedAnswerKey = q.answerKey.trim();
      let correctLabels = new Set<string>();

      if (q.questionType === 1) {
        normalizedAnswerKey = normalizedAnswerKey.toUpperCase();
        correctLabels.add(normalizedAnswerKey);
      } else if (q.questionType === 2) {
        let keys: string[] = [];
        if (normalizedAnswerKey.startsWith('[')) {
          try {
            const arr = JSON.parse(normalizedAnswerKey);
            if (Array.isArray(arr)) keys = arr.map((k) => String(k).trim().toUpperCase()).filter(Boolean);
          } catch {
            keys = [];
          }
        } else {
          keys = normalizedAnswerKey.split(/[,;]+/).map((k) => k.trim().toUpperCase()).filter(Boolean);
        }
        keys.forEach((k) => correctLabels.add(k));
        if (keys.length > 0) {
          normalizedAnswerKey = JSON.stringify(keys);
        }
      } else if (q.questionType === 3 && !normalizedAnswerKey.startsWith('{') && q.options.length > 0) {
        const pairs = q.options
          .map((o) => {
            const parts = o.text.split(/->|=>|:/);
            if (parts.length >= 2) {
              return { premise: parts[0].trim(), target: parts.slice(1).join(':').trim() };
            }
            return null;
          })
          .filter((p): p is { premise: string; target: string } => Boolean(p && p.premise && p.target));
        if (pairs.length >= 2) {
          normalizedAnswerKey = JSON.stringify({ pairs });
        }
      }

      currentNum++;
      const qRes = insertQuestionStmt.run(
        bankId,
        currentNum,
        q.questionType,
        q.stimulus || null,
        q.questionText,
        normalizedAnswerKey,
        q.discussion || null,
        q.difficulty || 2,
        q.points || 1.0
      );
      const qId = Number(qRes.lastInsertRowid);

      // Insert options if type is PG (1) or PGK (2)
      if (q.questionType === 1 || q.questionType === 2) {
        q.options.forEach((opt, idx) => {
          const isCorrect = correctLabels.has(opt.label.trim().toUpperCase()) ? 1 : 0;
          insertOptionStmt.run(qId, opt.label, opt.text, isCorrect, idx + 1);
        });
      }

      imported++;
    }

    if (imported > 0) {
      syncBankQuestionCountsAndStatus(bankId);
    }

    db.exec('COMMIT;');
  } catch (err: unknown) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return {
    totalRows: questions.length,
    imported,
    skipped,
    errors
  };
}

export function importQuestionBankFromBuffer(bankId: number, fileBuffer: Buffer, filename: string = 'import.xlsx'): ImportResult {
  const preview = parseQuestionsFromExcelBuffer(fileBuffer, filename);
  return importParsedQuestionsToBank(bankId, preview.questions);
}

export function exportExamResultsToBuffer(scheduleId: number, format: 'xlsx' | 'csv' = 'xlsx'): Buffer {
  const db = getDatabase();
  const schedule = db
    .prepare(`
      SELECT es.title, es.code, qb.kkm, s.name as subject_name
      FROM exam_schedules es
      JOIN question_banks qb ON qb.id = es.question_bank_id
      JOIN subjects s ON s.id = qb.subject_id
      WHERE es.id = ?
    `)
    .get(scheduleId) as { title: string; code: string; kkm: number; subject_name: string };

  const results = db
    .prepare(`
      SELECT s.nis, s.full_name, c.name as class_name,
             res.pg_score, res.pgk_score, res.matching_score, res.short_score, res.essay_score,
             res.total_score, res.is_passed, ses.status, ses.started_at, ses.finished_at, ses.auto_submitted
      FROM exam_sessions ses
      JOIN students s ON s.id = ses.student_id
      JOIN classes c ON c.id = s.class_id
      LEFT JOIN exam_results res ON res.exam_session_id = ses.id
      WHERE ses.exam_schedule_id = ?
      ORDER BY c.name ASC, res.total_score DESC, s.full_name ASC
    `)
    .all(scheduleId) as Array<{
      nis: string;
      full_name: string;
      class_name: string;
      pg_score: number | null;
      pgk_score: number | null;
      matching_score: number | null;
      short_score: number | null;
      essay_score: number | null;
      total_score: number | null;
      is_passed: number | null;
      status: string;
      started_at: string | null;
      finished_at: string | null;
      auto_submitted: number;
    }>;

  const exportData = results.length > 0 ? results.map((r, idx) => sanitizeSpreadsheetRow({
    No: idx + 1,
    NIS: r.nis,
    'Nama Lengkap': r.full_name,
    Kelas: r.class_name,
    'Nilai PG': r.pg_score ?? 0,
    'Nilai PGK': r.pgk_score ?? 0,
    'Nilai Menjodohkan': r.matching_score ?? 0,
    'Nilai Isian': r.short_score ?? 0,
    'Nilai Esai': r.essay_score ?? 0,
    'Total Nilai Akhir': r.total_score ?? 0,
    'KKM (Batas Tuntas)': schedule?.kkm || 75,
    'Status Kelulusan': (r.total_score ?? 0) >= (schedule?.kkm || 75) ? 'TUNTAS' : 'REMIDIAL',
    'Status Ujian': r.status === 'SUBMITTED' ? (r.auto_submitted ? 'Auto-Submit' : 'Diserahkan') : r.status,
    'Waktu Selesai': r.finished_at ? new Date(r.finished_at).toLocaleString('id-ID') : '-'
  })) : [
    {
      No: 1,
      NIS: '-',
      'Nama Lengkap': 'Belum ada peserta yang mengikuti ujian ini',
      Kelas: '-',
      'Nilai PG': 0,
      'Nilai PGK': 0,
      'Nilai Menjodohkan': 0,
      'Nilai Isian': 0,
      'Nilai Esai': 0,
      'Total Nilai Akhir': 0,
      'KKM (Batas Tuntas)': schedule?.kkm || 75,
      'Status Kelulusan': '-',
      'Status Ujian': '-',
      'Waktu Selesai': '-'
    }
  ];

  if (format === 'csv') {
    return writeRowsToCsvBuffer(exportData);
  }

  return writeWorkbookToXlsxBuffer([
    { name: 'Rekapitulasi Nilai TKA', rows: exportData }
  ]);
}

export function generateStudentCardsData(filter?: {
  scheduleId?: number;
  classId?: number;
  studentId?: number;
  departmentId?: number;
}) {
  const db = getDatabase();
  const activeAy = db.prepare('SELECT id FROM academic_years WHERE is_active = 1 ORDER BY id DESC LIMIT 1').get() as { id: number } | undefined;
  const activeAyId = activeAy?.id ?? 0;

  let query = `
    SELECT s.id as student_id, s.nis, s.nisn, s.full_name, s.gender, s.photo_url,
           c.id as class_id, c.name as class_name, d.id as department_id, d.name as department_name, d.code as department_code,
           u.username, ss.school_name, ss.academic_year, ss.headmaster, ss.logo_url,
           ss.application_name, ss.application_short_name,
           epa.participant_number as assigned_participant_number,
           epa.seat_number as assigned_seat_number,
           er.name as assigned_room_name, er.code as assigned_room_code,
           ets.name as assigned_session_name, ets.start_time as assigned_session_start, ets.end_time as assigned_session_end
    FROM students s
    JOIN classes c ON c.id = s.class_id
    JOIN departments d ON d.id = c.department_id
    JOIN users u ON u.id = s.user_id
    LEFT JOIN exam_participant_assignments epa ON epa.student_id = s.id AND epa.academic_year_id = ?
    LEFT JOIN exam_rooms er ON er.id = epa.exam_room_id
    LEFT JOIN exam_time_sessions ets ON ets.id = epa.exam_time_session_id
    CROSS JOIN school_settings ss
    WHERE ss.id = 1
  `;
  const params: (string | number)[] = [activeAyId];

  if (filter?.studentId) {
    query += ` AND s.id = ?`;
    params.push(filter.studentId);
  }

  if (filter?.classId) {
    query += ` AND s.class_id = ?`;
    params.push(filter.classId);
  }

  if (filter?.departmentId) {
    query += ` AND s.department_id = ?`;
    params.push(filter.departmentId);
  }

  if (filter?.scheduleId) {
    const sched = db.prepare('SELECT target_class_ids FROM exam_schedules WHERE id = ?').get(filter.scheduleId) as { target_class_ids: string } | undefined;
    if (sched) {
      const classIds = JSON.parse(sched.target_class_ids || '[]') as number[];
      if (classIds.length > 0) {
        query += ` AND s.class_id IN (${classIds.map(() => '?').join(',')})`;
        params.push(...classIds);
      }
    }
  }

  query += ' ORDER BY COALESCE(er.code, \'ZZZ\') ASC, COALESCE(epa.seat_number, 999999) ASC, c.name ASC, s.full_name ASC';
  const rows = db.prepare(query).all(...params) as any[];

  return rows.map((s, idx) => {
    const participantNumber = s.assigned_participant_number && String(s.assigned_participant_number).trim()
      ? String(s.assigned_participant_number).trim()
      : `TKA-2026-${s.nis}`;
    const roomName = s.assigned_room_name || `Ruang Lab 0${(s.class_id % 3) + 1}`;
    const sessionName = s.assigned_session_name
      ? (s.assigned_session_start && s.assigned_session_end
          ? `${s.assigned_session_name} (${s.assigned_session_start}-${s.assigned_session_end})`
          : s.assigned_session_name)
      : `Sesi ${(idx % 2) + 1}`;

    return {
      ...s,
      participant_number: participantNumber,
      room: roomName,
      session_name: sessionName,
      seat_number: s.assigned_seat_number ?? null,
      qr_data: `TKA2026|${participantNumber}|${s.nis}|${s.nisn || ''}|${s.username}`
    };
  });
}

export function generateAttendanceListData(scheduleId?: number, roomId?: number) {
  const db = getDatabase();
  let schedule: Record<string, any> | undefined;

  if (scheduleId) {
    schedule = db
      .prepare(`
        SELECT es.id, es.title, es.code, es.start_time, es.end_time, es.duration_minutes, es.academic_year_id,
               s.name as subject_name, ay.name as academic_year_name, ss.school_name,
               ss.npsn, ss.address, ss.headmaster, ss.logo_url, ss.academic_year as school_academic_year,
               ss.semester, ss.phone, ss.email, ss.application_name, ss.application_short_name
        FROM exam_schedules es
        JOIN question_banks qb ON qb.id = es.question_bank_id
        JOIN subjects s ON s.id = qb.subject_id
        JOIN academic_years ay ON ay.id = es.academic_year_id
        CROSS JOIN school_settings ss
        WHERE es.id = ? AND ss.id = 1
      `)
      .get(scheduleId) as Record<string, any> | undefined;
  }

  if (!schedule) {
    schedule = db
      .prepare(`
        SELECT es.id, es.title, es.code, es.start_time, es.end_time, es.duration_minutes, es.academic_year_id,
               s.name as subject_name, ay.name as academic_year_name, ss.school_name,
               ss.npsn, ss.address, ss.headmaster, ss.logo_url, ss.academic_year as school_academic_year,
               ss.semester, ss.phone, ss.email, ss.application_name, ss.application_short_name
        FROM exam_schedules es
        JOIN question_banks qb ON qb.id = es.question_bank_id
        JOIN subjects s ON s.id = qb.subject_id
        JOIN academic_years ay ON ay.id = es.academic_year_id
        CROSS JOIN school_settings ss
        WHERE ss.id = 1
        ORDER BY es.id ASC LIMIT 1
      `)
      .get() as Record<string, any> | undefined;
  }

  const activeScheduleId = schedule ? schedule.id : (scheduleId || 1);
  const ayId = schedule?.academic_year_id ?? 0;

  let students = db
    .prepare(`
      SELECT s.id as student_id, s.nis, s.nisn, s.full_name, c.name as class_name, ses.status, ses.started_at, ses.ip_address,
             epa.participant_number, epa.seat_number, er.id as room_id, er.name as room_name, ets.name as session_name
      FROM exam_sessions ses
      JOIN students s ON s.id = ses.student_id
      JOIN classes c ON c.id = s.class_id
      LEFT JOIN exam_participant_assignments epa ON epa.student_id = s.id AND epa.academic_year_id = ?
      LEFT JOIN exam_rooms er ON er.id = epa.exam_room_id
      LEFT JOIN exam_time_sessions ets ON ets.id = epa.exam_time_session_id
      WHERE ses.exam_schedule_id = ?
      ${roomId ? 'AND epa.exam_room_id = ?' : ''}
      ORDER BY COALESCE(er.code, 'ZZZ') ASC, COALESCE(epa.seat_number, 999999) ASC, c.name ASC, s.full_name ASC
    `)
    .all(...(roomId ? [ayId, activeScheduleId, roomId] : [ayId, activeScheduleId])) as any[];

  // If no exam sessions exist yet, load enrolled students from target classes
  if (students.length === 0 && schedule) {
    const sched = db.prepare('SELECT target_class_ids FROM exam_schedules WHERE id = ?').get(activeScheduleId) as { target_class_ids: string } | undefined;
    let targetClassIds: number[] = [];
    if (sched?.target_class_ids) {
      try {
        targetClassIds = JSON.parse(sched.target_class_ids);
      } catch {}
    }
    if (targetClassIds.length > 0) {
      const placeholders = targetClassIds.map(() => '?').join(',');
      const queryParams: any[] = [ayId, ...targetClassIds];
      if (roomId) queryParams.push(roomId);
      students = db
        .prepare(`
          SELECT s.id as student_id, s.nis, s.nisn, s.full_name, c.name as class_name, 'TERDAFTAR' as status, NULL as started_at, NULL as ip_address,
                 epa.participant_number, epa.seat_number, er.id as room_id, er.name as room_name, ets.name as session_name
          FROM students s
          JOIN classes c ON c.id = s.class_id
          LEFT JOIN exam_participant_assignments epa ON epa.student_id = s.id AND epa.academic_year_id = ?
          LEFT JOIN exam_rooms er ON er.id = epa.exam_room_id
          LEFT JOIN exam_time_sessions ets ON ets.id = epa.exam_time_session_id
          WHERE s.class_id IN (${placeholders}) AND s.is_active = 1
          ${roomId ? 'AND epa.exam_room_id = ?' : ''}
          ORDER BY COALESCE(er.code, 'ZZZ') ASC, COALESCE(epa.seat_number, 999999) ASC, c.name ASC, s.full_name ASC
        `)
        .all(...queryParams) as any[];
    }
  }

  return {
    schedule: schedule ? {
      ...schedule,
      logo_url: schedule.logo_url || '/logo-smk.png'
    } : undefined,
    students: students.map((st) => ({
      ...st,
      participant_number: st.participant_number || `TKA-2026-${st.nis}`
    }))
  };
}

export function exportQuestionBankMonitoringToBuffer(filters: QuestionBankFilters = {}): Buffer {
  const monitoring = getMonitoringDashboard(filters);
  const statusLabels: Record<string, string> = {
    BELUM_MULAI: 'Belum Mulai',
    SEDANG_DIKERJAKAN: 'Sedang Dikerjakan',
    MENUNGGU_PEMERIKSAAN: 'Menunggu Pemeriksaan',
    PERLU_REVISI: 'Perlu Revisi',
    SELESAI: 'Selesai'
  };

  const rows = monitoring.rows.map((r: any, idx: number) => ({
    No: idx + 1,
    'Kode Bank Soal': r.code,
    'Judul Bank Soal': r.title,
    'Tahun Ajaran': r.academic_year_name || '-',
    'Guru Pengampu': r.teacher_name || 'Belum Ditugaskan',
    'Mata Pelajaran': r.subject_name || '-',
    'Tingkat / Kelas': r.class_name ? `${r.level} (${r.class_name})` : (r.level || '-'),
    'Jurusan': r.department_name ? `${r.department_code} - ${r.department_name}` : 'Umum / Belum Dipetakan',
    'Soal Valid': r.valid_question_count ?? 0,
    'Total Butir': r.question_count ?? 0,
    'Target Soal': r.target_questions ?? 40,
    'Progres (%)': `${r.progress_percent ?? 0}%`,
    'Status Penyusunan': statusLabels[r.compilation_status] || r.compilation_status,
    'Catatan Revisi': r.revision_notes || '-',
    'Pembaruan Terakhir': r.last_updated || '-'
  }));

  const exportRows = rows.length > 0 ? rows : [
    {
      No: 1,
      'Kode Bank Soal': '-',
      'Judul Bank Soal': 'Belum ada data bank soal sesuai filter',
      'Tahun Ajaran': '-',
      'Guru Pengampu': '-',
      'Mata Pelajaran': '-',
      'Tingkat / Kelas': '-',
      'Jurusan': '-',
      'Soal Valid': 0,
      'Total Butir': 0,
      'Target Soal': 0,
      'Progres (%)': '0%',
      'Status Penyusunan': '-',
      'Catatan Revisi': '-',
      'Pembaruan Terakhir': '-'
    }
  ];

  return writeWorkbookToXlsxBuffer([
    {
      name: 'Monitoring Penyusunan Soal',
      rows: exportRows.map((r) => sanitizeSpreadsheetRow(r))
    }
  ]);
}

// ============================================================================
// PHASE 9.1 — QUESTION BANK PROFESSIONAL EXPORT (EXCEL, WORD, PDF MANUSCRIPT)
// ============================================================================

const QUESTION_TYPE_LABELS: Record<number, string> = {
  1: 'Pilihan Ganda',
  2: 'Pilihan Ganda Kompleks',
  3: 'Menjodohkan',
  4: 'Isian Singkat',
  5: 'Esai / Uraian'
};

function stripHtmlForPlainDoc(html: string | null | undefined): string {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function getQuestionBankPrintManuscript(bankId: number) {
  const db = getDatabase();
  const bank = db
    .prepare(`
      SELECT qb.*, s.name as subject_name, s.code as subject_code,
             t.full_name as teacher_name, ay.name as academic_year_name,
             d.name as department_name, c.name as class_name
      FROM question_banks qb
      JOIN subjects s ON s.id = qb.subject_id
      LEFT JOIN teachers t ON t.id = qb.teacher_id
      LEFT JOIN academic_years ay ON ay.id = qb.academic_year_id
      LEFT JOIN departments d ON d.id = qb.department_id
      LEFT JOIN classes c ON c.id = qb.class_id
      WHERE qb.id = ?
    `)
    .get(bankId) as any;

  if (!bank) {
    throw new Error('Bank soal tidak ditemukan.');
  }

  const school = db.prepare('SELECT * FROM school_settings WHERE id = 1').get() as any;
  const questions = db
    .prepare('SELECT * FROM questions WHERE question_bank_id = ? ORDER BY question_number ASC, id ASC')
    .all(bankId) as any[];
  const optStmt = db.prepare('SELECT * FROM question_options WHERE question_id = ? ORDER BY sort_order ASC, option_label ASC');

  const fullQuestions = questions.map((q) => ({
    ...q,
    type_label: QUESTION_TYPE_LABELS[Number(q.question_type)] || `Tipe ${q.question_type}`,
    options: optStmt.all(q.id) as any[]
  }));

  return {
    school: school || {},
    bank,
    questions: fullQuestions,
    generated_at: new Date().toISOString()
  };
}

export function exportQuestionBankToExcelBuffer(bankId: number): Buffer {
  const manuscript = getQuestionBankPrintManuscript(bankId);
  const rows = manuscript.questions.map((q, idx) => {
    const optByLabel = new Map<string, string>();
    for (const o of q.options || []) {
      optByLabel.set(String(o.option_label || '').toUpperCase(), String(o.option_text || ''));
    }
    return sanitizeSpreadsheetRow({
      NO: q.question_number ?? idx + 1,
      TIPE_SOAL: q.question_type,
      NAMA_TIPE: q.type_label,
      STIMULUS: q.stimulus || '',
      PERTANYAAN: q.question_text || '',
      MEDIA_URL: q.media_url || '',
      OPSI_A: optByLabel.get('A') || '',
      OPSI_B: optByLabel.get('B') || '',
      OPSI_C: optByLabel.get('C') || '',
      OPSI_D: optByLabel.get('D') || '',
      OPSI_E: optByLabel.get('E') || '',
      KUNCI_JAWABAN: q.answer_key || '',
      PEMBAHASAN: q.discussion || '',
      TINGKAT_KESUKARAN: q.difficulty ?? 2,
      BOBOT_NILAI: q.points ?? 1
    });
  });

  const metaRows = [
    sanitizeSpreadsheetRow({ Keterangan: 'Sekolah', Nilai: manuscript.school.school_name || '-' }),
    sanitizeSpreadsheetRow({ Keterangan: 'Kode Bank Soal', Nilai: manuscript.bank.code }),
    sanitizeSpreadsheetRow({ Keterangan: 'Judul Bank Soal', Nilai: manuscript.bank.title }),
    sanitizeSpreadsheetRow({ Keterangan: 'Mata Pelajaran', Nilai: manuscript.bank.subject_name }),
    sanitizeSpreadsheetRow({ Keterangan: 'Guru Pengampu', Nilai: manuscript.bank.teacher_name || '-' }),
    sanitizeSpreadsheetRow({ Keterangan: 'Total Butir', Nilai: manuscript.questions.length })
  ];

  return writeWorkbookToXlsxBuffer([
    {
      name: 'Format_Soal_TKA',
      rows: rows.length > 0 ? rows : [{ INFO: 'Bank soal ini belum memiliki butir soal.' }]
    },
    {
      name: 'Identitas_Bank_Soal',
      rows: metaRows
    }
  ]);
}

export async function exportQuestionBankToWordBuffer(
  bankId: number,
  options: { includeAnswerKey?: boolean; includeDiscussion?: boolean } = {}
): Promise<Buffer> {
  const manuscript = getQuestionBankPrintManuscript(bankId);
  const includeKey = options.includeAnswerKey !== false;
  const includeDiscussion = options.includeDiscussion !== false;

  const children: Paragraph[] = [
    new Paragraph({
      text: String(manuscript.school.school_name || 'NASKAH BANK SOAL CBT'),
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER
    }),
    new Paragraph({
      text: `${manuscript.bank.title} (${manuscript.bank.code})`,
      heading: HeadingLevel.HEADING_2,
      alignment: AlignmentType.CENTER
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `Mata Pelajaran: ${manuscript.bank.subject_name || '-'}  |  `, bold: true }),
        new TextRun({ text: `Tingkat: ${manuscript.bank.level || '-'}  |  ` }),
        new TextRun({ text: `Total Butir: ${manuscript.questions.length}` })
      ],
      alignment: AlignmentType.CENTER
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: 'Catatan Format Word (.docx): Konten teks, opsi, kunci, dan pembahasan diekspor utuh. Elemen HTML kompleks seperti tabel bersarang, rumus MathML/LaTeX khusus, atau gambar eksternal ditampilkan dalam bentuk teks/tautan referensi; gunakan fitur Cetak/Export PDF di aplikasi untuk pratinjau visual identik.',
          italics: true,
          size: 18
        })
      ]
    }),
    new Paragraph({ text: '---------------------------------------------------------------------------------' })
  ];

  for (const q of manuscript.questions) {
    children.push(
      new Paragraph({
        text: `=== SOAL ${q.question_number} (${q.type_label}) ===`,
        heading: HeadingLevel.HEADING_3
      })
    );
    children.push(new Paragraph({ text: `TIPE: ${q.question_type}  |  KESUKARAN: ${q.difficulty ?? 2}  |  BOBOT: ${q.points ?? 1}` }));

    if (q.stimulus) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: 'STIMULUS: ', bold: true }),
            new TextRun(stripHtmlForPlainDoc(q.stimulus))
          ]
        })
      );
    }

    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: 'SOAL: ', bold: true }),
          new TextRun(stripHtmlForPlainDoc(q.question_text))
        ]
      })
    );

    if (q.media_url) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `[Lampiran Gambar/Media: ${q.media_url}]`, italics: true })]
        })
      );
    }

    if (Array.isArray(q.options) && q.options.length > 0) {
      for (const opt of q.options) {
        children.push(new Paragraph({ text: `${opt.option_label}: ${stripHtmlForPlainDoc(opt.option_text)}` }));
      }
    }

    if (includeKey && q.answer_key) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: 'KUNCI: ', bold: true }),
            new TextRun(String(q.answer_key))
          ]
        })
      );
    }

    if (includeDiscussion && q.discussion) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: 'PEMBAHASAN: ', bold: true }),
            new TextRun(stripHtmlForPlainDoc(q.discussion))
          ]
        })
      );
    }

    children.push(new Paragraph({ text: '---------------------------------------------------------------------------------' }));
  }

  const doc = new Document({
    sections: [{ properties: {}, children }]
  });
  return Packer.toBuffer(doc);
}

// ============================================================================
// PHASE 9.1 — OPERATIONAL PRINT REPORTS (RUANG & PENGAWAS + REKAP PELAKSANAAN)
// ============================================================================

export function generateRoomSupervisorRosterData() {
  const db = getDatabase();
  const school = db.prepare('SELECT * FROM school_settings WHERE id = 1').get() as any;
  const activeAy = db
    .prepare('SELECT id, name, semester FROM academic_years WHERE is_active = 1 ORDER BY id DESC LIMIT 1')
    .get() as { id: number; name: string; semester: string } | undefined;
  const ayId = activeAy?.id ?? 0;

  const rooms = db
    .prepare(`
      SELECT er.id, er.code, er.name, er.location, er.capacity, er.is_active,
             sup.full_name as supervisor_name, sup.nip as supervisor_nip, sup.phone as supervisor_phone,
             (SELECT COUNT(*) FROM exam_participant_assignments epa WHERE epa.exam_room_id = er.id AND epa.academic_year_id = ?) as assigned_students
      FROM exam_rooms er
      LEFT JOIN supervisors sup ON sup.id = er.supervisor_id
      ORDER BY er.code ASC
    `)
    .all(ayId) as any[];

  const sessions = db
    .prepare(`
      SELECT ets.id, ets.code, ets.name, ets.start_time, ets.end_time, ets.is_active,
             (SELECT COUNT(*) FROM exam_participant_assignments epa WHERE epa.exam_time_session_id = ets.id AND epa.academic_year_id = ?) as assigned_students
      FROM exam_time_sessions ets
      ORDER BY ets.start_time ASC, ets.code ASC
    `)
    .all(ayId) as any[];

  return {
    school: school || {},
    academicYear: activeAy || null,
    rooms,
    sessions,
    generated_at: new Date().toISOString()
  };
}

export function generateExamExecutionSummaryData(scheduleId?: number) {
  const db = getDatabase();
  const school = db.prepare('SELECT * FROM school_settings WHERE id = 1').get() as any;

  let whereClause = '';
  const params: number[] = [];
  if (scheduleId) {
    whereClause = 'WHERE es.id = ?';
    params.push(scheduleId);
  }

  const schedules = db
    .prepare(`
      SELECT es.id, es.code, es.title, es.start_time, es.end_time, es.duration_minutes,
             es.target_class_ids, qb.kkm, s.name as subject_name, ay.name as academic_year_name,
             (SELECT COUNT(*) FROM exam_sessions ses WHERE ses.exam_schedule_id = es.id) as started_count,
             (SELECT COUNT(*) FROM exam_sessions ses WHERE ses.exam_schedule_id = es.id AND ses.status = 'IN_PROGRESS') as in_progress_count,
             (SELECT COUNT(*) FROM exam_sessions ses WHERE ses.exam_schedule_id = es.id AND ses.status = 'SUBMITTED') as submitted_count,
             (SELECT COUNT(*) FROM exam_sessions ses WHERE ses.exam_schedule_id = es.id AND ses.status = 'BLOCKED') as blocked_count,
             (SELECT COUNT(*) FROM exam_violations ev JOIN exam_sessions ses ON ses.id = ev.exam_session_id WHERE ses.exam_schedule_id = es.id) as violation_count,
             (SELECT ROUND(AVG(er.total_score), 2) FROM exam_results er WHERE er.exam_schedule_id = es.id) as avg_score,
             (SELECT COUNT(*) FROM exam_results er WHERE er.exam_schedule_id = es.id AND er.is_passed = 1) as passed_count
      FROM exam_schedules es
      JOIN question_banks qb ON qb.id = es.question_bank_id
      JOIN subjects s ON s.id = qb.subject_id
      JOIN academic_years ay ON ay.id = es.academic_year_id
      ${whereClause}
      ORDER BY es.start_time DESC, es.id DESC
    `)
    .all(...params) as any[];

  const enriched = schedules.map((sch) => {
    let targetCount = 0;
    try {
      const classIds = JSON.parse(sch.target_class_ids || '[]');
      if (Array.isArray(classIds) && classIds.length > 0) {
        const row = db
          .prepare(`SELECT COUNT(*) as c FROM students WHERE is_active = 1 AND class_id IN (${classIds.map(() => '?').join(',')})`)
          .get(...classIds) as { c: number };
        targetCount = Number(row?.c ?? 0);
      }
    } catch {
      targetCount = 0;
    }
    return {
      ...sch,
      target_students: targetCount,
      not_started_count: Math.max(0, targetCount - Number(sch.started_count || 0))
    };
  });

  return {
    school: school || {},
    schedules: enriched,
    generated_at: new Date().toISOString()
  };
}
