import React, { useState, useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppSettingsProvider, useAppSettings } from './context/AppSettingsContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { LoginView } from './views/LoginView';
import { SetupWizardView } from './views/SetupWizardView';
import { ForcePasswordChangeScreen } from './components/auth/ForcePasswordChangeScreen';
import { Navbar } from './components/common/Navbar';
import { Sidebar } from './components/common/Sidebar';
import { AdminPromoModal } from './components/common/AdminPromoModal';
import { api } from './services/api';
import { PRODUCT_IDENTITY } from '../shared/productIdentity';

// Dashboards
import { AdminDashboard } from './views/dashboards/AdminDashboard';
import { OperatorDashboard } from './views/dashboards/OperatorDashboard';
import { TeacherDashboard } from './views/dashboards/TeacherDashboard';
import { ProctorDashboard } from './views/dashboards/ProctorDashboard';
import { StudentDashboard } from './views/dashboards/StudentDashboard';

// Existing Module Views
import { StudentsView } from './views/modules/StudentsView';
import { ClassesView } from './views/modules/ClassesView';
import { SubjectsView } from './views/modules/SubjectsView';
import { QuestionBanksView } from './views/modules/QuestionBanksView';
import { QuestionBankWorkspaceView } from './views/modules/QuestionBankWorkspaceView';
import { ExamSchedulesView } from './views/modules/ExamSchedulesView';
import { ProctorMonitorView } from './views/modules/ProctorMonitorView';
import { ResultsView } from './views/modules/ResultsView';
import { ItemAnalysisView } from './views/modules/ItemAnalysisView';
import { SchoolSettingsView } from './views/modules/SchoolSettingsView';
import { UsersView } from './views/modules/UsersView';
import { BackupRestoreView } from './views/modules/BackupRestoreView';
import { TeachersSupervisorsView } from './views/modules/TeachersSupervisorsView';
import { TeacherSchedulesView } from './views/modules/TeacherSchedulesView';
import { SystemResetView } from './views/modules/SystemResetView';
import { AuditLogsView } from './views/modules/AuditLogsView';
import { StudentExamPortalView } from './views/modules/StudentExamPortalView';
import { DapodikIntegrationView } from './views/modules/DapodikIntegrationView';

// Phase 9 Module Views
import { AcademicYearsView } from './views/modules/AcademicYearsView';
import { ExtracurricularsView } from './views/modules/ExtracurricularsView';
import { ExamTypesView } from './views/modules/ExamTypesView';
import { ExamSessionsMasterView } from './views/modules/ExamSessionsMasterView';
import { ExamRoomsView } from './views/modules/ExamRoomsView';
import { RoomSessionAllocationView } from './views/modules/RoomSessionAllocationView';
import { ParticipantNumbersView } from './views/modules/ParticipantNumbersView';
import { TimeAllocationView } from './views/modules/TimeAllocationView';
import { ExamTokensView } from './views/modules/ExamTokensView';
import { AnnouncementsView } from './views/modules/AnnouncementsView';
import { PrintCenterView } from './views/modules/PrintCenterView';
import { GradeRecapView } from './views/modules/GradeRecapView';
import { ReportSettingsView } from './views/modules/ReportSettingsView';
import { TeacherClassGradesView } from './views/modules/TeacherClassGradesView';

// Phase 9.2 E-Learning, Assessment & Cloudflare Views
import { CloudflareSettingsView } from './views/modules/CloudflareSettingsView';
import { ElearningAdminView } from './views/elearning/ElearningAdminView';
import { TeacherSchedulesAndCalendarView } from './views/elearning/TeacherSchedulesAndCalendarView';
import { TeacherMaterialsView } from './views/elearning/TeacherMaterialsView';
import { TeacherAssignmentsView } from './views/elearning/TeacherAssignmentsView';
import { TeacherAttendanceAndNotesView } from './views/elearning/TeacherAttendanceAndNotesView';
import { AssessmentHubView } from './views/elearning/AssessmentHubView';
import { StudentElearningView } from './views/elearning/StudentElearningView';

// Phase 9.3 / 9.5 CBT RAYZEN Identity View
import { AboutProductView } from './views/modules/AboutProductView';

import { Loader2 } from 'lucide-react';

function parseWorkspaceBankId(pathname: string): number | null {
  const match = pathname.match(/^\/(?:guru\/)?bank-soal\/kelola\/(\d+)\/?$/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

const WORKSPACE_ALLOWED_ROLES = new Set(['admin', 'operator', 'guru']);

const VIEW_ROLE_ACCESS: Record<string, string[]> = {
  dashboard: ['admin', 'operator', 'guru', 'pengawas', 'peserta'],
  'student-portal': ['peserta'],
  'academic-years': ['admin', 'operator', 'guru'],
  subjects: ['admin', 'operator', 'guru'],
  departments: ['admin', 'operator'],
  students: ['admin', 'operator'],
  classes: ['admin', 'operator'],
  extracurriculars: ['admin', 'operator', 'guru'],
  teachers: ['admin', 'operator'],
  'exam-types': ['admin', 'operator', 'pengawas', 'guru'],
  'exam-sessions-master': ['admin', 'operator', 'pengawas'],
  'exam-rooms': ['admin', 'operator', 'pengawas'],
  'room-session-allocation': ['admin', 'operator', 'pengawas'],
  'participant-numbers': ['admin', 'operator', 'pengawas'],
  'question-banks': ['admin', 'operator', 'guru'],
  'exam-schedules': ['admin', 'operator', 'pengawas'],
  'teacher-schedules': ['guru'],
  'time-allocation': ['admin', 'operator', 'pengawas'],
  supervisors: ['admin', 'operator'],
  'exam-tokens': ['admin', 'operator', 'pengawas'],
  announcements: ['admin', 'operator'],
  'print-center': ['admin', 'operator', 'pengawas'],
  'proctor-monitor': ['admin', 'operator', 'pengawas', 'guru'],
  results: ['admin', 'operator', 'guru'],
  'teacher-class-grades': ['guru'],
  'item-analysis': ['admin', 'operator', 'guru'],
  'grade-recap': ['admin', 'operator', 'guru'],
  'report-settings': ['admin', 'operator', 'guru'],
  'dapodik-integration': ['admin', 'operator'],
  'user-management': ['admin', 'operator'],
  'school-settings': ['admin'],
  'backup-restore': ['admin'],
  'system-reset': ['admin'],
  'audit-logs': ['admin'],
  // Phase 9.2 Views
  'cloudflare-settings': ['admin'],
  'elearning-settings': ['admin'],
  'elearning-monitoring': ['admin', 'operator'],
  'el-schedules': ['guru', 'admin', 'operator'],
  'el-materials': ['guru', 'admin', 'operator'],
  'el-assignments': ['guru', 'admin', 'operator'],
  'el-calendar': ['guru', 'admin', 'operator'],
  'el-daily-grades': ['guru', 'admin', 'operator'],
  'el-attendance-daily': ['guru', 'admin', 'operator'],
  'el-attendance-monthly': ['guru', 'admin', 'operator'],
  'el-assignment-recap': ['guru', 'admin', 'operator'],
  'el-teacher-notes': ['guru', 'admin', 'operator'],
  'penilaian-rapor': ['guru', 'admin', 'operator'],
  'penilaian-kkm': ['guru', 'admin', 'operator'],
  'penilaian-indikator': ['guru', 'admin', 'operator'],
  'penilaian-input': ['guru', 'admin', 'operator'],
  'sel-dashboard': ['peserta'],
  'sel-schedules': ['peserta'],
  'sel-materials': ['peserta'],
  'sel-assignments': ['peserta'],
  'sel-calendar': ['peserta'],
  'sel-grades': ['peserta'],
  'sel-attendance': ['peserta'],
  'sel-notes': ['peserta'],
  'sel-profile': ['peserta'],
  // Phase 9.3 / 9.5 Views
  'about-product': ['admin', 'operator', 'guru', 'pengawas', 'peserta']
};

const MainApp: React.FC = () => {
  const { user, isLoading } = useAuth();
  const { applicationName, schoolName, refreshSettings } = useAppSettings();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [setupChecking, setSetupChecking] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [setupVersion, setSetupVersion] = useState<string>(PRODUCT_IDENTITY.internalVersion);
  const [workspaceBankId, setWorkspaceBankId] = useState<number | null>(() =>
    parseWorkspaceBankId(window.location.pathname)
  );
  const [activeView, setActiveView] = useState(() =>
    parseWorkspaceBankId(window.location.pathname) ? 'question-banks' : 'dashboard'
  );
  const prevUserIdRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;
    api
      .getSetupStatus()
      .then((res) => {
        if (!mounted) return;
        setSetupRequired(Boolean(res.setupRequired));
        if (res.appVersion) setSetupVersion(res.appVersion);
      })
      .catch(() => {
        if (mounted) setSetupRequired(false);
      })
      .finally(() => {
        if (mounted) setSetupChecking(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Sync browser Back/Forward buttons with workspace URL
  useEffect(() => {
    const handlePopState = () => {
      const nextBankId = parseWorkspaceBankId(window.location.pathname);
      setWorkspaceBankId(nextBankId);
      if (nextBankId !== null) {
        setActiveView('question-banks');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Preserve workspace route on initial auth load for authorized roles; reset on user switch
  useEffect(() => {
    if (!user) {
      prevUserIdRef.current = null;
      return;
    }

    if (prevUserIdRef.current !== user.userId) {
      prevUserIdRef.current = user.userId;
      const urlBankId = parseWorkspaceBankId(window.location.pathname);
      if (urlBankId !== null && WORKSPACE_ALLOWED_ROLES.has(user.roleName)) {
        setWorkspaceBankId(urlBankId);
        setActiveView('question-banks');
      } else {
        setWorkspaceBankId(null);
        let hasActiveCbtSession = false;
        if (user.roleName === 'peserta') {
          try {
            hasActiveCbtSession = Boolean(sessionStorage.getItem(`tka_active_cbt_${user.userId}`));
          } catch {
            hasActiveCbtSession = false;
          }
        }
        setActiveView(hasActiveCbtSession ? 'student-portal' : 'dashboard');
        if (urlBankId !== null) {
          window.history.replaceState({}, '', '/');
        }
      }
    }
  }, [user]);

  const handleOpenWorkspace = (bankId: number) => {
    setWorkspaceBankId(bankId);
    setActiveView('question-banks');
    window.history.pushState({}, '', `/guru/bank-soal/kelola/${bankId}`);
  };

  const handleBackFromWorkspace = () => {
    setWorkspaceBankId(null);
    setActiveView('question-banks');
    window.history.pushState({}, '', '/');
  };

  const handleSelectView = (view: string) => {
    if (workspaceBankId !== null) {
      setWorkspaceBankId(null);
      window.history.pushState({}, '', '/');
    }
    setActiveView(view);
  };

  if (isLoading || setupChecking) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white">
        <Loader2 className="w-10 h-10 text-cyan-400 animate-spin mb-3" />
        <h2 className="text-sm font-bold tracking-wide">Memuat {applicationName}...</h2>
        <p className="text-xs text-slate-400 mt-1">{schoolName}</p>
      </div>
    );
  }

  if (setupRequired) {
    return (
      <SetupWizardView
        appVersion={setupVersion}
        onCompleted={async () => {
          setSetupRequired(false);
          await refreshSettings();
        }}
      />
    );
  }

  if (!user) {
    return <LoginView />;
  }

  if (user.mustChangePassword) {
    return <ForcePasswordChangeScreen />;
  }

  // Dedicated full-width Teacher/Admin Question Bank Workspace
  if (workspaceBankId !== null && WORKSPACE_ALLOWED_ROLES.has(user.roleName)) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
        <QuestionBankWorkspaceView
          bankId={workspaceBankId}
          onBack={handleBackFromWorkspace}
        />
      </div>
    );
  }

  // Render role-based dashboard
  const renderDashboard = () => {
    switch (user.roleName) {
      case 'admin':
        return <AdminDashboard onNavigate={handleSelectView} />;
      case 'operator':
        return <OperatorDashboard onNavigate={handleSelectView} />;
      case 'guru':
        return <TeacherDashboard onNavigate={handleSelectView} onOpenWorkspace={handleOpenWorkspace} />;
      case 'pengawas':
        return <ProctorDashboard onNavigate={handleSelectView} />;
      case 'peserta':
        return <StudentDashboard onNavigate={handleSelectView} />;
      default:
        return <AdminDashboard onNavigate={handleSelectView} />;
    }
  };

  // Enforce view-level RBAC guard (mirrors backend requireRoles)
  const canAccessView = (viewId: string): boolean => {
    const allowed = VIEW_ROLE_ACCESS[viewId];
    return Boolean(allowed && allowed.includes(user.roleName));
  };

  // Render active view component
  const renderContent = () => {
    if (!canAccessView(activeView)) {
      return renderDashboard();
    }

    switch (activeView) {
      case 'dashboard':
        return renderDashboard();
      case 'student-portal':
        return <StudentExamPortalView />;
      // DATA UMUM
      case 'academic-years':
        return <AcademicYearsView />;
      case 'subjects':
        return <SubjectsView />;
      case 'departments':
        return <ClassesView defaultTab="departments" />;
      case 'students':
        return <StudentsView />;
      case 'classes':
        return <ClassesView defaultTab="classes" />;
      case 'extracurriculars':
        return <ExtracurricularsView />;
      case 'teachers':
        return <TeachersSupervisorsView defaultTab="teachers" />;
      // DATA UJIAN
      case 'exam-types':
        return <ExamTypesView />;
      case 'exam-sessions-master':
        return <ExamSessionsMasterView />;
      case 'exam-rooms':
        return <ExamRoomsView />;
      case 'room-session-allocation':
        return <RoomSessionAllocationView />;
      case 'participant-numbers':
        return <ParticipantNumbersView />;
      case 'question-banks':
        return <QuestionBanksView onOpenWorkspace={handleOpenWorkspace} />;
      case 'exam-schedules':
        return <ExamSchedulesView />;
      case 'teacher-schedules':
        return <TeacherSchedulesView />;
      case 'time-allocation':
        return <TimeAllocationView />;
      case 'supervisors':
        return <TeachersSupervisorsView defaultTab="supervisors" />;
      case 'exam-tokens':
        return <ExamTokensView />;
      case 'announcements':
        return <AnnouncementsView />;
      // PELAKSANAAN UJIAN
      case 'print-center':
        return <PrintCenterView />;
      case 'proctor-monitor':
        return <ProctorMonitorView />;
      case 'results':
        return <ResultsView />;
      case 'teacher-class-grades':
        return <TeacherClassGradesView />;
      case 'item-analysis':
        return <ItemAnalysisView />;
      case 'grade-recap':
        return <GradeRecapView />;
      // RAPOR
      case 'report-settings':
        return <ReportSettingsView />;
      // SISTEM & PENGATURAN
      case 'dapodik-integration':
        return <DapodikIntegrationView />;
      case 'user-management':
        return <UsersView />;
      case 'school-settings':
        return <SchoolSettingsView />;
      case 'backup-restore':
        return <BackupRestoreView />;
      case 'system-reset':
        return <SystemResetView />;
      case 'audit-logs':
        return <AuditLogsView />;
      // PHASE 9.2: CLOUDFLARE & E-LEARNING ADMIN
      case 'cloudflare-settings':
        return <CloudflareSettingsView />;
      case 'elearning-settings':
        return <ElearningAdminView mode="settings" />;
      case 'elearning-monitoring':
        return <ElearningAdminView mode="monitoring" />;
      // PHASE 9.2: MENU E-LEARNING (GURU / ADMIN / OPERATOR)
      case 'el-schedules':
        return <TeacherSchedulesAndCalendarView mode="schedules" />;
      case 'el-materials':
        return <TeacherMaterialsView />;
      case 'el-assignments':
        return <TeacherAssignmentsView mode="assignments" />;
      case 'el-calendar':
        return <TeacherSchedulesAndCalendarView mode="calendar" />;
      case 'el-daily-grades':
        return <AssessmentHubView mode="daily-grades" />;
      case 'el-attendance-daily':
        return <TeacherAttendanceAndNotesView mode="daily" />;
      case 'el-attendance-monthly':
        return <TeacherAttendanceAndNotesView mode="monthly" />;
      case 'el-assignment-recap':
        return <TeacherAssignmentsView mode="recap" />;
      case 'el-teacher-notes':
        return <TeacherAttendanceAndNotesView mode="notes" />;
      // PHASE 9.2: PENILAIAN & DATA RAPOR
      case 'penilaian-rapor':
        return <AssessmentHubView mode="rapor" />;
      case 'penilaian-kkm':
        return <AssessmentHubView mode="kkm" />;
      case 'penilaian-indikator':
        return <AssessmentHubView mode="indicators" />;
      case 'penilaian-input':
        return <AssessmentHubView mode="input" />;
      // PHASE 9.2: E-LEARNING SAYA (PESERTA)
      case 'sel-dashboard':
        return <StudentElearningView section="dashboard" onNavigate={handleSelectView} />;
      case 'sel-schedules':
        return <StudentElearningView section="schedules" onNavigate={handleSelectView} />;
      case 'sel-materials':
        return <StudentElearningView section="materials" onNavigate={handleSelectView} />;
      case 'sel-assignments':
        return <StudentElearningView section="assignments" onNavigate={handleSelectView} />;
      case 'sel-calendar':
        return <StudentElearningView section="calendar" onNavigate={handleSelectView} />;
      case 'sel-grades':
        return <StudentElearningView section="grades" onNavigate={handleSelectView} />;
      case 'sel-attendance':
        return <StudentElearningView section="attendance" onNavigate={handleSelectView} />;
      case 'sel-notes':
        return <StudentElearningView section="notes" onNavigate={handleSelectView} />;
      case 'sel-profile':
        return <StudentElearningView section="profile" onNavigate={handleSelectView} />;
      // PHASE 9.3 / 9.5: CBT RAYZEN PERMANENT ABOUT & IDENTITY VIEW
      case 'about-product':
        return <AboutProductView />;
      default:
        return renderDashboard();
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex text-slate-900">
      {/* Sidebar Navigation */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeView={activeView}
        onSelectView={handleSelectView}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64 print:pl-0 transition-all duration-300">
        <div className="print:hidden">
          <Navbar
            onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
            onOpenAbout={() => handleSelectView('about-product')}
          />
        </div>
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto print:p-0 print:max-w-none">
          {renderContent()}
        </main>
        <footer className="print:hidden border-t border-slate-200/80 bg-white/80 px-4 sm:px-8 py-3">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
            <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-start">
              <span className="font-bold text-slate-700">{PRODUCT_IDENTITY.productReleaseLabel}</span>
              <span>&bull;</span>
              <span>{PRODUCT_IDENTITY.brandName}</span>
              <span>&bull;</span>
              <button
                type="button"
                onClick={() => handleSelectView('about-product')}
                className="text-blue-600 hover:underline font-semibold cursor-pointer"
              >
                Tentang &amp; Lisensi
              </button>
            </div>
            <p className="font-medium">{PRODUCT_IDENTITY.copyrightNotice}</p>
          </div>
        </footer>
      </div>

      {/* Strictly Admin-only Promotional Popup (Server + Client Enforced) */}
      {user.roleName === 'admin' && (
        <AdminPromoModal
          activeView={activeView}
          isCriticalContext={workspaceBankId !== null}
        />
      )}
    </div>
  );
};

export default function App() {
  return (
    <ToastProvider>
      <AppSettingsProvider>
        <AuthProvider>
          <ThemeProvider>
            <MainApp />
          </ThemeProvider>
        </AuthProvider>
      </AppSettingsProvider>
    </ToastProvider>
  );
}
