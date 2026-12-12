import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { db, hashPassword, initDatabase, seedDemoDataset, verifyPassword } from './server/db.ts';
import { createSessionToken, getUserById, requireAuth, type AuthedRequest } from './server/auth.ts';
import {
  getActiveModel,
  invalidateMlCaches,
  preprocessReading,
  retrainSupervisedModel,
  runPredictionForReading,
  type MachineBaseline,
  type ReadingInput,
} from './server/ml.ts';
import { evaluateAndCreateAlert, seedInitialPredictionsAndAlerts } from './server/alerts.ts';

initDatabase();
seedDemoDataset(false);
seedInitialPredictionsAndAlerts();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// CORS configuration for decoupled frontend deployments (e.g., Netlify -> Render)
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Lightweight gzip compression for JSON, CSV, and text API responses (> 1 KB)
app.use((req, res, next) => {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) {
    next();
    return;
  }
  const origSend = res.send.bind(res);
  res.send = ((body?: unknown) => {
    const contentType = String(res.getHeader('Content-Type') || '');
    const shouldCompress =
      !res.headersSent &&
      (typeof body === 'string' || Buffer.isBuffer(body)) &&
      Buffer.byteLength(body) > 1024 &&
      /(json|text|javascript|svg|css|csv)/i.test(contentType);

    if (!shouldCompress) {
      return origSend(body as Parameters<typeof origSend>[0]);
    }
    res.setHeader('Content-Encoding', 'gzip');
    res.removeHeader('Content-Length');
    res.setHeader('Vary', 'Accept-Encoding');
    const compressed = zlib.gzipSync(body as string | Buffer, { level: 6 });
    return origSend(compressed);
  }) as typeof res.send;
  next();
});

// ---------------------------------------------------------------------------
// Health & Public Landing Preview
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  const machineCount = (db.prepare(`SELECT COUNT(*) AS count FROM machines`).get() as { count: number }).count;
  const activeModel = getActiveModel();
  res.json({
    status: 'ok',
    service: 'PredictIQ Engine',
    database: 'sqlite',
    machines_registered: machineCount,
    active_model: activeModel.version_tag,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/public/preview', (_req, res) => {
  const machines = db
    .prepare(
      `SELECT id, machine_code, name, machine_type, location, health_status, latest_risk_score, last_reading_at, is_demo
       FROM machines ORDER BY latest_risk_score DESC`
    )
    .all() as Array<{
    id: number;
    machine_code: string;
    name: string;
    machine_type: string;
    location: string;
    health_status: string;
    latest_risk_score: number;
    last_reading_at: string;
    is_demo: number;
  }>;

  const activeAlerts = (
    db.prepare(`SELECT COUNT(*) AS count FROM alerts WHERE status IN ('New', 'Acknowledged')`).get() as { count: number }
  ).count;
  const totalPredictions = (db.prepare(`SELECT COUNT(*) AS count FROM predictions`).get() as { count: number }).count;
  const activeModel = getActiveModel();

  res.json({
    is_demo_preview: true,
    summary: {
      total_machines: machines.length,
      healthy: machines.filter((m) => m.health_status === 'Healthy').length,
      warning: machines.filter((m) => m.health_status === 'Warning').length,
      critical: machines.filter((m) => m.health_status === 'Critical').length,
      active_alerts: activeAlerts,
      total_predictions: totalPredictions,
      active_model_version: activeModel.version_tag,
    },
    machines: machines.slice(0, 4),
  });
});

// ---------------------------------------------------------------------------
// Authentication Routes
// ---------------------------------------------------------------------------
app.post('/api/auth/register', (req, res) => {
  const { full_name, email, password, organization } = req.body ?? {};
  if (typeof full_name !== 'string' || full_name.trim().length < 2) {
    res.status(400).json({ detail: 'Full name must be at least 2 characters.' });
    return;
  }
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    res.status(400).json({ detail: 'Please provide a valid email address.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 8) {
    res.status(400).json({ detail: 'Password must be at least 8 characters long.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(normalizedEmail);
  if (existing) {
    res.status(409).json({ detail: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = hashPassword(password);
  const org = typeof organization === 'string' && organization.trim() ? organization.trim() : 'Industrial Plant Ops';

  const result = db
    .prepare(`INSERT INTO users (full_name, email, password_hash, role, organization, is_demo) VALUES (?, ?, ?, 'engineer', ?, 0)`)
    .run(full_name.trim(), normalizedEmail, passwordHash, org);

  const userId = Number(result.lastInsertRowid);
  const user = getUserById(userId);
  const token = createSessionToken(userId, normalizedEmail);

  res.status(201).json({ access_token: token, token_type: 'bearer', user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    res.status(400).json({ detail: 'Email and password are required.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare(`SELECT id, email, password_hash, is_demo FROM users WHERE email = ?`)
    .get(normalizedEmail) as { id: number; email: string; password_hash: string; is_demo: number } | undefined;

  if (!row || row.is_demo === 1 || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ detail: 'Invalid email or password.' });
    return;
  }

  const user = getUserById(row.id);
  const token = createSessionToken(row.id, row.email);
  res.json({ access_token: token, token_type: 'bearer', user });
});

app.post('/api/auth/demo-session', (_req, res) => {
  const demoEmail = 'evaluator@demo.predictiq.local';
  let row = db.prepare(`SELECT id FROM users WHERE email = ? AND is_demo = 1`).get(demoEmail) as
    | { id: number }
    | undefined;

  if (!row) {
    // Non-loginable random hash so password login never works for the sandbox account
    const lockedHash = `locked:${crypto.randomBytes(24).toString('hex')}`;
    const inserted = db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, organization, is_demo)
         VALUES ('Hackathon Evaluator', ?, ?, 'evaluator', 'Demo Sandbox Plant', 1)`
      )
      .run(demoEmail, lockedHash);
    row = { id: Number(inserted.lastInsertRowid) };
  }

  const user = getUserById(row.id);
  const token = createSessionToken(row.id, demoEmail);
  res.json({ access_token: token, token_type: 'bearer', user, demo_mode: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

app.patch('/api/auth/settings', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const { full_name, organization, warning_threshold, critical_threshold, email_notifications, in_app_notifications } =
    req.body ?? {};

  const warn = Number.isFinite(Number(warning_threshold))
    ? Math.min(90, Math.max(10, Number(warning_threshold)))
    : user.warning_threshold;
  const crit = Number.isFinite(Number(critical_threshold))
    ? Math.min(99, Math.max(warn + 5, Number(critical_threshold)))
    : user.critical_threshold;

  db.prepare(`
    UPDATE users SET
      full_name = ?,
      organization = ?,
      warning_threshold = ?,
      critical_threshold = ?,
      email_notifications = ?,
      in_app_notifications = ?
    WHERE id = ?
  `).run(
    typeof full_name === 'string' && full_name.trim() ? full_name.trim() : user.full_name,
    typeof organization === 'string' && organization.trim() ? organization.trim() : user.organization,
    warn,
    crit,
    email_notifications ? 1 : 0,
    in_app_notifications === false ? 0 : 1,
    user.id
  );

  res.json({ user: getUserById(user.id) });
});

// ---------------------------------------------------------------------------
// Machine CRUD Routes
// ---------------------------------------------------------------------------
app.get('/api/machines', requireAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

  let sql = `SELECT * FROM machines WHERE 1=1`;
  const params: Array<string | number> = [];

  if (status && status !== 'All') {
    sql += ` AND health_status = ?`;
    params.push(status);
  }
  if (search) {
    sql += ` AND (LOWER(name) LIKE ? OR LOWER(machine_code) LIKE ? OR LOWER(location) LIKE ? OR LOWER(machine_type) LIKE ?)`;
    const pat = `%${search}%`;
    params.push(pat, pat, pat, pat);
  }
  sql += ` ORDER BY latest_risk_score DESC, id ASC`;

  const machines = db.prepare(sql).all(...params);
  res.json({ machines });
});

app.get('/api/machines/:id', requireAuth, (req, res) => {
  const machineId = Number(req.params.id);
  if (!Number.isInteger(machineId) || machineId <= 0) {
    res.status(400).json({ detail: 'Invalid machine ID.' });
    return;
  }
  const machine = db.prepare(`SELECT * FROM machines WHERE id = ?`).get(machineId);
  if (!machine) {
    res.status(404).json({ detail: 'Machine not found.' });
    return;
  }

  const readings = db
    .prepare(`SELECT * FROM sensor_readings WHERE machine_id = ? ORDER BY recorded_at DESC LIMIT 60`)
    .all(machineId);

  const predictions = db
    .prepare(`SELECT * FROM predictions WHERE machine_id = ? ORDER BY predicted_at DESC LIMIT 20`)
    .all(machineId)
    .map((p: Record<string, unknown>) => ({
      ...p,
      is_anomaly: Boolean(p.is_anomaly),
      contributing_factors: JSON.parse(String(p.contributing_factors || '[]')),
    }));

  const alerts = db
    .prepare(`SELECT * FROM alerts WHERE machine_id = ? ORDER BY created_at DESC LIMIT 20`)
    .all(machineId);

  res.json({ machine, readings, predictions, alerts });
});

app.post('/api/machines', requireAuth, (req: AuthedRequest, res) => {
  const {
    machine_code,
    name,
    machine_type,
    location,
    installation_date,
    baseline_temp = 60,
    baseline_vibration = 2.0,
    baseline_pressure = 6.0,
    baseline_rpm = 1800,
    baseline_current = 20,
  } = req.body ?? {};

  if (!machine_code || !name || !machine_type || !location || !installation_date) {
    res.status(400).json({ detail: 'Machine code, name, type, location, and installation date are required.' });
    return;
  }

  const code = String(machine_code).trim().toUpperCase();
  const exists = db.prepare(`SELECT id FROM machines WHERE machine_code = ?`).get(code);
  if (exists) {
    res.status(409).json({ detail: `Machine ID ${code} already exists.` });
    return;
  }

  const result = db
    .prepare(`
      INSERT INTO machines (
        machine_code, name, machine_type, location, installation_date,
        health_status, latest_risk_score, baseline_temp, baseline_vibration,
        baseline_pressure, baseline_rpm, baseline_current, is_demo, owner_id
      ) VALUES (?, ?, ?, ?, ?, 'Healthy', 8.0, ?, ?, ?, ?, ?, 0, ?)
    `)
    .run(
      code,
      String(name).trim(),
      String(machine_type).trim(),
      String(location).trim(),
      String(installation_date).trim(),
      Number(baseline_temp) || 60,
      Number(baseline_vibration) || 2.0,
      Number(baseline_pressure) || 6.0,
      Number(baseline_rpm) || 1800,
      Number(baseline_current) || 20,
      req.user!.id
    );

  const created = db.prepare(`SELECT * FROM machines WHERE id = ?`).get(Number(result.lastInsertRowid));
  res.status(201).json({ machine: created });
});

app.put('/api/machines/:id', requireAuth, (req, res) => {
  const machineId = Number(req.params.id);
  const existing = db.prepare(`SELECT * FROM machines WHERE id = ?`).get(machineId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ detail: 'Machine not found.' });
    return;
  }

  const {
    name,
    machine_type,
    location,
    installation_date,
    baseline_temp,
    baseline_vibration,
    baseline_pressure,
    baseline_rpm,
    baseline_current,
  } = req.body ?? {};

  db.prepare(`
    UPDATE machines SET
      name = ?,
      machine_type = ?,
      location = ?,
      installation_date = ?,
      baseline_temp = ?,
      baseline_vibration = ?,
      baseline_pressure = ?,
      baseline_rpm = ?,
      baseline_current = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    name ? String(name).trim() : String(existing.name),
    machine_type ? String(machine_type).trim() : String(existing.machine_type),
    location ? String(location).trim() : String(existing.location),
    installation_date ? String(installation_date).trim() : String(existing.installation_date),
    Number.isFinite(Number(baseline_temp)) ? Number(baseline_temp) : Number(existing.baseline_temp),
    Number.isFinite(Number(baseline_vibration)) ? Number(baseline_vibration) : Number(existing.baseline_vibration),
    Number.isFinite(Number(baseline_pressure)) ? Number(baseline_pressure) : Number(existing.baseline_pressure),
    Number.isFinite(Number(baseline_rpm)) ? Number(baseline_rpm) : Number(existing.baseline_rpm),
    Number.isFinite(Number(baseline_current)) ? Number(baseline_current) : Number(existing.baseline_current),
    machineId
  );

  const updated = db.prepare(`SELECT * FROM machines WHERE id = ?`).get(machineId);
  invalidateMlCaches();
  res.json({ machine: updated });
});

app.delete('/api/machines/:id', requireAuth, (req, res) => {
  const machineId = Number(req.params.id);
  const existing = db.prepare(`SELECT id FROM machines WHERE id = ?`).get(machineId);
  if (!existing) {
    res.status(404).json({ detail: 'Machine not found.' });
    return;
  }
  db.prepare(`DELETE FROM machines WHERE id = ?`).run(machineId);
  invalidateMlCaches();
  res.json({ deleted: true, id: machineId });
});

// ---------------------------------------------------------------------------
// Sensor Readings & CSV Upload
// ---------------------------------------------------------------------------
app.get('/api/readings/template-csv', (_req, res) => {
  const csv = [
    'temperature,vibration,pressure,rpm,current,operating_hours,recorded_at',
    '62.4,2.05,6.3,1820,19.1,1485.0,2026-12-10T08:00:00Z',
    '64.1,2.28,6.2,1845,20.4,1487.0,2026-12-10T10:00:00Z',
    '79.8,4.15,5.4,1910,27.6,1489.0,2026-12-10T12:00:00Z',
  ].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="predictiq_sensor_template.csv"');
  res.send(csv);
});

app.get('/api/readings', requireAuth, (req, res) => {
  const machineId = req.query.machine_id ? Number(req.query.machine_id) : null;
  const limit = Math.min(300, Math.max(10, Number(req.query.limit || 100)));

  const sql = machineId
    ? `SELECT sr.*, m.machine_code, m.name AS machine_name
       FROM sensor_readings sr JOIN machines m ON sr.machine_id = m.id
       WHERE sr.machine_id = ? ORDER BY sr.recorded_at DESC LIMIT ?`
    : `SELECT sr.*, m.machine_code, m.name AS machine_name
       FROM sensor_readings sr JOIN machines m ON sr.machine_id = m.id
       ORDER BY sr.recorded_at DESC LIMIT ?`;

  const readings = machineId ? db.prepare(sql).all(machineId, limit) : db.prepare(sql).all(limit);
  res.json({ readings });
});

app.post('/api/readings', requireAuth, (req: AuthedRequest, res) => {
  const { machine_id, temperature, vibration, pressure, rpm, current, operating_hours, data_source, run_prediction = true } =
    req.body ?? {};

  const machine = db.prepare(`SELECT * FROM machines WHERE id = ?`).get(Number(machine_id)) as
    | MachineBaseline
    | undefined;
  if (!machine) {
    res.status(404).json({ detail: 'Target machine not found.' });
    return;
  }

  const { cleaned, wasImputed, warnings } = preprocessReading(
    { temperature, vibration, pressure, rpm, current, operating_hours },
    machine
  );

  const source =
    data_source === 'simulation' || data_source === 'csv_upload' ? data_source : 'manual';
  const nowIso = new Date().toISOString();

  const inserted = db
    .prepare(`
      INSERT INTO sensor_readings (
        machine_id, temperature, vibration, pressure, rpm, current, operating_hours,
        data_source, was_imputed, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      machine.id,
      cleaned.temperature,
      cleaned.vibration,
      cleaned.pressure,
      cleaned.rpm,
      cleaned.current,
      cleaned.operating_hours,
      source,
      wasImputed ? 1 : 0,
      nowIso
    );

  const readingId = Number(inserted.lastInsertRowid);
  db.prepare(`UPDATE machines SET last_reading_at = ? WHERE id = ?`).run(nowIso, machine.id);

  let predictionRecord = null;
  let alertResult = null;

  if (run_prediction) {
    const pred = runPredictionForReading(machine.id, cleaned);
    const predRes = db
      .prepare(`
        INSERT INTO predictions (
          machine_id, reading_id, model_version, anomaly_score, is_anomaly,
          supervised_probability, risk_score, risk_category, confidence_note,
          contributing_factors, recommended_action, explanation, data_source, predicted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        machine.id,
        readingId,
        pred.model_version,
        pred.anomaly_score,
        pred.is_anomaly ? 1 : 0,
        pred.supervised_probability,
        pred.risk_score,
        pred.risk_category,
        pred.confidence_note,
        JSON.stringify(pred.contributing_factors),
        pred.recommended_action,
        pred.explanation,
        source,
        nowIso
      );

    const predId = Number(predRes.lastInsertRowid);
    alertResult = evaluateAndCreateAlert(
      machine.id,
      predId,
      cleaned,
      pred,
      req.user!.warning_threshold,
      req.user!.critical_threshold
    );

    predictionRecord = { id: predId, ...pred };
  }

  res.status(201).json({
    reading: db.prepare(`SELECT * FROM sensor_readings WHERE id = ?`).get(readingId),
    preprocessing_warnings: warnings,
    prediction: predictionRecord,
    alert: alertResult,
  });
});

app.post('/api/readings/upload-csv', requireAuth, (req: AuthedRequest, res) => {
  const { machine_id, csv_content } = req.body ?? {};
  const machine = db.prepare(`SELECT * FROM machines WHERE id = ?`).get(Number(machine_id)) as
    | MachineBaseline
    | undefined;
  if (!machine) {
    res.status(404).json({ detail: 'Target machine not found.' });
    return;
  }
  if (typeof csv_content !== 'string' || !csv_content.trim()) {
    res.status(400).json({ detail: 'CSV content is empty.' });
    return;
  }

  const lines = csv_content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    res.status(400).json({ detail: 'CSV must include a header row and at least one data row.' });
    return;
  }
  if (lines.length > 501) {
    res.status(400).json({ detail: 'CSV upload is limited to 500 rows per batch.' });
    return;
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const requiredCols = ['temperature', 'vibration', 'pressure', 'rpm', 'current'];
  const missingCols = requiredCols.filter((c) => !headers.includes(c));
  if (missingCols.length > 0) {
    res.status(400).json({ detail: `Missing required CSV columns: ${missingCols.join(', ')}` });
    return;
  }

  const colIdx = (name: string) => headers.indexOf(name);
  let importedCount = 0;
  let imputedCount = 0;
  let alertsTriggered = 0;
  let lastReading: ReadingInput | null = null;
  let lastReadingId = 0;
  let lastTimestamp = new Date().toISOString();

  const insertStmt = db.prepare(`
    INSERT INTO sensor_readings (
      machine_id, temperature, vibration, pressure, rpm, current, operating_hours,
      data_source, was_imputed, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'csv_upload', ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (let i = 1; i < lines.length; i++) {
      const cells = lines[i].split(',').map((c) => c.trim());
      const parseCell = (col: string): number | undefined => {
        const idx = colIdx(col);
        if (idx === -1 || cells[idx] === '' || cells[idx] === undefined) return undefined;
        const num = Number(cells[idx]);
        return Number.isFinite(num) ? num : undefined;
      };

      const { cleaned, wasImputed } = preprocessReading(
        {
          temperature: parseCell('temperature'),
          vibration: parseCell('vibration'),
          pressure: parseCell('pressure'),
          rpm: parseCell('rpm'),
          current: parseCell('current'),
          operating_hours: parseCell('operating_hours') ?? 1500 + i,
        },
        machine
      );

      if (wasImputed) imputedCount++;
      const tsIdx = colIdx('recorded_at');
      const rawTs = tsIdx >= 0 && cells[tsIdx] ? cells[tsIdx] : '';
      const parsedTs = rawTs && !Number.isNaN(Date.parse(rawTs)) ? new Date(rawTs).toISOString() : new Date(Date.now() + i * 60000).toISOString();

      const ins = insertStmt.run(
        machine.id,
        cleaned.temperature,
        cleaned.vibration,
        cleaned.pressure,
        cleaned.rpm,
        cleaned.current,
        cleaned.operating_hours,
        wasImputed ? 1 : 0,
        parsedTs
      );

      importedCount++;
      lastReading = cleaned;
      lastReadingId = Number(ins.lastInsertRowid);
      lastTimestamp = parsedTs;
    }

    db.prepare(`UPDATE machines SET last_reading_at = ? WHERE id = ?`).run(lastTimestamp, machine.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  let latestPrediction = null;
  if (lastReading) {
    const pred = runPredictionForReading(machine.id, lastReading);
    const predRes = db
      .prepare(`
        INSERT INTO predictions (
          machine_id, reading_id, model_version, anomaly_score, is_anomaly,
          supervised_probability, risk_score, risk_category, confidence_note,
          contributing_factors, recommended_action, explanation, data_source, predicted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'csv_upload', ?)
      `)
      .run(
        machine.id,
        lastReadingId,
        pred.model_version,
        pred.anomaly_score,
        pred.is_anomaly ? 1 : 0,
        pred.supervised_probability,
        pred.risk_score,
        pred.risk_category,
        pred.confidence_note,
        JSON.stringify(pred.contributing_factors),
        pred.recommended_action,
        pred.explanation,
        lastTimestamp
      );
    const alertRes = evaluateAndCreateAlert(
      machine.id,
      Number(predRes.lastInsertRowid),
      lastReading,
      pred,
      req.user!.warning_threshold,
      req.user!.critical_threshold
    );
    if (alertRes.alertCreated) alertsTriggered++;
    latestPrediction = { id: Number(predRes.lastInsertRowid), ...pred };
  }

  res.status(201).json({
    imported_rows: importedCount,
    imputed_rows: imputedCount,
    alerts_triggered: alertsTriggered,
    latest_prediction: latestPrediction,
  });
});

// ---------------------------------------------------------------------------
// Predictions Routes
// ---------------------------------------------------------------------------
app.get('/api/predictions', requireAuth, (req, res) => {
  const machineId = req.query.machine_id ? Number(req.query.machine_id) : null;
  const sql = machineId
    ? `SELECT p.*, m.machine_code, m.name AS machine_name
       FROM predictions p JOIN machines m ON p.machine_id = m.id
       WHERE p.machine_id = ? ORDER BY p.predicted_at DESC LIMIT 60`
    : `SELECT p.*, m.machine_code, m.name AS machine_name
       FROM predictions p JOIN machines m ON p.machine_id = m.id
       ORDER BY p.predicted_at DESC LIMIT 60`;

  const rows = (machineId ? db.prepare(sql).all(machineId) : db.prepare(sql).all()) as Array<
    Record<string, unknown>
  >;

  res.json({
    predictions: rows.map((p) => ({
      ...p,
      is_anomaly: Boolean(p.is_anomaly),
      contributing_factors: JSON.parse(String(p.contributing_factors || '[]')),
    })),
  });
});

app.post('/api/predictions/run', requireAuth, (req: AuthedRequest, res) => {
  const { machine_id } = req.body ?? {};
  const machine = db.prepare(`SELECT * FROM machines WHERE id = ?`).get(Number(machine_id)) as
    | (MachineBaseline & { is_demo: number })
    | undefined;
  if (!machine) {
    res.status(404).json({ detail: 'Machine not found.' });
    return;
  }

  const latestReading = db
    .prepare(`SELECT * FROM sensor_readings WHERE machine_id = ? ORDER BY recorded_at DESC LIMIT 1`)
    .get(machine.id) as (ReadingInput & { id: number; data_source: string }) | undefined;

  if (!latestReading) {
    res.status(400).json({ detail: 'No sensor readings available for this machine yet. Add a reading or CSV first.' });
    return;
  }

  const pred = runPredictionForReading(machine.id, latestReading);
  const nowIso = new Date().toISOString();

  const predRes = db
    .prepare(`
      INSERT INTO predictions (
        machine_id, reading_id, model_version, anomaly_score, is_anomaly,
        supervised_probability, risk_score, risk_category, confidence_note,
        contributing_factors, recommended_action, explanation, data_source, predicted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      machine.id,
      latestReading.id,
      pred.model_version,
      pred.anomaly_score,
      pred.is_anomaly ? 1 : 0,
      pred.supervised_probability,
      pred.risk_score,
      pred.risk_category,
      pred.confidence_note,
      JSON.stringify(pred.contributing_factors),
      pred.recommended_action,
      pred.explanation,
      latestReading.data_source,
      nowIso
    );

  const predId = Number(predRes.lastInsertRowid);
  const alertRes = evaluateAndCreateAlert(
    machine.id,
    predId,
    latestReading,
    pred,
    req.user!.warning_threshold,
    req.user!.critical_threshold
  );

  res.status(201).json({
    prediction: {
      id: predId,
      machine_id: machine.id,
      machine_code: machine.machine_code,
      machine_name: machine.name,
      predicted_at: nowIso,
      ...pred,
    },
    alert: alertRes,
  });
});

// ---------------------------------------------------------------------------
// Alerts Routes
// ---------------------------------------------------------------------------
app.get('/api/alerts', requireAuth, (req, res) => {
  const severity = typeof req.query.severity === 'string' ? req.query.severity : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';

  let sql = `
    SELECT a.*, m.machine_code, m.name AS machine_name, m.location
    FROM alerts a
    JOIN machines m ON a.machine_id = m.id
    WHERE 1=1
  `;
  const params: string[] = [];

  if (severity && severity !== 'All') {
    sql += ` AND a.severity = ?`;
    params.push(severity);
  }
  if (status && status !== 'All') {
    sql += ` AND a.status = ?`;
    params.push(status);
  }
  sql += ` ORDER BY a.created_at DESC LIMIT 100`;

  const alerts = db.prepare(sql).all(...params);
  res.json({ alerts });
});

app.patch('/api/alerts/:id/status', requireAuth, (req: AuthedRequest, res) => {
  const alertId = Number(req.params.id);
  const { status, feedback_notes } = req.body ?? {};
  const allowedStatuses = ['New', 'Acknowledged', 'Resolved', 'False Alarm'];

  if (!allowedStatuses.includes(status)) {
    res.status(400).json({ detail: `Status must be one of: ${allowedStatuses.join(', ')}` });
    return;
  }

  const alert = db.prepare(`SELECT * FROM alerts WHERE id = ?`).get(alertId) as
    | { id: number; machine_id: number; prediction_id: number | null; status: string }
    | undefined;

  if (!alert) {
    res.status(404).json({ detail: 'Alert not found.' });
    return;
  }

  db.prepare(`UPDATE alerts SET status = ?, acknowledged_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
    status,
    req.user!.full_name,
    alertId
  );

  // Automatically record feedback if marked Resolved (actual_failure) or False Alarm (false_alarm) via alert action
  if (status === 'False Alarm') {
    const existingFb = db.prepare(`SELECT id FROM feedback WHERE alert_id = ?`).get(alertId);
    if (!existingFb) {
      db.prepare(`
        INSERT INTO feedback (machine_id, prediction_id, alert_id, user_id, outcome, notes)
        VALUES (?, ?, ?, ?, 'false_alarm', ?)
      `).run(
        alert.machine_id,
        alert.prediction_id,
        alertId,
        req.user!.id,
        typeof feedback_notes === 'string' && feedback_notes.trim()
          ? feedback_notes.trim()
          : 'Marked as false alarm during alert triage.'
      );
    }
  }

  const updated = db
    .prepare(`SELECT a.*, m.machine_code, m.name AS machine_name FROM alerts a JOIN machines m ON a.machine_id = m.id WHERE a.id = ?`)
    .get(alertId);

  res.json({ alert: updated });
});

// ---------------------------------------------------------------------------
// Feedback & Self-Learning Retraining Routes
// ---------------------------------------------------------------------------
app.get('/api/feedback', requireAuth, (_req, res) => {
  const records = db
    .prepare(`
      SELECT f.*, m.machine_code, m.name AS machine_name, u.full_name AS submitted_by
      FROM feedback f
      JOIN machines m ON f.machine_id = m.id
      LEFT JOIN users u ON f.user_id = u.id
      ORDER BY f.created_at DESC LIMIT 100
    `)
    .all()
    .map((r: Record<string, unknown>) => ({
      ...r,
      outcome: String(r.outcome || ''),
      used_in_training: Boolean(r.used_in_training),
    }));

  const stats = {
    total_feedback: records.length,
    confirmed_failures: records.filter((r) => r.outcome === 'actual_failure').length,
    false_alarms: records.filter((r) => r.outcome === 'false_alarm').length,
    no_failure_observed: records.filter((r) => r.outcome === 'no_failure').length,
  };

  const activeModel = db.prepare(`SELECT * FROM model_versions WHERE is_active = 1 ORDER BY id DESC LIMIT 1`).get() as
    | Record<string, unknown>
    | undefined;

  const cleanActiveModel = activeModel
    ? {
        ...activeModel,
        notes: String(activeModel.notes || '').split('__WEIGHTS__:')[0],
      }
    : null;

  const modelVersions = db
    .prepare(`SELECT id, version_tag, algorithm, is_active, training_samples, accuracy, precision_score, recall_score, f1_score, created_at FROM model_versions ORDER BY id DESC`)
    .all()
    .map((v: Record<string, unknown>) => ({ ...v, is_active: Boolean(v.is_active) }));

  const trainingHistory = db
    .prepare(`SELECT * FROM training_history ORDER BY trained_at DESC LIMIT 30`)
    .all()
    .map((t: Record<string, unknown>) => ({ ...t, deployed: Boolean(t.deployed) }));

  res.json({
    records,
    stats,
    active_model: cleanActiveModel,
    model_versions: modelVersions,
    training_history: trainingHistory,
    minimum_labels_required: 6,
  });
});

app.post('/api/feedback', requireAuth, (req: AuthedRequest, res) => {
  const { machine_id, prediction_id, alert_id, outcome, notes } = req.body ?? {};
  const validOutcomes = ['actual_failure', 'false_alarm', 'no_failure'];

  if (!validOutcomes.includes(outcome)) {
    res.status(400).json({ detail: `Outcome must be one of: ${validOutcomes.join(', ')}` });
    return;
  }

  const machine = db.prepare(`SELECT id FROM machines WHERE id = ?`).get(Number(machine_id));
  if (!machine) {
    res.status(404).json({ detail: 'Machine not found.' });
    return;
  }

  const ins = db
    .prepare(`
      INSERT INTO feedback (machine_id, prediction_id, alert_id, user_id, outcome, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      Number(machine_id),
      prediction_id ? Number(prediction_id) : null,
      alert_id ? Number(alert_id) : null,
      req.user!.id,
      outcome,
      typeof notes === 'string' ? notes.trim() : ''
    );

  // Sync alert status when feedback is submitted from an alert
  if (alert_id) {
    const newAlertStatus = outcome === 'false_alarm' ? 'False Alarm' : 'Resolved';
    db.prepare(`UPDATE alerts SET status = ?, acknowledged_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
      newAlertStatus,
      req.user!.full_name,
      Number(alert_id)
    );
  }

  // If confirmed no failure or false alarm, normalize machine status if no other active critical alerts remain
  if (outcome !== 'actual_failure') {
    const openCrit = db
      .prepare(`SELECT COUNT(*) AS count FROM alerts WHERE machine_id = ? AND severity = 'Critical' AND status IN ('New', 'Acknowledged')`)
      .get(Number(machine_id)) as { count: number };
    if (openCrit.count === 0) {
      db.prepare(`UPDATE machines SET health_status = 'Healthy', updated_at = datetime('now') WHERE id = ?`).run(
        Number(machine_id)
      );
    }
  }

  const created = db.prepare(`SELECT * FROM feedback WHERE id = ?`).get(Number(ins.lastInsertRowid));
  res.status(201).json({ feedback: created });
});

app.post('/api/feedback/retrain', requireAuth, (req: AuthedRequest, res) => {
  const result = retrainSupervisedModel(req.user!.id);
  const statusCode = result.status === 'insufficient_data' ? 400 : 200;
  res.status(statusCode).json(result);
});

// ---------------------------------------------------------------------------
// Analytics & Export Routes
// ---------------------------------------------------------------------------
app.get('/api/analytics/overview', requireAuth, (req, res) => {
  const machineId = req.query.machine_id ? Number(req.query.machine_id) : null;

  const machines = db.prepare(`SELECT * FROM machines ORDER BY latest_risk_score DESC`).all() as Array<
    Record<string, unknown>
  >;
  const activeAlerts = db
    .prepare(`
      SELECT a.*, m.machine_code, m.name AS machine_name
      FROM alerts a JOIN machines m ON a.machine_id = m.id
      ORDER BY a.created_at DESC LIMIT 25
    `)
    .all();

  const totalPredictions = (db.prepare(`SELECT COUNT(*) AS count FROM predictions`).get() as { count: number }).count;
  const openAlertsCount = (
    db.prepare(`SELECT COUNT(*) AS count FROM alerts WHERE status IN ('New', 'Acknowledged')`).get() as { count: number }
  ).count;

  const readingsSql = machineId
    ? `SELECT sr.*, m.machine_code FROM sensor_readings sr JOIN machines m ON sr.machine_id = m.id WHERE sr.machine_id = ? ORDER BY sr.recorded_at ASC LIMIT 80`
    : `SELECT sr.*, m.machine_code FROM sensor_readings sr JOIN machines m ON sr.machine_id = m.id ORDER BY sr.recorded_at DESC LIMIT 80`;
  const readings = (machineId ? db.prepare(readingsSql).all(machineId) : db.prepare(readingsSql).all().reverse()) as Array<
    Record<string, unknown>
  >;

  const predTrendSql = machineId
    ? `SELECT p.id, p.machine_id, m.machine_code, p.risk_score, p.anomaly_score, p.is_anomaly, p.risk_category, p.predicted_at
       FROM predictions p JOIN machines m ON p.machine_id = m.id WHERE p.machine_id = ? ORDER BY p.predicted_at ASC LIMIT 60`
    : `SELECT p.id, p.machine_id, m.machine_code, p.risk_score, p.anomaly_score, p.is_anomaly, p.risk_category, p.predicted_at
       FROM predictions p JOIN machines m ON p.machine_id = m.id ORDER BY p.predicted_at ASC LIMIT 60`;
  const predictionTrends = machineId ? db.prepare(predTrendSql).all(machineId) : db.prepare(predTrendSql).all();

  const alertStats = db
    .prepare(`SELECT severity, status, COUNT(*) AS count FROM alerts GROUP BY severity, status`)
    .all();

  const feedbackCount = (db.prepare(`SELECT COUNT(*) AS count FROM feedback`).get() as { count: number }).count;
  const trainingHistory = db.prepare(`SELECT * FROM training_history ORDER BY trained_at ASC`).all();
  const activeModel = getActiveModel();

  const recentActivities = [
    ...activeAlerts.slice(0, 4).map((a: Record<string, unknown>) => ({
      id: `alert-${a.id}`,
      kind: 'alert',
      title: `${a.alert_type} on ${a.machine_code}`,
      detail: `Risk ${a.risk_score}% · Status: ${a.status}`,
      timestamp: a.created_at,
    })),
    ...trainingHistory.slice(-2).map((t: Record<string, unknown>) => ({
      id: `train-${t.id}`,
      kind: 'training',
      title: t.deployed ? `Deployed ${t.candidate_version}` : `Retained ${t.previous_version}`,
      detail: String(t.decision_reason),
      timestamp: t.trained_at,
    })),
  ].sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));

  res.json({
    kpis: {
      total_machines: machines.length,
      healthy_machines: machines.filter((m) => m.health_status === 'Healthy').length,
      warning_machines: machines.filter((m) => m.health_status === 'Warning').length,
      critical_machines: machines.filter((m) => m.health_status === 'Critical').length,
      total_predictions: totalPredictions,
      active_alerts: openAlertsCount,
      feedback_count: feedbackCount,
      active_model_version: activeModel.version_tag,
      active_model_f1: activeModel.f1_score,
    },
    machines,
    recent_alerts: activeAlerts.slice(0, 6),
    readings_series: readings,
    prediction_trends: predictionTrends,
    alert_stats: alertStats,
    training_history: trainingHistory,
    recent_activities: recentActivities,
  });
});

app.get('/api/analytics/export-csv', requireAuth, (req, res) => {
  const machineId = req.query.machine_id ? Number(req.query.machine_id) : null;
  const rows = (
    machineId
      ? db
          .prepare(`
            SELECT p.id, m.machine_code, m.name AS machine_name, p.model_version,
                   p.risk_score, p.risk_category, p.anomaly_score, p.is_anomaly,
                   p.recommended_action, p.data_source, p.predicted_at
            FROM predictions p JOIN machines m ON p.machine_id = m.id
            WHERE p.machine_id = ? ORDER BY p.predicted_at DESC
          `)
          .all(machineId)
      : db
          .prepare(`
            SELECT p.id, m.machine_code, m.name AS machine_name, p.model_version,
                   p.risk_score, p.risk_category, p.anomaly_score, p.is_anomaly,
                   p.recommended_action, p.data_source, p.predicted_at
            FROM predictions p JOIN machines m ON p.machine_id = m.id
            ORDER BY p.predicted_at DESC
          `)
          .all()
  ) as Array<Record<string, unknown>>;

  const escapeCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header =
    'prediction_id,machine_code,machine_name,model_version,risk_score,risk_category,anomaly_score,is_anomaly,recommended_action,data_source,predicted_at';
  const body = rows.map((r) =>
    [
      r.id,
      r.machine_code,
      r.machine_name,
      r.model_version,
      r.risk_score,
      r.risk_category,
      r.anomaly_score,
      Boolean(r.is_anomaly),
      r.recommended_action,
      r.data_source,
      r.predicted_at,
    ]
      .map(escapeCsv)
      .join(',')
  );

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="predictiq_analytics_report.csv"');
  res.send([header, ...body].join('\n'));
});

// ---------------------------------------------------------------------------
// Demo Simulator & Reset Routes
// ---------------------------------------------------------------------------
app.post('/api/demo/simulate', requireAuth, (req: AuthedRequest, res) => {
  const { machine_id, scenario = 'degradation' } = req.body ?? {};
  const machine = db.prepare(`SELECT * FROM machines WHERE id = ?`).get(Number(machine_id)) as
    | MachineBaseline
    | undefined;
  if (!machine) {
    res.status(404).json({ detail: 'Machine not found.' });
    return;
  }

  const lastRow = db
    .prepare(`SELECT operating_hours FROM sensor_readings WHERE machine_id = ? ORDER BY recorded_at DESC LIMIT 1`)
    .get(machine.id) as { operating_hours: number } | undefined;

  const nextHours = (lastRow?.operating_hours ?? 1400) + 1.5;
  const jitter = () => (Math.random() - 0.5) * 0.8;

  let simulated: ReadingInput;
  if (scenario === 'critical_spike') {
    simulated = {
      temperature: Number((machine.baseline_temp + 24 + Math.random() * 6).toFixed(2)),
      vibration: Number((machine.baseline_vibration * 2.45 + Math.random() * 0.4).toFixed(2)),
      pressure: Number(Math.max(1.2, machine.baseline_pressure - 1.9).toFixed(2)),
      rpm: Number((machine.baseline_rpm * 1.14).toFixed(1)),
      current: Number((machine.baseline_current * 1.48).toFixed(2)),
      operating_hours: nextHours,
    };
  } else if (scenario === 'degradation') {
    simulated = {
      temperature: Number((machine.baseline_temp + 12 + Math.random() * 3).toFixed(2)),
      vibration: Number((machine.baseline_vibration * 1.62 + Math.random() * 0.2).toFixed(2)),
      pressure: Number((machine.baseline_pressure - 0.65).toFixed(2)),
      rpm: Number((machine.baseline_rpm + 95).toFixed(1)),
      current: Number((machine.baseline_current * 1.21).toFixed(2)),
      operating_hours: nextHours,
    };
  } else {
    // nominal
    simulated = {
      temperature: Number((machine.baseline_temp + jitter()).toFixed(2)),
      vibration: Number(Math.max(0.3, machine.baseline_vibration + jitter() * 0.15).toFixed(2)),
      pressure: Number(Math.max(1.0, machine.baseline_pressure + jitter() * 0.2).toFixed(2)),
      rpm: Number((machine.baseline_rpm + jitter() * 25).toFixed(1)),
      current: Number(Math.max(1.0, machine.baseline_current + jitter() * 0.7).toFixed(2)),
      operating_hours: nextHours,
    };
  }

  const nowIso = new Date().toISOString();
  const ins = db
    .prepare(`
      INSERT INTO sensor_readings (
        machine_id, temperature, vibration, pressure, rpm, current, operating_hours,
        data_source, was_imputed, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'simulation', 0, ?)
    `)
    .run(
      machine.id,
      simulated.temperature,
      simulated.vibration,
      simulated.pressure,
      simulated.rpm,
      simulated.current,
      simulated.operating_hours,
      nowIso
    );

  const readingId = Number(ins.lastInsertRowid);
  db.prepare(`UPDATE machines SET last_reading_at = ? WHERE id = ?`).run(nowIso, machine.id);

  const pred = runPredictionForReading(machine.id, simulated);
  const predRes = db
    .prepare(`
      INSERT INTO predictions (
        machine_id, reading_id, model_version, anomaly_score, is_anomaly,
        supervised_probability, risk_score, risk_category, confidence_note,
        contributing_factors, recommended_action, explanation, data_source, predicted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'simulation', ?)
    `)
    .run(
      machine.id,
      readingId,
      pred.model_version,
      pred.anomaly_score,
      pred.is_anomaly ? 1 : 0,
      pred.supervised_probability,
      pred.risk_score,
      pred.risk_category,
      pred.confidence_note,
      JSON.stringify(pred.contributing_factors),
      pred.recommended_action,
      pred.explanation,
      nowIso
    );

  const predId = Number(predRes.lastInsertRowid);
  const alertRes = evaluateAndCreateAlert(
    machine.id,
    predId,
    simulated,
    pred,
    req.user!.warning_threshold,
    req.user!.critical_threshold
  );

  res.status(201).json({
    scenario,
    reading: db.prepare(`SELECT * FROM sensor_readings WHERE id = ?`).get(readingId),
    prediction: { id: predId, ...pred },
    alert: alertRes,
  });
});

app.post('/api/demo/seed-feedback', requireAuth, (req: AuthedRequest, res) => {
  const machines = db.prepare(`SELECT id, machine_code, baseline_temp, baseline_vibration, baseline_pressure, baseline_rpm, baseline_current FROM machines ORDER BY id ASC`).all() as Array<{
    id: number;
    machine_code: string;
    baseline_temp: number;
    baseline_vibration: number;
    baseline_pressure: number;
    baseline_rpm: number;
    baseline_current: number;
  }>;

  if (machines.length === 0) {
    res.status(400).json({ detail: 'No machines available to seed feedback.' });
    return;
  }

  const target = machines[0];
  const spikeReading: ReadingInput = {
    temperature: Number((target.baseline_temp + 22).toFixed(2)),
    vibration: Number((target.baseline_vibration * 2.25).toFixed(2)),
    pressure: Number(Math.max(1.2, target.baseline_pressure - 1.5).toFixed(2)),
    rpm: Number((target.baseline_rpm * 1.12).toFixed(1)),
    current: Number((target.baseline_current * 1.38).toFixed(2)),
    operating_hours: 1540,
  };
  const normalReading: ReadingInput = {
    temperature: target.baseline_temp,
    vibration: target.baseline_vibration,
    pressure: target.baseline_pressure,
    rpm: target.baseline_rpm,
    current: target.baseline_current,
    operating_hours: 1520,
  };

  const insertReading = db.prepare(`
    INSERT INTO sensor_readings (machine_id, temperature, vibration, pressure, rpm, current, operating_hours, data_source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'simulation')
  `);
  const insertPred = db.prepare(`
    INSERT INTO predictions (
      machine_id, reading_id, model_version, anomaly_score, is_anomaly,
      risk_score, risk_category, confidence_note, contributing_factors,
      recommended_action, explanation, data_source
    ) VALUES (?, ?, 'v1.0-iforest', ?, ?, ?, ?, 'Demo labelled calibration sample', '[]', 'Inspect unit', 'Demo labelled sample', 'simulation')
  `);
  const insertFb = db.prepare(`
    INSERT INTO feedback (machine_id, prediction_id, user_id, outcome, notes)
    VALUES (?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (let i = 0; i < 3; i++) {
      const rFail = insertReading.run(
        target.id,
        spikeReading.temperature + i * 1.2,
        spikeReading.vibration + i * 0.15,
        spikeReading.pressure,
        spikeReading.rpm,
        spikeReading.current,
        spikeReading.operating_hours + i
      );
      const pFail = insertPred.run(target.id, Number(rFail.lastInsertRowid), 0.86, 1, 84.5, 'Critical Risk');
      insertFb.run(
        target.id,
        Number(pFail.lastInsertRowid),
        req.user!.id,
        'actual_failure',
        `Demo confirmed bearing/thermal fault #${i + 1} on ${target.machine_code}`
      );

      const rOk = insertReading.run(
        target.id,
        normalReading.temperature + i * 0.3,
        normalReading.vibration,
        normalReading.pressure,
        normalReading.rpm,
        normalReading.current,
        normalReading.operating_hours + i
      );
      const pOk = insertPred.run(target.id, Number(rOk.lastInsertRowid), 0.24, 0, 18.2, 'Low Risk');
      insertFb.run(
        target.id,
        Number(pOk.lastInsertRowid),
        req.user!.id,
        'false_alarm',
        `Demo confirmed transient load / false alarm #${i + 1} on ${target.machine_code}`
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.status(201).json({ seeded: 6, message: 'Seeded 6 balanced demo feedback outcomes (3 failures, 3 false alarms).' });
});

app.post('/api/demo/reset', requireAuth, (_req, res) => {
  invalidateMlCaches();
  seedDemoDataset(true);
  seedInitialPredictionsAndAlerts();
  invalidateMlCaches();
  res.json({ reset: true, message: 'Demo simulation dataset has been restored to its initial state.' });
});

// Explicit JSON 404 for unknown API routes
app.use('/api/*', (_req, res) => {
  res.status(404).json({ detail: 'API endpoint not found.' });
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite Dev Middleware or Static Production Dist)
// ---------------------------------------------------------------------------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist'));

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      '/src/assets',
      express.static(path.join(distPath, 'src/assets'), {
        maxAge: '1d',
      })
    );
    app.use(express.static(distPath, { maxAge: '5m' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PredictIQ server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PredictIQ server:', err);
  process.exit(1);
});
