import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initDatabase } from '../server/db.mjs';
import { compactFramesForStorage, createApiServer } from '../server/index.mjs';

function createTempContext() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eyetech-api-'));
  const dbPath = path.join(dir, 'test.db');
  const distDir = path.join(dir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, 'index.html'), '<html><body>EyeTech Dist</body></html>');

  const db = initDatabase(dbPath);
  const server = createApiServer({ db, distDir });

  return {
    dir,
    db,
    server,
    async start() {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      return `http://127.0.0.1:${addr.port}`;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('API Server CRUD penuh: health, profiles, settings, calibration, sessions, evaluations, & static dist', async () => {
  const ctx = createTempContext();
  const baseUrl = await ctx.start();

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.sessionsCount, 0);

    // 2. Static SPA serving
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /EyeTech Dist/);

    // 3. Profiles CRUD + Proteksi profil default
    const profRes = await fetch(`${baseUrl}/api/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Pengemudi B' }),
    });
    assert.equal(profRes.status, 201);
    const createdProf = await profRes.json();
    const profId = createdProf.profile.profileId;

    const delDefaultRes = await fetch(`${baseUrl}/api/profiles/default`, {
      method: 'DELETE',
    });
    assert.equal(delDefaultRes.status, 400);

    // 4. Settings & Calibration per profile
    const putSet = await fetch(`${baseUrl}/api/settings?profileId=${profId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: { earThreshold: 0.19, marThreshold: 0.64 } }),
    });
    assert.equal(putSet.status, 200);

    const getSetProf = await (await fetch(`${baseUrl}/api/settings?profileId=${profId}`)).json();
    assert.equal(getSetProf.config.earThreshold, 0.19);
    const getSetDef = await (await fetch(`${baseUrl}/api/settings?profileId=default`)).json();
    assert.equal(getSetDef.config, null);

    const putCal = await fetch(`${baseUrl}/api/calibration?profileId=${profId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isCalibrated: true,
        baselineOpenEar: 0.31,
        baselineClosedEar: 0.12,
        calibratedEarThreshold: 0.19,
        baselineMar: 0.15,
        calibratedMarThreshold: 0.59,
        baselinePitch: 2.4,
      }),
    });
    assert.equal(putCal.status, 200);
    const getCal = await (await fetch(`${baseUrl}/api/calibration?profileId=${profId}`)).json();
    assert.equal(getCal.calibration.isCalibrated, true);
    assert.equal(getCal.calibration.calibratedMarThreshold, 0.59);

    // 5. Save Session + Alert normalization (tanpa double-prefix)
    const sessionPayload = {
      summary: {
        sessionId: 'VID-TEST-100',
        profileId: profId,
        detectionMethod: 'upload_video',
        startedAt: '2026-12-14T07:00:00.000Z',
        endedAt: '2026-12-14T07:00:20.000Z',
        videoName: 'test_driver.mp4',
        videoDuration: 20,
        blinkEstimateCount: 6,
        blinksPerMinute: 18,
        yawnEventCount: 1,
        avgEar: 0.27,
        avgMar: 0.21,
        perclos: 18.5,
        maxRollingPerclos: 30.0,
        totalAlerts: 1,
        vigilanceStatus: 'WARNING',
        drowsinessLevel: 'Warning',
        drowsinessScore: 42,
        recommendation: 'Istirahat sejenak.',
        classificationReasons: ['PERCLOS naik'],
        statusDistribution: { normal: 16, eyes_closed: 3, yawning: 1, drowsy_both: 0, no_face: 0 },
        processingFps: 15,
        processingTimeSec: 1.3,
        faceDetectionRate: 100,
      },
      config: { earThreshold: 0.19 },
      frames: [
        { frameIndex: 0, timestamp: 0, faceDetected: true, ear: 0.29, mar: 0.14 },
      ],
      blinks: [],
      events: [{ id: 'yawn-4.00', type: 'yawn', label: 'Menguap', startTime: 4, endTime: 6, duration: 2, peakValue: 0.72, metricUnit: 'MAR', severity: 'Ringan' }],
      alerts: [
        {
          id: 'alert-1-4.00',
          sessionId: 'VID-TEST-100',
          timestampSec: 4.0,
          occurredAt: '2026-12-14T07:00:04.000Z',
          level: 'WARNING',
          message: 'Warning',
          reasons: ['Menguap'],
          ear: 0.26,
          mar: 0.72,
          perclos: 18.5,
          pitch: 3.1,
        },
      ],
    };

    const postSess = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sessionPayload),
    });
    assert.equal(postSess.status, 201);

    // Re-save untuk memastikan alert id tidak berprefiks ganda
    const rePost = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...sessionPayload,
        alerts: [{ ...sessionPayload.alerts[0], id: 'VID-TEST-100-alert-1-4.00' }],
      }),
    });
    assert.equal(rePost.status, 201);

    const detail = await (await fetch(`${baseUrl}/api/sessions/VID-TEST-100`)).json();
    assert.equal(detail.session.alerts[0].id, 'VID-TEST-100-alert-1-4.00');
    assert.equal(detail.session.profileId, profId);

    // Dashboard stats
    const stats = await (await fetch(`${baseUrl}/api/dashboard/stats`)).json();
    assert.equal(stats.totalSessions, 1);
    assert.equal(stats.totalYawns, 1);

    // 6. Evaluations
    const evalPost = await fetch(`${baseUrl}/api/evaluations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'eval-1',
        label: 'Sampel 1',
        condition: 'Pencahayaan Terang',
        groundTruth: 'drowsy',
        predicted: 'drowsy',
        fps: 20,
        processingTimeMs: 50,
        faceDetectionRate: 100,
      }),
    });
    assert.equal(evalPost.status, 201);
    const evalList = await (await fetch(`${baseUrl}/api/evaluations`)).json();
    assert.equal(evalList.samples.length, 1);

    // 7. Cascade delete session + 404 check
    const delSess = await fetch(`${baseUrl}/api/sessions/VID-TEST-100`, {
      method: 'DELETE',
    });
    assert.equal(delSess.status, 200);
    const notFound = await fetch(`${baseUrl}/api/sessions/VID-TEST-100`);
    assert.equal(notFound.status, 404);
  } finally {
    await ctx.close();
  }
});

test('API Server menjaga settings/calibration saat profil di-update, mendukung pagination, validasi input, & gzip static', async () => {
  const ctx = createTempContext();
  fs.writeFileSync(
    path.join(ctx.dir, 'dist', 'app.js'),
    'console.log("EyeTech static bundle gzip test");'.repeat(20)
  );
  const baseUrl = await ctx.start();

  try {
    // 1. Buat profil & simpan settings + calibration
    const pRes = await fetch(`${baseUrl}/api/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: 'supir-1', name: 'Supir Awal', notes: 'Shift pagi' }),
    });
    assert.equal(pRes.status, 201);

    await fetch(`${baseUrl}/api/settings?profileId=supir-1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: { earThreshold: 0.18 } }),
    });
    await fetch(`${baseUrl}/api/calibration?profileId=supir-1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isCalibrated: true,
        baselineOpenEar: 0.30,
        baselineClosedEar: 0.12,
        calibratedEarThreshold: 0.18,
      }),
    });

    // 2. Upsert ulang profil yang sama -> settings & calibration TIDAK boleh terhapus cascade
    const upsertRes = await fetch(`${baseUrl}/api/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: 'supir-1', name: 'Supir Revisi', notes: 'Shift malam' }),
    });
    assert.equal(upsertRes.status, 201);
    const upserted = await upsertRes.json();
    assert.equal(upserted.profile.name, 'Supir Revisi');

    const keptSet = await (await fetch(`${baseUrl}/api/settings?profileId=supir-1`)).json();
    assert.equal(keptSet.config.earThreshold, 0.18);
    const keptCal = await (await fetch(`${baseUrl}/api/calibration?profileId=supir-1`)).json();
    assert.equal(keptCal.calibration.isCalibrated, true);

    // 3. Validasi input 400
    const badSess = await fetch(`${baseUrl}/api/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ summary: { videoName: 'no_id.mp4' } }),
    });
    assert.equal(badSess.status, 400);

    const badCfg = await fetch(`${baseUrl}/api/settings?profileId=supir-1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: [1, 2, 3] }),
    });
    assert.equal(badCfg.status, 400);

    // 4. Pagination sesi & filter profileId
    for (let i = 1; i <= 3; i++) {
      await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: {
            sessionId: `SESS-PAG-${i}`,
            profileId: 'supir-1',
            startedAt: `2026-12-15T0${i}:00:00.000Z`,
            videoName: `vid_${i}.mp4`,
          },
        }),
      });
    }
    const page1 = await (
      await fetch(`${baseUrl}/api/sessions?profileId=supir-1&limit=2&offset=0`)
    ).json();
    assert.equal(page1.total, 3);
    assert.equal(page1.sessions.length, 2);
    assert.equal(page1.sessions[0].sessionId, 'SESS-PAG-3');

    // 5. Gzip static asset + same-host CORS
    const addrPort = new URL(baseUrl).port;
    const jsRes = await fetch(`${baseUrl}/app.js`, {
      headers: {
        Origin: `https://127.0.0.1:${addrPort}`,
        'Accept-Encoding': 'gzip',
      },
    });
    assert.equal(jsRes.status, 200);
    assert.equal(jsRes.headers.get('access-control-allow-origin'), `https://127.0.0.1:${addrPort}`);
    assert.match(await jsRes.text(), /EyeTech static bundle gzip test/);

    // 6. compactFramesForStorage downsampling > 1200 frames
    const bigFrames = Array.from({ length: 2400 }, (_, i) => ({
      frameIndex: i,
      timestamp: i * 0.1,
      faceDetected: true,
      faceOvalPoints: Array.from({ length: 36 }, (__, p) => ({ x: p / 40, y: 0.5 })),
    }));
    const compacted = compactFramesForStorage(bigFrames);
    assert.ok(compacted.length <= 1200);
    assert.ok((compacted[0].faceOvalPoints?.length ?? 0) <= 18);
  } finally {
    await ctx.close();
  }
});
