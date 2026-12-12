import crypto from 'node:crypto';
import { db } from './db.ts';
import type { PredictionOutput, ReadingInput } from './ml.ts';
import { runPredictionForReading } from './ml.ts';

export function evaluateAndCreateAlert(
  machineId: number,
  predictionId: number,
  reading: ReadingInput,
  prediction: PredictionOutput,
  warningThreshold = 30,
  criticalThreshold = 75
): { alertCreated: boolean; alertId?: number; healthStatus: 'Healthy' | 'Warning' | 'Critical' } {
  const machine = db
    .prepare(`SELECT id, machine_code, name, baseline_temp, baseline_vibration FROM machines WHERE id = ?`)
    .get(machineId) as
    | { id: number; machine_code: string; name: string; baseline_temp: number; baseline_vibration: number }
    | undefined;

  if (!machine) {
    return { alertCreated: false, healthStatus: 'Healthy' };
  }

  let healthStatus: 'Healthy' | 'Warning' | 'Critical' = 'Healthy';
  if (prediction.risk_score >= criticalThreshold || prediction.risk_category === 'Critical Risk') {
    healthStatus = 'Critical';
  } else if (prediction.risk_score >= warningThreshold || prediction.is_anomaly) {
    healthStatus = 'Warning';
  }

  db.prepare(
    `UPDATE machines SET health_status = ?, latest_risk_score = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(healthStatus, prediction.risk_score, machineId);

  const tempSpike = reading.temperature - machine.baseline_temp >= 12;
  const vibSpike = reading.vibration / Math.max(0.2, machine.baseline_vibration) >= 1.55;

  const shouldAlert =
    prediction.risk_score >= warningThreshold ||
    prediction.is_anomaly ||
    tempSpike ||
    vibSpike;

  if (!shouldAlert) {
    return { alertCreated: false, healthStatus };
  }

  let alertType = 'Unexpected Machine Behaviour';
  if (prediction.risk_score >= criticalThreshold) {
    alertType = 'Critical Failure Risk';
  } else if (prediction.risk_score >= 60) {
    alertType = 'High Failure Risk';
  } else if (tempSpike) {
    alertType = 'Unusual Temperature';
  } else if (vibSpike) {
    alertType = 'Abnormal Vibration';
  }

  const severity =
    prediction.risk_score >= criticalThreshold || prediction.risk_category === 'Critical Risk'
      ? 'Critical'
      : prediction.risk_score >= 55
        ? 'High'
        : 'Warning';

  const alertCode = `ALT-${machine.machine_code}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const res = db
    .prepare(`
      INSERT INTO alerts (
        alert_code, machine_id, prediction_id, alert_type, risk_score,
        severity, description, suggested_action, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'New')
    `)
    .run(
      alertCode,
      machineId,
      predictionId,
      alertType,
      prediction.risk_score,
      severity,
      prediction.explanation,
      prediction.recommended_action
    );

  return {
    alertCreated: true,
    alertId: Number(res.lastInsertRowid),
    healthStatus,
  };
}

export function seedInitialPredictionsAndAlerts(): void {
  const predCount = db.prepare(`SELECT COUNT(*) AS count FROM predictions`).get() as { count: number };
  if (predCount.count > 0) return;

  const machines = db.prepare(`SELECT id FROM machines ORDER BY id ASC`).all() as Array<{ id: number }>;
  for (const m of machines) {
    const latestReading = db
      .prepare(`SELECT * FROM sensor_readings WHERE machine_id = ? ORDER BY recorded_at DESC LIMIT 1`)
      .get(m.id) as
      | (ReadingInput & { id: number; data_source: string; recorded_at: string })
      | undefined;

    if (!latestReading) continue;

    const pred = runPredictionForReading(m.id, latestReading);
    const predRes = db
      .prepare(`
        INSERT INTO predictions (
          machine_id, reading_id, model_version, anomaly_score, is_anomaly,
          supervised_probability, risk_score, risk_category, confidence_note,
          contributing_factors, recommended_action, explanation, data_source, predicted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'simulation', ?)
      `)
      .run(
        m.id,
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
        latestReading.recorded_at
      );

    evaluateAndCreateAlert(m.id, Number(predRes.lastInsertRowid), latestReading, pred, 30, 75);
  }
}
