import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api.js';

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api client', () => {
  it('parses a contract-valid health response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        response({
          status: 'ok',
          version: '0.1.0',
          uptimeSeconds: 12,
          database: 'up',
          worker: { enabled: true, activeRuns: 0, queuedRuns: 1 },
        }),
      ),
    );

    await expect(api.getHealth()).resolves.toMatchObject({
      database: 'up',
      worker: { queuedRuns: 1 },
    });
  });

  it('maps API error envelopes to typed errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        response(
          {
            error: {
              code: 'PROJECT_NOT_FOUND',
              message: 'Project not found.',
            },
          },
          404,
        ),
      ),
    );

    await expect(api.getProject('missing')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'PROJECT_NOT_FOUND',
      status: 404,
    });
  });

  it('rejects responses that do not match the shared contract', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response({ unexpected: true })));

    await expect(api.getDashboard()).rejects.toBeInstanceOf(ApiError);
    await expect(api.getDashboard()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('maps network failures to a NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('connection refused')));

    await expect(api.getHealth()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });
});
