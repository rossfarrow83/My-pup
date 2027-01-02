# Store polish: screenshots, the rating prompt, deep links, icons and splash screens (C6)

Everything here gets the App Store and Google Play submissions ready without the final name or logo. The brand stays
the placeholder in `www/brand.json` (name, colours, the L-plate mark): every script reads it, so a rebrand is a re-run.

| Piece | Switch | Where |
|---|---|---|
| Store screenshots | a script you run on your own computer (no CI job) | `scripts/store-screenshots.mjs`, `scripts/store/screenshots.json`, `www/content/{en,de,cy}/store-captions.json` |
| The stores' rating prompt | `flags.ratingPrompt` (off) | `www/js/app/features/polish/rating.js`, `rating-rules.js` (pure) |
| One router for links and notification taps | `flags.deepLinks` (off), with `appLinks` and `nativePush` | `www/js/app/features/polish/deeplinks.js`, `linkmap.js` (pure) |
| App link files (`apple-app-site-association`, `assetlinks.json`) | published only with real values | `scripts/app-links.mjs`, `deploy/app-links.json`, `.github/workflows/pages.yml` |
| Icons and splash screens | a script | `scripts/app-icons.mjs` |
| Tests | | `tests/store-polish.js` |

Both flags are off in `core/flags.js` and `config.js`, and the remote switches (`core/remote-flags.js`) can only turn
them off. With both off, no module under `features/polish/` is fetched, nothing is stored, and links and notification
taps go through `features/store/links.js` and `features/notify/index.js` exactly as before (`tests/store-polish.js`
section 1 checks this, with a native build, a review plugin and a certificate just earned).

## 1. Store screenshots

```sh
NODE_PATH=$(npm root -g) node scripts/store-screenshots.mjs                  # default devices, English
NODE_PATH=$(npm root -g) node scripts/store-screenshots.mjs --locale en,de,cy --captions
NODE_PATH=$(npm root -g) node scripts/store-screenshots.mjs --list           # devices and screens
```

The script serves `www/` itself, blocks every other address and puts the **App Review demo account's progress** on
the phone before the app starts (the same state `review_demo_reset()` in `supabase/migrations/0009_store.sql` sets:
Alex, a Labrador puppy called Biscuit, lessons 1 to 4 done; the test checks they agree), with the app's own marks for
first-run tips already seen (`"seen"` in `screenshots.json`: the first-session tips and new-tab dots, `S.ob2.tips` and
`S.ob2.tabs`, and the puppy game's coaching lines, `S.sim.coach`), as for someone who has used the app a while, so no
picture shows a tip with its "Got it" button. The script fails if a tip still shows on any screen (add the new tip's
mark to `"seen"`). No sign-in and no network.
It captures the Road, Learn, the realistic puppy game (the Puppy tab's Practice week, its first key day played to just after noon with the puppy and the action bar on screen and every room button on screen and clear of the action bar, which sticks to the bottom and would otherwise draw over them (the script fails if it covers one), in a phone of its own: `"play": "simMidDay"`), the Test and Me (the same five on every device: the tablets as tablets, without mobile emulation, in the tablet layout, which the script checks) in light mode with reduced motion, then checks each file is
exactly the store size with no alpha channel. Output: `store-screenshots/<locale>/<device>/NN-<screen>.png`
(gitignored). Options: `--device iphone-6.9,android-phone` or `--device all`, `--screens road,me`, `--format jpeg`,
`--out <folder>`, `--check-captions` (only checks that every caption fits; below).

**Google Play feature graphic** (1024 x 500 PNG, no alpha): `NODE_PATH=$(npm root -g) node scripts/feature-graphic.mjs`
draws the mark, the name and the tagline from `www/brand.json` and the website's puppy (`www/site/img/puppy.svg`) on the
brand green, with no other words, into `store-screenshots/en/feature-graphic/feature-graphic.png`; `--check <file>`
checks a picture's size and alpha. English only for now (`docs/store-review.md` item 11).

**Sizes** (portrait, `scripts/store/screenshots.json`; checked December 2026, check again before each submission):

| Device id | Pixels | Store rule (source) |
|---|---|---|
| `iphone-6.9` (default) | 1320 x 2868 | iPhone with Dynamic Island, large display; also 1290 x 2796 or 1260 x 2736. Used, scaled, for smaller iPhones when given. [Apple: Screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications) |
| `iphone-6.3` (default) | 1206 x 2622 | Apple's page lists "at least one screenshot for iPhone with Dynamic Island (medium display)" under required sizes; also 1179 x 2556. Same source. |
| `iphone-6.5` | 1284 x 2778 | iPhone with Face ID, large display: "required if app runs on iPhone and screenshots for iPhone with Dynamic Island (large display) aren't provided". Same source. |
| `ipad-13` (default) | 2064 x 2752 | Needed: the app runs on iPad from version 1 (`docs/store-review.md` item 5, approved 29 December 2026). Taken with the flags as they ship: `wideLayouts` is on, so these show the iPad layout (`docs/devices.md`). Same source. |
| `android-phone` (default) | 1080 x 1920 | Google Play phone screenshots: PNG or JPEG without alpha, each side 320 to 3840 px, the long side at most twice the short side, at least 2 (4 at 1080 px or more recommended). **Check against current store rules**: Google's help page ("Add preview assets to showcase your app") could not be fetched from this environment, so this row comes from secondary sources and the limits are also enforced by the test as config, not as fact. |
| `android-tablet-10` (default) | 1620 x 2880 | Google Play "large screens" (tablets and Chromebooks), optional for the listing: at least 4 screenshots, 9:16 in portrait, "between 1,080 and 7,680px" (Google Play Console Help, "Add preview assets to showcase your app", read 29 December 2026; it does not say whether the limit is per side or the longer side: both sides are within it). Taken at 810 x 1440 CSS pixels, near a 10-inch Android tablet's 800 dp in portrait, so the app shows its tablet layout (`wideLayouts`). [Google Play: preview assets](https://support.google.com/googleplay/android-developer/answer/9866151) |

Apple accepts PNG or JPEG with no transparency, up to 10 per size. Both stores reject alpha; the script checks it.

**Captions.** `--captions` draws a band above each screen (20% of the height, the brand's green, the display font) with
the screen's line from `www/content/<locale>/store-captions.json`. These are **drafts**: they describe what the app
does, with no rankings ("#1"), ratings, awards, numbers of users, prices, "free" or health claims (the test refuses
those words). They are in the content review plan under `app` with the **legal** reviewer (advertising claims), and the
German and Welsh need a native speaker (`docs/i18n/`). The final listing text lives in the business repo. Each caption
must fit the band in three lines: at most `captionMax` (65) characters, in every language. `--captions` refuses a longer
one before taking anything, every picture is checked for a fourth line, and `--check-captions` checks them all without
a browser (`tests/store-polish.js` runs it).

The screenshots show the name and mark in `brand.json` (Pawprentice since the rebrand): take them again after any
visible change, and with the store build's flags (`payments` on shows locks on paid items).

## 2. The stores' rating prompt (`ratingPrompt`)

**What it does.** In the iOS and Android apps, after a positive moment, the app asks the operating system for the
store's **own** rating prompt and draws nothing itself. On the website, where there is no store prompt, it does nothing.

**Store rules it follows** (read December 2026; they change, so check again: LEGAL P109):
- Apple, App Store Review Guideline 5.6.1: "Use the provided API to prompt users to review your app ... we will
  disallow custom review prompts." Apple shows the system prompt at most three times in 365 days per app, whatever
  the app asks. Guideline 3.2.2(x): apps must not force people to rate or review to use the app. The Section 3
  introduction warns against "filtered" feedback.
  [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- Google Play In-App Review: "Your app shouldn't ask the user any questions before or while presenting the rating
  button or card, including questions about their opinion (such as 'Do you like the app?') or predictive questions
  (such as 'Would you rate this app 5 stars')"; no call-to-action button that triggers the API; don't prompt
  excessively; Play enforces its own quota.
  [Google Play In-App Review API](https://developer.android.com/guide/playcore/in-app-review)

So there is **no "Are you happy?" gate**: nobody is sorted by how they feel. The moment is chosen by what just happened
in the app, the same for everyone.

**Timing rules** (`rating-rules.js`):
- Moments: the certificate earned, the test passed, or a simulation trial ending with the puppy's welfare "as good as a
  careful carer". Each counts only as a change seen while the app is open (something already true at start-up does
  not count), and the prompt is asked for 1.5 seconds later, after the screen that celebrates it.
- Never on the first run: from the second launch, and never in a session where the first run happened.
- Never in a session with an error (an uncaught error or rejected promise, or content that failed to load).
- Never while a trial is under way (the hour-by-hour trial running, a simulation key day in play, a kitten trial).
- Never offline.
- At most once in 120 days and at most 3 times in any 365 days (Apple's own limit applies on top).
- Counted when asked for: neither store tells the app whether the prompt was shown or what was chosen.

**On the phone only.** `trialrun.rating.v1` holds the launch count, the first start and the times the prompt was asked
for. Nothing is sent anywhere and there is no analytics event.

**The adapter.** No in-app review plugin is a dependency, and this build adds no native dependency. `ratingAdapter()`
uses a plugin only if the native build registered one: `@capacitor-community/in-app-review` (plugin `InAppReview`,
version 8 for Capacitor 8) or `@capawesome/capacitor-app-review` (plugin `AppReview`). Both call Apple's
`requestReview` and Google's In-App Review API. Without either, the adapter is `null` and nothing is ever asked.

## 3. One router for links and notification taps (`deepLinks`)

`features/polish/linkmap.js` is the single map from an outside address to a place in the app. Everything is a route:
a screen (`me`), a link route (`partner=CODE`, `invite=CODE`, `take=...`) or the certificate check
(`verify.html?code=CODE`).

- **Links** (universal links, App Links; with `appLinks` on): https addresses on the site's hosts (`brand.json`
  `siteUrl`, `config.js` `appLinkHosts`) open the invitation, hand-over and certificate links as before, and also the
  screens in `LINK_VIEWS` (road, trial, learn, test, me, pass, practise, thisweek, checkin, companion, lifecycle,
  notify; `#home` is the Road). Anything else, other hosts, `http:` and sign-in links (`#access_token=...`) are
  ignored. A link that arrives twice within 3 seconds (launch address and `appUrlOpen`) is followed once. With
  `deepLinks` on, `features/store/links.js` stands down and this module listens instead, so there is one listener.
- **Notification taps** (with `nativePush` on): `notify/index.js` and `notify/push.js` call
  `notifyExt.routeTo(notifyExt.routeOf(data) || "trial")`; with `deepLinks` on both go through the same map. A named
  route or the `#view` in the url works as before; a full https link on the site may also carry an invitation; the
  hand-over and the first run are never opened from a notification; anything unknown opens the trial screen.
- A route waits until the app is interactive on a cold start, then opens: a screen with `go()`, a link route through
  `location.hash` (the website's own `hashchange` handling), the certificate check with `location.href`.

**The files.** `node scripts/app-links.mjs` writes `www/.well-known/apple-app-site-association` and `assetlinks.json`
from `www/brand.json` (`appId`) and `deploy/app-links.json` (Apple team id, bundle id or package if they differ, the
SHA-256 fingerprints of the Play **app signing** key, the site's path). The fragments come from `linkmap.js`, so the
files and the router cannot drift (`--check` in the test). Apple's file claims exactly those fragments, never `*`, so
sign-in links keep opening in the browser on iPhone. `--ready` passes only when every value is real (a 10-character
team id, no `com.example.` id, well-formed fingerprints); until then `pages.yml` deletes both files from the site before
publishing (`security.txt` is unaffected).

Android App Links cannot match fragments: once the intent filter is added, every link on the host opens the app, and
the router ignores what it does not know (the app then just opens). If sign-in links share the host, check on a device
that they still complete (`docs/store-review.md` item 6 has the intent filter).

## 4. Icons and splash screens

```sh
NODE_PATH=$(npm root -g) node scripts/app-icons.mjs                       # from brand.json's L-plate (the placeholder)
NODE_PATH=$(npm root -g) node scripts/app-icons.mjs --master logo.svg     # the chosen logo (SVG, or a square PNG >= 1024 px)
node scripts/app-icons.mjs --check                                        # sizes and alpha only, no drawing
```

One master picture gives every file: the 1024 x 1024 App Store icon (opaque, single size: Xcode 14 and later builds
the rest), the iOS launch picture (2732 x 2732, three scales), the Android launcher icons at 48 dp per density (square
with rounded corners, round, and the 108 dp adaptive foreground with the logo inside the 66 dp safe zone), the
adaptive icon's background colour (`values/ic_launcher_background.xml`), the Android splash pictures (portrait and
landscape, every density) and the web icons (favicon, apple-touch-icon, 192, 512, 1024, maskable). Options:
`--background "#FFFFFF"` (default `brand.json` `colours.light.paper`), `--only ios|android|web`, `--out <folder>` for a
preview, `--list`. It draws with Playwright's Chromium, already used by the tests: neither `@capacitor/assets` nor
`sharp` is a dependency. If you prefer the Capacitor tool, put the logo in `assets/icon.png` and `assets/splash.png`
and run `npx @capacitor/assets generate`.

With no `--master` it draws from `www/brand.json`: the paw L-plate's paw (`mark.paths.icon`) full bleed on the plate's
white, so the icon itself is the learner plate and the system rounds the corners (no tile inside a tile, no margin baked
in); the maskable web icon and the Android adaptive foreground keep the paw inside their safe circles; the splash
screens show the whole plate on the paper colour. Every icon in the repository was drawn this way (the paw L-plate,
concept 1b among the business repository's logo concepts, drawn by `logos/_source/gen_1b.py`).

Not covered: the Android notification icon (`res/drawable/ic_stat_pawprentice.xml`, a one-colour vector: the paw, drawn by
hand from `mark.paths.icon`; redraw it for another logo; `npm run rebrand` renames the file and its uses, not the drawing) and iOS dark and tinted icon
variants (optional, in Xcode). For a change of name, `npm run rebrand -- --name ... --logo logo.svg` runs this script
with the logo along with everything else (`docs/rebrand.md`).

## Owner steps

1. **Screenshots:** run the generator after the rebrand, with `--captions` once the captions are approved; look at
   every picture; upload in App Store Connect and Play Console. Re-check the sizes table against both stores' pages.
2. **Rating prompt:** choose a plugin (`npm i @capacitor-community/in-app-review`, `npx cap sync`), test on a device
   (Apple shows the prompt in development builds but never submits; TestFlight never shows it; Google needs an internal
   test track install from Play), then turn `ratingPrompt` on for the store builds. Legal P109.
3. **Links:** custom domain, then fill `deploy/app-links.json` (Apple team id; the Play app signing SHA-256 from Play
   Console > Setup > App signing, and the upload key's too if you test locally signed builds), set the real `appId` in
   `brand.json`, run `node scripts/app-links.mjs` and commit. Add Associated Domains and the intent filter
   (`docs/store-review.md` item 6). Turn on `appLinks` and `deepLinks` together once checked on devices.
4. **Icons:** drawn from the paw L-plate (`scripts/app-icons.mjs`, no options); `npx cap sync` and check on devices
   (Android launchers mask differently). For another logo, `--master <logo>` and redraw the notification icon.

## Needs review

- Legal P109 (rating prompt timing against the store rules and UK consumer law on reviews) and P110 (screenshots and
  captions as advertising).
- Captions: legal (advertising) review; German and Welsh by a native speaker.
- The screenshot size table, against the stores' current pages, before each submission.
