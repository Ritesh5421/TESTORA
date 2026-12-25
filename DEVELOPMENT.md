# Testora — Development Plan & Status

Authoritative project dashboard. A feature is complete only when **implemented, integrated and tested**; the ledger below records the evidence.

## Approved scope decisions

| Decision              | Choice                                                             |
| --------------------- | ------------------------------------------------------------------ |
| Deployment            | Single-tenant, local-first; no application login                   |
| Target authentication | Public pages only (no stored target credentials)                   |
| Reports               | HTML + JSON + CSV                                                  |
| Database              | PostgreSQL via Docker Compose                                      |
| Engine location       | Separate workspace `packages/engine`                               |
| Runtime AI            | **None** — deterministic algorithms only; no LLM SDKs or API calls |
| Browser               | Chromium (Playwright)                                              |

## Architecture decisions

- **ADR-001 — npm workspaces monorepo.** One lockfile, four workspaces, shared root tooling, strict folder ownership.
- **ADR-002 — engine as a standalone package.** The engine cannot import Express, Prisma, Socket.IO or backend code. Backend consumes only `preflightTarget` and `runScan` from `@wta/engine`.
- **ADR-003 — contract-first development.** `@wta/contracts` owns types, zod schemas, rule IDs, API/socket/report/MCP shapes and the engine interface. Contract changes are PM-only.
- **ADR-004 — no runtime LLM.** `scripts/check-no-llm.mjs` enforces this in verification. MCP is an optional client adapter.
- **ADR-005 — local-first security.** API binds to `127.0.0.1`; SSRF guard blocks private networks by default; artifacts are served through DB lookups with path containment.
- **ADR-006 — in-process worker for v1.** A DB-backed run queue and state machine run inside the API process. Startup recovery marks interrupted runs failed; a separate worker remains a future option.
- **ADR-007 — pinned stable toolchain.** Node 22.21, TypeScript 5.9.3, Prisma 6.19.3 (Prisma 8 is a prerelease and is intentionally excluded), React 19.3.1, Vite 8.4.1, Playwright 1.65.2, MCP SDK 1.32.2.

## Current status

| Area               | Status                                                        |
| ------------------ | ------------------------------------------------------------- |
| Agent definitions  | Done                                                          |
| Phase 0 foundation | Complete — G0 passed                                          |
| Shared contracts   | Done (v1 frozen, including ordered event-hook semantics)      |
| Database           | Migrations applied to `wta` and `wta_test`                    |
| Engine             | Phase 1 complete — 43 tests and real-fixture smoke            |
| Backend            | Phase 1 complete — 6 integration tests                        |
| Frontend           | Phase 1 complete — 5 component/client tests, production build |
| Integration        | Complete — G1 passed on the real stack                        |
| E2E                | Fixture + G1 harness complete; full suite pending Phase 3     |
| Docs               | Phase 0 docs plus Phase 1 status and verification log         |

## Phases and gates

### Phase 0 — Foundation & Contracts (PM)

| ID   | Task                                                                          | Status |
| ---- | ----------------------------------------------------------------------------- | ------ |
| P0.1 | Git, npm workspaces, root configs, pinned dependencies, scripts               | Done   |
| P0.2 | Contracts v1: domain, config, rules, engine, API, socket, report, MCP, errors | Done   |
| P0.3 | PostgreSQL via Docker, Playwright Chromium, environment files                 | Done   |
| P0.4 | Package skeletons, boundary/no-LLM scripts, fixture site, documentation       | Done   |
| P0.5 | Full verification and G0 gate review                                          | Done   |

**Gate G0:** `npm run verify` passes; PostgreSQL reachable; Chromium launches; no boundary/no-LLM violations.

### Phase 1 — Walking Skeleton

| ID  | Owner      | Task                                                                                     | Depends on     | Status |
| --- | ---------- | ---------------------------------------------------------------------------------------- | -------------- | ------ |
| A1  | Automation | Browser manager, context factory, SSRF network guard, preflight                          | G0             | Done   |
| A2  | Automation | URL normalization, robots.txt, BFS crawler, limits, redirects, dedupe                    | A1             | Done   |
| A3  | Automation | DOM extractor, page classifier, same-origin frames, lazy-load scroll                     | A2             | Done   |
| A4  | Automation | `runScan`, events, artifact sink, screenshots, core navigation/console/link/image checks | A1–A3          | Done   |
| B1  | Backend    | Prisma schema, migration, client                                                         | G0             | Done   |
| B2  | Backend    | Express bootstrap, config, logging, errors, health, middleware                           | G0             | Done   |
| B3  | Backend    | Projects API, authorization gate, preflight                                              | B1, B2         | Done   |
| B4  | Backend    | Runs API, queue, state machine, engine adapter, cancellation                             | B1–B3, A4      | Done   |
| B5  | Backend    | Socket.IO gateway, rooms, event mapping                                                  | B2, B4         | Done   |
| F1  | Frontend   | App shell, dark emerald design system, routing, responsive layout                        | G0             | Done   |
| F2  | Frontend   | Typed API/socket/query clients, error handling                                           | G0             | Done   |
| F3  | Frontend   | Dashboard, projects list/create, preflight + authorization UX                            | F1, F2, B3     | Done   |
| F4  | Frontend   | Run launcher and live run screen                                                         | F1, F2, B4, B5 | Done   |

**Gate G1:** local fixture URL → ≥3 pages crawled → real pages/issues in PostgreSQL → live Socket.IO progress in the dashboard → screenshot evidence visible. No mocks.

**G1 status: passed 2026-12-08.** Real stack evidence: 6/6 pages, 6 persisted issues, 21,331-byte screenshot, 32 ordered socket events, live UI activity feed, and screenshot/evidence modals verified in the browser.

### Phase 2 — Feature Depth

| ID  | Owner      | Task                                                        | Depends on | Status |
| --- | ---------- | ----------------------------------------------------------- | ---------- | ------ |
| A5  | Automation | Complete link validation, redirects, mixed content, anchors | A4         | Done   |
| A6  | Automation | axe-core accessibility + deterministic form analysis        | A4         | Done   |
| A7  | Automation | Layout and multi-viewport responsive checks                 | A4         | Done   |
| A8  | Automation | SEO, passive security, performance and content checks       | A4         | Done   |
| A9  | Automation | Rule mapping, fingerprints, dedupe, scoring, check coverage | A5–A8      | Done   |
| B6  | Backend    | Pages, issues/occurrences, artifact streaming APIs          | B1, B4     | Done   |
| B7  | Backend    | Report generation and export (HTML/JSON/CSV)                | B6, A9     | Done   |
| B8  | Backend    | MCP stdio server and tools                                  | B3–B7      | Done   |
| B9  | Backend    | Dashboard and analytics aggregates                          | B6, B7     | Done   |
| B10 | Backend    | Hardening: recovery, rate limits, shutdown, storage safety  | B1–B9      | Done   |
| F5  | Frontend   | Pages explorer and issues explorer                          | F2, B6     | Done   |
| F6  | Frontend   | Issue detail and evidence viewer                            | F2, B6     | Done   |
| F7  | Frontend   | Run summary/report and exports                              | F2, B7     | Done   |
| F8  | Frontend   | Analytics dashboard                                         | F2, B9     | Done   |
| F9  | Frontend   | Settings/MCP help, 404/error states                         | F1, B8     | Done   |
| F10 | Frontend   | Responsive/a11y polish, component tests, build              | F3–F9      | Done   |

**Gate G2:** full v1 rules and UI exist; report exports valid; MCP tools verified; cancellation and recovery work; no mocks.

**G2 status: passed 2026-12-25.** Phase 2 complete: 44 engine tests, 5 backend unit tests, 9 backend integration tests on `wta_test`, 8 frontend tests, production build with no chunk-size warnings, and `npm run verify` green. Report exports (HTML/JSON/CSV), analytics, all 10 MCP tools, cancellation, recovery and rate limiting were verified against the real stack.

### Phase 3 — Integration, QA & Release

| ID   | Owner      | Task                                                           | Depends on                | Status      |
| ---- | ---------- | -------------------------------------------------------------- | ------------------------- | ----------- |
| A10  | Automation | Fixture regression suite, determinism and performance caps     | A9                        | Not started |
| A11  | Automation | Engine docs, coverage matrix, known limitations                | A10                       | Not started |
| B11  | Backend    | Backend integration/security tests, OpenAPI-oriented API notes | B10                       | Not started |
| F11  | Frontend   | E2E fixes, accessibility audit, responsive QA                  | F10                       | Not started |
| P3.1 | PM         | Full-stack Playwright E2E suite                                | G2                        | Not started |
| P3.2 | PM         | Security audit + no-LLM dependency audit                       | G2                        | Not started |
| P3.3 | PM         | Acceptance run, release docs, final gate                       | P3.1, P3.2, A11, B11, F11 | Not started |

**Gate G3:** all verification green; E2E passes; security checks pass; one authorized public site tested; docs complete.

## Developer ownership

| Owner               | Exclusive paths                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| PM                  | root configs, `packages/contracts/**`, `docs/**`, `e2e/**`, `scripts/**`, `docker/**`, `DEVELOPMENT.md`, `README.md`, `.opencode/agents/**` |
| Backend Developer   | `backend/**`                                                                                                                                |
| Automation Engineer | `packages/engine/**`                                                                                                                        |
| Frontend Developer  | `frontend/**`                                                                                                                               |

Rules in force:

1. Never edit outside your owned paths.
2. Never edit `packages/contracts/**`; request contract changes from the PM.
3. Never run `npm install` or edit root manifests/lockfile. Dependency requests go to the PM.
4. Never run `git commit`; the PM commits at gates.
5. Never use mock data in production paths. MSW is allowed only in frontend tests.
6. Report files changed, tests run, evidence, and remaining issues.
7. A feature is not complete until implemented, integrated and tested.

## Completion ledger

| Feature              | Implemented | Integrated | Tested                | Evidence                                    | Status      |
| -------------------- | ----------- | ---------- | --------------------- | ------------------------------------------- | ----------- |
| Contracts v1         | Yes         | N/A        | Unit tests pass       | `npm run test -w @wta/contracts` — 10 tests | Complete    |
| Monorepo skeleton    | Yes         | N/A        | Builds/typecheck pass | Phase 0 verification log                    | Complete    |
| PostgreSQL container | Yes         | N/A        | Healthy               | `docker compose ps`                         | Complete    |
| Playwright Chromium  | Yes         | N/A        | Browser download      | `npx playwright install chromium`           | Complete    |
| Engine core          | Yes         | Yes        | 44 tests; fixture     | `npm run test -w @wta/engine`; G1           | Complete    |
| Crawling             | Yes         | Yes        | BFS/limits/robots     | Engine tests + 8-page real-fixture smoke    | Complete    |
| Backend API/DB       | Yes         | Yes        | 9 integration tests   | `npm run test:integration -w @wta/backend`  | Complete    |
| Live progress        | Yes         | Yes        | G1 + browser QA       | 32 ordered socket events; 30-event UI feed  | Complete    |
| Checks / rules       | Yes         | Yes        | 44 engine tests       | A5–A9 rules, multi-viewport analysis        | Complete    |
| Reports              | Yes         | Yes        | Unit + integration    | HTML/JSON/CSV export, escaping, CSV safety  | Complete    |
| MCP                  | Yes         | Yes        | Unit + live stdio     | All 10 contract tools verified              | Complete    |
| Dashboard            | Yes         | Yes        | 8 tests + browser QA  | Analytics, run, settings screens verified   | Complete    |
| E2E                  | Partial     | Yes        | G1 smoke passes       | `npm run test:g1`                           | In progress |

## Verification log

| Date       | Check                                                       | Result                                                                                                                                                                       |
| ---------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-07 | `npm install`                                               | 554 packages installed                                                                                                                                                       |
| 2026-12-07 | `npm run build -w @wta/contracts`                           | Pass                                                                                                                                                                         |
| 2026-12-07 | `npm run test -w @wta/contracts`                            | 3 files / 10 tests passed                                                                                                                                                    |
| 2026-12-07 | Engine/backend/frontend skeleton builds & typechecks        | Pass                                                                                                                                                                         |
| 2026-12-07 | `npm run lint`                                              | Pass                                                                                                                                                                         |
| 2026-12-07 | Boundary and no-LLM scripts                                 | Pass                                                                                                                                                                         |
| 2026-12-07 | `docker compose up -d db`                                   | PostgreSQL 17 healthy on 5432                                                                                                                                                |
| 2026-12-07 | Playwright Chromium 159 download                            | Installed                                                                                                                                                                    |
| 2026-12-07 | Chromium launch and page smoke test                         | Pass                                                                                                                                                                         |
| 2026-12-07 | Fixture site HTTP smoke test                                | 200, expected content                                                                                                                                                        |
| 2026-12-07 | Backend skeleton health endpoint                            | Responds (DB down in skeleton)                                                                                                                                               |
| 2026-12-07 | Dev and test databases                                      | `wta`, `wta_test` present                                                                                                                                                    |
| 2026-12-07 | `npm run verify`                                            | Pass — 10 tests, all builds, boundary + no-LLM checks                                                                                                                        |
| 2026-12-08 | `npm run test -w @wta/engine`                               | 43 tests passed (unit + fixture scan)                                                                                                                                        |
| 2026-12-08 | `npm run test:integration -w @wta/backend`                  | 6 tests passed on `wta_test` with injected fake engine                                                                                                                       |
| 2026-12-08 | `npm run test -w @wta/frontend`                             | 5 component/client tests passed                                                                                                                                              |
| 2026-12-08 | Real engine fixture smoke                                   | 8 pages, 6 issues, 2 screenshots per page                                                                                                                                    |
| 2026-12-08 | G1 real-stack acceptance (`npm run test:g1`)                | Pass — 6/6 pages, 6 issues, 21,331-byte screenshot, 32 ordered socket events                                                                                                 |
| 2026-12-08 | Browser UI acceptance                                       | Preflight/create/run flows pass; live activity feed received 30 socket events; screenshot and finding modals render; no backend 4xx                                          |
| 2026-12-25 | `npm run verify`                                            | Pass — lint, format, typecheck, 67 tests (contracts 10, engine 44, backend 5, frontend 8), builds, boundary + no-LLM checks                                                  |
| 2026-12-25 | `npm run test:integration -w @wta/backend`                  | Pass — 9 tests on `wta_test` (reports, analytics, MCP, cancellation, recovery, rate limit)                                                                                   |
| 2026-12-25 | Root dev launcher (`npm run dev`, `dev:status`, `dev:stop`) | Pass — Postgres preflight, port-ownership checks, foreign-port refusal, clean shutdown of launcher tree, backend pid kill recovered in 10.7s; proxy health 200 after restart |

**G0 status: passed.** Phase 1 can start.

**G1 status: passed 2026-12-08.** Phase 1 is complete; Phase 2 feature depth is next. The G1 harness is reproducible with `npm run test:g1` against a running fixture, API and worker.
