import { z } from 'zod';
import { crawlConfigSchema } from './config.js';
import {
  artifactKindSchema,
  checkCoverageSchema,
  issueCategorySchema,
  issueEvidenceSchema,
  issueStatusSchema,
  pageClassificationSchema,
  pageStatusSchema,
  severityCountsSchema,
  severitySchema,
} from './domain.js';
import { ruleIdSchema } from './rules.js';

export const REPORT_SCHEMA_VERSION = '1.0';

export const reportRuleSchema = z
  .object({
    id: ruleIdSchema,
    category: issueCategorySchema,
    defaultSeverity: severitySchema,
    title: z.string().min(1),
    description: z.string().min(1),
    remediation: z.string().min(1),
  })
  .strict();

export const reportMetaSchema = z
  .object({
    schemaVersion: z.literal(REPORT_SCHEMA_VERSION),
    generatedAt: z.string().datetime(),
    scoringVersion: z.string().min(1),
    ruleCatalogVersion: z.string().min(1),
  })
  .strict();

export const reportRunSchema = z
  .object({
    id: z.string().min(1),
    projectId: z.string().min(1),
    projectName: z.string().min(1),
    baseUrl: z.string().min(1),
    startUrl: z.string().min(1),
    status: z.enum(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']),
    startedAt: z.string().datetime().nullable(),
    finishedAt: z.string().datetime().nullable(),
    durationMs: z.number().int().min(0).nullable(),
    score: z.number().min(0).max(100).nullable(),
    config: crawlConfigSchema,
  })
  .strict();

export const reportSummarySchema = z
  .object({
    pagesDiscovered: z.number().int().min(0),
    pagesCrawled: z.number().int().min(0),
    pagesFailed: z.number().int().min(0),
    issuesTotal: z.number().int().min(0),
    severityCounts: severityCountsSchema,
    categoryCounts: z.record(issueCategorySchema, z.number().int().min(0)),
    checkCoverage: z.array(checkCoverageSchema),
    score: z.number().min(0).max(100).nullable(),
  })
  .strict();

export const reportPageSchema = z
  .object({
    id: z.string().min(1),
    url: z.string().min(1),
    finalUrl: z.string().min(1).nullable(),
    httpStatus: z.number().int().min(0).max(999).nullable(),
    title: z.string().nullable(),
    classification: pageClassificationSchema,
    depth: z.number().int().min(0),
    loadMs: z.number().int().min(0).nullable(),
    status: pageStatusSchema,
    issueCount: z.number().int().min(0),
    screenshots: z.array(
      z
        .object({
          viewport: z.string().min(1),
          artifactId: z.string().min(1),
        })
        .strict(),
    ),
  })
  .strict();

export const reportIssueOccurrenceSchema = z
  .object({
    pageId: z.string().min(1),
    pageUrl: z.string().min(1),
    selector: z.string().max(2_000).nullable(),
    count: z.number().int().min(1),
  })
  .strict();

export const reportIssueSchema = z
  .object({
    id: z.string().min(1),
    ruleId: ruleIdSchema,
    category: issueCategorySchema,
    severity: severitySchema,
    title: z.string().min(1),
    description: z.string().min(1),
    remediation: z.string().min(1),
    status: issueStatusSchema,
    pageUrl: z.string().min(1).nullable(),
    selector: z.string().max(2_000).nullable(),
    evidence: issueEvidenceSchema,
    occurrences: z.array(reportIssueOccurrenceSchema),
  })
  .strict();

export const reportDocumentSchema = z
  .object({
    meta: reportMetaSchema,
    run: reportRunSchema,
    summary: reportSummarySchema,
    pages: z.array(reportPageSchema),
    issues: z.array(reportIssueSchema),
    ruleCatalog: z.array(reportRuleSchema),
    limitations: z.array(z.string().max(1_000)),
  })
  .strict();
export type ReportDocument = z.infer<typeof reportDocumentSchema>;

export const reportArtifactSchema = z
  .object({
    id: z.string().min(1),
    format: z.enum(['html', 'json', 'csv']),
    kind: artifactKindSchema,
    mimeType: z.string().min(1),
    bytes: z.number().int().min(0),
    createdAt: z.string().datetime(),
  })
  .strict();
export type ReportArtifactDto = z.infer<typeof reportArtifactSchema>;
