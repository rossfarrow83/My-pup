# The public website (`www/site/`)

A small, fast "front door" for the product, separate from the app: what it is, how it works, who it is for, partners,
pricing, about and questions. Plain HTML and CSS, **no script at all** (`script-src 'none'`), no cookies, no tracking,
nothing loaded from another site. The app stays where it is (`www/index.html`, today
`https://rossfarrow83.github.io/My-pup/`); the site is at `site/` beside it (today
`https://rossfarrow83.github.io/My-pup/site/`). It is **not published**: every page is `noindex` until the
owner switches indexing on (below), and nothing in the app links to it.

## What is there

| Page | File | What is on it |
|---|---|---|
| Home | `site/index.html` | The tagline, "Try it free" (into the app) and "Join the waitlist" (`join.html`) beside the app's own puppy drawing with the paw L-plate as a badge; why practise first (three things the app does: the trial, the breed matcher, the test and certificate); how it works in three steps (learn, live with a virtual puppy, pass the test and get the certificate); the puppy game with four screenshots of the realistic trial; who it is for (puppy now; kitten and adult rescue dog "Coming soon" while their flags are off; families); rescues and breeders; pricing in a line; eight free guides (`guides/`); "Honest about where we are"; four questions |
| How it works | `site/how-it-works.html` | The road (stop titles from `road.json`), the lessons (titles from `lessons.json`), the trial, the test's three parts, the P-plate and certificate ("not a qualification or a licence"), the breed matcher; a health-information notice |
| Rescues and breeders | `site/partners.html` | How partners invite people, what they see and never see (from `docs/partner-guide.md`), checked by hand, the partner plans (`data/partner-plans.json`, marked **Not final**), how to take part (support page; the portal link only with `flags.partnerPortal`), the certificate check, the local services directory (`provider-apply.html`) |
| Pricing | `site/pricing.html` | Free right now; the launch subscription and the second-person add-on (marked **Launch pricing**, "final terms at checkout", "You can cancel any time"); what is always free (from `access.json` and the lesson titles); the pre-order button only once `checkoutUrl` is set |
| About | `site/about.html` | Mission, how we work, **who we are (a marked gap for Ross)**, contact |
| Questions | `site/faq.html` | Twelve questions and answers (eleven once the kitten and rescue courses are on) |

Every page has the brand's mark and name, a menu (a row of links from 1000 px, a "Menu" button below that), a slim draft
bar under the header while any of its wording is not approved (it says the site is not launched and its wording is still
being checked), "Where the numbers come from" (each figure on the page and the file it
is read from), and a footer: how it works, pricing, guides, waitlist, questions, support, service status, certificate
check, partners, directory, privacy, terms, security, about; **Back us on Kickstarter and Our supporters only when
`config.js` `kickstarterUrl` is set**. Light and dark follow the system; it works from 320 to 1440 px and beyond, by
keyboard, with reduced motion (no transitions), and passes axe (WCAG 2.2 AA) at 320, 390 and 1280 px in both modes.

## How it is made

`npm run site` (`node scripts/site-pages.mjs`) writes the pages, `site/site.css`, `site/img/mark.svg` (the favicon)
and `site/sitemap.xml`, and the German and Welsh pages in `site/de/` and `site/cy/` with `site/langs.css` (below,
"Languages"). They are committed; CI runs `node scripts/site-pages.mjs --check` (in the "Checks" job), which
fails if they are stale (the German and Welsh pages too): after a change to `brand.json`, `site-settings.json`, the
wording (in any of the three languages), the course's content or `config.js`, run `npm run site` and commit.

| What | From where |
|---|---|
| Name, tagline, colours, fonts, the mark | `www/brand.json` (colours and fonts through `css/brand.css`, written by `npm run brand`) |
| Every sentence | `www/content/en/site.json`: reviewed like all content (area "The public website", the lawyer for advertising claims; keywords add the vet and behaviourist). Nothing in it states a number |
| Every number | read from the course when the pages are built (`FIGURES` in `scripts/site-pages.mjs`): lessons, lesson length, stops, key days, theory questions and pass mark, breeds, places, free lessons. The build stops if one cannot be read |
| Launch prices and the checkout link | `www/site-settings.json` (below) |
| Partner plan prices | `www/data/partner-plans.json` (pilot assumptions; shown as **Not final**) |
| Plan names, quoted app wording | `content/en/strings*.json` (`portal.plan_name.*`, `portal.plans_note`) |
| Guide titles and links | `content/en/seo.json` `topics`, only for courses that are on (`scripts/seo-pages.mjs` `TOPICS`) |
| Screenshots and the share picture | `www/site/img/` (below) |

### `www/site-settings.json`: prices and the pre-order button

The one place for the website's launch prices and its checkout link:

```json
"pricing": { "currency": "USD", "locale": "en-US", "monthly": 699, "secondPerson": 300, "status": "launch pricing; final terms at checkout" },
"checkoutUrl": ""
```

Amounts are in cents: $6.99 a month, and $3 a month to add a second person (a partner or household member) to the same
puppy and course, as Ross set them on 25 December 2026. Change them here, run `npm run site`, commit. The pages say
"Launch pricing; final terms at checkout" and "You can cancel any time", nothing more. **The app's own prices
(`content/en/prices.json`, the earlier one-off Learner and Household passes) are not read by the site and were not
changed**: they need updating separately before the app takes payment, so the two agree.

`checkoutUrl` is empty: the site shows **no buy or pre-order button**. When the payment link exists (Ross: a Revolut
payment link), put it here (`https://...` only; anything else is ignored), run `npm run site`, and a "Pre-order" button
appears on the pricing page and in the home page's pricing card. Before switching it on, check with the accountant and
lawyer what a pre-order taken before launch commits you to (refunds, delivery date, consumer cancellation rights).

### Pictures (`www/site/img/`)

`npm run site:images` (`scripts/site-images.mjs`, needs Playwright: `NODE_PATH=$(npm root -g)`) takes fresh
screenshots of the live app in `www/` (the App Review demo state, a 390 x 844 phone, light, reduced motion) below the
app's header, so the product's name and logo are not in them, and saves them as WebP (about 30 to 40 KB each): the
road, Learn, the test, and the realistic trial's set-up, key day 1, a decision card and the day's debrief. It saves the
app's own puppy drawing as `puppy.svg` (the self-contained SVG the share card uses, about 45 KB, 8 KB compressed) for
the home page's first screen; `--check` fails while it is missing. It also draws the share picture `og.png` (1200 x 630: the mark, the tagline and the key-day screenshot) and writes
`manifest.json`. `site-pages.mjs --check` fails while the share picture was drawn from a different tagline, colours,
mark or screenshot. Run it again after a visible change to the app; then `npm run site`. No video clip yet (optional:
if one is added, make it muted, looping, `preload="none"` and never autoplaying with sound).

## Rebrand

Nothing on the site hard-codes the name: `npm run rebrand -- --name "<Name>" ...` (`docs/rebrand.md`) rewrites
`brand.json` and then runs `scripts/site-pages.mjs` with the other generators, and its test checks `--check` passes
on the renamed copy. The screenshots and share picture carry no name, so they do not need retaking for a new name; a
new tagline, colours or mark do need `npm run site:images` (the check says so). A new logo: until `brand.json` has its
paths, the site draws the L-plate mark from `brand.json` `mark`; replace `mark.paths` and colours there (the app reads
the same), then `npm run brand`, `npm run site`, `npm run site:images`. `tests/site.test.mjs` and `tests/site.js`
build the site with a stand-in brand and fail if the working name is left anywhere.

## Indexing (the `config.js` `seo` switch, as for the guides)

| `seo.publish` | Site pages |
|---|---|
| `false` (as shipped) | every page `noindex, nofollow`; `site/sitemap.xml` empty; `robots.txt` unchanged (`Disallow: /`) |
| `true` | a page is `index, follow` and in `site/sitemap.xml` only when **every** wording and content item it shows is approved (or with `seo.includeDrafts`); `robots.txt` (written by `npm run seo`) then also allows `/site/` and `css/brand.css` and names `site/sitemap.xml` |

`seo.siteDrafts: true` lets the site's pages in with drafts while the guides stay strict (`npm run launch --
--index-drafts site`, `docs/launch.md`). As for the guides, `publish` is refused while `brand.json` `siteUrl` is the
GitHub Pages address or a sub-path. Staging
copies (`scripts/stage.mjs`) make every site page `noindex` whatever the setting.

## Moving the site to the root at launch

The launch itself (`npm run launch`, `docs/launch.md`) keeps the app at the domain's root and the website at `/site/`;
what follows is a later, optional change.

Today the app owns the root. The launch layout puts the site at the domain's root and the app under `/app/`, and is one
command that writes it into a separate folder (it never touches `www/`):

```
node scripts/site-pages.mjs --root --out _site     # after copying www/ into _site/app/
```

With `--root` the pages, `site.css`, `mark.svg` and the pictures go to the folder's root; "Try it free", the waitlist,
privacy and the other app pages link to `app/...`; canonical addresses are the domain's root. `tests/site.test.mjs`
checks every link in this layout resolves. In the deploy (`.github/workflows/cloudflare-pages.yml`), the step that
copies `www/` into `_site/` would become `mkdir -p _site/app && cp -R www/. _site/app/ && node scripts/site-pages.mjs --root --out _site`.

**This is not switched on**, because moving the app to `/app/` changes its address. Before doing it, at launch, with
the real domain:

1. `brand.json` `siteUrl` becomes `https://<domain>/app/` (the app's address: emails, app links, certificate links)
   or stays the root with the app's links updated: decide with a developer, then `npm run brand`, `npm run seo`.
2. Installed home-screen apps open `/` (their start address): they will land on the site, one tap from the app; their
   progress is kept (same origin). Add `/index.html  /app/  301` to `deploy/cloudflare/_redirects`.
3. `robots.txt` and the iOS/Android app link files (`.well-known/`) must stay at the domain root: copy them there in the
   same step, and point `robots.txt` at `/app/guides/` and the site's sitemap.
4. Switch on indexing (above) once the pages are approved, and submit the sitemaps.

## What Ross must fill in or decide

- **About, "Who we are"**: the page shows a dashed "To be written before launch" box. Write who is behind the product,
  why it started and where it is based (no invented bios), as a `site.json` item, and replace the box in
  `scripts/site-pages.mjs` (the `team` section).
- **The pre-order link** (`site-settings.json` `checkoutUrl`) and the prices' final terms; update `prices.json` in the
  app to match before it charges anyone.
- **Kickstarter**: set `config.js` `kickstarterUrl` for the footer's Kickstarter and supporters links.
- **Review**: `site.json` (205+ items) through the usual packs: the lawyer for the claims ("does not sell puppies and
  shows no adverts for them", "safety stays free", "no tracking", "no vet endorses"), a native speaker for the wording.
  The partner plans and pricing are marked not final; confirm them before indexing.
- **Name and domain**, then indexing and the move to the root (above).
- **German and Welsh**: the reviews (P178, P179), the reviewed marks in `site-settings.json`, then `siteLangs`
  (`docs/sitelangs.md`).

## Languages (`config.js` `flags.siteLangs`, off; `docs/sitelangs.md`)

Since January 2027 `npm run site` also writes the six pages in German and Welsh, to `site/de/` and `site/cy/`, from
the **drafts** in `content/de/site.json` and `content/cy/site.json` (machine-assisted, every item `status: "draft"`,
for the native-speaker reviewers and, as advertising copy, the lawyer: P178 for German, P179 for Welsh;
`docs/i18n/translation-gaps.md`), with the course's German and Welsh titles, the same figures and links, and their own
`lang`. They are **hidden until reviewed**:

| `siteLangs` | German and Welsh pages | English pages |
|---|---|---|
| `false` (as shipped) | built, reachable by address only; `noindex, nofollow`, not in `sitemap.xml`, no `hreflang` to them | **byte for byte as before**: no link, no `hreflang`, `foot-languages` ("German and Welsh versions will follow") |
| `true` | indexing as the English pages (`seo.publish`, below); in `sitemap.xml` when indexable | `hreflang` en, de, cy and x-default; `foot-languages-on` and links to Deutsch and Cymraeg in the footer |

Either way a German or Welsh page shows "Draft translation, not yet reviewed" (in its language and in English) until
`www/site-settings.json` `languages.<de|cy>.reviewed` is `true`, with the reviewers' initials and roles (German: a
native speaker and the lawyer) and the date; `npm run site` refuses the mark without them. Why a `config.js` flag:
the website's other switches are `config.js` flags read when the pages are built (`payments`, `cats`, `rescue`,
`partnerPortal`); the reviewers' marks are wording, so they sit with the website's own settings. Owner steps to switch
on after review: `docs/sitelangs.md`.

## Tests

- `tests/site.test.mjs` (no browser): shipped noindex and up to date; a stand-in brand leaves no trace of the working name; no
  figure in the wording; prices only from `site-settings.json` and none of the app's old one-off prices; the pre-order
  button only with an https link; every link valid in both layouts; `config.js` switches; the publish gate and
  `robots.txt`; not in the offline list.
- `tests/site.js` (browser): the app never links or fetches the site; every page at 390 and 1280 px with no console
  errors or outside requests, links answering, axe at 320, 390 and 1280 px light and dark, dark colours, lazy images;
  keyboard (skip link, every control, the phone menu); reduced motion; a stand-in brand; into the app and the waitlist.
  Screenshots go to `tests/shots/site/` (or `SITE_SHOTS`). Also in `tests/a11y.js` section 8.
- `tests/sitelangs.js` (browser and build): the German and Welsh pages with `siteLangs` off and on, the English pages
  byte for byte as before while it is off, the reviewed marks, no English left, placeholders, links and figures
  intact, axe, keyboard (`docs/sitelangs.md`, "Tests").
