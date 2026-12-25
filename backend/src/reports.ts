import type {
  Artifact as PrismaArtifact,
  Issue as PrismaIssue,
  IssueOccurrence as PrismaIssueOccurrence,
  Page as PrismaPage,
  PrismaClient,
  TestRun as PrismaTestRun,
} from '@prisma/client';
import {
  CHECK_IDS,
  ISSUE_CATEGORIES,
  REPORT_SCHEMA_VERSION,
  RULE_BY_ID,
  RULES,
  SCORING_VERSION,
  crawlConfigSchema,
  issueEvidenceSchema,
  reportDocumentSchema,
  type CheckId,
  type IssueCategory,
  type ReportDocument,
  type ReportFormat,
  type RuleId,
  type SeverityCounts,
} from '@wta/contracts';
import type { LocalArtifactStorage } from './storage.js';

type ReportRun = PrismaTestRun & { project: { name: string; baseUrl: string } };
type IssueWithOccurrences = PrismaIssue & {
  occurrenceRows: Array<PrismaIssueOccurrence & { page: Pick<PrismaPage, 'url'> }>;
};

const RULE_CATALOG_VERSION = '1.0';
const REPORT_LIMITATIONS = [
  'Automated checks cannot replace a manual accessibility, security or usability review.',
  'Form submissions, authentication flows, CAPTCHAs and account-gated pages are out of scope.',
  'Only same-origin pages reachable from the authorized start URL are tested.',
  'Results describe the site state and crawl configuration at the time of the scan.',
];

const FORMAT_DETAILS: Record<
  ReportFormat,
  { kind: 'REPORT_HTML' | 'REPORT_JSON' | 'REPORT_CSV'; mimeType: string; extension: string }
> = {
  html: { kind: 'REPORT_HTML', mimeType: 'text/html; charset=utf-8', extension: 'html' },
  json: { kind: 'REPORT_JSON', mimeType: 'application/json; charset=utf-8', extension: 'json' },
  csv: { kind: 'REPORT_CSV', mimeType: 'text/csv; charset=utf-8', extension: 'csv' },
};

export interface ReportExport {
  artifact: PrismaArtifact;
  document: ReportDocument;
  data: Buffer;
}

function emptyCategoryCounts(): Record<IssueCategory, number> {
  return Object.fromEntries(ISSUE_CATEGORIES.map((category) => [category, 0])) as Record<
    IssueCategory,
    number
  >;
}

function emptySeverityCounts(): SeverityCounts {
  return { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFO: 0 };
}

function buildDocument(
  run: ReportRun,
  pages: PrismaPage[],
  issues: IssueWithOccurrences[],
): ReportDocument {
  const severityCounts = emptySeverityCounts();
  const categoryCounts = emptyCategoryCounts();
  for (const issue of issues) {
    severityCounts[issue.severity] += 1;
    categoryCounts[issue.category] += 1;
  }

  const coverage = new Map<CheckId, { pagesRun: number; pagesSkipped: number; findings: number }>();
  for (const check of CHECK_IDS) {
    coverage.set(check, { pagesRun: 0, pagesSkipped: 0, findings: 0 });
  }
  for (const page of pages) {
    const summaries = Array.isArray(page.checkSummary) ? page.checkSummary : [];
    for (const raw of summaries) {
      if (typeof raw !== 'object' || raw === null) continue;
      const entry = raw as { check?: unknown; status?: unknown; findings?: unknown };
      if (typeof entry.check !== 'string') continue;
      const bucket = coverage.get(entry.check as CheckId);
      if (!bucket) continue;
      if (entry.status === 'SKIPPED') {
        bucket.pagesSkipped += 1;
      } else {
        bucket.pagesRun += 1;
        if (typeof entry.findings === 'number' && Number.isFinite(entry.findings)) {
          bucket.findings += Math.max(0, Math.trunc(entry.findings));
        }
      }
    }
  }

  const usedRules = new Set(issues.map((issue) => issue.ruleId));
  const durationMs =
    run.startedAt && run.finishedAt
      ? Math.max(0, run.finishedAt.getTime() - run.startedAt.getTime())
      : null;

  return reportDocumentSchema.parse({
    meta: {
      schemaVersion: REPORT_SCHEMA_VERSION,
      generatedAt: new Date().toISOString(),
      scoringVersion: SCORING_VERSION,
      ruleCatalogVersion: RULE_CATALOG_VERSION,
    },
    run: {
      id: run.id,
      projectId: run.projectId,
      projectName: run.project.name,
      baseUrl: run.project.baseUrl,
      startUrl: run.startUrl,
      status: run.status,
      startedAt: run.startedAt?.toISOString() ?? null,
      finishedAt: run.finishedAt?.toISOString() ?? null,
      durationMs,
      score: run.score,
      config: crawlConfigSchema.parse(run.config),
    },
    summary: {
      pagesDiscovered: run.pagesDiscovered,
      pagesCrawled: run.pagesCrawled,
      pagesFailed: run.pagesFailed,
      issuesTotal: issues.length,
      severityCounts,
      categoryCounts,
      checkCoverage: CHECK_IDS.map((check) => ({
        check,
        ...(coverage.get(check) ?? { pagesRun: 0, pagesSkipped: 0, findings: 0 }),
      })),
      score: run.score,
    },
    pages: pages.map((page) => ({
      id: page.id,
      url: page.url,
      finalUrl: page.finalUrl,
      httpStatus: page.httpStatus,
      title: page.title,
      classification: page.classification,
      depth: page.depth,
      loadMs: page.loadMs,
      status: page.status,
      issueCount: page.issueCount,
      screenshots: Array.isArray(page.screenshots)
        ? (page.screenshots as Array<{ viewport: string; artifactId: string }>)
        : [],
    })),
    issues: issues.map((issue) => ({
      id: issue.id,
      ruleId: issue.ruleId as RuleId,
      category: issue.category,
      severity: issue.severity,
      title: issue.title,
      description: issue.description,
      remediation: issue.remediation,
      status: issue.status,
      pageUrl: issue.pageUrl,
      selector: issue.selector,
      evidence: issueEvidenceSchema.safeParse(issue.evidence).data ?? {},
      occurrences: issue.occurrenceRows.map((occurrence) => ({
        pageId: occurrence.pageId,
        pageUrl: occurrence.page.url,
        selector: occurrence.selector,
        count: occurrence.count,
      })),
    })),
    ruleCatalog: RULES.filter((rule) => usedRules.has(rule.id)),
    limitations: REPORT_LIMITATIONS,
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function formatDate(value: string | null): string {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString().replace('T', ' ').slice(0, 19);
}

function severityClass(severity: string): string {
  return `severity-${severity.toLowerCase()}`;
}

/** Standalone HTML report. Every value from the scan is escaped. */
export function renderReportHtml(document: ReportDocument): string {
  const severityRows = Object.entries(document.summary.severityCounts)
    .map(
      ([severity, count]) => `<div class="stat ${severityClass(severity)}">
        <span class="stat-value">${count}</span>
        <span class="stat-label">${escapeHtml(severity)}</span>
      </div>`,
    )
    .join('');

  const issueCards = document.issues
    .map((issue) => {
      const occurrences = issue.occurrences.length
        ? issue.occurrences
            .map(
              (occurrence) =>
                `<li><code>${escapeHtml(occurrence.pageUrl)}</code>${
                  occurrence.selector ? ` — <code>${escapeHtml(occurrence.selector)}</code>` : ''
                } (${occurrence.count}×)</li>`,
            )
            .join('')
        : '<li>No occurrence details were recorded.</li>';
      return `<article class="issue ${severityClass(issue.severity)}">
        <header>
          <span class="badge">${escapeHtml(issue.severity)}</span>
          <span class="badge badge-muted">${escapeHtml(issue.category)}</span>
          <h3>${escapeHtml(issue.title)}</h3>
        </header>
        <p>${escapeHtml(issue.description)}</p>
        <p><strong>Rule:</strong> <code>${escapeHtml(issue.ruleId)}</code>
          &nbsp; <strong>Status:</strong> ${escapeHtml(issue.status)}
          &nbsp; <strong>Occurrences:</strong> ${issue.occurrences.reduce(
            (total, occurrence) => total + occurrence.count,
            0,
          )}</p>
        <p><strong>Where:</strong> <code>${escapeHtml(safeText(issue.pageUrl))}</code>${
          issue.selector ? ` — <code>${escapeHtml(issue.selector)}</code>` : ''
        }</p>
        <p><strong>Remediation:</strong> ${escapeHtml(issue.remediation)}</p>
        ${issue.evidence.snippet ? `<pre>${escapeHtml(issue.evidence.snippet)}</pre>` : ''}
        <details><summary>Affected pages</summary><ul>${occurrences}</ul></details>
      </article>`;
    })
    .join('');

  const pageRows = document.pages
    .map(
      (page) => `<tr>
        <td><code>${escapeHtml(page.url)}</code></td>
        <td>${escapeHtml(safeText(page.title))}</td>
        <td>${escapeHtml(page.classification)}</td>
        <td>${escapeHtml(page.status)}</td>
        <td class="number">${page.httpStatus ?? '—'}</td>
        <td class="number">${page.issueCount}</td>
      </tr>`,
    )
    .join('');

  const coverageRows = document.summary.checkCoverage
    .map(
      (coverage) => `<tr>
        <td>${escapeHtml(coverage.check)}</td>
        <td class="number">${coverage.pagesRun}</td>
        <td class="number">${coverage.pagesSkipped}</td>
        <td class="number">${coverage.findings}</td>
      </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(document.run.projectName)} — Testora report</title>
<style>
  :root { color-scheme: light; --border: #d9dee7; --muted: #5b6575; --ink: #172033; --bg: #f5f7fb; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px; background: var(--bg); color: var(--ink); font: 15px/1.55 system-ui, -apple-system, Segoe UI, sans-serif; }
  main { max-width: 1100px; margin: 0 auto; }
  header.page { margin-bottom: 24px; }
  h1 { margin: 0 0 4px; font-size: 32px; letter-spacing: -0.02em; }
  h2 { margin: 32px 0 12px; font-size: 22px; }
  h3 { margin: 0; font-size: 17px; }
  .meta { color: var(--muted); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; }
  .stat, .panel { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
  .stat-value { display: block; font-size: 26px; font-weight: 700; }
  .stat-label { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: .08em; }
  .severity-critical { border-left: 4px solid #991b1b; }
  .severity-high { border-left: 4px solid #dc2626; }
  .severity-medium { border-left: 4px solid #d97706; }
  .severity-low { border-left: 4px solid #2563eb; }
  .severity-info { border-left: 4px solid #64748b; }
  .issue { background: #fff; border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 12px; }
  .issue header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 10px; }
  .badge { background: #eef2f7; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 700; letter-spacing: .05em; }
  .badge-muted { color: var(--muted); }
  code { background: #eef2f7; border-radius: 4px; padding: 1px 4px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; overflow-wrap: anywhere; }
  pre { background: #0f172a; color: #e2e8f0; border-radius: 8px; padding: 12px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
  th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { background: #eef2f7; font-size: 12px; text-transform: uppercase; letter-spacing: .05em; }
  tr:last-child td { border-bottom: 0; }
  .number { text-align: right; }
  ul { margin: 8px 0 0; padding-left: 22px; }
  footer { margin-top: 36px; color: var(--muted); font-size: 12px; }
  @media (max-width: 640px) { body { padding: 16px; } table { font-size: 12px; } th, td { padding: 7px 8px; } }
</style>
</head>
<body>
<main>
  <header class="page">
    <h1>${escapeHtml(document.run.projectName)}</h1>
    <div class="meta">${escapeHtml(document.run.baseUrl)}</div>
    <div class="meta">Run <code>${escapeHtml(document.run.id)}</code> · ${escapeHtml(document.run.status)} · Generated ${escapeHtml(formatDate(document.meta.generatedAt))}</div>
  </header>

  <section class="grid">
    <div class="stat"><span class="stat-value">${document.summary.issuesTotal}</span><span class="stat-label">Issues</span></div>
    <div class="stat"><span class="stat-value">${document.summary.pagesCrawled}</span><span class="stat-label">Pages crawled</span></div>
    <div class="stat"><span class="stat-value">${document.summary.pagesFailed}</span><span class="stat-label">Pages failed</span></div>
    <div class="stat"><span class="stat-value">${document.summary.score ?? '—'}</span><span class="stat-label">Heuristic score</span></div>
  </section>

  <h2>Severity breakdown</h2>
  <section class="grid">${severityRows}</section>

  <h2>Issues</h2>
  ${issueCards || '<div class="panel">No issues were found in this run.</div>'}

  <h2>Pages</h2>
  <table>
    <thead><tr><th>URL</th><th>Title</th><th>Type</th><th>Status</th><th class="number">HTTP</th><th class="number">Issues</th></tr></thead>
    <tbody>${pageRows}</tbody>
  </table>

  <h2>Check coverage</h2>
  <table>
    <thead><tr><th>Check</th><th class="number">Pages run</th><th class="number">Pages skipped</th><th class="number">Findings</th></tr></thead>
    <tbody>${coverageRows}</tbody>
  </table>

  <h2>Limitations</h2>
  <ul>${document.limitations.map((limitation) => `<li>${escapeHtml(limitation)}</li>`).join('')}</ul>

  <footer>
    Testora · Report schema ${escapeHtml(document.meta.schemaVersion)} · scoring ${escapeHtml(document.meta.scoringVersion)} · rule catalog ${escapeHtml(document.meta.ruleCatalogVersion)}.
    The score is a transparent heuristic and is not a Lighthouse score.
  </footer>
</main>
</body>
</html>`;
}

/**
 * Quotes a CSV cell and neutralizes spreadsheet formula injection. Cells that
 * begin with a formula trigger or control character are prefixed with an
 * apostrophe so spreadsheet software treats them as text.
 */
export function csvCell(value: unknown): string {
  let text = safeText(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** One row per issue, including occurrence context and evidence. */
export function renderReportCsv(document: ReportDocument): string {
  const header = [
    'issueId',
    'ruleId',
    'category',
    'severity',
    'status',
    'title',
    'description',
    'remediation',
    'pageUrl',
    'selector',
    'occurrences',
    'affectedPages',
    'evidenceSnippet',
  ];
  const rows = document.issues.map((issue) => [
    issue.id,
    issue.ruleId,
    issue.category,
    issue.severity,
    issue.status,
    issue.title,
    issue.description,
    issue.remediation,
    issue.pageUrl,
    issue.selector,
    issue.occurrences.reduce((total, occurrence) => total + occurrence.count, 0),
    issue.occurrences
      .map(
        (occurrence) =>
          `${occurrence.pageUrl}${occurrence.selector ? ` (${occurrence.selector})` : ''} ×${occurrence.count}`,
      )
      .join(' | '),
    issue.evidence.snippet ?? '',
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export class ReportService {
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: LocalArtifactStorage,
  ) {}

  async build(runId: string): Promise<ReportDocument> {
    const run = await this.prisma.testRun.findUnique({
      where: { id: runId },
      include: { project: { select: { name: true, baseUrl: true } } },
    });
    if (!run) throw new Error(`Run ${runId} does not exist.`);
    const [pages, issues] = await Promise.all([
      this.prisma.page.findMany({
        where: { runId },
        orderBy: [{ depth: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.issue.findMany({
        where: { runId },
        orderBy: [{ severity: 'asc' }, { createdAt: 'asc' }],
        include: {
          occurrenceRows: {
            include: { page: { select: { url: true } } },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          },
        },
      }),
    ]);
    return buildDocument(run, pages, issues);
  }

  /** Generates, persists and returns one export format. */
  async export(runId: string, format: ReportFormat): Promise<ReportExport> {
    return this.serialize(`${runId}:${format}`, async () => {
      const document = await this.build(runId);
      const details = FORMAT_DETAILS[format];
      const data =
        format === 'html'
          ? Buffer.from(renderReportHtml(document), 'utf8')
          : format === 'csv'
            ? Buffer.from(renderReportCsv(document), 'utf8')
            : Buffer.from(JSON.stringify(document, null, 2), 'utf8');

      const saved = await this.storage.save({
        runId,
        suggestedName: `report-${runId}.${details.extension}`,
        data,
      });

      const existing = await this.prisma.report.findUnique({
        where: { runId_format: { runId, format } },
        include: { artifact: true },
      });

      let artifact: PrismaArtifact;
      if (existing?.artifact) {
        artifact = await this.prisma.artifact.update({
          where: { id: existing.artifact.id },
          data: {
            kind: details.kind,
            relativePath: saved.relativePath,
            mimeType: details.mimeType,
            bytes: saved.bytes,
            width: null,
            height: null,
            viewport: null,
            sha256: saved.sha256,
          },
        });
        await this.storage.delete(existing.artifact.relativePath).catch(() => undefined);
      } else {
        artifact = await this.prisma.artifact.create({
          data: {
            runId,
            kind: details.kind,
            relativePath: saved.relativePath,
            mimeType: details.mimeType,
            bytes: saved.bytes,
            sha256: saved.sha256,
          },
        });
      }

      await this.prisma.report.upsert({
        where: { runId_format: { runId, format } },
        create: {
          runId,
          format,
          artifactId: artifact.id,
          generatedAt: new Date(),
        },
        update: { artifactId: artifact.id, generatedAt: new Date() },
      });

      return { artifact, document, data };
    });
  }

  private async serialize<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(operation);
    this.locks.set(key, current);
    try {
      return await current;
    } finally {
      if (this.locks.get(key) === current) this.locks.delete(key);
    }
  }
}

/** Rule metadata for reports and clients without importing the full catalog. */
export function reportRuleIds(): RuleId[] {
  return RULES.map((rule) => rule.id);
}

export function ruleTitle(ruleId: string): string {
  return RULE_BY_ID[ruleId as RuleId]?.title ?? ruleId;
}
