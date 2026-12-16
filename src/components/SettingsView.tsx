import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  Plus,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  UserCheck,
  Volume2,
} from 'lucide-react';
import {
  DEFAULT_ANALYSIS_CONFIG,
  type AnalysisConfig,
  type CalibrationData,
  type UserProfile,
} from '../types/analysis';
import { detectFrameMetric, getFaceLandmarker } from '../engine/videoAnalyzer';
import { computeCalibratedThresholds } from '../engine/earMarMath';
import { alertAudioEngine } from '../engine/alertManager';

interface SettingsViewProps {
  config: AnalysisConfig;
  calibration: CalibrationData;
  profiles: UserProfile[];
  activeProfileId: string;
  onSelectProfile: (profileId: string) => Promise<void>;
  onCreateProfile: (name: string) => Promise<void>;
  onDeleteProfile: (profileId: string) => Promise<void>;
  onSaveConfig: (next: AnalysisConfig) => Promise<void>;
  onSaveCalibration: (
    cal: CalibrationData,
    appliedEarThreshold: number,
    appliedMarThreshold: number
  ) => Promise<void>;
  onResetCalibration: () => Promise<void>;
}

type CalibStep = 'idle' | 'starting' | 'open_eyes' | 'closed_eyes' | 'done';

export const SettingsView: React.FC<SettingsViewProps> = ({
  config,
  calibration,
  profiles,
  activeProfileId,
  onSelectProfile,
  onCreateProfile,
  onDeleteProfile,
  onSaveConfig,
  onSaveCalibration,
  onResetCalibration,
}) => {
  const [draft, setDraft] = useState<AnalysisConfig>(config);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [newProfileName, setNewProfileName] = useState('');

  // Camera Calibration Wizard state
  const [calibStep, setCalibStep] = useState<CalibStep>('idle');
  const [calibCountdown, setCalibCountdown] = useState(0);
  const [calibMsg, setCalibMsg] = useState('');
  const [calibError, setCalibError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    if (navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices
        .enumerateDevices()
        .then((all) => setDevices(all.filter((d) => d.kind === 'videoinput')))
        .catch(() => {});
    }
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopCalibCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const runCameraCalibration = async () => {
    setCalibError(null);
    setCalibStep('starting');
    setCalibMsg('Mengaktifkan kamera & memuat MediaPipe Face Mesh...');

    try {
      const [landmarker, stream] = await Promise.all([
        getFaceLandmarker(),
        navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
          audio: false,
        }),
      ]);

      streamRef.current = stream;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) throw new Error('Elemen video kalibrasi tidak siap.');

      video.srcObject = stream;
      await video.play();
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 360;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas tidak tersedia.');

      const collectSamples = async (
        step: CalibStep,
        durationMs: number,
        instruction: string
      ) => {
        setCalibStep(step);
        setCalibMsg(instruction);
        const ears: number[] = [];
        const mars: number[] = [];
        const pitches: number[] = [];
        const start = performance.now();
        let idx = 0;

        while (performance.now() - start < durationMs) {
          const rem = Math.ceil((durationMs - (performance.now() - start)) / 1000);
          setCalibCountdown(Math.max(1, rem));
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const m = detectFrameMetric(
            landmarker,
            canvas,
            ctx,
            canvas.width,
            canvas.height,
            idx++,
            (performance.now() - start) / 1000,
            draft
          );
          if (m.faceDetected && m.rawEar > 0.04) {
            ears.push(m.rawEar);
            mars.push(m.rawMar);
            pitches.push(m.headPose.pitch);
          }
          await new Promise((r) => window.setTimeout(r, 90));
        }
        return { ears, mars, pitches };
      };

      // Step 1: Mata Terbuka Normal (3.5 detik)
      const openRes = await collectSamples(
        'open_eyes',
        3500,
        'Tatap kamera dengan MATA TERBUKA normal dan rileks...'
      );
      if (openRes.ears.length < 5) {
        throw new Error('Wajah tidak cukup terdeteksi saat sampling mata terbuka. Pastikan pencahayaan memadai.');
      }

      // Step 2: Mata Tertutup (2.5 detik)
      const closedRes = await collectSamples(
        'closed_eyes',
        2500,
        'Sekarang PEJAMKAN MATA Anda dengan nyaman selama 2–3 detik...'
      );
      if (closedRes.ears.length < 4) {
        throw new Error('Wajah tidak cukup terdeteksi saat sampling mata tertutup.');
      }

      stopCalibCamera();

      const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
      const baselineOpenEar = Number(avg(openRes.ears).toFixed(3));
      const baselineClosedEar = Number(avg(closedRes.ears).toFixed(3));
      const baselineMar = Number(avg(openRes.mars).toFixed(3));
      const baselinePitch = Number(avg(openRes.pitches).toFixed(1));

      const { calibratedEarThreshold, calibratedMarThreshold } =
        computeCalibratedThresholds(baselineOpenEar, baselineClosedEar, baselineMar);

      const calData: CalibrationData = {
        profileId: activeProfileId,
        isCalibrated: true,
        baselineOpenEar,
        baselineClosedEar,
        calibratedEarThreshold,
        baselineMar,
        calibratedMarThreshold,
        baselinePitch,
        calibratedAt: new Date().toISOString(),
      };

      setDraft((prev) => ({
        ...prev,
        earThreshold: calibratedEarThreshold,
        marThreshold: calibratedMarThreshold,
      }));
      await onSaveCalibration(calData, calibratedEarThreshold, calibratedMarThreshold);
      setCalibStep('done');
      setCalibMsg(
        `Kalibrasi berhasil! Open EAR=${baselineOpenEar}, Closed EAR=${baselineClosedEar}, Baseline MAR=${baselineMar} → EAR Thr=${calibratedEarThreshold}, MAR Thr=${calibratedMarThreshold}.`
      );
    } catch (err) {
      stopCalibCamera();
      setCalibStep('idle');
      setCalibError(
        err instanceof Error ? err.message : 'Gagal menjalankan kalibrasi kamera.'
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Settings className="w-5 h-5 text-blue-400" />
            <span>Settings, Threshold &amp; Kalibrasi Pengguna</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Atur ambang batas deteksi kantuk, alarm suara, perangkat kamera, visualisasi
            landmark, serta kalibrasi baseline EAR personal.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDraft({ ...DEFAULT_ANALYSIS_CONFIG })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>
          <button
            type="button"
            onClick={() => void onSaveConfig(draft)}
            className="btn-primary-glow inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Pengaturan</span>
          </button>
        </div>
      </div>

      {/* Multi-Profile Operator / Subjek */}
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-blue-400" />
            <span>Profil Pengemudi / Subjek (Pengaturan &amp; Kalibrasi Terpisah)</span>
          </h3>
          <p className="text-xs text-slate-400">
            Setiap profil menyimpan ambang batas EAR/MAR dan hasil kalibrasi wajah masing-masing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={activeProfileId}
            onChange={(e) => void onSelectProfile(e.target.value)}
            className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 min-w-[180px]"
          >
            {profiles.map((p) => (
              <option key={p.profileId} value={p.profileId}>
                {p.name} ({p.profileId})
              </option>
            ))}
          </select>

          {activeProfileId !== 'default' && (
            <button
              type="button"
              onClick={() => void onDeleteProfile(activeProfileId)}
              title="Hapus profil terpilih"
              className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newProfileName.trim()) return;
              await onCreateProfile(newProfileName.trim());
              setNewProfileName('');
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              placeholder="Nama profil baru..."
              value={newProfileName}
              onChange={(e) => setNewProfileName(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200 w-40"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl font-bold bg-blue-500/12 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah</span>
            </button>
          </form>
        </div>
      </div>

      {/* Interactive Calibration Section (Section J) */}
      <div className="rounded-3xl hero-aurora p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-400" />
              <span>Kalibrasi Baseline EAR, MAR &amp; Head Pose Personal</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Setiap bentuk mata memiliki nilai EAR normal berbeda. Lakukan kalibrasi 6
              detik agar sistem menghitung threshold EAR &amp; MAR optimal khusus wajah Anda.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {calibration.isCalibrated && (
              <button
                type="button"
                onClick={async () => {
                  await onResetCalibration();
                  setDraft((prev) => ({
                    ...prev,
                    earThreshold: DEFAULT_ANALYSIS_CONFIG.earThreshold,
                    marThreshold: DEFAULT_ANALYSIS_CONFIG.marThreshold,
                  }));
                  setCalibStep('idle');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Calibration</span>
              </button>
            )}
            <button
              type="button"
              disabled={
                calibStep === 'starting' ||
                calibStep === 'open_eyes' ||
                calibStep === 'closed_eyes'
              }
              onClick={runCameraCalibration}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-4 h-4" />
              <span>Mulai Kalibrasi Kamera</span>
            </button>
          </div>
        </div>

        {/* Calibration Status & Live Preview */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#0D1117]/90 border border-white/[0.08] p-3">
              <div className="text-[10px] text-slate-400">Status Kalibrasi</div>
              <div
                className={`font-bold mt-0.5 ${
                  calibration.isCalibrated ? 'text-emerald-400' : 'text-slate-400'
                }`}
              >
                {calibration.isCalibrated ? 'Terkalibrasi' : 'Default Sistem'}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1117]/90 border border-white/[0.08] p-3">
              <div className="text-[10px] text-slate-400">EAR Threshold Optimal</div>
              <div className="font-mono font-bold text-blue-300 mt-0.5">
                {calibration.calibratedEarThreshold.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1117]/90 border border-white/[0.08] p-3">
              <div className="text-[10px] text-slate-400">MAR Threshold Optimal</div>
              <div className="font-mono font-bold text-amber-300 mt-0.5">
                {(calibration.calibratedMarThreshold ?? 0.60).toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1117]/90 border border-white/[0.08] p-3">
              <div className="text-[10px] text-slate-400">Baseline Open / Closed EAR</div>
              <div className="font-mono font-bold text-white mt-0.5">
                {calibration.baselineOpenEar.toFixed(3)} / {calibration.baselineClosedEar.toFixed(3)}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1117]/90 border border-white/[0.08] p-3">
              <div className="text-[10px] text-slate-400">Baseline MAR</div>
              <div className="font-mono font-bold text-white mt-0.5">
                {calibration.baselineMar.toFixed(3)}
              </div>
            </div>
            <div className="rounded-xl bg-[#0D1117]/90 border border-white/[0.08] p-3">
              <div className="text-[10px] text-slate-400">Baseline Pitch Kepala</div>
              <div className="font-mono font-bold text-violet-300 mt-0.5">
                {calibration.baselinePitch.toFixed(1)}°
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <video ref={videoRef} playsInline muted className="hidden" />
            <canvas
              ref={canvasRef}
              className={`w-full max-h-44 object-contain rounded-xl border border-slate-700 bg-black ${
                calibStep === 'open_eyes' || calibStep === 'closed_eyes'
                  ? 'block'
                  : 'hidden'
              }`}
            />
            {calibMsg && (
              <div
                className={`mt-2 p-3 rounded-xl text-xs border flex items-center justify-between gap-3 ${
                  calibStep === 'done'
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                    : 'bg-blue-500/12 border-blue-500/30 text-blue-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  {calibStep === 'done' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  {calibMsg}
                </span>
                {(calibStep === 'open_eyes' || calibStep === 'closed_eyes') && (
                  <span className="font-mono font-extrabold text-base text-white">
                    {calibCountdown}s
                  </span>
                )}
              </div>
            )}
            {calibError && (
              <div className="mt-2 p-3 rounded-xl text-xs bg-rose-500/15 border border-rose-500/35 text-rose-300">
                {calibError}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Settings Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Algoritma & Threshold */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-blue-400" />
            <span>Ambang Batas Algoritma (EAR, MAR, PERCLOS, Head Pose)</span>
          </h3>

          <div className="space-y-3.5 text-xs">
            {(
              [
                ['earThreshold', 'EAR Threshold (Mata Tertutup)', 0.14, 0.30, 0.01, (v: number) => v.toFixed(2)],
                ['marThreshold', 'MAR Threshold (Menguap)', 0.40, 0.85, 0.02, (v: number) => v.toFixed(2)],
                ['perclosWarningThreshold', 'PERCLOS Warning (%)', 8, 35, 1, (v: number) => `${v}%`],
                ['perclosDrowsyThreshold', 'PERCLOS Drowsiness (%)', 15, 55, 1, (v: number) => `${v}%`],
                ['perclosWindowSec', 'Rolling Window PERCLOS (dtk)', 10, 60, 5, (v: number) => `${v}s`],
                ['eyeClosedMinDurationSec', 'Eye Closure Duration (dtk)', 0.5, 3.0, 0.1, (v: number) => `${v.toFixed(1)}s`],
                ['yawnMinDurationSec', 'Yawning Duration (dtk)', 0.8, 4.0, 0.1, (v: number) => `${v.toFixed(1)}s`],
                ['headPitchThresholdDeg', 'Head Pose Pitch Threshold (°)', 10, 35, 1, (v: number) => `+${v}°`],
                ['headDroopMinDurationSec', 'Durasi Kepala Menunduk (dtk)', 1.0, 5.0, 0.5, (v: number) => `${v.toFixed(1)}s`],
                ['smoothingAlpha', 'Temporal Smoothing (EMA α)', 0.2, 0.9, 0.05, (v: number) => v.toFixed(2)],
              ] as const
            ).map(([key, label, min, max, step, fmt]) => (
              <div key={key} className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-300">{label}</span>
                  <span className="font-mono font-bold text-blue-300">
                    {fmt(draft[key] as number)}
                  </span>
                </div>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={draft[key] as number}
                  onChange={(e) =>
                    setDraft({ ...draft, [key]: parseFloat(e.target.value) })
                  }
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Alarm, Kamera, Visualisasi & Privasi */}
        <div className="space-y-6">
          {/* Alarm Otomatis */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-rose-400" />
                <span>Pengaturan Alarm Otomatis</span>
              </h3>
              <button
                type="button"
                onClick={() =>
                  alertAudioEngine.triggerSound('DROWSINESS_DETECTED', {
                    enabled: true,
                    volume: draft.alarmVolume,
                    cooldownSec: 0,
                    force: true,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Uji Suara Alarm</span>
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-3 rounded-xl bg-[#0D1117]/85 border border-white/[0.08] cursor-pointer">
                <span className="text-slate-200 font-medium">Aktifkan Alarm Suara</span>
                <input
                  type="checkbox"
                  checked={draft.alarmEnabled}
                  onChange={(e) =>
                    setDraft({ ...draft, alarmEnabled: e.target.checked })
                  }
                  className="accent-cyan-400 w-4 h-4"
                />
              </label>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-300">Volume Alarm</span>
                  <span className="font-mono font-bold text-blue-300">
                    {Math.round(draft.alarmVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={draft.alarmVolume}
                  onChange={(e) =>
                    setDraft({ ...draft, alarmVolume: parseFloat(e.target.value) })
                  }
                  className="w-full accent-rose-400"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-300">Cooldown Alarm (detik)</span>
                  <span className="font-mono font-bold text-blue-300">
                    {draft.alarmCooldownSec}s
                  </span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={30}
                  step={1}
                  value={draft.alarmCooldownSec}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      alarmCooldownSec: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>
          </div>

          {/* Kamera & Visualisasi Landmark */}
          <div className="glass-panel rounded-2xl p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Camera className="w-4 h-4 text-blue-400" />
              <span>Perangkat Kamera &amp; Visualisasi Landmark</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Kamera</label>
                <select
                  value={draft.cameraDeviceId}
                  onChange={(e) =>
                    setDraft({ ...draft, cameraDeviceId: e.target.value })
                  }
                  className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
                >
                  <option value="">Default</option>
                  {devices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Kamera #${i + 1}`}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Resolusi</label>
                <select
                  value={draft.cameraResolution}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      cameraResolution: e.target.value as AnalysisConfig['cameraResolution'],
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
                >
                  <option value="640x360">640×360 (Ringan)</option>
                  <option value="960x540">960×540 (Seimbang)</option>
                  <option value="1280x720">1280×720 (HD)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Target FPS Live</label>
                <select
                  value={draft.targetCameraFps}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      targetCameraFps: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
                >
                  <option value={12}>12 FPS</option>
                  <option value={15}>15 FPS</option>
                  <option value={20}>20 FPS</option>
                  <option value={25}>25 FPS</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              {(
                [
                  ['showFaceMesh', 'Face Mesh Oval'],
                  ['showEyeContours', 'Kontur Mata'],
                  ['showMouthContours', 'Kontur Mulut'],
                  ['showMeasurementLines', 'Garis Ukur EAR/MAR'],
                  ['showHeadPoseAxes', 'Sumbu Head Pose'],
                  ['showHudOverlay', 'HUD Telemetri'],
                  ['autoSaveSessions', 'Simpan Sesi Otomatis'],
                  ['recordAnnotatedVideo', 'Rekam Video (.webm)'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[#0D1117]/85 border border-white/[0.08] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={draft[key]}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
                    className="accent-cyan-400"
                  />
                  <span className="text-slate-300">{label}</span>
                </label>
              ))}
            </div>

            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 text-[11px] text-emerald-200 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
              <span>
                <strong>Keamanan &amp; Privasi:</strong> Video mentah dan feed kamera tidak
                pernah diunggah ke server. Hanya ringkasan statistik &amp; metrik numerik
                yang disimpan ke database lokal atas kendali Anda.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
