import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import {
  ClassItem,
  DapodikMappingRow,
  DapodikPendingAccountRow,
  DapodikSubjectReferenceRow,
  Department,
  StudentItem,
  SubjectItem,
  TeacherItem
} from '../../types';
import {
  UserPlus,
  GitCompare,
  BookOpen,
  RefreshCw,
  Search,
  Link2,
  Ban,
  Info,
  CheckCircle2
} from 'lucide-react';

interface DapodikMappingTabProps {
  onMappingUpdated: () => Promise<void>;
}

type MappingSubView = 'pending' | 'mappings' | 'subjects';
type ResolvableEntity = 'STUDENT' | 'TEACHER' | 'CLASS' | 'DEPARTMENT' | 'SUBJECT';

export const DapodikMappingTab: React.FC<DapodikMappingTabProps> = ({ onMappingUpdated }) => {
  const { success: toastSuccess, error: toastError } = useToast();

  const [subView, setSubView] = useState<MappingSubView>('mappings');
  const [loading, setLoading] = useState(false);

  // Sub-view 1: Exceptions & Non-Teaching GTK records
  const [pendingRows, setPendingRows] = useState<DapodikPendingAccountRow[]>([]);
  const [pendingTypeFilter, setPendingTypeFilter] = useState<'ALL' | 'STUDENT' | 'TEACHER'>('ALL');

  // Sub-view 2: Entity mappings & conflicts
  const [mappingRows, setMappingRows] = useState<DapodikMappingRow[]>([]);
  const [mappingEntityFilter, setMappingEntityFilter] = useState<string>('');
  const [mappingStatusFilter, setMappingStatusFilter] = useState<string>('');

  // Sub-view 3: Isolated subject references
  const [subjectRefs, setSubjectRefs] = useState<DapodikSubjectReferenceRow[]>([]);
  const [onlyActiveSubjects, setOnlyActiveSubjects] = useState(true);
  const [subjectSearch, setSubjectSearch] = useState('');
  const [localSubjects, setLocalSubjects] = useState<SubjectItem[]>([]);
  const [selectedSubjectMap, setSelectedSubjectMap] = useState<Record<string, string>>({});
  const [savingSubjectRefId, setSavingSubjectRefId] = useState<string | null>(null);

  // Resolution modal state
  const [resolveTarget, setResolveTarget] = useState<{
    entityType: ResolvableEntity;
    dapodikId: string;
    label: string;
    secondaryKey: string | null;
  } | null>(null);
  const [localOptions, setLocalOptions] = useState<Array<{ id: number; label: string }>>([]);
  const [selectedLocalId, setSelectedLocalId] = useState('');
  const [resolving, setResolving] = useState(false);

  const loadPending = async () => {
    setLoading(true);
    try {
      const rows = await api.getDapodikPendingAccounts({
        entityType: pendingTypeFilter === 'ALL' ? undefined : pendingTypeFilter,
        limit: 200
      });
      setPendingRows(rows);
    } catch (err: unknown) {
      toastError('Gagal Memuat Daftar Pengecualian', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const loadMappings = async () => {
    setLoading(true);
    try {
      const rows = await api.getDapodikMappings({
        entityType: mappingEntityFilter || undefined,
        mappingStatus: mappingStatusFilter || undefined,
        limit: 200
      });
      setMappingRows(rows);
    } catch (err: unknown) {
      toastError('Gagal Memuat Pemetaan', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const loadSubjectReferences = async () => {
    setLoading(true);
    try {
      const [refs, subjects] = await Promise.all([
        api.getDapodikSubjectReferences({
          onlyActive: onlyActiveSubjects,
          search: subjectSearch.trim() || undefined,
          limit: 150
        }),
        localSubjects.length > 0 ? Promise.resolve(localSubjects) : api.getSubjects()
      ]);
      setSubjectRefs(refs);
      if (localSubjects.length === 0) setLocalSubjects(subjects);
      const nextMap: Record<string, string> = {};
      for (const r of refs) {
        nextMap[r.dapodik_subject_id] = r.mapped_subject_id ? String(r.mapped_subject_id) : '';
      }
      setSelectedSubjectMap(nextMap);
    } catch (err: unknown) {
      toastError('Gagal Memuat Referensi Mapel', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (subView === 'pending') loadPending();
    else if (subView === 'mappings') loadMappings();
    else loadSubjectReferences();
  }, [subView, pendingTypeFilter, mappingEntityFilter, mappingStatusFilter, onlyActiveSubjects]);

  const openResolveModal = async (target: {
    entityType: ResolvableEntity;
    dapodikId: string;
    label: string;
    secondaryKey: string | null;
  }) => {
    setResolveTarget(target);
    setSelectedLocalId('');
    setLocalOptions([]);
    try {
      if (target.entityType === 'STUDENT') {
        const list: StudentItem[] = await api.getStudents();
        setLocalOptions(
          list.map((s) => ({
            id: s.id,
            label: `${s.full_name} (NIS: ${s.nis || '-'} • NISN: ${s.nisn || '-'} • ${s.class_name || '-'})`
          }))
        );
      } else if (target.entityType === 'TEACHER') {
        const list: TeacherItem[] = await api.getTeachers();
        setLocalOptions(
          list.map((t) => ({
            id: t.id,
            label: `${t.full_name} (NIP: ${t.nip || '-'})`
          }))
        );
      } else if (target.entityType === 'CLASS') {
        const list: ClassItem[] = await api.getClasses();
        setLocalOptions(list.map((c) => ({ id: c.id, label: `${c.name} (${c.code})` })));
      } else if (target.entityType === 'DEPARTMENT') {
        const list: Department[] = await api.getDepartments();
        setLocalOptions(list.map((d) => ({ id: d.id, label: `${d.name} (${d.code})` })));
      } else if (target.entityType === 'SUBJECT') {
        const list: SubjectItem[] = await api.getSubjects();
        setLocalOptions(list.map((s) => ({ id: s.id, label: `${s.name} (${s.code})` })));
      }
    } catch (err: unknown) {
      toastError('Gagal Memuat Daftar Lokal', err instanceof Error ? err.message : String(err));
    }
  };

  const handleSubmitResolve = async (action: 'LINK' | 'IGNORE') => {
    if (!resolveTarget) return;
    if (action === 'LINK' && !selectedLocalId) {
      toastError('Pilih Data Lokal', 'Silakan pilih data lokal TKA terlebih dahulu sebelum menautkan.');
      return;
    }
    setResolving(true);
    try {
      await api.resolveDapodikMapping({
        entityType: resolveTarget.entityType,
        dapodikId: resolveTarget.dapodikId,
        action,
        localId: action === 'LINK' ? parseInt(selectedLocalId, 10) : null
      });
      toastSuccess(
        action === 'LINK' ? 'Berhasil Ditautkan' : 'Ditandai Diabaikan',
        `${resolveTarget.label} telah diperbarui pada tabel pemetaan Dapodik.`
      );
      setResolveTarget(null);
      if (subView === 'pending') await loadPending();
      else if (subView === 'mappings') await loadMappings();
      await onMappingUpdated();
    } catch (err: unknown) {
      toastError('Resolusi Pemetaan Gagal', err instanceof Error ? err.message : String(err));
    } finally {
      setResolving(false);
    }
  };

  const handleSaveSubjectRefMap = async (dapodikSubjectId: string) => {
    setSavingSubjectRefId(dapodikSubjectId);
    try {
      const rawVal = selectedSubjectMap[dapodikSubjectId];
      const localSubjectId = rawVal ? parseInt(rawVal, 10) : null;
      await api.mapDapodikSubjectReference({ dapodikSubjectId, localSubjectId });
      toastSuccess(
        'Pemetaan Mapel Tersimpan',
        localSubjectId
          ? `Referensi ${dapodikSubjectId} ditautkan ke mata pelajaran lokal TKA.`
          : `Tautan referensi ${dapodikSubjectId} dilepas.`
      );
      await loadSubjectReferences();
      await onMappingUpdated();
    } catch (err: unknown) {
      toastError('Gagal Memetakan Mapel', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSubjectRefId(null);
    }
  };

  const renderMappingStatusBadge = (status: string) => {
    switch (status) {
      case 'MAPPED':
        return <Badge variant="success">Tertaut</Badge>;
      case 'PENDING':
        return <Badge variant="warning">Menunggu</Badge>;
      case 'CONFLICT':
        return <Badge variant="danger">Konflik</Badge>;
      case 'MISSING_IN_DAPODIK':
        return <Badge variant="warning">Hilang di Dapodik</Badge>;
      case 'IGNORED':
        return <Badge variant="neutral">Diabaikan</Badge>;
      default:
        return <Badge variant="neutral">{status}</Badge>;
    }
  };

  const isResolvableEntity = (val: string): val is ResolvableEntity =>
    ['STUDENT', 'TEACHER', 'CLASS', 'DEPARTMENT', 'SUBJECT'].includes(val);

  return (
    <div className="space-y-5 text-xs">
      {/* Sub-view Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubView('mappings')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-all cursor-pointer ${
              subView === 'mappings'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Pemetaan &amp; Konflik</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('pending')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-all cursor-pointer ${
              subView === 'pending'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Pengecualian &amp; Tendik Non-Pengajar ({pendingRows.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('subjects')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition-all cursor-pointer ${
              subView === 'subjects'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Referensi Mapel Terisolasi</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            if (subView === 'pending') loadPending();
            else if (subView === 'mappings') loadMappings();
            else loadSubjectReferences();
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Segarkan</span>
        </button>
      </div>

      {/* SUB-VIEW 1: EXCEPTIONS & NON-TEACHING GTK */}
      {subView === 'pending' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Pengecualian Sinkronisasi &amp; Tenaga Kependidikan Non-Pengajar
              </h2>
              <p className="text-slate-500 mt-0.5">
                Siswa dan guru pengajar valid telah dibuatkan akun login secara otomatis saat sinkronisasi. Daftar ini hanya menampilkan tenaga kependidikan non-pengajar (TU, Penjaga, Pustakawan, dll.) yang sengaja tidak diberi akun guru otomatis, serta catatan pengecualian lainnya.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {(['ALL', 'TEACHER', 'STUDENT'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPendingTypeFilter(t)}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                    pendingTypeFilter === t
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {t === 'ALL' ? 'Semua' : t === 'STUDENT' ? 'Siswa' : 'GTK / Tendik'}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <th className="py-3 px-4">Tipe</th>
                  <th className="py-3 px-4">Nama Lengkap</th>
                  <th className="py-3 px-4">NISN / NIP / NUPTK</th>
                  <th className="py-3 px-4">Status Pengecualian</th>
                  <th className="py-3 px-4 text-right">Aksi Operator</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      Tidak ada pengecualian atau tenaga kependidikan non-pengajar yang tercatat saat ini.
                    </td>
                  </tr>
                ) : (
                  pendingRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <Badge variant={row.entity_type === 'STUDENT' ? 'info' : 'neutral'}>
                          {row.entity_type === 'STUDENT' ? 'Siswa' : 'GTK/Tendik'}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-800">{row.full_name}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{row.secondary_identifier || '-'}</td>
                      <td className="py-3 px-4">
                        {row.status === 'NON_TEACHING_GTK_NO_LOGIN' ? (
                          <Badge variant="neutral">Tendik Non-Pengajar (Tanpa Login Otomatis)</Badge>
                        ) : row.status === 'LINKED_TO_LOCAL' ? (
                          <Badge variant="success">Sudah Tertaut Lokal</Badge>
                        ) : (
                          <Badge variant="warning">{row.status}</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            openResolveModal({
                              entityType: row.entity_type,
                              dapodikId: row.dapodik_id,
                              label: row.full_name,
                              secondaryKey: row.secondary_identifier
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Tautkan / Kelola</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: ENTITY MAPPINGS & CONFLICTS */}
      {subView === 'mappings' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Registri Pemetaan Identitas &amp; Resolusi Konflik</h2>
              <p className="text-slate-500 mt-0.5">
                Tautkan entitas Dapodik yang berstatus Konflik atau Menunggu ke data lokal eksisting untuk mencegah duplikasi.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={mappingEntityFilter}
                onChange={(e) => setMappingEntityFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold"
              >
                <option value="">Semua Entitas</option>
                <option value="SCHOOL">Sekolah</option>
                <option value="DEPARTMENT">Jurusan</option>
                <option value="CLASS">Kelas / Rombel</option>
                <option value="TEACHER">Guru / GTK</option>
                <option value="STUDENT">Peserta Didik</option>
                <option value="SUBJECT">Mata Pelajaran</option>
              </select>

              <select
                value={mappingStatusFilter}
                onChange={(e) => setMappingStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold"
              >
                <option value="">Semua Status</option>
                <option value="CONFLICT">Konflik</option>
                <option value="PENDING">Menunggu</option>
                <option value="MAPPED">Tertaut</option>
                <option value="MISSING_IN_DAPODIK">Hilang di Dapodik</option>
                <option value="IGNORED">Diabaikan</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <th className="py-3 px-4">Entitas</th>
                  <th className="py-3 px-4">Label Dapodik</th>
                  <th className="py-3 px-4">Metode Cocok</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Referensi Lokal</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mappingRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-400">
                      Belum ada data pemetaan untuk filter yang dipilih.
                    </td>
                  </tr>
                ) : (
                  mappingRows.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-bold text-slate-700">{m.entity_type}</td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-slate-800">{m.dapodik_label || m.dapodik_id}</p>
                        {m.dapodik_secondary_key && (
                          <p className="text-[11px] font-mono text-slate-500">{m.dapodik_secondary_key}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{m.match_method}</td>
                      <td className="py-3 px-4">{renderMappingStatusBadge(m.mapping_status)}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">
                        {m.local_table && m.local_id ? `${m.local_table}#${m.local_id}` : '-'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isResolvableEntity(m.entity_type) ? (
                          <button
                            type="button"
                            onClick={() =>
                              openResolveModal({
                                entityType: m.entity_type as ResolvableEntity,
                                dapodikId: m.dapodik_id,
                                label: m.dapodik_label || m.dapodik_id,
                                secondaryKey: m.dapodik_secondary_key
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Resolusi</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: ISOLATED SUBJECT REFERENCES */}
      {subView === 'subjects' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Pemetaan Referensi Mata Pelajaran Dapodik (Terisolasi)
              </h2>
              <p className="text-slate-500 mt-0.5">
                Menampilkan mapel aktif hasil pembelajaran rombel secara default agar Operator tidak dibanjiri ribuan referensi nasional.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyActiveSubjects}
                  onChange={(e) => setOnlyActiveSubjects(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Hanya Mapel Aktif Sekolah</span>
              </label>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadSubjectReferences();
                }}
                className="flex items-center gap-1.5"
              >
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={subjectSearch}
                    onChange={(e) => setSubjectSearch(e.target.value)}
                    placeholder="Cari nama/ID mapel..."
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 w-48"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold cursor-pointer"
                >
                  Cari
                </button>
              </form>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                  <th className="py-3 px-4">ID Dapodik</th>
                  <th className="py-3 px-4">Nama Referensi Dapodik</th>
                  <th className="py-3 px-4">Status Sekolah</th>
                  <th className="py-3 px-4">Tautkan ke Mapel TKA</th>
                  <th className="py-3 px-4 text-right">Simpan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subjectRefs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">
                      Belum ada referensi mapel yang cocok. Jalankan sinkronisasi Rombel atau Referensi Mapel terlebih dahulu.
                    </td>
                  </tr>
                ) : (
                  subjectRefs.map((ref) => (
                    <tr key={ref.dapodik_subject_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-700">{ref.dapodik_subject_id}</td>
                      <td className="py-3 px-4 font-bold text-slate-800">{ref.name}</td>
                      <td className="py-3 px-4">
                        {ref.is_active_in_school ? (
                          <Badge variant="success">Aktif Pembelajaran</Badge>
                        ) : (
                          <Badge variant="neutral">Katalog Referensi</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <select
                          value={selectedSubjectMap[ref.dapodik_subject_id] ?? ''}
                          onChange={(e) =>
                            setSelectedSubjectMap((prev) => ({
                              ...prev,
                              [ref.dapodik_subject_id]: e.target.value
                            }))
                          }
                          className="w-full max-w-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700"
                        >
                          <option value="">-- Belum Dipetakan --</option>
                          {localSubjects.map((s) => (
                            <option key={s.id} value={String(s.id)}>
                              {s.code} — {s.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={savingSubjectRefId === ref.dapodik_subject_id}
                          onClick={() => handleSaveSubjectRefMap(ref.dapodik_subject_id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Simpan</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Manual Mapping Resolution */}
      <Modal
        isOpen={Boolean(resolveTarget)}
        onClose={() => !resolving && setResolveTarget(null)}
        title={`Resolusi Pemetaan Manual (${resolveTarget?.entityType || ''})`}
        maxWidth="lg"
      >
        {resolveTarget && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <p className="font-bold text-slate-900">{resolveTarget.label}</p>
              <p className="font-mono text-[11px] text-slate-500">
                ID Dapodik: {resolveTarget.dapodikId}
                {resolveTarget.secondaryKey ? ` • Kunci: ${resolveTarget.secondaryKey}` : ''}
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="block font-bold text-slate-700">
                Pilih Data Lokal TKA untuk Ditautkan
              </label>
              <select
                value={selectedLocalId}
                onChange={(e) => setSelectedLocalId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-800 focus:outline-none focus:border-blue-500"
              >
                <option value="">-- Pilih data eksisting di TKA --</option>
                {localOptions.map((opt) => (
                  <option key={opt.id} value={String(opt.id)}>
                    #{opt.id} — {opt.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 flex items-start gap-1.5 pt-1">
                <Info className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                <span>
                  Gunakan resolusi manual ini apabila ditemukan konflik identitas (misalnya data lama dan Dapodik belum tertaut otomatis) atau untuk menandai record agar diabaikan pada sinkronisasi berikutnya.
                </span>
              </p>
            </div>

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={resolving}
                onClick={() => handleSubmitResolve('IGNORE')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold cursor-pointer"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Tandai Diabaikan</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={resolving}
                  onClick={() => setResolveTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={resolving || !selectedLocalId}
                  onClick={() => handleSubmitResolve('LINK')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{resolving ? 'Menyimpan...' : 'Tautkan ke Data Lokal'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
