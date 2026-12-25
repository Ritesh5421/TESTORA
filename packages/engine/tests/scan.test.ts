import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  crawlConfigSchema,
  urlPolicySchema,
  type CrawlConfig,
  type EngineHooks,
  type IssueDraft,
  type PageResult,
} from '@wta/contracts';
import { runScan } from '../src/scan.js';

let server: Server;
let baseUrl: string;

const pages = {
  '/': `<!doctype html><html lang="en"><head><title>Home</title>
    <style>
      .tiny { width: 10px; height: 10px; }
      .zero { width: 0; height: 0; padding: 0; border: 0; overflow: hidden; }
      .wide { width: 2000px; height: 20px; }
      .offscreen { position: absolute; left: -2000px; }
      .overlap-wrap { position: relative; width: 180px; height: 40px; }
      .overlap-a, .overlap-b { position: absolute; left: 0; top: 0; width: 100px; height: 32px; }
      .overlap-b { left: 20px; }
    </style>
  </head><body>
    <h1>Home</h1>
    <h1>Second heading</h1>
    <p>Lorem ipsum dolor sit amet. Under construction.</p>
    <a href="/a">Healthy</a>
    <a href="/dup">Duplicate title</a>
    <a href="/a#missing-anchor">Missing anchor</a>
    <a href="#missing-local">Missing local anchor</a>
    <a href="/broken">Broken</a>
    <a href="/private">Private</a>
    <a href="/loop-a">Loop</a>
    <a href="/redirect">Redirect</a>
    <a href="#">Placeholder</a>
    <img src="/missing.png" alt="">
    <input id="unlabeled" type="text">
    <input type="password" name="password">
    <div id="duplicate">One</div><div id="duplicate">Two</div>
    <form action="http://example.test/collect" method="post">
      <input type="text" name="name" required>
      <select><option>No name</option></select>
      <button type="button">Not a submit</button>
    </form>
    <div class="wide">Wide content</div>
    <button class="tiny">x</button>
    <button class="zero">z</button>
    <button class="offscreen">Offscreen</button>
    <div class="overlap-wrap"><button class="overlap-a">Overlapping A</button><button class="overlap-b">Overlapping B</button></div>
    <button></button>
    <script src="/missing.js"></script>
    <script>console.error('fixture console error'); setTimeout(function(){ throw new Error('fixture exception'); }, 10);</script>
  </body></html>`,
  '/a': `<!doctype html><html lang="en"><head><title>Healthy A</title></head><body><h1>A</h1><p>Healthy page content.</p></body></html>`,
  '/dup': `<!doctype html><html lang="en"><head><title>Home</title></head><body><h1>Duplicate title</h1><p>Duplicate title page content.</p></body></html>`,
};

function html(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><title>${title}</title></head><body>${body}</body></html>`;
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    if (pathname === '/robots.txt') {
      response.writeHead(200, { 'content-type': 'text/plain' });
      response.end('User-agent: *\nDisallow: /private\n');
      return;
    }
    if (pathname === '/redirect') {
      response.writeHead(302, { location: '/a' });
      response.end();
      return;
    }
    if (pathname === '/loop-a') {
      response.writeHead(302, { location: '/loop-b' });
      response.end();
      return;
    }
    if (pathname === '/loop-b') {
      response.writeHead(302, { location: '/loop-a' });
      response.end();
      return;
    }
    if (pathname === '/broken' || pathname === '/missing.png' || pathname === '/private') {
      response.writeHead(404, { 'content-type': 'text/html' });
      response.end(html('Not found', '<h1>Not found</h1>'));
      return;
    }
    const body = pages[pathname as keyof typeof pages];
    if (body) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(body);
      return;
    }
    response.writeHead(404, { 'content-type': 'text/html' });
    response.end(html('Not found', '<h1>Not found</h1>'));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind');
  baseUrl = `http://127.0.0.1:${address.port}/`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const testPolicy = urlPolicySchema.parse({ allowPrivateTargets: true });

function config(overrides: Record<string, unknown> = {}): CrawlConfig {
  return crawlConfigSchema.parse({
    maxPages: 10,
    maxDepth: 1,
    concurrency: 1,
    requestDelayMs: 0,
    settleMs: 300,
    pageTimeoutMs: 8_000,
    navigationTimeoutMs: 8_000,
    maxRunDurationMs: 90_000,
    respectRobotsTxt: true,
    scrollToLoadLazyContent: false,
    captureScreenshots: true,
    viewports: [{ name: 'desktop', width: 1_000, height: 700 }],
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
    ...overrides,
  });
}

interface Recorded {
  events: string[];
  pages: PageResult[];
  issues: IssueDraft[];
  artifacts: Array<{ id: string; kind: string; bytes: number; viewport: string | null }>;
  order: string[];
  eventConcurrency: number;
  maxEventConcurrency: number;
}

function recordingHooks(recorded: Recorded): EngineHooks {
  return {
    async onEvent(event) {
      recorded.eventConcurrency += 1;
      recorded.maxEventConcurrency = Math.max(
        recorded.maxEventConcurrency,
        recorded.eventConcurrency,
      );
      recorded.events.push(event.type);
      // Yield to expose any missing backpressure between event hooks.
      await new Promise((resolve) => setTimeout(resolve, 0));
      recorded.eventConcurrency -= 1;
    },
    async onArtifact(input) {
      const id = `artifact-${recorded.artifacts.length + 1}`;
      recorded.artifacts.push({
        id,
        kind: input.kind,
        bytes: input.data.byteLength,
        viewport: input.viewport,
      });
      recorded.order.push(`artifact:${input.pageUrl ?? ''}`);
      return { id, kind: input.kind, mimeType: input.mimeType, bytes: input.data.byteLength };
    },
    async onPage(page) {
      recorded.pages.push(page);
      recorded.order.push(`page:${page.url}`);
    },
    async onIssue(issue) {
      recorded.issues.push(issue);
    },
  };
}

async function scan(
  overrides: Record<string, unknown> = {},
  signal = new AbortController().signal,
) {
  const recorded: Recorded = {
    events: [],
    pages: [],
    issues: [],
    artifacts: [],
    order: [],
    eventConcurrency: 0,
    maxEventConcurrency: 0,
  };
  const summary = await runScan(
    {
      runId: `run-${Math.random().toString(36).slice(2)}`,
      projectId: 'project-1',
      startUrl: baseUrl,
      config: config(overrides),
      policy: testPolicy,
      signal,
    },
    recordingHooks(recorded),
  );
  return { summary, recorded };
}

describe('runScan', () => {
  it('crawls pages, respects robots, captures evidence and reports core issues', async () => {
    const { summary, recorded } = await scan();

    expect(summary.status).toBe('COMPLETED');
    expect(recorded.maxEventConcurrency).toBe(1);
    expect(summary.pagesDiscovered).toBeGreaterThanOrEqual(4);
    expect(summary.pagesCrawled).toBeGreaterThanOrEqual(3);

    const home = recorded.pages.find((page) => page.url === baseUrl);
    const broken = recorded.pages.find((page) => page.url === `${baseUrl}broken`);
    const blocked = recorded.pages.find((page) => page.url === `${baseUrl}private`);

    expect(home?.classification).toBe('homepage');
    expect(home?.screenshots.length).toBe(1);
    expect(broken?.httpStatus).toBe(404);
    expect(blocked?.status).toBe('BLOCKED');
    expect(blocked?.blockedReason).toContain('robots');

    const ruleIds = new Set(recorded.issues.map((issue) => issue.ruleId));
    expect(ruleIds).toContain('LINK_BROKEN');
    expect(ruleIds).toContain('NAV_HTTP_ERROR');
    expect(ruleIds).toContain('IMAGE_BROKEN');
    expect(ruleIds).toContain('CONSOLE_ERROR');
    expect(ruleIds).toContain('PAGE_EXCEPTION');
    expect(ruleIds).toContain('LINK_REDIRECT_LOOP');
    expect(ruleIds).toContain('CRAWL_ROBOTS_BLOCKED');

    expect(recorded.artifacts.length).toBeGreaterThanOrEqual(3);
    expect(recorded.artifacts.every((artifact) => artifact.bytes > 500)).toBe(true);
    expect(recorded.issues.every((issue) => issue.fingerprint.length === 32)).toBe(true);

    const firstPageIndex = recorded.order.findIndex((entry) => entry.startsWith('page:'));
    const lastArtifactIndex = recorded.order
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry }) => entry.startsWith('artifact:'))
      .at(-1)?.index;
    expect(lastArtifactIndex).toBeDefined();
    expect(lastArtifactIndex!).toBeLessThan(firstPageIndex);
  }, 90_000);

  it('runs the Phase 2 accessibility, form, layout, SEO, security and content checks', async () => {
    const { summary, recorded } = await scan({
      maxPages: 5,
      maxDepth: 1,
      captureScreenshots: false,
      viewports: [
        { name: 'desktop', width: 1_000, height: 700 },
        { name: 'mobile', width: 390, height: 844 },
      ],
      checks: {
        navigation: true,
        links: true,
        images: true,
        console: true,
        accessibility: true,
        forms: true,
        layout: true,
        seo: true,
        security: true,
        performance: true,
        content: true,
      },
    });

    expect(summary.status).toBe('COMPLETED');
    const ruleIds = new Set(recorded.issues.map((issue) => issue.ruleId));
    for (const ruleId of [
      'A11Y_VIOLATION',
      'FORM_CONTROL_NO_NAME',
      'FORM_NO_SUBMIT',
      'FORM_INSECURE_ACTION',
      'FORM_DUPLICATE_ID',
      'FORM_REQUIRED_NO_INDICATOR',
      'PASSWORD_FIELD_INSECURE',
      'LAYOUT_HORIZONTAL_OVERFLOW',
      'LAYOUT_OFFSCREEN_CONTROL',
      'LAYOUT_OVERLAP',
      'LAYOUT_ZERO_SIZE_CONTROL',
      'LAYOUT_SMALL_TAP_TARGET',
      'SEO_TITLE_LENGTH',
      'SEO_META_DESCRIPTION',
      'SEO_H1_STRUCTURE',
      'SEO_VIEWPORT_MISSING',
      'SEO_DUPLICATE_TITLE',
      'SEC_HTTP_PAGE',
      'SEC_MISSING_HEADERS',
      'CONTENT_PLACEHOLDER',
      'CONTENT_EMPTY_PAGE',
      'CONTENT_PLACEHOLDER_LINK',
      'LINK_BROKEN_ANCHOR',
      'RESOURCE_FAILED',
    ]) {
      expect(ruleIds, `missing ${ruleId}`).toContain(ruleId);
    }
    expect(recorded.issues.some((issue) => issue.ruleId === 'A11Y_VIOLATION')).toBe(true);
    const home = recorded.pages.find((page) => page.url === baseUrl);
    expect(home?.checkSummary.some((check) => check.status === 'ERROR')).toBe(false);
  }, 90_000);

  it('enforces maxPages', async () => {
    const { summary, recorded } = await scan({ maxPages: 2, maxDepth: 2 });
    expect(summary.pagesDiscovered).toBe(2);
    expect(summary.pagesCrawled).toBe(2);
    expect(recorded.pages).toHaveLength(2);
    expect(summary.limitsReached).toContain('maxPages');
    expect(recorded.issues.some((issue) => issue.ruleId === 'CRAWL_LIMIT_REACHED')).toBe(true);
  });

  it('returns CANCELLED without navigating when aborted up front', async () => {
    const controller = new AbortController();
    controller.abort();
    const { summary, recorded } = await scan({}, controller.signal);
    expect(summary.status).toBe('CANCELLED');
    expect(recorded.pages).toHaveLength(0);
  });

  it('produces stable fingerprints across identical runs', async () => {
    const first = await scan({ maxPages: 3, maxDepth: 1 });
    const second = await scan({ maxPages: 3, maxDepth: 1 });
    const fingerprints = (issues: IssueDraft[]) =>
      issues
        .map((issue) => `${issue.ruleId}:${issue.pageUrl}:${issue.fingerprint}`)
        .sort()
        .join('\n');
    expect(fingerprints(first.recorded.issues)).toBe(fingerprints(second.recorded.issues));
  }, 120_000);
});
