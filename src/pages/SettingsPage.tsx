import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { RotateCcw, Save } from 'lucide-react';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest } from '../services/api';
import type { User } from '../types';

export function SettingsPage() {
  const { user, updateUserLocal, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState(user?.full_name || '');
  const [organization, setOrganization] = useState(user?.organization || '');
  const [warningThreshold, setWarningThreshold] = useState(String(user?.warning_threshold ?? 30));
  const [criticalThreshold, setCriticalThreshold] = useState(String(user?.critical_threshold ?? 75));
  const [inAppNotifs, setInAppNotifs] = useState(user?.in_app_notifications ?? true);
  const [saving, setSaving] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const warn = Number(warningThreshold);
    const crit = Number(criticalThreshold);
    if (!Number.isFinite(warn) || !Number.isFinite(crit) || warn < 10 || crit > 99 || warn >= crit) {
      showToast('Critical threshold must be higher than warning threshold (between 10% and 99%).', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: fullName,
          organization,
          warning_threshold: warn,
          critical_threshold: crit,
          in_app_notifications: inAppNotifs,
        }),
      });
      updateUserLocal(res.user);
      showToast('Profile and alert threshold settings updated.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDemo = async () => {
    try {
      const res = await apiRequest<{ message: string }>('/api/demo/reset', { method: 'POST' });
      showToast(res.message, 'info');
      setConfirmResetOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reset failed.', 'error');
    }
  };

  return (
    <DashboardLayout title="Settings & Data Management" subtitle="Configure profile details, alert thresholds, and demo sandbox resets">
      <div className="max-w-3xl space-y-6">
        <form onSubmit={handleSave} className="rounded-xl border border-[#204C40] bg-[#102B24] p-6 space-y-5">
          <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">Account &amp; Alert Thresholds</h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#C6DDD5] mb-1">Full Name</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#C6DDD5] mb-1">Organization / Plant</label>
              <input
                type="text"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm text-[#F4FBF8]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#1E473D]">
            <div>
              <label className="block text-xs text-[#C6DDD5] mb-1">Warning Alert Risk Threshold (%)</label>
              <input
                type="number"
                min={10}
                max={90}
                value={warningThreshold}
                onChange={(e) => setWarningThreshold(e.target.value)}
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm font-mono text-[#F4FBF8]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#C6DDD5] mb-1">Critical Alert Risk Threshold (%)</label>
              <input
                type="number"
                min={20}
                max={99}
                value={criticalThreshold}
                onChange={(e) => setCriticalThreshold(e.target.value)}
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3 py-2 text-sm font-mono text-[#F4FBF8]"
              />
            </div>
          </div>

          <label className="flex items-center gap-3 text-sm text-[#C6DDD5] cursor-pointer">
            <input
              type="checkbox"
              checked={inAppNotifs}
              onChange={(e) => setInAppNotifs(e.target.checked)}
              className="h-4 w-4 accent-[#69DDB2]"
            />
            <span>Show in-dashboard alert notifications when risk thresholds are exceeded</span>
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#69DDB2] px-5 py-2.5 text-xs font-semibold text-[#071D18] hover:bg-[#82E7C1]"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>

        {/* Demo Data Reset & Session */}
        <div className="rounded-xl border border-[#204C40] bg-[#102B24] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F4FBF8]">Demo Dataset Management</h2>
            <p className="mt-1 text-xs text-[#9AB8AE]">
              Restore the 5 demo industrial machines, 24h simulated readings, and baseline model v1.0-iforest.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#F59E0B]/40 bg-[#2C200F] px-4 py-2 text-xs font-medium text-[#FCD34D] hover:border-[#F59E0B]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Demo Data
            </button>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/');
              }}
              className="rounded-lg border border-[#265A4C] px-4 py-2 text-xs font-medium text-[#E2F1EC] hover:border-[#69DDB2]"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>

      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#F59E0B]/40 bg-[#102B24] p-6">
            <h2 className="font-display text-lg font-semibold text-[#F4FBF8]">Reset Demo Data?</h2>
            <p className="mt-2 text-sm text-[#B8D1C8]">
              This restores the database to the initial 5 simulated machines, clears feedback labels and retraining cycles, and resets the active model to v1.0-iforest.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="rounded-lg border border-[#265A4C] px-4 py-2 text-xs font-medium text-[#C6DDD5]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleResetDemo}
                className="rounded-lg bg-[#F59E0B] px-4 py-2 text-xs font-semibold text-[#071D18]"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}
