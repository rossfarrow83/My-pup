# Search pages (`www/guides/`)

Static pages, one guide per how-to topic, one checklist per breed, one per place and one per breed and place, so people searching for things like "how to toilet train a puppy" or "getting a Labrador in Wales" can find the course. They are plain HTML and CSS: no app script, no tracking, fast on a slow phone. They are **not published**: every page is `noindex`, the sitemap is empty, `robots.txt` still disallows the whole site, and nothing in the app links to them, until the owner switches them on (below).

## How the pages are made

`npm run seo` (`node scripts/seo-pages.mjs`) writes `www/guides/` and `www/robots.txt`. The pages are committed; CI runs `node scripts/seo-pages.mjs --check` and fails if they are stale (a content, wording, brand or `config.js` change without `npm run seo`).

| Page | Address | What is on it, and from where |
|---|---|---|
| Breed | `guides/labrador-retriever.html` | the breed's note, size and 1 to 5 needs (`breeds.json`), lesson 2 "Choosing well" (`lessons.json`), the general handover checklist (`places.json` `general`) |
| Place | `guides/wales.html` | the place's rules with Checked or To check, the general checklist, the place's own steps and their note (`places.json`) |
| Breed and place | `guides/labrador-retriever-in-wales.html` | the breed card, the rules card and both checklists; only for the places in `config.js` `seo.combos` (the four UK nations) |
| Topic guide | `guides/how-to-toilet-train-a-puppy.html` | lesson cards word for word (`lessons.json`, `cat-lessons.json`, `rescue-lessons.json`), the lesson's clip, links into the app; see "Topic guides" below |
| Index | `guides/` | links to the pages (once published, only to the indexable ones): Guides first, then a "Coming soon" list (titles only) for the guides of a course that is off, then the checklists |
| German, Welsh | `guides/de/…`, `guides/cy/…` | the same pages, made only where every item on the page is translated |

Every page also has: a "Try a 3-day puppy trial" link into the app (plain link, no tracking parameters), a visible draft notice on every item that is not approved, naming who still has to check it ("Draft. Not yet reviewed by: a lawyer"), and a draft banner at the top when anything on the page is not approved; "Last reviewed <date>" (the latest review date of its items) only when everything on it is approved, otherwise "Not yet reviewed in full"; a canonical address on `brand.json` `siteUrl`; Open Graph tags; `hreflang` to the languages the page exists in; and the "general information, not veterinary or legal advice" line.

**Nothing is invented.** The script writes no fact, figure, rule, rating or review. Facts come from the content files; titles, headings and notices from `content/<locale>/seo.json`, which states no facts and is reviewed like any other content (its own area, "Search pages", native speaker; the disclaimer and the Checked / To check key also go to the lawyer). The brand name is `brand.json` `name`; it is not chosen yet, and the pages change with it. `tests/seo.test.mjs` checks that every word on every page comes from the items recorded for that page.

**Structured data** is a schema.org `Article` (headline, description, language, address, publisher = the brand, `dateModified` = the last review date), only on indexable pages, never on the index. No `FAQPage`: the pages hold checklists and rules, not questions and answers. No ratings, reviews or keywords meta.

**Approval** is read from each item's `status`. CI's `content-review.mjs check` (in `tests.yml` and before every deploy in `pages.yml`) fails if an `approved` status is not backed by the review log, so a hand-edited status cannot open a page.

**Not in the offline list.** The pages and `seo.json` are not in `sw.js`'s list (`scripts/sw-list.mjs` leaves `content/*/seo.json` out): the app never opens them, and they are for search visitors, not for people using the app offline. If someone who has the app installed opens a page, the service worker keeps a copy like any page of the site.

**Staging and previews.** `scripts/stage.mjs` makes every page in the staging copy `noindex`, whatever the live setting.

## Topic guides

One page per question people search for, matching the marketing plan's long videos (`marketing/06-youtube/90-day-plan.csv`, YL01 to YL23): toilet training, the first night, body language, buying safely, is now the right time, dangerous foods and medicines, vaccinations and the first vet visit, socialisation, biting and chewing, leaving a puppy alone, dog law, choosing a breed, when to call the vet. For the kitten course: is a kitten right for you, litter training, getting your home ready; for the rescue dog course: choosing a rescue, the first weeks.

| What | From where |
|---|---|
| Which lesson cards, in which order, the lesson it opens, its game, related guides, the page address (`slug`) | `TOPICS` in `scripts/seo-pages.mjs` (structure only: keep a slug once published) |
| Title, description, opening line | `seo.json` `topics` (wording, no facts; reviewed with the rest of `seo.json`) |
| Every paragraph under "From lesson N" | the lesson card's own `text`, word for word, with its `data-ref` (`lessons/lesson-5/cards/l5-c3`). The build records the refs (`pages[].cards`); `tests/seo.test.mjs` checks each paragraph is that item's text and that the page shows exactly the cards `TOPICS` lists. Card sources are shown as on the breed pages |
| Draft notices | as on every page: the banner at the top, and "Draft. Not yet reviewed by: a vet / a behaviourist / a lawyer" under each card that is not approved, naming the reviewers the review plan gives it |
| The lesson clip | the draft clip the app would show (`www/video/lessons/manifest.json`, `lessonClips` on, not in launch mode, same course, lesson and language): a native player with captions on, nothing loaded before a play but the poster and captions, its own draft notice and a plain link to the file. Never on a page that is indexed without `includeDrafts` (a clip is always a draft). English only: there are no German or Welsh clips |
| Into the app | "Open lesson N in the app": `../#learn` (the Learn screen) as shipped; with the `guideLinks` flag on in `config.js`, `../#lesson=N` opens that lesson's cards and the guide's game link (`#lesson=ad`, `#lesson=snack`) its exercise (`features/guides/links.js`; a lesson behind the pass still shows the paywall). Kitten and rescue guides: "Start the kitten course" / "Start the rescue dog course" (`../`) |
| Breed matcher | "Try the free breed matcher" (`../#match`; the matcher is free, `docs/payments.md`) |
| Links | related guides (same course); the breed guide lists every breed page; every breed page links back to three guides |
| Structured data | only once indexable: `Article` (with the share picture) and a `BreadcrumbList` (index, guide). No `FAQPage` or `HowTo`: the cards are neither questions and answers nor numbered steps |
| Share picture | `guides/og/<slug>.png` (`<loc>-<slug>.png` in German and Welsh), 1200 x 630, with `og:image` (width, height, alt) and `twitter:card` `summary_large_image`. Drawn by `npm run seo:images` (`scripts/guide-images.mjs`, Playwright's Chromium) from the app's own art: the course's front-on face (`seo-pages.mjs COURSES` `face`): the puppy's (`features/art2/face.js face`), the kitten's (`kitten-art.js`) or, for the rescue course, the adult dog's (`face.js adultFace`, `docs/adult-dog-art.md`), in the mood of the lesson's "eyes" card, the L-plate and colours from `brand.json`, the display font, the word "Guides" and the title; not the product's name (it is in `og:site_name`), so `npm run rebrand` needs no redraw. `--config FILE` draws with another `config.js`'s flags (with `--out DIR`: a preview of a course that is off; `tests/seo.js` draws the rescue ones this way). The rescue guides have no picture while `rescue` is off (no page either); switching it on needs `npm run seo` and `npm run seo:images`, which draw only those six. `guides/og/manifest.json` records what each was drawn from; `seo-pages.mjs --check` (CI) fails while one is missing or out of date (a new title, new colours, new art) |
| Languages | German and Welsh guides exist (all their lesson cards and wording are translated), with `hreflang` both ways, as for the other pages |

Courses that are off get no guide pages, only their titles under "Coming soon" on the index: the kitten guides appear with `config.js` `flags.cats`, the rescue ones with `flags.rescue` (then `npm run seo` and `npm run seo:images`).

**Nothing new is said.** The guides add no welfare fact and no figure: the cards are the course's, unchanged, with whatever sources and figures the lessons already carry (and their review status); the wording in `seo.json` only names and introduces them. A guide is only indexable when every card on it, every wording item and the lessons' titles are approved.

## The gate (`www/config.js` `seo`)

```js
seo: { publish: false, includeDrafts: false, combos: ["eng", "sco", "wal", "ni"] },
```

| Setting | Off (as shipped) | On |
|---|---|---|
| `publish` | every page `noindex, nofollow`; `guides/sitemap.xml` lists nothing; `robots.txt` is `Disallow: /` as before; no structured data | a page is `index, follow`, in the sitemap and has `Article` data only when **every** content item on it (wording included) is approved; `robots.txt` allows `/guides/` (and the styles, fonts and icons it needs) and names the sitemap, once at least one page is indexable |
| `includeDrafts` | pages with draft items stay `noindex` | they are indexable too, still showing their draft notices. Not advised: search engines would show unreviewed health and law content |
| `combos` | | which places get breed-and-place pages. These pages repeat their two parent pages, and many near-identical place-by-product pages are what search engines call doorway pages, so keep the list short |

`siteDrafts` (default false) lets the website's pages (`www/site/`) be indexed with drafts while the guides stay strict, and `launched` (default false) is the public launch: both are set by `npm run launch` (`docs/launch.md`), and are left out of `config.js` while false.

Until the launch, whatever the setting, the app (`index.html`) stays `noindex` and disallowed, and nothing in the app links to the pages. With `launched: true` (`npm run launch`), the app, `join.html`, `privacy.html` and `terms.html` become indexable with canonical addresses, `robots.txt` allows everything but the private paths and names three sitemaps (`docs/launch.md` has the lists). The script refuses `publish: true` while `brand.json` `siteUrl` is a GitHub Pages address (`*.github.io`), a sub-path, or not https: `robots.txt` and the sitemap only count at the root of a host, and the GitHub Pages address is not the product's real home.

## Owner steps

0. **The topic guides need the vet and behaviourist review before publishing.** Their cards are the lesson cards (lessons 1 to 12; kitten 1, 4 and 7; rescue 3 and 6): approve them through the usual packs. Look at each guide as a whole too (`www/guides/how-to-…html`): the vet or behaviourist should agree that the cards chosen for each question answer it fairly on their own, read out of the course. Then decide on `guideLinks` (below) and run `npm run seo` and `npm run seo:images`.
On launch day, steps 1, 4 and 5 are one command: `npm run launch -- --domain <domain>` (`docs/launch.md`).

1. **Choose the name and the domain first.** Set them in `www/brand.json` (`name`, `siteUrl` = `https://the-domain/`), run `npm run brand` and `npm run seo`, and point the domain at the site. Do not let the GitHub Pages address (`rossfarrow83.github.io/My-pup/`) be indexed: links and rankings built there do not move to the real domain cleanly, and its `robots.txt` (inside `/My-pup/`) is not read by crawlers at all.
2. **Get the content approved.** The pages need the breed notes and lesson 2 (vet), the rules and checklists per place (lawyer), and the page wording (`seo.json`: native speaker; disclaimer: lawyer), through the usual review packs (`docs/content-review.md`). German and Welsh pages also need their native speaker.
3. **Read the legal items** P91 to P93 (`docs/legal-review-list.md`) with the lawyer.
4. **Publish:** set `seo.publish: true` in `config.js`, run `npm run seo`, check the pages and `www/robots.txt`, commit. Only fully approved pages become indexable.
5. **Tell search engines:** add the domain to Google Search Console and Bing Webmaster Tools and submit `https://the-domain/guides/sitemap.xml`.
6. After any content approval, wording change or rebrand: `npm run seo` (and `npm run seo:images` when it says so) and commit (CI reminds you).
7. **Deep links into lessons (optional):** set `guideLinks: true` in `config.js` `flags`, run `npm run seo`, and the guides' buttons open the lesson itself instead of the Learn screen.

## What needs review

- The topic guides as pages (vet, behaviourist): which cards each guide shows (`TOPICS`), its title and opening line (`seo.json` `topics`), and that nothing reads as a promise ("How to toilet train a puppy" answered only by the course's cards). The lesson cards themselves go through their usual review.
- `seo.json` topic wording in German and Welsh: drafts without a native speaker (`docs/i18n/glossary-de.md`, `docs/i18n/welsh.md`).
- The share pictures (owner): the art and the title only; look at one in each language after changing the colours or the art.

- `content/en/seo.json`: page wording and the "in <place>" phrases (native speaker); the disclaimer and the Checked / To check key (lawyer).
- `content/de/seo.json`, `content/cy/seo.json`: drafts translated without a native speaker (`docs/i18n/glossary-de.md`, `docs/i18n/welsh.md`). Welsh place phrases use the nasal mutation after "yn" ("yng Nghymru"); foreign names were left unmutated ("yn Berlin").
- Whether to show breed pages for breeds with known health problems (French Bulldog, Cavalier) in search at all, and how their wording reads to someone arriving from a search (vet, owner).
- The legal items P91 to P93.

## Files

| File | What it is |
|---|---|
| `scripts/seo-pages.mjs` | the generator (`--check`, `--out DIR`) and the pages' CSS |
| `www/guides/` | the generated pages, `guides.css`, `sitemap.xml` (do not edit) |
| `www/robots.txt` | generated |
| `www/content/<locale>/seo.json` | page wording and place phrases |
| `www/config.js` `seo` | the gate |
| `TOPICS` in `scripts/seo-pages.mjs`, `seo.json` `topics` | the topic guides: which cards, and their wording |
| `scripts/guide-images.mjs`, `www/guides/og/` | the guides' share pictures (`npm run seo:images`; `manifest.json` is written by it) |
| `www/js/app/features/guides/links.js` | the `#lesson=N` link route (`guideLinks` flag, off; `REMOTE_POLICY` may only switch it off) |
| `tests/seo.test.mjs`, `tests/seo.js` | node and browser tests (the browser suite is also scanned by `tests/a11y.js`) |
