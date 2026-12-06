import { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '../db/connection.js';

export type DapodikEntityType =
  | 'SCHOOL'
  | 'SEMESTER'
  | 'DEPARTMENT'
  | 'CLASS'
  | 'SUBJECT'
  | 'STUDENT'
  | 'TEACHER'
  | 'ANGGOTA_ROMBEL'
  | 'PEMBELAJARAN';

export type DapodikMatchMethod =
  | 'UUID'
  | 'NISN'
  | 'NIPD'
  | 'NIP'
  | 'NUPTK'
  | 'CODE'
  | 'NAME_NORMALIZED'
  | 'MAPPING_TABLE'
  | 'MANUAL'
  | 'UNMATCHED';

export type DapodikMappingStatus = 'MAPPED' | 'PENDING' | 'CONFLICT' | 'MISSING_IN_DAPODIK' | 'IGNORED';

export type AccountProvisionStatus = 'NOT_REQUIRED' | 'MANUAL_PENDING' | 'PROVISIONED';

export interface IdentityMatchResult {
  matched: boolean;
  localTable: string | null;
  localId: number | null;
  matchMethod: DapodikMatchMethod;
  conflictReason: string | null;
  requiresManualAccount: boolean;
}

export function normalizeExternalId(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed || trimmed === '-' || trimmed === '0') return null;
  return trimmed;
}

export function normalizeDigitsOnly(value: unknown): string | null {
  const norm = normalizeExternalId(value);
  if (!norm) return null;
  const digits = norm.replace(/\D+/g, '');
  if (!digits || /^0+$/.test(digits)) return null;
  return digits;
}

export function isValidNisn(value: unknown): boolean {
  const digits = normalizeDigitsOnly(value);
  return Boolean(digits && /^\d{10}$/.test(digits));
}

export function isValidNip(value: unknown): boolean {
  const digits = normalizeDigitsOnly(value);
  return Boolean(digits && /^\d{18}$/.test(digits));
}

export function isValidNuptk(value: unknown): boolean {
  const digits = normalizeDigitsOnly(value);
  return Boolean(digits && /^\d{16}$/.test(digits));
}

export function normalizeLabelForMatch(value: unknown): string {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deterministic student identity matching (anti-duplication):
 * 1. dapodik_student_id (UUID)
 * 2. nisn (10 digits)
 * 3. nis === nipd (school local student ID)
 * Never auto-merges on name alone; never creates user accounts automatically.
 */
export function resolveStudentMatch(
  candidate: {
    pesertaDidikId?: string | null;
    nisn?: string | null;
    nipd?: string | null;
  },
  db: DatabaseSync = getDatabase()
): IdentityMatchResult {
  const uuid = normalizeExternalId(candidate.pesertaDidikId);
  const nisn = isValidNisn(candidate.nisn) ? normalizeDigitsOnly(candidate.nisn) : null;
  const nipd = normalizeExternalId(candidate.nipd);

  if (uuid) {
    const byUuid = db
      .prepare('SELECT id FROM students WHERE dapodik_student_id = ?')
      .get(uuid) as { id: number } | undefined;
    if (byUuid) {
      return {
        matched: true,
        localTable: 'students',
        localId: byUuid.id,
        matchMethod: 'UUID',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  if (nisn) {
    const byNisn = db
      .prepare('SELECT id, dapodik_student_id FROM students WHERE nisn = ?')
      .get(nisn) as { id: number; dapodik_student_id: string | null } | undefined;
    if (byNisn) {
      if (byNisn.dapodik_student_id && uuid && byNisn.dapodik_student_id !== uuid) {
        return {
          matched: false,
          localTable: 'students',
          localId: byNisn.id,
          matchMethod: 'NISN',
          conflictReason: `NISN cocok dengan siswa lokal #${byNisn.id}, namun tertaut ke UUID Dapodik lain.`,
          requiresManualAccount: false
        };
      }
      return {
        matched: true,
        localTable: 'students',
        localId: byNisn.id,
        matchMethod: 'NISN',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  if (nipd) {
    const byNis = db
      .prepare('SELECT id, dapodik_student_id FROM students WHERE nis = ?')
      .get(nipd) as { id: number; dapodik_student_id: string | null } | undefined;
    if (byNis) {
      if (byNis.dapodik_student_id && uuid && byNis.dapodik_student_id !== uuid) {
        return {
          matched: false,
          localTable: 'students',
          localId: byNis.id,
          matchMethod: 'NIPD',
          conflictReason: `NIPD/NIS cocok dengan siswa lokal #${byNis.id}, namun tertaut ke UUID Dapodik lain.`,
          requiresManualAccount: false
        };
      }
      return {
        matched: true,
        localTable: 'students',
        localId: byNis.id,
        matchMethod: 'NIPD',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  // Unmatched Dapodik student -> awaits manual Operator account provisioning (Phase 7.2.2 Policy C)
  return {
    matched: false,
    localTable: null,
    localId: null,
    matchMethod: 'UNMATCHED',
    conflictReason: null,
    requiresManualAccount: true
  };
}

/**
 * Deterministic teacher/GTK identity matching (supports private SMK teachers without NIP):
 * 1. dapodik_ptk_id (UUID)
 * 2. nip (18 digits)
 * 3. nuptk (16 digits)
 * Never auto-merges on name alone; never creates user accounts automatically.
 */
export function resolveTeacherMatch(
  candidate: {
    ptkId?: string | null;
    nip?: string | null;
    nuptk?: string | null;
  },
  db: DatabaseSync = getDatabase()
): IdentityMatchResult {
  const uuid = normalizeExternalId(candidate.ptkId);
  const nip = isValidNip(candidate.nip) ? normalizeDigitsOnly(candidate.nip) : null;
  const nuptk = isValidNuptk(candidate.nuptk) ? normalizeDigitsOnly(candidate.nuptk) : null;

  if (uuid) {
    const byUuid = db
      .prepare('SELECT id FROM teachers WHERE dapodik_ptk_id = ?')
      .get(uuid) as { id: number } | undefined;
    if (byUuid) {
      return {
        matched: true,
        localTable: 'teachers',
        localId: byUuid.id,
        matchMethod: 'UUID',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  if (nip) {
    const byNip = db
      .prepare('SELECT id, dapodik_ptk_id FROM teachers WHERE nip = ?')
      .get(nip) as { id: number; dapodik_ptk_id: string | null } | undefined;
    if (byNip) {
      if (byNip.dapodik_ptk_id && uuid && byNip.dapodik_ptk_id !== uuid) {
        return {
          matched: false,
          localTable: 'teachers',
          localId: byNip.id,
          matchMethod: 'NIP',
          conflictReason: `NIP cocok dengan guru lokal #${byNip.id}, namun tertaut ke ptk_id Dapodik lain.`,
          requiresManualAccount: false
        };
      }
      return {
        matched: true,
        localTable: 'teachers',
        localId: byNip.id,
        matchMethod: 'NIP',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  if (nuptk) {
    const byNuptk = db
      .prepare('SELECT id, dapodik_ptk_id FROM teachers WHERE nuptk = ?')
      .get(nuptk) as { id: number; dapodik_ptk_id: string | null } | undefined;
    if (byNuptk) {
      if (byNuptk.dapodik_ptk_id && uuid && byNuptk.dapodik_ptk_id !== uuid) {
        return {
          matched: false,
          localTable: 'teachers',
          localId: byNuptk.id,
          matchMethod: 'NUPTK',
          conflictReason: `NUPTK cocok dengan guru lokal #${byNuptk.id}, namun tertaut ke ptk_id Dapodik lain.`,
          requiresManualAccount: false
        };
      }
      return {
        matched: true,
        localTable: 'teachers',
        localId: byNuptk.id,
        matchMethod: 'NUPTK',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  return {
    matched: false,
    localTable: null,
    localId: null,
    matchMethod: 'UNMATCHED',
    conflictReason: null,
    requiresManualAccount: true
  };
}

/**
 * Deterministic class/rombel matching:
 * 1. dapodik_rombel_id (UUID)
 * 2. normalized name/code match within target academic_year_id (or active academic year)
 */
export function resolveClassMatch(
  candidate: {
    rombonganBelajarId?: string | null;
    nama?: string | null;
    academicYearId?: number | null;
  },
  db: DatabaseSync = getDatabase()
): IdentityMatchResult {
  const uuid = normalizeExternalId(candidate.rombonganBelajarId);
  if (uuid) {
    const byUuid = db
      .prepare('SELECT id FROM classes WHERE dapodik_rombel_id = ?')
      .get(uuid) as { id: number } | undefined;
    if (byUuid) {
      return {
        matched: true,
        localTable: 'classes',
        localId: byUuid.id,
        matchMethod: 'UUID',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  const targetNorm = normalizeLabelForMatch(candidate.nama);
  if (targetNorm) {
    const rows = (
      candidate.academicYearId
        ? db
            .prepare('SELECT id, code, name, dapodik_rombel_id FROM classes WHERE academic_year_id = ?')
            .all(candidate.academicYearId)
        : db.prepare('SELECT id, code, name, dapodik_rombel_id FROM classes').all()
    ) as Array<{ id: number; code: string; name: string; dapodik_rombel_id: string | null }>;

    const matchedRows = rows.filter(
      (r) => normalizeLabelForMatch(r.name) === targetNorm || normalizeLabelForMatch(r.code) === targetNorm
    );

    if (matchedRows.length === 1) {
      const m = matchedRows[0];
      if (m.dapodik_rombel_id && uuid && m.dapodik_rombel_id !== uuid) {
        return {
          matched: false,
          localTable: 'classes',
          localId: m.id,
          matchMethod: 'NAME_NORMALIZED',
          conflictReason: `Nama kelas cocok dengan kelas lokal #${m.id}, namun tertaut ke rombongan_belajar_id lain.`,
          requiresManualAccount: false
        };
      }
      return {
        matched: true,
        localTable: 'classes',
        localId: m.id,
        matchMethod: 'NAME_NORMALIZED',
        conflictReason: null,
        requiresManualAccount: false
      };
    }

    if (matchedRows.length > 1) {
      return {
        matched: false,
        localTable: 'classes',
        localId: null,
        matchMethod: 'NAME_NORMALIZED',
        conflictReason: `Ditemukan ${matchedRows.length} kelas lokal dengan nama serupa "${candidate.nama}". Memerlukan pemetaan manual.`,
        requiresManualAccount: false
      };
    }
  }

  return {
    matched: false,
    localTable: null,
    localId: null,
    matchMethod: 'UNMATCHED',
    conflictReason: null,
    requiresManualAccount: false
  };
}

/**
 * Deterministic department/jurusan matching:
 * 1. departments.dapodik_jurusan_id
 * 2. dapodik_entity_mappings (entity_type = 'DEPARTMENT')
 * 3. normalized name/code
 */
export function resolveDepartmentMatch(
  candidate: {
    jurusanId?: string | null;
    jurusanName?: string | null;
  },
  db: DatabaseSync = getDatabase()
): IdentityMatchResult {
  const jurusanId = normalizeExternalId(candidate.jurusanId);

  if (jurusanId) {
    const byId = db
      .prepare('SELECT id FROM departments WHERE dapodik_jurusan_id = ?')
      .get(jurusanId) as { id: number } | undefined;
    if (byId) {
      return {
        matched: true,
        localTable: 'departments',
        localId: byId.id,
        matchMethod: 'UUID',
        conflictReason: null,
        requiresManualAccount: false
      };
    }

    const byMapping = db
      .prepare(
        `SELECT local_id FROM dapodik_entity_mappings
         WHERE entity_type = 'DEPARTMENT' AND dapodik_id = ? AND mapping_status = 'MAPPED' AND local_id IS NOT NULL`
      )
      .get(jurusanId) as { local_id: number } | undefined;
    if (byMapping) {
      return {
        matched: true,
        localTable: 'departments',
        localId: byMapping.local_id,
        matchMethod: 'MAPPING_TABLE',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  const targetNorm = normalizeLabelForMatch(candidate.jurusanName);
  if (targetNorm) {
    const rows = db
      .prepare('SELECT id, code, name FROM departments')
      .all() as Array<{ id: number; code: string; name: string }>;

    const matched = rows.filter(
      (r) => normalizeLabelForMatch(r.name) === targetNorm || normalizeLabelForMatch(r.code) === targetNorm
    );
    if (matched.length === 1) {
      return {
        matched: true,
        localTable: 'departments',
        localId: matched[0].id,
        matchMethod: 'NAME_NORMALIZED',
        conflictReason: null,
        requiresManualAccount: false
      };
    }
  }

  return {
    matched: false,
    localTable: null,
    localId: null,
    matchMethod: 'UNMATCHED',
    conflictReason: null,
    requiresManualAccount: false
  };
}

export function upsertEntityMapping(
  input: {
    entityType: DapodikEntityType;
    dapodikId: string;
    dapodikSecondaryKey?: string | null;
    dapodikLabel?: string | null;
    localTable?: string | null;
    localId?: number | null;
    matchMethod: DapodikMatchMethod;
    mappingStatus: DapodikMappingStatus;
    accountProvisionStatus?: AccountProvisionStatus;
    metadata?: Record<string, unknown> | null;
    updatedBy?: number | null;
  },
  db: DatabaseSync = getDatabase()
) {
  const cleanDapodikId = normalizeExternalId(input.dapodikId);
  if (!cleanDapodikId) {
    throw new Error('dapodikId wajib diisi saat menyimpan pemetaan entitas Dapodik.');
  }

  db.prepare(`
    INSERT INTO dapodik_entity_mappings (
      entity_type, dapodik_id, dapodik_secondary_key, dapodik_label,
      local_table, local_id, match_method, mapping_status, account_provision_status,
      metadata_json, last_seen_at, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(entity_type, dapodik_id) DO UPDATE SET
      dapodik_secondary_key = excluded.dapodik_secondary_key,
      dapodik_label = excluded.dapodik_label,
      local_table = excluded.local_table,
      local_id = excluded.local_id,
      match_method = excluded.match_method,
      mapping_status = excluded.mapping_status,
      account_provision_status = excluded.account_provision_status,
      metadata_json = excluded.metadata_json,
      last_seen_at = CURRENT_TIMESTAMP,
      updated_by = excluded.updated_by,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    input.entityType,
    cleanDapodikId,
    input.dapodikSecondaryKey ?? null,
    input.dapodikLabel ?? null,
    input.localTable ?? null,
    input.localId ?? null,
    input.matchMethod,
    input.mappingStatus,
    input.accountProvisionStatus ?? 'NOT_REQUIRED',
    input.metadata ? JSON.stringify(input.metadata) : null,
    input.updatedBy ?? null
  );

  return db
    .prepare('SELECT * FROM dapodik_entity_mappings WHERE entity_type = ? AND dapodik_id = ?')
    .get(input.entityType, cleanDapodikId);
}

export function getDapodikSchemaReadinessSummary(db: DatabaseSync = getDatabase()) {
  const latestMigration = db
    .prepare('SELECT MAX(version) as version FROM migrations')
    .get() as { version: number | null };

  const school = db
    .prepare('SELECT school_name, npsn, dapodik_school_id, dapodik_semester_id, dapodik_last_synced_at FROM school_settings WHERE id = 1')
    .get() as any;

  const countTable = (sql: string): number => {
    try {
      return (db.prepare(sql).get() as { c: number }).c;
    } catch {
      return 0;
    }
  };

  return {
    schemaVersion: latestMigration?.version ?? 0,
    phase73SchemaReady: (latestMigration?.version ?? 0) >= 7,
    phase78SchemaReady: (latestMigration?.version ?? 0) >= 8,
    schoolIdentity: {
      schoolName: school?.school_name || null,
      npsn: school?.npsn || null,
      dapodikSchoolIdLinked: Boolean(school?.dapodik_school_id),
      dapodikSemesterId: school?.dapodik_semester_id || null,
      lastSyncedAt: school?.dapodik_last_synced_at || null
    },
    accountProvisionPolicy: 'AUTOMATIC_WITH_FIRST_LOGIN_CHANGE',
    subjectCatalogPolicy: 'PEMBELAJARAN_ACTIVE_ONLY_CATALOG_ISOLATED',
    counts: {
      studentsTotal: countTable('SELECT COUNT(*) as c FROM students'),
      studentsLinkedDapodik: countTable('SELECT COUNT(*) as c FROM students WHERE dapodik_student_id IS NOT NULL'),
      teachersTotal: countTable('SELECT COUNT(*) as c FROM teachers'),
      teachersLinkedDapodik: countTable('SELECT COUNT(*) as c FROM teachers WHERE dapodik_ptk_id IS NOT NULL'),
      classesTotal: countTable('SELECT COUNT(*) as c FROM classes'),
      classesLinkedDapodik: countTable('SELECT COUNT(*) as c FROM classes WHERE dapodik_rombel_id IS NOT NULL'),
      departmentsTotal: countTable('SELECT COUNT(*) as c FROM departments'),
      departmentsLinkedDapodik: countTable('SELECT COUNT(*) as c FROM departments WHERE dapodik_jurusan_id IS NOT NULL'),
      subjectsTotal: countTable('SELECT COUNT(*) as c FROM subjects'),
      subjectsLinkedDapodik: countTable('SELECT COUNT(*) as c FROM subjects WHERE dapodik_subject_id IS NOT NULL'),
      entityMappingsTotal: countTable('SELECT COUNT(*) as c FROM dapodik_entity_mappings'),
      rombelMembersTotal: countTable('SELECT COUNT(*) as c FROM dapodik_rombel_members'),
      pembelajaranTotal: countTable('SELECT COUNT(*) as c FROM dapodik_pembelajaran'),
      subjectReferencesTotal: countTable('SELECT COUNT(*) as c FROM dapodik_subject_references'),
      pendingManualAccounts: countTable(
        "SELECT COUNT(*) as c FROM dapodik_pending_master_records WHERE status = 'AWAITING_MANUAL_ACCOUNT'"
      ),
      autoProvisionedAccountsTotal: countTable(
        "SELECT COUNT(*) as c FROM users WHERE account_source = 'DAPODIK_AUTO'"
      ),
      mustChangePasswordTotal: countTable(
        'SELECT COUNT(*) as c FROM users WHERE must_change_password = 1'
      ),
      conflictsTotal: countTable(
        "SELECT COUNT(*) as c FROM dapodik_entity_mappings WHERE mapping_status = 'CONFLICT'"
      ),
      missingInDapodikTotal: countTable(
        "SELECT COUNT(*) as c FROM dapodik_entity_mappings WHERE mapping_status = 'MISSING_IN_DAPODIK'"
      ),
      nonTeachingGtkCount: countTable(
        "SELECT COUNT(*) as c FROM dapodik_pending_master_records WHERE entity_type = 'TEACHER' AND status = 'NON_TEACHING_GTK_NO_LOGIN'"
      )
    }
  };
}
