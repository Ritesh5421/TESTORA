import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DEFAULT_CRAWL_CONFIG } from '@wta/contracts';
import App from '../src/App.js';

vi.mock('../src/lib/socket.js', () => ({
  subscribeToRun: () => () => undefined,
}));

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

const now = '2026-12-09T00:00:00.000Z';

const health = {
  status: 'ok',
  version: '0.1.0',
  uptimeSeconds: 4,
  database: 'up',
  worker: { enabled: true, activeRuns: 0, queuedRuns: 0 },
};

const run = {
  id: 'r1',
  projectId: 'p1',
  projectName: 'Example',
  baseUrl: 'https://example.test/',
  status: 'COMPLETED',
  phase: 'DONE',
  progress: 100,
  startUrl: 'https://example.test/',
  pagesDiscovered: 1,
  pagesCrawled: 1,
  pagesFailed: 0,
  issuesTotal: 1,
  score: 82,
  startedAt: now,
  finishedAt: now,
  error: null,
  createdAt: now,
  config: DEFAULT_CRAWL_CONFIG,
  severityCounts: { CRITICAL: 0, HIGH: 1, MEDIUM: 0, LOW: 0, INFO: 0 },
  durationMs: 1_000,
};

const page = {
  id: 'page1',
  runId: 'r1',
  url: 'https://example.test/',
  finalUrl: 'https://example.test/',
  httpStatus: 200,
  title: 'Example home',
  classification: 'homepage',
  classificationConfidence: 0.9,
  depth: 0,
  loadMs: 12,
  issueCount: 1,
  status: 'CRAWLED',
  screenshotArtifactId: null,
  createdAt: now,
};

const issue = {
  id: 'i1',
  runId: 'r1',
  pageId: 'page1',
  pageUrl: 'https://example.test/',
  ruleId: 'LINK_BROKEN',
  category: 'LINKS',
  severity: 'HIGH',
  title: 'Broken link',
  status: 'OPEN',
  occurrences: 1,
  createdAt: now,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('run explorer route', () => {
  it('offers filtered pages, findings and report exports', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const pathname = new URL(String(input), 'http://localhost').pathname;
        if (pathname.endsWith('/health')) return response(health);
        if (pathname.endsWith('/runs/r1/pages')) {
          return response({ items: [page], total: 1, limit: 25, offset: 0 });
        }
        if (pathname.endsWith('/runs/r1/issues')) {
          return response({ items: [issue], total: 1, limit: 25, offset: 0 });
        }
        if (pathname.endsWith('/runs/r1')) return response(run);
        return response({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/runs/r1']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const lazyTimeout = { timeout: 5_000 };
    expect(await screen.findByRole('heading', { name: /run r1/i }, lazyTimeout)).toBeVisible();
    expect(await screen.findByText('Example home', {}, lazyTimeout)).toBeVisible();
    expect(screen.getByLabelText(/search pages/i)).toBeVisible();
    expect(screen.getByLabelText(/filter pages by status/i)).toBeVisible();
    expect(screen.getByText(/reports & exports/i)).toBeVisible();

    const htmlReport = screen.getByRole('link', { name: /html report/i });
    expect(htmlReport.getAttribute('href')).toContain('/runs/r1/report/export?format=html');

    fireEvent.click(screen.getByRole('button', { name: /findings/i }));
    expect(await screen.findByText('Broken link', {}, lazyTimeout)).toBeVisible();
    expect(screen.getByLabelText(/filter findings by severity/i)).toBeVisible();
  });
});
