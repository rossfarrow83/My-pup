# First-time user ideas (December 2026 sweep)

A sweep of Trial Run as it ships (`www/config.js` flags), played as new users at 390x844 and 1280x800, light and dark,
English with a quick pass in German and Welsh: a new puppy owner's first minute, first care action, Road, first lesson,
first game, the theory test and Me; the kitten and rescue courses from the course choice (cats and rescue flags on);
a returning user; someone who refuses sounds and uses reduced motion; and keyboard only.

The small, clear problems were fixed on `feat/firstrun` and are pinned by `tests/firstrun.js` (screens in
`tests/shots/firstrun-*.png`):

| Before | After |
|---|---|
| After the first wee, "Save your puppy" was below the fold (390x844 and 1280x800) | the "Nice." card scrolls fully into view, focus on its heading |
| The puppy covered the "Bowl" label in the first-run room (worst in Welsh, "Powlen", and at 320 px) | Bowl at 16 %, puppy waits at 45 %: clear of the label and the door at 320 and 390 px |
| "Try it" sorting cards: Check and Next greyed out with no reason | "Answer every one, then Check. Answered: 1 of 5." tied to the button |
| The shortlist did not say a breed must be chosen, so the Road's Next step stayed "Breed matcher" | "Choose one to try in the trial. That finishes this step on the road." |
| Tapping Play on "Catch the sit" or "A short walk" from the Puppy tab replaced the Puppy tab until the game was played | "Not now" back to the Puppy tab, focus on that game's Play button (not during a running trial) |
| Choosing the kitten or rescue course, or another language, reloaded with focus at the top of the page | focus on the new screen's heading, or back on the language menu |
| The language menu said "Welsh" in browsers without Welsh data | English, Deutsch, Cymraeg, always |
| "2 min" / "5 min" wrapped onto two lines at 390 px; the speed note touched its buttons | one line; 6 px gap |

## Bigger ideas, most useful first

Screenshot names are from the sweep's folder (not kept in git); rerun the steps above to see them.

1. **Announce the next question.** In the breed matcher and the theory test, answering keeps focus on the option in
   the same place of the next question, so a screen reader user hears an answer, not the new question. Move focus to
   the question, or announce it. (`j1e-ph-light-18-theory-answered.png`, `j6-01-match-result.png`)
2. **Me is 7,200 px tall for a brand-new user** (about 20 cards at 390 px), with volume sliders shown while sound is
   off. The `meGroups` sections are built; switching them on would shorten it most.
   (`j1e-ph-light-20-me-full.png`, `me-cols.png`)
3. **"Lesson complete" points to the next unfinished lesson, not the Road's next step.** After lesson 3 it offers
   lesson 4 while the Road's Next step is the dodgy advert exercise. Make "Next step: ..." the first button.
   (`j1c-ph-light-13-lesson-done.png`)
4. **The Puppy tab explains locked tricks in skill-medal jargon** ("Sit: bronze in Play and training · Down: silver
   in ...") before a new user has met skills or medals. Say "Tricks unlock as you learn" and put the detail on the
   Skill board. (`j1b-ph-light-08-puppy-tab.png`, `rescue-montage.png`)
5. **The theory test has no on-screen way out** except the tab bar. A "Leave the test" that says what is kept would
   help nervous users. (`j1e-ph-light-17-theory-q1.png`)
6. **First toast and Next step use different words**: "Next: choose your dog." against "Next step: Breed matcher";
   in German the toast takes four lines over the Road's stop labels. (`j1-ph-light-06b-road-full.png`,
   `de-montage.png`)
7. **The Learn tab's progress bar has no visible count** (only screen readers get "0 of 12 lessons done").
   (`j1b-ph-light-09-learn.png`)
8. **The first-run room on a laptop is mostly empty wall** (230 px tall, the puppy in the bottom third).
   (`j1-desk-light-05-yay.png`)
9. **"Pick a look": a two-line label** ("Black and white, folded ears") pushes its puppy higher than the others.
   (`j1-ph-light-02-look.png`)
10. **Content to check with the reviewers, not changed here:** lesson 1 "Is now the right time?" is listed under the
    "Play and training" skill on the Learn tab; the rescue Road's first stop "Is a rescue dog right for you" has no
    question mark; the simulation's room buttons are lower case ("kitchen", "living room") where the first-run room
    says "Garden door". (`j1b-ph-light-09-learn.png`, `rescue-road-cols.png`, `j7-ph-02.png`)
11. **"No time limit" and "No limit" still wrap** at 390 px in four-way speed and session choices; a shorter label
    ("Untimed") would keep the row even. (`fix-montage.png`)

Nothing here changes scores, game rules, prices or lesson facts.
