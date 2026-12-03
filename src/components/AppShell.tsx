import React from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { Home, Grid3X3, History, Settings } from 'lucide-react';
import { RollioWordmark } from './BrandMark';
import { SyncStatusBadge } from './SyncStatusBadge';
import { useRollio } from '../context/RollioContext';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/attendance', label: 'Attendance', icon: Grid3X3, end: false },
  { to: '/records', label: 'Records', icon: History, end: false },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
] as const;

export const AppShell: React.FC = () => {
  const { user } = useRollio();
  const location = useLocation();
  const isAttendance = location.pathname.startsWith('/attendance');

  return (
    <div className="min-h-dvh flex flex-col md:flex-row bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-60 lg:w-64 md:flex-col md:sticky md:top-0 md:h-dvh shrink-0 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] px-4 py-5 justify-between">
        <div>
          <div className="px-2 pb-6">
            <RollioWordmark size="md" showTagline />
          </div>
          <nav aria-label="Primary navigation" className="space-y-1">
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-sm font-medium transition ${
                    isActive
                      ? 'bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-interactive-hover)] hover:text-[var(--text-primary)]'
                  }`
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2.5 px-1">
          <div className="flex items-center justify-between gap-2">
            <SyncStatusBadge />
          </div>
          <p className="text-xs text-[var(--text-muted)] truncate">
            {user ? user.email : 'Local device mode'}
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <main
        className={`flex-1 min-w-0 ${
          isAttendance ? 'pb-[140px] md:pb-6' : 'pb-[84px] md:pb-8'
        }`}
      >
        <div className="mx-auto w-full max-w-6xl px-3.5 sm:px-6 pt-3 sm:pt-6 pt-safe animate-fade-enter">
          <Outlet />
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--bg-surface)]/95 backdrop-blur-sm border-t border-[var(--border-subtle)] pb-safe"
      >
        <div className="grid grid-cols-4 px-2 py-1.5 gap-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center min-h-[48px] rounded-xl px-1 py-1 text-[11px] font-medium transition ${
                  isActive
                    ? 'text-[var(--rollio-mint-text)] bg-[var(--rollio-mint-soft)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`
              }
            >
              <Icon className="w-5 h-5 mb-0.5" />
              <span className="leading-none">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
};
