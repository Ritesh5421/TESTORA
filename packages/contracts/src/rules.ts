import { z } from 'zod';
import type { IssueCategory, Severity, SeverityCounts } from './domain.js';

interface RuleDefinitionInput {
  category: IssueCategory;
  defaultSeverity: Severity;
  title: string;
  description: string;
  remediation: string;
}

/**
 * Canonical v1 rule catalog.
 *
 * Rule IDs are a public contract: the engine, backend, reports, frontend and MCP
 * all use these identifiers. Adding or renaming a rule requires a contract change.
 */
export const RULE_CATALOG = {
  NAV_HTTP_ERROR: {
    category: 'LINKS',
    defaultSeverity: 'HIGH',
    title: 'Page returned an HTTP error',
    description: 'The page responded with a 4xx or 5xx status code.',
    remediation:
      'Fix the server route or remove the link that points to this URL. Ensure the correct status code is returned.',
  },
  NAV_TIMEOUT: {
    category: 'LINKS',
    defaultSeverity: 'HIGH',
    title: 'Page timed out',
    description: 'The page did not finish loading within the configured navigation timeout.',
    remediation:
      'Investigate slow server responses, blocking scripts or resources that prevent the page from becoming usable.',
  },
  NAV_BLOCKED: {
    category: 'CRAWL',
    defaultSeverity: 'INFO',
    title: 'Page could not be tested',
    description:
      'The page was blocked by robots.txt, an authentication wall, a CAPTCHA or another access restriction.',
    remediation:
      'Confirm the restriction is intentional. Provide an authorized test environment if this page must be tested.',
  },
  LINK_BROKEN: {
    category: 'LINKS',
    defaultSeverity: 'HIGH',
    title: 'Broken link',
    description: 'A link points to a URL that returns a 4xx, 5xx or network failure response.',
    remediation:
      'Update the link target, restore the missing page, or add a permanent redirect to a working URL.',
  },
  LINK_TIMEOUT: {
    category: 'LINKS',
    defaultSeverity: 'MEDIUM',
    title: 'Link target timed out',
    description: 'A linked URL did not respond within the link-check timeout.',
    remediation:
      'Investigate server availability and response time for the linked URL, or remove the link if it is obsolete.',
  },
  LINK_REDIRECT_LOOP: {
    category: 'LINKS',
    defaultSeverity: 'HIGH',
    title: 'Redirect loop',
    description: 'A link enters a redirect cycle and never reaches a final destination.',
    remediation: 'Remove the circular redirect and point the link directly at the final URL.',
  },
  LINK_REDIRECT_CHAIN: {
    category: 'LINKS',
    defaultSeverity: 'LOW',
    title: 'Long redirect chain',
    description: 'A link passes through more than two redirects before reaching its destination.',
    remediation:
      'Update the link to the final URL and consolidate intermediate redirects to improve performance.',
  },
  LINK_BROKEN_ANCHOR: {
    category: 'LINKS',
    defaultSeverity: 'MEDIUM',
    title: 'In-page anchor does not exist',
    description: 'A same-page fragment link points to an element ID that is missing.',
    remediation:
      'Add the matching element ID or update the fragment to point to an existing section.',
  },
  IMAGE_BROKEN: {
    category: 'IMAGES',
    defaultSeverity: 'HIGH',
    title: 'Broken image',
    description: 'An image failed to load or has no intrinsic dimensions after loading.',
    remediation:
      'Fix the image path or server response, and provide a meaningful fallback for missing assets.',
  },
  CONSOLE_ERROR: {
    category: 'RUNTIME',
    defaultSeverity: 'LOW',
    title: 'Browser console error',
    description: 'The page logged an error to the browser console.',
    remediation:
      'Investigate the client-side error and fix the failing code path or missing resource.',
  },
  PAGE_EXCEPTION: {
    category: 'RUNTIME',
    defaultSeverity: 'HIGH',
    title: 'Uncaught JavaScript exception',
    description: 'The page raised an uncaught exception while loading or settling.',
    remediation:
      'Reproduce the exception, fix the failing script and add defensive error handling.',
  },
  RESOURCE_FAILED: {
    category: 'RUNTIME',
    defaultSeverity: 'MEDIUM',
    title: 'Resource request failed',
    description: 'A script, stylesheet, font, API request or other resource failed to load.',
    remediation:
      'Fix the resource URL or server response, remove the dependency or handle the failure gracefully.',
  },
  A11Y_VIOLATION: {
    category: 'ACCESSIBILITY',
    defaultSeverity: 'MEDIUM',
    title: 'Accessibility violation',
    description: 'axe-core detected a WCAG 2.1 A/AA violation on the page.',
    remediation:
      'Review the axe-core help link and node details, then correct the markup, labeling, contrast or keyboard behavior.',
  },
  FORM_CONTROL_NO_NAME: {
    category: 'FORMS',
    defaultSeverity: 'MEDIUM',
    title: 'Form control has no name',
    description:
      'A submittable form control has no name attribute, so its value cannot be submitted.',
    remediation:
      'Add a unique name attribute to every input, select and textarea that is submitted with the form.',
  },
  FORM_NO_SUBMIT: {
    category: 'FORMS',
    defaultSeverity: 'LOW',
    title: 'Form has no submit control',
    description: 'A form was found without a visible submit button or submit input.',
    remediation:
      'Add an accessible submit control, or remove the form markup if the element is not a real form.',
  },
  FORM_INSECURE_ACTION: {
    category: 'FORMS',
    defaultSeverity: 'HIGH',
    title: 'Form submits over an insecure connection',
    description:
      'A form posts to an http:// URL or to an external origin that is not explicitly allowed.',
    remediation:
      'Submit sensitive data over HTTPS to a trusted origin. Never send credentials or personal data over HTTP.',
  },
  FORM_DUPLICATE_ID: {
    category: 'FORMS',
    defaultSeverity: 'MEDIUM',
    title: 'Duplicate element ID in a form',
    description: 'Two or more elements in the same form share an ID, breaking labels and scripts.',
    remediation:
      'Make element IDs unique and update any for, aria-labelledby or script references.',
  },
  FORM_REQUIRED_NO_INDICATOR: {
    category: 'FORMS',
    defaultSeverity: 'LOW',
    title: 'Required field is not indicated',
    description:
      'A required control has no visible or programmatic indication that it is required.',
    remediation:
      'Add a visible required marker and the required or aria-required attribute, with an explanatory hint.',
  },
  PASSWORD_FIELD_INSECURE: {
    category: 'SECURITY',
    defaultSeverity: 'HIGH',
    title: 'Password field on an insecure page',
    description: 'A password input is present on a page served over HTTP.',
    remediation:
      'Serve the page and all form submissions over HTTPS. Redirect HTTP requests permanently to HTTPS.',
  },
  LAYOUT_HORIZONTAL_OVERFLOW: {
    category: 'LAYOUT',
    defaultSeverity: 'MEDIUM',
    title: 'Horizontal page overflow',
    description: 'The document is wider than the viewport, causing horizontal scrolling.',
    remediation:
      'Find the overflowing element, constrain its width and use responsive rules rather than fixed widths.',
  },
  LAYOUT_OFFSCREEN_CONTROL: {
    category: 'LAYOUT',
    defaultSeverity: 'MEDIUM',
    title: 'Interactive element outside the viewport',
    description: 'A visible interactive control is positioned outside the visible viewport.',
    remediation:
      'Adjust the layout so important controls remain visible at the tested viewport sizes.',
  },
  LAYOUT_OVERLAP: {
    category: 'LAYOUT',
    defaultSeverity: 'MEDIUM',
    title: 'Overlapping interactive elements',
    description: 'Two visible interactive elements overlap, which can make one unclickable.',
    remediation:
      'Fix spacing, z-index and positioning so interactive targets do not cover each other.',
  },
  LAYOUT_ZERO_SIZE_CONTROL: {
    category: 'LAYOUT',
    defaultSeverity: 'LOW',
    title: 'Zero-size interactive control',
    description:
      'An interactive element has no visible area, making it unusable for pointer users.',
    remediation: 'Give the control a visible size and content, or remove it if it is not needed.',
  },
  LAYOUT_SMALL_TAP_TARGET: {
    category: 'LAYOUT',
    defaultSeverity: 'LOW',
    title: 'Tap target is too small',
    description:
      'On a mobile viewport, an interactive control is smaller than the recommended size.',
    remediation:
      'Increase the control hit area to at least 24 by 24 CSS pixels, preferably 44 by 44 pixels.',
  },
  SEO_TITLE_LENGTH: {
    category: 'SEO',
    defaultSeverity: 'LOW',
    title: 'Page title length is outside the recommended range',
    description: 'The document title is missing, very short or longer than 60 characters.',
    remediation:
      'Write a unique, descriptive title between roughly 30 and 60 characters with the primary topic first.',
  },
  SEO_META_DESCRIPTION: {
    category: 'SEO',
    defaultSeverity: 'LOW',
    title: 'Meta description is missing or poorly sized',
    description:
      'The page has no meta description, or its description is outside the recommended range.',
    remediation:
      'Add a unique meta description between roughly 70 and 160 characters that summarizes the page.',
  },
  SEO_H1_STRUCTURE: {
    category: 'SEO',
    defaultSeverity: 'LOW',
    title: 'Heading structure is weak',
    description: 'The page has no H1 or more than one H1 element.',
    remediation:
      'Use exactly one descriptive H1 per page and maintain a logical heading hierarchy.',
  },
  SEO_VIEWPORT_MISSING: {
    category: 'SEO',
    defaultSeverity: 'MEDIUM',
    title: 'Viewport meta tag is missing',
    description:
      'The page does not declare a viewport, so mobile browsers may render it at desktop width.',
    remediation: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.',
  },
  SEO_DUPLICATE_TITLE: {
    category: 'SEO',
    defaultSeverity: 'LOW',
    title: 'Duplicate page title',
    description: 'Multiple pages in this run share the same document title.',
    remediation: 'Give each page a unique, descriptive title that reflects its content.',
  },
  SEO_NOINDEX: {
    category: 'SEO',
    defaultSeverity: 'INFO',
    title: 'Page is marked noindex',
    description: 'A robots meta tag or header prevents search engines from indexing the page.',
    remediation:
      'Confirm that excluding this page from search results is intentional. Remove the directive if not.',
  },
  SEC_HTTP_PAGE: {
    category: 'SECURITY',
    defaultSeverity: 'LOW',
    title: 'Page is served over HTTP',
    description: 'The page is not protected by TLS.',
    remediation:
      'Obtain a valid certificate, serve the site over HTTPS and redirect all HTTP traffic permanently.',
  },
  SEC_MISSING_HEADERS: {
    category: 'SECURITY',
    defaultSeverity: 'LOW',
    title: 'Security headers are missing',
    description: 'One or more common defensive response headers are absent.',
    remediation:
      'Add Content-Security-Policy, X-Content-Type-Options, Referrer-Policy and HSTS on HTTPS responses.',
  },
  SEC_MIXED_CONTENT: {
    category: 'SECURITY',
    defaultSeverity: 'MEDIUM',
    title: 'Mixed content',
    description: 'A page served over HTTPS requests one or more resources over HTTP.',
    remediation: 'Change all subresource URLs to HTTPS and update embedded third-party assets.',
  },
  PERF_SLOW_LOAD: {
    category: 'PERFORMANCE',
    defaultSeverity: 'MEDIUM',
    title: 'Slow page load',
    description: 'The page load event exceeded the configured performance threshold.',
    remediation:
      'Reduce blocking scripts, optimize server response time, compress assets and defer non-critical work.',
  },
  PERF_LARGE_RESOURCE: {
    category: 'PERFORMANCE',
    defaultSeverity: 'LOW',
    title: 'Oversized resource',
    description: 'A single resource is larger than the recommended transfer size.',
    remediation:
      'Compress or resize the asset, split large bundles and load non-critical media lazily.',
  },
  PERF_MANY_REQUESTS: {
    category: 'PERFORMANCE',
    defaultSeverity: 'LOW',
    title: 'Many network requests',
    description: 'The page issued an unusually high number of resource requests.',
    remediation:
      'Combine or remove unnecessary assets, use sprites or icon fonts where appropriate and cache aggressively.',
  },
  PERF_LARGE_DOM: {
    category: 'PERFORMANCE',
    defaultSeverity: 'LOW',
    title: 'Oversized DOM',
    description: 'The page contains a large number of DOM nodes.',
    remediation:
      'Virtualize long lists, remove hidden or duplicated markup and simplify deeply nested structures.',
  },
  CONTENT_PLACEHOLDER: {
    category: 'CONTENT',
    defaultSeverity: 'LOW',
    title: 'Placeholder content detected',
    description: 'Visible text contains lorem ipsum or under-construction style placeholder copy.',
    remediation: 'Replace placeholder copy with final content before publishing the page.',
  },
  CONTENT_EMPTY_PAGE: {
    category: 'CONTENT',
    defaultSeverity: 'HIGH',
    title: 'Page has little or no visible content',
    description: 'The page contains almost no visible text after rendering.',
    remediation:
      'Confirm the route is implemented and renders meaningful content for users and search engines.',
  },
  CONTENT_PLACEHOLDER_LINK: {
    category: 'CONTENT',
    defaultSeverity: 'MEDIUM',
    title: 'Placeholder link',
    description:
      'A link uses #, javascript:void or another placeholder target instead of a real destination.',
    remediation:
      'Point the link at a real page, or render a button if the action is not navigation.',
  },
  CRAWL_LIMIT_REACHED: {
    category: 'CRAWL',
    defaultSeverity: 'INFO',
    title: 'Crawl limit reached',
    description:
      'The run stopped discovering new pages because a page, depth or time limit was reached.',
    remediation:
      'Increase the configured limits for a deeper audit, or narrow the scope with include and exclude patterns.',
  },
  CRAWL_ROBOTS_BLOCKED: {
    category: 'CRAWL',
    defaultSeverity: 'INFO',
    title: 'Pages blocked by robots.txt',
    description:
      'One or more same-origin pages were not crawled because robots.txt disallows them.',
    remediation:
      'Confirm that the robots.txt rules are intentional. Use an authorized staging environment if these pages need testing.',
  },
} as const satisfies Record<string, RuleDefinitionInput>;

export type RuleId = keyof typeof RULE_CATALOG;

export type RuleDefinitionResolved = {
  id: RuleId;
  category: IssueCategory;
  defaultSeverity: Severity;
  title: string;
  description: string;
  remediation: string;
};

export const RULE_IDS = Object.keys(RULE_CATALOG) as RuleId[];

export const RULES: RuleDefinitionResolved[] = RULE_IDS.map((id) => {
  const definition = RULE_CATALOG[id];
  return {
    id,
    category: definition.category,
    defaultSeverity: definition.defaultSeverity,
    title: definition.title,
    description: definition.description,
    remediation: definition.remediation,
  };
});

export const RULE_BY_ID = Object.fromEntries(RULES.map((rule) => [rule.id, rule])) as Record<
  RuleId,
  RuleDefinitionResolved
>;

export const ruleIdSchema = z.custom<RuleId>(
  (value) => typeof value === 'string' && Object.hasOwn(RULE_CATALOG, value),
  { message: 'Unknown rule ID' },
);

export const SEVERITY_ORDER: Record<Severity, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  INFO: 4,
};

export const SEVERITY_WEIGHTS: Record<Severity, number> = {
  CRITICAL: 10,
  HIGH: 5,
  MEDIUM: 2,
  LOW: 0.5,
  INFO: 0,
};

export const SCORING_VERSION = '1.0';
export const SCORE_MAX = 100;
export const SCORE_PENALTY_FACTOR = 4;

/**
 * Transparent heuristic health score. This is not a Lighthouse score.
 * Weighted findings are normalized by the number of crawled pages.
 */
export function computeHealthScore(pagesCrawled: number, counts: SeverityCounts): number {
  const weighted = (Object.keys(SEVERITY_WEIGHTS) as Severity[]).reduce(
    (total, severity) => total + counts[severity] * SEVERITY_WEIGHTS[severity],
    0,
  );
  const pages = Math.max(1, pagesCrawled);
  return Math.max(0, Math.round(SCORE_MAX - (weighted / pages) * SCORE_PENALTY_FACTOR));
}

export function severityForAxeImpact(impact: string | null | undefined): Severity {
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
