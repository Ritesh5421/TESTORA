import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  Bug,
  CheckCircle2,
  Clock3,
  PlayCircle,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { ISSUE_CATEGORIES, type AnalyticsRange } from '@wta/contracts';
import { api, getErrorMessage } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { formatDuration, formatNumber, formatPercent, getPathname } from '../lib/format.js';
import { IssueTrendBars } from '../components/issue-trend.js';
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
} from '../components/ui.js';

const RANGES: Array<{ value: AnalyticsRange; label: string }> = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: 'all', label: 'All time' },
];

function MetricCard({
  label,
  value,
  hint,
  icon,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint: string;
  icon: React.ReactNode;
  tone?: 'default' | 'accent' | 'danger';
}) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">{label}</p>
        <span
          className={cn(
            'flex size-7 items-center justify-center rounded-lg border',
            tone === 'accent'
              ? 'border-accent/20 bg-accent/10 text-accent-bright'
              : tone === 'danger'
                ? 'border-danger/20 bg-danger/10 text-danger'
                : 'border-line bg-raised text-muted',
          )}
        >
          {icon}
        </span>
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums tracking-tight text-ink">{value}</p>
      <p className="mt-1 text-[11px] text-faint">{hint}</p>
    </Card>
  );
}

export default function AnalyticsPage() {
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const analytics = useQuery({
    queryKey: ['analytics', range],
    queryFn: ({ signal }) => api.getAnalytics(range, signal),
    staleTime: 15_000,
  });

  if (analytics.isPending) return <LoadingState label="Loading analytics" />;
  if (analytics.isError) {
    return (
      <ErrorState
        message={getErrorMessage(analytics.error)}
        onRetry={() => void analytics.refetch()}
      />
    );
  }

  const data = analytics.data;
  const totalFindings =
    data.severityCounts.CRITICAL +
    data.severityCounts.HIGH +
    data.severityCounts.MEDIUM +
    data.severityCounts.LOW +
    data.severityCounts.INFO;
  const categoryMaximum = Math.max(1, ...Object.values(data.categoryCounts));
  const hasData = data.runs > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Insights"
        title="Analytics"
        description="Aggregate trends from persisted runs and findings. Totals honour the selected window; charts show a bounded recent trend."
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              icon={
                <RefreshCw className={cn('size-3.5', analytics.isFetching && 'animate-spin')} />
              }
              onClick={() => void analytics.refetch()}
            >
              Refresh
            </Button>
            <div
              className="flex rounded-lg border border-line bg-raised p-0.5"
              role="group"
              aria-label="Analytics time range"
            >
              {RANGES.map((option) => (
                <button
                  key={option.value}
                  className={cn(
                    'rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors',
                    range === option.value
                      ? 'bg-accent/15 text-accent-bright'
                      : 'text-faint hover:text-ink',
                  )}
                  aria-pressed={range === option.value}
                  onClick={() => setRange(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Runs"
          value={formatNumber(data.runs)}
          hint={`${formatNumber(data.completedRuns)} completed`}
          icon={<PlayCircle className="size-3.5" />}
        />
        <MetricCard
          label="Completion rate"
          value={formatPercent(data.completionRate)}
          hint={hasData ? 'Completed / all runs in range' : 'No runs in this range'}
          icon={<CheckCircle2 className="size-3.5" />}
          tone="accent"
        />
        <MetricCard
          label="Average duration"
          value={formatDuration(data.averageDurationMs)}
          hint="Completed runs only"
          icon={<Clock3 className="size-3.5" />}
        />
        <MetricCard
          label="Findings"
          value={formatNumber(totalFindings)}
          hint={`${data.topRules.length} rule families in range`}
          icon={<Bug className="size-3.5" />}
          tone={totalFindings > 0 ? 'danger' : 'default'}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader
            title="Finding trend"
            description="Stacked by severity over the recent window."
            action={<Badge tone="neutral">{data.issueTrend.length} days</Badge>}
          />
          <div className="p-5">
            {hasData ? (
              <IssueTrendBars points={data.issueTrend} />
            ) : (
              <EmptyState
                icon={<TrendingUp className="size-5" />}
                title="No trend data yet"
                description="Run a scan and findings will populate the daily severity trend."
              />
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Severity mix" description="Unique findings in the selected range." />
          <div className="p-5">
            <SeverityBars counts={data.severityCounts} />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Top rules"
            description="Rules producing the most unique findings."
            action={<Badge tone="neutral">{data.topRules.length}</Badge>}
          />
          <div className="mt-3">
            {data.topRules.length === 0 ? (
              <p className="px-5 py-12 text-center text-xs text-faint">
                No findings in this range.
              </p>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
                    <th className="px-5 py-2.5 font-medium">Rule</th>
                    <th className="px-5 py-2.5 text-right font-medium">Findings</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topRules.map((rule, index) => (
                    <tr key={rule.ruleId} className="border-b border-line/70 last:border-0">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <span className="flex size-5 shrink-0 items-center justify-center rounded-md border border-line font-mono text-[9px] text-faint">
                            {index + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">{rule.title}</p>
                            <p className="mt-0.5 font-mono text-[10px] text-faint">{rule.ruleId}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-muted">
                        {formatNumber(rule.count)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Pages needing attention"
            description="URLs with the most findings across runs."
            action={<Badge tone="neutral">{data.topPages.length}</Badge>}
          />
          <div className="mt-3">
            {data.topPages.length === 0 ? (
              <p className="px-5 py-12 text-center text-xs text-faint">No pages in this range.</p>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
                    <th className="px-5 py-2.5 font-medium">Page</th>
                    <th className="px-5 py-2.5 text-right font-medium">Findings</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topPages.map((page) => (
                    <tr key={page.pageId} className="border-b border-line/70 last:border-0">
                      <td className="max-w-0 px-5 py-3">
                        <p className="truncate font-mono text-[11px] text-ink">
                          {getPathname(page.url)}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-faint">
                          {page.url}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-danger">
                        {formatNumber(page.issueCount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Coverage by category"
          description="All deterministic rule categories, including zero-count families."
          action={<BarChart3 className="size-4 text-faint" />}
        />
        <div className="grid gap-x-8 gap-y-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
          {ISSUE_CATEGORIES.map((category) => {
            const value = data.categoryCounts[category] ?? 0;
            return (
              <div key={category} className="flex items-center gap-3">
                <span className="w-28 shrink-0 text-[10px] capitalize text-muted">
                  {category.toLowerCase()}
                </span>
                <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
                  <div
                    className="h-full rounded-full bg-accent/80"
                    style={{ width: `${(value / categoryMaximum) * 100}%` }}
                  />
                </div>
                <span className="w-8 text-right font-mono text-[10px] tabular-nums text-ink">
                  {value}
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      <p className="text-[10px] text-faint">
        Analytics are computed from persisted run and issue records. No sampling or external
        services are involved.
      </p>
    </div>
  );
}
