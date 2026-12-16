import type { HeadDirection, HeadPoseAngles } from '../types/analysis';

interface NormalizedLandmarkLike {
  x: number;
  y: number;
  z?: number;
}

interface MatrixLike {
  rows: number;
  columns: number;
  data: number[] | Float32Array;
}

export const NEUTRAL_HEAD_POSE: HeadPoseAngles = {
  pitch: 0,
  yaw: 0,
  roll: 0,
  direction: 'Lurus',
  isDrooping: false,
};

const RAD_TO_DEG = 180 / Math.PI;

export function classifyHeadDirection(
  pitch: number,
  yaw: number,
  roll: number,
  pitchThresholdDeg = 18
): { direction: HeadDirection; isDrooping: boolean } {
  const isDrooping = pitch >= pitchThresholdDeg;

  if (isDrooping) {
    return { direction: 'Menunduk', isDrooping: true };
  }
  if (pitch <= -16) {
    return { direction: 'Mendongak', isDrooping: false };
  }
  if (yaw >= 18) {
    return { direction: 'Menoleh Kanan', isDrooping: false };
  }
  if (yaw <= -18) {
    return { direction: 'Menoleh Kiri', isDrooping: false };
  }
  if (roll >= 16) {
    return { direction: 'Miring Kanan', isDrooping: false };
  }
  if (roll <= -16) {
    return { direction: 'Miring Kiri', isDrooping: false };
  }
  return { direction: 'Lurus', isDrooping: false };
}

/**
 * Mengestimasi Pitch, Yaw, Roll dari 4x4 Facial Transformation Matrix
 * yang dihasilkan MediaPipe Face Landmarker (berbasis canonical 3D face model,
 * setara dengan solvePnP pada OpenCV).
 * Jika matriks tidak tersedia, menggunakan estimasi geometris landmark 3D.
 */
export function estimateHeadPose(
  landmarks: NormalizedLandmarkLike[],
  transformationMatrix?: MatrixLike | null,
  baselinePitch = 0,
  pitchThresholdDeg = 18
): HeadPoseAngles {
  let pitch = 0;
  let yaw = 0;
  let roll = 0;

  if (transformationMatrix && transformationMatrix.data && transformationMatrix.data.length >= 16) {
    // MediaPipe FaceLandmarker outputs column-major or row-major 4x4 matrix.
    // Standard MediaPipe tasks-vision matrix is row-major:
    // [ r00 r01 r02 tx ]
    // [ r10 r11 r12 ty ]
    // [ r20 r21 r22 tz ]
    const m = transformationMatrix.data;
    const r00 = m[0];
    const r01 = m[1];
    const r02 = m[2];
    const r10 = m[4];
    const r11 = m[5];
    const r12 = m[6];
    const r20 = m[8];
    const r21 = m[9];
    const r22 = m[10];

    const sy = Math.hypot(r00, r10);
    const singular = sy < 1e-6;

    if (!singular) {
      pitch = Math.atan2(r21, r22) * RAD_TO_DEG;
      yaw = Math.atan2(-r20, sy) * RAD_TO_DEG;
      roll = Math.atan2(r10, r00) * RAD_TO_DEG;
    } else {
      pitch = Math.atan2(-r12, r11) * RAD_TO_DEG;
      yaw = Math.atan2(-r20, sy) * RAD_TO_DEG;
      roll = 0;
    }

    // Normalisasi tanda: +pitch berarti kepala menunduk (nodding down)
    // Dalam koordinat kamera MediaPipe (+Y ke atas / -Z ke kamera), invert pitch agar + = menunduk
    pitch = -pitch;
    void r01;
    void r02;
  } else if (landmarks.length >= 400) {
    // Estimasi geometris berbasis landmark kunci: hidung(1), dagu(152), mata kiri(263), mata kanan(33), dahi(10)
    const nose = landmarks[1];
    const chin = landmarks[152];
    const forehead = landmarks[10];
    const rightEye = landmarks[33];
    const leftEye = landmarks[263];

    if (nose && chin && forehead && rightEye && leftEye) {
      const eyeMidX = (leftEye.x + rightEye.x) / 2;
      const eyeMidY = (leftEye.y + rightEye.y) / 2;
      const eyeDist = Math.max(1e-4, Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y));

      // Roll: sudut kemiringan garis kedua mata
      roll = Math.atan2(leftEye.y - rightEye.y, leftEye.x - rightEye.x) * RAD_TO_DEG;

      // Yaw: pergeseran horizontal hidung terhadap titik tengah mata
      yaw = ((nose.x - eyeMidX) / eyeDist) * 70;

      // Pitch: rasio posisi vertikal hidung terhadap dahi & dagu
      const faceHeight = Math.max(1e-4, chin.y - forehead.y);
      const noseRelY = (nose.y - eyeMidY) / faceHeight;
      // Normal ~0.27; menunduk -> noseRelY meningkat
      pitch = (noseRelY - 0.27) * 115;
    }
  }

  pitch = Number(Math.max(-60, Math.min(60, pitch - baselinePitch)).toFixed(1));
  yaw = Number(Math.max(-70, Math.min(70, yaw)).toFixed(1));
  roll = Number(Math.max(-60, Math.min(60, roll)).toFixed(1));

  const { direction, isDrooping } = classifyHeadDirection(
    pitch,
    yaw,
    roll,
    pitchThresholdDeg
  );

  return {
    pitch,
    yaw,
    roll,
    direction,
    isDrooping,
  };
}
