import {
  SchoolSettings,
  Department,
  ClassItem,
  SubjectItem,
  StudentItem,
  TeacherItem,
  SupervisorItem,
  UserAccountItem,
  AcademicYearItem,
  QuestionBankItem,
  QuestionBankFilters,
  MonitoringDashboardResponse,
  QuestionItem,
  ExamPackageItem,
  ExamScheduleItem,
  ProctorLiveSession,
  ItemAnalysisQuestion,
  EssayAnswerForGradingItem,
  AuditLogItem,
  BackupHistoryItem,
  StudentCardItem,
  ResetResult,
  ResetPreview,
  SystemStats,
  ParsedQuestionRow,
  QuestionImportPreview,
  DapodikConfigResponse,
  DapodikContractProbeReport,
  DapodikSyncLogItem,
  DapodikSyncEntity,
  DapodikSchemaStatusResponse,
  DapodikSyncPreviewResult,
  DapodikSyncApplyResult,
  DapodikFullPreviewResult,
  DapodikFullApplyResult,
  OneTimeCredentialBatchMeta,
  ProvisionedCredentialRecord,
  DapodikMappingRow,
  DapodikPendingAccountRow,
  DapodikSubjectReferenceRow,
  AcademicYearDetailedItem,
  ExtracurricularItem,
  ExtracurricularMemberItem,
  ExamTimeSessionItem,
  ExamRoomItem,
  ParticipantAssignmentsResponse,
  ExamAnnouncementItem,
  GradeRecapResponse,
  ReportCardSettingsData,
  ReportCardSettingsResponse,
  SetupStatusResponse,
  SystemInfoResponse,
  StudentImportMode,
  StudentImportPreviewResult,
  StudentImportCommitResult,
  StudentProfileData,
  StudentExamHistoryItem,
  TeacherProfileData,
  TeacherClassGradesResponse,
  QuestionBankManuscriptResponse,
  RoomSupervisorRosterResponse,
  ExamExecutionSummaryResponse,
  ThemeMode,
  ProductIdentityData,
  AdminPromotionCheckResult
} from '../types';

const TOKEN_KEY = 'tka_smk_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(endpoint, {
    ...options,
    headers
  });

  if (response.status === 401) {
    clearStoredToken();
    window.dispatchEvent(new CustomEvent('auth:expired'));
    throw new Error('Sesi Anda telah berakhir. Silakan login kembali.');
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || `Permintaan gagal (status ${response.status})`);
  }

  return data as T;
}

export async function downloadAuthorizedFile(url: string, fallbackFilename: string): Promise<void> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const response = await fetch(url, { headers });
  if (response.status === 401) {
    clearStoredToken();
    window.dispatchEvent(new CustomEvent('auth:expired'));
    throw new Error('Sesi Anda telah berakhir. Silakan login kembali.');
  }
  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || `Gagal mengunduh berkas (status ${response.status})`);
  }
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const blob = await response.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(blobUrl);
  document.body.removeChild(a);
}

export const api = {
  // Auth
  login: (username: string, password: string) =>
    request<{ success: boolean; token: string; user: any }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    }),
  getMe: () => request<{ user: any }>('/api/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ success: boolean; message: string; user: any }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    }),
  logout: () => request<{ success: boolean }>('/api/auth/logout', { method: 'POST' }),

  // School Settings & Logo
  getSchoolSettings: () => request<SchoolSettings>('/api/school/settings'),
  updateSchoolSettings: (data: Partial<SchoolSettings>) =>
    request<SchoolSettings>('/api/school/settings', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  updateApplicationName: (data: { application_name: string; application_short_name?: string }) =>
    request<SchoolSettings>('/api/school/application-name', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  uploadSchoolLogo: (logoUrl: string) =>
    request<SchoolSettings>('/api/school/upload-logo', {
      method: 'POST',
      body: JSON.stringify({ logoUrl })
    }),
  resetSchoolLogo: () =>
    request<SchoolSettings>('/api/school/reset-logo', {
      method: 'POST'
    }),

  // Academic Years & Departments (Jurusan)
  getAcademicYears: () => request<AcademicYearItem[]>('/api/academic-years'),
  getDepartments: () => request<Department[]>('/api/departments'),
  createDepartment: (data: { code: string; name: string; description?: string }) =>
    request<Department>('/api/departments', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateDepartment: (id: number, data: Partial<Department>) =>
    request<Department>(`/api/departments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteDepartment: (id: number) =>
    request<{ success: boolean }>(`/api/departments/${id}`, {
      method: 'DELETE'
    }),

  // Classes (Rombel)
  getClasses: () => request<ClassItem[]>('/api/classes'),
  createClass: (data: any) =>
    request<ClassItem>('/api/classes', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateClass: (id: number, data: any) =>
    request<ClassItem>(`/api/classes/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteClass: (id: number) =>
    request<{ success: boolean }>(`/api/classes/${id}`, {
      method: 'DELETE'
    }),

  // Subjects (Mapel)
  getSubjects: () => request<SubjectItem[]>('/api/subjects'),
  createSubject: (data: any) =>
    request<SubjectItem>('/api/subjects', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateSubject: (id: number, data: any) =>
    request<SubjectItem>(`/api/subjects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteSubject: (id: number) =>
    request<{ success: boolean }>(`/api/subjects/${id}`, {
      method: 'DELETE'
    }),

  // Students (Peserta Didik)
  getStudents: () => request<StudentItem[]>('/api/students'),
  getStudentById: (id: number) => request<StudentItem>(`/api/students/${id}`),
  createStudent: (data: any) =>
    request<StudentItem>('/api/students', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateStudent: (id: number, data: any) =>
    request<StudentItem>(`/api/students/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  resetStudentPassword: (id: number, password?: string) =>
    request<{ success: boolean; message: string; defaultPassword?: string }>(`/api/students/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password })
    }),
  toggleStudentStatus: (id: number, isActive: boolean) =>
    request<StudentItem>(`/api/students/${id}/toggle-status`, {
      method: 'POST',
      body: JSON.stringify({ isActive })
    }),
  deleteStudent: (id: number) =>
    request<{ success: boolean }>(`/api/students/${id}`, {
      method: 'DELETE'
    }),

  // Teachers (Guru Pengampu)
  getTeachers: () => request<TeacherItem[]>('/api/teachers'),
  getTeacherById: (id: number) => request<TeacherItem>(`/api/teachers/${id}`),
  createTeacher: (data: any) =>
    request<TeacherItem>('/api/teachers', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateTeacher: (id: number, data: any) =>
    request<TeacherItem>(`/api/teachers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  resetTeacherPassword: (id: number, password?: string) =>
    request<{ success: boolean; message: string }>(`/api/teachers/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password })
    }),
  deleteTeacher: (id: number) =>
    request<{ success: boolean }>(`/api/teachers/${id}`, {
      method: 'DELETE'
    }),

  // Supervisors (Pengawas Ujian)
  getSupervisors: () => request<SupervisorItem[]>('/api/supervisors'),
  getSupervisorById: (id: number) => request<SupervisorItem>(`/api/supervisors/${id}`),
  createSupervisor: (data: any) =>
    request<SupervisorItem>('/api/supervisors', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateSupervisor: (id: number, data: any) =>
    request<SupervisorItem>(`/api/supervisors/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  resetSupervisorPassword: (id: number, password?: string) =>
    request<{ success: boolean; message: string }>(`/api/supervisors/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password })
    }),
  deleteSupervisor: (id: number) =>
    request<{ success: boolean }>(`/api/supervisors/${id}`, {
      method: 'DELETE'
    }),

  // Users (Akun Global RBAC)
  getUsers: () => request<UserAccountItem[]>('/api/users'),
  createUser: (data: any) =>
    request<{ id: number; username: string }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateUser: (id: number, data: any) =>
    request<UserAccountItem>(`/api/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteUser: (id: number) =>
    request<{ success: boolean }>(`/api/users/${id}`, {
      method: 'DELETE'
    }),
  bulkUpdateUserStatus: (userIds: number[], isActive: boolean) =>
    request<{ success: boolean; updatedCount: number }>('/api/users/bulk-status', {
      method: 'POST',
      body: JSON.stringify({ userIds, isActive })
    }),

  // Question Banks, Monitoring & Compilation Workflow
  getQuestionBanks: (filters?: QuestionBankFilters) => {
    const q = new URLSearchParams();
    if (filters?.academicYearId) q.set('academicYearId', String(filters.academicYearId));
    if (filters?.level && filters.level !== 'all') q.set('level', filters.level);
    if (filters?.departmentId) q.set('departmentId', String(filters.departmentId));
    if (filters?.classId) q.set('classId', String(filters.classId));
    if (filters?.subjectId) q.set('subjectId', String(filters.subjectId));
    if (filters?.teacherId) q.set('teacherId', String(filters.teacherId));
    if (filters?.status && filters.status !== 'all') q.set('status', filters.status);
    if (filters?.search) q.set('search', filters.search);
    if (filters?.onlyUnmapped) q.set('onlyUnmapped', 'true');
    const qs = q.toString();
    return request<QuestionBankItem[]>(qs ? `/api/question-banks?${qs}` : '/api/question-banks');
  },
  getQuestionBankMonitoring: (filters?: QuestionBankFilters) => {
    const q = new URLSearchParams();
    if (filters?.academicYearId) q.set('academicYearId', String(filters.academicYearId));
    if (filters?.level && filters.level !== 'all') q.set('level', filters.level);
    if (filters?.departmentId) q.set('departmentId', String(filters.departmentId));
    if (filters?.classId) q.set('classId', String(filters.classId));
    if (filters?.subjectId) q.set('subjectId', String(filters.subjectId));
    if (filters?.teacherId) q.set('teacherId', String(filters.teacherId));
    if (filters?.status && filters.status !== 'all') q.set('status', filters.status);
    if (filters?.search) q.set('search', filters.search);
    const qs = q.toString();
    return request<MonitoringDashboardResponse>(qs ? `/api/question-banks/monitoring?${qs}` : '/api/question-banks/monitoring');
  },
  getQuestionBankMonitoringExportUrl: (filters?: QuestionBankFilters) => {
    const q = new URLSearchParams();
    if (filters?.academicYearId) q.set('academicYearId', String(filters.academicYearId));
    if (filters?.level && filters.level !== 'all') q.set('level', filters.level);
    if (filters?.departmentId) q.set('departmentId', String(filters.departmentId));
    if (filters?.classId) q.set('classId', String(filters.classId));
    if (filters?.subjectId) q.set('subjectId', String(filters.subjectId));
    if (filters?.teacherId) q.set('teacherId', String(filters.teacherId));
    if (filters?.status && filters.status !== 'all') q.set('status', filters.status);
    if (filters?.search) q.set('search', filters.search);
    const qs = q.toString();
    return qs ? `/api/question-banks/monitoring/export?${qs}` : '/api/question-banks/monitoring/export';
  },
  getQuestionBankById: (id: number) =>
    request<{ bank: QuestionBankItem; questions: QuestionItem[] }>(`/api/question-banks/${id}`),
  createQuestionBank: (data: any) =>
    request<QuestionBankItem>('/api/question-banks', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateQuestionBank: (id: number, data: any) =>
    request<QuestionBankItem>(`/api/question-banks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  setQuestionBankTarget: (id: number, targetQuestions: number) =>
    request<QuestionBankItem>(`/api/question-banks/${id}/target`, {
      method: 'PUT',
      body: JSON.stringify({ targetQuestions })
    }),
  submitQuestionBankForReview: (id: number) =>
    request<QuestionBankItem>(`/api/question-banks/${id}/submit`, {
      method: 'POST'
    }),
  approveQuestionBank: (id: number, notes?: string) =>
    request<QuestionBankItem>(`/api/question-banks/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ notes })
    }),
  reviseQuestionBank: (id: number, notes: string) =>
    request<QuestionBankItem>(`/api/question-banks/${id}/revise`, {
      method: 'POST',
      body: JSON.stringify({ notes })
    }),
  reopenQuestionBank: (id: number, notes?: string) =>
    request<QuestionBankItem>(`/api/question-banks/${id}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ notes })
    }),
  addQuestion: (bankId: number, data: any) =>
    request<QuestionItem>(`/api/question-banks/${bankId}/questions`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  deleteQuestionBank: (id: number) =>
    request<{ success: boolean }>(`/api/question-banks/${id}`, {
      method: 'DELETE'
    }),
  getQuestionById: (id: number) => request<QuestionItem>(`/api/questions/${id}`),
  updateQuestion: (id: number, data: any) =>
    request<QuestionItem>(`/api/questions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteQuestion: (id: number) =>
    request<{ success: boolean }>(`/api/questions/${id}`, {
      method: 'DELETE'
    }),
  downloadQuestionBankExcelTemplateUrl: () => '/api/templates/question-bank/excel',
  downloadQuestionBankWordTemplateUrl: () => '/api/templates/question-bank/word',
  previewQuestionBankImport: (bankId: number, base64Data: string, filename: string) =>
    request<QuestionImportPreview>(`/api/import/question-bank/${bankId}/preview`, {
      method: 'POST',
      body: JSON.stringify({ base64Data, filename })
    }),
  confirmQuestionBankImport: (bankId: number, questions: ParsedQuestionRow[]) =>
    request<{ totalRows: number; imported: number; skipped: number; errors: string[] }>(`/api/import/question-bank/${bankId}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ questions })
    }),
  importQuestionBank: (bankId: number, base64Data: string) =>
    request<{ totalRows?: number; imported: number; skipped: number; errors: string[] }>(`/api/import/question-bank/${bankId}`, {
      method: 'POST',
      body: JSON.stringify({ base64Data })
    }),

  // Exam Packages (Paket Ujian)
  getExamPackages: () => request<ExamPackageItem[]>('/api/exam-packages'),
  createExamPackage: (data: any) =>
    request<ExamPackageItem>('/api/exam-packages', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateExamPackage: (id: number, data: any) =>
    request<ExamPackageItem>(`/api/exam-packages/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteExamPackage: (id: number) =>
    request<{ success: boolean }>(`/api/exam-packages/${id}`, {
      method: 'DELETE'
    }),

  // Schedules (Admin & Operator)
  getExamSchedules: (approvalStatus?: string) => {
    const url = approvalStatus ? `/api/exam-schedules?approvalStatus=${approvalStatus}` : '/api/exam-schedules';
    return request<ExamScheduleItem[]>(url);
  },
  getExamScheduleById: (id: number) => request<ExamScheduleItem>(`/api/exam-schedules/${id}`),
  createExamSchedule: (data: any) =>
    request<ExamScheduleItem>('/api/exam-schedules', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateExamSchedule: (id: number, data: any) =>
    request<ExamScheduleItem>(`/api/exam-schedules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteExamSchedule: (id: number) =>
    request<{ success: boolean; message: string }>(`/api/exam-schedules/${id}`, {
      method: 'DELETE'
    }),
  refreshToken: (scheduleId: number) =>
    request<{ success: boolean; token: string }>(`/api/exam-schedules/${scheduleId}/refresh-token`, {
      method: 'POST'
    }),
  toggleSchedule: (scheduleId: number, isActive: boolean) =>
    request<ExamScheduleItem>(`/api/exam-schedules/${scheduleId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ isActive })
    }),
  checkScheduleConflict: (data: { target_class_ids: number[]; start_time: string; end_time: string; exclude_schedule_id?: number }) =>
    request<{ clashes: any[]; hasClash: boolean }>('/api/exam-schedules/check-conflict', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  getProctorMonitor: (scheduleId: number) =>
    request<ProctorLiveSession[]>(`/api/exam-schedules/${scheduleId}/proctor-monitor`),

  // Teacher Schedule Portal & Approvals
  getTeacherSubjects: () => request<SubjectItem[]>('/api/teacher/subjects'),
  getTeacherSchedules: () => request<ExamScheduleItem[]>('/api/teacher/schedules'),
  createTeacherSchedule: (data: any) =>
    request<ExamScheduleItem>('/api/teacher/schedules', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateTeacherSchedule: (id: number, data: any) =>
    request<ExamScheduleItem>(`/api/teacher/schedules/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteTeacherSchedule: (id: number) =>
    request<{ success: boolean; message: string }>(`/api/teacher/schedules/${id}`, {
      method: 'DELETE'
    }),
  submitScheduleForApproval: (id: number) =>
    request<ExamScheduleItem>(`/api/teacher/schedules/${id}/submit`, {
      method: 'POST'
    }),
  submitTeacherSchedule: (id: number) =>
    request<ExamScheduleItem>(`/api/teacher/schedules/${id}/submit`, {
      method: 'POST'
    }),
  approveSchedule: (id: number) =>
    request<ExamScheduleItem>(`/api/admin/schedules/${id}/approve`, {
      method: 'POST'
    }),
  rejectSchedule: (id: number, reason: string) =>
    request<ExamScheduleItem>(`/api/admin/schedules/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    }),

  // Proctor Actions
  proctorAddExtraTime: (sessionId: number, extraMinutes: number) =>
    request<any>('/api/cbt/proctor/add-time', {
      method: 'POST',
      body: JSON.stringify({ sessionId, extraMinutes })
    }),
  proctorUnlock: (sessionId: number) =>
    request<any>('/api/cbt/proctor/unlock', {
      method: 'POST',
      body: JSON.stringify({ sessionId })
    }),
  proctorForceSubmit: (sessionId: number) =>
    request<any>('/api/cbt/proctor/force-submit', {
      method: 'POST',
      body: JSON.stringify({ sessionId })
    }),
  resetProctorSession: (sessionId: number, action: string, extraMinutes?: number) =>
    request<any>('/api/proctor/reset-session', {
      method: 'POST',
      body: JSON.stringify({ sessionId, action, extraMinutes })
    }),

  // CBT Engine & Resilience
  startExam: (scheduleId: number, tokenInput: string, deviceFingerprint?: string, sessionToken?: string) =>
    request<any>('/api/cbt/start', {
      method: 'POST',
      body: JSON.stringify({ scheduleId, tokenInput, deviceFingerprint, sessionToken })
    }),
  getSessionData: (sessionId: number) => request<any>(`/api/cbt/session/${sessionId}`),
  syncTimer: (sessionId: number, sessionToken?: string, isTabActive?: boolean) =>
    request<{
      sessionId: number;
      status: string;
      isLocked: boolean;
      remainingSeconds: number;
      serverTime: string;
      deadlineAt: string;
      autoSubmitted: boolean;
      violationCount: number;
    }>('/api/cbt/session/sync-timer', {
      method: 'POST',
      body: JSON.stringify({ sessionId, sessionToken, isTabActive })
    }),
  logViolation: (sessionId: number, eventType: string, severity: 'INFORMATIONAL' | 'WARNING' | 'CRITICAL', details: string) =>
    request<{ logged: boolean; totalViolations: number; isLocked: boolean }>('/api/cbt/session/log-violation', {
      method: 'POST',
      body: JSON.stringify({ sessionId, eventType, severity, details })
    }),
  saveAnswer: (
    sessionId: number,
    questionId: number,
    studentAnswer: string | null,
    isDoubtful: boolean,
    answerVersion?: number,
    idempotencyKey?: string
  ) =>
    request<any>('/api/cbt/answer', {
      method: 'POST',
      body: JSON.stringify({ sessionId, questionId, studentAnswer, isDoubtful, answerVersion, idempotencyKey })
    }),
  finishExam: (sessionId: number) =>
    request<any>('/api/cbt/finish', {
      method: 'POST',
      body: JSON.stringify({ sessionId })
    }),
  proctorAddTime: (sessionId: number, extraMinutes: number) =>
    request<any>('/api/cbt/proctor/add-time', {
      method: 'POST',
      body: JSON.stringify({ sessionId, extraMinutes })
    }),
  getViolations: (scheduleId: number) =>
    request<any[]>(`/api/cbt/proctor/violations/${scheduleId}`),

  // Reports & Grading
  getItemAnalysis: (scheduleId: number) =>
    request<{
      schedule: { id: number; code: string; title: string; totalParticipants: number };
      summary: { totalQuestions: number; reliableScoreAverage: number };
      questions: ItemAnalysisQuestion[];
    }>(`/api/reports/item-analysis/${scheduleId}`),
  getEssayAnswers: (scheduleId: number) =>
    request<EssayAnswerForGradingItem[]>(`/api/grading/essay/${scheduleId}`),
  gradeEssay: (answerId: number, awardedScore: number) =>
    request<any>('/api/grading/essay', {
      method: 'POST',
      body: JSON.stringify({ answerId, awardedScore })
    }),

  // Printable Documents
  getStudentCards: (params?: { scheduleId?: number; classId?: number; studentId?: number; departmentId?: number }) => {
    const q = new URLSearchParams();
    if (params?.scheduleId) q.set('scheduleId', String(params.scheduleId));
    if (params?.classId) q.set('classId', String(params.classId));
    if (params?.studentId) q.set('studentId', String(params.studentId));
    if (params?.departmentId) q.set('departmentId', String(params.departmentId));
    const qs = q.toString();
    return request<StudentCardItem[]>(qs ? `/api/print/student-cards?${qs}` : '/api/print/student-cards');
  },

  // Audit & Backup
  getAuditLogs: () => request<AuditLogItem[]>('/api/audit/logs'),
  exportBackup: (notes?: string) =>
    request<any>('/api/backup/export', {
      method: 'POST',
      body: JSON.stringify({ notes: notes || '' })
    }),
  restoreBackup: (jsonContent: string) =>
    request<any>('/api/backup/restore', {
      method: 'POST',
      body: JSON.stringify({ jsonContent })
    }),
  getBackupHistory: () => request<BackupHistoryItem[]>('/api/backup/history'),
  deleteBackup: (id: number) =>
    request<{ success: boolean; message: string }>(`/api/backup/${id}`, {
      method: 'DELETE'
    }),
  bulkDeleteBackups: (ids: number[]) =>
    request<{ success: boolean; deletedCount: number }>('/api/backup/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids })
    }),

  // System Reset (Persiapan Ujian Baru)
  getSystemStats: () => request<SystemStats>('/api/system/stats'),
  getResetPreview: (resetType: string) =>
    request<ResetPreview>(`/api/system/reset/preview?resetType=${encodeURIComponent(resetType)}`),
  executeSystemReset: (params: {
    confirmationText?: string;
    confirmation?: string;
    resetType?: string;
    type?: string;
    idempotencyKey?: string;
  }) =>
    request<ResetResult>('/api/system/reset', {
      method: 'POST',
      body: JSON.stringify(params)
    }),
  resetSystem: (params: {
    confirmationText?: string;
    confirmation?: string;
    resetType?: string;
    type?: string;
    idempotencyKey?: string;
  }) =>
    request<ResetResult>('/api/system/reset', {
      method: 'POST',
      body: JSON.stringify(params)
    }),

  // Dapodik Web Service Integration (Phase 7.2)
  getDapodikConfig: () => request<DapodikConfigResponse>('/api/dapodik/config'),
  saveDapodikConfig: (data: {
    host: string;
    port: number;
    npsn: string;
    semesterCode?: string;
    dapodikVersion?: string;
    appName?: string;
    token?: string;
  }) =>
    request<DapodikConfigResponse>('/api/dapodik/config', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  testDapodikConnection: () =>
    request<{
      connected: boolean;
      latencyMs: number;
      schoolName: string | null;
      npsn: string;
      hasSchoolUuid: boolean;
      message: string;
    }>('/api/dapodik/test-connection', {
      method: 'POST'
    }),
  probeDapodikContract: () =>
    request<DapodikContractProbeReport>('/api/dapodik/probe-contract', {
      method: 'POST'
    }),
  getDapodikLogs: (limit: number = 50) =>
    request<DapodikSyncLogItem[]>(`/api/dapodik/logs?limit=${limit}`),
  getDapodikSchemaStatus: () =>
    request<DapodikSchemaStatusResponse>('/api/dapodik/schema-status'),
  previewDapodikSync: (entityType: DapodikSyncEntity, semesterCode?: string) =>
    request<DapodikSyncPreviewResult>('/api/dapodik/sync/preview', {
      method: 'POST',
      body: JSON.stringify({ entityType, semesterCode: semesterCode || undefined })
    }),
  applyDapodikSync: (entityType: DapodikSyncEntity, createAutoBackup: boolean = true, semesterCode?: string) =>
    request<DapodikSyncApplyResult>('/api/dapodik/sync/apply', {
      method: 'POST',
      body: JSON.stringify({ entityType, createAutoBackup, semesterCode: semesterCode || undefined })
    }),
  previewAllDapodikSync: (params?: { semesterCode?: string; includeSubjectReferences?: boolean }) =>
    request<DapodikFullPreviewResult>('/api/dapodik/sync/preview-all', {
      method: 'POST',
      body: JSON.stringify({
        semesterCode: params?.semesterCode || undefined,
        includeSubjectReferences: Boolean(params?.includeSubjectReferences)
      })
    }),
  applyAllDapodikSync: (params?: {
    createAutoBackup?: boolean;
    semesterCode?: string;
    includeSubjectReferences?: boolean;
  }) =>
    request<DapodikFullApplyResult>('/api/dapodik/sync/apply-all', {
      method: 'POST',
      body: JSON.stringify({
        createAutoBackup: params?.createAutoBackup !== false,
        semesterCode: params?.semesterCode || undefined,
        includeSubjectReferences: Boolean(params?.includeSubjectReferences)
      })
    }),
  consumeDapodikCredentialBatch: (batchToken: string) =>
    request<{
      meta: OneTimeCredentialBatchMeta;
      records: ProvisionedCredentialRecord[];
      csv: string;
    }>(`/api/dapodik/credentials/${encodeURIComponent(batchToken)}/consume`, {
      method: 'POST'
    }),
  getDapodikMappings: (params?: { entityType?: string; mappingStatus?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.entityType) qs.set('entityType', params.entityType);
    if (params?.mappingStatus) qs.set('mappingStatus', params.mappingStatus);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<DapodikMappingRow[]>(`/api/dapodik/mappings${suffix}`);
  },
  resolveDapodikMapping: (payload: {
    entityType: 'STUDENT' | 'TEACHER' | 'CLASS' | 'DEPARTMENT' | 'SUBJECT';
    dapodikId: string;
    action: 'LINK' | 'IGNORE';
    localId?: number | null;
  }) =>
    request<DapodikMappingRow>('/api/dapodik/mappings/resolve', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  getDapodikPendingAccounts: (params?: { entityType?: string; status?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.entityType) qs.set('entityType', params.entityType);
    if (params?.status) qs.set('status', params.status);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<DapodikPendingAccountRow[]>(`/api/dapodik/pending-accounts${suffix}`);
  },
  getDapodikSubjectReferences: (params?: { onlyActive?: boolean; search?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.onlyActive) qs.set('onlyActive', 'true');
    if (params?.search) qs.set('search', params.search);
    if (params?.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<DapodikSubjectReferenceRow[]>(`/api/dapodik/subject-references${suffix}`);
  },
  mapDapodikSubjectReference: (payload: { dapodikSubjectId: string; localSubjectId: number | null }) =>
    request<DapodikSubjectReferenceRow>('/api/dapodik/subject-references/map', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  // --- PHASE 9: TAHUN PELAJARAN CRUD ---
  getAcademicYearsDetailed: () => request<AcademicYearDetailedItem[]>('/api/academic-years'),
  createAcademicYear: (payload: { code: string; name: string; semester: string; is_active?: boolean }) =>
    request<AcademicYearDetailedItem>('/api/academic-years', { method: 'POST', body: JSON.stringify(payload) }),
  updateAcademicYear: (id: number, payload: { code?: string; name?: string; semester?: string }) =>
    request<AcademicYearDetailedItem>(`/api/academic-years/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  activateAcademicYear: (id: number) =>
    request<AcademicYearDetailedItem>(`/api/academic-years/${id}/activate`, { method: 'POST' }),
  deleteAcademicYear: (id: number) =>
    request<{ success: boolean }>(`/api/academic-years/${id}`, { method: 'DELETE' }),

  // --- PHASE 9: EKSTRAKURIKULER ---
  getExtracurriculars: (academicYearId?: number) =>
    request<ExtracurricularItem[]>(`/api/extracurriculars${academicYearId ? `?academicYearId=${academicYearId}` : ''}`),
  createExtracurricular: (payload: Partial<ExtracurricularItem>) =>
    request<ExtracurricularItem>('/api/extracurriculars', { method: 'POST', body: JSON.stringify(payload) }),
  updateExtracurricular: (id: number, payload: Partial<ExtracurricularItem>) =>
    request<ExtracurricularItem>(`/api/extracurriculars/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteExtracurricular: (id: number) =>
    request<{ success: boolean }>(`/api/extracurriculars/${id}`, { method: 'DELETE' }),
  getExtracurricularMembers: (id: number, academicYearId?: number) =>
    request<ExtracurricularMemberItem[]>(
      `/api/extracurriculars/${id}/members${academicYearId ? `?academicYearId=${academicYearId}` : ''}`
    ),
  upsertExtracurricularMember: (
    extracurricularId: number,
    payload: { student_id: number; academic_year_id?: number; predicate?: string; notes?: string }
  ) =>
    request<ExtracurricularMemberItem>(`/api/extracurriculars/${extracurricularId}/members`, {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  removeExtracurricularMember: (memberId: number) =>
    request<{ success: boolean }>(`/api/extracurriculars/members/${memberId}`, { method: 'DELETE' }),

  // --- PHASE 9: MASTER SESI UJIAN ---
  getExamTimeSessions: () => request<ExamTimeSessionItem[]>('/api/exam-time-sessions'),
  createExamTimeSession: (payload: { code: string; name: string; start_time: string; end_time: string; is_active?: boolean }) =>
    request<ExamTimeSessionItem>('/api/exam-time-sessions', { method: 'POST', body: JSON.stringify(payload) }),
  updateExamTimeSession: (
    id: number,
    payload: { code?: string; name?: string; start_time?: string; end_time?: string; is_active?: boolean }
  ) =>
    request<ExamTimeSessionItem>(`/api/exam-time-sessions/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteExamTimeSession: (id: number) =>
    request<{ success: boolean }>(`/api/exam-time-sessions/${id}`, { method: 'DELETE' }),

  // --- PHASE 9: MASTER RUANG UJIAN ---
  getExamRooms: () => request<ExamRoomItem[]>('/api/exam-rooms'),
  createExamRoom: (payload: {
    code: string;
    name: string;
    location?: string;
    capacity: number;
    supervisor_id?: number | null;
    is_active?: boolean;
  }) => request<ExamRoomItem>('/api/exam-rooms', { method: 'POST', body: JSON.stringify(payload) }),
  updateExamRoom: (
    id: number,
    payload: {
      code?: string;
      name?: string;
      location?: string | null;
      capacity?: number;
      supervisor_id?: number | null;
      is_active?: boolean;
    }
  ) => request<ExamRoomItem>(`/api/exam-rooms/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteExamRoom: (id: number) => request<{ success: boolean }>(`/api/exam-rooms/${id}`, { method: 'DELETE' }),

  // --- PHASE 9: ATUR RUANG / SESI & NOMOR PESERTA ---
  getParticipantAssignments: (params?: {
    academicYearId?: number;
    classId?: number;
    departmentId?: number;
    roomId?: number;
    sessionId?: number;
    search?: string;
    onlyUnassigned?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.academicYearId) qs.set('academicYearId', String(params.academicYearId));
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.departmentId) qs.set('departmentId', String(params.departmentId));
    if (params?.roomId) qs.set('roomId', String(params.roomId));
    if (params?.sessionId) qs.set('sessionId', String(params.sessionId));
    if (params?.search) qs.set('search', params.search);
    if (params?.onlyUnassigned) qs.set('onlyUnassigned', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<ParticipantAssignmentsResponse>(`/api/exam-assignments${suffix}`);
  },
  updateParticipantAssignment: (
    studentId: number,
    payload: {
      academic_year_id?: number;
      exam_room_id?: number | null;
      exam_time_session_id?: number | null;
      participant_number?: string | null;
      seat_number?: number | null;
    }
  ) =>
    request(`/api/exam-assignments/student/${studentId}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  autoAllocateRoomSession: (payload: {
    academicYearId?: number;
    classId?: number;
    departmentId?: number;
    roomIds?: number[];
    sessionIds?: number[];
    overwriteExisting?: boolean;
  }) =>
    request<{ allocatedCount: number; unallocatedCount: number; message: string }>('/api/exam-assignments/auto-allocate', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  clearRoomSessionAllocations: (payload: { academicYearId?: number; classId?: number; roomId?: number }) =>
    request<{ clearedCount: number }>('/api/exam-assignments/clear', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  generateParticipantNumbers: (payload: {
    academicYearId?: number;
    prefix?: string;
    startSequence?: number;
    paddingLength?: number;
    classId?: number;
    departmentId?: number;
    overwriteExisting?: boolean;
  }) =>
    request<{ generatedCount: number; message: string }>('/api/exam-assignments/generate-numbers', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  // --- PHASE 9: PENGUMUMAN ---
  getActiveAnnouncements: () => request<ExamAnnouncementItem[]>('/api/announcements/active'),
  getAnnouncements: () => request<ExamAnnouncementItem[]>('/api/announcements'),
  createAnnouncement: (payload: {
    title: string;
    content: string;
    target_role?: string;
    priority?: string;
    is_active?: boolean;
    expires_at?: string | null;
  }) => request<ExamAnnouncementItem>('/api/announcements', { method: 'POST', body: JSON.stringify(payload) }),
  updateAnnouncement: (
    id: number,
    payload: {
      title?: string;
      content?: string;
      target_role?: string;
      priority?: string;
      is_active?: boolean;
      expires_at?: string | null;
    }
  ) => request<ExamAnnouncementItem>(`/api/announcements/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteAnnouncement: (id: number) => request<{ success: boolean }>(`/api/announcements/${id}`, { method: 'DELETE' }),

  // --- PHASE 9: REKAP NILAI & SETTING RAPOR ---
  getGradeRecap: (params?: {
    academicYearId?: number;
    classId?: number;
    departmentId?: number;
    subjectId?: number;
    examPackageId?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.academicYearId) qs.set('academicYearId', String(params.academicYearId));
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.departmentId) qs.set('departmentId', String(params.departmentId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.examPackageId) qs.set('examPackageId', String(params.examPackageId));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<GradeRecapResponse>(`/api/reports/grade-recap${suffix}`);
  },
  downloadGradeRecapExcel: async (params?: {
    academicYearId?: number;
    classId?: number;
    departmentId?: number;
    subjectId?: number;
    examPackageId?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.academicYearId) qs.set('academicYearId', String(params.academicYearId));
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.departmentId) qs.set('departmentId', String(params.departmentId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.examPackageId) qs.set('examPackageId', String(params.examPackageId));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const token = getStoredToken();
    const res = await fetch(`/api/export/grade-recap${suffix}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw new Error('Gagal mengunduh berkas Rekap Nilai.');
    return res.blob();
  },
  getReportCardSettings: (academicYearId?: number) =>
    request<ReportCardSettingsResponse>(
      `/api/report-settings${academicYearId ? `?academicYearId=${academicYearId}` : ''}`
    ),
  updateReportCardSettings: (payload: Partial<ReportCardSettingsData>) =>
    request<ReportCardSettingsResponse>('/api/report-settings', {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  getAttendanceListByRoom: (scheduleId: number, roomId?: number) =>
    request<{ schedule?: any; students: any[] }>(
      `/api/print/attendance-list/${scheduleId}${roomId ? `?roomId=${roomId}` : ''}`
    ),

  // --- PHASE 9.1: SETUP WIZARD & SYSTEM DIAGNOSTICS ---
  getSetupStatus: () => request<SetupStatusResponse>('/api/setup/status'),
  initializeFirstRunSetup: (payload: {
    school_name: string;
    npsn?: string;
    address?: string;
    headmaster?: string;
    phone?: string;
    email?: string;
    application_name?: string;
    application_short_name?: string;
    academic_year?: string;
    semester?: 'Ganjil' | 'Genap';
    admin_username: string;
    admin_full_name: string;
    admin_password: string;
  }) =>
    request<{ success: boolean; adminUsername: string; schoolName: string; applicationName: string }>(
      '/api/setup/initialize',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  getSystemInfo: () => request<SystemInfoResponse>('/api/system/info'),

  // --- PHASE 9.1: HARDENED STUDENT IMPORT & CREDENTIALS ---
  previewStudentImport: (payload: { base64Data: string; filename?: string; mode?: StudentImportMode }) =>
    request<StudentImportPreviewResult>('/api/import/students/preview', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  commitStudentImport: (payload: {
    base64Data: string;
    filename?: string;
    mode?: StudentImportMode;
    idempotencyKey?: string;
  }) =>
    request<StudentImportCommitResult>('/api/import/students/commit', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  consumeInitialCredentialBatch: (batchToken: string) =>
    request<{
      meta: OneTimeCredentialBatchMeta;
      records: ProvisionedCredentialRecord[];
      csv: string;
    }>(`/api/credentials/${encodeURIComponent(batchToken)}/consume`, {
      method: 'POST'
    }),

  // --- PHASE 9.1: QUESTION BANK PROFESSIONAL (DUPLICATE & EXPORTS) ---
  duplicateQuestion: (questionId: number) =>
    request<QuestionItem>(`/api/questions/${questionId}/duplicate`, {
      method: 'POST'
    }),
  getQuestionBankManuscript: (bankId: number) =>
    request<QuestionBankManuscriptResponse>(`/api/question-banks/${bankId}/print-manuscript`),

  // --- PHASE 9.1: STUDENT & TEACHER PORTAL ---
  getStudentProfile: () => request<StudentProfileData>('/api/student/profile'),
  getStudentExamHistory: () => request<StudentExamHistoryItem[]>('/api/student/history'),
  getTeacherProfile: () => request<TeacherProfileData>('/api/teacher/profile'),
  getTeacherClassGrades: (params?: {
    classId?: number;
    subjectId?: number;
    scheduleId?: number;
    onlyRemedial?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.scheduleId) qs.set('scheduleId', String(params.scheduleId));
    if (params?.onlyRemedial) qs.set('onlyRemedial', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<TeacherClassGradesResponse>(`/api/teacher/class-grades${suffix}`);
  },
  downloadTeacherClassGradesExcel: async (params?: {
    classId?: number;
    subjectId?: number;
    scheduleId?: number;
    onlyRemedial?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.scheduleId) qs.set('scheduleId', String(params.scheduleId));
    if (params?.onlyRemedial) qs.set('onlyRemedial', 'true');
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const token = getStoredToken();
    const res = await fetch(`/api/teacher/class-grades/export${suffix}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw new Error('Gagal mengunduh file Nilai Kelas Saya.');
    return res.blob();
  },

  // --- PHASE 9.1: OPERATIONAL PRINT REPORTS ---
  getRoomSupervisorRoster: () => request<RoomSupervisorRosterResponse>('/api/print/room-supervisors'),
  getExamExecutionSummary: (scheduleId?: number) =>
    request<ExamExecutionSummaryResponse>(
      `/api/print/exam-execution-summary${scheduleId ? `?scheduleId=${scheduleId}` : ''}`
    ),

  // --- PHASE 9.2: FAVICON ---
  uploadSchoolFavicon: (faviconDataUri: string) =>
    request<SchoolSettings>('/api/school/favicon', {
      method: 'POST',
      body: JSON.stringify({ faviconDataUri })
    }),
  resetSchoolFavicon: () =>
    request<SchoolSettings>('/api/school/favicon', {
      method: 'DELETE'
    }),

  // --- PHASE 9.2: CLOUDFLARE TUNNEL ---
  getCloudflareSettings: () => request<any>('/api/cloudflare/settings'),
  updateCloudflareSettings: (payload: { public_url?: string | null; notes?: string | null }) =>
    request<any>('/api/cloudflare/settings', {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  testCloudflareConnection: (public_url?: string) =>
    request<any>('/api/cloudflare/test', {
      method: 'POST',
      body: JSON.stringify({ public_url })
    }),

  // --- PHASE 9.2: E-LEARNING SETTINGS, MONITORING & ATTACHMENTS ---
  getElearningSettings: () => request<any>('/api/elearning/settings'),
  updateElearningSettings: (payload: Record<string, any>) =>
    request<any>('/api/elearning/settings', {
      method: 'PUT',
      body: JSON.stringify(payload)
    }),
  getElearningMonitoring: () => request<any>('/api/elearning/monitoring'),
  getClassStudents: (classId: number) => request<any[]>(`/api/elearning/class-students/${classId}`),
  downloadPrivateElearningFile: async (attachmentId: number, filename: string) => {
    const token = getStoredToken();
    const res = await fetch(`/api/elearning/files/${attachmentId}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({ error: 'Gagal mengunduh lampiran.' }));
      throw new Error(errJson.error || 'Gagal mengunduh lampiran.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  deletePrivateElearningFile: (attachmentId: number) =>
    request<{ success: boolean }>(`/api/elearning/files/${attachmentId}`, { method: 'DELETE' }),

  // --- PHASE 9.2: JADWAL, MATERI, TUGAS, CALENDAR ---
  getLearningSchedules: (params?: { classId?: number; subjectId?: number; dayOfWeek?: number; onlyMine?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.dayOfWeek) qs.set('dayOfWeek', String(params.dayOfWeek));
    if (params?.onlyMine) qs.set('onlyMine', 'true');
    return request<any[]>(`/api/elearning/schedules${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  createLearningSchedule: (payload: Record<string, any>) =>
    request<any>('/api/elearning/schedules', { method: 'POST', body: JSON.stringify(payload) }),
  deleteLearningSchedule: (id: number) =>
    request<{ success: boolean }>(`/api/elearning/schedules/${id}`, { method: 'DELETE' }),

  getLearningMaterials: (params?: { classId?: number; subjectId?: number; status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    return request<any[]>(`/api/elearning/materials${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  createLearningMaterial: (payload: Record<string, any>) =>
    request<any>('/api/elearning/materials', { method: 'POST', body: JSON.stringify(payload) }),
  updateLearningMaterial: (id: number, payload: Record<string, any>) =>
    request<any>(`/api/elearning/materials/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteLearningMaterial: (id: number) =>
    request<{ success: boolean }>(`/api/elearning/materials/${id}`, { method: 'DELETE' }),
  markMaterialRead: (id: number) =>
    request<{ success: boolean }>(`/api/elearning/materials/${id}/read`, { method: 'POST' }),

  getLearningAssignments: (params?: { classId?: number; subjectId?: number; status?: string }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.status) qs.set('status', params.status);
    return request<any[]>(`/api/elearning/assignments${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  createLearningAssignment: (payload: Record<string, any>) =>
    request<any>('/api/elearning/assignments', { method: 'POST', body: JSON.stringify(payload) }),
  updateLearningAssignment: (id: number, payload: Record<string, any>) =>
    request<any>(`/api/elearning/assignments/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteLearningAssignment: (id: number) =>
    request<{ success: boolean }>(`/api/elearning/assignments/${id}`, { method: 'DELETE' }),
  getAssignmentSubmissions: (assignmentId: number) =>
    request<any>(`/api/elearning/assignments/${assignmentId}/submissions`),
  submitAssignment: (assignmentId: number, payload: Record<string, any>) =>
    request<any>(`/api/elearning/assignments/${assignmentId}/submit`, { method: 'POST', body: JSON.stringify(payload) }),
  gradeAssignmentSubmission: (submissionId: number, payload: { score: number; feedback?: string; status?: string }) =>
    request<any>(`/api/elearning/submissions/${submissionId}/grade`, { method: 'PUT', body: JSON.stringify(payload) }),

  getLearningCalendar: (params?: { classId?: number; subjectId?: number }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    return request<{ events: any[] }>(`/api/elearning/calendar${qs.toString() ? `?${qs.toString()}` : ''}`);
  },

  // --- PHASE 9.2: ATTENDANCE, RECAP & TEACHER NOTES ---
  getDailyAttendance: (classId: number, date: string, subjectId?: number) => {
    const qs = new URLSearchParams({ classId: String(classId), date });
    if (subjectId) qs.set('subjectId', String(subjectId));
    return request<any>(`/api/elearning/attendance/daily?${qs.toString()}`);
  },
  saveDailyAttendance: (payload: Record<string, any>) =>
    request<any>('/api/elearning/attendance/daily', { method: 'POST', body: JSON.stringify(payload) }),
  getMonthlyAttendance: (params: { classId?: number; year: number; month: number; subjectId?: number }) => {
    const qs = new URLSearchParams({ year: String(params.year), month: String(params.month) });
    if (params.classId) qs.set('classId', String(params.classId));
    if (params.subjectId) qs.set('subjectId', String(params.subjectId));
    return request<any>(`/api/elearning/attendance/monthly?${qs.toString()}`);
  },
  downloadMonthlyAttendanceExcel: async (params: { classId?: number; year: number; month: number }) => {
    const qs = new URLSearchParams({ year: String(params.year), month: String(params.month) });
    if (params.classId) qs.set('classId', String(params.classId));
    const token = getStoredToken();
    const res = await fetch(`/api/elearning/attendance/monthly/export?${qs.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw new Error('Gagal mengunduh rekap kehadiran bulanan.');
    return res.blob();
  },

  getAssignmentRecap: (params?: { classId?: number; subjectId?: number }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    return request<any>(`/api/elearning/assignments-recap${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  downloadAssignmentRecapExcel: async (params?: { classId?: number; subjectId?: number }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    const token = getStoredToken();
    const res = await fetch(`/api/elearning/assignments-recap/export${qs.toString() ? `?${qs.toString()}` : ''}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw new Error('Gagal mengunduh rekap nilai tugas.');
    return res.blob();
  },

  getTeacherNotes: (params?: { classId?: number; studentId?: number; category?: string }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.studentId) qs.set('studentId', String(params.studentId));
    if (params?.category) qs.set('category', params.category);
    return request<any[]>(`/api/elearning/notes${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  createTeacherNote: (payload: Record<string, any>) =>
    request<any>('/api/elearning/notes', { method: 'POST', body: JSON.stringify(payload) }),
  deleteTeacherNote: (id: number) =>
    request<{ success: boolean }>(`/api/elearning/notes/${id}`, { method: 'DELETE' }),

  // --- PHASE 9.2: STUDENT E-LEARNING PORTAL ---
  getStudentLearningDashboard: () => request<any>('/api/elearning/student/dashboard'),
  getStudentLearningSchedules: (dayOfWeek?: number) =>
    request<any[]>(`/api/elearning/student/schedules${dayOfWeek ? `?dayOfWeek=${dayOfWeek}` : ''}`),
  getStudentLearningMaterials: (params?: { subjectId?: number; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.search) qs.set('search', params.search);
    return request<any[]>(`/api/elearning/student/materials${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  getStudentLearningAssignments: (subjectId?: number) =>
    request<any[]>(`/api/elearning/student/assignments${subjectId ? `?subjectId=${subjectId}` : ''}`),
  getStudentLearningCalendar: () => request<{ events: any[] }>('/api/elearning/student/calendar'),
  getStudentReleasedGrades: () => request<any>('/api/elearning/student/grades'),
  getStudentAttendance: (year: number, month: number) =>
    request<any>(`/api/elearning/student/attendance?year=${year}&month=${month}`),
  getStudentLearningNotes: () => request<any[]>('/api/elearning/student/notes'),

  // --- PHASE 9.2: ASSESSMENT, KKM, INDICATORS, INPUT NILAI, CBT IMPORT & DATA RAPOR ---
  getAssessmentPolicies: () => request<any>('/api/assessment/policies'),
  upsertAssessmentPolicy: (payload: Record<string, any>) =>
    request<any>('/api/assessment/policies', { method: 'PUT', body: JSON.stringify(payload) }),
  getAssessmentIndicators: (params?: { subjectId?: number; level?: string }) => {
    const qs = new URLSearchParams();
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.level) qs.set('level', params.level);
    return request<any[]>(`/api/assessment/indicators${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  createAssessmentIndicator: (payload: Record<string, any>) =>
    request<any>('/api/assessment/indicators', { method: 'POST', body: JSON.stringify(payload) }),
  deleteAssessmentIndicator: (id: number) =>
    request<{ success: boolean }>(`/api/assessment/indicators/${id}`, { method: 'DELETE' }),

  getGradeEntries: (params?: { classId?: number; subjectId?: number; componentType?: string }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.componentType) qs.set('componentType', params.componentType);
    return request<any[]>(`/api/assessment/grades${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  saveGradeEntriesBatch: (payload: Record<string, any>) =>
    request<any>('/api/assessment/grades/batch', { method: 'POST', body: JSON.stringify(payload) }),
  getGradeEntryHistory: (id: number) => request<any[]>(`/api/assessment/grades/${id}/history`),
  finalizeGrades: (payload: { class_id: number; subject_id: number; finalize: boolean; reason?: string }) =>
    request<any>('/api/assessment/grades/finalize', { method: 'POST', body: JSON.stringify(payload) }),
  downloadGradeTemplateExcel: async (classId: number) => {
    const token = getStoredToken();
    const res = await fetch(`/api/assessment/grades/template?classId=${classId}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw new Error('Gagal mengunduh template nilai.');
    return res.blob();
  },
  previewGradeExcelImport: (classId: number, base64Data: string) =>
    request<any>('/api/assessment/grades/import-preview', {
      method: 'POST',
      body: JSON.stringify({ class_id: classId, base64Data })
    }),
  downloadGradeEntriesExcel: async (params?: { classId?: number; subjectId?: number; componentType?: string }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set('classId', String(params.classId));
    if (params?.subjectId) qs.set('subjectId', String(params.subjectId));
    if (params?.componentType) qs.set('componentType', params.componentType);
    const token = getStoredToken();
    const res = await fetch(`/api/assessment/grades/export${qs.toString() ? `?${qs.toString()}` : ''}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) throw new Error('Gagal mengekspor daftar nilai.');
    return res.blob();
  },

  getEligibleCbtSchedulesForImport: () => request<any[]>('/api/assessment/cbt-schedules'),
  previewCbtGradeImport: (examScheduleId: number, classId: number, componentType = 'UJIAN_CBT') =>
    request<any>(
      `/api/assessment/cbt-import/preview?examScheduleId=${examScheduleId}&classId=${classId}&componentType=${encodeURIComponent(componentType)}`
    ),
  commitCbtGradeImport: (payload: {
    exam_schedule_id: number;
    class_id: number;
    subject_id?: number;
    component_type?: string;
    title?: string;
  }) => request<any>('/api/assessment/cbt-import/commit', { method: 'POST', body: JSON.stringify(payload) }),

  getReportCardDataset: (classId: number, semester?: string) => {
    const qs = new URLSearchParams({ classId: String(classId) });
    if (semester) qs.set('semester', semester);
    return request<any>(`/api/assessment/report-data?${qs.toString()}`);
  },
  upsertReportCardRecord: (payload: Record<string, any>) =>
    request<any>('/api/assessment/report-data/record', { method: 'POST', body: JSON.stringify(payload) }),

  // --- PHASE 9.3 / 9.5: CBT RAYZEN PERMANENT IDENTITY, THEMES & ADMIN POPUP COOLDOWN ---
  getProductIdentity: () => request<ProductIdentityData>('/api/product-identity'),
  getThemePreference: () => request<{ theme: ThemeMode }>('/api/preferences/theme'),
  updateThemePreference: (theme: ThemeMode) =>
    request<{ theme: ThemeMode }>('/api/preferences/theme', {
      method: 'PUT',
      body: JSON.stringify({ theme })
    }),
  getActiveAdminPromotion: () => request<AdminPromotionCheckResult>('/api/admin/promotion/active'),
  ackAdminPromotion: (action: 'SHOWN' | 'DISMISSED' = 'DISMISSED') =>
    request<{ success: boolean; action: string; recordedAt: string }>('/api/admin/promotion/ack', {
      method: 'POST',
      body: JSON.stringify({ action })
    })
};
