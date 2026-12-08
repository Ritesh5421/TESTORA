import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Bug,
  FolderKanban,
  Gauge,
  Globe2,
  Loader2,
  PlayCircle,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { api, getErrorMessage } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { formatNumber, formatRelative } from '../lib/format.js';
import { SeverityBars } from '../components/run-table.js';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  ProgressBar,
  RunStatusBadge,
  ScoreRing,
} from '../components/ui.js';
import type { IssueTrendPoint } from '@wta/contracts';

function StatCard({
  label,
  value,
  icon,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  hint?: string;
  tone?: 'default' | 'danger' | 'accent';
}) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">{label}</p>
        <span
          className={cn(
            'flex size-7 items-center justify-center rounded-lg border',
            tone === 'danger'
              ? 'border-danger/20 bg-danger/10 text-danger'
              : tone === 'accent'
                ? 'border-accent/20 bg-accent/10 text-accent-bright'
                : 'border-line bg-raised text-muted',
          )}
        >
          {icon}
        </span>
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight text-ink">{value}</p>
      {hint ? <p className="mt-1 text-[11px] text-faint">{hint}</p> : null}
    </Card>
  );
}

function TrendBars({ points }: { points: IssueTrendPoint[] }) {
  const totals = points.map(
    (point) => point.CRITICAL + point.HIGH + point.MEDIUM + point.LOW + point.INFO,
  );
  const maximum = Math.max(1, ...totals);
  const segments = [
    { key: 'CRITICAL', className: 'bg-danger' },
    { key: 'HIGH', className: 'bg-[#fb7185]' },
    { key: 'MEDIUM', className: 'bg-warning' },
    { key: 'LOW', className: 'bg-info' },
    { key: 'INFO', className: 'bg-faint' },
  ] as const;

  return (
    <div className="flex h-36 items-end gap-2 px-1">
      {points.map((point, index) => {
        const total = totals[index] ?? 0;
        return (
          <div key={point.date} className="flex min-w-0 flex-1 flex-col items-center gap-2">
            <div
              className="flex h-28 w-full max-w-9 flex-col-reverse justify-start overflow-hidden rounded-t-md bg-white/[0.03]"
              title={`${point.date}: ${total} issues`}
            >
              {segments.map((segment) => {
                const value = point[segment.key];
                if (value === 0) return null;
                return (
                  <div
                    key={segment.key}
                    className={cn('w-full', segment.className)}
                    style={{ height: `${(value / maximum) * 100}%` }}
                  />
                );
              })}
            </div>
            <span className="font-mono text-[9px] text-faint">
              {point.date.slice(5).replace('-', '/')}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const dashboard = useQuery({
    queryKey: ['dashboard'],
    queryFn: ({ signal }) => api.getDashboard(signal),
    staleTime: 10_000,
    refetchInterval: 30_000,
  });

  if (dashboard.isPending) {
    return <LoadingState label="Loading dashboard" />;
  }
  if (dashboard.isError) {
    return (
      <ErrorState
        message={getErrorMessage(dashboard.error)}
        onRetry={() => void dashboard.refetch()}
      />
    );
  }

  const data = dashboard.data;
  const hasRuns = data.totals.runs > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Overview"
        title="Testing command centre"
        description="A deterministic view of crawl health, open findings and recent runs across every authorized project."
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              icon={
                <RefreshCw className={cn('size-3.5', dashboard.isFetching && 'animate-spin')} />
              }
              onClick={() => void dashboard.refetch()}
            >
              Refresh
            </Button>
            <Button
              variant="primary"
              icon={<Plus className="size-4" />}
              onClick={() => navigate('/projects/new')}
            >
              New project
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label="Projects"
          value={formatNumber(data.totals.projects)}
          icon={<FolderKanban className="size-3.5" />}
          hint="Authorized targets"
        />
        <StatCard
          label="Runs"
          value={formatNumber(data.totals.runs)}
          icon={<PlayCircle className="size-3.5" />}
          hint="All time"
        />
        <StatCard
          label="Pages crawled"
          value={formatNumber(data.totals.pagesCrawled)}
          icon={<Globe2 className="size-3.5" />}
          hint="Public pages only"
        />
        <StatCard
          label="Open issues"
          value={formatNumber(data.totals.openIssues)}
          icon={<Bug className="size-3.5" />}
          tone={data.totals.openIssues > 0 ? 'danger' : 'default'}
          hint="Across all runs"
        />
        <StatCard
          label="Active"
          value={formatNumber(data.totals.activeRuns)}
          icon={
            data.totals.activeRuns > 0 ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Gauge className="size-3.5" />
            )
          }
          tone={data.totals.activeRuns > 0 ? 'accent' : 'default'}
          hint={data.totals.activeRuns > 0 ? 'Queued or running' : 'Idle'}
        />
      </div>

      {!hasRuns ? (
        <Card>
          <EmptyState
            icon={<Globe2 className="size-5" />}
            title="Create your first test run"
            description="Add an authorized public website, confirm the preflight checks, and the engine will crawl it with Playwright and persist every finding."
            action={
              <Button
                variant="primary"
                icon={<Plus className="size-4" />}
                onClick={() => navigate('/projects/new')}
              >
                Add a project
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
            <Card>
              <CardHeader
                title="Health score"
                description="Weighted from crawled pages and open findings."
                action={
                  data.averageScore === null ? null : (
                    <Badge tone={data.averageScore >= 90 ? 'success' : 'warning'}>
                      avg {Math.round(data.averageScore)}
                    </Badge>
                  )
                }
              />
              <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
                <ScoreRing score={data.averageScore} />
                <div className="min-w-0 flex-1">
                  <SeverityBars counts={data.severityCounts} />
                  <p className="mt-4 text-[11px] leading-5 text-faint">
                    Open findings only. Scores update as runs complete and findings are triaged.
                  </p>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Issue trend"
                description="Findings discovered over the past seven days."
              />
              <div className="p-5">
                <TrendBars points={data.issueTrend} />
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Recent runs"
              description="Live runs update automatically."
              action={
                <Link
                  to="/projects"
                  className="inline-flex items-center gap-1 text-[11px] text-muted transition-colors hover:text-accent-bright"
                >
                  All projects <ArrowUpRight className="size-3" />
                </Link>
              }
            />
            <div className="mt-3">
              {data.recentRuns.length === 0 ? (
                <p className="px-5 py-10 text-center text-xs text-faint">No runs yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-line font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
                        <th className="px-5 py-2.5 font-medium">Project</th>
                        <th className="px-3 py-2.5 font-medium">Status</th>
                        <th className="px-3 py-2.5 text-right font-medium">Pages</th>
                        <th className="px-3 py-2.5 text-right font-medium">Issues</th>
                        <th className="px-3 py-2.5 font-medium">When</th>
                        <th className="px-5 py-2.5" />
                      </tr>
                    </thead>
                    <tbody>
                      {data.recentRuns.map((run) => (
                        <tr
                          key={run.id}
                          className="group border-b border-line/70 last:border-0 hover:bg-white/[0.02]"
                        >
                          <td className="max-w-64 px-5 py-3">
                            <Link
                              to={`/runs/${run.id}`}
                              className="truncate font-medium text-ink group-hover:text-accent-bright"
                            >
                              {run.projectName}
                            </Link>
                            <div className="mt-1 flex items-center gap-2">
                              <span className="truncate font-mono text-[10px] text-faint">
                                {run.startUrl}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <RunStatusBadge status={run.status} />
                            {run.status === 'RUNNING' ? (
                              <ProgressBar value={run.progress} className="mt-2 max-w-24" />
                            ) : null}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-muted">
                            {run.pagesCrawled}/{run.pagesDiscovered}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-muted">
                            {run.issuesTotal}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-[11px] text-faint">
                            {formatRelative(run.createdAt)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Link
                              to={`/runs/${run.id}`}
                              className="inline-flex rounded-md p-1 text-faint hover:bg-white/5 hover:text-ink"
                              aria-label="Open run"
                            >
                              <ArrowUpRight className="size-3.5" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>
        </>
      )}

      <p className="text-[10px] text-faint">
        Data refreshes every 30 seconds and on realtime run events.
      </p>
    </div>
  );
}
