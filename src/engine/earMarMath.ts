import type {
  AlertRecord,
  AnalysisConfig,
  AnalysisSummary,
  BlinkRecord,
  DetectionMethod,
  DrowsinessEvent,
  DrowsinessLevel,
  FrameMetric,
  FrameStatus,
  Point2D,
  StatusDistribution,
  VigilanceStatus,
} from '../types/analysis';
import { getStatusNotificationMessage } from './alertManager';

/**
 * Indeks Landmark MediaPipe Face Mesh (468/478 titik)
 * Referensi: Soukupová & Čech (2016) untuk Eye Aspect Ratio (EAR),
 * landmark bibir bagian dalam untuk Mouth Aspect Ratio (MAR),
 * dan titik kunci 3D wajah untuk estimasi Head Pose.
 */
export const LANDMARK_INDICES = {
  RIGHT_EYE_EAR: [33, 160, 158, 133, 153, 144] as const,
  LEFT_EYE_EAR: [362, 385, 387, 263, 373, 380] as const,

  RIGHT_EYE_CONTOUR: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246] as const,
  LEFT_EYE_CONTOUR: [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398] as const,

  MOUTH_MAR: [78, 81, 13, 311, 308, 402, 14, 178] as const,
  MOUTH_OUTER_CONTOUR: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185] as const,
  MOUTH_INNER_CONTOUR: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95] as const,

  FACE_OVAL: [
    10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
    172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  ] as const,

  NOSE_TIP: 1,
};

interface NormalizedLandmarkLike {
  x: number;
  y: number;
  z?: number;
}

export function generateSessionId(prefix = 'EYE'): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const h = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${y}${m}${d}-${h}${min}${s}-${rand}`;
}

export function euclideanDistancePx(
  a: NormalizedLandmarkLike,
  b: NormalizedLandmarkLike,
  width: number,
  height: number
): number {
  const dx = (a.x - b.x) * width;
  const dy = (a.y - b.y) * height;
  return Math.hypot(dx, dy);
}

/**
 * Eye Aspect Ratio (EAR):
 * EAR = (||p2 - p6|| + ||p3 - p5||) / (2 * ||p1 - p4||)
 */
export function calculateSingleEyeEAR(
  landmarks: NormalizedLandmarkLike[],
  indices: readonly [number, number, number, number, number, number],
  width: number,
  height: number
): number {
  const [i1, i2, i3, i4, i5, i6] = indices;
  const p1 = landmarks[i1];
  const p2 = landmarks[i2];
  const p3 = landmarks[i3];
  const p4 = landmarks[i4];
  const p5 = landmarks[i5];
  const p6 = landmarks[i6];

  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return 0;

  const vertical1 = euclideanDistancePx(p2, p6, width, height);
  const vertical2 = euclideanDistancePx(p3, p5, width, height);
  const horizontal = euclideanDistancePx(p1, p4, width, height);

  if (horizontal < 1e-6) return 0;
  return (vertical1 + vertical2) / (2.0 * horizontal);
}

export function calculateBothEyesEAR(
  landmarks: NormalizedLandmarkLike[],
  width: number,
  height: number
): { leftEar: number; rightEar: number; avgEar: number } {
  const rightEar = calculateSingleEyeEAR(
    landmarks,
    LANDMARK_INDICES.RIGHT_EYE_EAR,
    width,
    height
  );
  const leftEar = calculateSingleEyeEAR(
    landmarks,
    LANDMARK_INDICES.LEFT_EYE_EAR,
    width,
    height
  );
  return {
    leftEar: Number(leftEar.toFixed(4)),
    rightEar: Number(rightEar.toFixed(4)),
    avgEar: Number(((leftEar + rightEar) / 2).toFixed(4)),
  };
}

/**
 * Mouth Aspect Ratio (MAR) 8 titik bibir dalam:
 * MAR = (||m2 - m8|| + ||m3 - m7|| + ||m4 - m6||) / (2 * ||m1 - m5||)
 */
export function calculateMAR(
  landmarks: NormalizedLandmarkLike[],
  width: number,
  height: number
): number {
  const [m1Idx, m2Idx, m3Idx, m4Idx, m5Idx, m6Idx, m7Idx, m8Idx] =
    LANDMARK_INDICES.MOUTH_MAR;
  const m1 = landmarks[m1Idx];
  const m2 = landmarks[m2Idx];
  const m3 = landmarks[m3Idx];
  const m4 = landmarks[m4Idx];
  const m5 = landmarks[m5Idx];
  const m6 = landmarks[m6Idx];
  const m7 = landmarks[m7Idx];
  const m8 = landmarks[m8Idx];

  if (!m1 || !m2 || !m3 || !m4 || !m5 || !m6 || !m7 || !m8) return 0;

  const v1 = euclideanDistancePx(m2, m8, width, height);
  const v2 = euclideanDistancePx(m3, m7, width, height);
  const v3 = euclideanDistancePx(m4, m6, width, height);
  const horizontal = euclideanDistancePx(m1, m5, width, height);

  if (horizontal < 1e-6) return 0;
  return Number(((v1 + v2 + v3) / (2.0 * horizontal)).toFixed(4));
}

export function extractCompactPoints(
  landmarks: NormalizedLandmarkLike[],
  indices: readonly number[]
): Point2D[] {
  const pts: Point2D[] = [];
  for (const idx of indices) {
    const lm = landmarks[idx];
    if (lm) {
      pts.push({
        x: Number(lm.x.toFixed(4)),
        y: Number(lm.y.toFixed(4)),
      });
    }
  }
  return pts;
}

export function extractHeadBounds(landmarks: NormalizedLandmarkLike[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const idx of LANDMARK_INDICES.FACE_OVAL) {
    const lm = landmarks[idx];
    if (!lm) continue;
    if (lm.x < minX) minX = lm.x;
    if (lm.y < minY) minY = lm.y;
    if (lm.x > maxX) maxX = lm.x;
    if (lm.y > maxY) maxY = lm.y;
  }
  return {
    minX: Number(minX.toFixed(4)),
    minY: Number(minY.toFixed(4)),
    maxX: Number(maxX.toFixed(4)),
    maxY: Number(maxY.toFixed(4)),
  };
}

/**
 * Klasifikasi Multi-Indikator & Temporal (Section D)
 * Menggunakan kombinasi: durasi penutupan mata, rolling PERCLOS,
 * jumlah menguap berulang, dan durasi kepala menunduk (Head Pose).
 * Tidak pernah menetapkan DROWSINESS_DETECTED hanya dari 1 kedipan,
 * 1 kali menguap, atau 1 gerakan kepala sesaat.
 */
export function classifyVigilanceState(params: {
  faceDetected: boolean;
  eyeClosedDurationSec: number;
  rollingPerclos: number;
  yawnCountRecent: number;
  isCurrentlyYawning: boolean;
  headDroopDurationSec: number;
  prolongedEyeEventsCount: number;
  config: AnalysisConfig;
}): {
  status: VigilanceStatus;
  reasons: string[];
} {
  const {
    faceDetected,
    eyeClosedDurationSec,
    rollingPerclos,
    yawnCountRecent,
    isCurrentlyYawning,
    headDroopDurationSec,
    prolongedEyeEventsCount,
    config,
  } = params;

  if (!faceDetected) {
    return {
      status: 'NO_FACE',
      reasons: ['Wajah tidak terdeteksi — periode diabaikan dari evaluasi kantuk.'],
    };
  }

  const reasons: string[] = [];
  let severityPoints = 0;

  // Indikator 1: Penutupan mata berkepanjangan (EAR < threshold secara temporal)
  const prolongedEye = eyeClosedDurationSec >= config.eyeClosedMinDurationSec;
  const severeProlongedEye = eyeClosedDurationSec >= config.eyeClosedMinDurationSec * 1.7;
  if (severeProlongedEye) {
    severityPoints += 3;
    reasons.push(
      `Penutupan mata berkepanjangan (${eyeClosedDurationSec.toFixed(1)}s ≥ ${(config.eyeClosedMinDurationSec * 1.7).toFixed(1)}s)`
    );
  } else if (prolongedEye) {
    severityPoints += 2;
    reasons.push(
      `Mata tertutup melebihi ambang durasi (${eyeClosedDurationSec.toFixed(1)}s ≥ ${config.eyeClosedMinDurationSec.toFixed(1)}s)`
    );
  }

  // Indikator 2: Rolling PERCLOS
  if (rollingPerclos >= config.perclosDrowsyThreshold) {
    severityPoints += 3;
    reasons.push(
      `PERCLOS tinggi (${rollingPerclos.toFixed(1)}% ≥ ${config.perclosDrowsyThreshold}%)`
    );
  } else if (rollingPerclos >= config.perclosWarningThreshold) {
    severityPoints += 1.5;
    reasons.push(
      `PERCLOS meningkat (${rollingPerclos.toFixed(1)}% ≥ ${config.perclosWarningThreshold}%)`
    );
  }

  // Indikator 3: Menguap berulang (MAR > threshold secara temporal)
  if (yawnCountRecent >= 2) {
    severityPoints += 2;
    reasons.push(`Indikasi menguap berulang (${yawnCountRecent} kali)`);
  } else if (yawnCountRecent === 1 || isCurrentlyYawning) {
    severityPoints += 1;
    reasons.push('Terdeteksi aktivitas menguap (indikator awal)');
  }

  // Indikator 4: Kepala menunduk terlalu lama (Head Pose Pitch)
  if (headDroopDurationSec >= config.headDroopMinDurationSec) {
    severityPoints += 1.5;
    reasons.push(
      `Kepala menunduk berkepanjangan (${headDroopDurationSec.toFixed(1)}s ≥ ${config.headDroopMinDurationSec.toFixed(1)}s)`
    );
  }

  // Indikator 5: Pengulangan episode mata tertutup berkepanjangan
  if (prolongedEyeEventsCount >= 2) {
    severityPoints += 1.5;
    reasons.push(`Episode mata tertutup berulang (${prolongedEyeEventsCount} kali)`);
  }

  // Aturan multi-indikator ketat:
  // DROWSINESS_DETECTED membutuhkan >= 4 poin (kombinasi minimal 2 indikator kuat,
  // atau penutupan mata sangat panjang + dukungan PERCLOS/event lain).
  if (
    severityPoints >= 4 ||
    (prolongedEye && rollingPerclos >= config.perclosDrowsyThreshold) ||
    (severeProlongedEye && (yawnCountRecent >= 1 || headDroopDurationSec >= config.headDroopMinDurationSec || rollingPerclos >= config.perclosWarningThreshold))
  ) {
    return {
      status: 'DROWSINESS_DETECTED',
      reasons,
    };
  }

  if (severityPoints >= 1.5 || prolongedEye || yawnCountRecent >= 2) {
    return {
      status: 'WARNING',
      reasons:
        reasons.length > 0
          ? reasons
          : ['Peningkatan gejala awal kelelahan terdeteksi.'],
    };
  }

  return {
    status: 'NORMAL',
    reasons: ['EAR, MAR, PERCLOS, dan orientasi kepala berada dalam batas normal.'],
  };
}

export function computeCalibratedThresholds(
  baselineOpenEar: number,
  baselineClosedEar: number,
  baselineMar = 0.14
): { calibratedEarThreshold: number; calibratedMarThreshold: number } {
  const rawEarThr =
    baselineClosedEar +
    Math.max(0.03, (baselineOpenEar - baselineClosedEar) * 0.38);
  const calibratedEarThreshold = Number(
    Math.max(0.14, Math.min(0.28, rawEarThr)).toFixed(2)
  );
  const rawMarThr = baselineMar + 0.44;
  const calibratedMarThreshold = Number(
    Math.max(0.45, Math.min(0.80, rawMarThr)).toFixed(2)
  );
  return { calibratedEarThreshold, calibratedMarThreshold };
}

function findMatchingSnapshot(
  snapshots: Map<string, string> | undefined,
  prefix: 'eye' | 'yawn' | 'head',
  startTime: number,
  endTime: number
): string | undefined {
  if (!snapshots || snapshots.size === 0) return undefined;
  const exact = snapshots.get(`${prefix}-${startTime.toFixed(2)}`);
  if (exact) return exact;

  const targetPrefix = `${prefix}-`;
  let bestUrl: string | undefined;
  let bestDist = Infinity;
  for (const [key, dataUrl] of snapshots.entries()) {
    if (!key.startsWith(targetPrefix)) continue;
    const t = Number(key.slice(targetPrefix.length));
    if (!Number.isFinite(t)) continue;
    if (t >= startTime - 0.35 && t <= endTime + 0.35) {
      const dist = Math.abs(t - startTime);
      if (dist < bestDist) {
        bestDist = dist;
        bestUrl = dataUrl;
      }
    }
  }
  return bestUrl;
}

/**
 * Evaluasi menyeluruh terhadap seluruh frame dengan:
 * - Temporal EMA smoothing pada EAR & MAR
 * - Rolling-window PERCLOS (mengabaikan frame tanpa wajah)
 * - Modul Blink Detection (normal vs berkepanjangan + BPM)
 * - Deteksi Yawning & Head Droop temporal
 * - Klasifikasi multi-indikator (NORMAL / WARNING / DROWSINESS_DETECTED)
 * - Log Alert dengan cooldown
 */
export function evaluateFramesAndSummarize(
  rawFrames: FrameMetric[],
  config: AnalysisConfig,
  meta: {
    sessionId?: string;
    profileId?: string;
    detectionMethod?: DetectionMethod;
    startedAt?: string;
    endedAt?: string;
    videoName: string;
    videoSizeBytes: number;
    videoWidth: number;
    videoHeight: number;
    videoDuration: number;
    processingFps?: number;
    processingTimeSec?: number;
    analyzedAt?: string;
  },
  existingSnapshots?: Map<string, string>
): {
  frames: FrameMetric[];
  blinks: BlinkRecord[];
  events: DrowsinessEvent[];
  alerts: AlertRecord[];
  summary: AnalysisSummary;
} {
  const sessionId = meta.sessionId ?? generateSessionId();
  const alpha = Math.max(0.15, Math.min(0.95, config.smoothingAlpha ?? 0.45));
  const frames: FrameMetric[] = rawFrames.map((f) => ({
    ...f,
    headPose: f.headPose
      ? { ...f.headPose }
      : { pitch: 0, yaw: 0, roll: 0, direction: 'Lurus', isDrooping: false },
  }));

  const totalFrames = frames.length;
  const dtEstimate =
    totalFrames > 1
      ? Math.max(
          0.02,
          (frames[totalFrames - 1].timestamp - frames[0].timestamp) /
            (totalFrames - 1)
        )
      : 1 / Math.max(1, config.sampleFps);

  // 1. Temporal EMA Smoothing pada EAR & MAR agar tidak sensitif terhadap noise 1 frame
  let emaEar: number | null = null;
  let emaMar: number | null = null;

  for (const f of frames) {
    const rawEar = f.rawEar ?? f.ear;
    const rawMar = f.rawMar ?? f.mar;
    f.rawEar = rawEar;
    f.rawMar = rawMar;

    if (!f.faceDetected) {
      emaEar = null;
      emaMar = null;
      f.isEyeClosed = false;
      f.isMouthOpen = false;
      f.isDrowsyEyeEvent = false;
      f.isYawnEvent = false;
      f.isHeadDroopEvent = false;
      f.eyeClosedDurationSec = 0;
      f.status = 'no_face';
      f.vigilanceStatus = 'NO_FACE';
      f.classificationReasons = [
        'Wajah tidak terdeteksi — tidak diklasifikasikan sebagai kantuk.',
      ];
      continue;
    }

    emaEar = emaEar === null ? rawEar : alpha * rawEar + (1 - alpha) * emaEar;
    emaMar = emaMar === null ? rawMar : alpha * rawMar + (1 - alpha) * emaMar;

    f.ear = Number(emaEar.toFixed(4));
    f.mar = Number(emaMar.toFixed(4));
    f.isEyeClosed = f.ear < config.earThreshold;
    f.isMouthOpen = f.mar > config.marThreshold;
    f.isDrowsyEyeEvent = false;
    f.isYawnEvent = false;
    f.isHeadDroopEvent = false;
    f.headPose.isDrooping = f.headPose.pitch >= config.headPitchThresholdDeg;
    if (f.headPose.isDrooping) {
      f.headPose.direction = 'Menunduk';
    }
  }

  // 2. Hitung Rolling-Window PERCLOS per frame (mengabaikan frame tanpa wajah!)
  const windowSec = Math.max(5, config.perclosWindowSec || 30);
  let winStart = 0;
  let winFaceCount = 0;
  let winClosedCount = 0;

  for (let i = 0; i < totalFrames; i++) {
    const f = frames[i];
    if (f.faceDetected) {
      winFaceCount += 1;
      if (f.isEyeClosed) winClosedCount += 1;
    }

    while (winStart < i && f.timestamp - frames[winStart].timestamp > windowSec) {
      const old = frames[winStart];
      if (old.faceDetected) {
        winFaceCount -= 1;
        if (old.isEyeClosed) winClosedCount -= 1;
      }
      winStart += 1;
    }

    f.rollingPerclos =
      winFaceCount > 0
        ? Number(((winClosedCount / winFaceCount) * 100).toFixed(1))
        : 0;
  }

  const events: DrowsinessEvent[] = [];
  const blinks: BlinkRecord[] = [];

  // 3. Modul Blink Detection + Deteksi Episode Mata Tertutup Berkepanjangan
  let eyeRunStart = -1;
  const finalizeEyeRun = (startIdx: number, endIdx: number) => {
    const startTime = frames[startIdx].timestamp;
    const endTime = frames[endIdx].timestamp + dtEstimate;
    const duration = Math.max(dtEstimate, endTime - startTime);

    let minEar = Infinity;
    for (let i = startIdx; i <= endIdx; i++) {
      if (frames[i].ear < minEar) minEar = frames[i].ear;
    }

    const isProlonged = duration >= config.eyeClosedMinDurationSec;

    // Catat kedipan / penutupan mata pada modul Blink (minimal 0.06s agar bukan jitter)
    if (duration >= 0.06) {
      blinks.push({
        id: `blink-${startTime.toFixed(2)}`,
        startTime: Number(startTime.toFixed(2)),
        endTime: Number(Math.min(meta.videoDuration || endTime, endTime).toFixed(2)),
        duration: Number(duration.toFixed(2)),
        minEar: Number(minEar.toFixed(3)),
        isProlonged,
      });
    }

    if (isProlonged) {
      for (let i = startIdx; i <= endIdx; i++) {
        frames[i].isDrowsyEyeEvent = true;
      }
      const severity: DrowsinessEvent['severity'] =
        duration >= 2.5 ? 'Tinggi' : duration >= 1.6 ? 'Sedang' : 'Ringan';
      const id = `eye-${startTime.toFixed(2)}`;
      events.push({
        id,
        type: 'eye_closure',
        label: 'Mata Tertutup Berkepanjangan',
        startTime: Number(startTime.toFixed(2)),
        endTime: Number(Math.min(meta.videoDuration || endTime, endTime).toFixed(2)),
        duration: Number(duration.toFixed(2)),
        peakValue: Number(minEar.toFixed(3)),
        metricUnit: 'EAR',
        severity,
        snapshotDataUrl: findMatchingSnapshot(
          existingSnapshots,
          'eye',
          startTime,
          endTime
        ),
      });
    }
  };

  for (let i = 0; i < totalFrames; i++) {
    if (frames[i].faceDetected && frames[i].isEyeClosed) {
      if (eyeRunStart === -1) eyeRunStart = i;
      frames[i].eyeClosedDurationSec = Number(
        (frames[i].timestamp - frames[eyeRunStart].timestamp + dtEstimate).toFixed(2)
      );
    } else {
      frames[i].eyeClosedDurationSec = 0;
      if (eyeRunStart !== -1) {
        finalizeEyeRun(eyeRunStart, i - 1);
        eyeRunStart = -1;
      }
    }
  }
  if (eyeRunStart !== -1) finalizeEyeRun(eyeRunStart, totalFrames - 1);

  // 4. Deteksi Episode Menguap (Yawning) menggunakan ambang durasi temporal
  let yawnRunStart = -1;
  const finalizeYawnRun = (startIdx: number, endIdx: number) => {
    const startTime = frames[startIdx].timestamp;
    const endTime = frames[endIdx].timestamp + dtEstimate;
    const duration = Math.max(dtEstimate, endTime - startTime);

    let maxMar = 0;
    for (let i = startIdx; i <= endIdx; i++) {
      if (frames[i].mar > maxMar) maxMar = frames[i].mar;
    }

    if (duration >= config.yawnMinDurationSec) {
      for (let i = startIdx; i <= endIdx; i++) {
        frames[i].isYawnEvent = true;
      }
      const severity: DrowsinessEvent['severity'] =
        duration >= 3.2 || maxMar >= 0.85
          ? 'Tinggi'
          : duration >= 2.2
            ? 'Sedang'
            : 'Ringan';
      const id = `yawn-${startTime.toFixed(2)}`;
      events.push({
        id,
        type: 'yawn',
        label: 'Indikasi Menguap (Yawning)',
        startTime: Number(startTime.toFixed(2)),
        endTime: Number(Math.min(meta.videoDuration || endTime, endTime).toFixed(2)),
        duration: Number(duration.toFixed(2)),
        peakValue: Number(maxMar.toFixed(3)),
        metricUnit: 'MAR',
        severity,
        snapshotDataUrl: findMatchingSnapshot(
          existingSnapshots,
          'yawn',
          startTime,
          endTime
        ),
      });
    }
  };

  for (let i = 0; i < totalFrames; i++) {
    if (frames[i].faceDetected && frames[i].isMouthOpen) {
      if (yawnRunStart === -1) yawnRunStart = i;
    } else if (yawnRunStart !== -1) {
      finalizeYawnRun(yawnRunStart, i - 1);
      yawnRunStart = -1;
    }
  }
  if (yawnRunStart !== -1) finalizeYawnRun(yawnRunStart, totalFrames - 1);

  // 5. Deteksi Kepala Menunduk Berkepanjangan (Head Pose Pitch)
  let droopRunStart = -1;
  const finalizeDroopRun = (startIdx: number, endIdx: number) => {
    const startTime = frames[startIdx].timestamp;
    const endTime = frames[endIdx].timestamp + dtEstimate;
    const duration = Math.max(dtEstimate, endTime - startTime);

    let maxPitch = 0;
    for (let i = startIdx; i <= endIdx; i++) {
      if (frames[i].headPose.pitch > maxPitch) maxPitch = frames[i].headPose.pitch;
    }

    if (duration >= config.headDroopMinDurationSec) {
      for (let i = startIdx; i <= endIdx; i++) {
        frames[i].isHeadDroopEvent = true;
      }
      const id = `head-${startTime.toFixed(2)}`;
      events.push({
        id,
        type: 'head_droop',
        label: 'Kepala Menunduk Berkepanjangan',
        startTime: Number(startTime.toFixed(2)),
        endTime: Number(Math.min(meta.videoDuration || endTime, endTime).toFixed(2)),
        duration: Number(duration.toFixed(2)),
        peakValue: Number(maxPitch.toFixed(1)),
        metricUnit: 'DEG',
        severity: duration >= 3.5 ? 'Tinggi' : 'Sedang',
        snapshotDataUrl: findMatchingSnapshot(
          existingSnapshots,
          'head',
          startTime,
          endTime
        ),
      });
    }
  };

  for (let i = 0; i < totalFrames; i++) {
    if (frames[i].faceDetected && frames[i].headPose.isDrooping) {
      if (droopRunStart === -1) droopRunStart = i;
    } else if (droopRunStart !== -1) {
      finalizeDroopRun(droopRunStart, i - 1);
      droopRunStart = -1;
    }
  }
  if (droopRunStart !== -1) finalizeDroopRun(droopRunStart, totalFrames - 1);

  events.sort((a, b) => a.startTime - b.startTime);

  // 6. Klasifikasi Multi-Indikator per Frame + Pembentukan Alert Log (dengan cooldown)
  const alerts: AlertRecord[] = [];
  let lastAlertTimestamp = -999;
  const cooldownSec = Math.max(2, config.alarmCooldownSec || 8);

  const statusDistribution: StatusDistribution = {
    normal: 0,
    eyes_closed: 0,
    yawning: 0,
    drowsy_both: 0,
    no_face: 0,
  };

  let faceDetectedFrames = 0;
  let eyeClosedFrames = 0;
  let yawnEventFrames = 0;
  let earSum = 0;
  let minEar = Infinity;
  let maxEar = 0;
  let marSum = 0;
  let minMar = Infinity;
  let maxMar = 0;
  let rollingPerclosSum = 0;
  let maxRollingPerclos = 0;
  let pitchSum = 0;
  let yawSum = 0;
  let rollSum = 0;

  let currentDroopStartTs: number | null = null;

  for (const f of frames) {
    if (!f.faceDetected) {
      f.status = 'no_face';
      f.vigilanceStatus = 'NO_FACE';
      statusDistribution.no_face += 1;
      currentDroopStartTs = null;
      continue;
    }

    faceDetectedFrames += 1;
    earSum += f.ear;
    marSum += f.mar;
    rollingPerclosSum += f.rollingPerclos;
    if (f.rollingPerclos > maxRollingPerclos) maxRollingPerclos = f.rollingPerclos;
    pitchSum += f.headPose.pitch;
    yawSum += f.headPose.yaw;
    rollSum += f.headPose.roll;

    if (f.ear < minEar) minEar = f.ear;
    if (f.ear > maxEar) maxEar = f.ear;
    if (f.mar < minMar) minMar = f.mar;
    if (f.mar > maxMar) maxMar = f.mar;

    if (f.isEyeClosed) eyeClosedFrames += 1;
    if (f.isYawnEvent) yawnEventFrames += 1;

    if (f.headPose.isDrooping) {
      if (currentDroopStartTs === null) currentDroopStartTs = f.timestamp;
    } else {
      currentDroopStartTs = null;
    }
    const droopDur =
      currentDroopStartTs !== null ? f.timestamp - currentDroopStartTs + dtEstimate : 0;

    // Hitung jumlah yawn & eye closure yang terjadi hingga timestamp saat ini (window 120 detik)
    const recentYawns = events.filter(
      (e) => e.type === 'yawn' && e.startTime <= f.timestamp && f.timestamp - e.startTime <= 120
    ).length;
    const recentProlongedEyes = events.filter(
      (e) =>
        e.type === 'eye_closure' &&
        e.startTime <= f.timestamp &&
        f.timestamp - e.startTime <= 120
    ).length;

    const classification = classifyVigilanceState({
      faceDetected: true,
      eyeClosedDurationSec: f.eyeClosedDurationSec,
      rollingPerclos: f.rollingPerclos,
      yawnCountRecent: recentYawns,
      isCurrentlyYawning: f.isYawnEvent,
      headDroopDurationSec: droopDur,
      prolongedEyeEventsCount: recentProlongedEyes,
      config,
    });

    f.vigilanceStatus = classification.status;
    f.classificationReasons = classification.reasons;

    let status: FrameStatus = 'normal';
    if (f.isDrowsyEyeEvent && f.isYawnEvent) {
      status = 'drowsy_both';
    } else if (f.isDrowsyEyeEvent || f.isEyeClosed) {
      status = 'eyes_closed';
    } else if (f.isYawnEvent) {
      status = 'yawning';
    }
    f.status = status;
    statusDistribution[status] += 1;

    if (
      (f.vigilanceStatus === 'WARNING' ||
        f.vigilanceStatus === 'DROWSINESS_DETECTED') &&
      f.timestamp - lastAlertTimestamp >= cooldownSec
    ) {
      lastAlertTimestamp = f.timestamp;
      alerts.push({
        id: `alert-${alerts.length + 1}-${f.timestamp.toFixed(2)}`,
        sessionId,
        timestampSec: Number(f.timestamp.toFixed(2)),
        occurredAt: new Date(
          Date.parse(meta.startedAt ?? new Date().toISOString()) +
            f.timestamp * 1000
        ).toISOString(),
        level: f.vigilanceStatus,
        message: getStatusNotificationMessage(f.vigilanceStatus),
        reasons: f.classificationReasons,
        ear: f.ear,
        mar: f.mar,
        perclos: f.rollingPerclos,
        pitch: f.headPose.pitch,
      });
    }
  }

  const faceDetectionRate =
    totalFrames > 0 ? (faceDetectedFrames / totalFrames) * 100 : 0;
  const perclos =
    faceDetectedFrames > 0 ? (eyeClosedFrames / faceDetectedFrames) * 100 : 0;
  const avgRollingPerclos =
    faceDetectedFrames > 0 ? rollingPerclosSum / faceDetectedFrames : 0;

  const avgEar = faceDetectedFrames > 0 ? earSum / faceDetectedFrames : 0;
  const avgMar = faceDetectedFrames > 0 ? marSum / faceDetectedFrames : 0;

  const eyeClosureEvents = events.filter((e) => e.type === 'eye_closure');
  const yawnEvents = events.filter((e) => e.type === 'yawn');
  const headDroopEvents = events.filter((e) => e.type === 'head_droop');
  const combinedEventCount = statusDistribution.drowsy_both > 0 ? 1 : 0;

  const normalBlinks = blinks.filter((b) => !b.isProlonged);
  const effectiveObsMinutes = Math.max(
    1 / 60,
    (faceDetectedFrames * dtEstimate) / 60
  );
  const blinksPerMinute = Number((normalBlinks.length / effectiveObsMinutes).toFixed(1));
  const avgBlinkDurationSec =
    normalBlinks.length > 0
      ? Number(
          (
            normalBlinks.reduce((acc, b) => acc + b.duration, 0) / normalBlinks.length
          ).toFixed(2)
        )
      : 0;

  const totalEyeClosedDurationSec = eyeClosedFrames * dtEstimate;
  const totalYawnDurationSec = yawnEventFrames * dtEstimate;

  const warningAlertCount = alerts.filter((a) => a.level === 'WARNING').length;
  const drowsyAlertCount = alerts.filter((a) => a.level === 'DROWSINESS_DETECTED').length;

  // Klasifikasi akhir sesi (multi-indikator)
  const perclosComponent = Math.min(45, Math.max(perclos, maxRollingPerclos * 0.7) * 1.35);
  const eyeEventComponent = Math.min(30, eyeClosureEvents.length * 14);
  const yawnComponent = Math.min(20, yawnEvents.length * 9);
  const headComponent = Math.min(15, headDroopEvents.length * 8);
  const drowsinessScore = Math.min(
    100,
    Math.round(perclosComponent + eyeEventComponent + yawnComponent + headComponent)
  );

  const sessionReasons: string[] = [];
  if (perclos >= config.perclosDrowsyThreshold || maxRollingPerclos >= config.perclosDrowsyThreshold) {
    sessionReasons.push(
      `PERCLOS mencapai puncak ${maxRollingPerclos.toFixed(1)}% (rata-rata ${perclos.toFixed(1)}%, melebihi batas ${config.perclosDrowsyThreshold}%)`
    );
  } else if (perclos >= config.perclosWarningThreshold) {
    sessionReasons.push(
      `PERCLOS menunjukkan peningkatan (${perclos.toFixed(1)}% ≥ ${config.perclosWarningThreshold}%)`
    );
  }
  if (eyeClosureEvents.length > 0) {
    sessionReasons.push(
      `Terdeteksi ${eyeClosureEvents.length} episode penutupan mata berkepanjangan (total ${totalEyeClosedDurationSec.toFixed(1)}s)`
    );
  }
  if (yawnEvents.length > 0) {
    sessionReasons.push(
      `Terdeteksi ${yawnEvents.length} indikasi menguap (total ${totalYawnDurationSec.toFixed(1)}s)`
    );
  }
  if (headDroopEvents.length > 0) {
    sessionReasons.push(
      `Terdeteksi ${headDroopEvents.length} kejadian kepala menunduk berkepanjangan`
    );
  }

  let vigilanceStatus: VigilanceStatus = 'NORMAL';
  let drowsinessLevel: DrowsinessLevel = 'Normal';
  let recommendation =
    'Kondisi pengguna terpantau normal. Tidak ditemukan pola indikasi kantuk yang signifikan selama periode pemantauan.';

  if (faceDetectedFrames === 0) {
    vigilanceStatus = 'NO_FACE';
    drowsinessLevel = 'Normal';
    sessionReasons.push('Wajah tidak terdeteksi pada seluruh frame video.');
    recommendation =
      'Wajah subjek tidak terdeteksi. Pastikan posisi kamera menghadap wajah dengan pencahayaan memadai lalu ulangi analisis.';
  } else if (
    drowsyAlertCount > 0 ||
    drowsinessScore >= 55 ||
    (eyeClosureEvents.length >= 2 &&
      (perclos >= config.perclosWarningThreshold || yawnEvents.length >= 1)) ||
    perclos >= config.perclosDrowsyThreshold
  ) {
    vigilanceStatus = 'DROWSINESS_DETECTED';
    drowsinessLevel = 'Drowsiness Detected';
    recommendation =
      'PERHATIAN! Sistem mendeteksi indikasi kantuk kuat berdasarkan kombinasi penutupan mata berkepanjangan, PERCLOS, dan indikator pendukung lainnya. Segera hentikan aktivitas berisiko dan beristirahat minimal 15–30 menit di tempat yang aman.';
  } else if (
    warningAlertCount > 0 ||
    drowsinessScore >= 20 ||
    eyeClosureEvents.length >= 1 ||
    yawnEvents.length >= 2 ||
    headDroopEvents.length >= 1
  ) {
    vigilanceStatus = 'WARNING';
    drowsinessLevel = 'Warning';
    recommendation =
      'Peringatan: Terdapat indikasi awal kantuk (peningkatan durasi penutupan mata, menguap berulang, atau kepala menunduk). Disarankan segera mengambil jeda istirahat singkat, minum air, atau peregangan.';
  } else {
    sessionReasons.push('Seluruh indikator EAR, MAR, PERCLOS, dan Head Pose berada dalam rentang normal.');
  }

  const nowIso = meta.analyzedAt ?? new Date().toISOString();
  const summary: AnalysisSummary = {
    sessionId,
    profileId: meta.profileId ?? 'default',
    detectionMethod: meta.detectionMethod ?? 'upload_video',
    startedAt: meta.startedAt ?? nowIso,
    endedAt: meta.endedAt ?? nowIso,
    videoName: meta.videoName,
    videoSizeBytes: meta.videoSizeBytes,
    videoWidth: meta.videoWidth,
    videoHeight: meta.videoHeight,
    videoDuration: Number(meta.videoDuration.toFixed(2)),
    processingFps: Number((meta.processingFps ?? config.sampleFps).toFixed(1)),
    processingTimeSec: Number((meta.processingTimeSec ?? 0).toFixed(2)),
    analyzedAt: nowIso,
    totalFramesAnalyzed: totalFrames,
    faceDetectedFrames,
    faceDetectionRate: Number(faceDetectionRate.toFixed(1)),
    avgEar: Number(avgEar.toFixed(3)),
    minEar: minEar === Infinity ? 0 : Number(minEar.toFixed(3)),
    maxEar: Number(maxEar.toFixed(3)),
    avgMar: Number(avgMar.toFixed(3)),
    minMar: minMar === Infinity ? 0 : Number(minMar.toFixed(3)),
    maxMar: Number(maxMar.toFixed(3)),
    perclos: Number(perclos.toFixed(1)),
    avgRollingPerclos: Number(avgRollingPerclos.toFixed(1)),
    maxRollingPerclos: Number(maxRollingPerclos.toFixed(1)),
    avgPitch: faceDetectedFrames > 0 ? Number((pitchSum / faceDetectedFrames).toFixed(1)) : 0,
    avgYaw: faceDetectedFrames > 0 ? Number((yawSum / faceDetectedFrames).toFixed(1)) : 0,
    avgRoll: faceDetectedFrames > 0 ? Number((rollSum / faceDetectedFrames).toFixed(1)) : 0,
    headDroopEventCount: headDroopEvents.length,
    totalEyeClosedDurationSec: Number(totalEyeClosedDurationSec.toFixed(2)),
    totalYawnDurationSec: Number(totalYawnDurationSec.toFixed(2)),
    eyeClosureEventCount: eyeClosureEvents.length,
    yawnEventCount: yawnEvents.length,
    combinedEventCount,
    totalDrowsyEvents: events.length,
    blinkEstimateCount: normalBlinks.length,
    blinksPerMinute,
    avgBlinkDurationSec,
    totalAlerts: alerts.length,
    warningAlertCount,
    drowsyAlertCount,
    drowsinessScore,
    vigilanceStatus,
    drowsinessLevel,
    classificationReasons: sessionReasons,
    recommendation,
    statusDistribution,
  };

  return { frames, blinks, events, alerts, summary };
}

export function formatTimeSec(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
