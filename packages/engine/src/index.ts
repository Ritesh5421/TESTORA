import type {
  EngineHooks,
  PreflightResult,
  ScanRequest,
  ScanSummary,
  UrlPolicy,
  WebsiteTestingEngine,
} from '@wta/contracts';

/**
 * Phase 0 public API skeleton.
 * The Automation Engineer replaces the thrown errors with the real implementation.
 */
export async function preflightTarget(_url: string, _policy: UrlPolicy): Promise<PreflightResult> {
  throw new Error('Engine not implemented yet (Phase 0 skeleton)');
}

export async function runScan(_request: ScanRequest, _hooks: EngineHooks): Promise<ScanSummary> {
  throw new Error('Engine not implemented yet (Phase 0 skeleton)');
}

export const websiteTestingEngine: WebsiteTestingEngine = {
  preflightTarget,
  runScan,
};
