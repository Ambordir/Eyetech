import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { URL, fileURLToPath } from 'node:url';
import { db as defaultDb, getDbPath, initDatabase } from './db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.EYETECH_API_PORT || 3001);
const MAX_BODY_BYTES = 18 * 1024 * 1024; // 18 MB limit (metrics JSON only, never raw video)

const ALLOWED_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:4173',
  'http://127.0.0.1:4173',
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  `https://localhost:${PORT}`,
  `https://127.0.0.1:${PORT}`,
  ...(process.env.EYETECH_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
]);

const COMPRESSIBLE_EXTS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.wasm',
  '.svg',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function isOriginAllowed(req, origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const parsedOrigin = new URL(origin);
    const reqHost = String(req.headers.host || '').split(':')[0];
    if (reqHost && parsedOrigin.hostname === reqHost) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function setSecurityHeaders(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  if (origin && isOriginAllowed(req, origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else if (!origin) {
    res.setHeader('Access-Control-Allow-Origin', 'http://localhost:5173');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Profile-Id');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

function sendJson(req, res, statusCode, payload) {
  setSecurityHeaders(req, res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf-8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function compactPoints(pts, maxPts = 18) {
  if (!Array.isArray(pts) || pts.length === 0) return undefined;
  const step = pts.length > maxPts ? Math.ceil(pts.length / maxPts) : 1;
  const out = [];
  for (let i = 0; i < pts.length; i += step) {
    out.push({
      x: Number(Number(pts[i].x).toFixed(3)),
      y: Number(Number(pts[i].y).toFixed(3)),
    });
  }
  return out;
}

export function compactFramesForStorage(frames) {
  if (!Array.isArray(frames)) return [];
  // Simpan hingga 1200 frame ringkas beserta koordinat oval/hidung/bounds untuk replay telemetri akurat
  const step = frames.length > 1200 ? Math.ceil(frames.length / 1200) : 1;
  const out = [];
  for (let i = 0; i < frames.length; i += step) {
    const f = frames[i];
    out.push({
      frameIndex: f.frameIndex,
      timestamp: f.timestamp,
      faceDetected: Boolean(f.faceDetected),
      leftEar: f.leftEar ?? 0,
      rightEar: f.rightEar ?? 0,
      rawEar: f.rawEar ?? f.ear ?? 0,
      ear: f.ear ?? 0,
      rawMar: f.rawMar ?? f.mar ?? 0,
      mar: f.mar ?? 0,
      rollingPerclos: f.rollingPerclos ?? 0,
      headPose: f.headPose ?? { pitch: 0, yaw: 0, roll: 0, direction: 'Lurus', isDrooping: false },
      isEyeClosed: Boolean(f.isEyeClosed),
      isMouthOpen: Boolean(f.isMouthOpen),
      isDrowsyEyeEvent: Boolean(f.isDrowsyEyeEvent),
      isYawnEvent: Boolean(f.isYawnEvent),
      isHeadDroopEvent: Boolean(f.isHeadDroopEvent),
      eyeClosedDurationSec: f.eyeClosedDurationSec ?? 0,
      vigilanceStatus: f.vigilanceStatus ?? 'NORMAL',
      classificationReasons: f.classificationReasons ?? [],
      status: f.status ?? 'normal',
      noseTip: f.noseTip,
      headBounds: f.headBounds,
      faceOvalPoints: compactPoints(f.faceOvalPoints, 18),
    });
  }
  return out;
}

function hydrateSessionRow(db, row, includeDetails = false) {
  const base = {
    sessionId: row.session_id,
    profileId: row.profile_id || 'default',
    startedAt: row.started_at,
    endedAt: row.ended_at,
    detectionMethod: row.detection_method,
    videoName: row.video_name,
    durationSec: row.duration_sec,
    totalBlinks: row.total_blinks,
    blinksPerMinute: row.blinks_per_minute,
    totalYawns: row.total_yawns,
    avgEar: row.avg_ear,
    avgMar: row.avg_mar,
    avgPerclos: row.avg_perclos,
    maxPerclos: row.max_perclos,
    totalAlerts: row.total_alerts,
    vigilanceStatus: row.vigilance_status,
    drowsinessLevel: row.drowsiness_level,
    drowsinessScore: row.drowsiness_score,
    recommendation: row.recommendation,
    classificationReasons: JSON.parse(row.classification_reasons_json || '[]'),
    summary: JSON.parse(row.summary_json || '{}'),
    config: JSON.parse(row.config_json || '{}'),
    frames: [],
    blinks: [],
    events: [],
    alerts: [],
  };

  if (includeDetails) {
    const det = db
      .prepare('SELECT frames_json, blinks_json, events_json FROM detection_results WHERE session_id = ?')
      .get(row.session_id);
    if (det) {
      base.frames = JSON.parse(det.frames_json || '[]');
      base.blinks = JSON.parse(det.blinks_json || '[]');
      base.events = JSON.parse(det.events_json || '[]');
    }

    const alertRows = db
      .prepare('SELECT * FROM alerts WHERE session_id = ? ORDER BY timestamp_sec ASC')
      .all(row.session_id);
    base.alerts = alertRows.map((a) => ({
      id: a.id,
      sessionId: a.session_id,
      timestampSec: a.timestamp_sec,
      occurredAt: a.occurred_at,
      level: a.level,
      message: a.message,
      reasons: JSON.parse(a.reasons_json || '[]'),
      ear: a.ear,
      mar: a.mar,
      perclos: a.perclos,
      pitch: a.pitch,
    }));
  }

  return base;
}

function getRequestProfileId(req, parsedUrl) {
  const raw =
    parsedUrl.searchParams.get('profileId') ||
    req.headers['x-profile-id'] ||
    'default';
  const cleaned = String(raw).trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned || 'default';
}

function ensureProfileExists(db, profileId) {
  db.prepare(`
    INSERT OR IGNORE INTO profiles (profile_id, name, notes)
    VALUES (?, ?, '')
  `).run(profileId, profileId === 'default' ? 'Profil Utama' : profileId);
}

function tryServeStaticAsset(req, res, pathname, distDir) {
  if (!distDir || !fs.existsSync(path.join(distDir, 'index.html'))) {
    return false;
  }
  const safeRel = path.posix.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
  let targetPath = path.join(distDir, safeRel === '/' ? 'index.html' : safeRel);

  if (!targetPath.startsWith(distDir)) {
    return false;
  }

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    // SPA fallback hanya untuk rute halaman (bukan file aset ber-ekstensi)
    if (path.extname(pathname)) {
      return false;
    }
    targetPath = path.join(distDir, 'index.html');
  }

  const ext = path.extname(targetPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  setSecurityHeaders(req, res);

  const isHtml = ext === '.html';
  const cacheControl = isHtml
    ? 'no-cache'
    : pathname.startsWith('/assets/') || pathname.startsWith('/mediapipe/')
      ? 'public, max-age=86400'
      : 'public, max-age=3600';

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const shouldGzip = COMPRESSIBLE_EXTS.has(ext) && /\bgzip\b/i.test(acceptEncoding);

  const headers = {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
  };
  if (shouldGzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Origin, Accept-Encoding';
    res.writeHead(200, headers);
    fs.createReadStream(targetPath).pipe(zlib.createGzip()).pipe(res);
  } else {
    res.writeHead(200, headers);
    fs.createReadStream(targetPath).pipe(res);
  }
  return true;
}

export function createApiServer(options = {}) {
  const db = options.db || (options.dbPath ? initDatabase(options.dbPath) : defaultDb);
  const distDir = options.distDir ?? DEFAULT_DIST_DIR;

  const requestListener = async (req, res) => {
    if (req.method === 'OPTIONS') {
      setSecurityHeaders(req, res);
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url || '/', `http://localhost:${PORT}`);
    const pathname = parsedUrl.pathname;

    try {
      // 1. Health check
      if (req.method === 'GET' && pathname === '/api/health') {
        const countRow = db.prepare('SELECT COUNT(*) AS count FROM sessions').get();
        const profRow = db.prepare('SELECT COUNT(*) AS count FROM profiles').get();
        return sendJson(req, res, 200, {
          ok: true,
          service: 'EyeTech API',
          database: 'SQLite (node:sqlite)',
          sessionsCount: countRow?.count ?? 0,
          profilesCount: profRow?.count ?? 1,
          timestamp: new Date().toISOString(),
        });
      }

      // 2. Dashboard aggregate statistics
      if (req.method === 'GET' && pathname === '/api/dashboard/stats') {
        const profileFilter = (parsedUrl.searchParams.get('profileId') || '').trim();
        let sql = `
          SELECT
            COUNT(*) AS totalSessions,
            COALESCE(SUM(duration_sec), 0) AS totalDurationSec,
            COALESCE(SUM(total_blinks), 0) AS totalBlinks,
            COALESCE(SUM(total_yawns), 0) AS totalYawns,
            COALESCE(SUM(total_alerts), 0) AS totalAlerts,
            COALESCE(AVG(avg_ear), 0) AS avgEar,
            COALESCE(AVG(avg_mar), 0) AS avgMar,
            COALESCE(AVG(avg_perclos), 0) AS avgPerclos
          FROM sessions
        `;
        const args = [];
        if (profileFilter && profileFilter !== 'all') {
          sql += ' WHERE profile_id = ?';
          args.push(profileFilter);
        }
        const stats = db.prepare(sql).get(...args);
        return sendJson(req, res, 200, {
          totalSessions: Number(stats.totalSessions || 0),
          totalDurationSec: Number(Number(stats.totalDurationSec || 0).toFixed(1)),
          totalBlinks: Number(stats.totalBlinks || 0),
          totalYawns: Number(stats.totalYawns || 0),
          totalAlerts: Number(stats.totalAlerts || 0),
          avgEar: Number(Number(stats.avgEar || 0).toFixed(3)),
          avgMar: Number(Number(stats.avgMar || 0).toFixed(3)),
          avgPerclos: Number(Number(stats.avgPerclos || 0).toFixed(1)),
        });
      }

      // 2b. Profiles CRUD
      if (req.method === 'GET' && pathname === '/api/profiles') {
        const rows = db
          .prepare('SELECT profile_id, name, notes, created_at FROM profiles ORDER BY created_at ASC')
          .all();
        return sendJson(req, res, 200, {
          profiles: rows.map((r) => ({
            profileId: r.profile_id,
            name: r.name,
            notes: r.notes || '',
            createdAt: r.created_at,
          })),
        });
      }

      if (req.method === 'POST' && pathname === '/api/profiles') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        if (!name || name.length > 80) {
          return sendJson(req, res, 400, { error: 'Nama profil wajib diisi (maks 80 karakter).' });
        }
        const rawId =
          String(body.profileId || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]+/g, '-') ||
          `prof-${Date.now().toString(36)}`;
        const notes = String(body.notes || '').trim();
        db.prepare(`
          INSERT INTO profiles (profile_id, name, notes)
          VALUES (?, ?, ?)
          ON CONFLICT(profile_id) DO UPDATE SET
            name = excluded.name,
            notes = excluded.notes
        `).run(rawId, name, notes);
        const savedRow = db
          .prepare('SELECT profile_id, name, notes, created_at FROM profiles WHERE profile_id = ?')
          .get(rawId);
        return sendJson(req, res, 201, {
          ok: true,
          profile: {
            profileId: savedRow.profile_id,
            name: savedRow.name,
            notes: savedRow.notes || '',
            createdAt: savedRow.created_at,
          },
        });
      }

      if (req.method === 'PUT' && pathname.startsWith('/api/profiles/')) {
        const profileId = decodeURIComponent(pathname.replace('/api/profiles/', ''));
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        if (!name || name.length > 80) {
          return sendJson(req, res, 400, { error: 'Nama profil wajib diisi (maks 80 karakter).' });
        }
        const notes = String(body.notes || '').trim();
        const info = db
          .prepare('UPDATE profiles SET name = ?, notes = ? WHERE profile_id = ?')
          .run(name, notes, profileId);
        if (info.changes === 0) {
          return sendJson(req, res, 404, { error: 'Profil tidak ditemukan.' });
        }
        return sendJson(req, res, 200, { ok: true, profileId, name, notes });
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/profiles/')) {
        const profileId = decodeURIComponent(pathname.replace('/api/profiles/', ''));
        if (profileId === 'default') {
          return sendJson(req, res, 400, { error: 'Profil default tidak dapat dihapus.' });
        }
        const info = db.prepare('DELETE FROM profiles WHERE profile_id = ?').run(profileId);
        return sendJson(req, res, 200, { ok: true, deleted: info.changes });
      }

      // 3. List Sessions (with optional search, method, date, profile filter & pagination)
      if (req.method === 'GET' && pathname === '/api/sessions') {
        const q = (parsedUrl.searchParams.get('q') || '').trim();
        const method = (parsedUrl.searchParams.get('method') || '').trim();
        const dateFilter = (parsedUrl.searchParams.get('date') || '').trim();
        const profileFilter = (parsedUrl.searchParams.get('profileId') || '').trim();
        const limitRaw = parseInt(parsedUrl.searchParams.get('limit') || '200', 10);
        const offsetRaw = parseInt(parsedUrl.searchParams.get('offset') || '0', 10);
        const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, limitRaw)) : 200;
        const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;

        let whereSql = ' WHERE 1=1';
        const args = [];
        if (q) {
          whereSql += ' AND (session_id LIKE ? OR video_name LIKE ?)';
          args.push(`%${q}%`, `%${q}%`);
        }
        if (method && method !== 'all') {
          whereSql += ' AND detection_method = ?';
          args.push(method);
        }
        if (dateFilter) {
          whereSql += ' AND substr(started_at, 1, 10) = ?';
          args.push(dateFilter);
        }
        if (profileFilter && profileFilter !== 'all') {
          whereSql += ' AND profile_id = ?';
          args.push(profileFilter);
        }

        const countRow = db
          .prepare(`SELECT COUNT(*) AS total FROM sessions${whereSql}`)
          .get(...args);
        const rows = db
          .prepare(`SELECT * FROM sessions${whereSql} ORDER BY started_at DESC LIMIT ? OFFSET ?`)
          .all(...args, limit, offset);
        const list = rows.map((r) => hydrateSessionRow(db, r, false));
        return sendJson(req, res, 200, {
          sessions: list,
          total: Number(countRow?.total || list.length),
          limit,
          offset,
        });
      }

      // 4. Get Single Session Detail
      if (req.method === 'GET' && pathname.startsWith('/api/sessions/')) {
        const sessionId = decodeURIComponent(pathname.replace('/api/sessions/', ''));
        const row = db
          .prepare('SELECT * FROM sessions WHERE session_id = ?')
          .get(sessionId);
        if (!row) {
          return sendJson(req, res, 404, { error: 'Sesi tidak ditemukan.' });
        }
        return sendJson(req, res, 200, { session: hydrateSessionRow(db, row, true) });
      }

      // 5. Create / Save Session (atomic transaction across 4 tables)
      if (req.method === 'POST' && pathname === '/api/sessions') {
        const body = await readJsonBody(req);
        const summary = body.summary;
        if (!summary || typeof summary !== 'object' || typeof summary.sessionId !== 'string' || !summary.sessionId.trim()) {
          return sendJson(req, res, 400, { error: 'sessionId dan summary wajib disertakan.' });
        }

        const profileId = summary.profileId || getRequestProfileId(req, parsedUrl);
        ensureProfileExists(db, profileId);

        const compactFrames = compactFramesForStorage(body.frames || []);
        const blinks = Array.isArray(body.blinks) ? body.blinks : [];
        const events = Array.isArray(body.events) ? body.events : [];
        const alerts = Array.isArray(body.alerts) ? body.alerts : [];

        db.exec('BEGIN TRANSACTION');
        try {
          db.prepare(`
            INSERT OR REPLACE INTO sessions (
              session_id, profile_id, started_at, ended_at, detection_method, video_name,
              duration_sec, total_blinks, blinks_per_minute, total_yawns,
              avg_ear, avg_mar, avg_perclos, max_perclos, total_alerts,
              vigilance_status, drowsiness_level, drowsiness_score,
              recommendation, classification_reasons_json, summary_json, config_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            summary.sessionId,
            profileId,
            summary.startedAt || new Date().toISOString(),
            summary.endedAt || new Date().toISOString(),
            summary.detectionMethod || 'upload_video',
            summary.videoName || 'video_digital',
            Number(summary.videoDuration || 0),
            Number(summary.blinkEstimateCount || 0),
            Number(summary.blinksPerMinute || 0),
            Number(summary.yawnEventCount || 0),
            Number(summary.avgEar || 0),
            Number(summary.avgMar || 0),
            Number(summary.perclos || 0),
            Number(summary.maxRollingPerclos || summary.perclos || 0),
            Number(summary.totalAlerts || alerts.length || 0),
            summary.vigilanceStatus || 'NORMAL',
            summary.drowsinessLevel || 'Normal',
            Number(summary.drowsinessScore || 0),
            summary.recommendation || '',
            JSON.stringify(summary.classificationReasons || []),
            JSON.stringify({ ...summary, profileId }),
            JSON.stringify(body.config || {})
          );

          db.prepare(`
            INSERT OR REPLACE INTO detection_results (session_id, frames_json, blinks_json, events_json)
            VALUES (?, ?, ?, ?)
          `).run(
            summary.sessionId,
            JSON.stringify(compactFrames),
            JSON.stringify(blinks),
            JSON.stringify(events)
          );

          db.prepare('DELETE FROM alerts WHERE session_id = ?').run(summary.sessionId);
          const insertAlert = db.prepare(`
            INSERT OR REPLACE INTO alerts (
              id, session_id, timestamp_sec, occurred_at, level, message,
              reasons_json, ear, mar, perclos, pitch
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `);
          for (let idx = 0; idx < alerts.length; idx++) {
            const a = alerts[idx];
            const rawId = String(a.id || `alert-${idx + 1}`);
            const normalizedId = rawId.startsWith(`${summary.sessionId}-`)
              ? rawId
              : `${summary.sessionId}-${rawId}`;
            insertAlert.run(
              normalizedId,
              summary.sessionId,
              Number(a.timestampSec || 0),
              a.occurredAt || new Date().toISOString(),
              a.level || 'WARNING',
              a.message || '',
              JSON.stringify(a.reasons || []),
              Number(a.ear || 0),
              Number(a.mar || 0),
              Number(a.perclos || 0),
              Number(a.pitch || 0)
            );
          }

          db.prepare(`
            INSERT OR REPLACE INTO analytics (
              session_id, status_distribution_json, processing_fps,
              processing_time_sec, face_detection_rate
            ) VALUES (?, ?, ?, ?, ?)
          `).run(
            summary.sessionId,
            JSON.stringify(summary.statusDistribution || {}),
            Number(summary.processingFps || 0),
            Number(summary.processingTimeSec || 0),
            Number(summary.faceDetectionRate || 0)
          );

          db.exec('COMMIT');
        } catch (txErr) {
          db.exec('ROLLBACK');
          throw txErr;
        }

        return sendJson(req, res, 201, {
          ok: true,
          sessionId: summary.sessionId,
        });
      }

      // 6. Delete Single Session
      if (req.method === 'DELETE' && pathname.startsWith('/api/sessions/')) {
        const sessionId = decodeURIComponent(pathname.replace('/api/sessions/', ''));
        const info = db
          .prepare('DELETE FROM sessions WHERE session_id = ?')
          .run(sessionId);
        return sendJson(req, res, 200, { ok: true, deleted: info.changes });
      }

      // 7. Clear All Sessions
      if (req.method === 'DELETE' && pathname === '/api/sessions') {
        db.exec('DELETE FROM sessions;');
        return sendJson(req, res, 200, { ok: true });
      }

      // 8. Settings GET & PUT (per profile)
      if (req.method === 'GET' && pathname === '/api/settings') {
        const profileId = getRequestProfileId(req, parsedUrl);
        let row = db
          .prepare('SELECT config_json, updated_at FROM profile_settings WHERE profile_id = ?')
          .get(profileId);
        if (!row && profileId === 'default') {
          row = db.prepare('SELECT config_json, updated_at FROM user_settings WHERE id = 1').get();
        }
        return sendJson(req, res, 200, {
          profileId,
          config: row ? JSON.parse(row.config_json) : null,
          updatedAt: row?.updated_at ?? null,
        });
      }

      if (req.method === 'PUT' && pathname === '/api/settings') {
        const profileId = getRequestProfileId(req, parsedUrl);
        const body = await readJsonBody(req);
        if (!body.config || typeof body.config !== 'object' || Array.isArray(body.config)) {
          return sendJson(req, res, 400, { error: 'Payload config tidak valid.' });
        }
        ensureProfileExists(db, profileId);
        const serialized = JSON.stringify(body.config);
        db.prepare(`
          INSERT OR REPLACE INTO profile_settings (profile_id, config_json, updated_at)
          VALUES (?, ?, datetime('now'))
        `).run(profileId, serialized);
        if (profileId === 'default') {
          db.prepare(`
            INSERT OR REPLACE INTO user_settings (id, config_json, updated_at)
            VALUES (1, ?, datetime('now'))
          `).run(serialized);
        }
        return sendJson(req, res, 200, { ok: true, profileId });
      }

      // 9. Calibration GET, PUT, DELETE (per profile)
      if (req.method === 'GET' && pathname === '/api/calibration') {
        const profileId = getRequestProfileId(req, parsedUrl);
        let row = db
          .prepare('SELECT * FROM profile_calibrations WHERE profile_id = ?')
          .get(profileId);
        if (!row && profileId === 'default') {
          row = db.prepare('SELECT * FROM calibration_data WHERE id = 1').get();
        }
        if (!row) {
          return sendJson(req, res, 200, { profileId, calibration: null });
        }
        return sendJson(req, res, 200, {
          profileId,
          calibration: {
            profileId,
            isCalibrated: Boolean(row.is_calibrated),
            baselineOpenEar: row.baseline_open_ear,
            baselineClosedEar: row.baseline_closed_ear,
            calibratedEarThreshold: row.calibrated_ear_threshold,
            baselineMar: row.baseline_mar,
            calibratedMarThreshold: row.calibrated_mar_threshold ?? 0.60,
            baselinePitch: row.baseline_pitch,
            calibratedAt: row.calibrated_at,
          },
        });
      }

      if (req.method === 'PUT' && pathname === '/api/calibration') {
        const profileId = getRequestProfileId(req, parsedUrl);
        const c = await readJsonBody(req);
        ensureProfileExists(db, profileId);
        const vals = [
          c.isCalibrated ? 1 : 0,
          Number(c.baselineOpenEar || 0.30),
          Number(c.baselineClosedEar || 0.13),
          Number(c.calibratedEarThreshold || 0.21),
          Number(c.baselineMar || 0.14),
          Number(c.calibratedMarThreshold || 0.60),
          Number(c.baselinePitch || 0),
          c.calibratedAt || new Date().toISOString(),
        ];
        db.prepare(`
          INSERT OR REPLACE INTO profile_calibrations (
            profile_id, is_calibrated, baseline_open_ear, baseline_closed_ear,
            calibrated_ear_threshold, baseline_mar, calibrated_mar_threshold,
            baseline_pitch, calibrated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(profileId, ...vals);

        if (profileId === 'default') {
          db.prepare(`
            INSERT OR REPLACE INTO calibration_data (
              id, is_calibrated, baseline_open_ear, baseline_closed_ear,
              calibrated_ear_threshold, baseline_mar, calibrated_mar_threshold,
              baseline_pitch, calibrated_at
            ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(...vals);
        }
        return sendJson(req, res, 200, { ok: true, profileId });
      }

      if (req.method === 'DELETE' && pathname === '/api/calibration') {
        const profileId = getRequestProfileId(req, parsedUrl);
        db.prepare('DELETE FROM profile_calibrations WHERE profile_id = ?').run(profileId);
        if (profileId === 'default') {
          db.prepare('DELETE FROM calibration_data WHERE id = 1').run();
        }
        return sendJson(req, res, 200, { ok: true, profileId });
      }

      // 10. Evaluation Samples GET, POST, DELETE
      if (req.method === 'GET' && pathname === '/api/evaluations') {
        const limitRaw = parseInt(parsedUrl.searchParams.get('limit') || '500', 10);
        const offsetRaw = parseInt(parsedUrl.searchParams.get('offset') || '0', 10);
        const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(1000, limitRaw)) : 500;
        const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;

        const countRow = db.prepare('SELECT COUNT(*) AS total FROM evaluation_results').get();
        const rows = db
          .prepare('SELECT * FROM evaluation_results ORDER BY created_at DESC LIMIT ? OFFSET ?')
          .all(limit, offset);
        const samples = rows.map((r) => ({
          id: r.id,
          label: r.label,
          condition: r.condition,
          groundTruth: r.ground_truth,
          predicted: r.predicted,
          fps: r.fps,
          processingTimeMs: r.processing_time_ms,
          faceDetectionRate: r.face_detection_rate,
          sessionId: r.session_id || undefined,
          notes: r.notes || '',
          createdAt: r.created_at,
        }));
        return sendJson(req, res, 200, {
          samples,
          total: Number(countRow?.total || samples.length),
          limit,
          offset,
        });
      }

      if (req.method === 'POST' && pathname === '/api/evaluations') {
        const s = await readJsonBody(req);
        if (!s.id || !s.label || !['drowsy', 'normal'].includes(s.groundTruth) || !['drowsy', 'normal'].includes(s.predicted)) {
          return sendJson(req, res, 400, { error: 'Data sampel evaluasi tidak lengkap/valid.' });
        }
        db.prepare(`
          INSERT OR REPLACE INTO evaluation_results (
            id, label, condition, ground_truth, predicted, fps,
            processing_time_ms, face_detection_rate, session_id, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          s.id,
          s.label,
          s.condition || 'Umum',
          s.groundTruth,
          s.predicted,
          Number(s.fps || 0),
          Number(s.processingTimeMs || 0),
          Number(s.faceDetectionRate ?? 100),
          s.sessionId || null,
          s.notes || '',
          s.createdAt || new Date().toISOString()
        );
        return sendJson(req, res, 201, { ok: true, id: s.id });
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/evaluations/')) {
        const id = decodeURIComponent(pathname.replace('/api/evaluations/', ''));
        db.prepare('DELETE FROM evaluation_results WHERE id = ?').run(id);
        return sendJson(req, res, 200, { ok: true });
      }

      if (req.method === 'DELETE' && pathname === '/api/evaluations') {
        db.exec('DELETE FROM evaluation_results;');
        return sendJson(req, res, 200, { ok: true });
      }

      // 11. Static SPA serving (jika build dist/ tersedia dan bukan /api/*)
      if (!pathname.startsWith('/api/') && req.method === 'GET') {
        if (tryServeStaticAsset(req, res, pathname, distDir)) {
          return;
        }
      }

      return sendJson(req, res, 404, { error: 'Endpoint tidak ditemukan.' });
    } catch (err) {
      if (err?.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(req, res, 413, { error: 'Ukuran payload melebihi batas maksimum.' });
      }
      if (err?.message === 'INVALID_JSON') {
        return sendJson(req, res, 400, { error: 'Format JSON tidak valid.' });
      }
      console.error('[EyeTech API Error]', err);
      return sendJson(req, res, 500, { error: 'Terjadi kesalahan internal pada server.' });
    }
  };

  if (options.httpsKey && options.httpsCert) {
    return https.createServer(
      { key: options.httpsKey, cert: options.httpsCert },
      requestListener
    );
  }
  return http.createServer(requestListener);
}

const isMainEntry =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainEntry) {
  const keyPath = process.env.EYETECH_HTTPS_KEY;
  const certPath = process.env.EYETECH_HTTPS_CERT;
  const useHttps =
    keyPath && certPath && fs.existsSync(keyPath) && fs.existsSync(certPath);

  const server = createApiServer(
    useHttps
      ? {
          httpsKey: fs.readFileSync(keyPath),
          httpsCert: fs.readFileSync(certPath),
        }
      : {}
  );
  const host = useHttps ? '0.0.0.0' : '127.0.0.1';
  const proto = useHttps ? 'https' : 'http';
  server.listen(PORT, host, () => {
    console.log(`[EyeTech API] Running at ${proto}://${host}:${PORT}`);
    console.log(`[EyeTech API] SQLite DB: ${getDbPath()}`);
    if (fs.existsSync(path.join(DEFAULT_DIST_DIR, 'index.html'))) {
      console.log(`[EyeTech API] Production SPA ready at ${proto}://${host}:${PORT}`);
    }
  });
}
