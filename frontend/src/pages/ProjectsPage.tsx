import { useDeferredValue, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ChevronLeft, ChevronRight, FolderKanban, Plus, Search } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { api, getErrorMessage } from '../lib/api.js';
import { formatNumber, formatRelative } from '../lib/format.js';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  RunStatusBadge,
  inputClassName,
} from '../components/ui.js';

const PAGE_SIZE = 15;

export default function ProjectsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [offset, setOffset] = useState(0);
  const deferredSearch = useDeferredValue(search);

  const projects = useQuery({
    queryKey: ['projects', { q: deferredSearch, includeArchived, offset }],
    queryFn: ({ signal }) =>
      api.listProjects(
        {
          q: deferredSearch.trim() || undefined,
          includeArchived,
          limit: PAGE_SIZE,
          offset,
        },
        signal,
      ),
  });

  const total = projects.data?.total ?? 0;
  const page = Math.floor(offset / PAGE_SIZE) + 1;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Targets"
        title="Projects"
        description="Authorized public websites available to the testing engine. Every run revalidates the target before crawling."
        actions={
          <Button
            variant="primary"
            icon={<Plus className="size-4" />}
            onClick={() => navigate('/projects/new')}
          >
            New project
          </Button>
        }
      />

      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
            <input
              className={`${inputClassName} pl-9`}
              placeholder="Search projects by name…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setOffset(0);
              }}
              aria-label="Search projects"
            />
          </div>
          <label className="flex items-center gap-2 text-[11px] text-muted">
            <input
              type="checkbox"
              className="size-3.5 accent-[var(--color-accent)]"
              checked={includeArchived}
              onChange={(event) => {
                setIncludeArchived(event.target.checked);
                setOffset(0);
              }}
            />
            Include archived
          </label>
        </div>

        {projects.isPending ? (
          <LoadingState label="Loading projects" />
        ) : projects.isError ? (
          <div className="p-4">
            <ErrorState
              message={getErrorMessage(projects.error)}
              onRetry={() => void projects.refetch()}
            />
          </div>
        ) : projects.data.items.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="size-5" />}
            title={search ? 'No projects match that search' : 'No projects yet'}
            description={
              search
                ? 'Try a different name, or clear the search to see every project.'
                : 'Add an authorized public website. The engine will preflight it, crawl it with Playwright and persist real findings.'
            }
            action={
              search ? (
                <Button size="sm" onClick={() => setSearch('')}>
                  Clear search
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus className="size-3.5" />}
                  onClick={() => navigate('/projects/new')}
                >
                  Add your first project
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
                  <th className="px-5 py-3 font-medium">Project</th>
                  <th className="px-3 py-3 font-medium">Last run</th>
                  <th className="px-3 py-3 text-right font-medium">Runs</th>
                  <th className="px-3 py-3 text-right font-medium">Open issues</th>
                  <th className="hidden px-3 py-3 font-medium xl:table-cell">Updated</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody>
                {projects.data.items.map((project) => (
                  <tr
                    key={project.id}
                    className="group border-b border-line/70 last:border-0 hover:bg-white/[0.02]"
                  >
                    <td className="max-w-80 px-5 py-4">
                      <div className="flex items-center gap-2">
                        <Link
                          to={`/projects/${project.id}`}
                          className="truncate font-medium text-ink transition-colors group-hover:text-accent-bright"
                        >
                          {project.name}
                        </Link>
                        {project.archivedAt ? <Badge tone="neutral">archived</Badge> : null}
                      </div>
                      <p className="mt-1 truncate font-mono text-[10px] text-faint">
                        {project.baseUrl}
                      </p>
                    </td>
                    <td className="px-3 py-4">
                      {project.lastRun ? (
                        <div className="flex flex-col gap-1.5">
                          <RunStatusBadge status={project.lastRun.status} />
                          <Link
                            to={`/runs/${project.lastRun.id}`}
                            className="font-mono text-[10px] text-faint hover:text-ink"
                          >
                            {formatRelative(project.lastRun.createdAt)}
                          </Link>
                        </div>
                      ) : (
                        <span className="text-faint">Never run</span>
                      )}
                    </td>
                    <td className="px-3 py-4 text-right font-mono tabular-nums text-muted">
                      {formatNumber(project.runCount)}
                    </td>
                    <td className="px-3 py-4 text-right">
                      <span
                        className={
                          project.openIssues > 0
                            ? 'font-mono tabular-nums text-danger'
                            : 'font-mono tabular-nums text-faint'
                        }
                      >
                        {formatNumber(project.openIssues)}
                      </span>
                    </td>
                    <td className="hidden whitespace-nowrap px-3 py-4 text-[11px] text-faint xl:table-cell">
                      {formatRelative(project.updatedAt)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        to={`/projects/${project.id}`}
                        className="inline-flex rounded-md p-1 text-faint hover:bg-white/5 hover:text-ink"
                        aria-label={`Open ${project.name}`}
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

        <div className="flex items-center justify-between border-t border-line px-4 py-3">
          <p className="text-[11px] text-faint">
            {total === 0
              ? 'No results'
              : `Showing ${offset + 1}–${Math.min(offset + PAGE_SIZE, total)} of ${total}`}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              icon={<ChevronLeft className="size-3.5" />}
            >
              Previous
            </Button>
            <span className="font-mono text-[10px] text-faint">
              {page}/{pages}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
