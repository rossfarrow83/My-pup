# Offline-first households

Each phone keeps working offline in a shared live trial (`docs/live-households.md`) and merges cleanly when it is back
online. Behind the `offlineHouseholds` flag, **off** by default, and it only does anything with `liveHouseholds` on
too (and accounts, and a household).

## What it does

- **Carry on offline.** Answering a moment works as before (the phone answers at once and queues it). Changing the rota
  now works offline too: the change shows on this phone at once, and its reminders follow, until the server answers.
- **The queue** is the one live households already keep on the phone (`trialrun.live.v1`): each action has its own id
  (the idempotency key, unique per trial) and the time it was done. It survives a reload and is sent in order.
- **Replay.** When the phone is back, the queue is sent through `live_replay()` (0032) with the phone's clock at
  sending, before the phone catches up on what others did, so the server settles conflicts on its own clock.
- **On screen:**
  - a banner between the top bar and the screen while offline ("You are offline. Carry on: ..."), with "N actions
    waiting to sync";
  - "Back online: sharing N actions..." while they go, then "Synced. The N things you did offline are now shared"
    for 10 seconds;
  - "What happened to your changes": a plain note whenever something done here did not stand (see below). Notes stay
    on the phone until "Got it" (or "Clear all").
  The banner's text is a polite live region, so screen readers hear it change. In the "who did what" list, a second
  answer shows as "Ben: Lunch too (counted once)".
- **Never lost silently.** Every queued action ends in one of: shared; shared but someone else's counted ("also
  done"); shared but superseded; refused by the server for good (with its reason, for example the window had closed);
  or cleared because the trial ended or was replaced (counted in a note). A network error keeps it queued.

## The rules

They are in `www/js/app/features/offline/merge.js` (pure, with the node tests) and in `live_replay()` in
`supabase/migrations/0032_offline_households.sql`, which applies them one action at a time.

1. **Time.** An action's time is moved onto the server's clock: the phone sends its clock with the action, and a phone
   more than 5 seconds out is corrected by the difference. Never later than the server's now; kept to the millisecond.
   Equal times are ordered by the action id, so no two actions are ever "at the same time".
2. **Moments** (two phones both feed the puppy in the same hour): both are recorded; the effect is counted once, for
   the earliest. A later answer is logged as `moment_also` and changes nothing else. An earlier one that arrives late
   (its phone was offline) takes the moment over: the credit moves to its person on every phone. Answers outside the
   moment's window (2 minutes' grace either side) are refused.
3. **Duty hand-overs** (the rota): every change is recorded. They are replayed in time order from the rota the trial
   started with. A change stands if, at that point, its person was allowed to make it (the household owner, whoever
   started the trial, or whoever held that part just before it). The last change that stands decides who is on duty.
   A change that does not stand is logged as `cover_superseded`. An accepted swap request hands the part over at the
   time it was accepted. Example: Ben holds the evening. Offline, Ada (the owner) gives it to Cy at 12:01; Ben, also
   offline, gives it to Ada at 12:03. By 12:03 it was Cy's, so Cy is on duty, whichever phone reconnects first.
4. **Idempotent.** An action id already in the log returns `duplicate` with what became of it, and changes nothing.
5. Swap requests, answers and ending the trial go through `live_act()` as before (with the corrected time).

What the phone is told:

| Server answer | Note |
|---|---|
| `already_done` (after waiting offline) | "Lunch: Ada had already done it, at 12:01. It counts once, for Ada. What you did is in the household's record too." |
| A later row takes a moment over | "Lunch: Ada did it first, at 12:01, while their phone was offline. It counts once, for Ada. ..." |
| `superseded` | "Night: your change (to Ada) did not stand. Ada had already changed it, at 17:00, so Cy is on duty." |
| A later row undoes an applied rota change | "Evening: your change (to Ada) was undone. Ada had changed it earlier, at 12:01, while offline, so Cy is on duty." |
| Refused for good | "{what}: not shared. {the reason from strings-live.json}" |
| Cleared unsent | "2 things you did offline could not be shared, because the shared trial had ended." |

The property tests (`tests/offline-households.test.mjs`) generate random households (300 by default, `OH_SEEDS`),
replay each set of actions in 12 orders, with random copies sent again, interleaving two phones' queues, and check that
the server's final state (who holds each part, who each moment counts for, what was recorded and refused) is always the
one `merge()` gives for the whole set. They fail if either rule is changed to "first to arrive wins".

## Flag behaviour

- **Off** (the default): `features/offline/` and `strings-offline.json` are never fetched; the hooks in
  `features/live/sync.js` (`lhExt`) stay empty and every line that uses them is skipped, so live households behave
  exactly as before (`live_act()`, the rota locked while offline, no banner). `tests/offline-households.js` part 1.
- **On without `liveHouseholds`**: nothing is fetched either.
- **Remote switches** (`core/remote-flags.js`): it can be switched **off** remotely, never on (the server needs 0032).
- Phones with and without the flag can share a trial. Phones without it keep using `live_act()` (first to arrive wins
  for them) and skip the two new kinds of log row (not shown in their "who did what"); a `cover` row from
  `live_replay()` names who holds the part after it, so they still end with the server's rota.

## Owner steps

1. Run `supabase/migrations/0032_offline_households.sql` in the Supabase SQL editor, after 0011 and 0022. It adds two
   kinds of log row, two columns on `live_trials` (`cover_start`, `fold_from_seq`; running trials start their rota
   from where it stands at that moment), and `live_replay()`, callable by signed-in people only.
2. Check it on a preview with two accounts in one household: share a live trial, put both phones in aeroplane mode,
   answer the same moment on both and change the same part of the rota, reconnect one then the other.
3. `www/config.js`: `flags.offlineHouseholds = true` (with `liveHouseholds`). Run `npm run sw` if `www/` changed.
4. Before launch: the legal items P75 and P76, and the German and Welsh wording reviews below.

## Privacy

Nothing new about people is stored on the server: the new rows are actions people took, like the others, and go with
the trial (0011's retention, export and deletion cover them; `live_export_for` includes them). The phone's clock at
sending is used once and not stored. On the phone, `trialrun.offline.v1` keeps the notes (first names, parts of the
day, times) until dismissed, and the last 100 actions this phone sent in the current trial, to recognise one that is
later undone. Nothing is sent to analytics. The service worker never caches the server's answers (it leaves every
other origin to the network; `docs/security-review.md`, finding 21; checked in the node tests).

## Tests

- `node --test tests/offline-households.test.mjs`: the clock, both conflict examples in both orders, the property
  checks, what the phone makes of each answer, catching up, `TRCloud.liveReplay`, the service worker.
- `node tests/offline-households.js`: two phones (two browser contexts) with `context.setOffline` and a stand-in server
  that uses `serverStep()`: flag off; offline banner, waiting count, the queue in storage, "Synced"; lunch and the
  evening rota with Ben reconnecting first, dinner and the night with Ada first, the same end either way; the notes;
  a trial ended while offline; keyboard, focus, 320 px, reduced motion. Run under `tests/a11y.js` (axe, light and dark,
  320 and 1280 px).
- `supabase/tests/offline_households_check.sql` (run by `supabase/tests/run.sh`): grants, strangers, the clock, both
  conflicts in both orders, duplicates, live_act unchanged, row-level security, export, after the end.

## Needs review

- **Wording:** `strings-offline.json` in German and Welsh are drafts and need native speakers (`docs/i18n/`).
- **Legal:** P75 (members see each other's offline actions and the ones that did not count), P76 (device storage).
- **Product:** the rules favour the earliest answer for a moment and the owner's earlier rota change. If the household
  would rather "last change wins" for the rota regardless of who held it, change `foldCover` and `live_cover_fold`
  together (the property tests check they agree).
- Not done: rota changes are the only thing applied optimistically besides moments; swap requests and answers made
  offline are queued and may be refused when the request has gone (the note says so).
