# Testora

Testora is a deterministic, autonomous website testing platform. Submit an authorized URL, let the crawler discover same-origin pages, run browser-based checks, inspect evidence-backed issues, and export a report.

> **Project status:** Phase 2 (feature depth) complete — G2 passed on 2026-12-25. Phase 3 (integration, QA and release) is next. See [`DEVELOPMENT.md`](./DEVELOPMENT.md) for the authoritative status and completion ledger.

## Why "autonomous" without an LLM?

The product performs autonomous exploration with deterministic algorithms: BFS crawling, URL normalization, DOM analysis, page classification, axe-core accessibility checks, rule-based severity classification and Playwright evidence capture.

There are **no LLM API calls, model SDKs or AI dependencies** in the runtime product. DeepSeek is used only as a development coding assistant. MCP is an optional integration surface so external assistants can call the platform, but the web application works entirely without one.

## Target feature set (v1)

- URL submission with an explicit authorization gate
- SSRF-resistant, same-origin BFS crawling with robots.txt support
- Deterministic checks: navigation, broken links/images, console/runtime errors, accessibility (WCAG 2.1 A/AA), forms, layout/responsive issues, SEO/meta, passive security, performance and placeholder content
- Evidence: page screenshots, element screenshots, DOM snippets, request details and axe help links
- Live progress over Socket.IO, pages explorer, issue explorer and issue detail
- HTML, JSON and CSV reports
- Dashboard and analytics from real data
- MCP stdio server with project/run/issue/report tools
- PostgreSQL persistence and local artifact storage

## Monorepo

```
packages/contracts   Shared TypeScript types, zod schemas, rule catalog, API/socket/report/MCP contracts
packages/engine      Playwright crawler and deterministic test engine
backend              Express API, Prisma, orchestrator, Socket.IO, reports and MCP server
frontend             React + TypeScript + Vite + Tailwind dashboard
e2e                  End-to-end tests and deterministic fixture website
docs                 Architecture, contracts, security and testing documentation
```

The engine is a pure library. It has no database, HTTP server or Socket.IO access. The backend depends on the engine's public API; the frontend depends only on shared contracts, HTTP and Socket.IO.

## Prerequisites

- Node.js >= 22.12 (verified with 22.21)
- npm 10+
- Docker Desktop with the daemon running
- Git

## Quick start

For most development, run the supervised launcher from the repository root:

```bash
npm install
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
docker compose up -d db
npm run db:migrate
npm run dev                   # ensures Postgres, starts API (:4000) + dashboard (:5173), auto-restarts the API
```

`npm run dev` checks ports first: it reuses an already-healthy Testora stack, refuses to start if another app occupies `5173`, and restarts the backend automatically if it crashes. Helper commands:

```bash
npm run dev:status            # health, PostgreSQL and port-owner diagnostics
npm run dev:stop              # stop only Testora dev processes
```

Fixtures and tests:

```bash
npm run fixture:serve         # deterministic target site on :5050
npm run verify                # lint, format, typecheck, unit tests, build, boundary + no-LLM checks
npm run test:integration      # backend integration tests (requires PostgreSQL)
npm run e2e                   # full-stack Playwright tests (Phase 3)
```

## Environment

See [`.env.example`](./.env.example). Key values:

| Variable                          | Purpose                                              |
| --------------------------------- | ---------------------------------------------------- |
| `DATABASE_URL`                    | PostgreSQL connection for the application            |
| `TEST_DATABASE_URL` / `.env.test` | Isolated integration-test database                   |
| `HOST`, `PORT`                    | API binding (localhost by default)                   |
| `FRONTEND_ORIGIN`                 | Allowed CORS origin                                  |
| `STORAGE_DIR`                     | Local artifact/report storage                        |
| `ENABLE_WORKER`                   | Run the in-process orchestrator                      |
| `MAX_CONCURRENT_RUNS`             | Run concurrency limit                                |
| `ALLOW_PRIVATE_TARGETS`           | Test-only SSRF allowance; never enable in production |
| `WTA_API_URL`                     | API target used by the MCP server                    |

## MCP

The MCP server is a stdio adapter over the backend HTTP API. Start the API first, then configure a client:

```json
{
  "mcpServers": {
    "testora": {
      "command": "npm",
      "args": ["run", "mcp", "-w", "@wta/backend"],
      "env": { "WTA_API_URL": "http://127.0.0.1:4000/api/v1" }
    }
  }
}
```

Tools: `list_projects`, `create_project`, `preflight_url`, `start_scan`, `get_run`, `list_pages`, `list_issues`, `get_issue`, `get_report`, `cancel_run`.

## Safety and limitations

Only test websites you own or are explicitly authorized to test. The crawler does not bypass authentication, CAPTCHAs or access controls, and never submits forms. SSRF protections block private network targets by default. See [`docs/SECURITY.md`](./docs/SECURITY.md).

Known limitations: Chromium only, open shadow DOM and same-origin iframes are handled best-effort, cross-origin iframes and deep client-side SPA states are not fully explored, and performance checks are lab measurements rather than field data.

## Documentation

- [`DEVELOPMENT.md`](./DEVELOPMENT.md) — status, phases, ownership, gates, verification log
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
- [`docs/CONTRACTS.md`](./docs/CONTRACTS.md)
- [`docs/SECURITY.md`](./docs/SECURITY.md)
- [`docs/TESTING.md`](./docs/TESTING.md)
- [`docs/RULES.md`](./docs/RULES.md)
