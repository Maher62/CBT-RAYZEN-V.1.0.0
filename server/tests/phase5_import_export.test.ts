import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readSpreadsheetWorkbook, writeWorkbookToXlsxBuffer } from '../services/spreadsheetEngine.js';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import * as importExportService from '../services/importExportService.js';

const testEnv = createIsolatedTestEnv('phase5_import_export', {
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

test('Phase 5.1: Export Students to Excel and CSV', (t) => {
  // Test XLSX export
  const xlsxBuf = importExportService.exportStudentsToBuffer('xlsx');
  assert.ok(xlsxBuf.length > 0, 'XLSX buffer is non-empty');

  const workbook = readSpreadsheetWorkbook(xlsxBuf);
  assert.ok(workbook.sheetNames.includes('Data Peserta TKA'));
  const rows = workbook.sheets['Data Peserta TKA'].rows;
  assert.ok(rows.length > 0, 'Contains student rows');
  assert.ok(rows[0]['NIS'], 'Row contains NIS column');
  assert.ok(rows[0]['Nama Lengkap'], 'Row contains Nama Lengkap');

  // Test CSV export
  const csvBuf = importExportService.exportStudentsToBuffer('csv');
  assert.ok(csvBuf.length > 0, 'CSV buffer is non-empty');
  const csvStr = csvBuf.toString('utf-8');
  assert.ok(csvStr.includes('NIS'), 'CSV header contains NIS');
  assert.ok(csvStr.includes('Nama Lengkap') && csvStr.includes('Kelas'), 'CSV output contains student column headers');
});

test('Phase 5.2: Import Students from Excel Buffer', (t) => {
  const db = getDatabase();
  const randNum = Math.floor(10000 + Math.random() * 89999);
  const nis1 = `91${randNum}`;
  const nis2 = `92${randNum}`;
  const user1 = `budi_${randNum}`;
  const user2 = `siti_${randNum}`;

  const mockRows = [
    {
      NIS: nis1,
      NISN: `008${randNum}1`,
      NAMA: 'Budi Santoso TKJ',
      KELAS: 'XII-TKJ-1',
      GENDER: 'L',
      USERNAME: user1,
      PASSWORD: 'Password123!'
    },
    {
      NIS: nis2,
      NISN: `008${randNum}2`,
      NAMA: 'Siti Aminah RPL',
      KELAS: 'XII-RPL-1',
      GENDER: 'P',
      USERNAME: user2,
      PASSWORD: 'Password123!'
    }
  ];

  const fileBuffer = writeWorkbookToXlsxBuffer([{ name: 'Sheet1', rows: mockRows }]);

  // Perform import
  const result = importExportService.importStudentsFromBuffer(Buffer.from(fileBuffer));
  assert.equal(result.totalRows, 2);
  assert.equal(result.imported, 2);
  assert.equal(result.skipped, 0);

  // Verify DB state
  const student = db.prepare('SELECT s.*, u.username FROM students s JOIN users u ON u.id = s.user_id WHERE s.nis = ?').get(nis1) as any;
  assert.ok(student, 'Imported student exists in DB');
  assert.equal(student.full_name, 'Budi Santoso TKJ');
  assert.equal(student.username, user1);

  // Re-importing same buffer should skip duplicates safely
  const reimportResult = importExportService.importStudentsFromBuffer(Buffer.from(fileBuffer));
  assert.equal(reimportResult.skipped, 2, 'Existing NIS rows are safely skipped without corruption');
});

test('Phase 5.3: Import Questions to Question Bank from Excel', (t) => {
  const db = getDatabase();
  const qToken = `Q_${Date.now()}_${Math.random().toString(36).substring(7)}`;

  const mockQuestions = [
    {
      SOAL: `Perangkat jaringan ${qToken} yang berfungsi menghubungkan dua subnet IP berbeda adalah?`,
      TIPE: 1,
      OPSI_A: 'Router',
      OPSI_B: 'Switch Unmanaged',
      OPSI_C: 'Hub',
      OPSI_D: 'Repeater',
      OPSI_E: 'Access Point',
      KUNCI: 'A',
      BOBOT: 2.0
    },
    {
      SOAL: `Jelaskan perbedaan mendasar ${qToken} antara TCP dan UDP dalam protokol transport layer!`,
      TIPE: 5,
      BOBOT: 10.0
    }
  ];

  const fileBuffer = writeWorkbookToXlsxBuffer([{ name: 'Soal', rows: mockQuestions }]);

  const result = importExportService.importQuestionBankFromBuffer(1, Buffer.from(fileBuffer));
  assert.equal(result.totalRows, 2);
  assert.equal(result.imported, 2);

  // Check questions table
  const qRows = db.prepare('SELECT * FROM questions WHERE question_text LIKE ?').all(`%${qToken}%`) as any[];
  assert.ok(qRows.length > 0, 'Imported question exists in bank');
  assert.equal(qRows[0].answer_key, 'A');
});

test('Phase 5.4: Export Exam Results (Gradebook) to Excel & CSV', (t) => {
  const xlsxBuf = importExportService.exportExamResultsToBuffer(1, 'xlsx');
  assert.ok(xlsxBuf.length > 0);

  const workbook = readSpreadsheetWorkbook(xlsxBuf);
  assert.ok(workbook.sheetNames.includes('Rekapitulasi Nilai TKA'));

  const csvBuf = importExportService.exportExamResultsToBuffer(1, 'csv');
  assert.ok(csvBuf.length > 0);
  const csvStr = csvBuf.toString('utf-8');
  assert.ok(csvStr.includes('Total Nilai Akhir'));
});

test('Phase 5.5: Generate Student Cards & Attendance List for Printing', (t) => {
  const cards = importExportService.generateStudentCardsData();
  assert.ok(Array.isArray(cards));
  assert.ok(cards.length > 0);
  assert.ok(cards[0].school_name, 'Card contains school name');
  assert.ok(cards[0].nis, 'Card contains student NIS');

  const attendance = importExportService.generateAttendanceListData(1);
  assert.ok(attendance.schedule, 'Contains schedule header');
  assert.ok(Array.isArray(attendance.students), 'Contains student attendance roster');
});
