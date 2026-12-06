/**
 * CBT RAYZEN — Hardened Native Spreadsheet Engine (Phase 10.2)
 *
 * Replaces vulnerable SheetJS `xlsx@0.18.5` (GHSA-4r6h-8v6p-xvw6 Prototype Pollution,
 * GHSA-5pgg-2g8v-p4x9 ReDoS) with a zero-advisory synchronous OOXML (.xlsx) and
 * RFC 4180 (.csv) engine built on `fflate` (MIT) and `saxen` (MIT).
 *
 * Security Guarantees:
 * - Zero Prototype Pollution (blocked keys + safe property assignment)
 * - Zero ReDoS (linear SAX XML parsing & state-machine CSV parsing + deadline guards)
 * - Zero XXE / DTD expansion (explicit rejection of <!DOCTYPE and <!ENTITY)
 * - Zero Macro / External Link execution (rejects vbaProject.bin, activeX, externalLinks, .xlsm/.xlsb/.xls)
 * - ZIP Bomb & Zip-Slip protection (entry count, uncompressed size, compression ratio, traversal guards)
 * - Formula evaluation disabled (ignores <f> elements on read; neutralizes formula injection on write)
 * - Strict resource bounds (file size, sheet count, row count, column count, cell count, cell text length)
 * - In-memory parsing by default (plus confined safe temp-file helper with guaranteed cleanup)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync, type UnzipFileInfo } from 'fflate';
import { Parser as SaxParser, decode as decodeXmlEntities } from 'saxen';

export const SPREADSHEET_LIMITS = {
  MAX_UPLOAD_BYTES: 5 * 1024 * 1024, // 5 MB default upload limit
  ABSOLUTE_MAX_UPLOAD_BYTES: 10 * 1024 * 1024, // 10 MB absolute ceiling
  MAX_WORKSHEETS: 10,
  MAX_ROWS: 5_000,
  MAX_COLS: 60,
  MAX_CELLS: 100_000,
  MAX_CELL_TEXT_LENGTH: 65_536,
  MAX_ZIP_ENTRIES: 200,
  MAX_SINGLE_UNCOMPRESSED_BYTES: 15 * 1024 * 1024, // 15 MB
  MAX_TOTAL_UNCOMPRESSED_BYTES: 25 * 1024 * 1024, // 25 MB
  MAX_COMPRESSION_RATIO: 100,
  COMPRESSION_RATIO_MIN_UNCOMPRESSED_BYTES: 100 * 1024, // Check ratio above 100 KB
  PARSE_TIMEOUT_MS: 5_000
} as const;

export class SpreadsheetSecurityError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(message: string, code: string = 'SPREADSHEET_INVALID', statusCode: number = 400) {
    super(message);
    this.name = 'SpreadsheetSecurityError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type SpreadsheetCellValue = string | number | boolean;
export type SpreadsheetRowObject = Record<string, SpreadsheetCellValue>;

export interface ParsedWorksheet {
  name: string;
  headers: string[];
  rows: SpreadsheetRowObject[];
  rowCount: number;
  colCount: number;
}

export interface ParsedWorkbook {
  format: 'xlsx' | 'csv';
  sheetNames: string[];
  sheets: Record<string, ParsedWorksheet>;
}

export interface ReadSpreadsheetOptions {
  filename?: string;
  mimeType?: string;
  allowCsv?: boolean;
  maxBytes?: number;
  maxWorksheets?: number;
  maxRows?: number;
  maxCols?: number;
  maxCells?: number;
  maxCellTextLength?: number;
  timeoutMs?: number;
  requiredHeaders?: string[];
}

export interface WorksheetWriteSpec {
  name: string;
  rows: Array<Record<string, unknown>>;
  headers?: string[];
}

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const FORMULA_TRIGGER_REGEX = /^[\s]*[=+\-@]|^[\t\r\n]/;
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

const DISALLOWED_MIME_PREFIXES = [
  'text/html',
  'application/javascript',
  'text/javascript',
  'application/x-javascript',
  'application/x-msdownload',
  'application/x-dosexec',
  'application/x-sh',
  'application/pdf',
  'application/xml',
  'text/xml',
  'image/',
  'audio/',
  'video/'
];

const BUILTIN_DATE_NUM_FMT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDangerousKey(key: string): boolean {
  return DANGEROUS_OBJECT_KEYS.has(key.trim().toLowerCase());
}

function setSafeProp<T, V extends T>(target: Record<string, T>, key: string, value: V): void {
  if (!key || isDangerousKey(key)) return;
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}

function stripXmlNamespace(name: string): string {
  const idx = name.indexOf(':');
  return idx === -1 ? name : name.slice(idx + 1);
}

function checkDeadline(deadline: number): void {
  if (Date.now() > deadline) {
    throw new SpreadsheetSecurityError(
      'Proses pembacaan berkas spreadsheet melebihi batas waktu pemrosesan yang diizinkan.',
      'PARSE_TIMEOUT',
      408
    );
  }
}

/**
 * Neutralizes spreadsheet formula injection (CSV/XLSX injection) while preserving
 * finite numeric values and booleans cleanly. Idempotent for already-prefixed values.
 */
export function neutralizeSpreadsheetValue(value: unknown): string | number | boolean {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  if (typeof value === 'boolean') {
    return value;
  }
  const str = String(value);
  if (str.length === 0) return '';
  if (FORMULA_TRIGGER_REGEX.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Sanitizes a filename for HTTP Content-Disposition attachment headers.
 */
export function sanitizeDownloadFilename(baseName: string, extension: 'xlsx' | 'csv'): string {
  const cleaned = String(baseName || 'export')
    .replace(/[\r\n\0]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 120);
  const safeBase = cleaned || 'export';
  const suffix = `.${extension}`;
  return safeBase.toLowerCase().endsWith(suffix) ? safeBase : `${safeBase}${suffix}`;
}

/**
 * Decodes a base64 upload string (with or without data URL prefix) safely with
 * pre-decode byte-budget enforcement to prevent memory exhaustion.
 */
export function decodeBase64SpreadsheetUpload(
  base64Input: string,
  maxBytes: number = SPREADSHEET_LIMITS.MAX_UPLOAD_BYTES
): Buffer {
  const effectiveMax = Math.min(Math.max(1, maxBytes), SPREADSHEET_LIMITS.ABSOLUTE_MAX_UPLOAD_BYTES);
  const rawInput = String(base64Input || '').trim();
  if (!rawInput) {
    throw new SpreadsheetSecurityError('Data berkas spreadsheet kosong.', 'EMPTY_FILE', 400);
  }

  let payload = rawInput;
  const markerIdx = payload.indexOf(';base64,');
  if (markerIdx !== -1) {
    payload = payload.slice(markerIdx + 8);
  }
  payload = payload.replace(/\s+/g, '');
  if (!payload) {
    throw new SpreadsheetSecurityError('Data berkas spreadsheet kosong.', 'EMPTY_FILE', 400);
  }

  // Approximate decoded byte length before allocating buffer
  const estimatedBytes = Math.ceil((payload.length * 3) / 4);
  if (estimatedBytes > effectiveMax + 64) {
    throw new SpreadsheetSecurityError(
      `Ukuran berkas melebihi batas maksimal ${Math.round(effectiveMax / (1024 * 1024))} MB.`,
      'FILE_TOO_LARGE',
      413
    );
  }

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(payload) || payload.length % 4 === 1) {
    throw new SpreadsheetSecurityError('Format encoding berkas tidak valid (base64 rusak).', 'INVALID_BASE64', 400);
  }

  const buffer = Buffer.from(payload, 'base64');
  if (buffer.length === 0) {
    throw new SpreadsheetSecurityError('Berkas spreadsheet kosong.', 'EMPTY_FILE', 400);
  }
  if (buffer.length > effectiveMax) {
    throw new SpreadsheetSecurityError(
      `Ukuran berkas melebihi batas maksimal ${Math.round(effectiveMax / (1024 * 1024))} MB.`,
      'FILE_TOO_LARGE',
      413
    );
  }
  return buffer;
}

/**
 * Validates filename, MIME signal, byte limits, and magic bytes before parsing.
 */
export function validateSpreadsheetUpload(
  buffer: Buffer,
  options: Pick<ReadSpreadsheetOptions, 'filename' | 'mimeType' | 'allowCsv' | 'maxBytes'> = {}
): { format: 'xlsx' | 'csv'; safeFilename: string } {
  const allowCsv = Boolean(options.allowCsv);
  const maxBytes = Math.min(
    options.maxBytes ?? SPREADSHEET_LIMITS.MAX_UPLOAD_BYTES,
    SPREADSHEET_LIMITS.ABSOLUTE_MAX_UPLOAD_BYTES
  );

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new SpreadsheetSecurityError('Berkas spreadsheet kosong.', 'EMPTY_FILE', 400);
  }
  if (buffer.length > maxBytes) {
    throw new SpreadsheetSecurityError(
      `Ukuran berkas melebihi batas maksimal ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      'FILE_TOO_LARGE',
      413
    );
  }

  // Validate optional MIME type signal
  if (options.mimeType) {
    const normalizedMime = String(options.mimeType).trim().toLowerCase();
    for (const blocked of DISALLOWED_MIME_PREFIXES) {
      if (normalizedMime === blocked || (blocked.endsWith('/') && normalizedMime.startsWith(blocked))) {
        throw new SpreadsheetSecurityError(
          `Tipe MIME "${options.mimeType}" tidak diizinkan untuk berkas spreadsheet.`,
          'INVALID_MIME_TYPE',
          400
        );
      }
    }
  }

  // Validate filename against traversal / dangerous extensions
  let rawFilename = options.filename ? String(options.filename).trim() : '';
  if (rawFilename) {
    if (
      rawFilename.includes('\0') ||
      rawFilename.includes('..') ||
      rawFilename.includes('/') ||
      rawFilename.includes('\\') ||
      /[\r\n]/.test(rawFilename)
    ) {
      throw new SpreadsheetSecurityError(
        'Nama berkas mengandung karakter path traversal atau kontrol yang tidak diizinkan.',
        'INVALID_FILENAME',
        400
      );
    }
  }

  const ext = rawFilename ? path.extname(rawFilename).toLowerCase() : '';
  if (ext === '.xlsm' || ext === '.xlsb' || ext === '.xltm' || ext === '.xlam') {
    throw new SpreadsheetSecurityError(
      `Format Excel bermakro (${ext}) ditolak demi keamanan. Gunakan format .xlsx standar tanpa makro.`,
      'MACRO_WORKBOOK_REJECTED',
      400
    );
  }
  if (ext === '.xls') {
    throw new SpreadsheetSecurityError(
      'Format Excel lama (.xls) tidak didukung demi keamanan. Silakan simpan ulang berkas sebagai .xlsx.',
      'LEGACY_XLS_REJECTED',
      400
    );
  }
  if (ext && ext !== '.xlsx' && !(allowCsv && ext === '.csv')) {
    throw new SpreadsheetSecurityError(
      allowCsv
        ? `Ekstensi berkas "${ext}" tidak didukung. Gunakan format .xlsx atau .csv.`
        : `Ekstensi berkas "${ext}" tidak didukung. Gunakan format .xlsx.`,
      'UNSUPPORTED_EXTENSION',
      400
    );
  }

  // Check OLE2 binary header (legacy .xls masquerading as .xlsx or .csv)
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(OLE2_MAGIC)) {
    throw new SpreadsheetSecurityError(
      'Berkas terdeteksi sebagai format biner Excel lama (.xls / OLE2) yang ditolak demi keamanan. Simpan ulang sebagai .xlsx.',
      'LEGACY_XLS_REJECTED',
      400
    );
  }

  const hasZipSignature =
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06);

  if (ext === '.csv') {
    if (!allowCsv) {
      throw new SpreadsheetSecurityError('Format .csv tidak diizinkan pada fitur ini. Gunakan .xlsx.', 'UNSUPPORTED_EXTENSION', 400);
    }
    if (hasZipSignature) {
      throw new SpreadsheetSecurityError('Berkas berekstensi .csv tetapi berisi arsip biner ZIP.', 'SPOOFED_CSV', 400);
    }
    validateCsvBufferSafety(buffer);
    return { format: 'csv', safeFilename: rawFilename || 'import.csv' };
  }

  if (ext === '.xlsx' || !allowCsv) {
    if (!hasZipSignature) {
      throw new SpreadsheetSecurityError(
        'Berkas bukan dokumen Excel (.xlsx) yang valid (signature OOXML/ZIP tidak sesuai).',
        'INVALID_XLSX_SIGNATURE',
        400
      );
    }
    return { format: 'xlsx', safeFilename: rawFilename || 'import.xlsx' };
  }

  // allowCsv === true and no extension provided: infer from magic bytes
  if (hasZipSignature) {
    return { format: 'xlsx', safeFilename: 'import.xlsx' };
  }
  validateCsvBufferSafety(buffer);
  return { format: 'csv', safeFilename: 'import.csv' };
}

function validateCsvBufferSafety(buffer: Buffer): void {
  // Reject NUL bytes (binary masquerading as CSV)
  const sampleLen = Math.min(buffer.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buffer[i] === 0x00) {
      throw new SpreadsheetSecurityError('Berkas CSV mengandung byte biner (NUL) yang tidak valid.', 'BINARY_CSV_REJECTED', 400);
    }
  }
  const head = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8').trimStart();
  if (head.startsWith('%PDF-')) {
    throw new SpreadsheetSecurityError('Berkas adalah dokumen PDF, bukan spreadsheet CSV.', 'SPOOFED_CSV', 400);
  }
  if (/^<!doctype\s+html\b|^<html\b|^<script\b/i.test(head)) {
    throw new SpreadsheetSecurityError('Berkas HTML/script tidak diizinkan sebagai CSV.', 'SPOOFED_CSV', 400);
  }
}

function isDangerousZipEntry(entryName: string): string | null {
  if (!entryName || entryName.includes('\0')) {
    return 'Entri ZIP tidak valid.';
  }
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
    return `Entri arsip ZIP mengandung path traversal yang dilarang: ${entryName}`;
  }
  const lower = normalized.toLowerCase();
  if (lower.includes('vbaproject.bin') || lower.endsWith('.bin') && lower.includes('vba')) {
    return 'Berkas Excel mengandung makro VBA (vbaProject.bin) yang ditolak demi keamanan.';
  }
  if (lower.startsWith('xl/externallinks/') || lower.includes('/externallinks/')) {
    return 'Berkas Excel mengandung tautan eksternal (externalLinks) yang ditolak demi keamanan.';
  }
  if (lower.startsWith('xl/activex/') || lower.includes('/activex/')) {
    return 'Berkas Excel mengandung kontrol ActiveX yang ditolak demi keamanan.';
  }
  if (lower.startsWith('xl/embeddings/') || /\.(exe|dll|bat|cmd|ps1|vbs|js|scr|msi|com)$/.test(lower)) {
    return 'Berkas Excel mengandung objek tertanam/eksekusi yang ditolak demi keamanan.';
  }
  return null;
}

function isRelevantOoxmlEntry(entryName: string): boolean {
  const lower = entryName.replace(/\\/g, '/').toLowerCase();
  if (lower === '[content_types].xml') return true;
  if (lower === '_rels/.rels') return true;
  if (lower === 'xl/workbook.xml') return true;
  if (lower === 'xl/_rels/workbook.xml.rels') return true;
  if (lower === 'xl/sharedstrings.xml') return true;
  if (lower === 'xl/styles.xml') return true;
  if (lower.startsWith('xl/worksheets/') && lower.endsWith('.xml')) return true;
  return false;
}

function extractSafeXlsxEntries(buffer: Buffer): Map<string, string> {
  const uint8 = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let entryCount = 0;
  let declaredTotalUncompressed = 0;
  const compressedSizes = new Map<string, number>();
  let filterError: SpreadsheetSecurityError | null = null;

  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(uint8, {
      filter(file: UnzipFileInfo) {
        if (filterError) return false;
        entryCount++;
        if (entryCount > SPREADSHEET_LIMITS.MAX_ZIP_ENTRIES) {
          filterError = new SpreadsheetSecurityError(
            `Jumlah entri arsip ZIP melebihi batas maksimal (${SPREADSHEET_LIMITS.MAX_ZIP_ENTRIES}).`,
            'ZIP_ENTRY_LIMIT_EXCEEDED',
            400
          );
          return false;
        }

        const dangerReason = isDangerousZipEntry(file.name);
        if (dangerReason) {
          filterError = new SpreadsheetSecurityError(dangerReason, 'DANGEROUS_ZIP_ENTRY', 400);
          return false;
        }

        if (file.originalSize > SPREADSHEET_LIMITS.MAX_SINGLE_UNCOMPRESSED_BYTES) {
          filterError = new SpreadsheetSecurityError(
            'Ukuran entri tidak terkompresi melebihi batas keamanan (indikasi ZIP bomb).',
            'ZIP_BOMB_DETECTED',
            400
          );
          return false;
        }

        declaredTotalUncompressed += file.originalSize;
        if (declaredTotalUncompressed > SPREADSHEET_LIMITS.MAX_TOTAL_UNCOMPRESSED_BYTES) {
          filterError = new SpreadsheetSecurityError(
            'Total ukuran tidak terkompresi berkas .xlsx melebihi batas keamanan (indikasi ZIP bomb).',
            'ZIP_BOMB_DETECTED',
            400
          );
          return false;
        }

        if (
          file.originalSize > SPREADSHEET_LIMITS.COMPRESSION_RATIO_MIN_UNCOMPRESSED_BYTES &&
          file.size > 0 &&
          file.originalSize / file.size > SPREADSHEET_LIMITS.MAX_COMPRESSION_RATIO
        ) {
          filterError = new SpreadsheetSecurityError(
            'Rasio kompresi berkas .xlsx tidak wajar (indikasi ZIP bomb ditolak).',
            'ZIP_BOMB_DETECTED',
            400
          );
          return false;
        }

        compressedSizes.set(file.name.replace(/\\/g, '/').toLowerCase(), file.size);
        return isRelevantOoxmlEntry(file.name);
      }
    });
  } catch (err: unknown) {
    if (err instanceof SpreadsheetSecurityError) throw err;
    throw new SpreadsheetSecurityError(
      'Berkas .xlsx rusak atau tidak dapat didekompresi sebagai arsip ZIP/OOXML yang valid.',
      'CORRUPT_ZIP',
      400
    );
  }

  if (filterError) {
    throw filterError;
  }

  // Post-decompression actual byte budget verification (guards against spoofed ZIP headers)
  let actualTotalBytes = 0;
  const entries = new Map<string, string>();
  const decoder = new TextDecoder('utf-8', { fatal: false });

  for (const [rawName, bytes] of Object.entries(extracted)) {
    const key = rawName.replace(/\\/g, '/').toLowerCase();
    if (bytes.byteLength > SPREADSHEET_LIMITS.MAX_SINGLE_UNCOMPRESSED_BYTES) {
      throw new SpreadsheetSecurityError(
        'Ukuran hasil dekompresi entri XML melebihi batas keamanan (indikasi ZIP bomb).',
        'ZIP_BOMB_DETECTED',
        400
      );
    }
    actualTotalBytes += bytes.byteLength;
    if (actualTotalBytes > SPREADSHEET_LIMITS.MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new SpreadsheetSecurityError(
        'Total ukuran hasil dekompresi .xlsx melebihi batas keamanan (indikasi ZIP bomb).',
        'ZIP_BOMB_DETECTED',
        400
      );
    }
    const compSize = compressedSizes.get(key) ?? 0;
    if (
      bytes.byteLength > SPREADSHEET_LIMITS.COMPRESSION_RATIO_MIN_UNCOMPRESSED_BYTES &&
      compSize > 0 &&
      bytes.byteLength / compSize > SPREADSHEET_LIMITS.MAX_COMPRESSION_RATIO
    ) {
      throw new SpreadsheetSecurityError(
        'Rasio kompresi aktual berkas .xlsx melebihi batas keamanan (indikasi ZIP bomb).',
        'ZIP_BOMB_DETECTED',
        400
      );
    }

    const xmlText = decoder.decode(bytes);
    if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xmlText)) {
      throw new SpreadsheetSecurityError(
        'Berkas XML mengandung deklarasi DOCTYPE/ENTITY (indikasi XXE) yang ditolak demi keamanan.',
        'XML_XXE_REJECTED',
        400
      );
    }
    entries.set(key, xmlText);
  }

  if (!entries.has('xl/workbook.xml')) {
    throw new SpreadsheetSecurityError(
      'Struktur berkas .xlsx tidak lengkap (xl/workbook.xml tidak ditemukan).',
      'INVALID_OOXML_STRUCTURE',
      400
    );
  }

  return entries;
}

function parseXmlSafely(
  xml: string,
  deadline: number,
  handlers: {
    onOpenTag?: (localName: string, attrs: Record<string, string>, selfClosing: boolean) => void;
    onCloseTag?: (localName: string, selfClosing: boolean) => void;
    onText?: (decodedText: string) => void;
  }
): void {
  checkDeadline(deadline);
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new SpreadsheetSecurityError(
      'Deklarasi DOCTYPE/ENTITY (XXE) dalam XML ditolak demi keamanan.',
      'XML_XXE_REJECTED',
      400
    );
  }

  const parser = new SaxParser();
  let ops = 0;
  let parseError: Error | null = null;

  parser.on('error', (err) => {
    if (!parseError) {
      parseError =
        err instanceof Error
          ? new SpreadsheetSecurityError(`XML spreadsheet rusak: ${err.message}`, 'MALFORMED_XML', 400)
          : new SpreadsheetSecurityError(`XML spreadsheet rusak: ${String(err)}`, 'MALFORMED_XML', 400);
    }
  });

  if (handlers.onOpenTag) {
    const cb = handlers.onOpenTag;
    parser.on('openTag', (elementName, attrGetter, decodeEntities, selfClosing) => {
      if (parseError) return;
      if (++ops % 2000 === 0) checkDeadline(deadline);
      const rawAttrs = attrGetter();
      const safeAttrs: Record<string, string> = Object.create(null);
      for (const [k, v] of Object.entries(rawAttrs)) {
        if (isDangerousKey(k)) continue;
        safeAttrs[k] = decodeEntities(v);
        const localAttr = stripXmlNamespace(k);
        if (localAttr !== k && !isDangerousKey(localAttr) && !(localAttr in safeAttrs)) {
          safeAttrs[localAttr] = safeAttrs[k];
        }
      }
      cb(stripXmlNamespace(elementName), safeAttrs, selfClosing);
    });
  }

  if (handlers.onText) {
    const cb = handlers.onText;
    parser.on('text', (value, decodeEntities) => {
      if (parseError) return;
      if (++ops % 2000 === 0) checkDeadline(deadline);
      cb(decodeEntities(value));
    });
  }

  if (handlers.onCloseTag) {
    const cb = handlers.onCloseTag;
    parser.on('closeTag', (elementName, _decodeEntities, selfClosing) => {
      if (parseError) return;
      if (++ops % 2000 === 0) checkDeadline(deadline);
      cb(stripXmlNamespace(elementName), selfClosing);
    });
  }

  parser.parse(xml);
  if (parseError) {
    throw parseError;
  }
}

function parseWorkbookMeta(
  workbookXml: string,
  relsXml: string | undefined,
  maxWorksheets: number,
  deadline: number
): { date1904: boolean; sheets: Array<{ name: string; target: string }> } {
  const relMap = new Map<string, string>();
  if (relsXml) {
    parseXmlSafely(relsXml, deadline, {
      onOpenTag(localName, attrs) {
        if (localName === 'Relationship' && attrs.Id && attrs.Target) {
          let target = attrs.Target.replace(/\\/g, '/').trim();
          if (target.startsWith('/')) target = target.slice(1);
          if (!target.toLowerCase().startsWith('xl/')) {
            target = `xl/${target.replace(/^\.\//, '')}`;
          }
          relMap.set(attrs.Id, target.toLowerCase());
        }
      }
    });
  }

  let date1904 = false;
  const sheets: Array<{ name: string; target: string }> = [];

  parseXmlSafely(workbookXml, deadline, {
    onOpenTag(localName, attrs) {
      if (localName === 'workbookPr' && (attrs.date1904 === '1' || attrs.date1904 === 'true')) {
        date1904 = true;
      }
      if (localName === 'sheet') {
        const name = String(attrs.name || '').trim() || `Sheet${sheets.length + 1}`;
        const relId = attrs['r:id'] || attrs.id || '';
        const target = relMap.get(relId) || `xl/worksheets/sheet${sheets.length + 1}.xml`;
        sheets.push({ name, target });
        if (sheets.length > maxWorksheets) {
          throw new SpreadsheetSecurityError(
            `Jumlah lembar kerja (sheet) melebihi batas maksimal (${maxWorksheets}).`,
            'MAX_WORKSHEETS_EXCEEDED',
            400
          );
        }
      }
    }
  });

  if (sheets.length === 0) {
    throw new SpreadsheetSecurityError('Berkas spreadsheet tidak memiliki lembar kerja (sheet).', 'NO_WORKSHEETS', 400);
  }

  return { date1904, sheets };
}

function parseSharedStrings(
  sharedStringsXml: string | undefined,
  maxCellTextLength: number,
  deadline: number
): string[] {
  if (!sharedStringsXml) return [];
  const strings: string[] = [];
  let inSi = false;
  let inT = false;
  let inPhonetic = false;
  let current = '';

  parseXmlSafely(sharedStringsXml, deadline, {
    onOpenTag(localName, _attrs, selfClosing) {
      if (localName === 'si') {
        inSi = true;
        current = '';
        if (selfClosing) {
          strings.push('');
          inSi = false;
        }
      } else if (localName === 'rPh') {
        if (!selfClosing) inPhonetic = true;
      } else if (localName === 't' && inSi && !inPhonetic) {
        if (!selfClosing) inT = true;
      }
    },
    onText(text) {
      if (inSi && inT && !inPhonetic) {
        if (current.length + text.length > maxCellTextLength) {
          throw new SpreadsheetSecurityError(
            `Panjang teks pada salah satu sel melebihi batas maksimal (${maxCellTextLength} karakter).`,
            'CELL_TEXT_TOO_LONG',
            400
          );
        }
        current += text;
      }
    },
    onCloseTag(localName) {
      if (localName === 't') {
        inT = false;
      } else if (localName === 'rPh') {
        inPhonetic = false;
      } else if (localName === 'si') {
        strings.push(current);
        inSi = false;
        inT = false;
        inPhonetic = false;
        current = '';
      }
    }
  });

  return strings;
}

function isDateFormatCode(formatCode: string): boolean {
  // Strip quoted literals, bracketed locale/color tokens, and escaped chars
  const cleaned = formatCode
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
    .toLowerCase();
  if (cleaned.includes('@') || cleaned.includes('#') || cleaned.includes('0.0')) {
    // Numeric/text format unless it clearly has date separators with y/d
    return /\b[yd]{2,4}\b/.test(cleaned) && /[/-]/.test(cleaned);
  }
  return /[yd]/.test(cleaned) || (cleaned.includes('m') && /[/: -]/.test(cleaned));
}

function parseDateStyleIndices(stylesXml: string | undefined, deadline: number): Set<number> {
  const dateStyleIndices = new Set<number>();
  if (!stylesXml) return dateStyleIndices;

  const customDateFmtIds = new Set<number>();
  let inCellXfs = false;
  let xfIndex = 0;

  parseXmlSafely(stylesXml, deadline, {
    onOpenTag(localName, attrs, selfClosing) {
      if (localName === 'numFmt' && attrs.numFmtId && attrs.formatCode) {
        const id = Number(attrs.numFmtId);
        if (Number.isInteger(id) && isDateFormatCode(attrs.formatCode)) {
          customDateFmtIds.add(id);
        }
      } else if (localName === 'cellXfs') {
        if (!selfClosing) inCellXfs = true;
      } else if (localName === 'xf' && inCellXfs) {
        const numFmtId = Number(attrs.numFmtId || 0);
        if (BUILTIN_DATE_NUM_FMT_IDS.has(numFmtId) || customDateFmtIds.has(numFmtId)) {
          dateStyleIndices.add(xfIndex);
        }
        xfIndex++;
      }
    },
    onCloseTag(localName) {
      if (localName === 'cellXfs') {
        inCellXfs = false;
      }
    }
  });

  return dateStyleIndices;
}

function excelSerialToIsoDate(serial: number, date1904: boolean): string {
  if (!Number.isFinite(serial)) return '';
  let days = Math.floor(serial);
  const fraction = serial - days;
  if (!date1904 && days > 0 && days < 60) {
    days += 1;
  }
  const epochMs = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const totalMs = epochMs + days * 86_400_000 + Math.round(fraction * 86_400_000);
  const d = new Date(totalMs);
  if (Number.isNaN(d.getTime())) return String(serial);

  const yyyy = String(d.getUTCFullYear()).padStart(4, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (Math.abs(fraction) < 1e-6) {
    return `${yyyy}-${mm}-${dd}`;
  }
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

function colRefToIndex(cellRef: string): number {
  let idx = 0;
  let hasLetters = false;
  for (let i = 0; i < cellRef.length; i++) {
    const code = cellRef.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      idx = idx * 26 + (code - 64);
      hasLetters = true;
    } else if (code >= 97 && code <= 122) {
      idx = idx * 26 + (code - 96);
      hasLetters = true;
    } else {
      break;
    }
  }
  return hasLetters ? idx - 1 : -1;
}

function indexToColLetters(colIdx: number): string {
  let n = colIdx + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function hydrateRowsFromMatrix(
  matrix: Array<Map<number, SpreadsheetCellValue>>,
  maxColObserved: number,
  requiredHeaders?: string[]
): { headers: string[]; rows: SpreadsheetRowObject[] } {
  // Find first non-empty row as header row
  let headerRowIdx = -1;
  for (let i = 0; i < matrix.length; i++) {
    if (matrix[i].size > 0) {
      headerRowIdx = i;
      break;
    }
  }
  if (headerRowIdx === -1) {
    return { headers: [], rows: [] };
  }

  const headerMap = matrix[headerRowIdx];
  const colToHeader = new Map<number, string>();
  const usedNames = new Map<string, number>();
  const headers: string[] = [];
  let emptyColCount = 0;

  for (let col = 0; col <= maxColObserved; col++) {
    const rawHeaderVal = headerMap.get(col);
    const trimmed = rawHeaderVal !== undefined ? String(rawHeaderVal).trim() : '';
    if (!trimmed) {
      // Check if any data row actually has a value in this column
      let hasDataInCol = false;
      for (let r = headerRowIdx + 1; r < matrix.length; r++) {
        const v = matrix[r].get(col);
        if (v !== undefined && v !== '') {
          hasDataInCol = true;
          break;
        }
      }
      if (!hasDataInCol) continue;
      const synthetic = emptyColCount === 0 ? '__EMPTY' : `__EMPTY_${emptyColCount}`;
      emptyColCount++;
      colToHeader.set(col, synthetic);
      headers.push(synthetic);
      continue;
    }

    // Prototype Pollution Defense: drop dangerous header names completely
    if (isDangerousKey(trimmed)) {
      continue;
    }

    const seenCount = usedNames.get(trimmed) ?? 0;
    const uniqueName = seenCount === 0 ? trimmed : `${trimmed}_${seenCount}`;
    usedNames.set(trimmed, seenCount + 1);
    colToHeader.set(col, uniqueName);
    headers.push(uniqueName);
  }

  if (requiredHeaders && requiredHeaders.length > 0) {
    const normalizedHeaders = new Set(headers.map((h) => h.trim().toLowerCase()));
    const missing = requiredHeaders.filter((req) => !normalizedHeaders.has(req.trim().toLowerCase()));
    if (missing.length > 0) {
      throw new SpreadsheetSecurityError(
        `Header kolom wajib tidak ditemukan: ${missing.join(', ')}.`,
        'MISSING_REQUIRED_HEADERS',
        400
      );
    }
  }

  const rows: SpreadsheetRowObject[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowCells = matrix[r];
    if (rowCells.size === 0) continue;

    let hasAnyValue = false;
    const rowObj: SpreadsheetRowObject = {};
    for (const [colIdx, headerName] of colToHeader.entries()) {
      const val = rowCells.get(colIdx);
      if (val !== undefined && val !== '') {
        hasAnyValue = true;
        setSafeProp(rowObj, headerName, val);
      } else {
        setSafeProp(rowObj, headerName, '');
      }
    }
    if (hasAnyValue) {
      rows.push(rowObj);
    }
  }

  return { headers, rows };
}

function parseWorksheetXml(
  sheetName: string,
  sheetXml: string,
  sharedStrings: string[],
  dateStyleIndices: Set<number>,
  date1904: boolean,
  limits: {
    maxRows: number;
    maxCols: number;
    maxCells: number;
    maxCellTextLength: number;
    deadline: number;
    cellCounter: { total: number };
    requiredHeaders?: string[];
  }
): ParsedWorksheet {
  const matrix: Array<Map<number, SpreadsheetCellValue>> = [];
  let currentRow: Map<number, SpreadsheetCellValue> | null = null;
  let nextColIdx = 0;
  let maxColObserved = -1;

  let inCell = false;
  let cellType = '';
  let cellStyleIdx = -1;
  let cellColIdx = -1;
  let inV = false;
  let inIs = false;
  let inIsT = false;
  let inFormula = false;
  let inPhonetic = false;
  let rawV = '';
  let rawIs = '';

  parseXmlSafely(sheetXml, limits.deadline, {
    onOpenTag(localName, attrs, selfClosing) {
      if (localName === 'row') {
        if (matrix.length >= limits.maxRows) {
          throw new SpreadsheetSecurityError(
            `Jumlah baris pada sheet "${sheetName}" melebihi batas maksimal (${limits.maxRows} baris).`,
            'MAX_ROWS_EXCEEDED',
            400
          );
        }
        currentRow = new Map<number, SpreadsheetCellValue>();
        nextColIdx = 0;
        if (selfClosing) {
          matrix.push(currentRow);
          currentRow = null;
        }
      } else if (localName === 'c' && currentRow) {
        const refCol = attrs.r ? colRefToIndex(attrs.r) : -1;
        cellColIdx = refCol >= 0 ? refCol : nextColIdx;
        nextColIdx = cellColIdx + 1;

        if (cellColIdx >= limits.maxCols) {
          throw new SpreadsheetSecurityError(
            `Jumlah kolom pada sheet "${sheetName}" melebihi batas maksimal (${limits.maxCols} kolom).`,
            'MAX_COLS_EXCEEDED',
            400
          );
        }
        if (cellColIdx > maxColObserved) {
          maxColObserved = cellColIdx;
        }

        limits.cellCounter.total++;
        if (limits.cellCounter.total > limits.maxCells) {
          throw new SpreadsheetSecurityError(
            `Jumlah total sel melebihi batas maksimal (${limits.maxCells} sel).`,
            'MAX_CELLS_EXCEEDED',
            400
          );
        }

        cellType = attrs.t || '';
        cellStyleIdx = attrs.s !== undefined ? Number(attrs.s) : -1;
        rawV = '';
        rawIs = '';
        inV = false;
        inIs = false;
        inIsT = false;
        inFormula = false;
        inPhonetic = false;
        inCell = !selfClosing;
      } else if (inCell) {
        if (localName === 'f') {
          // Deliberately ignore formula expressions (never execute formulas)
          if (!selfClosing) inFormula = true;
        } else if (localName === 'v' && !inFormula) {
          if (!selfClosing) inV = true;
        } else if (localName === 'is' && !inFormula) {
          if (!selfClosing) inIs = true;
        } else if (localName === 'rPh') {
          if (!selfClosing) inPhonetic = true;
        } else if (localName === 't' && inIs && !inPhonetic) {
          if (!selfClosing) inIsT = true;
        }
      }
    },
    onText(text) {
      if (!inCell || inFormula || inPhonetic) return;
      if (inV) {
        if (rawV.length + text.length > limits.maxCellTextLength) {
          throw new SpreadsheetSecurityError(
            `Panjang isi sel melebihi batas maksimal (${limits.maxCellTextLength} karakter).`,
            'CELL_TEXT_TOO_LONG',
            400
          );
        }
        rawV += text;
      } else if (inIs && inIsT) {
        if (rawIs.length + text.length > limits.maxCellTextLength) {
          throw new SpreadsheetSecurityError(
            `Panjang isi sel melebihi batas maksimal (${limits.maxCellTextLength} karakter).`,
            'CELL_TEXT_TOO_LONG',
            400
          );
        }
        rawIs += text;
      }
    },
    onCloseTag(localName) {
      if (localName === 'f') {
        inFormula = false;
      } else if (localName === 'v') {
        inV = false;
      } else if (localName === 't') {
        inIsT = false;
      } else if (localName === 'rPh') {
        inPhonetic = false;
      } else if (localName === 'is') {
        inIs = false;
        inIsT = false;
      } else if (localName === 'c' && inCell && currentRow) {
        let value: SpreadsheetCellValue | undefined;
        if (cellType === 's') {
          const idx = Number(rawV.trim());
          value = Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
        } else if (cellType === 'inlineStr') {
          value = rawIs;
        } else if (cellType === 'str') {
          value = rawV;
        } else if (cellType === 'b') {
          const trimmed = rawV.trim().toLowerCase();
          value = trimmed === '1' || trimmed === 'true';
        } else if (cellType === 'e') {
          value = '';
        } else if (rawV.trim() !== '') {
          const num = Number(rawV.trim());
          if (Number.isFinite(num)) {
            if (cellStyleIdx >= 0 && dateStyleIndices.has(cellStyleIdx)) {
              value = excelSerialToIsoDate(num, date1904);
            } else {
              value = num;
            }
          } else {
            value = rawV;
          }
        }

        if (value !== undefined && value !== '') {
          currentRow.set(cellColIdx, value);
        }
        inCell = false;
      } else if (localName === 'row' && currentRow) {
        matrix.push(currentRow);
        currentRow = null;
      }
    }
  });

  const { headers, rows } = hydrateRowsFromMatrix(matrix, maxColObserved, limits.requiredHeaders);
  return {
    name: sheetName,
    headers,
    rows,
    rowCount: rows.length,
    colCount: headers.length
  };
}

function detectCsvDelimiter(text: string): ',' | ';' {
  let commaCount = 0;
  let semicolonCount = 0;
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === '\n' || ch === '\r') break;
      if (ch === ',') commaCount++;
      else if (ch === ';') semicolonCount++;
    }
  }
  return semicolonCount > commaCount ? ';' : ',';
}

function parseCsvBuffer(
  buffer: Buffer,
  limits: {
    maxRows: number;
    maxCols: number;
    maxCells: number;
    maxCellTextLength: number;
    deadline: number;
    requiredHeaders?: string[];
  }
): ParsedWorkbook {
  let text = buffer.toString('utf8');
  if (text.startsWith('\uFEFF')) {
    text = text.slice(1);
  }
  const delimiter = detectCsvDelimiter(text);

  const matrix: Array<Map<number, SpreadsheetCellValue>> = [];
  let currentRow = new Map<number, SpreadsheetCellValue>();
  let colIdx = 0;
  let maxColObserved = -1;
  let cellCount = 0;
  let field = '';
  let inQuotes = false;

  const pushField = () => {
    if (colIdx >= limits.maxCols) {
      throw new SpreadsheetSecurityError(
        `Jumlah kolom CSV melebihi batas maksimal (${limits.maxCols} kolom).`,
        'MAX_COLS_EXCEEDED',
        400
      );
    }
    cellCount++;
    if (cellCount > limits.maxCells) {
      throw new SpreadsheetSecurityError(
        `Jumlah total sel CSV melebihi batas maksimal (${limits.maxCells} sel).`,
        'MAX_CELLS_EXCEEDED',
        400
      );
    }
    if (field !== '') {
      currentRow.set(colIdx, field);
    }
    if (colIdx > maxColObserved) maxColObserved = colIdx;
    colIdx++;
    field = '';
  };

  const pushRow = () => {
    if (matrix.length >= limits.maxRows) {
      throw new SpreadsheetSecurityError(
        `Jumlah baris CSV melebihi batas maksimal (${limits.maxRows} baris).`,
        'MAX_ROWS_EXCEEDED',
        400
      );
    }
    matrix.push(currentRow);
    currentRow = new Map<number, SpreadsheetCellValue>();
    colIdx = 0;
  };

  for (let i = 0; i < text.length; i++) {
    if (i % 8192 === 0) checkDeadline(limits.deadline);
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (field.length >= limits.maxCellTextLength) {
          throw new SpreadsheetSecurityError(
            `Panjang teks pada salah satu sel CSV melebihi batas maksimal (${limits.maxCellTextLength} karakter).`,
            'CELL_TEXT_TOO_LONG',
            400
          );
        }
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      pushField();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < text.length && text[i + 1] === '\n') {
        i++;
      }
      if (field.length > 0 || currentRow.size > 0 || colIdx > 0) {
        pushField();
        pushRow();
      }
    } else {
      if (field.length >= limits.maxCellTextLength) {
        throw new SpreadsheetSecurityError(
          `Panjang teks pada salah satu sel CSV melebihi batas maksimal (${limits.maxCellTextLength} karakter).`,
          'CELL_TEXT_TOO_LONG',
          400
        );
      }
      field += ch;
    }
  }

  if (field.length > 0 || currentRow.size > 0 || colIdx > 0) {
    pushField();
    pushRow();
  }

  const { headers, rows } = hydrateRowsFromMatrix(matrix, maxColObserved, limits.requiredHeaders);
  const sheet: ParsedWorksheet = {
    name: 'Sheet1',
    headers,
    rows,
    rowCount: rows.length,
    colCount: headers.length
  };
  const sheets: Record<string, ParsedWorksheet> = {};
  setSafeProp(sheets, 'Sheet1', sheet);

  return {
    format: 'csv',
    sheetNames: ['Sheet1'],
    sheets
  };
}

/**
 * Reads and validates an `.xlsx` (or optionally `.csv`) workbook from an in-memory Buffer.
 */
export function readSpreadsheetWorkbook(buffer: Buffer, options: ReadSpreadsheetOptions = {}): ParsedWorkbook {
  const { format } = validateSpreadsheetUpload(buffer, options);

  const maxWorksheets = options.maxWorksheets ?? SPREADSHEET_LIMITS.MAX_WORKSHEETS;
  const maxRows = options.maxRows ?? SPREADSHEET_LIMITS.MAX_ROWS;
  const maxCols = options.maxCols ?? SPREADSHEET_LIMITS.MAX_COLS;
  const maxCells = options.maxCells ?? SPREADSHEET_LIMITS.MAX_CELLS;
  const maxCellTextLength = options.maxCellTextLength ?? SPREADSHEET_LIMITS.MAX_CELL_TEXT_LENGTH;
  const deadline = Date.now() + (options.timeoutMs ?? SPREADSHEET_LIMITS.PARSE_TIMEOUT_MS);

  if (format === 'csv') {
    return parseCsvBuffer(buffer, {
      maxRows,
      maxCols,
      maxCells,
      maxCellTextLength,
      deadline,
      requiredHeaders: options.requiredHeaders
    });
  }

  const entries = extractSafeXlsxEntries(buffer);
  const workbookXml = entries.get('xl/workbook.xml')!;
  const relsXml = entries.get('xl/_rels/workbook.xml.rels');
  const meta = parseWorkbookMeta(workbookXml, relsXml, maxWorksheets, deadline);
  const sharedStrings = parseSharedStrings(entries.get('xl/sharedstrings.xml'), maxCellTextLength, deadline);
  const dateStyleIndices = parseDateStyleIndices(entries.get('xl/styles.xml'), deadline);

  const cellCounter = { total: 0 };
  const sheetNames: string[] = [];
  const sheets: Record<string, ParsedWorksheet> = {};

  for (const sheetMeta of meta.sheets) {
    const safeName = isDangerousKey(sheetMeta.name) ? `Sheet_${sheetNames.length + 1}` : sheetMeta.name;
    const sheetXml = entries.get(sheetMeta.target);
    if (!sheetXml) {
      throw new SpreadsheetSecurityError(
        `Lembar kerja "${safeName}" tidak ditemukan di dalam arsip .xlsx.`,
        'MISSING_WORKSHEET_XML',
        400
      );
    }

    const parsed = parseWorksheetXml(safeName, sheetXml, sharedStrings, dateStyleIndices, meta.date1904, {
      maxRows,
      maxCols,
      maxCells,
      maxCellTextLength,
      deadline,
      cellCounter,
      requiredHeaders: sheetNames.length === 0 ? options.requiredHeaders : undefined
    });

    sheetNames.push(safeName);
    setSafeProp(sheets, safeName, parsed);
  }

  return {
    format: 'xlsx',
    sheetNames,
    sheets
  };
}

/**
 * Helper to select a preferred sheet (by name) or fall back to sheet 0.
 */
export function getPreferredWorksheet(workbook: ParsedWorkbook, preferredSheetName?: string): ParsedWorksheet {
  if (preferredSheetName && Object.prototype.hasOwnProperty.call(workbook.sheets, preferredSheetName)) {
    return workbook.sheets[preferredSheetName];
  }
  const firstName = workbook.sheetNames[0];
  if (!firstName || !Object.prototype.hasOwnProperty.call(workbook.sheets, firstName)) {
    throw new SpreadsheetSecurityError('Berkas spreadsheet tidak memiliki lembar kerja (sheet).', 'NO_WORKSHEETS', 400);
  }
  return workbook.sheets[firstName];
}

// ============================================================================
// HARDENED OOXML (.xlsx) & RFC 4180 (.csv) WRITER
// ============================================================================

function escapeXmlText(input: string): string {
  // Strip illegal XML 1.0 control chars (keeping \t, \n, \r)
  const clean = input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(raw: string, usedNames: Set<string>, fallbackIndex: number): string {
  let cleaned = String(raw || `Sheet${fallbackIndex}`)
    .replace(/[:\\/?*[\]]/g, '_')
    .replace(/^'+|'+$/g, '')
    .trim();
  if (!cleaned || isDangerousKey(cleaned)) {
    cleaned = `Sheet${fallbackIndex}`;
  }
  cleaned = cleaned.slice(0, 31);
  let candidate = cleaned;
  let suffix = 1;
  while (usedNames.has(candidate.toLowerCase())) {
    const tag = `_${suffix++}`;
    candidate = `${cleaned.slice(0, 31 - tag.length)}${tag}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function collectSafeHeaders(rows: Array<Record<string, unknown>>, explicitHeaders?: string[]): string[] {
  const headers: string[] = [];
  const seen = new Set<string>();
  const add = (key: string) => {
    if (!key || isDangerousKey(key) || seen.has(key)) return;
    seen.add(key);
    headers.push(key);
  };
  if (explicitHeaders) {
    for (const h of explicitHeaders) add(String(h));
  }
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const k of Object.keys(row)) add(k);
  }
  return headers;
}

function buildWorksheetXml(rows: Array<Record<string, unknown>>, explicitHeaders?: string[]): string {
  const headers = collectSafeHeaders(rows, explicitHeaders);
  if (headers.length === 0) {
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetData/>' +
      '</worksheet>'
    );
  }

  // Track column widths for clean readability in Excel & LibreOffice
  const colWidths = headers.map((h) => Math.min(50, Math.max(12, h.length + 4)));
  const rowXmlParts: string[] = [];

  // Header row (Row 1, style s="1")
  const headerCells = headers.map((header, colIdx) => {
    const colRef = `${indexToColLetters(colIdx)}1`;
    const safeHeader = String(neutralizeSpreadsheetValue(header));
    return `<c r="${colRef}" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXmlText(safeHeader)}</t></is></c>`;
  });
  rowXmlParts.push(`<row r="1">${headerCells.join('')}</row>`);

  // Data rows (Row 2+)
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || {};
    const excelRowNum = r + 2;
    const cellParts: string[] = [];

    for (let c = 0; c < headers.length; c++) {
      const header = headers[c];
      const rawVal = Object.prototype.hasOwnProperty.call(row, header) ? row[header] : '';
      const safeVal = neutralizeSpreadsheetValue(rawVal);
      const colRef = `${indexToColLetters(c)}${excelRowNum}`;

      if (typeof safeVal === 'number') {
        const len = String(safeVal).length + 2;
        if (len > colWidths[c]) colWidths[c] = Math.min(50, len);
        cellParts.push(`<c r="${colRef}" t="n"><v>${safeVal}</v></c>`);
      } else if (typeof safeVal === 'boolean') {
        cellParts.push(`<c r="${colRef}" t="b"><v>${safeVal ? 1 : 0}</v></c>`);
      } else {
        const str = String(safeVal);
        if (str.length > 0) {
          const firstLineLen = str.split('\n')[0].length + 2;
          if (firstLineLen > colWidths[c]) colWidths[c] = Math.min(50, firstLineLen);
        }
        cellParts.push(
          `<c r="${colRef}" t="inlineStr"><is><t xml:space="preserve">${escapeXmlText(str)}</t></is></c>`
        );
      }
    }

    rowXmlParts.push(`<row r="${excelRowNum}">${cellParts.join('')}</row>`);
  }

  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowXmlParts.join('')}</sheetData>` +
    '</worksheet>'
  );
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2">' +
  '<font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font>' +
  '</fonts>' +
  '<fills count="3">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="2">' +
  '<border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>' +
  '</borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '</cellXfs>' +
  '</styleSheet>';

const ROOT_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>';

/**
 * Generates a standards-compliant ECMA-376 `.xlsx` Buffer with automatic
 * formula-injection neutralization and zero third-party spreadsheet advisories.
 */
export function writeWorkbookToXlsxBuffer(sheets: WorksheetWriteSpec[]): Buffer {
  if (!Array.isArray(sheets) || sheets.length === 0) {
    throw new SpreadsheetSecurityError('Minimal satu lembar kerja diperlukan untuk membuat file .xlsx.', 'EMPTY_WORKBOOK', 400);
  }

  const encoder = new TextEncoder();
  const usedNames = new Set<string>();
  const zipFiles: Record<string, Uint8Array> = {};

  const contentTypeOverrides: string[] = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
  ];
  const workbookSheetsXml: string[] = [];
  const workbookRelsXml: string[] = [];

  sheets.forEach((spec, idx) => {
    const sheetNum = idx + 1;
    const relId = `rId${sheetNum}`;
    const safeName = sanitizeSheetName(spec.name, usedNames, sheetNum);
    const sheetPath = `xl/worksheets/sheet${sheetNum}.xml`;

    contentTypeOverrides.push(
      `<Override PartName="/${sheetPath}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
    workbookSheetsXml.push(
      `<sheet name="${escapeXmlText(safeName)}" sheetId="${sheetNum}" r:id="${relId}"/>`
    );
    workbookRelsXml.push(
      `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNum}.xml"/>`
    );

    const sheetXml = buildWorksheetXml(spec.rows || [], spec.headers);
    zipFiles[sheetPath] = encoder.encode(sheetXml);
  });

  const stylesRelId = `rId${sheets.length + 1}`;
  workbookRelsXml.push(
    `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
  );

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    contentTypeOverrides.join('') +
    '</Types>';

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${workbookSheetsXml.join('')}</sheets>` +
    '</workbook>';

  const wbRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    workbookRelsXml.join('') +
    '</Relationships>';

  zipFiles['[Content_Types].xml'] = encoder.encode(contentTypesXml);
  zipFiles['_rels/.rels'] = encoder.encode(ROOT_RELS_XML);
  zipFiles['xl/workbook.xml'] = encoder.encode(workbookXml);
  zipFiles['xl/_rels/workbook.xml.rels'] = encoder.encode(wbRelsXml);
  zipFiles['xl/styles.xml'] = encoder.encode(STYLES_XML);

  const zipped = zipSync(zipFiles, { level: 6 });
  return Buffer.from(zipped.buffer, zipped.byteOffset, zipped.byteLength);
}

function escapeCsvCell(value: unknown): string {
  const safe = neutralizeSpreadsheetValue(value);
  const str = String(safe);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an RFC 4180 UTF-8 CSV Buffer with formula-injection neutralization.
 */
export function writeRowsToCsvBuffer(rows: Array<Record<string, unknown>>, explicitHeaders?: string[]): Buffer {
  const headers = collectSafeHeaders(rows, explicitHeaders);
  if (headers.length === 0) {
    return Buffer.from('', 'utf8');
  }
  const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    const line = headers.map((h) => {
      const val = row && Object.prototype.hasOwnProperty.call(row, h) ? row[h] : '';
      return escapeCsvCell(val);
    });
    lines.push(line.join(','));
  }
  return Buffer.from(lines.join('\n'), 'utf8');
}

/**
 * Confined temporary file helper with randomized filename and guaranteed cleanup
 * (even when processing throws). Note: standard spreadsheet parsing runs strictly
 * in-memory with zero disk writes; this helper exists for any workflow that needs
 * safe ephemeral file handling.
 */
export async function withSafeTempFile<T>(
  buffer: Buffer,
  extension: 'xlsx' | 'csv',
  fn: (tempFilePath: string) => Promise<T> | T
): Promise<T> {
  const tempRoot = path.join(os.tmpdir(), 'cbt-rayzen-spreadsheet-tmp');
  fs.mkdirSync(tempRoot, { recursive: true, mode: 0o700 });
  const randomName = `sheet_${Date.now()}_${crypto.randomBytes(12).toString('hex')}.${extension}`;
  const fullPath = path.resolve(tempRoot, randomName);
  if (!fullPath.startsWith(path.resolve(tempRoot) + path.sep)) {
    throw new SpreadsheetSecurityError('Path file temporer di luar direktori yang diizinkan.', 'TEMP_PATH_VIOLATION', 500);
  }
  fs.writeFileSync(fullPath, buffer, { mode: 0o600 });
  try {
    return await fn(fullPath);
  } finally {
    try {
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Best-effort cleanup
    }
  }
}

export { decodeXmlEntities };
