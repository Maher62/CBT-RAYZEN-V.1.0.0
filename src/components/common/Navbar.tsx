import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import { Badge } from './Badge';
import { ThemeSwitcher } from './ThemeSwitcher';
import { PRODUCT_IDENTITY } from '../../../shared/productIdentity';
import {
  Menu,
  Clock,
  LogOut,
  ChevronDown,
  GraduationCap,
  Info
} from 'lucide-react';

interface NavbarProps {
  onToggleSidebar: () => void;
  onOpenAbout?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onToggleSidebar, onOpenAbout }) => {
  const { user, logout } = useAuth();
  const { applicationName, schoolName, logoUrl } = useAppSettings();
  const [currentTime, setCurrentTime] = useState<string>('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString('id-ID', {
          timeZone: 'Asia/Jakarta',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }) + ' WIB'
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const getRoleVariant = () => {
    switch (user?.roleName) {
      case 'admin':
        return 'primary';
      case 'operator':
        return 'cyan';
      case 'guru':
        return 'info';
      case 'pengawas':
        return 'warning';
      case 'peserta':
        return 'success';
      default:
        return 'neutral';
    }
  };

  return (
    <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between gap-2">
      {/* Left: Mobile Toggle & Brand Indicator */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onToggleSidebar}
          className="lg:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          aria-label="Toggle navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center p-1 overflow-hidden shadow-xs shrink-0">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt="Logo Sekolah"
                className="w-full h-full object-contain"
                onError={(e) => {
                  (e.target as HTMLImageElement).src = '/logo-smk.png';
                }}
              />
            ) : (
              <div className="w-full h-full rounded-lg bg-gradient-to-tr from-blue-700 to-cyan-500 flex items-center justify-center text-white">
                <GraduationCap className="w-4 h-4" />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-black text-slate-900 tracking-tight leading-none truncate">
              {schoolName}
            </h2>
            <p
              className="text-[11px] font-semibold text-cyan-600 tracking-wide uppercase mt-0.5 truncate"
              title={`${applicationName} — ${PRODUCT_IDENTITY.brandName}`}
            >
              {applicationName} &bull; {PRODUCT_IDENTITY.brandName}
            </p>
          </div>
        </div>
      </div>

      {/* Right: Theme Switcher, Server Clock, User Profile */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* Three-Mode Theme Switcher (LIGHT / DIM / DARK) */}
        <ThemeSwitcher compact />

        {/* Real-time Server Clock */}
        <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold font-mono border border-slate-200">
          <Clock className="w-3.5 h-3.5 text-cyan-600" />
          <span>{currentTime || 'Loading...'}</span>
        </div>

        {/* User Profile Dropdown */}
        <div className="relative">
          <button
            onClick={() => setDropdownOpen(!dropdownOpen)}
            className="flex items-center gap-2.5 p-1.5 pl-2.5 rounded-xl hover:bg-slate-100 transition-colors border border-transparent hover:border-slate-200 cursor-pointer"
            aria-expanded={dropdownOpen}
          >
            <div className="text-right hidden sm:block">
              <p className="text-xs font-bold text-slate-800 leading-tight">{user?.fullName}</p>
              <div className="mt-0.5">
                <Badge variant={getRoleVariant()} size="sm">
                  {user?.roleDisplayName}
                </Badge>
              </div>
            </div>
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-slate-800 to-slate-950 text-white flex items-center justify-center font-bold text-xs ring-2 ring-cyan-500/30">
              {user?.fullName?.charAt(0) || 'U'}
            </div>
            <ChevronDown className="w-4 h-4 text-slate-400" />
          </button>

          {dropdownOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setDropdownOpen(false)}
                aria-hidden="true"
              />
              <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-white border border-slate-200 shadow-xl py-2 z-50 animate-in fade-in zoom-in-95 duration-150">
                <div className="px-4 py-2 border-b border-slate-100 sm:hidden">
                  <p className="text-xs font-bold text-slate-800">{user?.fullName}</p>
                  <p className="text-[11px] text-slate-500">{user?.roleDisplayName}</p>
                </div>
                <div className="px-4 py-2 text-[11px] text-slate-500 border-b border-slate-100">
                  <span className="font-semibold text-slate-700">Username:</span> {user?.username}
                </div>
                {onOpenAbout && (
                  <button
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenAbout();
                    }}
                    className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors text-left cursor-pointer"
                  >
                    <Info className="w-4 h-4 text-cyan-600" />
                    <span>Tentang {PRODUCT_IDENTITY.productName}</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    setDropdownOpen(false);
                    logout();
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors text-left cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Keluar Sistem (Logout)</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
