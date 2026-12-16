import type { EvaluationMetrics, EvaluationSample } from '../types/analysis';

/**
 * Menghitung metrik klasifikasi biner (Confusion Matrix, Accuracy, Precision,
 * Recall, F1-Score) serta metrik performa rata-rata dari sampel uji nyata.
 */
export function computeEvaluationMetrics(
  samples: EvaluationSample[]
): EvaluationMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let fpsSum = 0;
  let procSum = 0;
  let detSum = 0;

  for (const s of samples) {
    if (s.groundTruth === 'drowsy' && s.predicted === 'drowsy') tp += 1;
    else if (s.groundTruth === 'normal' && s.predicted === 'drowsy') fp += 1;
    else if (s.groundTruth === 'normal' && s.predicted === 'normal') tn += 1;
    else if (s.groundTruth === 'drowsy' && s.predicted === 'normal') fn += 1;

    fpsSum += s.fps;
    procSum += s.processingTimeMs;
    detSum += s.faceDetectionRate;
  }

  const total = samples.length;
  const accuracy = total > 0 ? ((tp + tn) / total) * 100 : 0;
  const precision = tp + fp > 0 ? (tp / (tp + fp)) * 100 : 0;
  const recall = tp + fn > 0 ? (tp / (tp + fn)) * 100 : 0;
  const f1Score =
    precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    tp,
    fp,
    tn,
    fn,
    total,
    accuracy: Number(accuracy.toFixed(2)),
    precision: Number(precision.toFixed(2)),
    recall: Number(recall.toFixed(2)),
    f1Score: Number(f1Score.toFixed(2)),
    avgFps: total > 0 ? Number((fpsSum / total).toFixed(1)) : 0,
    avgProcessingTimeMs: total > 0 ? Number((procSum / total).toFixed(1)) : 0,
    avgDetectionSuccessRate: total > 0 ? Number((detSum / total).toFixed(1)) : 0,
  };
}
