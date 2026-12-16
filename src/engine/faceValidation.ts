import type {
  FaceValidationIssueCode,
  FaceValidationStatus,
  Point2D,
} from '../types/analysis';

const ISSUE_MESSAGES: Record<FaceValidationIssueCode, string> = {
  no_face: 'Wajah tidak terdeteksi — posisikan wajah menghadap kamera.',
  multiple_faces: 'Terdeteksi lebih dari satu wajah — fokuskan hanya satu subjek utama.',
  too_far: 'Wajah terlalu jauh dari kamera — dekatkan posisi wajah.',
  too_close: 'Wajah terlalu dekat dengan kamera — beri jarak sedikit.',
  partially_occluded: 'Sebagian wajah keluar area frame atau tertutup.',
  too_dark: 'Pencahayaan terlalu gelap — tambahkan cahaya pada area wajah.',
  blurry: 'Gambar kamera tampak buram / tidak fokus.',
  fast_motion: 'Gerakan kepala terlalu cepat — jaga posisi tetap stabil.',
  unstable_landmarks: 'Deteksi landmark wajah kurang stabil — perbaiki pencahayaan/posisi.',
};

export interface FaceValidationContext {
  prevCenter: Point2D | null;
  prevEar: number | null;
}

/**
 * Mengukur kecerahan rata-rata (luminance) dan ketajaman (variansi Laplacian ringan)
 * pada region wajah secara cepat (downsampled) agar tidak membebani CPU/UI thread.
 */
function inspectImageQuality(
  ctx: CanvasRenderingContext2D | null,
  width: number,
  height: number,
  bounds?: { minX: number; minY: number; maxX: number; maxY: number }
): { brightness: number; sharpness: number } {
  if (!ctx || width <= 0 || height <= 0) {
    return { brightness: 128, sharpness: 120 };
  }

  try {
    const rx = bounds ? Math.max(0, Math.floor(bounds.minX * width)) : Math.floor(width * 0.25);
    const ry = bounds ? Math.max(0, Math.floor(bounds.minY * height)) : Math.floor(height * 0.2);
    const rw = bounds
      ? Math.max(16, Math.min(width - rx, Math.floor((bounds.maxX - bounds.minX) * width)))
      : Math.max(16, Math.floor(width * 0.5));
    const rh = bounds
      ? Math.max(16, Math.min(height - ry, Math.floor((bounds.maxY - bounds.minY) * height)))
      : Math.max(16, Math.floor(height * 0.6));

    const img = ctx.getImageData(rx, ry, rw, rh);
    const data = img.data;
    const step = Math.max(2, Math.floor(Math.min(rw, rh) / 28));

    let lumSum = 0;
    let count = 0;
    let lapSum = 0;
    let lapSqSum = 0;
    let lapCount = 0;

    const getGray = (x: number, y: number) => {
      const idx = (y * rw + x) * 4;
      return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    };

    for (let y = step; y < rh - step; y += step) {
      for (let x = step; x < rw - step; x += step) {
        const c = getGray(x, y);
        lumSum += c;
        count += 1;

        const lap =
          getGray(x - step, y) +
          getGray(x + step, y) +
          getGray(x, y - step) +
          getGray(x, y + step) -
          4 * c;
        lapSum += lap;
        lapSqSum += lap * lap;
        lapCount += 1;
      }
    }

    const brightness = count > 0 ? lumSum / count : 128;
    const meanLap = lapCount > 0 ? lapSum / lapCount : 0;
    const sharpness = lapCount > 0 ? Math.max(0, lapSqSum / lapCount - meanLap * meanLap) : 120;

    return {
      brightness: Number(brightness.toFixed(1)),
      sharpness: Number(sharpness.toFixed(1)),
    };
  } catch {
    return { brightness: 128, sharpness: 120 };
  }
}

/**
 * Validasi kondisi wajah secara menyeluruh (9 kondisi Section K):
 * no_face, multiple_faces, too_far, too_close, partially_occluded,
 * too_dark, blurry, fast_motion, unstable_landmarks.
 */
export function validateFaceCondition(params: {
  faceCount: number;
  bounds?: { minX: number; minY: number; maxX: number; maxY: number };
  rawEar: number;
  ctx?: CanvasRenderingContext2D | null;
  width: number;
  height: number;
  validationCtx: FaceValidationContext;
  checkImageQuality?: boolean;
}): FaceValidationStatus {
  const {
    faceCount,
    bounds,
    rawEar,
    ctx,
    width,
    height,
    validationCtx,
    checkImageQuality = true,
  } = params;

  const issues: FaceValidationIssueCode[] = [];
  let brightness = 128;
  let sharpness = 140;

  if (checkImageQuality && ctx) {
    const quality = inspectImageQuality(ctx, width, height, bounds);
    brightness = quality.brightness;
    sharpness = quality.sharpness;
  }

  if (faceCount === 0 || !bounds) {
    issues.push('no_face');
    if (brightness < 42) issues.push('too_dark');
    validationCtx.prevCenter = null;
    validationCtx.prevEar = null;
    return {
      isValid: false,
      faceCount: 0,
      issues,
      primaryMessage: ISSUE_MESSAGES.no_face,
      brightness,
      sharpness,
      faceSizeRatio: 0,
    };
  }

  if (faceCount > 1) {
    issues.push('multiple_faces');
  }

  const faceW = Math.max(0, bounds.maxX - bounds.minX);
  const faceH = Math.max(0, bounds.maxY - bounds.minY);
  const faceSizeRatio = Number(Math.max(faceW, faceH).toFixed(3));

  if (faceW < 0.11 && faceH < 0.15) {
    issues.push('too_far');
  } else if (faceW > 0.78 || faceH > 0.88) {
    issues.push('too_close');
  }

  if (
    bounds.minX < 0.015 ||
    bounds.minY < 0.015 ||
    bounds.maxX > 0.985 ||
    bounds.maxY > 0.985
  ) {
    issues.push('partially_occluded');
  }

  if (brightness < 45) {
    issues.push('too_dark');
  }
  if (sharpness < 18) {
    issues.push('blurry');
  }

  const center: Point2D = {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
  };

  if (validationCtx.prevCenter) {
    const moveDist = Math.hypot(
      center.x - validationCtx.prevCenter.x,
      center.y - validationCtx.prevCenter.y
    );
    if (moveDist > 0.085) {
      issues.push('fast_motion');
    }
  }

  if (validationCtx.prevEar !== null && Math.abs(rawEar - validationCtx.prevEar) > 0.24) {
    issues.push('unstable_landmarks');
  }

  validationCtx.prevCenter = center;
  validationCtx.prevEar = rawEar;

  return {
    isValid: issues.length === 0,
    faceCount,
    issues,
    primaryMessage:
      issues.length > 0
        ? ISSUE_MESSAGES[issues[0]]
        : 'Kondisi wajah valid dan optimal untuk deteksi.',
    brightness,
    sharpness,
    faceSizeRatio,
  };
}

export function getValidationIssueMessage(code: FaceValidationIssueCode): string {
  return ISSUE_MESSAGES[code];
}
