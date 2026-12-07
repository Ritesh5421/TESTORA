import { describe, expect, it } from 'vitest';
import { createProjectRequestSchema, startRunRequestSchema } from './api.js';
import { paginatedSchema, issueSummarySchema } from './domain.js';

describe('API contracts', () => {
  it('requires explicit authorization to create a project', () => {
    const withAuthorization = createProjectRequestSchema.safeParse({
      name: 'Example',
      url: 'https://example.com',
      authorizationConfirmed: true,
    });
    expect(withAuthorization.success).toBe(true);

    const withoutAuthorization = createProjectRequestSchema.safeParse({
      name: 'Example',
      url: 'https://example.com',
    });
    expect(withoutAuthorization.success).toBe(false);
  });

  it('applies crawl defaults when starting a run without a body', () => {
    const parsed = startRunRequestSchema.parse({});
    expect(parsed.config).toBeUndefined();
  });

  it('validates paginated responses', () => {
    const schema = paginatedSchema(issueSummarySchema);
    const parsed = schema.safeParse({
      items: [],
      total: 0,
      limit: 25,
      offset: 0,
    });
    expect(parsed.success).toBe(true);
  });
});
