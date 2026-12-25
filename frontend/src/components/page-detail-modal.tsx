import { useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, ImageOff } from 'lucide-react';
import { api, artifactUrl, getErrorMessage } from '../lib/api.js';
import { formatDateTime, formatDuration, formatNumber } from '../lib/format.js';
import { Badge, ErrorState, LoadingState, Modal, PageStatusBadge } from './ui.js';

function checkTone(status: 'PASSED' | 'FAILED' | 'SKIPPED' | 'ERROR') {
  return status === 'PASSED'
    ? 'success'
    : status === 'FAILED'
      ? 'danger'
      : status === 'ERROR'
        ? 'warning'
        : 'neutral';
}

export function PageDetailModal({
  runId,
  pageId,
  open,
  onClose,
}: {
  runId: string;
  pageId: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const page = useQuery({
    queryKey: ['page', runId, pageId],
    queryFn: ({ signal }) => api.getRunPage(runId, pageId ?? '', signal),
    enabled: open && pageId !== null,
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={page.data?.title || page.data?.url || 'Page evidence'}
      description={page.data?.finalUrl ?? page.data?.url}
      width="max-w-4xl"
    >
      {page.isPending ? (
        <LoadingState label="Loading page evidence" />
      ) : page.isError ? (
        <ErrorState message={getErrorMessage(page.error)} onRetry={() => void page.refetch()} />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <PageStatusBadge status={page.data.status} />
            <Badge tone="neutral">{page.data.classification}</Badge>
            {page.data.httpStatus !== null ? (
              <Badge tone={page.data.httpStatus >= 400 ? 'danger' : 'success'}>
                HTTP {page.data.httpStatus}
              </Badge>
            ) : null}
            {page.data.loadMs !== null ? (
              <Badge tone="info">{formatDuration(page.data.loadMs)}</Badge>
            ) : null}
            {page.data.domArtifactId ? (
              <a
                href={artifactUrl(page.data.domArtifactId)}
                download
                className="inline-flex items-center gap-1 text-[11px] text-muted hover:text-accent-bright"
              >
                DOM snapshot <Download className="size-3" />
              </a>
            ) : null}
            <a
              href={page.data.finalUrl ?? page.data.url}
              target="_blank"
              rel="noreferrer noopener"
              className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted hover:text-accent-bright"
            >
              Open page <ExternalLink className="size-3" />
            </a>
          </div>

          {page.data.blockedReason ? (
            <p className="rounded-lg border border-warning/25 bg-warning/[0.05] px-3 py-2 text-xs text-warning">
              Blocked: {page.data.blockedReason}
            </p>
          ) : null}

          {page.data.screenshots.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-line bg-canvas/50 px-6 py-16 text-center text-xs text-faint">
              <ImageOff className="size-6" />
              No screenshot was captured for this page.
            </div>
          ) : (
            <div className="grid gap-3">
              {page.data.screenshots.map((screenshot) => (
                <figure
                  key={screenshot.artifactId}
                  className="overflow-hidden rounded-lg border border-line bg-canvas"
                >
                  <img
                    src={artifactUrl(screenshot.artifactId)}
                    alt={`${page.data.title ?? page.data.url} — ${screenshot.viewport} screenshot`}
                    className="max-h-[560px] w-full object-contain object-top"
                    loading="lazy"
                  />
                  <figcaption className="flex items-center justify-between border-t border-line px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-faint">
                    <span>{screenshot.viewport}</span>
                    <span>{screenshot.artifactId.slice(-8)}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-line bg-canvas/40 p-3">
              <p className="font-mono text-[9px] uppercase tracking-widest text-faint">Words</p>
              <p className="mt-1 font-mono text-sm text-ink">
                {page.data.wordCount === null ? '—' : formatNumber(page.data.wordCount)}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-canvas/40 p-3">
              <p className="font-mono text-[9px] uppercase tracking-widest text-faint">DOM nodes</p>
              <p className="mt-1 font-mono text-sm text-ink">
                {page.data.domNodes === null ? '—' : formatNumber(page.data.domNodes)}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-canvas/40 p-3">
              <p className="font-mono text-[9px] uppercase tracking-widest text-faint">Depth</p>
              <p className="mt-1 font-mono text-sm text-ink">{page.data.depth}</p>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-ink">Checks</h3>
              <span className="font-mono text-[10px] text-faint">
                captured {formatDateTime(page.data.createdAt)}
              </span>
            </div>
            {page.data.checkSummary.length === 0 ? (
              <p className="text-xs text-faint">No checks ran for this page.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {page.data.checkSummary.map((check) => (
                  <div
                    key={check.check}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line bg-canvas/40 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs capitalize text-ink">{check.check}</p>
                      <p className="text-[10px] text-faint">
                        {check.findings} finding{check.findings === 1 ? '' : 's'}
                      </p>
                    </div>
                    <Badge tone={checkTone(check.status)}>{check.status}</Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
