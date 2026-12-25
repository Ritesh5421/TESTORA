import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  mcpCreateProjectInputSchema,
  mcpGetIssueInputSchema,
  mcpGetReportInputSchema,
  mcpListIssuesInputSchema,
  mcpListPagesInputSchema,
  mcpListProjectsInputSchema,
  mcpPreflightInputSchema,
  mcpRunInputSchema,
  mcpStartScanInputSchema,
  mcpToolOutputSchemas,
  type McpCreateProjectInput,
  type McpGetIssueInput,
  type McpGetReportInput,
  type McpListIssuesInput,
  type McpListPagesInput,
  type McpListProjectsInput,
  type McpPreflightInput,
  type McpRunInput,
  type McpStartScanInput,
} from '@wta/contracts';
import type { z } from 'zod';
import { BackendApiClient } from './client.js';

function toolResult<T extends Record<string, unknown>>(schema: z.ZodType<T>, value: unknown) {
  const data = schema.parse(value);
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function toolError(error: unknown) {
  const message = error instanceof Error ? error.message : 'The operation failed.';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message.slice(0, 4_000) }],
  };
}

async function invoke<T extends Record<string, unknown>>(
  schema: z.ZodType<T>,
  operation: () => Promise<unknown>,
) {
  try {
    return toolResult(schema, await operation());
  } catch (error) {
    return toolError(error);
  }
}

/** Registers all v1 MCP tools over the HTTP API. Exported for tests. */
export function createMcpServer(client: BackendApiClient): McpServer {
  const server = new McpServer({ name: 'website-testing-agent', version: '0.1.0' });

  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description: 'List authorized website testing projects with optional pagination.',
      inputSchema: mcpListProjectsInputSchema,
      outputSchema: mcpToolOutputSchemas.list_projects,
      annotations: { readOnlyHint: true },
    },
    async (input: McpListProjectsInput) =>
      invoke(mcpToolOutputSchemas.list_projects, () => client.listProjects(input)),
  );

  server.registerTool(
    'create_project',
    {
      title: 'Create project',
      description:
        'Create a testing project. Requires explicit authorizationConfirmed=true for the target URL.',
      inputSchema: mcpCreateProjectInputSchema,
      outputSchema: mcpToolOutputSchemas.create_project,
    },
    async (input: McpCreateProjectInput) =>
      invoke(mcpToolOutputSchemas.create_project, () => client.createProject(input)),
  );

  server.registerTool(
    'preflight_url',
    {
      title: 'Preflight URL',
      description: 'Validate that a URL is public, reachable and allowed by SSRF policy.',
      inputSchema: mcpPreflightInputSchema,
      // The contract is a discriminated union, which the MCP SDK cannot
      // currently validate as an output schema. The result is still parsed
      // against preflightResultSchema before returning.
      annotations: { readOnlyHint: true },
    },
    async (input: McpPreflightInput) =>
      invoke(mcpToolOutputSchemas.preflight_url, () => client.preflight(input.url)),
  );

  server.registerTool(
    'start_scan',
    {
      title: 'Start scan',
      description: 'Queue a deterministic scan for an existing project and return the run summary.',
      inputSchema: mcpStartScanInputSchema,
      outputSchema: mcpToolOutputSchemas.start_scan,
    },
    async (input: McpStartScanInput) =>
      invoke(mcpToolOutputSchemas.start_scan, () => client.startScan(input)),
  );

  server.registerTool(
    'get_run',
    {
      title: 'Get run',
      description: 'Get status, progress, score, severity counts and configuration for a run.',
      inputSchema: mcpRunInputSchema,
      outputSchema: mcpToolOutputSchemas.get_run,
      annotations: { readOnlyHint: true },
    },
    async (input: McpRunInput) => invoke(mcpToolOutputSchemas.get_run, () => client.getRun(input)),
  );

  server.registerTool(
    'list_pages',
    {
      title: 'List pages',
      description: 'List discovered pages for a run with pagination.',
      inputSchema: mcpListPagesInputSchema,
      outputSchema: mcpToolOutputSchemas.list_pages,
      annotations: { readOnlyHint: true },
    },
    async (input: McpListPagesInput) =>
      invoke(mcpToolOutputSchemas.list_pages, () => client.listPages(input)),
  );

  server.registerTool(
    'list_issues',
    {
      title: 'List issues',
      description: 'List issues for a run, optionally filtered by severity, category or status.',
      inputSchema: mcpListIssuesInputSchema,
      outputSchema: mcpToolOutputSchemas.list_issues,
      annotations: { readOnlyHint: true },
    },
    async (input: McpListIssuesInput) =>
      invoke(mcpToolOutputSchemas.list_issues, () => client.listIssues(input)),
  );

  server.registerTool(
    'get_issue',
    {
      title: 'Get issue',
      description: 'Get full evidence, remediation and occurrence details for one issue.',
      inputSchema: mcpGetIssueInputSchema,
      outputSchema: mcpToolOutputSchemas.get_issue,
      annotations: { readOnlyHint: true },
    },
    async (input: McpGetIssueInput) =>
      invoke(mcpToolOutputSchemas.get_issue, () => client.getIssue(input)),
  );

  server.registerTool(
    'get_report',
    {
      title: 'Get report',
      description: 'Get the portable canonical JSON report for a run.',
      inputSchema: mcpGetReportInputSchema,
      // reportDocumentSchema contains a custom rule-ID schema that cannot be
      // represented as JSON Schema for MCP discovery. The result is still
      // validated against the contract before it is returned.
      annotations: { readOnlyHint: true },
    },
    async (input: McpGetReportInput) =>
      invoke(mcpToolOutputSchemas.get_report, () => client.getReport(input)),
  );

  server.registerTool(
    'cancel_run',
    {
      title: 'Cancel run',
      description: 'Cancel a queued or running scan.',
      inputSchema: mcpRunInputSchema,
      outputSchema: mcpToolOutputSchemas.cancel_run,
    },
    async (input: McpRunInput) =>
      invoke(mcpToolOutputSchemas.cancel_run, () => client.cancelRun(input)),
  );

  return server;
}

export async function main(): Promise<void> {
  const apiUrl = (process.env.WTA_API_URL ?? 'http://127.0.0.1:4000/api/v1').replace(/\/+$/, '');
  const server = createMcpServer(new BackendApiClient(apiUrl));
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const entry = process.argv[1];
if (entry && pathToFileURL(path.resolve(entry)).href === import.meta.url) {
  main().catch((error) => {
    console.error('MCP server failed', error);
    process.exit(1);
  });
}
