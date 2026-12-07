# Testing Strategy

## Principle

A feature is not complete until it is **implemented, integrated and tested**. Tests must use real code paths and real data. Mocks are allowed only inside unit tests and never in production features.

## Test layers

| Layer                    | Owner       | Tooling                                              | Scope                                                                                   |
| ------------------------ | ----------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Contracts                | PM + owners | Vitest, zod                                          | Defaults, limits, schemas, rule catalog, scoring                                        |
| Engine unit              | Automation  | Vitest                                               | URL normalization, SSRF/IP classification, fingerprints, classifier, each rule, scoring |
| Engine integration       | Automation  | Vitest + local fixture sites                         | BFS, robots, redirects, timeouts, dedupe, a11y, forms, layout, screenshots, determinism |
| Backend unit/integration | Backend     | Vitest, Supertest, real PostgreSQL, socket.io-client | Projects, runs, state machine, persistence, dedupe, reports, cancellation, recovery     |
| Frontend component       | Frontend    | Vitest, Testing Library, jsdom                       | Pages, states, filters, evidence viewer, charts                                         |
| E2E                      | PM          | Playwright, real API + DB + fixture site             | Full user journey and evidence/report verification                                      |
| Security                 | PM + owners | Vitest/Playwright                                    | SSRF, traversal, XSS, CSV injection, limits                                             |
| Static                   | PM          | tsc, ESLint, Prettier, boundary + no-LLM scripts     | Types, style, architecture, LLM-free guarantee                                          |

## Commands

```bash
npm run verify                # lint + format + typecheck + unit tests + build + checks
npm run test                  # unit tests for all workspaces
npm run test:integration      # backend integration tests against wta_test
npm run fixture:serve         # fixture target site on :5050
npm run e2e                   # full-stack suite (Phase 3)
npm run db:migrate:test       # apply Prisma migrations to the test database
```

Integration tests require:

```bash
docker compose up -d db
npm run db:migrate
npm run db:migrate:test
```

The test database is `wta_test`; tests must truncate/reset their own data and must not touch the development database.

## Deterministic fixture website

PM-owned at `e2e/fixtures/site`, served by `e2e/fixtures/server.mjs` on port 5050. It includes:

- healthy home/about pages
- broken link (404)
- broken and alt-less images
- axe violations (missing label, low contrast, empty link)
- form defects (no name, duplicate IDs, insecure action, missing submit)
- layout defects (horizontal overflow, offscreen control, overlap, tiny tap target)
- redirect chain and redirect loop
- slow route for timeout tests
- robots.txt disallowed `/private`
- duplicate titles
- console error and uncaught exception
- placeholder content and placeholder links
- broken in-page anchor

Engine-specific fixtures live in `packages/engine/fixtures` and are owned by the Automation Engineer.

## Engine acceptance tests

- normal crawl of the fixture site
- max pages and max depth enforced
- duplicate URLs and query variants deduped
- robots.txt respected
- redirects followed and loops detected
- per-page timeout and whole-run timeout
- same-origin restriction; subdomains opt-in
- SSRF rejection for private addresses, credentials, schemes and redirects
- broken link/image/console detection with correct rule IDs
- accessibility violations mapped to `A11Y_VIOLATION` with axe details
- form checks without submitting
- layout checks at desktop and mobile viewports
- screenshots stored via the artifact sink and referenced in evidence
- fingerprints stable across two runs on the same fixture
- cancellation preserves partial results

## Backend acceptance tests

- project creation requires authorization
- SSRF-blocked URL cannot create a project/run
- run lifecycle: QUEUED → RUNNING → COMPLETED
- failure and cancellation transitions
- stale RUNNING runs recovered on startup
- pages/issues persisted incrementally
- issue dedupe by fingerprint and occurrence aggregation
- report JSON matches persisted counts; HTML escapes content; CSV neutralizes formulas
- artifact path containment
- Socket.IO subscribe/ack, event ordering by `seq`, unauthorized run rejected
- analytics aggregates real data
- MCP tools list/call against the live API

## Frontend acceptance tests

- every page has loading, empty and error states
- URL submission requires authorization and surfaces preflight errors
- live run updates from socket events and survives reconnect via REST snapshot
- issue filters/pagination and detail evidence render correctly
- report download links work
- charts render from real API structures
- responsive layouts at desktop/tablet/mobile
- keyboard navigation, focus visibility, labels and contrast
- production build succeeds

## E2E journey (G3)

1. Start fixture site, API and dashboard.
2. Create a project with the fixture URL and authorization.
3. Start a scan and observe live progress.
4. Verify pages, issues, severity filters and screenshot evidence.
5. Open an issue, verify DOM snippet/axe details.
6. Open/download the report in all three formats.
7. Verify analytics reflect the run.
8. Verify cancellation and a failed/timeout run.
9. Call MCP tools `create_project` → `start_scan` → `get_run` → `list_issues` → `get_report`.

## Determinism checks

- Two runs of the same configuration against the same fixture produce the same issue fingerprints and counts (timing fields excluded).
- Ordering of pages/issues is stable.
- No LLM calls or network calls to anything except the target site and local API.

## Release gate

`npm run verify`, `npm run test:integration`, and `npm run e2e` must all pass, plus a manual acceptance run on one authorized public site. Results are recorded in `DEVELOPMENT.md`.
