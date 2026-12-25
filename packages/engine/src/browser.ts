import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import type { CrawlConfig, UrlPolicy } from '@wta/contracts';
import { isRequestAllowed } from './ssrf.js';

export interface BrowserSession {
  browser: Browser;
  context: BrowserContext;
  newPage(): Promise<Page>;
  close(): Promise<void>;
}

/**
 * Creates an isolated Chromium session for a single scan. Every HTTP request,
 * including subresources and redirects, passes through the SSRF route guard.
 */
export async function createBrowserSession(
  config: CrawlConfig,
  policy: UrlPolicy,
): Promise<BrowserSession> {
  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-dev-shm-usage', '--disable-gpu'],
  });

  const primaryViewport = config.viewports[0] ?? { name: 'desktop', width: 1_440, height: 900 };
  const context = await browser.newContext({
    viewport: { width: primaryViewport.width, height: primaryViewport.height },
    userAgent: config.userAgent,
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    acceptDownloads: false,
    javaScriptEnabled: true,
    ignoreHTTPSErrors: false,
  });

  await context.addInitScript(() => {
    const style = document.createElement('style');
    style.textContent = `*, *::before, *::after {
      animation-duration: 0s !important;
      animation-delay: 0s !important;
      transition-duration: 0s !important;
      transition-delay: 0s !important;
      scroll-behavior: auto !important;
      caret-color: transparent !important;
    }`;
    document.addEventListener('DOMContentLoaded', () => {
      document.head.append(style);
    });
  });

  let activePage: Page | null = null;
  let creatingPage = false;

  await context.route('**/*', async (route) => {
    const requestUrl = route.request().url();
    if (await isRequestAllowed(requestUrl, policy)) {
      await route.continue().catch(() => undefined);
    } else {
      await route.abort('blockedbyclient').catch(() => undefined);
    }
  });

  context.on('page', (page) => {
    // Close popups opened by scanned pages, but leave auxiliary pages created
    // by tooling (for example axe-core's aggregation page) alone. Auxiliary
    // pages have no opener and are cleaned up by their owner.
    void (async () => {
      try {
        const opener = await page.opener();
        if (!creatingPage && activePage && page !== activePage && opener !== null) {
          await page.close().catch(() => undefined);
        }
      } catch {
        // Page or context already gone; nothing to clean up.
      }
    })();
  });

  context.on('download', (download) => {
    void download.cancel().catch(() => undefined);
  });

  return {
    browser,
    context,
    async newPage() {
      creatingPage = true;
      let page: Page;
      try {
        page = await context.newPage();
      } finally {
        creatingPage = false;
      }
      activePage = page;
      page.setDefaultTimeout(config.pageTimeoutMs);
      page.setDefaultNavigationTimeout(config.navigationTimeoutMs);
      page.on('dialog', (dialog) => {
        void dialog.dismiss().catch(() => undefined);
      });
      return page;
    },
    async close() {
      await context.close().catch(() => undefined);
      await browser.close().catch(() => undefined);
    },
  };
}
