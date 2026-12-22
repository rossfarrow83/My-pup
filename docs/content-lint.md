# Content lint

A quality check over the wording and content in `www/content/{en,de,cy}/`. It catches structural mistakes before
they ship (these fail CI), and it sorts everything a human should look at into one list per reviewer, so the vet,
behaviourist, lawyer and native-speaker reviews start from a short, ordered list instead of a read of every file.

```
npm run content:lint                    counts per reviewer, and every error; exits 1 if there is an error (CI)
npm run content:lint -- --report        also writes docs/content-lint-report.md, grouped by reviewer
npm run content:lint -- --all           also prints every warning
npm run content:lint -- --json          every finding as JSON
```

Options: `--content DIR` (default `www/content`), `--glossary FILE` (default `docs/content-glossary.md`), `--out FILE`
(the report), `--min-ease N` (the reading ease below which an item is flagged, default 60).

It is build tooling only: no feature flag, nothing loaded by the app, nothing fetched (external links are listed,
never opened). It reuses the loaders of the other content tools rather than reading the files its own way:

- `scripts/review/lib.mjs` `collect()`: the review plan's units, the same items, ids and reviewers as the review packs
  (`docs/content-review.md`). So a warning about an item carries the id in the reviewer's sheet and goes to the
  reviewers that item already needs.
- `scripts/tm.mjs` `collect()` and `structural()`: the translation memory's text keys (`file#path`) and its
  placeholder and markup check (`docs/langs.md`). That check already fails `tm:check`; the lint shows the same problems
  in the reviewer's list rather than checking them a second way.

What the other checks already cover and the lint does not repeat: review statuses, reviewer initials and approvals
(`review:check`), the sources report (`review:sources`), translation states and the baseline (`tm`), and the wording
keys used in code (`tests/structure.js`).

## Errors (fail CI)

| Check | What it finds |
|---|---|
| Key parity | A file, wording key, item (by id, at every level) or text that English has and German or Welsh does not, or the other way round; a plural key that is one text (or the reverse); plural forms the language needs (`Intl.PluralRules`, six in Welsh) that are missing. Covers the top-level files, `emails/` (checked the same way: every email file and item, since German and Welsh have them all, `docs/i18n/translation-gaps.md`) and the simulations' folders (`sim/`, `kitsim/`, which hold only the items with text). A missing field that is not text (a number, an id, a card link) is fine: the app takes it from the English (`core/content.js` overlay). Not covered: the English-only partner portal wording (`portal.*`) and the data-only `regional-german.json`. Internal `note` fields, country codes and plain numbers are not text. |
| Placeholders and markup | A translation whose `{name}` placeholders or HTML tags differ from the English (the translation memory's check). |
| Numbers | Where both the English and the translation write a number in digits, the same numbers: ages, weeks, doses, prices. Read as numbers: `1,000` = `1.000` = `1’000`, `1,5` = `1.5`, "9pm" = 21 and "03:00" = 3. Digits joined to letters are codes and skipped (EH6, CF10, Pos1), and so are emergency and helpline numbers (999, 112, 111, 101, 116, 110, 911), which are local. A translation that spells a number out is not compared. |
| Empty text | An empty English wording key or main text field (`text`, `title`, `q`, `t`, `label`, `body`, `heading`, `caption`, `description`, `summary`, `question`, `subject`); a translation that is empty where the English has text. Other fields may be `""` on purpose to mean "none" (a source with no link yet, an optional note, a button with no label). |
| Broken reference | A lesson card (`card`: `l<n>-c<k>` or `l<n>-eyes`) that is not in the matching lessons file (`lessons.json`, `cat-lessons.json`, `rescue-lessons.json`); a `skill` not in the matching skills file; a Road stop item that is neither a lesson that exists (`l<n>`) nor in the same file's `roadItems`; a `lifecycle.json` step whose `go` is not a registered screen (`registerView` in `www/js/app`) or a Road stop that exists (`stop:<n>`), or whose email `template` is not in `content/en/emails/`; a simulation lesson tag not in its `events.json` `lessonMap`, a `lessonMap` lesson that does not exist, a scenario beat `ref` that is not a card, a `sourceIds` entry not in `sim/sources.json` or `kitsim/sources.json`; "lesson 13" in English text when there is no lesson 13; a link in wording (`<a href="...">`) to a page that is not in `www/`. |
| Duplicate id | The same `id` twice in one list, in any file of any locale. |
| Markup | Wording is inserted as HTML (`core/i18n.js`), so it may use `<b>`, `<i>`, `<strong>`, `<em>`, `<br>` and `<a href="...">`, balanced. Any other tag, or a lone `<` or `>`, is an error: the browser swallows `<time>` or `<name>` and the words vanish. Write `&lt;time&gt;` to show angle brackets. Content files are escaped when shown, so any tag in content text is an error (it would show as typed). A file that is not valid JSON is reported here too. |
| Banned phrase | Wording that contradicted the agreed version of a claim, in any English text (content, emails, the simulations, and the site's pages `www/*.html` and `www/guides/`): "never punished" (the trials let you tell the puppy off; say "the puppy is never hurt, and telling it off never helps"), a wag that "means" a happy or friendly dog (unless the sentence calls it a myth), and "you don't need a (dog) licence" unless the same text names Northern Ireland. Goes to the vet and behaviourist, or the lawyer for the licence. `docs/content-consistency.md` |
| Label case | A room or place label shown on its own (`sim.ui.room.*`, `sim.ui.obj.*`, the first run's garden door, bed and bowl) that does not start with a capital, or in English is in Title Case ("Living Room"); a room name in `sim/rooms.json` or `kitsim/rooms.json`, which is used inside sentences, that starts with a capital (not checked in German). Every language |
| Question mark | A Road stop, Road item or lesson title in English that starts like a question ("Is ...", "Can ...", "What is ...") without a "?", and a translation of a title that ends in "?" without one |
| Hard-coded English | Text a person sees or hears written into the app's code (`www/js/app`) in English instead of a wording key: a status word, a button label, an `aria-label`, a toast, an error message. German and Welsh would show it in English. Read by `scripts/js-english.mjs` (see "Hard-coded English in the code" below); what is not shown on purpose is in its allowlist, each with a reason, and an allowlist entry that matches nothing any more is an error too. |

## Warnings (report only, never a failure)

| Check | Reviewer | What it finds |
|---|---|---|
| Long sentence | Editor | An English sentence of more than 30 words. Sentences end at `.` `!` `?` `…` before a capital, or at a line break. |
| Reading level | Editor | An English item (all its sentence texts together, 20 words or more) with a Flesch reading ease below 60. See the formula below. |
| US spelling | Editor | An American spelling: the US edition's reviewed list (`content/en/us-edition.json` `spelling`, British to American) read the other way. Words that are also correct British English in some sense are left out (license, practice, program, story, tire, curb, meter, learned, toward, inquiry, judgment). |
| Glossary term | Editor | A term the glossary (`docs/content-glossary.md`) says to replace, with the preferred UK term. |
| Claim word | Vet and behaviourist, Lawyer, Editor | Absolute statements ("always", "never", "guaranteed") and health claims ("cure") go to the vet and behaviourist when the item needs them, and to the lawyer when the item is about the law; statements about the law ("illegal", "law requires", "required by law", "by law", "against the law") always go to the lawyer. In the app's own wording (not in a review pack) they go to the editor. |
| External link | Editor | Every `http(s)` address in any file of any locale, grouped by domain, with the file and key. Not fetched: checking that they still work is a separate job. `review:sources` lists the cited sources by address. |
| Same as English | German reviewer, Welsh reviewer | A text in the translation that is still the English: the repository's mark for a draft waiting to be translated (the translation memory's state "same"). Translate it, or confirm it stays (a breed or a name). |

US spellings, glossary terms and claim words skip names and titles that keep their own words: the US edition's keep
list and the "Names kept as written" list in the glossary. Cited sources (items with a `url`, and `sim/sources.json`,
`kitsim/sources.json`) keep their published titles.

### The reading level formula

Flesch reading ease = 206.835 − 1.015 × (words ÷ sentences) − 84.6 × (syllables ÷ words).

Higher is easier. On Flesch's scale 90 to 100 is easy for an 11-year-old, 80 to 90 easy (about 11 to 12), 70 to 80
fairly easy (12 to 13), 60 to 70 plain English (13 to 15) and below 60 fairly difficult. The lint flags items below
60, which are clearly harder than a 12-year-old reads comfortably; 60 to 70 is borderline and left out so the list
stays short (`--min-ease 70` shows those too). Syllables are counted by groups of vowels in each word: a silent final
e (not -le), -es and -ed (not -ted or -ded) do not count, a y at the start of a word is a consonant, and every word has
at least one. `{placeholders}` count as one short word. It is a guide, not a gate: short items, lists of options and
names score oddly, and a specialist's wording that is right matters more than a score. Never simplify something a vet,
behaviourist or lawyer has approved without asking them.

## How reviewers use the report

1. Someone runs `npm run content:lint -- --report` and sends `docs/content-lint-report.md` (or the section for each
   reviewer) with the review packs (`npm run review:export`, `docs/content-review.md`).
2. The counts at the top say how many findings each reviewer has. Each reviewer works only their own section:
   - **Vet and behaviourist**: every absolute or health claim in an item you review. The "Where" column is the file
     and the item id in your sheet. Say in the sheet whether it holds, or how to soften it ("usually", "in most
     cases", "ask your vet").
   - **Lawyer**: every statement about the law, and absolutes in items about the law. Check each is right for every
     place it is shown.
   - **German reviewer** and **Welsh reviewer**: structural errors first (these also fail CI, so a developer usually
     fixes them before you see them), then the texts still in English.
   - **Editor**: errors in the English, then long sentences, reading level, US spellings, glossary terms, claim words
     in the app's own wording, and the external links by domain.
3. Changes go back through the usual routes: content edits in a pull request, decisions in the review sheets
   (`review:import`), translations through the translation memory (`tm import`). Run the lint again; the report is
   written fresh each time, so do not edit it by hand.

The glossary is a plain table in `docs/content-glossary.md`: add a row to add a term. Change a term in the content only
where the meaning is the same; a quoted title or a name keeps its own words (add it to "Names kept as written").

## When a translation is missing text

The repository's way to mark a text waiting for translation is a copy of the English, with the item's review status
`draft` (as `tm import` builds a missing item). To fix a parity error, copy the English key or item into the locale's
file as it is; the translation memory then reports it as "same as English" and `tm export --only todo` sends it to the
translator. Then run `node scripts/tm.mjs record` if the English it was copied from should be the baseline.

## What was fixed when the lint was added (December 2026)

The first run found 4 errors, all fixed:

- `portal.p2.how_sign` (partner portal, English, and the English copy in the Welsh file): `t=<time>,v1=<signature>`
  was inserted as HTML, so the browser hid both names and readers saw `t=,v1=`. Now written with `&lt;` and `&gt;`.

and these English warnings, fixed because the meaning is identical:

- "house training" and "house-training" (the noun) changed to "toilet training", the term used everywhere else: the
  rescue course's lesson 8 title and its skill-board label, two rescue lesson card titles, the quick trial's accident
  line and the Expert Q&A topic name (also in the admin console's topic list). "House-trained" about an adult dog
  stays.
- "leash jerks" changed to "lead jerks" (rescue lesson 10).

The German and Welsh translations of those texts already used their own terms, so their translation memory entries
were accepted as they are (no text in German or Welsh changed except the Welsh copy of the portal line). Nothing that
was found about health, behaviour or the law was changed: those are for the reviewers. No US spellings were found in
the English apart from the name of the American Veterinary Society of Animal Behavior, which keeps its own spelling.

## Consistency rules (December 2026)

The banned phrase, label case and question mark checks came from the consistency pass (`docs/content-consistency.md`):
each stands for a problem that shipped once and was fixed then. Their fixture is
`tests/fixtures/content-lint/consistency/`, a small copy of the content with each old problem next to the agreed
wording. To change an agreed wording, follow `docs/content-consistency.md` (the reviewer first, then every place,
then the rule's message in `BANNED`).

## Hard-coded English in the code (December 2026)

`scripts/js-english.mjs` reads every `.js` file in `www/js/app` (the features, core and `main.js`) and finds text a
person would see that is written in English in the code rather than in `content/<locale>/strings*.json`. The content
lint runs it, so it fails the checks job in CI like the other errors; on its own:

```
node scripts/js-english.mjs              what it finds (exit 1 if anything is not allowed)
node scripts/js-english.mjs --all        also what the allowlist lets through, with each reason
```

It keeps the text between tags and the shown attributes (`aria-label`, `title`, `placeholder`, `alt` and the like) of
HTML in a string or template; a string that a `${...}` of HTML gives as its value (`${on ? "On" : "Off"}`); a string
handed to something that shows or reads it out (`say`, `toast`, `confirm`, `.textContent =`, `setAttribute("aria-label",
...)`, a `msg` or `label` field), also as a branch of `?:` or the fallback of `||`; and anything else that reads as an
English sentence. It leaves out console messages, thrown errors, analytics events, comparisons, CSS, selectors, class
lists, keys and comments, and the generated copies of the English content (`*.generated.js`, shown through the
translated content files).

To fix a finding, add a key to the feature's wording file in English, German and Welsh (`addStrings("<name>")` loads
`strings-<name>.json`; the main file is `strings.json`), call `t("<key>")`, and list the German and Welsh drafts in
`docs/i18n/translation-gaps.md` for the native reviewers. Use `{ one, other }` with `vars.count` for anything counted
(Welsh needs all six forms, `zero`, `one`, `two`, `few`, `many` and `other`; key parity checks that). If the text is
really not for the people using the app (the admin console's builder, a file comment, a brand name), add it to
`ALLOW` in the script with the reason. `tests/content-lint.test.mjs` checks the reader on
`tests/fixtures/content-lint/js/app/features/sample.js` and that the app itself has nothing outside the allowlist.

What is allowed today: the screen shown when the content files cannot load (`main.js` `loadFailed`: the wording file
may be what failed, so it stays English; see `docs/i18n/translation-gaps.md`), the backer code's format placeholder,
the admin console's experiment builder (`experiments/model.js`), the brand name as a fallback (meet-ups), a browser's
name in pilot feedback details, the comments in the app-links file (`polish/linkmap.js`) and the content review plan's
role and area names (`review-plan.js`, shown only in review mode, the team's tool).
