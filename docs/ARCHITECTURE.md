# Architecture

## Overview

The product is an npm-workspaces monorepo with a strict dependency direction:

```
React dashboard ──► REST + Socket.IO ──► Express backend ──► PostgreSQL
                                              │
                                              ├──► @wta/engine (Playwright) ──► target website
                                              ├──► local artifact storage
                                              └──► MCP stdio adapter (HTTP client)
```

`@wta/contracts` is the only dependency shared by all packages. It contains TypeScript types, zod schemas, the rule catalog, and the API/socket/report/MCP contracts.

## Package responsibilities

### `packages/contracts` (PM-owned)

- Domain enums and DTOs
- Request/response and query schemas
- `CrawlConfig`, hard limits and URL policy
- Engine public interface and event types
- Canonical deterministic rule catalog and scoring formula
- Socket.IO event payloads
- Report schema
- MCP tool schemas
- API error codes

### `packages/engine` (Automation-owned)

Pure deterministic testing library:

```
browser/     Chromium lifecycle, contexts, SSRF request guard, preflight
discovery/   URL normalization, robots.txt, BFS queue, DOM extraction, page classification
testing/     navigation, links, images, console, accessibility, forms, layout, SEO, security, performance, content
evidence/    page/element screenshots, DOM snippets, artifact sink
rules/       rule mapping, fingerprints, dedupe, scoring, coverage
index.ts     preflightTarget(), runScan()
```

No database, HTTP server, Socket.IO, Express or React imports. The backend supplies an artifact sink and persistence hooks.

### `backend` (Backend-owned)

```
api/           Express routes, validation, middleware
services/      projects, runs, pages, issues, reports, analytics, artifacts
orchestrator/  queue, state machine, engine adapter, cancellation, recovery
realtime/      Socket.IO rooms and event mapping
storage/       local filesystem artifact store with path containment
report/        JSON, standalone HTML and CSV generation
mcp/           stdio MCP server that calls the HTTP API
config/        env validation, logging
server.ts      API + in-process worker
```

The backend is the source of truth for persisted state.

### `frontend` (Frontend-owned)

React 19 + TypeScript + Vite + Tailwind 4 dashboard. Uses TanStack Query for server state and Socket.IO for live run events. All server communication goes through the typed API client and shared contracts. No direct database, engine or backend imports.

## Run lifecycle

```
POST /projects/:id/runs
        │
        ▼
   QUEUED (DB + in-process queue)
        │
        ▼
   RUNNING / PREFLIGHT  ── preflightTarget() re-checks target and SSRF policy
        │
        ▼
   RUNNING / DISCOVERY  ── BFS crawl, page discovery events
        │
        ▼
   RUNNING / TESTING    ── per-page checks, issues and artifacts persisted incrementally
        │
        ▼
   RUNNING / REPORTING  ── JSON/HTML/CSV reports generated and stored
        │
        ▼
 COMPLETED | FAILED | CANCELLED
```

- Progress, page and issue events are broadcast over Socket.IO room `run:<id>`.
- Pages/issues/artifacts are persisted incrementally, not only at the end, so partial results survive failure or cancellation.
- The engine receives an `AbortSignal`; cancellation closes the browser and preserves partial results.
- On startup, stale `RUNNING` runs are marked failed and queued runs are recovered.

## Data model

| Table             | Key fields                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `Workspace`       | id, name (one local workspace in v1)                                                           |
| `Project`         | name, baseUrl, config JSON, authorization timestamp/note, archivedAt                           |
| `TestRun`         | status, phase, progress, config snapshot, counters, score, timestamps, error                   |
| `Page`            | url, finalUrl, depth, HTTP status, title, classification, load time, screenshot, check summary |
| `Issue`           | ruleId, category, severity, title, remediation, fingerprint, status, primary evidence          |
| `IssueOccurrence` | issueId, pageId, selector, counts; enables cross-page dedupe                                   |
| `Artifact`        | kind, safe relative path, MIME type, bytes, dimensions                                         |
| `Report`          | runId, format, artifact, generatedAt                                                           |

Uniqueness: `Issue` is unique by `(runId, fingerprint)`. Repeated findings on other pages create occurrences, not duplicate issues.

## Artifact flow

1. Engine captures a screenshot/DOM snapshot.
2. Engine calls `hooks.onArtifact({ data, kind, ... })`.
3. Backend writes the file under `STORAGE_DIR` and creates an `Artifact` row.
4. Backend returns `{ id }` to the engine, which references the artifact ID in page/issue evidence.
5. Frontend loads `/api/v1/artifacts/:id`; the backend resolves the DB row and streams the file with path containment.

## Determinism

- Fixed Chromium, locale `en-US`, timezone UTC, disabled animations, capped waits.
- Sorted discovery order and stable fingerprints.
- No LLM, no randomized sampling, no adaptive heuristics that vary per run.
- Lab performance measurements are clearly labeled as such.
- Runs are replayable against the same fixture; fingerprints should match except for timing fields.

## Boundaries enforced by scripts

`scripts/check-boundaries.mjs` fails the build if:

- contracts import any runtime package except zod
- engine imports backend/frontend/Express/Prisma/Socket.IO/React
- backend imports frontend or deep engine internals
- frontend imports engine/backend/Prisma/Express
- any relative import escapes its workspace

`scripts/check-no-llm.mjs` fails on forbidden AI dependencies, endpoints or API-key environment variables.
