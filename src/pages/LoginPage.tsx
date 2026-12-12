import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Play } from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function LoginPage() {
  const navigate = useNavigate();
  const { login, startDemoSession, loading } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter both your email and password.');
      return;
    }
    try {
      await login(email.trim(), password);
      showToast('Signed in to PredictIQ.', 'success');
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    }
  };

  const handleDemoLogin = async () => {
    setError('');
    try {
      await startDemoSession();
      showToast('Entered Hackathon Demo Sandbox mode.', 'info');
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start demo session.');
    }
  };

  return (
    <div className="min-h-screen bg-[#071D18] text-[#F4FBF8] flex flex-col">
      <PublicNavbar />
      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-2xl border border-[#204C40] bg-[#102B24] p-8">
          <h1 className="font-display text-2xl font-bold text-[#F4FBF8]">Sign in to PredictIQ</h1>
          <p className="mt-1.5 text-sm text-[#9AB8AE]">
            Access machine health telemetry, predictions, and alert workflows.
          </p>

          {error && (
            <div className="mt-5 rounded-lg border border-[#EF4444]/40 bg-[#2A1416] px-4 py-3 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-[#C6DDD5] mb-1.5">
                Work Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="engineer@plant.com"
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3.5 py-2.5 text-sm text-[#F4FBF8] placeholder:text-[#66867B] focus:border-[#69DDB2] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-[#C6DDD5] mb-1.5">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3.5 py-2.5 text-sm text-[#F4FBF8] placeholder:text-[#66867B] focus:border-[#69DDB2] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#69DDB2] px-4 py-2.5 text-sm font-semibold text-[#071D18] hover:bg-[#82E7C1] transition-colors disabled:opacity-60"
            >
              {loading ? 'Signing in...' : 'Sign In'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-[#1E473D]">
            <p className="text-xs text-[#9AB8AE] mb-3">
              Evaluating for a hackathon? Launch the pre-seeded Demo Sandbox immediately without creating credentials.
            </p>
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#2B6253] bg-[#16382F] px-4 py-2.5 text-sm font-medium text-[#69DDB2] hover:border-[#69DDB2] transition-colors disabled:opacity-60"
            >
              <Play className="h-4 w-4" />
              Enter Demo Sandbox Workspace
            </button>
          </div>

          <p className="mt-6 text-center text-xs text-[#9AB8AE]">
            Need a personal account?{' '}
            <Link to="/register" className="text-[#69DDB2] font-medium hover:underline">
              Register here
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
