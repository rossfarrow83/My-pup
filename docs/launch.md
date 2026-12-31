# The public launch: one command (`npm run launch`)

Pawprentice launches at its own domain, served by GitHub Pages from this repository (today
`https://rossfarrow83.github.io/My-pup/`). Until then every page is hidden from search engines. One command moves the
whole product to the domain and opens the public pages to search engines:

```
npm run launch -- --domain pawprentice.com --dry-run    # shows what would change, changes nothing
npm run launch -- --domain pawprentice.com              # changes the files (on a branch)
```

It **only edits files** in your working copy. It never commits, pushes, merges, deploys or contacts anything, and it is
safe to run twice (the second run says "Nothing changed"). It was **not** run on the branch it was built on: `www/` is
still hidden from search engines until someone runs it on launch day.

Doing the dashboards yourself, with no keys or tokens for any script: `docs/launch-by-hand.md` (it ends with this
command).

Code: `scripts/launch.mjs`, with the public and private page lists in `scripts/seo-pages.mjs` (`PUBLIC_PAGES`,
`PRIVATE`, `KEEP_NOINDEX`). Tests: `tests/launch.test.mjs` (runs it on a throwaway copy of the repository).

## What it changes

| Step | What | Where |
|---|---|---|
| 1. The address | Every place the GitHub Pages address is the product's address becomes `https://pawprentice.com/`: `brand.json` and `config.js` `siteUrl`, `config.js` `appLinkHosts` and `supportEmail`, the support@ and security@ addresses (`support.html`, `delete-account.html`, `security.html`, `.well-known/security.txt`), `security-policy.html`, the sign-in email templates, the Workers' `SITE_URL` and `ALLOWED_ORIGINS` (the new address first; the old ones stay so both work during the move) and the Cloudflare forwarding page. The same rules as `npm run rebrand -- --domain` (`scripts/rebrand.mjs`, "contacts"), without renaming the product. | many files; `git diff` lists them |
| 2. Custom domain file | `www/CNAME` containing `pawprentice.com`. The Pages workflow copies `www/` to the site's root (`cp -R www/. _site/`), so it ends up at the published root. **But** with an Actions deploy (ours), GitHub reads the custom domain from Settings, not from this file: set it there too (launch day, step 5). The file documents the domain and is what GitHub expects if the site ever moves to "deploy from a branch". | `www/CNAME` |
| 3. Search engines on | `config.js` `seo`: `publish: true, launched: true`, and the drafts settings from `--index-drafts` (below). | `www/config.js` |
| 4. Generated files | `scripts/brand.mjs`, `seo-pages.mjs`, `site-pages.mjs`, `app-links.mjs`, the email templates and `sw-list.mjs`, as rebrand runs them. Every canonical address, `og:url`, sitemap entry, share link and structured data (JSON-LD) is written from `brand.json` `siteUrl`, so they all move. | `www/` |
| 5. Checks | The same generators with `--check` (brand, seo, site, app links, email templates, sw), and a search for the old address anywhere a person or a crawler would meet it. Exit code 1 if anything fails. | |

Then it prints a summary: the files changed, the checks, which pages may now be indexed, which stay private, and the
steps left to do by hand.

### What search engines may index after it

| Page | After the launch |
|---|---|
| `/` (the app), `join.html` (waitlist), `privacy.html`, `terms.html` | **Indexable**, each with a canonical address on the domain. The app at the root of the domain is what people search for, so it is no longer "never indexed" (it was, while it lived at a GitHub address). |
| `support.html`, `security.html`, `security-policy.html`, `delete-account.html`, `provider-apply.html` | Indexable: they never had a noindex line and were hidden only by `robots.txt` (`Disallow: /`). They are public pages (the app stores require the support and delete-account pages to be public). |
| `/guides/` (219 search pages) and `/site/` (6 website pages) | Only pages whose content is **approved** in content review (`docs/content-review.md`). Today nothing is approved, so with the default `--index-drafts none` they all stay noindex and out of the sitemaps. `--index-drafts site` lets the six website pages in with their drafts; `--index-drafts all` lets every guide in too (not advised: search engines would show health and law content no vet, behaviourist or lawyer has checked). This is the owner's decision. |
| `back.html` (Kickstarter), `supporters.html`, `status.html` | Reachable, but keep `noindex` (`KEEP_NOINDEX`): the first two until there is a Kickstarter link, the status page because it changes by the hour. |
| `/admin/` (staff console), `/partners/` (partner portal), `/staging/`, `/demo/`, `verify.html` (certificate checks; each link shows a first name), `email-preferences.html` (one person's settings, from a link with their token), and **any address with a query** (`?invite=`, `?gift=`, `?code=`, campaign tags) | **Private**: `Disallow` lines in `robots.txt`, and they keep their own noindex. Pilot codes, household invites and the like are `#fragments` of the app, which crawlers never see. |
| `/staging/` copy | `scripts/stage.mjs` now also marks the staging copy's top-level pages noindex, so the launched pages' "index" does not leak into the staging copy. |

`robots.txt` after the launch: `Allow: /` except the private paths, and three sitemaps (`sitemap.xml` for the public
pages, `guides/sitemap.xml`, `site/sitemap.xml`).

### Both addresses during the switch-over

The app uses **relative paths only** (`tests/launch.test.mjs` "base paths" checks this): the manifest's `start_url`
and `scope` are `./`, the service worker is registered as `sw.js` (its scope is the folder it is served from), and no
file asks for `/My-pup/...` or for a root-absolute path. So the same files work at `https://pawprentice.com/` and at
`https://rossfarrow83.github.io/My-pup/`, and nothing needs to change for the service worker or manifest.

What to know:
- **Once the custom domain is set in GitHub, GitHub sends every `rossfarrow83.github.io/My-pup/...` address to the same
  path on the domain** (a permanent redirect). Old links, bookmarks and installed home-screen icons keep working.
- **Progress saved only on a phone does not move.** Browsers keep each address's storage apart, so someone who used the
  GitHub address without an account starts again at the domain (their old copy stays at the old address, which now
  redirects, so in practice they cannot reach it). Signed-in people get their progress back by signing in. Before the
  public launch only testers used the GitHub address; tell them.
- An icon added to the home screen from the GitHub address opens the redirect and then the domain; adding it again from
  the domain is tidier.
- Sign-in links: Supabase must allow both addresses during the move (launch day, step 6), and the Workers keep the old
  address in `ALLOWED_ORIGINS` (the command adds the new one first).

## Launch day, in order

You need: the domain bought, access to its DNS at the registrar, GitHub (owner of `rossfarrow83/My-pup`), the Supabase
dashboard and Cloudflare (if the Workers are deployed). About an hour, most of it waiting for DNS and the certificate.
DNS (step 6) can be done the day before: until the custom domain is set in GitHub (step 5) nothing visible changes.

1. **On your computer, in the project folder:** `git checkout main && git pull && git checkout -b launch`.
2. **Dry run:** `npm run launch -- --domain pawprentice.com --dry-run`. Read the list. Nothing has changed yet.
3. **Run it:** `npm run launch -- --domain pawprentice.com` (add `--index-drafts site` only if you have decided the
   website's pages may be indexed before their review). It should end with every check "passed" and "no GitHub Pages
   address left".
4. **Tests:** `npm test`, `node --test tests/launch.test.mjs tests/seo.test.mjs tests/site.test.mjs`, `npm run
   golive:check`. Then commit (`git add -A && git commit -m "Launch at pawprentice.com"`), push the branch, open a pull
   request, let the checks pass and merge it. The Pages workflow deploys `main`.
5. **GitHub, Settings, Pages:** Custom domain `pawprentice.com`, Save. When the DNS check passes (step 6), tick
   **Enforce HTTPS** (the certificate can take up to an hour or so to appear; the box is greyed out until then).
6. **DNS at the registrar** (do this before or with step 5). For the bare domain, four `A` records to GitHub Pages'
   addresses and, optionally, four `AAAA` records; for `www`, a `CNAME` to `rossfarrow83.github.io`. Copy the exact
   values from GitHub's page "Managing a custom domain for your GitHub Pages site" (at the time of writing: A
   `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; AAAA `2606:50c0:8000::153`,
   `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`). Remove any parking records the registrar
   added. GitHub also recommends verifying the domain for your account (Settings, Pages, "Add a domain") so nobody
   else can claim it.
7. **Supabase, Authentication, URL Configuration:** Site URL `https://pawprentice.com/`; Redirect URLs: add
   `https://pawprentice.com/**` and keep `https://rossfarrow83.github.io/My-pup/**` for a few weeks.
8. **Workers** (only those deployed): redeploy each so its new `ALLOWED_ORIGINS` and `SITE_URL` take effect
   (`npm run setup:worker -- <name>` on `main`, or `npx wrangler deploy` in `worker/<name>`).
9. **Mailboxes:** `support@pawprentice.com` and `security@pawprentice.com` must receive mail before the pages that
   show them are public.
10. **Google Search Console:** add the domain property, then submit `https://pawprentice.com/sitemap.xml`,
    `/guides/sitemap.xml` and `/site/sitemap.xml`.
11. **Check:** `npm run golive:check` on `main`. Its website row ("Cloudflare Pages (website)") should say Healthy,
    "The site answers from GitHub Pages at its own domain".
12. **Phone test:** `docs/launch-phone-test.md`, on an iPhone, at `https://pawprentice.com/`.

## Undo

Before merging: `git checkout main && git branch -D launch` (nothing else was touched). After merging: revert the merge
commit (`git revert -m 1 <merge commit>`) and push; search engines see the noindex lines and `Disallow: /` again on the
next deploy. Remove the custom domain in Settings, Pages, if the site should go back to the GitHub address.

## Review needs

- The owner: `--index-drafts` (whether unreviewed website or guide pages may be indexed); the app at the domain root
  being indexable.
- Lawyer (`docs/legal-review-list.md`, "Public launch and invite-only sign-up"): the privacy notice's addresses and the
  public pages being findable from launch day.
