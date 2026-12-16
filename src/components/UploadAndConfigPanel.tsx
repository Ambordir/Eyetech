import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Cpu,
  FileVideo,
  Play,
  Sliders,
  Sparkles,
  Square,
  UploadCloud,
} from 'lucide-react';
import type {
  AnalysisConfig,
  FrameMetric,
  ProcessingProgress,
} from '../types/analysis';
import { formatFileSize } from '../engine/earMarMath';

const MAX_VIDEO_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB safety limit
const ALLOWED_EXTENSIONS = ['.mp4', '.webm', '.mov', '.avi', '.mkv', '.m4v'];

interface UploadAndConfigPanelProps {
  selectedFile: File | null;
  onSelectFile: (file: File | null) => void;
  config: AnalysisConfig;
  onChangeConfig: (next: AnalysisConfig) => void;
  progress: ProcessingProgress;
  livePreviewMetric: FrameMetric | null;
  previewCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  errorMessage: string | null;
  onStartAnalysis: () => void;
  onCancelAnalysis: () => void;
  onRunDemo: () => void;
  onOpenWebcam: () => void;
}

export const UploadAndConfigPanel: React.FC<UploadAndConfigPanelProps> = ({
  selectedFile,
  onSelectFile,
  config,
  onChangeConfig,
  progress,
  livePreviewMetric,
  previewCanvasRef,
  errorMessage,
  onStartAnalysis,
  onCancelAnalysis,
  onRunDemo,
  onOpenWebcam,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationErr, setValidationErr] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [videoMeta, setVideoMeta] = useState<{
    width: number;
    height: number;
    duration: number;
  } | null>(null);

  const isBusy =
    progress.stage === 'loading_model' ||
    progress.stage === 'analyzing' ||
    progress.stage === 'finalizing';

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      setVideoMeta(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  const handleFiles = (files: FileList | null) => {
    setValidationErr(null);
    if (!files || files.length === 0) return;
    const f = files[0];
    const lowerName = f.name.toLowerCase();
    const extValid = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));

    if (!f.type.startsWith('video/') && !extValid) {
      setValidationErr(
        `Format file tidak didukung (${f.name}). Gunakan format MP4, AVI, MOV, WebM, atau MKV.`
      );
      return;
    }
    if (f.size > MAX_VIDEO_SIZE_BYTES) {
      setValidationErr(
        `Ukuran file (${formatFileSize(f.size)}) melebihi batas maksimum 500 MB.`
      );
      return;
    }
    if (f.size < 1024) {
      setValidationErr('File video terlalu kecil atau rusak.');
      return;
    }
    onSelectFile(f);
  };

  return (
    <div className="space-y-6">
      {/* Banner Header */}
      <div className="relative overflow-hidden rounded-3xl hero-aurora p-6 sm:p-7 bg-tech-grid">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-3xl space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs font-semibold">
              <Cpu className="w-3.5 h-3.5" />
              <span>Upload Video Detection • EAR, MAR, PERCLOS, Blink &amp; Head Pose</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-white">
              Analisis Video Digital Indikasi Kantuk
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Unggah video digital (MP4, AVI, MOV, WebM maks. 500 MB), pratinjau video,
              lalu jalankan deteksi MediaPipe Face Mesh lokal (video tidak dikirim ke
              server).
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={onRunDemo}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-blue-500/12 hover:bg-blue-500/20 text-blue-200 border border-blue-500/30 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 text-blue-400" />
              <span>Demo Simulasi (24 dtk)</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={onOpenWebcam}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-4 h-4 text-blue-400" />
              <span>Live Camera</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Upload + Video Preview OR Live Analysis Progress */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          {isBusy ? (
            <div className="glass-panel rounded-2xl border-cyan-400/35 p-5 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-ping" />
                  <h3 className="text-base font-bold text-white">
                    Memproses MediaPipe Face Mesh &amp; Head Pose
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={onCancelAnalysis}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Batalkan</span>
                </button>
              </div>

              <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-950 border border-white/[0.08] flex items-center justify-center">
                <canvas
                  ref={previewCanvasRef}
                  className="w-full h-full object-contain"
                />
                {progress.stage === 'loading_model' && (
                  <div className="absolute inset-0 bg-[#0D1117]/90 flex flex-col items-center justify-center gap-3 text-center p-4">
                    <div className="w-10 h-10 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
                    <p className="text-sm font-medium text-blue-200">
                      {progress.message}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300 font-medium">{progress.message}</span>
                  <span className="font-mono font-bold text-blue-400">
                    {progress.percent}%
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all duration-200"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>

                {livePreviewMetric && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                    <div className="rounded-xl bg-[#0D1117]/95 border border-white/[0.08] px-3 py-2">
                      <div className="text-[10px] text-slate-400">EAR (Smoothed)</div>
                      <div
                        className={`text-sm font-mono font-bold ${
                          livePreviewMetric.isEyeClosed
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {livePreviewMetric.faceDetected
                          ? livePreviewMetric.ear.toFixed(3)
                          : '---'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0D1117]/95 border border-white/[0.08] px-3 py-2">
                      <div className="text-[10px] text-slate-400">MAR (Smoothed)</div>
                      <div
                        className={`text-sm font-mono font-bold ${
                          livePreviewMetric.isMouthOpen
                            ? 'text-amber-400'
                            : 'text-blue-400'
                        }`}
                      >
                        {livePreviewMetric.faceDetected
                          ? livePreviewMetric.mar.toFixed(3)
                          : '---'}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0D1117]/95 border border-white/[0.08] px-3 py-2">
                      <div className="text-[10px] text-slate-400">PERCLOS</div>
                      <div className="text-sm font-mono font-bold text-violet-300">
                        {livePreviewMetric.rollingPerclos.toFixed(1)}%
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#0D1117]/95 border border-white/[0.08] px-3 py-2">
                      <div className="text-[10px] text-slate-400">Head Pose</div>
                      <div className="text-sm font-mono font-bold text-slate-100">
                        {livePreviewMetric.headPose.direction}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-col gap-4 h-full">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <UploadCloud className="w-5 h-5 text-blue-400" />
                  <span>Unggah &amp; Pratinjau Video Digital</span>
                </h3>
                <span className="text-[11px] font-mono text-slate-400">
                  MP4 • AVI • MOV • WebM
                </span>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFiles(e.dataTransfer.files);
                }}
                onClick={() => inputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-6 text-center transition-all cursor-pointer ${
                  isDragging
                    ? 'border-cyan-400 bg-blue-500/10'
                    : selectedFile
                      ? 'border-emerald-500/45 bg-emerald-500/5 hover:border-emerald-400'
                      : 'border-slate-700 bg-slate-950/50 hover:border-cyan-500/50 hover:bg-slate-900'
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  accept="video/*,.mp4,.avi,.mov,.webm,.mkv"
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />

                {selectedFile ? (
                  <div className="flex items-center justify-between gap-4 text-left">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                        <FileVideo className="w-6 h-6 text-emerald-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {selectedFile.name}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                          </span>
                          <span>• {formatFileSize(selectedFile.size)}</span>
                          {videoMeta && (
                            <>
                              <span>
                                • {videoMeta.width}×{videoMeta.height}
                              </span>
                              <span>• {videoMeta.duration.toFixed(1)} dtk</span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs text-blue-400 font-semibold shrink-0">
                      Ganti File
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2.5 py-4">
                    <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-500/10 border border-blue-500/25 flex items-center justify-center">
                      <UploadCloud className="w-7 h-7 text-blue-400" />
                    </div>
                    <p className="text-sm font-semibold text-slate-200">
                      Seret &amp; lepas file video di sini, atau{' '}
                      <span className="text-blue-400 underline">pilih file</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      Format didukung: MP4, AVI, MOV, WebM (Maks. 500 MB)
                    </p>
                  </div>
                )}
              </div>

              {/* Preview Video Sebelum Analisis (Section B.1) */}
              {previewUrl && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold text-slate-300">
                      Pratinjau Video Sebelum Analisis
                    </span>
                    {videoMeta && (
                      <span className="font-mono text-[11px]">
                        Target Sampling: {config.sampleFps} FPS • Estimasi{' '}
                        {Math.ceil(videoMeta.duration * config.sampleFps)} frame
                      </span>
                    )}
                  </div>
                  <div className="rounded-xl overflow-hidden border border-white/[0.08] bg-black aspect-video">
                    <video
                      src={previewUrl}
                      controls
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        setVideoMeta({
                          width: v.videoWidth,
                          height: v.videoHeight,
                          duration: v.duration,
                        });
                      }}
                      className="w-full h-full object-contain"
                    />
                  </div>
                </div>
              )}

              {(validationErr || errorMessage) && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{validationErr || errorMessage}</span>
                </div>
              )}

              <button
                type="button"
                disabled={!selectedFile}
                onClick={onStartAnalysis}
                className="btn-primary-glow w-full flex items-center justify-center gap-2.5 py-3.5 px-5 rounded-xl text-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Analysis (EAR, MAR, PERCLOS &amp; Head Pose)</span>
              </button>
            </div>
          )}
        </div>

        {/* Right: Parameter Konfigurasi Ringkas */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-blue-400" />
              <span>Parameter Analisis Cepat</span>
            </h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">
              Face Mesh 478
            </span>
          </div>

          <div className="space-y-3.5">
            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Threshold EAR (Mata Tertutup)</span>
                <span className="font-mono font-bold text-rose-400">
                  &lt; {config.earThreshold.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.14}
                max={0.30}
                step={0.01}
                disabled={isBusy}
                value={config.earThreshold}
                onChange={(e) =>
                  onChangeConfig({ ...config, earThreshold: parseFloat(e.target.value) })
                }
                className="w-full accent-rose-400 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Threshold MAR (Menguap)</span>
                <span className="font-mono font-bold text-amber-400">
                  &gt; {config.marThreshold.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.40}
                max={0.85}
                step={0.02}
                disabled={isBusy}
                value={config.marThreshold}
                onChange={(e) =>
                  onChangeConfig({ ...config, marThreshold: parseFloat(e.target.value) })
                }
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">PERCLOS Drowsy Threshold</span>
                <span className="font-mono font-bold text-violet-400">
                  &ge; {config.perclosDrowsyThreshold}%
                </span>
              </div>
              <input
                type="range"
                min={15}
                max={50}
                step={1}
                disabled={isBusy}
                value={config.perclosDrowsyThreshold}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    perclosDrowsyThreshold: parseInt(e.target.value, 10),
                  })
                }
                className="w-full accent-violet-400 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-[#0D1117]/85 border border-white/[0.08] p-2.5 space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">Min. Mata</span>
                  <span className="font-mono font-bold text-slate-200">
                    {config.eyeClosedMinDurationSec.toFixed(1)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={3.0}
                  step={0.1}
                  disabled={isBusy}
                  value={config.eyeClosedMinDurationSec}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      eyeClosedMinDurationSec: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-rose-400"
                />
              </div>

              <div className="rounded-xl bg-[#0D1117]/85 border border-white/[0.08] p-2.5 space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">Min. Menguap</span>
                  <span className="font-mono font-bold text-slate-200">
                    {config.yawnMinDurationSec.toFixed(1)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={4.0}
                  step={0.1}
                  disabled={isBusy}
                  value={config.yawnMinDurationSec}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      yawnMinDurationSec: parseFloat(e.target.value),
                    })
                  }
                  className="w-full accent-amber-400"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-xs text-slate-300">Laju Sampling Analisis (FPS)</span>
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-white/[0.08]">
                {[8, 12, 15, 20].map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    disabled={isBusy}
                    onClick={() => onChangeConfig({ ...config, sampleFps: fps })}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-semibold cursor-pointer ${
                      config.sampleFps === fps
                        ? 'bg-blue-500/18 text-blue-300 border border-blue-500/30'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {fps}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-white/[0.07] grid grid-cols-2 gap-2 text-xs">
              {(
                [
                  ['showFaceMesh', 'Face Mesh Oval'],
                  ['showMeasurementLines', 'Garis Ukur EAR/MAR'],
                  ['showHeadPoseAxes', 'Sumbu Head Pose'],
                  ['recordAnnotatedVideo', 'Rekam Video (.webm)'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[#0D1117]/80 border border-white/[0.08] cursor-pointer hover:border-slate-700"
                >
                  <input
                    type="checkbox"
                    disabled={isBusy}
                    checked={config[key]}
                    onChange={(e) =>
                      onChangeConfig({ ...config, [key]: e.target.checked })
                    }
                    className="rounded accent-cyan-400"
                  />
                  <span className="text-slate-300">{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
