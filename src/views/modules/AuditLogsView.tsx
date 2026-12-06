import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { PageHeader } from '../../components/common/PageHeader';
import { LoadingSkeleton } from '../../components/common/LoadingSkeleton';
import { Badge } from '../../components/common/Badge';
import { useToast } from '../../context/ToastContext';
import { AuditLogItem } from '../../types';
import { History, Shield, Search } from 'lucide-react';

export const AuditLogsView: React.FC = () => {
  const { error: toastError } = useToast();
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const data = await api.getAuditLogs();
        setLogs(data);
      } catch (err: unknown) {
        toastError('Gagal Memuat Log', err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const filteredLogs = logs.filter(
    (l) =>
      l.action.toLowerCase().includes(searchQuery.toLowerCase()) ||
      l.module.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (l.details && l.details.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (l.full_name && l.full_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (l.username && l.username.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Log & Rekam Jejak Sistem (Anti-Cheat)"
        subtitle="Pencatatan kronologis aktivitas administrator, pengawas, dan log integritas sesi peserta"
        breadcrumb={['Sistem', 'Audit Log']}
      />

      {/* Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-sm flex items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari aksi, modul, pengguna..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500"
          />
        </div>
        <span className="text-xs text-slate-400 font-semibold hidden sm:inline">
          Total Log: {filteredLogs.length} Entri
        </span>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-6">
            <LoadingSkeleton count={6} height="h-10" />
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            <History className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="font-semibold text-slate-700">Tidak ada log aktivitas yang ditemukan.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Waktu (WIB)</th>
                  <th className="py-3 px-4">Aksi / Event</th>
                  <th className="py-3 px-4">Modul</th>
                  <th className="py-3 px-4">Pengguna</th>
                  <th className="py-3 px-4">Keterangan Aktivitas</th>
                  <th className="py-3 px-4">Alamat IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(l.created_at).toLocaleString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                        day: '2-digit',
                        month: 'short'
                      })}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-blue-700">{l.action}</td>
                    <td className="py-3 px-4">
                      <Badge variant="cyan">{l.module}</Badge>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold text-slate-900 block">{l.full_name || l.username || 'System'}</span>
                      {l.role_name && <span className="text-[10px] text-slate-400 font-normal">{l.role_name}</span>}
                    </td>
                    <td className="py-3 px-4 text-slate-700 max-w-md">{l.details || '-'}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400">{l.ip_address || '127.0.0.1'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
