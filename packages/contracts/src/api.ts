import { z } from 'zod';
import { crawlConfigSchema } from './config.js';
import {
  artifactSchema,
  issueDetailSchema,
  issueStatusSchema,
  testRunSummarySchema,
} from './domain.js';
import { preflightResultSchema } from './engine.js';

export const createProjectRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    url: z.string().trim().min(4).max(2_048),
    authorizationConfirmed: z.literal(true),
    authorizationNote: z.string().trim().max(1_000).optional(),
    config: crawlConfigSchema.optional(),
  })
  .strict();
export type CreateProjectRequest = z.infer<typeof createProjectRequestSchema>;

export const updateProjectRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    config: crawlConfigSchema.optional(),
    archived: z.boolean().optional(),
  })
  .strict();
export type UpdateProjectRequest = z.infer<typeof updateProjectRequestSchema>;

export const preflightRequestSchema = z
  .object({
    url: z.string().trim().min(4).max(2_048),
  })
  .strict();
export type PreflightRequest = z.infer<typeof preflightRequestSchema>;

export const preflightResponseSchema = preflightResultSchema;

export const startRunRequestSchema = z
  .object({
    config: crawlConfigSchema.optional(),
  })
  .strict()
  .default({});
export type StartRunRequest = z.infer<typeof startRunRequestSchema>;

export const updateIssueRequestSchema = z
  .object({
    status: issueStatusSchema,
  })
  .strict();
export type UpdateIssueRequest = z.infer<typeof updateIssueRequestSchema>;

export const artifactResponseSchema = artifactSchema;

export const issueDetailResponseSchema = issueDetailSchema;

export const runResponseSchema = testRunSummarySchema;

export const healthResponseSchema = z
  .object({
    status: z.enum(['ok', 'degraded']),
    version: z.string().min(1),
    uptimeSeconds: z.number().min(0),
    database: z.enum(['up', 'down']),
    worker: z
      .object({
        enabled: z.boolean(),
        activeRuns: z.number().int().min(0),
        queuedRuns: z.number().int().min(0),
      })
      .strict(),
  })
  .strict();
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const reportExportQuerySchema = z
  .object({
    format: z.enum(['html', 'json', 'csv']).default('html'),
  })
  .strict();
export type ReportExportQuery = z.infer<typeof reportExportQuerySchema>;
