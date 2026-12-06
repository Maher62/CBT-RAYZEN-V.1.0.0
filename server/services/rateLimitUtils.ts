/**
 * Bounded in-memory sliding-window rate limiter (Phase 10.1F Security Hardening).
 *
 * Design notes:
 * - Single-process in-memory tracker suitable for single-instance SQLite deployments
 *   (multi-instance deployments would require a shared store such as Redis).
 * - Enforces both TTL window expiry and a hard upper bound on tracked keys (LRU/FIFO
 *   eviction after expired-entry pruning) so randomized usernames/keys cannot cause
 *   unbounded Map memory growth.
 */
export class BoundedSlidingWindowLimiter {
  private readonly store = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxAttempts: number;
  private readonly maxKeys: number;

  constructor(options: { windowMs: number; maxAttempts: number; maxKeys?: number }) {
    this.windowMs = Math.max(1000, options.windowMs);
    this.maxAttempts = Math.max(1, options.maxAttempts);
    this.maxKeys = Math.max(100, options.maxKeys ?? 10_000);
  }

  public isLimited(key: string, now: number = Date.now()): boolean {
    const timestamps = this.store.get(key);
    if (!timestamps) return false;
    const active = timestamps.filter((t) => now - t < this.windowMs);
    if (active.length === 0) {
      this.store.delete(key);
      return false;
    }
    this.store.set(key, active);
    return active.length >= this.maxAttempts;
  }

  public recordFailure(key: string, now: number = Date.now()): number {
    const existing = this.store.get(key);
    const active = existing ? existing.filter((t) => now - t < this.windowMs) : [];
    active.push(now);

    if (!this.store.has(key) && this.store.size >= this.maxKeys) {
      this.prune(now);
      // If still at capacity after pruning expired entries, evict oldest inserted keys
      while (this.store.size >= this.maxKeys) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey === undefined) break;
        this.store.delete(oldestKey);
      }
    }

    // Refresh insertion order for LRU eviction behavior
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, active);
    return active.length;
  }

  public reset(key: string): void {
    this.store.delete(key);
  }

  public prune(now: number = Date.now()): number {
    let removed = 0;
    for (const [k, timestamps] of this.store.entries()) {
      const active = timestamps.filter((t) => now - t < this.windowMs);
      if (active.length === 0) {
        this.store.delete(k);
        removed++;
      } else if (active.length !== timestamps.length) {
        this.store.set(k, active);
      }
    }
    return removed;
  }

  public size(): number {
    return this.store.size;
  }

  public clear(): void {
    this.store.clear();
  }
}

export function isHttpsRequest(req: {
  secure?: boolean;
  headers?: Record<string, string | string[] | undefined>;
}): boolean {
  if (req.secure) return true;
  const rawProto = req.headers?.['x-forwarded-proto'];
  const protoValue = Array.isArray(rawProto) ? rawProto[0] : rawProto;
  if (typeof protoValue === 'string') {
    const firstProto = protoValue.split(',')[0].trim().toLowerCase();
    if (firstProto === 'https') return true;
  }
  return false;
}

export const APPROVED_PREVIEW_FRAME_ANCESTORS = Object.freeze([
  'https://aistudio.google.com',
  'https://makersuite.google.com'
] as const);

const APPROVED_PREVIEW_ORIGIN_SET: ReadonlySet<string> = new Set<string>(
  APPROVED_PREVIEW_FRAME_ANCESTORS
);

/**
 * Matches the structural Google AI Studio Cloud Run Preview hostname pattern
 * for this project's region (`asia-southeast1.run.app`) without hardcoding
 * instance-specific IDs or project numbers.
 */
const AI_STUDIO_PREVIEW_HOST_PATTERN =
  /^ais-(?:dev|pre)-[a-z0-9]{16,40}-[0-9]{6,20}\.asia-southeast1\.run\.app$/;

const UNSAFE_CSP_INPUT_PATTERN = /[;\r\n\0'"]/;
const VALID_HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

function parseStrictHttpsOrigin(candidate: string): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed !== candidate) return null;
  if (UNSAFE_CSP_INPUT_PATTERN.test(trimmed)) return null;
  if (/[\s*,\\]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username !== '' || parsed.password !== '') return null;
  if (parsed.pathname !== '/' || parsed.search !== '' || parsed.hash !== '') return null;
  if (!VALID_HOSTNAME_PATTERN.test(parsed.hostname)) return null;

  // Exact canonical origin match rejects trailing slashes, paths, queries,
  // fragments, credentials, redundant ports, and non-canonical casing.
  if (trimmed !== parsed.origin) return null;

  return parsed.origin;
}

/**
 * Validates and deduplicates additional CSP `frame-ancestors` origins.
 *
 * Security guarantees:
 * - Requires canonical `https://` origin with no path, trailing slash, query,
 *   fragment, credentials, wildcard, semicolon, quotes, or whitespace.
 * - Fails closed (`[]`) if a raw string contains CSP injection delimiters (`;`, CR/LF, quotes).
 * - When `approvedOrigins` is supplied, only origins in that exact allowlist pass.
 */
export function sanitizeFrameAncestors(
  rawOrigins?: string | readonly string[] | null,
  options?: { approvedOrigins?: ReadonlySet<string> }
): string[] {
  if (rawOrigins === undefined || rawOrigins === null) return [];

  let tokens: string[];
  if (typeof rawOrigins === 'string') {
    const trimmed = rawOrigins.trim();
    if (!trimmed) return [];
    if (UNSAFE_CSP_INPUT_PATTERN.test(trimmed)) {
      return [];
    }
    tokens = trimmed.split(/[\s,]+/).filter(Boolean);
  } else if (Array.isArray(rawOrigins)) {
    tokens = rawOrigins.filter((item): item is string => typeof item === 'string');
  } else {
    return [];
  }

  const deduped = new Set<string>();
  for (const token of tokens) {
    const validOrigin = parseStrictHttpsOrigin(token);
    if (!validOrigin) continue;
    if (options?.approvedOrigins && !options.approvedOrigins.has(validOrigin)) {
      continue;
    }
    deduped.add(validOrigin);
  }

  return Array.from(deduped);
}

/**
 * Verifies whether the server is running inside a non-production Google AI Studio
 * Preview environment matching the expected `asia-southeast1.run.app` hostname structure.
 * Never returns true when `NODE_ENV === 'production'`.
 */
export function isVerifiedAiStudioPreviewEnvironment(env: {
  nodeEnv?: string;
  appUrl?: string;
}): boolean {
  const normalizedNodeEnv = (env.nodeEnv || '').trim().toLowerCase();
  if (normalizedNodeEnv === 'production') {
    return false;
  }

  const rawAppUrl = (env.appUrl || '').trim();
  if (!rawAppUrl) {
    return false;
  }

  const validOrigin = parseStrictHttpsOrigin(rawAppUrl);
  if (!validOrigin) {
    return false;
  }

  const parsed = new URL(validOrigin);
  if (parsed.port !== '') {
    return false;
  }

  return AI_STUDIO_PREVIEW_HOST_PATTERN.test(parsed.hostname);
}

export function buildContentSecurityPolicy(
  isProduction: boolean,
  extraFrameAncestors?: string | readonly string[]
): string {
  if (isProduction) {
    // Production ALWAYS enforces `frame-ancestors 'self'` regardless of extraFrameAncestors
    return [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; ');
  }

  const safeAncestors = sanitizeFrameAncestors(extraFrameAncestors);
  const frameAncestorsDirective =
    safeAncestors.length > 0
      ? `frame-ancestors 'self' ${safeAncestors.join(' ')}`
      : "frame-ancestors 'self'";

  // Dev mode allows Vite inline scripts and local dev transport
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' ws: wss:",
    frameAncestorsDirective,
    "base-uri 'self'",
    "form-action 'self'"
  ].join('; ');
}

export interface FramingSecurityPolicy {
  mode: 'production' | 'local_dev' | 'ai_studio_preview';
  isProduction: boolean;
  additionalFrameAncestors: string[];
  cspHeader: string;
  xFrameOptionsHeader: 'SAMEORIGIN' | null;
}

/**
 * Resolves the effective application framing policy (CSP + X-Frame-Options):
 * - Production: always `frame-ancestors 'self'` + `X-Frame-Options: SAMEORIGIN`
 *   (ignores both `APP_URL` and `CSP_FRAME_ANCESTORS`).
 * - Verified AI Studio Preview (`NODE_ENV !== 'production'` + verified `APP_URL`):
 *   allows only `https://aistudio.google.com` and `https://makersuite.google.com`
 *   (or a strictly validated subset via `CSP_FRAME_ANCESTORS`; invalid values fail closed),
 *   and omits `X-Frame-Options` so cross-origin Preview framing is not blocked.
 * - Ordinary local development: always `frame-ancestors 'self'` + `X-Frame-Options: SAMEORIGIN`
 *   (ignores `CSP_FRAME_ANCESTORS` so ordinary dev servers cannot be opened for embedding).
 */
export function resolveFramingSecurityPolicy(env?: {
  nodeEnv?: string;
  appUrl?: string;
  cspFrameAncestors?: string;
}): FramingSecurityPolicy {
  const nodeEnv = (env?.nodeEnv ?? '').trim().toLowerCase();
  const isProduction = nodeEnv === 'production';

  if (isProduction) {
    return {
      mode: 'production',
      isProduction: true,
      additionalFrameAncestors: [],
      cspHeader: buildContentSecurityPolicy(true),
      xFrameOptionsHeader: 'SAMEORIGIN'
    };
  }

  const isPreview = isVerifiedAiStudioPreviewEnvironment({
    nodeEnv: env?.nodeEnv,
    appUrl: env?.appUrl
  });

  if (!isPreview) {
    return {
      mode: 'local_dev',
      isProduction: false,
      additionalFrameAncestors: [],
      cspHeader: buildContentSecurityPolicy(false),
      xFrameOptionsHeader: 'SAMEORIGIN'
    };
  }

  const rawConfigured = (env?.cspFrameAncestors ?? '').trim();
  let approvedAncestors: string[];

  if (rawConfigured.length > 0) {
    // Fail closed if the configured value contains injection characters or any invalid/unapproved token
    if (UNSAFE_CSP_INPUT_PATTERN.test(rawConfigured)) {
      approvedAncestors = [];
    } else {
      const rawTokens = rawConfigured.split(/[\s,]+/).filter(Boolean);
      const validated = sanitizeFrameAncestors(rawTokens, {
        approvedOrigins: APPROVED_PREVIEW_ORIGIN_SET
      });
      const allTokensApproved =
        rawTokens.length > 0 &&
        rawTokens.every((token) => {
          const origin = parseStrictHttpsOrigin(token);
          return origin !== null && APPROVED_PREVIEW_ORIGIN_SET.has(origin);
        });
      approvedAncestors = allTokensApproved ? validated : [];
    }
  } else {
    approvedAncestors = [...APPROVED_PREVIEW_FRAME_ANCESTORS];
  }

  if (approvedAncestors.length === 0) {
    return {
      mode: 'ai_studio_preview',
      isProduction: false,
      additionalFrameAncestors: [],
      cspHeader: buildContentSecurityPolicy(false),
      xFrameOptionsHeader: 'SAMEORIGIN'
    };
  }

  return {
    mode: 'ai_studio_preview',
    isProduction: false,
    additionalFrameAncestors: approvedAncestors,
    cspHeader: buildContentSecurityPolicy(false, approvedAncestors),
    xFrameOptionsHeader: null
  };
}

