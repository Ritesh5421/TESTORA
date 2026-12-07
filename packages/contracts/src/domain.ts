import { z } from 'zod';
import { CHECK_IDS, crawlConfigSchema } from './config.js';

export const RUN_STATUSES = ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const RUN_PHASES = ['PREFLIGHT', 'DISCOVERY', 'TESTING', 'REPORTING', 'DONE'] as const;
export type RunPhase = (typeof RUN_PHASES)[number];

export const PAGE_STATUSES = ['PENDING', 'CRAWLED', 'FAILED', 'BLOCKED', 'SKIPPED'] as const;
export type PageStatus = (typeof PAGE_STATUSES)[number];

export const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const ISSUE_CATEGORIES = [
  'LINKS',
  'IMAGES',
  'RUNTIME',
  'ACCESSIBILITY',
  'FORMS',
  'LAYOUT',
  'SEO',
  'SECURITY',
  'PERFORMANCE',
  'CONTENT',
  'CRAWL',
] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const PAGE_CLASSIFICATIONS = [
  'homepage',
  'landing',
  'article',
  'product',
  'listing',
  'contact',
  'about',
  'auth',
  'checkout',
  'dashboard',
  'search',
  'legal',
  'error',
  'form',
  'other',
] as const;
export type PageClassification = (typeof PAGE_CLASSIFICATIONS)[number];

export const ISSUE_STATUSES = ['OPEN', 'IGNORED', 'FIXED'] as const;
export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const CHECK_STATUSES = ['PASSED', 'FAILED', 'SKIPPED', 'ERROR'] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

export const ARTIFACT_KINDS = [
  'PAGE_SCREENSHOT',
  'ISSUE_SCREENSHOT',
  'DOM_SNAPSHOT',
  'REPORT_HTML',
  'REPORT_JSON',
  'REPORT_CSV',
] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const REPORT_FORMATS = ['html', 'json', 'csv'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export const ANALYTICS_RANGES = ['7d', '30d', '90d', 'all'] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export const runStatusSchema = z.enum(RUN_STATUSES);
export const runPhaseSchema = z.enum(RUN_PHASES);
export const pageStatusSchema = z.enum(PAGE_STATUSES);
export const severitySchema = z.enum(SEVERITIES);
export const issueCategorySchema = z.enum(ISSUE_CATEGORIES);
export const pageClassificationSchema = z.enum(PAGE_CLASSIFICATIONS);
export const issueStatusSchema = z.enum(ISSUE_STATUSES);
export const checkStatusSchema = z.enum(CHECK_STATUSES);
export const artifactKindSchema = z.enum(ARTIFACT_KINDS);
export const reportFormatSchema = z.enum(REPORT_FORMATS);
export const analyticsRangeSchema = z.enum(ANALYTICS_RANGES);

export const isoDateSchema = z.string().datetime();

export const severityCountsSchema = z
  .object({
    CRITICAL: z.number().int().min(0),
    HIGH: z.number().int().min(0),
    MEDIUM: z.number().int().min(0),
    LOW: z.number().int().min(0),
    INFO: z.number().int().min(0),
  })
  .strict();
export type SeverityCounts = z.infer<typeof severityCountsSchema>;

export const EMPTY_SEVERITY_COUNTS: SeverityCounts = {
  CRITICAL: 0,
  HIGH: 0,
  MEDIUM: 0,
  LOW: 0,
  INFO: 0,
};

export const checkSummarySchema = z
  .object({
    check: z.enum(CHECK_IDS),
    status: checkStatusSchema,
    findings: z.number().int().min(0),
    durationMs: z.number().int().min(0),
    message: z.string().max(1_000).optional(),
  })
  .strict();
export type CheckSummary = z.infer<typeof checkSummarySchema>;

export const checkCoverageSchema = z
  .object({
    check: z.enum(CHECK_IDS),
    pagesRun: z.number().int().min(0),
    pagesSkipped: z.number().int().min(0),
    findings: z.number().int().min(0),
  })
  .strict();
export type CheckCoverage = z.infer<typeof checkCoverageSchema>;

export const workspaceSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(120),
    createdAt: isoDateSchema,
  })
  .strict();
export type WorkspaceDto = z.infer<typeof workspaceSchema>;

export const projectSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1).max(120),
    baseUrl: z.string().min(1),
    config: crawlConfigSchema,
    authorizationConfirmedAt: isoDateSchema,
    authorizationNote: z.string().max(1_000).nullable(),
    archivedAt: isoDateSchema.nullable(),
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();
export type ProjectDto = z.infer<typeof projectSchema>;

export const testRunSummarySchema = z
  .object({
    id: z.string().min(1),
    projectId: z.string().min(1),
    projectName: z.string().min(1),
    baseUrl: z.string().min(1),
    status: runStatusSchema,
    phase: runPhaseSchema,
    progress: z.number().int().min(0).max(100),
    startUrl: z.string().min(1),
    pagesDiscovered: z.number().int().min(0),
    pagesCrawled: z.number().int().min(0),
    pagesFailed: z.number().int().min(0),
    issuesTotal: z.number().int().min(0),
    score: z.number().min(0).max(100).nullable(),
    startedAt: isoDateSchema.nullable(),
    finishedAt: isoDateSchema.nullable(),
    error: z.string().max(4_000).nullable(),
    createdAt: isoDateSchema,
  })
  .strict();
export type TestRunSummaryDto = z.infer<typeof testRunSummarySchema>;

export const testRunDetailSchema = testRunSummarySchema
  .extend({
    config: crawlConfigSchema,
    severityCounts: severityCountsSchema,
    durationMs: z.number().int().min(0).nullable(),
  })
  .strict();
export type TestRunDetailDto = z.infer<typeof testRunDetailSchema>;

export const pageSummarySchema = z
  .object({
    id: z.string().min(1),
    runId: z.string().min(1),
    url: z.string().min(1),
    finalUrl: z.string().min(1).nullable(),
    httpStatus: z.number().int().min(0).max(999).nullable(),
    title: z.string().max(2_000).nullable(),
    classification: pageClassificationSchema,
    classificationConfidence: z.number().min(0).max(1).nullable(),
    depth: z.number().int().min(0),
    loadMs: z.number().int().min(0).nullable(),
    issueCount: z.number().int().min(0),
    status: pageStatusSchema,
    screenshotArtifactId: z.string().nullable(),
    createdAt: isoDateSchema,
  })
  .strict();
export type PageSummaryDto = z.infer<typeof pageSummarySchema>;

export const pageScreenshotSchema = z
  .object({
    viewport: z.string().min(1),
    artifactId: z.string().min(1),
  })
  .strict();
export type PageScreenshotDto = z.infer<typeof pageScreenshotSchema>;

export const pageDetailSchema = pageSummarySchema
  .extend({
    wordCount: z.number().int().min(0).nullable(),
    domNodes: z.number().int().min(0).nullable(),
    checkSummary: z.array(checkSummarySchema),
    screenshots: z.array(pageScreenshotSchema),
    domArtifactId: z.string().nullable(),
    blockedReason: z.string().max(1_000).nullable(),
  })
  .strict();
export type PageDetailDto = z.infer<typeof pageDetailSchema>;

export const boundingBoxSchema = z
  .object({
    x: z.number(),
    y: z.number(),
    width: z.number().min(0),
    height: z.number().min(0),
  })
  .strict();
export type BoundingBox = z.infer<typeof boundingBoxSchema>;

export const axeEvidenceSchema = z
  .object({
    ruleId: z.string().min(1),
    impact: z.string().nullable(),
    help: z.string().max(2_000),
    helpUrl: z.string().max(2_000),
    nodes: z.array(z.string().max(2_000)).max(25),
  })
  .strict();

export const issueEvidenceSchema = z
  .object({
    selector: z.string().max(2_000).optional(),
    snippet: z.string().max(5_000).optional(),
    boundingBox: boundingBoxSchema.optional(),
    viewport: z.string().max(100).optional(),
    screenshotArtifactId: z.string().min(1).optional(),
    request: z
      .object({
        url: z.string().max(4_000),
        method: z.string().max(20).nullable(),
        status: z.number().int().min(0).max(999).nullable(),
      })
      .strict()
      .optional(),
    axe: axeEvidenceSchema.optional(),
    relatedUrls: z.array(z.string().max(4_000)).max(50).optional(),
    metadata: z
      .record(
        z.string().max(100),
        z.union([z.string().max(4_000), z.number(), z.boolean(), z.null()]),
      )
      .optional(),
  })
  .strict();
export type IssueEvidence = z.infer<typeof issueEvidenceSchema>;

export const issueOccurrenceSchema = z
  .object({
    id: z.string().min(1),
    issueId: z.string().min(1),
    pageId: z.string().min(1),
    pageUrl: z.string().min(1),
    selector: z.string().max(2_000).nullable(),
    createdAt: isoDateSchema,
  })
  .strict();
export type IssueOccurrenceDto = z.infer<typeof issueOccurrenceSchema>;

export const issueSummarySchema = z
  .object({
    id: z.string().min(1),
    runId: z.string().min(1),
    pageId: z.string().min(1).nullable(),
    pageUrl: z.string().min(1).nullable(),
    ruleId: z.string().min(1),
    category: issueCategorySchema,
    severity: severitySchema,
    title: z.string().min(1).max(500),
    status: issueStatusSchema,
    occurrences: z.number().int().min(1),
    createdAt: isoDateSchema,
  })
  .strict();
export type IssueSummaryDto = z.infer<typeof issueSummarySchema>;

export const issueDetailSchema = issueSummarySchema
  .extend({
    description: z.string().max(5_000),
    remediation: z.string().max(5_000),
    selector: z.string().max(2_000).nullable(),
    evidence: issueEvidenceSchema,
    occurrencesDetail: z.array(issueOccurrenceSchema),
  })
  .strict();
export type IssueDetailDto = z.infer<typeof issueDetailSchema>;

export const artifactSchema = z
  .object({
    id: z.string().min(1),
    runId: z.string().min(1),
    pageId: z.string().min(1).nullable(),
    kind: artifactKindSchema,
    mimeType: z.string().min(1).max(200),
    bytes: z.number().int().min(0),
    width: z.number().int().min(0).nullable(),
    height: z.number().int().min(0).nullable(),
    createdAt: isoDateSchema,
  })
  .strict();
export type ArtifactDto = z.infer<typeof artifactSchema>;

export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

export type Paginated<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};

export function paginatedSchema<T extends z.ZodType>(itemSchema: T) {
  return z
    .object({
      items: z.array(itemSchema),
      total: z.number().int().min(0),
      limit: z.number().int().min(1).max(100),
      offset: z.number().int().min(0),
    })
    .strict();
}

export const projectSummarySchema = projectSchema
  .extend({
    runCount: z.number().int().min(0),
    lastRun: testRunSummarySchema.nullable(),
    openIssues: z.number().int().min(0),
  })
  .strict();
export type ProjectSummaryDto = z.infer<typeof projectSummarySchema>;

export const projectListSchema = paginatedSchema(projectSummarySchema);
export type ProjectListDto = z.infer<typeof projectListSchema>;

export const runListSchema = paginatedSchema(testRunSummarySchema);
export type RunListDto = z.infer<typeof runListSchema>;

export const pageListSchema = paginatedSchema(pageSummarySchema);
export type PageListDto = z.infer<typeof pageListSchema>;

export const issueListSchema = paginatedSchema(issueSummarySchema);
export type IssueListDto = z.infer<typeof issueListSchema>;

export const issueTrendPointSchema = z
  .object({
    date: z.string().min(1),
    CRITICAL: z.number().int().min(0),
    HIGH: z.number().int().min(0),
    MEDIUM: z.number().int().min(0),
    LOW: z.number().int().min(0),
    INFO: z.number().int().min(0),
  })
  .strict();
export type IssueTrendPoint = z.infer<typeof issueTrendPointSchema>;

export const dashboardStatsSchema = z
  .object({
    totals: z
      .object({
        projects: z.number().int().min(0),
        runs: z.number().int().min(0),
        pagesCrawled: z.number().int().min(0),
        openIssues: z.number().int().min(0),
        activeRuns: z.number().int().min(0),
      })
      .strict(),
    severityCounts: severityCountsSchema,
    averageScore: z.number().min(0).max(100).nullable(),
    recentRuns: z.array(testRunSummarySchema),
    issueTrend: z.array(issueTrendPointSchema),
  })
  .strict();
export type DashboardStatsDto = z.infer<typeof dashboardStatsSchema>;

export const analyticsPointSchema = z
  .object({
    ruleId: z.string().min(1),
    title: z.string().min(1),
    count: z.number().int().min(0),
  })
  .strict();

export const analyticsTopPageSchema = z
  .object({
    pageId: z.string().min(1),
    url: z.string().min(1),
    issueCount: z.number().int().min(0),
  })
  .strict();

export const analyticsSchema = z
  .object({
    range: analyticsRangeSchema,
    runs: z.number().int().min(0),
    completedRuns: z.number().int().min(0),
    completionRate: z.number().min(0).max(1),
    averageDurationMs: z.number().int().min(0).nullable(),
    severityCounts: severityCountsSchema,
    categoryCounts: z.record(issueCategorySchema, z.number().int().min(0)),
    issueTrend: z.array(issueTrendPointSchema),
    topRules: z.array(analyticsPointSchema),
    topPages: z.array(analyticsTopPageSchema),
  })
  .strict();
export type AnalyticsDto = z.infer<typeof analyticsSchema>;

export const listProjectsQuerySchema = paginationQuerySchema.extend({
  q: z.string().max(200).optional(),
  includeArchived: z.coerce.boolean().default(false),
});
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;

export const listRunsQuerySchema = paginationQuerySchema.extend({
  projectId: z.string().min(1).optional(),
  status: runStatusSchema.optional(),
});
export type ListRunsQuery = z.infer<typeof listRunsQuerySchema>;

export const listPagesQuerySchema = paginationQuerySchema.extend({
  q: z.string().max(300).optional(),
  classification: pageClassificationSchema.optional(),
  status: pageStatusSchema.optional(),
});
export type ListPagesQuery = z.infer<typeof listPagesQuerySchema>;

export const listIssuesQuerySchema = paginationQuerySchema.extend({
  severity: severitySchema.optional(),
  category: issueCategorySchema.optional(),
  status: issueStatusSchema.optional(),
  pageId: z.string().min(1).optional(),
  ruleId: z.string().min(1).optional(),
  q: z.string().max(300).optional(),
});
export type ListIssuesQuery = z.infer<typeof listIssuesQuerySchema>;

export const analyticsQuerySchema = z
  .object({
    range: analyticsRangeSchema.default('30d'),
  })
  .strict();
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
