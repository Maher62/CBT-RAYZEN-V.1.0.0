export type EducationLevelCode = 'SD' | 'MI' | 'SMP' | 'MTs' | 'SMA' | 'MA' | 'SMK' | 'LAINNYA';

export interface EducationLevelMeta {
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
  sampleClassPlaceholder: string;
  sampleCodePlaceholder: string;
}

export const EDUCATION_LEVEL_OPTIONS: EducationLevelMeta[] = [
  {
    code: 'SD',
    label: 'Sekolah Dasar (SD)',
    shortLabel: 'SD',
    gradeLevels: ['1', '2', '3', '4', '5', '6'],
    hasDepartments: false,
    departmentRequired: false,
    departmentLabel: 'Program Umum',
    departmentShortLabel: 'Program',
    classLabel: 'Kelas',
    teacherRoleLabel: 'Guru Kelas / Guru Mapel',
    defaultCurriculum: 'Kurikulum Merdeka SD',
    sampleClassPlaceholder: 'Contoh: Kelas 5A',
    sampleCodePlaceholder: 'Contoh: KLS-5A'
  },
  {
    code: 'MI',
    label: 'Madrasah Ibtidaiyah (MI)',
    shortLabel: 'MI',
    gradeLevels: ['1', '2', '3', '4', '5', '6'],
    hasDepartments: false,
    departmentRequired: false,
    departmentLabel: 'Program Umum',
    departmentShortLabel: 'Program',
    classLabel: 'Kelas',
    teacherRoleLabel: 'Guru Kelas / Guru Mapel',
    defaultCurriculum: 'Kurikulum Merdeka Madrasah',
    sampleClassPlaceholder: 'Contoh: Kelas 6B',
    sampleCodePlaceholder: 'Contoh: KLS-6B'
  },
  {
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
    sampleClassPlaceholder: 'Contoh: VIII-A',
    sampleCodePlaceholder: 'Contoh: VIII-A'
  },
  {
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
    sampleClassPlaceholder: 'Contoh: IX-B',
    sampleCodePlaceholder: 'Contoh: IX-B'
  },
  {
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
    sampleClassPlaceholder: 'Contoh: XI MIPA 1',
    sampleCodePlaceholder: 'Contoh: XI-MIPA-1'
  },
  {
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
    sampleClassPlaceholder: 'Contoh: XII IPA 1',
    sampleCodePlaceholder: 'Contoh: XII-IPA-1'
  },
  {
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
    sampleClassPlaceholder: 'Contoh: XII TKJ 1',
    sampleCodePlaceholder: 'Contoh: XII-TKJ-1'
  },
  {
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
    sampleClassPlaceholder: 'Contoh: Paket C - Kelas 12',
    sampleCodePlaceholder: 'Contoh: PKT-C-12'
  }
];

export function getEducationLevelMeta(level?: string | null, customLevelsJson?: string | null): EducationLevelMeta {
  const normalized = (level || 'SMK').trim();
  const found =
    EDUCATION_LEVEL_OPTIONS.find((item) => item.code.toLowerCase() === normalized.toLowerCase()) ||
    EDUCATION_LEVEL_OPTIONS.find((item) => item.code === 'SMK')!;
  if (found.code === 'LAINNYA' && customLevelsJson) {
    try {
      const parsed = JSON.parse(customLevelsJson);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.map((v) => String(v || '').trim()).filter(Boolean).slice(0, 20);
        if (cleaned.length > 0) {
          return { ...found, gradeLevels: cleaned };
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }
  return found;
}
