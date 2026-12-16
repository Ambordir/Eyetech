import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Compass,
  Download,
  Eye,
  FileDown,
  FileSpreadsheet,
  Gauge,
  PlayCircle,
  RefreshCw,
  Save,
  ShieldAlert,
  Smile,
} from 'lucide-react';
import type { AnalysisConfig, AnalysisResult } from '../types/analysis';
import { formatTimeSec } from '../engine/earMarMath';

interface StatsAndEventsPanelProps {
  result: AnalysisResult;
  onSeekTo: (timeSec: number) => void;
  onExportPdf: () => void;
  onSaveSession: () => void;
  onRecalibrate: (nextConfig: AnalysisConfig) => void;
  onAnalyzeNewVideo: () => void;
}

export const StatsAndEventsPanel: React.FC<StatsAndEventsPanelProps> = ({
  result,
  onSeekTo,
  onExportPdf,
  onSaveSession,
  onRecalibrate,
  onAnalyzeNewVideo,
}) => {
  const { summary, events } = result;
  const [earThr, setEarThr] = useState(result.config.earThreshold);
  const [marThr, setMarThr] = useState(result.config.marThreshold);
  const [eyeMinDur, setEyeMinDur] = useState(result.config.eyeClosedMinDurationSec);
  const [yawnMinDur, setYawnMinDur] = useState(result.config.yawnMinDurationSec);

  useEffect(() => {
    setEarThr(result.config.earThreshold);
    setMarThr(result.config.marThreshold);
    setEyeMinDur(result.config.eyeClosedMinDurationSec);
    setYawnMinDur(result.config.yawnMinDurationSec);
  }, [
    result.sessionId,
    result.config.earThreshold,
    result.config.marThreshold,
    result.config.eyeClosedMinDurationSec,
    result.config.yawnMinDurationSec,
  ]);

  const hasPendingRecalibration =
    Math.abs(earThr - result.config.earThreshold) > 0.001 ||
    Math.abs(marThr - result.config.marThreshold) > 0.001 ||
    Math.abs(eyeMinDur - result.config.eyeClosedMinDurationSec) > 0.01 ||
    Math.abs(yawnMinDur - result.config.yawnMinDurationSec) > 0.01;

  const levelStyle =
    summary.vigilanceStatus === 'DROWSINESS_DETECTED'
      ? {
          border: 'border-rose-500/45',
          bg: 'from-rose-950/50 via-slate-900 to-slate-900',
          badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
          text: 'text-rose-400',
          icon: <ShieldAlert className="w-6 h-6 text-rose-400" />,
        }
      : summary.vigilanceStatus === 'WARNING'
        ? {
            border: 'border-amber-500/45',
            bg: 'from-amber-950/40 via-slate-900 to-slate-900',
            badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
            text: 'text-amber-400',
            icon: <AlertTriangle className="w-6 h-6 text-amber-400" />,
          }
        : {
            border: 'border-emerald-500/40',
            bg: 'from-emerald-950/35 via-slate-900 to-slate-900',
            badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
            text: 'text-emerald-400',
            icon: <CheckCircle2 className="w-6 h-6 text-emerald-400" />,
          };

  const handleExportCsv = () => {
    const header = [
      'frame_index',
      'timestamp_sec',
      'face_detected',
      'left_ear',
      'right_ear',
      'smoothed_ear',
      'smoothed_mar',
      'rolling_perclos',
      'pitch_deg',
      'yaw_deg',
      'roll_deg',
      'head_direction',
      'is_eye_closed',
      'is_mouth_open',
      'vigilance_status',
    ].join(',');
    const rows = result.frames.map((f) =>
      [
        f.frameIndex,
        f.timestamp.toFixed(3),
        f.faceDetected ? 1 : 0,
        f.leftEar.toFixed(4),
        f.rightEar.toFixed(4),
        f.ear.toFixed(4),
        f.mar.toFixed(4),
        f.rollingPerclos.toFixed(1),
        f.headPose.pitch.toFixed(1),
        f.headPose.yaw.toFixed(1),
        f.headPose.roll.toFixed(1),
        `"${f.headPose.direction}"`,
        f.isEyeClosed ? 1 : 0,
        f.isMouthOpen ? 1 : 0,
        f.vigilanceStatus,
      ].join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eyetech_metrics_${summary.sessionId}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Executive Vigilance Banner */}
      <div
        className={`rounded-3xl border ${levelStyle.border} bg-gradient-to-r ${levelStyle.bg} p-5 sm:p-6 shadow-[0_20px_50px_-22px_rgba(0,0,0,0.8)] backdrop-blur-xl`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#0D1117]/90 border border-white/[0.08] flex items-center justify-center shrink-0">
              {levelStyle.icon}
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#0D1117]/90 border border-white/[0.08] text-blue-300">
                  {summary.sessionId}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${levelStyle.badge}`}
                >
                  {summary.drowsinessLevel.toUpperCase()}
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  {summary.processingFps.toFixed(1)} FPS • {summary.videoDuration.toFixed(1)}s
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                Skor Indikasi Kantuk:{' '}
                <span className={`font-mono ${levelStyle.text}`}>
                  {summary.drowsinessScore}
                </span>
                <span className="text-sm font-normal text-slate-400"> / 100</span>
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
                {summary.recommendation}
              </p>
              <div className="pt-1 flex flex-wrap gap-1.5">
                {summary.classificationReasons.map((reason, idx) => (
                  <span
                    key={idx}
                    className="text-[11px] px-2.5 py-0.5 rounded-lg bg-[#0D1117]/85 border border-white/[0.08] text-slate-300"
                  >
                    • {reason}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onExportPdf}
              className="btn-primary-glow inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs cursor-pointer"
            >
              <FileDown className="w-4 h-4" />
              <span>PDF (4 Hal)</span>
            </button>
            <button
              type="button"
              onClick={onSaveSession}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl font-semibold text-xs bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Simpan Sesi</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-semibold text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={onAnalyzeNewVideo}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl font-semibold text-xs bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Video Baru</span>
            </button>
          </div>
        </div>
      </div>

      {/* 8 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="glass-card glass-card-hover rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>PERCLOS (Avg / Maks)</span>
            <Gauge className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-violet-300">
            {summary.perclos.toFixed(1)}%{' '}
            <span className="text-xs text-slate-400">/ {summary.maxRollingPerclos.toFixed(1)}%</span>
          </div>
          <div className="text-[11px] text-slate-500">Rolling {result.config.perclosWindowSec}s window</div>
        </div>

        <div className="glass-card glass-card-hover rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Rata-rata EAR</span>
            <Eye className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-blue-300">
            {summary.avgEar.toFixed(3)}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Min {summary.minEar.toFixed(2)} • Maks {summary.maxEar.toFixed(2)}
          </div>
        </div>

        <div className="glass-card glass-card-hover rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Rata-rata MAR</span>
            <Smile className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-amber-300">
            {summary.avgMar.toFixed(3)}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Min {summary.minMar.toFixed(2)} • Maks {summary.maxMar.toFixed(2)}
          </div>
        </div>

        <div className="glass-card glass-card-hover rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Kedipan &amp; BPM</span>
            <Eye className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-emerald-300">
            {summary.blinkEstimateCount}x{' '}
            <span className="text-xs text-slate-400">({summary.blinksPerMinute} BPM)</span>
          </div>
          <div className="text-[11px] text-slate-500">
            Avg durasi {summary.avgBlinkDurationSec.toFixed(2)}s
          </div>
        </div>

        <div className="glass-card glass-card-hover rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Mata Tertutup Lama</span>
            <Eye className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-rose-400">
            {summary.eyeClosureEventCount}x
          </div>
          <div className="text-[11px] text-slate-500">
            Total tutup {summary.totalEyeClosedDurationSec.toFixed(1)}s
          </div>
        </div>

        <div className="glass-card glass-card-hover rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Indikasi Menguap</span>
            <Smile className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-amber-400">
            {summary.yawnEventCount}x
          </div>
          <div className="text-[11px] text-slate-500">
            Total durasi {summary.totalYawnDurationSec.toFixed(1)}s
          </div>
        </div>

        <div className="glass-card glass-card-hover rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Head Pose &amp; Menunduk</span>
            <Compass className="w-4 h-4 text-violet-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-100">
            {summary.headDroopEventCount}x
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            P:{summary.avgPitch}° Y:{summary.avgYaw}° R:{summary.avgRoll}°
          </div>
        </div>

        <div className="glass-card glass-card-hover rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-slate-400 text-xs">
            <span>Total Peringatan</span>
            <Bell className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-xl font-mono font-extrabold text-rose-300">
            {summary.totalAlerts}x
          </div>
          <div className="text-[11px] text-slate-500">
            Deteksi wajah {summary.faceDetectionRate}%
          </div>
        </div>
      </div>

      {/* Kalibrasi Ulang Threshold Instan */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-white">
              Kalibrasi Ulang Threshold Instan
            </h3>
            <p className="text-xs text-slate-400">
              Evaluasi ulang EAR/MAR, PERCLOS, event, dan alert secara langsung.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 max-w-2xl">
            <label className="text-[11px] text-slate-400 space-y-1">
              <div className="flex justify-between">
                <span>EAR Thr</span>
                <span className="font-mono text-rose-400">{earThr.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.14}
                max={0.30}
                step={0.01}
                value={earThr}
                onChange={(e) => setEarThr(parseFloat(e.target.value))}
                className="w-full accent-rose-400"
              />
            </label>

            <label className="text-[11px] text-slate-400 space-y-1">
              <div className="flex justify-between">
                <span>MAR Thr</span>
                <span className="font-mono text-amber-400">{marThr.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.40}
                max={0.85}
                step={0.02}
                value={marThr}
                onChange={(e) => setMarThr(parseFloat(e.target.value))}
                className="w-full accent-amber-400"
              />
            </label>

            <label className="text-[11px] text-slate-400 space-y-1">
              <div className="flex justify-between">
                <span>Min Mata</span>
                <span className="font-mono text-slate-200">{eyeMinDur.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={3.0}
                step={0.1}
                value={eyeMinDur}
                onChange={(e) => setEyeMinDur(parseFloat(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>

            <label className="text-[11px] text-slate-400 space-y-1">
              <div className="flex justify-between">
                <span>Min Menguap</span>
                <span className="font-mono text-slate-200">{yawnMinDur.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0.8}
                max={4.0}
                step={0.1}
                value={yawnMinDur}
                onChange={(e) => setYawnMinDur(parseFloat(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </label>
          </div>

          <button
            type="button"
            disabled={!hasPendingRecalibration}
            onClick={() =>
              onRecalibrate({
                ...result.config,
                earThreshold: earThr,
                marThreshold: marThr,
                eyeClosedMinDurationSec: eyeMinDur,
                yawnMinDurationSec: yawnMinDur,
              })
            }
            className="px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-35 cursor-pointer shrink-0"
          >
            Terapkan Ulang
          </button>
        </div>
      </div>

      {/* Log Kejadian & Galeri Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 glass-panel rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08]">
            <h3 className="text-sm font-bold text-white">
              Log Kejadian Indikasi Kantuk ({events.length})
            </h3>
          </div>

          {events.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Tidak ada kejadian mata tertutup lama, menguap, maupun kepala menunduk
              berkepanjangan pada sesi ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0D1117]/85 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Kejadian</th>
                    <th className="px-4 py-2.5">Waktu</th>
                    <th className="px-4 py-2.5">Durasi</th>
                    <th className="px-4 py-2.5">Puncak</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {events.map((ev) => (
                    <tr
                      key={ev.id}
                      onClick={() => onSeekTo(ev.startTime)}
                      className="hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="px-4 py-2.5 font-medium text-slate-200">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              ev.type === 'eye_closure'
                                ? 'bg-rose-500'
                                : ev.type === 'yawn'
                                  ? 'bg-amber-500'
                                  : 'bg-violet-500'
                            }`}
                          />
                          {ev.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        {formatTimeSec(ev.startTime)} – {formatTimeSec(ev.endTime)}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-white">
                        {ev.duration.toFixed(2)}s
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        {ev.metricUnit} {ev.peakValue}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className="inline-flex items-center gap-1 text-blue-400 font-semibold">
                          <PlayCircle className="w-3.5 h-3.5" />
                          Lompat
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="xl:col-span-5 glass-panel rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">Bukti Snapshot Deteksi</h3>
          {events.filter((e) => e.snapshotDataUrl).length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.08] p-8 text-center text-xs text-slate-500">
              Snapshot bukti otomatis tersimpan saat analisis video mendeteksi kejadian.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {events
                .filter((e) => e.snapshotDataUrl)
                .slice(0, 4)
                .map((ev) => (
                  <div
                    key={ev.id}
                    onClick={() => onSeekTo(ev.startTime)}
                    className="group rounded-xl overflow-hidden border border-white/[0.08] hover:border-cyan-500/50 bg-slate-950 cursor-pointer"
                  >
                    <div className="relative aspect-video overflow-hidden">
                      <img
                        src={ev.snapshotDataUrl}
                        alt={ev.label}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                      <a
                        href={ev.snapshotDataUrl}
                        download={`eyetech_${ev.id}.jpg`}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute top-1.5 right-1.5 p-1 rounded bg-[#0D1117]/90 text-slate-200 hover:text-blue-300"
                      >
                        <Download className="w-3 h-3" />
                      </a>
                    </div>
                    <div className="p-2 flex items-center justify-between text-[10px] font-mono">
                      <span className="text-slate-300">@{formatTimeSec(ev.startTime)}</span>
                      <span className="text-blue-300 font-bold">
                        {ev.metricUnit} {ev.peakValue}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
