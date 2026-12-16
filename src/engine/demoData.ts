import type {
  AnalysisConfig,
  AnalysisResult,
  FrameMetric,
  Point2D,
} from '../types/analysis';
import { evaluateFramesAndSummarize, generateSessionId } from './earMarMath';
import { classifyHeadDirection } from './headPose';
import { renderDetectionOverlay } from './canvasRenderer';

function generateSyntheticFacePoints(
  ear: number,
  mar: number,
  pitch: number,
  yaw: number,
  t: number
): {
  leftEye: Point2D[];
  rightEye: Point2D[];
  leftEar6: Point2D[];
  rightEar6: Point2D[];
  mouth: Point2D[];
  mouthMar8: Point2D[];
  faceOval: Point2D[];
  noseTip: Point2D;
  headBounds: { minX: number; minY: number; maxX: number; maxY: number };
} {
  const swayX = Math.sin(t * 0.6) * 0.008 + (yaw / 70) * 0.04;
  const swayY = Math.cos(t * 0.5) * 0.006 + (pitch / 60) * 0.06;
  const cx = 0.5 + swayX;
  const cy = 0.48 + swayY;

  const eyeOpenH = Math.max(0.003, Math.min(0.028, ear * 0.085));
  const eyeW = 0.052;

  const makeEye = (ex: number, ey: number): Point2D[] => [
    { x: ex - eyeW, y: ey },
    { x: ex - eyeW * 0.55, y: ey - eyeOpenH * 0.85 },
    { x: ex, y: ey - eyeOpenH },
    { x: ex + eyeW * 0.55, y: ey - eyeOpenH * 0.85 },
    { x: ex + eyeW, y: ey },
    { x: ex + eyeW * 0.55, y: ey + eyeOpenH * 0.85 },
    { x: ex, y: ey + eyeOpenH },
    { x: ex - eyeW * 0.55, y: ey + eyeOpenH * 0.85 },
  ];

  const makeEar6 = (ex: number, ey: number): Point2D[] => [
    { x: ex - eyeW, y: ey },
    { x: ex - eyeW * 0.4, y: ey - eyeOpenH },
    { x: ex + eyeW * 0.4, y: ey - eyeOpenH },
    { x: ex + eyeW, y: ey },
    { x: ex + eyeW * 0.4, y: ey + eyeOpenH },
    { x: ex - eyeW * 0.4, y: ey + eyeOpenH },
  ];

  const mouthW = 0.068 - Math.max(0, mar - 0.35) * 0.015;
  const mouthH = Math.max(0.004, Math.min(0.068, mar * 0.062));
  const my = cy + 0.145;
  const mouth: Point2D[] = [
    { x: cx - mouthW, y: my },
    { x: cx - mouthW * 0.5, y: my - mouthH * 0.85 },
    { x: cx, y: my - mouthH },
    { x: cx + mouthW * 0.5, y: my - mouthH * 0.85 },
    { x: cx + mouthW, y: my },
    { x: cx + mouthW * 0.5, y: my + mouthH * 0.9 },
    { x: cx, y: my + mouthH * 1.05 },
    { x: cx - mouthW * 0.5, y: my + mouthH * 0.9 },
  ];

  const faceOval: Point2D[] = [];
  const rx = 0.165;
  const ry = 0.30;
  for (let k = 0; k < 24; k++) {
    const angle = (k / 24) * Math.PI * 2;
    faceOval.push({
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    });
  }

  return {
    leftEye: makeEye(cx + 0.068, cy - 0.055),
    rightEye: makeEye(cx - 0.068, cy - 0.055),
    leftEar6: makeEar6(cx + 0.068, cy - 0.055),
    rightEar6: makeEar6(cx - 0.068, cy - 0.055),
    mouth,
    mouthMar8: mouth,
    faceOval,
    noseTip: { x: cx, y: cy + 0.03 },
    headBounds: {
      minX: cx - rx,
      minY: cy - ry,
      maxX: cx + rx,
      maxY: cy + ry,
    },
  };
}

export function drawDemoBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  metric: FrameMetric
) {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#091124');
  grad.addColorStop(1, '#111d38');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  if (metric.faceOvalPoints && metric.faceOvalPoints.length > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(metric.faceOvalPoints[0].x * w, metric.faceOvalPoints[0].y * h);
    for (let i = 1; i < metric.faceOvalPoints.length; i++) {
      ctx.lineTo(metric.faceOvalPoints[i].x * w, metric.faceOvalPoints[i].y * h);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const cx =
      ((metric.headBounds?.minX ?? 0.35) + (metric.headBounds?.maxX ?? 0.65)) *
      0.5 *
      w;
    const cy =
      ((metric.headBounds?.minY ?? 0.2) + (metric.headBounds?.maxY ?? 0.8)) *
      0.5 *
      h;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 26);
    ctx.lineTo(cx - 8, cy + 16);
    ctx.lineTo(cx + 8, cy + 16);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.font = '600 12px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
  ctx.fillText('SIMULASI VIDEO DIGITAL — EYETECH DEMO DATASET (24.0s)', 16, h - 14);
  ctx.restore();
}

/**
 * Menghasilkan dataset simulasi 24 detik lengkap (EAR, MAR, PERCLOS,
 * kedipan normal, mata tertutup berkepanjangan, menguap berulang, dan Head Pose menunduk)
 * agar seluruh 7 grafik, sistem alert, history, dan 4 halaman PDF dapat langsung diuji.
 */
export async function createDemoAnalysisResult(
  config: AnalysisConfig,
  profileId = 'default'
): Promise<AnalysisResult> {
  const sessionId = generateSessionId('DEMO');
  const duration = 24;
  const fps = 10;
  const totalSteps = duration * fps;
  const rawFrames: FrameMetric[] = [];
  const startedAt = new Date(Date.now() - duration * 1000).toISOString();
  const endedAt = new Date().toISOString();

  for (let i = 0; i <= totalSteps; i++) {
    const t = Number((i / fps).toFixed(2));
    const noiseEar = Math.sin(i * 1.9) * 0.008 + Math.cos(i * 0.7) * 0.005;
    const noiseMar = Math.sin(i * 1.3) * 0.014;

    let ear = 0.295 + noiseEar;
    let mar = 0.14 + Math.abs(noiseMar);
    let pitch = 2 + Math.sin(t * 0.45) * 3;
    let yaw = Math.sin(t * 0.35) * 6;
    let roll = Math.cos(t * 0.28) * 3;

    // 4 kedipan normal singkat
    if (
      Math.abs(t - 2.0) < 0.16 ||
      Math.abs(t - 7.1) < 0.16 ||
      Math.abs(t - 12.2) < 0.16 ||
      Math.abs(t - 18.0) < 0.16
    ) {
      ear = 0.13;
    }

    // Menguap #1: t = 3.8..6.3s
    if (t >= 3.8 && t <= 6.3) {
      const progress = Math.sin(((t - 3.8) / 2.5) * Math.PI);
      mar = 0.18 + progress * 0.76 + noiseMar;
      ear = 0.26 - progress * 0.04 + noiseEar;
    }

    // Mata Tertutup #1 (microsleep): t = 8.4..10.4s
    if (t >= 8.4 && t <= 10.4) {
      const dip = Math.min(1, Math.sin(((t - 8.4) / 2.0) * Math.PI) * 1.6);
      ear = 0.28 - dip * 0.165 + noiseEar * 0.4;
      pitch = 10 + dip * 12;
    }

    // Menguap #2: t = 13.5..16.2s
    if (t >= 13.5 && t <= 16.2) {
      const progress = Math.sin(((t - 13.5) / 2.7) * Math.PI);
      mar = 0.16 + progress * 0.85 + noiseMar;
    }

    // Kombinasi Kantuk Kuat: Kepala Menunduk + Mata Tertutup #2: t = 18.8..22.2s
    if (t >= 18.8 && t <= 22.2) {
      const droop = Math.min(1, Math.sin(((t - 18.8) / 3.4) * Math.PI) * 1.45);
      pitch = 4 + droop * 24;
      roll = droop * 11;
    }
    if (t >= 19.2 && t <= 21.8) {
      const dip = Math.min(1, Math.sin(((t - 19.2) / 2.6) * Math.PI) * 1.6);
      ear = 0.27 - dip * 0.175 + noiseEar * 0.4;
    }

    ear = Number(Math.max(0.08, Math.min(0.38, ear)).toFixed(4));
    mar = Number(Math.max(0.06, Math.min(1.05, mar)).toFixed(4));
    pitch = Number(pitch.toFixed(1));
    yaw = Number(yaw.toFixed(1));
    roll = Number(roll.toFixed(1));

    const { direction, isDrooping } = classifyHeadDirection(
      pitch,
      yaw,
      roll,
      config.headPitchThresholdDeg
    );
    const pts = generateSyntheticFacePoints(ear, mar, pitch, yaw, t);

    rawFrames.push({
      frameIndex: i,
      timestamp: t,
      faceDetected: true,
      faceCount: 1,
      leftEar: Number((ear + 0.004).toFixed(4)),
      rightEar: Number((ear - 0.004).toFixed(4)),
      rawEar: ear,
      ear,
      rawMar: mar,
      mar,
      rollingPerclos: 0,
      headPose: { pitch, yaw, roll, direction, isDrooping },
      validation: {
        isValid: true,
        faceCount: 1,
        issues: [],
        primaryMessage: 'Kondisi wajah valid dan optimal untuk deteksi.',
        brightness: 138,
        sharpness: 165,
        faceSizeRatio: 0.34,
      },
      isEyeClosed: ear < config.earThreshold,
      isMouthOpen: mar > config.marThreshold,
      isDrowsyEyeEvent: false,
      isYawnEvent: false,
      isHeadDroopEvent: false,
      eyeClosedDurationSec: 0,
      vigilanceStatus: 'NORMAL',
      classificationReasons: [],
      status: 'normal',
      eyePoints: {
        left: pts.leftEye,
        right: pts.rightEye,
        leftEar6: pts.leftEar6,
        rightEar6: pts.rightEar6,
      },
      mouthPoints: pts.mouth,
      mouthMar8: pts.mouthMar8,
      faceOvalPoints: pts.faceOval,
      noseTip: pts.noseTip,
      headBounds: pts.headBounds,
    });
  }

  const initialEval = evaluateFramesAndSummarize(rawFrames, config, {
    sessionId,
    profileId,
    detectionMethod: 'demo_simulation',
    startedAt,
    endedAt,
    videoName: 'demo_pengemudi_simulasi_eyetech.mp4',
    videoSizeBytes: 5_640_000,
    videoWidth: 854,
    videoHeight: 480,
    videoDuration: duration,
    processingFps: 24.5,
    processingTimeSec: 1.2,
  });

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  const snapshotMap = new Map<string, string>();

  if (ctx) {
    for (const ev of initialEval.events) {
      const midT = (ev.startTime + ev.endTime) / 2;
      const closestFrame =
        initialEval.frames.reduce((prev, curr) =>
          Math.abs(curr.timestamp - midT) < Math.abs(prev.timestamp - midT)
            ? curr
            : prev
        ) ?? initialEval.frames[0];
      drawDemoBackdrop(ctx, canvas.width, canvas.height, closestFrame);
      renderDetectionOverlay(ctx, canvas.width, canvas.height, closestFrame, config);
      snapshotMap.set(ev.id, canvas.toDataURL('image/jpeg', 0.8));
    }
  }

  const finalEval = evaluateFramesAndSummarize(
    initialEval.frames,
    config,
    {
      sessionId,
      profileId,
      detectionMethod: 'demo_simulation',
      startedAt,
      endedAt,
      videoName: 'demo_pengemudi_simulasi_eyetech.mp4',
      videoSizeBytes: 5_640_000,
      videoWidth: 854,
      videoHeight: 480,
      videoDuration: duration,
      processingFps: 24.5,
      processingTimeSec: 1.2,
    },
    snapshotMap
  );

  return {
    sessionId,
    config: { ...config },
    summary: finalEval.summary,
    frames: finalEval.frames,
    blinks: finalEval.blinks,
    events: finalEval.events,
    alerts: finalEval.alerts,
    sourceVideoUrl: '',
  };
}
