export interface Point2D {
  x: number;
  y: number;
}

export type DetectionMethod = 'upload_video' | 'live_camera' | 'demo_simulation';

export type VigilanceStatus =
  | 'NORMAL'
  | 'WARNING'
  | 'DROWSINESS_DETECTED'
  | 'NO_FACE';

export type HeadDirection =
  | 'Lurus'
  | 'Menunduk'
  | 'Mendongak'
  | 'Menoleh Kiri'
  | 'Menoleh Kanan'
  | 'Miring Kiri'
  | 'Miring Kanan';

export interface HeadPoseAngles {
  pitch: number; // + menunduk, - mendongak (derajat)
  yaw: number;   // + menoleh kanan, - menoleh kiri (derajat)
  roll: number;  // + miring kanan, - miring kiri (derajat)
  direction: HeadDirection;
  isDrooping: boolean;
}

export type FaceValidationIssueCode =
  | 'no_face'
  | 'multiple_faces'
  | 'too_far'
  | 'too_close'
  | 'partially_occluded'
  | 'too_dark'
  | 'blurry'
  | 'fast_motion'
  | 'unstable_landmarks';

export interface FaceValidationStatus {
  isValid: boolean;
  faceCount: number;
  issues: FaceValidationIssueCode[];
  primaryMessage: string;
  brightness: number; // 0..255
  sharpness: number;  // Laplacian variance estimate
  faceSizeRatio: number; // 0..1 width ratio
}

export interface UserProfile {
  profileId: string;
  name: string;
  notes?: string;
  createdAt: string;
}

export interface CalibrationData {
  profileId?: string;
  isCalibrated: boolean;
  baselineOpenEar: number;
  baselineClosedEar: number;
  calibratedEarThreshold: number;
  baselineMar: number;
  calibratedMarThreshold: number;
  baselinePitch: number;
  calibratedAt: string | null;
}

export const DEFAULT_CALIBRATION: CalibrationData = {
  profileId: 'default',
  isCalibrated: false,
  baselineOpenEar: 0.30,
  baselineClosedEar: 0.13,
  calibratedEarThreshold: 0.21,
  baselineMar: 0.14,
  calibratedMarThreshold: 0.60,
  baselinePitch: 0,
  calibratedAt: null,
};

export interface AnalysisConfig {
  earThreshold: number;
  marThreshold: number;
  perclosWarningThreshold: number;   // % (e.g. 15%)
  perclosDrowsyThreshold: number;    // % (e.g. 28%)
  perclosWindowSec: number;          // rolling window seconds (e.g. 30s)
  eyeClosedMinDurationSec: number;   // prolonged closure threshold (e.g. 1.2s)
  yawnMinDurationSec: number;        // sustained yawn threshold (e.g. 1.5s)
  headPitchThresholdDeg: number;     // pitch droop threshold (e.g. 18 deg)
  headDroopMinDurationSec: number;   // sustained head droop threshold (e.g. 2.0s)
  smoothingAlpha: number;            // EMA alpha (0.15..0.85, default 0.45)
  sampleFps: number;
  targetCameraFps: number;
  cameraDeviceId: string;
  cameraResolution: '640x360' | '960x540' | '1280x720';
  alarmEnabled: boolean;
  alarmVolume: number;               // 0..1
  alarmCooldownSec: number;          // e.g. 8s
  showFaceMesh: boolean;
  showEyeContours: boolean;
  showMouthContours: boolean;
  showMeasurementLines: boolean;
  showHeadPoseAxes: boolean;
  showHudOverlay: boolean;
  recordAnnotatedVideo: boolean;
  autoSaveSessions: boolean;
}

export const DEFAULT_ANALYSIS_CONFIG: AnalysisConfig = {
  earThreshold: 0.21,
  marThreshold: 0.60,
  perclosWarningThreshold: 15,
  perclosDrowsyThreshold: 28,
  perclosWindowSec: 30,
  eyeClosedMinDurationSec: 1.2,
  yawnMinDurationSec: 1.5,
  headPitchThresholdDeg: 18,
  headDroopMinDurationSec: 2.0,
  smoothingAlpha: 0.45,
  sampleFps: 12,
  targetCameraFps: 20,
  cameraDeviceId: '',
  cameraResolution: '960x540',
  alarmEnabled: true,
  alarmVolume: 0.7,
  alarmCooldownSec: 8,
  showFaceMesh: true,
  showEyeContours: true,
  showMouthContours: true,
  showMeasurementLines: true,
  showHeadPoseAxes: true,
  showHudOverlay: true,
  recordAnnotatedVideo: true,
  autoSaveSessions: true,
};

export type FrameStatus =
  | 'normal'
  | 'eyes_closed'
  | 'yawning'
  | 'drowsy_both'
  | 'no_face';

export interface FrameMetric {
  frameIndex: number;
  timestamp: number;
  faceDetected: boolean;
  faceCount?: number;
  leftEar: number;
  rightEar: number;
  rawEar: number;
  ear: number;      // Temporally smoothed EAR
  rawMar: number;
  mar: number;      // Temporally smoothed MAR
  rollingPerclos: number; // % in rolling window
  headPose: HeadPoseAngles;
  validation?: FaceValidationStatus;
  isEyeClosed: boolean;
  isMouthOpen: boolean;
  isDrowsyEyeEvent: boolean;
  isYawnEvent: boolean;
  isHeadDroopEvent: boolean;
  eyeClosedDurationSec: number;
  vigilanceStatus: VigilanceStatus;
  classificationReasons: string[];
  status: FrameStatus;
  eyePoints?: {
    left: Point2D[];
    right: Point2D[];
    leftEar6?: Point2D[];
    rightEar6?: Point2D[];
  };
  mouthPoints?: Point2D[];
  mouthMar8?: Point2D[];
  faceOvalPoints?: Point2D[];
  noseTip?: Point2D;
  headBounds?: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
}

export interface BlinkRecord {
  id: string;
  startTime: number;
  endTime: number;
  duration: number;
  minEar: number;
  isProlonged: boolean;
}

export type DrowsinessEventType =
  | 'eye_closure'
  | 'yawn'
  | 'head_droop'
  | 'combined_drowsiness';

export interface DrowsinessEvent {
  id: string;
  type: DrowsinessEventType;
  label: string;
  startTime: number;
  endTime: number;
  duration: number;
  peakValue: number;
  metricUnit: 'EAR' | 'MAR' | 'DEG';
  severity: 'Ringan' | 'Sedang' | 'Tinggi';
  snapshotDataUrl?: string;
}

export interface AlertRecord {
  id: string;
  sessionId: string;
  timestampSec: number;
  occurredAt: string;
  level: 'WARNING' | 'DROWSINESS_DETECTED';
  message: string;
  reasons: string[];
  ear: number;
  mar: number;
  perclos: number;
  pitch: number;
}

export type DrowsinessLevel =
  | 'Normal'
  | 'Warning'
  | 'Drowsiness Detected';

export interface StatusDistribution {
  normal: number;
  eyes_closed: number;
  yawning: number;
  drowsy_both: number;
  no_face: number;
}

export interface AnalysisSummary {
  sessionId: string;
  profileId?: string;
  detectionMethod: DetectionMethod;
  startedAt: string;
  endedAt: string;
  videoName: string;
  videoSizeBytes: number;
  videoWidth: number;
  videoHeight: number;
  videoDuration: number;
  processingFps: number;
  processingTimeSec: number;
  analyzedAt: string;
  totalFramesAnalyzed: number;
  faceDetectedFrames: number;
  faceDetectionRate: number;
  avgEar: number;
  minEar: number;
  maxEar: number;
  avgMar: number;
  minMar: number;
  maxMar: number;
  perclos: number;       // Overall PERCLOS (%)
  avgRollingPerclos: number;
  maxRollingPerclos: number;
  avgPitch: number;
  avgYaw: number;
  avgRoll: number;
  headDroopEventCount: number;
  totalEyeClosedDurationSec: number;
  totalYawnDurationSec: number;
  eyeClosureEventCount: number;
  yawnEventCount: number;
  combinedEventCount: number;
  totalDrowsyEvents: number;
  blinkEstimateCount: number;
  blinksPerMinute: number;
  avgBlinkDurationSec: number;
  totalAlerts: number;
  warningAlertCount: number;
  drowsyAlertCount: number;
  drowsinessScore: number;
  vigilanceStatus: VigilanceStatus;
  drowsinessLevel: DrowsinessLevel;
  classificationReasons: string[];
  recommendation: string;
  statusDistribution: StatusDistribution;
}

export interface AnalysisResult {
  sessionId: string;
  config: AnalysisConfig;
  summary: AnalysisSummary;
  frames: FrameMetric[];
  blinks: BlinkRecord[];
  events: DrowsinessEvent[];
  alerts: AlertRecord[];
  annotatedVideoUrl?: string;
  annotatedVideoMimeType?: string;
  sourceVideoUrl: string;
}

export interface SessionRecord {
  sessionId: string;
  profileId?: string;
  startedAt: string;
  endedAt: string;
  detectionMethod: DetectionMethod;
  videoName: string;
  durationSec: number;
  totalBlinks: number;
  blinksPerMinute: number;
  totalYawns: number;
  avgEar: number;
  avgMar: number;
  avgPerclos: number;
  maxPerclos: number;
  totalAlerts: number;
  vigilanceStatus: VigilanceStatus;
  drowsinessLevel: DrowsinessLevel;
  drowsinessScore: number;
  recommendation: string;
  classificationReasons: string[];
  summary: AnalysisSummary;
  config: AnalysisConfig;
  frames: FrameMetric[];
  blinks: BlinkRecord[];
  events: DrowsinessEvent[];
  alerts: AlertRecord[];
}

export interface ProcessingProgress {
  stage: 'idle' | 'loading_model' | 'analyzing' | 'finalizing' | 'done' | 'error';
  percent: number;
  currentTime: number;
  totalDuration: number;
  processedFrames: number;
  currentFps: number;
  message: string;
}

export type EvaluationCondition =
  | 'Pencahayaan Terang'
  | 'Pencahayaan Redup'
  | 'Pengguna Berkacamata'
  | 'Variasi Bentuk Mata'
  | 'Pergerakan Kepala'
  | 'Jarak Kamera Berbeda'
  | 'Kualitas Kamera Berbeda'
  | 'Umum';

export interface EvaluationSample {
  id: string;
  label: string;
  condition: EvaluationCondition;
  groundTruth: 'drowsy' | 'normal';
  predicted: 'drowsy' | 'normal';
  fps: number;
  processingTimeMs: number;
  faceDetectionRate: number;
  sessionId?: string;
  notes?: string;
  createdAt: string;
}

export interface EvaluationMetrics {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  total: number;
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  avgFps: number;
  avgProcessingTimeMs: number;
  avgDetectionSuccessRate: number;
}
