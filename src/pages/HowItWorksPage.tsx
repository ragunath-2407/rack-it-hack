import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Bell,
  Cpu,
  Database,
  Filter,
  RefreshCw,
} from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { useAuth } from '../context/AuthContext';

const STAGES = [
  {
    key: 'collect',
    step: '01',
    title: 'Collect',
    icon: Database,
    summary: 'Ingest multi-sensor machine readings via manual entry, CSV batches, or simulation.',
    detail:
      'PredictIQ captures six core physical telemetry channels per machine: temperature (°C), vibration (mm/s), pressure (bar), rotational speed (RPM), motor current (A), and cumulative operating hours. Every reading is tagged with its origin (manual, CSV dataset, or demo simulation) so simulated tests never masquerade as live hardware.',
    sample: 'Input: { temp: 81.4°C, vibration: 4.1 mm/s, pressure: 5.5 bar, rpm: 1940, current: 27.8 A }',
  },
  {
    key: 'clean',
    step: '02',
    title: 'Clean',
    icon: Filter,
    summary: 'Validate physical bounds, impute missing values, and engineer machine-relative features.',
    detail:
      'Before any model scores a reading, the preprocessing pipeline validates numeric types, clips physically impossible spikes, imputes missing cells using that specific machine’s healthy baseline, and computes derived features including thermal-vibration interaction index and load ratio.',
    sample: 'Features: [temp_diff: +19.9°C, vib_ratio: 2.15x, thermal_vib_index: 2.84, z_max: +3.1σ]',
  },
  {
    key: 'predict',
    step: '03',
    title: 'Predict',
    icon: Cpu,
    summary: 'Combine Isolation Forest anomaly scoring with supervised failure probability.',
    detail:
      'An unsupervised Isolation Forest trained on the machine’s early operating baseline detects structural anomalies, while per-machine z-scores identify which sensors drifted. Once enough confirmed feedback exists, a calibrated L2 Logistic Classifier blends supervised failure probability into the 0–100 risk score.',
    sample: 'Output: { anomaly_score: 0.78, risk_score: 79.4%, category: "High Risk", model: "v1.1-hybrid" }',
  },
  {
    key: 'alert',
    step: '04',
    title: 'Alert',
    icon: Bell,
    summary: 'Trigger severity-ranked alerts with root-cause factors and maintenance guidance.',
    detail:
      'When risk exceeds configured Warning or Critical thresholds—or when temperature or vibration spikes abruptly—PredictIQ opens an alert showing the exact contributing sensor percentages and recommended inspection action.',
    sample: 'Alert: ALT-CNC-M101 · Severity: High · Action: Inspect spindle bearing & cooling flow within 24h',
  },
  {
    key: 'learn',
    step: '05',
    title: 'Learn',
    icon: RefreshCw,
    summary: 'Confirm outcomes, retrain on validated labels, and gate model deployment.',
    detail:
      'Operators confirm each alert as Actual Failure, False Alarm, or No Failure Observed. When enough balanced labels are stored, backend retraining splits validation data, evaluates F1/Accuracy/Precision/Recall, and deploys the new model version only if it meets quality criteria.',
    sample: 'Retrain Gate: Candidate v1.1-hybrid F1 88.2% >= threshold -> Deployed to production scoring',
  },
];

export function HowItWorksPage() {
  const [activeIdx, setActiveIdx] = useState(0);
  const navigate = useNavigate();
  const { user, startDemoSession } = useAuth();
  const current = STAGES[activeIdx];
  const Icon = current.icon;

  const handleTryLive = async () => {
    if (!user) await startDemoSession();
    navigate('/feedback');
  };

  return (
    <div className="min-h-screen bg-[#071D18] text-[#F4FBF8]">
      <PublicNavbar />

      <main className="mx-auto max-w-7xl px-6 py-16">
        <div className="max-w-3xl">
          <p className="text-xs font-medium text-[#69DDB2]">System Pipeline</p>
          <h1 className="mt-2 font-display text-4xl font-bold text-[#F4FBF8] [text-wrap:balance]">
            How PredictIQ turns raw sensor logs into self-improving maintenance intelligence
          </h1>
          <p className="mt-4 text-base text-[#B8D1C8] leading-relaxed">
            Select any stage in the pipeline below to inspect how data flows from ingestion to validated model retraining.
          </p>
        </div>

        {/* Interactive Stage Selector */}
        <div className="mt-12 grid grid-cols-1 sm:grid-cols-5 gap-3">
          {STAGES.map((stage, idx) => {
            const StageIcon = stage.icon;
            const active = idx === activeIdx;
            return (
              <button
                key={stage.key}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`text-left rounded-xl border p-4 transition-all ${
                  active
                    ? 'border-[#69DDB2] bg-[#16382F]'
                    : 'border-[#204C40] bg-[#102B24] hover:border-[#347865]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs text-[#69DDB2] tabular-nums">{stage.step}</span>
                  <StageIcon className={`h-4 w-4 ${active ? 'text-[#69DDB2]' : 'text-[#89A89E]'}`} />
                </div>
                <div className="mt-3 font-display text-lg font-semibold text-[#F4FBF8]">{stage.title}</div>
                <p className="mt-1 text-xs text-[#9AB8AE] line-clamp-2">{stage.summary}</p>
              </button>
            );
          })}
        </div>

        {/* Stage Deep Dive */}
        <div className="mt-8 rounded-2xl border border-[#204C40] bg-[#102B24] p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7">
            <div className="flex items-center gap-3 text-sm font-medium text-[#69DDB2]">
              <Icon className="h-5 w-5" />
              <span>Stage {current.step} · {current.title}</span>
            </div>
            <h2 className="mt-3 font-display text-2xl font-semibold text-[#F4FBF8]">{current.summary}</h2>
            <p className="mt-4 text-sm sm:text-base leading-relaxed text-[#C6DDD5]">{current.detail}</p>

            <div className="mt-6 rounded-xl border border-[#204C40] bg-[#071D18] p-4 font-mono text-xs text-[#69DDB2] overflow-x-auto">
              {current.sample}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-[#204C40] bg-[#16382F] p-6 space-y-5">
            <div>
              <Activity className="h-6 w-6 text-[#69DDB2]" />
              <h3 className="mt-3 font-display text-lg font-semibold text-[#F4FBF8]">
                See the Predict → Confirm → Retrain cycle live
              </h3>
              <p className="mt-2 text-sm text-[#B8D1C8]">
                Test the full 5-stage loop in our interactive sandbox using real Isolation Forest scoring and scikit-learn-style gated retraining.
              </p>
            </div>
            <button
              type="button"
              onClick={handleTryLive}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#69DDB2] px-5 py-2.5 text-sm font-semibold text-[#071D18] hover:bg-[#82E7C1] transition-colors"
            >
              Open Self-Learning Console
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
