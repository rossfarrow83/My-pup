# The website in German and Welsh (`siteLangs` flag, off)

The public website (`www/site/`, `docs/site.md`) in German and Welsh: the same six pages (home, how it works, rescues
and breeders, pricing, about, questions) in `www/site/de/` and `www/site/cy/`, written by `npm run site`
(`scripts/site-pages.mjs`) from the draft translations in `content/de/site.json` and `content/cy/site.json`.
**Hidden until reviewed**: the translations are machine-assisted drafts, and the German is advertising copy that needs a
German lawyer (legal review list P178; Welsh: P179).

## What is built

- Every sentence from `content/<de|cy>/site.json`; lesson, road stop and guide titles from the course's German and
  Welsh files (`lessons.json`, `road.json`, `seo.json` topics); links to the German or Welsh guides (`guides/de/`,
  `guides/cy/`, written by `npm run seo`) where they exist. Nothing falls back to English: a missing item stops the build.
- The same figures as the English pages (read from the same course), the same prices (from `site-settings.json` and
  `data/partner-plans.json`, formatted as on the English pages) and the same "Where the numbers come from" list.
- The partner plans' names and note: on the English pages they are the app's own wording (`strings-partners.json`,
  `portal.*`); the portal is English only and German leaves those keys out on purpose, so the German and Welsh pages
  take them from `site.json` (`plan-name-<id>`, `plan-about-<id>`, `plans-note`). Keep the English items the same as
  `strings-partners.json`.
- The tagline: `brand.json` has it in English. The German and Welsh pages show `site.json` `tagline` in their language,
  as long as the English item is still the same as `brand.json`'s tagline. After a new tagline (a rebrand), until
  `tagline` is updated in en, de and cy, they show the English one, marked `lang="en-GB"`, and `npm run site` says so.
- `lang="de-DE"` or `lang="cy-GB"` on each page (English inside, the tagline fallback, the English half of the notice
  and the language name "English", carries `lang="en-GB"`), the skip link in the language, the same layout and
  styles, plus `site/langs.css` (the notice, the language links, hyphenation for long words). Checked at 320, 390, 1000
  and 1280 px, light and dark, by keyboard, with axe (WCAG 2.2 AA).
- The brand's name stays as it is. The screenshots show the English app. "Try it free" opens the app as the English
  pages do; the app itself is in English as shipped (`config.js` `flags.locales: ["en"]`): with "de" and "cy" added
  there it follows the browser's language. Switching the website's languages on while the app is English only means a
  German visitor lands in an English app: decide the two together.
- The pages link to the app's own pages (waitlist, privacy, terms, support, status, security, certificate check) as
  the English ones do; those are the app's pages, not translated here (P178, P179 ask whether that is acceptable).

## The switch: `config.js` `flags.siteLangs`

The website has no script and no settings of its own at run time: its switches are read when the pages are built.
`siteLangs` is a `config.js` flag like the others the website follows (`payments`, `cats`, `rescue`,
`partnerPortal`), because whether the German and Welsh pages are public is a release decision; the reviewers' marks,
which are about the wording, are in the website's own settings file (below). It is in `core/flags.js` `DEFAULTS`
(off) and `core/remote-flags.js` `REMOTE_POLICY` (remotely only off) like every flag, but the app does nothing with
it, and a remote switch changes nothing on pages already built: to hide them again, set it off and run `npm run site`.

| | `siteLangs: false` (as shipped) | `siteLangs: true` |
|---|---|---|
| German and Welsh pages | written to `site/de/` and `site/cy/` (so reviewers can open them), `noindex, nofollow` always | indexing as the English pages: `noindex` until `seo.publish` is on, then `index, follow` once approved (or with `seo.includeDrafts` / `seo.siteDrafts`) |
| English pages | **byte for byte as before** (`tests/sitelangs.js` builds them with and without the German and Welsh wording and compares) | `hreflang` alternates en, de, cy and x-default (from an indexable page only to indexable ones, as the guides), `og:locale:alternate`, `site/langs.css`, the footer's line becomes `foot-languages-on` ("This site is in English, German and Welsh.") with links: English, Deutsch, Cymraeg |
| Links from English | none | the footer's language links |
| `site/sitemap.xml` | English pages only (as before) | the German and Welsh pages too, when indexable |
| German and Welsh footer | the languages line and links (English, Deutsch, Cymraeg) | the same |
| Draft translation notice | on every German and Welsh page until the language is marked reviewed | the same |

The English pages keep `foot-languages` ("German and Welsh versions will follow") while the flag is off.

## The draft translation notice and how a reviewer marks a language reviewed

Under the header of every German and Welsh page, in the page's language and then in English:
„Übersetzungsentwurf, noch nicht geprüft. Manche Formulierungen können falsch oder unklar sein. Diese Seite auf
Englisch lesen.“ / "Cyfieithiad drafft, heb ei adolygu eto. ..." / "Draft translation, not yet reviewed. Some wording
may be wrong or unclear. Read this page in English." (`site.json` `lang-draft`, `lang-draft-more`; the link opens the
same page in English). The site's own draft bar ("This site is a draft...") is separate and, as on the English
pages, goes only when every item on the page is approved.

The notice goes for a language when `www/site-settings.json` says it was reviewed:

```json
"languages": {
  "de": { "reviewed": true, "reviewer": "AB (native), CD (legal)", "reviewedAt": "2027-02-01" },
  "cy": { "reviewed": false, "reviewer": "", "reviewedAt": "" }
}
```

1. The reviewers go through the review pack as for any content (`npm run review:export -- --locale de`, area "The
   public website"; `docs/content-review.md`), and their decisions are imported (`npm run review:import`), so the
   items are `approved`.
2. Then the owner (or the developer, with the reviewers' written OK) sets `reviewed: true` with `reviewer` as initials
   and role, the same form as the content review (no full names: the repository is public), and `reviewedAt` as
   `YYYY-MM-DD`. German needs both a native speaker `(native)` and the lawyer `(legal)`; Welsh a native speaker
   `(native)` (`REVIEW_ROLES` in `scripts/site-pages.mjs`; add `legal` for Welsh if P179 says so). `npm run site`
   refuses the mark without them.
3. `npm run site`, commit. `npm run site -- --check` in CI fails while the pages are stale.

## Owner steps: switching on after review

1. Have `content/de/site.json` reviewed by a German native speaker and a German lawyer (advertising law, P178), and
   `content/cy/site.json` by a Welsh native speaker (and answer P179). Import the decisions (above).
2. Open `site/de/` and `site/cy/` (reachable by address, not linked) and read them as a visitor; check the figures and
   prices against the English pages.
3. Mark each reviewed language in `www/site-settings.json` `languages` (above).
4. Set `siteLangs: true` in `www/config.js` `flags`, then `npm run site` and `npm run sw`, and commit. The English
   footer then links the languages and every page carries hreflang. Indexing still follows `seo.publish`
   (`docs/site.md`, "Indexing").
5. To hide them again: `siteLangs: false`, `npm run site`, commit (the English pages go back to exactly as before).

A language can be switched on without its reviewed mark (the notice then stays on its pages), but the point of the
notice is that the copy has not been checked; do not switch on before the review.

## Tests

`tests/sitelangs.js` (`NODE_PATH=$(npm root -g) node tests/sitelangs.js`; CI, end of the app job; accessibility suite
`sitelangs` in `tests/a11y.js`): flag off - the English pages, `site.css`, the mark and the sitemap byte for byte as the
English-only generator writes them (unpublished and published), nothing English pointing at `site/de/` or `site/cy/`,
noindex, out of the sitemap, the notice in both languages; flag on - hreflang, og:locale alternates, footer links,
indexing as the English pages (18 pages in the sitemap when published with drafts allowed), the reviewed marks and
their refusals; every `site.json` item with the English one's placeholders and links, the same figures and prices,
no English sentence from `site.json`, the plan names or the course's titles left on a German or Welsh page; every link
in both layouts; a stand-in brand; in the browser every page at 320, 390 and 1000 px, axe at 320, 390 and 1280 px
light and dark, keyboard (skip link, menu, the notice's link, the language links), dark colours, and with the flag on
the language links from English to German to Welsh. Screenshots: `tests/shots/sitelangs/` (or `SITELANGS_SHOTS`).
`tests/site.test.mjs` checks each page's `lang`. `npm run site -- --check` (CI, Checks job) fails while any English,
German or Welsh page is stale.

## What needs review

- `content/de/site.json` and `content/cy/site.json`: all 234 items are drafts (native speakers; the lawyer for the
  German as advertising copy, P178; P179 for Welsh). New since January 2027: the notice, the languages line and label,
  the tagline, the partner plans' names and note (`docs/i18n/translation-gaps.md`).
- The prices are shown as on the English pages (US dollars, `en-US` formatting; partner plans in pounds, excluding
  VAT). Whether German pages may show them like that is in P178.
- The German and Welsh pages link to the app's English legal pages (privacy, terms): P178 and P179.
