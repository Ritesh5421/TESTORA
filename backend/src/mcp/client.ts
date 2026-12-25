import {
  apiErrorSchema,
  issueDetailSchema,
  issueListSchema,
  pageListSchema,
  preflightResultSchema,
  projectListSchema,
  projectSchema,
  reportDocumentSchema,
  testRunDetailSchema,
  testRunSummarySchema,
  type CreateProjectRequest,
  type IssueDetailDto,
  type IssueListDto,
  type McpGetIssueInput,
  type McpListIssuesInput,
  type McpListPagesInput,
  type McpListProjectsInput,
  type McpRunInput,
  type McpStartScanInput,
  type PageListDto,
  type PreflightResult,
  type ProjectDto,
  type ProjectListDto,
  type ReportDocument,
  type TestRunDetailDto,
  type TestRunSummaryDto,
} from '@wta/contracts';
import type { z } from 'zod';

export class McpApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = 'McpApiError';
  }
}

function parseBody(text: string): unknown {
  if (text.length === 0) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** HTTP-only adapter so the MCP server never touches the database or worker. */
export class BackendApiClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async request<T>(path: string, schema: z.ZodType<T>, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          accept: 'application/json',
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          ...init.headers,
        },
      });
    } catch (error) {
      throw new McpApiError(
        0,
        'TARGET_UNREACHABLE',
        error instanceof Error ? error.message : 'The backend API is unreachable.',
      );
    }

    const body = parseBody(await response.text());
    if (!response.ok) {
      const parsed = apiErrorSchema.safeParse(body);
      if (parsed.success) {
        throw new McpApiError(response.status, parsed.data.error.code, parsed.data.error.message);
      }
      throw new McpApiError(response.status, 'INTERNAL_ERROR', `API returned ${response.status}.`);
    }
    return schema.parse(body);
  }

  listProjects(input: McpListProjectsInput): Promise<ProjectListDto> {
    const query = new URLSearchParams();
    if (input.limit !== undefined) query.set('limit', String(input.limit));
    if (input.offset !== undefined) query.set('offset', String(input.offset));
    if (input.includeArchived) query.set('includeArchived', 'true');
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    return this.request(`/projects${suffix}`, projectListSchema);
  }

  createProject(input: CreateProjectRequest): Promise<ProjectDto> {
    return this.request('/projects', projectSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  preflight(url: string): Promise<PreflightResult> {
    return this.request('/projects/preflight', preflightResultSchema, {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  }

  startScan(input: McpStartScanInput): Promise<TestRunSummaryDto> {
    return this.request(
      `/projects/${encodeURIComponent(input.projectId)}/runs`,
      testRunSummarySchema,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
  }

  getRun(input: McpRunInput): Promise<TestRunDetailDto> {
    return this.request(`/runs/${encodeURIComponent(input.runId)}`, testRunDetailSchema);
  }

  listPages(input: McpListPagesInput): Promise<PageListDto> {
    const query = new URLSearchParams();
    if (input.limit !== undefined) query.set('limit', String(input.limit));
    if (input.offset !== undefined) query.set('offset', String(input.offset));
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    return this.request(`/runs/${encodeURIComponent(input.runId)}/pages${suffix}`, pageListSchema);
  }

  listIssues(input: McpListIssuesInput): Promise<IssueListDto> {
    const query = new URLSearchParams();
    for (const key of ['severity', 'category', 'status'] as const) {
      if (input[key] !== undefined) query.set(key, input[key]!);
    }
    if (input.limit !== undefined) query.set('limit', String(input.limit));
    if (input.offset !== undefined) query.set('offset', String(input.offset));
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    return this.request(
      `/runs/${encodeURIComponent(input.runId)}/issues${suffix}`,
      issueListSchema,
    );
  }

  getIssue(input: McpGetIssueInput): Promise<IssueDetailDto> {
    return this.request(`/issues/${encodeURIComponent(input.issueId)}`, issueDetailSchema);
  }

  getReport(input: McpRunInput): Promise<ReportDocument> {
    return this.request(`/runs/${encodeURIComponent(input.runId)}/report`, reportDocumentSchema);
  }

  cancelRun(input: McpRunInput): Promise<TestRunSummaryDto> {
    return this.request(`/runs/${encodeURIComponent(input.runId)}/cancel`, testRunSummarySchema, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }
}
