import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { ThemeMode } from '../types';
import { useAuth } from './AuthContext';
import { api } from '../services/api';
import { isValidThemeMode, normalizeThemeMode } from '../../shared/productIdentity';

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (nextTheme: ThemeMode) => Promise<void>;
  savingTheme: boolean;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'light',
  setTheme: async () => {},
  savingTheme: false
});

const LOGIN_THEME_KEY = 'rayzen_login_theme';
const userThemeStorageKey = (userId: number) => `rayzen_theme_user_${userId}`;

function readStoredTheme(key: string): ThemeMode | null {
  try {
    const raw = localStorage.getItem(key);
    return isValidThemeMode(raw) ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredTheme(key: string, value: ThemeMode): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / privacy mode issues
  }
}

function applyThemeToDocument(theme: ThemeMode): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme === 'light' ? 'light' : 'dark';
  if (theme === 'dark') {
    root.classList.add('dark');
    root.classList.remove('dim');
  } else if (theme === 'dim') {
    root.classList.add('dim');
    root.classList.remove('dark');
  } else {
    root.classList.remove('dark', 'dim');
  }
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isLoading } = useAuth();
  const [theme, setThemeState] = useState<ThemeMode>(() => readStoredTheme(LOGIN_THEME_KEY) || 'light');
  const [savingTheme, setSavingTheme] = useState(false);

  // Sync active theme whenever authenticated user changes (strict per-account isolation)
  useEffect(() => {
    if (isLoading) return;

    if (!user) {
      const loginTheme = readStoredTheme(LOGIN_THEME_KEY) || 'light';
      setThemeState(loginTheme);
      applyThemeToDocument(loginTheme);
      return;
    }

    // Prioritize server-persisted user preference first, then user-scoped local cache, else light
    const serverPref = isValidThemeMode(user.themePreference) ? user.themePreference : null;
    const cachedPref = readStoredTheme(userThemeStorageKey(user.userId));
    const initialTheme: ThemeMode = serverPref || cachedPref || 'light';

    setThemeState(initialTheme);
    applyThemeToDocument(initialTheme);
    writeStoredTheme(userThemeStorageKey(user.userId), initialTheme);

    let cancelled = false;
    api
      .getThemePreference()
      .then((res) => {
        if (cancelled) return;
        const resolved = normalizeThemeMode(res?.theme);
        setThemeState(resolved);
        applyThemeToDocument(resolved);
        writeStoredTheme(userThemeStorageKey(user.userId), resolved);
      })
      .catch(() => {
        // Keep current preference if offline
      });

    return () => {
      cancelled = true;
    };
  }, [user?.userId, user?.themePreference, isLoading]);

  // Apply immediately on every state update
  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  const setTheme = useCallback(
    async (nextTheme: ThemeMode) => {
      const normalized = normalizeThemeMode(nextTheme);
      setThemeState(normalized);
      applyThemeToDocument(normalized);

      if (!user) {
        writeStoredTheme(LOGIN_THEME_KEY, normalized);
        return;
      }

      writeStoredTheme(userThemeStorageKey(user.userId), normalized);
      setSavingTheme(true);
      try {
        const res = await api.updateThemePreference(normalized);
        const confirmed = normalizeThemeMode(res?.theme);
        setThemeState(confirmed);
        applyThemeToDocument(confirmed);
        writeStoredTheme(userThemeStorageKey(user.userId), confirmed);
      } catch {
        // Keep optimistic UI selection and local user cache
      } finally {
        setSavingTheme(false);
      }
    },
    [user]
  );

  return (
    <ThemeContext.Provider value={{ theme, setTheme, savingTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
