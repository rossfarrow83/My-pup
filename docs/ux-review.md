# UX review (December 2026)

A polish pass over the shipped app (the flags in `www/config.js`: the simulation on, everything else off; German and
Welsh switched on for the review the way `tests/de.js` and `tests/cy.js` do, and payments for the paywall), at 320,
390 and 1280 px, light and dark, in English, German and Welsh: the first run, the Road, a stop, the Puppy tab, the
simulation (set-up, play, pause, the day's debrief), Learn, a lesson, the test, a theory question, the certificate,
Me, Local and the paywall. With every flag on (`tests/lib/standins.js`), Me and the admin console were checked at
320 and 390 px. About 400 screenshots, plus scripted checks on each screen for anything past the screen or a card's
edge, text cut off in its box, and buttons under 44 by 44 px; focus was followed through the first run, a stop, a
lesson, the test and Me.

Small, local fixes were made on branch `feat/uxfix` (below). The bigger suggestions followed on branch `feat/ux2`
(the second table, numbered as they were in the list); the three left are design decisions and stay as suggestions.

## Fixed

| What | Before | After |
|---|---|---|
| Gifts and friends (every flag on): its four buttons ran 16 px past the card at 390 px and 86 px past the screen at 320 px | `row wrap` only wrapped in the admin console and partner portal, whose styles define it; 23 rows of buttons in the app (check-ins, research, Q&A, lifecycle, analytics, notifications...) relied on it | `.row.wrap` wraps in `css/base.css`; every card on Me checked at 320 and 390 px in all three languages with every flag on |
| Heading levels on Me | most cards `h3` straight under the `h1`; messages, the companion, weekly challenges, gifts and lesson videos `h2`, drawn bigger | every card's heading from one helper, `meHead()` in `core/ui.js` (`meSubHead()` inside a card): `h2` drawn at `h3` size, or `h3` (with `h4` inside) when `meGroups` is on. Checked with `main` (which now has `meGroups`) merged in a scratch branch: off, 28 card `h2`s and 12 `h3`s inside; on, section `h2`, card `h3`, `h4` inside; `tests/all-flags.js` quick run passes |
| 56 headings written `<h2 class="h3">` (lifecycle settings, companion, council, Q&A, video, seasons...) | shown at `h2` size: no style for the class | `h2.h3` drawn at `h3` size |
| Admin console header at 320 to 390 px, every tab | "Admin and moderation" squeezed to a word a line, running into the email | the email, role and Sign out go under the name below 760 px, as on the partner portal; tab titles beside "Show" get their own line |
| Simulation clock row at 320 and 390 px (English, Welsh) | "Key day 1 · 8 weeks old · Raining" a word a line beside the four tools | the four tools sit beside the clock (under it where they do not fit, as with German "Protokoll"), the day line full width below; the row is lower than before (71 px instead of 94 at 320 px) |
| Certificate at 320 px (German) | the labels column took most of the width; answers a word a line | labels column at most 45% wide |
| Day's debrief (German) | "30 % auf 97" / "%" | figures on one line |
| Local at 320 px | the area box beside Save cut its own hint ("Postcode district or t") | Save under the box at 360 px and below |
| Welsh long words | no hyphenation or wrapping rules (German had them) | German's rules apply to Welsh too (`css/i18n.css`) |
| Tap targets | compact buttons 40 px (tricks, lesson and game Close, Skill board, the sim's small buttons, Why? links, games2, companion nav, sort and feel rows, speed choices, pilot Feedback); summaries 43 px; the language menu in Me a plain 19 px list | 44 px; the language menu uses the app's list style |
| Dark mode, look pickers | the black-and-white puppy was black on the dark card | a faint light outline on every coat |
| Locked accessories | whole button at 55%: "After 2 stops" at 2.4:1 (light) and 3.2:1 (dark) | swatch faded, dashed border, text 6.1:1 and 7.3:1 |

![Admin header before (390 px) and after (320 px)](ux-review/fixed-admin-header.png)
![Simulation clock row before and after, 320 px](ux-review/fixed-sim-header.png)
![Certificate in German at 320 px, before and after](ux-review/fixed-certificate.png)

Checked and fine: focus moves to the new heading after every step of the first run, opening a stop or lesson, each
lesson card, closing a lesson, the test, and Me's buttons keep focus; every sub-screen reached (stop, lesson, paywall,
Local, gifts) has a Back or Close; error messages say what happened and what to do without blaming (for example
"We could not reach the server. Check your connection and try again."); loading states say so ("Loading…" with
`role=status`); no placeholder or missing wording showed in English, German or Welsh, and every placeholder in the
German and Welsh UI strings matches the English.

### Second pass: the suggestions (branch `feat/ux2`)

Each checked in English, German and Welsh at 320, 390 and 1280 px, light and dark (about 250 screenshots with the same
scripted checks), and in the browser suites named below. Pictures: before on the left, after on the right, 320 px.

| # | What | Before | After |
|---|---|---|---|
| 2 | Toasts | fixed under the top bar: over the page title, and over the certificate's name box while you type in it | at the foot of the screen, above the tab bar and above the Road's Next step bar or the simulation's action bar (`placeToast()` in `core/ui.js`, run on every toast, render, resize, scroll and focus change). If the focused field is down there (a short screen, the on-screen keyboard), the toast goes under the top bar instead; it is still never over the focused field. Still `role=status` and polite, and it never takes focus. `tests/road.js` 15 and `tests/sim-ui.js` 6 |
| 4 | The simulation's room in dark mode | the cream room glared on the dark page | the room art dimmed (`brightness(0.6)`), the scene behind it dark, the item tiles darker; the puppy, the warning signs and the labels are not dimmed, and axe finds no contrast problem (`tests/a11y.js` 3, 6). `tests/sim-ui.js` 6 |
| 5 | The Puppy tab's room | 178 px tall, about 110 px of plain sky above the floor at 320 px | 132 px tall below 480 px wide (sized from the puppy's own size, so a bigger breed gets more room); the puppy, the bed, the bowl and the garden door are all inside it. `tests/road.js` 15 |
| 6 | Words that must not break | "P-plate" broke at its hyphen ("your P- / plate"); German "0 % / der" broke before the per cent sign | the content loader (`tie()` in `core/content.js`) puts a word joiner (U+2060) after a hyphen that follows a single capital letter ("P-plate", "L-plate", "P-Schild", "E-Mail") and a no-break space between a number and "%", in every wording file as it loads (strings, lessons, the road, badges, for every language) and in text filled in by `t()`. A word joiner rather than the non-breaking hyphen U+2011, which neither of the app's fonts has. Ids, links and keys are left alone. The supporters page (`back.html`) has the word joiner written in. `tests/road.js` 15, `tests/de.js` 11 |
| 7 | The day's debrief | timeline entries 32 px text buttons; Lesson buttons in "What went well" wrapped under their line | timeline entries are full-width rows at least 44 px tall, with "Why?" at the end of the row; "What went well" and "One thing to try next" are rows with the text on the left and the Lesson button at the right, which wrap as a unit. `tests/sim-ui.js` 2 |
| 8 | "Buying a pass is not switched on in this version yet" | drawn as an error (red) | `.alert.info`: a neutral card with a grey edge, for notices that are not errors (also the locked-stop note on the Road and the language reload note). `tests/payments.js` 10 |
| 9 | English inside German and Welsh pages | no `lang`: read with German or Welsh pronunciation | marked `lang="en"` where it comes from: Local's link names, who runs them and their notes, and the partner list (`inEnglish()` and `langEn()` in `core/i18n.js`); and any wording that falls back to English. `t()` and the content loader note every English string they hand out on a German or Welsh page, and `features/a11y.js` wraps that text in `<span lang="en">` wherever it is drawn (a watcher on the page, so it covers every screen without each one doing it). `tests/de.js` 11, `tests/cy.js` |
| 10 | Small inline text buttons (`.linkbtn`, `.linkish`, the debrief's entries) | 32 px, some 40 | one rule in `css/a11y.css`: a text button on its own is 44 px tall; one inside a sentence is at least 24 px with its line spacing, as WCAG 2.5.8 allows for inline targets (Local's "Me, Settings"). The debrief's entries are 44 px rows (7) |
| 11 | Unearned badges and locked tricks | badges faded only | each badge not earned yet shows a lock and "Not earned yet" in full-contrast text, with a dashed edge; the tricks already had a lock icon. `tests/road.js` 15 |
| 13 | Road: "Your P-plate · Coming up · tap to look" | three lines at 320 px beside the large plate | the plate tile 100 px instead of 130 below 360 px wide, and the label may use the width; two lines at most in all three languages (German shortened to "Kommt noch · antippen"). `tests/road.js` 15, `tests/de.js` 11, `tests/cy.js` |
| 14 | The puppy game's action bar on a short screen | about 300 px of a 640 px screen (German 328) | on screens up to 700 px tall the bar folds to one row: the first two actions, Yes! and More. More lists the rest under "Main actions" first, so every action is still one tap away and in the keyboard and screen-reader order; the bar is tighter too. 122 px in English, 142 in German and Welsh. A taller screen keeps the full bar. `tests/sim-ui.js` 6, `tests/cy.js` |

![2: a toast on the certificate, German, 320 px](ux-review/fixed-toast.png)
![4: the simulation in dark mode](ux-review/fixed-sim-dark.png)
![5: the Puppy tab's room](ux-review/fixed-puppy-room.png)
![6: the test's intro](ux-review/fixed-p-plate.png)
![7, 10: the debrief's timeline and lessons](ux-review/fixed-debrief.png)
![8: the paywall notice](ux-review/fixed-paywall-notice.png)
![9: Local in German, dark, with text marked lang="en" outlined for the picture](ux-review/fixed-local-lang.png)
![11: the badge shelf](ux-review/fixed-badges.png)
![13: the end of the Road](ux-review/fixed-road-end.png)
![14: the puppy game at 320 by 640 px](ux-review/fixed-sim-bar.png)

### Third pass: touch targets (branch `feat/tapfix`)

The official links on Local measured 31 px tall against the app's own 44 px standard, so a sweep now measures every
target. `tests/targets.js` runs with every flag on (as `tests/all-flags.js` does), at 320 and 390 px, over the first
run, the four tabs, every screen they lead to, the features' entry points, a stop, a lesson, the certificate, Local
with an area saved, every tab of the admin console and every tab of each of the partner portal's organisations (150
screens). On each it measures every visible `a`, `button`, `[role=button]`, `input`, `select` and `summary`. Anything
under 24 by 24 px fails (WCAG 2.2 AA 2.5.8). A link or text button inside a sentence is exempt, as 2.5.8 allows, and a
checkbox is measured with its label. Anything from 24 to 44 px is listed but does not fail. On the admin console and
the partner portal it also fails on targets that overlap, text broken inside its words (a squeezed table), anything
wider than the screen, and a link or text button with no focus outline. All of these fixes are layout only: no new
flag and no change to wording. Pictures are at 320 px: before on the left, after on the right, light above and dark
below.

| What | Before | After |
|---|---|---|
| Local, "Find help near you": the official links | 31 px tall | 44 px. The link's box reaches up into what was the 10 px gap between links, with the name at its foot next to who runs it, so each link is 3 px taller and the list looks as before |
| The footer links (Join the waitlist · Check a certificate · Privacy · Terms · Support and reporting, on the Road and Me) | 16 px tall | 44 px each. The rows wrap as before but are further apart |
| A link on its own line ("Everyone who backed us: the supporters page" on Credits, "Worried about someone…" in circles) | 16 px (credits), 35 px | `a.linkrow` in `css/a11y.css`: 44 px |
| Date and number boxes (lifecycle's arrival date, a gift's send date; the portal's "How many codes") | the browser's own box, 21 px tall | drawn like the text boxes, 48 px (`:where()` in `css/base.css`, so a screen's own style such as `.cmp-input` or `#ci-date` still applies) |
| File pickers (pilot feedback's picture, the admin console's backer import, the portal's bulk file and logo) | 21 to 24 px | the picker's button is 44 px, drawn as a ghost button |
| Admin console: checkboxes with their labels (Feature switches' language and season lists, the experiment builder, Waitlist's "Only people who agreed", Campaign's "Reached", Videos' reviewers) | 22 px | 44 px; the switch lists sit side by side |
| Admin console: disclosures (Insights' "Show as a table", Escalation guidance, Add a clip, the directory's and support's) | 19 to 23 px | 44 px; inside a `.guide` box the summary uses the box's own padding, so the box stays the same size |
| Admin console at 320 to 390 px: tables (Feature switches, Content status, Councils & examiners, Insights' breakdowns, Pilot, Campaign tiers, Lifecycle emails, Research, Waitlist, Service health) | squeezed into the screen a letter or two a line ("a / d / a / p / t / i / v / e"; "1895" over four lines) | below 760 px each table scrolls sideways on its own, as a data table may (1.4.10). Words wrap only between words, and every column is at least 4.5 em wide. The table keeps its table role (checked with Playwright's `getByRole`, and axe through the hook) and holds its screen-reader-only labels, which made the page 445 px wide until the table was given `position: relative`. A table that scrolls can be reached by keyboard: `console.js` gives it `tabindex="0"` while it scrolls, and a focus outline |
| Text buttons (`.linkbtn`) on the admin console and partner portal (Save, Stop this link, Leave, Copy, Revoke…, Edit, Remove…) | 32 px (portal), 24 px (admin) | as in the app: 44 px tall on their own, at least 24 px inside a sentence. The focus outline was already there in light and dark, and the sweep now checks it |
| Tabs, and Sign out, on the admin console and partner portal; the contents list on Me (`meGroups`) | 42, 43 and 40 px | 44 px |

![Local's official links](ux-review/tapfix-local.png)
![The footer links](ux-review/tapfix-footer.png)
![Credits: the supporters page link](ux-review/tapfix-credits.png)
![A date box (lifecycle)](ux-review/tapfix-date.png)
![Admin: Feature switches at 320 px](ux-review/tapfix-admin-switches.png)
![Admin: Show as a table](ux-review/tapfix-admin-summary.png)
![Admin: the backer import's file picker](ux-review/tapfix-admin-file.png)
![Portal: an examiner's Save](ux-review/tapfix-portal-handoffs.png)
![Portal: a council's Stop this link](ux-review/tapfix-portal-links.png)
![Portal: Leave](ux-review/tapfix-portal-leave.png)
![Portal: How many codes](ux-review/tapfix-portal-number.png)

The sweep still lists these from 24 to 44 px, and they are left as they are:

- the four sound volume sliders on Me (24 px tall: a slider's own height, with a wide track);
- "Clear it" after the saved area on Local (24 px, in its sentence);
- "Terms", "Copy" and "Save" (44 px tall, 39 to 41 px wide: short words);
- the experiment builder's "cy" checkbox (44 px tall, 42 px wide);
- the email reminders and pilot feedback "details" checkboxes (41 and 44 px, with labels that wrap).

Links inside sentences, which 2.5.8 exempts, are listed separately: privacy notice links, "the certificate check page",
"Me, Settings" and "Redeem a backer code" (24 px through the `css/a11y.css` rule), and the `docs/…` links on the
admin console. One overlap in the app is listed but does not fail. On the first run's last step the puppy stands at
the garden door, so its button and the door's overlap by 35 px at 320 px (9 px at 390 px). This is by design: the
door's uncovered part stays wider than 44 px.

## Suggestions (not done)

These are design decisions, left as they are.

1. **Page titles come in two sizes with no rule.** The Road, Me and Local use the full `h1` (34 px); Learn, the test
   and the paywall the `h1` drawn as `h2` (22 px). Pick one size for a tab's title and one for a sub-screen's.
   ![Road, Learn, the test and Me at 320 px](ux-review/page-titles.png)
3. **Desktop (1280 px) is a 460 px phone column on an empty page.** Fine for now; a two-column layout (the Road or
   lesson beside Me's progress, or the simulation's room beside its controls) would use the space.
   ![The Road at 1280 px](ux-review/desktop-1280.png)
12. **Me is long with many flags on**: handled by `meGroups` (now on `main`).

## How it was checked

The screenshots and checks were made with Playwright scripts kept out of the repository (they were for the review
only); `tests/all-flags.js`, `tests/a11y.js`, `tests/de.js` and `tests/cy.js` cover the same screens in CI. The
pictures here are PNG at device scale 1, about 260 KB in all (the second pass's scripts also outlined `lang="en"` text for picture 9).
