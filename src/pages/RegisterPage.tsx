import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { PublicNavbar } from '../components/PublicNavbar';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function RegisterPage() {
  const navigate = useNavigate();
  const { register, loading } = useAuth();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [organization, setOrganization] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    try {
      await register(fullName.trim(), email.trim(), password, organization.trim() || 'Industrial Plant Ops');
      showToast('Account created. Welcome to PredictIQ.', 'success');
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    }
  };

  return (
    <div className="min-h-screen bg-[#071D18] text-[#F4FBF8] flex flex-col">
      <PublicNavbar />
      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-2xl border border-[#204C40] bg-[#102B24] p-8">
          <h1 className="font-display text-2xl font-bold text-[#F4FBF8]">Create your account</h1>
          <p className="mt-1.5 text-sm text-[#9AB8AE]">
            Set up your engineering workspace to register machines and monitor predictions.
          </p>

          {error && (
            <div className="mt-5 rounded-lg border border-[#EF4444]/40 bg-[#2A1416] px-4 py-3 text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="reg-name" className="block text-xs font-medium text-[#C6DDD5] mb-1.5">
                Full Name
              </label>
              <input
                id="reg-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Praveen G"
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3.5 py-2.5 text-sm text-[#F4FBF8] placeholder:text-[#66867B] focus:border-[#69DDB2] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="reg-org" className="block text-xs font-medium text-[#C6DDD5] mb-1.5">
                Facility / Organization
              </label>
              <input
                id="reg-org"
                type="text"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="Precision Manufacturing Lab"
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3.5 py-2.5 text-sm text-[#F4FBF8] placeholder:text-[#66867B] focus:border-[#69DDB2] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-xs font-medium text-[#C6DDD5] mb-1.5">
                Email Address
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="engineer@plant.com"
                className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3.5 py-2.5 text-sm text-[#F4FBF8] placeholder:text-[#66867B] focus:border-[#69DDB2] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-pass" className="block text-xs font-medium text-[#C6DDD5] mb-1.5">
                  Password (8+ chars)
                </label>
                <input
                  id="reg-pass"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3.5 py-2.5 text-sm text-[#F4FBF8] focus:border-[#69DDB2] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="reg-confirm" className="block text-xs font-medium text-[#C6DDD5] mb-1.5">
                  Confirm Password
                </label>
                <input
                  id="reg-confirm"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-[#265A4C] bg-[#071D18] px-3.5 py-2.5 text-sm text-[#F4FBF8] focus:border-[#69DDB2] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#69DDB2] px-4 py-2.5 text-sm font-semibold text-[#071D18] hover:bg-[#82E7C1] transition-colors disabled:opacity-60"
            >
              {loading ? 'Creating account...' : 'Create Account'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-[#9AB8AE]">
            Already registered?{' '}
            <Link to="/login" className="text-[#69DDB2] font-medium hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
