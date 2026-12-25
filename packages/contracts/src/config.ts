import { z } from 'zod';

export const VIEWPORT_NAMES = ['desktop', 'tablet', 'mobile'] as const;
export type ViewportName = (typeof VIEWPORT_NAMES)[number];

export const CHECK_IDS = [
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
] as const;
export type CheckId = (typeof CHECK_IDS)[number];

export const HARD_LIMITS = {
  maxPages: 200,
  maxDepth: 10,
  maxConcurrency: 4,
  maxRunDurationMs: 30 * 60 * 1000,
  maxPageTimeoutMs: 120_000,
  maxScreenshotHeightPx: 20_000,
  maxUrlLength: 2_048,
  maxViewports: 3,
} as const;

export const DEFAULT_USER_AGENT =
  'TestoraBot/1.0 (deterministic authorized website testing; no-llm)';

export const viewportSchema = z
  .object({
    name: z.enum(VIEWPORT_NAMES),
    width: z.number().int().min(320).max(3_840),
    height: z.number().int().min(320).max(4_320),
  })
  .strict();

export type Viewport = z.infer<typeof viewportSchema>;

export const DEFAULT_VIEWPORTS: Viewport[] = [
  { name: 'desktop', width: 1_440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
];

export const checksConfigSchema = z
  .object({
    navigation: z.boolean().default(true),
    links: z.boolean().default(true),
    images: z.boolean().default(true),
    console: z.boolean().default(true),
    accessibility: z.boolean().default(true),
    forms: z.boolean().default(true),
    layout: z.boolean().default(true),
    seo: z.boolean().default(true),
    security: z.boolean().default(true),
    performance: z.boolean().default(true),
    content: z.boolean().default(true),
  })
  .strict();

export type ChecksConfig = z.infer<typeof checksConfigSchema>;

/**
 * Crawl and test configuration.
 *
 * Parsing an empty object produces the complete default configuration.
 * Hard limits are enforced here so no caller can exceed safe bounds.
 */
export const crawlConfigSchema = z
  .object({
    maxPages: z.number().int().min(1).max(HARD_LIMITS.maxPages).default(25),
    maxDepth: z.number().int().min(0).max(HARD_LIMITS.maxDepth).default(3),
    pageTimeoutMs: z.number().int().min(5_000).max(HARD_LIMITS.maxPageTimeoutMs).default(30_000),
    navigationTimeoutMs: z
      .number()
      .int()
      .min(5_000)
      .max(HARD_LIMITS.maxPageTimeoutMs)
      .default(30_000),
    settleMs: z.number().int().min(250).max(10_000).default(750),
    concurrency: z.number().int().min(1).max(HARD_LIMITS.maxConcurrency).default(2),
    requestDelayMs: z.number().int().min(0).max(5_000).default(250),
    respectRobotsTxt: z.boolean().default(true),
    allowSubdomains: z.boolean().default(false),
    includePatterns: z.array(z.string().min(1).max(300)).max(25).default([]),
    excludePatterns: z.array(z.string().min(1).max(300)).max(25).default([]),
    ignoreQueryParams: z
      .array(z.string().min(1).max(100))
      .max(50)
      .default([
        'utm_source',
        'utm_medium',
        'utm_campaign',
        'utm_term',
        'utm_content',
        'fbclid',
        'gclid',
        'msclkid',
        'ref',
      ]),
    maxQueryVariantsPerPath: z.number().int().min(1).max(20).default(3),
    maxRedirects: z.number().int().min(0).max(10).default(5),
    viewports: z
      .array(viewportSchema)
      .min(1)
      .max(HARD_LIMITS.maxViewports)
      .default(DEFAULT_VIEWPORTS),
    checks: checksConfigSchema.default({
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
    }),
    checkExternalLinks: z.boolean().default(false),
    maxExternalLinks: z.number().int().min(0).max(200).default(25),
    captureScreenshots: z.boolean().default(true),
    captureDomSnapshots: z.boolean().default(false),
    screenshotMaxHeightPx: z
      .number()
      .int()
      .min(500)
      .max(HARD_LIMITS.maxScreenshotHeightPx)
      .default(8_000),
    scrollToLoadLazyContent: z.boolean().default(true),
    maxRunDurationMs: z
      .number()
      .int()
      .min(30_000)
      .max(HARD_LIMITS.maxRunDurationMs)
      .default(10 * 60 * 1000),
    userAgent: z.string().min(10).max(250).default(DEFAULT_USER_AGENT),
  })
  .strict();

export type CrawlConfig = z.output<typeof crawlConfigSchema>;
export type CrawlConfigInput = z.input<typeof crawlConfigSchema>;

export const DEFAULT_CRAWL_CONFIG: CrawlConfig = crawlConfigSchema.parse({});

export const urlPolicySchema = z
  .object({
    /** Only enable for automated tests against local fixtures. Never in production. */
    allowPrivateTargets: z.boolean().default(false),
    maxUrlLength: z.number().int().min(64).max(8_192).default(HARD_LIMITS.maxUrlLength),
  })
  .strict();

export type UrlPolicy = z.output<typeof urlPolicySchema>;
export type UrlPolicyInput = z.input<typeof urlPolicySchema>;

export const DEFAULT_URL_POLICY: UrlPolicy = urlPolicySchema.parse({});
