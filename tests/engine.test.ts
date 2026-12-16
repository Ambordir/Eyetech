import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateBothEyesEAR,
  calculateMAR,
  classifyVigilanceState,
  computeCalibratedThresholds,
  evaluateFramesAndSummarize,
  LANDMARK_INDICES,
} from '../src/engine/earMarMath';
import { classifyHeadDirection, estimateHeadPose } from '../src/engine/headPose';
import { validateFaceCondition } from '../src/engine/faceValidation';
import { computeEvaluationMetrics } from '../src/engine/evaluationMetrics';
import { downsampleFramesEvenly } from '../src/services/api';
import {
  DEFAULT_ANALYSIS_CONFIG,
  type FrameMetric,
} from '../src/types/analysis';

function makeBaseFrame(
  idx: number,
  timestamp: number,
  overrides: Partial<FrameMetric> = {}
): FrameMetric {
  return {
    frameIndex: idx,
    timestamp,
    faceDetected: true,
    faceCount: 1,
    leftEar: 0.30,
    rightEar: 0.30,
    rawEar: 0.30,
    ear: 0.30,
    rawMar: 0.14,
    mar: 0.14,
    rollingPerclos: 0,
    headPose: {
      pitch: 0,
      yaw: 0,
      roll: 0,
      direction: 'Lurus',
      isDrooping: false,
    },
    isEyeClosed: false,
    isMouthOpen: false,
    isDrowsyEyeEvent: false,
    isYawnEvent: false,
    isHeadDroopEvent: false,
    eyeClosedDurationSec: 0,
    vigilanceStatus: 'NORMAL',
    classificationReasons: [],
    status: 'normal',
    ...overrides,
  };
}

test('calculateBothEyesEAR & calculateMAR menghitung rasio geometris dengan tepat', () => {
  const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));

  const setEye = (
    indices: readonly [number, number, number, number, number, number],
    cx: number,
    cy: number,
    halfW: number,
    halfH: number
  ) => {
    const [p1, p2, p3, p4, p5, p6] = indices;
    landmarks[p1] = { x: cx - halfW, y: cy };
    landmarks[p4] = { x: cx + halfW, y: cy };
    landmarks[p2] = { x: cx - halfW * 0.4, y: cy - halfH };
    landmarks[p6] = { x: cx - halfW * 0.4, y: cy + halfH };
    landmarks[p3] = { x: cx + halfW * 0.4, y: cy - halfH };
    landmarks[p5] = { x: cx + halfW * 0.4, y: cy + halfH };
  };

  setEye(LANDMARK_INDICES.RIGHT_EYE_EAR, 0.4, 0.4, 0.05, 0.015);
  setEye(LANDMARK_INDICES.LEFT_EYE_EAR, 0.6, 0.4, 0.05, 0.015);
  const ear = calculateBothEyesEAR(landmarks, 1000, 1000);
  // (30 + 30) / (2 * 100) = 0.30
  assert.equal(ear.avgEar, 0.3);
  assert.equal(ear.leftEar, 0.3);
  assert.equal(ear.rightEar, 0.3);

  const [m1, m2, m3, m4, m5, m6, m7, m8] = LANDMARK_INDICES.MOUTH_MAR;
  landmarks[m1] = { x: 0.44, y: 0.65 };
  landmarks[m5] = { x: 0.56, y: 0.65 }; // width = 120px
  landmarks[m2] = { x: 0.47, y: 0.61 };
  landmarks[m8] = { x: 0.47, y: 0.69 }; // v1 = 80px
  landmarks[m3] = { x: 0.50, y: 0.60 };
  landmarks[m7] = { x: 0.50, y: 0.70 }; // v2 = 100px
  landmarks[m4] = { x: 0.53, y: 0.61 };
  landmarks[m6] = { x: 0.53, y: 0.69 }; // v3 = 80px
  const mar = calculateMAR(landmarks, 1000, 1000);
  // (80 + 100 + 80) / (2 * 120) = 260 / 240 = 1.0833
  assert.equal(mar, 1.0833);
});

test('computeCalibratedThresholds menghitung ambang EAR dan MAR dari baseline subjek', () => {
  const res = computeCalibratedThresholds(0.32, 0.12, 0.16);
  // 0.12 + 0.38 * 0.20 = 0.196 -> 0.20; MAR: 0.16 + 0.44 = 0.60
  assert.equal(res.calibratedEarThreshold, 0.2);
  assert.equal(res.calibratedMarThreshold, 0.6);

  const clamped = computeCalibratedThresholds(0.18, 0.08, 0.01);
  assert.ok(clamped.calibratedEarThreshold >= 0.14);
  assert.ok(clamped.calibratedMarThreshold >= 0.45);
});

test('classifyVigilanceState mengabaikan NO_FACE & membedakan kedipan normal vs kantuk multi-indikator', () => {
  const noFace = classifyVigilanceState({
    faceDetected: false,
    eyeClosedDurationSec: 5,
    rollingPerclos: 80,
    yawnCountRecent: 3,
    isCurrentlyYawning: true,
    headDroopDurationSec: 4,
    prolongedEyeEventsCount: 3,
    config: DEFAULT_ANALYSIS_CONFIG,
  });
  assert.equal(noFace.status, 'NO_FACE');

  const singleBlink = classifyVigilanceState({
    faceDetected: true,
    eyeClosedDurationSec: 0.2,
    rollingPerclos: 5,
    yawnCountRecent: 0,
    isCurrentlyYawning: false,
    headDroopDurationSec: 0,
    prolongedEyeEventsCount: 0,
    config: DEFAULT_ANALYSIS_CONFIG,
  });
  assert.equal(singleBlink.status, 'NORMAL');

  const drowsy = classifyVigilanceState({
    faceDetected: true,
    eyeClosedDurationSec: 2.2,
    rollingPerclos: 34,
    yawnCountRecent: 2,
    isCurrentlyYawning: true,
    headDroopDurationSec: 2.5,
    prolongedEyeEventsCount: 2,
    config: DEFAULT_ANALYSIS_CONFIG,
  });
  assert.equal(drowsy.status, 'DROWSINESS_DETECTED');
});

test('evaluateFramesAndSummarize menghitung PERCLOS tanpa bias NO_FACE, membedakan kedip vs microsleep, & memetakan snapshot', () => {
  const frames: FrameMetric[] = [];
  // 0..1.9s (20 frame): normal terbuka
  for (let i = 0; i < 20; i++) {
    frames.push(makeBaseFrame(i, Number((i * 0.1).toFixed(2))));
  }
  // 2.0..2.2s (3 frame): kedipan normal (0.3s)
  for (let i = 20; i < 23; i++) {
    frames.push(makeBaseFrame(i, Number((i * 0.1).toFixed(2)), { rawEar: 0.12, ear: 0.12 }));
  }
  // 2.3..3.9s (17 frame): terbuka
  for (let i = 23; i < 40; i++) {
    frames.push(makeBaseFrame(i, Number((i * 0.1).toFixed(2))));
  }
  // 4.0..4.9s (10 frame): NO_FACE -> tidak boleh masuk denominator PERCLOS!
  for (let i = 40; i < 50; i++) {
    frames.push(
      makeBaseFrame(i, Number((i * 0.1).toFixed(2)), {
        faceDetected: false,
        rawEar: 0,
        ear: 0,
      })
    );
  }
  // 5.0..7.4s (25 frame): mata tertutup lama (2.5s) + menunduk + menguap
  for (let i = 50; i < 75; i++) {
    frames.push(
      makeBaseFrame(i, Number((i * 0.1).toFixed(2)), {
        rawEar: 0.11,
        ear: 0.11,
        rawMar: 0.82,
        mar: 0.82,
        headPose: {
          pitch: 24,
          yaw: 0,
          roll: 0,
          direction: 'Menunduk',
          isDrooping: true,
        },
      })
    );
  }

  const snapshots = new Map<string, string>();
  snapshots.set('eye-5.05', 'data:image/jpeg;base64,EYE_SNAP');
  snapshots.set('yawn-5.05', 'data:image/jpeg;base64,YAWN_SNAP');

  const cfg = { ...DEFAULT_ANALYSIS_CONFIG, smoothingAlpha: 0.95 };
  const out = evaluateFramesAndSummarize(
    frames,
    cfg,
    {
      sessionId: 'TEST-001',
      profileId: 'driver-a',
      videoName: 'uji.mp4',
      videoSizeBytes: 1024,
      videoWidth: 640,
      videoHeight: 360,
      videoDuration: 7.5,
    },
    snapshots
  );

  assert.equal(out.summary.profileId, 'driver-a');
  assert.equal(out.summary.totalFramesAnalyzed, 75);
  assert.equal(out.summary.faceDetectedFrames, 65);
  assert.equal(out.summary.blinkEstimateCount, 1);
  assert.equal(out.summary.eyeClosureEventCount, 1);
  assert.equal(out.summary.yawnEventCount, 1);
  assert.equal(out.summary.headDroopEventCount, 1);
  assert.equal(out.summary.vigilanceStatus, 'DROWSINESS_DETECTED');
  // PERCLOS = 28 closed / 65 face-detected (~43.1%), bukan / 75
  assert.ok(out.summary.perclos > 40 && out.summary.perclos < 46);

  const eyeEv = out.events.find((e) => e.type === 'eye_closure');
  const yawnEv = out.events.find((e) => e.type === 'yawn');
  assert.equal(eyeEv?.snapshotDataUrl, 'data:image/jpeg;base64,EYE_SNAP');
  assert.equal(yawnEv?.snapshotDataUrl, 'data:image/jpeg;base64,YAWN_SNAP');
});

test('headPose mendeteksi arah kepala & mengaplikasikan baselinePitch', () => {
  assert.deepEqual(classifyHeadDirection(20, 0, 0, 18), {
    direction: 'Menunduk',
    isDrooping: true,
  });
  assert.deepEqual(classifyHeadDirection(0, -22, 0, 18), {
    direction: 'Menoleh Kiri',
    isDrooping: false,
  });

  // Matriks rotasi pitch ~25 derajat (tanpa invert -> setelah invert menjadi +25 menunduk)
  const rad = (-25 * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const matrix = {
    rows: 4,
    columns: 4,
    data: [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1],
  };
  const poseNoCal = estimateHeadPose([], matrix, 0, 18);
  assert.equal(poseNoCal.pitch, 25);
  assert.equal(poseNoCal.isDrooping, true);

  const poseWithBaseline = estimateHeadPose([], matrix, 10, 18);
  assert.equal(poseWithBaseline.pitch, 15);
  assert.equal(poseWithBaseline.isDrooping, false);
});

test('validateFaceCondition mendeteksi kondisi tidak valid (no_face, multi_faces, too_far, too_close, fast_motion)', () => {
  const ctx = { prevCenter: null, prevEar: null };
  const noFace = validateFaceCondition({
    faceCount: 0,
    rawEar: 0,
    width: 640,
    height: 360,
    validationCtx: ctx,
    checkImageQuality: false,
  });
  assert.equal(noFace.isValid, false);
  assert.ok(noFace.issues.includes('no_face'));

  const multi = validateFaceCondition({
    faceCount: 2,
    bounds: { minX: 0.3, minY: 0.2, maxX: 0.6, maxY: 0.7 },
    rawEar: 0.3,
    width: 640,
    height: 360,
    validationCtx: ctx,
    checkImageQuality: false,
  });
  assert.ok(multi.issues.includes('multiple_faces'));

  const fastMove = validateFaceCondition({
    faceCount: 1,
    bounds: { minX: 0.6, minY: 0.2, maxX: 0.9, maxY: 0.7 },
    rawEar: 0.3,
    width: 640,
    height: 360,
    validationCtx: ctx,
    checkImageQuality: false,
  });
  assert.ok(fastMove.issues.includes('fast_motion'));
});

test('computeEvaluationMetrics menghitung confusion matrix, accuracy, precision, recall, & F1 secara akurat', () => {
  const metrics = computeEvaluationMetrics([
    {
      id: '1',
      label: 'A',
      condition: 'Pencahayaan Terang',
      groundTruth: 'drowsy',
      predicted: 'drowsy',
      fps: 20,
      processingTimeMs: 50,
      faceDetectionRate: 100,
      createdAt: '',
    },
    {
      id: '2',
      label: 'B',
      condition: 'Pencahayaan Redup',
      groundTruth: 'normal',
      predicted: 'normal',
      fps: 18,
      processingTimeMs: 55,
      faceDetectionRate: 96,
      createdAt: '',
    },
    {
      id: '3',
      label: 'C',
      condition: 'Pengguna Berkacamata',
      groundTruth: 'drowsy',
      predicted: 'normal',
      fps: 16,
      processingTimeMs: 60,
      faceDetectionRate: 92,
      createdAt: '',
    },
    {
      id: '4',
      label: 'D',
      condition: 'Umum',
      groundTruth: 'normal',
      predicted: 'drowsy',
      fps: 14,
      processingTimeMs: 65,
      faceDetectionRate: 100,
      createdAt: '',
    },
  ]);

  assert.equal(metrics.tp, 1);
  assert.equal(metrics.tn, 1);
  assert.equal(metrics.fp, 1);
  assert.equal(metrics.fn, 1);
  assert.equal(metrics.accuracy, 50);
  assert.equal(metrics.precision, 50);
  assert.equal(metrics.recall, 50);
  assert.equal(metrics.f1Score, 50);
  assert.equal(metrics.avgFps, 17);
});

test('downsampleFramesEvenly menjaga cakupan seluruh durasi sesi saat fallback offline', () => {
  const frames = Array.from({ length: 1000 }, (_, i) => ({ idx: i }));
  const sampled = downsampleFramesEvenly(frames, 200);
  assert.ok(sampled.length <= 200 && sampled.length >= 190);
  assert.equal(sampled[0].idx, 0);
  assert.ok(sampled[sampled.length - 1].idx >= 990);
});
