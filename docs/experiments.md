# Experiments (A/B tests)

A small framework for comparing two or more versions of the same screen during the pilot, for example a first-run
headline or the order of the paywall's explainer, so wording and layout decisions rest on numbers instead of
guesswork. It is built to be inert: with the `experiments` flag off (the default) nothing loads and every screen
is exactly as before, and even with it on nothing changes until a reviewed `flags.json` starts an experiment.

Code:
- `www/js/app/core/experiment-points.js`: the registry of experiment points and the denylist.
- `www/js/app/features/experiments/points.js`: the points shipped in the app.
- `features/experiments/model.js`: the rules (validation, assignment, targeting, statistics, proposals). It is pure
  and tested in Node.
- `features/experiments/index.js`: the engine (flag-gated, loaded with `later(...)`).
- `www/js/admin/experiments.js`: the Experiments section in the admin console's Insights tab.
- `supabase/migrations/0029_experiments.sql`: the catalogue entry for `experiment_exposure` and
  `admin_experiment_results`.

Tests:
- `tests/experiments.test.mjs` (Node)
- `tests/experiments.js` (browser)
- `supabase/tests/experiments_check.sql`

## What may never be tested

An experiment may change wording, order or layout of things that do not affect anyone's safety, rights or money.
It may **never** change:

- the theory test, the hazard and reading parts, their questions, marking or pass marks;
- the certificate or what it says;
- safety, health, vet or emergency content;
- consent, privacy, legal or terms wording, or how a choice about data is asked;
- the prices people are actually charged, or anything in checkout or a purchase.

This is enforced in code, not only by review. A point whose id starts with a denied prefix is refused, and so is
one with a denied word as one of its parts (split at `.`, `_` and `-`):

- denied prefixes: `test.`, `theory.`, `hazards.`, `reading.`, `marking.`, `passmark.`, `certificate.`, `cert.`,
  `safety.`, `health.`, `vet.`, `emergency.`, `medical.`, `price.`, `prices.`, `pricing.`, `checkout.`,
  `purchase.`, `consent.`, `privacy.`, `legal.`, `terms.`;
- denied words: `test`, `exam`, `mark`, `score`, `certificate`, `safety`, `safe`, `health`, `vet`, `price`,
  `amount`, `charge`, `cost`, `consent`, `privacy`, `legal`, and others.

A refused point is not registered, always shows its control, and logs an error; `tests/experiments.test.mjs`
fails on it. A definition in `flags.json` naming such a point is ignored as `unknown_point`. Changing the denylist
needs the owner's review.

The existing **web price test** (`flags.priceTest`, `docs/payments.md`, "Web price test") is a separate,
older mechanism with its own Worker switch. It is not part of this framework and is not run from it.

Also never:

- test on people who have not agreed to usage statistics (below);
- run an experiment designed to make people buy, share or agree to more than they meant to (dark patterns), even
  inside an allowed point;
- target by anything but the course, the language and "new people only".

## Consent first

Only people who said **Yes** to usage statistics (`docs/analytics.md`) take part. Everyone else always sees the
control, the screen as it was: no variant is drawn for them, nothing is stored and nothing is sent.

Why consent first, rather than assigning everyone and only logging with consent:
- A variant is drawn from the analytics install id, which is part of usage statistics. Using it, or a new id
  made for the purpose, for people who declined would be tracking them under another name.
- Being put in a test group is itself processing for measurement. Showing someone a version picked for the
  experiment without telling the result to anyone would still treat them as a subject without their agreement.
- It keeps the rule simple and testable: no consent means the app is exactly the shipped default.

The cost is a biased sample, because only people who agree take part. Results describe people who agree to
statistics, and that is fine for wording decisions.

A known limit follows from this. New people are asked about statistics on the Road after the first run, so a
first-run experiment (`onboarding.intro`) only reaches people who already agreed: for example on a reinstall
with the record kept, or on "replay the first run". Plan its sample accordingly, or test wording that is seen
after the question.

When consent is withdrawn (Me, usage statistics, **Stop**), the phone's record of draws (`trialrun.experiments.v1`)
is deleted at once and the control comes back. With the first-party store, withdrawal deletes that install's
events, exposures included (`analytics_forget`).

## How it works

1. **Points in code.** A point is declared with every variant it can show:
   ```js
   export const INTRO_POINT = experimentPoint("onboarding.intro", { control: "", b: "intro_b" },
     { about: "First-run headline and line", courses: ["puppy"] });
   ```
   and read where it is drawn with `INTRO_POINT.value()`. `value()` gives the control's value unless the engine has
   put this person in another variant. A point has 2 to 4 variants, one of which is `control`.
2. **Definitions in `www/flags.json`**, under `experiments` (a list, empty by default). The file can only say
   which shipped variant to show and to whom. It can never bring text, HTML, an address or a number into the app,
   because a variant's value always comes from code.
3. **Validation in the app.** Each definition is checked strictly when the app starts (`checkExperiment` in
   `model.js`). Any problem makes the app ignore that experiment and log its reason with `console.info`, for
   example:
   - an unknown key;
   - weights that are not whole numbers from 1 to 99, or do not add up to 100;
   - no control;
   - a variant or point not in the code;
   - a metric not in the analytics catalogue;
   - bad dates, or a run longer than 120 days;
   - a second running experiment on the same point at overlapping dates.

   A list that is not a list, or longer than 20 entries, is ignored whole.
4. **Assignment.** For a running experiment, the person's variant comes from a hash of the experiment id and the
   analytics install id (cyrb53, spread over the weights). The same install always gets the same variant, and
   different experiments split independently. The draw is kept on the phone (`trialrun.experiments.v1`, with the
   install id it belongs to) so it stays the same even if the weights change later. Targeting is checked at the
   first draw only:
   - `course`: `puppy`, `kitten` or `rescue`;
   - `locale`: `en`, `de` or `cy`;
   - `newUsersOnly`: the first run started on or after the experiment's start day.

   Someone outside the targeting sees the control and is not counted.
5. **Exposure.** The first time a point is drawn on screen for a person in an experiment, the app sends
   `experiment_exposure` with `{experiment, variant}` and nothing else besides the usual context (species,
   place, language). It is sent once per experiment per install, the control group included, so the groups
   compare. It is in the catalogue (`features/analytics/catalogue.js`, `docs/analytics.md`, 0029).
6. **Flags.** `experiments` is off in `core/flags.js` and `config.js`. In `REMOTE_POLICY` it is an off-only switch:
   `flags.json` can switch the whole framework off in an emergency, never on. Experiment definitions only take
   effect where a release has switched the flag on. The engine reads the copy of `flags.json` the app keeps from
   its last fetch, so a change reaches people at a start after the site deploys, like the other remote switches
   (`docs/release.md`, "Remote switches").

## Definition format

```json
{
  "about": "...",
  "flags": {},
  "experiments": [
    {
      "id": "intro-headline-1",
      "status": "running",
      "point": "onboarding.intro",
      "variants": [{ "id": "control", "weight": 50 }, { "id": "b", "weight": 50 }],
      "targeting": { "course": ["puppy"], "locale": ["en"], "newUsersOnly": true },
      "start": "2027-01-11",
      "end": "2027-02-07",
      "metric": "onboarding_done"
    }
  ]
}
```

- `id`: lower case, digits and dashes, 3 to 40 characters.
- `status`:
  - `draft` (runs for nobody);
  - `running` (runs between `start` and `end`, UTC days, both included);
  - `stopped` (runs for nobody; results stay visible).
- `targeting`: optional; leave out a key to include everyone.
- `metric`: the primary metric, an event from the catalogue other than `experiment_exposure`. Decide it before
  starting.

## Shipped points

| Point | Variants | Where | Notes |
|---|---|---|---|
| `onboarding.intro` | `control` (the headline and line as they were), `b` ("First, give your puppy a name" and a shorter line, `strings-experiments.json`) | First run, name step | Puppy course only: the kitten and rescue overlays reword the control. German and Welsh `b` wording are drafts for native review. The name step is the earlier first run's: with `onboarding2` on (as shipped since December 2026) the first screen is Meet, the point is not shown and no exposure is sent, so an experiment on it collects nothing unless `onboarding2: false` (`tests/experiments.js` 2b). |
| `paywall.explainer` | `control` (`free_last`: "Always free" below the passes, as it was), `b` (`free_first`: "Always free" above the passes) | The paywall, web, without a pass | Presentation only: the same passes at the same prices in both (`tests/experiments.js` checks). |

No experiment is running in the shipped `flags.json`.

## Running one

1. Admin console, **Insights**, **Experiments** (admin only, with the flag on). Use the **proposal builder**:
   choose the point, the variant weights, the targeting, the dates and the primary metric. Use the sample-size
   hint (below) to choose the dates.
2. **Check the proposal**. It is validated with the app's own rules. Read the diff from the live file and
   **Download flags.json**. The builder keeps every other entry of the live file.
3. Commit it as `www/flags.json` through a reviewed pull request, exactly as for a feature switch
   (`docs/operations.md`, section 7). The console never writes anything.
4. To stop one early, use **Change or stop…** on its row, which proposes it as `stopped`, and commit that the same
   way. To end the whole framework at once, set `"experiments": false` under `flags` in `flags.json`.

## How many people, and when to stop

Small samples give noisy answers, and checking the results every day until one looks good ("peeking") finds
differences that are not there.

- **Decide the sample size before starting.** The builder shows the number per group needed to detect a
  change from one rate to another with 95% confidence and 80% power (two-sided). For example, 50% to 60% needs
  385 per group, and 20% to 25% needs 1,091. A pilot of a few hundred people can only detect large differences;
  if the needed number is out of reach, do not run it.
- **Decide the dates and the primary metric before starting**, and do not change them while it runs.
- **Stop at the planned end**, not when the result looks good. Stop early only for harm: complaints, a broken
  screen, or a clear drop in something that matters, such as the test pass rate. Never stop early because one
  variant "is winning".
- **One primary metric.** Other numbers are for interest only.
- The console marks any group under 200 exposed or 20 converted as too small to mean much. It always shows a
  warning about small samples and peeking.

## Reading the results

The Experiments section counts, per variant, from the first-party store (`admin_experiment_results`, 0029):
- the installs exposed;
- of those, the installs that sent the primary metric event on or after the day they were exposed, up to the end
  date (or today).

Installs that were exposed to more than one variant are left out and counted. The two-proportion z-test compares
each variant with the control. It shows:
- the difference in points;
- a 95% interval;
- z and p.

A p under 0.05 at the planned sample size is evidence of a difference, not proof, and it says nothing about
whether the difference matters.

Caveats:
- Only the UTC date is stored, so an event earlier on the exposure day can count.
- With PostHog alone (no first-party store) the console has no data and says so; analyse in PostHog with the same
  rules.
- A conversion is any later event of that name by the install, not necessarily caused by the screen.

## Adding a point

1. Pick a place that is not on the "never" list. Name the point `area.thing`, for example `road.next_label`.
   Avoid the denied words.
2. Declare it in `features/experiments/points.js` (the only file that declares points) with a `control` that
   leaves the screen exactly as it is, and up to three other variants. Wording goes in `strings-experiments.json`
   in English, German and Welsh, with the same keys.
3. Read it where the screen is drawn with `POINT.value()`. Keep the control path identical to the old code.
4. Add checks to `tests/experiments.js`: the control is unchanged, the variant shows, and anything that must not
   change stays the same.
5. A new point is a code change and ships in a release. Only then can `flags.json` start an experiment on it.

## Legal review

How people are told about experiments (privacy notice wording, the usage-statistics question) is item P56 in
`docs/legal-review-list.md`.
