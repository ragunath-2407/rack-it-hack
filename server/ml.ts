import { db } from './db.ts';

export interface ReadingInput {
  temperature: number;
  vibration: number;
  pressure: number;
  rpm: number;
  current: number;
  operating_hours: number;
}

export interface MachineBaseline {
  id: number;
  machine_code: string;
  name: string;
  baseline_temp: number;
  baseline_vibration: number;
  baseline_pressure: number;
  baseline_rpm: number;
  baseline_current: number;
}

export interface FactorContribution {
  feature: string;
  label: string;
  value: number;
  baseline: number;
  z_score: number;
  impact_pct: number;
  direction: 'elevated' | 'dropped' | 'nominal';
}

export interface PredictionOutput {
  model_version: string;
  anomaly_score: number;
  is_anomaly: boolean;
  supervised_probability: number | null;
  risk_score: number;
  risk_category: 'Low Risk' | 'Medium Risk' | 'High Risk' | 'Critical Risk';
  confidence_note: string;
  contributing_factors: FactorContribution[];
  recommended_action: string;
  explanation: string;
}

interface IsolationNode {
  splitFeature?: number;
  splitValue?: number;
  left?: IsolationNode;
  right?: IsolationNode;
  size: number;
}

function cFactor(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + 0.5772156649) - (2 * (n - 1)) / n;
}

// Deterministic seeded PRNG for reproducible Isolation Forest builds
function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function buildIsolationTree(
  points: number[][],
  depth: number,
  maxDepth: number,
  rng: () => number
): IsolationNode {
  if (depth >= maxDepth || points.length <= 1) {
    return { size: points.length };
  }
  const numFeatures = points[0].length;
  const feature = Math.floor(rng() * numFeatures);
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const p of points) {
    if (p[feature] < minVal) minVal = p[feature];
    if (p[feature] > maxVal) maxVal = p[feature];
  }
  if (!Number.isFinite(minVal) || maxVal - minVal < 1e-9) {
    return { size: points.length };
  }
  const splitValue = minVal + rng() * (maxVal - minVal);
  const leftPts: number[][] = [];
  const rightPts: number[][] = [];
  for (const p of points) {
    if (p[feature] < splitValue) leftPts.push(p);
    else rightPts.push(p);
  }
  if (leftPts.length === 0 || rightPts.length === 0) {
    return { size: points.length };
  }
  return {
    splitFeature: feature,
    splitValue,
    left: buildIsolationTree(leftPts, depth + 1, maxDepth, rng),
    right: buildIsolationTree(rightPts, depth + 1, maxDepth, rng),
    size: points.length,
  };
}

function pathLength(point: number[], node: IsolationNode, depth: number): number {
  if (node.splitFeature === undefined || node.splitValue === undefined || !node.left || !node.right) {
    return depth + cFactor(node.size);
  }
  if (point[node.splitFeature] < node.splitValue) {
    return pathLength(point, node.left, depth + 1);
  }
  return pathLength(point, node.right, depth + 1);
}

export function extractFeatureVector(r: ReadingInput, baseline: MachineBaseline): number[] {
  const tempDiff = r.temperature - baseline.baseline_temp;
  const vibRatio = r.vibration / Math.max(0.2, baseline.baseline_vibration);
  const pressDiff = r.pressure - baseline.baseline_pressure;
  const rpmRatio = r.rpm / Math.max(100, baseline.baseline_rpm);
  const currRatio = r.current / Math.max(1, baseline.baseline_current);
  const thermalVibIndex = (r.temperature * r.vibration) / Math.max(1, baseline.baseline_temp * baseline.baseline_vibration);
  const loadRatio = (r.current * r.rpm) / Math.max(100, baseline.baseline_current * baseline.baseline_rpm);
  const ageFactor = Math.min(3, r.operating_hours / 5000);
  return [tempDiff, vibRatio, pressDiff, rpmRatio, currRatio, thermalVibIndex, loadRatio, ageFactor];
}

export function preprocessReading(
  raw: Partial<ReadingInput>,
  baseline: MachineBaseline
): { cleaned: ReadingInput; wasImputed: boolean; warnings: string[] } {
  const warnings: string[] = [];
  let wasImputed = false;

  const sanitize = (val: unknown, fallback: number, min: number, max: number, label: string): number => {
    const num = typeof val === 'number' ? val : Number(val);
    if (!Number.isFinite(num)) {
      wasImputed = true;
      warnings.push(`${label} missing; imputed from machine baseline (${fallback}).`);
      return fallback;
    }
    if (num < min || num > max) {
      const clamped = Math.min(max, Math.max(min, num));
      warnings.push(`${label} (${num}) clipped to physical range [${min}, ${max}].`);
      return clamped;
    }
    return num;
  };

  const cleaned: ReadingInput = {
    temperature: sanitize(raw.temperature, baseline.baseline_temp, -40, 260, 'Temperature'),
    vibration: sanitize(raw.vibration, baseline.baseline_vibration, 0, 50, 'Vibration'),
    pressure: sanitize(raw.pressure, baseline.baseline_pressure, 0, 100, 'Pressure'),
    rpm: sanitize(raw.rpm, baseline.baseline_rpm, 0, 25000, 'RPM'),
    current: sanitize(raw.current, baseline.baseline_current, 0, 500, 'Current'),
    operating_hours: sanitize(raw.operating_hours, 1000, 0, 200000, 'Operating Hours'),
  };

  return { cleaned, wasImputed, warnings };
}

export interface ActiveModelState {
  version_tag: string;
  algorithm: string;
  weights: number[] | null;
  bias: number;
  means: number[] | null;
  stds: number[] | null;
  training_samples: number;
  f1_score: number | null;
}

interface CachedMachineForest {
  cacheKey: string;
  trees: IsolationNode[];
  cNorm: number;
  sensorStds: Record<string, number>;
}

let cachedActiveModel: ActiveModelState | null = null;
const machineForestCache = new Map<number, CachedMachineForest>();

export function invalidateMlCaches(): void {
  cachedActiveModel = null;
  machineForestCache.clear();
}

export function getActiveModel(): ActiveModelState {
  if (cachedActiveModel) {
    return cachedActiveModel;
  }
  const row = db
    .prepare(`SELECT * FROM model_versions WHERE is_active = 1 ORDER BY id DESC LIMIT 1`)
    .get() as
    | {
        version_tag: string;
        algorithm: string;
        training_samples: number;
        f1_score: number | null;
        notes: string | null;
      }
    | undefined;

  if (!row) {
    return {
      version_tag: 'v1.0-iforest',
      algorithm: 'Isolation Forest + Per-Machine Z-Score Baseline',
      weights: null,
      bias: 0,
      means: null,
      stds: null,
      training_samples: 0,
      f1_score: null,
    };
  }

  // Parse persisted logistic weights if stored in model notes metadata
  if (row.notes && row.notes.includes('__WEIGHTS__:')) {
    try {
      const jsonStr = row.notes.split('__WEIGHTS__:')[1];
      const parsed = JSON.parse(jsonStr) as {
        weights: number[];
        bias: number;
        means: number[];
        stds: number[];
      };
      cachedActiveModel = {
        version_tag: row.version_tag,
        algorithm: row.algorithm,
        weights: parsed.weights,
        bias: parsed.bias,
        means: parsed.means,
        stds: parsed.stds,
        training_samples: row.training_samples,
        f1_score: row.f1_score,
      };
      return cachedActiveModel;
    } catch {
      // Fallback to unsupervised mode
    }
  }

  cachedActiveModel = {
    version_tag: row.version_tag,
    algorithm: row.algorithm,
    weights: null,
    bias: 0,
    means: null,
    stds: null,
    training_samples: row.training_samples,
    f1_score: row.f1_score,
  };
  return cachedActiveModel;
}

function sigmoid(z: number): number {
  if (z > 30) return 0.999999;
  if (z < -30) return 0.000001;
  return 1 / (1 + Math.exp(-z));
}

export function classifyRiskCategory(score: number): 'Low Risk' | 'Medium Risk' | 'High Risk' | 'Critical Risk' {
  if (score >= 80) return 'Critical Risk';
  if (score >= 60) return 'High Risk';
  if (score >= 30) return 'Medium Risk';
  return 'Low Risk';
}

export function runPredictionForReading(machineId: number, reading: ReadingInput): PredictionOutput {
  const machine = db
    .prepare(`SELECT * FROM machines WHERE id = ?`)
    .get(machineId) as MachineBaseline | undefined;

  if (!machine) {
    throw new Error(`Machine ${machineId} not found`);
  }

  const targetVec = extractFeatureVector(reading, machine);

  // Per-machine baseline z-scores + cached Isolation Forest (64 trees)
  const specs = [
    { key: 'temperature', label: 'Temperature (°C)', val: reading.temperature, base: machine.baseline_temp, stdFloor: 3.5 },
    { key: 'vibration', label: 'Vibration (mm/s)', val: reading.vibration, base: machine.baseline_vibration, stdFloor: 0.35 },
    { key: 'pressure', label: 'Pressure (bar)', val: reading.pressure, base: machine.baseline_pressure, stdFloor: 0.45 },
    { key: 'rpm', label: 'Rotational Speed (RPM)', val: reading.rpm, base: machine.baseline_rpm, stdFloor: 110 },
    { key: 'current', label: 'Motor Current (A)', val: reading.current, base: machine.baseline_current, stdFloor: 1.8 },
  ];

  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM sensor_readings WHERE machine_id = ?`)
    .get(machineId) as { cnt: number };
  const effectiveFitCount = Math.min(40, Math.max(1, countRow.cnt));
  const cacheKey = `${machineId}:${effectiveFitCount}:${machine.baseline_temp}:${machine.baseline_vibration}:${machine.baseline_pressure}:${machine.baseline_rpm}:${machine.baseline_current}`;

  let cachedForest = machineForestCache.get(machineId);
  if (!cachedForest || cachedForest.cacheKey !== cacheKey) {
    const history = db
      .prepare(
        `SELECT temperature, vibration, pressure, rpm, current, operating_hours
         FROM sensor_readings WHERE machine_id = ? ORDER BY recorded_at ASC LIMIT 40`
      )
      .all(machineId) as unknown as ReadingInput[];

    const baselinePoints = history.length >= 8 ? history : [
      {
        temperature: machine.baseline_temp,
        vibration: machine.baseline_vibration,
        pressure: machine.baseline_pressure,
        rpm: machine.baseline_rpm,
        current: machine.baseline_current,
        operating_hours: 1200,
      },
    ];

    const featureMatrix = baselinePoints.map((r) => extractFeatureVector(r, machine));
    const numTrees = 64;
    const subSize = Math.min(32, featureMatrix.length);
    const maxDepth = Math.max(2, Math.ceil(Math.log2(Math.max(2, subSize))));
    const rng = mulberry32(machineId * 997 + featureMatrix.length);
    const trees: IsolationNode[] = [];

    if (featureMatrix.length >= 4) {
      for (let t = 0; t < numTrees; t++) {
        const sample: number[][] = [];
        for (let s = 0; s < subSize; s++) {
          sample.push(featureMatrix[Math.floor(rng() * featureMatrix.length)]);
        }
        trees.push(buildIsolationTree(sample, 0, maxDepth, rng));
      }
    }

    const sensorStds: Record<string, number> = {};
    for (const sp of specs) {
      const vals = baselinePoints.map((r) => r[sp.key as keyof ReadingInput]);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vals.length);
      sensorStds[sp.key] = Math.max(sp.stdFloor, Math.sqrt(variance));
    }

    cachedForest = {
      cacheKey,
      trees,
      cNorm: cFactor(Math.max(2, subSize)),
      sensorStds,
    };
    machineForestCache.set(machineId, cachedForest);
  }

  let avgPath = 0;
  if (cachedForest.trees.length > 0) {
    for (const tree of cachedForest.trees) {
      avgPath += pathLength(targetVec, tree, 0);
    }
    avgPath /= cachedForest.trees.length;
  }

  const rawIforestScore = cachedForest.trees.length > 0 && cachedForest.cNorm > 0
    ? Math.pow(2, -avgPath / cachedForest.cNorm)
    : 0.42;

  const factors: FactorContribution[] = specs.map((sp) => {
    const std = cachedForest!.sensorStds[sp.key] ?? sp.stdFloor;
    const z = (sp.val - sp.base) / std;
    const absZ = Math.abs(z);
    return {
      feature: sp.key,
      label: sp.label,
      value: Number(sp.val.toFixed(2)),
      baseline: Number(sp.base.toFixed(2)),
      z_score: Number(z.toFixed(2)),
      impact_pct: 0,
      direction: absZ < 0.8 ? 'nominal' : z > 0 ? 'elevated' : 'dropped',
    };
  });

  const totalAbsZ = factors.reduce((acc, f) => acc + Math.abs(f.z_score), 0) || 1;
  for (const f of factors) {
    f.impact_pct = Number(((Math.abs(f.z_score) / totalAbsZ) * 100).toFixed(1));
  }
  factors.sort((a, b) => Math.abs(b.z_score) - Math.abs(a.z_score));

  // Combine Isolation Forest score + baseline deviation into calibrated anomaly score (0..1)
  const maxAbsZ = Math.max(...factors.map((f) => Math.abs(f.z_score)));
  const rmsZ = Math.sqrt(factors.reduce((a, f) => a + f.z_score ** 2, 0) / factors.length);
  const deviationScore = Math.min(1, rmsZ / 4.2);
  const anomalyScore = Number(Math.min(0.99, Math.max(0.04, 0.45 * rawIforestScore + 0.55 * deviationScore)).toFixed(3));
  const isAnomaly = anomalyScore >= 0.58 || maxAbsZ >= 2.3;

  // Check if active supervised classifier exists
  const activeModel = getActiveModel();
  let supervisedProb: number | null = null;

  if (activeModel.weights && activeModel.means && activeModel.stds) {
    let zSum = activeModel.bias;
    for (let i = 0; i < targetVec.length; i++) {
      const standardized = (targetVec[i] - activeModel.means[i]) / Math.max(1e-6, activeModel.stds[i]);
      zSum += activeModel.weights[i] * standardized;
    }
    supervisedProb = Number((sigmoid(zSum) * 100).toFixed(1));
  }

  // Risk score (0..100): clearly distinguish anomaly-based score vs blended calibrated probability
  const unsupervisedRisk = Math.min(100, Math.max(2, (anomalyScore * 68) + Math.min(32, maxAbsZ * 8.5)));
  const riskScore = supervisedProb !== null
    ? Number((0.45 * unsupervisedRisk + 0.55 * supervisedProb).toFixed(1))
    : Number(unsupervisedRisk.toFixed(1));

  const riskCategory = classifyRiskCategory(riskScore);
  const topFactor = factors[0];
  const secondFactor = factors[1];

  const confidenceNote = supervisedProb !== null
    ? `Blended Isolation Forest anomaly score (${(anomalyScore * 100).toFixed(0)}%) and supervised failure probability (${supervisedProb.toFixed(1)}%) from ${activeModel.version_tag}.`
    : `Derived from Isolation Forest anomaly score (${(anomalyScore * 100).toFixed(0)}%) and per-machine baseline z-scores. Needs >= 6 confirmed feedback labels for supervised calibration.`;

  let recommendedAction = 'Continue standard scheduled monitoring.';
  if (riskCategory === 'Critical Risk') {
    recommendedAction = `Immediate inspection recommended: check ${topFactor.label.toLowerCase()} and ${secondFactor.label.toLowerCase()} before next shift.`;
  } else if (riskCategory === 'High Risk') {
    recommendedAction = `Schedule diagnostic inspection within 24 hours focusing on ${topFactor.label.toLowerCase()}.`;
  } else if (riskCategory === 'Medium Risk') {
    recommendedAction = `Monitor closely over next operating cycle; ${topFactor.label.toLowerCase()} is trending away from baseline.`;
  }

  const explanation =
    maxAbsZ < 0.9
      ? `All primary telemetry channels remain within 0.9σ of ${machine.machine_code}'s learned operating baseline.`
      : `${topFactor.label} is ${topFactor.direction} at ${topFactor.value} vs. baseline ${topFactor.baseline} (${topFactor.z_score >= 0 ? '+' : ''}${topFactor.z_score}σ), contributing ${topFactor.impact_pct}% of the anomaly signal alongside ${secondFactor.label} (${secondFactor.z_score >= 0 ? '+' : ''}${secondFactor.z_score}σ).`;

  return {
    model_version: activeModel.version_tag,
    anomaly_score: anomalyScore,
    is_anomaly: isAnomaly,
    supervised_probability: supervisedProb,
    risk_score: riskScore,
    risk_category: riskCategory,
    confidence_note: confidenceNote,
    contributing_factors: factors,
    recommended_action: recommendedAction,
    explanation,
  };
}

export interface RetrainResult {
  success: boolean;
  status: 'deployed' | 'retained_previous' | 'insufficient_data';
  message: string;
  training_record?: {
    previous_version: string;
    candidate_version: string;
    samples_used: number;
    confirmed_failures: number;
    false_alarms: number;
    previous_f1: number | null;
    candidate_f1: number;
    candidate_accuracy: number;
    candidate_precision: number;
    candidate_recall: number;
    deployed: boolean;
  };
}

function trainLogisticRegression(
  X: number[][],
  y: number[],
  epochs = 280,
  lr = 0.15,
  l2 = 0.02
): { weights: number[]; bias: number; means: number[]; stds: number[] } {
  const n = X.length;
  const d = X[0].length;

  const means = new Array(d).fill(0);
  const stds = new Array(d).fill(1);

  for (let j = 0; j < d; j++) {
    const col = X.map((row) => row[j]);
    const mean = col.reduce((a, b) => a + b, 0) / n;
    const variance = col.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n);
    means[j] = mean;
    stds[j] = Math.max(1e-4, Math.sqrt(variance));
  }

  const Xs = X.map((row) => row.map((v, j) => (v - means[j]) / stds[j]));
  const weights = new Array(d).fill(0);
  let bias = 0;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradW = new Array(d).fill(0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      let z = bias;
      for (let j = 0; j < d; j++) z += weights[j] * Xs[i][j];
      const pred = sigmoid(z);
      const err = pred - y[i];
      gradB += err;
      for (let j = 0; j < d; j++) {
        gradW[j] += err * Xs[i][j];
      }
    }
    bias -= (lr * gradB) / n;
    for (let j = 0; j < d; j++) {
      weights[j] -= lr * (gradW[j] / n + l2 * weights[j]);
    }
  }

  return { weights, bias, means, stds };
}

function evaluateClassifier(
  X: number[][],
  y: number[],
  model: { weights: number[]; bias: number; means: number[]; stds: number[] }
): { accuracy: number; precision: number; recall: number; f1: number } {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;

  for (let i = 0; i < X.length; i++) {
    let z = model.bias;
    for (let j = 0; j < X[i].length; j++) {
      z += model.weights[j] * ((X[i][j] - model.means[j]) / model.stds[j]);
    }
    const pred = sigmoid(z) >= 0.5 ? 1 : 0;
    if (pred === 1 && y[i] === 1) tp++;
    else if (pred === 1 && y[i] === 0) fp++;
    else if (pred === 0 && y[i] === 1) fn++;
    else tn++;
  }

  const accuracy = (tp + tn) / Math.max(1, X.length);
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    accuracy: Number(accuracy.toFixed(4)),
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
  };
}

export function retrainSupervisedModel(userId: number | null): RetrainResult {
  const feedbackRows = db
    .prepare(`
      SELECT f.id, f.machine_id, f.outcome, p.reading_id,
             m.machine_code, m.name, m.baseline_temp, m.baseline_vibration,
             m.baseline_pressure, m.baseline_rpm, m.baseline_current,
             sr.temperature, sr.vibration, sr.pressure, sr.rpm, sr.current, sr.operating_hours
      FROM feedback f
      JOIN machines m ON f.machine_id = m.id
      LEFT JOIN predictions p ON f.prediction_id = p.id
      LEFT JOIN sensor_readings sr ON sr.id = COALESCE(
        p.reading_id,
        (SELECT id FROM sensor_readings WHERE machine_id = f.machine_id ORDER BY recorded_at DESC LIMIT 1)
      )
      WHERE sr.temperature IS NOT NULL
      ORDER BY f.created_at ASC
    `)
    .all() as unknown as Array<
    ReadingInput &
      MachineBaseline & {
        id: number;
        machine_id: number;
        outcome: string;
      }
  >;

  const MINIMUM_LABELS = 6;
  if (feedbackRows.length < MINIMUM_LABELS) {
    return {
      success: false,
      status: 'insufficient_data',
      message: `Insufficient labelled feedback (${feedbackRows.length}/${MINIMUM_LABELS} required). Confirm at least ${MINIMUM_LABELS} alerts as actual failures or false alarms before retraining.`,
    };
  }

  const confirmedFailures = feedbackRows.filter((r) => r.outcome === 'actual_failure').length;
  const falseAlarms = feedbackRows.filter((r) => r.outcome !== 'actual_failure').length;

  if (confirmedFailures < 2 || falseAlarms < 2) {
    return {
      success: false,
      status: 'insufficient_data',
      message: `Class balance required: need at least 2 confirmed failures (have ${confirmedFailures}) and 2 false alarms / non-failures (have ${falseAlarms}) to train and evaluate a binary classifier.`,
    };
  }

  const X: number[][] = feedbackRows.map((row) => extractFeatureVector(row, row));
  const y: number[] = feedbackRows.map((row) => (row.outcome === 'actual_failure' ? 1 : 0));

  // Stratified split (70% train, 30% holdout validation)
  const posIdx = y.map((v, i) => (v === 1 ? i : -1)).filter((i) => i >= 0);
  const negIdx = y.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);

  const valPos = posIdx.slice(-Math.max(1, Math.floor(posIdx.length * 0.3)));
  const valNeg = negIdx.slice(-Math.max(1, Math.floor(negIdx.length * 0.3)));
  const valSet = new Set([...valPos, ...valNeg]);

  const trainX: number[][] = [];
  const trainY: number[] = [];
  const valX: number[][] = [];
  const valY: number[] = [];

  for (let i = 0; i < X.length; i++) {
    if (valSet.has(i)) {
      valX.push(X[i]);
      valY.push(y[i]);
    } else {
      trainX.push(X[i]);
      trainY.push(y[i]);
    }
  }

  const candidate = trainLogisticRegression(trainX, trainY);
  const metrics = evaluateClassifier(valX, valY, candidate);

  // Refit final weights on full labelled set if accepted
  const fullModel = trainLogisticRegression(X, y);

  const active = getActiveModel();
  const prevF1 = active.f1_score;
  const versionCountRow = db.prepare(`SELECT COUNT(*) AS count FROM model_versions`).get() as { count: number };
  const candidateVersion = `v1.${versionCountRow.count}-hybrid`;

  // Deploy only if no previous supervised model exists OR candidate F1 >= prevF1 - 0.02 and F1 >= 0.5
  const meetsCriteria =
    metrics.f1 >= 0.5 && (prevF1 === null || metrics.f1 >= prevF1 - 0.02);

  const reason = meetsCriteria
    ? `Candidate ${candidateVersion} achieved validation F1 ${(metrics.f1 * 100).toFixed(1)}% (Accuracy ${(metrics.accuracy * 100).toFixed(1)}%) and met deployment criteria.`
    : `Candidate ${candidateVersion} scored validation F1 ${(metrics.f1 * 100).toFixed(1)}%, below deployment threshold (${prevF1 !== null ? `previous ${(prevF1 * 100).toFixed(1)}%` : '50.0%'}). Retained ${active.version_tag}.`;

  if (meetsCriteria) {
    db.prepare(`UPDATE model_versions SET is_active = 0`).run();
    const metadataJson = JSON.stringify({
      weights: fullModel.weights.map((w) => Number(w.toFixed(5))),
      bias: Number(fullModel.bias.toFixed(5)),
      means: fullModel.means.map((m) => Number(m.toFixed(5))),
      stds: fullModel.stds.map((s) => Number(s.toFixed(5))),
    });
    db.prepare(`
      INSERT INTO model_versions (
        version_tag, algorithm, is_active, training_samples, accuracy, precision_score, recall_score, f1_score, notes
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)
    `).run(
      candidateVersion,
      'Isolation Forest + L2 Logistic Classifier',
      feedbackRows.length,
      metrics.accuracy,
      metrics.precision,
      metrics.recall,
      metrics.f1,
      `Trained on ${feedbackRows.length} confirmed feedback outcomes.__WEIGHTS__:${metadataJson}`
    );

    db.prepare(`UPDATE feedback SET used_in_training = 1`).run();
    cachedActiveModel = null;
  }

  db.prepare(`
    INSERT INTO training_history (
      triggered_by, previous_version, candidate_version, samples_used,
      confirmed_failures, false_alarms, previous_f1, candidate_f1,
      candidate_accuracy, candidate_precision, candidate_recall, deployed, decision_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    userId,
    active.version_tag,
    candidateVersion,
    feedbackRows.length,
    confirmedFailures,
    falseAlarms,
    prevF1,
    metrics.f1,
    metrics.accuracy,
    metrics.precision,
    metrics.recall,
    meetsCriteria ? 1 : 0,
    reason
  );

  return {
    success: true,
    status: meetsCriteria ? 'deployed' : 'retained_previous',
    message: reason,
    training_record: {
      previous_version: active.version_tag,
      candidate_version: candidateVersion,
      samples_used: feedbackRows.length,
      confirmed_failures: confirmedFailures,
      false_alarms: falseAlarms,
      previous_f1: prevF1,
      candidate_f1: metrics.f1,
      candidate_accuracy: metrics.accuracy,
      candidate_precision: metrics.precision,
      candidate_recall: metrics.recall,
      deployed: meetsCriteria,
    },
  };
}
