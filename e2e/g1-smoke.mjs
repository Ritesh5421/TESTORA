#!/usr/bin/env node
/**
 * PM-owned G1 walking-skeleton check.
 *
 * Prerequisites:
 *   - PostgreSQL is running (`npm run db:up`)
 *   - backend is running on 127.0.0.1:4000 with ALLOW_PRIVATE_TARGETS=true
 *   - fixture site is running on 127.0.0.1:5050 (`npm run fixture:serve`)
 *
 * Verifies the real stack end to end: authorized project -> preflight ->
 * queued run -> engine crawl -> persisted pages/issues -> screenshot artifact
 * -> live Socket.IO events with monotonic seq.
 *
 * This script intentionally uses real HTTP and the real database. It is not a
 * substitute for the full Playwright E2E suite.
 */
import { io } from 'socket.io-client';

const API = process.env.WTA_API_URL ?? 'http://127.0.0.1:4000/api/v1';
const FIXTURE = process.env.WTA_FIXTURE_URL ?? 'http://127.0.0.1:5050/';
const RUN_TIMEOUT_MS = Number(process.env.WTA_G1_TIMEOUT_MS ?? 180_000);

function fail(message, details) {
  console.error(`\nG1 FAIL: ${message}`);
  if (details !== undefined) console.error(JSON.stringify(details, null, 2));
  process.exit(1);
}

function log(message) {
  console.log(`[g1] ${message}`);
}

async function request(path, init = {}) {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = text;
  }
  if (!response.ok) {
    fail(`${init.method ?? 'GET'} ${path} returned ${response.status}`, body);
  }
  return { status: response.status, body, response };
}

async function waitForRun(runId, socketState) {
  const deadline = Date.now() + RUN_TIMEOUT_MS;
  let last;
  while (Date.now() < deadline) {
    const { body } = await request(`/runs/${runId}`);
    last = body;
    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(body.status)) return body;
    await new Promise((resolve) => setTimeout(resolve, 750));
  }
  fail(`run did not finish within ${RUN_TIMEOUT_MS}ms`, {
    lastStatus: last?.status,
    lastPhase: last?.phase,
    socketEvents: socketState.events.slice(-10),
  });
}

function connectSocket(runId) {
  const state = { events: [], errors: [], finished: false, seqs: [] };
  const url = new URL(API);
  const socket = io(url.origin, { transports: ['websocket'], reconnection: false });

  socket.on('connect', () => {
    socket.emit('run:subscribe', { runId }, (ack) => {
      if (!ack?.ok) state.errors.push(`subscribe rejected: ${ack?.error ?? 'unknown'}`);
    });
  });
  socket.on('connect_error', (error) => state.errors.push(`connect_error: ${error.message}`));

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
    socket.on(name, (payload) => {
      state.events.push(name);
      if (typeof payload?.seq === 'number') state.seqs.push(payload.seq);
      if (name === 'run:finished') state.finished = true;
    });
  }

  return { socket, state };
}

async function main() {
  log(`API: ${API}`);
  log(`Fixture: ${FIXTURE}`);

  const health = await request('/health');
  if (health.body?.database !== 'up') fail('database is not up', health.body);
  const worker = health.body?.worker;
  if (!worker?.enabled) fail('worker is not enabled', health.body);
  log(`health ok (db up, worker enabled, queued=${worker.queuedRuns})`);

  try {
    const fixture = await fetch(FIXTURE);
    if (!fixture.ok) fail(`fixture returned ${fixture.status}`);
  } catch (error) {
    fail(`fixture is not reachable: ${error.message}`);
  }

  const preflight = await request('/projects/preflight', {
    method: 'POST',
    body: JSON.stringify({ url: FIXTURE }),
  });
  if (!preflight.body?.ok) fail('preflight rejected the local fixture', preflight.body);
  log(`preflight ok (${preflight.body.normalizedUrl})`);

  const projectName = `G1 smoke ${new Date().toISOString()}`;
  const created = await request('/projects', {
    method: 'POST',
    body: JSON.stringify({
      name: projectName,
      url: FIXTURE,
      authorizationConfirmed: true,
      authorizationNote: 'Automated G1 integration check against the project fixture site.',
      config: {
        maxPages: 6,
        maxDepth: 1,
        concurrency: 1,
        requestDelayMs: 0,
        settleMs: 250,
        pageTimeoutMs: 15_000,
        navigationTimeoutMs: 15_000,
        maxRunDurationMs: 120_000,
        respectRobotsTxt: true,
        viewports: [{ name: 'desktop', width: 1280, height: 720 }],
        checks: {
          navigation: true,
          links: true,
          images: true,
          console: true,
          accessibility: false,
          forms: false,
          layout: false,
          seo: false,
          security: false,
          performance: false,
          content: false,
        },
      },
    }),
  });
  const project = created.body;
  if (!project?.id) fail('project creation did not return an id', created.body);
  log(`project created: ${project.id}`);

  const started = await request(`/projects/${project.id}/runs`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  const run = started.body;
  if (!run?.id) fail('run start did not return an id', started.body);
  log(`run queued: ${run.id}`);

  const { socket, state } = connectSocket(run.id);

  let final;
  try {
    final = await waitForRun(run.id, state);
  } finally {
    socket.close();
  }

  log(
    `run finished: ${final.status} pages=${final.pagesCrawled}/${final.pagesDiscovered} issues=${final.issuesTotal}`,
  );
  if (final.status !== 'COMPLETED') fail(`expected COMPLETED, got ${final.status}`, final);
  if ((final.pagesDiscovered ?? 0) < 3) fail('expected at least 3 discovered pages', final);
  if ((final.pagesCrawled ?? 0) < 3) fail('expected at least 3 crawled pages', final);
  if ((final.issuesTotal ?? 0) < 1) fail('expected at least 1 persisted issue', final);

  const pages = await request(`/runs/${run.id}/pages?limit=100`);
  const pageItems = pages.body?.items ?? [];
  if (pageItems.length < 3) fail('page list returned fewer than 3 persisted pages', pages.body);

  const issues = await request(`/runs/${run.id}/issues?limit=100`);
  const issueItems = issues.body?.items ?? [];
  if (issueItems.length < 1) fail('issue list returned no persisted issues', issues.body);

  const pageWithScreenshot = pageItems.find((page) => page.screenshotArtifactId);
  if (!pageWithScreenshot) fail('no page has a screenshot artifact id', pageItems);
  const pageDetail = await request(`/runs/${run.id}/pages/${pageWithScreenshot.id}`);
  const screenshots = pageDetail.body?.screenshots ?? [];
  if (screenshots.length < 1) fail('page detail has no screenshots', pageDetail.body);

  const artifact = await fetch(`${API}/artifacts/${screenshots[0].artifactId}`, {
    headers: { accept: 'image/png,image/*' },
  });
  if (!artifact.ok) fail(`artifact download returned ${artifact.status}`);
  const contentType = artifact.headers.get('content-type') ?? '';
  if (!contentType.startsWith('image/')) fail(`artifact content-type is ${contentType}`);
  const bytes = new Uint8Array(await artifact.arrayBuffer());
  if (bytes.byteLength < 1_000)
    fail(`screenshot artifact is suspiciously small (${bytes.byteLength})`);
  log(`screenshot artifact ok (${contentType}, ${bytes.byteLength} bytes)`);

  if (state.errors.length > 0) fail('socket errors', state.errors);
  if (!state.finished) fail('run:finished socket event was not received', state.events);
  for (const required of ['run:status', 'run:progress', 'page:completed']) {
    if (!state.events.includes(required)) fail(`missing socket event ${required}`, state.events);
  }
  for (let index = 1; index < state.seqs.length; index += 1) {
    if (state.seqs[index] < state.seqs[index - 1]) {
      fail('socket seq decreased', state.seqs);
    }
  }
  log(
    `socket ok (${state.events.length} events: ${[...new Set(state.events)].join(', ')}, seq monotonic)`,
  );

  console.log(
    JSON.stringify(
      {
        ok: true,
        projectId: project.id,
        runId: run.id,
        status: final.status,
        pagesDiscovered: final.pagesDiscovered,
        pagesCrawled: final.pagesCrawled,
        issuesTotal: final.issuesTotal,
        severityCounts: final.severityCounts,
        screenshotBytes: bytes.byteLength,
        socketEvents: state.events.length,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => fail(error.stack ?? error.message));
