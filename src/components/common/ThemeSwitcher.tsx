import React from 'react';
import { Sun, Sunset, Moon } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { ThemeMode } from '../../types';

interface ThemeSwitcherProps {
  compact?: boolean;
  tone?: 'auto' | 'dark-surface';
  className?: string;
}

const THEME_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  shortLabel: string;
  title: string;
  icon: React.ElementType;
}> = [
  { id: 'light', label: 'Light', shortLabel: 'Terang', title: 'Tema Terang (LIGHT)', icon: Sun },
  { id: 'dim', label: 'Dim', shortLabel: 'Redup', title: 'Tema Redup / Abu-abu (DIM)', icon: Sunset },
  { id: 'dark', label: 'Dark', shortLabel: 'Gelap', title: 'Tema Gelap (DARK)', icon: Moon }
];

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  compact = false,
  tone = 'auto',
  className = ''
}) => {
  const { theme, setTheme, savingTheme } = useTheme();

  const containerClass =
    tone === 'dark-surface'
      ? 'bg-slate-900/80 border border-slate-700/80 text-slate-300'
      : 'bg-slate-100 border border-slate-200 text-slate-600';

  return (
    <div
      role="group"
      aria-label="Pilihan Tema Tampilan"
      className={`inline-flex items-center p-0.5 rounded-xl gap-0.5 ${containerClass} ${className}`}
    >
      {THEME_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={savingTheme}
            onClick={() => void setTheme(opt.id)}
            title={opt.title}
            aria-label={opt.title}
            aria-pressed={active}
            data-theme-option={opt.id}
            className={`inline-flex items-center gap-1 rounded-lg font-semibold transition-all cursor-pointer ${
              compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs'
            } ${
              active
                ? 'bg-blue-600 text-white shadow-xs'
                : tone === 'dark-surface'
                  ? 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className={compact ? 'hidden sm:inline' : ''}>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
};
