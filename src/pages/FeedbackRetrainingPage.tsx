import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Cpu, RefreshCw } from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../services/api';
import type {
  FeedbackRecord,
  Machine,
  ModelVersionRecord,
  TrainingHistoryRecord,
} from '../types';

interface FeedbackPayload {
  records: FeedbackRecord[];
  stats: {
    total_feedback: number;
    confirmed_failures: number;
    false_alarms: number;
    no_failure_observed: number;
  };
  active_model: ModelVersionRecord | null;
  model_versions: ModelVersionRecord[];
  training_history: TrainingHistoryRecord[];
  minimum_labels_required: number;
}

const LOOP_STEPS = [
  '1. Predict',
  '2. Alert',
  '3. Confirm',
  '4. Store',
  '5. Retrain',
  '6. Evaluate',
  '7. Update',
];

export function FeedbackRetrainingPage() {
  const [data, setData] = useState<FeedbackPayload | null>(null);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [retraining, setRetraining] = useState(false);

  const [machineId, setMachineId] = useState<number>(0);
  const [outcome, setOutcome] = useState<'actual_failure' | 'false_alarm' | 'no_failure'>('actual_failure');
  const [notes, setNotes] = useState('');
  const { showToast } = useToast();

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [fbRes, mRes] = await Promise.all([
        apiRequest<FeedbackPayload>('/api/feedback'),
        apiRequest<{ machines: Machine[] }>('/api/machines'),
      ]);
      setData(fbRes);
      setMachines(mRes.machines);
      if (mRes.machines.length > 0) {
        setMachineId((prev) => (mRes.machines.some((m) => m.id === prev) ? prev : mRes.machines[0].id));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load feedback & model state.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSubmitFeedback = async (e: FormEvent) => {
    e.preventDefault();
    if (!machineId) return;
    try {
      await apiRequest('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({ machine_id: machineId, outcome, notes }),
      });
      showToast('Operator feedback saved to training dataset.', 'success');
      setNotes('');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save feedback.', 'error');
    }
  };

  const minReq = data?.minimum_labels_required ?? 6;
  const currentTotal = data?.stats.total_feedback ?? 0;
  const confirmedFailures = data?.stats.confirmed_failures ?? 0;
  const nonFailures = (data?.stats.false_alarms ?? 0) + (data?.stats.no_failure_observed ?? 0);
  const readyToRetrain = currentTotal >= minReq && confirmedFailures >= 2 && nonFailures >= 2;

  const handleRetrain = async () => {
    if (!readyToRetrain) {
      showToast(
        `Need at least ${minReq} balanced feedback records (2+ failures and 2+ false alarms/non-failures) before retraining. Click "Load 6 Demo Labels" to test immediately.`,
        'info'
      );
      return;
    }
    setRetraining(true);
    try {
      const res = await apiRequest<{
        status: string;
        message: string;
      }>('/api/feedback/retrain', { method: 'POST' });
      showToast(res.message, res.status === 'deployed' ? 'success' : 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Retraining blocked.', 'error');
    } finally {
      setRetraining(false);
    }
  };

  const handleSeedDemoFeedback = async () => {
    try {
      const res = await apiRequest<{ message: string }>('/api/demo/seed-feedback', { method: 'POST' });
      showToast(res.message, 'info');
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to seed sample feedback.', 'error');
    }
  };

  return (
    <DashboardLayout
      title="Self-Learning Feedback & Retraining"
      subtitle="Close the loop: confirm alert outcomes, retrain supervised weights, and gate model updates on validation metrics"
      actions={
        <div className="flex flex-wrap items-center gap-2.5">
          {currentTotal < minReq && (
            <button
              type="button"
              onClick={handleSeedDemoFeedback}
              className="rounded-lg border border-[#2B6253] bg-[#16382F] px-3.5 py-2 text-xs font-medium text-[#69DDB2] hover:border-[#69DDB2] whitespace-nowrap"
            >
              Load 6 Demo Labels
            </button>
          )}
          <button
            type="button"
            disabled={retraining}
            onClick={handleRetrain}
            className="inline-flex items-center gap-2 rounded-lg bg-[#69DDB2] px-4 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1] disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retraining ? 'animate-spin' : ''}`} />
            {retraining ? 'Retraining & Evaluating...' : 'Retrain Model'}
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* 7-Step Lifecycle Strip */}
        <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-5">
          <div className="text-xs font-medium text-[#69DDB2] mb-3">Continuous Learning Lifecycle</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {LOOP_STEPS.map((st) => (
              <div
                key={st}
                className="rounded-lg border border-[#265A4C] bg-[#16382F] px-3 py-2 text-xs font-medium text-[#E2F1EC] text-center"
              >
                {st}
              </div>
            ))}
          </div>
        </div>

        {/* Metrics Summary */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
            <div className="text-xs text-[#9AB8AE]">Total Feedback</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
              {currentTotal} <span className="text-xs text-[#9AB8AE]">/ {minReq} min</span>
            </div>
          </div>
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
            <div className="text-xs text-[#9AB8AE]">Confirmed Failures</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#EF4444]">
              {data?.stats.confirmed_failures ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
            <div className="text-xs text-[#9AB8AE]">False Alarms</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F59E0B]">
              {data?.stats.false_alarms ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
            <div className="text-xs text-[#9AB8AE]">Training Cycles</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F4FBF8]">
              {data?.training_history.length ?? 0}
            </div>
          </div>
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
            <div className="text-xs text-[#9AB8AE]">Active Model</div>
            <div className="mt-1.5 font-mono text-base font-semibold text-[#69DDB2] truncate">
              {data?.active_model?.version_tag ?? 'v1.0-iforest'}
            </div>
          </div>
          <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-4">
            <div className="text-xs text-[#9AB8AE]">Validated F1 Score</div>
            <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#F4FBF8]">
              {data?.active_model?.f1_score !== null && data?.active_model?.f1_score !== undefined
                ? `${(data.active_model.f1_score * 100).toFixed(1)}%`
                : 'Not evaluated yet'}
            </div>
          </div>
        </div>

        {/* Submit Feedback + Active Model Status */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSubmitFeedback}
            className="lg:col-span-5 rounded-xl border border-[#204C40] bg-[#102B24] p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">Submit Technician Feedback</h2>
            <p className="text-xs text-[#9AB8AE]">
              Record verified inspection outcomes to label the machine&apos;s recent operating state. Need at least {minReq} balanced labels (2+ failures and 2+ false alarms/non-failures) to train the supervised classifier.
            </p>

            <div>
              <label className="block text-xs text-[#C6DDD5] mb-1">Machine</label>
              <select
                value={machineId}
                onChange={(e) => setMachineId(Number(e.target.value))}
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8]"
              >
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.machine_code} · {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#C6DDD5] mb-1">Confirmed Outcome</label>
              <select
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as 'actual_failure' | 'false_alarm' | 'no_failure')}
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8]"
              >
                <option value="actual_failure">Actual Failure Confirmed</option>
                <option value="false_alarm">False Alarm</option>
                <option value="no_failure">No Failure Observed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[#C6DDD5] mb-1">Inspection Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Spindle bearing wear observed on disassembly / momentary load spike only"
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] p-3 text-xs text-[#F4FBF8]"
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-lg bg-[#69DDB2] px-4 py-2.5 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1]"
            >
              Save Confirmed Outcome
            </button>
          </form>

          {/* Active Model & Evaluation Metrics */}
          <div className="lg:col-span-7 rounded-xl border border-[#204C40] bg-[#102B24] p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="h-5 w-5 text-[#69DDB2]" />
                <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">Active Model Inspection</h2>
              </div>
              <span className="font-mono text-xs text-[#69DDB2]">{data?.active_model?.version_tag}</span>
            </div>

            <div className="rounded-lg border border-[#1E473D] bg-[#071D18] p-4 space-y-2 text-xs">
              <div className="text-[#9AB8AE]">Algorithm</div>
              <div className="font-medium text-[#F4FBF8]">{data?.active_model?.algorithm}</div>
              <p className="text-[#B8D1C8] leading-relaxed pt-1">{data?.active_model?.notes}</p>
            </div>

            {data?.active_model?.f1_score !== null && data?.active_model?.f1_score !== undefined ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="rounded-lg border border-[#204C40] bg-[#16382F] p-3.5">
                  <div className="text-xs text-[#9AB8AE]">Accuracy</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F4FBF8]">
                    {((data.active_model.accuracy ?? 0) * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-[#204C40] bg-[#16382F] p-3.5">
                  <div className="text-xs text-[#9AB8AE]">Precision</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F4FBF8]">
                    {((data.active_model.precision_score ?? 0) * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-[#204C40] bg-[#16382F] p-3.5">
                  <div className="text-xs text-[#9AB8AE]">Recall</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F4FBF8]">
                    {((data.active_model.recall_score ?? 0) * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg border border-[#204C40] bg-[#16382F] p-3.5">
                  <div className="text-xs text-[#9AB8AE]">F1 Score</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#69DDB2]">
                    {(data.active_model.f1_score * 100).toFixed(1)}%
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-[#F59E0B]/35 bg-[#231B0E] p-4 text-xs text-[#FCD34D]">
                Insufficient labelled training data for supervised evaluation metrics. Currently running unsupervised Isolation Forest anomaly detection ({currentTotal}/{minReq} feedback labels collected).
              </div>
            )}
          </div>
        </div>

        {/* Training History */}
        <div className="rounded-xl border border-[#204C40] bg-[#102B24] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1E473D]">
            <h2 className="font-display text-base font-semibold text-[#F4FBF8]">Model Retraining &amp; Evaluation History</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1A4036] text-[#9AB8AE]">
                  <th className="py-3 px-4">Trained At</th>
                  <th className="py-3 px-4">Candidate</th>
                  <th className="py-3 px-4 text-right">Samples</th>
                  <th className="py-3 px-4 text-right">Validation F1</th>
                  <th className="py-3 px-4 text-right">Accuracy</th>
                  <th className="py-3 px-4">Decision</th>
                  <th className="py-3 px-4">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A4036]">
                {(data?.training_history || []).map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 px-4 font-mono text-[#C6DDD5] tabular-nums">
                      {new Date(t.trained_at).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#69DDB2]">{t.candidate_version}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{t.samples_used}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {t.candidate_f1 !== null ? `${(t.candidate_f1 * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {t.candidate_accuracy !== null ? `${(t.candidate_accuracy * 100).toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-3 px-4">
                      {t.deployed ? (
                        <span className="inline-flex items-center gap-1 text-[#69DDB2] font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Deployed
                        </span>
                      ) : (
                        <span className="text-[#FCD34D] font-medium">Retained Previous</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#B8D1C8] max-w-md">{t.decision_reason}</td>
                  </tr>
                ))}
                {(!data?.training_history || data.training_history.length === 0) && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#9AB8AE]">
                      No retraining cycles executed yet. Submit at least {minReq} balanced feedback records and click Retrain Model.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Feedback Records Log */}
        <div className="rounded-xl border border-[#204C40] bg-[#102B24] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1E473D]">
            <h2 className="font-display text-base font-semibold text-[#F4FBF8]">Saved Feedback Records</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1A4036] text-[#9AB8AE]">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Machine</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Notes</th>
                  <th className="py-3 px-4">Training Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A4036]">
                {!loading &&
                  (data?.records || []).map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 font-mono text-[#C6DDD5] tabular-nums">
                        {new Date(r.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#69DDB2]">{r.machine_code}</td>
                      <td className="py-3 px-4 font-medium text-[#F4FBF8]">
                        {r.outcome === 'actual_failure'
                          ? 'Actual Failure'
                          : r.outcome === 'false_alarm'
                            ? 'False Alarm'
                            : 'No Failure Observed'}
                      </td>
                      <td className="py-3 px-4 text-[#B8D1C8]">{r.notes || '—'}</td>
                      <td className="py-3 px-4 text-[#9AB8AE]">
                        {r.used_in_training ? 'Used in training' : 'Queued for next cycle'}
                      </td>
                    </tr>
                  ))}
                {!loading && (!data?.records || data.records.length === 0) && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#9AB8AE]">
                      No feedback records saved yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
