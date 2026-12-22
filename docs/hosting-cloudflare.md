# Moving the website to Cloudflare Pages

**Why.** The site is on GitHub Pages, which has a soft limit of 100 GB of bandwidth a month and cannot send response
headers (no cache rules, no `frame-ancestors`; `docs/security-review.md`). `docs/launch-capacity.md` estimates about
76 GB for 10,000 new users under its assumptions, most of it in the first two days: too close to that limit for a
launch. Cloudflare Pages serves the same files from Cloudflare's network and lets us set headers.

**What is ready (nothing is deployed yet):**

| File | What it does |
|---|---|
| `.github/workflows/cloudflare-pages.yml` | Deploys `www/` to a Cloudflare Pages project on a push to `main` (live) or `staging` (a staging copy, on its own preview address). **Inert:** every job is skipped until the repository variable `CLOUDFLARE_PAGES_PROJECT` is set, so today it deploys nothing and passes. Actions pinned; Wrangler pinned to 4.172.1. |
| `deploy/cloudflare/_headers` | Cache rules and security headers (below). Copied into the site's root by the workflow. Checked by `tests/hosting.test.mjs`. |
| `deploy/cloudflare/_redirects` | `/My-pup/...` to `/...` (the old GitHub Pages folder), 301. |
| `deploy/cloudflare/github-forward.html` | A forwarding page for the old address, for step 7. |

GitHub Pages (`.github/workflows/pages.yml`) keeps running until step 7, so both addresses work side by side while
you check the new one, and going back is just pointing the domain back.

## Headers (`deploy/cloudflare/_headers`)

| Path | Cache-Control | Why |
|---|---|---|
| `/`, `/index.html`, `/sw.js`, `/config.js`, `/status.html`, `/flags.json` | `no-cache` | Always checked with the server (a 304 with no body when unchanged), so a deploy, a status notice (`docs/status.md`) or a remote switch reaches people on their next load. |
| `/admin/*` | `no-store` | The admin console is never kept. |
| `/fonts/*` | `public, max-age=31536000, immutable` | Font files never change; if one ever does, give it a new name. |
| `/icons/*` | `public, max-age=604800` | A week. |
| `/video/lessons/*` | `public, max-age=604800` | The lesson clips: a week in the browser and at Cloudflare's edge. The app always rechecks `manifest.json` (`cache: "no-cache"`), so a clip taken out of the manifest goes at once; a *replaced* clip should get a new file name, or people may see the old one for up to a week. |
| everything else (`js/`, `css/`, `content/`, pages) | Cloudflare Pages' default (we understand it to be `public, max-age=0, must-revalidate` with an ETag: **to check** on the first deploy with `curl -I`) | The app's modules keep their names between deploys, so they must be rechecked each load; a 304 costs a few hundred bytes. |

On every path: `Content-Security-Policy: frame-ancestors 'none'` (the one thing the pages' own `<meta>` policy cannot
say; the full policy stays in each page, and browsers apply both), `X-Frame-Options: DENY`, `X-Content-Type-Options:
nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (pages with tokens in the address keep their own
`no-referrer` `<meta>`), `Permissions-Policy` switching off the camera, microphone, location and motion sensors (the app
uses none), and `Strict-Transport-Security: max-age=31536000`. `flags.json` also gets
`Access-Control-Allow-Origin: *`, because the iOS and Android apps read the live site's copy from their own origin
(GitHub Pages sends that header on every file; Cloudflare Pages does not). The Apple app-site-association file is sent
as JSON.

Each path gets its `Cache-Control` from one rule only: Cloudflare Pages applies every matching rule and, as we
understand it, joins a header set twice with a comma (**to check**), and the test makes sure that never happens.

## Does the app work on another host?

- **Paths:** everything in `www/` is relative (the service worker is registered as `sw.js`, its offline list starts at
  `./`), so it works at the root of a domain as it does in `/My-pup/`.
- **Pretty addresses:** Cloudflare Pages sends `join.html` on to `/join` with a redirect (**to check** on the first
  deploy). Links keep working (the redirect keeps the query string). The service worker now stores redirect-free
  copies of what it caches (`plain()` in `www/sw.js`), because browsers refuse a redirected response from the cache
  for a page load (which would have broken offline use of those pages).
- **Links that leave the device** (share card, calendar files, hand-over links in the apps): `core/site.js` now takes
  the address from `config.js` `siteUrl`, so they follow the move once `siteUrl` changes. `js/cloud.js` already used
  `siteUrl` for sign-in, invite and certificate links.
- **App links** (`appLinks` flag): the hosts come from `brand.json` `siteUrl` and `config.js` `appLinkHosts`; the
  `.well-known` files are published by the new workflow exactly as by `pages.yml` (only when `deploy/app-links.json`
  holds real values). Universal links and App Links need a custom domain anyway (`docs/store-polish.md`).
- **Saved progress does not move.** Browsers keep each site's saved data per address. Someone who used
  `rossfarrow83.github.io/My-pup/` starts afresh on the new address unless they are signed in (their progress then
  comes back from their account) or use a hand-over link. **Move before the public launch**, so the launch traffic
  only ever sees the new address.

## Ross's steps

Claude can do the repository changes in step 6 in one commit when you give the new address. Everything else needs
your Cloudflare, GitHub and Supabase accounts.

1. **Create the Pages project.** In the Cloudflare dashboard: Workers & Pages, Create, Pages, "Upload assets" (Direct
   Upload; not "Connect to Git": the GitHub workflow does the uploads). Name it, for example, `trial-run`; upload any
   placeholder file if asked. Or from a terminal: `npx wrangler pages project create trial-run --production-branch main`.
   The site gets an address like `https://trial-run.pages.dev`.
2. **Make an API token.** Cloudflare dashboard, My Profile, API Tokens, Create Token, "Create Custom Token":
   permission *Account, Cloudflare Pages, Edit*, for your account only. Copy it. Note your **Account ID** (Workers &
   Pages overview, right-hand side).
3. **Give them to GitHub.** Repository Settings, Secrets and variables, Actions:
   - Secrets: `CLOUDFLARE_API_TOKEN` (the token), `CLOUDFLARE_ACCOUNT_ID`.
   - Variables: `CLOUDFLARE_PAGES_PROJECT` = `trial-run`. **This switches the workflow on.** Optional:
     `CLOUDFLARE_STAGING_SITE_URL` = `https://staging.trial-run.pages.dev/` for the staging copy's links.
4. **First deploy.** Actions, "Deploy to Cloudflare Pages", Run workflow (on `main`). When it is green, open
   `https://trial-run.pages.dev`: go through the first run, a lesson, the game; reload offline (DevTools, Network,
   Offline) to check the service worker. Check the headers:
   `curl -sI https://trial-run.pages.dev/sw.js` (expect `cache-control: no-cache`) and
   `curl -sI https://trial-run.pages.dev/fonts/atkinson-hyperlegible-400-latin.woff2` (expect a year), and
   `curl -sI https://trial-run.pages.dev/join.html` (note whether it redirects to `/join`).
5. **Point the domain.** In the Pages project: Custom domains, Set up a custom domain, enter it (for example
   `trialrun.example`, your real one). If the domain's DNS is on Cloudflare this is one click; otherwise add the CNAME
   record it shows at your registrar. Wait until it says Active (the certificate is issued automatically).
6. **Point everything at the new address** (one commit; Claude can prepare it), then redeploy each Worker:
   - `www/config.js` `siteUrl` and `www/brand.json` `siteUrl` (then `npm run brand` and, in `worker/email`,
     `node scripts/build-templates.mjs`, which copy it into the emails); `config.js` `appLinkHosts` if you keep a
     second host;
   - each Worker's `ALLOWED_ORIGINS` (`worker/ask`, `email`, `payments`, `insurer`, `reports` `wrangler.toml`): add
     `https://<new domain>`; `SITE_URL` in `worker/email` and `worker/payments`; `TURNSTILE_HOSTNAMES` in
     `worker/email` if set; then `npm run deploy` in each;
   - the Cloudflare Turnstile widget's hostnames (Cloudflare dashboard, Turnstile) if you use Turnstile;
   - Supabase, Authentication, URL Configuration: Site URL and the redirect list (`supabase/README.md`);
   - `www/.well-known/security.txt` (`Canonical`, `Policy`) and the scope line in `www/security-policy.html`;
   - `deploy/app-links.json` and the apps' associated domains, if app links are being set up (`docs/store-polish.md`);
   - the release workflow points the apps at `<siteUrl>flags.json` by itself (`scripts/native-config.mjs`);
   - PostHog and Sentry, if they are on: their allowed domains (to check in each dashboard);
   - the privacy notice's hosting row (`docs/legal-review-list.md` P27 and P137).
7. **Switch off GitHub Pages**, once the new address has run well for a few days. Old links are out there
   (certificate QR codes, emails, invites), so rather than deleting the site, replace it with the forwarding page:
   put your domain into `NEW_SITE` in `deploy/cloudflare/github-forward.html`, and change `pages.yml` to publish only
   that file, as `index.html` and `404.html` (Claude can make this change). Every old address then forwards to the
   same page on the new one. Only if you are sure nothing points at the old address: Settings, Pages, unpublish.
8. **If something goes wrong:** GitHub Pages is untouched until step 7. Remove the custom domain in Cloudflare (or
   point DNS back), and unset `CLOUDFLARE_PAGES_PROJECT` to stop the deploys.

## Limits to know (to check against Cloudflare's current plan page)

From our understanding of the Cloudflare Pages free plan, **to check** before relying on them: static requests and
bandwidth are not metered; at most 20,000 files per deploy (`www/` has about 1,140) and 25 MiB per file (the largest
lesson clip is about 1.2 MB); a limited number of builds a month (the workflow uploads files it built on GitHub, so
whether uploads count as builds is to check). `_headers` holds at most 100 rules (we use 13).
