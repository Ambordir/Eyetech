import React, { useMemo, useState } from 'react';
import {
  Download,
  FlaskConical,
  Import,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  EvaluationCondition,
  EvaluationSample,
  SessionRecord,
} from '../types/analysis';
import { computeEvaluationMetrics } from '../engine/evaluationMetrics';

export { computeEvaluationMetrics };

const CONDITIONS: EvaluationCondition[] = [
  'Pencahayaan Terang',
  'Pencahayaan Redup',
  'Pengguna Berkacamata',
  'Variasi Bentuk Mata',
  'Pergerakan Kepala',
  'Jarak Kamera Berbeda',
  'Kualitas Kamera Berbeda',
  'Umum',
];

interface EvaluationViewProps {
  samples: EvaluationSample[];
  sessions: SessionRecord[];
  onAddSample: (sample: EvaluationSample) => Promise<void>;
  onDeleteSample: (id: string) => Promise<void>;
}

export const EvaluationView: React.FC<EvaluationViewProps> = ({
  samples,
  sessions,
  onAddSample,
  onDeleteSample,
}) => {
  const [label, setLabel] = useState('');
  const [condition, setCondition] = useState<EvaluationCondition>('Pencahayaan Terang');
  const [groundTruth, setGroundTruth] = useState<'drowsy' | 'normal'>('drowsy');
  const [predicted, setPredicted] = useState<'drowsy' | 'normal'>('drowsy');
  const [fps, setFps] = useState('15');
  const [procMs, setProcMs] = useState('42');
  const [detRate, setDetRate] = useState('98');
  const [notes, setNotes] = useState('');

  // Import from real session state
  const [importSessionId, setImportSessionId] = useState('');
  const [importGroundTruth, setImportGroundTruth] = useState<'drowsy' | 'normal'>('drowsy');
  const [importCondition, setImportCondition] =
    useState<EvaluationCondition>('Pencahayaan Terang');

  const metrics = useMemo(() => computeEvaluationMetrics(samples), [samples]);

  const byCondition = useMemo(() => {
    return CONDITIONS.map((cond) => {
      const subset = samples.filter((s) => s.condition === cond);
      return {
        condition: cond,
        metrics: computeEvaluationMetrics(subset),
      };
    }).filter((row) => row.metrics.total > 0);
  }, [samples]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    await onAddSample({
      id: `eval-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label.trim(),
      condition,
      groundTruth,
      predicted,
      fps: Math.max(0, parseFloat(fps) || 0),
      processingTimeMs: Math.max(0, parseFloat(procMs) || 0),
      faceDetectionRate: Math.min(100, Math.max(0, parseFloat(detRate) || 0)),
      notes: notes.trim(),
      createdAt: new Date().toISOString(),
    });
    setLabel('');
    setNotes('');
  };

  const handleImportFromSession = async () => {
    const sess = sessions.find((s) => s.sessionId === importSessionId);
    if (!sess) return;
    const sysPredicted: 'drowsy' | 'normal' =
      sess.vigilanceStatus === 'DROWSINESS_DETECTED' ||
      sess.vigilanceStatus === 'WARNING'
        ? 'drowsy'
        : 'normal';

    const avgProcMs =
      sess.summary.processingFps > 0
        ? Number((1000 / sess.summary.processingFps).toFixed(1))
        : 0;

    await onAddSample({
      id: `eval-sess-${Date.now()}`,
      label: `${sess.sessionId} (${sess.videoName})`,
      condition: importCondition,
      groundTruth: importGroundTruth,
      predicted: sysPredicted,
      fps: sess.summary.processingFps || 0,
      processingTimeMs: avgProcMs,
      faceDetectionRate: sess.summary.faceDetectionRate || 100,
      sessionId: sess.sessionId,
      notes: `Auto-impor dari sesi nyata • PERCLOS ${sess.avgPerclos}% • Status ${sess.drowsinessLevel}`,
      createdAt: new Date().toISOString(),
    });
    setImportSessionId('');
  };

  const handleExportEvaluationCsv = () => {
    const header = [
      'id',
      'label',
      'condition',
      'ground_truth',
      'predicted',
      'fps',
      'processing_time_ms',
      'face_detection_rate',
      'session_id',
      'created_at',
    ].join(',');
    const rows = samples.map((s) =>
      [
        s.id,
        `"${s.label.replace(/"/g, '""')}"`,
        `"${s.condition}"`,
        s.groundTruth,
        s.predicted,
        s.fps,
        s.processingTimeMs,
        s.faceDetectionRate,
        s.sessionId ?? '',
        s.createdAt,
      ].join(',')
    );
    const summaryBlock = [
      '',
      'RINGKASAN METRIK EVALUASI',
      `Total Sampel,${metrics.total}`,
      `TP,${metrics.tp}`,
      `FP,${metrics.fp}`,
      `TN,${metrics.tn}`,
      `FN,${metrics.fn}`,
      `Accuracy (%),${metrics.accuracy}`,
      `Precision (%),${metrics.precision}`,
      `Recall (%),${metrics.recall}`,
      `F1-Score (%),${metrics.f1Score}`,
      `Avg FPS,${metrics.avgFps}`,
      `Avg Processing Time (ms),${metrics.avgProcessingTimeMs}`,
      `Avg Detection Success Rate (%),${metrics.avgDetectionSuccessRate}`,
    ];
    const blob = new Blob([[header, ...rows, ...summaryBlock].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `EyeTech_Evaluation_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-blue-400" />
            <span>Modul Evaluasi Performa &amp; Pengujian Penelitian</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Hitung Accuracy, Precision, Recall, F1-Score, dan Confusion Matrix murni dari
            data uji nyata (ground truth vs prediksi sistem) tanpa nilai akurasi buatan.
          </p>
        </div>

        <button
          type="button"
          disabled={samples.length === 0}
          onClick={handleExportEvaluationCsv}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 cursor-pointer disabled:opacity-40"
        >
          <Download className="w-4 h-4" />
          <span>Ekspor Hasil Pengujian (CSV)</span>
        </button>
      </div>

      {/* Metric KPIs + Confusion Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Metrics Cards */}
        <div className="xl:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Accuracy', value: metrics.total ? `${metrics.accuracy}%` : 'N/A', color: 'text-blue-300' },
            { label: 'Precision', value: metrics.total ? `${metrics.precision}%` : 'N/A', color: 'text-emerald-300' },
            { label: 'Recall', value: metrics.total ? `${metrics.recall}%` : 'N/A', color: 'text-blue-300' },
            { label: 'F1-Score', value: metrics.total ? `${metrics.f1Score}%` : 'N/A', color: 'text-violet-300' },
            { label: 'Total Sampel Uji', value: String(metrics.total), color: 'text-white' },
            { label: 'Rata-rata FPS', value: metrics.total ? `${metrics.avgFps}` : 'N/A', color: 'text-blue-400' },
            { label: 'Waktu Proses/Frame', value: metrics.total ? `${metrics.avgProcessingTimeMs} ms` : 'N/A', color: 'text-amber-300' },
            { label: 'Detection Success', value: metrics.total ? `${metrics.avgDetectionSuccessRate}%` : 'N/A', color: 'text-emerald-400' },
          ].map((m) => (
            <div
              key={m.label}
              className="glass-card glass-card-hover rounded-2xl p-4 space-y-1"
            >
              <div className="text-[11px] text-slate-400">{m.label}</div>
              <div className={`text-xl font-mono font-extrabold ${m.color}`}>
                {m.value}
              </div>
            </div>
          ))}
        </div>

        {/* Confusion Matrix 2x2 */}
        <div className="xl:col-span-5 glass-panel rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-white">Confusion Matrix (Aktual vs Prediksi)</h3>
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div />
            <div className="font-bold text-slate-400 py-1">Pred: Kantuk</div>
            <div className="font-bold text-slate-400 py-1">Pred: Normal</div>

            <div className="font-bold text-slate-400 flex items-center justify-center">
              Aktual: Kantuk
            </div>
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 p-3">
              <div className="text-[10px] text-emerald-300">True Positive (TP)</div>
              <div className="text-2xl font-mono font-extrabold text-emerald-300">
                {metrics.tp}
              </div>
            </div>
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/35 p-3">
              <div className="text-[10px] text-rose-300">False Negative (FN)</div>
              <div className="text-2xl font-mono font-extrabold text-rose-300">
                {metrics.fn}
              </div>
            </div>

            <div className="font-bold text-slate-400 flex items-center justify-center">
              Aktual: Normal
            </div>
            <div className="rounded-xl bg-amber-500/15 border border-amber-500/35 p-3">
              <div className="text-[10px] text-amber-300">False Positive (FP)</div>
              <div className="text-2xl font-mono font-extrabold text-amber-300">
                {metrics.fp}
              </div>
            </div>
            <div className="rounded-xl bg-blue-500/12 border border-blue-500/30 p-3">
              <div className="text-[10px] text-blue-300">True Negative (TN)</div>
              <div className="text-2xl font-mono font-extrabold text-blue-300">
                {metrics.tn}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Input Forms: Import dari Sesi Nyata & Input Manual */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Impor dari Sesi Tersimpan */}
        <div className="lg:col-span-5 glass-panel rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Import className="w-4 h-4 text-blue-400" />
            <span>Impor dari Sesi Pemeriksaan Nyata</span>
          </h3>
          <p className="text-xs text-slate-400">
            Pilih sesi hasil pengujian video/kamera dari History, tetapkan label Ground
            Truth sebenarnya, lalu bandingkan otomatis dengan prediksi sistem EyeTech.
          </p>

          <div className="space-y-3 text-xs">
            <select
              value={importSessionId}
              onChange={(e) => setImportSessionId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            >
              <option value="">-- Pilih Sesi Tersimpan ({sessions.length}) --</option>
              {sessions.map((s) => (
                <option key={s.sessionId} value={s.sessionId}>
                  {s.sessionId} • {s.drowsinessLevel} • {s.videoName}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={importCondition}
                onChange={(e) =>
                  setImportCondition(e.target.value as EvaluationCondition)
                }
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
              >
                {CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={importGroundTruth}
                onChange={(e) =>
                  setImportGroundTruth(e.target.value as 'drowsy' | 'normal')
                }
                className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
              >
                <option value="drowsy">Ground Truth: Kantuk</option>
                <option value="normal">Ground Truth: Normal</option>
              </select>
            </div>

            <button
              type="button"
              disabled={!importSessionId}
              onClick={handleImportFromSession}
              className="w-full py-2.5 rounded-xl font-bold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer"
            >
              Tambahkan Sesi ke Dataset Evaluasi
            </button>
          </div>
        </div>

        {/* Input Manual Sampel Ground Truth */}
        <form
          onSubmit={handleManualSubmit}
          className="lg:col-span-7 glass-panel rounded-2xl p-5 space-y-3.5 text-xs"
        >
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Plus className="w-4 h-4 text-emerald-400" />
            <span>Tambah Data Uji Ground Truth (Manual)</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Nama sampel uji (mis. Subjek A - Redup #01)"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            />
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as EvaluationCondition)}
              className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            >
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  Kondisi: {c}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <select
              value={groundTruth}
              onChange={(e) => setGroundTruth(e.target.value as 'drowsy' | 'normal')}
              className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            >
              <option value="drowsy">Aktual: Kantuk</option>
              <option value="normal">Aktual: Normal</option>
            </select>
            <select
              value={predicted}
              onChange={(e) => setPredicted(e.target.value as 'drowsy' | 'normal')}
              className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            >
              <option value="drowsy">Prediksi: Kantuk</option>
              <option value="normal">Prediksi: Normal</option>
            </select>
            <input
              type="number"
              step="0.1"
              placeholder="FPS"
              value={fps}
              onChange={(e) => setFps(e.target.value)}
              className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            />
            <input
              type="number"
              step="0.1"
              placeholder="Proses (ms)"
              value={procMs}
              onChange={(e) => setProcMs(e.target.value)}
              className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            />
            <input
              type="number"
              step="0.1"
              placeholder="Deteksi (%)"
              value={detRate}
              onChange={(e) => setDetRate(e.target.value)}
              className="px-2.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            />
          </div>

          <div className="flex gap-2.5">
            <input
              type="text"
              placeholder="Catatan pengujian (opsional)..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-slate-200"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer shrink-0"
            >
              Simpan Sampel
            </button>
          </div>
        </form>
      </div>

      {/* Ringkasan Per Kondisi Pengujian */}
      {byCondition.length > 0 && (
        <div className="glass-panel rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08]">
            <h3 className="text-sm font-bold text-white">
              Performa Berdasarkan Kondisi Pengujian
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1117]/85 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Kondisi Uji</th>
                  <th className="px-4 py-2.5">Sampel</th>
                  <th className="px-4 py-2.5">Accuracy</th>
                  <th className="px-4 py-2.5">Precision</th>
                  <th className="px-4 py-2.5">Recall</th>
                  <th className="px-4 py-2.5">F1-Score</th>
                  <th className="px-4 py-2.5">Avg FPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {byCondition.map((r) => (
                  <tr key={r.condition}>
                    <td className="px-4 py-2.5 font-semibold text-white">{r.condition}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-300">{r.metrics.total}</td>
                    <td className="px-4 py-2.5 font-mono text-blue-300">{r.metrics.accuracy}%</td>
                    <td className="px-4 py-2.5 font-mono text-emerald-300">{r.metrics.precision}%</td>
                    <td className="px-4 py-2.5 font-mono text-blue-300">{r.metrics.recall}%</td>
                    <td className="px-4 py-2.5 font-mono text-violet-300">{r.metrics.f1Score}%</td>
                    <td className="px-4 py-2.5 font-mono text-slate-300">{r.metrics.avgFps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Daftar Sampel Uji */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/[0.08]">
          <h3 className="text-sm font-bold text-white">
            Daftar Sampel Ground Truth ({samples.length})
          </h3>
        </div>
        {samples.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Belum ada data uji ground truth. Tambahkan hasil pengujian nyata melalui formulir
            atau impor langsung dari sesi History di atas untuk menghitung Confusion Matrix &amp;
            Akurasi.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1117]/85 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Label Sampel</th>
                  <th className="px-4 py-2.5">Kondisi</th>
                  <th className="px-4 py-2.5">Ground Truth</th>
                  <th className="px-4 py-2.5">Prediksi</th>
                  <th className="px-4 py-2.5">Hasil</th>
                  <th className="px-4 py-2.5">FPS / ms / Det%</th>
                  <th className="px-4 py-2.5 text-right">Hapus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {samples.map((s) => {
                  const match = s.groundTruth === s.predicted;
                  return (
                    <tr key={s.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-white">
                        <div>{s.label}</div>
                        {s.notes && (
                          <div className="text-[10px] text-slate-500">{s.notes}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-300">{s.condition}</td>
                      <td className="px-4 py-2.5 uppercase font-mono text-slate-300">
                        {s.groundTruth}
                      </td>
                      <td className="px-4 py-2.5 uppercase font-mono text-slate-300">
                        {s.predicted}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            match
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {match ? 'Benar' : 'Salah'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">
                        {s.fps} / {s.processingTimeMs}ms / {s.faceDetectionRate}%
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void onDeleteSample(s.id)}
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
