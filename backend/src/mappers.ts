import type {
  Artifact as PrismaArtifact,
  Issue as PrismaIssue,
  IssueOccurrence as PrismaIssueOccurrence,
  Page as PrismaPage,
  Project as PrismaProject,
  TestRun as PrismaTestRun,
} from '@prisma/client';
import {
  checkSummarySchema,
  crawlConfigSchema,
  issueEvidenceSchema,
  pageScreenshotSchema,
  type ArtifactDto,
  type IssueDetailDto,
  type IssueSummaryDto,
  type PageDetailDto,
  type PageSummaryDto,
  type ProjectDto,
  type ProjectSummaryDto,
  type TestRunDetailDto,
  type TestRunSummaryDto,
} from '@wta/contracts';
import { z } from 'zod';

type RunWithProject = PrismaTestRun & { project: Pick<PrismaProject, 'name' | 'baseUrl'> };
type IssueWithOccurrences = PrismaIssue & {
  occurrenceRows: Array<PrismaIssueOccurrence & { page: Pick<PrismaPage, 'url'> }>;
};

export function projectToDto(project: PrismaProject): ProjectDto {
  return {
    id: project.id,
    name: project.name,
    baseUrl: project.baseUrl,
    config: crawlConfigSchema.parse(project.config),
    authorizationConfirmedAt: project.authorizationConfirmedAt.toISOString(),
    authorizationNote: project.authorizationNote,
    archivedAt: project.archivedAt?.toISOString() ?? null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

export function projectSummaryToDto(args: {
  project: PrismaProject;
  runCount: number;
  lastRun: RunWithProject | null;
  openIssues: number;
}): ProjectSummaryDto {
  return {
    ...projectToDto(args.project),
    runCount: args.runCount,
    lastRun: args.lastRun ? runSummaryToDto(args.lastRun) : null,
    openIssues: args.openIssues,
  };
}

export function runSummaryToDto(run: RunWithProject): TestRunSummaryDto {
  return {
    id: run.id,
    projectId: run.projectId,
    projectName: run.project.name,
    baseUrl: run.project.baseUrl,
    status: run.status,
    phase: run.phase,
    progress: run.progress,
    startUrl: run.startUrl,
    pagesDiscovered: run.pagesDiscovered,
    pagesCrawled: run.pagesCrawled,
    pagesFailed: run.pagesFailed,
    issuesTotal: run.issuesTotal,
    score: run.score,
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    error: run.error,
    createdAt: run.createdAt.toISOString(),
  };
}

export function runDetailToDto(run: RunWithProject): TestRunDetailDto {
  return {
    ...runSummaryToDto(run),
    config: crawlConfigSchema.parse(run.config),
    severityCounts: {
      CRITICAL: run.severityCritical,
      HIGH: run.severityHigh,
      MEDIUM: run.severityMedium,
      LOW: run.severityLow,
      INFO: run.severityInfo,
    },
    durationMs:
      run.startedAt && run.finishedAt
        ? Math.max(0, run.finishedAt.getTime() - run.startedAt.getTime())
        : null,
  };
}

function screenshotsOf(page: PrismaPage): Array<{ viewport: string; artifactId: string }> {
  return z.array(pageScreenshotSchema).safeParse(page.screenshots).data ?? [];
}

export function pageSummaryToDto(page: PrismaPage): PageSummaryDto {
  const screenshots = screenshotsOf(page);
  return {
    id: page.id,
    runId: page.runId,
    url: page.url,
    finalUrl: page.finalUrl,
    httpStatus: page.httpStatus,
    title: page.title,
    classification: page.classification,
    classificationConfidence: page.classificationConfidence,
    depth: page.depth,
    loadMs: page.loadMs,
    issueCount: page.issueCount,
    status: page.status,
    screenshotArtifactId: screenshots[0]?.artifactId ?? null,
    createdAt: page.createdAt.toISOString(),
  };
}

export function pageDetailToDto(page: PrismaPage): PageDetailDto {
  return {
    ...pageSummaryToDto(page),
    wordCount: page.wordCount,
    domNodes: page.domNodes,
    checkSummary: z.array(checkSummarySchema).safeParse(page.checkSummary).data ?? [],
    screenshots: screenshotsOf(page),
    domArtifactId: page.domArtifactId,
    blockedReason: page.blockedReason,
  };
}

export function issueSummaryToDto(issue: PrismaIssue): IssueSummaryDto {
  return {
    id: issue.id,
    runId: issue.runId,
    pageId: issue.pageId,
    pageUrl: issue.pageUrl,
    ruleId: issue.ruleId,
    category: issue.category,
    severity: issue.severity,
    title: issue.title,
    status: issue.status,
    occurrences: issue.occurrences,
    createdAt: issue.createdAt.toISOString(),
  };
}

export function issueDetailToDto(issue: IssueWithOccurrences): IssueDetailDto {
  return {
    ...issueSummaryToDto(issue),
    description: issue.description,
    remediation: issue.remediation,
    selector: issue.selector,
    evidence: issueEvidenceSchema.safeParse(issue.evidence).data ?? {},
    occurrencesDetail: issue.occurrenceRows.map((occurrence) => ({
      id: occurrence.id,
      issueId: occurrence.issueId,
      pageId: occurrence.pageId,
      pageUrl: occurrence.page.url,
      selector: occurrence.selector,
      createdAt: occurrence.createdAt.toISOString(),
    })),
  };
}

export function artifactToDto(artifact: PrismaArtifact): ArtifactDto {
  return {
    id: artifact.id,
    runId: artifact.runId,
    pageId: artifact.pageId,
    kind: artifact.kind,
    mimeType: artifact.mimeType,
    bytes: artifact.bytes,
    width: artifact.width,
    height: artifact.height,
    createdAt: artifact.createdAt.toISOString(),
  };
}
