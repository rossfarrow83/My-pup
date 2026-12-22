# Launch capacity: every known limit, and what to do before 10,000 people arrive

The launch plan aims for up to about 10,000 new users in 48 hours. This page lists every limit we know of that such a
spike can hit, where it is set, how to raise it, and who has to act (**Claude**: a change in this repository, which
Claude can make on request; **Ross**: a dashboard, an account, a payment or a decision). Facts that could not be
confirmed from the code or from official documentation available while writing are marked **to check**: confirm them
on the provider's current pricing or limits page before relying on them.

## Summary: do these before launch

1. **Hosting** (Ross, about an hour; Claude for the repository side): move the site to Cloudflare Pages
   (`docs/hosting-cloudflare.md`). The estimate below is about 76 GB for 10,000 users, against GitHub Pages' soft
   limit of 100 GB a month.
2. **Email** (Ross): custom SMTP for Supabase sign-in emails, and a paid tier at the email provider. The free tiers
   send a few hundred emails a day at most; 10,000 sign-ups need 10,000+ emails.
3. **AI helper** (Ross): set the spend caps you are comfortable with (`worker/ask/wrangler.toml`), the Anthropic
   Console workspace limit above them, and check the Anthropic rate-limit tier.
4. **Cloudflare Workers plan** (Ross): the paid Workers plan if the AI helper is on (Workers KV writes, below).
5. **Supabase plan** (Ross): check the free plan's limits against 10,000 sign-ups (below).
6. **Status page** (Claude, ready): `www/status.html` and the in-app notice (`docs/status.md`) for telling people
   when something is resting or down.

## The limits

| Limit | Value | Where it is set | How to raise it | Who |
|---|---|---|---|---|
| Website bandwidth, GitHub Pages | Soft limit **100 GB a month** (GitHub's published usage limits for Pages; also 10 builds an hour, soft) | GitHub | Cannot be raised; move to Cloudflare Pages (`docs/hosting-cloudflare.md`) | Ross (accounts), Claude (ready: workflow, headers) |
| Website bandwidth, Cloudflare Pages | Static requests and bandwidth not metered on the free plan (**to check**); 20,000 files and 25 MiB a file per deploy (**to check**) | Cloudflare | Plan page | Ross |
| Waitlist sign-ups through the public (anon) key | **300 an hour** in all, and the same address at most 3 times a day | `supabase/migrations/0012_security.sql` (`waitlist` trigger, `>= 300`) | A new migration changing the 300; or send sign-ups through the email Worker's Turnstile-checked form (`config.js` `waitlistUrl` with `turnstileSiteKey`), which is not limited by that count (owned by the launch-kit work, not changed here) | Claude (migration), Ross (decision; Turnstile keys) |
| Usage statistics ingestion | **20,000 events an hour** in all, 500 a day per install (`too_many_requests`) | `supabase/migrations/0014_analytics.sql` (`analytics_ingest`) | A new migration; events past it are dropped, the app is unaffected | Claude |
| Supabase built-in email (sign-in links) | About **2 emails an hour** on the built-in sender (**to check**: `supabase/README.md` says "just a few emails an hour"; it is for testing only) | Supabase dashboard, Authentication, Emails | Custom SMTP (Authentication, Emails, SMTP Settings), then raise Authentication, Rate Limits, "emails sent per hour" (Supabase's own default for custom SMTP: **to check**) | Ross |
| Email provider, Resend free tier | **100 emails a day** (and a monthly cap, **to check**) | Resend account | A paid Resend plan, sized to the waitlist confirmations, sign-in links and invites expected | Ross |
| Email Worker sending speed | **25 emails a minute** (1,500 an hour) from the outbox | `worker/email/src/index.ts` `BATCH = 25`, cron every minute (`worker/email/wrangler.toml`) | Raise `BATCH` (and the provider's own rate limit, **to check**) | Claude |
| AI helper, per visitor | **20 questions an hour** | `worker/ask/wrangler.toml` `RATE_LIMIT_PER_HOUR` | Change the var and `npm run deploy` | Ross or Claude |
| AI helper, overall spend | **$30 a day, $300 a month** at an estimated **$0.06 an answer** (about 500 and 5,000 answers); then the helper "rests" (503, `resting: true`; the app says so in the person's language) | `worker/ask/wrangler.toml` `DAILY_SPEND_CAP_USD`, `MONTHLY_SPEND_CAP_USD`, `COST_PER_ANSWER_USD` (`src/budget.ts`) | Change the vars (Cloudflare dashboard, Workers, trial-run-ask, Settings, Variables, or `wrangler.toml` and `npm run deploy`). `"0"` rests the helper at once; `"off"` removes a cap | Ross (amounts), Claude |
| AI helper, hard stop | The Anthropic Console workspace spend limit | console.anthropic.com, the workspace's limits | Set it a little above the monthly cap | Ross |
| Anthropic API rate limits | Per organisation tier (requests and tokens a minute; **to check** the tier in the Console) | Anthropic Console, Limits | Higher tiers come with spend history or by asking Anthropic | Ross |
| Workers KV (AI helper counters) | One write a second per key (the counters are split over 8 keys for this); on the free Workers plan, about 1,000 writes a day (**to check**), and each answer writes 3 times (the visitor's hour, the day, the month). Reads: a spend check is 16 KV reads, done at most once every 10 seconds per Worker instance for `/health` and questions together (`src/budget.ts` `CACHE_MS`; docs/security-review-2.md #36) | Cloudflare | The Workers paid plan (**to check** the price and included writes) | Ross |
| Cloudflare Workers requests | Free plan about 100,000 requests a day across Workers (**to check**) | Cloudflare | The Workers paid plan | Ross |
| Payments Worker | 20 requests a minute per IP address on `/code`, `/redeem`, `/checkout` | `worker/payments/wrangler.toml` `[[ratelimits]]` | Change `limit` | Claude |
| Server-side marking | 5 new test attempts an hour per person | `supabase/migrations/0017_server_marking.sql` (`marking_settings`) | Update `marking_settings` | Claude |
| Supabase project | Free plan limits on monthly active users, database size, egress and connections (**to check** all four on the plan page); free projects also pause after a week without activity (**to check**) | Supabase | The Pro plan | Ross |
| PostHog, Sentry (if switched on) | Free-tier event and error quotas (**to check**) | Their dashboards | Their plans | Ross |

## Website bandwidth: the estimate

From `node scripts/load-check.mjs` (December 2026; `--json` for the figures), against a local server that gzips text
files and sends ETags and `deploy/cloudflare/_headers`' cache rules, with 20 visitors at once (0 errors):

| | Requests | Bytes |
|---|---|---|
| First screen only (from the code; `tests/perf.js` measured 354 KB on the wire in a browser, every request before the Road) | 85 files | 333 KB |
| **First visit**, including the service worker's offline copy of the whole app (775 files: every module, stylesheet and content file in en, de and cy) | 775 | **2.68 MB** |
| **Repeat visit** (the service worker asks the network first; unchanged files come back as 304s with no body) | 82 | **43 KB** |
| A lesson clip (24 clips, 28.7 MB in all) | | 1.2 MB on average |

**Estimate for 10,000 users = 76 GB**, with these **assumptions** (change them with `--users`, `--repeat`, `--clips`):

- every user makes one first visit long enough for the service worker to install (2.68 MB) = **26.8 GB**;
- 3 repeat visits each with nothing changed in between = **1.3 GB** (a deploy in between makes the next visit fetch
  the changed files again; not counted);
- 2 lesson clip plays each, each counted as **2 downloads** of the clip (the player streams it, then the service
  worker fetches it again to keep an offline copy, `features/learn/media.js` `mediaCache`; whether the browser's cache
  saves that second download is **to check**) = **47.8 GB**.

So the lesson clips are the biggest part, then the offline copy. What is in place for the clips: never pre-cached
(`scripts/sw-list.mjs` `NEVER_PRECACHE`, checked by `tests/hosting.test.mjs` and `tests/lesson-clips-manifest.test.mjs`),
`preload="none"` on the player (nothing of a clip is fetched before a play), and a week's HTTP cache on Cloudflare so
repeat plays on a device cost nothing. Ways to cut further if needed (not done; each is a product decision): keep the
offline copy of a clip only when the person asks (halves the clip figure); pre-cache only the person's language and
course (about halves the first visit); a smaller clip encoding.

On GitHub Pages this would be about three quarters of the monthly soft limit in two days; on Cloudflare Pages static
bandwidth is not metered (**to check**).

## Who does what

**Claude (in this repository; done or ready):** the AI helper's spend cap and its tests; the Cloudflare Pages
workflow (inert), `_headers`, `_redirects` and the forwarding page; the service worker's redirect-safe cache; the
status page and banner; `scripts/load-check.mjs`; on request, the address change in step 6 of
`docs/hosting-cloudflare.md`, a migration raising the waitlist or analytics limits, a larger email `BATCH`.

**Ross (accounts, money, decisions):** the Cloudflare Pages project, token, GitHub secrets and variable, the domain;
Supabase custom SMTP and plan; the email provider's paid plan; the AI helper's cap amounts and the Anthropic Console
limit; the Cloudflare Workers plan; checking every **to check** above against the providers' current pages.
