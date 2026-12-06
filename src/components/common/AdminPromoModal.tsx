import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  PRODUCT_IDENTITY,
  ZENPRO_OFFICIAL_CONTACT,
  ZENPRO_PERMANENT_POPUP_CONTENT,
  buildZenproWhatsappUrl
} from '../../../shared/productIdentity';
import { ExternalLink, HeartHandshake, X, ShieldCheck, MessageCircle, GraduationCap } from 'lucide-react';

interface AdminPromoModalProps {
  activeView: string;
  isCriticalContext?: boolean;
}

const CRITICAL_VIEWS = new Set([
  'system-reset',
  'backup-restore',
  'dapodik-integration',
  'live-proctoring',
  'proctoring',
  'student-exam-portal'
]);

/**
 * Permanent Admin-Only ZENPRO for Education Identity & Voluntary Support Modal.
 *
 * Phase 9.5 Guarantees:
 * - Content, mission statement, and official WhatsApp contact are sourced strictly
 *   from immutable constants in `shared/productIdentity.ts` (never editable by school Admins).
 * - Strictly Admin-only (client guard + server `requireRoles(['admin'])`).
 * - Server-enforced >= 60-minute cooldown across page reloads and navigation.
 * - Never interrupts exams, autosave, or critical administrative dialogs.
 */
export const AdminPromoModal: React.FC<AdminPromoModalProps> = ({
  activeView,
  isCriticalContext = false
}) => {
  const { user } = useAuth();
  const [cooldownMinutes, setCooldownMinutes] = useState<number>(
    ZENPRO_PERMANENT_POPUP_CONTENT.cooldownMinutes
  );
  const [isOpen, setIsOpen] = useState(false);
  const checkedForUserRef = useRef<number | null>(null);

  useEffect(() => {
    // Strictly Admin-only guard on client (mirrors server requireRoles(['admin']))
    if (!user || user.roleName !== 'admin') {
      setIsOpen(false);
      checkedForUserRef.current = null;
      return;
    }

    // Do not interrupt critical Admin or active exam operations
    if (isCriticalContext || CRITICAL_VIEWS.has(activeView)) {
      return;
    }

    // Check only once per Admin login session so menu navigation never re-triggers the popup
    if (checkedForUserRef.current === user.userId) {
      return;
    }
    checkedForUserRef.current = user.userId;

    let cancelled = false;
    api
      .getActiveAdminPromotion()
      .then((res) => {
        if (cancelled) return;
        if (res.shouldShow) {
          setCooldownMinutes(Math.max(60, res.cooldownMinutes || 60));
          setIsOpen(true);
          // Immediately persist impression timestamp on server to enforce >= 60-minute cooldown across reloads
          void api.ackAdminPromotion('SHOWN').catch(() => {});
        }
      })
      .catch(() => {
        // Silent failure: never block Admin dashboard workflow
      });

    return () => {
      cancelled = true;
    };
  }, [user, activeView, isCriticalContext]);

  const handleClose = () => {
    setIsOpen(false);
    void api.ackAdminPromotion('DISMISSED').catch(() => {});
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  // Hard guard: never render anything for non-admin accounts
  if (!user || user.roleName !== 'admin' || !isOpen) {
    return null;
  }

  const content = ZENPRO_PERMANENT_POPUP_CONTENT;
  const whatsappDisplay = ZENPRO_OFFICIAL_CONTACT.officialWhatsapp;
  const whatsappUrl =
    ZENPRO_OFFICIAL_CONTACT.officialWhatsappUrl ||
    buildZenproWhatsappUrl(whatsappDisplay) ||
    '';
  const hasValidWhatsapp = Boolean(whatsappDisplay && whatsappUrl && whatsappUrl.startsWith('https://wa.me/'));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/65 backdrop-blur-xs print:hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="zenpro-permanent-modal-title"
      data-testid="admin-promo-modal"
    >
      <div className="relative w-full max-w-xl max-h-[90vh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Fixed Accent Header */}
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 px-5 py-4 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-cyan-300">
                {content.eyebrow}
              </p>
              <h3
                id="zenpro-permanent-modal-title"
                className="text-sm sm:text-base font-extrabold text-white leading-snug"
              >
                {content.title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup informasi ZENPRO"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Editorial Body */}
        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto text-[12.5px] leading-relaxed text-slate-700">
          <p className="text-sm font-bold text-slate-900 leading-snug">
            {content.leadStatement}
          </p>

          <div className="space-y-2">
            {content.paragraphs.map((paragraph, index) => (
              <p key={index} className="text-slate-700">
                {paragraph}
              </p>
            ))}
          </div>

          <div className="space-y-1.5 pt-0.5">
            <p className="font-semibold text-slate-900">{content.emphasisLine}</p>
            <p className="italic text-slate-600">{content.reflectionLine}</p>
            <p className="text-slate-700">{content.closingNote}</p>
          </div>

          {/* Highlighted Mission Closing Quote */}
          <blockquote
            className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-slate-800"
            data-testid="zenpro-mission-highlight"
          >
            <div className="flex items-start gap-2.5">
              <HeartHandshake className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <p className="text-xs font-semibold leading-relaxed text-slate-800">
                &ldquo;{content.highlightQuote}&rdquo;
              </p>
            </div>
          </blockquote>

          {/* Permanent Official ZENPRO WhatsApp Contact */}
          {hasValidWhatsapp && (
            <div
              className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2"
              data-testid="admin-promo-whatsapp-section"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                    Kontak Resmi &bull; {PRODUCT_IDENTITY.brandName}
                  </p>
                  <p className="text-sm font-bold text-slate-900 font-mono mt-0.5">
                    WhatsApp: {whatsappDisplay}
                  </p>
                </div>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="admin-promo-whatsapp-link"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors shrink-0"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>{ZENPRO_OFFICIAL_CONTACT.whatsappCtaLabel}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-90" />
                </a>
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                {ZENPRO_OFFICIAL_CONTACT.whatsappHelperNote}
              </p>
            </div>
          )}

          {/* Signature & Permanent Admin-Only Policy Footnote */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-500">
            <div>
              <p className="font-bold text-slate-800">{content.signature}</p>
              <p>{content.copyrightNotice}</p>
            </div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Khusus Administrator &bull; Maks. 1&times;/{cooldownMinutes} menit</span>
            </div>
          </div>
        </div>

        {/* Fixed Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] font-medium text-slate-500">
            {PRODUCT_IDENTITY.productReleaseLabel} &bull; Donasi 100% Sukarela
          </span>
          <button
            type="button"
            onClick={handleClose}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
