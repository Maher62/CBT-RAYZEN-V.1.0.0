import crypto from 'node:crypto';
import { normalizeDigitsOnly, normalizeExternalId } from './dapodikIdentityService.js';
import { sanitizeSpreadsheetCell } from './securityUtils.js';

export interface ProvisionedCredentialRecord {
  userId: number;
  role: 'peserta' | 'guru';
  username: string;
  fullName: string;
  secondaryIdentifier: string | null;
  className?: string | null;
  initialPassword: string;
}

export interface OneTimeCredentialBatchMeta {
  batchToken: string;
  createdAt: string;
  expiresAt: string;
  count: number;
  studentCount: number;
  teacherCount: number;
}

interface StoredCredentialBatch {
  meta: OneTimeCredentialBatchMeta;
  createdByUserId: number | null;
  expiresAtMs: number;
  records: ProvisionedCredentialRecord[];
}

// Ephemeral RAM-only store: NEVER persisted to SQLite, logs, audit_logs, or JSON backups.
const ONE_TIME_CREDENTIAL_TTL_MS = 15 * 60 * 1000; // 15 minutes
const ephemeralCredentialBatches = new Map<string, StoredCredentialBatch>();

const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER_CHARS = 'abcdefghijkmnopqrstuvwxyz';
const DIGIT_CHARS = '23456789';
const SYMBOL_CHARS = '@#%+=!?*';
const ALL_CHARS = UPPER_CHARS + LOWER_CHARS + DIGIT_CHARS + SYMBOL_CHARS;

/**
 * Cryptographically strong, unique initial password generator (min 12 chars).
 * Guaranteed to include uppercase, lowercase, digits, and symbols.
 * Never derives from NISN, NIP, NUPTK, date of birth, or any uniform/static default.
 */
export function generateStrongInitialPassword(length: number = 12): string {
  const safeLen = Math.max(12, Math.min(32, Math.floor(length)));
  const chars: string[] = [
    UPPER_CHARS[crypto.randomInt(0, UPPER_CHARS.length)],
    UPPER_CHARS[crypto.randomInt(0, UPPER_CHARS.length)],
    LOWER_CHARS[crypto.randomInt(0, LOWER_CHARS.length)],
    LOWER_CHARS[crypto.randomInt(0, LOWER_CHARS.length)],
    DIGIT_CHARS[crypto.randomInt(0, DIGIT_CHARS.length)],
    DIGIT_CHARS[crypto.randomInt(0, DIGIT_CHARS.length)],
    SYMBOL_CHARS[crypto.randomInt(0, SYMBOL_CHARS.length)],
    SYMBOL_CHARS[crypto.randomInt(0, SYMBOL_CHARS.length)]
  ];

  while (chars.length < safeLen) {
    chars.push(ALL_CHARS[crypto.randomInt(0, ALL_CHARS.length)]);
  }

  // Fisher-Yates unbiased shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export function deriveShortExternalTag(dapodikId: string): string {
  return crypto.createHash('sha256').update(String(dapodikId || '').trim().toLowerCase()).digest('hex').slice(0, 8);
}

export function sanitizeUsernameBase(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = String(raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 32);
  return cleaned.length >= 3 ? cleaned : null;
}

function allocateUniqueUsername(candidates: string[], fallbackPrefix: string, isTaken: (u: string) => boolean): string {
  for (const candidate of candidates) {
    const clean = sanitizeUsernameBase(candidate);
    if (clean && !isTaken(clean)) {
      return clean;
    }
  }

  const base = sanitizeUsernameBase(fallbackPrefix) || 'akun_dapodik';
  if (!isTaken(base)) return base;

  for (let suffix = 2; suffix <= 9999; suffix++) {
    const next = `${base.slice(0, 26)}_${suffix}`;
    if (!isTaken(next)) return next;
  }

  return `${base.slice(0, 20)}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Student username policy (Phase 7.8):
 * 1. Unique NIPD (cleaned)
 * 2. Collision-safe NIPD + short external tag
 * 3. Deterministic fallback `siswa_<8-char hash of peserta_didik_id>`
 */
export function deriveStudentUsername(
  nipd: string | null | undefined,
  pesertaDidikId: string,
  isTaken: (u: string) => boolean
): { username: string; basis: 'NIPD' | 'NIPD_DISAMBIGUATED' | 'DAPODIK_FALLBACK' } {
  const shortTag = deriveShortExternalTag(pesertaDidikId);
  const cleanNipd = sanitizeUsernameBase(normalizeExternalId(nipd));

  if (cleanNipd && !isTaken(cleanNipd)) {
    return { username: cleanNipd, basis: 'NIPD' };
  }

  if (cleanNipd) {
    const disambiguated = `${cleanNipd.slice(0, 24)}_${shortTag.slice(0, 4)}`;
    if (!isTaken(disambiguated)) {
      return { username: disambiguated, basis: 'NIPD_DISAMBIGUATED' };
    }
  }

  const fallback = allocateUniqueUsername(
    [`siswa_${shortTag}`],
    `siswa_${shortTag}`,
    isTaken
  );
  return { username: fallback, basis: 'DAPODIK_FALLBACK' };
}

/**
 * Teacher/GTK username policy (Phase 7.8):
 * 1. Unique NIP (18 digits)
 * 2. Unique NUPTK (16 digits)
 * 3. Deterministic fallback `guru_<8-char hash of ptk_id>`
 */
export function deriveTeacherUsername(
  nip: string | null | undefined,
  nuptk: string | null | undefined,
  ptkId: string,
  isTaken: (u: string) => boolean
): { username: string; basis: 'NIP' | 'NUPTK' | 'DISAMBIGUATED' | 'DAPODIK_FALLBACK' } {
  const shortTag = deriveShortExternalTag(ptkId);
  const cleanNip = normalizeDigitsOnly(nip);
  const cleanNuptk = normalizeDigitsOnly(nuptk);

  if (cleanNip && cleanNip.length === 18 && !isTaken(cleanNip)) {
    return { username: cleanNip, basis: 'NIP' };
  }
  if (cleanNuptk && cleanNuptk.length === 16 && !isTaken(cleanNuptk)) {
    return { username: cleanNuptk, basis: 'NUPTK' };
  }

  if (cleanNip && cleanNip.length === 18) {
    const disambiguated = `${cleanNip}_${shortTag.slice(0, 4)}`;
    if (!isTaken(disambiguated)) {
      return { username: disambiguated, basis: 'DISAMBIGUATED' };
    }
  }
  if (cleanNuptk && cleanNuptk.length === 16) {
    const disambiguated = `${cleanNuptk}_${shortTag.slice(0, 4)}`;
    if (!isTaken(disambiguated)) {
      return { username: disambiguated, basis: 'DISAMBIGUATED' };
    }
  }

  const fallback = allocateUniqueUsername(
    [`guru_${shortTag}`],
    `guru_${shortTag}`,
    isTaken
  );
  return { username: fallback, basis: 'DAPODIK_FALLBACK' };
}

/**
 * Generate a unique student `nis` value (students.nis is NOT NULL UNIQUE).
 * Prefers NIPD; falls back deterministically to `DPD-<shortTag>` when NIPD is absent or collides.
 */
export function deriveStudentNis(
  nipd: string | null | undefined,
  pesertaDidikId: string,
  isNisTaken: (nis: string) => boolean
): string {
  const cleanNipd = normalizeExternalId(nipd);
  if (cleanNipd && !isNisTaken(cleanNipd)) {
    return cleanNipd;
  }

  const shortTag = deriveShortExternalTag(pesertaDidikId).toUpperCase();
  if (cleanNipd) {
    const disambig = `${cleanNipd}-${shortTag.slice(0, 4)}`;
    if (!isNisTaken(disambig)) return disambig;
  }

  let candidate = `DPD-${shortTag}`;
  let suffix = 2;
  while (isNisTaken(candidate)) {
    candidate = `DPD-${shortTag}-${suffix}`;
    suffix++;
  }
  return candidate;
}

const TEACHING_PTK_IDS = new Set(['3', '4', '5', '6', '12', '13', '14', '15', '20', '91', '92', '93']);
const NON_TEACHING_PTK_IDS = new Set(['11', '40', '42', '43', '44', '45', '51', '52', '53', '54', '55', '56', '57', '58', '59']);

const NON_TEACHING_KEYWORDS = [
  'tenaga administrasi',
  'tata usaha',
  'penjaga',
  'pustakawan',
  'laboran',
  'teknisi',
  'pesuruh',
  'petugas keamanan',
  'satpam',
  'kebersihan',
  'tendik',
  'tenaga kependidikan',
  'operator sekolah',
  'bendahara',
  'pelaksana urusan'
];

const TEACHING_KEYWORDS = [
  'guru',
  'kepala sekolah',
  'pendidik',
  'instruktur',
  'wakil kepala',
  'pembimbing',
  'tutor',
  'pamong belajar'
];

/**
 * Determines whether a Dapodik GTK record qualifies for an automatic TKA `guru` login account.
 * Non-teaching Tenaga Kependidikan (TU, Penjaga, Pustakawan, etc.) without active pembelajaran
 * MUST NOT automatically receive a `guru` login account.
 */
export function isQualifyingTeacherGtk(
  row: Record<string, any>,
  hasActivePembelajaran: boolean
): { qualifies: boolean; reason: string; jenisPtkLabel: string | null } {
  const jenisPtkLabel = normalizeExternalId(
    row.jenis_ptk_id_str || row.jenis_ptk || row.jabatan_ptk || row.tugas_tambahan
  );
  const jenisPtkId = normalizeExternalId(row.jenis_ptk_id);

  if (hasActivePembelajaran) {
    return {
      qualifies: true,
      reason: 'MEMILIKI_PEMBELAJARAN_AKTIF',
      jenisPtkLabel: jenisPtkLabel || 'Guru Pengampu'
    };
  }

  const lowerLabel = (jenisPtkLabel || '').toLowerCase();

  if (lowerLabel) {
    for (const kw of NON_TEACHING_KEYWORDS) {
      if (lowerLabel.includes(kw)) {
        return {
          qualifies: false,
          reason: 'TENAGA_KEPENDIDIKAN_NON_PENGAJAR',
          jenisPtkLabel
        };
      }
    }
    for (const kw of TEACHING_KEYWORDS) {
      if (lowerLabel.includes(kw)) {
        return {
          qualifies: true,
          reason: 'JENIS_PTK_GURU',
          jenisPtkLabel
        };
      }
    }
  }

  if (jenisPtkId) {
    if (NON_TEACHING_PTK_IDS.has(jenisPtkId)) {
      return {
        qualifies: false,
        reason: 'TENAGA_KEPENDIDIKAN_NON_PENGAJAR',
        jenisPtkLabel: jenisPtkLabel || `PTK ID ${jenisPtkId}`
      };
    }
    if (TEACHING_PTK_IDS.has(jenisPtkId)) {
      return {
        qualifies: true,
        reason: 'JENIS_PTK_GURU',
        jenisPtkLabel: jenisPtkLabel || `Guru (PTK ID ${jenisPtkId})`
      };
    }
  }

  return {
    qualifies: false,
    reason: 'TIDAK_MEMENUHI_KRITERIA_GURU',
    jenisPtkLabel
  };
}

// ============================================================
// Ephemeral One-Time Initial Credential Export Store (RAM ONLY)
// ============================================================

function purgeExpiredBatches(): void {
  const now = Date.now();
  for (const [token, batch] of ephemeralCredentialBatches.entries()) {
    if (now > batch.expiresAtMs) {
      ephemeralCredentialBatches.delete(token);
    }
  }
}

export function storeOneTimeCredentialBatch(
  records: ProvisionedCredentialRecord[],
  createdByUserId: number | null
): OneTimeCredentialBatchMeta | null {
  purgeExpiredBatches();
  if (!records.length) return null;

  const batchToken = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const expiresAtMs = now + ONE_TIME_CREDENTIAL_TTL_MS;

  const meta: OneTimeCredentialBatchMeta = {
    batchToken,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    count: records.length,
    studentCount: records.filter((r) => r.role === 'peserta').length,
    teacherCount: records.filter((r) => r.role === 'guru').length
  };

  ephemeralCredentialBatches.set(batchToken, {
    meta,
    createdByUserId,
    expiresAtMs,
    records: records.map((r) => ({ ...r }))
  });

  return meta;
}

/**
 * Retrieves and IMMEDIATELY BURNS a one-time initial credential batch.
 * Any second attempt returns null so initial passwords can never be re-downloaded.
 */
export function consumeOneTimeCredentialBatch(
  batchToken: string
): { meta: OneTimeCredentialBatchMeta; records: ProvisionedCredentialRecord[] } | null {
  purgeExpiredBatches();
  const cleanToken = String(batchToken || '').trim();
  if (!cleanToken) return null;

  const stored = ephemeralCredentialBatches.get(cleanToken);
  if (!stored) return null;

  // Burn immediately (strict one-time access)
  ephemeralCredentialBatches.delete(cleanToken);

  if (Date.now() > stored.expiresAtMs) {
    return null;
  }

  return {
    meta: stored.meta,
    records: stored.records
  };
}

export function formatCredentialsAsCsv(records: ProvisionedCredentialRecord[]): string {
  const escapeCsv = (val: string | null | undefined) => {
    const s = String(sanitizeSpreadsheetCell(val ?? ''));
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const header = ['Peran', 'Nama Lengkap', 'Username', 'Password Awal (Wajib Ganti)', 'NISN/NIP/NUPTK', 'Kelas'];
  const lines = [header.join(',')];
  for (const r of records) {
    lines.push(
      [
        escapeCsv(r.role === 'guru' ? 'Guru' : 'Peserta Didik'),
        escapeCsv(r.fullName),
        escapeCsv(r.username),
        escapeCsv(r.initialPassword),
        escapeCsv(r.secondaryIdentifier || ''),
        escapeCsv(r.className || '')
      ].join(',')
    );
  }
  return lines.join('\n');
}

export function clearAllEphemeralCredentialBatchesForTest(): void {
  ephemeralCredentialBatches.clear();
}
