# Replay and coaching

Plan item B6: "After each game day, a timeline of your choices beside the careful carer's, tap any moment to see why."

After a key day of the realistic simulation (`sim2`), the end-of-day summary has a **Replay the day** card. The replay
screen puts the player's day beside the **careful carer's**: the same puppy, taken over at the same minute, meeting the
same seeded weather, visitors and surprises. Any moment can be chosen to see what happened, what the puppy was showing,
what the careful carer did and why, how the next 90 minutes went for each, and what to try next time, with a link to
the lesson.

## Switching it on

Flag `replay`, **off by default** (`core/flags.js` DEFAULTS, `www/config.js`). With it off nothing is fetched, nothing
is recorded and every screen is as before (`tests/replay.js` checks this). Remote config (`core/remote-flags.js`,
REMOTE_POLICY) may switch it off at any time, and on only together with `sim2`. It needs the simulation: with `sim2`
off, or the kitten course, there is nothing to replay.

- Locally: `replay: true` in `www/config.js` (`flags`).
- In tests: `TR_FLAGS='{"replay":true}'` runs any Playwright suite with it on (`tests/lib/ready.js`).

## How it works

`main.js` loads `features/replay/index.js` with `later(...)` only when the flag is on. It adds the wording
(`strings-replay.json`) and styles (`style.js`, injected as a `<style>`, so no stylesheet or `index.html` change),
registers the `simReplay` view and its clicks and keys, and, once the simulation has loaded, imports:

- `record.js`: pure (no DOM, clock or `Math.random`), imports only the engine, so it runs the same in Node.
- `view.js`: the screens.

### Recording (record.js)

Nothing extra runs while the day is played. The simulation already keeps the **day-start snapshot** (for rewinds and
"What if?") and the **day's commands** (`s.inputs`). At the end-of-day summary (or the planner, if the summary was
skipped), `buildDay()` plays the day twice from that snapshot, minute by minute:

- **You**: the recorded commands at the minutes they were given (as `replayFrom` does). The lane ends in exactly the
  state of the day that was played (the engine hash is checked in the Node test).
- **Careful carer**: `carerPolicy()` (spec 9.1) from the same snapshot, recording a reason for each command (after
  waking, after a meal, toilet signs, the gap since the last trip, bedtime, a night waking, early signs of worry,
  mouthing, a visitor, and so on). The engine's random draws are counter-based (`draw(seed, stream, a, b)`), so the
  carer meets the same events, and the same day gives the same lane on every run, in every browser and in Node.

When "End the day now" let the plan finish the day, the minute it took over is kept (`S.sim.planFromT`, set in
`simui/store.js`); the replay shades that part of your lane and says the plan did it.

The carer's lane is built first and trimmed on its own, so it never depends on what the player did.

### What is kept, and how big

`S.sim.replays`: the last **3** days (`KEEP_DAYS`), saved and synced with the rest of the progress. One day:

```
{ v, id: "<seed>:<day start minute>", keyDay, diff, t0, len, sm, ageW, plan,
  dict: { p: [pose ids], r: [room ids] },
  you:   { ev: [[dt, kind, detail, bodyLanguage]], smp: "..." },
  carer: { ev: [[dt, kind, detail, "", why]],      smp: "..." } }
```

- Events: `dt` minutes from the day's start; kind `a` command, `c` choice on a card, `x` accident, `o` wee or poo
  outside, `n` nap (with its length), `u` unsettled (warning ladder rung 3 or more, or crying, with its length),
  `l` alone, `s` toilet signs, `v` visitor. Your lane carries the puppy's body language at each event
  (`room|pose|rung|signals`), the carer's lane the reason.
- Samples: one every **10** simulated minutes, 4 characters each (room, pose, need band 0 to 2, calm band 0 to 2).
- Caps: at most **140 events** a lane (routine commands go first) and **14 000 characters** a day (`MAX_DAY_CHARS`; each
  lane gets a fixed half after a reserve for the header, and trims its own least telling events).

Measured: a key day is **about 7.5 to 10.5 KB** of JSON (Node test, six seeds: 9.2 to 10.7 KB; the browser test's three
key days: 9.4, 8.2 and 7.7 KB, 25 KB together). The most kept is 3 × 14 000 characters, about **42 KB**. Building a day
takes about 150 ms on a laptop, once, at the end of the day.

A kept day is read back with `readDay()`, which checks and cleans every field (a save may come from another device):
unknown kinds are dropped, text is limited to safe characters and lengths, times are clamped to the day.

### Moments, outcomes and the biggest three

- **Moments**: the two lanes' events, grouped where they fall within 10 minutes of the first one in the group.
- **Outcome** of a lane over the 90 minutes after a moment: accidents, wees and poos outside, minutes unsettled,
  minutes with a need urgent (from the samples). A score weighs them (an accident 30, a minute unsettled 1, a minute
  urgent 0.5, a success outside -5); the difference is yours minus the careful carer's.
- **Biggest three**: the moments where you and the careful carer did something different and the carer's next
  90 minutes went at least 5 points more smoothly, largest first, at least 90 minutes apart. Each is written as
  **what to try next time** ("Next time, take your puppy out just after a game."), never as a mark against the
  player; the note under the heading says real puppies keep everyone guessing. If there are none, it says the two
  days went much the same.
- **Tip at a moment**: a choice on a card that went another way ("Next time, try "…" on this card"), then telling off
  or pushing away (a calm response instead), then toilet signs that went unanswered, then the careful carer's main
  reason for what it did, or "let your puppy be" where the carer did nothing.
- **Lesson link**: each reason maps to a lesson tag (`view.js`, `LESSON`, using the tags of
  `content/en/sim/events.json` `lessonMap`; choices on cards use the option's own lesson). `simui/play.js`
  `lessonLink()` turns it into the adaptive "Why?" link to the exact card when the `adaptive` flag is on, or the
  existing lesson button otherwise.

## The screen

One h1 ("Replay of key day 1"), then:

1. **Three moments to try next time**, each with a Show button.
2. **Your day beside the careful carer's**: two lanes (You, Careful carer) on one time axis, with a mark for each
   command, toilet trip, meal, wee or poo outside, choice on a card, accident, toilet signs, nap, unsettled spell and
   time alone, and a strip under each lane (the top bar grows as a need builds, the lower bar as calm drops). Every
   kind of mark has its own shape as well as its colour, and **What the marks mean** names them in words. On a phone
   the day (960 px wide) scrolls sideways inside the timeline, with the lane names kept in view.
3. **At hh:mm**: what you did, what your puppy was showing (where, doing, the signs in words, and a note when it was
   worried), what the careful carer did and why (or the nearest thing it did within 30 minutes), the next 90 minutes
   for both as a table, and "Next time, try this" with the lesson link where the carer's next 90 minutes went better.
4. **The room through the day**: your puppy and the careful carer's at the chosen moment, in its room (day or night),
   drawn with the simulation's rig, or the animated puppy when `animatedPuppy` is on. Earlier moment, Later moment and
   Play through the day (a moment every 1.6 s). With reduced motion there is no Play: the rooms are stills and the
   buttons step through them.
5. **All moments**: a table with a row per moment (time, you, careful carer, Show); the chosen row is marked
   (`aria-current`).
6. Back to the day (or to the result).

The result screen offers every key day of the trial that is still kept; the summary of key day 2 or 3 offers the
earlier days too.

### Accessibility

- The two drawn lanes are one **slider** (`role="slider"`, `aria-valuetext` reads the moment: "07:41. You: …. Careful
  carer: …."). Arrow keys move one moment, Page Up and Page Down five, Home and End to the first and last. Focus stays
  on the slider; the detail, cursor, room and table follow. A tap or click picks the nearest moment.
- The drawing itself is `aria-hidden`; the **All moments** table is the screen-reader way through the same list, and
  its Show buttons move focus to the moment's heading.
- Marks are not told apart by colour alone (shapes and the key in words); colours come from the brand variables, so
  dark mode follows them.
- Works at 320 px: the page never scrolls sideways (only the timeline does, inside its own box), the two rooms stack.
- No timing: nothing on the screen moves by itself unless Play is pressed, and Play stops on its own at the end.

## Limits

- Key days of the quick trial only. The live trial is not replayed (its days are real days, and its record would be
  far bigger).
- The careful carer starts from your day's start, not from its own previous days: the comparison is about today's
  choices with today's puppy.
- Body language is recorded at your lane's events and every 10 minutes, not every minute; the room replay shows those
  stills.

## Tests

- `node --test tests/replay.test.mjs`: the player's lane equals the played day (engine hash); the careful carer's
  lane is deterministic, equals `runPolicy(carerPolicy())` and does not depend on the player's commands; another seed
  differs; sizes and caps; reading back hostile saves; moments, outcomes and the biggest three.
- `NODE_PATH=$(npm root -g) node tests/replay.js`: a day played on a fixed seed with known choices; flag off unchanged;
  both lanes aligned; the careful carer equal in two browsers and to Node's; keyboard; the table matches the slider;
  the biggest three; lesson and "Why?" links; the animated puppy on and off; reduced motion; 320 px light and dark;
  key days 2 and 3 and the result. It is also run with axe by `tests/a11y.js` (SUITES).

## Wording

`content/en/strings-replay.json`, with German and Welsh drafts (`content/de/`, `content/cy/`), draft like everything
else: German "umsichtige Betreuungsperson" (as in `strings-sim.json`), Welsh "gofalwr gofalus" and "adeg" for a moment
(as "adegau gofal" in the live trial). **Confirm** both with the native-speaker reviewers.
