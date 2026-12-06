import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { zipSync } from 'fflate';
import { createIsolatedTestEnv } from './helpers/testDbHarness.js';
import { getDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrations.js';
import { runSeeders } from '../db/seeder.js';
import { apiRouter } from '../routes/api.js';
import * as authService from '../services/authService.js';
import * as importExportService from '../services/importExportService.js';
import * as examOperationsService from '../services/examOperationsService.js';
import * as assessmentService from '../services/assessmentService.js';
import * as studentPortalService from '../services/studentPortalService.js';
import * as elearningService from '../services/elearningService.js';
import {
  decodeBase64SpreadsheetUpload,
  neutralizeSpreadsheetValue,
  readSpreadsheetWorkbook,
  sanitizeDownloadFilename,
  SPREADSHEET_LIMITS,
  SpreadsheetSecurityError,
  validateSpreadsheetUpload,
  withSafeTempFile,
  writeRowsToCsvBuffer,
  writeWorkbookToXlsxBuffer
} from '../services/spreadsheetEngine.js';

const testEnv = createIsolatedTestEnv('phase10_2_spreadsheet_security', {
  seedDemoData: true,
  seedDefaultSchedule: true
});

function buildCustomZipXlsx(files: Record<string, string | Uint8Array>): Buffer {
  const enc = new TextEncoder();
  const payload: Record<string, Uint8Array> = {};
  for (const [name, content] of Object.entries(files)) {
    payload[name] = typeof content === 'string' ? enc.encode(content) : content;
  }
  const out = zipSync(payload, { level: 6 });
  return Buffer.from(out.buffer, out.byteOffset, out.byteLength);
}

const MINIMAL_CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '</Types>';

const MINIMAL_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>';

const MINIMAL_WORKBOOK =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
  '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>' +
  '</workbook>';

const MINIMAL_WB_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
  '</Relationships>';

const MINIMAL_SHEET =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>NIS</t></is></c></row>' +
  '<row r="2"><c r="A2" t="inlineStr"><is><t>20260001</t></is></c></row></sheetData>' +
  '</worksheet>';

describe('PHASE 10.2 — XLSX SECURITY ADVISORY RESOLUTION & SPREADSHEET HARDENING', () => {
  let db: ReturnType<typeof getDatabase>;
  let server: http.Server;
  let baseUrl = '';
  let adminToken = '';
  let guruToken = '';
  let pesertaToken = '';
  let pengawasToken = '';

  async function apiReq(method: string, route: string, token?: string, body?: unknown) {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${route}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      return { status: res.status, data: await res.json(), headers: res.headers };
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, buffer: buf, headers: res.headers };
  }

  before(async () => {
    db = getDatabase();
    runMigrations(db);
    runSeeders(db);

    const app = express();
    app.use(express.json({ limit: '15mb' }));
    app.use('/api', apiRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}/api`;
        resolve();
      });
    });

    const getRoleUser = (role: string) =>
      db
        .prepare(
          'SELECT u.id, u.username, u.full_name, u.role_id FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = ? LIMIT 1'
        )
        .get(role) as any;

    adminToken = authService.createSession(getRoleUser('admin')).token;
    guruToken = authService.createSession(getRoleUser('guru')).token;
    pesertaToken = authService.createSession(getRoleUser('peserta')).token;
    pengawasToken = authService.createSession(getRoleUser('pengawas')).token;
  });

  after(() => {
    server?.close();
    testEnv.cleanup();
  });

  // --------------------------------------------------------------------------
  // 1. DEPENDENCY & SUPPLY CHAIN INTEGRITY
  // --------------------------------------------------------------------------
  test('1. Dependency Hygiene: vulnerable xlsx removed from package.json & package-lock.json, replaced by MIT fflate + saxen', () => {
    const rootDir = process.cwd();
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(rootDir, 'package-lock.json'), 'utf8'));

    assert.equal(pkg.dependencies?.xlsx, undefined, 'xlsx MUST NOT exist in package.json dependencies');
    assert.equal(pkg.devDependencies?.xlsx, undefined, 'xlsx MUST NOT exist in package.json devDependencies');
    assert.ok(pkg.dependencies?.fflate, 'fflate must be declared in package.json');
    assert.ok(pkg.dependencies?.saxen, 'saxen must be declared in package.json');

    assert.equal(lock.packages?.['node_modules/xlsx'], undefined, 'node_modules/xlsx MUST NOT exist in package-lock.json');
    assert.equal(lock.packages?.['node_modules/fflate']?.license, 'MIT');
    assert.equal(lock.packages?.['node_modules/saxen']?.license, 'MIT');
  });

  // --------------------------------------------------------------------------
  // 2. VALID SPREADSHEET PROCESSING (XLSX & CSV)
  // --------------------------------------------------------------------------
  test('2. Valid XLSX: normal, multi-sheet, empty cells, numbers, booleans, Unicode, long text & special sheet names', () => {
    const longText = 'Penjelasan materi panjang '.repeat(200);
    const buf = writeWorkbookToXlsxBuffer([
      {
        name: 'Data:Siswa/2026*[Utama] ExtraLongSheetNameBeyond31Chars',
        rows: [
          {
            NIS: '00987654',
            Nama: 'Aisyah Nurul — العربية & 🚀',
            Nilai: 94.5,
            Aktif: true,
            Catatan: '',
            Uraian: longText
          },
          {
            NIS: '00987655',
            Nama: 'Budi <Santoso> & "Rekan"',
            Nilai: 0,
            Aktif: false,
            Catatan: 'Lulus',
            Uraian: 'Baris 1\nBaris 2'
          }
        ]
      },
      {
        name: 'Sheet_Kosong',
        rows: []
      }
    ]);

    const parsed = readSpreadsheetWorkbook(buf, { filename: 'data_valid.xlsx' });
    assert.equal(parsed.format, 'xlsx');
    assert.equal(parsed.sheetNames.length, 2);
    assert.ok(parsed.sheetNames[0].length <= 31, 'Sheet name must be truncated to <= 31 chars');
    assert.ok(!/[:\\/?*[\]]/.test(parsed.sheetNames[0]), 'Invalid Excel sheet chars must be sanitized');

    const rows = parsed.sheets[parsed.sheetNames[0]].rows;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].NIS, '00987654', 'Leading zeros in string NIS must be preserved');
    assert.equal(rows[0].Nama, 'Aisyah Nurul — العربية & 🚀');
    assert.equal(rows[0].Nilai, 94.5);
    assert.equal(rows[0].Aktif, true);
    assert.equal(rows[0].Catatan, '');
    assert.equal(rows[0].Uraian, longText);
    assert.equal(rows[1].Nama, 'Budi <Santoso> & "Rekan"');
    assert.equal(rows[1].Nilai, 0);
    assert.equal(rows[1].Aktif, false);
    assert.equal(rows[1].Uraian, 'Baris 1\nBaris 2');

    const emptySheet = parsed.sheets['Sheet_Kosong'];
    assert.equal(emptySheet.rows.length, 0);
  });

  test('3. Valid XLSX: sharedStrings rich-text runs, phonetic run exclusion, and Excel 1900 date serials', () => {
    const sharedStringsXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3">' +
      '<si><t>Tanggal</t></si>' +
      '<si><t>Nama</t></si>' +
      '<si><r><t>Siti </t></r><r><t>Rahmawati</t></r><rPh sb="0" eb="1"><t>PHONETIC_IGNORE</t></rPh></si>' +
      '</sst>';

    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs>' +
      '</styleSheet>';

    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      // Excel serial 46023 = 2026-01-01
      '<row r="2"><c r="A2" s="1"><v>46023</v></c><c r="B2" t="s"><v>2</v></c></row>' +
      '</sheetData>' +
      '</worksheet>';

    const xlsxBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': MINIMAL_WORKBOOK,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/sharedStrings.xml': sharedStringsXml,
      'xl/styles.xml': stylesXml,
      'xl/worksheets/sheet1.xml': sheetXml
    });

    const parsed = readSpreadsheetWorkbook(xlsxBuf, { filename: 'dates_and_sst.xlsx' });
    const rows = parsed.sheets['Sheet1'].rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].Tanggal, '2026-01-01');
    assert.equal(rows[0].Nama, 'Siti Rahmawati', 'Rich text must concatenate and ignore <rPh> phonetic runs');
  });

  test('4. Valid CSV: UTF-8 BOM, quoted commas/newlines, escaped quotes, and semicolon delimiter', () => {
    const csvComma = Buffer.from('\uFEFFNIS,NAMA,CATATAN\r\n202601,"Ahmad, S.Kom","Baris 1\n""Kutipan"""\r\n', 'utf8');
    const parsedComma = readSpreadsheetWorkbook(csvComma, { filename: 'siswa.csv', allowCsv: true });
    assert.equal(parsedComma.format, 'csv');
    assert.equal(parsedComma.sheets['Sheet1'].rows.length, 1);
    assert.equal(parsedComma.sheets['Sheet1'].rows[0].Nama ?? parsedComma.sheets['Sheet1'].rows[0].NAMA, 'Ahmad, S.Kom');
    assert.equal(parsedComma.sheets['Sheet1'].rows[0].CATATAN, 'Baris 1\n"Kutipan"');

    const csvSemi = Buffer.from('NIS;NAMA;KELAS\n202602;Dewi Lestari;XII-TKJ-1\n', 'utf8');
    const parsedSemi = readSpreadsheetWorkbook(csvSemi, { filename: 'siswa_id.csv', allowCsv: true });
    assert.equal(parsedSemi.sheets['Sheet1'].rows[0].NAMA, 'Dewi Lestari');
    assert.equal(parsedSemi.sheets['Sheet1'].rows[0].KELAS, 'XII-TKJ-1');
  });

  // --------------------------------------------------------------------------
  // 3. INVALID FILE & LIMIT REJECTION
  // --------------------------------------------------------------------------
  test('5. Invalid Files: empty, fake .xlsx (HTML/PDF/JSON/text), legacy .xls OLE2, .xlsm macro, corrupt ZIP, bad MIME', () => {
    // Empty buffer
    assert.throws(
      () => readSpreadsheetWorkbook(Buffer.alloc(0), { filename: 'empty.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'EMPTY_FILE'
    );

    // Fake .xlsx payloads
    for (const fake of [
      Buffer.from('<html><body><script>alert(1)</script></body></html>', 'utf8'),
      Buffer.from('%PDF-1.7 fake pdf payload', 'utf8'),
      Buffer.from('{"not":"excel"}', 'utf8'),
      Buffer.from('just plain text pretending to be xlsx', 'utf8')
    ]) {
      assert.throws(
        () => readSpreadsheetWorkbook(fake, { filename: 'fake.xlsx' }),
        (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'INVALID_XLSX_SIGNATURE'
      );
    }

    // Legacy binary .xls (OLE2 magic) — rejected even if renamed to .xlsx
    const ole2Buf = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(64, 0x20)
    ]);
    assert.throws(
      () => readSpreadsheetWorkbook(ole2Buf, { filename: 'old.xls' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'LEGACY_XLS_REJECTED'
    );
    assert.throws(
      () => readSpreadsheetWorkbook(ole2Buf, { filename: 'disguised.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'LEGACY_XLS_REJECTED'
    );

    // Macro extensions (.xlsm / .xlsb)
    const validXlsx = writeWorkbookToXlsxBuffer([{ name: 'S1', rows: [{ A: 1 }] }]);
    assert.throws(
      () => readSpreadsheetWorkbook(validXlsx, { filename: 'macro.xlsm' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'MACRO_WORKBOOK_REJECTED'
    );
    assert.throws(
      () => readSpreadsheetWorkbook(validXlsx, { filename: 'binary.xlsb' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'MACRO_WORKBOOK_REJECTED'
    );

    // Corrupt ZIP (valid PK header, garbage body)
    const corruptZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0xde, 0xad, 0xbe, 0xef]);
    assert.throws(
      () => readSpreadsheetWorkbook(corruptZip, { filename: 'corrupt.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'CORRUPT_ZIP'
    );

    // Dangerous MIME signal
    assert.throws(
      () => validateSpreadsheetUpload(validXlsx, { filename: 'x.xlsx', mimeType: 'text/html' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'INVALID_MIME_TYPE'
    );

    // Oversized file (> 5 MB)
    const oversized = Buffer.alloc(SPREADSHEET_LIMITS.MAX_UPLOAD_BYTES + 128, 0x41);
    assert.throws(
      () => readSpreadsheetWorkbook(oversized, { filename: 'huge.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'FILE_TOO_LARGE' && e.statusCode === 413
    );

    // Missing required headers
    assert.throws(
      () => readSpreadsheetWorkbook(validXlsx, { filename: 'bad_headers.xlsx', requiredHeaders: ['NIS', 'NAMA'] }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'MISSING_REQUIRED_HEADERS'
    );
  });

  test('6. Resource Limits: maxWorksheets, maxRows, maxCols, maxCells, maxCellTextLength enforced', () => {
    // Too many worksheets
    const manySheets = Array.from({ length: 12 }, (_, i) => ({ name: `S${i + 1}`, rows: [{ A: 1 }] }));
    const manySheetsBuf = writeWorkbookToXlsxBuffer(manySheets);
    assert.throws(
      () => readSpreadsheetWorkbook(manySheetsBuf, { maxWorksheets: 10 }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'MAX_WORKSHEETS_EXCEEDED'
    );

    // Too many rows
    const manyRows = Array.from({ length: 25 }, (_, i) => ({ A: i + 1 }));
    const manyRowsBuf = writeWorkbookToXlsxBuffer([{ name: 'S1', rows: manyRows }]);
    assert.throws(
      () => readSpreadsheetWorkbook(manyRowsBuf, { maxRows: 10 }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'MAX_ROWS_EXCEEDED'
    );

    // Too many columns
    const wideRow: Record<string, number> = {};
    for (let c = 0; c < 15; c++) wideRow[`C${c}`] = c;
    const wideBuf = writeWorkbookToXlsxBuffer([{ name: 'S1', rows: [wideRow] }]);
    assert.throws(
      () => readSpreadsheetWorkbook(wideBuf, { maxCols: 10 }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'MAX_COLS_EXCEEDED'
    );

    // Too many total cells
    assert.throws(
      () => readSpreadsheetWorkbook(manyRowsBuf, { maxCells: 10 }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'MAX_CELLS_EXCEEDED'
    );

    // Cell text too long
    const hugeCellBuf = writeWorkbookToXlsxBuffer([{ name: 'S1', rows: [{ A: 'x'.repeat(200) }] }]);
    assert.throws(
      () => readSpreadsheetWorkbook(hugeCellBuf, { maxCellTextLength: 100 }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'CELL_TEXT_TOO_LONG'
    );
  });

  // --------------------------------------------------------------------------
  // 4. SECURITY EXPLOITATION PAYLOADS
  // --------------------------------------------------------------------------
  test('7. Security: Prototype Pollution blocked on XLSX & CSV headers and sheet names', () => {
    const ppSheetXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1">' +
      '<c r="A1" t="inlineStr"><is><t>__proto__</t></is></c>' +
      '<c r="B1" t="inlineStr"><is><t>constructor</t></is></c>' +
      '<c r="C1" t="inlineStr"><is><t>prototype</t></is></c>' +
      '<c r="D1" t="inlineStr"><is><t>NIS</t></is></c>' +
      '</row>' +
      '<row r="2">' +
      '<c r="A2" t="inlineStr"><is><t>{"polluted":true}</t></is></c>' +
      '<c r="B2" t="inlineStr"><is><t>evil</t></is></c>' +
      '<c r="C2" t="inlineStr"><is><t>evil2</t></is></c>' +
      '<c r="D2" t="inlineStr"><is><t>20269999</t></is></c>' +
      '</row>' +
      '</sheetData></worksheet>';

    const ppWbXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="__proto__" sheetId="1" r:id="rId1"/></sheets>' +
      '</workbook>';

    const ppBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': ppWbXml,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/worksheets/sheet1.xml': ppSheetXml
    });

    const parsed = readSpreadsheetWorkbook(ppBuf, { filename: 'pp.xlsx' });
    assert.equal(({} as any).polluted, undefined, 'Object.prototype MUST NOT be polluted');
    assert.ok(!parsed.sheetNames.includes('__proto__'), 'Dangerous sheet name __proto__ must be neutralized');
    const row = parsed.sheets[parsed.sheetNames[0]].rows[0];
    assert.equal(Object.prototype.hasOwnProperty.call(row, '__proto__'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(row, 'constructor'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(row, 'prototype'), false);
    assert.equal(row.NIS, '20269999');

    // CSV Prototype Pollution test
    const csvPP = Buffer.from('__proto__,constructor,prototype,NIS\npolluted,bad,bad,20268888\n', 'utf8');
    const parsedCsv = readSpreadsheetWorkbook(csvPP, { filename: 'pp.csv', allowCsv: true });
    assert.equal(({} as any).polluted, undefined);
    const csvRow = parsedCsv.sheets['Sheet1'].rows[0];
    assert.equal(Object.prototype.hasOwnProperty.call(csvRow, '__proto__'), false);
    assert.equal(csvRow.NIS, '20268888');
  });

  test('8. Security: XXE / DTD entity expansion, VBA Macros, External Links, Zip-Slip, Filename Traversal & ZIP Bomb blocked', () => {
    // A. XXE / DOCTYPE in worksheet XML
    const xxeSheet =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1"><c r="A1" t="inlineStr"><is><t>&xxe;</t></is></c></row>' +
      '</sheetData></worksheet>';
    const xxeBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': MINIMAL_WORKBOOK,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/worksheets/sheet1.xml': xxeSheet
    });
    assert.throws(
      () => readSpreadsheetWorkbook(xxeBuf, { filename: 'xxe.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'XML_XXE_REJECTED'
    );

    // B. Embedded VBA macro binary inside .xlsx
    const macroBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': MINIMAL_WORKBOOK,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/worksheets/sheet1.xml': MINIMAL_SHEET,
      'xl/vbaProject.bin': new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])
    });
    assert.throws(
      () => readSpreadsheetWorkbook(macroBuf, { filename: 'sneaky_macro.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'DANGEROUS_ZIP_ENTRY'
    );

    // C. External link inside .xlsx
    const extLinkBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': MINIMAL_WORKBOOK,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/worksheets/sheet1.xml': MINIMAL_SHEET,
      'xl/externalLinks/externalLink1.xml': '<externalLink/>'
    });
    assert.throws(
      () => readSpreadsheetWorkbook(extLinkBuf, { filename: 'extlink.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'DANGEROUS_ZIP_ENTRY'
    );

    // D. Zip-Slip path traversal entry inside archive
    const zipSlipBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': MINIMAL_WORKBOOK,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/worksheets/sheet1.xml': MINIMAL_SHEET,
      '../../etc/evil.txt': 'pwned'
    });
    assert.throws(
      () => readSpreadsheetWorkbook(zipSlipBuf, { filename: 'zipslip.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'DANGEROUS_ZIP_ENTRY'
    );

    // E. Filename path traversal
    const okBuf = writeWorkbookToXlsxBuffer([{ name: 'S1', rows: [{ A: 1 }] }]);
    assert.throws(
      () => readSpreadsheetWorkbook(okBuf, { filename: '../../../etc/passwd.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'INVALID_FILENAME'
    );

    // F. ZIP Bomb (1.5 MB of zeros compresses to ~1.5 KB -> ratio ~1000x > 100x limit)
    const bombPadding = 'A'.repeat(1_500_000);
    const bombBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': MINIMAL_WORKBOOK,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/worksheets/sheet1.xml': MINIMAL_SHEET,
      'xl/bomb.xml': bombPadding
    });
    assert.ok(bombBuf.length < 20_000, 'ZIP bomb payload should be tiny when compressed');
    assert.throws(
      () => readSpreadsheetWorkbook(bombBuf, { filename: 'bomb.xlsx' }),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'ZIP_BOMB_DETECTED'
    );
  });

  test('9. Security: ReDoS resilience, Formula execution disabled on read, Formula/CSV injection neutralized on write', () => {
    // A. ReDoS-oriented repetitive XML & CSV inputs must complete rapidly (< 500ms)
    const repeatedSpaces = ' '.repeat(20_000);
    const redosSheet =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      `<row r="1"><c r="A1" t="inlineStr"><is><t>Col${repeatedSpaces}1</t></is></c></row>` +
      `<row r="2"><c r="A2" t="inlineStr"><is><t>${'a=b+c-d@e '.repeat(2000)}</t></is></c></row>` +
      '</sheetData></worksheet>';
    const redosBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': MINIMAL_WORKBOOK,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/worksheets/sheet1.xml': redosSheet
    });

    const t0 = Date.now();
    const parsedRedos = readSpreadsheetWorkbook(redosBuf, { filename: 'redos.xlsx' });
    const elapsedMs = Date.now() - t0;
    assert.equal(parsedRedos.sheets['Sheet1'].rows.length, 1);
    assert.ok(elapsedMs < 500, `Linear SAX parser must not backtrack/hang (took ${elapsedMs}ms)`);

    // B. Formula <f> ignored on read (never executed)
    const formulaSheet =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Nilai</t></is></c></row>' +
      '<row r="2"><c r="A2"><f>CMD|\' /C calc\'!A0</f><v>88.5</v></c></row>' +
      '</sheetData></worksheet>';
    const formulaBuf = buildCustomZipXlsx({
      '[Content_Types].xml': MINIMAL_CONTENT_TYPES,
      '_rels/.rels': MINIMAL_RELS,
      'xl/workbook.xml': MINIMAL_WORKBOOK,
      'xl/_rels/workbook.xml.rels': MINIMAL_WB_RELS,
      'xl/worksheets/sheet1.xml': formulaSheet
    });
    const parsedFormula = readSpreadsheetWorkbook(formulaBuf, { filename: 'formula.xlsx' });
    assert.equal(parsedFormula.sheets['Sheet1'].rows[0].Nilai, 88.5);

    // C. Formula & CSV injection neutralization preserving finite numbers
    assert.equal(neutralizeSpreadsheetValue('=SUM(A1:A5)'), `'=SUM(A1:A5)`);
    assert.equal(neutralizeSpreadsheetValue('+cmd|\' /C calc\'!A0'), `'+cmd|' /C calc'!A0`);
    assert.equal(neutralizeSpreadsheetValue('-1+1'), `'-1+1`);
    assert.equal(neutralizeSpreadsheetValue('@SUM(1,2)'), `'@SUM(1,2)`);
    assert.equal(neutralizeSpreadsheetValue('\t=1+1'), `'\t=1+1`);
    assert.equal(neutralizeSpreadsheetValue('\r=1+1'), `'\r=1+1`);
    assert.equal(neutralizeSpreadsheetValue('\n=1+1'), `'\n=1+1`);
    assert.equal(neutralizeSpreadsheetValue(92.5), 92.5);
    assert.equal(neutralizeSpreadsheetValue(-15), -15);
    // Idempotency
    assert.equal(neutralizeSpreadsheetValue(`'=CMD()`), `'=CMD()`);

    const exportedXlsx = writeWorkbookToXlsxBuffer([
      {
        name: 'InjectTest',
        rows: [
          { Nama: '=HYPERLINK("http://evil.local")', Skor: 95, Negatif: -12.5, Tab: '\t=1+1' }
        ]
      }
    ]);
    const reRead = readSpreadsheetWorkbook(exportedXlsx);
    assert.equal(reRead.sheets['InjectTest'].rows[0].Nama, `'=HYPERLINK("http://evil.local")`);
    assert.equal(reRead.sheets['InjectTest'].rows[0].Skor, 95);
    assert.equal(reRead.sheets['InjectTest'].rows[0].Negatif, -12.5);
    assert.equal(reRead.sheets['InjectTest'].rows[0].Tab, `'\t=1+1`);

    const exportedCsv = writeRowsToCsvBuffer([{ Nama: '+1+1', Skor: 80 }]).toString('utf8');
    assert.ok(exportedCsv.includes("'+1+1,80"), 'CSV export must neutralize formula triggers while preserving numbers');

    // D. Safe download filename sanitization
    assert.equal(sanitizeDownloadFilename('../../evil\r\n"name', 'xlsx'), 'evil_name.xlsx');
  });

  test('10. Security: Safe temp-file helper cleans up on both success and thrown error', async () => {
    const sample = Buffer.from('test-temp');
    let capturedPath = '';

    const okResult = await withSafeTempFile(sample, 'xlsx', (p) => {
      capturedPath = p;
      assert.ok(fs.existsSync(p), 'Temp file should exist inside callback');
      assert.ok(p.includes('cbt-rayzen-spreadsheet-tmp'));
      return 'done';
    });
    assert.equal(okResult, 'done');
    assert.equal(fs.existsSync(capturedPath), false, 'Temp file MUST be deleted after success');

    let errPath = '';
    await assert.rejects(async () => {
      await withSafeTempFile(sample, 'csv', (p) => {
        errPath = p;
        assert.ok(fs.existsSync(p));
        throw new Error('simulated parse failure');
      });
    }, /simulated parse failure/);
    assert.equal(fs.existsSync(errPath), false, 'Temp file MUST be deleted even after error');
  });

  // --------------------------------------------------------------------------
  // 5. HTTP API RBAC, UPLOAD VALIDATION & EXPORT HEADERS
  // --------------------------------------------------------------------------
  test('11. API Security: RBAC enforcement (401/403), malicious uploads rejected (400/413), nosniff on exports', async () => {
    const validXlsx = importExportService.generateStudentImportTemplate();
    const validB64 = validXlsx.toString('base64');

    // Unauthenticated -> 401
    assert.equal((await apiReq('POST', '/import/students/preview', undefined, { base64Data: validB64 })).status, 401);
    assert.equal((await apiReq('GET', '/export/students')).status, 401);

    // Unauthorized role (peserta / pengawas) -> 403
    assert.equal((await apiReq('POST', '/import/students/preview', pesertaToken, { base64Data: validB64 })).status, 403);
    assert.equal((await apiReq('POST', '/import/students/preview', pengawasToken, { base64Data: validB64 })).status, 403);
    assert.equal((await apiReq('GET', '/export/students', pesertaToken)).status, 403);
    assert.equal((await apiReq('POST', '/assessment/grades/import-preview', pesertaToken, { class_id: 1, base64Data: validB64 })).status, 403);

    // Fake HTML uploaded as .xlsx -> 400
    const fakeHtmlB64 = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
    const badStudentUpload = await apiReq('POST', '/import/students/preview', adminToken, {
      base64Data: fakeHtmlB64,
      filename: 'evil.xlsx'
    });
    assert.equal(badStudentUpload.status, 400);
    assert.equal(badStudentUpload.data.code, 'INVALID_XLSX_SIGNATURE');

    // Legacy .xls uploaded to question bank preview -> 400
    const ole2B64 = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(32)
    ]).toString('base64');
    const badQbUpload = await apiReq('POST', '/import/question-bank/1/preview', adminToken, {
      base64Data: ole2B64,
      filename: 'legacy.xls'
    });
    assert.equal(badQbUpload.status, 400);
    assert.equal(badQbUpload.data.code, 'LEGACY_XLS_REJECTED');

    // Path traversal filename on assessment grade import -> 400
    const badGradeUpload = await apiReq('POST', '/assessment/grades/import-preview', adminToken, {
      class_id: 1,
      base64Data: validB64,
      filename: '../../etc/passwd.xlsx'
    });
    assert.equal(badGradeUpload.status, 400);
    assert.equal(badGradeUpload.data.code, 'INVALID_FILENAME');

    // Oversized base64 payload (> 5 MB) -> 413
    const hugeB64 = Buffer.alloc(5 * 1024 * 1024 + 512, 0x41).toString('base64');
    const hugeRes = await apiReq('POST', '/import/students/preview', adminToken, {
      base64Data: hugeB64,
      filename: 'huge.xlsx'
    });
    assert.equal(hugeRes.status, 413);
    assert.equal(hugeRes.data.code, 'FILE_TOO_LARGE');

    // Base64 decode pre-check directly rejects huge payloads
    assert.throws(
      () => decodeBase64SpreadsheetUpload(hugeB64),
      (e: any) => e instanceof SpreadsheetSecurityError && e.code === 'FILE_TOO_LARGE'
    );

    // Export headers contain X-Content-Type-Options: nosniff and safe Content-Disposition
    const expRes = await apiReq('GET', '/export/students?format=xlsx', adminToken);
    assert.equal(expRes.status, 200);
    assert.equal(expRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(expRes.headers.get('content-disposition') || '', /^attachment; filename="[A-Za-z0-9._-]+\.xlsx"$/);
  });

  // --------------------------------------------------------------------------
  // 6. FULL REGRESSION ACROSS ALL 5 SERVICES & TRANSACTION ROLLBACK
  // --------------------------------------------------------------------------
  test('12. Full Regression: All 5 services generate valid readable .xlsx/.csv workbooks & rollback cleanly on DB failure', () => {
    // 1. importExportService templates & exports
    const studentTpl = importExportService.generateStudentImportTemplate();
    const parsedStTpl = readSpreadsheetWorkbook(studentTpl);
    assert.deepEqual(parsedStTpl.sheetNames, ['Template_Siswa', 'Petunjuk']);

    const qbTpl = importExportService.generateQuestionBankExcelTemplate();
    const parsedQbTpl = readSpreadsheetWorkbook(qbTpl);
    assert.deepEqual(parsedQbTpl.sheetNames, ['Format_Soal_TKA', 'Petunjuk_Pengisian']);
    assert.equal(parsedQbTpl.sheets['Format_Soal_TKA'].rows.length, 5);

    const studentsXlsx = importExportService.exportStudentsToBuffer('xlsx');
    assert.ok(readSpreadsheetWorkbook(studentsXlsx).sheetNames.includes('Data Peserta TKA'));

    const studentsCsv = importExportService.exportStudentsToBuffer('csv');
    assert.ok(studentsCsv.toString('utf8').includes('Nama Lengkap'));

    const resultsXlsx = importExportService.exportExamResultsToBuffer(1, 'xlsx');
    assert.ok(readSpreadsheetWorkbook(resultsXlsx).sheetNames.includes('Rekapitulasi Nilai TKA'));

    const monitoringXlsx = importExportService.exportQuestionBankMonitoringToBuffer({});
    assert.ok(readSpreadsheetWorkbook(monitoringXlsx).sheetNames.includes('Monitoring Penyusunan Soal'));

    const qbExportXlsx = importExportService.exportQuestionBankToExcelBuffer(1);
    assert.deepEqual(readSpreadsheetWorkbook(qbExportXlsx).sheetNames, ['Format_Soal_TKA', 'Identitas_Bank_Soal']);

    // 2. examOperationsService
    const gradeRecapXlsx = examOperationsService.exportGradeRecapToBuffer({});
    assert.ok(readSpreadsheetWorkbook(gradeRecapXlsx).sheetNames.includes('Rekap Nilai'));

    // 3. assessmentService template -> preview round-trip -> export
    const firstClass = db.prepare('SELECT id FROM classes LIMIT 1').get() as { id: number };
    const gradeTpl = assessmentService.generateGradeImportTemplate(firstClass.id);
    const parsedGradeTpl = readSpreadsheetWorkbook(gradeTpl);
    assert.ok(parsedGradeTpl.sheetNames.includes('Template_Input_Nilai'));
    const filledGradeBuf = writeWorkbookToXlsxBuffer([
      {
        name: 'Template_Input_Nilai',
        rows: parsedGradeTpl.sheets['Template_Input_Nilai'].rows.slice(0, 1).map((r) => ({
          ...r,
          Nilai: 88,
          Catatan: 'Sangat Baik'
        }))
      }
    ]);
    const gradePreview = assessmentService.previewGradeExcelImport({
      classId: firstClass.id,
      base64Data: filledGradeBuf.toString('base64'),
      filename: 'nilai_kelas.xlsx'
    });
    assert.equal(gradePreview.totalRows, 1);
    assert.equal(gradePreview.validCount, 1);
    assert.equal(gradePreview.rows[0].score, 88);

    const gradeEntriesXlsx = assessmentService.exportGradeEntriesExcel({});
    assert.ok(readSpreadsheetWorkbook(gradeEntriesXlsx).sheetNames.includes('Daftar_Nilai'));

    // 4. studentPortalService
    const firstTeacher = db.prepare('SELECT id FROM teachers LIMIT 1').get() as { id: number };
    const teacherGradesXlsx = studentPortalService.exportTeacherClassGradesToBuffer(firstTeacher.id, {});
    assert.ok(readSpreadsheetWorkbook(teacherGradesXlsx).sheetNames.includes('Nilai_Kelas_Saya'));

    // 5. elearningService
    const attendanceXlsx = elearningService.exportMonthlyAttendanceExcel({ year: 2026, month: 12 });
    assert.ok(readSpreadsheetWorkbook(attendanceXlsx).sheetNames[0].startsWith('Kehadiran_'));

    const assignmentRecapXlsx = elearningService.exportAssignmentRecapExcel({});
    assert.ok(readSpreadsheetWorkbook(assignmentRecapXlsx).sheetNames.includes('Rekap_Nilai_Tugas'));

    // 6. Transaction rollback guarantee on question import DB error
    const beforeCount = (db.prepare('SELECT COUNT(*) as c FROM questions WHERE question_bank_id = 1').get() as { c: number }).c;
    // Inject a temporary trigger that aborts on the 2nd insert to verify full transaction rollback
    db.exec(`
      CREATE TEMP TRIGGER test_abort_second_insert
      BEFORE INSERT ON questions
      WHEN NEW.question_text = 'TRIGGER_ROLLBACK_NOW'
      BEGIN
        SELECT RAISE(ABORT, 'SIMULATED_DB_FAILURE');
      END;
    `);
    try {
      assert.throws(() => {
        importExportService.importParsedQuestionsToBank(1, [
          {
            rowNum: 2,
            questionNumber: 1,
            questionType: 4,
            typeName: 'Isian Singkat',
            questionText: 'Soal Pertama Sebelum Rollback',
            options: [],
            answerKey: 'OK',
            difficulty: 1,
            points: 1,
            isValid: true,
            errors: []
          },
          {
            rowNum: 3,
            questionNumber: 2,
            questionType: 4,
            typeName: 'Isian Singkat',
            questionText: 'TRIGGER_ROLLBACK_NOW',
            options: [],
            answerKey: 'FAIL',
            difficulty: 1,
            points: 1,
            isValid: true,
            errors: []
          }
        ]);
      }, /SIMULATED_DB_FAILURE/);
    } finally {
      db.exec('DROP TRIGGER IF EXISTS temp.test_abort_second_insert;');
    }
    const afterCount = (db.prepare('SELECT COUNT(*) as c FROM questions WHERE question_bank_id = 1').get() as { c: number }).c;
    assert.equal(afterCount, beforeCount, 'Failed batch import MUST roll back completely with zero partial rows');
  });
});
