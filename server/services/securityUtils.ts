/**
 * Phase 9.1 Security Utilities
 * - Spreadsheet Formula Injection neutralization (Excel / CSV exports)
 * - Server-side rich-text HTML sanitization (question stimulus, text, discussions)
 */

const FORMULA_TRIGGER_REGEX = /^[\s]*[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/XLSX injection) by prefixing
 * strings beginning with '=', '+', '-', '@', tab, or CR with a single quote.
 * Pure finite numbers and empty values are preserved cleanly.
 */
export function sanitizeSpreadsheetCell(value: unknown): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  const str = String(value);
  if (FORMULA_TRIGGER_REGEX.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Sanitizes every cell in an exported spreadsheet row object.
 */
export function sanitizeSpreadsheetRow<T extends Record<string, unknown>>(row: T): Record<string, string | number> {
  const safe: Record<string, string | number> = {};
  for (const [key, val] of Object.entries(row)) {
    safe[key] = sanitizeSpreadsheetCell(val);
  }
  return safe;
}

/**
 * Server-side rich HTML sanitizer for educational question text/stimulus/discussion.
 * Preserves safe formatting, tables, math sub/sup, and benign images while stripping
 * executable tags, inline event handlers, and dangerous URL schemes.
 */
export function sanitizeRichHtmlServer(input: string | null | undefined): string | null {
  if (input === null || input === undefined) return null;
  let html = String(input);
  if (!html.trim()) return html;

  // 1. Strip dangerous container elements completely (including inner body)
  html = html.replace(
    /<\s*(script|iframe|object|embed|applet|style|link|meta|base|form|input|button|textarea|select|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ''
  );
  // Strip self-closing / unclosed dangerous tags
  html = html.replace(
    /<\s*\/?\s*(script|iframe|object|embed|applet|style|link|meta|base|form|input|button|textarea|select|svg)[^>]*>/gi,
    ''
  );

  // 2. Strip inline event handler attributes (onClick, onerror, onload, etc.)
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // 3. Neutralize dangerous URI schemes in href/src/action/formaction attributes
  html = html.replace(
    /\s+(href|src|xlink:href|action|formaction)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, attr: string, dVal?: string, sVal?: string, uVal?: string) => {
      const rawVal = (dVal ?? sVal ?? uVal ?? '').trim();
      const normalized = rawVal.replace(/[\u0000-\u001F\s]+/g, '').toLowerCase();
      if (
        normalized.startsWith('javascript:') ||
        normalized.startsWith('vbscript:') ||
        (normalized.startsWith('data:') && !normalized.startsWith('data:image/'))
      ) {
        return ` ${attr}=""`;
      }
      return match;
    }
  );

  // 4. Neutralize srcdoc attributes
  html = html.replace(/\s+srcdoc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  return html;
}
