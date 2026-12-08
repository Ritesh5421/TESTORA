import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import App from '../src/App.js';

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

const health = {
  status: 'ok',
  version: '0.1.0',
  uptimeSeconds: 4,
  database: 'up',
  worker: { enabled: true, activeRuns: 0, queuedRuns: 0 },
};

const dashboard = {
  totals: { projects: 0, runs: 0, pagesCrawled: 0, openIssues: 0, activeRuns: 0 },
  severityCounts: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFO: 0 },
  averageScore: null,
  recentRuns: [],
  issueTrend: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('dashboard route', () => {
  it('renders real dashboard data and its empty state', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/health')) return response(health);
        if (url.includes('/dashboard')) return response(dashboard);
        return response({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const lazyTimeout = { timeout: 5_000 };
    expect(
      await screen.findByRole('heading', { name: /testing command centre/i }, lazyTimeout),
    ).toBeVisible();
    expect(await screen.findByText(/create your first test run/i, {}, lazyTimeout)).toBeVisible();
    expect(await screen.findByText(/api connected/i, {}, lazyTimeout)).toBeVisible();
  });
});
