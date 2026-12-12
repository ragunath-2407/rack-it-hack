import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { HealthStatusLabel } from '../components/StatusIndicator';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../services/api';
import type { Machine } from '../types';

const STATUS_FILTERS = ['All', 'Healthy', 'Warning', 'Critical'] as const;

export function MachinesPage() {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMachine, setEditingMachine] = useState<Machine | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Machine | null>(null);

  const [formState, setFormState] = useState({
    machine_code: '',
    name: '',
    machine_type: 'CNC Milling Center',
    location: '',
    installation_date: new Date().toISOString().slice(0, 10),
    baseline_temp: '62',
    baseline_vibration: '2.0',
    baseline_pressure: '6.2',
    baseline_rpm: '1800',
    baseline_current: '20',
  });

  const { showToast } = useToast();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadMachines = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (statusFilter !== 'All') params.set('status', statusFilter);
      const res = await apiRequest<{ machines: Machine[] }>(`/api/machines?${params.toString()}`);
      setMachines(res.machines);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load machines.', 'error');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, showToast]);

  useEffect(() => {
    loadMachines();
  }, [loadMachines]);

  const openCreateModal = () => {
    setEditingMachine(null);
    setFormState({
      machine_code: '',
      name: '',
      machine_type: 'CNC Milling Center',
      location: '',
      installation_date: new Date().toISOString().slice(0, 10),
      baseline_temp: '62',
      baseline_vibration: '2.0',
      baseline_pressure: '6.2',
      baseline_rpm: '1800',
      baseline_current: '20',
    });
    setModalOpen(true);
  };

  const openEditModal = (m: Machine) => {
    setEditingMachine(m);
    setFormState({
      machine_code: m.machine_code,
      name: m.name,
      machine_type: m.machine_type,
      location: m.location,
      installation_date: m.installation_date,
      baseline_temp: String(m.baseline_temp),
      baseline_vibration: String(m.baseline_vibration),
      baseline_pressure: String(m.baseline_pressure),
      baseline_rpm: String(m.baseline_rpm),
      baseline_current: String(m.baseline_current),
    });
    setModalOpen(true);
  };

  const handleSaveMachine = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editingMachine) {
        await apiRequest(`/api/machines/${editingMachine.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: formState.name,
            machine_type: formState.machine_type,
            location: formState.location,
            installation_date: formState.installation_date,
            baseline_temp: Number(formState.baseline_temp),
            baseline_vibration: Number(formState.baseline_vibration),
            baseline_pressure: Number(formState.baseline_pressure),
            baseline_rpm: Number(formState.baseline_rpm),
            baseline_current: Number(formState.baseline_current),
          }),
        });
        showToast(`Updated ${formState.name}.`, 'success');
      } else {
        await apiRequest('/api/machines', {
          method: 'POST',
          body: JSON.stringify({
            machine_code: formState.machine_code,
            name: formState.name,
            machine_type: formState.machine_type,
            location: formState.location,
            installation_date: formState.installation_date,
            baseline_temp: Number(formState.baseline_temp),
            baseline_vibration: Number(formState.baseline_vibration),
            baseline_pressure: Number(formState.baseline_pressure),
            baseline_rpm: Number(formState.baseline_rpm),
            baseline_current: Number(formState.baseline_current),
          }),
        });
        showToast(`Registered machine ${formState.machine_code.toUpperCase()}.`, 'success');
      }
      setModalOpen(false);
      await loadMachines();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save machine.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/machines/${deleteTarget.id}`, { method: 'DELETE' });
      showToast(`Deleted machine ${deleteTarget.machine_code}.`, 'info');
      setDeleteTarget(null);
      await loadMachines();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete machine.', 'error');
    }
  };

  return (
    <DashboardLayout
      title="Machine Management"
      subtitle="Register industrial equipment, inspect baselines, and monitor asset risk scores"
      actions={
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-2 rounded-lg bg-[#69DDB2] px-4 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          Add Machine
        </button>
      }
    >
      {/* Search and Status Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="relative max-w-sm w-full">
          <Search className="h-4 w-4 text-[#89A89E] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ID, name, type, or bay..."
            className="w-full rounded-lg border border-[#265A4C] bg-[#102B24] pl-10 pr-4 py-2 text-sm text-[#F4FBF8] placeholder:text-[#78988D] focus:border-[#69DDB2] focus:outline-none"
          />
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg border border-[#204C40] bg-[#102B24] p-1">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-[#69DDB2] text-[#071D18]'
                  : 'text-[#B8D1C8] hover:text-[#F4FBF8]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Machines Table */}
      <div className="rounded-xl border border-[#204C40] bg-[#102B24] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E473D] text-xs font-medium text-[#9AB8AE]">
                <th className="py-3.5 px-5">Machine ID</th>
                <th className="py-3.5 px-5">Name &amp; Type</th>
                <th className="py-3.5 px-5">Location</th>
                <th className="py-3.5 px-5">Installed</th>
                <th className="py-3.5 px-5">Health</th>
                <th className="py-3.5 px-5 text-right">Risk Score</th>
                <th className="py-3.5 px-5">Last Reading</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A4036] text-sm">
              {loading && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-[#9AB8AE]">
                    Loading registered machines...
                  </td>
                </tr>
              )}
              {!loading && machines.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-[#9AB8AE]">
                    No machines matched your filter. Add a new machine to begin monitoring.
                  </td>
                </tr>
              )}
              {!loading &&
                machines.map((m) => (
                  <tr key={m.id} className="hover:bg-[#16382F]/60 transition-colors">
                    <td className="py-3.5 px-5 font-mono text-xs text-[#69DDB2]">{m.machine_code}</td>
                    <td className="py-3.5 px-5">
                      <Link to={`/machines/${m.id}`} className="font-semibold text-[#F4FBF8] hover:text-[#69DDB2]">
                        {m.name}
                      </Link>
                      <div className="text-xs text-[#9AB8AE]">
                        {m.machine_type} {m.is_demo ? '· Demo Asset' : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-5 text-xs text-[#C6DDD5]">{m.location}</td>
                    <td className="py-3.5 px-5 font-mono text-xs text-[#9AB8AE] tabular-nums">{m.installation_date}</td>
                    <td className="py-3.5 px-5">
                      <HealthStatusLabel status={m.health_status} />
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono font-semibold tabular-nums text-[#F4FBF8]">
                      {m.latest_risk_score.toFixed(1)}%
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs text-[#9AB8AE] tabular-nums">
                      {m.last_reading_at ? new Date(m.last_reading_at).toLocaleString() : 'No readings'}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          to={`/machines/${m.id}`}
                          className="rounded-md border border-[#2B6253] px-2.5 py-1 text-xs font-medium text-[#69DDB2] hover:border-[#69DDB2]"
                        >
                          Inspect
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEditModal(m)}
                          className="p-1.5 rounded-md text-[#B8D1C8] hover:text-[#69DDB2]"
                          aria-label={`Edit ${m.name}`}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(m)}
                          className="p-1.5 rounded-md text-[#B8D1C8] hover:text-[#EF4444]"
                          aria-label={`Delete ${m.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#265A4C] bg-[#102B24] p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">
                {editingMachine ? `Edit ${editingMachine.machine_code}` : 'Register New Machine'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="text-[#9AB8AE] hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMachine} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#C6DDD5] mb-1">Machine ID</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingMachine)}
                    value={formState.machine_code}
                    onChange={(e) => setFormState({ ...formState, machine_code: e.target.value })}
                    placeholder="CNC-M204"
                    className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8] disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#C6DDD5] mb-1">Installation Date</label>
                  <input
                    type="date"
                    required
                    value={formState.installation_date}
                    onChange={(e) => setFormState({ ...formState, installation_date: e.target.value })}
                    className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#C6DDD5] mb-1">Machine Name</label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  placeholder="Mazak VCN-530C Machining Center"
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#C6DDD5] mb-1">Machine Type</label>
                  <input
                    type="text"
                    required
                    value={formState.machine_type}
                    onChange={(e) => setFormState({ ...formState, machine_type: e.target.value })}
                    className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#C6DDD5] mb-1">Location</label>
                  <input
                    type="text"
                    required
                    value={formState.location}
                    onChange={(e) => setFormState({ ...formState, location: e.target.value })}
                    placeholder="Bay B · Assembly Line"
                    className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8]"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-[#1E473D]">
                <p className="text-xs font-medium text-[#69DDB2] mb-2.5">Nominal Operating Baseline</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#9AB8AE] mb-1">Temp (°C)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={formState.baseline_temp}
                      onChange={(e) => setFormState({ ...formState, baseline_temp: e.target.value })}
                      className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9AB8AE] mb-1">Vibration (mm/s)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={formState.baseline_vibration}
                      onChange={(e) => setFormState({ ...formState, baseline_vibration: e.target.value })}
                      className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9AB8AE] mb-1">Pressure (bar)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={formState.baseline_pressure}
                      onChange={(e) => setFormState({ ...formState, baseline_pressure: e.target.value })}
                      className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9AB8AE] mb-1">RPM</label>
                    <input
                      type="number"
                      step="1"
                      value={formState.baseline_rpm}
                      onChange={(e) => setFormState({ ...formState, baseline_rpm: e.target.value })}
                      className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9AB8AE] mb-1">Current (A)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={formState.baseline_current}
                      onChange={(e) => setFormState({ ...formState, baseline_current: e.target.value })}
                      className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-1.5 text-sm font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#265A4C] px-4 py-2 text-xs font-medium text-[#C6DDD5]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#69DDB2] px-5 py-2 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1]"
                >
                  {editingMachine ? 'Save Changes' : 'Create Machine'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#EF4444]/40 bg-[#102B24] p-6">
            <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">Delete Machine?</h2>
            <p className="mt-2 text-sm text-[#B8D1C8]">
              This will permanently delete <span className="font-semibold text-white">{deleteTarget.name}</span> ({deleteTarget.machine_code}) along with all its readings, predictions, and alerts.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-[#265A4C] px-4 py-2 text-xs font-medium text-[#C6DDD5]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded-lg bg-[#EF4444] px-4 py-2 text-xs font-semibold text-white hover:bg-[#DC2626]"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
