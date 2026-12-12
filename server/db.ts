import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';

const dbPath = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.resolve(process.cwd(), 'predictiq.db');

export const db = new DatabaseSync(dbPath);

db.exec(`PRAGMA journal_mode = WAL;`);
db.exec(`PRAGMA synchronous = NORMAL;`);
db.exec(`PRAGMA temp_store = MEMORY;`);
db.exec(`PRAGMA cache_size = -16000;`);
db.exec(`PRAGMA foreign_keys = ON;`);
db.exec(`PRAGMA busy_timeout = 5000;`);

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'engineer',
      organization TEXT DEFAULT 'Synergy-X Industrial Lab',
      warning_threshold INTEGER NOT NULL DEFAULT 30,
      critical_threshold INTEGER NOT NULL DEFAULT 75,
      email_notifications INTEGER NOT NULL DEFAULT 0,
      in_app_notifications INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS machines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      machine_type TEXT NOT NULL,
      location TEXT NOT NULL,
      installation_date TEXT NOT NULL,
      health_status TEXT NOT NULL DEFAULT 'Healthy',
      latest_risk_score REAL NOT NULL DEFAULT 12.0,
      baseline_temp REAL NOT NULL DEFAULT 62.0,
      baseline_vibration REAL NOT NULL DEFAULT 2.1,
      baseline_pressure REAL NOT NULL DEFAULT 6.4,
      baseline_rpm REAL NOT NULL DEFAULT 1800.0,
      baseline_current REAL NOT NULL DEFAULT 18.5,
      last_reading_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 1,
      owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sensor_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
      temperature REAL NOT NULL,
      vibration REAL NOT NULL,
      pressure REAL NOT NULL,
      rpm REAL NOT NULL,
      current REAL NOT NULL,
      operating_hours REAL NOT NULL,
      data_source TEXT NOT NULL DEFAULT 'manual',
      was_imputed INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS model_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version_tag TEXT NOT NULL UNIQUE,
      algorithm TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      training_samples INTEGER NOT NULL DEFAULT 0,
      accuracy REAL,
      precision_score REAL,
      recall_score REAL,
      f1_score REAL,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
      reading_id INTEGER REFERENCES sensor_readings(id) ON DELETE SET NULL,
      model_version TEXT NOT NULL,
      anomaly_score REAL NOT NULL,
      is_anomaly INTEGER NOT NULL DEFAULT 0,
      supervised_probability REAL,
      risk_score REAL NOT NULL,
      risk_category TEXT NOT NULL,
      confidence_note TEXT NOT NULL,
      contributing_factors TEXT NOT NULL,
      recommended_action TEXT NOT NULL,
      explanation TEXT NOT NULL,
      data_source TEXT NOT NULL DEFAULT 'manual',
      predicted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_code TEXT NOT NULL UNIQUE,
      machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
      prediction_id INTEGER REFERENCES predictions(id) ON DELETE SET NULL,
      alert_type TEXT NOT NULL,
      risk_score REAL NOT NULL,
      severity TEXT NOT NULL,
      description TEXT NOT NULL,
      suggested_action TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'New',
      acknowledged_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
      prediction_id INTEGER REFERENCES predictions(id) ON DELETE SET NULL,
      alert_id INTEGER REFERENCES alerts(id) ON DELETE SET NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      outcome TEXT NOT NULL,
      notes TEXT,
      used_in_training INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS training_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      triggered_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      previous_version TEXT,
      candidate_version TEXT NOT NULL,
      samples_used INTEGER NOT NULL,
      confirmed_failures INTEGER NOT NULL,
      false_alarms INTEGER NOT NULL,
      previous_f1 REAL,
      candidate_f1 REAL,
      candidate_accuracy REAL,
      candidate_precision REAL,
      candidate_recall REAL,
      deployed INTEGER NOT NULL DEFAULT 0,
      decision_reason TEXT NOT NULL,
      trained_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_readings_machine_time ON sensor_readings(machine_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_readings_recorded_at ON sensor_readings(recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_predictions_machine_time ON predictions(machine_id, predicted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_predictions_predicted_at ON predictions(predicted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_alerts_status_severity ON alerts(status, severity);
    CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON alerts(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_feedback_machine ON feedback(machine_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback(created_at DESC);
  `);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function seedDemoDataset(forceReset = false): void {
  if (forceReset) {
    db.exec(`
      DELETE FROM feedback;
      DELETE FROM alerts;
      DELETE FROM predictions;
      DELETE FROM sensor_readings;
      DELETE FROM training_history;
      DELETE FROM model_versions;
      DELETE FROM machines;
    `);
  }

  const machineCountRow = db.prepare(`SELECT COUNT(*) AS count FROM machines`).get() as { count: number };
  if (machineCountRow.count > 0) return;

  // Ensure initial model version exists (unsupervised Isolation Forest baseline v1.0)
  db.prepare(`
    INSERT OR IGNORE INTO model_versions (
      version_tag, algorithm, is_active, training_samples, accuracy, precision_score, recall_score, f1_score, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'v1.0-iforest',
    'Isolation Forest + Per-Machine Z-Score Baseline',
    1,
    120,
    null,
    null,
    null,
    null,
    'Initial unsupervised anomaly detection baseline. Supervised evaluation metrics appear once sufficient confirmed feedback is labelled and retrained.'
  );

  const demoMachines = [
    {
      code: 'CNC-M101',
      name: 'Haas VF-4 Vertical Mill',
      type: 'CNC Milling Center',
      location: 'Bay A · Precision Machining',
      installDate: '2024-03-14',
      baseTemp: 61.5,
      baseVib: 1.9,
      basePress: 6.2,
      baseRpm: 3200,
      baseCurr: 21.4,
      profile: 'warning',
    },
    {
      code: 'COMP-R202',
      name: 'Atlas Copco GA-45 Compressor',
      type: 'Rotary Screw Compressor',
      location: 'Bay B · Pneumatic Utility',
      installDate: '2023-11-02',
      baseTemp: 68.0,
      baseVib: 2.3,
      basePress: 8.5,
      baseRpm: 1780,
      baseCurr: 34.0,
      profile: 'critical',
    },
    {
      code: 'PUMP-H305',
      name: 'Grundfos CR-32 Hydraulic Pump',
      type: 'Centrifugal Coolant Pump',
      location: 'Bay A · Coolant Loop',
      installDate: '2025-01-19',
      baseTemp: 52.0,
      baseVib: 1.4,
      basePress: 5.8,
      baseRpm: 1450,
      baseCurr: 14.2,
      profile: 'healthy',
    },
    {
      code: 'TURB-G401',
      name: 'Siemens SGT-100 Drive Unit',
      type: 'Industrial Blower Turbine',
      location: 'Bay C · Thermal Recovery',
      installDate: '2024-07-08',
      baseTemp: 74.0,
      baseVib: 1.7,
      basePress: 4.9,
      baseRpm: 4200,
      baseCurr: 28.5,
      profile: 'healthy',
    },
    {
      code: 'PRESS-S502',
      name: 'Schuler Servo Stamping Press',
      type: 'Hydraulic Forming Press',
      location: 'Bay D · Sheet Fabrication',
      installDate: '2023-08-22',
      baseTemp: 58.0,
      baseVib: 2.6,
      basePress: 12.4,
      baseRpm: 920,
      baseCurr: 41.0,
      profile: 'healthy',
    },
  ];

  const insertMachine = db.prepare(`
    INSERT INTO machines (
      machine_code, name, machine_type, location, installation_date,
      health_status, latest_risk_score, baseline_temp, baseline_vibration,
      baseline_pressure, baseline_rpm, baseline_current, last_reading_at, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const insertReading = db.prepare(`
    INSERT INTO sensor_readings (
      machine_id, temperature, vibration, pressure, rpm, current, operating_hours, data_source, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'simulation', ?)
  `);

  const now = Date.now();

  db.exec('BEGIN');
  try {
    for (const m of demoMachines) {
      const res = insertMachine.run(
        m.code,
        m.name,
        m.type,
        m.location,
        m.installDate,
        'Healthy',
        10,
        m.baseTemp,
        m.baseVib,
        m.basePress,
        m.baseRpm,
        m.baseCurr,
        new Date(now - 300_000).toISOString()
      );
      const machineId = Number(res.lastInsertRowid);

      // Seed 24 deterministic historical simulation readings over the last 48 hours
      let lastTimestamp = '';
      for (let i = 23; i >= 0; i--) {
        const ts = new Date(now - i * 2 * 3600 * 1000).toISOString();
        lastTimestamp = ts;
        const wave = Math.sin(i * 0.65);
        const drift = i < 5 ? (5 - i) : 0;

        let temp = m.baseTemp + wave * 1.4;
        let vib = m.baseVib + Math.cos(i * 0.5) * 0.12;
        let press = m.basePress + wave * 0.18;
        let rpm = m.baseRpm + wave * 28;
        let curr = m.baseCurr + wave * 0.7;

        if (m.profile === 'warning' && drift > 0) {
          temp += drift * 3.1;
          vib += drift * 0.32;
          curr += drift * 1.1;
        } else if (m.profile === 'critical' && drift > 0) {
          temp += drift * 5.2;
          vib += drift * 0.75;
          press -= drift * 0.42;
          curr += drift * 2.1;
        }

        insertReading.run(
          machineId,
          Number(temp.toFixed(2)),
          Number(Math.max(0.2, vib).toFixed(2)),
          Number(Math.max(0.5, press).toFixed(2)),
          Number(Math.max(100, rpm).toFixed(1)),
          Number(Math.max(1, curr).toFixed(2)),
          Number((1420 + (24 - i) * 2).toFixed(1)),
          ts
        );
      }

      db.prepare(`UPDATE machines SET last_reading_at = ? WHERE id = ?`).run(lastTimestamp, machineId);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
