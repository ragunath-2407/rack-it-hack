import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Cpu, Play } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { DataSourceLabel, HealthStatusLabel } from '../components/StatusIndicator';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../services/api';
import type { AlertRecord, Machine, PredictionRecord, SensorReading } from '../types';

interface MachineDetailPayload {
  machine: Machine;
  readings: SensorReading[];
  predictions: PredictionRecord[];
  alerts: AlertRecord[];
}

export function MachineDetailPage() {
  const { id } = useParams();
  const [detail, setDetail] = useState<MachineDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningPred, setRunningPred] = useState(false);
  const { showToast } = useToast();

  const loadDetail = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiRequest<MachineDetailPayload>(`/api/machines/${id}`);
      setDetail(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load machine details.', 'error');
    } finally {
      setLoading(false);
    }
  }, [id, showToast]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleRunPrediction = async () => {
    if (!id) return;
    setRunningPred(true);
    try {
      const res = await apiRequest<{ prediction: PredictionRecord; alert: { alertCreated: boolean } }>(
        '/api/predictions/run',
        {
          method: 'POST',
          body: JSON.stringify({ machine_id: Number(id) }),
        }
      );
      showToast(
        `Prediction complete: ${res.prediction.risk_score}% (${res.prediction.risk_category})${res.alert.alertCreated ? ' · Alert created' : ''}.`,
        res.alert.alertCreated ? 'info' : 'success'
      );
      await loadDetail();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Prediction failed.', 'error');
    } finally {
      setRunningPred(false);
    }
  };

  const machine = detail?.machine;
  const latestPred = detail?.predictions?.[0];
  const chartData = useMemo(
    () =>
      [...(detail?.readings || [])]
        .reverse()
        .slice(-24)
        .map((r) => ({
          time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          temperature: r.temperature,
          vibration: r.vibration,
          current: r.current,
        })),
    [detail?.readings]
  );

  return (
    <DashboardLayout
      title={machine ? `${machine.name}` : 'Machine Inspection'}
      subtitle={machine ? `${machine.machine_code} · ${machine.machine_type} · ${machine.location}` : undefined}
      actions={
        <div className="flex items-center gap-3">
          <Link
            to="/machines"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#265A4C] px-3 py-2 text-xs font-medium text-[#C6DDD5] hover:border-[#69DDB2]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Machines
          </Link>
          <button
            type="button"
            disabled={runningPred || !machine}
            onClick={handleRunPrediction}
            className="inline-flex items-center gap-2 rounded-lg bg-[#69DDB2] px-4 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1] disabled:opacity-60 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {runningPred ? 'Running ML Engine...' : 'Run Prediction'}
          </button>
        </div>
      }
    >
      {loading && <div className="text-sm text-[#9AB8AE]">Loading machine diagnostics...</div>}
      {!loading && machine && (
        <div className="space-y-6">
          {/* Baseline & Latest Health Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-xl border border-[#204C40] bg-[#102B24] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-medium text-[#69DDB2]">
                  <Cpu className="h-4 w-4" />
                  <span>Machine Profile &amp; Baseline</span>
                </div>
                <HealthStatusLabel status={machine.health_status} />
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2 border-t border-[#1E473D]">
                <div>
                  <div className="text-xs text-[#9AB8AE]">Latest Risk Score</div>
                  <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F4FBF8]">
                    {machine.latest_risk_score.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#9AB8AE]">Installed Date</div>
                  <div className="mt-1 font-mono text-sm text-[#E2F1EC] tabular-nums">
                    {machine.installation_date}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[#1E473D] grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-[#9AB8AE]">Base Temp</div>
                  <div className="font-mono font-semibold text-[#F4FBF8] tabular-nums">{machine.baseline_temp} °C</div>
                </div>
                <div>
                  <div className="text-[#9AB8AE]">Base Vibration</div>
                  <div className="font-mono font-semibold text-[#F4FBF8] tabular-nums">{machine.baseline_vibration} mm/s</div>
                </div>
                <div>
                  <div className="text-[#9AB8AE]">Base Pressure</div>
                  <div className="font-mono font-semibold text-[#F4FBF8] tabular-nums">{machine.baseline_pressure} bar</div>
                </div>
                <div>
                  <div className="text-[#9AB8AE]">Base RPM</div>
                  <div className="font-mono font-semibold text-[#F4FBF8] tabular-nums">{machine.baseline_rpm}</div>
                </div>
                <div>
                  <div className="text-[#9AB8AE]">Base Current</div>
                  <div className="font-mono font-semibold text-[#F4FBF8] tabular-nums">{machine.baseline_current} A</div>
                </div>
              </div>
            </div>

            {/* Latest Prediction Breakdown */}
            <div className="lg:col-span-7 rounded-xl border border-[#204C40] bg-[#102B24] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">Latest ML Assessment</h2>
                {latestPred && <HealthStatusLabel status={latestPred.risk_category} />}
              </div>

              {latestPred ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-4 rounded-lg border border-[#1E473D] bg-[#071D18] p-3.5 text-xs">
                    <div>
                      <div className="text-[#9AB8AE]">Anomaly Score</div>
                      <div className="mt-1 font-mono text-base font-semibold text-[#69DDB2] tabular-nums">
                        {(latestPred.anomaly_score * 100).toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[#9AB8AE]">Supervised Prob.</div>
                      <div className="mt-1 font-mono text-base font-semibold text-[#F4FBF8] tabular-nums">
                        {latestPred.supervised_probability !== null
                          ? `${latestPred.supervised_probability.toFixed(1)}%`
                          : 'Awaiting labels'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#9AB8AE]">Model Version</div>
                      <div className="mt-1 font-mono text-sm text-[#E2F1EC]">{latestPred.model_version}</div>
                    </div>
                  </div>

                  <p className="text-sm text-[#E2F1EC] leading-relaxed">{latestPred.explanation}</p>
                  <p className="text-xs text-[#69DDB2]">{latestPred.recommended_action}</p>
                  <p className="text-[11px] text-[#9AB8AE]">{latestPred.confidence_note}</p>

                  <div className="space-y-2 pt-2">
                    <div className="text-xs font-medium text-[#C6DDD5]">Contributing Sensor Deviations</div>
                    {latestPred.contributing_factors.slice(0, 4).map((f) => (
                      <div key={f.feature} className="flex items-center gap-3 text-xs">
                        <span className="w-40 text-[#B8D1C8] truncate">{f.label}</span>
                        <div className="flex-1 h-2 rounded-full bg-[#071D18] overflow-hidden">
                          <div
                            className="h-full bg-[#69DDB2]"
                            style={{ width: `${Math.min(100, f.impact_pct)}%` }}
                          />
                        </div>
                        <span className="w-20 text-right font-mono tabular-nums text-[#F4FBF8]">
                          {f.impact_pct}% ({f.z_score >= 0 ? '+' : ''}{f.z_score}σ)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-[#9AB8AE]">
                  No predictions run yet for this machine. Click Run Prediction or log sensor readings.
                </p>
              )}
            </div>
          </div>

          {/* Sensor Time-Series Chart */}
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-6 min-w-0">
            <h2 className="font-display text-lg font-semibold text-[#F4FBF8] mb-4">
              Sensor History (Temperature, Vibration, Current)
            </h2>
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height={256} minWidth={0}>
                <LineChart data={chartData}>
                  <CartesianGrid stroke="#1D443A" strokeDasharray="3 3" />
                  <XAxis dataKey="time" stroke="#89A89E" fontSize={11} />
                  <YAxis stroke="#89A89E" fontSize={11} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#071D18', borderColor: '#265A4C', borderRadius: 8, fontSize: 12 }}
                  />
                  <Line type="monotone" dataKey="temperature" name="Temp (°C)" stroke="#69DDB2" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="current" name="Current (A)" stroke="#F59E0B" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="vibration" name="Vibration (mm/s)" stroke="#EF4444" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Readings Table */}
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1E473D] flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#F4FBF8]">Recent Sensor Readings</h2>
              <Link to="/sensors" className="text-xs text-[#69DDB2] hover:underline">
                Log Reading / Upload CSV
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1A4036] text-[#9AB8AE]">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4 text-right">Temp (°C)</th>
                    <th className="py-3 px-4 text-right">Vibration (mm/s)</th>
                    <th className="py-3 px-4 text-right">Pressure (bar)</th>
                    <th className="py-3 px-4 text-right">RPM</th>
                    <th className="py-3 px-4 text-right">Current (A)</th>
                    <th className="py-3 px-4">Origin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A4036] font-mono tabular-nums">
                  {detail.readings.slice(0, 12).map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 text-[#C6DDD5]">{new Date(r.recorded_at).toLocaleString()}</td>
                      <td className="py-2.5 px-4 text-right">{r.temperature}</td>
                      <td className="py-2.5 px-4 text-right">{r.vibration}</td>
                      <td className="py-2.5 px-4 text-right">{r.pressure}</td>
                      <td className="py-2.5 px-4 text-right">{r.rpm}</td>
                      <td className="py-2.5 px-4 text-right">{r.current}</td>
                      <td className="py-2.5 px-4 font-sans">
                        <DataSourceLabel source={r.data_source} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
