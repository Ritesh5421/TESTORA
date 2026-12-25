import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ISSUE_CATEGORIES } from '@wta/contracts';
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

const trend = Array.from({ length: 7 }, (_, index) => ({
  date: `2026-12-${String(index + 3).padStart(2, '0')}`,
  CRITICAL: 0,
  HIGH: index === 6 ? 2 : 0,
  MEDIUM: 0,
  LOW: 0,
  INFO: 0,
}));

const analytics = {
  range: '30d',
  runs: 2,
  completedRuns: 1,
  completionRate: 0.5,
  averageDurationMs: 42_000,
  severityCounts: { CRITICAL: 0, HIGH: 2, MEDIUM: 1, LOW: 0, INFO: 0 },
  categoryCounts: Object.fromEntries(
    ISSUE_CATEGORIES.map((category) => [
      category,
      category === 'LINKS' ? 2 : category === 'ACCESSIBILITY' ? 1 : 0,
    ]),
  ),
  issueTrend: trend,
  topRules: [
    { ruleId: 'LINK_BROKEN', title: 'Broken link', count: 2 },
    { ruleId: 'A11Y_AXE_VIOLATION', title: 'Accessibility violation', count: 1 },
  ],
  topPages: [{ pageId: 'p1', url: 'https://example.test/about', issueCount: 2 }],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('analytics route', () => {
  it('renders aggregate metrics, trend and ranked tables', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/health')) return response(health);
        if (url.includes('/analytics')) return response(analytics);
        return response({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/analytics']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const lazyTimeout = { timeout: 5_000 };
    expect(await screen.findByRole('heading', { name: /^analytics$/i }, lazyTimeout)).toBeVisible();
    expect(await screen.findByText('Broken link', {}, lazyTimeout)).toBeVisible();
    expect(await screen.findByText(/pages needing attention/i, {}, lazyTimeout)).toBeVisible();
    expect(await screen.findByText('50%', {}, lazyTimeout)).toBeVisible();
    expect(screen.getByRole('group', { name: /analytics time range/i })).toBeVisible();
    expect(screen.getByRole('button', { name: /all time/i })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });
});
