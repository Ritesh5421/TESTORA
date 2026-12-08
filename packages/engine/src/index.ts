import type { WebsiteTestingEngine } from '@wta/contracts';
import { preflightTarget } from './preflight.js';
import { runScan } from './scan.js';

export { preflightTarget } from './preflight.js';
export { runScan } from './scan.js';
export { normalizeUrl, isSameSite } from './url.js';
export { isPrivateAddress } from './ssrf.js';

/**
 * Public engine surface. The backend must consume only this object and must
 * never deep-import engine internals.
 */
export const websiteTestingEngine: WebsiteTestingEngine = {
  preflightTarget,
  runScan,
};
