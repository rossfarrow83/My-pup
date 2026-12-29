# Accessibility (WCAG 2.2 AA)

Pawprentice aims to meet WCAG 2.2 level AA in the app (web and the iOS and Android builds, which run the same web
code), the public pages (join, privacy, terms, verify, support, delete-account, email-preferences, back,
supporters), the admin
console (`www/admin`) and the partner portal (`www/partners`).

This page has the conformance summary, the known gaps, how it is tested (and how to test on phones with VoiceOver
and TalkBack, which could not be done in the automated audit), and a draft accessibility statement.

Audit: December 2026, branch `feat/a11y`; follow-ups (letter keys, one h1 per screen, toasts, captions, German and
Welsh wording) on `feat/a11y-followups`. Automated with axe-core 4.11 through `@axe-core/playwright`, plus
scripted checks in `tests/a11y.js`. No screen reader testing on real devices yet: the script for it is
`docs/accessibility-device-testing.md` (see "Testing on phones").

## How it is tested

`node tests/a11y.js` (run in CI, `.github/workflows/tests.yml`):

1. **axe on every screen**, tags `wcag2a wcag2aa wcag21a wcag21aa wcag22aa`, each in light and dark mode at 320 and
   1280 px wide: the first run, the Road, stops, the breed matcher, the Puppy tab (quick trial, live trial set-up,
   household, events, walk and training games, hand-over and the "take" page), every kind of lesson card, Safe to
   eat, the advert check, review cards, all three test parts, the certificate, Me, Local; the simulation (`sim2`)
   from set-up through play, cards, pause, the log, More, the debrief, Why, What if, the planner, time skip, the
   result and the practice room (the simulation is the default trial; the other sections use the hour-by-hour
   trial, `sim2: false`); the kitten course (`cats`); the public pages; German and Welsh. Page time is held
   still while axe runs, so timed screens are checked as they are.
2. **The other suites' screens** (accounts and the email-code sign-in, households and live households, the admin
   console including Insights, the partner portal and partner invites, payments and the paywall, AI consent,
   analytics consent, circles, emails, the insurer card, review mode, store builds, German, Welsh, backer rewards and the redeem form): those suites are
   run again with `tests/lib/a11y-hook.js` loaded, which runs axe in both colour schemes and both widths after each
   of their steps, reusing their stand-ins for Supabase, Stripe, RevenueCat and the Workers; it then puts the page
   back as it was, the app screen's scroll position included (a shorter screen at 1280 px would otherwise leave it
   clamped, and the suite's next step somewhere else). The server-marking and pilot suites are
   not run this way (a step waits 200 ms for a note, or counts requests); the pilot's Feedback button and dialog
   are checked in their own section instead, with focus kept in the dialog and returned to the button. `A11Y_QUICK=1` skips
   this part; `A11Y_ONLY=7a,7h` runs only some sections.
   Target size (2.5.8) across every screen with every flag on, the admin console and the partner portal: `tests/targets.js`
   (docs/ux-review.md, third pass).
3. **Checks axe cannot make**, scripted:
   - the main flow by keyboard alone (first run, stop 1, a lesson with its try-it and check cards, the quick trial
     from start to finish, the theory test, the hazard room, the reading clips, the certificate with a typed name),
     checking at every Tab stop that focus is visible (2.4.7) and not hidden by the sticky bars (2.4.11), that
     focus is never stuck (2.1.2), and that opening a stop or a lesson moves focus into it (2.4.3);
   - No time limit: the quick trial clock, the walk game, the reading clips and the hazard room do not move on by
     themselves in ten minutes of page time (2.2.1);
   - live regions: a minute of the running trial reads out new log lines only, never the clock (4.1.3);
   - reduced motion: nothing keeps moving on the main screens with the setting on (2.3.3);
   - reflow at 320 px and at 200% zoom, and the text-spacing overrides of 1.4.12: no sideways scrolling, no text cut
     off (1.4.4, 1.4.10, 1.4.12);
   - every screen has exactly one `h1` (checked on every screen the axe part visits, and that the main tabs start
     with it) and one `main`; `lang` is set on every page; the language menu marks each
     language name with its own `lang` (1.3.1, 3.1.1, 3.1.2); Support and reporting is in the same place in every
     footer (3.2.6);
   - every one-time code box has `autocomplete="one-time-code"` and nothing listens for paste (3.3.8);
   - every drag has a tap alternative (2.5.7) and the simulation's controls are at least 24 px (2.5.8); focus stays
     put when the simulation redraws its action bar, and on More and Escape (2.4.3);
   - the contrast of the simulation's labels drawn over the room (captions, noise line, tap notes, the bubble, Phone
     the vet) in dark and light mode, which axe skips because they are hidden from screen readers (1.4.3);
   - toasts: a polite status region that stays in the accessibility tree between messages, never moves focus, stays
     at least 5 seconds (longer when long), waits while the app is in the background, and with No time limit stays
     until the next key press or tap; nothing but `toast()` writes to it (4.1.3, 2.2.1); it sits at the foot of the
     screen above the tab bar and any sticky action bar, and moves under the top bar if the focused field is down there,
     so it never covers the page title or the field being typed in (2.4.11, docs/ux-review.md 2);
   - media: a video is shown only with a WebVTT captions track and a transcript link, an audio episode only with a
     transcript, and the player passes axe (1.2.1 to 1.2.3).

   `tests/sim-ui.js` checks the simulation's Letter keys setting: on by default, Alt+Shift only, or off, with
   Escape always working, `aria-keyshortcuts` following it, and the choice saved (2.1.4).

The allow-list (`tests/lib/a11y-rules.js`) has three entries: elements only partly scrolled into view inside a scroll
box (axe measures the hidden part as "obscured"; they are checked again on their own), controls that a sticky bar
at the bottom covers at the scroll position axe saw (scrolling on shows them, and keyboard focus scrolls them clear),
and the things in the
simulation's room, which the puppy can walk over: each has an equivalent button on the action bar or in More (the
"Equivalent" exception of 2.5.8).

## Conformance summary

Pass: met before the audit. Fixed: failed, now met (commit on `feat/a11y`). Partial: met in most places, with the gap
listed below. N/A: nothing in the product it applies to.

| Criterion | Level | Result | Notes |
| --- | --- | --- | --- |
| 1.1.1 Non-text content | A | Fixed | The simulation's puppy drawing was an unlabelled `svg`; it is hidden when its button has the name. Plate, badges, charts and icons already had names or `aria-hidden`. |
| 1.2.1 Audio-only and video-only | A | N/A | No media is published yet (`media/manifest.json` is empty). An episode without a transcript is left out of the manifest (`features/learn/media.js`, `episodeReady`). Podcasts (`podcasts` flag, `docs/podcasts.md`): an episode without a transcript is never shown or published and cannot be approved; the transcript sits beside the player, searchable, with follow-along for WebVTT; the player's single-key shortcuts work only with focus in the player (2.1.4); `tests/podcasts.js` runs under the axe hook. |
| 1.2.2 Captions (prerecorded) | A | N/A | As above. Enforced in code: a video is shown only with a WebVTT captions track (switched on by default) and a transcript, linked under the player (`videoReady`); tested in `tests/a11y.js` and `tests/road.js`. |
| 1.2.3 Audio description or media alternative | A | N/A | As above; every video has a transcript (the media alternative). |
| 1.2.4 Captions (live) | AA | N/A | No live media. |
| 1.2.5 Audio description (prerecorded) | AA | N/A | No video yet. |
| 1.3.1 Info and relationships | A | Fixed | Turnstile box on join and support was a `div` with a label but no role (now a group); kitten wand stages mark the current stage; every screen now has exactly one `h1` (most started at an `h2`, the Puppy tab with the puppy's name as an `h3`). Forms, tables, lists already marked up. |
| 1.3.2 Meaningful sequence | A | Pass | |
| 1.3.3 Sensory characteristics | A | Pass | |
| 1.3.4 Orientation | AA | Pass | Works in both orientations; the simulation's action bar scrolls with the page on short (landscape) screens. |
| 1.3.5 Identify input purpose | AA | Pass | `autocomplete` on email, name, given name, one-time code. |
| 1.4.1 Use of colour | A | Pass | Road stop state, test results and chips also use text or icons; the kitten stage chips were told apart only by fading (fixed, see 1.4.3). Badges not earned yet were only faded: each now shows a lock and "Not earned yet" (locked tricks already had a lock). |
| 1.4.2 Audio control | A | Pass | Sounds are short effects (the longest, the certificate's fanfare, is 4 seconds), off until the person turns them on (in Me, or with the first run's one-time "Turn on sounds?"), and never start before a tap. The simulation's room sound loops while the game runs: it stops when the game is paused or the page hidden, and has its own volume and Fewer sounds (no room sounds) in Me and the game's settings (`docs/sound.md`). Every sound goes with something on screen (a toast, the result, the answer marked, the puppy drawn), and captions for puppy and kitten sounds are an option. |
| 1.4.3 Contrast (minimum) | AA | Fixed | "Through your puppy's eyes" kicker (4.46:1); Phone the vet and the bubble, captions, noise line and tap notes over the simulation's room were light text on white in dark mode; kitten stage chips; links in success boxes; review mode's In review label in dark mode; the waitlist button after joining (a regression in this branch, caught by the suite run). |
| 1.4.4 Resize text | AA | Fixed | Road stop labels ran into the next stop with longer text; stops now grow. Checked at 200% zoom. |
| 1.4.5 Images of text | AA | Pass | The plate letters are live text. |
| 1.4.10 Reflow | AA | Fixed | No sideways scrolling at 320 px. In the hour-by-hour trial the puppy at the garden end ran past the room's edge and its speech bubble was cut off; both now stay inside. The simulation's action bar scrolls with the page on short screens. |
| 1.4.11 Non-text contrast | AA | Pass | Focus rings, borders on inputs and the plate outline. Chart colours on Insights are in `insights.js` with table views. |
| 1.4.12 Text spacing | AA | Fixed | As 1.4.4 (road stops). |
| 1.4.13 Content on hover or focus | AA | Pass | No hover-only content. |
| 2.1.1 Keyboard | A | Fixed | Focus was lost to the top of the page each time the screen redrew (every answer, every trial hour) and each time the simulation redrew its action bar; it now stays on the same control. Whole main flow checked by keyboard alone. The simulation also has letter keys (shown on its buttons). |
| 2.1.2 No keyboard trap | A | Pass | |
| 2.1.4 Character key shortcuts | A | Fixed | The simulation's single-letter keys (O, S, T, R... and Space for Yes!) work only while the simulation has focus and not in text fields, and the Letter keys setting (play settings, in Me and in the trial) turns them off or makes them need Alt+Shift. Saved with the other settings. |
| 2.2.1 Timing adjustable | A | Fixed | New speed "No time limit": the quick trial moves on only with Next hour, the walk game and reading clips wait (Next moment), the hazard room has no clock. The hazard room also announces 30 and 10 seconds left when timed. Toasts stay at least 5 seconds (longer when long), wait while the app is in the background, and with No time limit stay until you next press a key or tap. Exceptions: catching the sit and the simulation's marker moment (timing is the skill, essential exception; Slow and Timing assist widen the window); the live trial follows the real clock (real-time exception; reminders can be moved). |
| 2.2.2 Pause, stop, hide | A | Pass | The simulation pauses; animations stop with reduced motion; toasts go after 5 to 15 seconds (or, with No time limit, when you next act) and anything important in them is also on screen or in Me. |
| 2.3.1 Three flashes | A | Pass | |
| 2.4.1 Bypass blocks | A | Pass | The app has no repeated header block before the content; pages have a `main`. |
| 2.4.2 Page titled | A | Pass | |
| 2.4.3 Focus order | A | Fixed | As 2.1.1; opening a stop or lesson moves focus to its heading; the pilot feedback dialog keeps focus when it is redrawn. A screen redrawn by something the person did not do (a sign-in finishing, the account or council portal answering) kept focus only on controls with an id or `data-` key: focus on the heading, or on a link or button with neither, fell to the page body. It now stays on the same control (a control with no key of its own is found by its place under the nearest one that has), or goes to the screen's heading if the control is gone; focus outside the redrawn screen is left where it is (`tests/account.js`, section 3, by keyboard). |
| 2.4.4 Link purpose (in context) | A | Pass | Downloads used a hidden link with no text in the page for a moment; now `hidden`. |
| 2.4.5 Multiple ways | AA | Pass | Tabs, the Road and stop pages reach every part. |
| 2.4.6 Headings and labels | AA | Pass | One `h1` per screen, drawn as before (`<h1 class="h2">`, `<h1 class="h3">`); screens with no heading on show (the running trial, the simulation, a lesson card, a theory question, a game in progress) have one for screen readers. |
| 2.4.7 Focus visible | AA | Pass | Checked at every Tab stop of the keyboard flow. |
| 2.4.11 Focus not obscured (minimum) | AA | Fixed | The Road's Next step bar and the simulation's action bar stick to the bottom and could cover the focused control; the view now scrolls it clear (`features/a11y.js`), and pausing the simulation scrolls the paused card clear. A toast that covers the control the keyboard moves to goes early, once it has been read out. |
| 2.5.1 Pointer gestures | A | Pass | Swipes (lesson cards, Safe to eat) have buttons. |
| 2.5.2 Pointer cancellation | A | Pass | Actions run on click (up), drags can be dropped outside to cancel. |
| 2.5.3 Label in name | A | Fixed | Speech bubbles were part of buttons' visible text but not their names; road stop text ran together; the episode skip buttons and review mode's Comment on this; the sleeping puppy's "z z" was SVG text inside the puppy button (now drawn as a path). |
| 2.5.4 Motion actuation | A | N/A | |
| 2.5.7 Dragging movements | AA | Pass | Every drag has a tap alternative: room trays (tap the item), the first run (tap the door), sorting (group buttons), the simulation (each draggable has a bar button). |
| 2.5.8 Target size (minimum) | AA | Fixed | Contents links on privacy and terms were 18 px tall. At 320 px the simulation's sticky action bar could cover the paused card's Carry on button; pausing now scrolls the card clear. The things in the simulation's room use the Equivalent exception. Text buttons (`.linkish`, `.linkbtn`) are 44 px tall on their own and at least 24 px inside a sentence (`css/a11y.css`); the debrief's timeline entries are 44 px rows. |
| 3.1.1 Language of page | A | Pass | `lang` follows the app's language and place (`en`, `de`, `de-AT`, `de-CH`, `cy`). |
| 3.1.2 Language of parts | AA | Fixed | The language menu names each language in itself; each option now has its `lang`. On German and Welsh pages, English text is marked `lang="en"` at its source: Local's link names and notes and the partner list (`inEnglish()`, `langEn()` in `core/i18n.js`), and any wording that falls back to English, which `t()` and the content loader note and `features/a11y.js` wraps in `<span lang="en">` wherever it is drawn. |
| 3.2.1 On focus | A | Pass | |
| 3.2.2 On input | A | Pass | |
| 3.2.3 Consistent navigation | AA | Pass | |
| 3.2.4 Consistent identification | AA | Fixed | The Kickstarter and supporters pages called the help link Support; it is Support and reporting as on every other page. |
| 3.2.6 Consistent help | A | Fixed | Support and reporting was only in two footers; it is now the second link in every public page footer and in Me. |
| 3.3.1 Error identification | A | Pass | Join, support, delete-account, the admin and portal forms: error summary, `aria-invalid`, messages linked by `aria-describedby`. |
| 3.3.2 Labels or instructions | A | Pass | |
| 3.3.3 Error suggestion | AA | Pass | |
| 3.3.4 Error prevention (legal, financial, data) | AA | Pass | Payments go through Stripe or the store sheet; deleting an account needs the word DELETE and can be cancelled. |
| 3.3.7 Redundant entry | A | Pass | The puppy name, the certificate name and the email are kept and filled in again. |
| 3.3.8 Accessible authentication (minimum) | AA | Pass | Email code sign-in in the app, admin console, portal and delete-account page: `autocomplete="one-time-code"`, paste allowed, no puzzle. Turnstile on join and support is an invisible check, not a puzzle. |
| 4.1.2 Name, role, value | A | Fixed | The walk game's calls became disabled while the feedback showed, which threw focus away; they now use `aria-disabled`. Pressed and expanded states were already set. |
| 4.1.3 Status messages | AA | Fixed | The trial log was a live region that read the whole log every hour; now only the newest line is read out, once. Toasts and form results use `role=status`; the toast region stays in the accessibility tree between messages (it was `display: none`, so a screen reader could miss a message written as it appeared). |

## Known gaps

- **Screen readers on phones not tested yet.** The automated checks cover names, roles, states and focus, not how
  VoiceOver and TalkBack actually read the screens. Before launch, someone goes through
  `docs/accessibility-device-testing.md` on an iPhone and an Android phone.
- **Timing that is the skill.** Catching the sit and the simulation's "Yes!" moment are timed on purpose (they teach
  marker timing); Slow and Timing assist widen the window but do not remove it. The quick trial game "Catch the sit"
  stays timed under No time limit. This relies on the essential exception of 2.2.1 and should be said in the
  statement.
- **The live trial runs on the real clock.** It is the point of it (real-time exception); moments can be answered
  late and reminders moved.
- **German and Welsh wording for accessibility is a draft** (`content/de/strings-a11y.json`,
  `content/cy/strings-a11y.json`), like the rest of both translations: it needs the native-speaker review
  (`docs/i18n/glossary-de.md`, `docs/i18n/welsh.md`).
- **Videos.** None are published. The code now refuses a video without a WebVTT captions track and a transcript, and
  an episode without a transcript; the captions themselves (accuracy, speaker names, sounds) need a human check when
  the media is made.
  Lesson clips from the micro-video hub (`videoHub` flag, `docs/video.md`) cannot be uploaded without a WebVTT file
  that parses, covers the clip, keeps to 42 characters a line and 2 lines, and reads at no more than 17 characters a
  second (our conventions); captions are on by default, each clip has a transcript and an alt description, and it never
  plays by itself. Reviewers check caption accuracy as they watch. Audio description (1.2.5) is still to decide when
  the first clip is published (LEGAL P108).

Closed on `feat/a11y-followups`: the simulation's letter keys can be turned off or made to need Alt+Shift (2.1.4);
every screen has one `h1`; the accessibility wording is in German and Welsh (drafts); toasts are always announced
and stay long enough (4.1.3, 2.2.1); videos need captions and a transcript before they can be shown (1.2.1 to
1.2.3).

## Testing on phones (VoiceOver and TalkBack)

The step-by-step script, written for someone who has not used a screen reader before, with what they should hear
on each screen and a results table, is `docs/accessibility-device-testing.md`. It covers the first run, a lesson,
the puppy simulation, the test, the certificate and the settings (including larger text, dark mode, reduced motion
and the email-code sign-in). Use a release build (`npx cap run ios` / `android`) and the website in Safari and
Chrome. Add anything that fails to the table above, with the screen, the device and the screen reader.

## Draft accessibility statement

To publish on the website (for example as `accessibility.html`, linked from every footer) and in the app stores'
support page. Fill in the bracketed parts.

> **Accessibility statement for Pawprentice**
>
> Pawprentice is run by [organisation]. We want as many people as possible to be able to use it. You should be able
> to:
>
> - use the whole course with a keyboard, a switch or a screen reader;
> - zoom in to 400% without the text going off the screen;
> - use it in light or dark mode, and with reduced motion;
> - turn off time limits: choose "No time limit" for the speed, and the trial clock, the walk game, the reading
>   clips, the hazard room and short messages wait for you;
> - turn off the puppy simulation's single-letter keyboard shortcuts, or make them need Alt+Shift;
> - read a transcript and see captions for every video;
> - sign in with a code from an email, which you can paste.
>
> **How accessible this service is.** We believe Pawprentice meets the Web Content Accessibility Guidelines (WCAG) 2.2
> at level AA, apart from the following:
>
> - two short games teach timing, so they stay timed (catching the sit, and saying "Yes!" at the right moment in the
>   puppy simulation); "Slow" and "Timing assist" give you more time;
> - the live trial follows the real clock, because that is what it practises;
> - we have not yet finished testing with screen readers on phones.
>
> **Feedback and contact.** If you find a problem, or need something in a different format, tell us: [email], or
> use "Support and reporting" at the bottom of any page. We will reply within [5] working days.
>
> **Enforcement.** [UK:] The Equality and Human Rights Commission (EHRC) is responsible for enforcing the Equality
> Act 2010. If you are not happy with how we respond, contact the Equality Advisory and Support Service (EASS).
> [Germany, if the course is sold there: under the Barrierefreiheitsstärkungsgesetz, contact the market
> surveillance authority of your state.]
>
> **Technical information.** Tested in [month year] with automated checks (axe-core) on every screen in light and
> dark mode at 320 and 1280 pixels wide, keyboard-only use of the main course, and [VoiceOver on iOS and TalkBack on
> Android]. This statement was prepared on [date] and last reviewed on [date].
