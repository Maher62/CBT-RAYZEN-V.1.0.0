import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { api } from '../services/api';
import { SchoolSettings } from '../types';
import { getEducationLevelMeta, EducationLevelMeta } from '../utils/educationLevels';
import { PRODUCT_IDENTITY } from '../../shared/productIdentity';

export const DEFAULT_APPLICATION_NAME = PRODUCT_IDENTITY.productName;
export const DEFAULT_APPLICATION_SHORT_NAME = PRODUCT_IDENTITY.productShortName;
export const DEFAULT_SCHOOL_NAME = 'Satuan Pendidikan';
export const DEFAULT_FAVICON_URL = '/favicon.svg';

interface AppSettingsContextValue {
  settings: SchoolSettings | null;
  applicationName: string;
  applicationShortName: string;
  schoolName: string;
  logoUrl: string;
  faviconUrl: string;
  educationLevel: string;
  levelMeta: EducationLevelMeta;
  loading: boolean;
  refreshSettings: () => Promise<SchoolSettings | null>;
  applySettings: (updated: SchoolSettings) => void;
}

const defaultLevelMeta = getEducationLevelMeta('SMK');

const AppSettingsContext = createContext<AppSettingsContextValue>({
  settings: null,
  applicationName: DEFAULT_APPLICATION_NAME,
  applicationShortName: DEFAULT_APPLICATION_SHORT_NAME,
  schoolName: DEFAULT_SCHOOL_NAME,
  logoUrl: '/logo-smk.png',
  faviconUrl: DEFAULT_FAVICON_URL,
  educationLevel: 'SMK',
  levelMeta: defaultLevelMeta,
  loading: true,
  refreshSettings: async () => null,
  applySettings: () => {}
});

function inferFaviconType(url: string, mime?: string): string {
  if (mime && mime.startsWith('image/')) return mime;
  const clean = url.split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.ico')) return 'image/x-icon';
  return 'image/svg+xml';
}

function applyFaviconLinkToHead(href: string, mimeType: string) {
  const head = document.head;
  if (!head) return;

  const rels = ['icon', 'shortcut icon'];
  for (const rel of rels) {
    let link = head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement('link');
      link.rel = rel;
      head.appendChild(link);
    }
    link.type = mimeType;
    link.href = href;
  }
}

export const AppSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<SchoolSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSettings = useCallback(async (): Promise<SchoolSettings | null> => {
    try {
      const data = await api.getSchoolSettings();
      setSettings(data);
      return data;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const applySettings = useCallback((updated: SchoolSettings) => {
    setSettings(updated);
    window.dispatchEvent(new CustomEvent('school_settings_updated', { detail: updated }));
  }, []);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  useEffect(() => {
    const handleUpdate = (event: Event) => {
      const detail = (event as CustomEvent<SchoolSettings | undefined>).detail;
      if (detail && typeof detail === 'object') {
        setSettings((prev) => ({ ...(prev || ({} as SchoolSettings)), ...detail }));
      } else {
        void refreshSettings();
      }
    };
    window.addEventListener('school_settings_updated', handleUpdate);
    return () => window.removeEventListener('school_settings_updated', handleUpdate);
  }, [refreshSettings]);

  const applicationName =
    settings?.application_name && settings.application_name.trim()
      ? settings.application_name.trim()
      : DEFAULT_APPLICATION_NAME;
  const applicationShortName =
    settings?.application_short_name && settings.application_short_name.trim()
      ? settings.application_short_name.trim()
      : applicationName.length <= 24
        ? applicationName
        : DEFAULT_APPLICATION_SHORT_NAME;
  const schoolName =
    settings?.school_name && settings.school_name.trim()
      ? settings.school_name.trim()
      : DEFAULT_SCHOOL_NAME;
  const logoUrl = settings?.logo_url || '/logo-smk.png';
  const rawFaviconUrl =
    settings?.favicon_url && settings.favicon_url.trim()
      ? settings.favicon_url.trim()
      : DEFAULT_FAVICON_URL;
  const faviconVersion = settings?.favicon_updated_at || settings?.updated_at || '';
  const faviconUrl = faviconVersion
    ? `${rawFaviconUrl}${rawFaviconUrl.includes('?') ? '&' : '?'}v=${encodeURIComponent(faviconVersion)}`
    : rawFaviconUrl;

  const educationLevel = settings?.education_level || 'SMK';
  const levelMeta = useMemo(
    () => getEducationLevelMeta(educationLevel, settings?.custom_levels_json),
    [educationLevel, settings?.custom_levels_json]
  );

  // Synchronize browser document.title from backend configuration
  useEffect(() => {
    document.title = `${applicationName} - ${schoolName}`;
  }, [applicationName, schoolName]);

  // Synchronize browser tab favicon with cache-busting and automatic fallback to /favicon.svg
  useEffect(() => {
    let cancelled = false;
    const mime = inferFaviconType(rawFaviconUrl, settings?.favicon_mime);

    if (rawFaviconUrl === DEFAULT_FAVICON_URL) {
      applyFaviconLinkToHead(faviconUrl, 'image/svg+xml');
      return;
    }

    // Verify custom favicon loads cleanly; fallback to default if missing/corrupt
    const img = new window.Image();
    img.onload = () => {
      if (!cancelled) {
        applyFaviconLinkToHead(faviconUrl, mime);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        applyFaviconLinkToHead(DEFAULT_FAVICON_URL, 'image/svg+xml');
      }
    };
    img.src = faviconUrl;

    return () => {
      cancelled = true;
    };
  }, [faviconUrl, rawFaviconUrl, settings?.favicon_mime]);

  return (
    <AppSettingsContext.Provider
      value={{
        settings,
        applicationName,
        applicationShortName,
        schoolName,
        logoUrl,
        faviconUrl,
        educationLevel,
        levelMeta,
        loading,
        refreshSettings,
        applySettings
      }}
    >
      {children}
    </AppSettingsContext.Provider>
  );
};

export function useAppSettings(): AppSettingsContextValue {
  return useContext(AppSettingsContext);
}
