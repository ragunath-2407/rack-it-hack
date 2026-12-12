import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useAuth } from '../context/AuthContext';

export function PublicNavbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, startDemoSession } = useAuth();

  const handleGetStarted = async () => {
    if (user) {
      navigate('/dashboard');
      return;
    }
    navigate('/register');
  };

  const handleQuickDemo = async () => {
    if (!user) {
      await startDemoSession();
    }
    navigate('/dashboard');
  };

  const navItems = [
    { label: 'Home', to: '/' },
    { label: 'Features', to: '/#features' },
    { label: 'How It Works', to: '/how-it-works' },
    { label: 'Technology', to: '/#technology' },
    { label: 'About', to: '/about' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[#1E473D] bg-[#071D18]/96">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
        <Link to="/" className="shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#69DDB2] rounded-lg">
          <BrandLogo />
        </Link>

        <nav className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#B8D1C8]" aria-label="Primary">
          {navItems.map((item) => {
            const isActive = location.pathname === item.to;
            return (
              <Link
                key={item.label}
                to={item.to}
                onClick={() => {
                  if (item.to.startsWith('/#') && location.pathname === '/') {
                    document.getElementById(item.to.slice(2))?.scrollIntoView({ behavior: 'smooth' });
                  }
                }}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#69DDB2] ${
                  isActive ? 'text-[#69DDB2]' : ''
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center gap-5 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="rounded-lg bg-[#69DDB2] px-4 py-2 text-sm font-semibold text-[#071D18] transition-colors hover:bg-[#82E7C1] whitespace-nowrap shrink-0"
            >
              Open Dashboard
            </button>
          ) : (
            <>
              <Link
                to="/login"
                className="text-sm font-medium text-[#E2F1EC] hover:text-[#69DDB2] transition-colors whitespace-nowrap shrink-0"
              >
                Login
              </Link>
              <button
                type="button"
                onClick={handleGetStarted}
                className="rounded-lg bg-[#69DDB2] px-4 py-2 text-sm font-semibold text-[#071D18] transition-colors hover:bg-[#82E7C1] whitespace-nowrap shrink-0"
              >
                Get Started
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="lg:hidden rounded-lg border border-[#1E473D] p-2 text-[#E2F1EC] hover:border-[#69DDB2]"
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-[#1E473D] bg-[#0B231D] px-6 py-4 space-y-3">
          <div className="flex flex-col space-y-2.5">
            {navItems.map((item) => (
              <Link
                key={item.label}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className="text-sm font-medium text-[#D6EAE3] hover:text-[#69DDB2] py-1"
              >
                {item.label}
              </Link>
            ))}
          </div>
          <div className="pt-3 border-t border-[#1E473D] flex flex-wrap gap-3">
            <Link
              to="/login"
              onClick={() => setMobileOpen(false)}
              className="rounded-lg border border-[#2B6253] px-4 py-2 text-sm font-medium text-[#E2F1EC]"
            >
              Login
            </Link>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                handleQuickDemo();
              }}
              className="rounded-lg bg-[#69DDB2] px-4 py-2 text-sm font-semibold text-[#071D18]"
            >
              Explore Demo
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
