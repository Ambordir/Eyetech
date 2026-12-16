import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AnalysisResult } from '../types/analysis';
import { formatFileSize, formatTimeSec } from './earMarMath';

/**
 * Menggambar 6 grafik cetak resolusi tinggi untuk Halaman 3 Laporan PDF:
 * 1. EAR, 2. MAR, 3. PERCLOS, 4. Aktivitas Mata, 5. Riwayat Peringatan, 6. Head Pose
 */
function renderPage3ChartsImage(result: AnalysisResult): string {
  const w = 1240;
  const h = 1680;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  const frames = result.frames.filter((f) => f.faceDetected);
  const maxT = Math.max(1, result.summary.videoDuration);

  const drawLinePanel = (
    topY: number,
    panelH: number,
    title: string,
    color: string,
    yMin: number,
    yMax: number,
    getValue: (f: (typeof frames)[number]) => number,
    threshold?: { val: number; label: string; color: string },
    stepMode = false,
    extraSeries?: Array<{
      color: string;
      label: string;
      getValue: (f: (typeof frames)[number]) => number;
    }>
  ) => {
    const left = 78;
    const right = w - 28;
    const plotW = right - left;
    const plotTop = topY + 28;
    const plotBottom = topY + panelH - 30;
    const plotH = plotBottom - plotTop;
    const span = Math.max(1e-6, yMax - yMin);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText(title, left, topY + 18);

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(left, plotTop, plotW, plotH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(left, plotTop, plotW, plotH);

    // Grid Y
    ctx.font = '12px monospace';
    for (let i = 0; i <= 4; i++) {
      const val = yMin + (span * i) / 4;
      const y = plotBottom - ((val - yMin) / span) * plotH;
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.fillText(
        Math.abs(yMax) >= 10 || yMin < 0 ? `${val.toFixed(0)}` : val.toFixed(2),
        left - 54,
        y + 4
      );
    }

    // Grid X
    for (let i = 0; i <= 6; i++) {
      const tVal = (maxT * i) / 6;
      const x = left + (tVal / maxT) * plotW;
      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(x, plotTop);
      ctx.lineTo(x, plotBottom);
      ctx.stroke();
      ctx.fillStyle = '#475569';
      ctx.fillText(`${tVal.toFixed(1)}s`, x - 14, plotBottom + 18);
    }

    if (threshold) {
      const normThr = Math.max(0, Math.min(1, (threshold.val - yMin) / span));
      const thrY = plotBottom - normThr * plotH;
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.strokeStyle = threshold.color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(left, thrY);
      ctx.lineTo(right, thrY);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = threshold.color;
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(threshold.label, right - 210, Math.max(plotTop + 15, thrY - 6));
    }

    const strokeSeries = (
      seriesColor: string,
      getter: (f: (typeof frames)[number]) => number,
      widthPx = 2.4
    ) => {
      if (frames.length <= 1) return;
      ctx.strokeStyle = seriesColor;
      ctx.lineWidth = widthPx;
      ctx.beginPath();
      let prevY = plotBottom;
      frames.forEach((f, idx) => {
        const x = left + Math.min(1, f.timestamp / maxT) * plotW;
        const clamped = Math.max(yMin, Math.min(yMax, getter(f)));
        const y = plotBottom - ((clamped - yMin) / span) * plotH;
        if (idx === 0) {
          ctx.moveTo(x, y);
        } else if (stepMode) {
          ctx.lineTo(x, prevY);
          ctx.lineTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        prevY = y;
      });
      ctx.stroke();
    };

    strokeSeries(color, getValue, 2.4);
    if (extraSeries) {
      let legendX = left + 480;
      extraSeries.forEach((s) => {
        strokeSeries(s.color, s.getValue, 1.8);
        ctx.fillStyle = s.color;
        ctx.fillRect(legendX, topY + 6, 12, 12);
        ctx.fillStyle = '#334155';
        ctx.font = '12px sans-serif';
        ctx.fillText(s.label, legendX + 16, topY + 16);
        legendX += 110;
      });
    }
  };

  // 1. EAR
  drawLinePanel(
    10,
    255,
    'Grafik 1: Eye Aspect Ratio (EAR) terhadap Waktu',
    '#0284c7',
    0,
    0.45,
    (f) => f.ear,
    {
      val: result.config.earThreshold,
      label: `Threshold EAR = ${result.config.earThreshold.toFixed(2)}`,
      color: '#e11d48',
    }
  );

  // 2. MAR
  drawLinePanel(
    278,
    255,
    'Grafik 2: Mouth Aspect Ratio (MAR) terhadap Waktu',
    '#d97706',
    0,
    1.1,
    (f) => f.mar,
    {
      val: result.config.marThreshold,
      label: `Threshold MAR = ${result.config.marThreshold.toFixed(2)}`,
      color: '#b45309',
    }
  );

  // 3. PERCLOS
  drawLinePanel(
    546,
    255,
    'Grafik 3: PERCLOS Rolling Window (%) terhadap Waktu',
    '#7c3aed',
    0,
    100,
    (f) => f.rollingPerclos,
    {
      val: result.config.perclosDrowsyThreshold,
      label: `Drowsy PERCLOS = ${result.config.perclosDrowsyThreshold}%`,
      color: '#e11d48',
    }
  );

  // 4. Eye Activity (1 = Open, 0 = Closed)
  drawLinePanel(
    814,
    210,
    'Grafik 4: Aktivitas Mata (1.0 = Terbuka, 0.0 = Tertutup)',
    '#059669',
    0,
    1.0,
    (f) => (f.isEyeClosed ? 0 : 1),
    undefined,
    true
  );

  // 5. Alert History Bar Chart
  const topY = 1038;
  const panelH = 290;
  const left = 78;
  const right = w - 28;
  const plotW = right - left;
  const plotTop = topY + 28;
  const plotBottom = topY + panelH - 36;
  const plotH = plotBottom - plotTop;

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('Grafik 5: Riwayat Peringatan (Warning & Drowsiness Detected)', left, topY + 18);

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(left, plotTop, plotW, plotH);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(left, plotTop, plotW, plotH);

  const buckets = 8;
  const bSize = maxT / buckets;
  const counts = Array.from({ length: buckets }, () => ({ w: 0, d: 0 }));
  for (const a of result.alerts) {
    const idx = Math.min(buckets - 1, Math.max(0, Math.floor(a.timestampSec / bSize)));
    if (a.level === 'DROWSINESS_DETECTED') counts[idx].d += 1;
    else counts[idx].w += 1;
  }
  const maxC = Math.max(2, ...counts.map((c) => c.w + c.d));
  const barSlotW = plotW / buckets;

  counts.forEach((c, idx) => {
    const x = left + idx * barSlotW + barSlotW * 0.2;
    const bw = barSlotW * 0.6;
    const wH = (c.w / maxC) * (plotH - 16);
    const dH = (c.d / maxC) * (plotH - 16);

    if (wH > 0) {
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(x, plotBottom - wH, bw, wH);
    }
    if (dH > 0) {
      ctx.fillStyle = '#e11d48';
      ctx.fillRect(x, plotBottom - wH - dH, bw, dH);
    }

    ctx.fillStyle = '#475569';
    ctx.font = '12px monospace';
    ctx.fillText(`${(idx * bSize).toFixed(0)}-${((idx + 1) * bSize).toFixed(0)}s`, x, plotBottom + 18);
  });

  // Legend for chart 5
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(right - 290, topY + 6, 12, 12);
  ctx.fillStyle = '#334155';
  ctx.font = '12px sans-serif';
  ctx.fillText('Warning', right - 272, topY + 16);
  ctx.fillStyle = '#e11d48';
  ctx.fillRect(right - 190, topY + 6, 12, 12);
  ctx.fillStyle = '#334155';
  ctx.fillText('Drowsiness Detected', right - 172, topY + 16);

  // 6. Head Pose Chart (Pitch, Yaw, Roll)
  drawLinePanel(
    1345,
    315,
    'Grafik 6: Head Pose Estimation (Pitch, Yaw, Roll dalam Derajat)',
    '#e11d48',
    -45,
    45,
    (f) => f.headPose.pitch,
    {
      val: result.config.headPitchThresholdDeg,
      label: `Menunduk ≥ +${result.config.headPitchThresholdDeg}°`,
      color: '#e11d48',
    },
    false,
    [
      { color: '#0284c7', label: 'Yaw', getValue: (f) => f.headPose.yaw },
      { color: '#7c3aed', label: 'Roll', getValue: (f) => f.headPose.roll },
    ]
  );

  return canvas.toDataURL('image/png');
}

function drawPageHeader(doc: jsPDF, pageTitle: string, sessionId: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setFillColor(6, 182, 212);
  doc.rect(0, 24, pageWidth, 1.2, 'F');

  doc.setTextColor(34, 211, 238);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('EyeTech', margin, 11);

  doc.setTextColor(241, 245, 249);
  doc.setFontSize(10);
  doc.text(pageTitle, margin + 26, 11);

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    'Sistem Deteksi Indikasi Kantuk Berbasis Computer Vision (EAR, MAR, PERCLOS & Head Pose)',
    margin,
    18.5
  );
  doc.text(`Session ID: ${sessionId}`, pageWidth - margin, 18.5, { align: 'right' });
}

/**
 * Membangun dokumen jsPDF 4 halaman sesuai spesifikasi Section I:
 * Halaman 1: Informasi Pemeriksaan
 * Halaman 2: Statistik Lengkap
 * Halaman 3: 5 Grafik Analisis (EAR, MAR, PERCLOS, Eye Activity, Alert History)
 * Halaman 4: Kesimpulan, Waktu Peringatan, Alasan Indikator, & Rekomendasi
 */
export function buildAnalysisPdfDocument(result: AnalysisResult): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageWidth - margin * 2;
  const { summary, config, alerts, events } = result;

  const startDate = new Date(summary.startedAt);
  const dateStr = startDate.toLocaleDateString('id-ID', { dateStyle: 'full' });
  const timeStr = `${startDate.toLocaleTimeString('id-ID')} – ${new Date(
    summary.endedAt
  ).toLocaleTimeString('id-ID')}`;

  // =========================================================================
  // HALAMAN 1: INFORMASI PEMERIKSAAN
  // =========================================================================
  drawPageHeader(doc, 'Halaman 1 — Informasi Pemeriksaan', summary.sessionId);

  let y = 35;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('LAPORAN HASIL PEMERIKSAAN INDIKASI KANTUK', margin, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Analisis Video Digital & Real-Time Computer Vision Menggunakan MediaPipe Face Mesh, EAR, MAR, PERCLOS, dan Head Pose Estimation.',
    margin,
    y
  );
  y += 10;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 3.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    head: [['Atribut Pemeriksaan', 'Informasi']],
    body: [
      ['Nama Aplikasi', 'EyeTech v2.0 (Computer Vision Drowsiness Detection)'],
      ['Session ID', summary.sessionId],
      ['Tanggal Pemeriksaan', dateStr],
      ['Waktu Pemeriksaan', timeStr],
      ['Jenis / Metode Deteksi', summary.detectionMethod.replace('_', ' ').toUpperCase()],
      ['Sumber Video / Perangkat', summary.videoName],
      ['Resolusi & Ukuran', `${summary.videoWidth}×${summary.videoHeight} px (${formatFileSize(summary.videoSizeBytes)})`],
      ['Durasi Analisis', `${summary.videoDuration.toFixed(2)} detik`],
      ['Performa Pemrosesan', `${summary.processingFps.toFixed(1)} FPS (waktu proses ${summary.processingTimeSec.toFixed(2)} dtk)`],
      ['Status Akhir Kewaspadaan', `${summary.drowsinessLevel.toUpperCase()} (Skor ${summary.drowsinessScore}/100)`],
    ],
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Konfigurasi Parameter & Ambang Batas (Threshold)', margin, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 8.5, cellPadding: 2.6, textColor: [30, 41, 59] },
    headStyles: { fillColor: [2, 132, 199], textColor: [255, 255, 255] },
    head: [['Parameter Algoritma', 'Nilai', 'Parameter Temporal & Pose', 'Nilai']],
    body: [
      ['EAR Threshold', `< ${config.earThreshold.toFixed(2)}`, 'Min. Durasi Mata Tertutup', `${config.eyeClosedMinDurationSec.toFixed(1)} detik`],
      ['MAR Threshold', `> ${config.marThreshold.toFixed(2)}`, 'Min. Durasi Menguap', `${config.yawnMinDurationSec.toFixed(1)} detik`],
      ['PERCLOS Warning / Drowsy', `${config.perclosWarningThreshold}% / ${config.perclosDrowsyThreshold}%`, 'Rolling Window PERCLOS', `${config.perclosWindowSec} detik`],
      ['Temporal Smoothing (EMA)', `α = ${config.smoothingAlpha.toFixed(2)}`, 'Head Pitch Droop Threshold', `≥ +${config.headPitchThresholdDeg}° (${config.headDroopMinDurationSec}s)`],
    ],
  });

  // =========================================================================
  // HALAMAN 2: STATISTIK LENGKAP
  // =========================================================================
  doc.addPage();
  drawPageHeader(doc, 'Halaman 2 — Statistik Hasil Analisis', summary.sessionId);

  y = 35;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Ringkasan Statistik Kuantitatif Pemeriksaan', margin, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8.8, cellPadding: 3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    head: [['Metrik Analisis', 'Nilai Terukur', 'Interpretasi']],
    body: [
      ['Total Kedipan Normal', `${summary.blinkEstimateCount} kali (${summary.blinksPerMinute} kedip/menit)`, `Rata-rata durasi kedipan: ${summary.avgBlinkDurationSec.toFixed(2)} detik`],
      ['Penutupan Mata Berkepanjangan', `${summary.eyeClosureEventCount} kejadian (total ${summary.totalEyeClosedDurationSec.toFixed(2)} dtk)`, 'Durasi penutupan mata melebihi ambang kedipan normal'],
      ['Total Indikasi Menguap (Yawning)', `${summary.yawnEventCount} kejadian (total ${summary.totalYawnDurationSec.toFixed(2)} dtk)`, 'Bukaan mulut berkelanjutan melebihi threshold MAR'],
      ['Rata-rata EAR (Min / Maks)', `${summary.avgEar.toFixed(3)} (${summary.minEar.toFixed(3)} / ${summary.maxEar.toFixed(3)})`, 'Semakin rendah EAR menandakan kelopak mata makin menutup'],
      ['Rata-rata MAR (Min / Maks)', `${summary.avgMar.toFixed(3)} (${summary.minMar.toFixed(3)} / ${summary.maxMar.toFixed(3)})`, 'Semakin tinggi MAR menandakan mulut terbuka lebar'],
      ['Rata-rata & Maksimum PERCLOS', `Rata-rata ${summary.perclos.toFixed(1)}% • Maks Rolling ${summary.maxRollingPerclos.toFixed(1)}%`, 'Persentase waktu mata tertutup (frame tanpa wajah diabaikan)'],
      ['Orientasi Kepala (Pitch / Yaw / Roll)', `${summary.avgPitch}° / ${summary.avgYaw}° / ${summary.avgRoll}°`, `Kejadian kepala menunduk lama: ${summary.headDroopEventCount} kali`],
      ['Total Peringatan Otomatis', `${summary.totalAlerts} peringatan (${summary.warningAlertCount} Warning, ${summary.drowsyAlertCount} Drowsy)`, 'Peringatan terpicu sesuai aturan multi-indikator & cooldown'],
      ['Tingkat Keberhasilan Deteksi Wajah', `${summary.faceDetectionRate}% (${summary.faceDetectedFrames}/${summary.totalFramesAnalyzed} frame)`, 'Frame tanpa wajah dikecualikan dari kalkulasi PERCLOS'],
    ],
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Distribusi Kondisi Frame & Log Kejadian Terdeteksi', margin, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { top: 30, bottom: 18, left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 8.3, cellPadding: 2.5, textColor: [30, 41, 59] },
    headStyles: { fillColor: [2, 132, 199], textColor: [255, 255, 255] },
    head: [['No', 'Jenis Kejadian', 'Waktu Mulai', 'Selesai', 'Durasi', 'Puncak', 'Tingkat']],
    body:
      events.length > 0
        ? events.map((ev, i) => [
            String(i + 1),
            ev.label,
            formatTimeSec(ev.startTime),
            formatTimeSec(ev.endTime),
            `${ev.duration.toFixed(2)}s`,
            `${ev.metricUnit} ${ev.peakValue}`,
            ev.severity,
          ])
        : [['-', 'Tidak ditemukan kejadian kantuk berkepanjangan', '-', '-', '-', '-', 'Normal']],
  });

  // =========================================================================
  // HALAMAN 3: GRAFIK ANALISIS (6 GRAFIK)
  // =========================================================================
  doc.addPage();
  drawPageHeader(doc, 'Halaman 3 — Grafik EAR, MAR, PERCLOS, Peringatan & Head Pose', summary.sessionId);

  const chartsImg = renderPage3ChartsImage(result);
  if (chartsImg) {
    doc.setDrawColor(203, 213, 225);
    doc.addImage(chartsImg, 'PNG', margin, 29, contentW, 246);
    doc.rect(margin, 29, contentW, 246);
  }

  // =========================================================================
  // HALAMAN 4: KESIMPULAN, PERINGATAN & REKOMENDASI
  // =========================================================================
  doc.addPage();
  drawPageHeader(doc, 'Halaman 4 — Kesimpulan, Indikator & Rekomendasi', summary.sessionId);

  y = 35;
  const levelColor: [number, number, number] =
    summary.vigilanceStatus === 'DROWSINESS_DETECTED'
      ? [225, 29, 72]
      : summary.vigilanceStatus === 'WARNING'
        ? [217, 119, 6]
        : [5, 150, 105];

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentW, 34, 2.5, 2.5, 'FD');
  doc.setFillColor(...levelColor);
  doc.rect(margin, y, 3.5, 34, 'F');

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('STATUS HASIL ANALISIS SISTEM', margin + 8, y + 8);

  doc.setTextColor(...levelColor);
  doc.setFontSize(16);
  doc.text(
    `${summary.drowsinessLevel.toUpperCase()}  (Skor: ${summary.drowsinessScore} / 100)`,
    margin + 8,
    y + 16
  );

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  const recLines = doc.splitTextToSize(summary.recommendation, contentW - 14);
  doc.text(recLines, margin + 8, y + 23);

  y += 42;

  // Penjelasan Indikator yang Memengaruhi Klasifikasi
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Penjelasan Indikator yang Memengaruhi Klasifikasi', margin, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  for (const reason of summary.classificationReasons) {
    const wrapped = doc.splitTextToSize(`• ${reason}`, contentW - 4);
    doc.text(wrapped, margin + 2, y);
    y += wrapped.length * 4.8 + 1.5;
  }

  y += 4;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Riwayat Waktu Terjadinya Peringatan', margin, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    margin: { top: 30, bottom: 18, left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 8.2, cellPadding: 2.4, textColor: [30, 41, 59] },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255] },
    head: [['No', 'Waktu (t)', 'Level', 'EAR / MAR / PERCLOS', 'Alasan Pemicu']],
    body:
      alerts.length > 0
        ? alerts.map((a, idx) => [
            String(idx + 1),
            formatTimeSec(a.timestampSec),
            a.level.replace('_', ' '),
            `${a.ear.toFixed(2)} / ${a.mar.toFixed(2)} / ${a.perclos.toFixed(1)}%`,
            a.reasons.join('; '),
          ])
        : [['-', '-', 'NORMAL', '-', 'Tidak ada peringatan yang terpicu pada sesi ini.']],
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Bukti Snapshot (maks 2 buah; pindah ke halaman baru jika ruang tidak cukup)
  const snaps = events.filter((e) => e.snapshotDataUrl).slice(0, 2);
  if (snaps.length > 0) {
    if (y > pageHeight - 68) {
      doc.addPage();
      drawPageHeader(doc, 'Lampiran — Bukti Visual Deteksi MediaPipe', summary.sessionId);
      y = 35;
    }
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Bukti Visual Deteksi MediaPipe Face Mesh', margin, y);
    y += 4;
    const cardW = (contentW - 6) / 2;
    const cardH = (cardW * 9) / 16;
    snaps.forEach((ev, idx) => {
      const x = margin + idx * (cardW + 6);
      if (ev.snapshotDataUrl) {
        doc.addImage(ev.snapshotDataUrl, 'JPEG', x, y, cardW, cardH);
        doc.setDrawColor(148, 163, 184);
        doc.rect(x, y, cardW, cardH);
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      doc.text(
        `${ev.label} @${formatTimeSec(ev.startTime)} (${ev.metricUnit} ${ev.peakValue})`,
        x,
        y + cardH + 4.5
      );
    });
  }

  // Footer di setiap halaman
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `EyeTech Report • Session ${summary.sessionId} • Dokumen Evaluasi Computer Vision`,
      margin,
      pageHeight - 7
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - margin, pageHeight - 7, {
      align: 'right',
    });
  }

  return doc;
}

export function buildAnalysisPdfBlobUrl(result: AnalysisResult): string {
  const doc = buildAnalysisPdfDocument(result);
  const blob = doc.output('blob');
  return URL.createObjectURL(blob);
}

export function exportAnalysisPdfReport(result: AnalysisResult): void {
  const doc = buildAnalysisPdfDocument(result);
  const safeBaseName = result.summary.sessionId.replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`Laporan_EyeTech_${safeBaseName}.pdf`);
}
