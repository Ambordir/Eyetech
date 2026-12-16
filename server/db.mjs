import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = process.env.EYETECH_DB_PATH || path.join(__dirname, 'eyetech.db');

function hasColumn(db, tableName, columnName) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  return cols.some((c) => c.name === columnName);
}

export function initDatabase(dbPath = DEFAULT_DB_PATH) {
  const db = new DatabaseSync(dbPath);

  // Aktifkan foreign keys & WAL mode untuk integritas relasional dan performa stabil
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  // 7 Tabel Relasional utama + tabel profil multi-pengguna
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      session_id TEXT PRIMARY KEY,
      profile_id TEXT NOT NULL DEFAULT 'default',
      started_at TEXT NOT NULL,
      ended_at TEXT NOT NULL,
      detection_method TEXT NOT NULL,
      video_name TEXT NOT NULL,
      duration_sec REAL NOT NULL DEFAULT 0,
      total_blinks INTEGER NOT NULL DEFAULT 0,
      blinks_per_minute REAL NOT NULL DEFAULT 0,
      total_yawns INTEGER NOT NULL DEFAULT 0,
      avg_ear REAL NOT NULL DEFAULT 0,
      avg_mar REAL NOT NULL DEFAULT 0,
      avg_perclos REAL NOT NULL DEFAULT 0,
      max_perclos REAL NOT NULL DEFAULT 0,
      total_alerts INTEGER NOT NULL DEFAULT 0,
      vigilance_status TEXT NOT NULL DEFAULT 'NORMAL',
      drowsiness_level TEXT NOT NULL DEFAULT 'Normal',
      drowsiness_score INTEGER NOT NULL DEFAULT 0,
      recommendation TEXT NOT NULL DEFAULT '',
      classification_reasons_json TEXT NOT NULL DEFAULT '[]',
      summary_json TEXT NOT NULL DEFAULT '{}',
      config_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS detection_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL UNIQUE,
      frames_json TEXT NOT NULL DEFAULT '[]',
      blinks_json TEXT NOT NULL DEFAULT '[]',
      events_json TEXT NOT NULL DEFAULT '[]',
      FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      timestamp_sec REAL NOT NULL DEFAULT 0,
      occurred_at TEXT NOT NULL,
      level TEXT NOT NULL,
      message TEXT NOT NULL,
      reasons_json TEXT NOT NULL DEFAULT '[]',
      ear REAL NOT NULL DEFAULT 0,
      mar REAL NOT NULL DEFAULT 0,
      perclos REAL NOT NULL DEFAULT 0,
      pitch REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analytics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL UNIQUE,
      status_distribution_json TEXT NOT NULL DEFAULT '{}',
      processing_fps REAL NOT NULL DEFAULT 0,
      processing_time_sec REAL NOT NULL DEFAULT 0,
      face_detection_rate REAL NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS calibration_data (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      is_calibrated INTEGER NOT NULL DEFAULT 0,
      baseline_open_ear REAL NOT NULL DEFAULT 0.30,
      baseline_closed_ear REAL NOT NULL DEFAULT 0.13,
      calibrated_ear_threshold REAL NOT NULL DEFAULT 0.21,
      baseline_mar REAL NOT NULL DEFAULT 0.14,
      calibrated_mar_threshold REAL NOT NULL DEFAULT 0.60,
      baseline_pitch REAL NOT NULL DEFAULT 0,
      calibrated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS evaluation_results (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      condition TEXT NOT NULL,
      ground_truth TEXT NOT NULL CHECK (ground_truth IN ('drowsy', 'normal')),
      predicted TEXT NOT NULL CHECK (predicted IN ('drowsy', 'normal')),
      fps REAL NOT NULL DEFAULT 0,
      processing_time_ms REAL NOT NULL DEFAULT 0,
      face_detection_rate REAL NOT NULL DEFAULT 100,
      session_id TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      profile_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS profile_settings (
      profile_id TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (profile_id) REFERENCES profiles(profile_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS profile_calibrations (
      profile_id TEXT PRIMARY KEY,
      is_calibrated INTEGER NOT NULL DEFAULT 0,
      baseline_open_ear REAL NOT NULL DEFAULT 0.30,
      baseline_closed_ear REAL NOT NULL DEFAULT 0.13,
      calibrated_ear_threshold REAL NOT NULL DEFAULT 0.21,
      baseline_mar REAL NOT NULL DEFAULT 0.14,
      calibrated_mar_threshold REAL NOT NULL DEFAULT 0.60,
      baseline_pitch REAL NOT NULL DEFAULT 0,
      calibrated_at TEXT,
      FOREIGN KEY (profile_id) REFERENCES profiles(profile_id) ON DELETE CASCADE
    );
  `);

  // Migrasi aman untuk DB versi sebelumnya
  if (!hasColumn(db, 'sessions', 'profile_id')) {
    db.exec(`ALTER TABLE sessions ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'default';`);
  }
  if (!hasColumn(db, 'calibration_data', 'calibrated_mar_threshold')) {
    db.exec(
      `ALTER TABLE calibration_data ADD COLUMN calibrated_mar_threshold REAL NOT NULL DEFAULT 0.60;`
    );
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sessions_started_at ON sessions(started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_profile_id ON sessions(profile_id);
    CREATE INDEX IF NOT EXISTS idx_alerts_session_id ON alerts(session_id);
    CREATE INDEX IF NOT EXISTS idx_eval_condition ON evaluation_results(condition);
  `);

  // Pastikan profil bawaan selalu tersedia
  db.prepare(`
    INSERT OR IGNORE INTO profiles (profile_id, name, notes)
    VALUES ('default', 'Profil Utama', 'Profil bawaan sistem EyeTech')
  `).run();

  // Sinkronkan legacy id=1 ke profil default bila ada
  const legacySettings = db.prepare('SELECT config_json, updated_at FROM user_settings WHERE id = 1').get();
  if (legacySettings) {
    db.prepare(`
      INSERT OR IGNORE INTO profile_settings (profile_id, config_json, updated_at)
      VALUES ('default', ?, ?)
    `).run(legacySettings.config_json, legacySettings.updated_at);
  }

  const legacyCal = db.prepare('SELECT * FROM calibration_data WHERE id = 1').get();
  if (legacyCal) {
    db.prepare(`
      INSERT OR IGNORE INTO profile_calibrations (
        profile_id, is_calibrated, baseline_open_ear, baseline_closed_ear,
        calibrated_ear_threshold, baseline_mar, calibrated_mar_threshold,
        baseline_pitch, calibrated_at
      ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      legacyCal.is_calibrated,
      legacyCal.baseline_open_ear,
      legacyCal.baseline_closed_ear,
      legacyCal.calibrated_ear_threshold,
      legacyCal.baseline_mar,
      legacyCal.calibrated_mar_threshold ?? 0.60,
      legacyCal.baseline_pitch,
      legacyCal.calibrated_at
    );
  }

  return db;
}

export const db = initDatabase(DEFAULT_DB_PATH);

export function getDbPath() {
  return DEFAULT_DB_PATH;
}
