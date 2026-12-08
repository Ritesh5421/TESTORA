import { z } from 'zod';
import type {
  CheckSummary,
  IssueCategory,
  IssueEvidence,
  PageClassification,
  Severity,
  SeverityCounts,
} from './domain.js';
import type { CrawlConfig, UrlPolicy } from './config.js';

export const PREFLIGHT_FAILURE_CODES = [
  'INVALID_URL',
  'BLOCKED_SCHEME',
  'CREDENTIALS_NOT_ALLOWED',
  'PRIVATE_ADDRESS',
  'DNS_FAILURE',
  'UNRESOLVABLE_HOST',
  'URL_TOO_LONG',
] as const;
export type PreflightFailureCode = (typeof PREFLIGHT_FAILURE_CODES)[number];

export const preflightResultSchema = z.discriminatedUnion('ok', [
  z
    .object({
      ok: z.literal(true),
      normalizedUrl: z.string().min(1),
      origin: z.string().min(1),
      host: z.string().min(1),
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      code: z.enum(PREFLIGHT_FAILURE_CODES),
      message: z.string().min(1).max(1_000),
    })
    .strict(),
]);
export type PreflightResult = z.infer<typeof preflightResultSchema>;

export const COMPLETED_PAGE_STATUSES = ['CRAWLED', 'FAILED', 'BLOCKED', 'SKIPPED'] as const;
export type CompletedPageStatus = (typeof COMPLETED_PAGE_STATUSES)[number];

export interface ViewportScreenshot {
  viewport: string;
  artifactId: string;
}

export interface PageResult {
  url: string;
  finalUrl: string;
  depth: number;
  httpStatus: number | null;
  title: string | null;
  classification: PageClassification;
  classificationConfidence: number;
  status: CompletedPageStatus;
  loadMs: number | null;
  wordCount: number | null;
  domNodes: number | null;
  checkSummary: CheckSummary[];
  screenshots: ViewportScreenshot[];
  blockedReason: string | null;
  error: string | null;
  redirectChain: string[];
}

export interface IssueDraft {
  ruleId: string;
  category: IssueCategory;
  severity: Severity;
  title: string;
  description: string;
  remediation: string;
  pageUrl: string;
  selector: string | null;
  viewport: string | null;
  fingerprint: string;
  evidence: IssueEvidence;
}

export interface ArtifactInput {
  runId: string;
  pageUrl: string | null;
  kind: 'PAGE_SCREENSHOT' | 'ISSUE_SCREENSHOT' | 'DOM_SNAPSHOT';
  suggestedName: string;
  mimeType: string;
  data: Uint8Array;
  width: number | null;
  height: number | null;
  viewport: string | null;
}

export interface ArtifactRef {
  id: string;
  kind: 'PAGE_SCREENSHOT' | 'ISSUE_SCREENSHOT' | 'DOM_SNAPSHOT';
  mimeType: string;
  bytes: number;
}

export interface RunProgress {
  phase: 'PREFLIGHT' | 'DISCOVERY' | 'TESTING' | 'REPORTING' | 'DONE';
  percent: number;
  pagesDiscovered: number;
  pagesCompleted: number;
  pagesFailed: number;
  issuesFound: number;
  currentUrl: string | null;
  message: string | null;
}

export type EngineEvent =
  | {
      type: 'run.started';
      runId: string;
      startUrl: string;
      at: string;
    }
  | {
      type: 'page.discovered';
      runId: string;
      url: string;
      normalizedUrl: string;
      depth: number;
      at: string;
    }
  | {
      type: 'page.started';
      runId: string;
      url: string;
      depth: number;
      at: string;
    }
  | {
      type: 'run.progress';
      runId: string;
      progress: RunProgress;
      at: string;
    }
  | {
      type: 'run.log';
      runId: string;
      level: 'debug' | 'info' | 'warn' | 'error';
      message: string;
      at: string;
    }
  | {
      type: 'run.finished';
      runId: string;
      summary: ScanSummary;
      at: string;
    };

export interface ScanRequest {
  runId: string;
  projectId: string;
  startUrl: string;
  config: CrawlConfig;
  policy: UrlPolicy;
  signal: AbortSignal;
}

export interface EngineHooks {
  /**
   * Hooks may be asynchronous. The engine awaits each event before emitting the
   * next one so persistence layers never observe reordered or concurrent events.
   */
  onEvent(event: EngineEvent): void | Promise<void>;
  onArtifact(input: ArtifactInput): Promise<ArtifactRef>;
  onPage(page: PageResult): Promise<void>;
  onIssue(issue: IssueDraft): Promise<void>;
}

export interface ScanSummary {
  runId: string;
  status: 'COMPLETED' | 'FAILED' | 'CANCELLED';
  pagesDiscovered: number;
  pagesCrawled: number;
  pagesFailed: number;
  issuesFound: number;
  severityCounts: SeverityCounts;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  limitsReached: string[];
  error: string | null;
}

export interface WebsiteTestingEngine {
  preflightTarget(url: string, policy: UrlPolicy): Promise<PreflightResult>;
  runScan(request: ScanRequest, hooks: EngineHooks): Promise<ScanSummary>;
}
