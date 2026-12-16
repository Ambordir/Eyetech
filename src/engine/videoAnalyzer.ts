import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type {
  AnalysisConfig,
  AnalysisResult,
  CalibrationData,
  FrameMetric,
  ProcessingProgress,
} from '../types/analysis';
import {
  LANDMARK_INDICES,
  calculateBothEyesEAR,
  calculateMAR,
  evaluateFramesAndSummarize,
  extractCompactPoints,
  extractHeadBounds,
  generateSessionId,
} from './earMarMath';
import { estimateHeadPose, NEUTRAL_HEAD_POSE } from './headPose';
import {
  validateFaceCondition,
  type FaceValidationContext,
} from './faceValidation';
import { renderDetectionOverlay } from './canvasRenderer';

let cachedVision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
let cachedLandmarker: FaceLandmarker | null = null;
const landmarkerLastTsMap = new WeakMap<FaceLandmarker, number>();

export function nextTimestampForLandmarker(
  landmarker: FaceLandmarker,
  preferredMs?: number
): number {
  const prev = landmarkerLastTsMap.get(landmarker) ?? 0;
  const next =
    preferredMs !== undefined && Number.isFinite(preferredMs) && Math.round(preferredMs) > prev
      ? Math.round(preferredMs)
      : prev + 33;
  landmarkerLastTsMap.set(landmarker, next);
  return next;
}

async function getVisionFileset() {
  if (!cachedVision) {
    cachedVision = await FilesetResolver.forVisionTasks(
      `${import.meta.env.BASE_URL}mediapipe/wasm`
    );
  }
  return cachedVision;
}

/**
 * Membuat instance baru MediaPipe Face Landmarker (478 landmark + 4x4 matrix)
 * khusus untuk satu sesi pemrosesan agar state tracking temporal tidak bercampur antar sesi.
 */
export async function createSessionFaceLandmarker(): Promise<FaceLandmarker> {
  const vision = await getVisionFileset();
  const commonOptions = {
    runningMode: 'VIDEO' as const,
    numFaces: 2,
    minFaceDetectionConfidence: 0.45,
    minFacePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
    outputFaceBlendshapes: false,
    outputFacialTransformationMatrixes: true,
  };

  const modelAssetPath = `${import.meta.env.BASE_URL}mediapipe/face_landmarker.task`;

  try {
    return await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath,
        delegate: 'GPU',
      },
      ...commonOptions,
    });
  } catch {
    return await FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath,
        delegate: 'CPU',
      },
      ...commonOptions,
    });
  }
}

/**
 * Memuat model MediaPipe Face Landmarker shared (digunakan untuk kalibrasi cepat).
 */
export async function getFaceLandmarker(): Promise<FaceLandmarker> {
  if (cachedLandmarker) return cachedLandmarker;
  cachedLandmarker = await createSessionFaceLandmarker();
  return cachedLandmarker;
}

function seekVideo(video: HTMLVideoElement, timeSec: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const clamped = Math.max(0, Math.min(video.duration - 0.01, timeSec));
    if (Math.abs(video.currentTime - clamped) < 0.005 && video.readyState >= 2) {
      resolve();
      return;
    }

    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Gagal melakukan seek pada frame video.'));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, 3000);

    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.currentTime = clamped;
  });
}

function loadVideoMetadata(video: HTMLVideoElement, url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(
        new Error(
          'Format video tidak didukung oleh browser. Gunakan MP4 (H.264), WebM, atau MOV.'
        )
      );
    };
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
    video.src = url;
    video.load();
  });
}

export interface SmoothingState {
  emaEar: number | null;
  emaMar: number | null;
}

/**
 * Analisis satu frame lengkap: MediaPipe Face Mesh, EAR/MAR + Temporal Smoothing,
 * Head Pose Estimation (3D transformation matrix / fallback geometris), dan Face Validation.
 */
export function detectFrameMetric(
  landmarker: FaceLandmarker,
  source: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D | null,
  width: number,
  height: number,
  frameIndex: number,
  timestamp: number,
  config: AnalysisConfig,
  smoothing?: SmoothingState,
  validationCtx?: FaceValidationContext,
  calibration?: CalibrationData,
  timestampMs?: number
): FrameMetric {
  const tsMs = nextTimestampForLandmarker(
    landmarker,
    timestampMs ?? Math.round(timestamp * 1000)
  );
  const result = landmarker.detectForVideo(source, tsMs);
  const faceCount = result.faceLandmarks?.length ?? 0;
  const landmarks = result.faceLandmarks?.[0];
  const transformMatrix = result.facialTransformationMatrixes?.[0];

  const vCtx: FaceValidationContext = validationCtx ?? {
    prevCenter: null,
    prevEar: null,
  };

  if (!landmarks || landmarks.length < 400) {
    if (smoothing) {
      smoothing.emaEar = null;
      smoothing.emaMar = null;
    }
    const validation = validateFaceCondition({
      faceCount: 0,
      rawEar: 0,
      ctx,
      width,
      height,
      validationCtx: vCtx,
      checkImageQuality: frameIndex % 4 === 0,
    });

    return {
      frameIndex,
      timestamp: Number(timestamp.toFixed(3)),
      faceDetected: false,
      faceCount: 0,
      leftEar: 0,
      rightEar: 0,
      rawEar: 0,
      ear: 0,
      rawMar: 0,
      mar: 0,
      rollingPerclos: 0,
      headPose: { ...NEUTRAL_HEAD_POSE },
      validation,
      isEyeClosed: false,
      isMouthOpen: false,
      isDrowsyEyeEvent: false,
      isYawnEvent: false,
      isHeadDroopEvent: false,
      eyeClosedDurationSec: 0,
      vigilanceStatus: 'NO_FACE',
      classificationReasons: [validation.primaryMessage],
      status: 'no_face',
    };
  }

  const { leftEar, rightEar, avgEar: rawEar } = calculateBothEyesEAR(
    landmarks,
    width,
    height
  );
  const rawMar = calculateMAR(landmarks, width, height);

  const alpha = Math.max(0.15, Math.min(0.95, config.smoothingAlpha ?? 0.45));
  let smoothedEar = rawEar;
  let smoothedMar = rawMar;
  if (smoothing) {
    smoothing.emaEar =
      smoothing.emaEar === null ? rawEar : alpha * rawEar + (1 - alpha) * smoothing.emaEar;
    smoothing.emaMar =
      smoothing.emaMar === null ? rawMar : alpha * rawMar + (1 - alpha) * smoothing.emaMar;
    smoothedEar = Number(smoothing.emaEar.toFixed(4));
    smoothedMar = Number(smoothing.emaMar.toFixed(4));
  }

  const headBounds = extractHeadBounds(landmarks);
  const headPose = estimateHeadPose(
    landmarks,
    transformMatrix,
    calibration?.isCalibrated ? calibration.baselinePitch : 0,
    config.headPitchThresholdDeg
  );

  const validation = validateFaceCondition({
    faceCount,
    bounds: headBounds,
    rawEar,
    ctx,
    width,
    height,
    validationCtx: vCtx,
    checkImageQuality: frameIndex % 5 === 0,
  });

  const isEyeClosed = smoothedEar < config.earThreshold;
  const isMouthOpen = smoothedMar > config.marThreshold;

  const status =
    isEyeClosed && isMouthOpen
      ? 'drowsy_both'
      : isEyeClosed
        ? 'eyes_closed'
        : isMouthOpen
          ? 'yawning'
          : 'normal';

  const nose = landmarks[LANDMARK_INDICES.NOSE_TIP];

  return {
    frameIndex,
    timestamp: Number(timestamp.toFixed(3)),
    faceDetected: true,
    faceCount,
    leftEar,
    rightEar,
    rawEar,
    ear: smoothedEar,
    rawMar,
    mar: smoothedMar,
    rollingPerclos: 0,
    headPose,
    validation,
    isEyeClosed,
    isMouthOpen,
    isDrowsyEyeEvent: false,
    isYawnEvent: false,
    isHeadDroopEvent: false,
    eyeClosedDurationSec: 0,
    vigilanceStatus: 'NORMAL',
    classificationReasons: [],
    status,
    eyePoints: {
      left: extractCompactPoints(landmarks, LANDMARK_INDICES.LEFT_EYE_CONTOUR),
      right: extractCompactPoints(landmarks, LANDMARK_INDICES.RIGHT_EYE_CONTOUR),
      leftEar6: extractCompactPoints(landmarks, LANDMARK_INDICES.LEFT_EYE_EAR),
      rightEar6: extractCompactPoints(landmarks, LANDMARK_INDICES.RIGHT_EYE_EAR),
    },
    mouthPoints: extractCompactPoints(
      landmarks,
      LANDMARK_INDICES.MOUTH_INNER_CONTOUR
    ),
    mouthMar8: extractCompactPoints(landmarks, LANDMARK_INDICES.MOUTH_MAR),
    faceOvalPoints: extractCompactPoints(landmarks, LANDMARK_INDICES.FACE_OVAL),
    noseTip: nose ? { x: Number(nose.x.toFixed(4)), y: Number(nose.y.toFixed(4)) } : undefined,
    headBounds,
  };
}

/**
 * Pipeline analisis video digital lengkap:
 * EAR + MAR + Rolling PERCLOS + Blink + Head Pose + Face Validation + Snapshot + WebM Recording.
 */
export async function analyzeDigitalVideo(
  file: File,
  config: AnalysisConfig,
  calibration?: CalibrationData,
  onProgress?: (progress: ProcessingProgress) => void,
  onPreviewFrame?: (canvas: HTMLCanvasElement, metric: FrameMetric) => void,
  abortSignal?: AbortSignal
): Promise<AnalysisResult> {
  const sessionId = generateSessionId('VID');
  const startedAt = new Date().toISOString();
  const perfStart = performance.now();
  const sourceVideoUrl = URL.createObjectURL(file);

  onProgress?.({
    stage: 'loading_model',
    percent: 4,
    currentTime: 0,
    totalDuration: 0,
    processedFrames: 0,
    currentFps: 0,
    message: 'Memuat model MediaPipe Face Mesh (478 landmark & 3D Head Pose)...',
  });

  const landmarker = await createSessionFaceLandmarker();

  try {
    if (abortSignal?.aborted) {
      throw new DOMException('Analisis dibatalkan oleh pengguna.', 'AbortError');
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    await loadVideoMetadata(video, sourceVideoUrl);

    const duration =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const origW = video.videoWidth || 640;
    const origH = video.videoHeight || 360;

    const maxW = 960;
    const scale = origW > maxW ? maxW / origW : 1;
    const canvasW = Math.max(320, Math.round((origW * scale) / 2) * 2);
    const canvasH = Math.max(180, Math.round((origH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Tidak dapat menginisialisasi Canvas 2D Context.');
    }

    let recorder: MediaRecorder | null = null;
    let recordedMime = 'video/webm';
    const recordedChunks: BlobPart[] = [];

    if (
      config.recordAnnotatedVideo &&
      typeof MediaRecorder !== 'undefined' &&
      canvas.captureStream
    ) {
      const preferredTypes = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const supported = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t));
      if (supported) {
        recordedMime = supported;
        try {
          const stream = canvas.captureStream(config.sampleFps);
          recorder = new MediaRecorder(stream, {
            mimeType: supported,
            videoBitsPerSecond: 2_400_000,
          });
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
          };
          recorder.start(250);
        } catch {
          recorder = null;
        }
      }
    }

    const dt = 1 / Math.max(2, Math.min(24, config.sampleFps));
    const totalSteps = Math.max(1, Math.floor(duration / dt));
    const rawFrames: FrameMetric[] = [];
    const snapshotMap = new Map<string, string>();
    const smoothing: SmoothingState = { emaEar: null, emaMar: null };
    const validationCtx: FaceValidationContext = { prevCenter: null, prevEar: null };

    // Rolling window tracker untuk preview PERCLOS saat proses berlangsung
    const perclosQueue: { t: number; closed: boolean }[] = [];

    let eyeRunStartTs: number | null = null;
    let eyePeakEar = Infinity;
    let eyePeakSnapshot: string | null = null;

    let yawnRunStartTs: number | null = null;
    let yawnPeakMar = 0;
    let yawnPeakSnapshot: string | null = null;

    let droopRunStartTs: number | null = null;
    let droopPeakPitch = -Infinity;
    let droopPeakSnapshot: string | null = null;

    const analyzeLoopStart = performance.now();

    for (let i = 0; i <= totalSteps; i++) {
      if (abortSignal?.aborted) {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
        throw new DOMException('Analisis dibatalkan oleh pengguna.', 'AbortError');
      }

      const t = Math.min(duration - 0.01, i * dt);
      await seekVideo(video, t);

      ctx.drawImage(video, 0, 0, canvasW, canvasH);
      const metric = detectFrameMetric(
        landmarker,
        canvas,
        ctx,
        canvasW,
        canvasH,
        i,
        t,
        config,
        smoothing,
        validationCtx,
        calibration,
        Math.max(1, Math.round(t * 1000))
      );

      if (metric.faceDetected) {
        perclosQueue.push({ t, closed: metric.isEyeClosed });
        while (perclosQueue.length > 0 && t - perclosQueue[0].t > config.perclosWindowSec) {
          perclosQueue.shift();
        }
        const closedCount = perclosQueue.filter((q) => q.closed).length;
        metric.rollingPerclos =
          perclosQueue.length > 0
            ? Number(((closedCount / perclosQueue.length) * 100).toFixed(1))
            : 0;
      }

      if (metric.faceDetected && metric.isEyeClosed) {
        if (eyeRunStartTs === null) {
          eyeRunStartTs = t;
          eyePeakEar = Infinity;
          eyePeakSnapshot = null;
        }
        if (t - eyeRunStartTs + dt >= config.eyeClosedMinDurationSec) {
          metric.isDrowsyEyeEvent = true;
          metric.vigilanceStatus =
            metric.rollingPerclos >= config.perclosDrowsyThreshold
              ? 'DROWSINESS_DETECTED'
              : 'WARNING';
        }
      } else if (eyeRunStartTs !== null) {
        const dur = t - eyeRunStartTs;
        if (dur >= config.eyeClosedMinDurationSec && eyePeakSnapshot) {
          snapshotMap.set(`eye-${eyeRunStartTs.toFixed(2)}`, eyePeakSnapshot);
        }
        eyeRunStartTs = null;
        eyePeakEar = Infinity;
        eyePeakSnapshot = null;
      }

      if (metric.faceDetected && metric.isMouthOpen) {
        if (yawnRunStartTs === null) {
          yawnRunStartTs = t;
          yawnPeakMar = 0;
          yawnPeakSnapshot = null;
        }
        if (t - yawnRunStartTs + dt >= config.yawnMinDurationSec) {
          metric.isYawnEvent = true;
          if (metric.vigilanceStatus === 'NORMAL') metric.vigilanceStatus = 'WARNING';
        }
      } else if (yawnRunStartTs !== null) {
        const dur = t - yawnRunStartTs;
        if (dur >= config.yawnMinDurationSec && yawnPeakSnapshot) {
          snapshotMap.set(`yawn-${yawnRunStartTs.toFixed(2)}`, yawnPeakSnapshot);
        }
        yawnRunStartTs = null;
        yawnPeakMar = 0;
        yawnPeakSnapshot = null;
      }

      if (metric.faceDetected && metric.headPose.isDrooping) {
        if (droopRunStartTs === null) {
          droopRunStartTs = t;
          droopPeakPitch = -Infinity;
          droopPeakSnapshot = null;
        }
        if (t - droopRunStartTs + dt >= config.headDroopMinDurationSec) {
          metric.isHeadDroopEvent = true;
          if (metric.vigilanceStatus === 'NORMAL') metric.vigilanceStatus = 'WARNING';
        }
      } else if (droopRunStartTs !== null) {
        const dur = t - droopRunStartTs;
        if (dur >= config.headDroopMinDurationSec && droopPeakSnapshot) {
          snapshotMap.set(`head-${droopRunStartTs.toFixed(2)}`, droopPeakSnapshot);
        }
        droopRunStartTs = null;
        droopPeakPitch = -Infinity;
        droopPeakSnapshot = null;
      }

      if (metric.isDrowsyEyeEvent && metric.isYawnEvent) {
        metric.status = 'drowsy_both';
        metric.vigilanceStatus = 'DROWSINESS_DETECTED';
      }

      renderDetectionOverlay(ctx, canvasW, canvasH, metric, config);

      if (eyeRunStartTs !== null && metric.faceDetected && metric.ear < eyePeakEar) {
        eyePeakEar = metric.ear;
        eyePeakSnapshot = canvas.toDataURL('image/jpeg', 0.78);
      }
      if (yawnRunStartTs !== null && metric.faceDetected && metric.mar > yawnPeakMar) {
        yawnPeakMar = metric.mar;
        yawnPeakSnapshot = canvas.toDataURL('image/jpeg', 0.78);
      }
      if (droopRunStartTs !== null && metric.faceDetected && metric.headPose.pitch > droopPeakPitch) {
        droopPeakPitch = metric.headPose.pitch;
        droopPeakSnapshot = canvas.toDataURL('image/jpeg', 0.78);
      }

      rawFrames.push(metric);
      onPreviewFrame?.(canvas, metric);

      const elapsedSec = Math.max(0.05, (performance.now() - analyzeLoopStart) / 1000);
      const currentFps = Number(((i + 1) / elapsedSec).toFixed(1));
      const percent = Math.min(96, Math.round(8 + (i / Math.max(1, totalSteps)) * 88));

      onProgress?.({
        stage: 'analyzing',
        percent,
        currentTime: t,
        totalDuration: duration,
        processedFrames: i + 1,
        currentFps,
        message: `Menganalisis frame #${i + 1} (${t.toFixed(1)}s / ${duration.toFixed(1)}s) • ${currentFps} FPS`,
      });

      await new Promise((r) => window.setTimeout(r, recorder ? 22 : 0));
    }

    if (eyeRunStartTs !== null && eyePeakSnapshot) {
      if (duration - eyeRunStartTs >= config.eyeClosedMinDurationSec) {
        snapshotMap.set(`eye-${eyeRunStartTs.toFixed(2)}`, eyePeakSnapshot);
      }
    }
    if (yawnRunStartTs !== null && yawnPeakSnapshot) {
      if (duration - yawnRunStartTs >= config.yawnMinDurationSec) {
        snapshotMap.set(`yawn-${yawnRunStartTs.toFixed(2)}`, yawnPeakSnapshot);
      }
    }
    if (droopRunStartTs !== null && droopPeakSnapshot) {
      if (duration - droopRunStartTs >= config.headDroopMinDurationSec) {
        snapshotMap.set(`head-${droopRunStartTs.toFixed(2)}`, droopPeakSnapshot);
      }
    }

    onProgress?.({
      stage: 'finalizing',
      percent: 98,
      currentTime: duration,
      totalDuration: duration,
      processedFrames: rawFrames.length,
      currentFps: config.sampleFps,
      message: 'Menyusun statistik EAR/MAR, PERCLOS, Head Pose, dan video hasil...',
    });

    let annotatedVideoUrl: string | undefined;
    if (recorder && recorder.state !== 'inactive') {
      annotatedVideoUrl = await new Promise<string | undefined>((resolve) => {
        recorder!.onstop = () => {
          if (recordedChunks.length > 0) {
            const blob = new Blob(recordedChunks, { type: recordedMime });
            resolve(URL.createObjectURL(blob));
          } else {
            resolve(undefined);
          }
        };
        recorder!.stop();
      });
    }

    const endedAt = new Date().toISOString();
    const processingTimeSec = (performance.now() - perfStart) / 1000;
    const processingFps = rawFrames.length / Math.max(0.1, processingTimeSec);

    const { frames, blinks, events, alerts, summary } = evaluateFramesAndSummarize(
      rawFrames,
      config,
      {
        sessionId,
        profileId: calibration?.profileId ?? 'default',
        detectionMethod: 'upload_video',
        startedAt,
        endedAt,
        videoName: file.name,
        videoSizeBytes: file.size,
        videoWidth: origW,
        videoHeight: origH,
        videoDuration: duration,
        processingFps,
        processingTimeSec,
      },
      snapshotMap
    );

    onProgress?.({
      stage: 'done',
      percent: 100,
      currentTime: duration,
      totalDuration: duration,
      processedFrames: frames.length,
      currentFps: Number(processingFps.toFixed(1)),
      message: 'Analisis selesai!',
    });

    return {
      sessionId,
      config: { ...config },
      summary,
      frames,
      blinks,
      events,
      alerts,
      annotatedVideoUrl,
      annotatedVideoMimeType: recordedMime,
      sourceVideoUrl,
    };
  } finally {
    landmarker.close();
  }
}
