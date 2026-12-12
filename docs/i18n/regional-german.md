# Austrian and Swiss German (de-AT, de-CH)

Behind the `regionalGerman` flag, off. When the language is German, the place chosen in Where you live picks the
variant: Austria → de-AT, the Swiss cantons (Zurich, Fribourg, Neuchâtel, Basel-Stadt) → de-CH, every German place
→ plain `de`. English and Welsh are never changed. Overview and code: `docs/langs.md`. Data:
`www/content/<locale>/regional-german.json` (the same in every folder: it is data, not wording).

Numbers, dates and money already followed the place before this flag, and still do with it off (`setPlace()` in
`core/i18n.js`): de-AT dates say Jänner, Swiss amounts read CHF 1’234.50 and `<html lang>` is `de-AT` or `de-CH`.
The flag adds the wording.

## The conventions (every one to check by a native speaker)

Only well-established conventions are applied. Regional vocabulary is not guessed.

| Id | Variant | Applied | What |
|---|---|---|---|
| `at-dates` | de-AT | yes (already, without the flag) | Dates, numbers and euro amounts through Intl de-AT: Jänner, € 19,99 |
| `at-jaenner` | de-AT | yes | "Januar" written in a text becomes "Jänner", so text matches the dates. No text says Januar today |
| `ch-eszett` | de-CH | yes | ß → ss (ẞ → SS): Swiss standard German has no ß. 474 places in 82 files |
| `ch-quotes` | de-CH | yes | „…“ → «…», ‚…‘ → ‹…›, matched pairs only (English fallbacks keep their quotes) |
| `ch-money` | de-CH | yes (already, without the flag) | CHF, and ’ for thousands through Intl de-CH |
| `at-l-tafel` | de-AT | no | L-Tafel instead of L-Schild: the gender changes (deinem L-Schild / deiner L-Tafel), so each sentence needs rewriting |
| `at-feber` | de-AT | no | Feber for Februar: less settled than Jänner |
| `ch-euro-in-text` | de-CH | no | € amounts written in sentences: not converted (no exchange rate) |
| `ch-vocabulary` | de-CH | no | Helvetisms (Velo, parkieren, Robidog): not guessed |

Tierarzt, Tierärztin, Tierarztpraxis and the rest of `docs/i18n/glossary-de.md` stay as they are in all three.

**Wording overrides.** `variants[].strings` replaces whole wording keys for one variant (for example
`{ "mark.l_plate_learner_owner": "L-Tafel: in Ausbildung" }` for de-AT, if the reviewer wants it). Empty today. Put the
same object in the en, de and cy copies (the file is laid over English like any other).

The rules run once when the content loads, on the wording, the content files and the simulations' German text
(`content/de/sim/`, `content/de/kitsim/`). Text typed by people (a puppy's name) is never changed. A consent text
shown in de-CH is recorded as shown (with ss), since the app records `t()`'s wording.

## Owner steps

1. An Austrian and a Swiss native speaker read `regional-german.json` and the app in their variant (Settings, Where
   you live: Austria or Canton Zurich, with German): approve or change each convention, and add any wording overrides
   they want (`variants[].strings`), through the content review (`app` area, native).
2. The Swiss reviewer decides on the € amounts in sentences (`ch-euro-in-text`).
3. The lawyer answers P122 (legal names and quoted law in de-CH, consent texts in the variants).
4. Release with `regionalGerman: true` (and `"de"` in `locales`).
