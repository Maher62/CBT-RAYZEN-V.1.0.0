import { getDatabase } from '../db/connection.js';
import {
  PRODUCT_IDENTITY,
  ZENPRO_OFFICIAL_CONTACT,
  ZENPRO_PERMANENT_POPUP_CONTENT,
  ThemeMode,
  isValidThemeMode,
  normalizeThemeMode
} from '../../shared/productIdentity.js';

export const PERMANENT_ADMIN_POPUP_COOLDOWN_MINUTES = ZENPRO_PERMANENT_POPUP_CONTENT.cooldownMinutes;

export interface PermanentZenproPopupPayload {
  eyebrow: string;
  title: string;
  leadStatement: string;
  paragraphs: readonly string[];
  emphasisLine: string;
  reflectionLine: string;
  closingNote: string;
  highlightQuote: string;
  signature: string;
  copyrightNotice: string;
  isPermanent: true;
}

export interface PermanentZenproContactPayload {
  brandName: string;
  officialWebsite: string;
  officialEmail: string;
  officialWhatsapp: string;
  officialWhatsappInternational: string;
  officialWhatsappUrl: string;
  whatsappCtaLabel: string;
  whatsappHelperNote: string;
  donationEnabled: false;
  donationHeadline: string;
  donationDescription: string;
  donationQrisUrl: string;
  donationBankName: string;
  donationAccountNumber: string;
  donationAccountHolder: string;
  isPermanent: true;
  updatedAt: null;
}

export interface AdminPromotionCheckResult {
  shouldShow: boolean;
  reason: 'ELIGIBLE' | 'COOLDOWN_ACTIVE';
  cooldownMinutes: number;
  promotion: PermanentZenproPopupPayload | null;
  contact: {
    brandName: string;
    officialWhatsapp: string;
    officialWhatsappInternational: string;
    officialWhatsappUrl: string;
    whatsappCtaLabel: string;
    whatsappHelperNote: string;
    isPermanent: true;
  };
  lastShownAt: string | null;
  nextEligibleAt: string | null;
  remainingCooldownSeconds: number;
}

// ============================================================================
// 1. PER-USER THEME PREFERENCES (ISOLATED PER ACCOUNT)
// ============================================================================

export function getUserThemePreference(userId: number): ThemeMode {
  const db = getDatabase();
  try {
    const row = db
      .prepare('SELECT theme_preference FROM users WHERE id = ?')
      .get(userId) as { theme_preference?: string | null } | undefined;
    return normalizeThemeMode(row?.theme_preference, 'light');
  } catch {
    return 'light';
  }
}

export function updateUserThemePreference(userId: number, theme: unknown): ThemeMode {
  if (!isValidThemeMode(typeof theme === 'string' ? theme.trim().toLowerCase() : theme)) {
    throw new Error('Tema tidak valid. Pilihan yang didukung hanya: light, dim, atau dark.');
  }
  const normalized = normalizeThemeMode(theme, 'light');
  const db = getDatabase();
  const exists = db.prepare('SELECT id FROM users WHERE id = ?').get(userId) as { id: number } | undefined;
  if (!exists) {
    throw new Error('Akun pengguna tidak ditemukan.');
  }
  db.prepare('UPDATE users SET theme_preference = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
    normalized,
    userId
  );
  return normalized;
}

// ============================================================================
// 2. PERMANENT ADMIN-ONLY ZENPRO IDENTITY POPUP & 60-MINUTE SERVER COOLDOWN
//
// Phase 9.5:
// - Content & WhatsApp contact are 100% immutable and sourced strictly from
//   `shared/productIdentity.ts` (never read from or written to `admin_promotion_settings`
//   or `zenpro_contact_settings`).
// - `admin_promotion_impressions` is used ONLY to enforce the >= 60-minute cooldown
//   per Administrator user across page reloads and navigation.
// ============================================================================

export function getPermanentZenproPopupPayload(): PermanentZenproPopupPayload {
  return {
    eyebrow: ZENPRO_PERMANENT_POPUP_CONTENT.eyebrow,
    title: ZENPRO_PERMANENT_POPUP_CONTENT.title,
    leadStatement: ZENPRO_PERMANENT_POPUP_CONTENT.leadStatement,
    paragraphs: [...ZENPRO_PERMANENT_POPUP_CONTENT.paragraphs],
    emphasisLine: ZENPRO_PERMANENT_POPUP_CONTENT.emphasisLine,
    reflectionLine: ZENPRO_PERMANENT_POPUP_CONTENT.reflectionLine,
    closingNote: ZENPRO_PERMANENT_POPUP_CONTENT.closingNote,
    highlightQuote: ZENPRO_PERMANENT_POPUP_CONTENT.highlightQuote,
    signature: ZENPRO_PERMANENT_POPUP_CONTENT.signature,
    copyrightNotice: ZENPRO_PERMANENT_POPUP_CONTENT.copyrightNotice,
    isPermanent: true
  };
}

export function getPermanentZenproContact(): PermanentZenproContactPayload {
  return {
    brandName: ZENPRO_OFFICIAL_CONTACT.brandName,
    officialWebsite: ZENPRO_OFFICIAL_CONTACT.officialWebsite,
    officialEmail: ZENPRO_OFFICIAL_CONTACT.officialEmail,
    officialWhatsapp: ZENPRO_OFFICIAL_CONTACT.officialWhatsapp,
    officialWhatsappInternational: ZENPRO_OFFICIAL_CONTACT.officialWhatsappInternational,
    officialWhatsappUrl: ZENPRO_OFFICIAL_CONTACT.officialWhatsappUrl,
    whatsappCtaLabel: ZENPRO_OFFICIAL_CONTACT.whatsappCtaLabel,
    whatsappHelperNote: ZENPRO_OFFICIAL_CONTACT.whatsappHelperNote,
    donationEnabled: false,
    donationHeadline: ZENPRO_PERMANENT_POPUP_CONTENT.title,
    donationDescription: ZENPRO_PERMANENT_POPUP_CONTENT.paragraphs.join(' '),
    donationQrisUrl: '',
    donationBankName: '',
    donationAccountNumber: '',
    donationAccountHolder: '',
    isPermanent: true,
    updatedAt: null
  };
}

export function evaluateAdminPromotionForUser(
  adminUserId: number,
  nowMs: number = Date.now()
): AdminPromotionCheckResult {
  const cooldownMinutes = PERMANENT_ADMIN_POPUP_COOLDOWN_MINUTES;
  const contactSummary = {
    brandName: ZENPRO_OFFICIAL_CONTACT.brandName,
    officialWhatsapp: ZENPRO_OFFICIAL_CONTACT.officialWhatsapp,
    officialWhatsappInternational: ZENPRO_OFFICIAL_CONTACT.officialWhatsappInternational,
    officialWhatsappUrl: ZENPRO_OFFICIAL_CONTACT.officialWhatsappUrl,
    whatsappCtaLabel: ZENPRO_OFFICIAL_CONTACT.whatsappCtaLabel,
    whatsappHelperNote: ZENPRO_OFFICIAL_CONTACT.whatsappHelperNote,
    isPermanent: true as const
  };

  const db = getDatabase();
  const impression = db
    .prepare('SELECT last_shown_at FROM admin_promotion_impressions WHERE user_id = ?')
    .get(adminUserId) as { last_shown_at?: string | null } | undefined;

  const cooldownMs = cooldownMinutes * 60 * 1000;
  if (impression?.last_shown_at) {
    const parsedLast = Date.parse(impression.last_shown_at);
    if (!Number.isNaN(parsedLast)) {
      const nextMs = parsedLast + cooldownMs;
      if (nowMs < nextMs) {
        return {
          shouldShow: false,
          reason: 'COOLDOWN_ACTIVE',
          cooldownMinutes,
          promotion: null,
          contact: contactSummary,
          lastShownAt: new Date(parsedLast).toISOString(),
          nextEligibleAt: new Date(nextMs).toISOString(),
          remainingCooldownSeconds: Math.ceil((nextMs - nowMs) / 1000)
        };
      }
    }
  }

  return {
    shouldShow: true,
    reason: 'ELIGIBLE',
    cooldownMinutes,
    promotion: getPermanentZenproPopupPayload(),
    contact: contactSummary,
    lastShownAt: impression?.last_shown_at || null,
    nextEligibleAt: null,
    remainingCooldownSeconds: 0
  };
}

export function recordAdminPromotionImpression(
  adminUserId: number,
  action: 'SHOWN' | 'DISMISSED',
  nowMs: number = Date.now()
): { success: boolean; action: string; recordedAt: string; lastShownAt: string; nextEligibleAt: string } {
  const db = getDatabase();
  const nowIso = new Date(nowMs).toISOString();
  const cooldownMs = PERMANENT_ADMIN_POPUP_COOLDOWN_MINUTES * 60 * 1000;
  const nextEligibleIso = new Date(nowMs + cooldownMs).toISOString();

  const existing = db
    .prepare('SELECT user_id, dismiss_count FROM admin_promotion_impressions WHERE user_id = ?')
    .get(adminUserId) as { user_id: number; dismiss_count: number } | undefined;

  if (!existing) {
    db.prepare(`
      INSERT INTO admin_promotion_impressions (user_id, last_shown_at, last_dismissed_at, dismiss_count, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(adminUserId, nowIso, action === 'DISMISSED' ? nowIso : null, action === 'DISMISSED' ? 1 : 0, nowIso);
  } else if (action === 'DISMISSED') {
    db.prepare(`
      UPDATE admin_promotion_impressions
      SET last_shown_at = ?, last_dismissed_at = ?, dismiss_count = dismiss_count + 1, updated_at = ?
      WHERE user_id = ?
    `).run(nowIso, nowIso, nowIso, adminUserId);
  } else {
    db.prepare(`
      UPDATE admin_promotion_impressions
      SET last_shown_at = ?, updated_at = ?
      WHERE user_id = ?
    `).run(nowIso, nowIso, adminUserId);
  }

  return {
    success: true,
    action,
    recordedAt: nowIso,
    lastShownAt: nowIso,
    nextEligibleAt: nextEligibleIso
  };
}

// ============================================================================
// 3. PUBLIC PRODUCT IDENTITY PAYLOAD (IMMUTABLE SOURCE OF TRUTH)
// ============================================================================

export function getPublicProductIdentityPayload() {
  return {
    ...PRODUCT_IDENTITY,
    permanentMessage: getPermanentZenproPopupPayload(),
    contact: getPermanentZenproContact()
  };
}
