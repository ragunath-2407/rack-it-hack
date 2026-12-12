import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Download, Play, Upload } from 'lucide-react';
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
import { DataSourceLabel } from '../components/StatusIndicator';
import { useToast } from '../context/ToastContext';
import { apiRequest, downloadCsvEndpoint } from '../services/api';
import type { Machine, SensorReading } from '../types';

export function SensorsPage() {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [selectedMachineId, setSelectedMachineId] = useState<number>(0);
  const [readings, setReadings] = useState<SensorReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [manualForm, setManualForm] = useState({
    temperature: '64.5',
    vibration: '2.2',
    pressure: '6.1',
    rpm: '1850',
    current: '21.0',
    operating_hours: '1495',
  });

  const [csvText, setCsvText] = useState('');
  const [uploadReport, setUploadReport] = useState<string | null>(null);
  const { showToast } = useToast();

  const loadReadings = useCallback(async (machineId: number) => {
    try {
      const rRes = await apiRequest<{ readings: SensorReading[] }>(
        machineId ? `/api/readings?machine_id=${machineId}&limit=80` : '/api/readings?limit=80'
      );
      setReadings(rRes.readings);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load sensor telemetry.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;
    apiRequest<{ machines: Machine[] }>('/api/machines')
      .then((mRes) => {
        if (!active) return;
        setMachines(mRes.machines);
        const firstId = mRes.machines[0]?.id || 0;
        setSelectedMachineId(firstId);
        if (firstId === 0) {
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        showToast(err instanceof Error ? err.message : 'Failed to load machines.', 'error');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showToast]);

  useEffect(() => {
    if (selectedMachineId > 0) {
      loadReadings(selectedMachineId);
    }
  }, [selectedMachineId, loadReadings]);

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMachineId) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        preprocessing_warnings: string[];
        prediction: { risk_score: number; risk_category: string } | null;
      }>('/api/readings', {
        method: 'POST',
        body: JSON.stringify({
          machine_id: selectedMachineId,
          temperature: manualForm.temperature === '' ? null : Number(manualForm.temperature),
          vibration: manualForm.vibration === '' ? null : Number(manualForm.vibration),
          pressure: manualForm.pressure === '' ? null : Number(manualForm.pressure),
          rpm: manualForm.rpm === '' ? null : Number(manualForm.rpm),
          current: manualForm.current === '' ? null : Number(manualForm.current),
          operating_hours: Number(manualForm.operating_hours) || 1500,
          data_source: 'manual',
          run_prediction: true,
        }),
      });
      if (res.preprocessing_warnings.length > 0) {
        showToast(res.preprocessing_warnings[0], 'info');
      }
      if (res.prediction) {
        showToast(
          `Reading logged · Risk ${res.prediction.risk_score}% (${res.prediction.risk_category}).`,
          'success'
        );
      }
      await loadReadings(selectedMachineId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to submit sensor reading.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleCsvUpload = async () => {
    if (!selectedMachineId || !csvText.trim()) {
      showToast('Select a machine and provide CSV data first.', 'error');
      return;
    }
    setSubmitting(true);
    setUploadReport(null);
    try {
      const res = await apiRequest<{
        imported_rows: number;
        imputed_rows: number;
        alerts_triggered: number;
        latest_prediction: { risk_score: number; risk_category: string } | null;
      }>('/api/readings/upload-csv', {
        method: 'POST',
        body: JSON.stringify({ machine_id: selectedMachineId, csv_content: csvText }),
      });
      const summary = `Imported ${res.imported_rows} rows (${res.imputed_rows} imputed from baseline), triggered ${res.alerts_triggered} alert(s). Latest risk: ${res.latest_prediction?.risk_score ?? 'N/A'}% (${res.latest_prediction?.risk_category ?? ''}).`;
      setUploadReport(summary);
      showToast('CSV dataset processed and scored.', 'success');
      setCsvText('');
      await loadReadings(selectedMachineId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'CSV upload failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSimulateInjection = async (scenario: 'nominal' | 'critical_spike') => {
    if (!selectedMachineId) return;
    setSubmitting(true);
    try {
      const res = await apiRequest<{ prediction: { risk_score: number; risk_category: string } }>(
        '/api/demo/simulate',
        {
          method: 'POST',
          body: JSON.stringify({ machine_id: selectedMachineId, scenario }),
        }
      );
      showToast(
        `Simulated ${scenario.replace('_', ' ')} reading: ${res.prediction.risk_score}% (${res.prediction.risk_category}).`,
        'info'
      );
      await loadReadings(selectedMachineId);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Simulation failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const chartData = useMemo(
    () =>
      [...readings]
        .reverse()
        .slice(-24)
        .map((r) => ({
          time: new Date(r.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          temperature: r.temperature,
          vibration: r.vibration,
          pressure: r.pressure,
        })),
    [readings]
  );

  return (
    <DashboardLayout
      title="Sensor Data Monitoring"
      subtitle="Log manual readings, upload CSV batches, inspect imputation, and run simulation tests"
      actions={
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedMachineId}
            onChange={(e) => setSelectedMachineId(Number(e.target.value))}
            aria-label="Filter by machine"
            className="rounded-lg border border-[#265A4C] bg-[#102B24] px-3 py-2 text-xs text-[#F4FBF8]"
          >
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.machine_code} · {m.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => downloadCsvEndpoint('/api/readings/template-csv', 'predictiq_sensor_template.csv')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#265A4C] bg-[#102B24] px-3 py-2 text-xs font-medium text-[#69DDB2] hover:border-[#69DDB2] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            CSV Template
          </button>
        </div>
      }
    >
      <div className="space-y-6">
        {!loading && machines.length === 0 && (
          <div className="rounded-xl border border-[#F59E0B]/40 bg-[#2C200F] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-sm text-[#FCD34D]">
              No machines registered yet. Register a machine first before logging sensor readings or importing CSV telemetry.
            </div>
            <Link
              to="/machines"
              className="rounded-lg bg-[#69DDB2] px-4 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1] whitespace-nowrap"
            >
              Go to Machine Management
            </Link>
          </div>
        )}

        {/* Manual Entry + CSV Upload */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleManualSubmit}
            className="lg:col-span-6 rounded-xl border border-[#204C40] bg-[#102B24] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">Manual Sensor Entry</h2>
              <span className="text-xs text-[#9AB8AE]">Leave blank to test baseline imputation</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[#C6DDD5] mb-1">Temperature (°C)</label>
                <input
                  type="number"
                  step="0.1"
                  value={manualForm.temperature}
                  onChange={(e) => setManualForm({ ...manualForm, temperature: e.target.value })}
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-[#C6DDD5] mb-1">Vibration (mm/s)</label>
                <input
                  type="number"
                  step="0.01"
                  value={manualForm.vibration}
                  onChange={(e) => setManualForm({ ...manualForm, vibration: e.target.value })}
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-[#C6DDD5] mb-1">Pressure (bar)</label>
                <input
                  type="number"
                  step="0.1"
                  value={manualForm.pressure}
                  onChange={(e) => setManualForm({ ...manualForm, pressure: e.target.value })}
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-[#C6DDD5] mb-1">Speed (RPM)</label>
                <input
                  type="number"
                  step="1"
                  value={manualForm.rpm}
                  onChange={(e) => setManualForm({ ...manualForm, rpm: e.target.value })}
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-[#C6DDD5] mb-1">Current (A)</label>
                <input
                  type="number"
                  step="0.1"
                  value={manualForm.current}
                  onChange={(e) => setManualForm({ ...manualForm, current: e.target.value })}
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-[#C6DDD5] mb-1">Operating Hours</label>
                <input
                  type="number"
                  step="0.5"
                  value={manualForm.operating_hours}
                  onChange={(e) => setManualForm({ ...manualForm, operating_hours: e.target.value })}
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting || !selectedMachineId}
                  onClick={() => handleSimulateInjection('nominal')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2B6253] bg-[#16382F] px-3 py-2 text-xs text-[#69DDB2] disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  Sim Normal
                </button>
                <button
                  type="button"
                  disabled={submitting || !selectedMachineId}
                  onClick={() => handleSimulateInjection('critical_spike')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EF4444]/40 bg-[#2D1416] px-3 py-2 text-xs text-[#FCA5A5] disabled:opacity-50"
                >
                  <Play className="h-3 w-3" />
                  Sim Fault Spike
                </button>
              </div>
              <button
                type="submit"
                disabled={submitting || !selectedMachineId}
                className="rounded-lg bg-[#69DDB2] px-5 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1] disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Submit & Predict'}
              </button>
            </div>
          </form>

          {/* CSV Dataset Upload */}
          <div className="lg:col-span-6 rounded-xl border border-[#204C40] bg-[#102B24] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">CSV Dataset Upload</h2>
              <span className="text-xs text-[#9AB8AE]">Max 500 rows per batch</span>
            </div>

            <div>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="block w-full text-xs text-[#C6DDD5] file:mr-4 file:rounded-lg file:border-0 file:bg-[#16382F] file:px-4 file:py-2 file:text-xs file:font-semibold file:text-[#69DDB2] hover:file:bg-[#1D483D]"
              />
            </div>

            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={`temperature,vibration,pressure,rpm,current,operating_hours\n62.4,2.05,6.3,1820,19.1,1485.0\n81.2,4.35,5.2,1930,28.4,1487.0`}
              className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] p-3 text-xs font-mono text-[#F4FBF8] placeholder:text-[#5B7D72] focus:border-[#69DDB2] focus:outline-none"
            />

            {uploadReport && (
              <div className="rounded-lg border border-[#69DDB2]/40 bg-[#16382F] px-3.5 py-2.5 text-xs text-[#E2F1EC]">
                {uploadReport}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={submitting || !selectedMachineId || !csvText.trim()}
                onClick={handleCsvUpload}
                className="inline-flex items-center gap-2 rounded-lg bg-[#69DDB2] px-5 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                Validate, Clean &amp; Import CSV
              </button>
            </div>
          </div>
        </div>

        {/* Time-Series Chart */}
        <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-6 min-w-0">
          <h2 className="font-display text-base font-semibold text-[#F4FBF8] mb-4">
            Machine Telemetry Time Series
          </h2>
          <div className="h-60 w-full min-w-0">
            <ResponsiveContainer width="100%" height={240} minWidth={0}>
              <LineChart data={chartData}>
                <CartesianGrid stroke="#1D443A" strokeDasharray="3 3" />
                <XAxis dataKey="time" stroke="#89A89E" fontSize={11} />
                <YAxis stroke="#89A89E" fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#071D18', borderColor: '#265A4C', borderRadius: 8, fontSize: 12 }}
                />
                <Line type="monotone" dataKey="temperature" name="Temp (°C)" stroke="#69DDB2" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="vibration" name="Vibration (mm/s)" stroke="#EF4444" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="pressure" name="Pressure (bar)" stroke="#F59E0B" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Historical Readings Table */}
        <div className="rounded-xl border border-[#204C40] bg-[#102B24] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1E473D]">
            <h2 className="font-display text-base font-semibold text-[#F4FBF8]">Historical Readings Log</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1A4036] text-[#9AB8AE]">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Machine</th>
                  <th className="py-3 px-4 text-right">Temp</th>
                  <th className="py-3 px-4 text-right">Vibration</th>
                  <th className="py-3 px-4 text-right">Pressure</th>
                  <th className="py-3 px-4 text-right">RPM</th>
                  <th className="py-3 px-4 text-right">Current</th>
                  <th className="py-3 px-4">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A4036] font-mono tabular-nums">
                {loading && (
                  <tr>
                    <td colSpan={8} className="py-8 text-center font-sans text-[#9AB8AE]">
                      Loading readings...
                    </td>
                  </tr>
                )}
                {!loading &&
                  readings.slice(0, 25).map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-4 text-[#C6DDD5]">{new Date(r.recorded_at).toLocaleString()}</td>
                      <td className="py-2.5 px-4 text-[#69DDB2]">{r.machine_code}</td>
                      <td className="py-2.5 px-4 text-right">{r.temperature} °C</td>
                      <td className="py-2.5 px-4 text-right">{r.vibration} mm/s</td>
                      <td className="py-2.5 px-4 text-right">{r.pressure} bar</td>
                      <td className="py-2.5 px-4 text-right">{r.rpm}</td>
                      <td className="py-2.5 px-4 text-right">{r.current} A</td>
                      <td className="py-2.5 px-4 font-sans">
                        <DataSourceLabel source={r.data_source} />
                        {Boolean(r.was_imputed) && (
                          <span className="ml-2 text-[11px] text-[#FCD34D]">Imputed</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
