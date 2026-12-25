import { createHash } from 'node:crypto';
import type { Page } from 'playwright';
import {
  RULE_BY_ID,
  type CheckId,
  type CheckSummary,
  type CrawlConfig,
  type EngineHooks,
  type IssueDraft,
  type IssueEvidence,
  type PageClassification,
  type RuleId,
  type ViewportScreenshot,
} from '@wta/contracts';
import { safeFileName } from './url.js';

export function fingerprint(ruleId: RuleId, pageUrl: string, discriminator: string): string {
  return createHash('sha256')
    .update(`${ruleId}\u0000${pageUrl}\u0000${discriminator}`)
    .digest('hex')
    .slice(0, 32);
}

export interface BuildIssueOptions {
  selector?: string | null;
  viewport?: string | null;
  discriminator?: string;
  evidence?: IssueEvidence;
  messageSuffix?: string;
}

export function buildIssue(
  ruleId: RuleId,
  pageUrl: string,
  options: BuildIssueOptions = {},
): IssueDraft {
  const rule = RULE_BY_ID[ruleId];
  const suffix = options.messageSuffix ? `: ${options.messageSuffix}` : '';
  return {
    ruleId,
    category: rule.category,
    severity: rule.defaultSeverity,
    title: rule.title,
    description: `${rule.description}${suffix}`,
    remediation: rule.remediation,
    pageUrl,
    selector: options.selector ?? null,
    viewport: options.viewport ?? null,
    fingerprint: fingerprint(
      ruleId,
      pageUrl,
      options.discriminator ?? options.selector ?? options.messageSuffix ?? '',
    ),
    evidence: options.evidence ?? {},
  };
}

export function withScreenshot(
  issue: IssueDraft,
  screenshotArtifactId: string | undefined,
): IssueDraft {
  if (!screenshotArtifactId) return issue;
  return {
    ...issue,
    evidence: { ...issue.evidence, screenshotArtifactId },
  };
}

export function checkSummary(
  check: CheckId,
  enabled: boolean,
  findings: number,
  message?: string,
): CheckSummary {
  if (!enabled) {
    return { check, status: 'SKIPPED', findings: 0, durationMs: 0 };
  }
  return {
    check,
    status: findings > 0 ? 'FAILED' : 'PASSED',
    findings,
    durationMs: 0,
    ...(message ? { message } : {}),
  };
}

export function screenshotName(pageUrl: string, viewport: string): string {
  let host = 'page';
  try {
    host = new URL(pageUrl).hostname;
  } catch {
    // Keep fallback.
  }
  return `${safeFileName(host, 40)}-${safeFileName(viewport, 20)}.png`;
}

export interface ScreenshotResult {
  screenshots: ViewportScreenshot[];
  desktopArtifactId: string | undefined;
}

/** Captures bounded screenshots for every configured viewport. */
export async function captureScreenshots(
  page: Page,
  runId: string,
  pageUrl: string,
  config: CrawlConfig,
  hooks: EngineHooks,
): Promise<ScreenshotResult> {
  const screenshots: ViewportScreenshot[] = [];
  let desktopArtifactId: string | undefined;

  for (const viewport of config.viewports) {
    try {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.waitForTimeout(75);
      const metrics = await page.evaluate(() => ({
        scrollHeight: Math.max(
          document.documentElement.scrollHeight,
          document.body?.scrollHeight ?? 0,
        ),
      }));
      const height = Math.max(
        viewport.height,
        Math.min(metrics.scrollHeight, config.screenshotMaxHeightPx, 20_000),
      );
      const data = await page.screenshot({
        type: 'png',
        clip: { x: 0, y: 0, width: viewport.width, height },
        animations: 'disabled',
        caret: 'hide',
      });
      const artifact = await hooks.onArtifact({
        runId,
        pageUrl,
        kind: 'PAGE_SCREENSHOT',
        suggestedName: screenshotName(pageUrl, viewport.name),
        mimeType: 'image/png',
        data: new Uint8Array(data),
        width: viewport.width,
        height,
        viewport: viewport.name,
      });
      screenshots.push({ viewport: viewport.name, artifactId: artifact.id });
      if (viewport.name === 'desktop' || desktopArtifactId === undefined) {
        desktopArtifactId = artifact.id;
      }
    } catch {
      // A screenshot failure must not fail the page or the scan.
    }
  }

  return { screenshots, desktopArtifactId };
}

export interface PageCheckInput {
  url: string;
  httpStatus: number | null;
  error: string | null;
  redirectChain: string[];
  classification: PageClassification;
  selectorless?: boolean;
}

export function navigationIssue(input: PageCheckInput): IssueDraft | null {
  if (input.error) {
    if (/timeout/i.test(input.error)) {
      return buildIssue('NAV_TIMEOUT', input.url, {
        discriminator: 'navigation-timeout',
        evidence: { metadata: { error: input.error.slice(0, 1_000) } },
      });
    }
    if (/too many redirects|redirect/i.test(input.error)) {
      return buildIssue('LINK_REDIRECT_LOOP', input.url, {
        discriminator: 'navigation-redirect-loop',
        evidence: { relatedUrls: input.redirectChain.slice(0, 20) },
      });
    }
    return buildIssue('NAV_HTTP_ERROR', input.url, {
      discriminator: input.error,
      evidence: { metadata: { error: input.error.slice(0, 1_000) } },
    });
  }

  if (input.httpStatus !== null && input.httpStatus >= 400) {
    return buildIssue('NAV_HTTP_ERROR', input.url, {
      discriminator: `status-${input.httpStatus}`,
      evidence: {
        request: { url: input.url, method: 'GET', status: input.httpStatus },
      },
    });
  }

  return null;
}
