import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { ProductIdentityData } from '../../types';
import {
  PRODUCT_IDENTITY,
  ZENPRO_OFFICIAL_CONTACT,
  ZENPRO_PERMANENT_POPUP_CONTENT,
  buildZenproWhatsappUrl
} from '../../../shared/productIdentity';
import { useAppSettings } from '../../context/AppSettingsContext';
import {
  ShieldCheck,
  Award,
  FileText,
  MessageCircle,
  HeartHandshake,
  Building2,
  Lock,
  CheckCircle2,
  ExternalLink,
  Scale,
  Server
} from 'lucide-react';

export const AboutProductView: React.FC = () => {
  const { schoolName, settings } = useAppSettings();
  const [identity, setIdentity] = useState<ProductIdentityData | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getProductIdentity()
      .then((data) => {
        if (active) setIdentity(data);
      })
      .catch(() => {
        // Fallback smoothly to immutable centralized constants
      });
    return () => {
      active = false;
    };
  }, []);

  const info = identity || {
    ...PRODUCT_IDENTITY,
    permanentMessage: ZENPRO_PERMANENT_POPUP_CONTENT,
    contact: {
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
      isPermanent: true as const,
      updatedAt: null
    }
  };

  // Official ZENPRO identity, message, and WhatsApp are strictly permanent constants
  const permanentMessage = ZENPRO_PERMANENT_POPUP_CONTENT;
  const whatsappDisplay = ZENPRO_OFFICIAL_CONTACT.officialWhatsapp;
  const whatsappUrl =
    ZENPRO_OFFICIAL_CONTACT.officialWhatsappUrl ||
    buildZenproWhatsappUrl(whatsappDisplay) ||
    '';
  const hasValidWhatsapp = Boolean(whatsappDisplay && whatsappUrl && whatsappUrl.startsWith('https://wa.me/'));
  const licenseVersionLabel = info.licenseVersion || PRODUCT_IDENTITY.licenseVersion;

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title={`Tentang ${info.productName}`}
        subtitle={`${info.productReleaseLabel} — ${info.brandName} • Informasi produk, lisensi resmi v${licenseVersionLabel}, hak cipta, misi pendidikan, dan kontak resmi`}
        breadcrumb={['Sistem', 'Tentang Aplikasi']}
      />

      {/* Official Hero Identity Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 p-6 sm:p-8 text-white">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-slate-900 border border-cyan-400/30 p-2 flex items-center justify-center shadow-lg shrink-0">
                <img src="/favicon.svg" alt="CBT RAYZEN" className="w-full h-full object-contain" />
              </div>
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-cyan-300">
                  {info.brandName}
                </p>
                <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white mt-0.5">
                  {info.productName}
                </h2>
                <p className="text-xs sm:text-sm text-slate-300 mt-1">{info.productCategory}</p>
              </div>
            </div>
            <div className="flex flex-col sm:items-end gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/30 text-cyan-200 font-mono font-bold">
                <Server className="w-3.5 h-3.5" />
                <span>{info.productReleaseLabel}</span>
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                Internal Engine Build: v{info.internalVersion}
              </span>
            </div>
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Pencipta &amp; Pemegang Hak Cipta
            </span>
            <p className="text-sm font-extrabold text-slate-900 mt-1">{info.creator}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">{info.copyrightNotice}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Identitas Merek Produk
            </span>
            <p className="text-sm font-extrabold text-slate-900 mt-1">{info.brandName}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">{info.brandTagline}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Lisensi Resmi
            </span>
            <p className="text-sm font-extrabold text-slate-900 mt-1">
              {info.licenseName} v{licenseVersionLabel}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">Custom Proprietary Educational License (2026)</p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
              Profil Sekolah Aktif
            </span>
            <p className="text-sm font-extrabold text-slate-900 mt-1 truncate" title={schoolName}>
              {schoolName}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
              NPSN: {settings?.npsn || '-'}
            </p>
          </div>
        </div>
      </div>

      {/* License & Integrity Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* License Summary Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Scale className="w-4 h-4 text-blue-600" />
              <span>{info.licenseName} v{licenseVersionLabel} (2026)</span>
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px]">
              NON-OSI PROPRIETARY
            </span>
          </div>

          <p className="text-slate-600 leading-relaxed">{info.licenseSummary}</p>

          <ul className="space-y-2 text-slate-700">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>
                <strong>Penggunaan Pendidikan, Yayasan &amp; Modifikasi Internal:</strong> Sekolah dan yayasan pendidikan diizinkan memasang di server internal (produksi, backup, staging, dev), menunjuk teknisi IT, dan menyesuaikan kode untuk kebutuhan internal dengan tetap mempertahankan hak cipta asli <em>Maher Zen / ZENPRO for Education</em>.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                <strong>Pembatasan Komersial &amp; Redistribusi:</strong> Dilarang memperjualbelikan ulang, menyewakan, mengemas ulang (<em>white-label</em>), mengoperasikan SaaS komersial bagi pihak ketiga, atau meredistribusikan salinan/modifikasi ke luar tanpa izin tertulis Maher Zen.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <FileText className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span>
                <strong>Dokumentasi Lengkap &amp; Pihak Ketiga:</strong> Lihat <code className="font-mono font-semibold">LICENSE</code>, <code className="font-mono font-semibold">COPYRIGHT</code>, <code className="font-mono font-semibold">docs/ZENPRO_EDUCATION_LICENSE.md</code>, serta inventaris dependensi pihak ketiga pada <code className="font-mono font-semibold">docs/THIRD_PARTY_LICENSES.md</code>.
              </span>
            </li>
          </ul>

          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] leading-relaxed">
            <strong>Catatan Hukum:</strong> Lisensi Version {licenseVersionLabel} (2026) ini merupakan kebijakan lisensi produk pendidikan dan <strong>belum ditinjau atau disahkan oleh konsultan hukum</strong>. Peninjauan oleh konsultan hukum disarankan sebelum perjanjian komersial formal atau penegakan hukum.
          </div>
        </div>

        {/* Integrity & Lineage Card */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Integritas Rilis &amp; Pemisahan Data Sekolah</span>
            </h3>
            <span className="font-mono text-[11px] text-slate-500">v{info.productVersion}</span>
          </div>

          <div className="space-y-3 text-slate-700 leading-relaxed">
            <p>
              <strong>{info.productReleaseLabel}</strong> merupakan evolusi identitas resmi dari baseline aplikasi internal <strong>{info.legacyProductName} v{info.legacyBaselineVersion}</strong> menuju produk pendidikan independen di bawah merek <strong>{info.brandName}</strong>.
            </p>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-slate-800">
                <Building2 className="w-4 h-4 text-cyan-600" />
                <span>Pemisahan Hak Cipta Aplikasi &amp; Data Sekolah (UU PDP)</span>
              </div>
              <p className="text-[11px] text-slate-600">
                Hak cipta kode asli aplikasi dimiliki oleh <strong>{info.copyrightHolder}</strong> ({info.copyrightNotice}). Profil sekolah ({schoolName}, NPSN {settings?.npsn || '-'}) serta seluruh data siswa, GTK, bank soal, jawaban, nilai, dan dokumen sekolah tetap berada dalam kendali dan tanggung jawab lembaga pengguna dengan memperhatikan <strong>UU Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP)</strong>.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-slate-800">
                <Award className="w-4 h-4 text-indigo-600" />
                <span>Verifikasi Rilis Resmi</span>
              </div>
              <p className="text-[11px] text-slate-600">
                Gunakan daftar checksum SHA-256 resmi (<code className="font-mono">SHA256SUMS.txt</code> &amp; <code className="font-mono">docs/RELEASE_INTEGRITY.md</code>) untuk memastikan distribusi yang dijalankan asli dan bebas modifikasi tidak sah.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Permanent Educational Mission, Voluntary Donation & Official ZENPRO Contact */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Educational Mission & Voluntary Donation Card */}
        <div
          className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs"
          data-testid="about-zenpro-mission-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <HeartHandshake className="w-4 h-4 text-blue-600" />
              <span>{permanentMessage.title}</span>
            </h3>
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
              100% SUKARELA
            </span>
          </div>

          <p className="text-sm font-bold text-slate-900 leading-snug">
            {permanentMessage.leadStatement}
          </p>

          <div className="space-y-2.5 text-slate-700 leading-relaxed">
            {permanentMessage.paragraphs.map((paragraph, idx) => (
              <p key={idx}>{paragraph}</p>
            ))}
          </div>

          <div className="space-y-1.5 pt-0.5">
            <p className="font-semibold text-slate-900 leading-relaxed">{permanentMessage.emphasisLine}</p>
            <p className="italic text-slate-600 leading-relaxed">{permanentMessage.reflectionLine}</p>
          </div>

          <blockquote className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-slate-800 leading-relaxed">
            <p className="font-semibold">
              &ldquo;{permanentMessage.highlightQuote}&rdquo;
            </p>
          </blockquote>

          <p className="text-[11px] text-slate-500">
            {permanentMessage.closingNote} &mdash; <strong className="text-slate-700">{permanentMessage.signature}</strong>
          </p>
        </div>

        {/* Permanent Official ZENPRO Contact Card */}
        <div
          className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4 text-xs flex flex-col justify-between"
          data-testid="about-zenpro-contact-card"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-600" />
                <span>KONTAK RESMI ZENPRO</span>
              </h3>
              <span className="text-[11px] text-slate-500">{info.brandName}</span>
            </div>

            {hasValidWhatsapp && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    {info.brandName}
                  </p>
                  <p
                    className="text-base font-extrabold text-slate-900 font-mono mt-1"
                    data-testid="about-whatsapp-number"
                  >
                    WhatsApp: {whatsappDisplay}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-1.5 leading-relaxed">
                    {ZENPRO_OFFICIAL_CONTACT.whatsappHelperNote}
                  </p>
                </div>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="about-whatsapp-link"
                  className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs transition-colors"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>{ZENPRO_OFFICIAL_CONTACT.whatsappCtaLabel}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-90" />
                </a>
              </div>
            )}

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-[11px] text-slate-600 leading-relaxed">
              <p className="font-bold text-slate-800">Komitmen Layanan &amp; Hak Penggunaan</p>
              <p>
                Seluruh sekolah dan institusi pendidikan berhak menggunakan fitur <strong>{info.productReleaseLabel}</strong> secara penuh sesuai ketentuan <strong>{info.licenseName} v{licenseVersionLabel}</strong>. Tidak ada penguncian fitur, tidak ada nominal donasi minimum, dan tidak ada kewajiban pembayaran untuk menggunakan aplikasi ini.
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span>Identitas resmi permanen &bull; {info.brandName}</span>
            <span className="font-semibold text-slate-700">{info.copyrightNotice}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
