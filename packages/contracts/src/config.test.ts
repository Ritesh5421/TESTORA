import { describe, expect, it } from 'vitest';
import { DEFAULT_CRAWL_CONFIG, HARD_LIMITS, crawlConfigSchema, viewportSchema } from './config.js';

describe('crawl configuration', () => {
  it('produces a complete default configuration', () => {
    const config = crawlConfigSchema.parse({});
    expect(config.maxPages).toBe(25);
    expect(config.maxDepth).toBe(3);
    expect(config.concurrency).toBe(2);
    expect(config.respectRobotsTxt).toBe(true);
    expect(config.checks.accessibility).toBe(true);
    expect(config.viewports.map((viewport) => viewport.name)).toEqual(['desktop', 'mobile']);
    expect(config).toEqual(DEFAULT_CRAWL_CONFIG);
  });

  it('rejects values above hard safety limits', () => {
    const result = crawlConfigSchema.safeParse({
      maxPages: HARD_LIMITS.maxPages + 1,
    });
    expect(result.success).toBe(false);
  });

  it('rejects unknown configuration keys', () => {
    const result = crawlConfigSchema.safeParse({ unknownOption: true });
    expect(result.success).toBe(false);
  });

  it('validates viewport dimensions', () => {
    expect(viewportSchema.safeParse({ name: 'mobile', width: 320, height: 640 }).success).toBe(
      true,
    );
    expect(viewportSchema.safeParse({ name: 'mobile', width: 200, height: 640 }).success).toBe(
      false,
    );
  });
});
