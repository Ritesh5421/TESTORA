import { createHash } from 'node:crypto';
import type { Issue, Page, TestRun } from '@prisma/client';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import {
  EMPTY_SEVERITY_COUNTS,
  computeHealthScore,
  crawlConfigSchema,
  urlPolicySchema,
  type EngineEvent,
  type ArtifactInput,
  type IssueDraft,
  type PageResult,
  type ScanSummary,
  type Severity,
  type SeverityCounts,
  type UrlPolicy,
} from '@wta/contracts';
import type { EngineAdapter } from './engine.js';
import type { RealtimePublisher } from './realtime.js';
import type { LocalArtifactStorage } from './storage.js';
import { issueSummaryToDto, pageSummaryToDto, runDetailToDto, runSummaryToDto } from './mappers.js';

export interface OrchestratorConfig {
  enableWorker: boolean;
  maxConcurrentRuns: number;
  allowPrivateTargets: boolean;
}

export interface OrchestratorDeps {
  prisma: PrismaClient;
  engine: EngineAdapter;
  storage: LocalArtifactStorage;
  publisher: RealtimePublisher;
  logger: Logger;
  config: OrchestratorConfig;
}

function severityField(
  severity: Severity,
): keyof Pick<
  TestRun,
  'severityCritical' | 'severityHigh' | 'severityMedium' | 'severityLow' | 'severityInfo'
> {
  switch (severity) {
    case 'CRITICAL':
      return 'severityCritical';
    case 'HIGH':
      return 'severityHigh';
    case 'MEDIUM':
      return 'severityMedium';
    case 'LOW':
      return 'severityLow';
    case 'INFO':
      return 'severityInfo';
  }
}

function occurrenceKey(pageId: string, selector: string | null): string {
  return createHash('sha256')
    .update(`${pageId}\u0000${selector ?? ''}`)
    .digest('hex')
    .slice(0, 40);
}

export class RunOrchestrator {
  private readonly queue: string[] = [];
  private readonly active = new Map<string, AbortController>();
  private readonly tasks = new Map<string, Promise<void>>();
  private started = false;

  readonly prisma: PrismaClient;
  private readonly engine: EngineAdapter;
  private readonly storage: LocalArtifactStorage;
  private readonly publisher: RealtimePublisher;
  private readonly logger: Logger;
  private readonly config: OrchestratorConfig;

  constructor(deps: OrchestratorDeps) {
    this.prisma = deps.prisma;
    this.engine = deps.engine;
    this.storage = deps.storage;
    this.publisher = deps.publisher;
    this.logger = deps.logger;
    this.config = deps.config;
  }

  stats(): { enabled: boolean; activeRuns: number; queuedRuns: number } {
    return {
      enabled: this.config.enableWorker,
      activeRuns: this.active.size,
      queuedRuns: this.queue.length,
    };
  }

  async start(): Promise<void> {
    if (this.started || !this.config.enableWorker) return;
    this.started = true;

    const recovered = await this.prisma.testRun.updateMany({
      where: { status: 'RUNNING' },
      data: {
        status: 'FAILED',
        phase: 'DONE',
        progress: 100,
        finishedAt: new Date(),
        error: 'The scan was interrupted by a server restart.',
      },
    });
    if (recovered.count > 0) {
      this.logger.warn({ count: recovered.count }, 'Recovered interrupted runs');
    }

    const queued = await this.prisma.testRun.findMany({
      where: { status: 'QUEUED' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    for (const run of queued) this.enqueue(run.id);
  }

  enqueue(runId: string): void {
    if (!this.config.enableWorker) return;
    if (this.active.has(runId) || this.queue.includes(runId)) return;
    this.queue.push(runId);
    this.drain();
  }

  cancel(runId: string): boolean {
    const controller = this.active.get(runId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  async stop(): Promise<void> {
    for (const controller of this.active.values()) controller.abort();
    this.active.clear();
    this.queue.length = 0;
    await Promise.allSettled([...this.tasks.values()]);
  }

  private drain(): void {
    if (!this.config.enableWorker) return;
    while (this.active.size < this.config.maxConcurrentRuns && this.queue.length > 0) {
      const runId = this.queue.shift();
      if (!runId || this.active.has(runId)) continue;
      const controller = new AbortController();
      this.active.set(runId, controller);
      const task = this.execute(runId, controller)
        .catch((error) => {
          this.logger.error({ err: error, runId }, 'Run execution crashed');
        })
        .finally(() => {
          this.active.delete(runId);
          this.tasks.delete(runId);
          this.drain();
        });
      this.tasks.set(runId, task);
    }
  }

  private policy(): UrlPolicy {
    return urlPolicySchema.parse({
      allowPrivateTargets: this.config.allowPrivateTargets,
    });
  }

  private async execute(runId: string, controller: AbortController): Promise<void> {
    const run = await this.prisma.testRun.findUnique({
      where: { id: runId },
      include: { project: true },
    });
    if (!run || run.status !== 'QUEUED') return;

    await this.prisma.testRun.update({
      where: { id: runId },
      data: {
        status: 'RUNNING',
        phase: 'PREFLIGHT',
        startedAt: new Date(),
        progress: 1,
        error: null,
      },
    });
    await this.publishStatus(runId);

    const policy = this.policy();
    const preflight = await this.engine.preflightTarget(run.startUrl, policy);
    if (!preflight.ok) {
      await this.failRun(runId, `${preflight.code}: ${preflight.message}`);
      return;
    }

    const config = crawlConfigSchema.parse(run.config);

    const hooks = {
      onEvent: async (event: EngineEvent) => {
        await this.handleEngineEvent(runId, event);
      },
      onArtifact: async (input: ArtifactInput) => {
        const saved = await this.storage.save(input);
        const page = input.pageUrl !== null ? await this.ensurePage(runId, input.pageUrl, 0) : null;
        const artifact = await this.prisma.artifact.create({
          data: {
            runId,
            pageId: page?.id ?? null,
            kind: input.kind,
            relativePath: saved.relativePath,
            mimeType: input.mimeType,
            bytes: saved.bytes,
            width: input.width,
            height: input.height,
            viewport: input.viewport,
            sha256: saved.sha256,
          },
        });
        return {
          id: artifact.id,
          kind: input.kind,
          mimeType: input.mimeType,
          bytes: saved.bytes,
        };
      },
      onPage: async (page: PageResult) => {
        await this.persistPage(runId, page);
      },
      onIssue: async (issue: IssueDraft) => {
        const result = await this.persistIssue(runId, issue);
        this.publisher.publish(runId, result.created ? 'issue:created' : 'issue:updated', {
          runId,
          issue: issueSummaryToDto(result.issue),
        });
      },
    };

    try {
      const summary = await this.engine.runScan(
        {
          runId,
          projectId: run.projectId,
          startUrl: run.startUrl,
          config,
          policy,
          signal: controller.signal,
        },
        hooks,
      );
      await this.finishRun(runId, summary);
    } catch (error) {
      const message =
        error instanceof Error ? error.message.slice(0, 2_000) : String(error).slice(0, 2_000);
      this.logger.error({ err: error, runId }, 'Scan failed');
      await this.failRun(runId, message);
    }
  }

  private async handleEngineEvent(runId: string, event: EngineEvent): Promise<void> {
    switch (event.type) {
      case 'run.started': {
        await this.prisma.testRun.update({
          where: { id: runId },
          data: { phase: 'DISCOVERY', progress: 5 },
        });
        await this.publishStatus(runId);
        break;
      }
      case 'page.discovered': {
        await this.ensurePage(runId, event.normalizedUrl, event.depth);
        await this.prisma.testRun.update({
          where: { id: runId },
          data: { pagesDiscovered: { increment: 1 } },
        });
        break;
      }
      case 'page.started': {
        await this.ensurePage(runId, event.url, event.depth);
        break;
      }
      case 'run.progress': {
        const progress = event.progress;
        await this.prisma.testRun.update({
          where: { id: runId },
          data: {
            phase: progress.phase,
            progress: Math.round(progress.percent),
            pagesDiscovered: progress.pagesDiscovered,
            pagesCrawled: progress.pagesCompleted,
            pagesFailed: progress.pagesFailed,
            issuesTotal: progress.issuesFound,
          },
        });
        this.publisher.publish(runId, 'run:progress', {
          runId,
          progress: {
            phase: progress.phase,
            percent: progress.percent,
            pagesDiscovered: progress.pagesDiscovered,
            pagesCompleted: progress.pagesCompleted,
            pagesFailed: progress.pagesFailed,
            issuesFound: progress.issuesFound,
            currentUrl: progress.currentUrl,
            message: progress.message,
          },
          at: event.at,
        });
        await this.publishStatus(runId);
        break;
      }
      case 'run.log': {
        this.publisher.publish(runId, 'run:log', {
          runId,
          level: event.level,
          message: event.message.slice(0, 2_000),
          at: event.at,
        });
        break;
      }
      case 'run.finished': {
        break;
      }
    }
  }

  private async ensurePage(runId: string, url: string, depth: number): Promise<Page> {
    try {
      return await this.prisma.page.upsert({
        where: { runId_url: { runId, url } },
        update: {},
        create: {
          runId,
          url,
          depth,
          status: 'PENDING',
          classification: 'other',
        },
      });
    } catch (error) {
      // Prisma upserts can still race on the unique constraint when two hooks
      // run concurrently. The row exists by the time the conflict is reported.
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const existing = await this.prisma.page.findUnique({
        where: { runId_url: { runId, url } },
      });
      if (!existing) throw error;
      return existing;
    }
  }

  private async persistPage(runId: string, result: PageResult): Promise<void> {
    const existing = await this.ensurePage(runId, result.url, result.depth);
    const page = await this.prisma.page.update({
      where: { id: existing.id },
      data: {
        finalUrl: result.finalUrl,
        depth: result.depth,
        httpStatus: result.httpStatus,
        title: result.title,
        classification: result.classification,
        classificationConfidence: result.classificationConfidence,
        status: result.status,
        loadMs: result.loadMs,
        wordCount: result.wordCount,
        domNodes: result.domNodes,
        checkSummary: result.checkSummary as unknown as Prisma.InputJsonValue,
        screenshots: result.screenshots as unknown as Prisma.InputJsonValue,
        blockedReason: result.blockedReason,
        error: result.error,
      },
    });
    const issueCount = await this.countPageIssues(page.id);
    if (issueCount !== page.issueCount) {
      page.issueCount = issueCount;
      await this.prisma.page.update({ where: { id: page.id }, data: { issueCount } });
    }
    this.publisher.publish(runId, 'page:completed', {
      runId,
      page: pageSummaryToDto(page),
    });
  }

  /**
   * Counts distinct issues affecting a page. Counting occurrence rows would
   * overstate pages where one issue has several selectors, and counting only
   * Issue.pageId would miss secondary occurrences on other pages.
   */
  private async countPageIssues(pageId: string): Promise<number> {
    const rows = await this.prisma.issueOccurrence.findMany({
      where: { pageId },
      distinct: ['issueId'],
      select: { issueId: true },
    });
    return rows.length;
  }

  private async persistIssue(
    runId: string,
    draft: IssueDraft,
  ): Promise<{ issue: Issue; created: boolean }> {
    const page = await this.ensurePage(runId, draft.pageUrl, 0);
    const key = occurrenceKey(page.id, draft.selector);
    const existing = await this.prisma.issue.findUnique({
      where: { runId_fingerprint: { runId, fingerprint: draft.fingerprint } },
    });

    let issue: Issue;
    let created = false;
    if (existing) {
      issue = await this.prisma.issue.update({
        where: { id: existing.id },
        data: {
          description: draft.description,
          remediation: draft.remediation,
          evidence: draft.evidence,
          selector: draft.selector,
          pageId: existing.pageId ?? page.id,
          pageUrl: existing.pageUrl ?? draft.pageUrl,
        },
      });
    } else {
      issue = await this.prisma.issue.create({
        data: {
          runId,
          fingerprint: draft.fingerprint,
          ruleId: draft.ruleId,
          category: draft.category,
          severity: draft.severity,
          title: draft.title,
          description: draft.description,
          remediation: draft.remediation,
          selector: draft.selector,
          pageId: page.id,
          pageUrl: draft.pageUrl,
          evidence: draft.evidence,
          occurrences: 1,
        },
      });
      created = true;
      await this.prisma.testRun.update({
        where: { id: runId },
        data: {
          issuesTotal: { increment: 1 },
          [severityField(draft.severity)]: { increment: 1 },
        },
      });
    }

    await this.prisma.issueOccurrence.upsert({
      where: { issueId_dedupeKey: { issueId: issue.id, dedupeKey: key } },
      update: { count: { increment: 1 } },
      create: {
        issueId: issue.id,
        pageId: page.id,
        selector: draft.selector,
        dedupeKey: key,
        count: 1,
      },
    });

    const occurrenceSum = await this.prisma.issueOccurrence.aggregate({
      where: { issueId: issue.id },
      _sum: { count: true },
    });
    issue = await this.prisma.issue.update({
      where: { id: issue.id },
      data: { occurrences: occurrenceSum._sum.count ?? 1 },
    });

    const pageIssueCount = await this.countPageIssues(page.id);
    await this.prisma.page.update({
      where: { id: page.id },
      data: { issueCount: pageIssueCount },
    });

    return { issue, created };
  }

  private async finishRun(runId: string, summary: ScanSummary): Promise<void> {
    const [pageGroups, issueGroups, issueTotal] = await Promise.all([
      this.prisma.page.groupBy({ by: ['status'], where: { runId }, _count: true }),
      this.prisma.issue.groupBy({ by: ['severity'], where: { runId }, _count: true }),
      this.prisma.issue.count({ where: { runId } }),
    ]);

    const pagesCrawled = pageGroups.find((group) => group.status === 'CRAWLED')?._count ?? 0;
    const pagesFailed = pageGroups.find((group) => group.status === 'FAILED')?._count ?? 0;
    const severityCounts: SeverityCounts = { ...EMPTY_SEVERITY_COUNTS };
    for (const group of issueGroups) {
      severityCounts[group.severity] = group._count;
    }
    const score = computeHealthScore(pagesCrawled, severityCounts);
    const finishedAt = new Date(summary.finishedAt);

    const run = await this.prisma.testRun.update({
      where: { id: runId },
      data: {
        status: summary.status,
        phase: 'DONE',
        progress: 100,
        pagesDiscovered: Math.max(summary.pagesDiscovered, pagesCrawled + pagesFailed),
        pagesCrawled,
        pagesFailed,
        issuesTotal: issueTotal,
        severityCritical: severityCounts.CRITICAL,
        severityHigh: severityCounts.HIGH,
        severityMedium: severityCounts.MEDIUM,
        severityLow: severityCounts.LOW,
        severityInfo: severityCounts.INFO,
        score,
        error: summary.error,
        finishedAt,
      },
      include: { project: true },
    });

    this.publisher.publish(runId, 'run:status', {
      runId,
      status: run.status,
      phase: run.phase,
      progress: run.progress,
    });
    this.publisher.publish(runId, 'run:finished', {
      runId,
      status: run.status,
      score: run.score,
      pagesCrawled: run.pagesCrawled,
      pagesFailed: run.pagesFailed,
      issuesTotal: run.issuesTotal,
      severityCounts,
      finishedAt: run.finishedAt?.toISOString() ?? null,
      error: run.error,
    });
    this.logger.info(
      { runId, status: run.status, pagesCrawled, pagesFailed, issuesTotal: issueTotal },
      'Run finished',
    );
  }

  private async failRun(runId: string, message: string): Promise<void> {
    const run = await this.prisma.testRun.update({
      where: { id: runId },
      data: {
        status: 'FAILED',
        phase: 'DONE',
        progress: 100,
        error: message.slice(0, 4_000),
        finishedAt: new Date(),
      },
      include: { project: true },
    });
    this.publisher.publish(runId, 'run:status', {
      runId,
      status: 'FAILED',
      phase: 'DONE',
      progress: 100,
    });
    this.publisher.publish(runId, 'run:finished', {
      runId,
      status: 'FAILED',
      score: null,
      pagesCrawled: 0,
      pagesFailed: 0,
      issuesTotal: 0,
      severityCounts: { ...EMPTY_SEVERITY_COUNTS },
      finishedAt: run.finishedAt?.toISOString() ?? null,
      error: run.error,
    });
  }

  private async publishStatus(runId: string): Promise<void> {
    const run = await this.prisma.testRun.findUnique({ where: { id: runId } });
    if (!run) return;
    this.publisher.publish(runId, 'run:status', {
      runId,
      status: run.status,
      phase: run.phase,
      progress: run.progress,
    });
  }

  /** Used by integration tests to run one queued job deterministically. */
  async processNow(runId: string): Promise<void> {
    const controller = new AbortController();
    this.active.set(runId, controller);
    try {
      await this.execute(runId, controller);
    } finally {
      this.active.delete(runId);
    }
  }

  /** Exposed for summary mapping in tests. */
  toSummary(run: TestRun & { project: { name: string; baseUrl: string } }) {
    return runSummaryToDto(run);
  }

  toDetail(run: TestRun & { project: { name: string; baseUrl: string } }) {
    return runDetailToDto(run);
  }
}
