import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

// Use isolated temporary test SQLite database
const testDbFile = path.resolve(process.cwd(), 'predictiq.test.db');
if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
process.env.DATABASE_PATH = testDbFile;

const { db, initDatabase, seedDemoDataset, hashPassword, verifyPassword } = await import('./db.ts');
const { preprocessReading, runPredictionForReading, retrainSupervisedModel } = await import('./ml.ts');
const { evaluateAndCreateAlert, seedInitialPredictionsAndAlerts } = await import('./alerts.ts');

test('database initializes 8 tables and seeds 5 demo machines', () => {
  initDatabase();
  seedDemoDataset(true);
  seedInitialPredictionsAndAlerts();

  const machines = db.prepare(`SELECT * FROM machines`).all();
  assert.equal(machines.length, 5);
  const readings = db.prepare(`SELECT COUNT(*) AS count FROM sensor_readings`).get() as { count: number };
  assert.equal(readings.count, 120);
});

test('password hashing and verification uses scrypt safely', () => {
  const hash = hashPassword('PredictIQ-Strong-Pass!');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(verifyPassword('PredictIQ-Strong-Pass!', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);
});

test('preprocessing imputes missing values from machine baseline and clips out-of-range spikes', () => {
  const machine = db.prepare(`SELECT * FROM machines LIMIT 1`).get() as any;
  const { cleaned, wasImputed, warnings } = preprocessReading(
    { temperature: undefined, vibration: 99, pressure: 6.2, rpm: 1800, current: 20, operating_hours: 1500 },
    machine
  );
  assert.equal(wasImputed, true);
  assert.equal(cleaned.temperature, machine.baseline_temp);
  assert.equal(cleaned.vibration, 50);
  assert.ok(warnings.length >= 2);
});

test('prediction pipeline detects anomalies, triggers alerts, and gates retraining on insufficient data', () => {
  const machine = db.prepare(`SELECT * FROM machines WHERE machine_code = 'CNC-M101'`).get() as any;

  // Insufficient feedback guard
  const earlyRetrain = retrainSupervisedModel(null);
  assert.equal(earlyRetrain.status, 'insufficient_data');
  assert.equal(earlyRetrain.success, false);

  // Spike reading produces high/critical risk and alert
  const spikeReading = {
    temperature: machine.baseline_temp + 26,
    vibration: machine.baseline_vibration * 2.5,
    pressure: machine.baseline_pressure - 1.8,
    rpm: machine.baseline_rpm * 1.15,
    current: machine.baseline_current * 1.5,
    operating_hours: 1550,
  };
  const pred = runPredictionForReading(machine.id, spikeReading);
  assert.ok(pred.risk_score >= 60, `Expected high risk score, got ${pred.risk_score}`);
  assert.equal(pred.is_anomaly, true);

  const predIns = db
    .prepare(`
      INSERT INTO predictions (
        machine_id, model_version, anomaly_score, is_anomaly, risk_score,
        risk_category, confidence_note, contributing_factors, recommended_action, explanation, data_source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'simulation')
    `)
    .run(
      machine.id,
      pred.model_version,
      pred.anomaly_score,
      1,
      pred.risk_score,
      pred.risk_category,
      pred.confidence_note,
      JSON.stringify(pred.contributing_factors),
      pred.recommended_action,
      pred.explanation
    );

  const alertRes = evaluateAndCreateAlert(machine.id, Number(predIns.lastInsertRowid), spikeReading, pred, 30, 75);
  assert.equal(alertRes.alertCreated, true);

  // Add 6 balanced feedback records (3 actual_failure, 3 false_alarm) and verify retraining succeeds
  const srId = (
    db.prepare(`SELECT id FROM sensor_readings WHERE machine_id = ? ORDER BY recorded_at DESC LIMIT 1`).get(machine.id) as {
      id: number;
    }
  ).id;

  const nominalPred = db
    .prepare(`
      INSERT INTO predictions (
        machine_id, reading_id, model_version, anomaly_score, is_anomaly, risk_score,
        risk_category, confidence_note, contributing_factors, recommended_action, explanation, data_source
      ) VALUES (?, ?, 'v1.0-iforest', 0.2, 0, 14.0, 'Low Risk', 'test', '[]', 'none', 'nominal', 'simulation')
    `)
    .run(machine.id, srId);

  for (let i = 0; i < 3; i++) {
    db.prepare(`INSERT INTO feedback (machine_id, prediction_id, outcome, notes) VALUES (?, ?, 'actual_failure', 'fail')`).run(
      machine.id,
      Number(predIns.lastInsertRowid)
    );
    db.prepare(`INSERT INTO feedback (machine_id, prediction_id, outcome, notes) VALUES (?, ?, 'false_alarm', 'false')`).run(
      machine.id,
      Number(nominalPred.lastInsertRowid)
    );
  }

  const retrainRes = retrainSupervisedModel(null);
  assert.equal(retrainRes.success, true);
  assert.ok(retrainRes.training_record);
  assert.equal(retrainRes.training_record.samples_used, 6);

  // Clean up temp test database
  if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile);
});
