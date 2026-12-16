import React from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Gauge,
  History,
  ShieldAlert,
  Smile,
  Sparkles,
  Upload,
  UserX,
} from 'lucide-react';
import type { AnalysisResult, SessionRecord } from '../types/analysis';
import type { DashboardAggregateStats } from '../services/api';
import type { NavPageId } from './AppShell';
import { getStatusNotificationMessage } from '../engine/alertManager';

interface DashboardViewProps {
  stats: DashboardAggregateStats;
  recentSessions: SessionRecord[];
  activeResult: AnalysisResult | null;
  onNavigate: (page: NavPageId) => void;
  onRunDemo: () => void;
  onOpenSession: (sessionId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  stats,
  recentSessions,
  activeResult,
  onNavigate,
  onRunDemo,
  onOpenSession,
}) => {
  const activeStatus = activeResult?.summary.vigilanceStatus ?? 'NORMAL';

  const statusCards = [
    {
      key: 'NORMAL' as const,
      title: 'NORMAL',
      desc: 'Kondisi mata normal, tidak ada pola indikasi kantuk signifikan.',
      cardClass: 'bg-[#121720] border-white/[0.07] text-slate-200',
      dotClass: 'bg-emerald-400',
      activeRing: 'border-emerald-500/45 bg-emerald-500/[0.05]',
      iconColor: 'text-emerald-400',
      icon: CheckCircle2,
    },
    {
      key: 'WARNING' as const,
      title: 'WARNING',
      desc: 'Durasi mata tertutup, PERCLOS naik, menguap berulang, atau kepala menunduk.',
      cardClass: 'bg-[#121720] border-white/[0.07] text-slate-200',
      dotClass: 'bg-amber-400',
      activeRing: 'border-amber-500/45 bg-amber-500/[0.05]',
      iconColor: 'text-amber-400',
      icon: AlertTriangle,
    },
    {
      key: 'DROWSINESS_DETECTED' as const,
      title: 'DROWSINESS DETECTED',
      desc: 'Penutupan mata berkepanjangan, PERCLOS tinggi, & indikator pendukung.',
      cardClass: 'bg-[#121720] border-white/[0.07] text-slate-200',
      dotClass: 'bg-rose-400',
      activeRing: 'border-rose-500/50 bg-rose-500/[0.06]',
      iconColor: 'text-rose-400',
      icon: ShieldAlert,
    },
    {
      key: 'NO_FACE' as const,
      title: 'NO FACE DETECTED',
      desc: 'Wajah tidak terdeteksi — periode diabaikan agar tidak bias sebagai kantuk.',
      cardClass: 'bg-[#121720] border-white/[0.07] text-slate-300',
      dotClass: 'bg-slate-400',
      activeRing: 'border-slate-500/50 bg-white/[0.03]',
      iconColor: 'text-slate-400',
      icon: UserX,
    },
  ];

  const formatDurationHuman = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = Math.round(sec % 60);
    return mins > 0 ? `${mins}m ${rem}d` : `${rem} dtk`;
  };

  const kpiCards = [
    {
      label: 'Total Sesi Pemeriksaan',
      value: String(stats.totalSessions),
      sub: 'Tersimpan di database',
      icon: History,
      accent: 'text-white',
    },
    {
      label: 'Total Durasi Monitoring',
      value: formatDurationHuman(stats.totalDurationSec),
      sub: `${stats.totalDurationSec.toFixed(1)} detik total`,
      icon: Clock,
      accent: 'text-white',
    },
    {
      label: 'Total Jumlah Kedipan',
      value: String(stats.totalBlinks),
      sub: 'Kedipan normal terdeteksi',
      icon: Eye,
      accent: 'text-white',
    },
    {
      label: 'Total Indikasi Menguap',
      value: String(stats.totalYawns),
      sub: 'Episode MAR berkepanjangan',
      icon: Smile,
      accent: 'text-white',
    },
    {
      label: 'Total Peringatan',
      value: String(stats.totalAlerts),
      sub: 'Warning & Drowsiness alerts',
      icon: Bell,
      accent: stats.totalAlerts > 0 ? 'text-amber-300' : 'text-white',
    },
    {
      label: 'Rata-rata EAR',
      value: stats.avgEar > 0 ? stats.avgEar.toFixed(3) : '---',
      sub: 'Eye Aspect Ratio lintas sesi',
      icon: Eye,
      accent: 'text-white',
    },
    {
      label: 'Rata-rata MAR',
      value: stats.avgMar > 0 ? stats.avgMar.toFixed(3) : '---',
      sub: 'Mouth Aspect Ratio lintas sesi',
      icon: Smile,
      accent: 'text-white',
    },
    {
      label: 'Rata-rata PERCLOS',
      value: `${stats.avgPerclos.toFixed(1)}%`,
      sub: 'Persentase kelopak tertutup',
      icon: Gauge,
      accent: stats.avgPerclos >= 15 ? 'text-amber-300' : 'text-white',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Header & Quick Launchpad */}
      <div className="rounded-2xl hero-aurora p-6 sm:p-7">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-400 uppercase tracking-wider">
              <Activity className="w-3.5 h-3.5 text-blue-400" />
              <span>Computer Vision Monitoring Center</span>
            </div>
            <h2 className="text-xl sm:text-2xl lg:text-[26px] font-bold text-white leading-snug">
              Sistem Pemantauan Indikasi Kantuk Real-Time &amp; Video Digital
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              Analisis biometrik terpadu berbasis MediaPipe Face Mesh (478 landmark)
              mencakup metrik EAR, MAR, PERCLOS, frekuensi kedipan, serta estimasi
              pose kepala dengan penyimpanan SQLite lokal dan ekspor laporan PDF.
            </p>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('camera')}
                className="btn-primary-glow inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Mulai Live Camera</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-white/[0.05] hover:bg-white/[0.09] text-slate-100 border border-white/[0.1] transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4 text-slate-300" />
                <span>Upload Video</span>
              </button>
              <button
                type="button"
                onClick={onRunDemo}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium bg-transparent hover:bg-white/[0.05] text-slate-300 border border-white/[0.09] transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-blue-400" />
                <span>Demo Simulasi</span>
              </button>
            </div>
          </div>

          {/* System Specification Summary */}
          <div className="lg:w-72 shrink-0 rounded-xl bg-black/25 border border-white/[0.07] p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400 border-b border-white/[0.06] pb-2">
              <span>Spesifikasi Engine</span>
              <span className="font-mono text-emerald-400">Siap</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Landmark Model</span>
              <span className="font-mono text-slate-200">478 Titik 3D</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Indikator Utama</span>
              <span className="font-mono text-slate-200">EAR · MAR · PERCLOS</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Pemrosesan</span>
              <span className="font-mono text-slate-200">On-Device (Lokal)</span>
            </div>
          </div>
        </div>
      </div>

      {/* 8 Statistik Utama */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="glass-card glass-card-hover rounded-xl p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400 truncate">
                  {card.label}
                </span>
                <div className="w-7 h-7 rounded-lg bg-white/[0.04] border border-white/[0.07] flex items-center justify-center shrink-0 text-slate-400">
                  <Icon className="w-3.5 h-3.5" />
                </div>
              </div>
              <div>
                <div className={`text-2xl font-mono font-bold ${card.accent}`}>
                  {card.value}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{card.sub}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Status Cards */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
          Indikator Status Kewaspadaan Sistem
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {statusCards.map((sc) => {
            const Icon = sc.icon;
            const isActive = Boolean(activeResult) && activeStatus === sc.key;
            return (
              <div
                key={sc.key}
                className={`rounded-xl border p-4 space-y-2 transition-colors ${sc.cardClass} ${
                  isActive ? sc.activeRing : 'opacity-80 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-100">
                    <span className={`w-2 h-2 rounded-full ${sc.dotClass}`} />
                    {sc.title}
                  </span>
                  <Icon className={`w-4 h-4 ${sc.iconColor}`} />
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {sc.desc}
                </p>
                {isActive && (
                  <div className="pt-1 text-[10px] font-mono uppercase tracking-wider font-semibold text-slate-200">
                    ● Status Sesi Aktif
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Informasi Sesi Aktif + Riwayat Sesi Terbaru */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 glass-panel rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Informasi Sesi Aktif</h3>
            {activeResult && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/[0.05] text-slate-300 border border-white/[0.08]">
                {activeResult.summary.sessionId}
              </span>
            )}
          </div>

          {activeResult ? (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg bg-white/[0.025] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-500">Tanggal</div>
                  <div className="font-medium text-slate-100 mt-0.5">
                    {new Date(activeResult.summary.startedAt).toLocaleDateString('id-ID')}
                  </div>
                </div>
                <div className="rounded-lg bg-white/[0.025] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-500">Waktu Mulai</div>
                  <div className="font-mono font-medium text-slate-100 mt-0.5">
                    {new Date(activeResult.summary.startedAt).toLocaleTimeString('id-ID')}
                  </div>
                </div>
                <div className="rounded-lg bg-white/[0.025] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-500">Durasi Analisis</div>
                  <div className="font-mono font-medium text-slate-100 mt-0.5">
                    {activeResult.summary.videoDuration.toFixed(1)} detik
                  </div>
                </div>
                <div className="rounded-lg bg-white/[0.025] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-500">Metode Deteksi</div>
                  <div className="font-medium text-slate-100 mt-0.5 capitalize">
                    {activeResult.summary.detectionMethod.replace('_', ' ')}
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-white/[0.025] border border-white/[0.07] p-3.5 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-200">
                  Pesan Status &amp; Alasan Klasifikasi
                </div>
                <p className="text-xs text-slate-300">
                  {getStatusNotificationMessage(activeResult.summary.vigilanceStatus)}
                </p>
                <ul className="list-disc list-inside text-[11px] text-slate-400 space-y-0.5 pt-1">
                  {activeResult.summary.classificationReasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('analytics')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-blue-600/15 hover:bg-blue-600/25 text-blue-300 border border-blue-500/30 transition-colors cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Lihat 7 Grafik</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.09] text-slate-200 border border-white/[0.09] transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Laporan PDF</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-white/[0.1] bg-white/[0.015] p-8 text-center space-y-2">
              <Activity className="w-7 h-7 text-slate-500 mx-auto" />
              <p className="text-xs font-medium text-slate-300">
                Belum Ada Sesi Aktif
              </p>
              <p className="text-[11px] text-slate-500">
                Unggah video digital, aktifkan Live Camera, atau jalankan Demo Simulasi
                untuk mulai memantau.
              </p>
            </div>
          )}
        </div>

        {/* Recent Sessions Table */}
        <div className="lg:col-span-7 glass-panel rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Riwayat Sesi Terbaru</h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
            >
              Lihat Semua →
            </button>
          </div>

          {recentSessions.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Belum ada sesi tersimpan. Sesi hasil Upload Video maupun Live Camera akan
              otomatis tercatat di sini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.025] text-slate-400 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Session ID</th>
                    <th className="px-4 py-2.5 font-medium">Metode</th>
                    <th className="px-4 py-2.5 font-medium">Durasi</th>
                    <th className="px-4 py-2.5 font-medium">PERCLOS</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {recentSessions.slice(0, 6).map((s) => (
                    <tr
                      key={s.sessionId}
                      onClick={() => onOpenSession(s.sessionId)}
                      className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-mono font-medium text-slate-200">
                          {s.sessionId}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate max-w-[180px]">
                          {s.videoName}
                        </div>
                      </td>
                      <td className="px-4 py-3 capitalize text-slate-300">
                        {s.detectionMethod.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-300">
                        {s.durationSec.toFixed(1)}s
                      </td>
                      <td className="px-4 py-3 font-mono font-medium text-slate-200">
                        {s.avgPerclos.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            s.vigilanceStatus === 'DROWSINESS_DETECTED'
                              ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                              : s.vigilanceStatus === 'WARNING'
                                ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                                : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                          }`}
                        >
                          {s.drowsinessLevel}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
