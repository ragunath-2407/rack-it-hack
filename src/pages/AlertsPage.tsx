import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Check, ShieldAlert, XCircle } from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { HealthStatusLabel } from '../components/StatusIndicator';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../services/api';
import type { AlertRecord } from '../types';

const SEVERITIES = ['All', 'Critical', 'High', 'Warning'] as const;
const STATUSES = ['All', 'New', 'Acknowledged', 'Resolved', 'False Alarm'] as const;

export function AlertsPage() {
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [severityFilter, setSeverityFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const { showToast } = useToast();

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (severityFilter !== 'All') params.set('severity', severityFilter);
      if (statusFilter !== 'All') params.set('status', statusFilter);
      const res = await apiRequest<{ alerts: AlertRecord[] }>(`/api/alerts?${params.toString()}`);
      setAlerts(res.alerts);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load alerts.', 'error');
    } finally {
      setLoading(false);
    }
  }, [severityFilter, statusFilter, showToast]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  const handleStatusChange = async (alert: AlertRecord, newStatus: 'Acknowledged' | 'Resolved' | 'False Alarm') => {
    try {
      await apiRequest(`/api/alerts/${alert.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus }),
      });

      if (newStatus === 'Resolved') {
        await apiRequest('/api/feedback', {
          method: 'POST',
          body: JSON.stringify({
            machine_id: alert.machine_id,
            prediction_id: alert.prediction_id,
            alert_id: alert.id,
            outcome: 'actual_failure',
            notes: `Confirmed failure from alert ${alert.alert_code}`,
          }),
        });
        showToast(`Alert ${alert.alert_code} resolved & logged as Confirmed Failure for ML training.`, 'success');
      } else if (newStatus === 'False Alarm') {
        showToast(`Alert ${alert.alert_code} marked False Alarm & saved to ML training feedback.`, 'info');
      } else {
        showToast(`Alert ${alert.alert_code} acknowledged.`, 'info');
      }
      await loadAlerts();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update alert status.', 'error');
    }
  };

  return (
    <DashboardLayout
      title="Smart Alert System"
      subtitle="Triage anomaly warnings, confirm real failures or false alarms, and feed labels to ML retraining"
      actions={
        <Link
          to="/feedback"
          className="rounded-lg bg-[#69DDB2] px-4 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1] whitespace-nowrap"
        >
          Go to Retraining Console
        </Link>
      }
    >
      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#9AB8AE] mr-1">Severity:</span>
          <div className="inline-flex items-center gap-1 rounded-lg border border-[#204C40] bg-[#102B24] p-1">
            {SEVERITIES.map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  severityFilter === sev ? 'bg-[#69DDB2] text-[#071D18]' : 'text-[#B8D1C8] hover:text-white'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#9AB8AE] mr-1">Status:</span>
          <div className="inline-flex items-center gap-1 rounded-lg border border-[#204C40] bg-[#102B24] p-1">
            {STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st ? 'bg-[#69DDB2] text-[#071D18]' : 'text-[#B8D1C8] hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Alert Cards */}
      <div className="space-y-4">
        {loading && <div className="text-sm text-[#9AB8AE]">Loading alerts...</div>}
        {!loading && alerts.length === 0 && (
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-10 text-center">
            <BellRing className="h-7 w-7 text-[#69DDB2] mx-auto mb-3" />
            <div className="font-display text-base font-semibold text-[#F4FBF8]">No alerts match your filters</div>
            <p className="mt-1 text-xs text-[#9AB8AE]">
              Simulate a drift or fault spike in Sensor Data or Dashboard to test automatic threshold alerting.
            </p>
          </div>
        )}

        {!loading &&
          alerts.map((a) => (
            <div
              key={a.id}
              className="rounded-xl border border-[#204C40] bg-[#102B24] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
            >
              <div className="space-y-2 max-w-3xl">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-mono text-[#69DDB2]">{a.alert_code}</span>
                  <span aria-hidden="true" className="text-[#457869]">·</span>
                  <Link to={`/machines/${a.machine_id}`} className="font-semibold text-[#F4FBF8] hover:text-[#69DDB2]">
                    {a.machine_name} ({a.machine_code})
                  </Link>
                  <span aria-hidden="true" className="text-[#457869]">·</span>
                  <HealthStatusLabel status={a.severity} />
                  <span aria-hidden="true" className="text-[#457869]">·</span>
                  <span className="font-mono tabular-nums text-[#E2F1EC]">Risk {a.risk_score}%</span>
                  <span aria-hidden="true" className="text-[#457869]">·</span>
                  <span className="text-[#9AB8AE]">{new Date(a.created_at).toLocaleString()}</span>
                </div>

                <h3 className="font-display text-lg font-semibold text-[#F4FBF8]">
                  {a.alert_type} <span className="text-xs font-normal text-[#9AB8AE]">— Status: {a.status}</span>
                </h3>
                <p className="text-sm text-[#C6DDD5] leading-relaxed">{a.description}</p>
                <p className="text-xs text-[#69DDB2]">{a.suggested_action}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {a.status === 'New' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(a, 'Acknowledged')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2B6253] bg-[#16382F] px-3 py-2 text-xs font-medium text-[#E2F1EC] hover:border-[#69DDB2]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Acknowledge
                  </button>
                )}
                {a.status !== 'Resolved' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(a, 'Resolved')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#69DDB2] px-3 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1]"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Confirm Failure &amp; Resolve
                  </button>
                )}
                {a.status !== 'False Alarm' && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(a, 'False Alarm')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#2C200F] px-3 py-2 text-xs font-medium text-[#FCD34D] hover:border-[#F59E0B]"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Mark False Alarm
                  </button>
                )}
              </div>
            </div>
          ))}
      </div>
    </DashboardLayout>
  );
}
