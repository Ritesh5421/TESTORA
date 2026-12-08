import robotsParser from 'robots-parser';
import type { UrlPolicy } from '@wta/contracts';
import { assertUrlSecurity } from './ssrf.js';

const ROBOTS_TIMEOUT_MS = 8_000;

export class RobotsGate {
  private readonly origin: string;
  private readonly userAgent: string;
  private readonly policy: UrlPolicy;
  private readonly signal: AbortSignal;
  private parser: ReturnType<typeof robotsParser> | null = null;
  private allowAll = true;

  constructor(origin: string, userAgent: string, policy: UrlPolicy, signal: AbortSignal) {
    this.origin = origin;
    this.userAgent = userAgent;
    this.policy = policy;
    this.signal = signal;
  }

  async load(): Promise<void> {
    const robotsUrl = new URL('/robots.txt', this.origin).toString();
    try {
      await assertUrlSecurity(robotsUrl, this.policy);
      const response = await fetch(robotsUrl, {
        headers: { 'user-agent': this.userAgent },
        signal: AbortSignal.any([this.signal, AbortSignal.timeout(ROBOTS_TIMEOUT_MS)]),
        redirect: 'follow',
      });

      if (response.status === 404 || response.status === 410) {
        this.allowAll = true;
        return;
      }
      if (response.status === 401 || response.status === 403) {
        this.allowAll = false;
        return;
      }
      if (!response.ok) {
        // Treat server errors as a temporary full disallow, matching common crawler policy.
        this.allowAll = false;
        return;
      }

      const body = await response.text();
      this.parser = robotsParser(robotsUrl, body);
      this.allowAll = false;
    } catch {
      // Network failures are treated conservatively: do not crawl.
      this.allowAll = false;
    }
  }

  isAllowed(url: string): boolean {
    if (this.allowAll) return true;
    if (!this.parser) return false;
    return this.parser.isAllowed(url, this.userAgent) !== false;
  }

  crawlDelayMs(): number | null {
    const delay = this.parser?.getCrawlDelay(this.userAgent);
    return typeof delay === 'number' && Number.isFinite(delay) && delay > 0
      ? Math.min(delay * 1_000, 10_000)
      : null;
  }
}
