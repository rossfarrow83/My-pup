# Switching things on: one command per account

When you create an outside account (Supabase, Cloudflare, Anthropic, Stripe and so on), this page says what to make
there, then the **one command** that connects it to the app, what success looks like, and how to undo it. You don't
need to read the other set-up guides first: each command does their steps and tells you anything left to do.

**What the commands never do:** create accounts, spend money, push to GitHub, merge, or switch anything on for the
public site. Each one saves its change on a **new branch** (`switch-on/...`), never on `main`. Nothing is live until you
merge that branch. Secret keys are never written to a file: when one is needed, Cloudflare's own tool (wrangler) asks
you to paste it, and our script never sees it. Every command has `--dry-run`, which shows each step and changes nothing.

**Setting up from a machine without psql or wrangler** (HTTPS to the services' APIs only, keys added by a network
proxy): `npm run provision:all -- --domain trialrun.example --dry-run` and `docs/provision.md` make the Supabase project, DNS, redirects, the
payments and email Workers, Resend and the Stripe prices in one go. They record migrations in the same table as
`setup:supabase`, so either route can be used next time.

**Launching by hand instead** (the owner makes the Supabase project in the dashboard and sends only its address and
public key): `docs/launch-by-hand.md`, then `docs/switch-on-accounts.md` for accounts, progress across devices,
households and reminders, in that order.

## Before you start (once)

Open **Terminal** on the Mac, go to the project folder (`cd` to it) and run `npm ci`. You need Node.js 22 or later and
git (if `git` is missing, macOS offers to install it). For Supabase you will also want psql: `brew install libpq &&
brew link --force libpq` (or the Supabase CLI: `brew install supabase/tap/supabase`).

**Check where things stand at any time:**

```
npm run golive:check
```

It lists every service as **Not set up**, **Set up, can't reach**, **Reachable, NOT healthy** or **Healthy**, which
switches (flags) depend on each and whether they are on, then "Next step:" lines in plain English. It ends with
**PASS** (everything switched on is healthy) or **FAIL**. Keys are shown masked. `-- --json` gives the same as data.

## The accounts, in order

| Account | Create there | Then run | Success looks like |
|---|---|---|---|
| **1. Supabase** (accounts, saved progress) | A project in **West EU (London)** (it cannot move later). Keep the database password. From Project Settings, API copy the **Project URL** and the **anon public** key; from **Connect** copy the **Session pooler** connection string. | `npm run setup:supabase` (it asks for the three; the connection string is hidden as you type and never saved) | "Migrations: ... done" for each file, "Health: Sign-in service and database answer", "Saved on the branch switch-on/supabase". Then it lists the dashboard steps left (sign-in addresses, the email code line). |
| **2. The pilot** (no new account) | Nothing. Needs step 1. Decide whether the pilot includes the kitten and rescue courses. | `npm run switch-on -- pilot --support-email <your support inbox>` (add `--with cats,rescue` if chosen; add `--langs de,cy` to offer German and Welsh, which are drafts that need native-speaker review before real participants see them) | `pilot` and `analytics` set to true, the check says PASS, and it prints the tests to run. `launchMode`, `askUrl` and `posthogKey` are left as they are. Without `--langs` the app stays English only (`locales: ["en"]`); with it, `locales` becomes `["en", "de", "cy"]` (or the ones named) and the German and Welsh tests are added to the list. |
| **3. Cloudflare + Anthropic** (the AI helper) | A Cloudflare account (free to start; `docs/launch-capacity.md` on the paid Workers plan). An Anthropic Console API key in a workspace **with a monthly spend limit**. | `npm run setup:worker -- ask`, then `npm run switch-on -- ai` | It logs you in to Cloudflare (browser), creates the rate-limit store, deploys, asks wrangler for the Anthropic key, "Health: Answers /health", "Saved on the branch switch-on/ask". |
| **4. Email** (Resend or Postmark) | Verify your sending domain (SPF, DKIM, DMARC: `docs/emails.md`). An API key and a webhook secret. | `npm run setup:worker -- email --provider resend --var EMAIL_FROM="Pawprentice <hello@mail.your-domain>" --var COMPANY_NAME="..." --var COMPANY_ADDRESS="..."` | Deployed and healthy with `sending off`, `provider log`; wrangler asked for the Resend keys. Sending stays off: `SENDING` and then `EMAIL_PROVIDER` are yours to change, in the order in `docs/emails.md` ("Switch on"). |
| **5. Stripe** (and RevenueCat for the apps) | Stripe account; start with **test** keys and a webhook (`worker/payments/README.md`). | `npm run setup:worker -- payments`, then `npm run switch-on -- payments` (add `--revenuecat-ios appl_... --revenuecat-android goog_...` for the apps) | Healthy with `configured`; the flag `payments` true on `switch-on/payments`. |
| **6. Push reminders** (live households) | A VAPID key pair (`worker/push/README.md`). | `npm run setup:worker -- push --var VAPID_PUBLIC_KEY=... --var VAPID_SUBJECT=mailto:...` | Healthy with `sending off` (`PUSH_SENDING` stays off until you change it). |
| **7. Insurer hand-off** | **Only after the legal review in `docs/insurer-handoff.md`.** | `npm run setup:worker -- insurer` | Healthy with `leads off`. |
| **8. Cloudflare Pages** (the website) | Follow `docs/hosting-cloudflare.md` steps 1 to 6 (GitHub settings, a domain). | `npm run golive:check` | "Cloudflare Pages: Healthy" once `siteUrl` is the new address and its cache rules are in place. |
| **9. PostHog, Sentry, Turnstile** (optional) | The PostHog EU project key, the Sentry DSN, the Turnstile site key (its secret goes in the email Worker: `npx wrangler secret put TURNSTILE_SECRET` in `worker/email`). | Put the value in `www/config.js` (`posthogKey`, `sentryDsn`, `turnstileSiteKey`) on a branch, then `npm run golive:check` | Each one Healthy. For analytics the first-party store (step 2) is the recommended choice for the pilot (`docs/analytics.md`). |

**The database connection and its certificate (step 1).** `setup:supabase` gives psql the connection string's
`sslmode`, or `require` when it has none: the connection is encrypted, but the server's certificate is not checked,
so on an untrusted network (a café, a hotel) a machine in the middle could read the database password. It prints a
one-line `WARNING: TLS sslmode=require ...` when that is so. To have the certificate checked, download Supabase's CA
certificate (dashboard: Project Settings, Database, SSL Configuration, Download certificate) and run
`npm run setup:supabase -- --verify-ca ~/Downloads/prod-ca-2021.crt` (the file name may differ): psql then uses
`sslmode=verify-full` with that certificate, and the line says `TLS: verify-full with ...`. Adding
`?sslmode=verify-full&sslrootcert=<file>` to the connection string does the same. Without it, run the command on a
network you trust (your home or office).

**`golive:check --config FILE`** runs the file as code to read it (Node's `vm`, which is not a sandbox). Point it only at
`www/config.js` or a copy of it from this repository, never at a file from somewhere else. (Kept as it is by decision,
`docs/security-review-2.md`.)

Setting up several in a row: each branch starts from the one you are on, so run them one after another (Supabase first)
and merge the last branch, or merge each when its tests pass.

**The public launch at the domain** is its own command, `npm run launch -- --domain pawprentice.com`, with the GitHub,
DNS and Supabase steps around it: `docs/launch.md`. Invite-only sign-up for a soft launch: `docs/invite-signup.md`.

## After each command

1. Run the tests it prints, **one at a time** (browser tests use a lot of memory).
2. If they pass, push the branch and open a pull request, or merge it into `main` yourself. The site updates on the
   next deploy; the apps on the next release.
3. Run `npm run golive:check` again once it is live.

## Undo

- **Not merged yet:** `git switch main && git branch -D switch-on/<name>`. Nothing reached anyone.
- **Already merged:** set the flag back to `false` in `www/config.js` (or empty the address) and deploy. For a quick
  stop without a release, `www/flags.json` can switch most flags off (`docs/release.md`, "Remote switches").
- **A Worker:** `cd worker/<name> && npx wrangler delete` takes it down; a key can be removed with
  `npx wrangler secret delete <NAME>`. Supabase tables stay in place and are unused while `config.js` has no address.
- **A key pasted somewhere public by mistake:** roll (replace) it in that service's dashboard, then run the command again.

## If a command stops

It says **Stopped:** and why, in plain words, and changes nothing it has not told you about. The usual reasons: a
secret key pasted where the public one goes (it refuses), the branch already exists from an earlier try (delete it as
it says), an unsaved edit to `www/config.js` (save or undo it first), or a key still to set (it prints the exact
`npx wrangler secret put` line). Run it again after fixing that: it carries on where it stopped.

## For the developer

`scripts/golive-check.mjs`, `scripts/setup-supabase.mjs`, `scripts/setup-worker.mjs`, `scripts/switch-on.mjs`, shared
code in `scripts/golive/lib.mjs` (the list of services and the flags that depend on each, the config.js writer that
refuses secrets, the branch rules). Migrations applied by psql are recorded in `supabase_migrations.schema_migrations`,
the table the Supabase CLI uses, so either tool can be used next time; a database set up by hand in the SQL Editor is
recorded with `--mark-applied-through NNNN`. psql gets the connection's TLS settings as `PGSSLMODE` (and
`PGSSLROOTCERT` from `--verify-ca` or the string's `sslrootcert`), never the string itself. Tests: `node --test tests/golive.test.mjs` (a stand-in HTTP server,
stand-in `psql` and `wrangler`, scratch git repositories; nothing real is contacted).
