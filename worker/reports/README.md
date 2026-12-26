# CSP reports Worker

Receives Content-Security-Policy violation reports from the Pawprentice app and logs a cleaned summary of each. Why it
exists, what it keeps and how to read the reports: `docs/security-review.md`, "Policy-violation reports".

GitHub Pages cannot send headers, so the app cannot use `report-uri` or `report-to` (a `<meta>` policy cannot name a
reporting endpoint). With the `cspReports` flag on and `cspReportUrl` set in `www/config.js`, the app listens for
`securitypolicyviolation` events itself (`www/js/app/features/security/csp-reports.js`) and posts small batches here.
The route also accepts the browsers' own formats (`application/csp-report`, `application/reports+json`) for a host
that can send headers later.

## Set up

1. `cd worker/reports && npm ci`
2. In `wrangler.toml`: set `ALLOWED_ORIGINS` (add `capacitor://localhost,https://localhost` for the apps), pick a
   `namespace_id` for `REPORT_LIMITER` unique to the Cloudflare account, and set `REPORTS = "on"`.
3. `npx wrangler deploy`. No secrets are needed.
4. In `www/config.js`: `cspReportUrl: "https://trial-run-reports.<account>.workers.dev/csp"` and `flags.cspReports: true`.
5. Read the reports in the Cloudflare dashboard: Workers > trial-run-reports > Logs (`event: "csp_report"`). For counts
   over time, uncomment the Analytics Engine dataset in `wrangler.toml`.

## Limits

- 16 KB per request, at most 10 reports kept per request, 30 requests a minute per IP address (Cloudflare rate
  limiting; over the limit, or if the limiter fails, the batch is dropped with 429). Without the limiter binding,
  or with `REPORTS` not `"on"`, the route answers 503 and keeps nothing.
- Kept per report: directive, enforce or report, what was blocked (keyword, scheme or origin only), the page's path
  and the script's path on an allowed origin (no query or fragment), line, column, status, app version. Never the IP
  address, User-Agent, code sample, referrer, policy text, query strings or fragments. Reports from other sites'
  pages and from browser extensions are dropped.
- Every response carries the security headers in `worker/shared/security-headers.ts`.

## Tests

`npm test` (vitest): cleaning, the three formats, origin, size and rate limits, the switch, headers.
