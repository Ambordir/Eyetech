import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Eye,
  Layers,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Smile,
  Terminal,
} from 'lucide-react';
import type { AnalysisConfig, AnalysisResult, FrameMetric } from '../types/analysis';
import { formatTimeSec } from '../engine/earMarMath';
import { getStatusMeta, renderDetectionOverlay, drawTelemetryReplayBackdrop } from '../engine/canvasRenderer';
import { drawDemoBackdrop } from '../engine/demoData';

interface DetectionVideoPlayerProps {
  result: AnalysisResult;
  currentTime: number;
  onTimeChange: (timeSec: number) => void;
  seekRequest: { time: number; seq: number } | null;
}

export const DetectionVideoPlayer: React.FC<DetectionVideoPlayerProps> = ({
  result,
  currentTime,
  onTimeChange,
  seekRequest,
}) => {
  const hasSourceVideo = Boolean(result.sourceVideoUrl);
  const isDemoMode =
    !hasSourceVideo && result.summary.detectionMethod === 'demo_simulation';
  const isTelemetryReplay = !hasSourceVideo && !isDemoMode;
  const isVirtualCanvas = !hasSourceVideo;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [overlayConfig, setOverlayConfig] = useState<AnalysisConfig>(result.config);

  useEffect(() => {
    setOverlayConfig(result.config);
  }, [result.config]);

  const duration = Math.max(0.1, result.summary.videoDuration);

  // Cari FrameMetric terdekat dari timestamp saat ini menggunakan binary search
  const findClosestFrame = useCallback(
    (t: number): FrameMetric | null => {
      const frames = result.frames;
      if (frames.length === 0) return null;
      let lo = 0;
      let hi = frames.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (frames[mid].timestamp < t) lo = mid + 1;
        else hi = mid;
      }
      if (
        lo > 0 &&
        Math.abs(frames[lo - 1].timestamp - t) < Math.abs(frames[lo].timestamp - t)
      ) {
        return frames[lo - 1];
      }
      return frames[lo];
    },
    [result.frames]
  );

  const currentMetric = useMemo(
    () => findClosestFrame(currentTime),
    [findClosestFrame, currentTime]
  );

  // Render frame & overlay ke canvas
  const drawFrameAt = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const metric = findClosestFrame(t);

      if (isVirtualCanvas) {
        if (canvas.width !== 854 || canvas.height !== 480) {
          canvas.width = 854;
          canvas.height = 480;
        }
        if (isDemoMode) {
          if (metric) {
            drawDemoBackdrop(ctx, canvas.width, canvas.height, metric);
            renderDetectionOverlay(ctx, canvas.width, canvas.height, metric, overlayConfig);
          }
        } else {
          drawTelemetryReplayBackdrop(
            ctx,
            canvas.width,
            canvas.height,
            metric,
            `${result.summary.sessionId} (${result.summary.detectionMethod.replace('_', ' ')})`
          );
          renderDetectionOverlay(ctx, canvas.width, canvas.height, metric, overlayConfig);
        }
      } else {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        const w = video.videoWidth || 854;
        const h = video.videoHeight || 480;
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        ctx.drawImage(video, 0, 0, w, h);
        renderDetectionOverlay(ctx, w, h, metric, overlayConfig);
      }
    },
    [
      findClosestFrame,
      isDemoMode,
      isVirtualCanvas,
      overlayConfig,
      result.summary.detectionMethod,
      result.summary.sessionId,
    ]
  );

  // Tangani permintaan lompat waktu dari grafik atau tabel log kejadian
  useEffect(() => {
    if (!seekRequest) return;
    const clamped = Math.max(0, Math.min(duration, seekRequest.time));
    onTimeChange(clamped);
    if (!isVirtualCanvas && videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
    drawFrameAt(clamped);
  }, [seekRequest, duration, isVirtualCanvas, onTimeChange, drawFrameAt]);

  // Sinkronisasi playback rate
  useEffect(() => {
    if (!isVirtualCanvas && videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, isVirtualCanvas]);

  // Loop animasi saat video diputar (baik real video maupun demo/replay canvas)
  useEffect(() => {
    if (!isPlaying) {
      drawFrameAt(currentTime);
      return;
    }

    let rafId = 0;
    let lastNow = performance.now();
    let demoT = currentTime >= duration - 0.05 ? 0 : currentTime;

    const tick = (now: number) => {
      if (isVirtualCanvas) {
        const dt = ((now - lastNow) / 1000) * playbackRate;
        lastNow = now;
        demoT += dt;
        if (demoT >= duration) {
          demoT = duration;
          onTimeChange(demoT);
          drawFrameAt(demoT);
          setIsPlaying(false);
          return;
        }
        onTimeChange(demoT);
        drawFrameAt(demoT);
      } else {
        const video = videoRef.current;
        if (video) {
          onTimeChange(video.currentTime);
          drawFrameAt(video.currentTime);
          if (video.ended || video.paused) {
            setIsPlaying(false);
            return;
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isVirtualCanvas, playbackRate, duration, drawFrameAt, onTimeChange]);

  // Re-draw ketika overlay toggle diubah saat pause
  useEffect(() => {
    drawFrameAt(currentTime);
  }, [overlayConfig, currentTime, drawFrameAt]);

  const togglePlay = () => {
    if (isVirtualCanvas) {
      if (!isPlaying && currentTime >= duration - 0.05) {
        onTimeChange(0);
      }
      setIsPlaying((p) => !p);
      return;
    }

    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.currentTime >= duration - 0.05) {
        video.currentTime = 0;
      }
      video.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (t: number) => {
    const clamped = Math.max(0, Math.min(duration, t));
    onTimeChange(clamped);
    if (!isVirtualCanvas && videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
    drawFrameAt(clamped);
  };

  const stepFrame = (delta: number) => {
    const step = 1 / Math.max(4, result.config.sampleFps);
    handleSeek(currentTime + delta * step);
  };

  const handleCapturePng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `eyetech_frame_${currentTime.toFixed(2)}s.png`;
    a.click();
  };

  const statusMeta = getStatusMeta(currentMetric?.status ?? 'normal');

  return (
    <div className="glass-panel rounded-2xl overflow-hidden">
      {/* Header Bar */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: statusMeta.color }}
          />
          <div>
            <h2 className="text-sm sm:text-base font-bold text-white">
              Video Hasil Deteksi Computer Vision
            </h2>
            <p className="text-[11px] text-slate-400">
              {result.summary.videoName} • {result.summary.videoWidth}×
              {result.summary.videoHeight}
              {isDemoMode && (
                <span className="ml-2 text-blue-400 font-semibold">
                  (Mode Demo Simulasi)
                </span>
              )}
              {isTelemetryReplay && (
                <span className="ml-2 text-indigo-300 font-semibold">
                  (Replay Telemetri Sesi Tersimpan)
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCapturePng}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-blue-400" />
            <span>Simpan Frame</span>
          </button>

          {result.annotatedVideoUrl && (
            <a
              href={result.annotatedVideoUrl}
              download={`eyetech_deteksi_${result.summary.videoName.replace(/\.[^.]+$/, '')}.webm`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-500/12 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Video (.webm)</span>
            </a>
          )}
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="relative bg-[#030612] aspect-video w-full flex items-center justify-center overflow-hidden">
        {!isVirtualCanvas && (
          <video
            ref={videoRef}
            src={result.sourceVideoUrl}
            playsInline
            muted
            onLoadedData={() => drawFrameAt(currentTime)}
            onSeeked={() => drawFrameAt(videoRef.current?.currentTime ?? currentTime)}
            className="hidden"
          />
        )}
        <canvas
          ref={canvasRef}
          onClick={togglePlay}
          className="w-full h-full object-contain cursor-pointer"
        />

        {!isPlaying && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="Putar Video"
            className="btn-primary-glow absolute flex items-center justify-center w-16 h-16 rounded-full cursor-pointer"
          >
            <Play className="w-7 h-7 fill-current ml-1" />
          </button>
        )}
      </div>

      {/* Timeline with Event Markers */}
      <div className="px-4 sm:px-5 pt-4 pb-3 space-y-3 bg-[#060b18]/90">
        <div className="relative">
          {/* Event marker bands behind scrubber */}
          <div className="relative h-3 rounded-full bg-slate-800 overflow-hidden mb-1.5">
            {result.events.map((ev) => {
              const leftPct = (ev.startTime / duration) * 100;
              const widthPct = Math.max(1.2, ((ev.endTime - ev.startTime) / duration) * 100);
              return (
                <button
                  key={ev.id}
                  type="button"
                  title={`${ev.label} (${formatTimeSec(ev.startTime)} - ${formatTimeSec(ev.endTime)})`}
                  onClick={() => handleSeek(ev.startTime)}
                  className={`absolute top-0 bottom-0 transition-opacity hover:opacity-100 opacity-85 cursor-pointer ${
                    ev.type === 'eye_closure'
                      ? 'bg-rose-500'
                      : ev.type === 'head_droop'
                        ? 'bg-violet-500'
                        : 'bg-amber-500'
                  }`}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                />
              );
            })}
            {/* Current playhead indicator */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-cyan-300 shadow-[0_0_8px_#22d3ee]"
              style={{ left: `${(currentTime / duration) * 100}%` }}
            />
          </div>

          <input
            type="range"
            min={0}
            max={duration}
            step={0.02}
            value={currentTime}
            onChange={(e) => handleSeek(parseFloat(e.target.value))}
            className="w-full accent-cyan-400 cursor-pointer h-1.5"
          />
        </div>

        {/* Transport Controls + Live Metrics */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="flex items-center justify-center w-9 h-9 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => stepFrame(-1)}
              title="Frame Sebelumnya"
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepFrame(1)}
              title="Frame Berikutnya"
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <span className="ml-1 text-xs font-mono text-slate-300">
              {formatTimeSec(currentTime)} / {formatTimeSec(duration)}
            </span>

            <div className="hidden sm:flex items-center gap-1 ml-2 bg-slate-950 p-0.5 rounded-lg border border-white/[0.08]">
              {[0.5, 1, 1.5, 2].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => setPlaybackRate(rate)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono cursor-pointer ${
                    playbackRate === rate
                      ? 'bg-blue-500/18 text-blue-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>

          {/* Live Overlay Layer Toggles */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {(
              [
                ['showFaceMesh', 'Mesh', Layers],
                ['showEyeContours', 'Mata', Eye],
                ['showMouthContours', 'Mulut', Smile],
                ['showHudOverlay', 'HUD', Terminal],
              ] as const
            ).map(([key, label, Icon]) => {
              const active = overlayConfig[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() =>
                    setOverlayConfig((prev) => ({ ...prev, [key]: !prev[key] }))
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-500/12 text-blue-300 border-blue-500/30'
                      : 'bg-slate-950 text-slate-500 border-white/[0.08] hover:text-slate-300'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Legend Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.07] text-[11px] text-slate-400">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
              Mata Tertutup (EAR &lt; {result.config.earThreshold.toFixed(2)})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
              Menguap (MAR &gt; {result.config.marThreshold.toFixed(2)})
            </span>
          </div>
          {currentMetric && (
            <div className="font-mono text-xs flex items-center gap-3">
              <span>
                EAR:{' '}
                <strong
                  className={
                    currentMetric.isEyeClosed ? 'text-rose-400' : 'text-emerald-400'
                  }
                >
                  {currentMetric.faceDetected ? currentMetric.ear.toFixed(3) : '---'}
                </strong>
              </span>
              <span>
                MAR:{' '}
                <strong
                  className={
                    currentMetric.isMouthOpen ? 'text-amber-400' : 'text-blue-400'
                  }
                >
                  {currentMetric.faceDetected ? currentMetric.mar.toFixed(3) : '---'}
                </strong>
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
