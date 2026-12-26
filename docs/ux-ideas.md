# First-time user ideas (December 2026 sweep)

A sweep of Pawprentice as it ships (`www/config.js` flags), played as new users at 390x844 and 1280x800, light and dark,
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

Ideas 1 to 9 and 11 were built on `feat/ux2` (no flag: wording and layout of shipped screens; `meGroups`, already
built, now ships on and can still be switched off remotely). Each is pinned by `tests/ux2.js` in English, German and
Welsh where the wording changed, at 320, 390 and 1280 px, light and dark, with axe (screens in `tests/shots/ux2-*.png`).
Each item below ends with **After:** what it does now. Idea 10 is for the content reviewers and is unchanged.

**Rechecked on `feat/ux3` (22 December 2026):** ideas 1 to 9 and 11 are all still in place in the app as described
below (the strings are in en/de/cy, and `tests/ux2.js` passes with no axe findings), so nothing was left to build. Idea
10 stays as it is: lesson 1's skill is content for the owner and editor, not a UI change.

1. **Announce the next question.** In the breed matcher and the theory test, answering keeps focus on the option in
   the same place of the next question, so a screen reader user hears an answer, not the new question. Move focus to
   the question, or announce it. (`j1e-ph-light-18-theory-answered.png`, `j6-01-match-result.png`)
   **After:** focus moves to the next question's heading (described by "Question 2 of 7") in the breed matcher, the theory test and practice; after the matcher's last answer, to the shortlist's heading.
2. **Me is 7,200 px tall for a brand-new user** (about 20 cards at 390 px), with volume sliders shown while sound is
   off. The `meGroups` sections are built; switching them on would shorten it most.
   (`j1e-ph-light-20-me-full.png`, `me-cols.png`)
   **After:** `meGroups` ships on (remote switch off only): Me for a new user is about 2,500 px at 390 px as it opens; with sound off the volume sliders are hidden, with a line saying to turn sound on.
3. **"Lesson complete" points to the next unfinished lesson, not the Road's next step.** After lesson 3 it offers
   lesson 4 while the Road's Next step is the dodgy advert exercise. Make "Next step: ..." the first button.
   (`j1c-ph-light-13-lesson-done.png`)
   **After:** "Next step: <the Road's next step>" is the first button (after lesson 3: "Spot the dodgy advert"), the next lesson second, once only when they are the same; "3 of 12 lessons finished" counts the course's own lessons.
4. **The Puppy tab explains locked tricks in skill-medal jargon** ("Sit: bronze in Play and training · Down: silver
   in ...") before a new user has met skills or medals. Say "Tricks unlock as you learn" and put the detail on the
   Skill board. (`j1b-ph-light-08-puppy-tab.png`, `rescue-montage.png`)
   **After:** the Puppy (and Kitten) tab says "Tricks unlock as you learn" with a "What unlocks each trick" button; the Skill board on Me lists "Tricks still to unlock: Sit: bronze in Play and training · ...".
5. **The theory test has no on-screen way out** except the tab bar. A "Leave the test" that says what is kept would
   help nervous users. (`j1e-ph-light-17-theory-q1.png`)
   **After:** "Leave the test" under the theory questions asks first ("This attempt is not marked and its answers are not kept. Your earlier results, your lessons and your practice stay as they are."); leaving puts the theory part back as it was before the attempt, with no score or points; "Keep going" returns to the same question.
6. **First toast and Next step use different words**: "Next: choose your dog." against "Next step: Breed matcher";
   in German the toast takes four lines over the Road's stop labels. (`j1-ph-light-06b-road-full.png`,
   `de-montage.png`)
   **After:** "Saved on this phone. Next step: Breed matcher." (the Road's own label); German "Gespeichert. Nächster Schritt: Rassen-Check.", one line at 390 px, clear of the stop titles; toasts now use the screen's width (they were held to half of it).
7. **The Learn tab's progress bar has no visible count** (only screen readers get "0 of 12 lessons done").
   (`j1b-ph-light-09-learn.png`)
   **After:** "0 of 12 lessons done" shown above the bar (the bar itself hidden from screen readers); the total is the course's own (the kitten course counts its lessons).
8. **The first-run room on a laptop is mostly empty wall** (230 px tall, the puppy in the bottom third).
   (`j1-desk-light-05-yay.png`)
   **After:** the room is 180 px tall (192 on a laptop, was 230) with a window on the wall and the puppy 130 px wide on a laptop (wall above the puppy 43 % of the room on a laptop, 47 % on a phone, was 59 %); the puppy still waits at 46 %, clear of the Bowl label and the door at 320, 390 and 1280 px.
9. **"Pick a look": a two-line label** ("Black and white, folded ears") pushes its puppy higher than the others.
   (`j1-ph-light-02-look.png`)
   **After:** each puppy sits at the top of its button, so all puppies in a row line up whatever their labels wrap to.
10. **Content to check with the reviewers, not changed here:** lesson 1 "Is now the right time?" is listed under the
    "Play and training" skill on the Learn tab; the rescue Road's first stop "Is a rescue dog right for you" has no
    question mark; the simulation's room buttons are lower case ("kitchen", "living room") where the first-run room
    says "Garden door". (`j1b-ph-light-09-learn.png`, `rescue-road-cols.png`, `j7-ph-02.png`)
    **After (consistency pass, `docs/content-consistency.md`):** the rescue stop ends with "?" (German and Welsh too);
    the room buttons say "Kitchen", "Living room" (sentence case, lowered inside a sentence); lesson 1's skill is left
    for the owner and editor (R1 there). The content lint now fails on both old problems.
11. **"No time limit" and "No limit" still wrap** at 390 px in four-way speed and session choices; a shorter label
    ("Untimed") would keep the row even. (`fix-montage.png`)
    **After:** "Untimed" (German "Ohne Uhr", Welsh "Heb gloc") in the speed and session rows; each label stays on one line and the four buttons share one row at 390 px (German speed buttons a little smaller).

Nothing here changes scores, game rules, prices or lesson facts.
