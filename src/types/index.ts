export type UserRole = 'admin' | 'operator' | 'guru' | 'pengawas' | 'peserta';
export type ThemeMode = 'light' | 'dim' | 'dark';

export interface UserSession {
  userId: number;
  username: string;
  fullName: string;
  roleName: UserRole;
  roleDisplayName: string;
  permissions: string[];
  studentId?: number;
  teacherId?: number;
  supervisorId?: number;
  classId?: number;
  departmentId?: number;
  mustChangePassword?: boolean;
  accountSource?: string;
  themePreference?: ThemeMode;
}

export interface SchoolSettings {
  id: number;
  school_name: string;
  npsn: string;
  address: string;
  headmaster: string;
  academic_year: string;
  semester: string;
  timezone: string;
  logo_url: string;
  favicon_url?: string;
  favicon_mime?: string;
  favicon_updated_at?: string | null;
  education_level?: string;
  institution_type?: string;
  curriculum?: string;
  custom_levels_json?: string | null;
  phone: string;
  email: string;
  application_name: string;
  application_short_name: string;
  updated_at: string;
}

export interface Department {
  id: number;
  code: string;
  name: string;
  description: string;
  is_active?: number;
  class_count?: number;
  student_count?: number;
  created_at: string;
}

export interface ClassItem {
  id: number;
  code: string;
  name: string;
  level: string;
  department_id: number;
  academic_year_id: number;
  department_name: string;
  department_code: string;
  student_count: number;
  homeroom_teacher_id?: number | null;
  homeroom_teacher_name?: string | null;
  is_active?: number;
  created_at: string;
}

export interface SubjectItem {
  id: number;
  code: string;
  name: string;
  department_id: number | null;
  level: string | null;
  department_name?: string | null;
  group_type?: string;
  teacher_id?: number | null;
  teacher_name?: string | null;
  is_active?: number;
  created_at: string;
}

export interface StudentItem {
  id: number;
  user_id: number;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: 'L' | 'P';
  class_id: number;
  department_id: number;
  username: string;
  class_name: string;
  level: string;
  department_name: string;
  department_code: string;
  birth_place?: string | null;
  birth_date?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  photo_url?: string | null;
  user_email?: string | null;
  user_phone?: string | null;
  is_active: number;
  created_at: string;
}

export interface TeacherItem {
  id: number;
  user_id: number;
  username: string;
  nip: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  is_active: number;
  subject_count?: number;
  class_count?: number;
  created_at: string;
}

export interface SupervisorItem {
  id: number;
  user_id: number;
  username: string;
  nip: string | null;
  full_name: string;
  room_assignment: string | null;
  phone: string | null;
  email: string | null;
  is_active: number;
  created_at: string;
}

export interface UserAccountItem {
  id: number;
  username: string;
  full_name: string;
  role_id: number;
  role_name: string;
  role_display: string;
  email: string | null;
  phone: string | null;
  is_active: number;
  must_change_password?: number;
  account_source?: 'LOCAL' | 'DAPODIK_AUTO' | string;
  username_edited_manually?: number;
  status_edited_manually?: number;
  student_nis?: string | null;
  student_nisn?: string | null;
  dapodik_student_id?: string | null;
  student_class_name?: string | null;
  teacher_nip?: string | null;
  teacher_nuptk?: string | null;
  dapodik_ptk_id?: string | null;
  created_at: string;
  updated_at: string;
}

export type CompilationStatus =
  | 'BELUM_MULAI'
  | 'SEDANG_DIKERJAKAN'
  | 'MENUNGGU_PEMERIKSAAN'
  | 'PERLU_REVISI'
  | 'SELESAI';

export interface AcademicYearItem {
  id: number;
  code: string;
  name: string;
  semester: string;
  is_active: number;
  created_at: string;
}

export interface QuestionBankItem {
  id: number;
  code: string;
  title: string;
  subject_id: number;
  teacher_id: number | null;
  academic_year_id?: number | null;
  academic_year_name?: string | null;
  academic_year_code?: string | null;
  department_id?: number | null;
  department_name?: string | null;
  department_code?: string | null;
  class_id?: number | null;
  class_name?: string | null;
  class_code?: string | null;
  teacher_name?: string | null;
  teacher_nip?: string | null;
  level: string;
  kkm: number;
  option_count: number;
  total_pg: number;
  total_pgk: number;
  total_matching: number;
  total_short: number;
  total_essay: number;
  weight_pg: number;
  weight_pgk: number;
  weight_matching: number;
  weight_short: number;
  weight_essay: number;
  status: string;
  target_questions?: number;
  compilation_status?: CompilationStatus;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  reviewed_by?: number | null;
  reviewer_name?: string | null;
  revision_notes?: string | null;
  subject_name: string;
  subject_code: string;
  question_count: number;
  valid_question_count?: number;
  invalid_question_count?: number;
  progress_percent?: number;
  needs_mapping?: boolean;
  total_questions?: number;
  last_updated?: string;
  created_at: string;
  updated_at?: string;
}

export interface QuestionBankFilters {
  academicYearId?: number | '';
  level?: string;
  departmentId?: number | '';
  classId?: number | '';
  subjectId?: number | '';
  teacherId?: number | '';
  status?: string;
  search?: string;
  onlyUnmapped?: boolean;
}

export interface MonitoringDashboardResponse {
  summary: {
    totalAssignedTeachers: number;
    teachersNotStarted: number;
    teachersInProgress: number;
    teachersCompleted: number;
    totalBanks: number;
    notStartedCount: number;
    inProgressCount: number;
    waitingReviewCount: number;
    revisionCount: number;
    completedCount: number;
    totalSubjects: number;
    totalQuestions: number;
    totalValidQuestions: number;
  };
  rows: QuestionBankItem[];
}

export interface QuestionOptionItem {
  id?: number;
  question_id?: number;
  option_label: string;
  option_text: string;
  is_correct: number;
  sort_order: number;
}

export interface QuestionItem {
  id: number;
  question_bank_id: number;
  question_number: number;
  question_type: 1 | 2 | 3 | 4 | 5; // 1=PG, 2=PGK, 3=Matching, 4=Short, 5=Essay
  stimulus: string | null;
  question_text: string;
  answer_key: string;
  discussion: string | null;
  difficulty: number;
  points: number;
  media_url?: string | null;
  options?: QuestionOptionItem[];
  is_valid?: boolean;
  validation_errors?: string[];
  created_at: string;
  updated_at?: string;
}

export interface ExamPackageItem {
  id: number;
  code: string;
  title: string;
  academic_year_id: number;
  semester?: string;
  description?: string | null;
  is_active: number;
  academic_year_name?: string;
  schedule_count?: number;
  created_at: string;
}

export interface ExamScheduleItem {
  id: number;
  code: string;
  title: string;
  question_bank_id: number;
  exam_package_id?: number | null;
  exam_package_title?: string | null;
  exam_package_code?: string | null;
  academic_year_id: number;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  target_class_ids: string;
  shuffle_questions: number;
  shuffle_options: number;
  show_results: number;
  require_token: number;
  current_token?: string;
  allow_proctor_reset: number;
  is_active: number;
  created_by_teacher_id?: number | null;
  approval_status: 'draft' | 'pending_approval' | 'approved' | 'rejected';
  rejection_reason?: string | null;
  teacher_creator_name?: string | null;
  question_bank_title: string;
  question_bank_code: string;
  subject_name: string;
  academic_year_name: string;
  total_participants: number;
  active_participants: number;
  completed_participants: number;
  my_session_id?: number | null;
  my_session_status?: string | null;
  created_at: string;
}

export interface EssayAnswerForGradingItem {
  answer_id: number;
  exam_session_id: number;
  question_id: number;
  student_answer: string | null;
  score_awarded: number;
  is_manually_graded: number;
  graded_at?: string | null;
  question_number: number;
  question_text: string;
  stimulus?: string | null;
  answer_key?: string | null;
  max_points: number;
  student_id: number;
  nis: string;
  student_name: string;
  class_name: string;
}

export interface ProctorLiveSession {
  session_id: number;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'BLOCKED';
  started_at: string | null;
  deadline_at?: string | null;
  remaining_seconds: number | null;
  last_active_at: string | null;
  is_locked: number;
  reset_count: number;
  auto_submitted?: number;
  ip_address: string | null;
  student_id: number;
  nis: string;
  student_name: string;
  class_name: string;
  answered_count: number;
  doubtful_count: number;
  total_questions: number;
  warning_count?: number;
  total_violations?: number;
  last_violation_type?: string | null;
  total_score: number | null;
  is_passed: number | null;
}

export interface ItemAnalysisQuestion {
  questionId: number;
  number: number;
  type: number;
  text: string;
  totalAnswered: number;
  totalCorrect: number;
  difficultyIndex: number;
  difficultyCategory: string;
  discriminationIndex: number;
  discriminationCategory: string;
  recommendation: string;
}

export interface BackupHistoryItem {
  id: number;
  filename: string;
  file_size: number;
  backup_type: string;
  created_by: number | null;
  creator_username?: string | null;
  creator_name?: string | null;
  notes?: string | null;
  status: string;
  checksum: string | null;
  created_at: string;
}

export interface AuditLogItem {
  id: number;
  user_id: number | null;
  action: string;
  module: string;
  details: string | null;
  ip_address: string | null;
  created_at: string;
  username: string | null;
  full_name: string | null;
  role_name?: string | null;
}

export interface ItemAnalysisReport {
  schedule: { id: number; code: string; title: string; totalParticipants: number };
  summary: { totalQuestions: number; reliableScoreAverage: number };
  questions: ItemAnalysisQuestion[];
}

export interface StudentCardItem {
  student_id: number;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: 'L' | 'P';
  photo_url: string | null;
  class_id: number;
  class_name: string;
  department_id: number;
  department_name: string;
  department_code: string;
  username: string;
  school_name: string;
  application_name?: string;
  application_short_name?: string;
  academic_year: string;
  headmaster: string;
  logo_url: string;
  participant_number: string;
  room: string;
  session_name: string;
  qr_data: string;
}

export interface ResetTableEstimate {
  table: string;
  label: string;
  count: number;
}

export interface ResetPreservedCategory {
  key: string;
  label: string;
  count?: number;
}

export interface ResetPreview {
  resetType: 'EXAM_DATA' | 'SCHEDULES_SESSIONS' | 'OPERATIONAL_DATA' | 'TOTAL_SYSTEM';
  code: 'A' | 'B' | 'C' | 'D';
  title: string;
  description: string;
  requiredConfirmation: string;
  warningMessage: string;
  dapodikPolicy: string;
  tablesToDelete: ResetTableEstimate[];
  totalRecordsToDelete: number;
  preservedCategories: ResetPreservedCategory[];
  backupStatus: {
    autoBackupMandatory: boolean;
    totalExistingBackups: number;
    lastBackupDate: string | null;
    backupDirectoryLabel: string;
  };
  generatedAt: string;
}

export interface ResetResult {
  success: boolean;
  type: string;
  code?: 'A' | 'B' | 'C' | 'D';
  backupFilename: string;
  backupChecksum?: string;
  deletedCounts?: Record<string, number>;
  totalDeleted?: number;
  deduplicated?: boolean;
  message: string;
  timestamp: string;
}

export interface SystemStats {
  totalStudents: number;
  totalTeachers: number;
  totalSupervisors: number;
  totalClasses: number;
  totalDepartments?: number;
  totalSubjects: number;
  totalQuestionBanks: number;
  totalQuestions: number;
  totalPackages?: number;
  totalSchedules: number;
  totalSessions: number;
  totalAnswers: number;
  totalResults: number;
  totalBackups: number;
  lastBackupDate: string | null;
  lastResetDate: string | null;
}

export interface ParsedQuestionRow {
  rowNum: number;
  questionNumber: number;
  questionType: 1 | 2 | 3 | 4 | 5;
  typeName: string;
  stimulus?: string | null;
  questionText: string;
  options: Array<{ label: string; text: string }>;
  answerKey: string;
  discussion?: string | null;
  difficulty: number;
  points: number;
  isValid: boolean;
  errors: string[];
}

export interface QuestionImportPreview {
  filename: string;
  fileType: 'excel' | 'word';
  totalQuestions: number;
  validCount: number;
  invalidCount: number;
  questions: ParsedQuestionRow[];
}

export interface DapodikEndpointFieldSchema {
  field: string;
  types: string[];
  nonNullCount: number;
  redactedSample: unknown;
}

export interface DapodikEndpointProbeResult {
  endpoint: string;
  optional?: boolean;
  available: boolean;
  httpStatus: number | null;
  connectLatencyMs?: number | null;
  latencyMs: number | null;
  timeoutApplied?: {
    connectTimeoutMs: number;
    responseTimeoutMs: number;
  };
  sampleCount: number;
  rawRowCount?: number;
  totalReported: number | null;
  limitHonored?: boolean | null;
  responseShape?: string;
  envelopeFieldTypes?: Record<string, string>;
  topLevelKeys: string[];
  fields: DapodikEndpointFieldSchema[];
  nestedStructures: Record<
    string,
    { present: boolean; sampleCount: number; fields: DapodikEndpointFieldSchema[] }
  >;
  errorCategory?: string | null;
  errorMessage: string | null;
}

export interface DapodikContractProbeReport {
  probedAt: string;
  host: string;
  port: number;
  npsn: string;
  semesterCode: string | null;
  dapodikVersion: string | null;
  timeoutPolicy?: {
    defaultConnectTimeoutMs: number;
    defaultResponseTimeoutMs: number;
    maxRetries: number;
    perEndpoint: Record<string, { connectTimeoutMs: number; responseTimeoutMs: number }>;
  };
  schoolMatch: {
    localNpsn: string | null;
    dapodikNpsn: string | null;
    dapodikSchoolName: string | null;
    matched: boolean;
  };
  compatibilitySummary: {
    gtkEndpointUsed: 'getGtk' | 'getPTK' | 'NONE';
    getPtkOptionalStatus?: 'NOT_NEEDED_OR_INACTIVE' | 'ACTIVE' | 'BOTH_UNAVAILABLE';
    hasAnggotaRombelNested: boolean;
    hasPembelajaranNested: boolean;
    hasJurusanIdInRombel: boolean;
    hasGetMataPelajaran: boolean;
    mataPelajaranLooksLikeReferenceCatalog?: boolean;
    paginationDetected: boolean;
  };
  endpoints: DapodikEndpointProbeResult[];
  failedEndpoints?: Array<{
    endpoint: string;
    optional: boolean;
    errorCategory: string;
    httpStatus: number | null;
    latencyMs: number | null;
    errorMessage: string;
  }>;
  recommendations: string[];
}

export interface DapodikConfigResponse {
  isConfigured: boolean;
  host: string;
  port: number;
  npsn: string;
  semesterCode: string;
  dapodikVersion: string;
  appName: string;
  hasToken: boolean;
  tokenMasked: string | null;
  lastTestStatus: 'UNCONFIGURED' | 'CONFIGURED' | 'CONNECTED' | 'FAILED';
  lastTestMessage: string | null;
  lastTestedAt: string | null;
  lastProbeSummary: DapodikContractProbeReport | null;
  updatedAt: string | null;
}

export interface DapodikSyncLogItem {
  id: number;
  entity_type: string;
  mode: string;
  status: string;
  total_source: number;
  inserted_count: number;
  updated_count: number;
  skipped_count: number;
  error_count: number;
  summary_message: string | null;
  details_json: string | null;
  triggered_by: number | null;
  triggered_by_username?: string | null;
  triggered_by_name?: string | null;
  started_at: string;
  finished_at: string;
}

export type DapodikSyncEntity = 'SCHOOL' | 'ROMBELS' | 'TEACHERS' | 'STUDENTS' | 'SUBJECT_REFERENCES';

export interface DapodikSchemaStatusResponse {
  schemaVersion: number;
  phase73SchemaReady: boolean;
  phase78SchemaReady?: boolean;
  schoolIdentity: {
    schoolName: string | null;
    npsn: string | null;
    dapodikSchoolIdLinked: boolean;
    dapodikSemesterId: string | null;
    lastSyncedAt: string | null;
  };
  accountProvisionPolicy: string;
  subjectCatalogPolicy: string;
  counts: {
    studentsTotal: number;
    studentsLinkedDapodik: number;
    teachersTotal: number;
    teachersLinkedDapodik: number;
    classesTotal: number;
    classesLinkedDapodik: number;
    departmentsTotal: number;
    departmentsLinkedDapodik: number;
    subjectsTotal: number;
    subjectsLinkedDapodik: number;
    entityMappingsTotal: number;
    rombelMembersTotal: number;
    pembelajaranTotal: number;
    subjectReferencesTotal: number;
    pendingManualAccounts: number;
    autoProvisionedAccountsTotal?: number;
    mustChangePasswordTotal?: number;
    conflictsTotal?: number;
    missingInDapodikTotal?: number;
    nonTeachingGtkCount?: number;
  };
}

export interface DapodikPreviewItem {
  dapodikId: string;
  label: string;
  secondaryKey: string | null;
  action:
    | 'CREATE'
    | 'CREATE_ACCOUNT'
    | 'UPDATE'
    | 'STAGE_MANUAL_ACCOUNT'
    | 'SKIP_NON_TEACHING_GTK'
    | 'SKIP_UNCHANGED'
    | 'SKIP_IGNORED'
    | 'INVALID'
    | 'CONFLICT';
  matchMethod: string;
  localId: number | null;
  note: string | null;
}

export interface DapodikSyncPreviewCounts {
  totalSource: number;
  toCreate: number;
  toUpdate: number;
  toStageManualAccount: number;
  toCreateAccounts: number;
  existingAccounts: number;
  nonTeachingGtkSkipped: number;
  invalidRows: number;
  toSkipUnchanged: number;
  toSkipIgnored: number;
  conflicts: number;
  missingInDapodik: number;
  nestedRombelMembers?: number;
  nestedPembelajaran?: number;
  departmentsToCreate?: number;
  subjectsToCreate?: number;
  subjectsToUpdate?: number;
}

export interface DapodikSyncPreviewResult {
  entityType: DapodikSyncEntity;
  mode: 'PREVIEW';
  previewedAt: string;
  semesterCode?: string | null;
  endpointUsed: string;
  pagesFetched: number;
  paginationStoppedReason: string;
  schoolIdentity: {
    npsn: string;
    schoolName: string | null;
    dapodikSchoolId: string | null;
  };
  activeCbtSessionsCount: number;
  canApplyNow: boolean;
  counts: DapodikSyncPreviewCounts;
  policyNotices: string[];
  sampleItems: DapodikPreviewItem[];
  conflictItems: DapodikPreviewItem[];
}

export interface OneTimeCredentialBatchMeta {
  batchToken: string;
  createdAt: string;
  expiresAt: string;
  count: number;
  studentCount: number;
  teacherCount: number;
}

export interface ProvisionedCredentialRecord {
  userId: number;
  role: 'peserta' | 'guru';
  username: string;
  fullName: string;
  secondaryIdentifier: string | null;
  className?: string | null;
  initialPassword: string;
}

export interface DapodikSyncApplyCounts {
  totalSource: number;
  inserted: number;
  updated: number;
  stagedManualAccount: number;
  accountsCreated: number;
  accountsExisting: number;
  nonTeachingGtkSkipped: number;
  invalidRows: number;
  skipped: number;
  conflicts: number;
  missingFlagged: number;
  nestedRombelMembersSynced?: number;
  nestedPembelajaranSynced?: number;
  departmentsCreated?: number;
  subjectsCreated?: number;
  subjectsUpdated?: number;
}

export interface DapodikSyncApplyResult {
  entityType: DapodikSyncEntity;
  mode: 'APPLY';
  appliedAt: string;
  semesterCode?: string | null;
  endpointUsed: string;
  pagesFetched: number;
  backupFilename: string | null;
  counts: DapodikSyncApplyCounts;
  credentialBatch: OneTimeCredentialBatchMeta | null;
  summaryMessage: string;
}

export interface DapodikFullPreviewResult {
  mode: 'PREVIEW_ALL';
  previewedAt: string;
  semesterCode: string | null;
  schoolIdentity: {
    npsn: string;
    schoolName: string | null;
    dapodikSchoolId: string | null;
  };
  activeCbtSessionsCount: number;
  canApplyNow: boolean;
  kpi: {
    totalStudents: number;
    totalTeachers: number;
    totalRombels: number;
    totalDepartmentsToCreate: number;
    totalActiveSubjectsFromPembelajaran: number;
    newAccountsToCreate: number;
    existingAccounts: number;
    nonTeachingGtkSkipped: number;
    conflicts: number;
    invalidRows: number;
    missingInDapodik: number;
  };
  entities: Record<'SCHOOL' | 'ROMBELS' | 'TEACHERS' | 'STUDENTS', DapodikSyncPreviewResult>;
  subjectReferences?: DapodikSyncPreviewResult;
  policyNotices: string[];
}

export interface DapodikFullApplyResult {
  mode: 'APPLY_ALL';
  appliedAt: string;
  semesterCode: string | null;
  backupFilename: string | null;
  schoolIdentity: {
    npsn: string;
    schoolName: string | null;
    dapodikSchoolId: string | null;
  };
  kpi: {
    totalStudentsSynced: number;
    totalTeachersSynced: number;
    totalRombelsSynced: number;
    departmentsCreated: number;
    activeSubjectsCreated: number;
    activeSubjectsUpdated: number;
    accountsCreated: number;
    accountsExisting: number;
    nonTeachingGtkSkipped: number;
    conflicts: number;
    invalidRows: number;
    missingFlagged: number;
  };
  entities: Record<'SCHOOL' | 'ROMBELS' | 'TEACHERS' | 'STUDENTS', DapodikSyncApplyCounts>;
  subjectReferences?: DapodikSyncApplyCounts;
  credentialBatch: OneTimeCredentialBatchMeta | null;
  summaryMessage: string;
}

export interface DapodikMappingRow {
  id: number;
  entity_type: string;
  dapodik_id: string;
  dapodik_secondary_key: string | null;
  dapodik_label: string | null;
  local_table: string | null;
  local_id: number | null;
  match_method: string;
  mapping_status: string;
  account_provision_status: string;
  metadata_json: string | null;
  last_seen_at: string | null;
  updated_at: string | null;
}

export interface DapodikPendingAccountRow {
  id: number;
  entity_type: 'STUDENT' | 'TEACHER';
  dapodik_id: string;
  secondary_identifier: string | null;
  full_name: string;
  gender: string | null;
  dapodik_rombel_id: string | null;
  suggested_class_id: number | null;
  suggested_class_name?: string | null;
  suggested_department_id: number | null;
  suggested_department_name?: string | null;
  status: string;
  linked_local_id: number | null;
  payload_summary_json: string | null;
  last_synced_at: string | null;
  updated_at: string | null;
}

export interface DapodikSubjectReferenceRow {
  id: number;
  dapodik_subject_id: string;
  name: string;
  kurikulum_id: string | null;
  is_active_in_school: number;
  mapped_subject_id: number | null;
  mapped_subject_code?: string | null;
  mapped_subject_name?: string | null;
  last_synced_at: string | null;
}

// ============================================================================
// PHASE 9 — REORGANISASI MENU & MODUL OPERASIONAL UJIAN
// ============================================================================

export interface AcademicYearDetailedItem extends AcademicYearItem {
  dapodik_semester_id?: string | null;
  schedule_count?: number;
  bank_count?: number;
}

export interface ExtracurricularItem {
  id: number;
  code: string;
  name: string;
  coach_teacher_id?: number | null;
  coach_name?: string | null;
  coach_nip?: string | null;
  schedule_info?: string | null;
  description?: string | null;
  is_active: number;
  member_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ExtracurricularMemberItem {
  id: number;
  extracurricular_id: number;
  student_id: number;
  academic_year_id: number;
  predicate: 'A' | 'B' | 'C' | 'D';
  notes?: string | null;
  nis: string;
  nisn?: string | null;
  full_name: string;
  class_name: string;
  department_code: string;
  updated_at?: string;
}

export interface ExamTimeSessionItem {
  id: number;
  code: string;
  name: string;
  start_time: string;
  end_time: string;
  is_active: number;
  assigned_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ExamRoomItem {
  id: number;
  code: string;
  name: string;
  location?: string | null;
  capacity: number;
  supervisor_id?: number | null;
  supervisor_name?: string | null;
  supervisor_nip?: string | null;
  is_active: number;
  assigned_count?: number;
  created_at?: string;
  updated_at?: string;
}

export interface ParticipantAssignmentRow {
  student_id: number;
  nis: string;
  nisn?: string | null;
  full_name: string;
  gender?: string | null;
  class_id: number;
  class_name: string;
  department_id: number;
  department_code: string;
  department_name: string;
  username: string;
  assignment_id?: number | null;
  exam_room_id?: number | null;
  exam_time_session_id?: number | null;
  participant_number?: string | null;
  seat_number?: number | null;
  room_code?: string | null;
  room_name?: string | null;
  room_capacity?: number | null;
  session_code?: string | null;
  session_name?: string | null;
  session_start_time?: string | null;
  session_end_time?: string | null;
}

export interface ParticipantAssignmentsResponse {
  rows: ParticipantAssignmentRow[];
  summary: {
    academicYearId: number;
    totalStudents: number;
    assignedRoomSession: number;
    withParticipantNumber: number;
  };
}

export interface ExamAnnouncementItem {
  id: number;
  title: string;
  content: string;
  target_role: 'ALL' | 'peserta' | 'guru' | 'pengawas' | 'operator';
  priority: 'NORMAL' | 'IMPORTANT' | 'URGENT';
  is_active: number;
  published_at: string;
  expires_at?: string | null;
  created_by?: number | null;
  creator_name?: string | null;
  creator_username?: string | null;
}

export interface GradeRecapScheduleCol {
  id: number;
  code: string;
  title: string;
  exam_package_id: number | null;
  package_name: string | null;
  subject_id: number;
  subject_code: string;
  subject_name: string;
}

export interface GradeRecapStudentRow {
  student_id: number;
  nis: string;
  nisn: string | null;
  participant_number: string;
  full_name: string;
  class_id: number;
  class_name: string;
  department_code: string;
  scores: Record<number, number | null>;
  completed_exams: number;
  average_score: number | null;
  highest_score: number | null;
  lowest_score: number | null;
  predicate: string;
  kkm_status: 'TUNTAS' | 'BELUM_TUNTAS' | 'BELUM_ADA_NILAI';
}

export interface GradeRecapResponse {
  academicYearId: number;
  kkm: number;
  thresholds: { grade_a_min: number; grade_b_min: number; grade_c_min: number };
  schedules: GradeRecapScheduleCol[];
  rows: GradeRecapStudentRow[];
  summary: {
    totalStudents: number;
    totalSchedules: number;
    studentsWithScores: number;
    passedCount: number;
    failedCount: number;
    classAverage: number | null;
  };
}

export interface ReportCardSettingsData {
  id?: number | null;
  academic_year_id: number;
  report_title: string;
  curriculum_label: string;
  kkm_default: number;
  weight_daily: number;
  weight_midterm: number;
  weight_final: number;
  grade_a_min: number;
  grade_b_min: number;
  grade_c_min: number;
  show_rank: boolean;
  show_extracurricular: boolean;
  show_attendance: boolean;
  principal_name?: string | null;
  principal_nip?: string | null;
  city_name: string;
  issue_date?: string | null;
  notes?: string | null;
  updated_at?: string | null;
}

export interface ReportCardSettingsResponse {
  settings: ReportCardSettingsData;
  isConfigured: boolean;
  academicYear: AcademicYearItem;
  readiness: {
    totalActiveStudents: number;
    totalExamResults: number;
    totalStudentsWithResults: number;
    totalScheduledSubjects: number;
    totalExtracurricularEnrollments: number;
  };
}

// --- PHASE 9.1 TYPES ---

export interface SetupStatusResponse {
  setupRequired: boolean;
  hasAdminAccount: boolean;
  appVersion: string;
  productVersion?: string;
  productName?: string;
  productReleaseLabel?: string;
  brandName?: string;
  creator?: string;
  copyrightNotice?: string;
  licenseName?: string;
  releaseChannel: string;
  schemaVersion: number;
  schoolName: string;
  applicationName: string;
}

export interface SystemInfoResponse {
  appVersion: string;
  productVersion?: string;
  productName?: string;
  productReleaseLabel?: string;
  brandName?: string;
  creator?: string;
  copyrightNotice?: string;
  licenseName?: string;
  releaseChannel: string;
  schemaVersion: number;
  expectedSchemaVersion: number;
  schemaCompatible: boolean;
  dbIntegrity: string;
  journalMode: string;
  synchronousMode: number;
  dbSizeBytes: number;
  backupCount: number;
  lastBackup: { filename: string; created_at: string; file_size: number } | null;
  adminCount: number;
  dapodikConfigured: boolean;
  nodeVersion: string;
  uptimeSeconds: number;
  timezone: string;
}

export type StudentImportMode = 'CREATE_ONLY' | 'UPSERT_EXISTING';

export interface StudentImportPreviewRow {
  rowNum: number;
  nis: string;
  nisn: string;
  fullName: string;
  gender: 'L' | 'P';
  classInput: string;
  resolvedClassId: number | null;
  resolvedClassName: string | null;
  resolvedDepartmentId: number | null;
  username: string;
  existingStudentId: number | null;
  action: 'CREATE' | 'UPDATE' | 'SKIP' | 'ERROR';
  isValid: boolean;
  errors: string[];
}

export interface StudentImportPreviewResult {
  filename: string;
  mode: StudentImportMode;
  totalRows: number;
  validCount: number;
  createCount: number;
  updateCount: number;
  skipCount: number;
  errorCount: number;
  rows: StudentImportPreviewRow[];
}

export interface StudentImportCommitResult {
  totalRows: number;
  imported: number;
  updated?: number;
  skipped: number;
  failed?: number;
  errors: string[];
  errorRows?: Array<{ rowNum: number; nis: string; fullName: string; classInput: string; username: string; error: string }>;
  errorReportCsv?: string | null;
  credentialBatch?: OneTimeCredentialBatchMeta | null;
  idempotentReplay?: boolean;
}

export interface StudentProfileData {
  student_id: number;
  user_id: number;
  username: string;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: string;
  class_id: number;
  class_name: string;
  class_code: string;
  department_id: number;
  department_name: string;
  department_code: string;
  account_source: string;
  must_change_password: boolean;
  participant_number: string | null;
  room_name: string | null;
  room_location: string | null;
  session_name: string | null;
  session_time: string | null;
  seat_number: number | null;
  academic_year_name: string | null;
}

export interface StudentExamHistoryItem {
  session_id: number;
  exam_schedule_id: number;
  schedule_code: string;
  schedule_title: string;
  subject_name: string;
  subject_code: string;
  academic_year_name: string;
  duration_minutes: number;
  kkm: number;
  session_status: string;
  started_at: string | null;
  finished_at: string | null;
  auto_submitted: boolean;
  show_results: boolean;
  result_status: 'DIRILIS' | 'MENUNGGU_RILIS' | 'BELUM_SELESAI';
  total_score: number | null;
  pg_score: number | null;
  pgk_score: number | null;
  matching_score: number | null;
  short_score: number | null;
  essay_score: number | null;
  is_passed: boolean | null;
  graded_at: string | null;
}

export interface TeacherProfileData {
  teacher_id: number;
  user_id: number;
  username: string;
  nip: string | null;
  nuptk: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  subject_count: number;
  bank_count: number;
  schedule_count: number;
}

export interface TeacherClassGradesResponse {
  teacher_subjects: Array<{ id: number; code: string; name: string }>;
  classes: Array<{ id: number; code: string; name: string; level: string }>;
  schedules: Array<{
    id: number;
    code: string;
    title: string;
    kkm: number;
    subject_id: number;
    subject_code: string;
    subject_name: string;
  }>;
  summary: {
    totalStudents: number;
    gradedStudents: number;
    passedStudents: number;
    remedialStudents: number;
    passRatePercent: number;
    averageScore: number | null;
  };
  rows: Array<{
    student_id: number;
    nis: string;
    full_name: string;
    class_id: number;
    class_name: string;
    scores: Record<number, number | null>;
    completed_exams: number;
    average_score: number | null;
    kkm: number;
    status: 'TUNTAS' | 'REMEDIAL' | 'BELUM_UJIAN';
  }>;
}

export interface QuestionBankManuscriptResponse {
  school: Record<string, any>;
  bank: Record<string, any>;
  questions: Array<Record<string, any>>;
  generated_at: string;
}

export interface RoomSupervisorRosterResponse {
  school: Record<string, any>;
  academicYear: { id: number; name: string; semester: string } | null;
  rooms: Array<{
    id: number;
    code: string;
    name: string;
    location: string | null;
    capacity: number;
    is_active: number;
    supervisor_name: string | null;
    supervisor_nip: string | null;
    supervisor_phone: string | null;
    assigned_students: number;
  }>;
  sessions: Array<{
    id: number;
    code: string;
    name: string;
    start_time: string;
    end_time: string;
    is_active: number;
    assigned_students: number;
  }>;
  generated_at: string;
}

export interface ExamExecutionSummaryResponse {
  school: Record<string, any>;
  schedules: Array<{
    id: number;
    code: string;
    title: string;
    start_time: string;
    end_time: string;
    duration_minutes: number;
    kkm: number;
    subject_name: string;
    academic_year_name: string;
    target_students: number;
    started_count: number;
    in_progress_count: number;
    submitted_count: number;
    blocked_count: number;
    not_started_count: number;
    violation_count: number;
    avg_score: number | null;
    passed_count: number;
  }>;
  generated_at: string;
}

// --- PHASE 9.2 TYPES: FAVICON, MULTI-LEVEL, CLOUDFLARE, E-LEARNING & ASSESSMENT ---

export interface CloudflareSettingsResponse {
  public_url: string | null;
  status: 'UNCONFIGURED' | 'SAVED' | 'REACHABLE' | 'UNREACHABLE';
  status_label: string;
  last_checked_at: string | null;
  last_check_reachable: boolean | null;
  last_check_http_status: number | null;
  last_check_message: string | null;
  notes: string | null;
  updated_at: string | null;
  local_info: {
    port: number;
    localhost_url: string;
    lan_addresses: string[];
    service_status_note: string;
  };
}

export interface ElearningSettingsData {
  enabled: boolean;
  module_name: string;
  description: string;
  learning_period: string;
  allow_teacher_schedule_manage: boolean;
  default_allow_late_submission: boolean;
  allowed_file_types: string[];
  max_file_size_mb: number;
  default_material_status: 'DRAFT' | 'PUBLISHED';
  notifications_enabled: boolean;
  grading_policy: {
    defaultMaxScore: number;
    showGradesImmediately: boolean;
    allowResubmitDefault: boolean;
  };
  material_categories: string[];
  assignment_types: string[];
  teacher_access_enabled: boolean;
  student_access_enabled: boolean;
  updated_at?: string | null;
}

export interface LearningAttachmentItem {
  id: number;
  owner_type: 'MATERIAL' | 'ASSIGNMENT' | 'SUBMISSION';
  owner_id: number;
  original_filename: string;
  mime_type: string;
  file_size: number;
  created_at: string;
}

export interface LearningScheduleItem {
  id: number;
  academic_year_id: number;
  academic_year_name?: string;
  semester: 'Ganjil' | 'Genap';
  class_id: number;
  class_name: string;
  class_code: string;
  class_level?: string;
  subject_id: number;
  subject_name: string;
  subject_code: string;
  teacher_id?: number | null;
  teacher_name?: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
  room_location?: string | null;
  notes?: string | null;
}

export interface LearningMaterialItem {
  id: number;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  teacher_id: number;
  teacher_name: string;
  topic: string;
  category: string;
  title: string;
  content_html?: string | null;
  video_url?: string | null;
  external_url?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED';
  publish_at?: string | null;
  read_count?: number;
  is_read?: boolean;
  attachments: LearningAttachmentItem[];
  created_at: string;
}

export interface LearningAssignmentItem {
  id: number;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  teacher_id: number;
  teacher_name: string;
  title: string;
  description?: string | null;
  instructions_html?: string | null;
  assignment_type: string;
  answer_format: 'TEXT' | 'FILE' | 'LINK' | 'MIXED';
  start_at?: string | null;
  due_at: string;
  weight: number;
  max_score: number;
  allow_resubmit: number;
  allow_late: number;
  show_grade_to_student: number;
  status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED';
  total_students?: number;
  submitted_count?: number;
  graded_count?: number;
  attachments: LearningAttachmentItem[];
  my_submission?: {
    id: number;
    answer_text?: string | null;
    submission_url?: string | null;
    submitted_at: string;
    is_late: number;
    attempt_number: number;
    status: 'SUBMITTED' | 'GRADED' | 'REVISION_REQUESTED';
    score: number | null;
    feedback?: string | null;
    grade_hidden?: boolean;
    attachments: LearningAttachmentItem[];
  } | null;
  created_at: string;
}

export interface TeacherNoteItem {
  id: number;
  student_id: number;
  student_name: string;
  student_nis: string;
  class_id: number;
  class_name: string;
  subject_id?: number | null;
  subject_name?: string | null;
  teacher_id: number;
  teacher_name: string;
  category: 'PERKEMBANGAN' | 'PERILAKU' | 'AKADEMIK' | 'TINDAK_LANJUT';
  title: string;
  content: string;
  visibility: 'INTERNAL' | 'STUDENT_VISIBLE';
  note_date: string;
  created_at: string;
}

export interface AssessmentPolicyData {
  id?: number;
  academic_year_id: number;
  semester: 'Ganjil' | 'Genap';
  subject_id: number | null;
  subject_name?: string | null;
  grading_term: 'KKM' | 'KKTP';
  kkm: number;
  min_score: number;
  weight_tugas: number;
  weight_harian: number;
  weight_ujian: number;
  weight_praktik: number;
  weight_proyek: number;
  custom_components: Array<{ name: string; weight: number }>;
  empty_score_policy: 'IGNORE' | 'ZERO';
  rounding_mode: 'ROUND' | 'FLOOR' | 'CEIL';
  updated_at?: string | null;
}

export interface AssessmentIndicatorItem {
  id: number;
  subject_id: number;
  subject_name: string;
  subject_code: string;
  level: string;
  class_id?: number | null;
  class_name?: string | null;
  code: string;
  title: string;
  competency_desc?: string | null;
  min_score: number;
  max_score: number;
  predicate: string;
  achievement_desc: string;
}

export interface GradeEntryItem {
  id: number;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  student_id: number;
  nis: string;
  student_name: string;
  component_type: 'HARIAN' | 'TUGAS' | 'UJIAN_CBT' | 'PRAKTIK' | 'PROYEK' | 'CUSTOM';
  title: string;
  score: number;
  notes?: string | null;
  source_type: 'MANUAL' | 'ASSIGNMENT' | 'CBT_IMPORT' | 'EXCEL_IMPORT';
  source_ref_id?: number | null;
  is_released: number;
  is_finalized: number;
  created_at: string;
  updated_at: string;
}

// --- PHASE 9.3 / 9.5: CBT RAYZEN PERMANENT IDENTITY, THEMES & ADMIN POPUP ---

export interface PermanentZenproMessageData {
  eyebrow: string;
  title: string;
  leadStatement: string;
  paragraphs: readonly string[];
  emphasisLine: string;
  reflectionLine: string;
  closingNote: string;
  highlightQuote: string;
  signature: string;
  copyrightNotice: string;
  isPermanent: true;
}

export interface ZenproContactConfig {
  brandName?: string;
  officialWebsite: string;
  officialEmail: string;
  officialWhatsapp: string;
  officialWhatsappInternational?: string;
  officialWhatsappUrl?: string;
  whatsappCtaLabel?: string;
  whatsappHelperNote?: string;
  donationEnabled: boolean;
  donationHeadline: string;
  donationDescription: string;
  donationQrisUrl: string;
  donationBankName: string;
  donationAccountNumber: string;
  donationAccountHolder: string;
  isPermanent?: true;
  updatedAt: string | null;
}

export interface ProductIdentityData {
  productName: string;
  productShortName: string;
  brandName: string;
  brandTagline: string;
  creator: string;
  copyrightHolder: string;
  copyrightYear: number;
  copyrightNotice: string;
  productCategory: string;
  productVersion: string;
  productReleaseLabel: string;
  internalVersion: string;
  legacyProductName: string;
  legacyBaselineVersion: string;
  licenseName: string;
  licenseVersion?: string;
  licenseDisplay?: string;
  licenseType: string;
  licenseSummary: string;
  permanentMessage?: PermanentZenproMessageData;
  contact: ZenproContactConfig;
}

export interface AdminPromotionCheckResult {
  shouldShow: boolean;
  reason: string;
  cooldownMinutes: number;
  nextEligibleAt: string | null;
  promotion: PermanentZenproMessageData | null;
  contact?: {
    brandName: string;
    officialWhatsapp: string;
    officialWhatsappInternational: string;
    officialWhatsappUrl: string;
    whatsappCtaLabel?: string;
    whatsappHelperNote?: string;
    isPermanent?: true;
  };
}






