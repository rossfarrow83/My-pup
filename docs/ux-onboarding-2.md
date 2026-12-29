# Onboarding and the first session: audit, benchmark and what was built (December 2026)

A deeper look at how Pawprentice greets a new person and carries them through their first session, measured against
published onboarding and learning research, and the improvements built behind the new `onboarding2` flag (on as
shipped since December 2026; `docs/onboarding2.md` says how it works and how to switch it off). The earlier sweeps
(`docs/ux-ideas.md`, `docs/ux-review.md`) fixed many small problems on the screens themselves; this one is about the
shape of the first minute and the first session.

## How it was checked

The shipped app (`www/config.js` flags: the simulation, sound, `meGroups`, `art2` and lesson clips on), played at
390 x 844 (phone) and 1280 x 800 (computer), light and dark, as:

- a new puppy owner, start to the Road and round the four tabs;
- a kitten owner and a rescue-dog adopter (`cats` and `rescue` flags on for the course choice);
- someone who skips everything ("Skip the intro" on the first screen);
- a returning user (progress saved, opening the app again).

The screenshots were taken with a scratch Playwright script kept out of the repository, as in the earlier sweeps;
their names are given below so the steps can be repeated (`ph-light-01-name.png` = phone, light, step 1). The
pictures of what was built are in `tests/shots/onboarding2-*.png` after `node tests/onboarding2.js`, and the
founder's set at device scale 2 is in `/home/user/tr-onboard-shots/` (not in git).

## What the app already does well

- **Value before sign-up.** The first screen says "No sign-up, nothing to read first"; "Save your puppy" (an account)
  is only offered after the first success, and "Not now" is as easy as yes.
- **Every step can be skipped**, and a suggested puppy name means the first step needs no typing.
- **A real first action in the first minute**: the first toilet trip teaches something true ("Puppies need the
  toilet after waking, after eating, after play...") and earns the first points.
- **Sound is off until asked**, and the ask comes after the first success, once.
- **Accessibility is taken seriously**: focus moves to each new heading, the toilet trip works with a tap on the door
  as well as a drag, reduced motion is respected, 44 px targets, axe in CI.
- **Ethical guard rails**: streaks pause instead of breaking, no paying to skip, no loot boxes, safety lessons always
  free, no guilt copy.

## Findings

Numbers are counts from the walk-through, not measured behaviour of real people. Times are what a quick, scripted
run takes and are only a floor.

| # | Finding | Where (screenshots) |
|---|---|---|
| F1 | **The first screen is a form.** "Name your puppy" with a text box and three buttons; the puppy is not on screen until step 2. The product's best asset, a puppy that reacts, is held back. | `ph-light-01-name.png`, `desk-dark-01-name.png` |
| F2 | **Three decisions before anything responds** (name, look, then how to act on the cue), 4 taps from opening to the Road. The first thing that reacts to the person is the "Wee!" cue, after a 3 second wait in an empty-looking room (the puppy pops in). | `ph-light-02-look.png`, `ph-light-03-room.png`, `ph-light-04-cue.png` |
| F3 | **The step counter is not honest with the kitten and rescue courses.** The course choice comes first (a decision and a page reload), then "Step 1 of 3" starts. | `cat-00-choice.png`, `cat-01-name.png` |
| F4 | **The first run knows nothing about the person.** Whether they are getting ready alone or as a household, and what worries them most, never comes up, so every Road is the same. | `ph-light-06-road.png`, `rescue-05-road.png` |
| F5 | **The next step is a label, not a plan.** The Road says "Next step: Breed matcher" in a sticky bar, with no sense of how long it takes, why it matters or how much of the stop is left. | `ph-light-06-road.png`, `skip-road.png` |
| F6 | **Finishing a stop is a toast** at the foot of the screen for about five seconds; the puppy, which is on the Road, does not react. The first-run "Nice." card is the only celebration with any motion. | progress toast, `ph-light-05-yay.png` |
| F7 | **A returning user gets no welcome back.** The Road looks exactly as it did the first time; nothing says where they left off. | `return-road.png` |
| F8 | **The tabs are not introduced.** A brand-new user reaching Puppy sees locked tricks and a breed choice; Me is a long settings page; nothing says what each tab is for or what to do first there. | `ph-light-07-trial.png`, `ph-light-07-learn.png`, `ph-light-07-me.png` |
| F9 | **No day-2 hook.** In the shipped build nothing invites the person back; the notifications feature (`nativePush`, off) has a careful explain-first flow that nothing in the first session uses. | — |
| F10 | **Skipping leaves no orientation**: someone who skips lands on the Road with an unnamed puppy and the same bare "Next step" bar; the intro can only be replayed from Me, Start over. | `skip-road.png`, `skip-road-full.png` |
| F11 | **On a computer the first run is a phone column on an empty page** (already noted in `docs/ux-review.md`, suggestion 3). | `desk-dark-01-name.png`, `desk-dark-03-room.png` |
| F12 | **Little feedback on touch**: buttons do not respond to a press, screens swap with no transition, and the loading state after the Road is a plain "Loading…". | all |

## The principles that apply

1. **Get people to the product, not to instructions.** Nielsen Norman Group found that deck-of-cards tutorials did not
   improve task performance (users who skipped were no slower) and advise skipping onboarding where possible
   ([Mobile-app onboarding](https://www.nngroup.com/articles/mobile-app-onboarding/),
   [Mobile tutorials](https://www.nngroup.com/articles/mobile-tutorials/)). → F1, F2.
2. **Interaction over instruction; fast, fun and optional.** Apple's Human Interface Guidelines ask for onboarding
   that lets people try an action rather than read about it, and for no delays before content
   ([Onboarding](https://developer.apple.com/design/human-interface-guidelines/onboarding),
   [Launching](https://developer.apple.com/design/human-interface-guidelines/launching)). → F1, F2.
3. **Let people succeed before asking for anything**, and ask for permissions in context with a reason
   (Apple, Launching; NN/g, [Permission requests](https://www.nngroup.com/articles/permission-requests/)). → F9.
4. **Self-select, with few choices.** Material Design's "self-select" model tailors the first run through a few
   choices (fewer than ten on a screen) tied to what the app does; onboarding is for first-time users only
   ([Material Design, Onboarding](https://m2.material.io/design/communication/onboarding.html)). → F4.
5. **Progressive disclosure**: show what is needed now, keep the rest a step away
   ([NN/g, Progressive disclosure](https://www.nngroup.com/articles/progressive-disclosure/)). → F8, F10.
6. **Contextual help beats tours.** NN/g's review of instructional overlays and coach marks found people dismiss them
   quickly and rarely read them ([Instructional overlays and coach marks](https://www.nngroup.com/articles/mobile-instructional-overlay/)).
   Help that appears where and when it is needed, once, works better than a tour of the tabs. → F8.
7. **The goal-gradient effect**: effort rises as a goal gets closer (Kivetz, Urminsky and Zheng, *Journal of
   Marketing Research* 43, 2006, [summary](https://business.columbia.edu/faculty/research/goal-gradient-hypothesis-resurrected-purchase-acceleration-illusionary-goal)).
   Showing how little is left on a stop uses this honestly. → F5.
8. **Endowed progress**: a task that starts with some progress already made is more often finished (Nunes and Drèze,
   *Journal of Consumer Research* 32, 2006, [record](https://academic.oup.com/jcr/article-abstract/32/4/504/1787425)).
   Used here only with real progress (the steps actually done), never invented. → F3, F5.
9. **Habits form through repetition in a consistent context, and one missed day does not undo them** (Lally et al.,
   *European Journal of Social Psychology* 40, 2010, [record](https://openresearch.surrey.ac.uk/esploro/outputs/99783513802346)).
   Supports one reminder at about the same time the next day, and streaks that pause rather than punish. → F9.
10. **Autonomy, competence and relatedness** explain much of why games are motivating (Ryan, Rigby and Przybylski,
    *Motivation and Emotion*, 2006, [DOI 10.1007/s11031-006-9051-8](https://www.doi.org/10.1007/S11031-006-9051-8)):
    optional, changeable choices (autonomy), celebrations of real learning (competence), the household (relatedness).
    The ethical reading: motivate through these needs, never through guilt, scarcity or chance. → F4, F6.
11. **Motion must be optional**: WCAG 2.2 [2.2.2 Pause, Stop, Hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide)
    and [2.3.3 Animation from Interactions](https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions);
    every new animation is off with reduced motion and none runs longer than about a second. → F6, F12.

No other app's design, characters, names or art were used as a model.

## Improvements, ranked

Ranked by expected effect on the first session against effort. "Expected effect" is the reasoning from the
principles above, not a measured result: the pilot can measure it with the events in `docs/onboarding2.md`
(time from `onboarding_start` to the first hello and to `onboarding_first_action`, and drop-off per step).

| Rank | Improvement | Fixes | Expected effect | Effort | Status |
|---|---|---|---|---|---|
| 1 | **Meet the puppy first**: the first screen is the puppy, which reacts to a tap, a stroke, Enter or Space (a happy pose, a wag, hearts, its sound and a buzz only if switched on). Name and look on the same screen, already filled in, so Next is the only decision. | F1, F2 | The "it reacted to me" moment at the first tap, a few seconds in, instead of after three decisions | M | Built |
| 2 | **An honest progress line**: "Step 1 of 3 · under a minute" with the three steps named (Meet, About you, First job); the course choice says that three quick steps follow. | F3 | People know how long this takes and that each step can be skipped | S | Built |
| 3 | **"Your next step" card on the Road**: the step, its stop, "About 2 min", a bar of what is left on the stop and Start. | F5, F10 | The next step is always obvious and feels small (goal gradient) | S | Built |
| 4 | **About you** (optional): who is getting ready and what they are most unsure about. It shapes "Picked for you" on the Road (the matching lesson or exercise for their course) and a household pointer. Changeable in Me. | F4 | Personal from the first minute without reordering or locking anything | M | Built |
| 5 | **A celebration when a stop is finished**: on the Road, the puppy happy with a burst of paws, the stop's own sound if sound is on, how many stops are done and what is next; announced to screen readers. | F6 | Competence felt at the moment of progress; the next step offered while motivation is high | S | Built |
| 6 | **Welcome back** for someone returning after more than 30 minutes: "Welcome back. Pick up where you left off" with Carry on. | F7 | A returning user re-enters in one tap | S | Built |
| 7 | **First-visit cards** on Puppy, Learn and Me (one sentence, one action, "Got it"), a one-line tip about the tabs on the Road, and a small dot on tabs not yet visited. Not a tour, never a blocking overlay; "Show the welcome tips again" in Me. | F8, F10 | Each tab explains itself once, in context | S | Built |
| 8 | **One reminder for tomorrow**, offered only after a lesson or a stop is finished, only in the iOS and Android apps with `nativePush`, through the existing explain-first notification flow; one reminder, then nothing; "No thanks" is final. | F9 | A day-2 return without nagging | S | Built (needs `nativePush`) |
| 9 | **Small motion**: a press on buttons, a short fade between screens, a skeleton for the loading state; all off with reduced motion. | F12 | The app feels responsive and alive | S | Built |
| 10 | **Desktop layout** for the first run and the Road (two columns, a larger room). | F11 | Better first impression on computers | L | Not built: a layout change across shared CSS, better done with `docs/ux-review.md` suggestion 3 |
| 11 | **Course choice inside Meet** (puppy, kitten or rescue as the first tap, without a reload). | F3 | One screen less | L | Not built: the courses swap content and progress with a reload by design (`cats/species.js`, `rescue/track.js`) |
| 12 | **A dedicated analytics event for onboarding steps** instead of reusing `lifecycle_message`. | — | Cleaner pilot dashboards | S code, needs a migration | Written up in `docs/onboarding2.md` (no migration assigned) |
| 13 | **"Save your puppy" later**: offer the account after the first lesson rather than at the end of the first run. | — | Fewer early decisions | S | Not built: changes the account offer's timing, a product decision for the founder |

## What the flag changes, in numbers from the scripted walk-through

| | Flag off (as shipped) | Flag on |
|---|---|---|
| Screens before the first success | 3 | 3 (but the first reacts at once) |
| Decisions needed before anything reacts | 3 (name, look, then act on the cue) | 0 (tap the puppy) |
| Taps from opening to the Road | 4 | 4 (Next, Next, the door, Not now), with About you optional |
| Next step on the Road | a label | the step, its stop, a time, what is left, a suggestion |
| Stop finished | a toast | a card with the puppy, then the next step |
| Returning | as the first time | "Welcome back", Carry on |

## Needs review

- **Wording** (English, and the German and Welsh drafts listed in `docs/i18n/translation-gaps.md`): the puppy's
  reactions ("wags and leans in for more", "flops over for a tummy rub") are light-hearted descriptions of a cartoon,
  not advice; a behaviourist may still prefer other wording. The worries' labels per course.
- **Time estimates** ("About 2 min" for a lesson, 3 for the breed matcher and games): from the content itself, to be
  checked against the pilot.
- **"Picked for you"**: which lesson answers which worry (`WORRY_ITEMS` in `features/onboarding2/home.js`), per
  course, for the content editor.
- The founder's decisions are listed at the end of `docs/onboarding2.md`.
