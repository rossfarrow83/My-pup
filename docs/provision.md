# Provisioning the launch services over their APIs

Five commands set up Supabase, Cloudflare, Resend and Stripe for the launch, using **only HTTPS** to
`api.supabase.com`, `api.cloudflare.com`, `api.resend.com` and `api.stripe.com`. They never need psql, a database
password, wrangler or a browser login. They were written to run from a machine whose network proxy adds each
service's key to the request, so **no key needs to be on the machine**: each script sends `Authorization: Bearer proxy`
and the proxy puts the real key in its place. On an ordinary computer, put the keys in the environment variables
named below instead.

Without giving any token to a script, the same set-up by hand in the dashboards: `docs/launch-by-hand.md` (the
database as one SQL Editor paste, `npm run supabase:bundle`).

These are a second route next to `docs/switch-on.md` (psql and wrangler on your own Mac). Both record the database
migrations in the same table, so either can be used next time.

**Every script:**

- has `--dry-run`, which prints each step and contacts nothing (no network at all), and `--help`;
- is safe to run again: it looks first and makes only what is missing; a second run reports "ok" for everything;
- never writes a secret to a file and never prints one (every secret seen in a run is blanked from the output);
- never changes a price, a flag or a Worker kill switch (`SENDING`, `EMAIL_PROVIDER`, `PRICE_TEST`, `GIFTS`, ...);
- leaves the files it changes (`www/config.js`, `worker/*/wrangler.toml`, `deploy/stripe.json`; public values only)
  for you to commit, and stops before contacting anything if the checkout is on `main`.

## The name and the domain: one place

The scripts take the product's name and slug from `www/brand.json` (`name`, and `slug` or the slug `npm run rebrand`
makes from the name), and the domain from `--domain`, or from `www/brand.json` once `npm run rebrand -- ... --domain`
has put it there (`domain`, or `siteUrl` when it is no longer the GitHub Pages address). With neither they stop and
say so, before contacting anything. So nothing here has the product's name or domain written into it: a rebrand
changes them for these scripts too.

- the Supabase project is named with the slug (a later run finds it by the address in `www/config.js`, so a rebrand
  does not make a second one); the workers.dev subdomain, if the account has none yet, is the slug too;
- the redirect domains are the same name under `.co.uk` and `.uk` (each only if it is in the Cloudflare account);
- the plan's Stripe product is "<name> monthly", the webhook's description "<name> payments Worker", and the sign-in
  emails' sender name the name, when they are made;
- what the scripts find things by again is fixed and has no name in it: Stripe's lookup keys (`plan_monthly`,
  `second_person_monthly`) and the `provision_product` metadata, the idempotency keys, the DNS record comment
  "made by npm run provision", the redirect rule's "provision: send ..." description, the Resend key names. A rebrand
  never makes them twice.

The commands below use the site's domain, `trialrun.example` (a placeholder until `npm run rebrand -- ... --domain`
or `npm run launch` writes the real one here; the scripts refuse a placeholder in a real run).

## The order

```
git switch -c provision/launch        # the files these change are committed here, never on main
npm ci                                # esbuild, to build the Workers
npm run provision:all -- --domain trialrun.example --dry-run    # the whole order, what each step makes and needs
npm run provision:supabase -- --domain trialrun.example
npm run provision:cloudflare -- --domain trialrun.example --email-from hello --var COMPANY_NAME="..." --var COMPANY_ADDRESS="..."
npm run provision:resend -- --domain trialrun.example --smtp-from hello
npm run provision:stripe -- --domain trialrun.example           # test key first; later with the live key: --live too
npm run golive:check
```

(`--domain` can be left out once `www/brand.json` has the domain.) `npm run provision:all` runs the four in that
order (it takes `--domain`, `--org`, `--email-from`, `--smtp-from`, `--live`, `--workers-subdomain`, `--only`), and
stops at the first step that stops. A sender given as just the part before the @ is at the domain: `--email-from
hello` is "<name> <hello@ the domain>", `--smtp-from hello` is hello@ the domain; a full address works too. The
sender address is a choice: any address at the domain can send once the domain is verified; it needs no mailbox,
but replies go nowhere unless you set one up (or set `REPLY_TO`). `COMPANY_NAME` and `COMPANY_ADDRESS` are shown in every email footer (the law asks for
them): give the company's real details, or leave them out and the email Worker stays "not set up" (it sends nothing
while `SENDING` is off anyway).

## What each one does

### 1. `npm run provision:supabase` (Supabase Management API)

1. Finds the project named with the brand's slug (or the one `www/config.js` already points at, or `--ref`), or
   makes it in **eu-west-2 (London)** in your organisation (`--org SLUG` if you have more than one). The database password is made on the machine, 32 random characters, and is **never printed
   or saved**: the app never needs it. If you ever do, reset it in the dashboard (Project Settings, Database, Reset
   database password). The plan is the organisation's: a new organisation is on the free plan (two free projects).
2. Waits until the project and its auth, database and REST services are healthy (up to 10 minutes; `--wait-minutes`).
3. Adds the tables: every `supabase/migrations/*.sql` in order, **one migration per call** of the SQL endpoint, the
   migration and its line in `supabase_migrations.schema_migrations` (the table the Supabase CLI and
   `npm run setup:supabase` use) in the same call. Then `supabase/word-filter.sql` and `supabase/answer-key.sql`
   (they only add and update, so they run every time).
4. Reads the public key (the legacy `anon` key, or the `sb_publishable_` key if the project has no legacy keys) and
   writes `supabaseUrl` and `supabaseAnonKey` into `www/config.js`.
5. Sign-in settings: Site URL `https://trialrun.example`; redirect addresses `https://trialrun.example/**`, the
   same with `www.` in front, `https://rossfarrow83.github.io/My-pup/**` and `http://localhost:5173/**`
   (added to any already there, never removed); email sign-in on, "Confirm email" on; the magic link and confirm
   sign-up subjects from `worker/email/auth-templates/subjects.txt` and their wording from the `.html` files beside
   it (`--no-templates` keeps Supabase's own wording).

**One call, one transaction.** The SQL endpoint takes the whole file as one message, and PostgreSQL runs a message of
several statements as one transaction, so a failing migration leaves nothing behind and is not recorded. That is
checked at the start of every run, not assumed: the script makes a test table and then an error in one call, and
stops (before any migration) if the table survived. No migration may contain its own `BEGIN`/`COMMIT` or a statement
that cannot run in a transaction (`CREATE INDEX CONCURRENTLY`, `VACUUM`, ...): the script checks every file first,
with a splitter that understands quotes, comments and `$$` function bodies. `word-filter.sql` and `answer-key.sql`
wrap themselves in `begin; ... commit;`: those two lines are taken out before sending (an explicit `BEGIN` on the
endpoint's pooled connection could leave a failed transaction open). This was run end to end against a local
PostgreSQL 16 with the Supabase stand-in schema, each call sent as one message the way the endpoint does: all 51
migrations, the word filter (127 terms) and the answer key went in; a second run ran nothing; a deliberately broken
migration was rolled back completely and not recorded.

Options: `--ref REF` (an existing project), `--through 0042`, `--mark-applied-through 0042` (a database set up by
hand in the SQL Editor), `--skip-migrations`, `--skip-auth`.

### 2. `npm run provision:cloudflare` (Cloudflare API)

1. **DNS for GitHub Pages** on the domain: the four A records `185.199.108.153`, `185.199.109.153`,
   `185.199.110.153`, `185.199.111.153`, the four AAAA records `2606:50c0:8000::153` to `2606:50c0:8003::153`, and
   `www` as a CNAME to `rossfarrow83.github.io`, all **DNS only** (grey cloud): GitHub issues the site's certificate
   itself and cannot while Cloudflare's proxy is in front. Another A, AAAA or CNAME at those names stops the script
   and is listed; `--replace` deletes them. It warns if a CAA record would stop Let's Encrypt (GitHub's certificate
   authority). `--github-challenge VALUE` adds GitHub's domain verification TXT record
   (`_github-pages-challenge-rossfarrow83`), which stops anyone else's GitHub Pages site claiming the domain.
2. **Redirects** from the same name under `.co.uk` and `.uk` (each only if it is in the account): proxied
   placeholder records for the bare name and `www` (`192.0.2.1` and `100::`, addresses Cloudflare answers itself), and
   one **Single Redirect** rule per zone: `https://trialrun.example` plus the same path, 301, query string kept.
   Single Redirects rather than Page Rules: Cloudflare is retiring Page Rules, the free plan includes Single
   Redirects, and one rule per zone covers every path.
3. **The Workers** `worker/payments` and `worker/email` (the AI helper stays off; push, insurer and reports keep using
   `npm run setup:worker`). Each is built on the machine with esbuild the way wrangler builds it (one ES module),
   uploaded with its `[vars]` and rate limit from `wrangler.toml`, its cron triggers (email: every minute and 09:17
   daily), and switched on at `<name>.<subdomain>.workers.dev` (the account's subdomain, or a new one named with
   the brand's slug; `--workers-subdomain`). Uploads keep the Worker's secrets. Settings it fills: `SUPABASE_URL` (and the
   email Worker's `SUPABASE_ANON_KEY`) from `www/config.js`, `SITE_URL` `https://trialrun.example/` (`--site-url`),
   `ALLOWED_ORIGINS` plus `https://trialrun.example` and the same with `www.`, the email Worker's own
   `WORKER_URL`, and `EMAIL_FROM` and others with `--email-from` / `--var NAME=VALUE`. These are written back into
   `wrangler.toml` so a later `wrangler deploy` keeps them, and the Worker addresses go into `www/config.js`
   (`paymentsUrl`, `emailUrl`; no flag changes). A Worker using something this cannot deploy (KV, D1, Durable
   Objects) makes it stop and point at `npm run setup:worker`.
4. **Worker secrets**, only those not set yet, straight from memory to Cloudflare: `SUPABASE_SERVICE_ROLE_KEY` read
   from Supabase's API (both Workers), `UNSUBSCRIBE_SECRET` made at random once (never replaced afterwards), and
   `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `REVENUECAT_WEBHOOK_AUTH`,
   `TURNSTILE_SECRET` if they are in the environment as real values. It lists what is still missing and who sets it.
   `--reset-secret NAME` replaces one.

It tries each Worker's `/health` but only warns if it cannot reach it (a new workers.dev address takes a minute, and
the proxy may not allow workers.dev).

### 3. `npm run provision:resend` (Resend API)

1. Adds the domain in Resend in **eu-west-1 (Ireland)**, or finds it (a domain's region cannot change).
2. Makes the records Resend asks for in Cloudflare, DNS only: SPF (an MX and a TXT on `send.` the domain) and
   DKIM (`resend._domainkey`); plus `_dmarc` `v=DMARC1; p=none;` if there is no DMARC record (tighten it later,
   `docs/emails.md`). Receiving mail and click tracking are not set up.
3. Asks Resend to verify and checks every 15 seconds for up to 5 minutes (`--wait-minutes`). If it is not verified
   yet, run it again later: it only checks then.
4. The email Worker's keys, only if not set: a new **sending-only** key for the domain goes straight into
   `RESEND_API_KEY`; a webhook to `<email Worker>/webhooks/resend` (delivered, delayed, bounced, complained) is made
   and its signing secret goes straight into `RESEND_WEBHOOK_SECRET`. Resend shows these only once, so they are never
   printed: if the Worker loses one, `--replace-webhook` makes the webhook again.
5. With `--smtp-from hello` (hello@ the domain): Supabase's sign-in emails go through Resend's SMTP (`smtp.resend.com`,
   port 465, user `resend`, a second sending-only key as the password, straight from Resend to Supabase), sender name
   the brand's name (`--smtp-name`). Run once the domain is verified, or the sign-in emails fail until it is.

Sending stays off: the email Worker keeps `SENDING = "off"` and `EMAIL_PROVIDER = "log"` (switching on:
`docs/emails.md`).

### 4. `npm run provision:stripe` (Stripe API)

1. Asks Stripe whether the key is test or live. A **live** key stops unless `--live` is given.
2. Products and prices, found by lookup key, made only if missing, never changed or deleted:
   **<name> monthly**, `plan_monthly`, 699 US cents a month; **Second person monthly**, `second_person_monthly`,
   300 US cents a month; tax inclusive, as the Worker's Checkout charges. A product is found again by its
   `provision_product` metadata, never by its name: after a rebrand, rename it in the dashboard if wanted. The lookup keys and amounts are checked
   against `www/content/en/prices.json` first; an existing price with that lookup key but another amount stops it.
3. The webhook `<payments Worker>/webhooks/stripe` with the six events `worker/payments/README.md` lists
   (`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`); its signing secret goes straight
   into the Worker's `STRIPE_WEBHOOK_SECRET` (if that fails, the new endpoint is deleted again). An existing endpoint
   gets missing events added. `--replace-webhook` makes it again if the Worker lost the secret.
4. `STRIPE_SECRET_KEY` goes into the Worker only if a real key of the same mode is in the environment; otherwise it
   says how to add it in the Cloudflare dashboard (through the proxy, the machine never sees the key).
5. Writes the public ids (prices, products, the webhook, and `STRIPE_PUBLISHABLE_KEY` if set) into
   `deploy/stripe.json` under `test` or `live`.

**Price ids are not needed anywhere else today**: the payments Worker builds its Checkout lines from `prices.json`
(`price_data`), so the amounts match by design. The ids are kept for the dashboard, reports and checking.

## Tokens and permissions

| Service | Variable (if not through the proxy) | What it must be allowed to do |
|---|---|---|
| Supabase | `SUPABASE_ACCESS_TOKEN` | A personal access token (Account, Access Tokens). It acts as you in every organisation you belong to. |
| Cloudflare | `CLOUDFLARE_API_TOKEN` | A custom token. **Zone, Zone, Read** (to find the zones); **Zone, DNS, Edit**; **Zone, Single Redirect, Edit** (shown in the API as "Dynamic URL Redirects"; only for the .co.uk/.uk redirects); **Account, Workers Scripts, Edit** (upload, secrets, crons, the workers.dev subdomain). Zone resources: all zones in the account (or the domain and its .co.uk and .uk). Account, Cloudflare Pages, Edit is not used by these scripts. |
| Resend | `RESEND_API_KEY` | **Full access** (it adds the domain, makes the sending-only keys and the webhook). |
| Stripe | `STRIPE_API_KEY` | The secret key (test first). A restricted key also works with: Products write, Prices write, Webhook Endpoints write, Balance read. |

The scripts only call those four API hosts (and try each Worker's `/health` on workers.dev, warning if blocked). They
never call `<ref>.supabase.co` or the database port.

## Endpoints, and how sure we are of each

All paths live in `scripts/provision/endpoints.mjs`. "Checked" means read in the service's own published OpenAPI
description (Supabase, Cloudflare) or official SDK source (Resend) on 30 December 2026; "known" means long-stable
public API not re-read (Stripe's docs were not reachable from the machine they were written on).

| Service | Endpoint | How sure |
|---|---|---|
| Supabase | `GET /v1/organizations`; `GET`, `POST /v1/projects` (`name`, `organization_slug`, `db_pass`, `region_selection`; falls back to the older `organization_id` and `region` if refused) | checked |
| Supabase | `GET /v1/projects/{ref}`; `GET /v1/projects/{ref}/health?services=auth,db,rest` | checked |
| Supabase | `POST /v1/projects/{ref}/database/query` (`{ query }`) | checked; Supabase marks it beta, so one-call-one-transaction is tested at run time |
| Supabase | `GET /v1/projects/{ref}/api-keys?reveal=`; `GET`, `PATCH /v1/projects/{ref}/config/auth` | checked |
| Cloudflare | `GET /zones?name=`; `GET`, `POST /zones/{id}/dns_records`; `PATCH`, `DELETE /zones/{id}/dns_records/{record}` | checked |
| Cloudflare | `GET`, `PUT /zones/{id}/rulesets/phases/http_request_dynamic_redirect/entrypoint`; `POST`, `PATCH /zones/{id}/rulesets/{rs}/rules[/{rule}]` | checked |
| Cloudflare | `GET`, `PUT /accounts/{a}/workers/subdomain`; `PUT /accounts/{a}/workers/scripts/{name}` (multipart: metadata and `index.js`, bindings `plain_text` and `ratelimit`, `keep_bindings`); `POST .../subdomain`; `PUT .../schedules`; `GET`, `PUT .../secrets` | checked |
| Resend | `GET`, `POST /domains`; `GET /domains/{id}`; `POST /domains/{id}/verify`; `GET`, `POST /api-keys` | checked |
| Resend | `GET`, `POST /webhooks`; `DELETE /webhooks/{id}` | checked against the SDK; the newest part of Resend's API, so the least sure. If it is refused the script says how to make the webhook by hand and carries on |
| Stripe | `GET /v1/balance`; `GET`, `POST /v1/products`; `GET /v1/prices?lookup_keys[]=`; `POST /v1/prices`; `GET`, `POST /v1/webhook_endpoints`; `POST`, `DELETE /v1/webhook_endpoints/{id}` | known |

## Left for a person

- Before: the four accounts and their keys (above); the domain (and its .co.uk / .uk if owned) added to
  Cloudflare with the registrar's nameservers changed to Cloudflare's.
- The payments Worker's `STRIPE_SECRET_KEY`: Cloudflare dashboard, Workers & Pages, `trial-run-payments`, Settings,
  Variables and Secrets, Add, type Secret, paste the Stripe secret key of the same mode, Deploy.
- GitHub: the repository's Settings, Pages, Custom domain `trialrun.example`, Save; when the DNS check passes, tick
  Enforce HTTPS. (The site is published by a GitHub Actions workflow, so a `CNAME` file is not used.)
- Stripe: Settings, Billing, Customer portal (`docs/payments.md`).
- Supabase: sign in once, then make yourself the first admin (`supabase/README.md`, section 10).
- Commit the changed files on the branch, run the tests, merge. Switching features on is still
  `npm run switch-on -- ...` (`docs/switch-on.md`).

## Undo

- **Files:** `git switch main && git branch -D provision/launch` before merging; nothing in the app used them.
- **Supabase:** the project can be paused or deleted in the dashboard (Project Settings, General). Tables stay unused
  while `www/config.js` has no address. Sign-in settings: Authentication, URL Configuration and Emails.
- **Cloudflare DNS:** every record made carries the comment "made by npm run provision"; delete them in DNS, Records.
  The redirect rule: Rules, Redirect Rules, "provision: send ...". A Worker: Workers & Pages, the Worker, Settings,
  Delete (or `cd worker/<name> && npx wrangler delete`). A secret: the Worker's Variables and Secrets.
- **Resend:** Domains, the domain, Delete (then remove its DNS records); API Keys named "... (npm run provision)"
  and the webhook to the email Worker; Supabase SMTP: Authentication, Emails, SMTP Settings, off.
- **Stripe:** prices cannot be deleted, only archived (Products, the product, the price, Archive), and archiving
  keeps the lookup key, so run the script again only after removing it; the webhook: Developers, Webhooks, Delete.

## For the developer

`scripts/provision/` (`endpoints.mjs` every address, `lib.mjs` the HTTPS client with careful retries, secret
blanking, the SQL splitter and the `wrangler.toml` reader; one file per service; `all.mjs`). Tests:
`node --test tests/provision.test.mjs` (stand-in Supabase, Cloudflare, Resend and Stripe in memory, scratch folders;
no network; dry runs checked to make no request and change no file; secrets checked to be absent from output and
files; second runs checked to make nothing).
