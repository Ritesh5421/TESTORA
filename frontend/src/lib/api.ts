import {
  analyticsSchema,
  apiErrorSchema,
  dashboardStatsSchema,
  healthResponseSchema,
  issueDetailResponseSchema,
  issueListSchema,
  pageDetailSchema,
  pageListSchema,
  preflightResponseSchema,
  projectListSchema,
  projectSchema,
  projectSummarySchema,
  runListSchema,
  runResponseSchema,
  testRunDetailSchema,
} from '@wta/contracts';
import type {
  AnalyticsRange,
  ApiErrorCode,
  CreateProjectRequest,
  IssueCategory,
  IssueStatus,
  PageClassification,
  PageStatus,
  PreflightResult,
  ReportFormat,
  RunStatus,
  Severity,
  UpdateIssueRequest,
  UpdateProjectRequest,
} from '@wta/contracts';
import { z } from 'zod';

const configuredBase = import.meta.env.VITE_API_BASE_URL?.trim();
export const API_BASE_URL = (
  configuredBase && configuredBase.length > 0 ? configuredBase : '/api/v1'
).replace(/\/+$/, '');

export type ClientErrorCode = ApiErrorCode | 'NETWORK_ERROR' | 'INVALID_RESPONSE';

export class ApiError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  readonly details: unknown;

  constructor(args: { code: ClientErrorCode; message: string; status: number; details?: unknown }) {
    super(args.message);
    this.name = 'ApiError';
    this.code = args.code;
    this.status = args.status;
    this.details = args.details;
  }
}

export interface PaginationParams {
  limit?: number;
  offset?: number;
}

export interface ProjectListParams extends PaginationParams {
  q?: string;
  includeArchived?: boolean;
}

export interface RunListParams extends PaginationParams {
  projectId?: string;
  status?: RunStatus;
}

export interface PageListParams extends PaginationParams {
  q?: string;
  classification?: PageClassification;
  status?: PageStatus;
}

export interface IssueListParams extends PaginationParams {
  severity?: Severity;
  category?: IssueCategory;
  status?: IssueStatus;
  pageId?: string;
  ruleId?: string;
  q?: string;
}

type QueryValue = string | number | boolean | null | undefined;

const projectResponseSchema = z.union([projectSummarySchema, projectSchema]);
export type ProjectResponse = z.infer<typeof projectResponseSchema>;

function buildQuery(query?: Record<string, QueryValue>): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.append(key, String(value));
  }
  const serialized = params.toString();
  return serialized.length > 0 ? `?${serialized}` : '';
}

function segment(value: string): string {
  return encodeURIComponent(value);
}

function fallbackCode(status: number): ClientErrorCode {
  switch (status) {
    case 400:
      return 'VALIDATION_ERROR';
    case 401:
    case 403:
      return 'AUTHORIZATION_REQUIRED';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'RUN_CONFLICT';
    case 429:
      return 'RATE_LIMITED';
    default:
      return 'INTERNAL_ERROR';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
}

interface RawResult {
  status: number;
  ok: boolean;
  text: string;
}

async function execute(path: string, options: RequestOptions): Promise<RawResult> {
  const url = `${API_BASE_URL}${path}${buildQuery(options.query)}`;
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiError({
      code: 'NETWORK_ERROR',
      status: 0,
      message: 'Cannot reach the API. Check that the backend is running and reachable.',
      details: error,
    });
  }

  let text = '';
  try {
    text = await response.text();
  } catch {
    text = '';
  }

  if (!response.ok) {
    let parsedBody: unknown;
    if (text.length > 0) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = undefined;
      }
    }
    const envelope = apiErrorSchema.safeParse(parsedBody);
    if (envelope.success) {
      throw new ApiError({
        code: envelope.data.error.code,
        status: response.status,
        message: envelope.data.error.message,
        details: envelope.data.error.details,
      });
    }
    throw new ApiError({
      code: fallbackCode(response.status),
      status: response.status,
      message: `Request failed with status ${response.status}.`,
      details: parsedBody,
    });
  }

  return { status: response.status, ok: response.ok, text };
}

function parseBody<S extends z.ZodType>(schema: S, text: string): z.output<S> {
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    throw new ApiError({
      code: 'INVALID_RESPONSE',
      status: 200,
      message: 'The API returned a response that is not valid JSON.',
    });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ApiError({
      code: 'INVALID_RESPONSE',
      status: 200,
      message: 'The API returned a response that does not match the shared contract.',
      details: parsed.error.issues,
    });
  }
  return parsed.data;
}

async function request<S extends z.ZodType>(
  path: string,
  options: RequestOptions & { schema: S },
): Promise<z.output<S>> {
  const result = await execute(path, options);
  if (result.text.trim().length === 0) {
    throw new ApiError({
      code: 'INVALID_RESPONSE',
      status: result.status,
      message: 'The API returned an empty response.',
    });
  }
  return parseBody(options.schema, result.text);
}

async function requestOptional<S extends z.ZodType>(
  path: string,
  options: RequestOptions & { schema: S },
): Promise<z.output<S> | undefined> {
  const result = await execute(path, options);
  if (result.status === 204 || result.text.trim().length === 0) return undefined;
  return parseBody(options.schema, result.text);
}

export function artifactUrl(artifactId: string): string {
  return `${API_BASE_URL}/artifacts/${segment(artifactId)}`;
}

export function reportExportUrl(runId: string, format: ReportFormat): string {
  return `${API_BASE_URL}/runs/${segment(runId)}/report/export?format=${format}`;
}

export const api = {
  getHealth(signal?: AbortSignal) {
    return request('/health', { schema: healthResponseSchema, signal });
  },

  getDashboard(signal?: AbortSignal) {
    return request('/dashboard', { schema: dashboardStatsSchema, signal });
  },

  getAnalytics(range: AnalyticsRange = '30d', signal?: AbortSignal) {
    return request('/analytics', {
      schema: analyticsSchema,
      signal,
      query: { range },
    });
  },

  listProjects(params: ProjectListParams = {}, signal?: AbortSignal) {
    return request('/projects', {
      schema: projectListSchema,
      signal,
      query: {
        limit: params.limit,
        offset: params.offset,
        q: params.q,
        includeArchived: params.includeArchived ? true : undefined,
      },
    });
  },

  getProject(projectId: string, signal?: AbortSignal): Promise<ProjectResponse> {
    return request(`/projects/${segment(projectId)}`, {
      schema: projectResponseSchema,
      signal,
    });
  },

  preflight(url: string, signal?: AbortSignal): Promise<PreflightResult> {
    return request('/projects/preflight', {
      method: 'POST',
      schema: preflightResponseSchema,
      body: { url },
      signal,
    });
  },

  createProject(payload: CreateProjectRequest, signal?: AbortSignal): Promise<ProjectResponse> {
    return request('/projects', {
      method: 'POST',
      schema: projectResponseSchema,
      body: payload,
      signal,
    });
  },

  updateProject(
    projectId: string,
    payload: UpdateProjectRequest,
    signal?: AbortSignal,
  ): Promise<ProjectResponse | undefined> {
    return requestOptional(`/projects/${segment(projectId)}`, {
      method: 'PATCH',
      schema: projectResponseSchema,
      body: payload,
      signal,
    });
  },

  listRuns(params: RunListParams = {}, signal?: AbortSignal) {
    return request('/runs', {
      schema: runListSchema,
      signal,
      query: {
        limit: params.limit,
        offset: params.offset,
        projectId: params.projectId,
        status: params.status,
      },
    });
  },

  startRun(projectId: string, signal?: AbortSignal) {
    return request(`/projects/${segment(projectId)}/runs`, {
      method: 'POST',
      schema: runResponseSchema,
      body: {},
      signal,
    });
  },

  getRun(runId: string, signal?: AbortSignal) {
    return request(`/runs/${segment(runId)}`, {
      schema: testRunDetailSchema,
      signal,
    });
  },

  cancelRun(runId: string, signal?: AbortSignal) {
    return requestOptional(`/runs/${segment(runId)}/cancel`, {
      method: 'POST',
      schema: runResponseSchema,
      body: {},
      signal,
    });
  },

  listRunPages(runId: string, params: PageListParams = {}, signal?: AbortSignal) {
    return request(`/runs/${segment(runId)}/pages`, {
      schema: pageListSchema,
      signal,
      query: {
        limit: params.limit,
        offset: params.offset,
        q: params.q,
        classification: params.classification,
        status: params.status,
      },
    });
  },

  getRunPage(runId: string, pageId: string, signal?: AbortSignal) {
    return request(`/runs/${segment(runId)}/pages/${segment(pageId)}`, {
      schema: pageDetailSchema,
      signal,
    });
  },

  listRunIssues(runId: string, params: IssueListParams = {}, signal?: AbortSignal) {
    return request(`/runs/${segment(runId)}/issues`, {
      schema: issueListSchema,
      signal,
      query: {
        limit: params.limit,
        offset: params.offset,
        severity: params.severity,
        category: params.category,
        status: params.status,
        pageId: params.pageId,
        ruleId: params.ruleId,
        q: params.q,
      },
    });
  },

  getIssue(issueId: string, signal?: AbortSignal) {
    return request(`/issues/${segment(issueId)}`, {
      schema: issueDetailResponseSchema,
      signal,
    });
  },

  updateIssue(issueId: string, payload: UpdateIssueRequest, signal?: AbortSignal) {
    return request(`/issues/${segment(issueId)}`, {
      method: 'PATCH',
      schema: issueDetailResponseSchema,
      body: payload,
      signal,
    });
  },
};

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message.length > 0) return error.message;
  return 'An unexpected error occurred.';
}

export function getErrorCode(error: unknown): string | undefined {
  return error instanceof ApiError ? error.code : undefined;
}
