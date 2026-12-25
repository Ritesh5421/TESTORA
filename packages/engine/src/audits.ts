import type { Page } from 'playwright';
import type {
  CheckId,
  CheckSummary,
  CrawlConfig,
  IssueDraft,
  RuleId,
  Severity,
} from '@wta/contracts';
import { checkSummary, buildIssue, navigationIssue, type PageCheckInput } from './checks.js';
import type { ExtractedPage } from './extract.js';

export interface ResourceFailure {
  url: string;
  resourceType: string;
  status: number | null;
  error: string | null;
}

export interface AuditContext {
  pageUrl: string;
  finalUrl: string;
  httpStatus: number | null;
  loadMs: number | null;
  title: string;
  error: string | null;
  redirectChain: string[];
  extracted: ExtractedPage;
  headers: Record<string, string>;
  resourceFailures: ResourceFailure[];
}

const RULE_CHECK: Record<RuleId, CheckId> = {
  NAV_HTTP_ERROR: 'navigation',
  NAV_TIMEOUT: 'navigation',
  NAV_BLOCKED: 'navigation',
  LINK_BROKEN: 'links',
  LINK_TIMEOUT: 'links',
  LINK_REDIRECT_LOOP: 'links',
  LINK_REDIRECT_CHAIN: 'links',
  LINK_BROKEN_ANCHOR: 'links',
  IMAGE_BROKEN: 'images',
  CONSOLE_ERROR: 'console',
  PAGE_EXCEPTION: 'console',
  RESOURCE_FAILED: 'console',
  A11Y_VIOLATION: 'accessibility',
  FORM_CONTROL_NO_NAME: 'forms',
  FORM_NO_SUBMIT: 'forms',
  FORM_INSECURE_ACTION: 'forms',
  FORM_DUPLICATE_ID: 'forms',
  FORM_REQUIRED_NO_INDICATOR: 'forms',
  PASSWORD_FIELD_INSECURE: 'forms',
  LAYOUT_HORIZONTAL_OVERFLOW: 'layout',
  LAYOUT_OFFSCREEN_CONTROL: 'layout',
  LAYOUT_OVERLAP: 'layout',
  LAYOUT_ZERO_SIZE_CONTROL: 'layout',
  LAYOUT_SMALL_TAP_TARGET: 'layout',
  SEO_TITLE_LENGTH: 'seo',
  SEO_META_DESCRIPTION: 'seo',
  SEO_H1_STRUCTURE: 'seo',
  SEO_VIEWPORT_MISSING: 'seo',
  SEO_DUPLICATE_TITLE: 'seo',
  SEO_NOINDEX: 'seo',
  SEC_HTTP_PAGE: 'security',
  SEC_MISSING_HEADERS: 'security',
  SEC_MIXED_CONTENT: 'security',
  PERF_SLOW_LOAD: 'performance',
  PERF_LARGE_RESOURCE: 'performance',
  PERF_MANY_REQUESTS: 'performance',
  PERF_LARGE_DOM: 'performance',
  CONTENT_PLACEHOLDER: 'content',
  CONTENT_EMPTY_PAGE: 'content',
  CONTENT_PLACEHOLDER_LINK: 'content',
  CRAWL_LIMIT_REACHED: 'navigation',
  CRAWL_ROBOTS_BLOCKED: 'navigation',
};

export function checkForRule(ruleId: string): CheckId | undefined {
  return RULE_CHECK[ruleId as RuleId];
}

export function buildCheckSummaries(
  config: CrawlConfig,
  issues: IssueDraft[],
  errors: Partial<Record<CheckId, string>> = {},
): CheckSummary[] {
  const counts = new Map<CheckId, number>();
  for (const issue of issues) {
    const check = checkForRule(issue.ruleId);
    if (check) counts.set(check, (counts.get(check) ?? 0) + 1);
  }
  const checks: CheckId[] = [
    'navigation',
    'links',
    'images',
    'console',
    'accessibility',
    'forms',
    'layout',
    'seo',
    'security',
    'performance',
    'content',
  ];
  return checks.map((check) => {
    if (!config.checks[check]) return checkSummary(check, false, 0);
    const error = errors[check];
    if (error) {
      return {
        check,
        status: 'ERROR',
        findings: counts.get(check) ?? 0,
        durationMs: 0,
        message: error.slice(0, 1_000),
      };
    }
    return checkSummary(check, true, counts.get(check) ?? 0);
  });
}

export function collectNavigationIssues(input: PageCheckInput): IssueDraft[] {
  const issue = navigationIssue(input);
  return issue ? [issue] : [];
}

export function collectResourceIssues(pageUrl: string, failures: ResourceFailure[]): IssueDraft[] {
  const seen = new Set<string>();
  const issues: IssueDraft[] = [];
  for (const failure of failures.slice(0, 50)) {
    const key = `${failure.resourceType}\u0000${failure.url}\u0000${failure.status ?? failure.error}`;
    if (seen.has(key)) continue;
    seen.add(key);
    issues.push(
      buildIssue('RESOURCE_FAILED', pageUrl, {
        discriminator: key,
        evidence: {
          request: {
            url: failure.url,
            method: 'GET',
            status: failure.status,
          },
          metadata: {
            resourceType: failure.resourceType,
            ...(failure.error ? { error: failure.error.slice(0, 1_000) } : {}),
          },
        },
      }),
    );
  }
  return issues;
}

export function collectImageIssues(pageUrl: string, extracted: ExtractedPage): IssueDraft[] {
  const issues: IssueDraft[] = [];
  const seen = new Set<string>();
  for (const image of extracted.images) {
    if (seen.has(image.src)) continue;
    seen.add(image.src);
    if (!image.complete || image.naturalWidth === 0) {
      issues.push(
        buildIssue('IMAGE_BROKEN', pageUrl, {
          selector: `img[src="${image.src.replace(/"/g, "'")}"]`,
          discriminator: image.src,
          evidence: {
            snippet: `<img src="${image.rawSrc}" alt="${image.alt}">`.slice(0, 500),
            request: { url: image.src, method: 'GET', status: null },
          },
        }),
      );
    }
  }
  return issues;
}

function selector(value: string, fallback = 'form'): string {
  return value.length > 0 ? value : fallback;
}

export function collectFormIssues(context: AuditContext): IssueDraft[] {
  const { extracted, pageUrl, finalUrl } = context;
  const issues: IssueDraft[] = [];
  const pageOrigin = (() => {
    try {
      return new URL(finalUrl).origin;
    } catch {
      return '';
    }
  })();
  const isHttps = finalUrl.startsWith('https://');

  const checkControl = (
    control: ExtractedPage['unownedControls'][number],
    formSelector: string,
    formIndex: number,
    standalone: boolean,
  ): void => {
    if (control.disabled) return;
    const type = control.type.toLowerCase();
    const noNameType = ['button', 'submit', 'reset', 'image', 'hidden'].includes(type);
    if (!noNameType && control.name.trim().length === 0) {
      issues.push(
        buildIssue('FORM_CONTROL_NO_NAME', pageUrl, {
          selector: control.id
            ? `#${control.id}`
            : `${control.tag}${type && control.tag === 'input' ? `[type="${type}"]` : ''}`,
          discriminator: `${formSelector}\u0000${control.id || control.label || formIndex}`,
          evidence: {
            snippet: `<${control.tag}${type ? ` type="${type}"` : ''}${control.id ? ` id="${control.id}"` : ''}>`,
            metadata: {
              formIndex,
              standalone,
              control: control.label || control.id || control.tag,
            },
          },
        }),
      );
    }

    if (control.required && !control.requiredIndicated) {
      issues.push(
        buildIssue('FORM_REQUIRED_NO_INDICATOR', pageUrl, {
          selector: control.id ? `#${control.id}` : control.tag,
          discriminator: `${formSelector}\u0000required\u0000${control.id || control.name || formIndex}`,
          evidence: {
            snippet: `<${control.tag}${type ? ` type="${type}"` : ''}${control.name ? ` name="${control.name}"` : ''} required>`,
            metadata: { formIndex, standalone, control: control.name || control.id || control.tag },
          },
        }),
      );
    }

    if (type === 'password' && !isHttps) {
      issues.push(
        buildIssue('PASSWORD_FIELD_INSECURE', pageUrl, {
          selector: control.id ? `#${control.id}` : 'input[type="password"]',
          discriminator: `${formSelector}\u0000password\u0000${control.id || control.name || formIndex}`,
          evidence: {
            request: { url: pageUrl, method: 'GET', status: context.httpStatus },
            metadata: { reason: 'Password field is served over HTTP.' },
          },
        }),
      );
    }
  };

  for (const [index, form] of extracted.forms.entries()) {
    const formSelector = selector(
      form.rawAction ? `form[action="${form.rawAction}"]` : '',
      `form:nth-of-type(${index + 1})`,
    );

    for (const control of form.controls) {
      checkControl(control, formSelector, index, false);
    }

    if (!form.hasVisibleSubmit) {
      issues.push(
        buildIssue('FORM_NO_SUBMIT', pageUrl, {
          selector: formSelector,
          discriminator: `no-submit\u0000${formSelector}`,
          evidence: {
            snippet: form.rawAction ? `<form action="${form.rawAction}">` : '<form>',
            metadata: { formIndex: index },
          },
        }),
      );
    }

    if (form.rawAction.trim().length > 0) {
      let actionOrigin = '';
      try {
        actionOrigin = new URL(form.action).origin;
      } catch {
        actionOrigin = '';
      }
      const insecureScheme = isHttps && form.action.startsWith('http://');
      const untrustedOrigin = actionOrigin.length > 0 && actionOrigin !== pageOrigin;
      if (insecureScheme || untrustedOrigin) {
        issues.push(
          buildIssue('FORM_INSECURE_ACTION', pageUrl, {
            selector: formSelector,
            discriminator: `insecure-action\u0000${form.rawAction}`,
            evidence: {
              request: { url: form.action, method: form.method.toUpperCase(), status: null },
              metadata: {
                action: form.action.slice(0, 2_000),
                reason: insecureScheme ? 'HTTP action on HTTPS page' : 'Cross-origin action',
              },
            },
          }),
        );
      }
    }
  }

  for (const [index, control] of extracted.unownedControls.entries()) {
    checkControl(control, 'body', index, true);
  }

  for (const id of extracted.duplicateIds) {
    issues.push(
      buildIssue('FORM_DUPLICATE_ID', pageUrl, {
        selector: `[id="${id.replace(/"/g, "'")}"]`,
        discriminator: `duplicate-id\u0000${id}`,
        evidence: { snippet: `<* id="${id}">`, metadata: { id } },
      }),
    );
  }

  return issues;
}

export function collectSeoIssues(context: AuditContext): IssueDraft[] {
  const { extracted, pageUrl } = context;
  const issues: IssueDraft[] = [];
  const titleLength = extracted.title.length;

  if (titleLength < 30 || titleLength > 60) {
    issues.push(
      buildIssue('SEO_TITLE_LENGTH', pageUrl, {
        selector: 'head > title',
        discriminator: `title-length\u0000${titleLength}`,
        evidence: { snippet: `<title>${extracted.title}</title>`.slice(0, 500) },
      }),
    );
  }

  const descriptionLength = extracted.metaDescription.length;
  if (descriptionLength < 50 || descriptionLength > 160) {
    issues.push(
      buildIssue('SEO_META_DESCRIPTION', pageUrl, {
        selector: 'meta[name="description"]',
        discriminator: `description-length\u0000${descriptionLength}`,
        evidence: {
          snippet: extracted.metaDescription
            ? `<meta name="description" content="${extracted.metaDescription}">`
            : '<head> missing <meta name="description">',
        },
      }),
    );
  }

  if (extracted.h1s.length !== 1) {
    issues.push(
      buildIssue('SEO_H1_STRUCTURE', pageUrl, {
        selector: 'h1',
        discriminator: `h1-count\u0000${extracted.h1s.length}`,
        evidence: {
          metadata: { h1Count: extracted.h1s.length },
          snippet: extracted.h1s.join(' | ').slice(0, 500),
        },
      }),
    );
  }

  if (!extracted.hasViewportMeta) {
    issues.push(
      buildIssue('SEO_VIEWPORT_MISSING', pageUrl, {
        selector: 'meta[name="viewport"]',
        evidence: { snippet: '<head> missing <meta name="viewport">' },
      }),
    );
  }

  if (/\bnoindex\b/i.test(extracted.metaRobots)) {
    issues.push(
      buildIssue('SEO_NOINDEX', pageUrl, {
        selector: 'meta[name="robots"]',
        evidence: { snippet: `<meta name="robots" content="${extracted.metaRobots}">` },
      }),
    );
  }

  return issues;
}

const SECURITY_HEADERS = [
  'content-security-policy',
  'x-content-type-options',
  'referrer-policy',
  'x-frame-options',
];

export function collectSecurityIssues(context: AuditContext): IssueDraft[] {
  const { extracted, pageUrl, finalUrl, headers } = context;
  const issues: IssueDraft[] = [];

  if (finalUrl.startsWith('http://')) {
    issues.push(
      buildIssue('SEC_HTTP_PAGE', pageUrl, {
        discriminator: 'http-page',
        evidence: { request: { url: finalUrl, method: 'GET', status: context.httpStatus } },
      }),
    );
  }

  const missing = SECURITY_HEADERS.filter((name) => !(name in headers));
  if (missing.length > 0) {
    issues.push(
      buildIssue('SEC_MISSING_HEADERS', pageUrl, {
        discriminator: `missing-headers\u0000${missing.join(',')}`,
        evidence: {
          request: { url: finalUrl, method: 'GET', status: context.httpStatus },
          metadata: {
            missing: missing.join(', '),
            present: SECURITY_HEADERS.filter((name) => name in headers).join(', '),
          },
        },
      }),
    );
  }

  if (finalUrl.startsWith('https://')) {
    const seen = new Set<string>();
    for (const resource of extracted.resources) {
      if (!resource.url.startsWith('http://')) continue;
      if (seen.has(resource.url)) continue;
      seen.add(resource.url);
      issues.push(
        buildIssue('SEC_MIXED_CONTENT', pageUrl, {
          selector: `[src="${resource.url.replace(/"/g, "'")}"]`,
          discriminator: `mixed-content\u0000${resource.url}`,
          evidence: {
            request: { url: resource.url, method: 'GET', status: null },
            metadata: { resourceType: resource.initiatorType },
          },
        }),
      );
      if (issues.filter((issue) => issue.ruleId === 'SEC_MIXED_CONTENT').length >= 20) break;
    }
  }

  return issues;
}

const SLOW_LOAD_MS = 3_000;
const LARGE_RESOURCE_BYTES = 500 * 1_024;
const MANY_REQUESTS = 100;
const LARGE_DOM_NODES = 1_500;

export function collectPerformanceIssues(context: AuditContext): IssueDraft[] {
  const { extracted, pageUrl, loadMs } = context;
  const issues: IssueDraft[] = [];

  if (loadMs !== null && loadMs > SLOW_LOAD_MS) {
    issues.push(
      buildIssue('PERF_SLOW_LOAD', pageUrl, {
        discriminator: `slow-load\u0000${loadMs}`,
        evidence: { metadata: { loadMs, thresholdMs: SLOW_LOAD_MS } },
      }),
    );
  }

  const large = extracted.resources
    .filter((resource) => resource.transferSize > LARGE_RESOURCE_BYTES)
    .slice(0, 10);
  for (const resource of large) {
    issues.push(
      buildIssue('PERF_LARGE_RESOURCE', pageUrl, {
        selector: `[src="${resource.url.replace(/"/g, "'")}"]`,
        discriminator: `large-resource\u0000${resource.url}`,
        evidence: {
          request: { url: resource.url, method: 'GET', status: null },
          metadata: {
            bytes: resource.transferSize,
            thresholdBytes: LARGE_RESOURCE_BYTES,
            initiatorType: resource.initiatorType,
          },
        },
      }),
    );
  }

  if (extracted.resources.length > MANY_REQUESTS) {
    issues.push(
      buildIssue('PERF_MANY_REQUESTS', pageUrl, {
        discriminator: `many-requests\u0000${extracted.resources.length}`,
        evidence: {
          metadata: { requests: extracted.resources.length, threshold: MANY_REQUESTS },
        },
      }),
    );
  }

  if (extracted.domNodes > LARGE_DOM_NODES) {
    issues.push(
      buildIssue('PERF_LARGE_DOM', pageUrl, {
        discriminator: `large-dom\u0000${extracted.domNodes}`,
        evidence: { metadata: { domNodes: extracted.domNodes, threshold: LARGE_DOM_NODES } },
      }),
    );
  }

  return issues;
}

const PLACEHOLDER_PATTERNS = [
  /lorem ipsum/i,
  /under construction/i,
  /coming soon/i,
  /placeholder (text|content|copy)/i,
  /dummy (text|content)/i,
  /insert .* here/i,
];

export function collectContentIssues(context: AuditContext): IssueDraft[] {
  const { extracted, pageUrl } = context;
  const issues: IssueDraft[] = [];

  const placeholder = PLACEHOLDER_PATTERNS.find((pattern) => pattern.test(extracted.textSample));
  if (placeholder) {
    issues.push(
      buildIssue('CONTENT_PLACEHOLDER', pageUrl, {
        discriminator: `placeholder\u0000${placeholder.source}`,
        evidence: {
          snippet: extracted.textSample.slice(0, 500),
          metadata: { pattern: placeholder.source },
        },
      }),
    );
  }

  if (extracted.wordCount < 20 && extracted.formCount === 0) {
    issues.push(
      buildIssue('CONTENT_EMPTY_PAGE', pageUrl, {
        discriminator: `empty-page\u0000${extracted.wordCount}`,
        evidence: {
          snippet: extracted.textSample.slice(0, 500),
          metadata: { wordCount: extracted.wordCount, threshold: 20 },
        },
      }),
    );
  }

  const seen = new Set<string>();
  for (const link of extracted.links) {
    const href = link.href.trim();
    const placeholderLink =
      href === '#' ||
      /^javascript:\s*void\s*\(?\s*0?\s*\)?;?$/i.test(href) ||
      /^javascript:\s*;?$/i.test(href);
    if (!placeholderLink || seen.has(link.absoluteHref)) continue;
    seen.add(link.absoluteHref);
    issues.push(
      buildIssue('CONTENT_PLACEHOLDER_LINK', pageUrl, {
        selector: `a[href="${href.replace(/"/g, "'")}"]`,
        discriminator: `placeholder-link\u0000${href}`,
        evidence: {
          snippet: `<a href="${href}">${link.text}</a>`.slice(0, 500),
          metadata: { href },
        },
      }),
    );
  }

  return issues;
}

export function collectAuditIssues(
  context: AuditContext,
  checks: CrawlConfig['checks'],
): IssueDraft[] {
  const issues: IssueDraft[] = [];
  if (checks.forms) issues.push(...collectFormIssues(context));
  if (checks.seo) issues.push(...collectSeoIssues(context));
  if (checks.security) issues.push(...collectSecurityIssues(context));
  if (checks.performance) issues.push(...collectPerformanceIssues(context));
  if (checks.content) issues.push(...collectContentIssues(context));
  return issues;
}

export function duplicateTitleIssues(
  pages: Array<{ pageUrl: string; title: string }>,
): IssueDraft[] {
  const groups = new Map<string, Array<{ pageUrl: string; title: string }>>();
  for (const page of pages) {
    const key = page.title.trim().toLowerCase();
    if (key.length < 3) continue;
    const group = groups.get(key) ?? [];
    group.push(page);
    groups.set(key, group);
  }

  const issues: IssueDraft[] = [];
  let groupsSeen = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    if (groupsSeen >= 50) break;
    groupsSeen += 1;
    const urls = group.map((page) => page.pageUrl).slice(0, 50);
    for (const page of group) {
      issues.push(
        buildIssue('SEO_DUPLICATE_TITLE', page.pageUrl, {
          selector: 'head > title',
          discriminator: `duplicate-title\u0000${page.title.trim().toLowerCase()}`,
          evidence: {
            snippet: `<title>${page.title}</title>`.slice(0, 500),
            relatedUrls: urls,
            metadata: { pageCount: group.length },
          },
        }),
      );
    }
  }
  return issues;
}

function axeSeverity(impact: string | null | undefined): Severity {
  switch (impact) {
    case 'critical':
      return 'CRITICAL';
    case 'serious':
      return 'HIGH';
    case 'moderate':
      return 'MEDIUM';
    case 'minor':
      return 'LOW';
    default:
      return 'MEDIUM';
  }
}

export interface AccessibilityOutcome {
  issues: IssueDraft[];
  error?: string;
}

/** Runs axe-core's WCAG 2.1 A/AA rules against the current rendered page. */
export async function collectAccessibilityIssues(
  page: Page,
  pageUrl: string,
): Promise<AccessibilityOutcome> {
  try {
    const { default: AxeBuilder } = await import('@axe-core/playwright');
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    const issues: IssueDraft[] = [];
    for (const violation of results.violations.slice(0, 50)) {
      const nodes = violation.nodes.slice(0, 25).map((node) => {
        const target = Array.isArray(node.target) ? node.target.join(' ') : String(node.target);
        return `${target} :: ${(node.html ?? '').slice(0, 300)}`;
      });
      const firstTarget = violation.nodes[0]?.target as unknown;
      const targetText = Array.isArray(firstTarget)
        ? firstTarget.join(' ')
        : typeof firstTarget === 'string'
          ? firstTarget
          : '';
      const selectorValue = targetText.length > 0 ? targetText.slice(0, 2_000) : null;
      const base = buildIssue('A11Y_VIOLATION', pageUrl, {
        selector: selectorValue,
        discriminator: `axe\u0000${violation.id}`,
        messageSuffix: violation.help,
        evidence: {
          snippet: (violation.nodes[0]?.html ?? '').slice(0, 500),
          axe: {
            ruleId: violation.id,
            impact: violation.impact ?? null,
            help: violation.help.slice(0, 2_000),
            helpUrl: violation.helpUrl.slice(0, 2_000),
            nodes,
          },
        },
      });
      issues.push({ ...base, severity: axeSeverity(violation.impact) });
    }
    return { issues };
  } catch (error) {
    return {
      issues: [],
      error: error instanceof Error ? error.message.slice(0, 1_000) : String(error).slice(0, 1_000),
    };
  }
}
