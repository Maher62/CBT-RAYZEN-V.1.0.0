import { getDatabase } from '../db/connection.js';
import { logAuditEvent } from './auditService.js';
import {
  decryptDapodikToken,
  encryptDapodikToken,
  sanitizeSecretFromText
} from './dapodikCrypto.js';
import {
  AllowedDapodikEndpoint,
  DapodikClientError,
  DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS,
  DEFAULT_DAPODIK_RESPONSE_TIMEOUT_MS,
  ENDPOINT_TIMEOUT_CONFIG,
  EndpointTimeoutSettings,
  fetchDapodikEndpoint,
  getEndpointTimeoutSettings,
  MAX_DAPODIK_RETRIES,
  validateDapodikHost,
  validateDapodikPort,
  validateNpsn
} from './dapodikClient.js';

export interface MaskedDapodikConfig {
  isConfigured: boolean;
  host: string;
  port: number;
  npsn: string;
  semesterCode: string;
  dapodikVersion: string;
  appName: string;
  hasToken: boolean;
  tokenMasked: string | null;
  lastTestStatus: 'UNCONFIGURED' | 'CONFIGURED' | 'CONNECTED' | 'FAILED';
  lastTestMessage: string | null;
  lastTestedAt: string | null;
  lastProbeSummary: DapodikContractProbeReport | null;
  updatedAt: string | null;
}

export interface EndpointFieldSchema {
  field: string;
  types: string[];
  nonNullCount: number;
  redactedSample: unknown;
}

export interface EndpointProbeResult {
  endpoint: AllowedDapodikEndpoint;
  optional: boolean;
  available: boolean;
  httpStatus: number | null;
  connectLatencyMs: number | null;
  latencyMs: number | null;
  timeoutApplied: EndpointTimeoutSettings;
  sampleCount: number;
  rawRowCount: number;
  totalReported: number | null;
  limitHonored: boolean | null;
  responseShape?: string;
  envelopeFieldTypes?: Record<string, string>;
  topLevelKeys: string[];
  fields: EndpointFieldSchema[];
  nestedStructures: Record<string, { present: boolean; sampleCount: number; fields: EndpointFieldSchema[] }>;
  errorCategory: string | null;
  errorMessage: string | null;
}

export interface FailedEndpointEntry {
  endpoint: AllowedDapodikEndpoint;
  optional: boolean;
  errorCategory: string;
  httpStatus: number | null;
  latencyMs: number | null;
  errorMessage: string;
}

export interface DapodikContractProbeReport {
  probedAt: string;
  host: string;
  port: number;
  npsn: string;
  semesterCode: string | null;
  dapodikVersion: string | null;
  timeoutPolicy: {
    defaultConnectTimeoutMs: number;
    defaultResponseTimeoutMs: number;
    maxRetries: number;
    perEndpoint: Record<AllowedDapodikEndpoint, EndpointTimeoutSettings>;
  };
  schoolMatch: {
    localNpsn: string | null;
    dapodikNpsn: string | null;
    dapodikSchoolName: string | null;
    matched: boolean;
  };
  compatibilitySummary: {
    gtkEndpointUsed: 'getGtk' | 'getPTK' | 'NONE';
    getPtkOptionalStatus: 'NOT_NEEDED_OR_INACTIVE' | 'ACTIVE' | 'BOTH_UNAVAILABLE';
    hasAnggotaRombelNested: boolean;
    hasPembelajaranNested: boolean;
    hasJurusanIdInRombel: boolean;
    hasGetMataPelajaran: boolean;
    mataPelajaranLooksLikeReferenceCatalog: boolean;
    paginationDetected: boolean;
  };
  endpoints: EndpointProbeResult[];
  failedEndpoints: FailedEndpointEntry[];
  recommendations: string[];
}

interface RawConfigRow {
  id: number;
  host: string;
  port: number;
  npsn: string | null;
  semester_code: string | null;
  dapodik_version: string | null;
  app_name: string;
  token_encrypted: string | null;
  token_iv: string | null;
  token_auth_tag: string | null;
  token_last4: string | null;
  last_test_status: string;
  last_test_message: string | null;
  last_tested_at: string | null;
  last_probe_summary_json: string | null;
  updated_at: string | null;
}

let activeProbeLock = false;

const SENSITIVE_PII_FIELDS = new Set([
  'nik',
  'nik_ayah',
  'nik_ibu',
  'nik_wali',
  'no_kk',
  'nama',
  'nama_peserta_didik',
  'nama_ptk',
  'nama_ayah',
  'nama_ibu',
  'nama_ibu_kandung',
  'nama_wali',
  'tempat_lahir',
  'tanggal_lahir',
  'alamat_jalan',
  'alamat',
  'rt',
  'rw',
  'nama_dusun',
  'desa_kelurahan',
  'kode_pos',
  'lintang',
  'bujur',
  'email',
  'no_hp',
  'nomor_telepon',
  'nomor_telepon_rumah',
  'nomor_telepon_seluler',
  'nip',
  'nuptk',
  'niy_nigk',
  'nuks',
  'nrk',
  'karpeg',
  'karsu',
  'nisn',
  'nipd',
  'npwp',
  'sk_cpns',
  'sk_pengangkatan',
  'no_kps',
  'no_kks',
  'no_kip',
  'rekening_bank',
  'atas_nama_rekening',
  'reg_akta_lahir',
  'password',
  'token'
]);

function isSensitiveFieldName(fieldName: string): boolean {
  const lower = fieldName.toLowerCase();
  if (SENSITIVE_PII_FIELDS.has(lower)) return true;
  if (
    lower.includes('nama_') ||
    lower.includes('telepon') ||
    lower.includes('no_hp') ||
    lower.includes('email') ||
    lower.includes('alamat') ||
    lower.includes('rekening') ||
    lower.includes('ibu_kandung') ||
    lower.endsWith('_nik') ||
    lower.startsWith('nik_') ||
    lower.endsWith('_nip') ||
    lower.startsWith('nip_')
  ) {
    return true;
  }
  return false;
}

function redactFieldValue(fieldName: string, value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return `[ARRAY(len=${value.length})]`;
  }
  if (typeof value === 'object') {
    return `[OBJECT]`;
  }
  if (isSensitiveFieldName(fieldName)) {
    const str = String(value);
    return `[REDACTED_${typeof value}(len=${str.length})]`;
  }
  // Partially mask UUID values to preserve structural visibility without exposing full record IDs
  if (typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    return `${value.slice(0, 8)}-****-****-****-${value.slice(-4)}`;
  }
  return value;
}

function analyzeRowArraySchema(rows: any[]): EndpointFieldSchema[] {
  const fieldMap = new Map<string, { types: Set<string>; nonNullCount: number; sample: unknown }>();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    for (const [key, val] of Object.entries(row)) {
      if (!fieldMap.has(key)) {
        fieldMap.set(key, { types: new Set(), nonNullCount: 0, sample: undefined });
      }
      const entry = fieldMap.get(key)!;
      const valType = val === null ? 'null' : Array.isArray(val) ? 'array' : typeof val;
      entry.types.add(valType);
      if (val !== null && val !== undefined) {
        entry.nonNullCount++;
        if (entry.sample === undefined) {
          entry.sample = redactFieldValue(key, val);
        }
      }
    }
  }

  return Array.from(fieldMap.entries()).map(([field, info]) => ({
    field,
    types: Array.from(info.types),
    nonNullCount: info.nonNullCount,
    redactedSample: info.sample ?? null
  }));
}

function getRawConfigRow(): RawConfigRow | undefined {
  const db = getDatabase();
  return db.prepare('SELECT * FROM dapodik_configs WHERE id = 1').get() as RawConfigRow | undefined;
}

function getLocalSchoolSettings(): { school_name?: string; npsn?: string } | undefined {
  const db = getDatabase();
  return db.prepare('SELECT school_name, npsn FROM school_settings WHERE id = 1').get() as
    | { school_name?: string; npsn?: string }
    | undefined;
}

export function getDapodikConfig(): MaskedDapodikConfig {
  const row = getRawConfigRow();
  const school = getLocalSchoolSettings();

  if (!row) {
    return {
      isConfigured: false,
      host: '127.0.0.1',
      port: 5774,
      npsn: school?.npsn || '',
      semesterCode: '',
      dapodikVersion: '',
      appName: 'TKA_SMK_PRO',
      hasToken: false,
      tokenMasked: null,
      lastTestStatus: 'UNCONFIGURED',
      lastTestMessage: null,
      lastTestedAt: null,
      lastProbeSummary: null,
      updatedAt: null
    };
  }

  let parsedProbe: DapodikContractProbeReport | null = null;
  if (row.last_probe_summary_json) {
    try {
      parsedProbe = JSON.parse(row.last_probe_summary_json) as DapodikContractProbeReport;
    } catch {
      parsedProbe = null;
    }
  }

  const hasToken = Boolean(row.token_encrypted && row.token_iv && row.token_auth_tag);

  return {
    isConfigured: Boolean(row.host && row.npsn && hasToken),
    host: row.host,
    port: row.port,
    npsn: row.npsn || school?.npsn || '',
    semesterCode: row.semester_code || '',
    dapodikVersion: row.dapodik_version || '',
    appName: row.app_name || 'TKA_SMK_PRO',
    hasToken,
    tokenMasked: hasToken ? `••••${row.token_last4 || '****'}` : null,
    lastTestStatus: (row.last_test_status as MaskedDapodikConfig['lastTestStatus']) || 'UNCONFIGURED',
    lastTestMessage: row.last_test_message || null,
    lastTestedAt: row.last_tested_at || null,
    lastProbeSummary: parsedProbe,
    updatedAt: row.updated_at || null
  };
}

export function saveDapodikConfig(
  input: {
    host: string;
    port: number;
    npsn: string;
    semesterCode?: string;
    dapodikVersion?: string;
    appName?: string;
    token?: string;
  },
  userId: number | null,
  ipAddress?: string
): MaskedDapodikConfig {
  const safeHost = validateDapodikHost(input.host);
  const safePort = validateDapodikPort(input.port);
  const safeNpsn = validateNpsn(input.npsn);
  const semesterCode = input.semesterCode?.trim() || null;
  const dapodikVersion = input.dapodikVersion?.trim() || null;
  const appName = (input.appName?.trim() || 'TKA_SMK_PRO').slice(0, 60);

  const db = getDatabase();
  const existing = getRawConfigRow();

  let tokenEncrypted = existing?.token_encrypted || null;
  let tokenIv = existing?.token_iv || null;
  let tokenAuthTag = existing?.token_auth_tag || null;
  let tokenLast4 = existing?.token_last4 || null;

  const incomingToken = input.token?.trim();
  if (incomingToken) {
    const enc = encryptDapodikToken(incomingToken);
    tokenEncrypted = enc.encrypted;
    tokenIv = enc.iv;
    tokenAuthTag = enc.authTag;
    tokenLast4 = enc.last4;
  }

  if (!tokenEncrypted || !tokenIv || !tokenAuthTag) {
    throw new Error('Token Web Service Dapodik wajib diisi pada konfigurasi awal.');
  }

  const nextStatus = existing?.last_test_status === 'CONNECTED' && !incomingToken ? 'CONNECTED' : 'CONFIGURED';

  if (existing) {
    db.prepare(`
      UPDATE dapodik_configs
      SET host = ?, port = ?, npsn = ?, semester_code = ?, dapodik_version = ?, app_name = ?,
          token_encrypted = ?, token_iv = ?, token_auth_tag = ?, token_last4 = ?,
          last_test_status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `).run(
      safeHost,
      safePort,
      safeNpsn,
      semesterCode,
      dapodikVersion,
      appName,
      tokenEncrypted,
      tokenIv,
      tokenAuthTag,
      tokenLast4,
      nextStatus,
      userId
    );
  } else {
    db.prepare(`
      INSERT INTO dapodik_configs (
        id, host, port, npsn, semester_code, dapodik_version, app_name,
        token_encrypted, token_iv, token_auth_tag, token_last4,
        last_test_status, updated_by, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    `).run(
      safeHost,
      safePort,
      safeNpsn,
      semesterCode,
      dapodikVersion,
      appName,
      tokenEncrypted,
      tokenIv,
      tokenAuthTag,
      tokenLast4,
      nextStatus,
      userId
    );
  }

  logAuditEvent(
    userId,
    'UPDATE_DAPODIK_CONFIG',
    'Dapodik',
    `Memperbarui konfigurasi Web Service Dapodik (${safeHost}:${safePort}, NPSN: ${safeNpsn}, Versi: ${dapodikVersion || '-'})`,
    ipAddress
  );

  return getDapodikConfig();
}

export function loadActiveDapodikCredentials(): {
  host: string;
  port: number;
  npsn: string;
  semesterCode: string | null;
  dapodikVersion: string | null;
  token: string;
} {
  const row = getRawConfigRow();
  if (!row || !row.npsn) {
    throw new Error('Konfigurasi Dapodik belum lengkap. Admin wajib mengisi Host, Port, NPSN, dan Token terlebih dahulu.');
  }
  const token = decryptDapodikToken({
    token_encrypted: row.token_encrypted,
    token_iv: row.token_iv,
    token_auth_tag: row.token_auth_tag
  });
  return {
    host: row.host,
    port: row.port,
    npsn: row.npsn,
    semesterCode: row.semester_code,
    dapodikVersion: row.dapodik_version,
    token
  };
}

const loadActiveCredentials = loadActiveDapodikCredentials;

export function recordSyncLog(params: {
  entityType: string;
  mode: 'TEST' | 'PROBE' | 'PREVIEW' | 'APPLY';
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED';
  totalSource?: number;
  insertedCount?: number;
  updatedCount?: number;
  skippedCount?: number;
  errorCount?: number;
  summaryMessage: string;
  details?: unknown;
  userId: number | null;
  tokenToSanitize?: string | null;
}) {
  const db = getDatabase();
  const safeSummary = sanitizeSecretFromText(params.summaryMessage, params.tokenToSanitize);
  const safeDetails = params.details
    ? sanitizeSecretFromText(JSON.stringify(params.details), params.tokenToSanitize)
    : null;

  db.prepare(`
    INSERT INTO dapodik_sync_logs (
      entity_type, mode, status, total_source, inserted_count, updated_count, skipped_count, error_count,
      summary_message, details_json, triggered_by, started_at, finished_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `).run(
    params.entityType,
    params.mode,
    params.status,
    params.totalSource ?? 0,
    params.insertedCount ?? 0,
    params.updatedCount ?? 0,
    params.skippedCount ?? 0,
    params.errorCount ?? 0,
    safeSummary,
    safeDetails,
    params.userId
  );
}

export async function testDapodikConnection(userId: number | null, ipAddress?: string) {
  const creds = loadActiveCredentials();
  const db = getDatabase();
  const localSchool = getLocalSchoolSettings();
  const timeoutApplied = getEndpointTimeoutSettings('getSekolah');

  try {
    const res = await fetchDapodikEndpoint({
      host: creds.host,
      port: creds.port,
      token: creds.token,
      endpoint: 'getSekolah',
      npsn: creds.npsn,
      semesterCode: creds.semesterCode,
      connectTimeoutMs: timeoutApplied.connectTimeoutMs,
      responseTimeoutMs: timeoutApplied.responseTimeoutMs
    });

    const firstRow = res.rawRows[0] || {};
    const remoteNpsn =
      firstRow.npsn !== undefined && firstRow.npsn !== null && String(firstRow.npsn).trim() !== ''
        ? String(firstRow.npsn).trim()
        : null;
    const remoteSchoolName = firstRow.nama
      ? String(firstRow.nama).trim()
      : firstRow.nama_sekolah
        ? String(firstRow.nama_sekolah).trim()
        : null;
    const remoteSchoolId = firstRow.sekolah_id ? String(firstRow.sekolah_id).trim() : null;

    if (!remoteNpsn) {
      throw new Error(
        `Endpoint getSekolah mengembalikan HTTP ${res.httpStatus} (shape: ${res.responseShape}), namun nilai NPSN tidak terbaca. Validasi identitas sekolah gagal.`
      );
    }

    if (remoteNpsn !== creds.npsn) {
      throw new Error(
        `NPSN tidak cocok! Konfigurasi TKA mengharapkan NPSN ${creds.npsn}, tetapi Dapodik mengembalikan NPSN ${remoteNpsn}.`
      );
    }

    if (!localSchool?.npsn || !localSchool.npsn.trim()) {
      throw new Error(
        `NPSN pada Pengaturan Sekolah TKA belum diisi. Tidak dapat memverifikasi kecocokan dengan NPSN Dapodik (${remoteNpsn}).`
      );
    }

    if (localSchool.npsn.trim() !== remoteNpsn) {
      throw new Error(
        `NPSN Dapodik (${remoteNpsn}) berbeda dengan NPSN pada Pengaturan Sekolah TKA (${localSchool.npsn}).`
      );
    }

    const msg = remoteSchoolName
      ? `Terhubung ke Dapodik (${remoteSchoolName}, NPSN ${remoteNpsn}) dalam ${res.latencyMs} ms.`
      : `Koneksi HTTP ${res.httpStatus} berhasil dan NPSN ${remoteNpsn} cocok (${res.latencyMs} ms).`;

    db.prepare(`
      UPDATE dapodik_configs
      SET last_test_status = 'CONNECTED', last_test_message = ?, last_tested_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `).run(msg);

    recordSyncLog({
      entityType: 'CONNECTION_TEST',
      mode: 'TEST',
      status: 'SUCCESS',
      totalSource: res.rawRows.length,
      summaryMessage: msg,
      details: {
        host: creds.host,
        port: creds.port,
        connectLatencyMs: res.connectLatencyMs,
        latencyMs: res.latencyMs,
        timeoutApplied: res.timeoutApplied,
        responseShape: res.responseShape,
        npsn: remoteNpsn,
        schoolName: remoteSchoolName,
        hasSchoolUuid: Boolean(remoteSchoolId)
      },
      userId,
      tokenToSanitize: creds.token
    });

    logAuditEvent(userId, 'TEST_DAPODIK_CONNECTION', 'Dapodik', msg, ipAddress);

    return {
      connected: true,
      connectLatencyMs: res.connectLatencyMs,
      latencyMs: res.latencyMs,
      timeoutApplied: res.timeoutApplied,
      responseShape: res.responseShape,
      schoolName: remoteSchoolName,
      npsn: remoteNpsn,
      hasSchoolUuid: Boolean(remoteSchoolId),
      message: msg
    };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = sanitizeSecretFromText(rawMsg, creds.token);
    const errorCategory = err instanceof DapodikClientError ? err.category : 'CONNECTION_TEST_ERROR';
    const httpStatus = err instanceof DapodikClientError ? err.httpStatus : null;

    db.prepare(`
      UPDATE dapodik_configs
      SET last_test_status = 'FAILED', last_test_message = ?, last_tested_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `).run(safeMsg);

    recordSyncLog({
      entityType: 'CONNECTION_TEST',
      mode: 'TEST',
      status: 'FAILED',
      errorCount: 1,
      summaryMessage: safeMsg,
      details: {
        host: creds.host,
        port: creds.port,
        npsn: creds.npsn,
        errorCategory,
        httpStatus,
        timeoutApplied
      },
      userId,
      tokenToSanitize: creds.token
    });

    logAuditEvent(userId, 'TEST_DAPODIK_CONNECTION_FAILED', 'Dapodik', safeMsg, ipAddress);
    throw new Error(safeMsg);
  }
}

export async function probeDapodikContract(
  userId: number | null,
  ipAddress?: string
): Promise<DapodikContractProbeReport> {
  if (activeProbeLock) {
    throw new Error('Proses probe kontrak Dapodik lain sedang berjalan. Harap tunggu beberapa detik.');
  }

  activeProbeLock = true;
  try {
    const creds = loadActiveCredentials();
    const localSchool = getLocalSchoolSettings();
    const db = getDatabase();

    const endpointsToProbe: AllowedDapodikEndpoint[] = [
      'getSekolah',
      'getPesertaDidik',
      'getGtk',
      'getPTK',
      'getRombonganBelajar',
      'getMataPelajaran'
    ];

    const results: EndpointProbeResult[] = [];
    const failedEndpoints: FailedEndpointEntry[] = [];
    let dapodikNpsn: string | null = null;
    let dapodikSchoolName: string | null = null;
    let paginationDetected = false;

    for (const ep of endpointsToProbe) {
      const timeoutApplied = getEndpointTimeoutSettings(ep);
      const isOptional = ep === 'getPTK';

      try {
        const requestedLimit = ep === 'getSekolah' ? undefined : 5;
        const res = await fetchDapodikEndpoint({
          host: creds.host,
          port: creds.port,
          token: creds.token,
          endpoint: ep,
          npsn: creds.npsn,
          semesterCode: creds.semesterCode,
          start: ep === 'getSekolah' ? undefined : 0,
          limit: requestedLimit,
          connectTimeoutMs: timeoutApplied.connectTimeoutMs,
          responseTimeoutMs: timeoutApplied.responseTimeoutMs
        });

        const topLevelKeys =
          res.payload && typeof res.payload === 'object' && !Array.isArray(res.payload)
            ? Object.keys(res.payload)
            : [];

        const sampleRows = res.rawRows.slice(0, 5);
        const fields = analyzeRowArraySchema(sampleRows);
        const limitHonored =
          requestedLimit !== undefined ? res.rawRowCount <= requestedLimit : null;

        if (ep === 'getSekolah' && sampleRows[0]) {
          dapodikNpsn =
            sampleRows[0].npsn !== undefined &&
            sampleRows[0].npsn !== null &&
            String(sampleRows[0].npsn).trim() !== ''
              ? String(sampleRows[0].npsn).trim()
              : null;
          dapodikSchoolName = sampleRows[0].nama
            ? String(sampleRows[0].nama).trim()
            : sampleRows[0].nama_sekolah
              ? String(sampleRows[0].nama_sekolah).trim()
              : null;
        }

        if (
          ep !== 'getSekolah' &&
          ((res.totalReported !== null && res.totalReported > res.rawRows.length) ||
            topLevelKeys.includes('start') ||
            topLevelKeys.includes('limit'))
        ) {
          paginationDetected = true;
        }

        const nestedStructures: EndpointProbeResult['nestedStructures'] = {};
        if (ep === 'getRombonganBelajar') {
          const allAnggota: any[] = [];
          const allPembelajaran: any[] = [];
          for (const r of sampleRows) {
            if (Array.isArray(r?.anggota_rombel)) {
              allAnggota.push(...r.anggota_rombel.slice(0, 5));
            }
            if (Array.isArray(r?.pembelajaran)) {
              allPembelajaran.push(...r.pembelajaran.slice(0, 5));
            }
          }
          nestedStructures['anggota_rombel'] = {
            present: allAnggota.length > 0 || sampleRows.some((r) => Array.isArray(r?.anggota_rombel)),
            sampleCount: allAnggota.length,
            fields: analyzeRowArraySchema(allAnggota)
          };
          nestedStructures['pembelajaran'] = {
            present: allPembelajaran.length > 0 || sampleRows.some((r) => Array.isArray(r?.pembelajaran)),
            sampleCount: allPembelajaran.length,
            fields: analyzeRowArraySchema(allPembelajaran)
          };
        }

        results.push({
          endpoint: ep,
          optional: isOptional,
          available: true,
          httpStatus: res.httpStatus,
          connectLatencyMs: res.connectLatencyMs,
          latencyMs: res.latencyMs,
          timeoutApplied: res.timeoutApplied,
          sampleCount: sampleRows.length,
          rawRowCount: res.rawRowCount,
          totalReported: res.totalReported,
          limitHonored,
          responseShape: res.responseShape,
          envelopeFieldTypes: res.envelopeFieldTypes,
          topLevelKeys,
          fields,
          nestedStructures,
          errorCategory: null,
          errorMessage: null
        });
      } catch (err: unknown) {
        const msg = sanitizeSecretFromText(err instanceof Error ? err.message : String(err), creds.token);
        const errorCategory = err instanceof DapodikClientError ? err.category : 'UNKNOWN_ERROR';
        const httpStatus = err instanceof DapodikClientError ? err.httpStatus : null;
        const latencyMs = err instanceof DapodikClientError ? err.latencyMs : null;

        results.push({
          endpoint: ep,
          optional: isOptional,
          available: false,
          httpStatus,
          connectLatencyMs: null,
          latencyMs,
          timeoutApplied,
          sampleCount: 0,
          rawRowCount: 0,
          totalReported: null,
          limitHonored: null,
          topLevelKeys: [],
          fields: [],
          nestedStructures: {},
          errorCategory,
          errorMessage: msg
        });

        failedEndpoints.push({
          endpoint: ep,
          optional: isOptional,
          errorCategory,
          httpStatus,
          latencyMs,
          errorMessage: msg
        });
      }
    }

    const getGtkRes = results.find((r) => r.endpoint === 'getGtk');
    const getPtkRes = results.find((r) => r.endpoint === 'getPTK');
    const getRombelRes = results.find((r) => r.endpoint === 'getRombonganBelajar');
    const getMapelRes = results.find((r) => r.endpoint === 'getMataPelajaran');

    // Record each failed endpoint separately in dapodik_sync_logs without PII or secrets
    for (const failEntry of failedEndpoints) {
      const optionalSatisfiedByGtk = failEntry.endpoint === 'getPTK' && Boolean(getGtkRes?.available);
      recordSyncLog({
        entityType: `PROBE_ENDPOINT:${failEntry.endpoint}`,
        mode: 'PROBE',
        status: optionalSatisfiedByGtk ? 'PARTIAL' : 'FAILED',
        totalSource: 0,
        errorCount: 1,
        summaryMessage: optionalSatisfiedByGtk
          ? `Endpoint opsional getPTK tidak aktif (${failEntry.errorCategory}); getGtk digunakan sebagai endpoint utama PTK.`
          : `Endpoint ${failEntry.endpoint} gagal diakses (${failEntry.errorCategory}): ${failEntry.errorMessage}`,
        details: {
          endpoint: failEntry.endpoint,
          optional: failEntry.optional,
          errorCategory: failEntry.errorCategory,
          httpStatus: failEntry.httpStatus,
          latencyMs: failEntry.latencyMs,
          errorMessage: failEntry.errorMessage
        },
        userId,
        tokenToSanitize: creds.token
      });
    }

    const gtkEndpointUsed: 'getGtk' | 'getPTK' | 'NONE' = getGtkRes?.available
      ? 'getGtk'
      : getPtkRes?.available
        ? 'getPTK'
        : 'NONE';

    const getPtkOptionalStatus: DapodikContractProbeReport['compatibilitySummary']['getPtkOptionalStatus'] =
      gtkEndpointUsed === 'NONE'
        ? 'BOTH_UNAVAILABLE'
        : getPtkRes?.available
          ? 'ACTIVE'
          : 'NOT_NEEDED_OR_INACTIVE';

    const hasAnggotaRombelNested = Boolean(getRombelRes?.nestedStructures?.anggota_rombel?.present);
    const hasPembelajaranNested = Boolean(getRombelRes?.nestedStructures?.pembelajaran?.present);
    const hasJurusanIdInRombel = Boolean(
      getRombelRes?.fields.some((f) => f.field === 'jurusan_id' || f.field === 'jurusan_id_str')
    );
    const hasGetMataPelajaran = Boolean(getMapelRes?.available);
    const mataPelajaranCount = getMapelRes?.totalReported ?? getMapelRes?.rawRowCount ?? 0;
    const mataPelajaranLooksLikeReferenceCatalog = hasGetMataPelajaran && mataPelajaranCount > 200;

    const recommendations: string[] = [];
    if (gtkEndpointUsed === 'getGtk' && !getPtkRes?.available) {
      recommendations.push(
        'Endpoint utama PTK (getGtk) aktif dan valid; endpoint legacy getPTK tidak aktif dan ditandai opsional.'
      );
    } else if (gtkEndpointUsed === 'NONE') {
      recommendations.push('Endpoint getGtk maupun getPTK tidak merespons sukses. Periksa versi/izin Web Service Dapodik.');
    }

    if (mataPelajaranLooksLikeReferenceCatalog) {
      recommendations.push(
        `Endpoint getMataPelajaran melaporkan ${mataPelajaranCount} entri (indikasi kuat tabel referensi mata pelajaran nasional/kurikulum). JANGAN mengimpor massal ke master mapel TKA; pilih hanya mapel relevan atau turunkan dari data pembelajaran aktif sekolah.`
      );
    }

    if (getMapelRes?.available && getMapelRes.limitHonored === false) {
      recommendations.push(
        `Endpoint getMataPelajaran mengembalikan ${getMapelRes.rawRowCount} baris meskipun probe meminta limit=5; endpoint ini mungkin mengabaikan pagination limit.`
      );
    }

    if (!hasAnggotaRombelNested) {
      recommendations.push(
        'Array nested anggota_rombel tidak ditemukan pada getRombonganBelajar; sinkronisasi siswa per rombel akan mengandalkan rombongan_belajar_id pada getPesertaDidik.'
      );
    }
    if (!hasPembelajaranNested && !hasGetMataPelajaran) {
      recommendations.push(
        'Baik nested pembelajaran maupun endpoint getMataPelajaran tidak tersedia; data mata pelajaran tetap dikelola di TKA dan dipetakan manual.'
      );
    }
    if (paginationDetected) {
      recommendations.push('Pagination terdeteksi pada Web Service Dapodik; Phase 7.4 sync client wajib melakukan loop start/limit.');
    }
    if (!creds.dapodikVersion) {
      recommendations.push('Lengkapi catatan Versi Dapodik sekolah pada form konfigurasi untuk arsip kompatibilitas.');
    }

    const schoolMatched = Boolean(
      dapodikNpsn &&
        localSchool?.npsn &&
        dapodikNpsn === creds.npsn &&
        localSchool.npsn.trim() === dapodikNpsn
    );
    if (!schoolMatched) {
      recommendations.push(
        `Identitas sekolah belum cocok (TKA school_settings=${localSchool?.npsn || 'NULL'}, config=${creds.npsn}, Dapodik getSekolah=${dapodikNpsn || 'NULL'}). Jangan lanjut ke Phase 7.3 sebelum ketiganya cocok.`
      );
    }

    const report: DapodikContractProbeReport = {
      probedAt: new Date().toISOString(),
      host: creds.host,
      port: creds.port,
      npsn: creds.npsn,
      semesterCode: creds.semesterCode,
      dapodikVersion: creds.dapodikVersion,
      timeoutPolicy: {
        defaultConnectTimeoutMs: DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS,
        defaultResponseTimeoutMs: DEFAULT_DAPODIK_RESPONSE_TIMEOUT_MS,
        maxRetries: MAX_DAPODIK_RETRIES,
        perEndpoint: { ...ENDPOINT_TIMEOUT_CONFIG }
      },
      schoolMatch: {
        localNpsn: localSchool?.npsn || null,
        dapodikNpsn,
        dapodikSchoolName,
        matched: schoolMatched
      },
      compatibilitySummary: {
        gtkEndpointUsed,
        getPtkOptionalStatus,
        hasAnggotaRombelNested,
        hasPembelajaranNested,
        hasJurusanIdInRombel,
        hasGetMataPelajaran,
        mataPelajaranLooksLikeReferenceCatalog,
        paginationDetected
      },
      endpoints: results,
      failedEndpoints,
      recommendations
    };

    const coreEndpoints = results.filter((r) => r.endpoint !== 'getPTK');
    const availableCoreCount = coreEndpoints.filter((r) => r.available).length;
    const totalAvailableCount = results.filter((r) => r.available).length;
    const status: 'SUCCESS' | 'PARTIAL' | 'FAILED' =
      availableCoreCount >= 4 && gtkEndpointUsed !== 'NONE' && schoolMatched
        ? 'SUCCESS'
        : totalAvailableCount > 0
          ? 'PARTIAL'
          : 'FAILED';

    db.prepare(`
      UPDATE dapodik_configs
      SET last_probe_summary_json = ?,
          last_test_status = CASE WHEN ? = 'FAILED' THEN 'FAILED' ELSE 'CONNECTED' END,
          last_tested_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `).run(sanitizeSecretFromText(JSON.stringify(report), creds.token), status);

    const summaryMsg = `Probe kontrak Dapodik selesai (${availableCoreCount}/${coreEndpoints.length} endpoint inti aktif, total ${totalAvailableCount}/${endpointsToProbe.length}, PTK: ${gtkEndpointUsed}).`;
    recordSyncLog({
      entityType: 'CONTRACT_PROBE',
      mode: 'PROBE',
      status,
      totalSource: totalAvailableCount,
      errorCount: coreEndpoints.length - availableCoreCount,
      summaryMessage: summaryMsg,
      details: report,
      userId,
      tokenToSanitize: creds.token
    });

    logAuditEvent(userId, 'PROBE_DAPODIK_CONTRACT', 'Dapodik', summaryMsg, ipAddress);
    return report;
  } finally {
    activeProbeLock = false;
  }
}

export function getDapodikSyncLogs(limit: number = 50) {
  const db = getDatabase();
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  return db
    .prepare(`
      SELECT l.*, u.username as triggered_by_username, u.full_name as triggered_by_name
      FROM dapodik_sync_logs l
      LEFT JOIN users u ON u.id = l.triggered_by
      ORDER BY l.id DESC
      LIMIT ?
    `)
    .all(safeLimit);
}
