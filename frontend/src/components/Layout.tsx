import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BarChart3,
  FolderKanban,
  LayoutDashboard,
  Plus,
  Settings,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { api } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { RouteErrorBoundary } from './error-boundary.js';
import { Badge } from './ui.js';

const navigation = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban, end: false },
  { to: '/analytics', label: 'Analytics', icon: BarChart3, end: false },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
];

function HealthIndicator() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => api.getHealth(signal),
    refetchInterval: 10_000,
    retry: 1,
  });

  if (health.isPending) {
    return (
      <div className="flex items-center gap-2 text-[11px] text-faint">
        <span className="size-1.5 animate-pulse rounded-full bg-faint" />
        Checking API
      </div>
    );
  }

  if (health.isError || !health.data || health.data.database !== 'up') {
    return (
      <div
        className="flex items-center gap-2 text-[11px] text-danger"
        title="API unavailable. Start Testora from the project root with: npm run dev"
      >
        <WifiOff className="size-3" />
        API offline — run npm run dev
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <span className="size-1.5 rounded-full bg-accent shadow-[0_0_8px_rgb(52_211_153/0.7)]" />
        API connected
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge tone={health.data.worker.enabled ? 'success' : 'warning'}>
          worker {health.data.worker.enabled ? 'on' : 'off'}
        </Badge>
        <Badge tone="neutral">v{health.data.version}</Badge>
      </div>
    </div>
  );
}

export default function Layout() {
  const location = useLocation();
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="border-b border-line bg-surface/60 lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r">
        <div className="flex h-16 items-center justify-between gap-4 px-5 lg:h-auto lg:flex-col lg:items-stretch lg:gap-0 lg:px-4 lg:pt-6">
          <Link to="/" className="group flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright shadow-[0_0_24px_-8px_rgb(16_185_129/0.7)]">
              <ShieldCheck className="size-4.5" />
            </div>
            <div className="leading-tight">
              <p className="text-[13px] font-semibold tracking-tight text-ink">Testora</p>
              <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-faint">
                deterministic QA
              </p>
            </div>
          </Link>
          <div className="flex items-center gap-2 lg:hidden">
            <Link
              to="/projects/new"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-raised px-3 text-xs font-medium text-ink"
            >
              <Plus className="size-3.5" /> New
            </Link>
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto px-4 pb-3 lg:mt-8 lg:flex-col lg:overflow-visible lg:px-3">
          {navigation.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors',
                  isActive
                    ? 'bg-accent/10 text-accent-bright'
                    : 'text-muted hover:bg-white/[0.04] hover:text-ink',
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
          <Link
            to="/projects/new"
            className="ml-auto hidden shrink-0 items-center gap-2 rounded-lg border border-line-strong bg-raised px-3 py-2 text-[13px] font-medium text-ink transition-colors hover:border-accent/40 lg:mt-3 lg:ml-0 lg:flex"
          >
            <Plus className="size-4 text-accent" />
            New project
          </Link>
        </nav>

        <div className="hidden flex-1 lg:block" />
        <div className="hidden border-t border-line px-5 py-4 lg:block">
          <div className="mb-2 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.2em] text-faint">
            <Activity className="size-3" /> System
          </div>
          <HealthIndicator />
        </div>
      </aside>

      <div className="min-w-0">
        <header className="flex h-14 items-center justify-between border-b border-line px-5 lg:hidden">
          <p className="text-xs text-muted">Local single-tenant workspace</p>
          <Badge tone="neutral">no login</Badge>
        </header>
        <main className="mx-auto w-full max-w-[1240px] px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
          <RouteErrorBoundary key={location.pathname}>
            <Suspense
              fallback={
                <div className="space-y-4" aria-busy="true" aria-label="Loading page">
                  <div className="h-3 w-44 animate-pulse rounded bg-white/[0.06]" />
                  <div className="h-24 animate-pulse rounded-xl border border-line bg-white/[0.03]" />
                  <div className="h-64 animate-pulse rounded-xl border border-line bg-white/[0.03]" />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </RouteErrorBoundary>
        </main>
        <footer className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-2 px-4 pb-6 text-[10px] text-faint sm:px-6 lg:px-8">
          <span>Public pages only · robots.txt honored · no form submissions</span>
          <span className="font-mono">v1 · deterministic engine</span>
        </footer>
      </div>
    </div>
  );
}
