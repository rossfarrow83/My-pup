# UX review (December 2026)

A polish pass over the shipped app (the flags in `www/config.js`: the simulation on, everything else off; German and
Welsh switched on for the review the way `tests/de.js` and `tests/cy.js` do, and payments for the paywall), at 320,
390 and 1280 px, light and dark, in English, German and Welsh: the first run, the Road, a stop, the Puppy tab, the
simulation (set-up, play, pause, the day's debrief), Learn, a lesson, the test, a theory question, the certificate,
Me, Local and the paywall. With every flag on (`tests/lib/standins.js`), Me and the admin console were checked at
320 and 390 px. About 400 screenshots, plus scripted checks on each screen for anything past the screen or a card's
edge, text cut off in its box, and buttons under 44 by 44 px; focus was followed through the first run, a stop, a
lesson, the test and Me.

Small, local fixes were made on branch `feat/uxfix` (below). The bigger suggestions, which need a design or content
decision, are listed after them; nothing in them has been done.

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

## Suggestions (not done)

1. **Page titles come in two sizes with no rule.** The Road, Me and Local use the full `h1` (34 px); Learn, the test
   and the paywall the `h1` drawn as `h2` (22 px). Pick one size for a tab's title and one for a sub-screen's.
   ![Road, Learn, the test and Me at 320 px](ux-review/page-titles.png)
2. **Toasts cover the top of the screen.** On the certificate, "Stop 9 done" sits over the page title and the name
   box while you type in it. Place toasts at the bottom above the tab bar, or below the top bar, and never over the
   focused field.
   ![Toast over the certificate's title and name box, German, 320 px](ux-review/toast-over-title.png)
3. **Desktop (1280 px) is a 460 px phone column on an empty page.** Fine for now; a two-column layout (the Road or
   lesson beside Me's progress, or the simulation's room beside its controls) would use the space.
   ![The Road at 1280 px](ux-review/desktop-1280.png)
4. **The simulation's room stays bright in dark mode.** The rest of the screen goes dark; the cream room glares.
   A dimmed palette for the room art in dark mode (keeping the label contrast `tests/a11y.js` checks).
   ![Simulation in dark mode, 320 px](ux-review/sim-dark.png)
5. **The Puppy tab's room is mostly empty sky.** About 110 px of plain colour above the floor at 320 px. A shorter
   room, or the window and furniture of the simulation's room.
   ![Puppy tab at 320 px](ux-review/puppy-tab-room.png)
6. **"P-plate" breaks at its hyphen** ("earn your P- / plate") on the test, the Road and elsewhere. A non-breaking
   hyphen (U+2011) in the wording, once the font is checked for the character, or `white-space: nowrap` around it.
   German has the same with "0 % / der Wachzeit" (a no-break space before %).
   ![The test's intro at 320 px](ux-review/p-plate-break.png)
7. **The day's debrief.** The timeline entries are text buttons 32 px tall (above the 24 px minimum, under 44), and
   the Lesson buttons in "What went well" wrap under their line. A list of full-width rows, each 44 px, with the
   lesson link at the end.
   ![Debrief at 320 px](ux-review/debrief-list.png)
8. **"Buying a pass is not switched on in this version yet" is drawn as an error** (red), though nothing went
   wrong. An information style (neutral or green) for notices that are not errors.
   ![Paywall notice](ux-review/paywall-notice.png)
9. **English inside German and Welsh pages has no `lang`.** Local's organisation and link names ("Find a Vet",
   "Royal College of Veterinary Surgeons"), and any content item that falls back to English, are read by a screen
   reader with German or Welsh pronunciation and hyphenated with the wrong dictionary. Mark them `lang="en"` (the
   content loader knows when it falls back).
   ![Local in German, dark, 320 px](ux-review/local-english-names.png)
10. **Small inline text buttons.** Local's "Me, Settings" link button and the sim log's entries are 32 px tall;
    inline links in a sentence are exempt, but as stand-alone rows they could be 44 px.
11. **Unearned badges and locked tricks are faded.** They pass (disabled controls are exempt), but the shelf of 16
    faded badges reads as broken; a count with "See all" (as `meGroups` does) or a lock icon with full-contrast text.
12. **Me is long with many flags on**: handled by `meGroups` (now on `main`).
13. **Road: "Your P-plate · Coming up · tap to look"** wraps to three lines at 320 px beside the large plate tile.
    A shorter label or the tile smaller at 320 px.
14. **The puppy game's action bar covers most of a short phone screen.** It is sticky at the foot of the screen; at
    320 × 640 px, with the decision buttons and "Speed up while you're out", it is about 300 px tall, so the room,
    the room buttons and the coach's tip are hidden under it until you scroll (the one-handed setting already caps
    it at 40 % of the height). Cap it the same way on short screens, or let it fold to the main actions with a
    "More" button. (Shown in the demo build, whose banner takes the top.)
    ![The puppy game at 320 by 640 px](ux-review/sim-bar-320.png)

## How it was checked

The screenshots and checks were made with Playwright scripts kept out of the repository (they were for the review
only); `tests/all-flags.js`, `tests/a11y.js`, `tests/de.js` and `tests/cy.js` cover the same screens in CI. The
pictures here are PNG at device scale 1, about 250 KB in all.
