import http from 'node:http';
import net from 'node:net';
import { sanitizeSecretFromText } from './dapodikCrypto.js';

export type AllowedDapodikEndpoint =
  | 'getSekolah'
  | 'getPesertaDidik'
  | 'getGtk'
  | 'getPTK'
  | 'getRombonganBelajar'
  | 'getMataPelajaran';

const ALLOWED_ENDPOINTS = new Set<AllowedDapodikEndpoint>([
  'getSekolah',
  'getPesertaDidik',
  'getGtk',
  'getPTK',
  'getRombonganBelajar',
  'getMataPelajaran'
]);

export const DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS = 5000;
export const DEFAULT_DAPODIK_RESPONSE_TIMEOUT_MS = 15000;
export const MAX_DAPODIK_RETRIES = 0; // Explicitly zero automatic retries to avoid flooding local Dapodik

export interface EndpointTimeoutSettings {
  connectTimeoutMs: number;
  responseTimeoutMs: number;
}

export const ENDPOINT_TIMEOUT_CONFIG: Record<AllowedDapodikEndpoint, EndpointTimeoutSettings> = {
  getSekolah: { connectTimeoutMs: DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS, responseTimeoutMs: 15000 },
  getPesertaDidik: { connectTimeoutMs: DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS, responseTimeoutMs: 20000 },
  getGtk: { connectTimeoutMs: DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS, responseTimeoutMs: 20000 },
  getPTK: { connectTimeoutMs: DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS, responseTimeoutMs: 15000 },
  getRombonganBelajar: { connectTimeoutMs: DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS, responseTimeoutMs: 25000 },
  getMataPelajaran: { connectTimeoutMs: DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS, responseTimeoutMs: 25000 }
};

const MAX_PAYLOAD_BYTES = 25 * 1024 * 1024; // 25 MB safety limit

export type DapodikErrorCategory =
  | 'VALIDATION_ERROR'
  | 'CONNECTION_TIMEOUT'
  | 'RESPONSE_TIMEOUT'
  | 'CONNECTION_REFUSED'
  | 'NETWORK_ERROR'
  | 'REDIRECT_BLOCKED'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_JSON'
  | 'HTTP_4XX'
  | 'HTTP_5XX'
  | 'DAPODIK_API_ERROR';

export class DapodikClientError extends Error {
  public readonly category: DapodikErrorCategory;
  public readonly httpStatus: number | null;
  public readonly latencyMs: number | null;

  constructor(
    category: DapodikErrorCategory,
    message: string,
    httpStatus: number | null = null,
    latencyMs: number | null = null
  ) {
    super(message);
    this.name = 'DapodikClientError';
    this.category = category;
    this.httpStatus = httpStatus;
    this.latencyMs = latencyMs;
  }
}

function isPrivateOrLoopbackIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  return false; // Explicitly blocks 169.254.x.x (metadata), 0.0.0.0, and public IPs
}

function isAllowedResolvedRemoteIp(remoteAddr?: string): boolean {
  if (!remoteAddr) return true;
  if (remoteAddr === '::1') return true;
  if (remoteAddr.startsWith('::ffff:')) {
    return isPrivateOrLoopbackIPv4(remoteAddr.slice(7));
  }
  if (net.isIPv4(remoteAddr)) {
    return isPrivateOrLoopbackIPv4(remoteAddr);
  }
  return false;
}

export function validateDapodikHost(rawHost: string): string {
  const host = String(rawHost || '').trim();
  if (!host) {
    throw new DapodikClientError('VALIDATION_ERROR', 'Alamat host/IP server Dapodik wajib diisi.');
  }

  // Reject URLs, paths, credentials, whitespace, or ports mixed into host
  if (/[/?#@\s\\]/.test(host) || host.includes('://')) {
    throw new DapodikClientError(
      'VALIDATION_ERROR',
      'Host Dapodik harus berupa IP atau hostname murni (tanpa http://, path, atau karakter khusus).'
    );
  }

  // Reject host:port combined (except raw IPv6 loopback)
  if (host.includes(':') && host !== '::1') {
    throw new DapodikClientError(
      'VALIDATION_ERROR',
      'Masukkan port pada kolom Port terpisah, bukan di dalam Host/IP.'
    );
  }

  const lower = host.toLowerCase();
  if (lower === 'localhost' || lower === '::1') {
    return lower;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    if (!isPrivateOrLoopbackIPv4(host)) {
      throw new DapodikClientError(
        'VALIDATION_ERROR',
        `Alamat IP "${host}" ditolak oleh kebijakan anti-SSRF. Hanya IP loopback (127.0.0.1) atau jaringan LAN sekolah (10.x / 172.16-31.x / 192.168.x) yang diizinkan.`
      );
    }
    return host;
  }

  if (ipVersion === 6) {
    throw new DapodikClientError(
      'VALIDATION_ERROR',
      'Hanya IPv6 loopback (::1) atau IPv4 LAN yang didukung untuk Web Service Dapodik lokal.'
    );
  }

  // Allow strictly local hostname suffixes (.local / .lan / .internal / single-label intranet hostname)
  if (/^[a-z0-9-]+(\.(local|lan|internal))?$/i.test(host) && !lower.includes('metadata')) {
    return host;
  }

  throw new DapodikClientError(
    'VALIDATION_ERROR',
    `Hostname "${host}" tidak diizinkan. Gunakan 127.0.0.1, localhost, IP LAN lokal, atau hostname intranet (.local/.lan).`
  );
}

export function validateDapodikPort(rawPort: unknown): number {
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new DapodikClientError(
      'VALIDATION_ERROR',
      'Port Web Service Dapodik harus berupa bilangan bulat antara 1 hingga 65535 (default: 5774).'
    );
  }
  return port;
}

export function validateNpsn(rawNpsn: string): string {
  const clean = String(rawNpsn || '').trim();
  if (!/^\d{8}$/.test(clean)) {
    throw new DapodikClientError('VALIDATION_ERROR', 'NPSN sekolah harus terdiri dari tepat 8 digit angka.');
  }
  return clean;
}

export function getEndpointTimeoutSettings(endpoint: AllowedDapodikEndpoint): EndpointTimeoutSettings {
  return (
    ENDPOINT_TIMEOUT_CONFIG[endpoint] || {
      connectTimeoutMs: DEFAULT_DAPODIK_CONNECT_TIMEOUT_MS,
      responseTimeoutMs: DEFAULT_DAPODIK_RESPONSE_TIMEOUT_MS
    }
  );
}

export interface DapodikFetchOptions {
  host: string;
  port: number;
  token: string;
  endpoint: AllowedDapodikEndpoint;
  npsn: string;
  semesterCode?: string | null;
  start?: number;
  limit?: number;
  connectTimeoutMs?: number;
  responseTimeoutMs?: number;
  /** @deprecated Prefer responseTimeoutMs. Used as fallback if responseTimeoutMs is omitted. */
  timeoutMs?: number;
}

export type DapodikResponseShape =
  | 'array'
  | 'rows_array'
  | 'rows_object'
  | 'rows_indexed_object'
  | 'data_array'
  | 'data_object'
  | 'data_indexed_object'
  | 'named_object'
  | 'top_level_object'
  | 'empty_or_unknown';

export interface DapodikFetchResult {
  endpoint: AllowedDapodikEndpoint;
  httpStatus: number;
  connectLatencyMs: number;
  latencyMs: number;
  timeoutApplied: EndpointTimeoutSettings;
  responseShape: DapodikResponseShape;
  envelopeFieldTypes: Record<string, string>;
  payload: any;
  rawRows: any[];
  rawRowCount: number;
  totalReported: number | null;
}

function isPlainRecord(val: unknown): val is Record<string, any> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function isNumericIndexedMap(obj: Record<string, any>): boolean {
  const keys = Object.keys(obj);
  if (keys.length === 0) return false;
  return keys.every((k) => /^\d+$/.test(k)) && keys.every((k) => isPlainRecord(obj[k]));
}

export function extractDapodikRows(parsed: any): {
  rows: any[];
  responseShape: DapodikResponseShape;
  envelopeFieldTypes: Record<string, string>;
} {
  const envelopeFieldTypes: Record<string, string> = {};
  if (isPlainRecord(parsed)) {
    for (const [k, v] of Object.entries(parsed)) {
      envelopeFieldTypes[k] = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
    }
  }

  if (Array.isArray(parsed)) {
    return { rows: parsed, responseShape: 'array', envelopeFieldTypes };
  }

  if (!isPlainRecord(parsed)) {
    return { rows: [], responseShape: 'empty_or_unknown', envelopeFieldTypes };
  }

  // Standard or single-object `rows` wrapper (common in Dapodik getSekolah)
  if (Array.isArray(parsed.rows)) {
    return { rows: parsed.rows, responseShape: 'rows_array', envelopeFieldTypes };
  }
  if (isPlainRecord(parsed.rows)) {
    if (isNumericIndexedMap(parsed.rows)) {
      return { rows: Object.values(parsed.rows), responseShape: 'rows_indexed_object', envelopeFieldTypes };
    }
    return {
      rows: Object.keys(parsed.rows).length > 0 ? [parsed.rows] : [],
      responseShape: 'rows_object',
      envelopeFieldTypes
    };
  }

  // `data` wrapper (array or single object)
  if (Array.isArray(parsed.data)) {
    return { rows: parsed.data, responseShape: 'data_array', envelopeFieldTypes };
  }
  if (isPlainRecord(parsed.data)) {
    if (isNumericIndexedMap(parsed.data)) {
      return { rows: Object.values(parsed.data), responseShape: 'data_indexed_object', envelopeFieldTypes };
    }
    return {
      rows: Object.keys(parsed.data).length > 0 ? [parsed.data] : [],
      responseShape: 'data_object',
      envelopeFieldTypes
    };
  }

  // Named object wrapper (e.g. { results: 1, sekolah: { ... } })
  if (isPlainRecord(parsed.sekolah) && Object.keys(parsed.sekolah).length > 0) {
    return { rows: [parsed.sekolah], responseShape: 'named_object', envelopeFieldTypes };
  }

  // Top-level entity object without rows/data wrapper
  if ('npsn' in parsed || 'sekolah_id' in parsed || 'peserta_didik_id' in parsed || 'ptk_id' in parsed) {
    return { rows: [parsed], responseShape: 'top_level_object', envelopeFieldTypes };
  }

  return { rows: [], responseShape: 'empty_or_unknown', envelopeFieldTypes };
}

export async function fetchDapodikEndpoint(options: DapodikFetchOptions): Promise<DapodikFetchResult> {
  if (!ALLOWED_ENDPOINTS.has(options.endpoint)) {
    throw new DapodikClientError(
      'VALIDATION_ERROR',
      `Endpoint "${options.endpoint}" tidak berada dalam daftar izin Web Service Dapodik.`
    );
  }

  const safeHost = validateDapodikHost(options.host);
  const safePort = validateDapodikPort(options.port);
  const safeNpsn = validateNpsn(options.npsn);
  const token = String(options.token || '').trim();
  if (!token) {
    throw new DapodikClientError('VALIDATION_ERROR', 'Token Web Service Dapodik kosong atau belum dikonfigurasi.');
  }

  const defaults = getEndpointTimeoutSettings(options.endpoint);
  const connectTimeoutMs =
    options.connectTimeoutMs && options.connectTimeoutMs > 0
      ? Math.round(options.connectTimeoutMs)
      : defaults.connectTimeoutMs;
  const responseTimeoutMs =
    options.responseTimeoutMs && options.responseTimeoutMs > 0
      ? Math.round(options.responseTimeoutMs)
      : options.timeoutMs && options.timeoutMs > 0
        ? Math.round(options.timeoutMs)
        : defaults.responseTimeoutMs;

  const urlHost = safeHost === '::1' ? '[::1]' : safeHost;
  const url = new URL(`http://${urlHost}:${safePort}/WebService/${options.endpoint}`);
  url.searchParams.set('npsn', safeNpsn);
  if (options.semesterCode && options.semesterCode.trim()) {
    url.searchParams.set('semester_id', options.semesterCode.trim());
  }
  if (options.start !== undefined && Number.isInteger(options.start) && options.start >= 0) {
    url.searchParams.set('start', String(options.start));
  }
  if (options.limit !== undefined && Number.isInteger(options.limit) && options.limit > 0) {
    url.searchParams.set('limit', String(options.limit));
  }

  const startedAt = performance.now();

  const rawHttp = await new Promise<{
    httpStatus: number;
    connectLatencyMs: number;
    latencyMs: number;
    rawText: string;
  }>((resolve, reject) => {
    let settled = false;
    let connectDone = false;
    let connectLatencyMs = 0;
    let abortReason: { category: DapodikErrorCategory; message: string } | null = null;
    let connectTimer: NodeJS.Timeout | null = null;
    let responseTimer: NodeJS.Timeout | null = null;

    const cleanupTimers = () => {
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      if (responseTimer) {
        clearTimeout(responseTimer);
        responseTimer = null;
      }
    };

    const fail = (category: DapodikErrorCategory, message: string, httpStatus: number | null = null) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      const latencyMs = Math.round(performance.now() - startedAt);
      reject(new DapodikClientError(category, sanitizeSecretFromText(message, token), httpStatus, latencyMs));
    };

    const startResponseTimer = () => {
      if (responseTimer || settled) return;
      responseTimer = setTimeout(() => {
        const msg = `Server Dapodik (${safeHost}:${safePort}) terhubung, namun respons ${options.endpoint} melebihi batas response timeout ${responseTimeoutMs} ms.`;
        abortReason = { category: 'RESPONSE_TIMEOUT', message: msg };
        fail('RESPONSE_TIMEOUT', msg);
        req.destroy();
      }, responseTimeoutMs);
    };

    connectTimer = setTimeout(() => {
      if (!connectDone) {
        const msg = `Connection timeout setelah ${connectTimeoutMs} ms saat membuka koneksi TCP ke Dapodik (${safeHost}:${safePort}).`;
        abortReason = { category: 'CONNECTION_TIMEOUT', message: msg };
        fail('CONNECTION_TIMEOUT', msg);
        req.destroy();
      }
    }, connectTimeoutMs);

    const req = http.request(
      {
        hostname: safeHost,
        port: safePort,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        agent: false, // Avoid stale keep-alive sockets across LAN / Windows PHP servers
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          Connection: 'close'
        }
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;

        // Enforce redirect: 'error' equivalent
        if (statusCode >= 300 && statusCode < 400) {
          const msg = `Permintaan ke ${options.endpoint} ditolak karena server mengembalikan HTTP Redirect (${statusCode}).`;
          abortReason = { category: 'REDIRECT_BLOCKED', message: msg };
          fail('REDIRECT_BLOCKED', msg, statusCode);
          req.destroy();
          res.resume();
          return;
        }

        const headerLen = Number(res.headers['content-length'] || 0);
        if (headerLen > MAX_PAYLOAD_BYTES) {
          const msg = `Ukuran respons Dapodik (${options.endpoint}) melebihi batas aman 25 MB (${headerLen} bytes).`;
          abortReason = { category: 'PAYLOAD_TOO_LARGE', message: msg };
          fail('PAYLOAD_TOO_LARGE', msg, statusCode);
          req.destroy();
          res.resume();
          return;
        }

        const chunks: Buffer[] = [];
        let receivedBytes = 0;

        res.on('data', (chunk: Buffer) => {
          receivedBytes += chunk.length;
          if (receivedBytes > MAX_PAYLOAD_BYTES) {
            const msg = `Ukuran payload JSON Dapodik (${options.endpoint}) melebihi batas aman 25 MB.`;
            abortReason = { category: 'PAYLOAD_TOO_LARGE', message: msg };
            fail('PAYLOAD_TOO_LARGE', msg, statusCode);
            req.destroy();
            res.resume();
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          if (settled) return;
          if (abortReason) {
            fail(abortReason.category, abortReason.message, statusCode || null);
            return;
          }
          settled = true;
          cleanupTimers();
          const latencyMs = Math.round(performance.now() - startedAt);
          resolve({
            httpStatus: statusCode,
            connectLatencyMs,
            latencyMs,
            rawText: Buffer.concat(chunks).toString('utf8')
          });
        });

        res.on('error', (err) => {
          if (abortReason) {
            fail(abortReason.category, abortReason.message, statusCode || null);
          } else {
            fail(
              'NETWORK_ERROR',
              `Koneksi terputus saat membaca respons ${options.endpoint}: ${err.message}`,
              statusCode || null
            );
          }
        });
      }
    );

    req.on('socket', (socket) => {
      const handleSocketConnected = () => {
        if (connectDone) return;
        connectDone = true;
        connectLatencyMs = Math.max(0, Math.round(performance.now() - startedAt));
        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = null;
        }
        // Defense-in-depth against DNS rebinding on .local hostnames
        if (!isAllowedResolvedRemoteIp(socket.remoteAddress)) {
          const msg = `Alamat IP tujuan hasil resolusi (${socket.remoteAddress}) ditolak oleh kebijakan anti-SSRF.`;
          abortReason = { category: 'VALIDATION_ERROR', message: msg };
          fail('VALIDATION_ERROR', msg);
          req.destroy();
          return;
        }
        startResponseTimer();
      };

      if (!socket.connecting) {
        handleSocketConnected();
      } else {
        socket.once('connect', handleSocketConnected);
      }
    });

    req.on('error', (err: NodeJS.ErrnoException) => {
      if (abortReason) {
        fail(abortReason.category, abortReason.message);
        return;
      }
      if (err.code === 'ECONNREFUSED') {
        fail(
          'CONNECTION_REFUSED',
          `Koneksi ke Web Service Dapodik (${safeHost}:${safePort}) ditolak (ECONNREFUSED). Pastikan layanan Dapodik Web Service aktif.`
        );
        return;
      }
      fail(
        'NETWORK_ERROR',
        `Gagal menghubungi Web Service Dapodik (${safeHost}:${safePort}): ${err.message}`
      );
    });

    req.on('close', () => {
      if (settled) return;
      if (abortReason) {
        fail(abortReason.category, abortReason.message);
        return;
      }
      fail(
        'NETWORK_ERROR',
        `Koneksi ke Web Service Dapodik (${safeHost}:${safePort}) ditutup sebelum respons ${options.endpoint} selesai.`
      );
    });

    req.end();
  });

  let parsed: any = null;
  try {
    parsed = JSON.parse(rawHttp.rawText);
  } catch {
    const preview = sanitizeSecretFromText(rawHttp.rawText.slice(0, 120), token);
    if (rawHttp.httpStatus < 200 || rawHttp.httpStatus >= 300) {
      const cat: DapodikErrorCategory = rawHttp.httpStatus >= 500 ? 'HTTP_5XX' : 'HTTP_4XX';
      throw new DapodikClientError(
        cat,
        `Web Service Dapodik mengembalikan HTTP ${rawHttp.httpStatus} pada ${options.endpoint} (bukan JSON): ${preview}`,
        rawHttp.httpStatus,
        rawHttp.latencyMs
      );
    }
    throw new DapodikClientError(
      'INVALID_JSON',
      `Respons Web Service Dapodik pada ${options.endpoint} bukan format JSON yang valid.`,
      rawHttp.httpStatus,
      rawHttp.latencyMs
    );
  }

  if (rawHttp.httpStatus < 200 || rawHttp.httpStatus >= 300) {
    const apiErr = parsed?.message || parsed?.error || `HTTP ${rawHttp.httpStatus}`;
    const cat: DapodikErrorCategory = rawHttp.httpStatus >= 500 ? 'HTTP_5XX' : 'HTTP_4XX';
    throw new DapodikClientError(
      cat,
      `Dapodik menolak permintaan ${options.endpoint} (HTTP ${rawHttp.httpStatus}): ${sanitizeSecretFromText(
        String(apiErr),
        token
      )}`,
      rawHttp.httpStatus,
      rawHttp.latencyMs
    );
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.success === false) {
    throw new DapodikClientError(
      'DAPODIK_API_ERROR',
      `Dapodik mengembalikan status gagal pada ${options.endpoint}: ${sanitizeSecretFromText(
        String(parsed.message || 'Unknown error'),
        token
      )}`,
      rawHttp.httpStatus,
      rawHttp.latencyMs
    );
  }

  const { rows, responseShape, envelopeFieldTypes } = extractDapodikRows(parsed);

  const totalReported =
    typeof parsed?.results === 'number'
      ? parsed.results
      : typeof parsed?.total === 'number'
        ? parsed.total
        : Array.isArray(rows)
          ? rows.length
          : null;

  return {
    endpoint: options.endpoint,
    httpStatus: rawHttp.httpStatus,
    connectLatencyMs: rawHttp.connectLatencyMs,
    latencyMs: rawHttp.latencyMs,
    timeoutApplied: {
      connectTimeoutMs,
      responseTimeoutMs
    },
    responseShape,
    envelopeFieldTypes,
    payload: parsed,
    rawRows: rows,
    rawRowCount: rows.length,
    totalReported
  };
}

export interface DapodikPaginatedFetchResult {
  endpoint: AllowedDapodikEndpoint;
  pagesFetched: number;
  totalReported: number | null;
  rows: any[];
  paginationStoppedReason: 'SINGLE_PAGE' | 'TOTAL_REACHED' | 'EMPTY_PAGE' | 'DUPLICATE_PAGE_GUARD' | 'MAX_PAGES_CAP';
  totalLatencyMs: number;
}

function getRowIdentityFingerprint(row: any): string {
  if (!row || typeof row !== 'object') return String(row);
  const candidates = [
    row.peserta_didik_id,
    row.ptk_id,
    row.rombongan_belajar_id,
    row.sekolah_id,
    row.mata_pelajaran_id,
    row.pembelajaran_id,
    row.id
  ];
  for (const c of candidates) {
    if (c !== undefined && c !== null && String(c).trim() !== '') {
      return String(c).trim();
    }
  }
  return JSON.stringify(row).slice(0, 120);
}

/**
 * Fetches all rows from a Dapodik Web Service endpoint with safe start/limit pagination.
 * Protects against Dapodik servers that ignore start/limit (e.g., returning all 5,544 mapel rows on page 1)
 * via totalReported comparison and duplicate first-row fingerprint guard.
 */
export async function fetchAllDapodikRows(
  options: Omit<DapodikFetchOptions, 'start' | 'limit'> & {
    pageSize?: number;
    maxPages?: number;
  }
): Promise<DapodikPaginatedFetchResult> {
  const pageSize = Math.min(1000, Math.max(10, Math.round(options.pageSize ?? 200)));
  const maxPages = Math.min(100, Math.max(1, Math.round(options.maxPages ?? 50)));

  if (options.endpoint === 'getSekolah') {
    const first = await fetchDapodikEndpoint({
      ...options,
      start: undefined,
      limit: undefined
    });
    return {
      endpoint: options.endpoint,
      pagesFetched: 1,
      totalReported: first.totalReported,
      rows: first.rawRows,
      paginationStoppedReason: 'SINGLE_PAGE',
      totalLatencyMs: first.latencyMs
    };
  }

  const allRows: any[] = [];
  const seenFingerprints = new Set<string>();
  let pagesFetched = 0;
  let totalReported: number | null = null;
  let totalLatencyMs = 0;
  let start = 0;
  let stoppedReason: DapodikPaginatedFetchResult['paginationStoppedReason'] = 'MAX_PAGES_CAP';

  for (let page = 0; page < maxPages; page++) {
    const res = await fetchDapodikEndpoint({
      ...options,
      start,
      limit: pageSize
    });
    pagesFetched++;
    totalLatencyMs += res.latencyMs;
    if (res.totalReported !== null) {
      totalReported = res.totalReported;
    }

    if (res.rawRows.length === 0) {
      stoppedReason = pagesFetched === 1 ? 'SINGLE_PAGE' : 'EMPTY_PAGE';
      break;
    }

    // Duplicate-page guard: if server ignored `start` and returned already-seen rows
    const firstFp = getRowIdentityFingerprint(res.rawRows[0]);
    if (page > 0 && seenFingerprints.has(firstFp)) {
      stoppedReason = 'DUPLICATE_PAGE_GUARD';
      break;
    }

    let addedOnThisPage = 0;
    for (const row of res.rawRows) {
      const fp = getRowIdentityFingerprint(row);
      if (!seenFingerprints.has(fp)) {
        seenFingerprints.add(fp);
        allRows.push(row);
        addedOnThisPage++;
      }
    }

    if (addedOnThisPage === 0) {
      stoppedReason = 'DUPLICATE_PAGE_GUARD';
      break;
    }

    // If Dapodik ignored limit and returned all rows (e.g. 5,544 rows >= totalReported or > pageSize)
    if (totalReported !== null && allRows.length >= totalReported) {
      stoppedReason = pagesFetched === 1 ? 'SINGLE_PAGE' : 'TOTAL_REACHED';
      break;
    }
    if (res.rawRows.length < pageSize) {
      stoppedReason = pagesFetched === 1 ? 'SINGLE_PAGE' : 'TOTAL_REACHED';
      break;
    }
    if (res.rawRows.length > pageSize) {
      // Server ignored limit and returned a full dump in one response
      stoppedReason = 'SINGLE_PAGE';
      break;
    }

    start += res.rawRows.length;
  }

  return {
    endpoint: options.endpoint,
    pagesFetched,
    totalReported,
    rows: allRows,
    paginationStoppedReason: stoppedReason,
    totalLatencyMs
  };
}

