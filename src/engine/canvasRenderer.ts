import type {
  AnalysisConfig,
  FrameMetric,
  Point2D,
  VigilanceStatus,
} from '../types/analysis';

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  points: Point2D[],
  width: number,
  height: number,
  strokeStyle: string,
  fillStyle?: string,
  lineWidth = 2
) {
  if (points.length < 2) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(points[0].x * width, points[0].y * height);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x * width, points[i].y * height);
  }
  ctx.closePath();
  if (fillStyle) {
    ctx.fillStyle = fillStyle;
    ctx.fill();
  }
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();

  ctx.fillStyle = strokeStyle;
  for (const pt of points) {
    ctx.beginPath();
    ctx.arc(pt.x * width, pt.y * height, Math.max(1.5, lineWidth * 0.85), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  a: Point2D,
  b: Point2D,
  width: number,
  height: number,
  color: string,
  lineWidth = 1.5,
  dashed = false
) {
  ctx.save();
  if (dashed) ctx.setLineDash([4, 3]);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(a.x * width, a.y * height);
  ctx.lineTo(b.x * width, b.y * height);
  ctx.stroke();
  ctx.restore();
}

function drawCornerBrackets(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  width: number,
  height: number,
  color: string
) {
  const padX = (bounds.maxX - bounds.minX) * width * 0.08;
  const padY = (bounds.maxY - bounds.minY) * height * 0.08;
  const x1 = Math.max(4, bounds.minX * width - padX);
  const y1 = Math.max(4, bounds.minY * height - padY);
  const x2 = Math.min(width - 4, bounds.maxX * width + padX);
  const y2 = Math.min(height - 4, bounds.maxY * height + padY);
  const len = Math.max(14, Math.min(28, (x2 - x1) * 0.16));

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';

  ctx.beginPath();
  ctx.moveTo(x1, y1 + len);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 + len, y1);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2 - len, y1);
  ctx.lineTo(x2, y1);
  ctx.lineTo(x2, y1 + len);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x1, y2 - len);
  ctx.lineTo(x1, y2);
  ctx.lineTo(x1 + len, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2 - len, y2);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x2, y2 - len);
  ctx.stroke();
  ctx.restore();
}

export function getVigilanceMeta(status: VigilanceStatus) {
  switch (status) {
    case 'DROWSINESS_DETECTED':
      return {
        label: 'DROWSINESS DETECTED',
        shortLabel: 'Drowsiness Detected',
        color: '#f43f5e',
        bg: 'rgba(244, 63, 94, 0.24)',
      };
    case 'WARNING':
      return {
        label: 'WARNING — INDIKASI AWAL',
        shortLabel: 'Warning',
        color: '#f59e0b',
        bg: 'rgba(245, 158, 11, 0.24)',
      };
    case 'NO_FACE':
      return {
        label: 'NO FACE DETECTED',
        shortLabel: 'No Face',
        color: '#94a3b8',
        bg: 'rgba(148, 163, 184, 0.22)',
      };
    default:
      return {
        label: 'NORMAL — TERJAGA',
        shortLabel: 'Normal',
        color: '#10b981',
        bg: 'rgba(16, 185, 129, 0.22)',
      };
  }
}

export function getStatusMeta(status: FrameMetric['status']) {
  switch (status) {
    case 'drowsy_both':
      return {
        label: 'DROWSINESS DETECTED',
        shortLabel: 'Kantuk Tinggi',
        color: '#f43f5e',
        bg: 'rgba(244, 63, 94, 0.22)',
      };
    case 'eyes_closed':
      return {
        label: 'MATA TERTUTUP (EAR RENDAH)',
        shortLabel: 'Mata Tertutup',
        color: '#fb7185',
        bg: 'rgba(251, 113, 133, 0.22)',
      };
    case 'yawning':
      return {
        label: 'MENGUAP (MAR TINGGI)',
        shortLabel: 'Menguap',
        color: '#f59e0b',
        bg: 'rgba(245, 158, 11, 0.22)',
      };
    case 'no_face':
      return {
        label: 'NO FACE DETECTED',
        shortLabel: 'Tanpa Wajah',
        color: '#94a3b8',
        bg: 'rgba(148, 163, 184, 0.2)',
      };
    default:
      return {
        label: 'NORMAL / TERJAGA',
        shortLabel: 'Normal',
        color: '#10b981',
        bg: 'rgba(16, 185, 129, 0.2)',
      };
  }
}

/**
 * Menggambar overlay lengkap:
 * - Face Mesh oval + corner brackets
 * - Kontur mata & garis pengukuran vertikal/horizontal EAR
 * - Kontur mulut & garis pengukuran vertikal/horizontal MAR
 * - Sumbu orientasi Head Pose (Pitch/Yaw/Roll) pada ujung hidung
 * - HUD Telemetri real-time (EAR, MAR, PERCLOS, Head Pose, Status Kewaspadaan)
 */
export function renderDetectionOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  metric: FrameMetric | null,
  config: AnalysisConfig
) {
  if (!metric) return;

  const vigilanceMeta = getVigilanceMeta(metric.vigilanceStatus);
  const scale = Math.max(0.68, Math.min(1.35, width / 960));

  if (metric.faceDetected) {
    // 1. Face oval mesh & bounding corner brackets
    if (config.showFaceMesh && metric.faceOvalPoints) {
      drawPolygon(
        ctx,
        metric.faceOvalPoints,
        width,
        height,
        'rgba(56, 189, 248, 0.38)',
        'rgba(56, 189, 248, 0.03)',
        1.2 * scale
      );
      if (metric.headBounds) {
        drawCornerBrackets(ctx, metric.headBounds, width, height, vigilanceMeta.color);
      }
    }

    // 2. Eye contours & EAR measurement lines
    if (config.showEyeContours && metric.eyePoints) {
      const eyeStroke = metric.isEyeClosed ? '#fb7185' : '#34d399';
      const eyeFill = metric.isEyeClosed
        ? 'rgba(244, 63, 94, 0.28)'
        : 'rgba(16, 185, 129, 0.14)';
      drawPolygon(ctx, metric.eyePoints.left, width, height, eyeStroke, eyeFill, 1.8 * scale);
      drawPolygon(ctx, metric.eyePoints.right, width, height, eyeStroke, eyeFill, 1.8 * scale);

      if (config.showMeasurementLines) {
        const drawEarLines = (pts?: Point2D[]) => {
          if (!pts || pts.length < 6) return;
          // Horizontal P1-P4
          drawLine(ctx, pts[0], pts[3], width, height, '#94a3b8', 1.2 * scale, true);
          // Vertical P2-P6 and P3-P5
          drawLine(ctx, pts[1], pts[5], width, height, '#f43f5e', 1.7 * scale);
          drawLine(ctx, pts[2], pts[4], width, height, '#f43f5e', 1.7 * scale);
        };
        drawEarLines(metric.eyePoints.leftEar6);
        drawEarLines(metric.eyePoints.rightEar6);
      }
    }

    // 3. Mouth contour & MAR measurement lines
    if (config.showMouthContours && metric.mouthPoints) {
      const mouthStroke = metric.isMouthOpen ? '#f59e0b' : '#22d3ee';
      const mouthFill = metric.isMouthOpen
        ? 'rgba(245, 158, 11, 0.28)'
        : 'rgba(34, 211, 238, 0.12)';
      drawPolygon(ctx, metric.mouthPoints, width, height, mouthStroke, mouthFill, 1.8 * scale);

      if (config.showMeasurementLines && metric.mouthMar8 && metric.mouthMar8.length >= 8) {
        const m = metric.mouthMar8;
        drawLine(ctx, m[0], m[4], width, height, '#94a3b8', 1.2 * scale, true);
        drawLine(ctx, m[1], m[7], width, height, '#f59e0b', 1.6 * scale);
        drawLine(ctx, m[2], m[6], width, height, '#38bdf8', 1.9 * scale);
        drawLine(ctx, m[3], m[5], width, height, '#f59e0b', 1.6 * scale);
      }
    }

    // 4. Head Pose Direction Vector on nose tip
    if (config.showHeadPoseAxes && metric.noseTip && metric.headPose) {
      const nx = metric.noseTip.x * width;
      const ny = metric.noseTip.y * height;
      const axisLen = 46 * scale;
      const yawRad = (metric.headPose.yaw * Math.PI) / 180;
      const pitchRad = (metric.headPose.pitch * Math.PI) / 180;

      const dx = Math.sin(yawRad) * axisLen;
      const dy = Math.sin(pitchRad) * axisLen;

      ctx.save();
      ctx.strokeStyle = metric.headPose.isDrooping ? '#f43f5e' : '#a78bfa';
      ctx.lineWidth = 2.6 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(nx + dx, ny + dy);
      ctx.stroke();

      ctx.fillStyle = metric.headPose.isDrooping ? '#fb7185' : '#c4b5fd';
      ctx.beginPath();
      ctx.arc(nx + dx, ny + dy, 3.6 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 5. Broadcast-style HUD Overlay
  if (config.showHudOverlay) {
    const pad = Math.round(12 * scale);
    const boxW = Math.round(284 * scale);
    const boxH = Math.round(150 * scale);

    ctx.save();
    ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(pad, pad, boxW, boxH, 10 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.font = `700 ${Math.round(11.5 * scale)}px Inter, sans-serif`;
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('EYETECH CV TELEMETRY', pad + 12 * scale, pad + 20 * scale);

    ctx.font = `600 ${Math.round(12.2 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = metric.isEyeClosed ? '#fb7185' : '#34d399';
    ctx.fillText(
      `EAR     : ${metric.faceDetected ? metric.ear.toFixed(3) : '---'} (thr ${config.earThreshold.toFixed(2)})`,
      pad + 12 * scale,
      pad + 42 * scale
    );

    ctx.fillStyle = metric.isMouthOpen ? '#f59e0b' : '#38bdf8';
    ctx.fillText(
      `MAR     : ${metric.faceDetected ? metric.mar.toFixed(3) : '---'} (thr ${config.marThreshold.toFixed(2)})`,
      pad + 12 * scale,
      pad + 62 * scale
    );

    ctx.fillStyle =
      metric.rollingPerclos >= config.perclosDrowsyThreshold
        ? '#fb7185'
        : metric.rollingPerclos >= config.perclosWarningThreshold
          ? '#fbbf24'
          : '#e2e8f0';
    ctx.fillText(
      `PERCLOS : ${metric.faceDetected ? `${metric.rollingPerclos.toFixed(1)}%` : '---'}`,
      pad + 12 * scale,
      pad + 82 * scale
    );

    ctx.fillStyle = metric.headPose?.isDrooping ? '#fb7185' : '#c4b5fd';
    ctx.fillText(
      `POSE    : P:${metric.headPose?.pitch.toFixed(0) ?? 0}° Y:${metric.headPose?.yaw.toFixed(0) ?? 0}° R:${metric.headPose?.roll.toFixed(0) ?? 0}° (${metric.headPose?.direction ?? '-'})`,
      pad + 12 * scale,
      pad + 102 * scale
    );

    // Status pill
    ctx.fillStyle = vigilanceMeta.bg;
    ctx.beginPath();
    ctx.roundRect(pad + 10 * scale, pad + 114 * scale, boxW - 20 * scale, 26 * scale, 6 * scale);
    ctx.fill();

    ctx.font = `700 ${Math.round(11 * scale)}px Inter, sans-serif`;
    ctx.fillStyle = vigilanceMeta.color;
    ctx.fillText(`● ${vigilanceMeta.label}`, pad + 18 * scale, pad + 131 * scale);

    // Top-right timestamp badge
    const timeText = `t=${metric.timestamp.toFixed(2)}s  |  #${metric.frameIndex}`;
    ctx.font = `600 ${Math.round(11.5 * scale)}px "JetBrains Mono", monospace`;
    const textW = ctx.measureText(timeText).width;
    const badgeW = textW + 22 * scale;
    const badgeH = 28 * scale;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.beginPath();
    ctx.roundRect(width - pad - badgeW, pad, badgeW, badgeH, 8 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(timeText, width - pad - badgeW + 11 * scale, pad + 18 * scale);

    // Face Validation Warning banner at bottom if any issue
    if (metric.validation && !metric.validation.isValid) {
      const msg = `⚠ ${metric.validation.primaryMessage}`;
      ctx.font = `600 ${Math.round(11.5 * scale)}px Inter, sans-serif`;
      const mw = Math.min(width - pad * 2, ctx.measureText(msg).width + 24 * scale);
      const mh = 28 * scale;
      ctx.fillStyle = 'rgba(127, 29, 29, 0.86)';
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.55)';
      ctx.beginPath();
      ctx.roundRect((width - mw) / 2, height - pad - mh, mw, mh, 8 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fecaca';
      ctx.fillText(msg, (width - mw) / 2 + 12 * scale, height - pad - 10 * scale);
    }

    // Alert frame border
    if (metric.vigilanceStatus === 'DROWSINESS_DETECTED' || metric.vigilanceStatus === 'WARNING') {
      ctx.strokeStyle = vigilanceMeta.color;
      ctx.lineWidth = (metric.vigilanceStatus === 'DROWSINESS_DETECTED' ? 5 : 3) * scale;
      ctx.strokeRect(2, 2, width - 4, height - 4);
    }

    ctx.restore();
  }
}

/**
 * Menggambar kanvas latar belakang mode Replay Telemetri untuk sesi tersimpan
 * (Live Camera / Upload Video dari History) yang video mentahnya tidak disimpan di server.
 */
export function drawTelemetryReplayBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  metric: FrameMetric | null,
  sessionLabel: string
) {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#070d1d');
  grad.addColorStop(1, '#0f172a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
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

  if (metric?.faceDetected) {
    // Jika landmark oval tersimpan, gambar siluet kepala; jika tidak, tampilkan radar telemetri terpusat
    if (metric.faceOvalPoints && metric.faceOvalPoints.length > 2) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(metric.faceOvalPoints[0].x * w, metric.faceOvalPoints[0].y * h);
      for (let i = 1; i < metric.faceOvalPoints.length; i++) {
        ctx.lineTo(metric.faceOvalPoints[i].x * w, metric.faceOvalPoints[i].y * h);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
      ctx.fill();
      ctx.restore();
    } else {
      const cx = w * 0.56;
      const cy = h * 0.5;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * 0.12, h * 0.26, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
      ctx.textAlign = 'center';
      ctx.fillText('REPLAY DATA TELEMETRI SESI', cx, cy - 8);
      ctx.font = '400 11px Inter, sans-serif';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.6)';
      ctx.fillText('Video mentah tidak disimpan di server (privasi lokal)', cx, cy + 14);
      ctx.restore();
    }
  } else {
    ctx.save();
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
    ctx.textAlign = 'center';
    ctx.fillText('TIDAK ADA WAJAH TERDETEKSI PADA TIMESTAMP INI', w * 0.5, h * 0.52);
    ctx.restore();
  }

  ctx.save();
  ctx.font = '600 11.5px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
  ctx.fillText(`REPLAY TELEMETRI SESI — ${sessionLabel}`, 16, h - 14);
  ctx.restore();
}
