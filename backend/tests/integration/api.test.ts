import { execSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { PrismaClient, type Prisma } from '@prisma/client';
import { Server as SocketServer } from 'socket.io';
import { io as createSocketClient, type Socket } from 'socket.io-client';
import pino from 'pino';
import type { EngineAdapter } from '../../src/engine.js';
import { RunOrchestrator } from '../../src/orchestrator.js';
import { LocalArtifactStorage } from '../../src/storage.js';
import { SocketRealtimePublisher, attachSocketGateway } from '../../src/realtime.js';
import { createApp } from '../../src/app.js';
import { loadConfig, type AppConfig } from '../../src/config.js';
import { reportDocumentSchema, type PageResult } from '@wta/contracts';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required for integration tests');

let prisma: PrismaClient;
let storageRoot: string;
let storage: LocalArtifactStorage;
let orchestrator: RunOrchestrator;
let httpServer: Server;
let io: SocketServer;
let baseUrl: string;
let appConfig: AppConfig;

const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array(1_024).fill(0x42)]);

const fakeEngine: EngineAdapter = {
  async preflightTarget(url) {
    if (/127\.0\.0\.1|10\.0\.0\.1|169\.254/.test(url)) {
      return { ok: false, code: 'PRIVATE_ADDRESS', message: 'Private targets are blocked.' };
    }
    const parsed = new URL(url);
    return {
      ok: true,
      normalizedUrl: parsed.toString(),
      origin: parsed.origin,
      host: parsed.host,
    };
  },
  async runScan(scanRequest, hooks) {
    const startedAt = new Date();
    const home: PageResult = {
      url: 'https://fixture.test/',
      finalUrl: 'https://fixture.test/',
      depth: 0,
      httpStatus: 200,
      title: 'Fixture home',
      classification: 'homepage',
      classificationConfidence: 0.9,
      status: 'CRAWLED',
      loadMs: 12,
      wordCount: 120,
      domNodes: 80,
      checkSummary: [
        { check: 'navigation', status: 'PASSED', findings: 0, durationMs: 0 },
        { check: 'links', status: 'FAILED', findings: 1, durationMs: 0 },
      ],
      screenshots: [],
      blockedReason: null,
      error: null,
      redirectChain: [],
    };

    await hooks.onEvent({
      type: 'run.started',
      runId: scanRequest.runId,
      startUrl: scanRequest.startUrl,
      at: new Date().toISOString(),
    });
    await hooks.onEvent({
      type: 'run.progress',
      runId: scanRequest.runId,
      progress: {
        phase: 'TESTING',
        percent: 50,
        pagesDiscovered: 2,
        pagesCompleted: 1,
        pagesFailed: 0,
        issuesFound: 0,
        currentUrl: home.url,
        message: null,
      },
      at: new Date().toISOString(),
    });

    const artifact = await hooks.onArtifact({
      runId: scanRequest.runId,
      pageUrl: home.url,
      kind: 'PAGE_SCREENSHOT',
      suggestedName: 'home-desktop.png',
      mimeType: 'image/png',
      data: pngBytes,
      width: 1_280,
      height: 720,
      viewport: 'desktop',
    });
    home.screenshots = [{ viewport: 'desktop', artifactId: artifact.id }];

    // Issue before page: the backend must create the page placeholder safely.
    await hooks.onIssue({
      ruleId: 'LINK_BROKEN',
      category: 'LINKS',
      severity: 'HIGH',
      title: 'Broken link',
      description: 'A link returns 404.',
      remediation: 'Fix the link.',
      pageUrl: home.url,
      selector: 'a[href="/missing"]',
      viewport: 'desktop',
      fingerprint: 'f'.repeat(32),
      evidence: { selector: 'a[href="/missing"]', screenshotArtifactId: artifact.id },
    });
    await hooks.onIssue({
      ruleId: 'LINK_BROKEN',
      category: 'LINKS',
      severity: 'HIGH',
      title: 'Broken link',
      description: 'A link returns 404.',
      remediation: 'Fix the link.',
      pageUrl: home.url,
      selector: 'a[href="/missing"]',
      viewport: 'desktop',
      fingerprint: 'f'.repeat(32),
      evidence: { selector: 'a[href="/missing"]', screenshotArtifactId: artifact.id },
    });
    await hooks.onPage(home);

    const about: PageResult = {
      ...home,
      url: 'https://fixture.test/about',
      finalUrl: 'https://fixture.test/about',
      depth: 1,
      title: 'About',
      classification: 'about',
      screenshots: [],
      checkSummary: [{ check: 'navigation', status: 'PASSED', findings: 0, durationMs: 0 }],
    };
    await hooks.onPage(about);

    // The same issue occurs on a second page. Page counts must reflect distinct
    // issues affecting each page, not only the issue's primary pageId.
    await hooks.onIssue({
      ruleId: 'LINK_BROKEN',
      category: 'LINKS',
      severity: 'HIGH',
      title: 'Broken link',
      description: 'A link returns 404.',
      remediation: 'Fix the link.',
      pageUrl: about.url,
      selector: 'a[href="/about-missing"]',
      viewport: 'desktop',
      fingerprint: 'f'.repeat(32),
      evidence: { selector: 'a[href="/about-missing"]' },
    });

    const finishedAt = new Date();
    const summary = {
      runId: scanRequest.runId,
      status: 'COMPLETED' as const,
      pagesDiscovered: 2,
      pagesCrawled: 2,
      pagesFailed: 0,
      issuesFound: 1,
      severityCounts: { CRITICAL: 0, HIGH: 1, MEDIUM: 0, LOW: 0, INFO: 0 },
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      limitsReached: [],
      error: null,
    };
    return summary;
  },
};

beforeAll(async () => {
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(import.meta.dirname, '../..'),
    env: process.env,
    stdio: 'ignore',
  });

  prisma = new PrismaClient({ datasourceUrl: databaseUrl });
  storageRoot = await mkdtemp(path.join(tmpdir(), 'wta-integration-'));
  storage = new LocalArtifactStorage(storageRoot);
  await storage.init();

  appConfig = loadConfig({
    ...process.env,
    ENABLE_WORKER: 'false',
    ALLOW_PRIVATE_TARGETS: 'false',
    STORAGE_DIR: storageRoot,
    LOG_LEVEL: 'silent',
  });
  const logger = pino({ level: 'silent' });

  httpServer = createServer();
  io = new SocketServer(httpServer, { serveClient: false });
  attachSocketGateway(io, prisma);
  const publisher = new SocketRealtimePublisher(io);
  orchestrator = new RunOrchestrator({
    prisma,
    engine: fakeEngine,
    storage,
    publisher,
    logger,
    config: { enableWorker: false, maxConcurrentRuns: 1, allowPrivateTargets: false },
  });

  const app = createApp({
    prisma,
    engine: fakeEngine,
    orchestrator,
    storage,
    publisher,
    config: appConfig,
    logger,
  });
  httpServer.on('request', app);
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const address = httpServer.address();
  if (!address || typeof address === 'string') throw new Error('Server did not bind');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await orchestrator?.stop();
  await new Promise<void>((resolve) => io.close(() => resolve()));
  await prisma?.$disconnect();
  if (storageRoot) await rm(storageRoot, { recursive: true, force: true });
});

beforeEach(async () => {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "Workspace","Project","TestRun","Page","Issue","IssueOccurrence","Artifact","Report" RESTART IDENTITY CASCADE',
  );
});

async function createProject(url = 'https://fixture.test/'): Promise<string> {
  const response = await request(baseUrl)
    .post('/api/v1/projects')
    .send({
      name: 'Integration fixture',
      url,
      authorizationConfirmed: true,
      authorizationNote: 'Automated integration test.',
    })
    .expect(201);
  return response.body.id as string;
}

async function startRun(projectId: string): Promise<string> {
  const response = await request(baseUrl)
    .post(`/api/v1/projects/${projectId}/runs`)
    .send({})
    .expect(201);
  return response.body.id as string;
}

describe('backend integration', () => {
  it('requires explicit authorization to create a project', async () => {
    const response = await request(baseUrl)
      .post('/api/v1/projects')
      .send({ name: 'No auth', url: 'https://fixture.test/' })
      .expect(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects SSRF-blocked targets', async () => {
    const response = await request(baseUrl)
      .post('/api/v1/projects')
      .send({
        name: 'Private',
        url: 'http://10.0.0.1/',
        authorizationConfirmed: true,
      })
      .expect(400);
    expect(response.body.error.code).toBe('SSRF_BLOCKED');
  });

  it('runs a queued scan and persists pages, issues, occurrences and artifacts', async () => {
    const projectId = await createProject();
    const runId = await startRun(projectId);

    const queued = await request(baseUrl).get(`/api/v1/runs/${runId}`).expect(200);
    expect(queued.body.status).toBe('QUEUED');

    await orchestrator.processNow(runId);

    const run = await request(baseUrl).get(`/api/v1/runs/${runId}`).expect(200);
    expect(run.body.status).toBe('COMPLETED');
    expect(run.body.pagesCrawled).toBe(2);
    expect(run.body.issuesTotal).toBe(1);
    expect(run.body.severityCounts.HIGH).toBe(1);
    expect(run.body.score).toBeLessThan(100);

    const pages = await request(baseUrl).get(`/api/v1/runs/${runId}/pages`).expect(200);
    expect(pages.body.total).toBe(2);
    const home = pages.body.items.find((page: Record<string, unknown>) =>
      String(page.url).endsWith('/'),
    );
    const about = pages.body.items.find(
      (page: Record<string, unknown>) => page.url === 'https://fixture.test/about',
    );
    expect(home.screenshotArtifactId).toBeTruthy();
    expect(home.issueCount).toBe(1);
    expect(about.issueCount).toBe(1);

    const pageDetail = await request(baseUrl)
      .get(`/api/v1/runs/${runId}/pages/${home.id}`)
      .expect(200);
    expect(pageDetail.body.screenshots).toHaveLength(1);

    const artifact = await request(baseUrl)
      .get(`/api/v1/artifacts/${pageDetail.body.screenshots[0].artifactId}`)
      .expect(200);
    expect(artifact.headers['content-type']).toContain('image/png');
    expect(artifact.body.length).toBeGreaterThan(1_000);

    const issues = await request(baseUrl).get(`/api/v1/runs/${runId}/issues`).expect(200);
    expect(issues.body.total).toBe(1);
    expect(issues.body.items[0].occurrences).toBe(3);

    const issueDetail = await request(baseUrl)
      .get(`/api/v1/issues/${issues.body.items[0].id}`)
      .expect(200);
    expect(issueDetail.body.occurrencesDetail).toHaveLength(2);

    const patched = await request(baseUrl)
      .patch(`/api/v1/issues/${issues.body.items[0].id}`)
      .send({ status: 'IGNORED' })
      .expect(200);
    expect(patched.body.status).toBe('IGNORED');

    const dashboard = await request(baseUrl).get('/api/v1/dashboard').expect(200);
    expect(dashboard.body.totals.runs).toBe(1);
    expect(dashboard.body.totals.pagesCrawled).toBe(2);
    expect(dashboard.body.recentRuns).toHaveLength(1);

    const reportResponse = await request(baseUrl).get(`/api/v1/runs/${runId}/report`).expect(200);
    const report = reportDocumentSchema.parse(reportResponse.body);
    expect(report.run.id).toBe(runId);
    expect(report.summary.issuesTotal).toBe(1);
    expect(report.summary.severityCounts.HIGH).toBe(1);
    expect(report.summary.categoryCounts.LINKS).toBe(1);
    expect(report.summary.checkCoverage.find((check) => check.check === 'links')?.findings).toBe(1);
    expect(report.pages).toHaveLength(2);
    expect(report.issues[0]?.occurrences).toHaveLength(2);
    expect(report.ruleCatalog.map((rule) => rule.id)).toEqual(['LINK_BROKEN']);

    const html = await request(baseUrl)
      .get(`/api/v1/runs/${runId}/report/export?format=html`)
      .expect(200);
    expect(html.headers['content-type']).toContain('text/html');
    expect(html.headers['content-disposition']).toContain('attachment');
    expect(html.text).toContain('<!doctype html>');
    expect(html.text).toContain('Fixture home');

    const csv = await request(baseUrl)
      .get(`/api/v1/runs/${runId}/report/export?format=csv`)
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.startsWith('"issueId","ruleId"')).toBe(true);
    expect(csv.text).toContain('"LINK_BROKEN"');

    const json = await request(baseUrl)
      .get(`/api/v1/runs/${runId}/report/export?format=json`)
      .expect(200);
    expect(json.headers['content-type']).toContain('application/json');
    expect(reportDocumentSchema.parse(JSON.parse(json.text)).run.id).toBe(runId);

    const reports = await prisma.report.findMany({ where: { runId } });
    expect(reports.map((entry) => entry.format).sort()).toEqual(['csv', 'html', 'json']);
    expect(new Set(reports.map((entry) => entry.artifactId)).size).toBe(3);
    const reportArtifactFilter: Prisma.ArtifactWhereInput = {
      runId,
      kind: { in: ['REPORT_HTML', 'REPORT_JSON', 'REPORT_CSV'] },
    };
    expect(await prisma.artifact.count({ where: reportArtifactFilter })).toBe(3);

    // Regeneration replaces the existing report artifact instead of duplicating it.
    await request(baseUrl).get(`/api/v1/runs/${runId}/report/export?format=html`).expect(200);
    expect(await prisma.report.count({ where: { runId } })).toBe(3);
    expect(await prisma.artifact.count({ where: reportArtifactFilter })).toBe(3);

    const analytics = await request(baseUrl).get('/api/v1/analytics?range=30d').expect(200);
    expect(analytics.body.range).toBe('30d');
    expect(analytics.body.runs).toBe(1);
    expect(analytics.body.completedRuns).toBe(1);
    expect(analytics.body.completionRate).toBe(1);
    expect(analytics.body.severityCounts.HIGH).toBe(1);
    expect(analytics.body.categoryCounts.LINKS).toBe(1);
    expect(analytics.body.topRules[0]).toMatchObject({ ruleId: 'LINK_BROKEN', count: 1 });
    expect(analytics.body.topPages).toHaveLength(2);
    expect(new Set(analytics.body.topPages.map((page: { url: string }) => page.url)).size).toBe(2);
    expect(analytics.body.issueTrend.length).toBeGreaterThanOrEqual(7);
  });

  it('returns 404 for reports and analytics of unknown runs', async () => {
    await request(baseUrl).get('/api/v1/runs/missing/report').expect(404);
    await request(baseUrl).get('/api/v1/runs/missing/report/export?format=html').expect(404);
  });

  it('cancels a queued run and rejects invalid cancellation', async () => {
    const projectId = await createProject();
    const runId = await startRun(projectId);

    const cancelled = await request(baseUrl).post(`/api/v1/runs/${runId}/cancel`).expect(200);
    expect(cancelled.body.status).toBe('CANCELLED');

    const second = await request(baseUrl).post(`/api/v1/runs/${runId}/cancel`).expect(409);
    expect(second.body.error.code).toBe('RUN_STATE_INVALID');
  });

  it('recovers runs interrupted by a server restart', async () => {
    const projectId = await createProject();
    const runId = await startRun(projectId);
    await prisma.testRun.update({
      where: { id: runId },
      data: { status: 'RUNNING', phase: 'TESTING', progress: 40 },
    });

    const recovery = new RunOrchestrator({
      prisma,
      engine: fakeEngine,
      storage,
      publisher: new SocketRealtimePublisher(io),
      logger: pino({ level: 'silent' }),
      config: { enableWorker: true, maxConcurrentRuns: 1, allowPrivateTargets: false },
    });
    await recovery.start();
    await recovery.stop();

    const recovered = await prisma.testRun.findUniqueOrThrow({ where: { id: runId } });
    expect(recovered.status).toBe('FAILED');
    expect(recovered.phase).toBe('DONE');
    expect(recovered.progress).toBe(100);
    expect(recovered.error).toContain('interrupted');
  });

  it('rate limits request storms with a contract error', async () => {
    const limited = createApp({
      prisma,
      engine: fakeEngine,
      orchestrator,
      storage,
      publisher: new SocketRealtimePublisher(io),
      config: { ...appConfig, rateLimitMax: 2, rateLimitWindowMs: 10_000 },
      logger: pino({ level: 'silent' }),
    });

    await request(limited).get('/api/v1/health').expect(200);
    await request(limited).get('/api/v1/health').expect(200);
    const response = await request(limited).get('/api/v1/health').expect(429);
    expect(response.body.error.code).toBe('RATE_LIMITED');
    expect(response.headers['retry-after']).toBeDefined();
  });

  it('emits ordered socket events for a live run', async () => {
    const projectId = await createProject();
    const runId = await startRun(projectId);

    const socket: Socket = createSocketClient(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
    });
    const events: Array<{ name: string; seq: number }> = [];
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    const names = [
      'run:status',
      'run:progress',
      'page:completed',
      'issue:created',
      'issue:updated',
      'run:log',
      'run:finished',
    ];
    for (const name of names) {
      socket.on(name, (payload: { seq: number }) => events.push({ name, seq: payload.seq }));
    }
    const ack = await new Promise<{ ok: boolean }>((resolve) => {
      socket.emit('run:subscribe', { runId }, resolve);
    });
    expect(ack.ok).toBe(true);

    await orchestrator.processNow(runId);
    await new Promise((resolve) => setTimeout(resolve, 250));
    socket.close();

    expect(events.some((event) => event.name === 'run:status')).toBe(true);
    expect(events.some((event) => event.name === 'run:progress')).toBe(true);
    expect(events.some((event) => event.name === 'page:completed')).toBe(true);
    expect(events.some((event) => event.name === 'issue:created')).toBe(true);
    expect(events.some((event) => event.name === 'run:finished')).toBe(true);
    const sequences = events.map((event) => event.seq);
    for (let index = 1; index < sequences.length; index += 1) {
      expect(sequences[index]).toBeGreaterThanOrEqual(sequences[index - 1]!);
    }
  });

  it('rejects socket subscriptions to unknown runs', async () => {
    const socket: Socket = createSocketClient(baseUrl, {
      transports: ['websocket'],
      reconnection: false,
    });
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    const ack = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
      socket.emit('run:subscribe', { runId: 'missing-run' }, resolve);
    });
    socket.close();
    expect(ack.ok).toBe(false);
  });
});
