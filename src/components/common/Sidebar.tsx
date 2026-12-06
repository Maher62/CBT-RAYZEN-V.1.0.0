import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/AppSettingsContext';
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  School,
  BookOpen,
  FileQuestion,
  CalendarCheck,
  CalendarDays,
  Activity,
  Award,
  BarChart3,
  Settings,
  Shield,
  Database,
  History,
  LogOut,
  X,
  PlayCircle,
  RotateCcw,
  Link2,
  ChevronDown,
  ChevronRight,
  Layers,
  Clock,
  DoorOpen,
  Shuffle,
  Hash,
  Timer,
  UserCheck,
  KeyRound,
  Megaphone,
  Printer,
  FileSpreadsheet,
  SlidersHorizontal,
  Briefcase,
  FolderKanban,
  ClipboardCheck,
  FileCheck2,
  Wrench,
  Cloud,
  ClipboardList,
  CheckSquare,
  CalendarRange,
  MessageSquareText,
  Target,
  PenLine,
  UserCircle,
  BookMarked,
  Info
} from 'lucide-react';
import { PRODUCT_IDENTITY } from '../../../shared/productIdentity';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeView: string;
  onSelectView: (view: string) => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ElementType;
  roles: string[];
}

interface NavGroup {
  id: string;
  label: string;
  icon: React.ElementType;
  items: NavItem[];
}

const STANDALONE_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['admin', 'operator', 'guru', 'pengawas', 'peserta']
  },
  {
    id: 'student-portal',
    label: 'Ruang Ujian Siswa',
    icon: PlayCircle,
    roles: ['peserta']
  }
];

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'data-umum',
    label: 'DATA UMUM',
    icon: FolderKanban,
    items: [
      { id: 'academic-years', label: 'Tahun Pelajaran', icon: CalendarDays, roles: ['admin', 'operator', 'guru'] },
      { id: 'subjects', label: 'Mata Pelajaran', icon: BookOpen, roles: ['admin', 'operator', 'guru'] },
      { id: 'departments', label: 'Jurusan', icon: Briefcase, roles: ['admin', 'operator'] },
      { id: 'students', label: 'Siswa', icon: Users, roles: ['admin', 'operator'] },
      { id: 'classes', label: 'Kelas / Rombel', icon: School, roles: ['admin', 'operator'] },
      { id: 'extracurriculars', label: 'Ekstrakurikuler', icon: Award, roles: ['admin', 'operator', 'guru'] },
      { id: 'teachers', label: 'Guru', icon: GraduationCap, roles: ['admin', 'operator'] }
    ]
  },
  {
    id: 'data-ujian',
    label: 'DATA UJIAN',
    icon: ClipboardCheck,
    items: [
      { id: 'exam-types', label: 'Jenis Ujian', icon: Layers, roles: ['admin', 'operator', 'pengawas', 'guru'] },
      { id: 'exam-sessions-master', label: 'Sesi', icon: Clock, roles: ['admin', 'operator', 'pengawas'] },
      { id: 'exam-rooms', label: 'Ruang', icon: DoorOpen, roles: ['admin', 'operator', 'pengawas'] },
      { id: 'room-session-allocation', label: 'Atur Ruang / Sesi', icon: Shuffle, roles: ['admin', 'operator', 'pengawas'] },
      { id: 'participant-numbers', label: 'Nomor Peserta', icon: Hash, roles: ['admin', 'operator', 'pengawas'] },
      { id: 'question-banks', label: 'Bank Soal', icon: FileQuestion, roles: ['admin', 'operator', 'guru'] },
      { id: 'exam-schedules', label: 'Jadwal', icon: CalendarCheck, roles: ['admin', 'operator', 'pengawas'] },
      { id: 'teacher-schedules', label: 'Jadwal', icon: CalendarCheck, roles: ['guru'] },
      { id: 'time-allocation', label: 'Alokasi Waktu', icon: Timer, roles: ['admin', 'operator', 'pengawas'] },
      { id: 'supervisors', label: 'Pengawas', icon: UserCheck, roles: ['admin', 'operator'] },
      { id: 'exam-tokens', label: 'Token', icon: KeyRound, roles: ['admin', 'operator', 'pengawas'] },
      { id: 'announcements', label: 'Pengumuman', icon: Megaphone, roles: ['admin', 'operator'] }
    ]
  },
  {
    id: 'pelaksanaan-ujian',
    label: 'PELAKSANAAN UJIAN',
    icon: Activity,
    items: [
      { id: 'print-center', label: 'Cetak', icon: Printer, roles: ['admin', 'operator', 'pengawas'] },
      { id: 'proctor-monitor', label: 'Status Siswa', icon: Activity, roles: ['admin', 'operator', 'pengawas', 'guru'] },
      { id: 'results', label: 'Hasil Ujian', icon: Award, roles: ['admin', 'operator', 'guru'] },
      { id: 'teacher-class-grades', label: 'Nilai Kelas Saya', icon: GraduationCap, roles: ['guru'] },
      { id: 'item-analysis', label: 'Analisis Soal', icon: BarChart3, roles: ['admin', 'operator', 'guru'] },
      { id: 'grade-recap', label: 'Rekap Nilai', icon: FileSpreadsheet, roles: ['admin', 'operator', 'guru'] }
    ]
  },
  {
    id: 'elearning-admin',
    label: 'E-LEARNING',
    icon: BookMarked,
    items: [
      { id: 'elearning-settings', label: 'E-Learning Setting', icon: SlidersHorizontal, roles: ['admin'] },
      { id: 'elearning-monitoring', label: 'Monitoring E-Learning', icon: Activity, roles: ['admin', 'operator'] }
    ]
  },
  {
    id: 'menu-elearning',
    label: 'MENU E-LEARNING',
    icon: BookOpen,
    items: [
      { id: 'el-schedules', label: 'Jadwal Pelajaran', icon: CalendarDays, roles: ['guru', 'admin', 'operator'] },
      { id: 'el-materials', label: 'Materi', icon: BookOpen, roles: ['guru', 'admin', 'operator'] },
      { id: 'el-assignments', label: 'Tugas', icon: ClipboardList, roles: ['guru', 'admin', 'operator'] },
      { id: 'el-calendar', label: 'Jadwal Materi / Tugas', icon: CalendarRange, roles: ['guru', 'admin', 'operator'] },
      { id: 'el-daily-grades', label: 'Nilai Harian', icon: PenLine, roles: ['guru', 'admin', 'operator'] },
      { id: 'el-attendance-daily', label: 'Kehadiran Harian', icon: CheckSquare, roles: ['guru', 'admin', 'operator'] },
      { id: 'el-attendance-monthly', label: 'Kehadiran Bulanan', icon: CalendarCheck, roles: ['guru', 'admin', 'operator'] },
      { id: 'el-assignment-recap', label: 'Rekap Nilai Tugas', icon: FileSpreadsheet, roles: ['guru', 'admin', 'operator'] },
      { id: 'el-teacher-notes', label: 'Catatan Guru', icon: MessageSquareText, roles: ['guru', 'admin', 'operator'] }
    ]
  },
  {
    id: 'penilaian',
    label: 'PENILAIAN',
    icon: Award,
    items: [
      { id: 'penilaian-rapor', label: 'Data Rapor', icon: FileCheck2, roles: ['guru', 'admin', 'operator'] },
      { id: 'penilaian-kkm', label: 'KKM dan Bobot', icon: SlidersHorizontal, roles: ['guru', 'admin', 'operator'] },
      { id: 'penilaian-indikator', label: 'Indikator Nilai', icon: Target, roles: ['guru', 'admin', 'operator'] },
      { id: 'penilaian-input', label: 'Input Nilai', icon: PenLine, roles: ['guru', 'admin', 'operator'] }
    ]
  },
  {
    id: 'elearning-siswa',
    label: 'E-LEARNING SAYA',
    icon: GraduationCap,
    items: [
      { id: 'sel-dashboard', label: 'Dashboard Belajar', icon: LayoutDashboard, roles: ['peserta'] },
      { id: 'sel-schedules', label: 'Jadwal Pelajaran', icon: CalendarDays, roles: ['peserta'] },
      { id: 'sel-materials', label: 'Materi Pembelajaran', icon: BookOpen, roles: ['peserta'] },
      { id: 'sel-assignments', label: 'Tugas Saya', icon: ClipboardList, roles: ['peserta'] },
      { id: 'sel-calendar', label: 'Jadwal Materi & Tugas', icon: CalendarRange, roles: ['peserta'] },
      { id: 'sel-grades', label: 'Nilai Saya', icon: Award, roles: ['peserta'] },
      { id: 'sel-attendance', label: 'Kehadiran Saya', icon: CheckSquare, roles: ['peserta'] },
      { id: 'sel-notes', label: 'Catatan Pembelajaran', icon: MessageSquareText, roles: ['peserta'] },
      { id: 'sel-profile', label: 'Profil Saya', icon: UserCircle, roles: ['peserta'] }
    ]
  },
  {
    id: 'rapor',
    label: 'RAPOR',
    icon: FileCheck2,
    items: [
      { id: 'report-settings', label: 'Setting Rapor', icon: SlidersHorizontal, roles: ['admin', 'operator', 'guru'] }
    ]
  },
  {
    id: 'koneksi-akses',
    label: 'KONEKSI & AKSES',
    icon: Cloud,
    items: [
      { id: 'cloudflare-settings', label: 'Cloudflare Tunnel', icon: Cloud, roles: ['admin'] }
    ]
  },
  {
    id: 'sistem-pengaturan',
    label: 'SISTEM & PENGATURAN',
    icon: Wrench,
    items: [
      { id: 'dapodik-integration', label: 'Integrasi Dapodik', icon: Link2, roles: ['admin', 'operator'] },
      { id: 'user-management', label: 'Manajemen Akun', icon: Shield, roles: ['admin', 'operator'] },
      { id: 'school-settings', label: 'Pengaturan Sekolah', icon: Settings, roles: ['admin'] },
      { id: 'backup-restore', label: 'Backup & Restore', icon: Database, roles: ['admin'] },
      { id: 'system-reset', label: 'Reset Data / Persiapan', icon: RotateCcw, roles: ['admin'] },
      { id: 'audit-logs', label: 'Audit Log & Anti-Cheat', icon: History, roles: ['admin'] },
      { id: 'about-product', label: 'Tentang Aplikasi', icon: Info, roles: ['admin', 'operator', 'guru', 'pengawas', 'peserta'] }
    ]
  }
];

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  activeView,
  onSelectView
}) => {
  const { user, logout } = useAuth();
  const { applicationName, applicationShortName, logoUrl, levelMeta } = useAppSettings();
  const [logoFailed, setLogoFailed] = useState(false);

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    'data-umum': true,
    'data-ujian': false,
    'pelaksanaan-ujian': false,
    'elearning-admin': true,
    'menu-elearning': true,
    penilaian: true,
    'elearning-siswa': true,
    rapor: false,
    'koneksi-akses': false,
    'sistem-pengaturan': false
  });

  useEffect(() => {
    setLogoFailed(false);
  }, [logoUrl]);

  // Automatically expand the group that contains the currently active view
  useEffect(() => {
    const ownerGroup = NAV_GROUPS.find((g) => g.items.some((item) => item.id === activeView));
    if (ownerGroup) {
      setExpandedGroups((prev) => (prev[ownerGroup.id] ? prev : { ...prev, [ownerGroup.id]: true }));
    }
  }, [activeView]);

  const roleName = user?.roleName || '';

  const visibleStandalone = useMemo(
    () => STANDALONE_ITEMS.filter((item) => item.roles.includes(roleName)),
    [roleName]
  );

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items
          .filter((item) => {
            if (!item.roles.includes(roleName)) return false;
            if (item.id === 'departments' && !levelMeta.hasDepartments) return false;
            return true;
          })
          .map((item) =>
            item.id === 'departments'
              ? { ...item, label: levelMeta.departmentShortLabel }
              : item
          )
      })).filter((group) => group.items.length > 0),
    [roleName, levelMeta.hasDepartments, levelMeta.departmentShortLabel]
  );

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-xs lg:hidden print:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-slate-900 border-r border-slate-800 flex flex-col transition-transform duration-300 ease-in-out lg:translate-x-0 print:hidden ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Sidebar Header */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800/80 gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700/80 flex items-center justify-center p-1 overflow-hidden shadow-md shadow-cyan-500/10 shrink-0">
              {logoUrl && !logoFailed ? (
                <img
                  src={logoUrl}
                  alt="Logo"
                  className="w-full h-full object-contain"
                  onError={() => setLogoFailed(true)}
                />
              ) : (
                <div className="w-full h-full rounded bg-gradient-to-tr from-blue-600 to-cyan-500 flex items-center justify-center text-white font-black text-[10px]">
                  {applicationShortName.slice(0, 3).toUpperCase()}
                </div>
              )}
            </div>
            <div className="leading-none min-w-0">
              <span
                className="font-extrabold text-white text-sm tracking-wide block truncate"
                title={applicationName}
              >
                {applicationShortName}
              </span>
              <p className="text-[10px] text-cyan-400/90 font-medium mt-0.5 truncate" title={applicationName}>
                {applicationName}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="lg:hidden text-slate-400 hover:text-white p-1 rounded-lg"
            aria-label="Tutup menu navigasi"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User Profile Card */}
        <div className="p-3.5 mx-3 my-3 rounded-xl bg-slate-800/60 border border-slate-700/60 flex items-center gap-3 shrink-0">
          <div className="w-9 h-9 rounded-lg bg-blue-600/20 border border-blue-500/30 text-blue-400 flex items-center justify-center font-bold text-sm shrink-0">
            {user?.fullName?.charAt(0) || 'U'}
          </div>
          <div className="overflow-hidden">
            <h4 className="text-xs font-bold text-white truncate">{user?.fullName}</h4>
            <p className="text-[11px] font-semibold text-cyan-400 capitalize truncate">{user?.roleDisplayName}</p>
          </div>
        </div>

        {/* Grouped Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 pb-4 space-y-2" aria-label="Navigasi Utama">
          {/* Top standalone links */}
          <div className="space-y-1">
            {visibleStandalone.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelectView(item.id);
                    onClose();
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Collapsible CBT Garuda Groups */}
          {visibleGroups.map((group) => {
            const GroupIcon = group.icon;
            const isExpanded = Boolean(expandedGroups[group.id]);
            const hasActiveChild = group.items.some((i) => i.id === activeView);

            return (
              <div key={group.id} className="pt-2 border-t border-slate-800/70">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isExpanded}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[11px] font-extrabold tracking-wider uppercase transition-colors cursor-pointer ${
                    hasActiveChild
                      ? 'text-cyan-300 bg-slate-800/60'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <GroupIcon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                    <span className="truncate">{group.label}</span>
                  </span>
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
                  )}
                </button>

                {isExpanded && (
                  <div className="mt-1 space-y-0.5 pl-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeView === item.id;
                      return (
                        <button
                          key={item.id}
                          onClick={() => {
                            onSelectView(item.id);
                            onClose();
                          }}
                          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            isActive
                              ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/30'
                              : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
                          }`}
                        >
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer: Brand Identity, About & Logout */}
        <div className="p-3 border-t border-slate-800/80 shrink-0 space-y-2.5">
          <div className="px-2 py-1.5 rounded-lg bg-slate-800/40 border border-slate-800/80 text-[10px] leading-snug">
            <div className="flex items-center justify-between text-slate-300 font-bold">
              <span>{PRODUCT_IDENTITY.productReleaseLabel}</span>
              <span className="text-cyan-400 font-semibold">ZENPRO</span>
            </div>
            <p className="text-slate-400 mt-0.5">{PRODUCT_IDENTITY.brandName}</p>
            <p className="text-slate-500 mt-0.5">{PRODUCT_IDENTITY.copyrightNotice}</p>
          </div>
          <button
            onClick={() => logout()}
            className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:text-rose-300 hover:bg-rose-950/30 border border-rose-900/30 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar Sistem</span>
          </button>
        </div>
      </aside>
    </>
  );
};
