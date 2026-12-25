import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  analyticsQuerySchema,
  analyticsSchema,
  crawlConfigSchema,
  createProjectRequestSchema,
  dashboardStatsSchema,
  DEFAULT_CRAWL_CONFIG,
  healthResponseSchema,
  issueDetailResponseSchema,
  issueListSchema,
  listIssuesQuerySchema,
  listPagesQuerySchema,
  listProjectsQuerySchema,
  listRunsQuerySchema,
  pageDetailSchema,
  pageListSchema,
  preflightRequestSchema,
  preflightResponseSchema,
  projectListSchema,
  projectSchema,
  reportDocumentSchema,
  reportExportQuerySchema,
  runListSchema,
  startRunRequestSchema,
  testRunDetailSchema,
  updateIssueRequestSchema,
  updateProjectRequestSchema,
  issueSummarySchema,
  type DashboardStatsDto,
  type SeverityCounts,
  type UrlPolicy,
} from '@wta/contracts';
import type { Logger } from 'pino';
import { buildAnalytics } from './analytics.js';
import type { AppConfig } from './config.js';
import type { EngineAdapter } from './engine.js';
import { AppError, errorHandler, notFound, notFoundHandler } from './errors.js';
import { createRateLimitMiddleware } from './rateLimit.js';
import { ReportService } from './reports.js';
import {
  issueDetailToDto,
  issueSummaryToDto,
  pageDetailToDto,
  pageSummaryToDto,
  projectSummaryToDto,
  projectToDto,
  runDetailToDto,
  runSummaryToDto,
} from './mappers.js';
import type { RunOrchestrator } from './orchestrator.js';
import type { RealtimePublisher } from './realtime.js';
import type { LocalArtifactStorage } from './storage.js';

export interface AppDependencies {
  prisma: PrismaClient;
  engine: EngineAdapter;
  orchestrator: RunOrchestrator;
  storage: LocalArtifactStorage;
  publisher: RealtimePublisher;
  config: AppConfig;
  logger: Logger;
}

type Handler = (request: Request, response: Response, next: NextFunction) => Promise<unknown>;

function asyncHandler(handler: Handler) {
  return (request: Request, response: Response, next: NextFunction): void => {
    void handler(request, response, next).catch(next);
  };
}

function policyFromConfig(config: AppConfig): UrlPolicy {
  return { allowPrivateTargets: config.allowPrivateTargets, maxUrlLength: 2_048 };
}

function iso(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

function param(request: Request, name: string): string {
  const value = request.params[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw notFound('NOT_FOUND', `Missing route parameter "${name}".`);
  }
  return value;
}

async function ensureWorkspace(prisma: PrismaClient): Promise<{ id: string }> {
  const existing = await prisma.workspace.findFirst({ orderBy: { createdAt: 'asc' } });
  if (existing) return existing;
  return prisma.workspace.create({ data: { name: 'Local Workspace' } });
}

export function createApp(deps: AppDependencies): Express {
  const { prisma, engine, orchestrator, storage, publisher, config, logger } = deps;
  const app = express();
  const reports = new ReportService(prisma, storage);
  const startedAt = Date.now();

  app.disable('x-powered-by');
  app.use(
    pinoHttp({
      logger,
      genReqId: (request, response) => {
        const id = request.headers['x-request-id']?.toString() ?? randomUUID();
        response.setHeader('x-request-id', id);
        return id;
      },
    }),
  );
  app.use(
    createRateLimitMiddleware({
      max: config.rateLimitMax,
      windowMs: config.rateLimitWindowMs,
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: config.frontendOrigin, credentials: false }));
  app.use(express.json({ limit: '1mb' }));

  const router = express.Router();

  router.get(
    '/health',
    asyncHandler(async (_request, response) => {
      let database: 'up' | 'down' = 'down';
      try {
        await prisma.$queryRaw`SELECT 1`;
        database = 'up';
      } catch {
        database = 'down';
      }
      const worker = orchestrator.stats();
      const body = healthResponseSchema.parse({
        status: database === 'up' ? 'ok' : 'degraded',
        version: '0.1.0',
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1_000),
        database,
        worker,
      });
      response.status(200).json(body);
    }),
  );

  router.post(
    '/projects/preflight',
    asyncHandler(async (request, response) => {
      const body = preflightRequestSchema.parse(request.body);
      const result = await engine.preflightTarget(body.url, policyFromConfig(config));
      response.status(200).json(preflightResponseSchema.parse(result));
    }),
  );

  router.get(
    '/projects',
    asyncHandler(async (request, response) => {
      const query = listProjectsQuerySchema.parse(request.query);
      const where: Prisma.ProjectWhereInput = {
        ...(query.includeArchived ? {} : { archivedAt: null }),
        ...(query.q ? { name: { contains: query.q, mode: 'insensitive' as const } } : {}),
      };
      const [total, projects] = await Promise.all([
        prisma.project.count({ where }),
        prisma.project.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: query.offset,
          take: query.limit,
          include: { _count: { select: { runs: true } } },
        }),
      ]);
      const items = await Promise.all(
        projects.map(async (project) => {
          const [lastRun, openIssues] = await Promise.all([
            prisma.testRun.findFirst({
              where: { projectId: project.id },
              orderBy: { createdAt: 'desc' },
              include: { project: true },
            }),
            prisma.issue.count({ where: { status: 'OPEN', run: { projectId: project.id } } }),
          ]);
          return projectSummaryToDto({
            project,
            runCount: project._count.runs,
            lastRun,
            openIssues,
          });
        }),
      );
      response.status(200).json(
        projectListSchema.parse({
          items,
          total,
          limit: query.limit,
          offset: query.offset,
        }),
      );
    }),
  );

  router.post(
    '/projects',
    asyncHandler(async (request, response) => {
      const body = createProjectRequestSchema.parse(request.body);
      const policy = policyFromConfig(config);
      const preflight = await engine.preflightTarget(body.url, policy);
      if (!preflight.ok) {
        throw new AppError('SSRF_BLOCKED', 400, preflight.message, preflight);
      }

      const workspace = await ensureWorkspace(prisma);
      const project = await prisma.project.create({
        data: {
          workspaceId: workspace.id,
          name: body.name,
          baseUrl: preflight.normalizedUrl,
          config: body.config ?? DEFAULT_CRAWL_CONFIG,
          authorizationConfirmedAt: new Date(),
          authorizationNote: body.authorizationNote?.trim() || null,
        },
      });
      response.status(201).json(projectSchema.parse(projectToDto(project)));
    }),
  );

  router.get(
    '/projects/:projectId',
    asyncHandler(async (request, response) => {
      const project = await prisma.project.findUnique({
        where: { id: param(request, 'projectId') },
      });
      if (!project) throw notFound('PROJECT_NOT_FOUND', 'Project not found.');
      response.status(200).json(projectSchema.parse(projectToDto(project)));
    }),
  );

  router.patch(
    '/projects/:projectId',
    asyncHandler(async (request, response) => {
      const body = updateProjectRequestSchema.parse(request.body);
      const existing = await prisma.project.findUnique({
        where: { id: param(request, 'projectId') },
      });
      if (!existing) throw notFound('PROJECT_NOT_FOUND', 'Project not found.');

      const project = await prisma.project.update({
        where: { id: existing.id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.config !== undefined ? { config: body.config } : {}),
          ...(body.archived !== undefined ? { archivedAt: body.archived ? new Date() : null } : {}),
        },
      });
      response.status(200).json(projectSchema.parse(projectToDto(project)));
    }),
  );

  router.get(
    '/projects/:projectId/runs',
    asyncHandler(async (request, response) => {
      const project = await prisma.project.findUnique({
        where: { id: param(request, 'projectId') },
        select: { id: true },
      });
      if (!project) throw notFound('PROJECT_NOT_FOUND', 'Project not found.');
      const query = listRunsQuerySchema.parse(request.query);
      const where: Prisma.TestRunWhereInput = { projectId: project.id };
      const [total, runs] = await Promise.all([
        prisma.testRun.count({ where }),
        prisma.testRun.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: query.offset,
          take: query.limit,
          include: { project: true },
        }),
      ]);
      response.status(200).json(
        runListSchema.parse({
          items: runs.map(runSummaryToDto),
          total,
          limit: query.limit,
          offset: query.offset,
        }),
      );
    }),
  );

  router.post(
    '/projects/:projectId/runs',
    asyncHandler(async (request, response) => {
      const body = startRunRequestSchema.parse(request.body ?? {});
      const project = await prisma.project.findUnique({
        where: { id: param(request, 'projectId') },
      });
      if (!project) throw notFound('PROJECT_NOT_FOUND', 'Project not found.');
      if (project.archivedAt) {
        throw new AppError('RUN_CONFLICT', 409, 'Cannot start a run for an archived project.');
      }

      const preflight = await engine.preflightTarget(project.baseUrl, policyFromConfig(config));
      if (!preflight.ok) {
        throw new AppError('SSRF_BLOCKED', 400, preflight.message, preflight);
      }

      const run = await prisma.testRun.create({
        data: {
          projectId: project.id,
          startUrl: preflight.normalizedUrl,
          config: crawlConfigSchema.parse(body.config ?? project.config),
          status: 'QUEUED',
          phase: 'PREFLIGHT',
        },
        include: { project: true },
      });
      response.status(201).json(runSummaryToDto(run));
      orchestrator.enqueue(run.id);
    }),
  );

  router.get(
    '/runs',
    asyncHandler(async (request, response) => {
      const query = listRunsQuerySchema.parse(request.query);
      const where: Prisma.TestRunWhereInput = {
        ...(query.projectId ? { projectId: query.projectId } : {}),
        ...(query.status ? { status: query.status } : {}),
      };
      const [total, runs] = await Promise.all([
        prisma.testRun.count({ where }),
        prisma.testRun.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: query.offset,
          take: query.limit,
          include: { project: true },
        }),
      ]);
      response.status(200).json(
        runListSchema.parse({
          items: runs.map(runSummaryToDto),
          total,
          limit: query.limit,
          offset: query.offset,
        }),
      );
    }),
  );

  router.get(
    '/runs/:runId',
    asyncHandler(async (request, response) => {
      const run = await prisma.testRun.findUnique({
        where: { id: param(request, 'runId') },
        include: { project: true },
      });
      if (!run) throw notFound('RUN_NOT_FOUND', 'Run not found.');
      response.status(200).json(testRunDetailSchema.parse(runDetailToDto(run)));
    }),
  );

  router.post(
    '/runs/:runId/cancel',
    asyncHandler(async (request, response) => {
      const run = await prisma.testRun.findUnique({
        where: { id: param(request, 'runId') },
        include: { project: true },
      });
      if (!run) throw notFound('RUN_NOT_FOUND', 'Run not found.');
      if (!['QUEUED', 'RUNNING'].includes(run.status)) {
        throw new AppError('RUN_STATE_INVALID', 409, `Cannot cancel a ${run.status} run.`);
      }

      if (run.status === 'QUEUED') {
        const cancelled = await prisma.testRun.update({
          where: { id: run.id },
          data: {
            status: 'CANCELLED',
            phase: 'DONE',
            progress: 100,
            finishedAt: new Date(),
          },
          include: { project: true },
        });
        publisher.publish(run.id, 'run:status', {
          runId: run.id,
          status: 'CANCELLED',
          phase: 'DONE',
          progress: 100,
        });
        publisher.publish(run.id, 'run:finished', {
          runId: run.id,
          status: 'CANCELLED',
          score: cancelled.score,
          pagesCrawled: cancelled.pagesCrawled,
          pagesFailed: cancelled.pagesFailed,
          issuesTotal: cancelled.issuesTotal,
          severityCounts: {
            CRITICAL: cancelled.severityCritical,
            HIGH: cancelled.severityHigh,
            MEDIUM: cancelled.severityMedium,
            LOW: cancelled.severityLow,
            INFO: cancelled.severityInfo,
          },
          finishedAt: iso(cancelled.finishedAt),
          error: cancelled.error,
        });
        response.status(200).json(runSummaryToDto(cancelled));
        return;
      }

      orchestrator.cancel(run.id);
      response.status(202).json(runSummaryToDto(run));
    }),
  );

  router.get(
    '/runs/:runId/report',
    asyncHandler(async (request, response) => {
      const runId = param(request, 'runId');
      const run = await prisma.testRun.findUnique({ where: { id: runId }, select: { id: true } });
      if (!run) throw notFound('RUN_NOT_FOUND', 'Run not found.');
      const document = await reports.build(runId);
      response.setHeader('Cache-Control', 'no-store');
      response.status(200).json(reportDocumentSchema.parse(document));
    }),
  );

  router.get(
    '/runs/:runId/report/export',
    asyncHandler(async (request, response) => {
      const runId = param(request, 'runId');
      const query = reportExportQuerySchema.parse(request.query);
      const run = await prisma.testRun.findUnique({ where: { id: runId }, select: { id: true } });
      if (!run) throw notFound('RUN_NOT_FOUND', 'Run not found.');
      const exported = await reports.export(runId, query.format);
      response.setHeader('Content-Type', exported.artifact.mimeType);
      response.setHeader(
        'Content-Disposition',
        `attachment; filename="report-${runId}.${query.format}"`,
      );
      response.setHeader('Cache-Control', 'no-store');
      response.status(200).send(exported.data);
    }),
  );

  router.get(
    '/runs/:runId/pages',
    asyncHandler(async (request, response) => {
      const run = await prisma.testRun.findUnique({
        where: { id: param(request, 'runId') },
        select: { id: true },
      });
      if (!run) throw notFound('RUN_NOT_FOUND', 'Run not found.');
      const query = listPagesQuerySchema.parse(request.query);
      const where: Prisma.PageWhereInput = {
        runId: run.id,
        ...(query.classification ? { classification: query.classification } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.q ? { url: { contains: query.q, mode: 'insensitive' as const } } : {}),
      };
      const [total, pages] = await Promise.all([
        prisma.page.count({ where }),
        prisma.page.findMany({
          where,
          orderBy: [{ depth: 'asc' }, { createdAt: 'asc' }],
          skip: query.offset,
          take: query.limit,
        }),
      ]);
      response.status(200).json(
        pageListSchema.parse({
          items: pages.map(pageSummaryToDto),
          total,
          limit: query.limit,
          offset: query.offset,
        }),
      );
    }),
  );

  router.get(
    '/runs/:runId/pages/:pageId',
    asyncHandler(async (request, response) => {
      const page = await prisma.page.findFirst({
        where: { id: param(request, 'pageId'), runId: param(request, 'runId') },
      });
      if (!page) throw notFound('PAGE_NOT_FOUND', 'Page not found.');
      response.status(200).json(pageDetailSchema.parse(pageDetailToDto(page)));
    }),
  );

  router.get(
    '/runs/:runId/issues',
    asyncHandler(async (request, response) => {
      const run = await prisma.testRun.findUnique({
        where: { id: param(request, 'runId') },
        select: { id: true },
      });
      if (!run) throw notFound('RUN_NOT_FOUND', 'Run not found.');
      const query = listIssuesQuerySchema.parse(request.query);
      const where: Prisma.IssueWhereInput = {
        runId: run.id,
        ...(query.severity ? { severity: query.severity } : {}),
        ...(query.category ? { category: query.category } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.pageId ? { pageId: query.pageId } : {}),
        ...(query.ruleId ? { ruleId: query.ruleId } : {}),
        ...(query.q
          ? {
              OR: [
                { title: { contains: query.q, mode: 'insensitive' as const } },
                { description: { contains: query.q, mode: 'insensitive' as const } },
                { pageUrl: { contains: query.q, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };
      const [total, issues] = await Promise.all([
        prisma.issue.count({ where }),
        prisma.issue.findMany({
          where,
          orderBy: [{ severity: 'asc' }, { createdAt: 'asc' }],
          skip: query.offset,
          take: query.limit,
        }),
      ]);
      response.status(200).json(
        issueListSchema.parse({
          items: issues.map(issueSummaryToDto),
          total,
          limit: query.limit,
          offset: query.offset,
        }),
      );
    }),
  );

  router.get(
    '/issues/:issueId',
    asyncHandler(async (request, response) => {
      const issue = await prisma.issue.findUnique({
        where: { id: param(request, 'issueId') },
        include: {
          occurrenceRows: {
            include: { page: { select: { url: true } } },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
      if (!issue) throw notFound('ISSUE_NOT_FOUND', 'Issue not found.');
      response.status(200).json(issueDetailResponseSchema.parse(issueDetailToDto(issue)));
    }),
  );

  router.patch(
    '/issues/:issueId',
    asyncHandler(async (request, response) => {
      const body = updateIssueRequestSchema.parse(request.body);
      const existing = await prisma.issue.findUnique({ where: { id: param(request, 'issueId') } });
      if (!existing) throw notFound('ISSUE_NOT_FOUND', 'Issue not found.');
      const issue = await prisma.issue.update({
        where: { id: existing.id },
        data: { status: body.status },
        include: {
          occurrenceRows: {
            include: { page: { select: { url: true } } },
            orderBy: { createdAt: 'asc' },
          },
        },
      });
      response.status(200).json(issueDetailResponseSchema.parse(issueDetailToDto(issue)));
      publisher.publish(issue.runId, 'issue:updated', {
        runId: issue.runId,
        issue: issueSummarySchema.parse(issueSummaryToDto(issue)),
      });
    }),
  );

  router.get(
    '/artifacts/:artifactId',
    asyncHandler(async (request, response) => {
      const artifact = await prisma.artifact.findUnique({
        where: { id: param(request, 'artifactId') },
      });
      if (!artifact) throw notFound('ARTIFACT_NOT_FOUND', 'Artifact not found.');
      const data = await storage.read(artifact.relativePath);
      response.setHeader('Content-Type', artifact.mimeType);
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader(
        'Content-Disposition',
        `${artifact.mimeType.startsWith('image/') ? 'inline' : 'attachment'}; filename="${artifact.id}"`,
      );
      response.status(200).send(data);
    }),
  );

  router.get(
    '/analytics',
    asyncHandler(async (request, response) => {
      const query = analyticsQuerySchema.parse(request.query);
      const analytics = await buildAnalytics(prisma, query.range);
      response.status(200).json(analyticsSchema.parse(analytics));
    }),
  );

  router.get(
    '/dashboard',
    asyncHandler(async (_request, response) => {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setUTCHours(0, 0, 0, 0);
      sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 6);

      const [
        projects,
        runs,
        pages,
        openIssues,
        activeRuns,
        severityGroups,
        averageScore,
        recentRuns,
        trendIssues,
      ] = await Promise.all([
        prisma.project.count({ where: { archivedAt: null } }),
        prisma.testRun.count(),
        prisma.testRun.aggregate({ _sum: { pagesCrawled: true } }),
        prisma.issue.count({ where: { status: 'OPEN' } }),
        prisma.testRun.count({ where: { status: { in: ['QUEUED', 'RUNNING'] } } }),
        prisma.issue.groupBy({
          by: ['severity'],
          where: { status: 'OPEN' },
          _count: true,
        }),
        prisma.testRun.aggregate({
          _avg: { score: true },
          where: { status: 'COMPLETED' },
        }),
        prisma.testRun.findMany({
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: { project: true },
        }),
        prisma.issue.findMany({
          where: { createdAt: { gte: sevenDaysAgo } },
          select: { createdAt: true, severity: true },
        }),
      ]);

      const severityCounts: SeverityCounts = {
        CRITICAL: 0,
        HIGH: 0,
        MEDIUM: 0,
        LOW: 0,
        INFO: 0,
      };
      for (const group of severityGroups) severityCounts[group.severity] = group._count;

      const buckets = new Map<string, SeverityCounts>();
      for (let index = 0; index < 7; index += 1) {
        const date = new Date(sevenDaysAgo);
        date.setUTCDate(sevenDaysAgo.getUTCDate() + index);
        buckets.set(date.toISOString().slice(0, 10), {
          CRITICAL: 0,
          HIGH: 0,
          MEDIUM: 0,
          LOW: 0,
          INFO: 0,
        });
      }
      for (const issue of trendIssues) {
        const key = issue.createdAt.toISOString().slice(0, 10);
        const bucket = buckets.get(key);
        if (bucket) bucket[issue.severity] += 1;
      }

      const body: DashboardStatsDto = {
        totals: {
          projects,
          runs,
          pagesCrawled: pages._sum.pagesCrawled ?? 0,
          openIssues,
          activeRuns,
        },
        severityCounts,
        averageScore: averageScore._avg.score === null ? null : Number(averageScore._avg.score),
        recentRuns: recentRuns.map(runSummaryToDto),
        issueTrend: [...buckets.entries()].map(([date, counts]) => ({ date, ...counts })),
      };
      response.status(200).json(dashboardStatsSchema.parse(body));
    }),
  );

  app.use('/api/v1', router);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
