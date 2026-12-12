# Search pages (`www/guides/`)

Static checklist pages, one per breed, one per place and one per breed and place, so people searching for things like "getting a Labrador in Wales" can find the course. They are plain HTML and CSS: no app script, no tracking, fast on a slow phone. They are **not published**: every page is `noindex`, the sitemap is empty, `robots.txt` still disallows the whole site, and nothing in the app links to them, until the owner switches them on (below).

## How the pages are made

`npm run seo` (`node scripts/seo-pages.mjs`) writes `www/guides/` and `www/robots.txt`. The pages are committed; CI runs `node scripts/seo-pages.mjs --check` and fails if they are stale (a content, wording, brand or `config.js` change without `npm run seo`).

| Page | Address | What is on it, and from where |
|---|---|---|
| Breed | `guides/labrador-retriever.html` | the breed's note, size and 1 to 5 needs (`breeds.json`), lesson 2 "Choosing well" (`lessons.json`), the general handover checklist (`places.json` `general`) |
| Place | `guides/wales.html` | the place's rules with Checked or To check, the general checklist, the place's own steps and their note (`places.json`) |
| Breed and place | `guides/labrador-retriever-in-wales.html` | the breed card, the rules card and both checklists; only for the places in `config.js` `seo.combos` (the four UK nations) |
| Index | `guides/` | links to the pages (once published, only to the indexable ones) |
| German, Welsh | `guides/de/…`, `guides/cy/…` | the same pages, made only where every item on the page is translated |

Every page also has: a "Try a 3-day puppy trial" link into the app (plain link, no tracking parameters), a visible draft notice on every item that is not approved, naming who still has to check it ("Draft. Not yet reviewed by: a lawyer"), and a draft banner at the top when anything on the page is not approved; "Last reviewed <date>" (the latest review date of its items) only when everything on it is approved, otherwise "Not yet reviewed in full"; a canonical address on `brand.json` `siteUrl`; Open Graph tags; `hreflang` to the languages the page exists in; and the "general information, not veterinary or legal advice" line.

**Nothing is invented.** The script writes no fact, figure, rule, rating or review. Facts come from the content files; titles, headings and notices from `content/<locale>/seo.json`, which states no facts and is reviewed like any other content (its own area, "Search pages", native speaker; the disclaimer and the Checked / To check key also go to the lawyer). The brand name is `brand.json` `name`; it is not chosen yet, and the pages change with it. `tests/seo.test.mjs` checks that every word on every page comes from the items recorded for that page.

**Structured data** is a schema.org `Article` (headline, description, language, address, publisher = the brand, `dateModified` = the last review date), only on indexable pages, never on the index. No `FAQPage`: the pages hold checklists and rules, not questions and answers. No ratings, reviews or keywords meta.

**Approval** is read from each item's `status`. CI's `content-review.mjs check` (in `tests.yml` and before every deploy in `pages.yml`) fails if an `approved` status is not backed by the review log, so a hand-edited status cannot open a page.

**Not in the offline list.** The pages and `seo.json` are not in `sw.js`'s list (`scripts/sw-list.mjs` leaves `content/*/seo.json` out): the app never opens them, and they are for search visitors, not for people using the app offline. If someone who has the app installed opens a page, the service worker keeps a copy like any page of the site.

**Staging and previews.** `scripts/stage.mjs` makes every page in the staging copy `noindex`, whatever the live setting.

## The gate (`www/config.js` `seo`)

```js
seo: { publish: false, includeDrafts: false, combos: ["eng", "sco", "wal", "ni"] },
```

| Setting | Off (as shipped) | On |
|---|---|---|
| `publish` | every page `noindex, nofollow`; `guides/sitemap.xml` lists nothing; `robots.txt` is `Disallow: /` as before; no structured data | a page is `index, follow`, in the sitemap and has `Article` data only when **every** content item on it (wording included) is approved; `robots.txt` allows `/guides/` (and the styles, fonts and icons it needs) and names the sitemap, once at least one page is indexable |
| `includeDrafts` | pages with draft items stay `noindex` | they are indexable too, still showing their draft notices. Not advised: search engines would show unreviewed health and law content |
| `combos` | | which places get breed-and-place pages. These pages repeat their two parent pages, and many near-identical place-by-product pages are what search engines call doorway pages, so keep the list short |

Whatever the setting, the app (`index.html`) stays `noindex` and disallowed, and nothing in the app links to the pages. The script refuses `publish: true` while `brand.json` `siteUrl` is a GitHub Pages address (`*.github.io`), a sub-path, or not https: `robots.txt` and the sitemap only count at the root of a host, and the GitHub Pages address is not the product's real home.

## Owner steps

1. **Choose the name and the domain first.** Set them in `www/brand.json` (`name`, `siteUrl` = `https://the-domain/`), run `npm run brand` and `npm run seo`, and point the domain at the site. Do not let the GitHub Pages address (`rossfarrow83.github.io/My-pup/`) be indexed: links and rankings built there do not move to the real domain cleanly, and its `robots.txt` (inside `/My-pup/`) is not read by crawlers at all.
2. **Get the content approved.** The pages need the breed notes and lesson 2 (vet), the rules and checklists per place (lawyer), and the page wording (`seo.json`: native speaker; disclaimer: lawyer), through the usual review packs (`docs/content-review.md`). German and Welsh pages also need their native speaker.
3. **Read the legal items** P91 to P93 (`docs/legal-review-list.md`) with the lawyer.
4. **Publish:** set `seo.publish: true` in `config.js`, run `npm run seo`, check the pages and `www/robots.txt`, commit. Only fully approved pages become indexable.
5. **Tell search engines:** add the domain to Google Search Console and Bing Webmaster Tools and submit `https://the-domain/guides/sitemap.xml`.
6. After any content approval, wording change or rebrand: `npm run seo` and commit (CI reminds you).

## What needs review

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
| `tests/seo.test.mjs`, `tests/seo.js` | node and browser tests (the browser suite is also scanned by `tests/a11y.js`) |
