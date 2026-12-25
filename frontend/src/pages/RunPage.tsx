import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Ban,
  Bug,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Download,
  FileJson,
  FileSearch,
  FileSpreadsheet,
  FileText,
  Globe2,
  Loader2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ISSUE_CATEGORIES,
  ISSUE_STATUSES,
  PAGE_CLASSIFICATIONS,
  PAGE_STATUSES,
  SEVERITIES,
  type IssueCategory,
  type IssueCreatedEvent,
  type IssueStatus,
  type PageClassification,
  type PageCompletedEvent,
  type PageStatus,
  type RunFinishedEvent,
  type RunLogEvent,
  type RunProgressEvent,
  type RunStatus,
  type RunStatusEvent,
  type ServerEventName,
  type Severity,
} from '@wta/contracts';
import { api, getErrorMessage, reportExportUrl } from '../lib/api.js';
import { cn } from '../lib/cn.js';
import { formatDateTime, formatDuration, formatNumber, formatRelative } from '../lib/format.js';
import { subscribeToRun } from '../lib/socket.js';
import { IssueDetailModal } from '../components/issue-detail-modal.js';
import { PageDetailModal } from '../components/page-detail-modal.js';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  IssueStatusBadge,
  LoadingState,
  PageHeader,
  PageStatusBadge,
  ProgressBar,
  RunStatusBadge,
  ScoreRing,
  SeverityBadge,
  Spinner,
  inputClassName,
  selectClassName,
} from '../components/ui.js';

type Tab = 'pages' | 'issues' | 'activity';

const LIST_PAGE_SIZE = 25;

const REPORT_FORMATS = [
  {
    format: 'html' as const,
    label: 'HTML report',
    description: 'Standalone, escaped summary for sharing or printing.',
    icon: FileText,
  },
  {
    format: 'json' as const,
    label: 'JSON report',
    description: 'Canonical portable document for automation and archives.',
    icon: FileJson,
  },
  {
    format: 'csv' as const,
    label: 'CSV issues',
    description: 'One row per finding with formula-safe spreadsheet cells.',
    icon: FileSpreadsheet,
  },
];

interface ActivityItem {
  id: string;
  name: ServerEventName;
  message: string;
  at: string;
}

const PHASES = ['PREFLIGHT', 'DISCOVERY', 'TESTING', 'REPORTING', 'DONE'] as const;

function phaseIndex(phase: string): number {
  const index = PHASES.findIndex((value) => value === phase);
  return index === -1 ? 0 : index;
}

function pagePath(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || '/';
  } catch {
    return url;
  }
}

function eventMessage(name: ServerEventName, payload: unknown): string {
  switch (name) {
    case 'run:status': {
      const event = payload as RunStatusEvent;
      return `Status ${event.status.toLowerCase()} · ${event.phase.toLowerCase()} · ${event.progress}%`;
    }
    case 'run:progress': {
      const event = payload as RunProgressEvent;
      return `${event.progress.phase.toLowerCase()} · ${Math.round(event.progress.percent)}% · ${event.progress.pagesCompleted}/${event.progress.pagesDiscovered} pages`;
    }
    case 'page:completed': {
      const event = payload as PageCompletedEvent;
      return `Page complete · ${pagePath(event.page.url)}`;
    }
    case 'issue:created': {
      const event = payload as IssueCreatedEvent;
      return `${event.issue.severity} finding · ${event.issue.title}`;
    }
    case 'issue:updated': {
      const event = payload as IssueCreatedEvent;
      return `Finding updated · ${event.issue.title}`;
    }
    case 'run:log': {
      const event = payload as RunLogEvent;
      return event.message;
    }
    case 'run:finished': {
      const event = payload as RunFinishedEvent;
      return `Run ${event.status.toLowerCase()} · score ${event.score === null ? '—' : Math.round(event.score)}`;
    }
  }
}

function eventTone(name: ServerEventName): string {
  if (name === 'run:finished') return 'text-accent-bright';
  if (name === 'issue:created' || name === 'issue:updated') return 'text-warning';
  if (name === 'run:log') return 'text-muted';
  return 'text-info';
}

export default function RunPage() {
  const { runId = '' } = useParams();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('pages');
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [liveProgress, setLiveProgress] = useState<RunProgressEvent['progress'] | null>(null);
  const [liveStatus, setLiveStatus] = useState<RunStatus | null>(null);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [pageSearch, setPageSearch] = useState('');
  const deferredPageSearch = useDeferredValue(pageSearch);
  const [pageStatus, setPageStatus] = useState<PageStatus | ''>('');
  const [pageClassification, setPageClassification] = useState<PageClassification | ''>('');
  const [pageOffset, setPageOffset] = useState(0);
  const [issueSearch, setIssueSearch] = useState('');
  const deferredIssueSearch = useDeferredValue(issueSearch);
  const [issueSeverity, setIssueSeverity] = useState<Severity | ''>('');
  const [issueCategory, setIssueCategory] = useState<IssueCategory | ''>('');
  const [issueStatus, setIssueStatus] = useState<IssueStatus | ''>('');
  const [issueOffset, setIssueOffset] = useState(0);
  const finishedToast = useRef<string | null>(null);

  const runQuery = useQuery({
    queryKey: ['run', runId],
    queryFn: ({ signal }) => api.getRun(runId, signal),
    enabled: runId.length > 0,
    refetchInterval: (query) => {
      const data = query.state.data;
      return data && (data.status === 'QUEUED' || data.status === 'RUNNING') ? 2_000 : false;
    },
  });

  const runStatus = runQuery.data?.status;
  const isActive = runStatus === 'QUEUED' || runStatus === 'RUNNING';

  const pagesQuery = useQuery({
    queryKey: [
      'run',
      runId,
      'pages',
      {
        q: deferredPageSearch.trim(),
        status: pageStatus,
        classification: pageClassification,
        offset: pageOffset,
      },
    ],
    queryFn: ({ signal }) =>
      api.listRunPages(
        runId,
        {
          limit: LIST_PAGE_SIZE,
          offset: pageOffset,
          q: deferredPageSearch.trim() || undefined,
          status: pageStatus || undefined,
          classification: pageClassification || undefined,
        },
        signal,
      ),
    enabled: runId.length > 0,
    refetchInterval: isActive ? 3_000 : false,
  });

  const issuesQuery = useQuery({
    queryKey: [
      'run',
      runId,
      'issues',
      {
        q: deferredIssueSearch.trim(),
        severity: issueSeverity,
        category: issueCategory,
        status: issueStatus,
        offset: issueOffset,
      },
    ],
    queryFn: ({ signal }) =>
      api.listRunIssues(
        runId,
        {
          limit: LIST_PAGE_SIZE,
          offset: issueOffset,
          q: deferredIssueSearch.trim() || undefined,
          severity: issueSeverity || undefined,
          category: issueCategory || undefined,
          status: issueStatus || undefined,
        },
        signal,
      ),
    enabled: runId.length > 0,
    refetchInterval: isActive ? 3_000 : false,
  });

  useEffect(() => {
    if (!runId) return;
    return subscribeToRun(
      runId,
      (name, payload) => {
        const message = eventMessage(name, payload);
        setActivity((current) =>
          [
            {
              id: `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name,
              message,
              at: new Date().toISOString(),
            },
            ...current,
          ].slice(0, 80),
        );

        if (name === 'run:progress') {
          const event = payload as RunProgressEvent;
          setLiveProgress(event.progress);
          setLiveStatus('RUNNING');
        }
        if (name === 'run:status') {
          const event = payload as RunStatusEvent;
          setLiveStatus(event.status);
        }
        if (name === 'run:finished') {
          const event = payload as RunFinishedEvent;
          setLiveStatus(event.status);
          if (finishedToast.current !== runId) {
            finishedToast.current = runId;
            const toastFn = event.status === 'COMPLETED' ? toast.success : toast.warning;
            toastFn(`Run ${event.status.toLowerCase()}`, {
              description: `${event.pagesCrawled} pages · ${event.issuesTotal} findings · score ${event.score === null ? '—' : Math.round(event.score)}`,
            });
          }
          void queryClient.invalidateQueries({ queryKey: ['run', runId] });
          void queryClient.invalidateQueries({ queryKey: ['run', runId, 'pages'] });
          void queryClient.invalidateQueries({ queryKey: ['run', runId, 'issues'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        }
        if (name === 'page:completed') {
          void queryClient.invalidateQueries({ queryKey: ['run', runId, 'pages'] });
          void queryClient.invalidateQueries({ queryKey: ['run', runId] });
        }
        if (name === 'issue:created' || name === 'issue:updated') {
          void queryClient.invalidateQueries({ queryKey: ['run', runId, 'issues'] });
          void queryClient.invalidateQueries({ queryKey: ['run', runId] });
          void queryClient.invalidateQueries({ queryKey: ['run', runId, 'pages'] });
        }
        if (name === 'run:status') {
          void queryClient.invalidateQueries({ queryKey: ['run', runId] });
        }
      },
      (ack) => {
        if (!ack.ok) toast.error(ack.error);
      },
    );
  }, [runId, queryClient]);

  const cancel = useMutation({
    mutationFn: () => api.cancelRun(runId),
    onSuccess: () => {
      toast.success('Cancellation requested');
      void queryClient.invalidateQueries({ queryKey: ['run', runId] });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  if (runQuery.isPending) return <LoadingState label="Loading run" />;
  if (runQuery.isError) {
    return (
      <ErrorState
        message={getErrorMessage(runQuery.error)}
        onRetry={() => void runQuery.refetch()}
      />
    );
  }

  const run = runQuery.data;
  const status = liveStatus ?? run.status;
  const progressValue = liveProgress?.percent ?? run.progress;
  const currentPhase = liveProgress?.phase ?? run.phase;
  const pages = pagesQuery.data?.items ?? [];
  const issues = issuesQuery.data?.items ?? [];
  const activePhaseIndex = phaseIndex(currentPhase);
  const active = status === 'QUEUED' || status === 'RUNNING';
  const pageTotal = pagesQuery.data?.total ?? 0;
  const issueTotal = issuesQuery.data?.total ?? 0;
  const pageNumber = Math.floor(pageOffset / LIST_PAGE_SIZE) + 1;
  const pageCount = Math.max(1, Math.ceil(pageTotal / LIST_PAGE_SIZE));
  const issueNumber = Math.floor(issueOffset / LIST_PAGE_SIZE) + 1;
  const issuePageCount = Math.max(1, Math.ceil(issueTotal / LIST_PAGE_SIZE));

  return (
    <div className="space-y-6">
      <Link
        to={`/projects/${run.projectId}`}
        className="inline-flex items-center gap-1.5 text-[11px] text-faint transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3" /> {run.projectName}
      </Link>

      <PageHeader
        eyebrow="Test run"
        title={`Run ${run.id.slice(-10)}`}
        description={`${run.startUrl} · ${
          run.finishedAt
            ? `finished ${formatRelative(run.finishedAt)}`
            : run.startedAt
              ? `started ${formatRelative(run.startedAt)}`
              : `queued ${formatRelative(run.createdAt)}`
        }`}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw className="size-3.5" />}
              onClick={() => {
                void runQuery.refetch();
                void pagesQuery.refetch();
                void issuesQuery.refetch();
              }}
            >
              Refresh
            </Button>
            {active ? (
              <Button
                variant="danger"
                size="sm"
                icon={<Ban className="size-3.5" />}
                loading={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                Cancel run
              </Button>
            ) : null}
            <Link
              to={`/projects/${run.projectId}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-raised px-3 text-xs font-medium text-ink hover:border-accent/40"
            >
              Project <ArrowUpRight className="size-3.5" />
            </Link>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <RunStatusBadge status={status} />
        <Badge tone="neutral">{run.phase.toLowerCase()}</Badge>
        <span className="font-mono text-[10px] text-faint">{run.id}</span>
        {active ? (
          <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-accent-bright">
            <span className="size-1.5 animate-pulse rounded-full bg-accent" /> live
          </span>
        ) : (
          <span className="ml-auto text-[11px] text-faint">
            {run.finishedAt ? `finished ${formatDateTime(run.finishedAt)}` : 'not started'}
          </span>
        )}
      </div>

      {run.error ? (
        <div className="rounded-lg border border-danger/25 bg-danger/[0.06] px-4 py-3 text-xs leading-5 text-danger">
          <span className="font-medium">Run error:</span> {run.error}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">
            Health score
          </p>
          <div className="mt-2 flex items-center justify-between">
            <div>
              <p className="text-2xl font-semibold tabular-nums text-ink">
                {run.score === null ? '—' : Math.round(run.score)}
              </p>
              <p className="mt-1 text-[11px] text-faint">
                {run.score === null ? 'Pending checks' : 'Deterministic weighted score'}
              </p>
            </div>
            <ScoreRing score={run.score} />
          </div>
        </Card>
        <Card className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">Pages</p>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-ink">
            {formatNumber(run.pagesCrawled)}
          </p>
          <p className="mt-1 text-[11px] text-faint">
            {run.pagesDiscovered} discovered · {run.pagesFailed} failed
          </p>
        </Card>
        <Card className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">Findings</p>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-ink">
            {formatNumber(run.issuesTotal)}
          </p>
          <p className="mt-1 text-[11px] text-danger">
            {run.severityCounts.CRITICAL + run.severityCounts.HIGH} high priority
          </p>
        </Card>
        <Card className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">Duration</p>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-ink">
            {formatDuration(run.durationMs)}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[11px] text-faint">
            <Clock className="size-3" />
            {run.startedAt ? formatRelative(run.startedAt) : 'waiting for worker'}
          </p>
        </Card>
      </div>

      <Card>
        <div className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {active ? (
                <Loader2 className="size-4 animate-spin text-accent" />
              ) : status === 'COMPLETED' ? (
                <CheckCircle2 className="size-4 text-accent-bright" />
              ) : (
                <Circle className="size-4 text-faint" />
              )}
              <span className="text-sm font-medium text-ink">
                {active ? 'Scan in progress' : `Run ${status.toLowerCase()}`}
              </span>
              <span className="font-mono text-[10px] text-faint">{Math.round(progressValue)}%</span>
            </div>
            {liveProgress?.currentUrl ? (
              <span className="max-w-full truncate font-mono text-[10px] text-faint">
                {liveProgress.currentUrl}
              </span>
            ) : null}
          </div>
          <ProgressBar
            value={progressValue}
            tone={status === 'FAILED' ? 'danger' : status === 'CANCELLED' ? 'warning' : 'accent'}
            className="mt-3"
          />
          <div className="mt-4 grid grid-cols-5 gap-1.5">
            {PHASES.map((phase, index) => {
              const complete = index < activePhaseIndex || status === 'COMPLETED';
              const current = index === activePhaseIndex && active;
              return (
                <div key={phase} className="min-w-0">
                  <div
                    className={cn(
                      'h-1 rounded-full',
                      complete ? 'bg-accent' : current ? 'bg-accent/40' : 'bg-white/[0.06]',
                    )}
                  />
                  <p
                    className={cn(
                      'mt-1.5 truncate font-mono text-[8px] uppercase tracking-[0.1em]',
                      complete || current ? 'text-muted' : 'text-faint',
                    )}
                  >
                    {phase}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Reports & exports"
          description="Generated from persisted run data with the shared report contract. Files are escaped and safe to share."
          action={
            active ? <Badge tone="warning">run active</Badge> : <Badge tone="success">ready</Badge>
          }
        />
        <div className="grid gap-2 p-5 sm:grid-cols-3">
          {REPORT_FORMATS.map(({ format, label, description, icon: Icon }) => {
            const content = (
              <>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-muted">
                  <Icon className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-ink">{label}</span>
                  <span className="mt-0.5 block text-[10px] leading-4 text-faint">
                    {description}
                  </span>
                </span>
                <Download className="size-3.5 shrink-0 text-faint" />
              </>
            );
            return active ? (
              <div
                key={format}
                aria-disabled="true"
                title="Reports are available when the run finishes."
                className="flex cursor-not-allowed items-center gap-3 rounded-lg border border-line bg-canvas/30 p-3 opacity-50"
              >
                {content}
              </div>
            ) : (
              <a
                key={format}
                href={reportExportUrl(runId, format)}
                download
                className="flex items-center gap-3 rounded-lg border border-line bg-canvas/40 p-3 transition-colors hover:border-accent/40 hover:bg-white/[0.03]"
              >
                {content}
              </a>
            );
          })}
        </div>
      </Card>

      <div className="flex gap-1 border-b border-line">
        {(
          [
            ['pages', `Pages`, pagesQuery.data?.total ?? 0],
            ['issues', 'Findings', issuesQuery.data?.total ?? 0],
            ['activity', 'Activity', activity.length],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            className={cn(
              'relative px-3 py-2.5 text-xs font-medium transition-colors',
              tab === key ? 'text-ink' : 'text-faint hover:text-muted',
            )}
            onClick={() => setTab(key)}
          >
            {label}
            <span className="ml-1.5 rounded-full border border-line px-1.5 py-0.5 font-mono text-[9px] text-faint">
              {count}
            </span>
            {tab === key ? (
              <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" />
            ) : null}
          </button>
        ))}
      </div>

      {tab === 'pages' ? (
        <Card>
          <CardHeader
            title="Crawled pages"
            description="Every persisted page, with screenshot evidence and check coverage."
            action={
              pagesQuery.isFetching ? (
                <Spinner className="size-3.5" />
              ) : (
                <Badge tone="neutral">{pageTotal} matching</Badge>
              )
            }
          />
          <div className="flex flex-col gap-2 p-4 pb-0 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
              <input
                className={`${inputClassName} h-9 pl-9 text-xs`}
                placeholder="Search page title or URL…"
                value={pageSearch}
                onChange={(event) => {
                  setPageSearch(event.target.value);
                  setPageOffset(0);
                }}
                aria-label="Search pages"
              />
            </div>
            <select
              className={selectClassName}
              value={pageStatus}
              onChange={(event) => {
                setPageStatus(event.target.value as PageStatus | '');
                setPageOffset(0);
              }}
              aria-label="Filter pages by status"
            >
              <option value="">All statuses</option>
              {PAGE_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {value.toLowerCase()}
                </option>
              ))}
            </select>
            <select
              className={selectClassName}
              value={pageClassification}
              onChange={(event) => {
                setPageClassification(event.target.value as PageClassification | '');
                setPageOffset(0);
              }}
              aria-label="Filter pages by classification"
            >
              <option value="">All types</option>
              {PAGE_CLASSIFICATIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-3">
            {pagesQuery.isPending ? (
              <LoadingState label="Loading pages" />
            ) : pagesQuery.isError ? (
              <div className="p-4">
                <ErrorState
                  message={getErrorMessage(pagesQuery.error)}
                  onRetry={() => void pagesQuery.refetch()}
                />
              </div>
            ) : pages.length === 0 ? (
              <EmptyState
                icon={<Globe2 className="size-5" />}
                title={
                  pageSearch || pageStatus || pageClassification
                    ? 'No pages match these filters'
                    : 'No pages persisted yet'
                }
                description={
                  pageSearch || pageStatus || pageClassification
                    ? 'Clear the search or filter controls to see the full crawled set.'
                    : active
                      ? 'Pages appear as soon as the crawl completes each navigation.'
                      : 'This run did not persist any pages.'
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
                      <th className="px-5 py-2.5 font-medium">Page</th>
                      <th className="hidden px-3 py-2.5 font-medium xl:table-cell">Type</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 text-right font-medium">HTTP</th>
                      <th className="px-3 py-2.5 text-right font-medium">Findings</th>
                      <th className="hidden px-3 py-2.5 text-right font-medium xl:table-cell">
                        Load
                      </th>
                      <th className="px-5 py-2.5 text-right font-medium">Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pages.map((page) => (
                      <tr
                        key={page.id}
                        className="group cursor-pointer border-b border-line/70 last:border-0 hover:bg-white/[0.02]"
                        onClick={() => setSelectedPageId(page.id)}
                      >
                        <td className="max-w-[360px] px-5 py-3">
                          <p className="truncate font-medium text-ink group-hover:text-accent-bright">
                            {page.title || pagePath(page.url)}
                          </p>
                          <p className="mt-0.5 truncate font-mono text-[10px] text-faint">
                            {pagePath(page.url)}
                          </p>
                        </td>
                        <td className="hidden px-3 py-3 xl:table-cell">
                          <Badge tone="neutral">{page.classification}</Badge>
                        </td>
                        <td className="px-3 py-3">
                          <PageStatusBadge status={page.status} />
                        </td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-muted">
                          {page.httpStatus ?? '—'}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <span
                            className={cn(
                              'font-mono tabular-nums',
                              page.issueCount > 0 ? 'text-danger' : 'text-faint',
                            )}
                          >
                            {page.issueCount}
                          </span>
                        </td>
                        <td className="hidden px-3 py-3 text-right font-mono tabular-nums text-faint xl:table-cell">
                          {formatDuration(page.loadMs)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[10px]',
                              page.screenshotArtifactId ? 'text-info' : 'text-faint',
                            )}
                          >
                            <Camera className="size-3" />
                            {page.screenshotArtifactId ? 'view' : 'none'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-line px-4 py-3">
            <p className="text-[11px] text-faint">
              {pageTotal === 0
                ? 'No results'
                : `Showing ${pageOffset + 1}–${Math.min(pageOffset + LIST_PAGE_SIZE, pageTotal)} of ${pageTotal}`}
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={pageOffset === 0}
                onClick={() => setPageOffset(Math.max(0, pageOffset - LIST_PAGE_SIZE))}
                icon={<ChevronLeft className="size-3.5" />}
              >
                Previous
              </Button>
              <span className="font-mono text-[10px] text-faint">
                {pageNumber}/{pageCount}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={pageOffset + LIST_PAGE_SIZE >= pageTotal}
                onClick={() => setPageOffset(pageOffset + LIST_PAGE_SIZE)}
              >
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {tab === 'issues' ? (
        <Card>
          <CardHeader
            title="Findings"
            description="Deduplicated by fingerprint with occurrence counts and evidence."
            action={
              issuesQuery.isFetching ? (
                <Spinner className="size-3.5" />
              ) : (
                <Badge tone="neutral">{issueTotal} matching</Badge>
              )
            }
          />
          <div className="flex flex-col gap-2 p-4 pb-0 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
              <input
                className={`${inputClassName} h-9 pl-9 text-xs`}
                placeholder="Search finding title, rule or page…"
                value={issueSearch}
                onChange={(event) => {
                  setIssueSearch(event.target.value);
                  setIssueOffset(0);
                }}
                aria-label="Search findings"
              />
            </div>
            <select
              className={selectClassName}
              value={issueSeverity}
              onChange={(event) => {
                setIssueSeverity(event.target.value as Severity | '');
                setIssueOffset(0);
              }}
              aria-label="Filter findings by severity"
            >
              <option value="">All severities</option>
              {SEVERITIES.map((value) => (
                <option key={value} value={value}>
                  {value.toLowerCase()}
                </option>
              ))}
            </select>
            <select
              className={selectClassName}
              value={issueCategory}
              onChange={(event) => {
                setIssueCategory(event.target.value as IssueCategory | '');
                setIssueOffset(0);
              }}
              aria-label="Filter findings by category"
            >
              <option value="">All categories</option>
              {ISSUE_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {value.toLowerCase()}
                </option>
              ))}
            </select>
            <select
              className={selectClassName}
              value={issueStatus}
              onChange={(event) => {
                setIssueStatus(event.target.value as IssueStatus | '');
                setIssueOffset(0);
              }}
              aria-label="Filter findings by state"
            >
              <option value="">All states</option>
              {ISSUE_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {value.toLowerCase()}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-3">
            {issuesQuery.isPending ? (
              <LoadingState label="Loading findings" />
            ) : issuesQuery.isError ? (
              <div className="p-4">
                <ErrorState
                  message={getErrorMessage(issuesQuery.error)}
                  onRetry={() => void issuesQuery.refetch()}
                />
              </div>
            ) : issues.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="size-5 text-accent" />}
                title={
                  issueSearch || issueSeverity || issueCategory || issueStatus
                    ? 'No findings match these filters'
                    : active
                      ? 'No findings yet'
                      : 'No findings in this run'
                }
                description={
                  issueSearch || issueSeverity || issueCategory || issueStatus
                    ? 'Clear the search or filters to see every persisted finding.'
                    : active
                      ? 'Findings are persisted as checks complete.'
                      : 'The deterministic checks did not record any issues for this run.'
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
                      <th className="px-5 py-2.5 font-medium">Severity</th>
                      <th className="px-3 py-2.5 font-medium">Finding</th>
                      <th className="px-3 py-2.5 font-medium">Page</th>
                      <th className="hidden px-3 py-2.5 text-right font-medium xl:table-cell">
                        Occurrences
                      </th>
                      <th className="px-3 py-2.5 font-medium">State</th>
                      <th className="px-5 py-2.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {issues.map((issue) => (
                      <tr
                        key={issue.id}
                        className="group cursor-pointer border-b border-line/70 last:border-0 hover:bg-white/[0.02]"
                        onClick={() => setSelectedIssueId(issue.id)}
                      >
                        <td className="px-5 py-3">
                          <SeverityBadge severity={issue.severity} />
                        </td>
                        <td className="max-w-[360px] px-3 py-3">
                          <p className="truncate font-medium text-ink group-hover:text-accent-bright">
                            {issue.title}
                          </p>
                          <p className="mt-0.5 font-mono text-[10px] text-faint">{issue.ruleId}</p>
                        </td>
                        <td className="max-w-52 px-3 py-3">
                          <p className="truncate font-mono text-[10px] text-muted">
                            {issue.pageUrl ? pagePath(issue.pageUrl) : 'Run-level'}
                          </p>
                        </td>
                        <td className="hidden px-3 py-3 text-right font-mono tabular-nums text-muted xl:table-cell">
                          {issue.occurrences}
                        </td>
                        <td className="px-3 py-3">
                          <IssueStatusBadge status={issue.status} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span className="inline-flex items-center gap-1 text-[10px] text-faint group-hover:text-ink">
                            <FileSearch className="size-3" /> inspect
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-line px-4 py-3">
            <p className="text-[11px] text-faint">
              {issueTotal === 0
                ? 'No results'
                : `Showing ${issueOffset + 1}–${Math.min(issueOffset + LIST_PAGE_SIZE, issueTotal)} of ${issueTotal}`}
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={issueOffset === 0}
                onClick={() => setIssueOffset(Math.max(0, issueOffset - LIST_PAGE_SIZE))}
                icon={<ChevronLeft className="size-3.5" />}
              >
                Previous
              </Button>
              <span className="font-mono text-[10px] text-faint">
                {issueNumber}/{issuePageCount}
              </span>
              <Button
                size="sm"
                variant="ghost"
                disabled={issueOffset + LIST_PAGE_SIZE >= issueTotal}
                onClick={() => setIssueOffset(issueOffset + LIST_PAGE_SIZE)}
              >
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {tab === 'activity' ? (
        <Card>
          <CardHeader
            title="Realtime activity"
            description="Socket events received for this run, newest first."
            action={
              active ? (
                <Badge tone="success" dot>
                  live
                </Badge>
              ) : (
                <Badge tone="neutral">stream closed</Badge>
              )
            }
          />
          <div className="p-5">
            {activity.length === 0 ? (
              <EmptyState
                icon={<Activity className="size-5" />}
                title="No live events in this session"
                description="Activity is captured while the run page is open. Historical run data remains available in the Pages and Findings tabs."
              />
            ) : (
              <ol className="relative space-y-3 border-l border-line pl-5">
                {activity.map((item) => (
                  <li key={item.id} className="relative">
                    <span className="absolute -left-[23px] top-1.5 size-1.5 rounded-full bg-line-strong ring-2 ring-surface" />
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span
                        className={cn(
                          'font-mono text-[10px] uppercase tracking-wider',
                          eventTone(item.name),
                        )}
                      >
                        {item.name}
                      </span>
                      <span className="font-mono text-[9px] text-faint">
                        {new Date(item.at).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-5 text-muted">{item.message}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ['Critical', run.severityCounts.CRITICAL, 'text-danger'],
          ['High', run.severityCounts.HIGH, 'text-[#fb7185]'],
          ['Medium', run.severityCounts.MEDIUM, 'text-warning'],
          ['Low', run.severityCounts.LOW, 'text-info'],
          ['Info', run.severityCounts.INFO, 'text-faint'],
        ].map(([label, value, tone]) => (
          <Card key={String(label)} className="px-4 py-3">
            <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-faint">{label}</p>
            <p className={cn('mt-1 text-lg font-semibold tabular-nums', tone)}>{value}</p>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-faint">
        <span className="inline-flex items-center gap-1.5">
          <Bug className="size-3" /> Findings are deterministic; screenshots and selectors are
          stored as evidence.
        </span>
        <span className="font-mono">run {run.id.slice(-10)}</span>
      </div>

      <PageDetailModal
        runId={runId}
        pageId={selectedPageId}
        open={selectedPageId !== null}
        onClose={() => setSelectedPageId(null)}
      />
      <IssueDetailModal
        issueId={selectedIssueId}
        open={selectedIssueId !== null}
        onClose={() => setSelectedIssueId(null)}
      />
    </div>
  );
}
