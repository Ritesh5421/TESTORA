# Testora — Autonomous Website Testing Agent

## Project Goal

Build an autonomous, deterministic website testing platform that accepts an authorized URL, explores same-origin pages, runs browser-based checks, detects evidence-backed issues and generates reports.

## Critical Product Requirement

The finished product must work without any LLM API or LLM SDK.

Allowed implementation techniques:

- BFS crawling and URL normalization
- DOM extraction and heuristic page classification
- Playwright browser automation
- axe-core accessibility testing
- deterministic rule-based classification, deduplication and scoring

DeepSeek is used only as a development coding assistant. The runtime product must not depend on OpenAI, Anthropic, Gemini, DeepSeek, LangChain or any model API/SDK. MCP is an optional integration surface, not an LLM dependency.

## Repository Layout

```
packages/contracts   PM — shared types, zod schemas, rule catalog, API/socket/report/MCP contracts
packages/engine      Automation Engineer — Playwright crawler and test engines
backend              Backend Developer — Express, Prisma, orchestrator, Socket.IO, reports, MCP
frontend             Frontend Developer — React/Vite/Tailwind dashboard
e2e                  PM — full-stack tests and fixture website
docs                 PM — architecture, contracts, security, testing, rules
```

The engine is a pure library. It must not import Express, Prisma, Socket.IO, React or backend code. The backend consumes only `preflightTarget()` and `runScan()` from `@wta/engine`. The frontend consumes only `@wta/contracts`, HTTP and Socket.IO.

## Agent Ownership

- **Project Manager:** architecture, `packages/contracts`, root configs, docs, E2E, integration, review, commits.
- **Backend Developer:** `backend/**` — API, services, Prisma, orchestrator, realtime, reports, MCP.
- **Automation Engineer:** `packages/engine/**` — browser, discovery, testing, evidence, rules/fingerprints.
- **Frontend Developer:** `frontend/**` — dashboard, live runs, pages, issues, reports, analytics.

## Development Rules

1. Never edit outside your owned paths.
2. Never edit `packages/contracts` or root configuration; request contract changes from the PM.
3. Never run `npm install`, edit root manifests or the lockfile. Request dependencies from the PM.
4. Never run `git commit`; the PM commits at gates.
5. Do not use fake results or mock data in production paths. Test-only mocks are allowed in unit tests.
6. Use TypeScript strict mode and shared contract types.
7. Maintain module boundaries enforced by `scripts/check-boundaries.mjs`.
8. Validate every submitted URL and preserve SSRF protections.
9. Respect robots.txt, authorization, CAPTCHAs and authentication boundaries.
10. Never submit forms or perform destructive actions.
11. Add meaningful tests for important functionality.
12. Document important decisions and known limitations.

## Shared Contracts

`@wta/contracts` defines:

- `CrawlConfig`, hard limits, `UrlPolicy`
- domain DTOs, pagination, dashboard/analytics
- canonical rule IDs, metadata, severity weights, health score
- engine `ScanRequest` / `EngineHooks` / events / results
- REST request schemas
- Socket.IO event payloads
- report document schema
- MCP tool schemas

Read `docs/CONTRACTS.md` before implementation. Contract changes are PM-only.

## Development Process

`Inspect → Plan → Define Contracts → Implement in Parallel → Review → Integrate → Test → Document`

Gates:

- **G0:** toolchain, contracts, DB and Chromium verified
- **G1:** walking skeleton — fixture URL to live pages/issues in the dashboard
- **G2:** feature-complete v1 — rules, reports, MCP, cancellation/recovery
- **G3:** E2E, security, determinism, no-LLM audit and acceptance

## Completion Requirements

A feature is complete only when its implementation, integration and relevant tests are finished. The PM records evidence in `DEVELOPMENT.md`. Self-reported completion does not count.

## Key Commands

```bash
npm run verify
npm run test
npm run test:integration
npm run fixture:serve
npm run db:up
npm run db:migrate
```

See `DEVELOPMENT.md` for the authoritative status and task ledger.
