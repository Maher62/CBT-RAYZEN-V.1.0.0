/**
 * Official Centralized & Permanent Product Identity Configuration
 * CBT RAYZEN — by ZENPRO for Education
 *
 * Phase 9.5 Architecture:
 * All official brand names, release versions, creator attribution,
 * copyright notices, licensing metadata, permanent official WhatsApp
 * contact, and permanent voluntary donation/mission messaging live here
 * as the SINGLE IMMUTABLE SOURCE OF TRUTH for both server and client.
 *
 * Neither school Administrators nor runtime database tables can modify
 * these official ZENPRO identity constants.
 *
 * Note: School profile fields (school_name, npsn, address, headmaster,
 * logo_url, Dapodik data) remain completely separate and configurable per
 * school in `school_settings`.
 */

export const OFFICIAL_ZENPRO_WHATSAPP_LOCAL = '0895327630045';
export const OFFICIAL_ZENPRO_WHATSAPP_INTERNATIONAL = '62895327630045';
export const OFFICIAL_ZENPRO_WHATSAPP_MESSAGE =
  'Halo ZENPRO, saya ingin bertanya mengenai aplikasi CBT RAYZEN.';

// Backward-compatible aliases pointing to the permanent constants
export const DEFAULT_ZENPRO_WHATSAPP_NUMBER = OFFICIAL_ZENPRO_WHATSAPP_LOCAL;
export const DEFAULT_ZENPRO_WHATSAPP_MESSAGE = OFFICIAL_ZENPRO_WHATSAPP_MESSAGE;

export const PRODUCT_IDENTITY = Object.freeze({
  productName: 'CBT RAYZEN',
  productShortName: 'CBT RAYZEN',
  brandName: 'ZENPRO for Education',
  brandTagline: 'Teknologi Asesmen & Pembelajaran Independen untuk Pendidikan Indonesia',
  productFullTitle: 'CBT RAYZEN — by ZENPRO for Education',
  productCategory: 'Professional Computer Based Test Platform',
  productTagline: 'Platform Computer Based Test (CBT), E-Learning & Penilaian Sekolah',
  creator: 'Maher Zen',
  copyrightHolder: 'Maher Zen',
  copyrightYear: 2026,
  copyrightNotice: '© 2026 Maher Zen. All Rights Reserved.',
  productVersion: '1.0.0',
  productReleaseLabel: 'CBT RAYZEN v1.0.0',
  internalVersion: '9.3.0',
  releaseChannel: 'Official Education Edition',
  legacyProductName: 'CBT TKA SMK PROFESSIONAL',
  legacyBaselineVersion: '9.2.0',
  licenseName: 'ZENPRO EDUCATION LICENSE',
  licenseVersion: '1.1',
  licenseDisplay: 'ZENPRO Education License — Version 1.1 (2026)',
  licenseType: 'Custom Proprietary Educational License (Non-OSI)',
  licenseSummary:
    'Lisensi pendidikan proprietary khusus Version 1.1 (2026) — bukan Open Source OSI, bukan MIT/Apache/GPL/BSD. Sekolah dan yayasan pendidikan diizinkan memasang, memodifikasi secara internal, menunjuk teknisi IT, dan membuat backup internal dengan tetap mempertahankan hak cipta Maher Zen; penjualan ulang komersial, SaaS pihak ketiga, dan redistribusi tanpa izin tertulis dilarang.',
  distributionModel:
    'Public GitHub Repository · Educational Use & Internal Customization Permitted · Commercial Resale & Unauthorized Redistribution Restricted',
  voluntaryDonationNotice:
    'Donasi bersifat sepenuhnya sukarela, tanpa kewajiban, tanpa nominal minimum, dan tanpa perbedaan layanan bagi sekolah yang berdonasi maupun yang tidak.',
  legalReviewDisclaimer:
    'Lisensi Version 1.1 (2026) ini merupakan kebijakan lisensi produk pendidikan awal dan belum ditinjau atau disahkan oleh konsultan hukum. Disarankan peninjauan oleh konsultan hukum sebelum perjanjian komersial resmi atau penegakan hukum formal.',
  repositoryLabel: 'GitHub Public Distribution (ZENPRO for Education)'
});

export type ProductIdentity = typeof PRODUCT_IDENTITY;
export type ThemeMode = 'light' | 'dim' | 'dark';

export const ALLOWED_THEMES: readonly ThemeMode[] = ['light', 'dim', 'dark'] as const;

export function isValidThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (value === 'light' || value === 'dim' || value === 'dark');
}

export function normalizeThemeMode(value: unknown, fallback: ThemeMode = 'light'): ThemeMode {
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'light' || lower === 'dim' || lower === 'dark') {
      return lower;
    }
  }
  return fallback;
}

export interface NormalizedWhatsappContact {
  display: string;
  international: string;
}

/**
 * Pure validator & normalizer for local Indonesian (08...) and international (+62... / 62... / E.164)
 * WhatsApp numbers. Preserves a clean display string while producing digits-only international format
 * suitable for official https://wa.me/<number> links.
 *
 * Returns null if empty or invalid.
 */
export function normalizeWhatsappNumber(input: unknown): NormalizedWhatsappContact | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Allow only digits, optional leading '+', spaces, hyphens, parentheses
  if (!/^\+?[0-9\s()-]{8,30}$/.test(trimmed)) {
    return null;
  }

  // Reject misplaced '+' after index 0
  if (trimmed.indexOf('+', 1) !== -1) {
    return null;
  }

  const hasLeadingPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length < 9 || digitsOnly.length > 15) {
    return null;
  }

  let international = digitsOnly;
  if (!hasLeadingPlus && digitsOnly.startsWith('0')) {
    // Indonesian local format (e.g. 0895327630045 -> 62895327630045)
    if (digitsOnly.length < 10 || digitsOnly.startsWith('00')) {
      return null;
    }
    international = `62${digitsOnly.slice(1)}`;
  }

  if (international.length < 9 || international.length > 15 || !/^[1-9][0-9]{8,14}$/.test(international)) {
    return null;
  }

  const display = trimmed.replace(/\s+/g, ' ');
  return { display, international };
}

/**
 * Builds a safe official https://wa.me/ URL with pre-filled inquiry message.
 * Returns null when the phone number is empty or invalid so UI never renders broken links.
 */
export function buildZenproWhatsappUrl(
  rawNumber: unknown,
  message: string = OFFICIAL_ZENPRO_WHATSAPP_MESSAGE
): string | null {
  const normalized = normalizeWhatsappNumber(rawNumber);
  if (!normalized) return null;
  const cleanMsg = String(message || OFFICIAL_ZENPRO_WHATSAPP_MESSAGE).trim();
  const base = `https://wa.me/${normalized.international}`;
  return cleanMsg ? `${base}?text=${encodeURIComponent(cleanMsg)}` : base;
}

const COMPUTED_OFFICIAL_WHATSAPP = normalizeWhatsappNumber(OFFICIAL_ZENPRO_WHATSAPP_LOCAL);
const COMPUTED_OFFICIAL_WHATSAPP_URL =
  buildZenproWhatsappUrl(OFFICIAL_ZENPRO_WHATSAPP_LOCAL, OFFICIAL_ZENPRO_WHATSAPP_MESSAGE) || '';

export const OFFICIAL_ZENPRO_WHATSAPP_URL = COMPUTED_OFFICIAL_WHATSAPP_URL;

/**
 * Permanent, immutable official ZENPRO contact details (read-only across app).
 */
export const ZENPRO_OFFICIAL_CONTACT = Object.freeze({
  brandName: PRODUCT_IDENTITY.brandName,
  officialWebsite: '',
  officialEmail: '',
  officialWhatsapp: COMPUTED_OFFICIAL_WHATSAPP ? COMPUTED_OFFICIAL_WHATSAPP.display : '',
  officialWhatsappInternational: COMPUTED_OFFICIAL_WHATSAPP ? COMPUTED_OFFICIAL_WHATSAPP.international : '',
  officialWhatsappUrl: COMPUTED_OFFICIAL_WHATSAPP_URL,
  whatsappCtaLabel: 'Hubungi ZENPRO via WhatsApp',
  whatsappHelperNote:
    'Kontak WhatsApp merupakan sarana komunikasi resmi untuk pertanyaan, dukungan teknis, dan kerja sama pendidikan — bukan syarat untuk berdonasi.',
  isPermanent: true
});

/**
 * Permanent, immutable ZENPRO identity, educational mission, and voluntary donation message.
 * Displayed on the Admin-only modal (60-minute cooldown) and on the About Application page.
 */
export const ZENPRO_PERMANENT_POPUP_CONTENT = Object.freeze({
  eyebrow: 'ZENPRO FOR EDUCATION',
  title: 'Berbagi Kebaikan, Menguatkan Pendidikan',
  leadStatement: 'Pendidikan yang baik seharusnya dapat dijangkau oleh siapa saja.',
  paragraphs: Object.freeze([
    'CBT RAYZEN hadir sebagai bagian dari ikhtiar kecil kami untuk membantu sekolah mendapatkan akses teknologi pendidikan yang bermanfaat, praktis, dan terjangkau.',
    'Kami percaya, ilmu yang bermanfaat tidak hanya diukur dari seberapa besar keuntungan yang dihasilkan, tetapi juga dari seberapa banyak orang yang dapat merasakan manfaatnya.',
    'Jika aplikasi ini membantu kegiatan pendidikan di sekolah Anda, dan Anda berkenan mendukung keberlanjutannya, kami membuka kesempatan untuk memberikan donasi secara sukarela.',
    'Tidak ada kewajiban, tidak ada nominal minimum, dan tidak ada perbedaan layanan bagi yang berdonasi maupun yang tidak.'
  ]),
  emphasisLine:
    'Sekecil apa pun kebaikan yang diberikan, semoga menjadi bagian dari manfaat yang lebih besar bagi dunia pendidikan.',
  reflectionLine:
    'Karena terkadang, sesuatu yang kita berikan dengan ikhlas dapat menjadi jalan kebaikan yang manfaatnya terus mengalir.',
  closingNote: 'Terima kasih telah menjadi bagian dari perjalanan ini.',
  highlightQuote:
    'Kami tidak ingin teknologi pendidikan hanya menjadi milik mereka yang mampu membayar mahal. Kami ingin teknologi ini juga membawa manfaat bagi mereka yang membutuhkan.',
  signature: 'ZENPRO for Education',
  copyrightNotice: PRODUCT_IDENTITY.copyrightNotice,
  cooldownMinutes: 60,
  isPermanent: true
});
