import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { useToast } from '../context/ToastContext';
import { apiRequest, downloadCsvEndpoint } from '../services/api';
import type { Machine } from '../types';

interface AnalyticsData {
  machines: Machine[];
  readings_series: Array<{
    temperature: number;
    vibration: number;
    pressure: number;
    recorded_at: string;
  }>;
  prediction_trends: Array<{
    machine_code: string;
    risk_score: number;
    anomaly_score: number;
    is_anomaly: boolean | number;
    predicted_at: string;
  }>;
  alert_stats: Array<{ severity: string; status: string; count: number }>;
  training_history: Array<{
    candidate_version: string;
    candidate_f1: number | null;
    candidate_accuracy: number | null;
    deployed: boolean | number;
    trained_at: string;
  }>;
}

export function AnalyticsPage() {
  const [machineFilter, setMachineFilter] = useState<string>('all');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [machinesList, setMachinesList] = useState<Machine[]>([]);
  const { showToast } = useToast();

  const loadAnalytics = useCallback(async () => {
    try {
      const qs = machineFilter !== 'all' ? `?machine_id=${machineFilter}` : '';
      const res = await apiRequest<AnalyticsData>(`/api/analytics/overview${qs}`);
      setData(res);
      setMachinesList((prev) => (prev.length === 0 && res.machines.length > 0 ? res.machines : prev));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to load analytics.', 'error');
    }
  }, [machineFilter, showToast]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const handleExport = () => {
    const qs = machineFilter !== 'all' ? `?machine_id=${machineFilter}` : '';
    downloadCsvEndpoint(`/api/analytics/export-csv${qs}`, 'predictiq_analytics_report.csv');
  };

  const machineComparison = useMemo(
    () =>
      (data?.machines || []).map((m) => ({
        code: m.machine_code,
        risk: m.latest_risk_score,
      })),
    [data?.machines]
  );

  const telemetryData = useMemo(
    () =>
      (data?.readings_series || []).slice(-30).map((r) => ({
        time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        temperature: r.temperature,
        vibration: r.vibration,
      })),
    [data?.readings_series]
  );

  const riskTrendData = useMemo(
    () =>
      (data?.prediction_trends || []).slice(-30).map((p) => ({
        time: new Date(p.predicted_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        risk: p.risk_score,
        anomaly: Number((p.anomaly_score * 100).toFixed(1)),
      })),
    [data?.prediction_trends]
  );

  return (
    <DashboardLayout
      title="Analytics & Reports"
      subtitle="Compare machine risk profiles, inspect historical trends, and export audit CSV reports"
      actions={
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={machineFilter}
            onChange={(e) => setMachineFilter(e.target.value)}
            aria-label="Filter analytics by machine"
            className="rounded-lg border border-[#265A4C] bg-[#102B24] px-3 py-2 text-xs text-[#F4FBF8]"
          >
            <option value="all">All Machines</option>
            {machinesList.map((m) => (
              <option key={m.id} value={m.id}>
                {m.machine_code} · {m.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 rounded-lg bg-[#69DDB2] px-4 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV Report
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Machine-Wise Risk Comparison & Risk Trend */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 min-w-0 rounded-xl border border-[#204C40] bg-[#102B24] p-6">
            <h2 className="font-display text-base font-semibold text-[#F4FBF8] mb-4">
              Machine-Wise Risk Comparison (%)
            </h2>
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height={256} minWidth={0}>
                <BarChart data={machineComparison}>
                  <CartesianGrid stroke="#1D443A" strokeDasharray="3 3" />
                  <XAxis dataKey="code" stroke="#89A89E" fontSize={11} />
                  <YAxis stroke="#89A89E" fontSize={11} domain={[0, 100]} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#071D18', borderColor: '#265A4C', borderRadius: 8, fontSize: 12 }}
                  />
                  <Bar dataKey="risk" name="Latest Risk (%)" fill="#69DDB2" radius={[6, 6, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-7 min-w-0 rounded-xl border border-[#204C40] bg-[#102B24] p-6">
            <h2 className="font-display text-base font-semibold text-[#F4FBF8] mb-4">
              Failure Risk &amp; Anomaly History
            </h2>
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height={256} minWidth={0}>
                <LineChart data={riskTrendData}>
                  <CartesianGrid stroke="#1D443A" strokeDasharray="3 3" />
                  <XAxis dataKey="time" stroke="#89A89E" fontSize={11} />
                  <YAxis stroke="#89A89E" fontSize={11} domain={[0, 100]} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#071D18', borderColor: '#265A4C', borderRadius: 8, fontSize: 12 }}
                  />
                  <Line type="monotone" dataKey="risk" name="Risk Score (%)" stroke="#EF4444" strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="anomaly" name="Anomaly Score (%)" stroke="#69DDB2" strokeWidth={2} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Temperature & Vibration History */}
        <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-6 min-w-0">
          <h2 className="font-display text-base font-semibold text-[#F4FBF8] mb-4">
            Temperature (°C) &amp; Vibration (mm/s) History
          </h2>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height={256} minWidth={0}>
              <LineChart data={telemetryData}>
                <CartesianGrid stroke="#1D443A" strokeDasharray="3 3" />
                <XAxis dataKey="time" stroke="#89A89E" fontSize={11} />
                <YAxis stroke="#89A89E" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#071D18', borderColor: '#265A4C', borderRadius: 8, fontSize: 12 }}
                />
                <Line type="monotone" dataKey="temperature" name="Temp (°C)" stroke="#69DDB2" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="vibration" name="Vibration (mm/s)" stroke="#F59E0B" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Alert Statistics & Model Evaluation History */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-6">
            <h2 className="font-display text-base font-semibold text-[#F4FBF8] mb-4">Alert Statistics Breakdown</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1A4036] text-[#9AB8AE]">
                    <th className="py-2.5 px-3">Severity</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Count</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A4036]">
                  {(data?.alert_stats || []).map((st, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 px-3 text-[#F4FBF8]">{st.severity}</td>
                      <td className="py-2.5 px-3 text-[#C6DDD5]">{st.status}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#69DDB2]">{st.count}</td>
                    </tr>
                  ))}
                  {(!data?.alert_stats || data.alert_stats.length === 0) && (
                    <tr>
                      <td colSpan={3} className="py-6 text-center text-[#9AB8AE]">No alert statistics recorded yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-6">
            <h2 className="font-display text-base font-semibold text-[#F4FBF8] mb-4">Model Evaluation History</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1A4036] text-[#9AB8AE]">
                    <th className="py-2.5 px-3">Candidate Version</th>
                    <th className="py-2.5 px-3 text-right">F1 Score</th>
                    <th className="py-2.5 px-3 text-right">Accuracy</th>
                    <th className="py-2.5 px-3">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A4036]">
                  {(data?.training_history || []).map((th, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 px-3 font-mono text-[#69DDB2]">{th.candidate_version}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {th.candidate_f1 !== null ? `${(th.candidate_f1 * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {th.candidate_accuracy !== null ? `${(th.candidate_accuracy * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[#C6DDD5]">
                        {th.deployed ? 'Deployed' : 'Retained Previous'}
                      </td>
                    </tr>
                  ))}
                  {(!data?.training_history || data.training_history.length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-[#9AB8AE]">
                        Retrain the model from Feedback &amp; Retraining to generate evaluation records.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
