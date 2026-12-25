import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ApiErrorBody } from '@wta/contracts';

interface WindowCounter {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  max: number;
  windowMs: number;
}

/**
 * Small fixed-window in-memory limiter for the local single-user API. It keeps
 * accidental request storms (including MCP loops) from exhausting the worker.
 */
export function createRateLimitMiddleware(options: RateLimitOptions): RequestHandler {
  const counters = new Map<string, WindowCounter>();

  return (request: Request, response: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    let counter = counters.get(key);

    if (!counter || counter.resetAt <= now) {
      counter = { count: 0, resetAt: now + options.windowMs };
      counters.set(key, counter);
    }

    counter.count += 1;
    const remaining = Math.max(0, options.max - counter.count);
    response.setHeader('RateLimit-Limit', String(options.max));
    response.setHeader('RateLimit-Remaining', String(remaining));
    response.setHeader('RateLimit-Reset', String(Math.ceil(counter.resetAt / 1_000)));

    if (counter.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((counter.resetAt - now) / 1_000));
      response.setHeader('Retry-After', String(retryAfter));
      const body: ApiErrorBody = {
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Wait briefly and try again.',
          details: { retryAfterSeconds: retryAfter },
        },
      };
      response.status(429).json(body);
      return;
    }

    if (counters.size > 10_000) {
      for (const [candidate, entry] of counters) {
        if (entry.resetAt <= now) counters.delete(candidate);
      }
    }

    next();
  };
}
