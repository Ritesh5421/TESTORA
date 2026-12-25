import type { Response as PlaywrightResponse } from 'playwright';
import type {
  CheckId,
  CompletedPageStatus,
  CrawlConfig,
  EngineHooks,
  IssueDraft,
  PageResult,
  ScanRequest,
  ScanSummary,
  SeverityCounts,
} from '@wta/contracts';
import { EMPTY_SEVERITY_COUNTS } from '@wta/contracts';
import {
  buildCheckSummaries,
  collectAccessibilityIssues,
  collectAuditIssues,
  collectImageIssues,
  collectNavigationIssues,
  collectResourceIssues,
  duplicateTitleIssues,
  type AuditContext,
  type ResourceFailure,
} from './audits.js';
import { createBrowserSession, type BrowserSession } from './browser.js';
import { buildIssue, captureScreenshots, withScreenshot } from './checks.js';
import { classifyPage } from './classify.js';
import { extractPage, scrollToLoadLazyContent, type ExtractedPage } from './extract.js';
import { collectLayoutIssues } from './layout.js';
import { preflightTarget } from './preflight.js';
import { RobotsGate } from './robots.js';
import { isPathAllowed, isSameSite, normalizeUrl, resolveHttpUrl } from './url.js';

interface RawPage {
  url: string;
  finalUrl: string;
  depth: number;
  httpStatus: number | null;
  title: string;
  classification: PageResult['classification'];
  classificationConfidence: number;
  status: CompletedPageStatus;
  loadMs: number | null;
  wordCount: number | null;
  domNodes: number | null;
  extracted: ExtractedPage | null;
  screenshots: PageResult['screenshots'];
  screenshotArtifactId: string | undefined;
  blockedReason: string | null;
  error: string | null;
  redirectChain: string[];
  headers: Record<string, string>;
  consoleErrors: string[];
  pageErrors: string[];
  resourceFailures: ResourceFailure[];
  checkErrors: Partial<Record<CheckId, string>>;
  issues: IssueDraft[];
}

interface QueueItem {
  url: string;
  depth: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function toCounts(issues: IssueDraft[]): SeverityCounts {
  const counts: SeverityCounts = { ...EMPTY_SEVERITY_COUNTS };
  for (const issue of issues) counts[issue.severity] += 1;
  return counts;
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function redirectChainOf(response: PlaywrightResponse | null): string[] {
  const chain: string[] = [];
  let current = response?.request() ?? null;
  while (current) {
    chain.unshift(current.url());
    current = current.redirectedFrom();
  }
  return chain;
}

function shortSelector(value: string, max = 180): string {
  const cleaned = value.replace(/"/g, "'").replace(/\s+/g, ' ');
  return cleaned.length > max ? `${cleaned.slice(0, max)}...` : cleaned;
}

function consoleIssues(page: RawPage, config: CrawlConfig): IssueDraft[] {
  if (!config.checks.console) return [];
  const issues: IssueDraft[] = [];
  const seen = new Set<string>();
  for (const message of page.consoleErrors.slice(0, 20)) {
    if (seen.has(message)) continue;
    seen.add(message);
    issues.push(
      buildIssue('CONSOLE_ERROR', page.url, {
        discriminator: message,
        evidence: { metadata: { message: message.slice(0, 1_000) } },
      }),
    );
  }
  for (const message of page.pageErrors.slice(0, 20)) {
    if (seen.has(message)) continue;
    seen.add(message);
    issues.push(
      buildIssue('PAGE_EXCEPTION', page.url, {
        discriminator: message,
        evidence: { metadata: { message: message.slice(0, 1_000) } },
      }),
    );
  }
  return issues;
}

function auditIssues(page: RawPage, config: CrawlConfig): IssueDraft[] {
  if (!page.extracted) return [];
  const context: AuditContext = {
    pageUrl: page.url,
    finalUrl: page.finalUrl,
    httpStatus: page.httpStatus,
    loadMs: page.loadMs,
    title: page.title,
    error: page.error,
    redirectChain: page.redirectChain,
    extracted: page.extracted,
    headers: page.headers,
    resourceFailures: page.resourceFailures,
  };
  return collectAuditIssues(context, config.checks);
}

function linkIssuesForPage(
  page: RawPage,
  lookup: (url: string) => RawPage | undefined,
  config: CrawlConfig,
  startOrigin: string,
): IssueDraft[] {
  if (!config.checks.links || !page.extracted) return [];
  const issues: IssueDraft[] = [];
  const seen = new Set<string>();
  const anchorsSeen = new Set<string>();

  for (const link of page.extracted.links) {
    const resolved = resolveHttpUrl(link.absoluteHref, page.finalUrl);
    if (resolved) {
      let normalized: string;
      try {
        normalized = normalizeUrl(resolved, { ignoreQueryParams: config.ignoreQueryParams });
      } catch {
        normalized = '';
      }
      if (normalized && isSameSite(normalized, startOrigin, config.allowSubdomains)) {
        if (
          isPathAllowed(normalized, config.includePatterns, config.excludePatterns) &&
          !seen.has(normalized)
        ) {
          seen.add(normalized);
          const target = lookup(normalized);
          if (target && target.status !== 'BLOCKED') {
            const label = link.text.length > 0 ? link.text.slice(0, 150) : normalized;

            if (target.httpStatus !== null && target.httpStatus >= 400) {
              issues.push(
                buildIssue('LINK_BROKEN', page.url, {
                  selector: shortSelector(`a[href="${normalized}"]`),
                  discriminator: normalized,
                  evidence: {
                    snippet: shortSelector(label, 300),
                    request: { url: normalized, method: 'GET', status: target.httpStatus },
                    relatedUrls: [normalized],
                  },
                }),
              );
            } else if (target.status === 'FAILED') {
              const ruleId = /timeout/i.test(target.error ?? '')
                ? 'LINK_TIMEOUT'
                : /redirect/i.test(target.error ?? '')
                  ? 'LINK_REDIRECT_LOOP'
                  : 'LINK_BROKEN';
              issues.push(
                buildIssue(ruleId, page.url, {
                  selector: shortSelector(`a[href="${normalized}"]`),
                  discriminator: normalized,
                  evidence: {
                    snippet: shortSelector(label, 300),
                    request: { url: normalized, method: 'GET', status: null },
                    relatedUrls: [normalized],
                  },
                }),
              );
            } else if (target.redirectChain.length > 2) {
              issues.push(
                buildIssue('LINK_REDIRECT_CHAIN', page.url, {
                  selector: shortSelector(`a[href="${normalized}"]`),
                  discriminator: normalized,
                  evidence: {
                    snippet: shortSelector(label, 300),
                    relatedUrls: target.redirectChain.slice(0, 20),
                  },
                }),
              );
            }
          }
        }
      }
    }

    const anchor = anchorIssueForLink(page, link, lookup, config);
    if (anchor) {
      const key = anchor.fingerprint;
      if (!anchorsSeen.has(key)) {
        anchorsSeen.add(key);
        issues.push(anchor);
      }
    }
  }

  return issues;
}

function anchorIssueForLink(
  page: RawPage,
  link: ExtractedPage['links'][number],
  lookup: (url: string) => RawPage | undefined,
  config: CrawlConfig,
): IssueDraft | null {
  let parsed: URL;
  try {
    parsed = new URL(link.absoluteHref);
  } catch {
    return null;
  }
  if (!parsed.hash || parsed.hash.length < 2) return null;
  if (!isSameSite(parsed.toString(), page.finalUrl, config.allowSubdomains)) return null;

  let id: string;
  try {
    id = decodeURIComponent(parsed.hash.slice(1));
  } catch {
    return null;
  }
  if (id.length === 0 || id.toLowerCase() === 'top') return null;

  parsed.hash = '';
  let targetUrl: string;
  try {
    targetUrl = normalizeUrl(parsed.toString(), { ignoreQueryParams: config.ignoreQueryParams });
  } catch {
    return null;
  }

  let target: RawPage | undefined;
  try {
    const selfUrl = normalizeUrl(page.url, { ignoreQueryParams: config.ignoreQueryParams });
    target = targetUrl === selfUrl ? page : lookup(targetUrl);
  } catch {
    return null;
  }
  if (!target?.extracted || target.status !== 'CRAWLED') return null;
  if (target.extracted.ids.includes(id)) return null;

  return buildIssue('LINK_BROKEN_ANCHOR', page.url, {
    selector: shortSelector(`a[href="${link.href}"]`),
    discriminator: `${targetUrl}#${id}`,
    evidence: {
      snippet: shortSelector(link.text.length > 0 ? link.text : link.href, 300),
      relatedUrls: [targetUrl],
      metadata: { fragment: id },
    },
  });
}

function buildPageResult(page: RawPage, config: CrawlConfig): PageResult {
  return {
    url: page.url,
    finalUrl: page.finalUrl,
    depth: page.depth,
    httpStatus: page.httpStatus,
    title: page.title.length > 0 ? page.title : null,
    classification: page.classification,
    classificationConfidence: page.classificationConfidence,
    status: page.status,
    loadMs: page.loadMs,
    wordCount: page.wordCount,
    domNodes: page.domNodes,
    checkSummary: buildCheckSummaries(config, page.issues, page.checkErrors),
    screenshots: page.screenshots,
    blockedReason: page.blockedReason,
    error: page.error,
    redirectChain: page.redirectChain,
  };
}

interface CrawlOutcome {
  page: RawPage;
  links: string[];
}

async function crawlOne(
  session: BrowserSession,
  item: QueueItem,
  config: CrawlConfig,
  runId: string,
  hooks: EngineHooks,
  signal: AbortSignal,
): Promise<CrawlOutcome> {
  const page = await session.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const resourceFailures: ResourceFailure[] = [];
  const checkErrors: Partial<Record<CheckId, string>> = {};
  const accessibilityIssues: IssueDraft[] = [];
  const layoutIssues: IssueDraft[] = [];
  const loadStarted = Date.now();
  let httpStatus: number | null = null;
  let error: string | null = null;
  let redirectChain: string[] = [];
  let extracted: ExtractedPage | null = null;
  let finalUrl = item.url;
  let screenshots: PageResult['screenshots'] = [];
  let screenshotArtifactId: string | undefined;
  let headers: Record<string, string> = {};
  let loadMs: number | null = null;

  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 1_000));
  });
  page.on('pageerror', (pageError) => {
    pageErrors.push((pageError.message || String(pageError)).slice(0, 1_000));
  });
  page.on('response', (response) => {
    const request = response.request();
    const resourceType = request.resourceType();
    if (
      response.status() >= 400 &&
      ['script', 'stylesheet', 'font', 'xhr', 'fetch'].includes(resourceType)
    ) {
      resourceFailures.push({
        url: request.url(),
        resourceType,
        status: response.status(),
        error: null,
      });
    }
  });
  page.on('requestfailed', (request) => {
    const resourceType = request.resourceType();
    if (!['script', 'stylesheet', 'font', 'xhr', 'fetch'].includes(resourceType)) return;
    resourceFailures.push({
      url: request.url(),
      resourceType,
      status: null,
      error: request.failure()?.errorText ?? 'Request failed',
    });
  });

  try {
    const response = await page.goto(item.url, {
      waitUntil: 'domcontentloaded',
      timeout: config.navigationTimeoutMs,
    });
    httpStatus = response?.status() ?? null;
    redirectChain = redirectChainOf(response);
    finalUrl = page.url();
    if (response) {
      try {
        const rawHeaders = await response.allHeaders();
        headers = Object.fromEntries(
          Object.entries(rawHeaders).map(([key, value]) => [key.toLowerCase(), value]),
        );
      } catch {
        headers = {};
      }
    }
    await delay(config.settleMs, signal);
    loadMs = Date.now() - loadStarted;

    if (config.scrollToLoadLazyContent) {
      await scrollToLoadLazyContent(page);
    }
    extracted = await extractPage(page);

    if (config.checks.accessibility) {
      const accessibility = await collectAccessibilityIssues(page, item.url);
      if (accessibility.error) checkErrors.accessibility = accessibility.error;
      accessibilityIssues.push(...accessibility.issues);
    }

    if (config.checks.layout) {
      for (const viewport of config.viewports) {
        const layout = await collectLayoutIssues(page, item.url, viewport);
        if (layout.error) checkErrors.layout = layout.error;
        layoutIssues.push(...layout.issues);
      }
    }

    if (config.captureScreenshots) {
      const captured = await captureScreenshots(page, runId, item.url, config, hooks);
      screenshots = captured.screenshots;
      screenshotArtifactId = captured.desktopArtifactId;
    }
  } catch (caught) {
    error =
      caught instanceof Error ? caught.message.slice(0, 1_000) : String(caught).slice(0, 1_000);
    const current = page.url();
    finalUrl = current.startsWith('http://') || current.startsWith('https://') ? current : item.url;
  } finally {
    await page.close().catch(() => undefined);
  }

  const classification =
    extracted !== null
      ? classifyPage(finalUrl, extracted, httpStatus)
      : { classification: 'other' as const, confidence: 0.2 };

  const raw: RawPage = {
    url: item.url,
    finalUrl,
    depth: item.depth,
    httpStatus,
    title: extracted?.title ?? '',
    classification: classification.classification,
    classificationConfidence: classification.confidence,
    status: error ? 'FAILED' : 'CRAWLED',
    loadMs,
    wordCount: extracted?.wordCount ?? null,
    domNodes: extracted?.domNodes ?? null,
    extracted,
    screenshots,
    screenshotArtifactId,
    blockedReason: null,
    error,
    redirectChain,
    headers,
    consoleErrors,
    pageErrors,
    resourceFailures,
    checkErrors,
    issues: [],
  };

  if (config.checks.navigation) {
    raw.issues.push(
      ...collectNavigationIssues({
        url: item.url,
        httpStatus: raw.httpStatus,
        error: raw.error,
        redirectChain: raw.redirectChain,
        classification: raw.classification,
      }),
    );
  }
  if (config.checks.images && extracted)
    raw.issues.push(...collectImageIssues(item.url, extracted));
  if (config.checks.console) {
    raw.issues.push(...consoleIssues(raw, config));
    raw.issues.push(...collectResourceIssues(item.url, resourceFailures));
  }
  raw.issues.push(...auditIssues(raw, config));
  raw.issues.push(...accessibilityIssues, ...layoutIssues);

  const links: string[] = [];
  if (extracted) {
    for (const link of extracted.links) {
      const resolved = resolveHttpUrl(link.absoluteHref, finalUrl);
      if (resolved) links.push(resolved);
    }
  }

  return { page: raw, links };
}

function failedSummary(
  request: ScanRequest,
  startedAt: Date,
  error: string,
  phase: string,
): ScanSummary {
  const finishedAt = new Date();
  return {
    runId: request.runId,
    status: 'FAILED',
    pagesDiscovered: 0,
    pagesCrawled: 0,
    pagesFailed: 0,
    issuesFound: 0,
    severityCounts: { ...EMPTY_SEVERITY_COUNTS },
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    limitsReached: [phase],
    error,
  };
}

/**
 * Deterministic BFS crawl and Phase 2 checks. Returns partial results on
 * cancellation and never emits an artifact reference before awaiting onArtifact.
 */
export async function runScan(request: ScanRequest, hooks: EngineHooks): Promise<ScanSummary> {
  const startedAt = new Date();
  const startedMs = Date.now();
  const { config, policy, signal, runId } = request;
  const limitsReached: string[] = [];
  const emit = async (event: Parameters<EngineHooks['onEvent']>[0]): Promise<void> => {
    await hooks.onEvent(event);
  };

  const preflight = await preflightTarget(request.startUrl, policy);
  if (!preflight.ok) {
    const error = `${preflight.code}: ${preflight.message}`;
    await emit({ type: 'run.started', runId, startUrl: request.startUrl, at: nowIso() });
    await emit({ type: 'run.log', runId, level: 'error', message: error, at: nowIso() });
    const summary = failedSummary(request, startedAt, error, 'PREFLIGHT');
    await emit({ type: 'run.finished', runId, summary, at: nowIso() });
    return summary;
  }

  const startUrl = preflight.normalizedUrl;
  const startOrigin = preflight.origin;
  const controller = new AbortController();
  if (signal.aborted) controller.abort();
  const externalAbort = () => controller.abort();
  signal.addEventListener('abort', externalAbort, { once: true });
  const internalSignal = controller.signal;

  const pages = new Map<string, RawPage>();
  const aliases = new Map<string, RawPage>();
  const discovered = new Set<string>();
  const announced = new Set<string>();
  const queue: QueueItem[] = [];
  const visited = new Set<string>();
  const queryVariants = new Map<string, number>();
  let timedOut = false;
  let session: BrowserSession | null = null;
  const persistedPages = new Set<string>();
  const persistedIssues: IssueDraft[] = [];
  const durationTimer =
    config.maxRunDurationMs > 0
      ? setTimeout(() => {
          limitsReached.push('maxRunDurationMs');
          controller.abort();
        }, config.maxRunDurationMs)
      : null;

  const lookup = (url: string): RawPage | undefined => pages.get(url) ?? aliases.get(url);

  const announce = async (url: string, depth: number): Promise<void> => {
    if (announced.has(url)) return;
    announced.add(url);
    await emit({
      type: 'page.discovered',
      runId,
      url,
      normalizedUrl: url,
      depth,
      at: nowIso(),
    });
  };

  const enqueue = async (url: string, depth: number): Promise<void> => {
    if (discovered.has(url)) return;
    if (discovered.size >= config.maxPages) {
      if (!limitsReached.includes('maxPages')) limitsReached.push('maxPages');
      return;
    }
    if (depth > config.maxDepth) {
      if (!limitsReached.includes('maxDepth')) limitsReached.push('maxDepth');
      return;
    }
    if (!isPathAllowed(url, config.includePatterns, config.excludePatterns)) return;
    discovered.add(url);
    queue.push({ url, depth });
    await announce(url, depth);
  };

  const persistPages = async (): Promise<IssueDraft[]> => {
    for (const page of pages.values()) {
      if (persistedPages.has(page.url)) continue;
      persistedPages.add(page.url);
      await hooks.onPage(buildPageResult(page, config));
      for (const issue of page.issues) {
        const hydrated = withScreenshot(issue, page.screenshotArtifactId);
        persistedIssues.push(hydrated);
        await hooks.onIssue(hydrated);
      }
    }
    return persistedIssues;
  };

  await emit({ type: 'run.started', runId, startUrl, at: nowIso() });
  if (!signal.aborted) {
    await enqueue(startUrl, 0);
  }

  await emit({
    type: 'run.progress',
    runId,
    progress: {
      phase: 'DISCOVERY',
      percent: 5,
      pagesDiscovered: 1,
      pagesCompleted: 0,
      pagesFailed: 0,
      issuesFound: 0,
      currentUrl: startUrl,
      message: 'Starting crawl',
    },
    at: nowIso(),
  });

  try {
    session = await createBrowserSession(config, policy);
    let robots: RobotsGate | null = null;
    if (config.respectRobotsTxt) {
      robots = new RobotsGate(startOrigin, config.userAgent, policy, internalSignal);
      await robots.load();
    }

    while (queue.length > 0 && !internalSignal.aborted) {
      const item = queue.shift();
      if (!item) break;
      if (visited.has(item.url)) continue;
      visited.add(item.url);

      const pathKey = (() => {
        try {
          return new URL(item.url).pathname;
        } catch {
          return item.url;
        }
      })();
      const variants = queryVariants.get(pathKey) ?? 0;
      const hasQuery = (() => {
        try {
          return new URL(item.url).search.length > 0;
        } catch {
          return false;
        }
      })();
      if (hasQuery && variants >= config.maxQueryVariantsPerPath) {
        continue;
      }
      queryVariants.set(pathKey, variants + 1);

      if (robots && !robots.isAllowed(item.url)) {
        const blocked: RawPage = {
          url: item.url,
          finalUrl: item.url,
          depth: item.depth,
          httpStatus: null,
          title: '',
          classification: 'other',
          classificationConfidence: 0.2,
          status: 'BLOCKED',
          loadMs: null,
          wordCount: null,
          domNodes: null,
          extracted: null,
          screenshots: [],
          screenshotArtifactId: undefined,
          blockedReason: 'Disallowed by robots.txt',
          error: null,
          redirectChain: [],
          headers: {},
          consoleErrors: [],
          pageErrors: [],
          resourceFailures: [],
          checkErrors: {},
          issues: [
            buildIssue('CRAWL_ROBOTS_BLOCKED', item.url, {
              discriminator: 'robots.txt',
              evidence: { metadata: { reason: 'robots.txt' } },
            }),
          ],
        };
        pages.set(item.url, blocked);
        await emit({
          type: 'run.log',
          runId,
          level: 'info',
          message: `Skipped ${item.url} (robots.txt)`,
          at: nowIso(),
        });
        continue;
      }

      await emit({ type: 'page.started', runId, url: item.url, depth: item.depth, at: nowIso() });

      const waitMs = Math.max(config.requestDelayMs, robots?.crawlDelayMs() ?? 0);
      try {
        await delay(waitMs, internalSignal);
      } catch {
        break;
      }

      const outcome = await crawlOne(session, item, config, runId, hooks, internalSignal);
      const raw = outcome.page;
      pages.set(item.url, raw);
      if (raw.finalUrl !== item.url && /^https?:/i.test(raw.finalUrl)) {
        try {
          aliases.set(
            normalizeUrl(raw.finalUrl, { ignoreQueryParams: config.ignoreQueryParams }),
            raw,
          );
        } catch {
          // Ignore unparseable final URLs.
        }
      }
      if (raw.error) {
        await emit({
          type: 'run.log',
          runId,
          level: 'warn',
          message: `Failed ${item.url}: ${raw.error}`,
          at: nowIso(),
        });
      }

      if (raw.extracted) {
        const nextDepth = item.depth + 1;
        if (nextDepth <= config.maxDepth) {
          const links = new Set<string>();
          for (const href of outcome.links) {
            try {
              const normalized = normalizeUrl(href, {
                ignoreQueryParams: config.ignoreQueryParams,
              });
              if (!isSameSite(normalized, startOrigin, config.allowSubdomains)) continue;
              links.add(normalized);
            } catch {
              // Invalid links are ignored for discovery.
            }
          }
          for (const normalized of [...links].sort()) {
            await enqueue(normalized, nextDepth);
          }
        } else if (outcome.links.length > 0 && !limitsReached.includes('maxDepth')) {
          limitsReached.push('maxDepth');
        }
      }

      await emit({
        type: 'run.progress',
        runId,
        progress: {
          phase: 'TESTING',
          percent: Math.min(
            90,
            10 + Math.round((visited.size / Math.max(1, discovered.size)) * 75),
          ),
          pagesDiscovered: discovered.size,
          pagesCompleted: [...pages.values()].filter((entry) => entry.status === 'CRAWLED').length,
          pagesFailed: [...pages.values()].filter((entry) => entry.status === 'FAILED').length,
          issuesFound: [...pages.values()].reduce((total, entry) => total + entry.issues.length, 0),
          currentUrl: item.url,
          message: null,
        },
        at: nowIso(),
      });
    }

    if (internalSignal.aborted) {
      timedOut = limitsReached.includes('maxRunDurationMs');
    }

    // Cross-page analysis runs after crawling so all target statuses and
    // titles are known. Each finding is deterministic and fingerprinted.
    if (!signal.aborted || pages.size > 0) {
      for (const page of pages.values()) {
        const links = linkIssuesForPage(page, lookup, config, startOrigin);
        page.issues.push(...links);
      }
      const duplicates = duplicateTitleIssues(
        [...pages.values()].map((page) => ({ pageUrl: page.url, title: page.title })),
      );
      for (const issue of duplicates) {
        pages.get(issue.pageUrl)?.issues.push(issue);
      }
    }

    if (limitsReached.includes('maxPages') || limitsReached.includes('maxDepth')) {
      const startPage = pages.get(startUrl);
      if (startPage) {
        startPage.issues.push(
          buildIssue('CRAWL_LIMIT_REACHED', startUrl, {
            discriminator: limitsReached.join(','),
            evidence: { metadata: { limits: limitsReached.join(', ') } },
          }),
        );
      }
    }

    await emit({
      type: 'run.progress',
      runId,
      progress: {
        phase: 'REPORTING',
        percent: 95,
        pagesDiscovered: discovered.size,
        pagesCompleted: [...pages.values()].filter((entry) => entry.status === 'CRAWLED').length,
        pagesFailed: [...pages.values()].filter((entry) => entry.status === 'FAILED').length,
        issuesFound: [...pages.values()].reduce((total, entry) => total + entry.issues.length, 0),
        currentUrl: null,
        message: 'Persisting results',
      },
      at: nowIso(),
    });

    const allIssues = await persistPages();

    const finishedAt = new Date();
    const status: ScanSummary['status'] = timedOut
      ? 'FAILED'
      : signal.aborted
        ? 'CANCELLED'
        : 'COMPLETED';
    const error = timedOut ? 'The maximum run duration was exceeded.' : null;
    const summary: ScanSummary = {
      runId,
      status,
      pagesDiscovered: discovered.size,
      pagesCrawled: [...pages.values()].filter((entry) => entry.status === 'CRAWLED').length,
      pagesFailed: [...pages.values()].filter((entry) => entry.status === 'FAILED').length,
      issuesFound: allIssues.length,
      severityCounts: toCounts(allIssues),
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedMs,
      limitsReached,
      error,
    };

    await emit({
      type: 'run.progress',
      runId,
      progress: {
        phase: 'DONE',
        percent: 100,
        pagesDiscovered: summary.pagesDiscovered,
        pagesCompleted: summary.pagesCrawled,
        pagesFailed: summary.pagesFailed,
        issuesFound: summary.issuesFound,
        currentUrl: null,
        message: null,
      },
      at: nowIso(),
    });
    await emit({ type: 'run.finished', runId, summary, at: nowIso() });
    return summary;
  } catch (caught) {
    const crawlError =
      caught instanceof Error ? caught.message.slice(0, 2_000) : String(caught).slice(0, 2_000);
    try {
      await persistPages();
    } catch {
      // Persistence errors must not hide the original crawl failure.
    }
    const finishedAt = new Date();
    const summary: ScanSummary = {
      runId,
      status: timedOut || !signal.aborted ? 'FAILED' : 'CANCELLED',
      pagesDiscovered: discovered.size,
      pagesCrawled: [...pages.values()].filter((entry) => entry.status === 'CRAWLED').length,
      pagesFailed: [...pages.values()].filter((entry) => entry.status === 'FAILED').length,
      issuesFound: persistedIssues.length,
      severityCounts: toCounts(persistedIssues),
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      durationMs: finishedAt.getTime() - startedMs,
      limitsReached,
      error: crawlError,
    };
    await emit({ type: 'run.log', runId, level: 'error', message: crawlError, at: nowIso() });
    await emit({ type: 'run.finished', runId, summary, at: nowIso() });
    return summary;
  } finally {
    if (durationTimer) clearTimeout(durationTimer);
    signal.removeEventListener('abort', externalAbort);
    await session?.close();
  }
}
