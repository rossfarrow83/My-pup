# Me in sections (`meGroups` flag)

With many features switched on, the Me tab holds 25 or more cards from different features. Measured with every flag on (`tests/all-flags.js`, the puppy course, 390 px), it was about 18 phone screens tall in English and almost 20 in German, with headings at two different levels. `meGroups` puts the cards into five sections that open and close, with a short contents list at the top, and shortens the tallest cards without taking anything away.

The flag is **on** as shipped since December 2026 (`core/flags.js`, `config.js`; `docs/ux-ideas.md` idea 2: for a brand-new user Me went from about 7,200 px to about 2,500 px at 390 px). Remote switches may only turn it off (`core/remote-flags.js`); `meGroups: false` in `config.js` brings back the old single page.

## What it does

- **Five sections**, each an `h2` holding a disclosure button (`aria-expanded`, `aria-controls`) with the section's name and a one-line status. Only the first is open at first.

  | Section | Cards (when their features are on) | Status line |
  |---|---|---|
  | Your puppy and progress (Your kitten and progress on the kitten course) | the welcome or nudge message (lifecycle), Your course (rescue) or Puppy or kitten (cats), Has your puppy arrived? (companion), Your puppy, Your plate, Skill board, Your learning (adaptive), Weekly challenges (seasons), Badges (with How rewards work) | stops done and badges earned |
  | Reminders and notifications | Notifications (nativePush), Messages (lifecycle), Check-ins, Reminders (live households), Emails, Home screen widget | how many kinds of reminder are on |
  | Settings and accessibility | Settings (place, sound, language, weekly ranking), Play settings (the simulation), Lesson videos (videoHub) | the place, the language, sound on or off |
  | Community and partners | Share your progress, Local help, Who will look after the puppy?, the pilot, Councils, hand-offs to examiners, partner organisations (partnerPortal, partners2), Kickstarter backers, Gifts and friends | the first three card names |
  | Account, privacy and data | Your account, Your pass (payments), Usage statistics, Research use of your answers, AI helper consent, insurer sharing | Signed in or Not signed in (never the email address), or the card names |

  A section with no card is not shown, nor its link.
- **A contents list** ("Jump to a section") at the top: a link to each section. Following one opens the section, scrolls it to the top and puts focus on its button; the address does not change.
- **Remembered**: which sections and "More" disclosures are open, and whether all badges show, are kept on this phone (`localStorage` `trialrun.me.v1`: `{ v, open, folds, badges }`, nothing else) and survive a new render and a reload.
- **Headings**: every card's own heading is an `h3`, under its section's `h2`; any heading inside a card below that becomes an `h4` (the cards that used `h2` (the companion, weekly challenges, gifts and the lifecycle message) are retagged, keeping their classes and ids). Cards that take their heading from `meHead()` / `meSubHead()` (`core/ui.js`) already come as `h3` / `h4` with the flag on, so nothing is retagged for them.
- **Shorter cards**, nothing removed (each behind a native `<details>`):
  - Your puppy: the name stays; the look, coat pattern and accessories go under "Look and accessories".
  - Settings: the place's rules under "Rules where you live"; with the sound engine, its volumes, Fewer sounds, captions and vibration under "More sound options" (the on/off switch stays).
  - Play settings: difficulty, hints and speed stay; need indicators, motion, hold time, letter keys and the switches (timing help, describe the puppy, left- and one-handed, pause when I leave, simpler screen) go under "More play options".
  - Notifications: what to be reminded about stays; quiet hours and the daily limit go under "More notification options".
  - Badges: a compact grid of six (earned first, names only) with "See all N badges" (`aria-expanded`), which shows every badge with its words.
- **"Start over"** stays the last card, straight after the sections and outside them, with the footer (the prototype note, the site links, the version) after it.
- **Getting to a card**: a button that sends someone to a particular Me card carries `data-me="<card id>"` beside `data-go="me"` ("Sign in on Me" buttons → the account card, "Back" from Messages, check-ins, research, gifts, backers, Your learning, the withdrawal page → their cards, Local help's "Me, Settings" → Settings, the skills summary → the skill board). With the flag on it opens the card's section, scrolls to the card and puts focus on its heading; with it off it is a plain link to Me as before. Code that sends someone back to Me after a step (agreeing to research or check-ins, linking a council, joining a pilot, deleting the companion record, turning notifications on from their card, the first run's "save my progress") calls `showMeCard(id)` after `go("me")`.
- **Find in page** opens a closed section that holds the text (`hidden="until-found"`, where the browser supports it).
- **Nothing animates**: no transitions or animations in the sections, disclosures or badges.

## How it works

`features/me-groups/index.js` (loaded with `later(on("meGroups"), ..., { after: true })`, so with the flag off it is never fetched; after the first screen since December 2026, when `onboarding2` shipped on and the Road needed the room in its speed budget, `tests/perf.js`: only Me uses it, and Me is drawn once the modules after the first screen are in) runs after every other after-render hook (order 9000) on Me: it adds the contents list after the `h1`, the sections before "Start over", and moves every card into its section. A `MutationObserver` on `#view` moves in cards that arrive later (the simulation's Play settings, which load after the first screen; cards that wait for the server). Its wording is `content/<locale>/strings-megroups.json`; its styles are injected by the module.

Each feature says which section its card belongs to, next to its imports:

```js
registerMeCard("nt-me", "reminders");   // core/registry.js; sections: progress, reminders, settings, community, account
```

A card that names no section goes into the first ("Your puppy and progress"), which is open at first, so a feature that does not know about sections still shows. The card is still drawn as before (an `onAfterRender` hook, before the "Start over" card, `#me-start`). `showMeCard(id, { focus })` opens a card's section and scrolls to it (it waits up to 5 seconds for a card that is not drawn yet). With the flag off nothing reads the labels and `showMeCard` does nothing.

Ids added to Me's own cards so they can be labelled: `#me-pup-card`, `#me-plate`, `#me-settings`, `#me-start` (Start over), and `#house-card` (Who will look after the puppy?, also on the Puppy tab).

## Flag behaviour

- **Off** (default): the module and its wording are never fetched; Me is exactly as before (`tests/me-groups.js` part 1). The only changes with the flag off are the card ids above and `data-me` attributes, which change nothing on screen.
- **On**: as above.

## Heights, every flag on, puppy course, 390 by 844 px (712 px of screen for Me)

| | English | German | Welsh |
|---|---|---|---|
| Before (one long page) | 13,002 px, 18.3 screens | 14,082 px, 19.8 screens | 13,796 px, 19.4 screens |
| After, as it opens (the first section open) | 3,831 px, 5.4 screens | 4,143 px, 5.8 screens | 3,968 px, 5.6 screens |
| After, every section closed | 1,177 px, 1.7 screens | 1,329 px, 1.9 screens | 1,238 px, 1.7 screens |
| After, everything open (sections, "More" disclosures, all badges) | 14,017 px, 19.7 screens | 15,195 px, 21.3 screens | 14,868 px, 20.9 screens |

Before: the old page, measured on the same build with only `meGroups` off. After: `tests/all-flags.js` (December 2026), 28 cards. "Everything open" is the old long page plus the contents list (about 250 px), the five section headings with their statuses and the disclosures' summaries: about 950 px more than before. Opening only the sections (the "More" disclosures and the badges left as they are) gives about 9,400 px in English (13.2 screens). The rescue and kitten courses are shorter (25 cards; every section closed is the same).

The budget, checked by `tests/me-groups.js` and `tests/all-flags.js`: with every section closed, under 4 phone screens. The other two heights are printed, not budgeted.

## Tests

- `tests/me-groups.js`: the flag off and on, with a dozen card-adding features on, in English, German and Welsh: the structure (one `h2` per section with its button, every card in a section under an `h3`, no `h2` inside a card, "Start over" last above the footer, the contents list), only the first section open, the statuses, the heights, the contents links, Enter and Space on the buttons, the tab order, kept across renders and reloads (and nothing personal kept), focus kept when a choice inside a section re-renders, the "More" disclosures, See all badges, cards that arrive late, `data-me` and `showMeCard`; axe (WCAG 2.2 AA) at 320 px light and dark, as it opens and with everything open; nothing wider than 320 px; reduced motion; the account status never shows the email.
- `tests/lib/me.js`: `openMeFor(page, selector)` opens whatever hides something on Me (its section, a "More" disclosure, See all badges) the way a person would, and does nothing with the flag off; `openAllMe`, `meStructure`, `meHeights`. Every suite that looks for something on Me calls `openMeFor` first, so it passes with the flag on too: `TR_FLAGS='{"meGroups":true}' node tests/<suite>.js`.
- `tests/all-flags.js` (every flag on): the Me checks are the structure and budget above, the contents links, and an axe pass with everything open.
- Accessibility: `tests/a11y.js` opens every section, "More" disclosure and the badges whenever it goes to Me (axe skips hidden content), and `tests/lib/a11y-hook.js` shows Me's closed sections while it checks another suite's Me screen, then closes them again (attributes only, nothing kept on the phone).
- Since the flag ships on, every suite runs with it on: account, privacy, research, langs and the integration journeys open the section that holds the card they use (`openMeFor`).

## Owner steps

None: it ships on. To switch it off, `meGroups: false` in `config.js` or the remote switches' file (off only). Decide whether the first section should stay open at first (as it opens, Me is about 5.5 screens with every flag on, most of it the first section; with every section closed it is under 2).

## Needs review

- The German and Welsh wording (`strings-megroups.json`) is a draft for native speakers (`docs/i18n/glossary-de.md`, `docs/i18n/welsh.md`).
- Which section each card sits in is a first proposal (for example, Emails under reminders rather than privacy; Share your progress under community).
- Not changed, found while checking: the Gifts and friends card's four buttons (`referrals`, `.row.wrap`, which has no style) run past the card's edge at 390 px and below; inside a Me section they now wrap, but on the old Me (flag off) they still overflow.
