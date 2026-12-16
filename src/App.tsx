import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell, type NavPageId } from './components/AppShell';
import { DashboardView } from './components/DashboardView';
import { ToastContainer, type ToastItem } from './components/UiPrimitives';
import {
  DEFAULT_ANALYSIS_CONFIG,
  DEFAULT_CALIBRATION,
  type AnalysisConfig,
  type AnalysisResult,
  type CalibrationData,
  type EvaluationSample,
  type FrameMetric,
  type ProcessingProgress,
  type SessionRecord,
  type UserProfile,
} from './types/analysis';
import { analyzeDigitalVideo } from './engine/videoAnalyzer';
import { evaluateFramesAndSummarize } from './engine/earMarMath';
import { createDemoAnalysisResult } from './engine/demoData';
import {
  checkApiHealth,
  clearAllSessions,
  createProfile,
  deleteEvaluationSample,
  deleteProfile,
  deleteSessionById,
  fetchDashboardStats,
  fetchEvaluationSamples,
  fetchProfiles,
  fetchSessionById,
  fetchSessions,
  getSavedActiveProfileId,
  loadCalibration,
  loadSettings,
  resetCalibrationStorage,
  saveCalibration,
  saveEvaluationSample,
  saveSessionRecord,
  saveSettings,
  setSavedActiveProfileId,
  syncOfflineDataToServer,
  type DashboardAggregateStats,
} from './services/api';

const UploadAndConfigPanel = lazy(() =>
  import('./components/UploadAndConfigPanel').then((m) => ({
    default: m.UploadAndConfigPanel,
  }))
);
const DetectionVideoPlayer = lazy(() =>
  import('./components/DetectionVideoPlayer').then((m) => ({
    default: m.DetectionVideoPlayer,
  }))
);
const AnalyticsCharts = lazy(() =>
  import('./components/AnalyticsCharts').then((m) => ({
    default: m.AnalyticsCharts,
  }))
);
const StatsAndEventsPanel = lazy(() =>
  import('./components/StatsAndEventsPanel').then((m) => ({
    default: m.StatsAndEventsPanel,
  }))
);
const LiveWebcamMode = lazy(() =>
  import('./components/LiveWebcamMode').then((m) => ({
    default: m.LiveWebcamMode,
  }))
);
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({
    default: m.HistoryView,
  }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({
    default: m.ReportsView,
  }))
);
const EvaluationView = lazy(() =>
  import('./components/EvaluationView').then((m) => ({
    default: m.EvaluationView,
  }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({
    default: m.SettingsView,
  }))
);
const MethodologyView = lazy(() =>
  import('./components/MethodologyView').then((m) => ({
    default: m.MethodologyView,
  }))
);

const IDLE_PROGRESS: ProcessingProgress = {
  stage: 'idle',
  percent: 0,
  currentTime: 0,
  totalDuration: 0,
  processedFrames: 0,
  currentFps: 0,
  message: '',
};

const EMPTY_STATS: DashboardAggregateStats = {
  totalSessions: 0,
  totalDurationSec: 0,
  totalBlinks: 0,
  totalYawns: 0,
  totalAlerts: 0,
  avgEar: 0,
  avgMar: 0,
  avgPerclos: 0,
};

const PageLoader: React.FC = () => (
  <div className="glass-panel rounded-xl p-10 flex items-center justify-center gap-3 text-xs text-slate-300">
    <span className="w-4 h-4 rounded-full border-2 border-blue-500 border-t-transparent animate-spin" />
    <span>Memuat modul tampilan...</span>
  </div>
);

export function App() {
  const [activePage, setActivePage] = useState<NavPageId>('dashboard');
  const [apiHealth, setApiHealth] = useState({ online: false, database: 'Connecting...' });

  const [profiles, setProfiles] = useState<UserProfile[]>([
    { profileId: 'default', name: 'Profil Utama', createdAt: '' },
  ]);
  const [activeProfileId, setActiveProfileId] = useState<string>(() =>
    getSavedActiveProfileId()
  );

  const [config, setConfig] = useState<AnalysisConfig>(DEFAULT_ANALYSIS_CONFIG);
  const [calibration, setCalibration] = useState<CalibrationData>(DEFAULT_CALIBRATION);
  const [stats, setStats] = useState<DashboardAggregateStats>(EMPTY_STATS);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [evaluationSamples, setEvaluationSamples] = useState<EvaluationSample[]>([]);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<ProcessingProgress>(IDLE_PROGRESS);
  const [livePreviewMetric, setLivePreviewMetric] = useState<FrameMetric | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ time: number; seq: number } | null>(
    null
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const saveConfigTimerRef = useRef<number | null>(null);

  const activeProfileName = useMemo(
    () =>
      profiles.find((p) => p.profileId === activeProfileId)?.name ?? 'Profil Utama',
    [profiles, activeProfileId]
  );

  const pushToast = useCallback(
    (type: ToastItem['type'], title: string, message?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      setToasts((prev) => [...prev, { id, type, title, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const refreshData = useCallback(
    async (profileIdOverride?: string) => {
      const targetProfile = profileIdOverride ?? activeProfileId;
      const synced = await syncOfflineDataToServer();
      const [h, st, sessList, evals, profList] = await Promise.all([
        checkApiHealth(),
        fetchDashboardStats(targetProfile),
        fetchSessions({ profileId: targetProfile }),
        fetchEvaluationSamples(),
        fetchProfiles(),
      ]);
      setApiHealth(h);
      setStats(st);
      setSessions(sessList);
      setEvaluationSamples(evals);
      setProfiles(profList);
      if (synced > 0) {
        pushToast(
          'success',
          'Sinkronisasi Offline Selesai',
          `${synced} data offline berhasil disinkronkan ke database SQLite.`
        );
      }
    },
    [activeProfileId, pushToast]
  );

  const loadProfileState = useCallback(async (profileId: string) => {
    const [loadedCfg, loadedCal] = await Promise.all([
      loadSettings(profileId),
      loadCalibration(profileId),
    ]);
    setConfig(loadedCfg);
    setCalibration(loadedCal);
  }, []);

  useEffect(() => {
    void (async () => {
      await loadProfileState(activeProfileId);
      await refreshData();
    })();
  }, [activeProfileId, loadProfileState, refreshData]);

  useEffect(() => {
    return () => {
      if (saveConfigTimerRef.current !== null) {
        window.clearTimeout(saveConfigTimerRef.current);
      }
    };
  }, []);

  const updateConfigAndPersist = useCallback(
    (next: AnalysisConfig) => {
      setConfig(next);
      if (saveConfigTimerRef.current !== null) {
        window.clearTimeout(saveConfigTimerRef.current);
      }
      saveConfigTimerRef.current = window.setTimeout(() => {
        void saveSettings(next, activeProfileId);
      }, 280);
    },
    [activeProfileId]
  );

  const isProcessing =
    progress.stage === 'loading_model' ||
    progress.stage === 'analyzing' ||
    progress.stage === 'finalizing';

  const cleanupResultUrls = (prev: AnalysisResult | null) => {
    if (!prev) return;
    if (prev.sourceVideoUrl) URL.revokeObjectURL(prev.sourceVideoUrl);
    if (prev.annotatedVideoUrl) URL.revokeObjectURL(prev.annotatedVideoUrl);
  };

  const handleSeekTo = useCallback((timeSec: number) => {
    setCurrentTime(timeSec);
    setSeekRequest((prev) => ({ time: timeSec, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const persistSession = useCallback(
    async (analysis: AnalysisResult, silent = false) => {
      await saveSessionRecord(analysis);
      await refreshData();
      if (!silent) {
        pushToast(
          'success',
          'Sesi Tersimpan ke Database',
          `Session ${analysis.summary.sessionId} tercatat di History.`
        );
      }
    },
    [refreshData, pushToast]
  );

  const handleExportPdfResult = useCallback(
    async (target: AnalysisResult) => {
      const { exportAnalysisPdfReport } = await import('./engine/pdfReport');
      exportAnalysisPdfReport(target);
      pushToast(
        'success',
        'Laporan PDF Diunduh',
        `Laporan_EyeTech_${target.summary.sessionId}.pdf`
      );
    },
    [pushToast]
  );

  const runVideoAnalysis = useCallback(
    async (fileToProcess: File, activeConfig: AnalysisConfig) => {
      setErrorMessage(null);
      setLivePreviewMetric(null);
      setActivePage('upload');

      cleanupResultUrls(result);
      setResult(null);
      setCurrentTime(0);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const analysis = await analyzeDigitalVideo(
          fileToProcess,
          activeConfig,
          { ...calibration, profileId: activeProfileId },
          (p) => setProgress(p),
          (sourceCanvas, metric) => {
            setLivePreviewMetric(metric);
            const target = previewCanvasRef.current;
            if (!target) return;
            if (
              target.width !== sourceCanvas.width ||
              target.height !== sourceCanvas.height
            ) {
              target.width = sourceCanvas.width;
              target.height = sourceCanvas.height;
            }
            const ctx = target.getContext('2d');
            ctx?.drawImage(sourceCanvas, 0, 0);
          },
          controller.signal
        );

        setResult(analysis);
        setCurrentTime(0);
        setProgress(IDLE_PROGRESS);

        if (activeConfig.autoSaveSessions) {
          await persistSession(analysis, true);
        }
        pushToast(
          analysis.summary.vigilanceStatus === 'DROWSINESS_DETECTED'
            ? 'error'
            : analysis.summary.vigilanceStatus === 'WARNING'
              ? 'warning'
              : 'success',
          `Analisis Selesai — ${analysis.summary.drowsinessLevel}`,
          `PERCLOS ${analysis.summary.perclos}% • ${analysis.summary.blinkEstimateCount} kedipan • ${analysis.summary.yawnEventCount} menguap.`
        );
      } catch (err) {
        setProgress(IDLE_PROGRESS);
        if (err instanceof DOMException && err.name === 'AbortError') {
          setErrorMessage('Proses analisis video dibatalkan.');
        } else {
          const msg =
            err instanceof Error
              ? err.message
              : 'Terjadi kesalahan saat menganalisis video digital.';
          setErrorMessage(msg);
          pushToast('error', 'Analisis Gagal', msg);
        }
      } finally {
        abortControllerRef.current = null;
      }
    },
    [result, calibration, activeProfileId, persistSession, pushToast]
  );

  const handleRunDemo = async () => {
    setErrorMessage(null);
    cleanupResultUrls(result);
    const demo = await createDemoAnalysisResult(config, activeProfileId);
    setResult(demo);
    setCurrentTime(0);
    setSeekRequest({ time: 0, seq: Date.now() });
    setActivePage('upload');
    if (config.autoSaveSessions) {
      await persistSession(demo, true);
    }
    pushToast(
      'info',
      'Demo Simulasi Dimuat (24 dtk)',
      `Session ${demo.summary.sessionId} siap ditinjau di Video, 7 Grafik, History & Laporan PDF.`
    );
  };

  const handleRecalibrate = async (nextConfig: AnalysisConfig) => {
    if (!result) return;
    setConfig(nextConfig);
    void saveSettings(nextConfig, activeProfileId);

    const existingSnapshots = new Map<string, string>();
    for (const ev of result.events) {
      if (ev.snapshotDataUrl) existingSnapshots.set(ev.id, ev.snapshotDataUrl);
    }

    const updated = evaluateFramesAndSummarize(
      result.frames,
      nextConfig,
      {
        sessionId: result.summary.sessionId,
        profileId: result.summary.profileId ?? activeProfileId,
        detectionMethod: result.summary.detectionMethod,
        startedAt: result.summary.startedAt,
        endedAt: result.summary.endedAt,
        videoName: result.summary.videoName,
        videoSizeBytes: result.summary.videoSizeBytes,
        videoWidth: result.summary.videoWidth,
        videoHeight: result.summary.videoHeight,
        videoDuration: result.summary.videoDuration,
        processingFps: result.summary.processingFps,
        processingTimeSec: result.summary.processingTimeSec,
        analyzedAt: result.summary.analyzedAt,
      },
      existingSnapshots
    );

    const nextResult: AnalysisResult = {
      ...result,
      config: nextConfig,
      frames: updated.frames,
      blinks: updated.blinks,
      events: updated.events,
      alerts: updated.alerts,
      summary: updated.summary,
    };
    setResult(nextResult);

    const alreadyStored = sessions.some(
      (s) => s.sessionId === nextResult.summary.sessionId
    );
    if (alreadyStored || nextConfig.autoSaveSessions) {
      await persistSession(nextResult, true);
    }

    pushToast(
      'success',
      'Threshold Diterapkan & Disimpan',
      `Status baru: ${updated.summary.drowsinessLevel}`
    );
  };

  const hydrateSessionAsResult = async (
    sessionId: string
  ): Promise<AnalysisResult | null> => {
    const rec = await fetchSessionById(sessionId);
    if (!rec) {
      pushToast('error', 'Sesi Tidak Ditemukan', `Session ${sessionId} gagal dimuat.`);
      return null;
    }
    return {
      sessionId: rec.sessionId,
      config: { ...DEFAULT_ANALYSIS_CONFIG, ...rec.config },
      summary: rec.summary,
      frames: rec.frames,
      blinks: rec.blinks,
      events: rec.events,
      alerts: rec.alerts,
      sourceVideoUrl: '',
    };
  };

  const handleOpenSession = async (sessionId: string) => {
    const loaded = await hydrateSessionAsResult(sessionId);
    if (loaded) {
      cleanupResultUrls(result);
      setResult(loaded);
      setCurrentTime(0);
      setActivePage('analytics');
      pushToast('info', 'Sesi Dimuat', `Menampilkan analitik lengkap ${sessionId}.`);
    }
  };

  const handleExportSessionPdf = async (sessionId: string) => {
    const loaded = await hydrateSessionAsResult(sessionId);
    if (loaded) {
      await handleExportPdfResult(loaded);
    }
  };

  const handleLiveSessionSaved = async (liveResult: AnalysisResult) => {
    cleanupResultUrls(result);
    setResult(liveResult);
    setCurrentTime(0);
    await persistSession(liveResult, false);
    setActivePage('analytics');
  };

  const handleSaveSettings = async (next: AnalysisConfig) => {
    setConfig(next);
    await saveSettings(next, activeProfileId);
    pushToast(
      'success',
      'Pengaturan Disimpan',
      `Konfigurasi profil "${activeProfileName}" diperbarui.`
    );
  };

  const handleSaveCalibration = async (
    cal: CalibrationData,
    appliedEarThreshold: number,
    appliedMarThreshold: number
  ) => {
    setCalibration(cal);
    await saveCalibration(cal, activeProfileId);
    const nextCfg = {
      ...config,
      earThreshold: appliedEarThreshold,
      marThreshold: appliedMarThreshold,
    };
    setConfig(nextCfg);
    await saveSettings(nextCfg, activeProfileId);
    pushToast(
      'success',
      'Kalibrasi Personal Disimpan',
      `EAR Thr → ${appliedEarThreshold.toFixed(2)} • MAR Thr → ${appliedMarThreshold.toFixed(2)}`
    );
  };

  const handleResetCalibration = async () => {
    await resetCalibrationStorage(activeProfileId);
    setCalibration({ ...DEFAULT_CALIBRATION, profileId: activeProfileId });
    const nextCfg = {
      ...config,
      earThreshold: DEFAULT_ANALYSIS_CONFIG.earThreshold,
      marThreshold: DEFAULT_ANALYSIS_CONFIG.marThreshold,
    };
    setConfig(nextCfg);
    await saveSettings(nextCfg, activeProfileId);
    pushToast('info', 'Kalibrasi Direset', 'Kembali ke parameter default sistem.');
  };

  const handleSelectProfile = async (profileId: string) => {
    setActiveProfileId(profileId);
    setSavedActiveProfileId(profileId);
    await loadProfileState(profileId);
    const name = profiles.find((p) => p.profileId === profileId)?.name ?? profileId;
    pushToast('info', 'Profil Diganti', `Aktif: ${name}`);
  };

  const handleCreateProfile = async (name: string) => {
    const created = await createProfile(name);
    setActiveProfileId(created.profileId);
    setSavedActiveProfileId(created.profileId);
    await loadProfileState(created.profileId);
    await refreshData(created.profileId);
    pushToast('success', 'Profil Ditambahkan', `Profil "${created.name}" aktif.`);
  };

  const handleDeleteProfile = async (profileId: string) => {
    if (profileId === 'default') return;
    await deleteProfile(profileId);
    setActiveProfileId('default');
    setSavedActiveProfileId('default');
    await loadProfileState('default');
    await refreshData('default');
    pushToast('info', 'Profil Dihapus', 'Kembali ke Profil Utama.');
  };

  return (
    <>
      <AppShell
        activePage={activePage}
        onNavigate={setActivePage}
        apiOnline={apiHealth.online}
        dbLabel={apiHealth.database}
        activeProfileName={activeProfileName}
        activeSessionId={result?.summary.sessionId}
        activeStatus={result?.summary.vigilanceStatus}
        alarmEnabled={config.alarmEnabled}
        onToggleAlarm={() => {
          const next = { ...config, alarmEnabled: !config.alarmEnabled };
          setConfig(next);
          void saveSettings(next, activeProfileId);
        }}
        hasResult={Boolean(result)}
        isProcessing={isProcessing}
        onRunDemo={handleRunDemo}
        onQuickExportPdf={() => {
          if (result) void handleExportPdfResult(result);
        }}
      >
        {/* 1. DASHBOARD */}
        {activePage === 'dashboard' && (
          <DashboardView
            stats={stats}
            recentSessions={sessions}
            activeResult={result}
            onNavigate={setActivePage}
            onRunDemo={handleRunDemo}
            onOpenSession={handleOpenSession}
          />
        )}

        <Suspense fallback={<PageLoader />}>
          {/* 2. UPLOAD VIDEO */}
          {activePage === 'upload' && !result && (
            <UploadAndConfigPanel
              selectedFile={selectedFile}
              onSelectFile={(f) => {
                setSelectedFile(f);
                setErrorMessage(null);
              }}
              config={config}
              onChangeConfig={updateConfigAndPersist}
              progress={progress}
              livePreviewMetric={livePreviewMetric}
              previewCanvasRef={previewCanvasRef}
              errorMessage={errorMessage}
              onStartAnalysis={() => {
                if (selectedFile) void runVideoAnalysis(selectedFile, config);
              }}
              onCancelAnalysis={() => abortControllerRef.current?.abort()}
              onRunDemo={handleRunDemo}
              onOpenWebcam={() => setActivePage('camera')}
            />
          )}

          {activePage === 'upload' && result && (
            <div className="space-y-6">
              <StatsAndEventsPanel
                result={result}
                onSeekTo={handleSeekTo}
                onExportPdf={() => void handleExportPdfResult(result)}
                onSaveSession={() => void persistSession(result, false)}
                onRecalibrate={(nextCfg) => void handleRecalibrate(nextCfg)}
                onAnalyzeNewVideo={() => {
                  cleanupResultUrls(result);
                  setResult(null);
                  setSelectedFile(null);
                  setCurrentTime(0);
                }}
              />

              <DetectionVideoPlayer
                result={result}
                currentTime={currentTime}
                onTimeChange={setCurrentTime}
                seekRequest={seekRequest}
              />

              <AnalyticsCharts
                result={result}
                currentTime={currentTime}
                onSeekTo={handleSeekTo}
              />
            </div>
          )}

          {/* 3. LIVE CAMERA */}
          {activePage === 'camera' && (
            <LiveWebcamMode
              config={config}
              calibration={{ ...calibration, profileId: activeProfileId }}
              onChangeConfig={updateConfigAndPersist}
              onLiveSessionSaved={handleLiveSessionSaved}
              onRecordedVideoReady={(file) => {
                setSelectedFile(file);
                void runVideoAnalysis(file, config);
              }}
            />
          )}

          {/* 4. ANALYTICS (7 GRAFIK) */}
          {activePage === 'analytics' &&
            (result ? (
              <div className="space-y-6">
                <StatsAndEventsPanel
                  result={result}
                  onSeekTo={handleSeekTo}
                  onExportPdf={() => void handleExportPdfResult(result)}
                  onSaveSession={() => void persistSession(result, false)}
                  onRecalibrate={(nextCfg) => void handleRecalibrate(nextCfg)}
                  onAnalyzeNewVideo={() => {
                    cleanupResultUrls(result);
                    setResult(null);
                    setActivePage('upload');
                  }}
                />
                <AnalyticsCharts
                  result={result}
                  currentTime={currentTime}
                  onSeekTo={handleSeekTo}
                />
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#121720] p-12 text-center space-y-3">
                <p className="text-base font-semibold text-white">
                  Belum Ada Data Sesi untuk Ditampilkan pada 7 Grafik Analitik
                </p>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Jalankan analisis Upload Video, Live Camera, pilih sesi dari History, atau
                  klik tombol Demo Simulasi.
                </p>
                <div className="flex justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleRunDemo}
                    className="btn-primary-glow px-4 py-2 rounded-lg text-xs cursor-pointer"
                  >
                    Jalankan Demo Simulasi
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePage('history')}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-white/[0.09] text-slate-200 border border-white/[0.1] cursor-pointer"
                  >
                    Buka History
                  </button>
                </div>
              </div>
            ))}

          {/* 5. HISTORY */}
          {activePage === 'history' && (
            <HistoryView
              sessions={sessions}
              profiles={profiles}
              activeProfileId={activeProfileId}
              onOpenSession={handleOpenSession}
              onExportSessionPdf={handleExportSessionPdf}
              onDeleteSession={async (id) => {
                await deleteSessionById(id);
                await refreshData();
                pushToast('info', 'Sesi Dihapus', `Session ${id} telah dihapus.`);
              }}
              onClearAll={async () => {
                await clearAllSessions();
                await refreshData();
                pushToast('info', 'Riwayat Dibersihkan', 'Seluruh sesi telah dihapus.');
              }}
            />
          )}

          {/* 6. REPORTS (4-PAGE PDF) */}
          {activePage === 'reports' && (
            <ReportsView
              activeResult={result}
              sessions={sessions}
              onLoadSessionForReport={hydrateSessionAsResult}
              onRunDemo={handleRunDemo}
            />
          )}

          {/* 7. EVALUATION */}
          {activePage === 'evaluation' && (
            <EvaluationView
              samples={evaluationSamples}
              sessions={sessions}
              onAddSample={async (sample) => {
                await saveEvaluationSample(sample);
                await refreshData();
                pushToast('success', 'Sampel Evaluasi Ditambahkan', sample.label);
              }}
              onDeleteSample={async (id) => {
                await deleteEvaluationSample(id);
                await refreshData();
                pushToast('info', 'Sampel Dihapus');
              }}
            />
          )}

          {/* 8. SETTINGS & CALIBRATION */}
          {activePage === 'settings' && (
            <SettingsView
              config={config}
              calibration={calibration}
              profiles={profiles}
              activeProfileId={activeProfileId}
              onSelectProfile={handleSelectProfile}
              onCreateProfile={handleCreateProfile}
              onDeleteProfile={handleDeleteProfile}
              onSaveConfig={handleSaveSettings}
              onSaveCalibration={handleSaveCalibration}
              onResetCalibration={handleResetCalibration}
            />
          )}

          {/* 9. ABOUT */}
          {activePage === 'about' && <MethodologyView />}
        </Suspense>
      </AppShell>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
}

export default App;
