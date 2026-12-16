import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  FileDown,
  GitCompare,
  History,
  Search,
  Trash2,
} from 'lucide-react';
import type { SessionRecord, UserProfile } from '../types/analysis';
import { fetchSessions } from '../services/api';
import { ConfirmModal } from './UiPrimitives';

interface HistoryViewProps {
  sessions: SessionRecord[];
  profiles: UserProfile[];
  activeProfileId: string;
  onOpenSession: (sessionId: string) => void;
  onExportSessionPdf: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  sessions,
  profiles,
  activeProfileId,
  onOpenSession,
  onExportSessionPdf,
  onDeleteSession,
  onClearAll,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('all');
  const [profileFilter, setProfileFilter] = useState(activeProfileId);
  const [serverFiltered, setServerFiltered] = useState<SessionRecord[] | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    setProfileFilter(activeProfileId);
  }, [activeProfileId]);

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      dateFilter ||
      methodFilter !== 'all' ||
      profileFilter !== activeProfileId
  );

  // Debounced server-side query tanpa mengubah state sessions global di App.tsx
  useEffect(() => {
    if (!hasActiveFilters) {
      setServerFiltered(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetchSessions({
        q: searchQuery.trim() || undefined,
        method: methodFilter,
        date: dateFilter || undefined,
        profileId: profileFilter,
      }).then((rows) => {
        if (!cancelled) setServerFiltered(rows);
      });
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [hasActiveFilters, searchQuery, methodFilter, dateFilter, profileFilter, sessions]);

  const filtered = useMemo(() => {
    const source = hasActiveFilters && serverFiltered ? serverFiltered : sessions;
    return source.filter((s) => {
      if (
        searchQuery &&
        !s.sessionId.toLowerCase().includes(searchQuery.toLowerCase()) &&
        !s.videoName.toLowerCase().includes(searchQuery.toLowerCase())
      ) {
        return false;
      }
      if (methodFilter !== 'all' && s.detectionMethod !== methodFilter) {
        return false;
      }
      if (dateFilter && s.startedAt.slice(0, 10) !== dateFilter) {
        return false;
      }
      if (profileFilter !== 'all' && (s.profileId || 'default') !== profileFilter) {
        return false;
      }
      return true;
    });
  }, [hasActiveFilters, serverFiltered, sessions, searchQuery, methodFilter, dateFilter, profileFilter]);

  const compareSessions = useMemo(
    () => sessions.filter((s) => compareIds.includes(s.sessionId)),
    [sessions, compareIds]
  );

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < 3
          ? [...prev, id]
          : prev
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <History className="w-5 h-5 text-blue-400" />
              <span>Session Management &amp; Riwayat Pemeriksaan ({filtered.length})</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Cari berdasarkan Session ID, filter tanggal, bandingkan hingga 3 sesi, buka
              detail analitik, atau ekspor PDF. Video mentah tidak pernah disimpan di
              server.
            </p>
          </div>

          {sessions.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/30 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Semua Riwayat</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cari Session ID atau nama file..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="md:col-span-3 relative">
            <Calendar className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="md:col-span-5 flex flex-wrap items-center gap-2">
            <select
              value={profileFilter}
              onChange={(e) => setProfileFilter(e.target.value)}
              className="flex-1 min-w-[130px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200"
            >
              <option value="all">Semua Profil</option>
              {profiles.map((p) => (
                <option key={p.profileId} value={p.profileId}>
                  {p.name}
                </option>
              ))}
            </select>

            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="flex-1 min-w-[130px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-200"
            >
              <option value="all">Semua Metode</option>
              <option value="upload_video">Upload Video</option>
              <option value="live_camera">Live Camera</option>
              <option value="demo_simulation">Demo Simulasi</option>
            </select>

            {(searchQuery || dateFilter || methodFilter !== 'all' || profileFilter !== activeProfileId) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDateFilter('');
                  setMethodFilter('all');
                  setProfileFilter(activeProfileId);
                }}
                className="px-3 py-2 rounded-xl text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Panel Perbandingan Sesi (jika >= 2 sesi dipilih) */}
      {compareSessions.length >= 2 && (
        <div className="glass-panel rounded-2xl border-cyan-400/35 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-blue-300 flex items-center gap-2">
              <GitCompare className="w-4 h-4" />
              <span>Perbandingan {compareSessions.length} Sesi Terpilih</span>
            </h3>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Tutup Perbandingan
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Metrik</th>
                  {compareSessions.map((s) => (
                    <th key={s.sessionId} className="px-4 py-2.5 font-mono text-blue-300">
                      {s.sessionId}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {(
                  [
                    ['Metode', (s: SessionRecord) => s.detectionMethod.replace('_', ' ')],
                    ['Durasi', (s: SessionRecord) => `${s.durationSec.toFixed(1)}s`],
                    ['Rata-rata EAR', (s: SessionRecord) => s.avgEar.toFixed(3)],
                    ['Rata-rata MAR', (s: SessionRecord) => s.avgMar.toFixed(3)],
                    ['PERCLOS (Rata / Maks)', (s: SessionRecord) => `${s.avgPerclos.toFixed(1)}% / ${s.maxPerclos.toFixed(1)}%`],
                    ['Kedipan / Menguap', (s: SessionRecord) => `${s.totalBlinks}x (${s.blinksPerMinute} BPM) / ${s.totalYawns}x`],
                    ['Total Peringatan', (s: SessionRecord) => `${s.totalAlerts}x`],
                    ['Kesimpulan (Skor)', (s: SessionRecord) => `${s.drowsinessLevel} (${s.drowsinessScore}/100)`],
                  ] as const
                ).map(([label, getter]) => (
                  <tr key={label}>
                    <td className="px-4 py-2.5 font-semibold text-slate-300">{label}</td>
                    {compareSessions.map((s) => (
                      <td key={s.sessionId} className="px-4 py-2.5 font-mono text-white">
                        {getter(s)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tabel Daftar Sesi */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <History className="w-10 h-10 text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-300">
              Tidak Ada Riwayat Sesi Ditemukan
            </p>
            <p className="text-xs text-slate-500">
              Jalankan analisis Upload Video, Live Camera, atau Demo Simulasi agar sesi
              tersimpan di database SQLite.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1117]/85 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-3 text-center">Banding</th>
                  <th className="px-4 py-3">Session ID &amp; Sumber</th>
                  <th className="px-4 py-3">Tanggal &amp; Waktu</th>
                  <th className="px-4 py-3">Durasi</th>
                  <th className="px-4 py-3">EAR / MAR</th>
                  <th className="px-4 py-3">PERCLOS</th>
                  <th className="px-4 py-3">Kedip / Uap / Alert</th>
                  <th className="px-4 py-3">Kesimpulan</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filtered.map((s) => {
                  const checked = compareIds.includes(s.sessionId);
                  return (
                    <tr
                      key={s.sessionId}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCompare(s.sessionId)}
                          title="Pilih untuk bandingkan sesi (maks 3)"
                          className="accent-cyan-400 cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-blue-300">
                          {s.sessionId}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate max-w-[200px]">
                          {s.videoName} ({s.detectionMethod.replace('_', ' ')})
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300 font-mono text-[11px]">
                        {new Date(s.startedAt).toLocaleString('id-ID')}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-200">
                        {s.durationSec.toFixed(1)}s
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">
                        {s.avgEar.toFixed(3)} / {s.avgMar.toFixed(3)}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-violet-300">
                        {s.avgPerclos.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">
                        {s.totalBlinks} / {s.totalYawns} /{' '}
                        <span className="text-rose-400 font-bold">{s.totalAlerts}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            s.vigilanceStatus === 'DROWSINESS_DETECTED'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                              : s.vigilanceStatus === 'WARNING'
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          }`}
                        >
                          {s.drowsinessLevel}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenSession(s.sessionId)}
                            title="Lihat Detail & Grafik"
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-blue-500/18 text-blue-300 cursor-pointer"
                          >
                            <BarChart3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onExportSessionPdf(s.sessionId)}
                            title="Unduh Laporan PDF"
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-blue-500/20 text-blue-300 cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(s.sessionId)}
                            title="Hapus Sesi"
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modals */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Sesi Pemeriksaan?"
        description={`Sesi ${deleteTarget ?? ''} beserta seluruh data metrik dan log peringatannya akan dihapus permanen dari database.`}
        confirmLabel="Ya, Hapus Sesi"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (deleteTarget) {
            await onDeleteSession(deleteTarget);
            setCompareIds((prev) => prev.filter((id) => id !== deleteTarget));
          }
          setDeleteTarget(null);
        }}
      />

      <ConfirmModal
        open={confirmClearAll}
        title="Hapus Seluruh Riwayat?"
        description="Seluruh sesi pemeriksaan, log alert, dan data analitik tersimpan akan dihapus permanen."
        confirmLabel="Hapus Semua"
        onCancel={() => setConfirmClearAll(false)}
        onConfirm={async () => {
          await onClearAll();
          setCompareIds([]);
          setConfirmClearAll(false);
        }}
      />
    </div>
  );
};
