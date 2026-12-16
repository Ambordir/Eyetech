import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Camera,
  CameraOff,
  CheckCircle2,
  Circle,
  Compass,
  Eye,
  Gauge,
  RefreshCw,
  Save,
  ShieldAlert,
  Smile,
  Square,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  YAxis,
  ReferenceLine,
} from 'recharts';
import type {
  AlertRecord,
  AnalysisConfig,
  AnalysisResult,
  CalibrationData,
  FrameMetric,
  VigilanceStatus,
} from '../types/analysis';
import {
  createSessionFaceLandmarker,
  detectFrameMetric,
  type SmoothingState,
} from '../engine/videoAnalyzer';
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import {
  classifyVigilanceState,
  evaluateFramesAndSummarize,
  generateSessionId,
} from '../engine/earMarMath';
import { renderDetectionOverlay } from '../engine/canvasRenderer';
import {
  alertAudioEngine,
  getStatusNotificationMessage,
} from '../engine/alertManager';
import type { FaceValidationContext } from '../engine/faceValidation';

interface LiveWebcamModeProps {
  config: AnalysisConfig;
  calibration: CalibrationData;
  onChangeConfig: (next: AnalysisConfig) => void;
  onLiveSessionSaved: (result: AnalysisResult) => void;
  onRecordedVideoReady: (file: File) => void;
}

type CameraConnState =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error';

const RESOLUTION_MAP: Record<
  AnalysisConfig['cameraResolution'],
  { w: number; h: number }
> = {
  '640x360': { w: 640, h: 360 },
  '960x540': { w: 960, h: 540 },
  '1280x720': { w: 1280, h: 720 },
};

export const LiveWebcamMode: React.FC<LiveWebcamModeProps> = ({
  config,
  calibration,
  onChangeConfig,
  onLiveSessionSaved,
  onRecordedVideoReady,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const rafRef = useRef<number>(0);
  const bgTimerRef = useRef<number | null>(null);
  const visibilityHandlerRef = useRef<(() => void) | null>(null);
  const isMountedRef = useRef(true);
  const configRef = useRef(config);
  configRef.current = config;
  const calibrationRef = useRef(calibration);
  calibrationRef.current = calibration;

  // Session accumulation refs (avoid re-render overhead per frame)
  const sessionFramesRef = useRef<FrameMetric[]>([]);
  const sessionIdRef = useRef<string>('');
  const sessionStartedAtRef = useRef<string>('');
  const liveAlertsRef = useRef<AlertRecord[]>([]);
  const liveSnapshotsRef = useRef<Map<string, string>>(new Map());
  const activeCameraLabelRef = useRef<string>('');

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(config.cameraDeviceId);
  const devicesRef = useRef<MediaDeviceInfo[]>(devices);
  devicesRef.current = devices;
  const selectedDeviceIdRef = useRef<string>(selectedDeviceId);
  selectedDeviceIdRef.current = selectedDeviceId;
  const [connState, setConnState] = useState<CameraConnState>('idle');
  const [isRecordingClip, setIsRecordingClip] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Real-time monitoring state
  const [liveMetric, setLiveMetric] = useState<FrameMetric | null>(null);
  const [liveFps, setLiveFps] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [blinkCount, setBlinkCount] = useState(0);
  const [yawnCount, setYawnCount] = useState(0);
  const [alertCount, setAlertCount] = useState(0);
  const [eyeClosedDur, setEyeClosedDur] = useState(0);
  const [liveSeries, setLiveSeries] = useState<
    { t: number; ear: number | null; mar: number | null; perclos: number }[]
  >([]);
  const [popupAlert, setPopupAlert] = useState<{
    level: 'WARNING' | 'DROWSINESS_DETECTED';
    message: string;
    reasons: string[];
  } | null>(null);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
    } catch {
      // Ignore enumerate failure before permission granted
    }
  }, []);

  useEffect(() => {
    setSelectedDeviceId(config.cameraDeviceId);
  }, [config.cameraDeviceId]);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  useEffect(() => {
    if (!isRecordingClip) {
      setRecordSeconds(0);
      return;
    }
    const id = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isRecordingClip]);

  const stopCamera = useCallback((saveSession = false) => {
    cancelAnimationFrame(rafRef.current);
    if (bgTimerRef.current !== null) {
      window.clearInterval(bgTimerRef.current);
      bgTimerRef.current = null;
    }
    if (visibilityHandlerRef.current) {
      document.removeEventListener('visibilitychange', visibilityHandlerRef.current);
      visibilityHandlerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      streamRef.current = null;
    }
    if (landmarkerRef.current) {
      landmarkerRef.current.close();
      landmarkerRef.current = null;
    }

    const collected = sessionFramesRef.current;
    if (saveSession && collected.length >= 5) {
      const endedAt = new Date().toISOString();
      const duration = Math.max(
        1,
        collected[collected.length - 1].timestamp - collected[0].timestamp
      );
      const canvas = canvasRef.current;
      const curDeviceId = selectedDeviceIdRef.current;
      const camLabel =
        activeCameraLabelRef.current ||
        devicesRef.current.find((d) => d.deviceId === curDeviceId)?.label ||
        (curDeviceId ? 'Perangkat Terpilih' : 'Default Webcam');

      const evaluated = evaluateFramesAndSummarize(
        collected,
        configRef.current,
        {
          sessionId: sessionIdRef.current || generateSessionId('CAM'),
          profileId: calibrationRef.current.profileId ?? 'default',
          detectionMethod: 'live_camera',
          startedAt: sessionStartedAtRef.current || endedAt,
          endedAt,
          videoName: `Live Camera (${camLabel})`,
          videoSizeBytes: 0,
          videoWidth: canvas?.width || 960,
          videoHeight: canvas?.height || 540,
          videoDuration: duration,
          processingFps: collected.length / Math.max(0.5, duration),
          processingTimeSec: duration,
        },
        liveSnapshotsRef.current
      );

      onLiveSessionSaved({
        sessionId: evaluated.summary.sessionId,
        config: { ...configRef.current },
        summary: evaluated.summary,
        frames: evaluated.frames,
        blinks: evaluated.blinks,
        events: evaluated.events,
        alerts: evaluated.alerts,
        sourceVideoUrl: '',
      });
    }

    setConnState('idle');
    setIsRecordingClip(false);
    setPopupAlert(null);
  }, [onLiveSessionSaved]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopCamera(false);
    };
  }, [stopCamera]);

  const startCamera = async () => {
    setError(null);
    setConnState('connecting');
    sessionFramesRef.current = [];
    liveAlertsRef.current = [];
    liveSnapshotsRef.current = new Map();
    activeCameraLabelRef.current = '';
    sessionIdRef.current = generateSessionId('CAM');
    sessionStartedAtRef.current = new Date().toISOString();
    setBlinkCount(0);
    setYawnCount(0);
    setAlertCount(0);
    setEyeClosedDur(0);
    setElapsedSec(0);
    setLiveSeries([]);
    setPopupAlert(null);
    alertAudioEngine.resetCooldown();

    if (!navigator.mediaDevices?.getUserMedia) {
      setConnState('error');
      setError('Browser Anda tidak mendukung akses kamera (getUserMedia API).');
      return;
    }

    const resSpec = RESOLUTION_MAP[config.cameraResolution] ?? { w: 960, h: 540 };
    const videoConstraints: MediaTrackConstraints = {
      width: { ideal: resSpec.w },
      height: { ideal: resSpec.h },
      frameRate: { ideal: config.targetCameraFps },
      ...(selectedDeviceId
        ? { deviceId: { exact: selectedDeviceId } }
        : { facingMode: 'user' }),
    };

    try {
      const [landmarker, stream] = await Promise.all([
        createSessionFaceLandmarker(),
        navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false }),
      ]);
      if (!isMountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        landmarker.close();
        return;
      }
      landmarkerRef.current = landmarker;

      await refreshDevices();
      if (!isMountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        landmarker.close();
        landmarkerRef.current = null;
        return;
      }

      // Tangani kondisi kamera terputus mendadak & catat label asli perangkat
      const track = stream.getVideoTracks()[0];
      if (track) {
        activeCameraLabelRef.current = track.label || '';
        track.onended = () => {
          setConnState('disconnected');
          setError('Koneksi kamera terputus secara tak terduga. Periksa kabel atau perangkat kamera.');
          cancelAnimationFrame(rafRef.current);
          if (bgTimerRef.current !== null) {
            window.clearInterval(bgTimerRef.current);
            bgTimerRef.current = null;
          }
        };
      }

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play();

      setConnState('connected');

      const startMs = performance.now();
      let frameIdx = 0;
      let lastFrameTickMs = 0;
      let fpsWindowStart = performance.now();
      let fpsFrames = 0;

      const smoothing: SmoothingState = { emaEar: null, emaMar: null };
      const validationCtx: FaceValidationContext = { prevCenter: null, prevEar: null };
      const perclosQueue: { t: number; closed: boolean }[] = [];

      let eyeClosedStart: number | null = null;
      let eyePeakEar = Infinity;
      let eyePeakSnapshot: string | null = null;

      let yawnStart: number | null = null;
      let yawnCountedThisRun = false;
      let yawnPeakMar = 0;
      let yawnPeakSnapshot: string | null = null;

      let droopStart: number | null = null;
      let droopPeakPitch = -Infinity;
      let droopPeakSnapshot: string | null = null;

      let prolongedEyesTotal = 0;
      let prolongedEyeCountedThisRun = false;
      let localBlinks = 0;
      let localYawns = 0;
      let localAlerts = 0;
      let lastAlertSec = -999;

      const processOneFrame = () => {
        if (!streamRef.current || !videoRef.current || !canvasRef.current) return;
        const nowPerf = performance.now();
        const cfg = configRef.current;
        const activeCal = calibrationRef.current;
        const minIntervalMs = 1000 / Math.max(5, Math.min(30, cfg.targetCameraFps));

        if (nowPerf - lastFrameTickMs < minIntervalMs) {
          return;
        }
        lastFrameTickMs = nowPerf;

        const v = videoRef.current;
        const c = canvasRef.current;
        const ctx = c.getContext('2d', { willReadFrequently: true });

        if (v.readyState >= 2 && ctx) {
          const w = v.videoWidth || resSpec.w;
          const h = v.videoHeight || resSpec.h;
          if (c.width !== w || c.height !== h) {
            c.width = w;
            c.height = h;
          }

          ctx.drawImage(v, 0, 0, w, h);
          const nowSec = (nowPerf - startMs) / 1000;

          const metric = detectFrameMetric(
            landmarker,
            c,
            ctx,
            w,
            h,
            frameIdx++,
            nowSec,
            cfg,
            smoothing,
            validationCtx,
            activeCal,
            Math.max(1, Math.round(nowPerf - startMs))
          );

          // Rolling PERCLOS (abaikan frame tanpa wajah)
          if (metric.faceDetected) {
            perclosQueue.push({ t: nowSec, closed: metric.isEyeClosed });
            while (
              perclosQueue.length > 0 &&
              nowSec - perclosQueue[0].t > cfg.perclosWindowSec
            ) {
              perclosQueue.shift();
            }
            const closedCount = perclosQueue.filter((q) => q.closed).length;
            metric.rollingPerclos =
              perclosQueue.length > 0
                ? Number(((closedCount / perclosQueue.length) * 100).toFixed(1))
                : 0;
          }

          // Durasi mata tertutup + Blink Detection
          let curEyeDur = 0;
          if (metric.faceDetected && metric.isEyeClosed) {
            if (eyeClosedStart === null) {
              eyeClosedStart = nowSec;
              eyePeakEar = Infinity;
              eyePeakSnapshot = null;
              prolongedEyeCountedThisRun = false;
            }
            curEyeDur = nowSec - eyeClosedStart;
            metric.eyeClosedDurationSec = Number(curEyeDur.toFixed(2));
            if (curEyeDur >= cfg.eyeClosedMinDurationSec) {
              metric.isDrowsyEyeEvent = true;
              if (!prolongedEyeCountedThisRun) {
                prolongedEyeCountedThisRun = true;
                prolongedEyesTotal += 1;
              }
            }
          } else {
            if (eyeClosedStart !== null) {
              const closedDur = nowSec - eyeClosedStart;
              if (closedDur >= cfg.eyeClosedMinDurationSec && eyePeakSnapshot) {
                liveSnapshotsRef.current.set(
                  `eye-${eyeClosedStart.toFixed(2)}`,
                  eyePeakSnapshot
                );
              } else if (closedDur >= 0.08 && closedDur < cfg.eyeClosedMinDurationSec) {
                localBlinks += 1;
                setBlinkCount(localBlinks);
              }
            }
            eyeClosedStart = null;
            eyePeakEar = Infinity;
            eyePeakSnapshot = null;
            prolongedEyeCountedThisRun = false;
          }

          // Deteksi Menguap temporal
          if (metric.faceDetected && metric.isMouthOpen) {
            if (yawnStart === null) {
              yawnStart = nowSec;
              yawnPeakMar = 0;
              yawnPeakSnapshot = null;
              yawnCountedThisRun = false;
            }
            if (nowSec - yawnStart >= cfg.yawnMinDurationSec) {
              metric.isYawnEvent = true;
              if (!yawnCountedThisRun) {
                yawnCountedThisRun = true;
                localYawns += 1;
                setYawnCount(localYawns);
              }
            }
          } else {
            if (yawnStart !== null && nowSec - yawnStart >= cfg.yawnMinDurationSec && yawnPeakSnapshot) {
              liveSnapshotsRef.current.set(`yawn-${yawnStart.toFixed(2)}`, yawnPeakSnapshot);
            }
            yawnStart = null;
            yawnPeakMar = 0;
            yawnPeakSnapshot = null;
            yawnCountedThisRun = false;
          }

          // Deteksi Kepala Menunduk temporal
          let droopDur = 0;
          if (metric.faceDetected && metric.headPose.isDrooping) {
            if (droopStart === null) {
              droopStart = nowSec;
              droopPeakPitch = -Infinity;
              droopPeakSnapshot = null;
            }
            droopDur = nowSec - droopStart;
            if (droopDur >= cfg.headDroopMinDurationSec) {
              metric.isHeadDroopEvent = true;
            }
          } else {
            if (droopStart !== null && nowSec - droopStart >= cfg.headDroopMinDurationSec && droopPeakSnapshot) {
              liveSnapshotsRef.current.set(`head-${droopStart.toFixed(2)}`, droopPeakSnapshot);
            }
            droopStart = null;
            droopPeakPitch = -Infinity;
            droopPeakSnapshot = null;
          }

          // Klasifikasi Multi-Indikator
          const cls = classifyVigilanceState({
            faceDetected: metric.faceDetected,
            eyeClosedDurationSec: curEyeDur,
            rollingPerclos: metric.rollingPerclos,
            yawnCountRecent: localYawns,
            isCurrentlyYawning: metric.isYawnEvent,
            headDroopDurationSec: droopDur,
            prolongedEyeEventsCount: prolongedEyesTotal,
            config: cfg,
          });

          metric.vigilanceStatus = cls.status;
          metric.classificationReasons = cls.reasons;

          if (metric.isDrowsyEyeEvent && metric.isYawnEvent) {
            metric.status = 'drowsy_both';
          }

          // Automatic Alert System (suara + popup + cooldown)
          if (
            (cls.status === 'WARNING' || cls.status === 'DROWSINESS_DETECTED') &&
            nowSec - lastAlertSec >= cfg.alarmCooldownSec
          ) {
            lastAlertSec = nowSec;
            localAlerts += 1;
            setAlertCount(localAlerts);

            const msg = getStatusNotificationMessage(cls.status);
            alertAudioEngine.triggerSound(cls.status, {
              enabled: cfg.alarmEnabled,
              volume: cfg.alarmVolume,
              cooldownSec: cfg.alarmCooldownSec,
            });
            liveAlertsRef.current.push({
              id: `live-alert-${localAlerts}`,
              sessionId: sessionIdRef.current,
              timestampSec: Number(nowSec.toFixed(2)),
              occurredAt: new Date().toISOString(),
              level: cls.status,
              message: msg,
              reasons: cls.reasons,
              ear: metric.ear,
              mar: metric.mar,
              perclos: metric.rollingPerclos,
              pitch: metric.headPose.pitch,
            });

            if (cls.status === 'DROWSINESS_DETECTED') {
              setPopupAlert({
                level: cls.status,
                message: msg,
                reasons: cls.reasons,
              });
            }
          }

          renderDetectionOverlay(ctx, w, h, metric, cfg);

          // Tangkap snapshot puncak kejadian saat overlay sudah digambar
          if (eyeClosedStart !== null && metric.faceDetected && metric.ear < eyePeakEar) {
            eyePeakEar = metric.ear;
            eyePeakSnapshot = c.toDataURL('image/jpeg', 0.78);
          }
          if (yawnStart !== null && metric.faceDetected && metric.mar > yawnPeakMar) {
            yawnPeakMar = metric.mar;
            yawnPeakSnapshot = c.toDataURL('image/jpeg', 0.78);
          }
          if (droopStart !== null && metric.faceDetected && metric.headPose.pitch > droopPeakPitch) {
            droopPeakPitch = metric.headPose.pitch;
            droopPeakSnapshot = c.toDataURL('image/jpeg', 0.78);
          }

          // Simpan frame ke buffer sesi (batasi max 2400 frame agar RAM tetap hemat)
          const lightMetric: FrameMetric = {
            ...metric,
            eyePoints: undefined,
            mouthPoints: undefined,
            mouthMar8: undefined,
            faceOvalPoints: undefined,
          };
          sessionFramesRef.current.push(lightMetric);
          if (sessionFramesRef.current.length > 2400) {
            sessionFramesRef.current.shift();
          }

          // Update React UI ter-throttle halus
          setLiveMetric(metric);
          setEyeClosedDur(Number(curEyeDur.toFixed(2)));
          setElapsedSec(Math.floor(nowSec));

          if (frameIdx % 2 === 0) {
            setLiveSeries((prev) => {
              const next = [
                ...prev,
                {
                  t: Number(nowSec.toFixed(1)),
                  ear: metric.faceDetected ? metric.ear : null,
                  mar: metric.faceDetected ? metric.mar : null,
                  perclos: metric.rollingPerclos,
                },
              ];
              return next.length > 65 ? next.slice(next.length - 65) : next;
            });
          }

          fpsFrames += 1;
          if (nowPerf - fpsWindowStart >= 1000) {
            setLiveFps(fpsFrames);
            fpsFrames = 0;
            fpsWindowStart = nowPerf;
          }
        }
      };

      const loop = () => {
        if (!streamRef.current || !videoRef.current || !canvasRef.current) return;
        processOneFrame();
        if (!document.hidden) {
          rafRef.current = requestAnimationFrame(loop);
        }
      };

      const handleVisibilityChange = () => {
        if (!streamRef.current) {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
          return;
        }
        if (document.hidden) {
          cancelAnimationFrame(rafRef.current);
          if (bgTimerRef.current === null) {
            bgTimerRef.current = window.setInterval(processOneFrame, 120);
          }
        } else {
          if (bgTimerRef.current !== null) {
            window.clearInterval(bgTimerRef.current);
            bgTimerRef.current = null;
          }
          rafRef.current = requestAnimationFrame(loop);
        }
      };

      visibilityHandlerRef.current = handleVisibilityChange;
      document.addEventListener('visibilitychange', handleVisibilityChange);
      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      setConnState('error');
      const domErr = err as DOMException;
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setError(
          'Izin akses kamera ditolak oleh pengguna/browser. Aktifkan izin kamera pada bilah alamat browser lalu coba lagi.'
        );
      } else if (domErr?.name === 'NotFoundError' || domErr?.name === 'DevicesNotFoundError') {
        setError(
          'Perangkat kamera tidak ditemukan. Pastikan webcam terpasang atau aktif di sistem.'
        );
      } else if (domErr?.name === 'NotReadableError' || domErr?.name === 'TrackStartError') {
        setError(
          'Kamera sedang digunakan oleh aplikasi lain (misalnya Zoom/Meet/OBS). Tutup aplikasi tersebut terlebih dahulu.'
        );
      } else {
        setError(
          err instanceof Error
            ? `Gagal mengaktifkan kamera: ${err.message}`
            : 'Gagal mengakses kamera.'
        );
      }
    }
  };

  const toggleClipRecording = () => {
    if (!streamRef.current) return;
    if (isRecordingClip) {
      recorderRef.current?.stop();
      setIsRecordingClip(false);
      return;
    }

    chunksRef.current = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const rec = new MediaRecorder(streamRef.current, { mimeType: mime });
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      if (chunksRef.current.length > 0) {
        const blob = new Blob(chunksRef.current, { type: mime });
        const file = new File(
          [blob],
          `rekaman_eyetech_${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.webm`,
          { type: mime }
        );
        stopCamera(false);
        onRecordedVideoReady(file);
      }
    };
    recorderRef.current = rec;
    rec.start(250);
    setIsRecordingClip(true);
  };

  const isActive = connState === 'connected';
  const curStatus: VigilanceStatus = liveMetric?.vigilanceStatus ?? 'NORMAL';
  const statusBannerStyle =
    curStatus === 'DROWSINESS_DETECTED'
      ? 'border-rose-500/60 bg-rose-500/20 text-rose-200 animate-pulse'
      : curStatus === 'WARNING'
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
        : curStatus === 'NO_FACE'
          ? 'border-slate-600 bg-slate-800/70 text-slate-300'
          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200';

  const bpm = elapsedSec >= 5 ? ((blinkCount / elapsedSec) * 60).toFixed(1) : '0.0';

  return (
    <div className="space-y-5">
      {/* Popup Peringatan Non-Blocking */}
      {popupAlert && (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-950/90 p-4 shadow-2xl shadow-rose-950/60 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-6 h-6 text-rose-400 shrink-0 mt-0.5 animate-bounce" />
            <div>
              <h4 className="text-sm font-extrabold text-rose-200">
                {popupAlert.message}
              </h4>
              <p className="text-xs text-rose-300/90 mt-1">
                Alasan: {popupAlert.reasons.join(' • ')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPopupAlert(null)}
            className="p-1.5 rounded-lg bg-rose-900/80 hover:bg-rose-800 text-rose-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Camera Controls Bar */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
                <Camera className="w-5 h-5 text-blue-400" />
                <span>Real-Time Camera Detection</span>
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                  connState === 'connected'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : connState === 'connecting'
                      ? 'bg-blue-500/12 text-blue-300 border-blue-500/30'
                      : connState === 'error' || connState === 'disconnected'
                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    connState === 'connected'
                      ? 'bg-emerald-400 animate-pulse'
                      : connState === 'error' || connState === 'disconnected'
                        ? 'bg-rose-400'
                        : 'bg-slate-400'
                  }`}
                />
                {connState === 'connected'
                  ? `Terhubung • ${liveFps} FPS • ${elapsedSec}s`
                  : connState === 'connecting'
                    ? 'Menghubungkan...'
                    : connState === 'disconnected'
                      ? 'Kamera Terputus'
                      : connState === 'error'
                        ? 'Koneksi Gagal'
                        : 'Kamera Siap'}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Privasi terjaga: kamera hanya aktif atas izin Anda dan seluruh pemrosesan
              berjalan lokal di browser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Device Selector */}
            <div className="flex items-center gap-1.5">
              <select
                disabled={isActive}
                value={selectedDeviceId}
                onChange={(e) => {
                  setSelectedDeviceId(e.target.value);
                  onChangeConfig({ ...config, cameraDeviceId: e.target.value });
                }}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 max-w-[200px] disabled:opacity-50"
              >
                <option value="">Kamera Default</option>
                {devices.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Kamera #${i + 1}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={isActive}
                onClick={refreshDevices}
                title="Muat ulang daftar kamera"
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer disabled:opacity-40"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {/* Alarm quick toggle */}
            <button
              type="button"
              onClick={() =>
                onChangeConfig({ ...config, alarmEnabled: !config.alarmEnabled })
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                config.alarmEnabled
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {config.alarmEnabled ? (
                <Volume2 className="w-4 h-4" />
              ) : (
                <VolumeX className="w-4 h-4" />
              )}
              <span>{config.alarmEnabled ? 'Alarm ON' : 'Alarm OFF'}</span>
            </button>

            {!isActive ? (
              <button
                type="button"
                disabled={connState === 'connecting'}
                onClick={startCamera}
                className="btn-primary-glow inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm cursor-pointer disabled:opacity-50"
              >
                <Camera className="w-4 h-4" />
                <span>Start Camera</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleClipRecording}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold text-xs cursor-pointer ${
                    isRecordingClip
                      ? 'bg-rose-500 text-white animate-pulse'
                      : 'bg-blue-500/12 text-blue-300 border border-blue-500/30 hover:bg-blue-500/20'
                  }`}
                >
                  {isRecordingClip ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop Klip ({recordSeconds}s)</span>
                    </>
                  ) : (
                    <>
                      <Circle className="w-3 h-3 fill-rose-500 text-rose-500" />
                      <span>Rekam Klip</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => stopCamera(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Stop &amp; Simpan Sesi</span>
                </button>
                <button
                  type="button"
                  onClick={() => stopCamera(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/35 cursor-pointer"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  <span>Stop Camera</span>
                </button>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/35 text-rose-300 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Dynamic Status Banner */}
        {isActive && (
          <div
            className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold ${statusBannerStyle}`}
          >
            <div className="flex items-center gap-2">
              {curStatus === 'NORMAL' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{getStatusNotificationMessage(curStatus)}</span>
            </div>
            {liveMetric?.classificationReasons?.[0] && (
              <span className="text-[11px] opacity-90">
                Alasan: {liveMetric.classificationReasons.join(' • ')}
              </span>
            )}
          </div>
        )}

        {/* Main Monitoring Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Live Video Canvas */}
          <div className="xl:col-span-7 space-y-4">
            <div className="relative aspect-video rounded-2xl overflow-hidden bg-[#030612] border border-cyan-400/20 shadow-[0_0_40px_-14px_rgba(34,211,238,0.25)] flex items-center justify-center">
              <video ref={videoRef} playsInline muted className="hidden" />
              <canvas
                ref={canvasRef}
                className={`w-full h-full object-contain ${isActive ? 'block' : 'hidden'}`}
              />
              {!isActive && (
                <div className="text-center space-y-3 p-8">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-slate-900 border border-white/[0.08] flex items-center justify-center">
                    <Video className="w-8 h-8 text-slate-600" />
                  </div>
                  <p className="text-sm font-semibold text-slate-300">
                    Kamera Live Belum Aktif
                  </p>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    Klik <strong>Start Camera</strong> untuk memulai pemantauan wajah
                    real-time (EAR, MAR, PERCLOS, Head Pose, Kedipan, dan Alarm Otomatis).
                  </p>
                </div>
              )}
            </div>

            {/* Real-Time Mini Chart (EAR & MAR Live Stream) */}
            <div className="glass-card rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-200">
                  Grafik Live EAR (Cyan) &amp; MAR (Amber)
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  65 sampel terakhir (Real-time)
                </span>
              </div>
              <div className="h-32 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={liveSeries} margin={{ top: 4, right: 6, left: -24, bottom: 0 }}>
                    <YAxis domain={[0, 1.0]} stroke="#475569" fontSize={10} />
                    <ReferenceLine
                      y={config.earThreshold}
                      stroke="#f43f5e"
                      strokeDasharray="3 3"
                    />
                    <ReferenceLine
                      y={config.marThreshold}
                      stroke="#f59e0b"
                      strokeDasharray="3 3"
                    />
                    <Area
                      type="monotone"
                      dataKey="ear"
                      stroke="#22d3ee"
                      fill="rgba(34,211,238,0.12)"
                      strokeWidth={2}
                      isAnimationActive={false}
                      connectNulls={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="mar"
                      stroke="#f59e0b"
                      fill="rgba(245,158,11,0.10)"
                      strokeWidth={2}
                      isAnimationActive={false}
                      connectNulls={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Right: Real-Time Telemetry Cards (Section B.2) */}
          <div className="xl:col-span-5 grid grid-cols-2 gap-3">
            {/* EAR */}
            <div className="glass-card rounded-xl p-3.5 space-y-1.5">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1">
                  <Eye className="w-3.5 h-3.5 text-blue-400" /> EAR Live
                </span>
                <span className="font-mono">&lt;{config.earThreshold.toFixed(2)}</span>
              </div>
              <div
                className={`text-2xl font-mono font-extrabold ${
                  liveMetric?.isEyeClosed ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {liveMetric?.faceDetected ? liveMetric.ear.toFixed(3) : '---'}
              </div>
              <div className="text-[11px] text-slate-400">
                Status:{' '}
                <strong className="text-slate-200">
                  {!liveMetric?.faceDetected
                    ? 'No Face'
                    : liveMetric.isEyeClosed
                      ? 'Tertutup'
                      : 'Terbuka'}
                </strong>
              </div>
            </div>

            {/* MAR */}
            <div className="glass-card rounded-xl p-3.5 space-y-1.5">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1">
                  <Smile className="w-3.5 h-3.5 text-amber-400" /> MAR Live
                </span>
                <span className="font-mono">&gt;{config.marThreshold.toFixed(2)}</span>
              </div>
              <div
                className={`text-2xl font-mono font-extrabold ${
                  liveMetric?.isMouthOpen ? 'text-amber-400' : 'text-blue-300'
                }`}
              >
                {liveMetric?.faceDetected ? liveMetric.mar.toFixed(3) : '---'}
              </div>
              <div className="text-[11px] text-slate-400">
                Mulut:{' '}
                <strong className="text-slate-200">
                  {!liveMetric?.faceDetected
                    ? 'No Face'
                    : liveMetric.isYawnEvent
                      ? 'Menguap!'
                      : liveMetric.isMouthOpen
                        ? 'Terbuka'
                        : 'Tertutup'}
                </strong>
              </div>
            </div>

            {/* PERCLOS */}
            <div className="glass-card rounded-xl p-3.5 space-y-1.5">
              <div className="flex justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1">
                  <Gauge className="w-3.5 h-3.5 text-violet-400" /> PERCLOS
                </span>
                <span className="font-mono">{config.perclosWindowSec}s win</span>
              </div>
              <div className="text-2xl font-mono font-extrabold text-violet-300">
                {(liveMetric?.rollingPerclos ?? 0).toFixed(1)}%
              </div>
              <div className="text-[11px] text-slate-400">
                Durasi Tutup: <strong className="font-mono text-white">{eyeClosedDur.toFixed(1)}s</strong>
              </div>
            </div>

            {/* Blinks & Yawns */}
            <div className="glass-card rounded-xl p-3.5 space-y-1.5">
              <div className="text-[11px] text-slate-400">Kedipan &amp; Menguap</div>
              <div className="flex items-baseline gap-3">
                <div>
                  <span className="text-xl font-mono font-extrabold text-emerald-300">
                    {blinkCount}
                  </span>
                  <span className="text-[10px] text-slate-400 ml-1">kedip</span>
                </div>
                <div>
                  <span className="text-xl font-mono font-extrabold text-amber-400">
                    {yawnCount}
                  </span>
                  <span className="text-[10px] text-slate-400 ml-1">uap</span>
                </div>
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {bpm} kedip / menit
              </div>
            </div>

            {/* Head Pose */}
            <div className="col-span-2 glass-card rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                  <Compass className="w-3.5 h-3.5 text-violet-400" />
                  Head Pose Estimation (Pitch / Yaw / Roll)
                </span>
                <span
                  className={`font-bold ${
                    liveMetric?.headPose.isDrooping ? 'text-rose-400' : 'text-violet-300'
                  }`}
                >
                  {liveMetric?.headPose.direction ?? 'Lurus'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
                <div className="rounded-lg bg-slate-900 border border-white/[0.08] py-1.5">
                  <div className="text-[10px] text-slate-500">Pitch</div>
                  <div className="font-bold text-white">
                    {liveMetric?.headPose.pitch.toFixed(1) ?? '0.0'}°
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900 border border-white/[0.08] py-1.5">
                  <div className="text-[10px] text-slate-500">Yaw</div>
                  <div className="font-bold text-white">
                    {liveMetric?.headPose.yaw.toFixed(1) ?? '0.0'}°
                  </div>
                </div>
                <div className="rounded-lg bg-slate-900 border border-white/[0.08] py-1.5">
                  <div className="text-[10px] text-slate-500">Roll</div>
                  <div className="font-bold text-white">
                    {liveMetric?.headPose.roll.toFixed(1) ?? '0.0'}°
                  </div>
                </div>
              </div>
            </div>

            {/* Alerts & Face Validation */}
            <div className="col-span-2 glass-card rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-slate-300">
                  <Bell className="w-3.5 h-3.5 text-rose-400" />
                  Jumlah Peringatan Sesi
                </span>
                <span className="font-mono font-extrabold text-rose-400 text-base">
                  {alertCount}x
                </span>
              </div>

              <div className="pt-2 border-t border-white/[0.07] text-[11px]">
                <div className="text-slate-400 mb-1">Validasi Kondisi Wajah:</div>
                {liveMetric?.validation ? (
                  <div
                    className={`px-2.5 py-1.5 rounded-lg border ${
                      liveMetric.validation.isValid
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                    }`}
                  >
                    {liveMetric.validation.primaryMessage}
                    <span className="block font-mono text-[10px] opacity-80 mt-0.5">
                      Wajah: {liveMetric.validation.faceCount} • Cahaya:{' '}
                      {liveMetric.validation.brightness} • Tajam:{' '}
                      {liveMetric.validation.sharpness}
                    </span>
                  </div>
                ) : (
                  <span className="text-slate-500">Menunggu kamera aktif...</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
