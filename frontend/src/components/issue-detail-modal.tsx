import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Wrench } from 'lucide-react';
import { toast } from 'sonner';
import type { IssueStatus } from '@wta/contracts';
import { api, artifactUrl, getErrorMessage } from '../lib/api.js';
import { formatDateTime } from '../lib/format.js';
import {
  Badge,
  Button,
  ErrorState,
  IssueStatusBadge,
  LoadingState,
  Modal,
  SeverityBadge,
} from './ui.js';

const STATUS_ACTIONS: Array<{ status: IssueStatus; label: string }> = [
  { status: 'OPEN', label: 'Reopen' },
  { status: 'IGNORED', label: 'Ignore' },
  { status: 'FIXED', label: 'Mark fixed' },
];

export function IssueDetailModal({
  issueId,
  open,
  onClose,
}: {
  issueId: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const issue = useQuery({
    queryKey: ['issue', issueId],
    queryFn: ({ signal }) => api.getIssue(issueId ?? '', signal),
    enabled: open && issueId !== null,
  });

  const updateStatus = useMutation({
    mutationFn: (status: IssueStatus) => api.updateIssue(issueId ?? '', { status }),
    onSuccess: (updated) => {
      toast.success(`Issue marked ${updated.status.toLowerCase()}`);
      void queryClient.invalidateQueries({ queryKey: ['issue', issueId] });
      void queryClient.invalidateQueries({ queryKey: ['run', updated.runId] });
      void queryClient.invalidateQueries({ queryKey: ['run', updated.runId, 'issues'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={issue.data?.title ?? 'Finding'}
      description={
        issue.data
          ? `${issue.data.ruleId} · detected ${formatDateTime(issue.data.createdAt)}`
          : undefined
      }
      width="max-w-3xl"
    >
      {issue.isPending ? (
        <LoadingState label="Loading finding" />
      ) : issue.isError ? (
        <ErrorState message={getErrorMessage(issue.error)} onRetry={() => void issue.refetch()} />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={issue.data.severity} />
            <IssueStatusBadge status={issue.data.status} />
            <Badge tone="neutral">{issue.data.category}</Badge>
            <Badge tone="neutral">
              {issue.data.occurrences} occurrence{issue.data.occurrences === 1 ? '' : 's'}
            </Badge>
            {issue.data.pageUrl ? (
              <a
                href={issue.data.pageUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="ml-auto inline-flex max-w-[55%] items-center gap-1 truncate text-[11px] text-muted hover:text-accent-bright"
              >
                <span className="truncate">{issue.data.pageUrl}</span>
                <ExternalLink className="size-3 shrink-0" />
              </a>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-canvas/40 p-3">
              <p className="font-mono text-[9px] uppercase tracking-widest text-faint">
                What was found
              </p>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted">
                {issue.data.description}
              </p>
            </div>
            <div className="rounded-lg border border-accent/20 bg-accent/[0.04] p-3">
              <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-widest text-accent">
                <Wrench className="size-3" /> How to fix
              </p>
              <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted">
                {issue.data.remediation}
              </p>
            </div>
          </div>

          {issue.data.evidence.screenshotArtifactId ? (
            <figure className="overflow-hidden rounded-lg border border-line bg-canvas">
              <img
                src={artifactUrl(issue.data.evidence.screenshotArtifactId)}
                alt="Finding evidence"
                className="max-h-[420px] w-full object-contain object-top"
                loading="lazy"
              />
              <figcaption className="border-t border-line px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-faint">
                Screenshot evidence
              </figcaption>
            </figure>
          ) : null}

          {issue.data.selector ? (
            <div>
              <p className="mb-1.5 font-mono text-[9px] uppercase tracking-widest text-faint">
                Selector
              </p>
              <pre className="overflow-x-auto rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-[11px] text-ink">
                {issue.data.selector}
              </pre>
            </div>
          ) : null}

          {issue.data.evidence.snippet ? (
            <div>
              <p className="mb-1.5 font-mono text-[9px] uppercase tracking-widest text-faint">
                Snippet
              </p>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-[11px] text-muted">
                {issue.data.evidence.snippet}
              </pre>
            </div>
          ) : null}

          {issue.data.evidence.request ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-canvas/40 px-3 py-2 text-[11px]">
              <span className="font-mono text-faint">
                {issue.data.evidence.request.method ?? 'GET'}
              </span>
              <span className="min-w-0 flex-1 truncate font-mono text-muted">
                {issue.data.evidence.request.url}
              </span>
              <Badge
                tone={
                  issue.data.evidence.request.status !== null &&
                  issue.data.evidence.request.status >= 400
                    ? 'danger'
                    : 'neutral'
                }
              >
                {issue.data.evidence.request.status ?? 'no response'}
              </Badge>
            </div>
          ) : null}

          <div>
            <h3 className="mb-2 text-xs font-semibold text-ink">
              Occurrences ({issue.data.occurrencesDetail.length} location
              {issue.data.occurrencesDetail.length === 1 ? '' : 's'})
            </h3>
            <div className="divide-y divide-line rounded-lg border border-line bg-canvas/30">
              {issue.data.occurrencesDetail.map((occurrence) => (
                <div key={occurrence.id} className="px-3 py-2">
                  <p className="truncate font-mono text-[11px] text-muted">{occurrence.pageUrl}</p>
                  {occurrence.selector ? (
                    <p className="mt-0.5 truncate font-mono text-[10px] text-faint">
                      {occurrence.selector}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <span className="mr-1 text-[11px] text-faint">Triage:</span>
            {STATUS_ACTIONS.map((action) => (
              <Button
                key={action.status}
                size="sm"
                variant={issue.data.status === action.status ? 'primary' : 'secondary'}
                loading={updateStatus.isPending && updateStatus.variables === action.status}
                disabled={issue.data.status === action.status}
                onClick={() => updateStatus.mutate(action.status)}
              >
                {action.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
