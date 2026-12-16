import React, { useEffect, useState } from 'react';
import {
  Download,
  Eye,
  FileCheck2,
  FileText,
  Sparkles,
} from 'lucide-react';
import type { AnalysisResult, SessionRecord } from '../types/analysis';
import {
  buildAnalysisPdfBlobUrl,
  exportAnalysisPdfReport,
} from '../engine/pdfReport';

interface ReportsViewProps {
  activeResult: AnalysisResult | null;
  sessions: SessionRecord[];
  onLoadSessionForReport: (sessionId: string) => Promise<AnalysisResult | null>;
  onRunDemo: () => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  activeResult,
  sessions,
  onLoadSessionForReport,
  onRunDemo,
}) => {
  const [selectedResult, setSelectedResult] = useState<AnalysisResult | null>(
    activeResult
  );
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  useEffect(() => {
    if (activeResult) {
      setSelectedResult(activeResult);
    }
  }, [activeResult]);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  const handleGeneratePreview = () => {
    if (!selectedResult) return;
    setIsGenerating(true);
    window.setTimeout(() => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
      const url = buildAnalysisPdfBlobUrl(selectedResult);
      setPdfPreviewUrl(url);
      setIsGenerating(false);
    }, 60);
  };

  const handleDownload = () => {
    if (!selectedResult) return;
    exportAnalysisPdfReport(selectedResult);
  };

  const handleSelectSession = async (sessionId: string) => {
    if (!sessionId) return;
    const loaded = await onLoadSessionForReport(sessionId);
    if (loaded) {
      setSelectedResult(loaded);
      if (pdfPreviewUrl) {
        URL.revokeObjectURL(pdfPreviewUrl);
        setPdfPreviewUrl(null);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-cyan-400" />
              <span>PDF Report Generator (4 Halaman Resmi)</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Menyusun laporan pemeriksaan terstruktur: Hal. 1 Informasi Pemeriksaan, Hal.
              2 Statistik, Hal. 3 Enam Grafik Analisis, dan Hal. 4 Kesimpulan &amp;
              Rekomendasi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedResult?.summary.sessionId ?? ''}
              onChange={(e) => void handleSelectSession(e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 max-w-[240px]"
            >
              {selectedResult && (
                <option value={selectedResult.summary.sessionId}>
                  Aktif: {selectedResult.summary.sessionId}
                </option>
              )}
              {sessions
                .filter((s) => s.sessionId !== selectedResult?.summary.sessionId)
                .map((s) => (
                  <option key={s.sessionId} value={s.sessionId}>
                    {s.sessionId} — {s.drowsinessLevel}
                  </option>
                ))}
            </select>

            <button
              type="button"
              disabled={!selectedResult || isGenerating}
              onClick={handleGeneratePreview}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/40 cursor-pointer disabled:opacity-40"
            >
              <Eye className="w-4 h-4" />
              <span>{isGenerating ? 'Menyusun PDF...' : 'Generate & Preview PDF'}</span>
            </button>

            <button
              type="button"
              disabled={!selectedResult}
              onClick={handleDownload}
              className="btn-primary-glow inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs cursor-pointer disabled:opacity-40"
            >
              <Download className="w-4 h-4" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* 4-Page Blueprint Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            {
              page: 'Halaman 1',
              title: 'Informasi Pemeriksaan',
              desc: 'Judul laporan, EyeTech, Session ID, tanggal/waktu, jenis deteksi, durasi, & threshold.',
            },
            {
              page: 'Halaman 2',
              title: 'Statistik Kuantitatif',
              desc: 'Kedipan & BPM, menguap, avg/min/max EAR & MAR, avg/max PERCLOS, Head Pose, & alert.',
            },
            {
              page: 'Halaman 3',
              title: '6 Grafik Resolusi Tinggi',
              desc: 'Grafik EAR, MAR, PERCLOS, Aktivitas Mata, Riwayat Peringatan, & Head Pose.',
            },
            {
              page: 'Halaman 4',
              title: 'Kesimpulan & Rekomendasi',
              desc: 'Status klasifikasi, alasan indikator, timestamp peringatan, rekomendasi, & snapshot.',
            },
          ].map((p) => (
            <div
              key={p.page}
              className="glass-card glass-card-hover rounded-xl p-3.5 space-y-1"
            >
              <div className="text-[10px] font-mono font-bold text-cyan-400 uppercase">
                {p.page}
              </div>
              <div className="font-bold text-white">{p.title}</div>
              <p className="text-[11px] text-slate-400 leading-relaxed">{p.desc}</p>
            </div>
          ))}
        </div>

        {/* PDF Preview Pane */}
        {!selectedResult ? (
          <div className="rounded-2xl border border-dashed border-slate-800 p-12 text-center space-y-3">
            <FileText className="w-10 h-10 text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-300">
              Belum Ada Sesi untuk Dibuatkan Laporan PDF
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Jalankan analisis Upload Video, Live Camera, atau klik Demo Simulasi untuk
              membuat laporan PDF 4 halaman.
            </p>
            <button
              type="button"
              onClick={onRunDemo}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>Jalankan Demo Simulasi</span>
            </button>
          </div>
        ) : pdfPreviewUrl ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-emerald-300">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <FileCheck2 className="w-4 h-4" />
                Pratinjau PDF Siap ({selectedResult.summary.sessionId})
              </span>
              <button
                type="button"
                onClick={handleDownload}
                className="text-cyan-400 hover:underline font-semibold cursor-pointer"
              >
                Unduh file .pdf →
              </button>
            </div>
            <iframe
              title="Preview Laporan PDF EyeTech"
              src={pdfPreviewUrl}
              className="w-full h-[680px] rounded-xl border border-slate-700 bg-white"
            />
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-white">
              Sesi Terpilih: <span className="font-mono text-cyan-300">{selectedResult.summary.sessionId}</span>
            </p>
            <p className="text-xs text-slate-400">
              {selectedResult.summary.videoName} • Status:{' '}
              <strong>{selectedResult.summary.drowsinessLevel}</strong> • PERCLOS:{' '}
              <strong>{selectedResult.summary.perclos}%</strong>
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleGeneratePreview}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>Generate &amp; Preview PDF</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Langsung Unduh PDF</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
