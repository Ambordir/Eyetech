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
      desc: 'Kondisi mata relatif normal, tidak ada pola indikasi kantuk signifikan.',
      cardClass:
        'bg-gradient-to-br from-emerald-500/14 via-emerald-950/30 to-[#090f22]/90 border-emerald-400/30 text-emerald-200',
      dotClass: 'bg-emerald-400 shadow-[0_0_10px_#34d399]',
      activeRing: 'ring-2 ring-emerald-400/80 shadow-[0_0_28px_-6px_rgba(16,185,129,0.4)]',
      icon: CheckCircle2,
    },
    {
      key: 'WARNING' as const,
      title: 'WARNING',
      desc: 'Peningkatan durasi mata tertutup, PERCLOS naik, menguap berulang, atau kepala menunduk.',
      cardClass:
        'bg-gradient-to-br from-amber-500/15 via-amber-950/30 to-[#090f22]/90 border-amber-400/35 text-amber-200',
      dotClass: 'bg-amber-400 shadow-[0_0_10px_#fbbf24]',
      activeRing: 'ring-2 ring-amber-400/85 shadow-[0_0_28px_-6px_rgba(245,158,11,0.4)]',
      icon: AlertTriangle,
    },
    {
      key: 'DROWSINESS_DETECTED' as const,
      title: 'DROWSINESS DETECTED',
      desc: 'Kombinasi kuat penutupan mata berkepanjangan, PERCLOS tinggi, & indikator pendukung.',
      cardClass:
        'bg-gradient-to-br from-rose-500/16 via-rose-950/35 to-[#090f22]/90 border-rose-400/40 text-rose-200',
      dotClass: 'bg-rose-400 shadow-[0_0_10px_#fb7185]',
      activeRing: 'ring-2 ring-rose-500/85 shadow-[0_0_28px_-6px_rgba(244,63,94,0.45)]',
      icon: ShieldAlert,
    },
    {
      key: 'NO_FACE' as const,
      title: 'NO FACE DETECTED',
      desc: 'Wajah tidak terdeteksi — periode diabaikan agar tidak bias sebagai kantuk.',
      cardClass:
        'bg-gradient-to-br from-slate-500/12 via-slate-900/40 to-[#090f22]/90 border-slate-500/30 text-slate-300',
      dotClass: 'bg-slate-400',
      activeRing: 'ring-2 ring-slate-400/70',
      icon: UserX,
    },
  ];

  const formatDurationHuman = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = Math.round(sec % 60);
    return mins > 0 ? `${mins}m ${rem}d` : `${rem} dtk`;
  };

  return (
    <div className="space-y-6">
      {/* Hero Aurora Banner */}
      <div className="relative overflow-hidden rounded-3xl hero-aurora p-6 sm:p-8 bg-tech-grid">
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold bg-cyan-400/12 text-cyan-200 border border-cyan-400/30 shadow-[0_0_16px_rgba(34,211,238,0.18)]">
              <Activity className="w-3.5 h-3.5 text-cyan-300" />
              EyeTech Computer Vision Monitoring Center
            </span>
            <h2 className="text-2xl sm:text-3xl lg:text-[34px] font-extrabold text-white leading-tight">
              Deteksi Indikasi Kantuk{' '}
              <span className="bg-gradient-to-r from-cyan-300 via-sky-300 to-indigo-400 bg-clip-text text-transparent">
                Real-Time &amp; Video Digital
              </span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-300/85 leading-relaxed">
              Pantau kondisi mata (<strong className="text-cyan-200">EAR</strong>),
              aktivitas menguap (<strong className="text-amber-200">MAR</strong>),{' '}
              <strong className="text-violet-200">PERCLOS</strong>, kedipan, serta{' '}
              <strong className="text-indigo-200">Head Pose Estimation</strong> secara
              terpadu dengan alarm otomatis, database SQLite, dan laporan PDF 4 halaman.
            </p>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('camera')}
                className="btn-primary-glow inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Mulai Live Camera</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('upload')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-white/[0.06] hover:bg-white/[0.11] text-white border border-white/[0.12] transition-all cursor-pointer"
              >
                <Upload className="w-4 h-4 text-cyan-300" />
                <span>Upload Video</span>
              </button>
              <button
                type="button"
                onClick={onRunDemo}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-200 border border-indigo-400/35 transition-all cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-cyan-300" />
                <span>Demo Simulasi</span>
              </button>
            </div>
          </div>

          {/* Decorative Biometric Radar Visual */}
          <div className="hidden lg:flex items-center justify-center relative w-44 h-44 shrink-0 mr-2">
            <div className="absolute inset-0 rounded-full border border-cyan-400/20 animate-pulse" />
            <div className="absolute inset-4 rounded-full border border-indigo-400/25 border-dashed" />
            <div className="absolute inset-9 rounded-full bg-gradient-to-br from-cyan-400/20 via-blue-500/20 to-indigo-600/25 border border-cyan-300/40 backdrop-blur-md flex flex-col items-center justify-center shadow-[0_0_35px_rgba(34,211,238,0.28)]">
              <Eye className="w-9 h-9 text-cyan-300" />
              <span className="text-[10px] font-mono font-bold text-cyan-200 mt-1">
                478 PTS
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 8 Statistik Utama dengan Medallion Ikon Bercahaya */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        {[
          {
            label: 'Total Sesi Pemeriksaan',
            value: String(stats.totalSessions),
            sub: 'Tersimpan di database',
            icon: History,
            valColor: 'text-cyan-200',
            badgeBg: 'bg-cyan-500/15 border-cyan-400/30 text-cyan-300',
          },
          {
            label: 'Total Durasi Monitoring',
            value: formatDurationHuman(stats.totalDurationSec),
            sub: `${stats.totalDurationSec.toFixed(1)} detik total`,
            icon: Clock,
            valColor: 'text-sky-200',
            badgeBg: 'bg-sky-500/15 border-sky-400/30 text-sky-300',
          },
          {
            label: 'Total Jumlah Kedipan',
            value: String(stats.totalBlinks),
            sub: 'Kedipan normal terdeteksi',
            icon: Eye,
            valColor: 'text-emerald-300',
            badgeBg: 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300',
          },
          {
            label: 'Total Indikasi Menguap',
            value: String(stats.totalYawns),
            sub: 'Episode MAR berkepanjangan',
            icon: Smile,
            valColor: 'text-amber-300',
            badgeBg: 'bg-amber-500/15 border-amber-400/30 text-amber-300',
          },
          {
            label: 'Total Peringatan',
            value: String(stats.totalAlerts),
            sub: 'Warning & Drowsiness alerts',
            icon: Bell,
            valColor: 'text-rose-300',
            badgeBg: 'bg-rose-500/15 border-rose-400/30 text-rose-300',
          },
          {
            label: 'Rata-rata EAR',
            value: stats.avgEar > 0 ? stats.avgEar.toFixed(3) : '---',
            sub: 'Eye Aspect Ratio lintas sesi',
            icon: Eye,
            valColor: 'text-teal-200',
            badgeBg: 'bg-teal-500/15 border-teal-400/30 text-teal-300',
          },
          {
            label: 'Rata-rata MAR',
            value: stats.avgMar > 0 ? stats.avgMar.toFixed(3) : '---',
            sub: 'Mouth Aspect Ratio lintas sesi',
            icon: Smile,
            valColor: 'text-orange-200',
            badgeBg: 'bg-orange-500/15 border-orange-400/30 text-orange-300',
          },
          {
            label: 'Rata-rata PERCLOS',
            value: `${stats.avgPerclos.toFixed(1)}%`,
            sub: 'Persentase kelopak tertutup',
            icon: Gauge,
            valColor: 'text-violet-300',
            badgeBg: 'bg-violet-500/15 border-violet-400/30 text-violet-300',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="glass-card glass-card-hover rounded-2xl p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400 truncate">
                  {card.label}
                </span>
                <div
                  className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${card.badgeBg}`}
                >
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div>
                <div className={`text-2xl font-mono font-extrabold ${card.valColor}`}>
                  {card.value}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{card.sub}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Status Cards */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-200 tracking-wide">
          Indikator Status Kewaspadaan Sistem
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {statusCards.map((sc) => {
            const Icon = sc.icon;
            const isActive = Boolean(activeResult) && activeStatus === sc.key;
            return (
              <div
                key={sc.key}
                className={`rounded-2xl border p-4 space-y-2 backdrop-blur-md transition-all ${sc.cardClass} ${
                  isActive ? sc.activeRing : 'opacity-85 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2 text-xs font-extrabold tracking-wide">
                    <span className={`w-2 h-2 rounded-full ${sc.dotClass}`} />
                    {sc.title}
                  </span>
                  <Icon className="w-4 h-4 opacity-90" />
                </div>
                <p className="text-[11px] text-slate-300/90 leading-relaxed">
                  {sc.desc}
                </p>
                {isActive && (
                  <div className="pt-1 text-[10px] font-mono uppercase tracking-wider font-bold text-white">
                    ● Status Sesi Aktif
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Informasi Sesi Aktif + Riwayat Sesi Terbaru */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Informasi Sesi Aktif</h3>
            {activeResult && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-400/25">
                {activeResult.summary.sessionId}
              </span>
            )}
          </div>

          {activeResult ? (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-500">Tanggal</div>
                  <div className="font-semibold text-slate-100 mt-0.5">
                    {new Date(activeResult.summary.startedAt).toLocaleDateString('id-ID')}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-500">Waktu Mulai</div>
                  <div className="font-mono font-semibold text-slate-100 mt-0.5">
                    {new Date(activeResult.summary.startedAt).toLocaleTimeString('id-ID')}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-500">Durasi Analisis</div>
                  <div className="font-mono font-semibold text-cyan-300 mt-0.5">
                    {activeResult.summary.videoDuration.toFixed(1)} detik
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-500">Metode Deteksi</div>
                  <div className="font-semibold text-slate-100 mt-0.5 capitalize">
                    {activeResult.summary.detectionMethod.replace('_', ' ')}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3.5 space-y-1.5">
                <div className="text-[11px] font-bold text-slate-200">
                  Pesan Status &amp; Alasan Klasifikasi:
                </div>
                <p className="text-xs text-cyan-200">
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
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/30 transition-all cursor-pointer"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  <span>Lihat 7 Grafik</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] text-slate-100 border border-white/[0.1] transition-all cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-indigo-300" />
                  <span>Laporan PDF</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/[0.1] bg-white/[0.02] p-8 text-center space-y-2">
              <Activity className="w-8 h-8 text-cyan-400/50 mx-auto" />
              <p className="text-xs font-semibold text-slate-200">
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
        <div className="lg:col-span-7 glass-panel rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Riwayat Sesi Terbaru</h3>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 cursor-pointer"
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
                <thead className="bg-white/[0.03] text-slate-400 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Session ID</th>
                    <th className="px-4 py-3">Metode</th>
                    <th className="px-4 py-3">Durasi</th>
                    <th className="px-4 py-3">PERCLOS</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {recentSessions.slice(0, 6).map((s) => (
                    <tr
                      key={s.sessionId}
                      onClick={() => onOpenSession(s.sessionId)}
                      className="hover:bg-cyan-500/[0.06] cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-mono font-semibold text-cyan-300">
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
                      <td className="px-4 py-3 font-mono font-bold text-violet-300">
                        {s.avgPerclos.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                            s.vigilanceStatus === 'DROWSINESS_DETECTED'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-400/35'
                              : s.vigilanceStatus === 'WARNING'
                                ? 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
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
