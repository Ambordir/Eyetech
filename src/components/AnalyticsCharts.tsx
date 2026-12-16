import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Compass,
  Eye,
  Gauge,
  RotateCcw,
  Smile,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnalysisResult } from '../types/analysis';

interface AnalyticsChartsProps {
  result: AnalysisResult;
  currentTime: number;
  onSeekTo: (timeSec: number) => void;
}

type PeriodFilter = 'all' | '15' | '30' | '60';

export const AnalyticsCharts: React.FC<AnalyticsChartsProps> = ({
  result,
  currentTime,
  onSeekTo,
}) => {
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const duration = Math.max(1, result.summary.videoDuration);

  const timeWindow = useMemo(() => {
    const frames = result.frames;
    if (period === 'all' || frames.length === 0) {
      return { minT: 0, maxT: duration };
    }
    const winSec = Number(period);
    const maxT = frames[frames.length - 1].timestamp;
    const minT = Math.max(0, maxT - winSec);
    return { minT, maxT: Math.max(minT + 1, maxT) };
  }, [result.frames, period, duration]);

  const filteredFrames = useMemo(() => {
    const frames = result.frames;
    if (period === 'all') return frames;
    return frames.filter((f) => f.timestamp >= timeWindow.minT);
  }, [result.frames, period, timeWindow.minT]);

  // Batasi jumlah titik grafik (<= 400 titik) agar rendering tetap cepat dan responsif
  const chartData = useMemo(() => {
    const step =
      filteredFrames.length > 400 ? Math.ceil(filteredFrames.length / 400) : 1;
    const out = [];
    for (let i = 0; i < filteredFrames.length; i += step) {
      const f = filteredFrames[i];
      out.push({
        time: Number(f.timestamp.toFixed(2)),
        ear: f.faceDetected ? f.ear : null,
        rawEar: f.faceDetected ? f.rawEar : null,
        mar: f.faceDetected ? f.mar : null,
        perclos: f.faceDetected ? f.rollingPerclos : null,
        eyeOpen: f.faceDetected ? (f.isEyeClosed ? 0 : 1) : null,
        pitch: f.faceDetected ? f.headPose.pitch : null,
        yaw: f.faceDetected ? f.headPose.yaw : null,
        roll: f.faceDetected ? f.headPose.roll : null,
      });
    }
    return out;
  }, [filteredFrames]);

  // Yawning Statistics (Chart 5) — ikut terfilter oleh periode aktif
  const yawnChartData = useMemo(() => {
    const yawns = result.events.filter(
      (e) =>
        e.type === 'yawn' &&
        (period === 'all' || e.endTime >= timeWindow.minT)
    );
    return yawns.map((y, idx) => ({
      label: `Menguap #${idx + 1} (${y.startTime.toFixed(1)}s)`,
      duration: y.duration,
      peakMar: y.peakValue,
      startTime: y.startTime,
    }));
  }, [result.events, period, timeWindow.minT]);

  // Alert History Chart (Chart 6) — kelompokkan alert ke bucket waktu sesuai periode aktif
  const alertChartData = useMemo(() => {
    const span = Math.max(1, timeWindow.maxT - timeWindow.minT);
    const bucketCount = Math.min(12, Math.max(4, Math.ceil(span / 5)));
    const bucketSize = span / bucketCount;
    const buckets = Array.from({ length: bucketCount }, (_, i) => {
      const bStart = timeWindow.minT + i * bucketSize;
      const bEnd = timeWindow.minT + (i + 1) * bucketSize;
      return {
        range: `${bStart.toFixed(0)}-${bEnd.toFixed(0)}s`,
        warning: 0,
        drowsy: 0,
        startTime: bStart,
      };
    });

    for (const a of result.alerts) {
      if (period !== 'all' && a.timestampSec < timeWindow.minT) continue;
      const idx = Math.min(
        bucketCount - 1,
        Math.max(0, Math.floor((a.timestampSec - timeWindow.minT) / bucketSize))
      );
      if (a.level === 'DROWSINESS_DETECTED') buckets[idx].drowsy += 1;
      else buckets[idx].warning += 1;
    }
    return buckets;
  }, [result.alerts, period, timeWindow]);

  const handleChartClick = (state: { activeLabel?: string | number } | null) => {
    if (!state || state.activeLabel === undefined) return;
    const t = Number(state.activeLabel);
    if (Number.isFinite(t)) onSeekTo(t);
  };

  const tooltipStyle = {
    backgroundColor: 'rgba(6, 11, 26, 0.94)',
    borderColor: 'rgba(56, 189, 248, 0.3)',
    borderRadius: '12px',
    fontSize: '12px',
    boxShadow: '0 14px 32px -10px rgba(0,0,0,0.75)',
  };

  return (
    <div className="space-y-5">
      {/* Toolbar: Filter Periode & Reset Grafik */}
      <div className="glass-panel rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-blue-400" />
            <span>Analitik Real-Time &amp; 7 Grafik Evaluasi</span>
          </h3>
          <p className="text-xs text-slate-400">
            Menampilkan {chartData.length} titik data teroptimasi (klik titik grafik untuk
            sinkronisasi waktu video).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-white/[0.08] text-xs">
            {(
              [
                ['all', 'Semua'],
                ['15', '15 dtk'],
                ['30', '30 dtk'],
                ['60', '60 dtk'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPeriod(val)}
                className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors ${
                  period === val
                    ? 'bg-blue-500/18 text-blue-300 border border-blue-500/30'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setPeriod('all');
              onSeekTo(0);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-blue-400" />
            <span>Reset Grafik</span>
          </button>
        </div>
      </div>

      {/* Row 1: Chart 1 (EAR) & Chart 2 (MAR) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 1. EAR Monitoring Chart */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-400" />
                <span>1. EAR Monitoring Chart</span>
              </h4>
              <p className="text-[11px] text-slate-400">
                Perubahan nilai Eye Aspect Ratio (temporal smoothed) terhadap waktu (dtk)
              </p>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30">
              Thr &lt; {result.config.earThreshold.toFixed(2)}
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                onClick={handleChartClick}
                margin={{ top: 8, right: 12, left: -12, bottom: 2 }}
              >
                <defs>
                  <linearGradient id="earG2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#22d3ee" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="time"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(v) => `${Number(v).toFixed(0)}s`}
                  stroke="#64748b"
                  fontSize={11}
                />
                <YAxis
                  domain={[0, 0.45]}
                  tickFormatter={(v) => Number(v).toFixed(2)}
                  stroke="#64748b"
                  fontSize={11}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(v) => `Waktu: ${Number(v).toFixed(2)} dtk`}
                  formatter={(v: unknown) => [
                    typeof v === 'number' ? v.toFixed(3) : '---',
                    'EAR',
                  ]}
                />
                <ReferenceLine
                  y={result.config.earThreshold}
                  stroke="#f43f5e"
                  strokeDasharray="5 5"
                  strokeWidth={1.5}
                />
                <ReferenceLine x={Number(currentTime.toFixed(2))} stroke="#38bdf8" />
                <Area
                  type="monotone"
                  dataKey="ear"
                  stroke="#22d3ee"
                  strokeWidth={2}
                  fill="url(#earG2)"
                  isAnimationActive={false}
                  connectNulls={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 2. MAR Monitoring Chart */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Smile className="w-4 h-4 text-amber-400" />
                <span>2. MAR Monitoring Chart</span>
              </h4>
              <p className="text-[11px] text-slate-400">
                Perubahan Mouth Aspect Ratio (indikasi menguap) terhadap waktu (dtk)
              </p>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Thr &gt; {result.config.marThreshold.toFixed(2)}
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                onClick={handleChartClick}
                margin={{ top: 8, right: 12, left: -12, bottom: 2 }}
              >
                <defs>
                  <linearGradient id="marG2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="time"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(v) => `${Number(v).toFixed(0)}s`}
                  stroke="#64748b"
                  fontSize={11}
                />
                <YAxis
                  domain={[0, 1.1]}
                  tickFormatter={(v) => Number(v).toFixed(2)}
                  stroke="#64748b"
                  fontSize={11}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(v) => `Waktu: ${Number(v).toFixed(2)} dtk`}
                  formatter={(v: unknown) => [
                    typeof v === 'number' ? v.toFixed(3) : '---',
                    'MAR',
                  ]}
                />
                <ReferenceLine
                  y={result.config.marThreshold}
                  stroke="#f59e0b"
                  strokeDasharray="5 5"
                  strokeWidth={1.5}
                />
                <ReferenceLine x={Number(currentTime.toFixed(2))} stroke="#38bdf8" />
                <Area
                  type="monotone"
                  dataKey="mar"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  fill="url(#marG2)"
                  isAnimationActive={false}
                  connectNulls={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Chart 3 (PERCLOS) & Chart 4 (Eye Activity) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 3. PERCLOS Chart */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Gauge className="w-4 h-4 text-violet-400" />
                <span>3. PERCLOS Chart (Rolling Window)</span>
              </h4>
              <p className="text-[11px] text-slate-400">
                Persentase kelopak mata tertutup dalam jendela {result.config.perclosWindowSec} detik (%)
              </p>
            </div>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
              Maks {result.summary.maxRollingPerclos.toFixed(1)}%
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                onClick={handleChartClick}
                margin={{ top: 8, right: 12, left: -12, bottom: 2 }}
              >
                <defs>
                  <linearGradient id="perclosG" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#a855f7" stopOpacity={0.38} />
                    <stop offset="95%" stopColor="#a855f7" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="time"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(v) => `${Number(v).toFixed(0)}s`}
                  stroke="#64748b"
                  fontSize={11}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  stroke="#64748b"
                  fontSize={11}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(v) => `Waktu: ${Number(v).toFixed(2)} dtk`}
                  formatter={(v: unknown) => [
                    typeof v === 'number' ? `${v.toFixed(1)}%` : '---',
                    'PERCLOS',
                  ]}
                />
                <ReferenceLine
                  y={result.config.perclosWarningThreshold}
                  stroke="#f59e0b"
                  strokeDasharray="4 4"
                />
                <ReferenceLine
                  y={result.config.perclosDrowsyThreshold}
                  stroke="#f43f5e"
                  strokeDasharray="4 4"
                />
                <ReferenceLine x={Number(currentTime.toFixed(2))} stroke="#38bdf8" />
                <Area
                  type="monotone"
                  dataKey="perclos"
                  stroke="#a855f7"
                  strokeWidth={2}
                  fill="url(#perclosG)"
                  isAnimationActive={false}
                  connectNulls={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. Eye Activity Chart (Open vs Closed) */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-400" />
                <span>4. Eye Activity Chart (Terbuka vs Tertutup)</span>
              </h4>
              <p className="text-[11px] text-slate-400">
                1 = Mata Terbuka • 0 = Mata Tertutup • Kedipan normal: {result.summary.blinkEstimateCount}x ({result.summary.blinksPerMinute} BPM)
              </p>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                onClick={handleChartClick}
                margin={{ top: 8, right: 12, left: -12, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="time"
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(v) => `${Number(v).toFixed(0)}s`}
                  stroke="#64748b"
                  fontSize={11}
                />
                <YAxis
                  domain={[0, 1]}
                  ticks={[0, 1]}
                  tickFormatter={(v) => (v === 1 ? 'Buka' : 'Tutup')}
                  stroke="#64748b"
                  fontSize={11}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(v) => `Waktu: ${Number(v).toFixed(2)} dtk`}
                  formatter={(v: unknown) => [
                    v === 1 ? 'Mata Terbuka' : 'Mata Tertutup',
                    'Kondisi Mata',
                  ]}
                />
                <ReferenceLine x={Number(currentTime.toFixed(2))} stroke="#38bdf8" />
                <Area
                  type="stepAfter"
                  dataKey="eyeOpen"
                  stroke="#10b981"
                  fill="rgba(16, 185, 129, 0.22)"
                  strokeWidth={2}
                  isAnimationActive={false}
                  connectNulls={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 3: Chart 5 (Yawning Statistics) & Chart 6 (Alert History) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 5. Yawning Statistics */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Smile className="w-4 h-4 text-amber-400" />
                <span>5. Yawning Statistics (Frekuensi &amp; Durasi Menguap)</span>
              </h4>
              <p className="text-[11px] text-slate-400">
                Total {result.summary.yawnEventCount} kejadian menguap • Total durasi{' '}
                {result.summary.totalYawnDurationSec.toFixed(1)} detik
              </p>
            </div>
          </div>
          <div className="h-56 w-full">
            {yawnChartData.length === 0 ? (
              <div className="h-full rounded-xl border border-dashed border-white/[0.08] flex items-center justify-center text-xs text-slate-500">
                Tidak ada kejadian menguap pada rentang waktu yang dipilih.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={yawnChartData}
                  onClick={(state) => {
                    const idx = state?.activeTooltipIndex;
                    if (typeof idx === 'number' && yawnChartData[idx]) {
                      onSeekTo(yawnChartData[idx].startTime);
                    }
                  }}
                  margin={{ top: 8, right: 12, left: -12, bottom: 2 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="label" stroke="#64748b" fontSize={10} />
                  <YAxis stroke="#64748b" fontSize={11} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar
                    dataKey="duration"
                    name="Durasi (dtk)"
                    fill="#f59e0b"
                    radius={[6, 6, 0, 0]}
                    className="cursor-pointer"
                  />
                  <Bar
                    dataKey="peakMar"
                    name="Puncak MAR"
                    fill="#38bdf8"
                    radius={[6, 6, 0, 0]}
                    className="cursor-pointer"
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* 6. Alert History Chart */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-rose-400" />
                <span>6. Alert History Chart (Distribusi Peringatan)</span>
              </h4>
              <p className="text-[11px] text-slate-400">
                Total {result.summary.totalAlerts} peringatan ({result.summary.warningAlertCount}{' '}
                Warning, {result.summary.drowsyAlertCount} Drowsiness Detected)
              </p>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={alertChartData}
                onClick={(state) => {
                  const idx = state?.activeTooltipIndex;
                  if (typeof idx === 'number' && alertChartData[idx]) {
                    onSeekTo(alertChartData[idx].startTime);
                  }
                }}
                margin={{ top: 8, right: 12, left: -12, bottom: 2 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="range" stroke="#64748b" fontSize={10} />
                <YAxis allowDecimals={false} stroke="#64748b" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar
                  dataKey="warning"
                  name="Warning"
                  stackId="a"
                  fill="#f59e0b"
                  radius={[4, 4, 0, 0]}
                  className="cursor-pointer"
                />
                <Bar
                  dataKey="drowsy"
                  name="Drowsiness Detected"
                  stackId="a"
                  fill="#f43f5e"
                  radius={[4, 4, 0, 0]}
                  className="cursor-pointer"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 4: Chart 7 (Head Pose Estimation — Pitch, Yaw, Roll) */}
      <div className="glass-panel rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <Compass className="w-4 h-4 text-violet-400" />
              <span>7. Head Pose Chart (Pitch, Yaw, dan Roll)</span>
            </h4>
            <p className="text-[11px] text-slate-400">
              Estimasi orientasi kepala dalam derajat (°) • Pitch positif &ge;{' '}
              {result.config.headPitchThresholdDeg}° menunjukkan kepala menunduk •
              Kejadian menunduk lama: {result.summary.headDroopEventCount}x
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono text-slate-400">
            <span>Avg Pitch: {result.summary.avgPitch}°</span>
            <span>Avg Yaw: {result.summary.avgYaw}°</span>
            <span>Avg Roll: {result.summary.avgRoll}°</span>
          </div>
        </div>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartData}
              onClick={handleChartClick}
              margin={{ top: 8, right: 16, left: -12, bottom: 2 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="time"
                type="number"
                domain={['dataMin', 'dataMax']}
                tickFormatter={(v) => `${Number(v).toFixed(0)}s`}
                stroke="#64748b"
                fontSize={11}
              />
              <YAxis
                domain={[-45, 45]}
                tickFormatter={(v) => `${v}°`}
                stroke="#64748b"
                fontSize={11}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={(v) => `Waktu: ${Number(v).toFixed(2)} dtk`}
                formatter={(v: unknown, name: string) => [
                  typeof v === 'number' ? `${v.toFixed(1)}°` : '---',
                  name,
                ]}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <ReferenceLine
                y={result.config.headPitchThresholdDeg}
                stroke="#f43f5e"
                strokeDasharray="4 4"
                label={{
                  value: `Batas Menunduk (+${result.config.headPitchThresholdDeg}°)`,
                  position: 'insideTopRight',
                  fill: '#fb7185',
                  fontSize: 10,
                }}
              />
              <ReferenceLine x={Number(currentTime.toFixed(2))} stroke="#38bdf8" />
              <Line
                type="monotone"
                dataKey="pitch"
                name="Pitch (Menunduk/Dongak)"
                stroke="#f43f5e"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
                connectNulls={false}
              />
              <Line
                type="monotone"
                dataKey="yaw"
                name="Yaw (Toleh Kiri/Kanan)"
                stroke="#22d3ee"
                strokeWidth={1.8}
                dot={false}
                isAnimationActive={false}
                connectNulls={false}
              />
              <Line
                type="monotone"
                dataKey="roll"
                name="Roll (Miring)"
                stroke="#a78bfa"
                strokeWidth={1.6}
                dot={false}
                isAnimationActive={false}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
