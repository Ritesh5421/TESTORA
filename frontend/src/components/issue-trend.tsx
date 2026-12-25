import { cn } from '../lib/cn.js';
import type { IssueTrendPoint } from '@wta/contracts';

const SEGMENTS = [
  { key: 'CRITICAL', className: 'bg-danger' },
  { key: 'HIGH', className: 'bg-[#fb7185]' },
  { key: 'MEDIUM', className: 'bg-warning' },
  { key: 'LOW', className: 'bg-info' },
  { key: 'INFO', className: 'bg-faint' },
] as const;

/** Stacked severity bars with sparse, non-overlapping date labels. */
export function IssueTrendBars({
  points,
  className,
}: {
  points: IssueTrendPoint[];
  className?: string;
}) {
  const totals = points.map(
    (point) => point.CRITICAL + point.HIGH + point.MEDIUM + point.LOW + point.INFO,
  );
  const maximum = Math.max(1, ...totals);
  const labelEvery = Math.max(1, Math.ceil(points.length / 7));
  const totalIssues = totals.reduce((total, value) => total + value, 0);

  return (
    <div
      className={cn('flex h-36 items-end gap-1.5 px-1', className)}
      role="img"
      aria-label={`Issue trend: ${totalIssues} findings across ${points.length} days`}
    >
      {points.map((point, index) => {
        const total = totals[index] ?? 0;
        const showLabel =
          points.length <= 8 ||
          index === 0 ||
          index === points.length - 1 ||
          index % labelEvery === 0;
        return (
          <div key={point.date} className="flex min-w-0 flex-1 flex-col items-center gap-2">
            <div
              className="flex h-28 w-full max-w-9 flex-col-reverse justify-start overflow-hidden rounded-t-md bg-white/[0.03]"
              title={`${point.date}: ${total} issue${total === 1 ? '' : 's'} (C${point.CRITICAL} H${point.HIGH} M${point.MEDIUM} L${point.LOW} I${point.INFO})`}
            >
              {SEGMENTS.map((segment) => {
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
            <span className="h-3 font-mono text-[9px] leading-3 text-faint">
              {showLabel ? point.date.slice(5).replace('-', '/') : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}
