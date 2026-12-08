import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import type { SeverityCounts, TestRunSummaryDto } from '@wta/contracts';
import { formatNumber, formatRelative } from '../lib/format.js';
import { cn } from '../lib/cn.js';
import { ProgressBar, RunStatusBadge } from './ui.js';

export function SeverityBars({
  counts,
  className,
}: {
  counts: SeverityCounts;
  className?: string;
}) {
  const total = counts.CRITICAL + counts.HIGH + counts.MEDIUM + counts.LOW + counts.INFO;
  const rows = [
    { label: 'Critical', value: counts.CRITICAL, bar: 'bg-danger' },
    { label: 'High', value: counts.HIGH, bar: 'bg-[#fb7185]' },
    { label: 'Medium', value: counts.MEDIUM, bar: 'bg-warning' },
    { label: 'Low', value: counts.LOW, bar: 'bg-info' },
    { label: 'Info', value: counts.INFO, bar: 'bg-faint' },
  ];
  return (
    <div className={cn('space-y-3', className)}>
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-3">
          <span className="w-16 text-[11px] text-muted">{row.label}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.05]">
            <div
              className={cn('h-full rounded-full', row.bar)}
              style={{ width: `${total === 0 ? 0 : (row.value / total) * 100}%` }}
            />
          </div>
          <span className="w-8 text-right font-mono text-[11px] tabular-nums text-ink">
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function ScoreCell({ score }: { score: number | null }) {
  if (score === null) return <span className="text-faint">—</span>;
  const tone = score >= 90 ? 'text-accent-bright' : score >= 70 ? 'text-warning' : 'text-danger';
  return <span className={cn('font-mono text-xs tabular-nums', tone)}>{Math.round(score)}</span>;
}

export function RunTable({
  runs,
  showProject = false,
  emptyMessage = 'No runs yet.',
}: {
  runs: TestRunSummaryDto[];
  showProject?: boolean;
  emptyMessage?: string;
}) {
  if (runs.length === 0) {
    return <p className="px-5 py-10 text-center text-xs text-faint">{emptyMessage}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-line font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
            <th className="px-5 py-2.5 font-medium">Run</th>
            {showProject ? <th className="px-3 py-2.5 font-medium">Project</th> : null}
            <th className="px-3 py-2.5 font-medium">Status</th>
            <th className="px-3 py-2.5 text-right font-medium">Pages</th>
            <th className="px-3 py-2.5 text-right font-medium">Issues</th>
            <th className="px-3 py-2.5 text-right font-medium">Score</th>
            <th className="px-3 py-2.5 font-medium">Started</th>
            <th className="px-5 py-2.5" />
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr
              key={run.id}
              className="group border-b border-line/70 transition-colors last:border-0 hover:bg-white/[0.02]"
            >
              <td className="px-5 py-3">
                <Link
                  to={`/runs/${run.id}`}
                  className="font-mono text-[11px] text-ink transition-colors group-hover:text-accent-bright"
                >
                  {run.id.slice(-10)}
                </Link>
                <div className="mt-1 text-[10px] text-faint">{formatRelative(run.createdAt)}</div>
                {run.status === 'RUNNING' || run.status === 'QUEUED' ? (
                  <ProgressBar value={run.progress} className="mt-2 max-w-28" />
                ) : null}
              </td>
              {showProject ? (
                <td className="max-w-44 truncate px-3 py-3 text-muted">{run.projectName}</td>
              ) : null}
              <td className="px-3 py-3">
                <RunStatusBadge status={run.status} />
              </td>
              <td className="px-3 py-3 text-right font-mono tabular-nums text-muted">
                {formatNumber(run.pagesCrawled)}
                <span className="text-faint">/{formatNumber(run.pagesDiscovered)}</span>
              </td>
              <td className="px-3 py-3 text-right font-mono tabular-nums text-muted">
                {formatNumber(run.issuesTotal)}
              </td>
              <td className="px-3 py-3 text-right">
                <ScoreCell score={run.score} />
              </td>
              <td className="whitespace-nowrap px-3 py-3 text-[11px] text-faint">
                {run.startedAt ? formatRelative(run.startedAt) : 'queued'}
              </td>
              <td className="px-5 py-3 text-right">
                <Link
                  to={`/runs/${run.id}`}
                  className="inline-flex rounded-md p-1 text-faint transition-colors hover:bg-white/5 hover:text-ink"
                  aria-label={`Open run ${run.id}`}
                >
                  <ArrowUpRight className="size-3.5" />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
