# Deterministic Rules

The rule catalog lives in `packages/contracts/src/rules.ts` and is the only source of truth. Rule IDs are stable public identifiers; adding or renaming one is a contract change.

## Categories

`LINKS`, `IMAGES`, `RUNTIME`, `ACCESSIBILITY`, `FORMS`, `LAYOUT`, `SEO`, `SECURITY`, `PERFORMANCE`, `CONTENT`, `CRAWL`.

## v1 catalog

| Rule ID                      | Category      | Default severity | Finding                                        |
| ---------------------------- | ------------- | ---------------- | ---------------------------------------------- |
| `NAV_HTTP_ERROR`             | LINKS         | HIGH             | Page returned a 4xx/5xx status                 |
| `NAV_TIMEOUT`                | LINKS         | HIGH             | Page exceeded navigation timeout               |
| `NAV_BLOCKED`                | CRAWL         | INFO             | Page could not be tested (robots/auth/CAPTCHA) |
| `LINK_BROKEN`                | LINKS         | HIGH             | Link target returns 4xx/5xx or network failure |
| `LINK_TIMEOUT`               | LINKS         | MEDIUM           | Link target timed out                          |
| `LINK_REDIRECT_LOOP`         | LINKS         | HIGH             | Redirect cycle                                 |
| `LINK_REDIRECT_CHAIN`        | LINKS         | LOW              | More than two redirects                        |
| `LINK_BROKEN_ANCHOR`         | LINKS         | MEDIUM           | In-page fragment target is missing             |
| `IMAGE_BROKEN`               | IMAGES        | HIGH             | Image failed to load or has no intrinsic size  |
| `CONSOLE_ERROR`              | RUNTIME       | LOW              | Browser console error                          |
| `PAGE_EXCEPTION`             | RUNTIME       | HIGH             | Uncaught JavaScript exception                  |
| `RESOURCE_FAILED`            | RUNTIME       | MEDIUM           | Script/style/font/API request failed           |
| `A11Y_VIOLATION`             | ACCESSIBILITY | MEDIUM*          | axe-core WCAG 2.1 A/AA violation               |
| `FORM_CONTROL_NO_NAME`       | FORMS         | MEDIUM           | Submittable control has no name                |
| `FORM_NO_SUBMIT`             | FORMS         | LOW              | Form has no visible submit control             |
| `FORM_INSECURE_ACTION`       | FORMS         | HIGH             | Form posts over HTTP or to an untrusted origin |
| `FORM_DUPLICATE_ID`          | FORMS         | MEDIUM           | Duplicate element ID in a form                 |
| `FORM_REQUIRED_NO_INDICATOR` | FORMS         | LOW              | Required control is not indicated              |
| `PASSWORD_FIELD_INSECURE`    | SECURITY      | HIGH             | Password input on an HTTP page                 |
| `LAYOUT_HORIZONTAL_OVERFLOW` | LAYOUT        | MEDIUM           | Document wider than viewport                   |
| `LAYOUT_OFFSCREEN_CONTROL`   | LAYOUT        | MEDIUM           | Interactive control outside the viewport       |
| `LAYOUT_OVERLAP`             | LAYOUT        | MEDIUM           | Interactive elements overlap                   |
| `LAYOUT_ZERO_SIZE_CONTROL`   | LAYOUT        | LOW              | Interactive element has no visible area        |
| `LAYOUT_SMALL_TAP_TARGET`    | LAYOUT        | LOW              | Mobile tap target below recommended size       |
| `SEO_TITLE_LENGTH`           | SEO           | LOW              | Title missing/outside recommended length       |
| `SEO_META_DESCRIPTION`       | SEO           | LOW              | Meta description missing/poorly sized          |
| `SEO_H1_STRUCTURE`           | SEO           | LOW              | No H1 or multiple H1s                          |
| `SEO_VIEWPORT_MISSING`       | SEO           | MEDIUM           | No viewport meta tag                           |
| `SEO_DUPLICATE_TITLE`        | SEO           | LOW              | Multiple pages share a title                   |
| `SEO_NOINDEX`                | SEO           | INFO             | Page marked noindex                            |
| `SEC_HTTP_PAGE`              | SECURITY      | LOW              | Page served over HTTP                          |
| `SEC_MISSING_HEADERS`        | SECURITY      | LOW              | Common defensive headers absent                |
| `SEC_MIXED_CONTENT`          | SECURITY      | MEDIUM           | HTTPS page loads HTTP resources                |
| `PERF_SLOW_LOAD`             | PERFORMANCE   | MEDIUM           | Load time above threshold                      |
| `PERF_LARGE_RESOURCE`        | PERFORMANCE   | LOW              | Single resource above size threshold           |
| `PERF_MANY_REQUESTS`         | PERFORMANCE   | LOW              | Unusually high request count                   |
| `PERF_LARGE_DOM`             | PERFORMANCE   | LOW              | Very large DOM                                 |
| `CONTENT_PLACEHOLDER`        | CONTENT       | LOW              | Lorem ipsum / under construction copy          |
| `CONTENT_EMPTY_PAGE`         | CONTENT       | HIGH             | Almost no visible text                         |
| `CONTENT_PLACEHOLDER_LINK`   | CONTENT       | MEDIUM           | `#` / `javascript:void` placeholder link       |
| `CRAWL_LIMIT_REACHED`        | CRAWL         | INFO             | Page/depth/time limit reached                  |
| `CRAWL_ROBOTS_BLOCKED`       | CRAWL         | INFO             | Pages disallowed by robots.txt                 |

\* Accessibility severity is derived from axe impact: critical → CRITICAL, serious → HIGH, moderate → MEDIUM, minor → LOW.

## Page classification

Deterministic URL/DOM/JSON-LD scoring:

`homepage`, `landing`, `article`, `product`, `listing`, `contact`, `about`, `auth`, `checkout`, `dashboard`, `search`, `legal`, `error`, `form`, `other`.

Classification provides context and UI grouping. It does not silently skip mandatory checks; skipped checks must be reported in the page check summary.

## Deduplication and fingerprints

Fingerprint inputs are rule-specific and deterministic, for example:

- page-level rules: `ruleId + normalized page URL + selector`
- broken links: `ruleId + target URL`
- axe: `ruleId + axe rule ID + page URL`
- duplicate titles: `ruleId + normalized title`

The backend enforces uniqueness on `(runId, fingerprint)` and records each page/selector as an `IssueOccurrence`. Counts in reports are unique issues, while page-level counts use occurrences.

## Health score

```
weighted = Σ severity weights  (CRITICAL 10, HIGH 5, MEDIUM 2, LOW 0.5, INFO 0)
score    = max(0, round(100 - (weighted / max(pagesCrawled, 1)) * 4))
```

Informational findings do not affect the score. The formula is heuristic, versioned (`scoringVersion`) and displayed with that caveat. It is not a Lighthouse performance score.

## Evidence requirements

Every issue should carry as much deterministic evidence as applicable:

- page URL and where it was found
- selector and escaped DOM snippet
- screenshot artifact (element crop or page screenshot)
- request URL, method and status for network findings
- axe rule ID, impact, help URL and node targets
- bounding box and viewport
- related URLs for cross-page findings

## Non-goals

No LLM classification, no probabilistic confidence scores presented as facts, no active exploitation, no form submission and no CAPTCHA bypass.
