import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { readSpreadsheetWorkbook, writeWorkbookToXlsxBuffer } from '../services/spreadsheetEngine.js';
import mammoth from 'mammoth';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import {
  generateQuestionBankExcelTemplate,
  generateQuestionBankWordTemplate,
  parseQuestionsFromExcelBuffer,
  parseQuestionsFromWordBuffer,
  previewQuestionImport,
  importParsedQuestionsToBank
} from '../services/importExportService.js';
import * as questionBankService from '../services/questionBankService.js';

const testEnv = createIsolatedTestEnv('phase5_7_cp2', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

describe('PHASE 5.7 CHECKPOINT 2 — QUESTION IMPORT ENGINE (EXCEL & WORD)', () => {
  let db: ReturnType<typeof getDatabase>;

  before(() => {
    db = getDatabase();
    runMigrations(db);
    runSeeders(db);
  });

  after(() => {
    testEnv.cleanup();
  });

  it('1. should generate a valid Excel template (.xlsx) with all 5 assessment question types', () => {
    const buffer = generateQuestionBankExcelTemplate();
    assert.ok(Buffer.isBuffer(buffer), 'Output should be a Buffer');
    assert.ok(buffer.length > 1000, 'Buffer should have content');

    const workbook = readSpreadsheetWorkbook(buffer);
    assert.ok(workbook.sheetNames.includes('Format_Soal_TKA'), 'Should include Format_Soal_TKA sheet');
    assert.ok(workbook.sheetNames.includes('Petunjuk_Pengisian') || workbook.sheetNames.includes('Panduan_Tipe_Soal'), 'Should include guide sheet');

    const rows = workbook.sheets['Format_Soal_TKA'].rows;
    assert.strictEqual(rows.length, 5, 'Should have 5 example questions for 5 types');
  });

  it('2. should generate a valid Word template (.docx) with structured delimiters', async () => {
    const buffer = await generateQuestionBankWordTemplate();
    assert.ok(Buffer.isBuffer(buffer), 'Output should be a Buffer');
    assert.ok(buffer.length > 1000, 'Buffer should have content');

    const textResult = await mammoth.extractRawText({ buffer });
    assert.ok(textResult.value.includes('SMK AL IHSAN KRIAN'), 'Should contain school header');
    assert.ok(textResult.value.includes('=== SOAL 1 ==='), 'Should contain SOAL 1 delimiter');
    assert.ok(textResult.value.includes('=== SOAL 5 ==='), 'Should contain SOAL 5 delimiter');
    assert.ok(textResult.value.includes('TIPE: 1'), 'Should contain TIPE: 1');
  });

  it('3. should accurately parse questions from Excel template buffer', () => {
    const buffer = generateQuestionBankExcelTemplate();
    const preview = parseQuestionsFromExcelBuffer(buffer);

    assert.strictEqual(preview.totalQuestions, 5);
    assert.strictEqual(preview.validCount, 5);
    assert.strictEqual(preview.invalidCount, 0);

    // Verify Type 1: PG
    const q1 = preview.questions[0];
    assert.strictEqual(q1.questionType, 1);
    assert.strictEqual(q1.answerKey, 'A');
    assert.strictEqual(q1.options.length, 5);
    assert.ok(q1.isValid);

    // Verify Type 2: PGK
    const q2 = preview.questions[1];
    assert.strictEqual(q2.questionType, 2);
    assert.strictEqual(q2.answerKey, 'A, C');
    assert.ok(q2.isValid);

    // Verify Type 5: Esai
    const q5 = preview.questions[4];
    assert.strictEqual(q5.questionType, 5);
    assert.strictEqual(q5.difficulty, 3);
    assert.strictEqual(q5.points, 3.0);
    assert.ok(q5.isValid);
  });

  it('4. should accurately parse questions from Word template buffer', async () => {
    const buffer = await generateQuestionBankWordTemplate();
    const preview = await parseQuestionsFromWordBuffer(buffer);

    assert.strictEqual(preview.totalQuestions, 5);
    assert.strictEqual(preview.validCount, 5);
    assert.strictEqual(preview.invalidCount, 0);

    const q1 = preview.questions[0];
    assert.strictEqual(q1.questionType, 1);
    assert.strictEqual(q1.answerKey, 'A');
    assert.strictEqual(q1.options.length, 5);
    assert.ok(q1.isValid);
  });

  it('5. previewQuestionImport should route correctly based on file extension', async () => {
    const excelBuffer = generateQuestionBankExcelTemplate();
    const excelPreview = await previewQuestionImport(excelBuffer, 'ujian_tkj.xlsx');
    assert.strictEqual(excelPreview.fileType, 'excel');
    assert.strictEqual(excelPreview.filename, 'ujian_tkj.xlsx');

    const wordBuffer = await generateQuestionBankWordTemplate();
    const wordPreview = await previewQuestionImport(wordBuffer, 'naskah_soal.docx');
    assert.strictEqual(wordPreview.fileType, 'word');
    assert.strictEqual(wordPreview.filename, 'naskah_soal.docx');
  });

  it('6. should detect invalid questions (missing question text, missing answer key, missing options)', () => {
    // Create an invalid workbook with missing fields
    const invalidData = [
      {
        NO: 1,
        TIPE_SOAL: 1,
        PERTANYAAN: '', // EMPTY
        OPSI_A: 'Opsi A',
        OPSI_B: 'Opsi B',
        KUNCI_JAWABAN: 'A'
      },
      {
        NO: 2,
        TIPE_SOAL: 1,
        PERTANYAAN: 'Apakah ini pertanyaan valid?',
        OPSI_A: 'Opsi A',
        OPSI_B: 'Opsi B',
        KUNCI_JAWABAN: '' // EMPTY
      },
      {
        NO: 3,
        TIPE_SOAL: 1,
        PERTANYAAN: 'Apakah opsi cukup?',
        OPSI_A: 'Hanya ada A',
        OPSI_B: '', // Missing B and C
        KUNCI_JAWABAN: 'A'
      }
    ];

    const buf = writeWorkbookToXlsxBuffer([{ name: 'Format_Soal_TKA', rows: invalidData }]);

    const preview = parseQuestionsFromExcelBuffer(buf);
    assert.strictEqual(preview.totalQuestions, 3);
    assert.strictEqual(preview.validCount, 0);
    assert.strictEqual(preview.invalidCount, 3);

    assert.ok(preview.questions[0].errors.some((e) => e.includes('kosong')));
    assert.ok(preview.questions[1].errors.some((e) => e.includes('Kunci')));
    assert.ok(preview.questions[2].errors.some((e) => e.includes('Pilihan')));
  });

  it('7. should atomically import parsed questions into bank in SQLite database', () => {
    // Create test bank
    const subject = db.prepare('SELECT id FROM subjects LIMIT 1').get() as { id: number };
    const createdBank = questionBankService.createQuestionBank({
      code: `TEST-IMP-${Date.now()}`,
      title: 'Bank Soal Uji Impor Otomatis',
      subject_id: subject.id,
      level: 'XII',
      kkm: 75.0
    });

    const excelBuffer = generateQuestionBankExcelTemplate();
    const preview = parseQuestionsFromExcelBuffer(excelBuffer);

    const importRes = importParsedQuestionsToBank(createdBank.id, preview.questions);
    assert.strictEqual(importRes.imported, 5);
    assert.strictEqual(importRes.skipped, 0);

    // Verify database state
    const insertedQuestions = db
      .prepare('SELECT * FROM questions WHERE question_bank_id = ? ORDER BY question_number ASC')
      .all(createdBank.id) as any[];
    assert.strictEqual(insertedQuestions.length, 5);

    // Verify options inserted for PG (q1)
    const q1 = insertedQuestions[0];
    const options = db.prepare('SELECT * FROM question_options WHERE question_id = ?').all(q1.id) as any[];
    assert.strictEqual(options.length, 5);

    // Cleanup
    questionBankService.deleteQuestionBank(createdBank.id);
  });
});
