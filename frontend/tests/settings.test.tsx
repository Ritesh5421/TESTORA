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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('settings route', () => {
  it('documents runtime boundaries and the MCP tool surface', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/health')) return response(health);
        return response({ error: { code: 'NOT_FOUND', message: 'Not found' } }, 404);
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/settings']}>
          <App />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const lazyTimeout = { timeout: 5_000 };
    expect(
      await screen.findByRole('heading', { name: /settings & mcp/i }, lazyTimeout),
    ).toBeVisible();
    expect(await screen.findByText(/mcp stdio server/i, {}, lazyTimeout)).toBeVisible();
    expect(await screen.findByText('list_projects', {}, lazyTimeout)).toBeVisible();
    expect(await screen.findByText(/deterministic checks, no llm/i, {}, lazyTimeout)).toBeVisible();
  });
});
