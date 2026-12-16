import {
  DEFAULT_ANALYSIS_CONFIG,
  DEFAULT_CALIBRATION,
  type AnalysisConfig,
  type AnalysisResult,
  type CalibrationData,
  type EvaluationSample,
  type SessionRecord,
  type UserProfile,
} from '../types/analysis';

const LS_KEYS = {
  SESSIONS: 'eyetech_sessions_v2',
  SETTINGS: 'eyetech_settings_v2',
  CALIBRATION: 'eyetech_calibration_v2',
  EVALUATIONS: 'eyetech_evaluations_v2',
  PROFILES: 'eyetech_profiles_v2',
  ACTIVE_PROFILE: 'eyetech_active_profile_v2',
  OFFLINE_PENDING: 'eyetech_offline_pending_v2',
};

interface OfflinePendingQueue {
  sessionIds: string[];
  evaluationIds: string[];
  settingsProfiles: string[];
  calibrationProfiles: string[];
}

function readPendingQueue(): OfflinePendingQueue {
  return readLocal<OfflinePendingQueue>(LS_KEYS.OFFLINE_PENDING, {
    sessionIds: [],
    evaluationIds: [],
    settingsProfiles: [],
    calibrationProfiles: [],
  });
}

function addPendingItem(kind: keyof OfflinePendingQueue, id: string) {
  const q = readPendingQueue();
  if (!q[kind].includes(id)) {
    q[kind].push(id);
    writeLocal(LS_KEYS.OFFLINE_PENDING, q);
  }
}

export function downsampleFramesEvenly<T>(frames: T[], maxCount = 350): T[] {
  if (!Array.isArray(frames) || frames.length <= maxCount) return frames;
  const step = Math.ceil(frames.length / maxCount);
  const out: T[] = [];
  for (let i = 0; i < frames.length; i += step) {
    out.push(frames[i]);
  }
  return out;
}

const DEFAULT_PROFILE: UserProfile = {
  profileId: 'default',
  name: 'Profil Utama',
  notes: 'Profil bawaan sistem EyeTech',
  createdAt: new Date(0).toISOString(),
};

export interface DashboardAggregateStats {
  totalSessions: number;
  totalDurationSec: number;
  totalBlinks: number;
  totalYawns: number;
  totalAlerts: number;
  avgEar: number;
  avgMar: number;
  avgPerclos: number;
}

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Abaikan jika quota localStorage penuh
  }
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    throw new Error(`API ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function checkApiHealth(): Promise<{ online: boolean; database: string }> {
  try {
    const data = await fetchJson<{ ok: boolean; database: string }>('/api/health');
    return { online: Boolean(data.ok), database: data.database || 'SQLite' };
  } catch {
    return { online: false, database: 'LocalStorage (Offline Fallback)' };
  }
}

export async function fetchProfiles(): Promise<UserProfile[]> {
  try {
    const data = await fetchJson<{ profiles: UserProfile[] }>('/api/profiles');
    if (data.profiles.length > 0) return data.profiles;
  } catch {
    const local = readLocal<UserProfile[]>(LS_KEYS.PROFILES, []);
    if (local.length > 0) return local;
  }
  return [DEFAULT_PROFILE];
}

export async function createProfile(name: string): Promise<UserProfile> {
  const localProfile: UserProfile = {
    profileId: `prof-${Date.now().toString(36)}`,
    name,
    createdAt: new Date().toISOString(),
  };
  try {
    const data = await fetchJson<{ profile: UserProfile }>('/api/profiles', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    return data.profile;
  } catch {
    const list = readLocal<UserProfile[]>(LS_KEYS.PROFILES, [DEFAULT_PROFILE]);
    list.push(localProfile);
    writeLocal(LS_KEYS.PROFILES, list);
    return localProfile;
  }
}

export async function deleteProfile(profileId: string): Promise<void> {
  if (profileId === 'default') return;
  try {
    await fetchJson(`/api/profiles/${encodeURIComponent(profileId)}`, {
      method: 'DELETE',
    });
  } catch {
    const list = readLocal<UserProfile[]>(LS_KEYS.PROFILES, [DEFAULT_PROFILE]).filter(
      (p) => p.profileId !== profileId
    );
    writeLocal(LS_KEYS.PROFILES, list);
  }
}

export function getSavedActiveProfileId(): string {
  try {
    return localStorage.getItem(LS_KEYS.ACTIVE_PROFILE) || 'default';
  } catch {
    return 'default';
  }
}

export function setSavedActiveProfileId(profileId: string): void {
  try {
    localStorage.setItem(LS_KEYS.ACTIVE_PROFILE, profileId);
  } catch {
    // Abaikan error storage
  }
}

export async function fetchDashboardStats(profileId?: string): Promise<DashboardAggregateStats> {
  try {
    const qs = profileId && profileId !== 'all' ? `?profileId=${encodeURIComponent(profileId)}` : '';
    return await fetchJson<DashboardAggregateStats>(`/api/dashboard/stats${qs}`);
  } catch {
    let list = readLocal<SessionRecord[]>(LS_KEYS.SESSIONS, []);
    if (profileId && profileId !== 'all') {
      list = list.filter((s) => (s.profileId || 'default') === profileId);
    }
    const n = list.length;
    return {
      totalSessions: n,
      totalDurationSec: Number(list.reduce((s, r) => s + r.durationSec, 0).toFixed(1)),
      totalBlinks: list.reduce((s, r) => s + r.totalBlinks, 0),
      totalYawns: list.reduce((s, r) => s + r.totalYawns, 0),
      totalAlerts: list.reduce((s, r) => s + r.totalAlerts, 0),
      avgEar: n ? Number((list.reduce((s, r) => s + r.avgEar, 0) / n).toFixed(3)) : 0,
      avgMar: n ? Number((list.reduce((s, r) => s + r.avgMar, 0) / n).toFixed(3)) : 0,
      avgPerclos: n ? Number((list.reduce((s, r) => s + r.avgPerclos, 0) / n).toFixed(1)) : 0,
    };
  }
}

export async function fetchSessions(filters?: {
  q?: string;
  method?: string;
  date?: string;
  profileId?: string;
}): Promise<SessionRecord[]> {
  try {
    const params = new URLSearchParams();
    if (filters?.q) params.set('q', filters.q);
    if (filters?.method && filters.method !== 'all') params.set('method', filters.method);
    if (filters?.date) params.set('date', filters.date);
    if (filters?.profileId && filters.profileId !== 'all') {
      params.set('profileId', filters.profileId);
    }
    const qs = params.toString();
    const data = await fetchJson<{ sessions: SessionRecord[] }>(
      `/api/sessions${qs ? `?${qs}` : ''}`
    );
    return data.sessions;
  } catch {
    let list = readLocal<SessionRecord[]>(LS_KEYS.SESSIONS, []);
    if (filters?.q) {
      const q = filters.q.toLowerCase();
      list = list.filter(
        (s) =>
          s.sessionId.toLowerCase().includes(q) ||
          s.videoName.toLowerCase().includes(q)
      );
    }
    if (filters?.method && filters.method !== 'all') {
      list = list.filter((s) => s.detectionMethod === filters.method);
    }
    if (filters?.date) {
      list = list.filter((s) => s.startedAt.slice(0, 10) === filters.date);
    }
    if (filters?.profileId && filters.profileId !== 'all') {
      list = list.filter((s) => (s.profileId || 'default') === filters.profileId);
    }
    return list;
  }
}

export async function fetchSessionById(sessionId: string): Promise<SessionRecord | null> {
  try {
    const data = await fetchJson<{ session: SessionRecord }>(
      `/api/sessions/${encodeURIComponent(sessionId)}`
    );
    return data.session;
  } catch {
    const list = readLocal<SessionRecord[]>(LS_KEYS.SESSIONS, []);
    return list.find((s) => s.sessionId === sessionId) ?? null;
  }
}

export async function saveSessionRecord(result: AnalysisResult): Promise<void> {
  const profileId = result.summary.profileId || 'default';
  const record: SessionRecord = {
    sessionId: result.summary.sessionId,
    profileId,
    startedAt: result.summary.startedAt,
    endedAt: result.summary.endedAt,
    detectionMethod: result.summary.detectionMethod,
    videoName: result.summary.videoName,
    durationSec: result.summary.videoDuration,
    totalBlinks: result.summary.blinkEstimateCount,
    blinksPerMinute: result.summary.blinksPerMinute,
    totalYawns: result.summary.yawnEventCount,
    avgEar: result.summary.avgEar,
    avgMar: result.summary.avgMar,
    avgPerclos: result.summary.perclos,
    maxPerclos: result.summary.maxRollingPerclos,
    totalAlerts: result.summary.totalAlerts,
    vigilanceStatus: result.summary.vigilanceStatus,
    drowsinessLevel: result.summary.drowsinessLevel,
    drowsinessScore: result.summary.drowsinessScore,
    recommendation: result.summary.recommendation,
    classificationReasons: result.summary.classificationReasons,
    summary: result.summary,
    config: result.config,
    frames: downsampleFramesEvenly(result.frames, 350),
    blinks: result.blinks,
    events: result.events,
    alerts: result.alerts,
  };

  try {
    await fetchJson(`/api/sessions?profileId=${encodeURIComponent(profileId)}`, {
      method: 'POST',
      body: JSON.stringify({
        summary: { ...result.summary, profileId },
        config: result.config,
        frames: result.frames,
        blinks: result.blinks,
        events: result.events,
        alerts: result.alerts,
      }),
    });
  } catch {
    // Fallback local storage dengan downsampling merata seluruh durasi
    const list = readLocal<SessionRecord[]>(LS_KEYS.SESSIONS, []).filter(
      (s) => s.sessionId !== record.sessionId
    );
    const trimmed: SessionRecord = {
      ...record,
      frames: record.frames.map((f) => ({
        ...f,
        eyePoints: undefined,
        mouthPoints: undefined,
        mouthMar8: undefined,
        faceOvalPoints: undefined,
      })),
    };
    list.unshift(trimmed);
    writeLocal(LS_KEYS.SESSIONS, list.slice(0, 30));
    addPendingItem('sessionIds', record.sessionId);
  }
}

export async function deleteSessionById(sessionId: string): Promise<void> {
  try {
    await fetchJson(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  } catch {
    const list = readLocal<SessionRecord[]>(LS_KEYS.SESSIONS, []).filter(
      (s) => s.sessionId !== sessionId
    );
    writeLocal(LS_KEYS.SESSIONS, list);
  }
}

export async function clearAllSessions(): Promise<void> {
  try {
    await fetchJson('/api/sessions', { method: 'DELETE' });
  } catch {
    writeLocal(LS_KEYS.SESSIONS, []);
  }
}

export async function loadSettings(profileId = 'default'): Promise<AnalysisConfig> {
  const lsKey = `${LS_KEYS.SETTINGS}_${profileId}`;
  try {
    const data = await fetchJson<{ config: Partial<AnalysisConfig> | null }>(
      `/api/settings?profileId=${encodeURIComponent(profileId)}`
    );
    if (data.config) {
      return { ...DEFAULT_ANALYSIS_CONFIG, ...data.config };
    }
  } catch {
    const local = readLocal<Partial<AnalysisConfig> | null>(lsKey, null);
    if (local) return { ...DEFAULT_ANALYSIS_CONFIG, ...local };
  }
  return { ...DEFAULT_ANALYSIS_CONFIG };
}

export async function saveSettings(
  config: AnalysisConfig,
  profileId = 'default'
): Promise<void> {
  writeLocal(`${LS_KEYS.SETTINGS}_${profileId}`, config);
  try {
    await fetchJson(`/api/settings?profileId=${encodeURIComponent(profileId)}`, {
      method: 'PUT',
      body: JSON.stringify({ config }),
    });
  } catch {
    addPendingItem('settingsProfiles', profileId);
  }
}

export async function loadCalibration(profileId = 'default'): Promise<CalibrationData> {
  const lsKey = `${LS_KEYS.CALIBRATION}_${profileId}`;
  try {
    const data = await fetchJson<{ calibration: CalibrationData | null }>(
      `/api/calibration?profileId=${encodeURIComponent(profileId)}`
    );
    if (data.calibration) {
      return { ...DEFAULT_CALIBRATION, ...data.calibration, profileId };
    }
  } catch {
    const local = readLocal<CalibrationData | null>(lsKey, null);
    if (local) return { ...DEFAULT_CALIBRATION, ...local, profileId };
  }
  return { ...DEFAULT_CALIBRATION, profileId };
}

export async function saveCalibration(
  calibration: CalibrationData,
  profileId = 'default'
): Promise<void> {
  const payload = { ...calibration, profileId };
  writeLocal(`${LS_KEYS.CALIBRATION}_${profileId}`, payload);
  try {
    await fetchJson(`/api/calibration?profileId=${encodeURIComponent(profileId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  } catch {
    addPendingItem('calibrationProfiles', profileId);
  }
}

export async function resetCalibrationStorage(profileId = 'default'): Promise<void> {
  writeLocal(`${LS_KEYS.CALIBRATION}_${profileId}`, {
    ...DEFAULT_CALIBRATION,
    profileId,
  });
  try {
    await fetchJson(`/api/calibration?profileId=${encodeURIComponent(profileId)}`, {
      method: 'DELETE',
    });
  } catch {
    // Reset locally
  }
}

export async function fetchEvaluationSamples(): Promise<EvaluationSample[]> {
  try {
    const data = await fetchJson<{ samples: EvaluationSample[] }>('/api/evaluations');
    return data.samples;
  } catch {
    return readLocal<EvaluationSample[]>(LS_KEYS.EVALUATIONS, []);
  }
}

export async function saveEvaluationSample(sample: EvaluationSample): Promise<void> {
  try {
    await fetchJson('/api/evaluations', {
      method: 'POST',
      body: JSON.stringify(sample),
    });
  } catch {
    const list = readLocal<EvaluationSample[]>(LS_KEYS.EVALUATIONS, []).filter(
      (s) => s.id !== sample.id
    );
    list.unshift(sample);
    writeLocal(LS_KEYS.EVALUATIONS, list);
    addPendingItem('evaluationIds', sample.id);
  }
}

export async function deleteEvaluationSample(id: string): Promise<void> {
  try {
    await fetchJson(`/api/evaluations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch {
    const list = readLocal<EvaluationSample[]>(LS_KEYS.EVALUATIONS, []).filter(
      (s) => s.id !== id
    );
    writeLocal(LS_KEYS.EVALUATIONS, list);
  }
}

export async function syncOfflineDataToServer(): Promise<number> {
  const pending = readPendingQueue();
  const hasAny =
    pending.sessionIds.length > 0 ||
    pending.evaluationIds.length > 0 ||
    pending.settingsProfiles.length > 0 ||
    pending.calibrationProfiles.length > 0;
  if (!hasAny) return 0;

  const health = await checkApiHealth();
  if (!health.online) return 0;

  let syncedCount = 0;
  const remaining: OfflinePendingQueue = {
    sessionIds: [],
    evaluationIds: [],
    settingsProfiles: [],
    calibrationProfiles: [],
  };

  const localSessions = readLocal<SessionRecord[]>(LS_KEYS.SESSIONS, []);
  for (const sid of pending.sessionIds) {
    const rec = localSessions.find((s) => s.sessionId === sid);
    if (!rec) continue;
    try {
      const profileId = rec.profileId || 'default';
      await fetchJson(`/api/sessions?profileId=${encodeURIComponent(profileId)}`, {
        method: 'POST',
        body: JSON.stringify({
          summary: { ...rec.summary, profileId },
          config: rec.config,
          frames: rec.frames,
          blinks: rec.blinks,
          events: rec.events,
          alerts: rec.alerts,
        }),
      });
      syncedCount += 1;
    } catch {
      remaining.sessionIds.push(sid);
    }
  }

  const localEvals = readLocal<EvaluationSample[]>(LS_KEYS.EVALUATIONS, []);
  for (const eid of pending.evaluationIds) {
    const sample = localEvals.find((e) => e.id === eid);
    if (!sample) continue;
    try {
      await fetchJson('/api/evaluations', {
        method: 'POST',
        body: JSON.stringify(sample),
      });
      syncedCount += 1;
    } catch {
      remaining.evaluationIds.push(eid);
    }
  }

  for (const pid of pending.settingsProfiles) {
    const cfg = readLocal<AnalysisConfig | null>(`${LS_KEYS.SETTINGS}_${pid}`, null);
    if (!cfg) continue;
    try {
      await fetchJson(`/api/settings?profileId=${encodeURIComponent(pid)}`, {
        method: 'PUT',
        body: JSON.stringify({ config: cfg }),
      });
      syncedCount += 1;
    } catch {
      remaining.settingsProfiles.push(pid);
    }
  }

  for (const pid of pending.calibrationProfiles) {
    const cal = readLocal<CalibrationData | null>(`${LS_KEYS.CALIBRATION}_${pid}`, null);
    if (!cal) continue;
    try {
      await fetchJson(`/api/calibration?profileId=${encodeURIComponent(pid)}`, {
        method: 'PUT',
        body: JSON.stringify({ ...cal, profileId: pid }),
      });
      syncedCount += 1;
    } catch {
      remaining.calibrationProfiles.push(pid);
    }
  }

  writeLocal(LS_KEYS.OFFLINE_PENDING, remaining);
  return syncedCount;
}
