export type EducationLevelCode = 'SD' | 'MI' | 'SMP' | 'MTs' | 'SMA' | 'MA' | 'SMK' | 'LAINNYA';

export interface EducationLevelConfig {
  code: EducationLevelCode;
  label: string;
  shortLabel: string;
  gradeLevels: string[];
  hasDepartments: boolean;
  departmentRequired: boolean;
  departmentLabel: string;
  departmentShortLabel: string;
  classLabel: string;
  teacherRoleLabel: string;
  defaultCurriculum: string;
  defaultDepartmentCode: string;
  defaultDepartmentName: string;
}

export const EDUCATION_LEVELS: Record<EducationLevelCode, EducationLevelConfig> = {
  SD: {
    code: 'SD',
    label: 'Sekolah Dasar (SD)',
    shortLabel: 'SD',
    gradeLevels: ['1', '2', '3', '4', '5', '6'],
    hasDepartments: false,
    departmentRequired: false,
    departmentLabel: 'Program / Rombel Umum',
    departmentShortLabel: 'Program',
    classLabel: 'Kelas',
    teacherRoleLabel: 'Guru Kelas / Guru Mapel',
    defaultCurriculum: 'Kurikulum Merdeka SD',
    defaultDepartmentCode: 'UMUM',
    defaultDepartmentName: 'Program Umum'
  },
  MI: {
    code: 'MI',
    label: 'Madrasah Ibtidaiyah (MI)',
    shortLabel: 'MI',
    gradeLevels: ['1', '2', '3', '4', '5', '6'],
    hasDepartments: false,
    departmentRequired: false,
    departmentLabel: 'Program / Rombel Umum',
    departmentShortLabel: 'Program',
    classLabel: 'Kelas',
    teacherRoleLabel: 'Guru Kelas / Guru Mapel',
    defaultCurriculum: 'Kurikulum Merdeka Madrasah',
    defaultDepartmentCode: 'UMUM',
    defaultDepartmentName: 'Program Umum'
  },
  SMP: {
    code: 'SMP',
    label: 'Sekolah Menengah Pertama (SMP)',
    shortLabel: 'SMP',
    gradeLevels: ['VII', 'VIII', 'IX'],
    hasDepartments: false,
    departmentRequired: false,
    departmentLabel: 'Program Reguler',
    departmentShortLabel: 'Program',
    classLabel: 'Kelas / Rombel',
    teacherRoleLabel: 'Guru Mata Pelajaran',
    defaultCurriculum: 'Kurikulum Merdeka SMP',
    defaultDepartmentCode: 'UMUM',
    defaultDepartmentName: 'Reguler'
  },
  MTs: {
    code: 'MTs',
    label: 'Madrasah Tsanawiyah (MTs)',
    shortLabel: 'MTs',
    gradeLevels: ['VII', 'VIII', 'IX'],
    hasDepartments: false,
    departmentRequired: false,
    departmentLabel: 'Program Reguler',
    departmentShortLabel: 'Program',
    classLabel: 'Kelas / Rombel',
    teacherRoleLabel: 'Guru Mata Pelajaran',
    defaultCurriculum: 'Kurikulum Merdeka Madrasah',
    defaultDepartmentCode: 'UMUM',
    defaultDepartmentName: 'Reguler'
  },
  SMA: {
    code: 'SMA',
    label: 'Sekolah Menengah Atas (SMA)',
    shortLabel: 'SMA',
    gradeLevels: ['X', 'XI', 'XII'],
    hasDepartments: true,
    departmentRequired: false,
    departmentLabel: 'Peminatan / Rumpun Mapel',
    departmentShortLabel: 'Peminatan',
    classLabel: 'Kelas / Rombel',
    teacherRoleLabel: 'Guru Mata Pelajaran',
    defaultCurriculum: 'Kurikulum Merdeka SMA',
    defaultDepartmentCode: 'UMUM',
    defaultDepartmentName: 'Fase E / Umum'
  },
  MA: {
    code: 'MA',
    label: 'Madrasah Aliyah (MA)',
    shortLabel: 'MA',
    gradeLevels: ['X', 'XI', 'XII'],
    hasDepartments: true,
    departmentRequired: false,
    departmentLabel: 'Peminatan / Jurusan',
    departmentShortLabel: 'Peminatan',
    classLabel: 'Kelas / Rombel',
    teacherRoleLabel: 'Guru Mata Pelajaran',
    defaultCurriculum: 'Kurikulum Merdeka Madrasah',
    defaultDepartmentCode: 'UMUM',
    defaultDepartmentName: 'Program Umum'
  },
  SMK: {
    code: 'SMK',
    label: 'Sekolah Menengah Kejuruan (SMK)',
    shortLabel: 'SMK',
    gradeLevels: ['X', 'XI', 'XII', 'XIII'],
    hasDepartments: true,
    departmentRequired: true,
    departmentLabel: 'Jurusan / Konsentrasi Keahlian',
    departmentShortLabel: 'Jurusan',
    classLabel: 'Kelas / Rombel',
    teacherRoleLabel: 'Guru Pengampu / Produktif',
    defaultCurriculum: 'Kurikulum Merdeka SMK',
    defaultDepartmentCode: 'UMUM',
    defaultDepartmentName: 'Program Keahlian Umum'
  },
  LAINNYA: {
    code: 'LAINNYA',
    label: 'Satuan Pendidikan Lainnya (PKBM / Kursus / Pondok)',
    shortLabel: 'Lainnya',
    gradeLevels: ['1', '2', '3', '4', '5', '6', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'Dasar', 'Menengah', 'Lanjutan'],
    hasDepartments: true,
    departmentRequired: false,
    departmentLabel: 'Program / Kelompok Belajar',
    departmentShortLabel: 'Program',
    classLabel: 'Kelas / Kelompok',
    teacherRoleLabel: 'Pendidik / Tutor',
    defaultCurriculum: 'Kurikulum Satuan Pendidikan',
    defaultDepartmentCode: 'UMUM',
    defaultDepartmentName: 'Program Umum'
  }
};

export const VALID_EDUCATION_LEVELS = new Set<string>(Object.keys(EDUCATION_LEVELS));

export function normalizeEducationLevel(raw?: unknown): EducationLevelCode {
  const s = String(raw || 'SMK').trim();
  if (s === 'MTS' || s === 'Mts') return 'MTs';
  const upper = s.toUpperCase();
  if (upper === 'MTS') return 'MTs';
  if (VALID_EDUCATION_LEVELS.has(upper)) {
    return upper as EducationLevelCode;
  }
  return 'SMK';
}

export function getEducationLevelConfig(raw?: unknown, customLevelsJson?: string | null): EducationLevelConfig {
  const code = normalizeEducationLevel(raw);
  const base = EDUCATION_LEVELS[code];
  if (code === 'LAINNYA' && customLevelsJson) {
    try {
      const parsed = JSON.parse(customLevelsJson);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 20);
        if (cleaned.length > 0) {
          return { ...base, gradeLevels: cleaned };
        }
      }
    } catch {
      // ignore invalid JSON and use default levels
    }
  }
  return base;
}
