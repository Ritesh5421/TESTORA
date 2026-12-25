import type { PrismaClient } from '@prisma/client';
import {
  ISSUE_CATEGORIES,
  RULE_BY_ID,
  type AnalyticsDto,
  type AnalyticsRange,
  type IssueCategory,
  type RuleId,
  type SeverityCounts,
} from '@wta/contracts';

const RANGE_DAYS: Record<Exclude<AnalyticsRange, 'all'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

function startOfUtcDay(date: Date): Date {
  const copy = new Date(date);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function rangeStart(range: AnalyticsRange): Date | null {
  if (range === 'all') return null;
  const start = startOfUtcDay(new Date());
  start.setUTCDate(start.getUTCDate() - (RANGE_DAYS[range] - 1));
  return start;
}

/**
 * Builds the analytics aggregates. Totals honour the requested range; the
 * issue trend always shows a bounded recent window so responses stay small.
 */
export async function buildAnalytics(
  prisma: PrismaClient,
  range: AnalyticsRange,
): Promise<AnalyticsDto> {
  const start = rangeStart(range);
  const trendDays = range === '90d' ? 90 : 30;
  const trendStart = startOfUtcDay(new Date());
  trendStart.setUTCDate(trendStart.getUTCDate() - (trendDays - 1));

  const runFilter = start ? { createdAt: { gte: start } } : {};
  const issueFilter = start ? { run: { createdAt: { gte: start } } } : {};

  const [runs, severityGroups, categoryGroups, trendIssues, ruleGroups, topPageGroups] =
    await Promise.all([
      prisma.testRun.findMany({
        where: runFilter,
        select: { status: true, startedAt: true, finishedAt: true },
      }),
      prisma.issue.groupBy({
        by: ['severity'],
        where: issueFilter,
        _count: true,
      }),
      prisma.issue.groupBy({
        by: ['category'],
        where: issueFilter,
        _count: true,
      }),
      prisma.issue.findMany({
        where: {
          createdAt: { gte: trendStart },
          ...(start ? { run: { createdAt: { gte: start } } } : {}),
        },
        select: { createdAt: true, severity: true },
      }),
      prisma.issue.groupBy({
        by: ['ruleId'],
        where: issueFilter,
        _count: true,
      }),
      prisma.page.groupBy({
        by: ['url'],
        where: start ? { run: { createdAt: { gte: start } } } : {},
        _sum: { issueCount: true },
        orderBy: [{ _sum: { issueCount: 'desc' } }, { url: 'asc' }],
        take: 10,
      }),
    ]);

  const latestPageIds = new Map<string, string>();
  if (topPageGroups.length > 0) {
    const pages = await prisma.page.findMany({
      where: { url: { in: topPageGroups.map((group) => group.url) } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, url: true },
    });
    for (const page of pages) {
      if (!latestPageIds.has(page.url)) latestPageIds.set(page.url, page.id);
    }
  }

  const severityCounts: SeverityCounts = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    INFO: 0,
  };
  for (const group of severityGroups) severityCounts[group.severity] = group._count;

  const categoryCounts = Object.fromEntries(
    ISSUE_CATEGORIES.map((category) => [category, 0]),
  ) as Record<IssueCategory, number>;
  for (const group of categoryGroups) categoryCounts[group.category] = group._count;

  const completed = runs.filter((run) => run.status === 'COMPLETED');
  const durations = completed
    .filter((run) => run.startedAt !== null && run.finishedAt !== null)
    .map((run) => Math.max(0, run.finishedAt!.getTime() - run.startedAt!.getTime()));
  const averageDurationMs =
    durations.length > 0
      ? Math.round(durations.reduce((total, value) => total + value, 0) / durations.length)
      : null;

  const buckets = new Map<string, SeverityCounts>();
  for (let index = 0; index < trendDays; index += 1) {
    const date = new Date(trendStart);
    date.setUTCDate(trendStart.getUTCDate() + index);
    buckets.set(date.toISOString().slice(0, 10), {
      CRITICAL: 0,
      HIGH: 0,
      MEDIUM: 0,
      LOW: 0,
      INFO: 0,
    });
  }
  for (const issue of trendIssues) {
    const key = issue.createdAt.toISOString().slice(0, 10);
    const bucket = buckets.get(key);
    if (bucket) bucket[issue.severity] += 1;
  }

  const topRules = ruleGroups
    .map((group) => ({
      ruleId: group.ruleId,
      title: RULE_BY_ID[group.ruleId as RuleId]?.title ?? group.ruleId,
      count: group._count,
    }))
    .sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId))
    .slice(0, 10);

  return {
    range,
    runs: runs.length,
    completedRuns: completed.length,
    completionRate: runs.length === 0 ? 0 : completed.length / runs.length,
    averageDurationMs,
    severityCounts,
    categoryCounts,
    issueTrend: [...buckets.entries()].map(([date, counts]) => ({ date, ...counts })),
    topRules,
    topPages: topPageGroups.map((group) => ({
      pageId: latestPageIds.get(group.url) ?? group.url,
      url: group.url,
      issueCount: group._sum.issueCount ?? 0,
    })),
  };
}
