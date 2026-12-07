import { z } from 'zod';
import { createProjectRequestSchema } from './api.js';
import { preflightResultSchema } from './engine.js';
import {
  issueCategorySchema,
  issueDetailSchema,
  issueListSchema,
  issueStatusSchema,
  pageListSchema,
  projectListSchema,
  projectSchema,
  severitySchema,
  testRunDetailSchema,
  testRunSummarySchema,
} from './domain.js';
import { reportDocumentSchema } from './report.js';

export const MCP_TOOL_NAMES = [
  'list_projects',
  'create_project',
  'preflight_url',
  'start_scan',
  'get_run',
  'list_pages',
  'list_issues',
  'get_issue',
  'get_report',
  'cancel_run',
] as const;
export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

export const mcpListProjectsInputSchema = z
  .object({
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).optional(),
    includeArchived: z.boolean().optional(),
  })
  .strict();
export type McpListProjectsInput = z.infer<typeof mcpListProjectsInputSchema>;

export const mcpCreateProjectInputSchema = createProjectRequestSchema;
export type McpCreateProjectInput = z.infer<typeof mcpCreateProjectInputSchema>;

export const mcpPreflightInputSchema = z
  .object({ url: z.string().trim().min(4).max(2_048) })
  .strict();
export type McpPreflightInput = z.infer<typeof mcpPreflightInputSchema>;

export const mcpStartScanInputSchema = z
  .object({
    projectId: z.string().min(1),
  })
  .strict();
export type McpStartScanInput = z.infer<typeof mcpStartScanInputSchema>;

export const mcpRunInputSchema = z.object({ runId: z.string().min(1) }).strict();
export type McpRunInput = z.infer<typeof mcpRunInputSchema>;

export const mcpListPagesInputSchema = z
  .object({
    runId: z.string().min(1),
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .strict();
export type McpListPagesInput = z.infer<typeof mcpListPagesInputSchema>;

export const mcpListIssuesInputSchema = z
  .object({
    runId: z.string().min(1),
    severity: severitySchema.optional(),
    category: issueCategorySchema.optional(),
    status: issueStatusSchema.optional(),
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .strict();
export type McpListIssuesInput = z.infer<typeof mcpListIssuesInputSchema>;

export const mcpGetIssueInputSchema = z.object({ issueId: z.string().min(1) }).strict();
export type McpGetIssueInput = z.infer<typeof mcpGetIssueInputSchema>;

export const mcpGetReportInputSchema = z.object({ runId: z.string().min(1) }).strict();
export type McpGetReportInput = z.infer<typeof mcpGetReportInputSchema>;

export const mcpToolOutputSchemas = {
  list_projects: projectListSchema,
  create_project: projectSchema,
  preflight_url: preflightResultSchema,
  start_scan: testRunSummarySchema,
  get_run: testRunDetailSchema,
  list_pages: pageListSchema,
  list_issues: issueListSchema,
  get_issue: issueDetailSchema,
  get_report: reportDocumentSchema,
  cancel_run: testRunSummarySchema,
} as const;
