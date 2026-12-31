# More languages and a US edition

Three pieces, all switched off or draft:

1. **A translation memory** (`scripts/tm.mjs`): every English text in `www/content` paired with its German and Welsh
   translation, what is missing or out of date, and an exchange with translators in XLIFF 2.0 or CSV.
2. **Austrian and Swiss German** (`regionalGerman` flag, off): de-AT and de-CH as overlays on `de`, picked by the place.
   `docs/i18n/regional-german.md`.
3. **A US edition** (`usEdition` flag, off): US English for people in the United States, the US place's extra rules (all
   "To check", with sources), and no price unless there is a USD one. `docs/i18n/us-edition.md`.

Code:
- `www/js/app/features/langs/text.js`: the rules, pure (which variant a page load uses, whole-word spelling lists with
  a keep list, US units beside metric figures, Swiss ss and quotes). Imported by the app, `scripts/tm.mjs` and the tests.
- `www/js/app/features/langs/index.js`: the flag-gated module (loaded with `later(...)` when either flag is on).
- `core/content.js` `setTextVariant` / `varyText`, `core/i18n.js` `addRegion` and `countryOf("us")`, `core/registry.js`
  `registerRegional` (the place card and the market for a place): hooks that do nothing until the module sets them.
  Call sites, one line each: `features/places.js` (the place card), `features/payments/prices.js` (`marketFor`),
  `features/simui/store.js` and `features/kitsim/store.js` (the simulations' own text).
- Content: `www/content/<locale>/us-edition.json`, `regional-german.json`, `strings-langs.json` (en, de, cy).
- `scripts/tm.mjs`, `docs/i18n/tm-baseline.json`.

Tests: `tests/langs.js` (Node part and browser part).

## Flag behaviour

| | `usEdition` off (default) | `usEdition` on |
|---|---|---|
| English, place United States | as before: British spelling, en-GB dates, three rules, UK price with payments on | US spelling (reviewed list), US units beside metric figures, `lang="en-US"`, M/D dates; seven rules (four "To check" with sources); no price unless `prices.json` has a USD market for `us` |
| English, any other place | as before | as before |
| German or Welsh, place United States | as before | the four extra rules in German or Welsh; nothing else changes |

| | `regionalGerman` off (default) | `regionalGerman` on |
|---|---|---|
| German, an Austrian place | as before (de-AT dates and money already follow the place) | the same, with the Austrian conventions marked `apply: true` (today only Januar → Jänner, which no text uses yet) and a note in Settings |
| German, a Swiss canton | as before (CHF and de-CH formats) | no ß (ss), Swiss quotes «…», in wording, content and the simulations' text; a note in Settings |
| German anywhere else, or English anywhere | as before | as before |

With both flags off, `features/langs/` and its three content files are never fetched and every hook is empty.
`REMOTE_POLICY` lets `flags.json` switch either flag off, never on. Changing the place in Settings changes dates and
numbers at once; the spelling is picked when the content loads, so the place card then offers **Reload now** (no
reload happens by itself, so focus stays on the place menu, WCAG 3.2.2).

What the variant does not change: the illustrative cost figures stay in the app's currency (they are UK figures, never
converted); the realistic simulation's bundled English text (it is not loaded from `content/en/`) keeps British
spelling in the US edition; amounts written into German sentences stay in € for Swiss cantons.

## Translation memory

```
node scripts/tm.mjs report [--locale de] [--all]         untranslated, the same as English, stale
node scripts/tm.mjs build [--out FILE]                    the memory as JSON (default dist/tm/, not in git)
node scripts/tm.mjs export --locale de [--format xliff|csv] [--only todo|untranslated|stale|all] [--out FILE]
node scripts/tm.mjs import FILE --locale de [--dry-run]
node scripts/tm.mjs record [--locale de] [--accept KEY ...]
node scripts/tm.mjs check                                 CI
```

- **Keys** are `<file>#<path>`: `strings.json#me.settings`, `strings.json#road.stops/one` (a plural form),
  `places.json#items[us].rules[us-r1].text` (by id), `matcher.json#questions[@2].text` (by position). The
  memory covers every content file, `strings*.json`, `emails/`, and the text fields of `sim/` and `kitsim/` (as
  `tests/structure.js` reads them). Partner portal wording (`portal.*`) is English only and left out, as are the data
  parts of `us-edition.json` and all of `regional-german.json` (the same in every folder).
- **Each entry** has the key, the English (source), the translation (target), the item's review status and reviewer
  from the translated file (wording files have no review fields: "draft"), the hashes of both, and a state.
- **Stale** means the English changed since the translation was recorded and the translation did not.
  `docs/i18n/tm-baseline.json` keeps, per locale and key, the hash of the English and of the translation.
  `record` writes it for everything that is not stale (stale entries keep their old hash until the translation
  changes or `--accept KEY` says it still holds). `import` records what it imports. Run `record` after merging
  translations made by hand. Commit the baseline with the content.
- **Exchange.** XLIFF 2.0 has one `<file>` per content file and one `<unit>` per text, its key in `name`, notes for
  the state, status, reviewer and source hash, and `segment state` initial / translated / reviewed / final. Markup
  such as `<b>` is escaped as text: translators keep it as it is. CSV has the columns `key, file, state, status,
  reviewer, source_hash, source, target`. Translators fill in `target` only.
- **Import** checks every row first and writes nothing if any is wrong: an unknown key, placeholders or markup that
  differ from the English. Rows whose English changed since the export are skipped and listed. A missing item is
  built from the English as a draft (not in `sim/` and `kitsim/`, whose files hold only text: add the item first).
  Changed items that were in review or approved need `npm run review:refresh -- --locale <loc>`.
- **`check`** (CI, in `tests.yml` and `tests/langs.js`) fails only on structural problems: placeholders or markup that
  differ, a translation that is not text, a key that is not unique, a broken baseline. Drafts, missing, stale and
  unrecorded texts are counted, never failures. Today: de 9,911 texts (1 untranslated, 104 the same as English),
  cy 10,159 (10 untranslated, 60 the same as English); none stale, all recorded. What is left is data or names, on
  purpose: `docs/i18n/translation-gaps.md`.
- **Gaps** (`npm run i18n:gaps`, `scripts/i18n-gaps.mjs`): the same texts, but it fails on any that German or Welsh
  does not have, unless `docs/i18n/gaps-allowlist.json` lists it with the reason (since December 2026: only pricing data
  and developer notes, and one data field). `docs/i18n/translation-gaps.md`.

## Owner steps

1. Translators: `node scripts/tm.mjs export --locale de --out de-todo.xlf` (or `--format csv`), send it, import what
   comes back, commit `www/content/de/` and `docs/i18n/tm-baseline.json`.
2. Austrian and Swiss German: the native reviewers in `docs/i18n/regional-german.md`, then a release with
   `regionalGerman: true`.
3. US edition: the US lawyer, a US English reader, and the payments decision in `docs/i18n/us-edition.md`, then a
   release with `usEdition: true`.
4. Legal questions: P119 to P122 in `docs/legal-review-list.md`.

## What needs review

- `us-edition.json`: the four extra US rules (US lawyer; every one is `checked: 0`, "To check"); the spelling list,
  keep list and units (a US English reader); the German and Welsh translations of the rules (native speakers).
- `regional-german.json`: each convention (Austrian and Swiss native speakers).
- `strings-langs.json` in de and cy: drafts for native speakers.
