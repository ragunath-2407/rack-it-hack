import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BellRing,
  Cpu,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../context/AuthContext';

interface DashboardLayoutProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}

const NAV_LINKS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/machines', label: 'Machines', icon: Cpu },
  { to: '/sensors', label: 'Sensor Data', icon: Activity },
  { to: '/alerts', label: 'Smart Alerts', icon: BellRing },
  { to: '/feedback', label: 'Self-Learning ML', icon: RefreshCw },
  { to: '/analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function DashboardLayout({ title, subtitle, actions, children }: DashboardLayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen bg-[#071D18] text-[#F4FBF8] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#1A4036] bg-[#0B231D]">
        <div className="flex h-16 items-center px-6 border-b border-[#1A4036]">
          <Link to="/">
            <BrandLogo />
          </Link>
        </div>

        <nav className="flex-1 px-4 py-6 space-y-1.5 overflow-y-auto" aria-label="Workspace">
          {NAV_LINKS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#16382F] text-[#69DDB2] border border-[#265A4C]'
                      : 'text-[#B8D1C8] hover:bg-[#102B24] hover:text-[#F4FBF8] border border-transparent'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-[#1A4036] p-4 space-y-3">
          {user && (
            <div className="px-2">
              <div className="text-xs font-semibold text-[#F4FBF8] truncate">{user.full_name}</div>
              <div className="text-xs text-[#9AB8AE] truncate">
                {user.is_demo ? 'Demo Sandbox Mode' : user.organization}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 rounded-lg border border-[#204C40] px-3.5 py-2 text-xs font-medium text-[#C6DDD5] hover:border-[#69DDB2] hover:text-[#F4FBF8] transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setSidebarOpen(false)} />
          <div className="relative w-64 max-w-xs bg-[#0B231D] border-r border-[#1A4036] flex flex-col z-10">
            <div className="flex h-16 items-center justify-between px-5 border-b border-[#1A4036]">
              <BrandLogo />
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="p-1.5 text-[#B8D1C8] hover:text-white"
                aria-label="Close navigation"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-4 py-5 space-y-1.5 overflow-y-auto">
              {NAV_LINKS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-[#16382F] text-[#69DDB2] border border-[#265A4C]'
                          : 'text-[#B8D1C8] hover:bg-[#102B24] hover:text-[#F4FBF8]'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#1A4036]">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 rounded-lg border border-[#204C40] px-3.5 py-2 text-xs font-medium text-[#C6DDD5]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 border-b border-[#1A4036] bg-[#071D18]/96">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 sm:px-8 py-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden rounded-lg border border-[#204C40] p-2 text-[#E2F1EC]"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-[#9AB8AE]">
                  <span>PredictIQ</span>
                  <span aria-hidden="true">/</span>
                  <span className="truncate">{user?.is_demo ? 'Demo Sandbox (Simulated Fleet)' : user?.organization}</span>
                </div>
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#F4FBF8] truncate">{title}</h1>
                {subtitle && <p className="text-xs text-[#9AB8AE] mt-0.5 truncate">{subtitle}</p>}
              </div>
            </div>
            {actions && <div className="flex items-center gap-3 shrink-0">{actions}</div>}
          </div>
        </header>

        <main className="flex-1 px-5 sm:px-8 py-7 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
