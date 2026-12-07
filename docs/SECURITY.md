# Security Model

## Scope and authorization

This is an authorized website testing tool, not an offensive security scanner.

- Project creation requires an explicit confirmation that the user owns the site or has written permission to test it.
- The confirmation timestamp and optional note are stored with the project.
- The UI and MCP tool both enforce the gate.
- No authentication bypass, CAPTCHA solving, credential stuffing, exploit attempts, fuzzing, form submission, purchase or account mutation is performed.
- robots.txt is respected by default.
- Only anonymous, public-page testing is supported in v1.

## SSRF protection

The engine's preflight and browser network layer must:

1. Accept only `http:` and `https:` URLs.
2. Reject URLs containing credentials (`user:pass@host`).
3. Enforce a maximum URL length.
4. Resolve DNS before navigation.
5. Reject any host resolving to:
   - loopback (`127.0.0.0/8`, `::1`)
   - private IPv4 (`10/8`, `172.16/12`, `192.168/16`)
   - link-local (`169.254/16`, `fe80::/10`), including cloud metadata `169.254.169.254`
   - carrier-grade NAT (`100.64/10`)
   - unique-local IPv6 (`fc00::/7`)
   - multicast, broadcast, unspecified and reserved ranges
   - IPv4-mapped IPv6 equivalents
6. Re-check every subresource and every redirect using Playwright route interception, not only the initial URL.
7. Block `file:`, `ftp:` and other non-web schemes; allow `data:`/`blob:` only as subresources where safe.
8. Prevent downloads and unexpected popups; dismiss dialogs.

`ALLOW_PRIVATE_TARGETS=true` exists **only** for automated tests against local fixtures. Production and normal development must keep it `false`. Enabling it is logged prominently.

**Residual risk:** DNS rebinding is reduced by resolving and checking each request but cannot be fully eliminated in a local browser without network-level egress controls. For untrusted targets, run the engine in an isolated container/network with an egress firewall. This limitation is documented rather than hidden.

## Crawling safety

- Same-origin by default; subdomain crawling is opt-in.
- Hard caps on pages, depth, run duration, viewport count and concurrency.
- Per-host request delay to avoid overloading small sites.
- Maximum redirects and per-page timeouts.
- No `POST`/`PUT`/`DELETE` test actions. Navigation and read-only checks only.
- Forms are analyzed statically; they are never submitted.
- If an auth wall, CAPTCHA or access restriction is detected, the page is marked blocked instead of bypassed.

## Application security

- API binds to `127.0.0.1` by default. Do not expose it to an untrusted network without adding authentication and TLS.
- CORS allows only the configured frontend origin.
- Helmet sets defensive headers on API responses.
- JSON body size is limited.
- Request validation uses the shared zod schemas; unknown fields are rejected where configured.
- Rate limits protect mutating endpoints.
- Structured logs redact secrets; target credentials are not supported in v1.
- `.env`, `.env.test` and `storage/` are gitignored. `.env.example` contains development placeholders only.
- No LLM keys exist in the product.

## Artifact and report safety

- Artifacts are addressed by database ID, never by a user-supplied path.
- The storage layer resolves the relative path and verifies it remains inside `STORAGE_DIR`.
- Screenshots/reports are served with correct content types and `X-Content-Type-Options: nosniff`.
- Captured HTML must never be rendered unsandboxed inside the dashboard. DOM snippets are displayed as escaped text.
- Report HTML escapes URLs, titles, selectors, snippets and messages from tested sites.
- CSV output neutralizes cells starting with `=`, `+`, `-` or `@` to prevent formula injection.
- Downloads receive `Content-Disposition: attachment` where appropriate.

## Data handling

- Pages, issues, screenshots and DOM snippets may contain sensitive site content. Store them locally and delete `storage/` when no longer needed.
- Screenshot full-page height and DOM snapshot size are capped.
- No third-party analytics, telemetry or external AI processing is used.
- PostgreSQL and artifacts are local Docker/volume resources.

## Security test checklist

- [ ] `http://127.0.0.1`, `http://localhost`, `http://[::1]` rejected by default
- [ ] `169.254.169.254` rejected
- [ ] `10.x`, `172.16.x`, `192.168.x`, `100.64.x` rejected
- [ ] decimal/hex/octal IPv4 encodings rejected
- [ ] redirect to a private address rejected
- [ ] DNS rebinding attempt re-checked at request time
- [ ] `file:///`, `ftp://`, `gopher://` rejected
- [ ] credentials-in-URL rejected
- [ ] artifact traversal (`../`, encoded variants) rejected
- [ ] malicious page title/URL escaped in HTML report
- [ ] CSV formula injection neutralized
- [ ] oversized JSON and rate-limit responses handled
- [ ] authorization gate enforced in REST and MCP
- [ ] `/private` fixture blocked by robots.txt
