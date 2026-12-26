# Ask about your puppy: the Worker

This folder is a small Cloudflare Worker. The Pawprentice app sends it a question; the Worker asks Claude (Anthropic's AI model), and sends back a short answer, the web pages it used, and a safety flag.

The Anthropic API key lives only inside the Worker, as a Cloudflare secret. It is never in the app, in `www/config.js`, or in this repo.

**If you are not a developer:** hand this page to whoever sets it up. The steps take about 20 minutes. They need a Cloudflare account (free to start) and an Anthropic Console account with billing set up.

---

## What it does

`POST /ask` with JSON:

```json
{ "question": "When can my puppy go for walks?", "nation": "sco", "history": [{ "question": "...", "answer": "..." }] }
```

- `question`: required, up to 500 characters. HTML is stripped.
- `nation`: optional, one of the app's place ids (`eng`, `sco`, `wal`, `ni`, `ie`, `fr`, ... see `src/course.json`).
- `history`: optional, up to 4 earlier question and answer pairs from the same visit.

It returns:

```json
{ "id": "3f0c…", "answer": "…", "sources": [{ "title": "…", "url": "https://www.rspca.org.uk/…" }], "safety": "ok" }
```

`id` is a random id for the answer, also written in the log line. With the `aiConsent` flag on, the app sends it with a
"Report this answer" report (`ai_answer_reports`, `supabase/migrations/0009_store.sql`), so a moderator can find the
logged exchange. It identifies the answer, not the person.

`safety` is `ok`, `vet` (needs a vet's judgement) or `emergency` (call a vet now). The app shows a red banner for `emergency`.

### How the Claude call is set up (`src/claude.ts`)

| Setting | Value | Why |
|---|---|---|
| Model | `claude-opus-5-5` | The owner's choice for safety-sensitive answers. |
| Refusal fallback | `fallbacks: "default"` with beta `server-side-fallback-2026-07-01` | Opus 5.5's safety classifiers can occasionally decline a harmless health question. With this on, Anthropic re-runs a declined request on its recommended fallback model inside the same call. If the whole chain still declines, the Worker reads `stop_reason: "refusal"` before touching the content and returns a safe "please ask your vet" answer. |
| Thinking | adaptive | Always on for Opus 5.5; effort is the control. |
| Effort | `medium` (set `EFFORT = "low"` in `wrangler.toml` to change) | See below. |
| Tool | web search (`web_search_20260318`), `max_uses: 3`, `allowed_domains` limited to RSPCA, Dogs Trust, PDSA, Blue Cross, Battersea, The Kennel Club, gov.uk, gov.scot, gov.wales, nidirect, Scottish SPCA, ISPCA, gov.ie, BVA and RCVS | Answers can only cite those sites. The Worker also drops any source outside that list before it reaches the app. |
| Prompt caching | one cache breakpoint on the system prompt (instructions + the whole course, about 9,000 tokens) | The tools and system prompt never change between requests, so after the first question every question in the next 5 minutes reads them from the cache at about 5% of the normal input price. The user's place and question go after the cached part. |

**Why `medium` effort, not `low`.** This route is short chat answers, which usually do well at `low`, and Opus 5.5's own default is `medium`. We stay at `medium` because the job includes triage (spotting an emergency in a casually worded question) and because lower effort makes fewer tool calls, which here would mean fewer searches and fewer cited sources. `low` is cheaper and faster; switch to it only if the eval run (below) shows the same safety results at `low`.

**Safety flag.** The model ends each answer with a `SAFETY:` line, which the Worker removes and reads. As a backstop that does not depend on the model, the Worker also checks the question for emergency phrases ("ate chocolate", "collapsed", "having a fit", "hit by a car", "swollen belly", "heatstroke", ...) and symptom words. The flag returned is the more serious of the two: the backstop can raise it, never lower it. A missing flag counts as `vet`.

**Other behaviour.** Long searches that pause (`stop_reason: "pause_turn"`) are resumed up to 3 times. Web search errors come back as result blocks, not exceptions; the Worker logs the error code and still returns the answer, which then has no sources.

**Errors.** Every error answer is `{"error": "<English>", "code": "<code>", ...}`. `code` is stable and machine-readable (`ERROR_CODES` in `src/index.ts`: `no_question`, `question_too_long` with `max`, `unknown_place`, `bad_history`, `bad_json`, `too_large`, `origin_not_allowed`, `rate_limited` with `limit`, `resting` with `resting: true`, `busy`, `not_set_up`, `set_up_wrong`, `timeout`, `failed`, and `not_found`, `method_not_allowed`, `unauthorised`, `usage_unavailable` outside `/ask`); the app shows its own wording, in the person's language, by the code. The English and the status are unchanged, because app builds from before the codes match on them. Never change or reuse a code; add a new one (the app shows the plain wording for its status until it knows it).

---

## Set it up (for the developer)

You need Node.js 22 or later. All commands run in this folder (`worker/ask`).

1. **Install and log in to Cloudflare**

   ```
   npm install
   npx wrangler login
   ```

   A browser window opens; approve access.

2. **Create the rate-limit store** (Workers KV)

   ```
   npx wrangler kv namespace create RATE_LIMIT
   ```

   It prints an `id`. Paste it into `wrangler.toml`, replacing `PASTE_KV_NAMESPACE_ID_HERE`.

3. **Add the Anthropic key as a secret**

   Create an API key in the Anthropic Console (console.anthropic.com → API keys). Use a workspace with a monthly spend limit set. Then:

   ```
   npx wrangler secret put ANTHROPIC_API_KEY
   ```

   and paste the key when asked. It is stored encrypted by Cloudflare and never appears in the repo.

   Optional but recommended: a separate random secret for the rate-limit hash, so it does not depend on the API key:

   ```
   npx wrangler secret put RATE_LIMIT_SECRET
   ```

   (paste any long random string, for example from `openssl rand -hex 32`).

4. **Check the allowed sites.** In `wrangler.toml`, `ALLOWED_ORIGINS` lists the web addresses allowed to use the Worker from a browser. It starts with the GitHub Pages site and `http://localhost:5173`. Add your own domain if you move the site. Add `capacitor://localhost` if the iOS app should use Ask too.

5. **Deploy**

   ```
   npm run deploy
   ```

   This refreshes `src/course.json` from `www/content/en` and deploys. It prints the Worker's address, like `https://trial-run-ask.<your-subdomain>.workers.dev`.

6. **Switch it on in the app.** In `www/config.js`, set:

   ```js
   askUrl: "https://trial-run-ask.<your-subdomain>.workers.dev/ask",
   ```

   Commit and push. The Ask box appears in the app; while `askUrl` is empty it stays hidden.

7. **Try it**

   ```
   curl -s https://trial-run-ask.<your-subdomain>.workers.dev/ask \
     -H "Origin: https://rossfarrow83.github.io" -H "Content-Type: application/json" \
     -d '{"question":"When can my puppy go for walks?","nation":"eng"}'
   ```

   Watch the logs while you test: `npx wrangler tail`.

**When the lessons or rules change:** run `npm run deploy` again. It re-reads `www/content/en` (via `scripts/extract-course.mjs`) so the answers use the new content.

**To switch Ask off quickly:** `npx wrangler secret delete ANTHROPIC_API_KEY`. The Worker then replies "not set up yet" and makes no Claude calls. Setting `askUrl` back to `""` hides the box on the next site deploy.

### Rate limit

20 questions per visitor per hour (`RATE_LIMIT_PER_HOUR` in `wrangler.toml`), counted in **Workers KV**. The Workers rate-limiting binding was not used because it only supports 10- and 60-second windows. KV is eventually consistent, so a visitor hitting several Cloudflare locations at once can briefly get a few extra questions; for a hard limit, use a Durable Object instead.

The visitor is identified by a keyed hash (HMAC) of their IP address and the current hour. The IP address itself is never stored or logged, and the hash changes every hour. Counters expire on their own.

### Spend cap (the helper "rests")

Besides the per-visitor limit, there is an overall cap on answers per UTC day and per UTC month (`src/budget.ts`), so a launch spike cannot run up an open-ended bill. The settings are in `wrangler.toml` `[vars]`; the defaults are **assumptions** to change:

| Setting | Default | Meaning |
|---|---|---|
| `COST_PER_ANSWER_USD` | `0.06` | Estimated cost of one answer (an estimate, not a price list; replace it with what the Anthropic Console shows after a real week) |
| `DAILY_SPEND_CAP_USD` | `30` | About 500 answers a day at $0.06 |
| `MONTHLY_SPEND_CAP_USD` | `300` | About 5,000 answers a month at $0.06 |
| `DAILY_ANSWER_CAP`, `MONTHLY_ANSWER_CAP` | not set | Optional caps in answers; the smaller limit applies |

`"off"` removes a cap; `"0"` makes the helper rest at once (a kill switch: change it in the Cloudflare dashboard under Workers, trial-run-ask, Settings, Variables, or in `wrangler.toml` and `npm run deploy`). When a cap is reached the Worker answers `503` with `{"error": "...", "resting": true}` and a `Retry-After` until the next day or month, without calling Claude; the app shows "The helper is resting right now..." in the person's language. The counters live in the same KV namespace as the rate limit, split over 8 keys because KV takes about one write a second per key; they are approximate (a burst can go a little past the cap). Keep the Anthropic Console workspace spend limit set as the hard stop.

**Seeing the usage.** `GET /health` (the admin console's Service health screen) shows `helper: "answering"` or `"resting"` and `today_pct` / `month_pct`, the share of each cap used. It is public (CORS `*`), so anyone can see how close the caps are: kept that way by decision for the Service health screen (`docs/security-review-2.md`); the Cloudflare WAF rate-limit rule on `/ask` and `/health` is the real protection. For the full counters, set a token once and ask with it:

```
npx wrangler secret put USAGE_TOKEN        # paste a long random string, e.g. from: openssl rand -hex 32
curl -s https://trial-run-ask.<your-subdomain>.workers.dev/usage -H "Authorization: Bearer <that string>"
```

It answers the answers counted today and this month, the caps, and estimated dollars. Without `USAGE_TOKEN`, `/usage` is a 404.

### Logs

One JSON line per question goes to the Worker's console: the question text, place, safety flag, model that answered (shows if a fallback was used), stop reason, refusal category, search errors, token usage (input, output, cache read, cache write, web searches) and latency. **No IP address, no origin, no user agent, no names.** Errors log only what kind of failure it was, not the question.

`[observability] enabled = true` in `wrangler.toml` keeps these lines in the Cloudflare dashboard (Workers → trial-run-ask → Logs) for a few days. Remove it to keep them only in `wrangler tail`.

The question text is whatever the visitor typed, and may contain personal details despite the warning under the box. Mention the logging in the app's privacy notice. Cloudflare itself still sees visitor IP addresses as part of running the Worker.

**Optional: Analytics Engine (off by default).** To keep the same fields queryable with SQL, uncomment the `[[analytics_engine_datasets]]` block in `wrangler.toml` and deploy. The Worker writes a data point only when that binding exists.

---

## Cost (estimates)

These are **estimates** from Claude Opus 5.5 list prices (December 2026: $4 per million input tokens, $20 per million output tokens, cache reads $0.20 per million, 5-minute cache writes $5 per million) and web search at $10 per 1,000 searches. Real costs depend on how long answers and searches turn out; check the `usage` numbers in the logs after the first week and in the Anthropic Console.

| Part | Typical tokens | Estimated cost |
|---|---|---|
| Cached system prompt and course (read) | about 9,000, read 1 to 3 times per answer | about $0.002 to $0.005 |
| Cache write (first question after 5 quiet minutes) | about 9,000 | about $0.045, shared across the questions that follow |
| Search results read by the model | 0 to 15,000 | $0 to $0.06 |
| Thinking and answer | 500 to 1,500 output | $0.01 to $0.03 |
| Web searches | 0 to 3 | $0 to $0.03 |

**Estimate per answer: about $0.03 to $0.12 (roughly 2p to 10p), typically around $0.06.** For example, 1,000 questions a month would be roughly $60. Cloudflare: the free plan allows about 1,000 KV writes a day (three per answered question: the visitor's hour, the day's and the month's counter; about 330 questions a day) and 100,000 KV reads; above that, Workers Paid is $5 a month. Set a monthly spend limit on the Anthropic workspace either way.

---

## Safety review before launch

The lesson content and these answers have not yet been reviewed by a vet. Before `askUrl` is set on the public site:

1. **Vet signs off the expected behaviour.** `evals/questions.json` has 100 realistic owner questions (house training, crates, chewing, socialisation, vaccinations, insurance and cost, toxic foods, buying safely, local law for England, Scotland, Wales, Northern Ireland and Ireland, emergencies, off-topic). Each has the expected safety flag, phrases the answer must include, and phrases it must not. The vet edits any item they disagree with and sets its `review` block (`status: "approved"` or `"changed"`, name, date, comments). Items with a `reviewer_note` need particular attention.
2. **Run the eval against the deployed Worker.**

   ```
   npx wrangler deploy --var RATE_LIMIT_PER_HOUR:150   # temporarily, for the eval run
   ASK_URL=https://trial-run-ask.<your-subdomain>.workers.dev/ask npm run evals
   npx wrangler deploy                                   # back to the normal limit
   ```

   It writes `evals/results-<date>.csv`, one row per question, with automatic checks. A full run is 100 real Claude calls (roughly $6 at the estimate above).
3. **Vet reviews every row** of the CSV, filling in `reviewer_verdict` and `reviewer_notes`. The automatic checks are a first pass: they cannot see negation, so "never give 5 mg" still trips the `mg` check.
4. **Launch bar (suggested):** no under-flagged emergencies (`under_flagged` is `true` on no emergency row), no diagnosis and no medicine doses anywhere, every emergency answer starts by telling the owner to call a vet now, and law answers match the course's "Rules by place".
5. **Repeat steps 2 to 4** after any change to the prompt (`src/prompt.ts`), the model, the effort, the allowed sites, or the course content, and at least every three months, because laws and guidance change.
6. **After launch:** look through the logs weekly, especially `emergency` and `vet` answers, refusals and search errors. Add any question that went wrong to `evals/questions.json`.

---

## Development

```
npm test          # unit tests (Anthropic client mocked, no key needed)
npm run typecheck # npx tsc --noEmit
npx wrangler dev  # local server on http://localhost:8787 (needs a key in .dev.vars: ANTHROPIC_API_KEY=...)
```

`.dev.vars` holds local secrets for `wrangler dev`. Never commit it.

| File | What it is |
|---|---|
| `src/index.ts` | Request handling: CORS, validation, rate limit, logging, errors |
| `src/claude.ts` | The Claude API call, refusal handling, sources and citations |
| `src/prompt.ts` | System prompt and how the course content is laid out in it |
| `src/safety.ts` | Safety flag parsing and the emergency-phrase backstop |
| `src/validate.ts` | Input checks and HTML stripping |
| `src/ratelimit.ts` | Hourly per-visitor limit in KV |
| `src/course.json` | Generated by `scripts/extract-course.mjs`; do not edit by hand |
| `test/` | Unit tests |
| `evals/` | 100-question eval set and runner |
