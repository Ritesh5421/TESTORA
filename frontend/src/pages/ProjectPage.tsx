import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  ArrowUpRight,
  Clock,
  ExternalLink,
  Globe2,
  Play,
  Settings2,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { ProjectResponse } from '../lib/api.js';
import { api, getErrorMessage } from '../lib/api.js';
import { formatDateTime, formatRelative } from '../lib/format.js';
import { RunTable } from '../components/run-table.js';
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

export default function ProjectPage() {
  const { projectId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const projectQuery = useQuery({
    queryKey: ['project', projectId],
    queryFn: ({ signal }) => api.getProject(projectId, signal),
    enabled: projectId.length > 0,
  });

  const runsQuery = useQuery({
    queryKey: ['project', projectId, 'runs'],
    queryFn: ({ signal }) => api.listRuns({ projectId, limit: 25 }, signal),
    enabled: projectId.length > 0,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((run) => run.status === 'QUEUED' || run.status === 'RUNNING')
        ? 2_000
        : false;
    },
  });

  const startRun = useMutation({
    mutationFn: () => api.startRun(projectId),
    onSuccess: (run) => {
      toast.success('Scan queued', { description: 'The run page will update in realtime.' });
      navigate(`/runs/${run.id}`);
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  const setArchived = useMutation({
    mutationFn: (archived: boolean) => api.updateProject(projectId, { archived }),
    onSuccess: (_project, archived) => {
      toast.success(archived ? 'Project archived' : 'Project restored');
      void queryClient.invalidateQueries({ queryKey: ['project', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  if (projectQuery.isPending) return <LoadingState label="Loading project" />;
  if (projectQuery.isError) {
    return (
      <ErrorState
        message={getErrorMessage(projectQuery.error)}
        onRetry={() => void projectQuery.refetch()}
      />
    );
  }

  const project = projectQuery.data as ProjectResponse;
  const runs = runsQuery.data?.items ?? [];
  const latestRun = runs[0];
  const isArchived = project.archivedAt !== null;
  const enabledChecks = Object.entries(project.config.checks).filter(([, enabled]) => enabled);
  const summary = 'runCount' in project ? project : null;

  return (
    <div className="space-y-6">
      <Link
        to="/projects"
        className="inline-flex items-center gap-1.5 text-[11px] text-faint transition-colors hover:text-ink"
      >
        <ArrowLeft className="size-3" /> All projects
      </Link>

      <PageHeader
        eyebrow="Project"
        title={project.name}
        description={project.baseUrl}
        actions={
          <>
            <Button
              variant="ghost"
              size="sm"
              icon={isArchived ? <Undo2 className="size-3.5" /> : <Archive className="size-3.5" />}
              loading={setArchived.isPending}
              onClick={() => setArchived.mutate(!isArchived)}
            >
              {isArchived ? 'Restore' : 'Archive'}
            </Button>
            <Button
              variant="primary"
              icon={<Play className="size-4" />}
              loading={startRun.isPending}
              disabled={isArchived}
              onClick={() => startRun.mutate()}
            >
              Run scan
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <a
          href={project.baseUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 font-mono text-[10px] text-muted hover:border-accent/30 hover:text-accent-bright"
        >
          <Globe2 className="size-3" /> {project.baseUrl}
          <ExternalLink className="size-2.5" />
        </a>
        {isArchived ? <Badge tone="warning">archived</Badge> : <Badge tone="success">active</Badge>}
        <Badge tone="neutral">authorized {formatRelative(project.authorizationConfirmedAt)}</Badge>
      </div>

      {isArchived ? (
        <div className="rounded-lg border border-warning/25 bg-warning/[0.05] px-4 py-3 text-xs text-warning">
          This project is archived. Restore it before starting a new run.
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">Total runs</p>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-ink">
            {summary?.runCount ?? runsQuery.data?.total ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-faint">
            {summary ? `${summary.openIssues} open findings` : 'Run history below'}
          </p>
        </Card>
        <Card className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">Last score</p>
          <div className="mt-2 flex items-center justify-between">
            <p className="text-2xl font-semibold tabular-nums text-ink">
              {latestRun?.score === null || latestRun?.score === undefined
                ? '—'
                : Math.round(latestRun.score)}
            </p>
            <ScoreRing score={latestRun?.score ?? null} />
          </div>
        </Card>
        <Card className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">
            Pages crawled
          </p>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-ink">
            {latestRun?.pagesCrawled ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-faint">
            of {latestRun?.pagesDiscovered ?? 0} discovered
          </p>
          {latestRun && latestRun.status === 'RUNNING' ? (
            <ProgressBar value={latestRun.progress} className="mt-3" />
          ) : null}
        </Card>
        <Card className="p-4">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-faint">
            Last run issues
          </p>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-ink">
            {latestRun?.issuesTotal ?? 0}
          </p>
          <p className="mt-1 flex items-center gap-1 text-[11px] text-faint">
            <Clock className="size-3" />
            {latestRun ? formatRelative(latestRun.createdAt) : 'No runs yet'}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader
            title="Run history"
            description="Newest first. Live runs refresh automatically."
            action={
              runsQuery.isFetching ? (
                <span className="font-mono text-[9px] uppercase tracking-widest text-faint">
                  syncing
                </span>
              ) : null
            }
          />
          <div className="mt-3">
            {runsQuery.isPending ? (
              <LoadingState label="Loading runs" />
            ) : runsQuery.isError ? (
              <div className="p-4">
                <ErrorState
                  message={getErrorMessage(runsQuery.error)}
                  onRetry={() => void runsQuery.refetch()}
                />
              </div>
            ) : runs.length === 0 ? (
              <EmptyState
                icon={<Play className="size-5" />}
                title="No scans yet"
                description="Start the first scan to crawl the authorized pages, run deterministic checks and collect evidence."
                action={
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Play className="size-3.5" />}
                    disabled={isArchived}
                    onClick={() => startRun.mutate()}
                  >
                    Run first scan
                  </Button>
                }
              />
            ) : (
              <RunTable runs={runs} />
            )}
          </div>
        </Card>

        <div className="space-y-4">
          {latestRun ? (
            <Card>
              <CardHeader
                title="Latest run"
                description={formatDateTime(latestRun.createdAt)}
                action={<RunStatusBadge status={latestRun.status} />}
              />
              <div className="space-y-4 p-5">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div>
                    <p className="font-mono text-[9px] uppercase tracking-widest text-faint">
                      Pages
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                      {latestRun.pagesCrawled}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[9px] uppercase tracking-widest text-faint">
                      Issues
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                      {latestRun.issuesTotal}
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-[9px] uppercase tracking-widest text-faint">
                      Score
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-ink">
                      {latestRun.score === null ? '—' : Math.round(latestRun.score)}
                    </p>
                  </div>
                </div>
                {latestRun.status === 'RUNNING' || latestRun.status === 'QUEUED' ? (
                  <div>
                    <div className="mb-1.5 flex justify-between text-[10px] text-faint">
                      <span>{latestRun.phase.toLowerCase()}</span>
                      <span>{latestRun.progress}%</span>
                    </div>
                    <ProgressBar value={latestRun.progress} />
                  </div>
                ) : null}
                <Link
                  to={`/runs/${latestRun.id}`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent-bright hover:underline"
                >
                  Open run <ArrowUpRight className="size-3.5" />
                </Link>
              </div>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Configuration" description="Snapshot used for new runs." />
            <dl className="space-y-3 p-5 text-[11px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-muted">
                  <Settings2 className="size-3.5" /> Crawl limits
                </dt>
                <dd className="font-mono text-ink">
                  {project.config.maxPages} pages · depth {project.config.maxDepth}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-2 text-muted">
                  <ShieldCheck className="size-3.5" /> Checks
                </dt>
                <dd className="font-mono text-ink">{enabledChecks.length} enabled</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">robots.txt</dt>
                <dd className="font-mono text-ink">
                  {project.config.respectRobotsTxt ? 'respected' : 'ignored'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Viewports</dt>
                <dd className="font-mono text-ink">
                  {project.config.viewports.map((viewport) => viewport.name).join(', ')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted">Authorized</dt>
                <dd className="text-right text-ink">
                  {formatDateTime(project.authorizationConfirmedAt)}
                </dd>
              </div>
            </dl>
            {project.authorizationNote ? (
              <p className="border-t border-line px-5 py-3 text-[11px] leading-5 text-faint">
                “{project.authorizationNote}”
              </p>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
