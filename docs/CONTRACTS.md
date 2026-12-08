# Shared Contracts

`@wta/contracts` is the single source of truth for interfaces. Implementation must follow the contract, not the reverse. Contract changes are made by the PM only and require a note in `DEVELOPMENT.md`.

## Files

| Module      | Responsibility                                                                             |
| ----------- | ------------------------------------------------------------------------------------------ |
| `config.ts` | `CrawlConfig`, viewports, check toggles, hard limits, `UrlPolicy`                          |
| `domain.ts` | Enums, DTOs, pagination, dashboard/analytics shapes                                        |
| `rules.ts`  | Canonical rule IDs, metadata, severity weights, health score, axe severity mapping         |
| `engine.ts` | `ScanRequest`, `EngineHooks`, `PageResult`, `IssueDraft`, artifacts, events, `ScanSummary` |
| `api.ts`    | Project/run/issue request schemas, health response, report export query                    |
| `socket.ts` | Room subscribe payloads and all server event payloads                                      |
| `report.ts` | Portable report document schema                                                            |
| `mcp.ts`    | MCP tool names, inputs and output schemas                                                  |
| `errors.ts` | API error codes and error envelope                                                         |

## Engine public API

```ts
preflightTarget(url: string, policy: UrlPolicy): Promise<PreflightResult>
runScan(request: ScanRequest, hooks: EngineHooks): Promise<ScanSummary>
```

`runScan` must:

- await `onEvent` for every run progress/discovery/log event, in order, before emitting the next event
- await `onArtifact` before referencing an artifact ID in page/issue evidence
- await `onPage` for each completed page
- await `onIssue` for each finding (one call per occurrence; the backend dedupes by fingerprint)
- honor `request.signal` between pages and during waits
- return a summary even on cancellation, with partial counts

`PageResult` carries status, HTTP metadata, classification, check summaries, screenshots and redirect chain.

`IssueDraft` carries the rule ID, severity, page URL, selector, viewport, fingerprint and evidence. Fingerprints must be deterministic for the same rule + target + page + selector/message.

## HTTP API (v1)

Base URL: `/api/v1`

| Method    | Path                              | Purpose                                       |
| --------- | --------------------------------- | --------------------------------------------- |
| GET       | `/health`                         | API, DB and worker status                     |
| GET       | `/dashboard`                      | Totals, severity counts, recent runs, trend   |
| GET/POST  | `/projects`                       | List/create projects (authorization required) |
| GET/PATCH | `/projects/:id`                   | Detail/update/archive                         |
| POST      | `/projects/preflight`             | URL/SSRF preflight                            |
| POST      | `/projects/:id/runs`              | Queue a scan                                  |
| GET       | `/runs`                           | List runs with filters                        |
| GET       | `/runs/:id`                       | Run detail                                    |
| POST      | `/runs/:id/cancel`                | Cancel a run                                  |
| GET       | `/runs/:id/pages`                 | Paginated pages                               |
| GET       | `/runs/:id/pages/:pageId`         | Page detail and checks                        |
| GET       | `/runs/:id/issues`                | Paginated/filterable issues                   |
| GET       | `/issues/:id`                     | Issue detail, evidence, occurrences           |
| PATCH     | `/issues/:id`                     | Set OPEN/IGNORED/FIXED                        |
| GET       | `/runs/:id/report`                | Portable report JSON                          |
| GET       | `/runs/:id/report/export?format=` | HTML/JSON/CSV download                        |
| GET       | `/artifacts/:id`                  | Stream screenshot/DOM/report artifact         |
| GET       | `/analytics?range=`               | Aggregates for 7d/30d/90d/all                 |

All responses are validated against contracts. Errors use `{ "error": { "code", "message", "details?" } }`.

## Socket.IO

Client joins `run:<runId>` with `run:subscribe`; the server validates the run exists. A REST snapshot is always fetched on page load; socket events update it.

Server events:

- `run:status` — status/phase/progress
- `run:progress` — counters, current URL, message
- `page:completed` — persisted page summary
- `issue:created` / `issue:updated` — persisted issue summary (occurrence count changes)
- `run:log` — user-relevant lifecycle message
- `run:finished` — final counters, score, error

Every event includes `seq` for ordering/deduplication and `at` as an ISO timestamp.

## Reports

`ReportDocument` contains:

- `meta` — schema version, generation time, scoring version, rule catalog version
- `run` — project/run metadata and config snapshot
- `summary` — pages, issues, severity/category counts, check coverage, score
- `pages` — crawled page summaries and screenshots
- `issues` — full issues with evidence, remediation and occurrences
- `ruleCatalog` — portable rule metadata used by the report
- `limitations` — known constraints for this run

The JSON report is canonical. HTML is a standalone document generated from it with all scanned content escaped. CSV contains one row per issue with formula-injection-safe cells.

## Scoring

Transparent heuristic, not a Lighthouse score:

```
weight = CRITICAL 10, HIGH 5, MEDIUM 2, LOW 0.5, INFO 0
score  = max(0, round(100 - (weightedIssues / max(pagesCrawled, 1)) * 4))
```

The formula version is included in reports. UI must label it as heuristic.

## MCP

The stdio server exposes:

`list_projects`, `create_project`, `preflight_url`, `start_scan`, `get_run`, `list_pages`, `list_issues`, `get_issue`, `get_report`, `cancel_run`.

`create_project` requires explicit authorization. The MCP server is an HTTP client; it does not access the database or orchestrator directly. This prevents duplicate queues and state divergence.

## Change process

1. Developer identifies a needed contract change.
2. Developer reports the exact fields/endpoints and reason to the PM.
3. PM updates `packages/contracts`, rebuilds, and notifies all three developers.
4. Affected tasks pause until the new contract compiles.
5. `DEVELOPMENT.md` records the change.
