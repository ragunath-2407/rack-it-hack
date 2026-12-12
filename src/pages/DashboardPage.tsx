import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Cpu,
  Play,
  RefreshCw,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { HealthStatusLabel } from '../components/StatusIndicator';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../services/api';
import type { AlertRecord, Machine } from '../types';

interface OverviewResponse {
  kpis: {
    total_machines: number;
    healthy_machines: number;
    warning_machines: number;
    critical_machines: number;
    total_predictions: number;
    active_alerts: number;
    feedback_count: number;
    active_model_version: string;
    active_model_f1: number | null;
  };
  machines: Machine[];
  recent_alerts: AlertRecord[];
  readings_series: Array<{
    id: number;
    machine_code: string;
    temperature: number;
    vibration: number;
    pressure: number;
    recorded_at: string;
  }>;
  prediction_trends: Array<{
    id: number;
    machine_code: string;
    risk_score: number;
    anomaly_score: number;
    predicted_at: string;
  }>;
  recent_activities: Array<{
    id: string;
    kind: string;
    title: string;
    detail: string;
    timestamp: string;
  }>;
}

export function DashboardPage() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [simMachineId, setSimMachineId] = useState<number>(1);
  const [simRunning, setSimRunning] = useState(false);
  const { showToast } = useToast();

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<OverviewResponse>('/api/analytics/overview');
      setData(res);
      if (res.machines.length > 0) {
        setSimMachineId((prev) => (res.machines.some((m) => m.id === prev) ? prev : res.machines[0].id));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load dashboard overview.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSimulate = async (scenario: 'nominal' | 'degradation' | 'critical_spike') => {
    if (!simMachineId) return;
    setSimRunning(true);
    try {
      const res = await apiRequest<{
        prediction: { risk_score: number; risk_category: string };
        alert: { alertCreated: boolean };
      }>('/api/demo/simulate', {
        method: 'POST',
        body: JSON.stringify({ machine_id: simMachineId, scenario }),
      });
      showToast(
        `Simulated ${scenario.replace('_', ' ')}: Risk ${res.prediction.risk_score}% (${res.prediction.risk_category})${res.alert.alertCreated ? ' · Alert generated' : ''}.`,
        res.alert.alertCreated ? 'info' : 'success'
      );
      await loadOverview();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Simulation failed.', 'error');
    } finally {
      setSimRunning(false);
    }
  };

  const chartReadings = useMemo(
    () =>
      (data?.readings_series || []).slice(-24).map((r) => ({
        time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        temperature: r.temperature,
        vibration: r.vibration,
        pressure: r.pressure,
        machine: r.machine_code,
      })),
    [data?.readings_series]
  );

  const chartRisks = useMemo(
    () =>
      (data?.prediction_trends || []).slice(-20).map((p) => ({
        time: new Date(p.predicted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        risk: p.risk_score,
        anomaly: Number((p.anomaly_score * 100).toFixed(1)),
        machine: p.machine_code,
      })),
    [data?.prediction_trends]
  );

  return (
    <DashboardLayout
      title="Operations Dashboard"
      subtitle="Fleet health, anomaly risk scores, telemetry trends, and simulation controls"
      actions={
        <button
          type="button"
          onClick={loadOverview}
          className="inline-flex items-center gap-2 rounded-lg border border-[#265A4C] bg-[#102B24] px-3.5 py-2 text-xs font-medium text-[#E2F1EC] hover:border-[#69DDB2] whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      }
    >
      {loading && !data ? (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="h-24 rounded-xl border border-[#204C40] bg-[#102B24] animate-pulse" />
          ))}
        </div>
      ) : !data ? (
        <div className="rounded-xl border border-[#EF4444]/40 bg-[#2A1416] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-sm text-[#FCA5A5]">Unable to load telemetry overview from the server.</div>
          <button
            type="button"
            onClick={loadOverview}
            className="rounded-lg bg-[#69DDB2] px-4 py-2 text-xs font-semibold text-[#071D18]"
          >
            Retry Connection
          </button>
        </div>
      ) : (
        <div className="space-y-7">
          {/* 7 Core KPIs */}
          <section className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-4">
            <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
              <div className="text-xs text-[#9AB8AE]">Total Machines</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F4FBF8]">
                {data?.kpis.total_machines ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
              <div className="text-xs text-[#9AB8AE]">Healthy</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#69DDB2]">
                {data?.kpis.healthy_machines ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
              <div className="text-xs text-[#9AB8AE]">Warning</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F59E0B]">
                {data?.kpis.warning_machines ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
              <div className="text-xs text-[#9AB8AE]">Critical</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#EF4444]">
                {data?.kpis.critical_machines ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
              <div className="text-xs text-[#9AB8AE]">Total Predictions</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#F4FBF8]">
                {data?.kpis.total_predictions ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
              <div className="text-xs text-[#9AB8AE]">Active Alerts</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#FCD34D]">
                {data?.kpis.active_alerts ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
              <div className="text-xs text-[#9AB8AE]">Model Performance</div>
              <div className="mt-2 font-mono text-lg font-semibold tabular-nums text-[#69DDB2] truncate">
                {data?.kpis.active_model_f1 !== null && data?.kpis.active_model_f1 !== undefined
                  ? `F1 ${(data.kpis.active_model_f1 * 100).toFixed(1)}%`
                  : 'Unsupervised'}
              </div>
              <div className="text-[11px] text-[#9AB8AE] truncate">{data?.kpis.active_model_version}</div>
            </div>
          </section>

          {/* Clearly Labelled Demo Simulator Strip */}
          <section className="rounded-xl border border-[#265A4C] bg-[#102B24] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#69DDB2]">
                <Play className="h-3.5 w-3.5" />
                <span>Interactive Simulation Mode · No Physical Sensors Connected</span>
              </div>
              <p className="mt-1 text-xs text-[#B8D1C8]">
                Generate realistic sensor readings, persist them to SQLite, run Isolation Forest scoring, and test alert triggers live.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={simMachineId}
                onChange={(e) => setSimMachineId(Number(e.target.value))}
                aria-label="Select machine for simulation"
                className="rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-xs text-[#F4FBF8] focus:border-[#69DDB2] focus:outline-none"
              >
                {(data?.machines || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.machine_code} · {m.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={simRunning || (data?.machines?.length ?? 0) === 0}
                onClick={() => handleSimulate('nominal')}
                className="rounded-lg border border-[#2B6253] bg-[#16382F] px-3 py-2 text-xs font-medium text-[#69DDB2] hover:border-[#69DDB2] disabled:opacity-50 whitespace-nowrap"
              >
                Simulate Normal
              </button>
              <button
                type="button"
                disabled={simRunning || (data?.machines?.length ?? 0) === 0}
                onClick={() => handleSimulate('degradation')}
                className="rounded-lg border border-[#F59E0B]/40 bg-[#2C200F] px-3 py-2 text-xs font-medium text-[#FCD34D] hover:border-[#F59E0B] disabled:opacity-50 whitespace-nowrap"
              >
                Simulate Drift
              </button>
              <button
                type="button"
                disabled={simRunning || (data?.machines?.length ?? 0) === 0}
                onClick={() => handleSimulate('critical_spike')}
                className="rounded-lg border border-[#EF4444]/40 bg-[#2D1416] px-3 py-2 text-xs font-medium text-[#FCA5A5] hover:border-[#EF4444] disabled:opacity-50 whitespace-nowrap"
              >
                Simulate Critical Spike
              </button>
            </div>
          </section>

          {/* Charts Row */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 min-w-0 rounded-xl border border-[#204C40] bg-[#102B24] p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">
                    Temperature &amp; Pressure Telemetry
                  </h2>
                  <p className="text-xs text-[#9AB8AE]">Recent 24 fleet readings (°C and bar)</p>
                </div>
                <Activity className="h-4 w-4 text-[#69DDB2]" />
              </div>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height={256} minWidth={0}>
                  <AreaChart data={chartReadings}>
                    <CartesianGrid stroke="#1D443A" strokeDasharray="3 3" />
                    <XAxis dataKey="time" stroke="#89A89E" fontSize={11} />
                    <YAxis stroke="#89A89E" fontSize={11} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#071D18', borderColor: '#265A4C', borderRadius: 8, fontSize: 12 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="temperature"
                      name="Temp (°C)"
                      stroke="#69DDB2"
                      fill="#69DDB2"
                      fillOpacity={0.18}
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="pressure"
                      name="Pressure (bar)"
                      stroke="#F59E0B"
                      fill="#F59E0B"
                      fillOpacity={0.12}
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 min-w-0 rounded-xl border border-[#204C40] bg-[#102B24] p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">
                    Failure Risk &amp; Vibration Trend
                  </h2>
                  <p className="text-xs text-[#9AB8AE]">Model risk score (%) vs anomaly signal</p>
                </div>
                <AlertTriangle className="h-4 w-4 text-[#F59E0B]" />
              </div>
              <div className="h-64 w-full min-w-0">
                <ResponsiveContainer width="100%" height={256} minWidth={0}>
                  <AreaChart data={chartRisks}>
                    <CartesianGrid stroke="#1D443A" strokeDasharray="3 3" />
                    <XAxis dataKey="time" stroke="#89A89E" fontSize={11} />
                    <YAxis stroke="#89A89E" fontSize={11} domain={[0, 100]} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#071D18', borderColor: '#265A4C', borderRadius: 8, fontSize: 12 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="risk"
                      name="Risk Score (%)"
                      stroke="#EF4444"
                      fill="#EF4444"
                      fillOpacity={0.16}
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="anomaly"
                      name="Anomaly (%)"
                      stroke="#69DDB2"
                      fill="#69DDB2"
                      fillOpacity={0.1}
                      strokeWidth={1.75}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Machine Health Overview & Recent Alerts */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 rounded-xl border border-[#204C40] bg-[#102B24] overflow-hidden">
              <div className="flex items-center justify-between px-6 py-4 border-b border-[#1E473D]">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-[#69DDB2]" />
                  <h2 className="font-display text-base font-semibold text-[#F4FBF8]">Machine-Wise Risk Overview</h2>
                </div>
                <Link to="/machines" className="text-xs font-medium text-[#69DDB2] hover:underline inline-flex items-center gap-1">
                  Manage Machines <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#1A4036] text-xs text-[#9AB8AE]">
                      <th className="py-3 px-5">Machine</th>
                      <th className="py-3 px-5">Location</th>
                      <th className="py-3 px-5">Status</th>
                      <th className="py-3 px-5 text-right">Risk</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A4036] text-sm">
                    {(data?.machines || []).map((m) => (
                      <tr key={m.id} className="hover:bg-[#16382F]/50">
                        <td className="py-3 px-5">
                          <Link to={`/machines/${m.id}`} className="font-medium text-[#F4FBF8] hover:text-[#69DDB2]">
                            {m.name}
                          </Link>
                          <div className="font-mono text-xs text-[#9AB8AE]">{m.machine_code}</div>
                        </td>
                        <td className="py-3 px-5 text-xs text-[#C6DDD5]">{m.location}</td>
                        <td className="py-3 px-5">
                          <HealthStatusLabel status={m.health_status} />
                        </td>
                        <td className="py-3 px-5 text-right font-mono font-semibold tabular-nums text-[#F4FBF8]">
                          {m.latest_risk_score.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-6">
              <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-display text-base font-semibold text-[#F4FBF8]">Recent Alerts</h2>
                  <Link to="/alerts" className="text-xs font-medium text-[#69DDB2] hover:underline">
                    View All
                  </Link>
                </div>
                <div className="space-y-3">
                  {(data?.recent_alerts || []).slice(0, 4).map((a) => (
                    <div key={a.id} className="rounded-lg border border-[#1E473D] bg-[#16382F] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-[#69DDB2]">{a.machine_code}</span>
                        <HealthStatusLabel status={a.severity} />
                      </div>
                      <div className="mt-1 text-sm font-medium text-[#F4FBF8]">{a.alert_type}</div>
                      <div className="mt-1 text-xs text-[#9AB8AE]">
                        Risk {a.risk_score}% · Status: {a.status}
                      </div>
                    </div>
                  ))}
                  {(!data?.recent_alerts || data.recent_alerts.length === 0) && (
                    <p className="text-xs text-[#9AB8AE] py-4">No active alerts triggered yet.</p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-5">
                <h2 className="font-display text-base font-semibold text-[#F4FBF8] mb-3">Recent Activity</h2>
                <div className="space-y-2.5">
                  {(data?.recent_activities || []).slice(0, 4).map((act) => (
                    <div key={act.id} className="text-xs border-b border-[#1A4036] pb-2.5 last:border-0 last:pb-0">
                      <div className="font-medium text-[#E2F1EC]">{act.title}</div>
                      <div className="text-[#9AB8AE] mt-0.5">{act.detail}</div>
                    </div>
                  ))}
                  {(!data?.recent_activities || data.recent_activities.length === 0) && (
                    <p className="text-xs text-[#9AB8AE]">Activity log will populate as predictions and training cycles run.</p>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </DashboardLayout>
  );
}
