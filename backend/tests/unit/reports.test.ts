import { describe, expect, it } from 'vitest';
import {
  CHECK_IDS,
  DEFAULT_CRAWL_CONFIG,
  ISSUE_CATEGORIES,
  REPORT_SCHEMA_VERSION,
  RULE_BY_ID,
  SCORING_VERSION,
  reportDocumentSchema,
  type ReportDocument,
} from '@wta/contracts';
import { csvCell, renderReportCsv, renderReportHtml } from '../../src/reports.js';

function document(overrides: Partial<ReportDocument> = {}): ReportDocument {
  return reportDocumentSchema.parse({
    meta: {
      schemaVersion: REPORT_SCHEMA_VERSION,
      generatedAt: '2026-12-09T00:00:00.000Z',
      scoringVersion: SCORING_VERSION,
      ruleCatalogVersion: '1.0',
    },
    run: {
      id: 'run-1',
      projectId: 'project-1',
      projectName: 'Example',
      baseUrl: 'https://example.test/',
      startUrl: 'https://example.test/',
      status: 'COMPLETED',
      startedAt: '2026-12-09T00:00:00.000Z',
      finishedAt: '2026-12-09T00:00:01.000Z',
      durationMs: 1_000,
      score: 80,
      config: DEFAULT_CRAWL_CONFIG,
    },
    summary: {
      pagesDiscovered: 1,
      pagesCrawled: 1,
      pagesFailed: 0,
      issuesTotal: 1,
      severityCounts: { CRITICAL: 0, HIGH: 1, MEDIUM: 0, LOW: 0, INFO: 0 },
      categoryCounts: Object.fromEntries(
        ISSUE_CATEGORIES.map((category) => [category, category === 'LINKS' ? 1 : 0]),
      ),
      checkCoverage: CHECK_IDS.map((check) => ({
        check,
        pagesRun: 1,
        pagesSkipped: 0,
        findings: check === 'links' ? 1 : 0,
      })),
      score: 80,
    },
    pages: [
      {
        id: 'page-1',
        url: 'https://example.test/',
        finalUrl: 'https://example.test/',
        httpStatus: 200,
        title: '</title><script>alert(1)</script>',
        classification: 'homepage',
        depth: 0,
        loadMs: 10,
        status: 'CRAWLED',
        issueCount: 1,
        screenshots: [],
      },
    ],
    issues: [
      {
        id: 'issue-1',
        ruleId: 'LINK_BROKEN',
        category: 'LINKS',
        severity: 'HIGH',
        title: '=2+2',
        description: '+SUM(1,2)',
        remediation: 'Fix the link.',
        status: 'OPEN',
        pageUrl: 'https://example.test/',
        selector: 'a[href="/missing"]',
        evidence: { snippet: '<script>alert("snippet")</script>' },
        occurrences: [
          {
            pageId: 'page-1',
            pageUrl: 'https://example.test/',
            selector: 'a[href="/missing"]',
            count: 1,
          },
        ],
      },
    ],
    ruleCatalog: [RULE_BY_ID.LINK_BROKEN],
    limitations: ['Automated checks cannot replace manual review.'],
    ...overrides,
  });
}

describe('report rendering', () => {
  it('escapes scanned content in standalone HTML', () => {
    const html = renderReportHtml(document());
    expect(html).toContain('&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;script&gt;alert(&quot;snippet&quot;)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<script>alert("snippet")</script>');
    expect(html).toContain('<!doctype html>');
  });

  it('neutralizes spreadsheet formulas in CSV cells', () => {
    expect(csvCell('=2+2')).toBe(`"'=2+2"`);
    expect(csvCell('+SUM(1,2)')).toBe(`"'+SUM(1,2)"`);
    expect(csvCell('-10')).toBe(`"'-10"`);
    expect(csvCell('@cmd')).toBe(`"'@cmd"`);
    expect(csvCell('safe "quoted" value')).toBe('"safe ""quoted"" value"');

    const csv = renderReportCsv(document());
    expect(csv.startsWith('"issueId","ruleId"')).toBe(true);
    expect(csv).toContain(`"'=2+2"`);
    expect(csv).toContain(`"'+SUM(1,2)"`);
    expect(csv).toContain('"LINK_BROKEN"');
  });
});
