import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CHECK_IDS,
  DEFAULT_CRAWL_CONFIG,
  ISSUE_CATEGORIES,
  MCP_TOOL_NAMES,
  REPORT_SCHEMA_VERSION,
  SCORING_VERSION,
  type ReportDocument,
} from '@wta/contracts';
import { BackendApiClient } from '../../src/mcp/client.js';
import { createMcpServer } from '../../src/mcp/server.js';

const now = '2026-12-09T00:00:00.000Z';

const project = {
  id: 'p1',
  name: 'Example',
  baseUrl: 'https://example.test/',
  config: DEFAULT_CRAWL_CONFIG,
  authorizationConfirmedAt: now,
  authorizationNote: null,
  archivedAt: null,
  createdAt: now,
  updatedAt: now,
};

const runSummary = {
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
  score: 80,
  startedAt: now,
  finishedAt: now,
  error: null,
  createdAt: now,
};

const page = {
  id: 'page1',
  runId: 'r1',
  url: 'https://example.test/',
  finalUrl: 'https://example.test/',
  httpStatus: 200,
  title: 'Example',
  classification: 'homepage',
  classificationConfidence: 0.9,
  depth: 0,
  loadMs: 10,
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

const report: ReportDocument = {
  meta: {
    schemaVersion: REPORT_SCHEMA_VERSION,
    generatedAt: now,
    scoringVersion: SCORING_VERSION,
    ruleCatalogVersion: '1.0',
  },
  run: {
    id: 'r1',
    projectId: 'p1',
    projectName: 'Example',
    baseUrl: 'https://example.test/',
    startUrl: 'https://example.test/',
    status: 'COMPLETED',
    startedAt: now,
    finishedAt: now,
    durationMs: 0,
    score: 80,
    config: DEFAULT_CRAWL_CONFIG,
  },
  summary: {
    pagesDiscovered: 1,
    pagesCrawled: 1,
    pagesFailed: 0,
    issuesTotal: 1,
    severityCounts: { CRITICAL: 0, HIGH: 1, MEDIUM: 0, LOW: 0, INFO: 0 },
    categoryCounts: Object.fromEntries(
      ISSUE_CATEGORIES.map((category) => [category, category === 'LINKS' ? 1 : 0]),
    ) as ReportDocument['summary']['categoryCounts'],
    checkCoverage: CHECK_IDS.map((check) => ({
      check,
      pagesRun: 1,
      pagesSkipped: 0,
      findings: check === 'links' ? 1 : 0,
    })),
    score: 80,
  },
  pages: [],
  issues: [],
  ruleCatalog: [],
  limitations: [],
};

const projectSummary = {
  ...project,
  runCount: 0,
  lastRun: null,
  openIssues: 0,
};

const responses: Record<string, unknown> = {
  'GET /projects': { items: [projectSummary], total: 1, limit: 25, offset: 0 },
  'POST /projects': project,
  'POST /projects/preflight': {
    ok: true,
    normalizedUrl: 'https://example.test/',
    origin: 'https://example.test',
    host: 'example.test',
  },
  'POST /projects/p1/runs': runSummary,
  'GET /runs/r1': {
    ...runSummary,
    config: DEFAULT_CRAWL_CONFIG,
    severityCounts: { CRITICAL: 0, HIGH: 1, MEDIUM: 0, LOW: 0, INFO: 0 },
    durationMs: 0,
  },
  'GET /runs/r1/pages': { items: [page], total: 1, limit: 25, offset: 0 },
  'GET /runs/r1/issues': { items: [issue], total: 1, limit: 25, offset: 0 },
  'GET /issues/i1': {
    ...issue,
    description: 'A link returns 404.',
    remediation: 'Fix the link.',
    selector: 'a[href="/missing"]',
    evidence: { selector: 'a[href="/missing"]' },
    occurrencesDetail: [],
  },
  'GET /runs/r1/report': report,
  'POST /runs/r1/cancel': { ...runSummary, status: 'CANCELLED' },
};

const fakeFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const key = `${init?.method ?? 'GET'} ${url.pathname.replace('/api/v1', '')}`;
  const body = responses[key];
  if (body === undefined) {
    return new Response(
      JSON.stringify({ error: { code: 'NOT_FOUND', message: `No fake for ${key}` } }),
      { status: 404, headers: { 'content-type': 'application/json' } },
    );
  }
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
};

let server: McpServer;
let client: Client;

beforeAll(async () => {
  server = createMcpServer(new BackendApiClient('http://api.test/api/v1', fakeFetch));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientTransport);
});

afterAll(async () => {
  await client.close();
  await server.close();
});

async function call(name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    structuredContent?: Record<string, unknown>;
    content?: Array<{ type: string; text?: string }>;
  };
  expect(result.isError, result.content?.[0]?.text).not.toBe(true);
  expect(result.structuredContent).toBeDefined();
  return result.structuredContent!;
}

describe('MCP server', () => {
  it('registers every v1 tool', async () => {
    const result = await client.listTools();
    const names = result.tools.map((tool) => tool.name).sort();
    expect(names).toEqual([...MCP_TOOL_NAMES].sort());
  });

  it('routes every tool through the HTTP API client', async () => {
    expect((await call('list_projects', {})).total).toBe(1);
    expect(
      (
        await call('create_project', {
          name: 'Example',
          url: 'https://example.test/',
          authorizationConfirmed: true,
        })
      ).id,
    ).toBe('p1');
    expect((await call('preflight_url', { url: 'https://example.test/' })).ok).toBe(true);
    expect((await call('start_scan', { projectId: 'p1' })).id).toBe('r1');
    expect((await call('get_run', { runId: 'r1' })).id).toBe('r1');
    expect((await call('list_pages', { runId: 'r1' })).total).toBe(1);
    expect((await call('list_issues', { runId: 'r1', severity: 'HIGH' })).total).toBe(1);
    expect((await call('get_issue', { issueId: 'i1' })).id).toBe('i1');
    expect((await call('get_report', { runId: 'r1' })).run).toBeDefined();
    expect((await call('cancel_run', { runId: 'r1' })).status).toBe('CANCELLED');
  });

  it('returns tool errors instead of crashing', async () => {
    const result = (await client.callTool({
      name: 'get_run',
      arguments: { runId: 'missing' },
    })) as { isError?: boolean; content?: Array<{ text?: string }> };
    expect(result.isError).toBe(true);
    expect(result.content?.[0]?.text).toContain('NOT_FOUND');
  });
});
