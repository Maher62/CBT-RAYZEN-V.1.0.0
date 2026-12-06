import dns from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';
import { getDatabase } from '../db/connection.js';
import { logAuditEvent } from './auditService.js';

export type CloudflareStatusCode = 'UNCONFIGURED' | 'SAVED' | 'REACHABLE' | 'UNREACHABLE';

export interface CloudflareSettingsResponse {
  public_url: string | null;
  status: CloudflareStatusCode;
  status_label: string;
  last_checked_at: string | null;
  last_check_reachable: boolean | null;
  last_check_http_status: number | null;
  last_check_message: string | null;
  notes: string | null;
  updated_at: string | null;
  local_info: {
    port: number;
    localhost_url: string;
    lan_addresses: string[];
    service_status_note: string;
  };
}

function getLocalNetworkAddresses(port: number): string[] {
  const urls: string[] = [];
  try {
    const nets = os.networkInterfaces();
    for (const ifaces of Object.values(nets)) {
      if (!ifaces) continue;
      for (const iface of ifaces) {
        if (iface.family === 'IPv4' && !iface.internal && iface.address) {
          urls.push(`http://${iface.address}:${port}`);
        }
      }
    }
  } catch {
    // ignore OS network interface errors
  }
  return urls.slice(0, 6);
}

/**
 * Checks whether an IPv4 or IPv6 address belongs to loopback, private, link-local,
 * carrier-grade NAT, multicast, or unspecified address spaces (SSRF prevention).
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;

  // Handle IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice(7);
    if (net.isIPv4(v4)) return isPrivateOrReservedIp(v4);
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // unique local
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (normalized.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

/**
 * Strictly validates a public Cloudflare Tunnel URL:
 * - Must be HTTPS only (rejects http:, javascript:, data:, file:, ftp:, etc.)
 * - No embedded credentials (user:pass@)
 * - Valid public domain name (rejects localhost, *.local, *.internal, raw private IPs)
 * - Strips trailing slashes cleanly
 */
export function validateCloudflarePublicUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('URL publik Cloudflare wajib diisi.');
  }
  if (trimmed.length > 255) {
    throw new Error('URL publik maksimal 255 karakter.');
  }
  if (/[\s<>'"`]/.test(trimmed)) {
    throw new Error('URL tidak boleh mengandung spasi atau karakter HTML berbahaya.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format URL tidak valid. Contoh yang benar: https://cbt.sekolahanda.sch.id');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Alamat Cloudflare Tunnel wajib menggunakan protokol HTTPS (https://...).');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL tidak boleh menyertakan kredensial username/password.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.lan')
  ) {
    throw new Error('Domain lokal/internal tidak diperbolehkan sebagai alamat publik Cloudflare Tunnel.');
  }

  if (net.isIP(hostname)) {
    throw new Error('Gunakan nama domain publik (bukan alamat IP mentah), misalnya https://cbt.sekolahanda.sch.id.');
  }

  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname)) {
    throw new Error('Format nama domain publik tidak valid.');
  }

  // Keep origin + optional clean pathname without trailing slash
  const cleanPath = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/+$/, '') : '';
  return `${parsed.origin}${cleanPath}`;
}

function getStatusLabel(status: CloudflareStatusCode): string {
  switch (status) {
    case 'UNCONFIGURED':
      return 'Belum dikonfigurasi';
    case 'SAVED':
      return 'Konfigurasi tersimpan';
    case 'REACHABLE':
      return 'Pemeriksaan koneksi berhasil';
    case 'UNREACHABLE':
      return 'Pemeriksaan koneksi gagal';
    default:
      return 'Belum dikonfigurasi';
  }
}

export function getCloudflareSettings(): CloudflareSettingsResponse {
  const db = getDatabase();
  db.prepare('INSERT OR IGNORE INTO cloudflare_settings (id) VALUES (1)').run();
  const row = db.prepare('SELECT * FROM cloudflare_settings WHERE id = 1').get() as Record<string, any> | undefined;

  const port = parseInt(process.env.PORT || '3000', 10) || 3000;
  const status = (row?.status || 'UNCONFIGURED') as CloudflareStatusCode;

  return {
    public_url: row?.public_url || null,
    status,
    status_label: getStatusLabel(status),
    last_checked_at: row?.last_checked_at || null,
    last_check_reachable:
      row?.last_check_reachable === null || row?.last_check_reachable === undefined
        ? null
        : Number(row.last_check_reachable) === 1,
    last_check_http_status: row?.last_check_http_status ?? null,
    last_check_message: row?.last_check_message || null,
    notes: row?.notes || null,
    updated_at: row?.updated_at || null,
    local_info: {
      port,
      localhost_url: `http://localhost:${port}`,
      lan_addresses: getLocalNetworkAddresses(port),
      service_status_note: 'Status service cloudflared pada OS dikelola oleh administrator server (tidak dieksekusi dari browser).'
    }
  };
}

export function updateCloudflareSettings(
  input: { public_url?: string | null; notes?: string | null },
  userId?: number | null,
  ipAddress?: string
): CloudflareSettingsResponse {
  const db = getDatabase();
  db.prepare('INSERT OR IGNORE INTO cloudflare_settings (id) VALUES (1)').run();
  const prev = getCloudflareSettings();

  const rawUrl = input.public_url !== undefined && input.public_url !== null ? String(input.public_url).trim() : '';
  const notes = input.notes !== undefined && input.notes !== null ? String(input.notes).trim().slice(0, 500) : prev.notes;

  if (!rawUrl) {
    db.prepare(`
      UPDATE cloudflare_settings
      SET public_url = NULL, status = 'UNCONFIGURED', last_checked_at = NULL,
          last_check_reachable = NULL, last_check_http_status = NULL,
          last_check_message = NULL, notes = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = 1
    `).run(notes || null, userId || null);

    logAuditEvent(
      userId || null,
      'CLOUDFLARE_CONFIG_CLEARED',
      'Cloudflare',
      `Menghapus konfigurasi alamat Cloudflare Tunnel sebelumnya (${prev.public_url || '-'})`,
      ipAddress
    );
    return getCloudflareSettings();
  }

  const normalizedUrl = validateCloudflarePublicUrl(rawUrl);

  db.prepare(`
    UPDATE cloudflare_settings
    SET public_url = ?, status = 'SAVED', last_check_message = 'URL tersimpan. Klik Uji Koneksi untuk memeriksa jangkauan HTTPS.',
        notes = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run(normalizedUrl, notes || null, userId || null);

  logAuditEvent(
    userId || null,
    'CLOUDFLARE_CONFIG_UPDATED',
    'Cloudflare',
    `Mengubah alamat publik Cloudflare Tunnel: "${prev.public_url || 'Belum diatur'}" -> "${normalizedUrl}"`,
    ipAddress
  );

  return getCloudflareSettings();
}

export interface CloudflareProbeResult {
  reachable: boolean;
  httpStatus: number | null;
  latencyMs: number | null;
  checkedAt: string;
  message: string;
  settings: CloudflareSettingsResponse;
}

/**
 * Safely tests HTTPS reachability of the configured public Cloudflare URL.
 * - Resolves DNS first and blocks any private/loopback/link-local IP (SSRF protection).
 * - Uses strict timeout (5s) and does not follow unsafe redirects.
 * - Reports honest status without ever fabricating a "connected" result.
 */
export async function testCloudflareConnection(
  candidateUrl?: string,
  userId?: number | null,
  ipAddress?: string
): Promise<CloudflareProbeResult> {
  const current = getCloudflareSettings();
  const targetRaw = candidateUrl && candidateUrl.trim() ? candidateUrl.trim() : current.public_url;
  if (!targetRaw) {
    throw new Error('Alamat Cloudflare Tunnel belum dikonfigurasi.');
  }

  const normalizedUrl = validateCloudflarePublicUrl(targetRaw);
  const parsed = new URL(normalizedUrl);
  const hostname = parsed.hostname;
  const checkedAt = new Date().toISOString();

  // DNS resolution SSRF guard
  let resolvedIps: string[] = [];
  try {
    const records = await dns.lookup(hostname, { all: true });
    resolvedIps = records.map((r) => r.address);
  } catch (dnsErr: unknown) {
    const message = `Domain "${hostname}" gagal diresolusi melalui DNS (${dnsErr instanceof Error ? dnsErr.message : 'ENOTFOUND'}).`;
    saveProbeResult(false, null, message, userId);
    return {
      reachable: false,
      httpStatus: null,
      latencyMs: null,
      checkedAt,
      message,
      settings: getCloudflareSettings()
    };
  }

  if (resolvedIps.length === 0 || resolvedIps.some((ip) => isPrivateOrReservedIp(ip))) {
    throw new Error('Akses ditolak: domain mengarah ke alamat IP lokal/privat yang tidak diizinkan untuk pengujian eksternal.');
  }

  const startMs = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const probeUrl = `${normalizedUrl}/api/health`;
    const res = await fetch(probeUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': 'CBT-ELearning-Cloudflare-Probe/9.2'
      }
    });
    const latencyMs = Date.now() - startMs;
    const ok = res.status >= 200 && res.status < 400;
    const message = ok
      ? `Endpoint publik merespons HTTP ${res.status} dalam ${latencyMs} ms.`
      : `Server merespons HTTP ${res.status} (${res.statusText || 'Error'}) dalam ${latencyMs} ms. Periksa konfigurasi origin Cloudflare Tunnel.`;

    saveProbeResult(ok, res.status, message, userId);
    logAuditEvent(
      userId || null,
      'CLOUDFLARE_TEST_CONNECTION',
      'Cloudflare',
      `Uji koneksi ke ${normalizedUrl}: ${ok ? 'BERHASIL' : 'GAGAL'} (HTTP ${res.status}, ${latencyMs} ms)`,
      ipAddress
    );

    return {
      reachable: ok,
      httpStatus: res.status,
      latencyMs,
      checkedAt,
      message,
      settings: getCloudflareSettings()
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startMs;
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const detail = isAbort ? 'Koneksi timeout (>5 detik)' : err instanceof Error ? err.message : String(err);
    const message = `Tidak dapat menjangkau ${normalizedUrl}: ${detail}. Pastikan tunnel cloudflared aktif dan DNS Cloudflare terarah dengan benar.`;
    saveProbeResult(false, null, message, userId);
    logAuditEvent(
      userId || null,
      'CLOUDFLARE_TEST_CONNECTION',
      'Cloudflare',
      `Uji koneksi ke ${normalizedUrl}: GAGAL (${detail})`,
      ipAddress
    );
    return {
      reachable: false,
      httpStatus: null,
      latencyMs,
      checkedAt,
      message,
      settings: getCloudflareSettings()
    };
  } finally {
    clearTimeout(timeout);
  }
}

function saveProbeResult(reachable: boolean, httpStatus: number | null, message: string, userId?: number | null) {
  const db = getDatabase();
  db.prepare(`
    UPDATE cloudflare_settings
    SET status = ?, last_checked_at = CURRENT_TIMESTAMP, last_check_reachable = ?,
        last_check_http_status = ?, last_check_message = ?, updated_by = COALESCE(?, updated_by)
    WHERE id = 1
  `).run(reachable ? 'REACHABLE' : 'UNREACHABLE', reachable ? 1 : 0, httpStatus, message, userId || null);
}
