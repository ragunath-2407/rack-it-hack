import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BellRing,
  Cpu,
  Database,
  FileSpreadsheet,
  GitBranch,
  LineChart,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { HealthStatusLabel } from '../components/StatusIndicator';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../services/api';

interface PreviewPayload {
  is_demo_preview: boolean;
  summary: {
    total_machines: number;
    healthy: number;
    warning: number;
    critical: number;
    active_alerts: number;
    total_predictions: number;
    active_model_version: string;
  };
  machines: Array<{
    id: number;
    machine_code: string;
    name: string;
    machine_type: string;
    location: string;
    health_status: string;
    latest_risk_score: number;
  }>;
}

export function LandingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, startDemoSession } = useAuth();
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const fetchPreview = useCallback(() => {
    setPreviewError(false);
    apiRequest<PreviewPayload>('/api/public/preview')
      .then(setPreview)
      .catch(() => {
        setPreviewError(true);
      });
  }, []);

  useEffect(() => {
    fetchPreview();
  }, [fetchPreview]);

  useEffect(() => {
    if (location.hash) {
      const id = location.hash.slice(1);
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }, [location.hash]);

  const handleExploreDashboard = async () => {
    setDemoLoading(true);
    try {
      if (!user) {
        await startDemoSession();
      }
      navigate('/dashboard');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#071D18] text-[#F4FBF8]">
      <PublicNavbar />

      {/* Hero Section */}
      <section className="mx-auto max-w-7xl px-6 pt-14 pb-16 lg:pt-20 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-medium tracking-wide text-[#69DDB2] mb-4">
              Predictive Maintenance Platform · Open Innovation by Synergy-X
            </p>
            <h1 className="font-display text-[clamp(2.35rem,4.5vw,3.85rem)] font-bold leading-[1.08] tracking-tight text-[#F4FBF8] max-w-2xl [text-wrap:balance]">
              Predict Before It Breaks.
            </h1>
            <p className="mt-5 text-base sm:text-lg leading-relaxed text-[#B8D1C8] max-w-2xl">
              An intelligent predictive maintenance platform that learns machine behaviour, identifies early warning signs, and helps prevent unexpected equipment failures.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link
                to={user ? '/sensors' : '/register'}
                className="inline-flex items-center gap-2 rounded-lg bg-[#69DDB2] px-6 py-3 text-sm font-semibold text-[#071D18] transition-colors hover:bg-[#82E7C1] whitespace-nowrap"
              >
                Start Monitoring
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={handleExploreDashboard}
                disabled={demoLoading}
                className="inline-flex items-center gap-2 rounded-lg border border-[#2B6253] bg-[#102B24] px-6 py-3 text-sm font-semibold text-[#F4FBF8] transition-colors hover:border-[#69DDB2] whitespace-nowrap disabled:opacity-60"
              >
                {demoLoading ? 'Starting Demo Workspace...' : 'Explore Dashboard'}
              </button>
            </div>

            <div className="mt-10 pt-8 border-t border-[#1A4036] grid grid-cols-3 gap-6 max-w-xl">
              <div>
                <div className="font-mono text-2xl font-semibold text-[#F4FBF8] tabular-nums">
                  {preview ? preview.summary.total_machines : 5}
                </div>
                <div className="mt-1 text-xs text-[#9AB8AE]">Monitored Demo Assets</div>
              </div>
              <div>
                <div className="font-mono text-2xl font-semibold text-[#69DDB2] tabular-nums">
                  {preview ? preview.summary.active_model_version : 'v1.0-iforest'}
                </div>
                <div className="mt-1 text-xs text-[#9AB8AE]">Active ML Engine</div>
              </div>
              <div>
                <div className="font-mono text-2xl font-semibold text-[#F4FBF8] tabular-nums">
                  4-Tier
                </div>
                <div className="mt-1 text-xs text-[#9AB8AE]">Calibrated Risk Scoring</div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col">
            <div className="relative flex-1 overflow-hidden rounded-2xl border border-[#204C40] bg-[#102B24] min-h-[320px]">
              <img
                src="/src/assets/images/sensor_turbine_cutaway_1797059333499.jpg"
                alt="Isometric technical cross-section of CNC spindle and rotary compressor with sensor nodes"
                referrerPolicy="no-referrer"
                decoding="async"
                loading="eager"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#071D18] via-[#071D18]/25 to-transparent" />
              <div className="absolute bottom-0 left-0 right-0 p-6">
                <p className="text-xs text-[#69DDB2] font-medium">Multi-Sensor Feature Extraction</p>
                <p className="mt-1 text-sm text-[#E2F1EC]">
                  Thermal · Vibration · Pressure · RPM · Motor Current
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Demo Preview Strip */}
      <section className="border-y border-[#1A4036] bg-[#0B231D]">
        <div className="mx-auto max-w-7xl px-6 py-14">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <p className="text-xs font-medium text-[#69DDB2]">
                Live Simulation Preview · Clearly Labelled Demo Data
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-semibold text-[#F4FBF8]">
                Machine Health &amp; Anomaly Telemetry
              </h2>
            </div>
            <button
              type="button"
              onClick={handleExploreDashboard}
              className="inline-flex items-center gap-2 text-sm font-medium text-[#69DDB2] hover:text-[#9BEBD0] whitespace-nowrap"
            >
              Launch Interactive Demo Workspace
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#204C40] bg-[#102B24]">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E473D] text-xs font-medium text-[#9AB8AE]">
                  <th className="py-3.5 px-5">Machine ID</th>
                  <th className="py-3.5 px-5">Equipment</th>
                  <th className="py-3.5 px-5">Location</th>
                  <th className="py-3.5 px-5">Health Status</th>
                  <th className="py-3.5 px-5 text-right">Risk Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A4036] text-sm">
                {(preview?.machines || []).map((m) => (
                  <tr key={m.id} className="hover:bg-[#16382F]/60 transition-colors">
                    <td className="py-3.5 px-5 font-mono text-xs text-[#69DDB2] tabular-nums">{m.machine_code}</td>
                    <td className="py-3.5 px-5">
                      <div className="font-medium text-[#F4FBF8]">{m.name}</div>
                      <div className="text-xs text-[#9AB8AE]">{m.machine_type} · Demo Simulation</div>
                    </td>
                    <td className="py-3.5 px-5 text-[#C6DDD5]">{m.location}</td>
                    <td className="py-3.5 px-5">
                      <HealthStatusLabel status={m.health_status} />
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono font-semibold tabular-nums text-[#F4FBF8]">
                      {m.latest_risk_score.toFixed(1)}%
                    </td>
                  </tr>
                ))}
                {!preview && !previewError && (
                  <tr>
                    <td colSpan={5} className="py-8 px-5 text-center text-sm text-[#9AB8AE]">
                      Loading simulation telemetry from PredictIQ SQLite store...
                    </td>
                  </tr>
                )}
                {!preview && previewError && (
                  <tr>
                    <td colSpan={5} className="py-8 px-5 text-center text-sm text-[#FCA5A5]">
                      Unable to load live preview right now.{' '}
                      <button
                        type="button"
                        onClick={fetchPreview}
                        className="ml-2 underline text-[#69DDB2] hover:text-[#9BEBD0]"
                      >
                        Retry
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Core Capabilities Section */}
      <section id="features" className="mx-auto max-w-7xl px-6 py-20">
        <div className="max-w-2xl mb-12">
          <p className="text-xs font-medium text-[#69DDB2]">01. Capabilities</p>
          <h2 className="mt-2 font-display text-3xl font-semibold text-[#F4FBF8] [text-wrap:balance]">
            Built for workshops, laboratories, and growing industrial plants
          </h2>
          <p className="mt-3 text-[#B8D1C8] leading-relaxed">
            Small facilities often rely on reactive repairs or rigid schedules. PredictIQ replaces guesswork with machine-specific baselines and continuous human-in-the-loop learning.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
          <div className="md:col-span-7 rounded-2xl border border-[#204C40] bg-[#102B24] p-7">
            <Activity className="h-6 w-6 text-[#69DDB2]" />
            <h3 className="mt-4 font-display text-xl font-semibold text-[#F4FBF8]">
              01. Per-Machine Baseline &amp; Anomaly Detection
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#B8D1C8]">
              Instead of universal thresholds that trigger false alarms across different equipment, PredictIQ trains an Isolation Forest and z-score profile on each machine&apos;s own operating history across temperature, vibration, pressure, RPM, and current.
            </p>
          </div>

          <div className="md:col-span-5 rounded-2xl border border-[#204C40] bg-[#102B24] p-7">
            <RefreshCw className="h-6 w-6 text-[#69DDB2]" />
            <h3 className="mt-4 font-display text-xl font-semibold text-[#F4FBF8]">
              02. Predict → Confirm → Retrain Loop
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[#B8D1C8]">
              Technicians confirm whether an alert was a real failure or a false alarm. Once balanced labelled records accumulate, the supervised classifier retrains and deploys only if validation metrics pass.
            </p>
          </div>

          <div className="md:col-span-4 rounded-2xl border border-[#204C40] bg-[#16382F] p-6">
            <FileSpreadsheet className="h-5 w-5 text-[#69DDB2]" />
            <h3 className="mt-3 font-display text-lg font-semibold text-[#F4FBF8]">CSV &amp; Manual Ingestion</h3>
            <p className="mt-2 text-sm text-[#B8D1C8]">
              Upload historical sensor logs or log manual readings with automated range validation and baseline imputation.
            </p>
          </div>

          <div className="md:col-span-4 rounded-2xl border border-[#204C40] bg-[#16382F] p-6">
            <BellRing className="h-5 w-5 text-[#69DDB2]" />
            <h3 className="mt-3 font-display text-lg font-semibold text-[#F4FBF8]">Smart Threshold Alerts</h3>
            <p className="mt-2 text-sm text-[#B8D1C8]">
              Actionable warnings include contributing sensor factors, severity tiers, and targeted maintenance guidance.
            </p>
          </div>

          <div className="md:col-span-4 rounded-2xl border border-[#204C40] bg-[#16382F] p-6">
            <LineChart className="h-5 w-5 text-[#69DDB2]" />
            <h3 className="mt-3 font-display text-lg font-semibold text-[#F4FBF8]">Audit-Ready Analytics</h3>
            <p className="mt-2 text-sm text-[#B8D1C8]">
              Track fleet risk trends, anomaly history, model versions, and export filtered CSV inspection reports.
            </p>
          </div>
        </div>
      </section>

      {/* Technology Stack Section */}
      <section id="technology" className="border-t border-[#1A4036] bg-[#0B231D]">
        <div className="mx-auto max-w-7xl px-6 py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 overflow-hidden rounded-2xl border border-[#204C40] bg-[#102B24] min-h-[300px]">
            <img
              src="/src/assets/images/hero_industrial_facility_1797059334429.jpg"
              alt="Precision industrial manufacturing floor with CNC machinery"
              referrerPolicy="no-referrer"
              decoding="async"
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-[#69DDB2]">02. Architecture &amp; Technology</p>
            <h2 className="mt-2 font-display text-3xl font-semibold text-[#F4FBF8]">
              Transparent, verifiable ML engineering
            </h2>
            <p className="mt-3 text-sm sm:text-base text-[#B8D1C8] leading-relaxed">
              PredictIQ clearly separates unsupervised anomaly scores from calibrated supervised failure probabilities—and never displays fabricated accuracy metrics before real labelled feedback is evaluated.
            </p>

            <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
                <Cpu className="h-5 w-5 text-[#69DDB2]" />
                <div className="mt-2.5 text-sm font-semibold text-[#F4FBF8]">Python FastAPI &amp; scikit-learn</div>
                <p className="mt-1 text-xs text-[#9AB8AE]">
                  Isolation Forest, L2 Logistic Classifier, Pandas preprocessing, and Pydantic validation.
                </p>
              </div>
              <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
                <Database className="h-5 w-5 text-[#69DDB2]" />
                <div className="mt-2.5 text-sm font-semibold text-[#F4FBF8]">Migration-Ready SQLite</div>
                <p className="mt-1 text-xs text-[#9AB8AE]">
                  8 normalized relational tables ready for PostgreSQL upgrade in production.
                </p>
              </div>
              <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
                <GitBranch className="h-5 w-5 text-[#69DDB2]" />
                <div className="mt-2.5 text-sm font-semibold text-[#F4FBF8]">Gated Model Versioning</div>
                <p className="mt-1 text-xs text-[#9AB8AE]">
                  Retrained candidates deploy only when validation F1 meets promotion thresholds.
                </p>
              </div>
              <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
                <ShieldCheck className="h-5 w-5 text-[#69DDB2]" />
                <div className="mt-2.5 text-sm font-semibold text-[#F4FBF8]">Hashed Auth &amp; Simulation Mode</div>
                <p className="mt-1 text-xs text-[#9AB8AE]">
                  Salted password hashing, signed Bearer sessions, and clearly labelled demo simulation.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-[#1A4036] bg-[#071D18]">
        <div className="mx-auto max-w-7xl px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <div className="font-display font-bold text-[#F4FBF8]">PredictIQ</div>
            <p className="mt-1 text-xs text-[#9AB8AE]">
              Team Synergy-X · Praveen G, Ragunath M, Pranesh Y, Prithiv S
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[#B8D1C8]">
            <Link to="/how-it-works" className="hover:text-[#69DDB2]">How It Works</Link>
            <Link to="/about" className="hover:text-[#69DDB2]">About PredictIQ</Link>
            <Link to="/login" className="hover:text-[#69DDB2]">Login</Link>
            <button type="button" onClick={handleExploreDashboard} className="text-[#69DDB2] hover:underline">
              Demo Dashboard
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
