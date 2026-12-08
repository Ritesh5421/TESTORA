import { preflightTarget, runScan } from '@wta/engine';
import type { WebsiteTestingEngine } from '@wta/contracts';

/**
 * The only place the backend touches the engine package. Tests inject a fake
 * implementation here, never through production code paths.
 */
export type EngineAdapter = Pick<WebsiteTestingEngine, 'preflightTarget' | 'runScan'>;

export const realEngine: EngineAdapter = {
  preflightTarget,
  runScan,
};
